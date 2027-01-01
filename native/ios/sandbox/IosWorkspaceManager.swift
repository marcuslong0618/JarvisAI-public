// Copyright 2027 JarvisAI Contributors
// Licensed under the Apache License, Version 2.0

import Foundation

/// Errors thrown when validating workspace identifiers or sandbox paths.
enum IosSandboxError: LocalizedError {
  case invalidWorkspace(String)
  case invalidPath(String)
  case pathTraversal(String)
  case notFound(String)
  case notDirectory(String)
  case fileTooLarge(String)
  case invalidCommand(String)
  case ioError(String)

  var code: String {
    switch self {
    case .invalidWorkspace: return "INVALID_WORKSPACE"
    case .invalidPath: return "INVALID_PATH"
    case .pathTraversal: return "PATH_TRAVERSAL"
    case .notFound: return "NOT_FOUND"
    case .notDirectory: return "NOT_DIRECTORY"
    case .fileTooLarge: return "FILE_TOO_LARGE"
    case .invalidCommand: return "INVALID_COMMAND"
    case .ioError: return "IO_ERROR"
    }
  }

  var errorDescription: String? {
    switch self {
    case .invalidWorkspace(let msg),
         .invalidPath(let msg),
         .pathTraversal(let msg),
         .notFound(let msg),
         .notDirectory(let msg),
         .fileTooLarge(let msg),
         .invalidCommand(let msg),
         .ioError(let msg):
      return msg
    }
  }
}

/// Manages isolated workspaces under `<Documents>/jarvis_sandbox/workspaces/`
/// with metadata persisted outside workspace directories at `<Documents>/jarvis_sandbox/workspaces_meta.json`.
final class IosWorkspaceManager {
  static let workspacesDirName = "workspaces"
  static let metaFileName = "workspaces_meta.json"
  static let defaultWorkspaceId = "default"
  static let defaultWorkspaceName = "default"
  static let maxIdLength = 64
  static let maxNameLength = 128

  private struct WorkspaceRecord: Codable {
    var id: String
    var name: String
    var createdAt: Int64
    var updatedAt: Int64
  }

  private struct PersistedMeta: Codable {
    var version: Int
    var activeWorkspaceId: String
    var workspaces: [WorkspaceRecord]
  }

  let sandboxBaseDir: URL
  let workspacesRoot: URL
  private let metaFile: URL
  private let fileManager: FileManager
  private let lock = NSLock()

  private var activeWorkspaceId: String = IosWorkspaceManager.defaultWorkspaceId
  private var records: [WorkspaceRecord] = []

  init(baseDirectory: URL? = nil, fileManager: FileManager = .default) {
    self.fileManager = fileManager
    if let baseDirectory = baseDirectory {
      self.sandboxBaseDir = baseDirectory
    } else {
      let docs = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first
        ?? URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
      self.sandboxBaseDir = docs.appendingPathComponent("jarvis_sandbox", isDirectory: true)
    }
    self.workspacesRoot = self.sandboxBaseDir.appendingPathComponent(Self.workspacesDirName, isDirectory: true)
    self.metaFile = self.sandboxBaseDir.appendingPathComponent(Self.metaFileName, isDirectory: false)

    lock.lock()
    defer { lock.unlock() }
    ensureDirectoryExistsLocked(sandboxBaseDir)
    ensureDirectoryExistsLocked(workspacesRoot)
    loadMetadataLocked()
    ensureDefaultWorkspaceLocked()
    saveMetadataLocked()
  }

  func getActiveWorkspaceId() -> String {
    lock.lock()
    defer { lock.unlock() }
    ensureDefaultWorkspaceLocked()
    return activeWorkspaceId
  }

  func ensureInitialized() {
    lock.lock()
    defer { lock.unlock() }
    ensureDirectoryExistsLocked(sandboxBaseDir)
    ensureDirectoryExistsLocked(workspacesRoot)
    ensureDefaultWorkspaceLocked()
    saveMetadataLocked()
  }

