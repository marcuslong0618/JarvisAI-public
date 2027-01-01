// Copyright 2027 JarvisAI Contributors
// Licensed under the Apache License, Version 2.0

import Foundation

/// Sandboxed file operations scoped strictly to a resolved workspace directory.
final class IosWorkspaceFileService {
  static let maxLegacyReadBytes = 1024 * 1024
  static let maxListDepth = 6
  static let defaultRecursiveDepth = 3
  static let defaultReadBytes = 64 * 1024
  static let readOnlyLargeFileBytes = 128 * 1024
  static let maxReadBytes = 512 * 1024
  static let defaultSearchResults = 50
  static let maxSearchResults = 100
  static let maxSearchPreviewChars = 300

  private static let skippedSearchDirs: Set<String> = [".git", "node_modules"]
  private static let binaryExtensions: Set<String> = [
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico",
    "pdf", "zip", "gz", "tgz", "tar", "7z", "rar",
    "so", "dylib", "xcframework", "bin", "exe", "dll", "apk", "ipa", "jar", "class",
    "mp3", "mp4", "m4a", "mov", "wav", "ogg", "webm", "ttf", "otf", "woff", "woff2",
  ]

  private let fileManager: FileManager

  init(fileManager: FileManager = .default) {
    self.fileManager = fileManager
  }