  func resolveWorkspace(_ workspaceIdOrName: String?) throws -> (id: String, dir: URL) {
    lock.lock()
    defer { lock.unlock() }
    ensureDefaultWorkspaceLocked()

    let key = (workspaceIdOrName ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let record: WorkspaceRecord
    if key.isEmpty {
      record = records.first(where: { $0.id == activeWorkspaceId })
        ?? records.first(where: { $0.id == Self.defaultWorkspaceId })!
    } else {
      try Self.validateNotPathInjection(key, field: "workspace")
      guard let found = findRecordLocked(key) else {
        throw IosSandboxError.invalidWorkspace("Workspace not found: \(key)")
      }
      record = found
    }

    let dir = try workspaceDirForIdLocked(record.id)
    try verifyInsideRoot(root: workspacesRoot, candidate: dir, allowRoot: false)
    ensureDirectoryExistsLocked(dir)
    return (record.id, canonicalURL(dir))
  }

  func touchWorkspace(_ workspaceId: String) {
    lock.lock()
    defer { lock.unlock() }
    guard let idx = records.firstIndex(where: { $0.id == workspaceId }) else { return }
    records[idx].updatedAt = Self.nowMs()
    saveMetadataLocked()
  }

  func handleActionJson(_ actionJson: String, isWorkspaceBusy: (String) -> Bool = { _ in false }) -> String {
    do {
      guard let data = actionJson.data(using: .utf8),
            let req = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        return Self.errorJson("Invalid workspace action JSON")
      }
      let action = ((req["action"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
      switch action {
      case "list":
        return handleList()
      case "create":
        return try handleCreate(req)
      case "switch":
        return try handleSwitch(req)
      case "rename":
        return try handleRename(req)
      case "delete":
        return try handleDelete(req, isWorkspaceBusy: isWorkspaceBusy)
      case "reset":
        return try handleReset(req, isWorkspaceBusy: isWorkspaceBusy)
      default:
        return Self.errorJson("Unsupported workspace action: '\(action)'")
      }
    } catch {
      return Self.errorJson(error.localizedDescription)
    }
  }

  /// Resolves a relative path strictly inside `workspaceRoot`.
  /// Rejects null bytes, absolute paths, Windows drive prefixes, `..`, and symlinks escaping the workspace.
  func resolveSafePath(in workspaceRoot: URL, relativePath: String, allowRoot: Bool) throws -> URL {
    if relativePath.contains("\0") {
      throw IosSandboxError.pathTraversal("Path contains null byte")
    }
    let normalized = relativePath
      .replacingOccurrences(of: "\\", with: "/")
      .trimmingCharacters(in: .whitespacesAndNewlines)

    if normalized.isEmpty || normalized == "." {
      if !allowRoot {
        throw IosSandboxError.invalidPath("Operation on workspace root is not allowed")
      }
      return canonicalURL(workspaceRoot)
    }

    if normalized.hasPrefix("/") || Self.hasWindowsDrivePrefix(normalized) {
      throw IosSandboxError.pathTraversal("Absolute paths are not allowed: '\(relativePath)'")
    }

    let rawSegments = normalized.split(separator: "/", omittingEmptySubsequences: true).map(String.init)
    var cleanSegments: [String] = []
    for seg in rawSegments {
      if seg == ".." {
        throw IosSandboxError.pathTraversal("Path traversal '..' is not allowed: '\(relativePath)'")
      }
      if seg != "." {
        cleanSegments.append(seg)
      }
    }

    if cleanSegments.isEmpty {
      if !allowRoot {
        throw IosSandboxError.invalidPath("Operation on workspace root is not allowed")
      }
      return canonicalURL(workspaceRoot)
    }

    let rootCanonical = canonicalURL(workspaceRoot)
    var candidate = rootCanonical
    for seg in cleanSegments {
      candidate.appendPathComponent(seg)
    }

    try verifyInsideRoot(root: rootCanonical, candidate: candidate, allowRoot: allowRoot)
    return canonicalURL(candidate)
  }

  /// Verifies that `candidate` (and its deepest existing ancestor if it does not yet exist)
  /// resolves strictly inside `root` after resolving symlinks.
  func verifyInsideRoot(root: URL, candidate: URL, allowRoot: Bool) throws {
    let rootCanonical = canonicalURL(root)
    let rootPath = Self.stripTrailingSlash(rootCanonical.path)
    let prefix = rootPath + "/"

    // First verify deepest existing ancestor after symlink resolution to catch
    // symlinks pointing outside the workspace even when the leaf doesn't exist yet.
    var checkURL = candidate.standardizedFileURL
    var trailingComponents: [String] = []
    while !fileManager.fileExists(atPath: checkURL.path) {
      // Check for broken symlink itself using lstat / attributesOfItem.
      if let attrs = try? fileManager.attributesOfItem(atPath: checkURL.path),
         let fileType = attrs[.type] as? FileAttributeType,
         fileType == .typeSymbolicLink {
        let resolvedLink = canonicalURL(checkURL)
        let linkPath = Self.stripTrailingSlash(resolvedLink.path)
        if linkPath != rootPath && !linkPath.hasPrefix(prefix) {
          throw IosSandboxError.pathTraversal("Symlink escapes workspace boundary: \(candidate.path)")
        }
        break
      }
      let parent = checkURL.deletingLastPathComponent()
      if parent.path == checkURL.path { break }
      trailingComponents.insert(checkURL.lastPathComponent, at: 0)
      checkURL = parent
    }

    var resolved = canonicalURL(checkURL)
    for comp in trailingComponents {
      resolved.appendPathComponent(comp)
    }
    resolved = canonicalURL(resolved)

    let resolvedPath = Self.stripTrailingSlash(resolved.path)
    if resolvedPath == rootPath {
      if !allowRoot {
        throw IosSandboxError.invalidPath("Operation on workspace root is not allowed")
      }
      return
    }
    if !resolvedPath.hasPrefix(prefix) {
      throw IosSandboxError.pathTraversal("Path escapes workspace boundary: \(candidate.path)")
    }
  }

  func relativePath(from workspaceRoot: URL, to target: URL) -> String {
    let rootPath = Self.stripTrailingSlash(canonicalURL(workspaceRoot).path)
    let targetPath = Self.stripTrailingSlash(canonicalURL(target).path)
    if targetPath == rootPath {
      return ""
    }
    let prefix = rootPath + "/"
    if targetPath.hasPrefix(prefix) {
      return String(targetPath.dropFirst(prefix.count))
    }
    return target.lastPathComponent
  }

  func isInsideRoot(root: URL, target: URL) -> Bool {
    let rootPath = Self.stripTrailingSlash(canonicalURL(root).path)
    let targetPath = Self.stripTrailingSlash(canonicalURL(target).path)
    if targetPath == rootPath { return true }
    return targetPath.hasPrefix(rootPath + "/")
  }

  func canonicalURL(_ url: URL) -> URL {
    return url.resolvingSymlinksInPath().standardizedFileURL
  }

  static func sanitizeRelativeWorkspaceName(_ workspaceName: String?) throws -> String {
    let trimmed = (workspaceName ?? "")
      .trimmingCharacters(in: .whitespacesAndNewlines)
      .replacingOccurrences(of: "\\", with: "/")
    if trimmed.isEmpty {
      return defaultWorkspaceId
    }
    if trimmed.contains("\0") || trimmed.hasPrefix("/") || hasWindowsDrivePrefix(trimmed) {
      throw IosSandboxError.pathTraversal("Absolute workspace path is not allowed: \(workspaceName ?? "")")
    }
    let segments = trimmed.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
    if segments.contains("..") || segments.contains(".") {
      throw IosSandboxError.pathTraversal("Path traversal is not allowed in workspaceName: \(workspaceName ?? "")")
    }
    return trimmed
  }

  static func validateWorkspaceId(_ id: String) throws -> String {
    let trimmed = id.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty {
      throw IosSandboxError.invalidWorkspace("Workspace id must not be blank")
    }
    try validateNotPathInjection(trimmed, field: "id")
    if trimmed.count > maxIdLength {
      throw IosSandboxError.invalidWorkspace("Workspace id exceeds \(maxIdLength) characters")
    }
    if trimmed == "." || trimmed == ".." {
      throw IosSandboxError.invalidWorkspace("Invalid workspace id: '\(trimmed)'")
    }
    let pattern = "^[a-zA-Z0-9._-]+$"
    if trimmed.range(of: pattern, options: .regularExpression) == nil {
      throw IosSandboxError.invalidWorkspace("Workspace id contains invalid characters: '\(trimmed)'")
    }
    return trimmed
  }

  static func validateDisplayName(_ name: String) throws -> String {
    let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty {
      throw IosSandboxError.invalidWorkspace("Workspace name must not be blank")
    }
    try validateNotPathInjection(trimmed, field: "name")
    if trimmed.count > maxNameLength {
      throw IosSandboxError.invalidWorkspace("Workspace name exceeds \(maxNameLength) characters")
    }
    return trimmed
  }

  static func validateNotPathInjection(_ value: String, field: String) throws {
    if value.contains("\0") {
      throw IosSandboxError.pathTraversal("Workspace \(field) contains null byte")
    }
    if value.contains("/") || value.contains("\\") || value.contains("..") {
      throw IosSandboxError.pathTraversal("Workspace \(field) contains forbidden path characters")
    }
  }

  private static func hasWindowsDrivePrefix(_ value: String) -> Bool {
    return value.range(of: "^[A-Za-z]:", options: .regularExpression) != nil
  }

  private static func stripTrailingSlash(_ path: String) -> String {
    if path.count > 1 && path.hasSuffix("/") {
      return String(path.dropLast())
    }
    return path
  }

  private static func nowMs() -> Int64 {
    return Int64(Date().timeIntervalSince1970 * 1000.0)
  }

  // MARK: - Workspace Actions

  private func handleList() -> String {
    lock.lock()
    defer { lock.unlock() }
    ensureDefaultWorkspaceLocked()
    let payload: [String: Any] = [
      "ok": true,
      "activeWorkspaceId": activeWorkspaceId,
      "workspaces": serializedWorkspacesLocked(),
    ]
    return Self.jsonString(payload)
  }

  private func handleCreate(_ req: [String: Any]) throws -> String {
    lock.lock()
    defer { lock.unlock() }
    ensureDefaultWorkspaceLocked()

    let rawName = (req["name"] as? String) ?? ""
    let validName = try Self.validateDisplayName(rawName)
    let requestedId = ((req["id"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let validId: String
    if !requestedId.isEmpty {
      validId = try Self.validateWorkspaceId(requestedId)
    } else {
      validId = generateUniqueIdLocked(validName)
    }

    if records.contains(where: { $0.id == validId }) {
      return Self.errorJson("Workspace with id '\(validId)' already exists")
    }

    let dir = try workspaceDirForIdLocked(validId)
    try verifyInsideRoot(root: workspacesRoot, candidate: dir, allowRoot: false)
    ensureDirectoryExistsLocked(dir)

    let now = Self.nowMs()
    let record = WorkspaceRecord(id: validId, name: validName, createdAt: now, updatedAt: now)
    records.append(record)
    saveMetadataLocked()

    let payload: [String: Any] = [
      "ok": true,
      "activeWorkspaceId": activeWorkspaceId,
      "workspace": serializeRecordLocked(record),
      "workspaces": serializedWorkspacesLocked(),
    ]
    return Self.jsonString(payload)
  }

  private func handleSwitch(_ req: [String: Any]) throws -> String {
    lock.lock()
    defer { lock.unlock() }
    ensureDefaultWorkspaceLocked()

    let idVal = ((req["id"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let nameVal = ((req["name"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let targetKey = idVal.isEmpty ? nameVal : idVal
    if targetKey.isEmpty {
      return Self.errorJson("id is required for switch")
    }
    try Self.validateNotPathInjection(targetKey, field: "id")

    guard let idx = findRecordIndexLocked(targetKey) else {
      return Self.errorJson("Workspace not found: \(targetKey)")
    }

    activeWorkspaceId = records[idx].id
    records[idx].updatedAt = Self.nowMs()
    let dir = try workspaceDirForIdLocked(records[idx].id)
    ensureDirectoryExistsLocked(dir)
    saveMetadataLocked()

    let payload: [String: Any] = [
      "ok": true,
      "activeWorkspaceId": activeWorkspaceId,
      "workspace": serializeRecordLocked(records[idx]),
      "workspaces": serializedWorkspacesLocked(),
    ]
    return Self.jsonString(payload)
  }

  private func handleRename(_ req: [String: Any]) throws -> String {
    lock.lock()
    defer { lock.unlock() }
    ensureDefaultWorkspaceLocked()

    let targetId = ((req["id"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    if targetId.isEmpty {
      return Self.errorJson("id is required for rename")
    }
    try Self.validateNotPathInjection(targetId, field: "id")
    let newName = try Self.validateDisplayName((req["newName"] as? String) ?? "")

    guard let idx = findRecordIndexLocked(targetId) else {
      return Self.errorJson("Workspace not found: \(targetId)")
    }

    records[idx].name = newName
    records[idx].updatedAt = Self.nowMs()
    saveMetadataLocked()

    let payload: [String: Any] = [
      "ok": true,
      "activeWorkspaceId": activeWorkspaceId,
      "workspace": serializeRecordLocked(records[idx]),
      "workspaces": serializedWorkspacesLocked(),
    ]
    return Self.jsonString(payload)
  }

  private func handleDelete(_ req: [String: Any], isWorkspaceBusy: (String) -> Bool) throws -> String {
    lock.lock()
    defer { lock.unlock() }
    ensureDefaultWorkspaceLocked()

    let targetId = ((req["id"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    if targetId.isEmpty {
      return Self.errorJson("id is required for delete")
    }
    try Self.validateNotPathInjection(targetId, field: "id")

    guard let idx = findRecordIndexLocked(targetId) else {
      return Self.errorJson("Workspace not found: \(targetId)")
    }
    let record = records[idx]
    if records.count <= 1 {
      return Self.errorJson("Cannot delete the last remaining workspace")
    }
    if isWorkspaceBusy(record.id) {
      return Self.errorJson("Workspace '\(record.id)' is currently busy with a running command")
    }

    let dir = try workspaceDirForIdLocked(record.id)
    try verifyInsideRoot(root: workspacesRoot, candidate: dir, allowRoot: false)
    if fileManager.fileExists(atPath: dir.path) {
      try fileManager.removeItem(at: dir)
    }

    records.remove(at: idx)
    if activeWorkspaceId == record.id {
      if records.contains(where: { $0.id == Self.defaultWorkspaceId }) {
        activeWorkspaceId = Self.defaultWorkspaceId
      } else {
        activeWorkspaceId = records.first?.id ?? Self.defaultWorkspaceId
      }
    }
    saveMetadataLocked()

    let payload: [String: Any] = [
      "ok": true,
      "deletedId": record.id,
      "activeWorkspaceId": activeWorkspaceId,
      "workspaces": serializedWorkspacesLocked(),
    ]
    return Self.jsonString(payload)
  }

  private func handleReset(_ req: [String: Any], isWorkspaceBusy: (String) -> Bool) throws -> String {
    lock.lock()
    defer { lock.unlock() }
    ensureDefaultWorkspaceLocked()

    let rawId = ((req["id"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let targetId = rawId.isEmpty ? activeWorkspaceId : rawId
    try Self.validateNotPathInjection(targetId, field: "id")

    guard let idx = findRecordIndexLocked(targetId) else {
      return Self.errorJson("Workspace not found: \(targetId)")
    }
    let record = records[idx]
    if isWorkspaceBusy(record.id) {
      return Self.errorJson("Workspace '\(record.id)' is currently busy with a running command")
    }

    let dir = try workspaceDirForIdLocked(record.id)
    try verifyInsideRoot(root: workspacesRoot, candidate: dir, allowRoot: false)
    if fileManager.fileExists(atPath: dir.path) {
      try fileManager.removeItem(at: dir)
    }
    ensureDirectoryExistsLocked(dir)
    records[idx].updatedAt = Self.nowMs()
    saveMetadataLocked()

    let payload: [String: Any] = [
      "ok": true,
      "activeWorkspaceId": activeWorkspaceId,
      "workspace": serializeRecordLocked(records[idx]),
      "workspaces": serializedWorkspacesLocked(),
    ]
    return Self.jsonString(payload)
  }

  // MARK: - Internal Helpers

  private func findRecordLocked(_ idOrName: String) -> WorkspaceRecord? {
    guard let idx = findRecordIndexLocked(idOrName) else { return nil }
    return records[idx]
  }

  private func findRecordIndexLocked(_ idOrName: String) -> Int? {
    if let exact = records.firstIndex(where: { $0.id == idOrName }) { return exact }
    if let byName = records.firstIndex(where: { $0.name == idOrName }) { return byName }
    return records.firstIndex(where: { $0.name.lowercased() == idOrName.lowercased() })
  }

  private func ensureDefaultWorkspaceLocked() {
    ensureDirectoryExistsLocked(workspacesRoot)
    if records.isEmpty {
      let now = Self.nowMs()
      records.append(WorkspaceRecord(
        id: Self.defaultWorkspaceId,
        name: Self.defaultWorkspaceName,
        createdAt: now,
        updatedAt: now
      ))
      activeWorkspaceId = Self.defaultWorkspaceId
    }
    if !records.contains(where: { $0.id == activeWorkspaceId }) {
      activeWorkspaceId = records.contains(where: { $0.id == Self.defaultWorkspaceId })
        ? Self.defaultWorkspaceId
        : (records.first?.id ?? Self.defaultWorkspaceId)
    }
    for record in records {
      if let dir = try? workspaceDirForIdLocked(record.id) {
        ensureDirectoryExistsLocked(dir)
      }
    }
  }

  private func workspaceDirForIdLocked(_ id: String) throws -> URL {
    let validId = try Self.validateWorkspaceId(id)
    return workspacesRoot.appendingPathComponent(validId, isDirectory: true)
  }

  private func serializedWorkspacesLocked() -> [[String: Any]] {
    return records.map { serializeRecordLocked($0) }
  }

  private func serializeRecordLocked(_ record: WorkspaceRecord) -> [String: Any] {
    let stats = (try? workspaceDirForIdLocked(record.id)).map { calculateDirStats($0) } ?? (0, 0)
    return [
      "id": record.id,
      "name": record.name,
      "createdAt": record.createdAt,
      "updatedAt": record.updatedAt,
      "sizeBytes": stats.bytes,
      "fileCount": stats.files,
      "isActive": record.id == activeWorkspaceId,
    ]
  }

  private func calculateDirStats(_ dir: URL) -> (bytes: Int64, files: Int) {
    guard fileManager.fileExists(atPath: dir.path) else { return (0, 0) }
    var totalBytes: Int64 = 0
    var fileCount = 0
    let keys: [URLResourceKey] = [.isDirectoryKey, .isRegularFileKey, .fileSizeKey]
    guard let enumerator = fileManager.enumerator(
      at: dir,
      includingPropertiesForKeys: keys,
      options: [.skipsPackageDescendants]
    ) else {
      return (0, 0)
    }
    let rootCanonical = canonicalURL(dir)
    for case let item as URL in enumerator {
      guard isInsideRoot(root: rootCanonical, target: item) else { continue }
      guard let values = try? item.resourceValues(forKeys: Set(keys)) else { continue }
      if values.isRegularFile == true {
        fileCount += 1
        totalBytes += Int64(values.fileSize ?? 0)
      }
    }
    return (totalBytes, fileCount)
  }

  private func generateUniqueIdLocked(_ name: String) -> String {
    let lowered = name.lowercased()
    let replaced = lowered.replacingOccurrences(
      of: "[^a-z0-9._-]+",
      with: "-",
      options: .regularExpression
    )
    let trimmed = replaced.trimmingCharacters(in: CharacterSet(charactersIn: "-._"))
    let truncated = String(trimmed.prefix(40))
    let base: String
    if truncated.isEmpty || truncated == "." || truncated == ".." {
      base = "ws"
    } else {
      base = truncated
    }
    if !records.contains(where: { $0.id == base }) { return base }
    var suffix = 2
    while records.contains(where: { $0.id == "\(base)-\(suffix)" }) {
      suffix += 1
    }
    return "\(base)-\(suffix)"
  }

  private func loadMetadataLocked() {
    guard fileManager.fileExists(atPath: metaFile.path) else { return }
    do {
      let data = try Data(contentsOf: metaFile)
      let decoded = try JSONDecoder().decode(PersistedMeta.self, from: data)
      var validRecords: [WorkspaceRecord] = []
      for record in decoded.workspaces {
        if let _ = try? Self.validateWorkspaceId(record.id) {
          let name = record.name.trimmingCharacters(in: .whitespacesAndNewlines)
          validRecords.append(WorkspaceRecord(
            id: record.id,
            name: name.isEmpty ? record.id : name,
            createdAt: record.createdAt,
            updatedAt: record.updatedAt
          ))
        }
      }
      records = validRecords
      activeWorkspaceId = decoded.activeWorkspaceId
    } catch {
      records = []
      activeWorkspaceId = Self.defaultWorkspaceId
    }
  }

  private func saveMetadataLocked() {
    ensureDirectoryExistsLocked(sandboxBaseDir)
    let payload = PersistedMeta(
      version: 1,
      activeWorkspaceId: activeWorkspaceId,
      workspaces: records
    )
    guard let data = try? JSONEncoder().encode(payload) else { return }
    try? data.write(to: metaFile, options: .atomic)
  }

  private func ensureDirectoryExistsLocked(_ url: URL) {
    if !fileManager.fileExists(atPath: url.path) {
      try? fileManager.createDirectory(at: url, withIntermediateDirectories: true)
    }
  }

  static func jsonString(_ object: [String: Any]) -> String {
    guard JSONSerialization.isValidJSONObject(object),
          let data = try? JSONSerialization.data(withJSONObject: object, options: []),
          let str = String(data: data, encoding: .utf8) else {
      return "{\"ok\":false,\"error\":\"JSON serialization failed\",\"errorMessage\":\"JSON serialization failed\"}"
    }
    return str
  }

  static func errorJson(_ message: String) -> String {
    return jsonString([
      "ok": false,
      "error": message,
      "errorMessage": message,
    ])
  }
}