  /// Handles JSON-encoded file ops. Accepts both `"action"` (JS bridge) and `"op"` (Android convention).
  func handleOpJson(_ opJson: String, workspaceManager: IosWorkspaceManager) -> String {
    do {
      guard let data = opJson.data(using: .utf8),
            let req = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        return IosWorkspaceManager.errorJson("Invalid workspace file op JSON")
      }
      let rawAction = (req["action"] as? String) ?? (req["op"] as? String) ?? ""
      let action = rawAction.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
      let requestedWs = ((req["workspaceId"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      let (workspaceId, workspaceRoot) = try workspaceManager.resolveWorkspace(requestedWs.isEmpty ? nil : requestedWs)

      switch action {
      case "list":
        return try handleList(req, workspaceId: workspaceId, workspaceRoot: workspaceRoot, workspaceManager: workspaceManager)
      case "read":
        return try handleRead(req, workspaceId: workspaceId, workspaceRoot: workspaceRoot, workspaceManager: workspaceManager)
      case "write":
        return try handleWrite(req, workspaceId: workspaceId, workspaceRoot: workspaceRoot, workspaceManager: workspaceManager)
      case "mkdir":
        return try handleMkdir(req, workspaceId: workspaceId, workspaceRoot: workspaceRoot, workspaceManager: workspaceManager)
      case "delete":
        return try handleDelete(req, workspaceId: workspaceId, workspaceRoot: workspaceRoot, workspaceManager: workspaceManager)
      case "rename":
        return try handleRename(req, workspaceId: workspaceId, workspaceRoot: workspaceRoot, workspaceManager: workspaceManager)
      case "search":
        return try handleSearch(req, workspaceId: workspaceId, workspaceRoot: workspaceRoot, workspaceManager: workspaceManager)
      case "stat":
        return try handleStat(req, workspaceId: workspaceId, workspaceRoot: workspaceRoot, workspaceManager: workspaceManager)
      default:
        return IosWorkspaceManager.errorJson("Unsupported file op: '\(action)'")
      }
    } catch {
      return IosWorkspaceManager.errorJson(error.localizedDescription)
    }
  }

  // MARK: - Direct Helpers for Legacy Bridge Methods

  func listWorkspaceFiles(relPath: String, workspaceManager: IosWorkspaceManager) throws -> [[String: Any]] {
    let (_, workspaceRoot) = try workspaceManager.resolveWorkspace(nil)
    let targetDir = try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: relPath, allowRoot: true)
    var isDir: ObjCBool = false
    guard fileManager.fileExists(atPath: targetDir.path, isDirectory: &isDir) else {
      throw IosSandboxError.notFound("Directory does not exist: \(relPath)")
    }
    guard isDir.boolValue else {
      throw IosSandboxError.notDirectory("Path is not a directory: \(relPath)")
    }
    return listDirectoryEntries(
      dir: targetDir,
      workspaceRoot: workspaceRoot,
      workspaceManager: workspaceManager,
      recursive: false,
      currentDepth: 1,
      maxDepth: 1
    )
  }

  func readWorkspaceFile(relPath: String, workspaceManager: IosWorkspaceManager) throws -> String {
    let (_, workspaceRoot) = try workspaceManager.resolveWorkspace(nil)
    let target = try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: relPath, allowRoot: false)
    var isDir: ObjCBool = false
    guard fileManager.fileExists(atPath: target.path, isDirectory: &isDir), !isDir.boolValue else {
      throw IosSandboxError.notFound("File does not exist: \(relPath)")
    }
    let size = fileSizeBytes(target)
    if size > Self.maxLegacyReadBytes {
      throw IosSandboxError.fileTooLarge("File exceeds 1MB read limit: \(relPath)")
    }
    let data = try Data(contentsOf: target)
    return String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self)
  }

  func writeWorkspaceFile(relPath: String, content: String, workspaceManager: IosWorkspaceManager) throws -> [String: Any] {
    let trimmed = relPath.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty {
      throw IosSandboxError.invalidPath("Relative path cannot be empty")
    }
    let (workspaceId, workspaceRoot) = try workspaceManager.resolveWorkspace(nil)
    let target = try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: trimmed, allowRoot: false)

    var isDir: ObjCBool = false
    if fileManager.fileExists(atPath: target.path, isDirectory: &isDir), isDir.boolValue {
      throw IosSandboxError.invalidPath("Cannot overwrite directory: \(relPath)")
    }

    let parent = target.deletingLastPathComponent()
    try workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: parent, allowRoot: true)
    if !fileManager.fileExists(atPath: parent.path) {
      try fileManager.createDirectory(at: parent, withIntermediateDirectories: true)
    }
    try workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: target, allowRoot: false)

    let data = Data(content.utf8)
    try data.write(to: target, options: .atomic)
    workspaceManager.touchWorkspace(workspaceId)

    let relative = workspaceManager.relativePath(from: workspaceRoot, to: target)
    return [
      "ok": true,
      "path": relative,
      "bytes": data.count,
    ]
  }

  func exportWorkspaceFileToCache(
    workspaceId: String?,
    relPath: String,
    workspaceManager: IosWorkspaceManager
  ) throws -> String {
    let normalizedRel = relPath
      .trimmingCharacters(in: .whitespacesAndNewlines)
      .replacingOccurrences(of: "\\", with: "/")
      .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    if normalizedRel.isEmpty || normalizedRel.split(separator: "/").contains("..") {
      throw IosSandboxError.invalidPath("Invalid export path: \(relPath)")
    }
    let safeWorkspace = try IosWorkspaceManager.sanitizeRelativeWorkspaceName(workspaceId)
    let (_, workspaceRoot) = try workspaceManager.resolveWorkspace(safeWorkspace)
    let srcFile = try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: normalizedRel, allowRoot: false)

    var isDir: ObjCBool = false
    guard fileManager.fileExists(atPath: srcFile.path, isDirectory: &isDir), !isDir.boolValue else {
      throw IosSandboxError.notFound("Workspace file does not exist: \(relPath)")
    }

    let rawName = srcFile.lastPathComponent
    let cleanName = rawName
      .replacingOccurrences(of: "[^A-Za-z0-9._-]", with: "_", options: .regularExpression)
    let finalName = cleanName.isEmpty ? "export.txt" : cleanName

    let cacheRoot = fileManager.urls(for: .cachesDirectory, in: .userDomainMask).first
      ?? URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
    let shareDir = cacheRoot.appendingPathComponent("jarvis-sandbox-share", isDirectory: true)
    if !fileManager.fileExists(atPath: shareDir.path) {
      try fileManager.createDirectory(at: shareDir, withIntermediateDirectories: true)
    }
    let outFile = shareDir.appendingPathComponent(finalName, isDirectory: false)
    if fileManager.fileExists(atPath: outFile.path) {
      try fileManager.removeItem(at: outFile)
    }
    try fileManager.copyItem(at: srcFile, to: outFile)
    return "file://\(outFile.path)"
  }

  // MARK: - V2 Operations

  private func handleList(
    _ req: [String: Any],
    workspaceId: String,
    workspaceRoot: URL,
    workspaceManager: IosWorkspaceManager
  ) throws -> String {
    let relPath = ((req["path"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let target = try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: relPath, allowRoot: true)
    var isDir: ObjCBool = false
    guard fileManager.fileExists(atPath: target.path, isDirectory: &isDir), isDir.boolValue else {
      return IosWorkspaceManager.errorJson("Directory not found: '\(relPath)'")
    }
    let recursive = (req["recursive"] as? Bool) ?? false
    let rawDepth = (req["maxDepth"] as? Int) ?? (recursive ? Self.defaultRecursiveDepth : 1)
    let maxDepth = min(max(rawDepth, 1), Self.maxListDepth)

    let entries = listDirectoryEntries(
      dir: target,
      workspaceRoot: workspaceRoot,
      workspaceManager: workspaceManager,
      recursive: recursive,
      currentDepth: 1,
      maxDepth: maxDepth
    )

    return IosWorkspaceManager.jsonString([
      "ok": true,
      "workspaceId": workspaceId,
      "path": workspaceManager.relativePath(from: workspaceRoot, to: target),
      "entries": entries,
    ])
  }

  private func listDirectoryEntries(
    dir: URL,
    workspaceRoot: URL,
    workspaceManager: IosWorkspaceManager,
    recursive: Bool,
    currentDepth: Int,
    maxDepth: Int
  ) -> [[String: Any]] {
    guard let children = try? fileManager.contentsOfDirectory(
      at: dir,
      includingPropertiesForKeys: [.isDirectoryKey, .contentModificationDateKey, .fileSizeKey],
      options: []
    ) else {
      return []
    }

    let sorted = children.sorted { lhs, rhs in
      let lDir = isDirectoryURL(lhs)
      let rDir = isDirectoryURL(rhs)
      if lDir != rDir { return lDir && !rDir }
      return lhs.lastPathComponent.lowercased() < rhs.lastPathComponent.lowercased()
    }

    var result: [[String: Any]] = []
    for child in sorted {
      guard workspaceManager.isInsideRoot(root: workspaceRoot, target: child) else { continue }
      let isDir = isDirectoryURL(child)
      let rel = workspaceManager.relativePath(from: workspaceRoot, to: child)
      let size = isDir ? 0 : fileSizeBytes(child)
      let modifiedAt = modifiedAtMs(child)
      let ext = isDir ? "" : child.pathExtension.lowercased()

      var item: [String: Any] = [
        "name": child.lastPathComponent,
        "path": rel,
        "isDirectory": isDir,
        "size": size,
        "sizeBytes": size,
        "modifiedAt": modifiedAt,
        "lastModified": modifiedAt,
        "extension": ext,
      ]
      if recursive && isDir && currentDepth < maxDepth {
        item["children"] = listDirectoryEntries(
          dir: child,
          workspaceRoot: workspaceRoot,
          workspaceManager: workspaceManager,
          recursive: true,
          currentDepth: currentDepth + 1,
          maxDepth: maxDepth
        )
      }
      result.append(item)
    }
    return result
  }

  private func handleRead(
    _ req: [String: Any],
    workspaceId: String,
    workspaceRoot: URL,
    workspaceManager: IosWorkspaceManager
  ) throws -> String {
    let relPath = ((req["path"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let target = try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: relPath, allowRoot: false)
    var isDir: ObjCBool = false
    guard fileManager.fileExists(atPath: target.path, isDirectory: &isDir), !isDir.boolValue else {
      return IosWorkspaceManager.errorJson("File not found: '\(relPath)'")
    }

    let totalBytes = fileSizeBytes(target)
    let readOnlyLargeFile = totalBytes > Self.readOnlyLargeFileBytes
    let maxBytes = min(max((req["maxBytes"] as? Int) ?? Self.defaultReadBytes, 1), Self.maxReadBytes)
    let hasLineRange = req["startLine"] != nil || req["endLine"] != nil
    let normalizedRel = workspaceManager.relativePath(from: workspaceRoot, to: target)

    if hasLineRange {
      let startLine = max((req["startLine"] as? Int) ?? 1, 1)
      let endLine = max((req["endLine"] as? Int) ?? Int.max, startLine)
      let rawData = try Data(contentsOf: target)
      let text = String(data: rawData, encoding: .utf8) ?? String(decoding: rawData, as: UTF8.self)
      let lines = text.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
      let totalLines = lines.count

      var buffer = ""
      var bytesUsed = 0
      var truncated = false
      let clampedEnd = min(endLine, totalLines)
      if startLine <= totalLines {
        for lineNo in startLine...clampedEnd {
          let line = lines[lineNo - 1]
          let piece = buffer.isEmpty ? line : "\n\(line)"
          let pieceBytes = Array(piece.utf8)
          if bytesUsed + pieceBytes.count > maxBytes {
            let remaining = max(maxBytes - bytesUsed, 0)
            if remaining > 0 {
              buffer.append(Self.decodeUtf8Safe(pieceBytes, maxLen: remaining))
              bytesUsed = maxBytes
            }
            truncated = true
            break
          }
          buffer.append(piece)
          bytesUsed += pieceBytes.count
        }
        if clampedEnd < totalLines { truncated = true }
      }

      var payload: [String: Any] = [
        "ok": true,
        "workspaceId": workspaceId,
        "path": normalizedRel,
        "content": buffer,
        "totalBytes": totalBytes,
        "totalLines": totalLines,
        "startLine": startLine,
        "endLine": clampedEnd,
        "offsetBytes": 0,
        "readBytes": bytesUsed,
        "bytesRead": bytesUsed,
        "truncated": truncated,
        "readOnlyLargeFile": readOnlyLargeFile,
      ]
      if truncated && bytesUsed == 0 {
        payload["readBytes"] = 0
      }
      return IosWorkspaceManager.jsonString(payload)
    }

    let offsetBytes = max((req["offsetBytes"] as? Int) ?? 0, 0)
    if offsetBytes >= totalBytes {
      let lineCount = countLines(in: target, totalBytes: totalBytes)
      return IosWorkspaceManager.jsonString([
        "ok": true,
        "workspaceId": workspaceId,
        "path": normalizedRel,
        "content": "",
        "totalBytes": totalBytes,
        "totalLines": lineCount,
        "offsetBytes": offsetBytes,
        "readBytes": 0,
        "bytesRead": 0,
        "truncated": false,
        "readOnlyLargeFile": readOnlyLargeFile,
      ])
    }

    let toRead = min(maxBytes, totalBytes - offsetBytes)
    let handle = try FileHandle(forReadingFrom: target)
    defer { try? handle.close() }
    try handle.seek(toOffset: UInt64(offsetBytes))
    let chunkData = handle.readData(ofLength: toRead)
    let rawBytes = [UInt8](chunkData)
    let (startIdx, endIdx) = Self.computeUtf8SafeBounds(
      rawBytes,
      length: rawBytes.count,
      trimLeadingContinuation: offsetBytes > 0
    )
    let decoded: String
    if endIdx > startIdx {
      decoded = String(bytes: rawBytes[startIdx..<endIdx], encoding: .utf8)
        ?? String(decoding: rawBytes[startIdx..<endIdx], as: UTF8.self)
    } else {
      decoded = ""
    }
    let effectiveRead = max(endIdx - startIdx, 0)
    let truncated = (offsetBytes + endIdx) < totalBytes
    let totalLines = countLines(in: target, totalBytes: totalBytes)

    return IosWorkspaceManager.jsonString([
      "ok": true,
      "workspaceId": workspaceId,
      "path": normalizedRel,
      "content": decoded,
      "totalBytes": totalBytes,
      "totalLines": totalLines,
      "offsetBytes": offsetBytes + startIdx,
      "readBytes": effectiveRead,
      "bytesRead": effectiveRead,
      "truncated": truncated,
      "readOnlyLargeFile": readOnlyLargeFile,
    ])
  }

  private func handleWrite(
    _ req: [String: Any],
    workspaceId: String,
    workspaceRoot: URL,
    workspaceManager: IosWorkspaceManager
  ) throws -> String {
    let relPath = ((req["path"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let target = try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: relPath, allowRoot: false)
    var isDir: ObjCBool = false
    if fileManager.fileExists(atPath: target.path, isDirectory: &isDir), isDir.boolValue {
      return IosWorkspaceManager.errorJson("Cannot overwrite directory: '\(relPath)'")
    }
    let content = (req["content"] as? String) ?? ""
    let append = (req["append"] as? Bool) ?? false

    let parent = target.deletingLastPathComponent()
    try workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: parent, allowRoot: true)
    if !fileManager.fileExists(atPath: parent.path) {
      try fileManager.createDirectory(at: parent, withIntermediateDirectories: true)
    }
    try workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: target, allowRoot: false)

    let data = Data(content.utf8)
    if append && fileManager.fileExists(atPath: target.path) {
      let handle = try FileHandle(forWritingTo: target)
      defer { try? handle.close() }
      try handle.seekToEnd()
      try handle.write(contentsOf: data)
    } else {
      try data.write(to: target, options: .atomic)
    }

    workspaceManager.touchWorkspace(workspaceId)
    let totalBytes = fileSizeBytes(target)
    return IosWorkspaceManager.jsonString([
      "ok": true,
      "workspaceId": workspaceId,
      "path": workspaceManager.relativePath(from: workspaceRoot, to: target),
      "bytes": data.count,
      "totalBytes": totalBytes,
      "sizeBytes": totalBytes,
      "append": append,
    ])
  }

  private func handleMkdir(
    _ req: [String: Any],
    workspaceId: String,
    workspaceRoot: URL,
    workspaceManager: IosWorkspaceManager
  ) throws -> String {
    let relPath = ((req["path"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let target = try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: relPath, allowRoot: false)
    var isDir: ObjCBool = false
    if fileManager.fileExists(atPath: target.path, isDirectory: &isDir), !isDir.boolValue {
      return IosWorkspaceManager.errorJson("A file already exists at '\(relPath)'")
    }
    if !fileManager.fileExists(atPath: target.path) {
      try fileManager.createDirectory(at: target, withIntermediateDirectories: true)
    }
    workspaceManager.touchWorkspace(workspaceId)
    return IosWorkspaceManager.jsonString([
      "ok": true,
      "workspaceId": workspaceId,
      "path": workspaceManager.relativePath(from: workspaceRoot, to: target),
    ])
  }

  private func handleDelete(
    _ req: [String: Any],
    workspaceId: String,
    workspaceRoot: URL,
    workspaceManager: IosWorkspaceManager
  ) throws -> String {
    let relPath = ((req["path"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let target = try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: relPath, allowRoot: false)
    guard fileManager.fileExists(atPath: target.path) else {
      return IosWorkspaceManager.errorJson("Path not found: '\(relPath)'")
    }
    try workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: target, allowRoot: false)
    let normalizedRel = workspaceManager.relativePath(from: workspaceRoot, to: target)
    try fileManager.removeItem(at: target)
    workspaceManager.touchWorkspace(workspaceId)
    return IosWorkspaceManager.jsonString([
      "ok": true,
      "workspaceId": workspaceId,
      "path": normalizedRel,
      "deleted": true,
    ])
  }

  private func handleRename(
    _ req: [String: Any],
    workspaceId: String,
    workspaceRoot: URL,
    workspaceManager: IosWorkspaceManager
  ) throws -> String {
    let relPath = ((req["path"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let newRelPath = ((req["newPath"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let source = try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: relPath, allowRoot: false)
    let dest = try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: newRelPath, allowRoot: false)

    guard fileManager.fileExists(atPath: source.path) else {
      return IosWorkspaceManager.errorJson("Source path not found: '\(relPath)'")
    }
    if fileManager.fileExists(atPath: dest.path) {
      return IosWorkspaceManager.errorJson("Destination already exists: '\(newRelPath)'")
    }
    let parent = dest.deletingLastPathComponent()
    try workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: parent, allowRoot: true)
    if !fileManager.fileExists(atPath: parent.path) {
      try fileManager.createDirectory(at: parent, withIntermediateDirectories: true)
    }
    try workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: dest, allowRoot: false)
    let oldNormalized = workspaceManager.relativePath(from: workspaceRoot, to: source)
    try fileManager.moveItem(at: source, to: dest)
    workspaceManager.touchWorkspace(workspaceId)
    let newNormalized = workspaceManager.relativePath(from: workspaceRoot, to: dest)
    return IosWorkspaceManager.jsonString([
      "ok": true,
      "workspaceId": workspaceId,
      "path": newNormalized,
      "oldPath": oldNormalized,
      "newPath": newNormalized,
    ])
  }

  private func handleStat(
    _ req: [String: Any],
    workspaceId: String,
    workspaceRoot: URL,
    workspaceManager: IosWorkspaceManager
  ) throws -> String {
    let relPath = ((req["path"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let target = try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: relPath, allowRoot: true)
    let normalizedRel = workspaceManager.relativePath(from: workspaceRoot, to: target)
    var isDir: ObjCBool = false
    guard fileManager.fileExists(atPath: target.path, isDirectory: &isDir) else {
      return IosWorkspaceManager.jsonString([
        "ok": true,
        "workspaceId": workspaceId,
        "path": normalizedRel,
        "exists": false,
        "isDirectory": false,
        "size": 0,
        "modifiedAt": 0,
        "extension": "",
      ])
    }
    return IosWorkspaceManager.jsonString([
      "ok": true,
      "workspaceId": workspaceId,
      "path": normalizedRel,
      "exists": true,
      "isDirectory": isDir.boolValue,
      "size": isDir.boolValue ? 0 : fileSizeBytes(target),
      "modifiedAt": modifiedAtMs(target),
      "extension": isDir.boolValue ? "" : target.pathExtension.lowercased(),
    ])
  }

  private func handleSearch(
    _ req: [String: Any],
    workspaceId: String,
    workspaceRoot: URL,
    workspaceManager: IosWorkspaceManager
  ) throws -> String {
    let query = (req["query"] as? String) ?? ""
    if query.isEmpty {
      return IosWorkspaceManager.errorJson("query must not be empty")
    }
    let relPath = ((req["path"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let startDir = try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: relPath, allowRoot: true)
    guard fileManager.fileExists(atPath: startDir.path) else {
      return IosWorkspaceManager.errorJson("Search path not found: '\(relPath)'")
    }

    let glob = ((req["glob"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let globRegex = glob.isEmpty ? nil : Self.globToRegex(glob)
    let maxResults = min(max((req["maxResults"] as? Int) ?? Self.defaultSearchResults, 1), Self.maxSearchResults)
    let caseSensitive = (req["caseSensitive"] as? Bool) ?? false
    let compareOpts: String.CompareOptions = caseSensitive ? [] : [.caseInsensitive]

    var matches: [[String: Any]] = []
    var truncated = false
    var stack: [URL] = [startDir]

    while let current = stack.popLast(), !truncated {
      guard workspaceManager.isInsideRoot(root: workspaceRoot, target: current) else { continue }
      let isDir = isDirectoryURL(current)
      let rel = workspaceManager.relativePath(from: workspaceRoot, to: current)

      if isDir {
        if current != startDir && Self.skippedSearchDirs.contains(current.lastPathComponent) {
          continue
        }
        guard let children = try? fileManager.contentsOfDirectory(at: current, includingPropertiesForKeys: nil) else {
          continue
        }
        for child in children.sorted(by: { $0.lastPathComponent.lowercased() > $1.lastPathComponent.lowercased() }) {
          stack.append(child)
        }
        continue
      }

      if let regex = globRegex {
        let matchRel = regex.firstMatch(in: rel, range: NSRange(location: 0, length: rel.utf16.count)) != nil
        let name = current.lastPathComponent
        let matchName = regex.firstMatch(in: name, range: NSRange(location: 0, length: name.utf16.count)) != nil
        if !matchRel && !matchName { continue }
      }

      if current.lastPathComponent.range(of: query, options: compareOpts) != nil {
        if matches.count >= maxResults {
          truncated = true
          break
        }
        matches.append([
          "path": rel,
          "line": 0,
          "snippet": current.lastPathComponent,
          "matchType": "filename",
        ])
      }

      if isLikelyBinaryFile(current) { continue }
      guard let data = try? Data(contentsOf: current),
            data.count <= Self.maxLegacyReadBytes,
            let text = String(data: data, encoding: .utf8) else {
        continue
      }

      let lines = text.split(separator: "\n", omittingEmptySubsequences: false)
      for (idx, lineSub) in lines.enumerated() {
        let line = String(lineSub)
        if line.range(of: query, options: compareOpts) != nil {
          if matches.count >= maxResults {
            truncated = true
            break
          }
          matches.append([
            "path": rel,
            "line": idx + 1,
            "snippet": String(line.prefix(Self.maxSearchPreviewChars)),
            "matchType": "content",
          ])
        }
      }
    }

    return IosWorkspaceManager.jsonString([
      "ok": true,
      "workspaceId": workspaceId,
      "query": query,
      "matches": matches,
      "truncated": truncated,
    ])
  }

  // MARK: - Utilities

  private func isDirectoryURL(_ url: URL) -> Bool {
    var isDir: ObjCBool = false
    fileManager.fileExists(atPath: url.path, isDirectory: &isDir)
    return isDir.boolValue
  }

  private func fileSizeBytes(_ url: URL) -> Int {
    guard let attrs = try? fileManager.attributesOfItem(atPath: url.path),
          let num = attrs[.size] as? NSNumber else {
      return 0
    }
    return num.intValue
  }

  private func modifiedAtMs(_ url: URL) -> Int64 {
    guard let attrs = try? fileManager.attributesOfItem(atPath: url.path),
          let date = attrs[.modificationDate] as? Date else {
      return 0
    }
    return Int64(date.timeIntervalSince1970 * 1000.0)
  }

  private func countLines(in url: URL, totalBytes: Int) -> Int {
    if totalBytes <= 0 { return 0 }
    if totalBytes > 4 * 1024 * 1024 { return 1 }
    guard let data = try? Data(contentsOf: url) else { return 0 }
    var lines = 1
    for byte in data where byte == 0x0A {
      lines += 1
    }
    return lines
  }

  private func isLikelyBinaryFile(_ url: URL) -> Bool {
    if Self.binaryExtensions.contains(url.pathExtension.lowercased()) {
      return true
    }
    let size = fileSizeBytes(url)
    if size <= 0 { return false }
    guard let handle = try? FileHandle(forReadingFrom: url) else { return true }
    defer { try? handle.close() }
    let sample = handle.readData(ofLength: min(size, 8192))
    return sample.contains(0)
  }

  static func globToRegex(_ glob: String) -> NSRegularExpression? {
    var regex = "^"
    var idx = glob.startIndex
    while idx < glob.endIndex {
      let ch = glob[idx]
      if ch == "*" {
        let next = glob.index(after: idx)
        if next < glob.endIndex && glob[next] == "*" {
          regex.append(".*")
          idx = next
        } else {
          regex.append("[^/]*")
        }
      } else if ch == "?" {
        regex.append("[^/]")
      } else if ".()+|^$@%[]{}\\".contains(ch) {
        regex.append("\\")
        regex.append(ch)
      } else {
        regex.append(ch)
      }
      idx = glob.index(after: idx)
    }
    regex.append("$")
    return try? NSRegularExpression(pattern: regex, options: [.caseInsensitive])
  }

  private static func computeUtf8SafeBounds(
    _ bytes: [UInt8],
    length: Int,
    trimLeadingContinuation: Bool
  ) -> (start: Int, end: Int) {
    if length <= 0 { return (0, 0) }
    var start = 0
    if trimLeadingContinuation {
      while start < length && (bytes[start] & 0xC0) == 0x80 {
        start += 1
      }
    }
    var end = length
    if end > start {
      var leadIdx = end - 1
      while leadIdx > start && (bytes[leadIdx] & 0xC0) == 0x80 {
        leadIdx -= 1
      }
      let lead = bytes[leadIdx]
      let expectedLen: Int
      if lead < 0x80 {
        expectedLen = 1
      } else if (lead & 0xE0) == 0xC0 {
        expectedLen = 2
      } else if (lead & 0xF0) == 0xE0 {
        expectedLen = 3
      } else if (lead & 0xF8) == 0xF0 {
        expectedLen = 4
      } else {
        expectedLen = 1
      }
      if leadIdx + expectedLen > end {
        end = leadIdx
      }
    }
    return (start, end)
  }

  private static func decodeUtf8Safe(_ bytes: [UInt8], maxLen: Int) -> String {
    let clamped = min(maxLen, bytes.count)
    let (start, end) = computeUtf8SafeBounds(bytes, length: clamped, trimLeadingContinuation: false)
    if end <= start { return "" }
    return String(bytes: bytes[start..<end], encoding: .utf8) ?? ""
  }
}
