// Copyright 2027 JarvisAI Contributors
// Licensed under the Apache License, Version 2.0

import Foundation
import React

/// JarvisAI iOS Native Sandbox Phase 1 bridge module (Apache-2.0).
/// Mirrors Android `JarvisSandboxModule.kt` method signatures, return shapes, and events 1:1.
@objc(JarvisSandbox)
final class JarvisSandboxModule: RCTEventEmitter {
  static let builtinRuntimeId = "builtin:ios-sandbox-phase2"
  static let pluginVersion = "3.2.0-ios-phase2"
  static let aidlVersion = 2
  static let sandboxEventName = "JarvisSandboxEvent"
  static let sandboxDisconnectedEventName = "JarvisSandboxDisconnected"
  static let sandboxAgentStoppedEventName = "JarvisSandboxAgentStopped"
  static let capabilities: [String] = [
    "workspaces",
    "file_ops",
    "streaming_v2",
    "process_group_cancel",
    "health_lkg",
    "builtin",
    "ios_jsc",
    "ios_python3",
    "ios_libgit2",
    "ios_system",
  ]

  private static var primaryAbi: String {
    #if arch(arm64)
    return "arm64"
    #elseif arch(x86_64)
    return "x86_64"
    #else
    return "unknown"
    #endif
  }

  private static var isSimulatorAbi: Bool {
    #if targetEnvironment(simulator)
    return true
    #else
    return false
    #endif
  }

  private lazy var workspaceManager = IosWorkspaceManager()
  private lazy var fileService = IosWorkspaceFileService()
  private lazy var pythonRunner = IosPythonRunner()
  private lazy var gitUnixProvider = IosGitAndUnixProvider()
  private lazy var commandBackend: SandboxCommandBackend = {
    let backend = IosBuiltinCommandBackend(workspaceManager: workspaceManager)
    backend.registerProvider(pythonRunner)
    backend.registerProvider(gitUnixProvider)
    return backend
  }()
  private lazy var healthManager = IosRuntimeHealthManager(
    baseDir: workspaceManager.sandboxBaseDir,
    pluginVersion: Self.pluginVersion,
    abi: Self.primaryAbi
  )

  private let ioQueue = DispatchQueue(label: "com.jarvisai.sandbox.ios.io", attributes: .concurrent)
  private let stateLock = NSLock()
  private var activeRequestId: String?
  private var hasListeners = false

  override init() {
    super.init()
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      let versions = self.commandBackend.runtimeVersions()
      NSLog(
        "[JarvisSandbox-iOS] Phase 2 ready: node=%@, python3=%@, git=%@",
        versions["node"] ?? "unknown",
        versions["python3"] ?? "unavailable",
        versions["git"] ?? "unavailable"
      )
    }
  }

  override static func requiresMainQueueSetup() -> Bool {
    return false
  }

  override func supportedEvents() -> [String]! {
    return [
      Self.sandboxEventName,
      Self.sandboxDisconnectedEventName,
      Self.sandboxAgentStoppedEventName,
    ]
  }

  override func startObserving() {
    stateLock.lock()
    hasListeners = true
    stateLock.unlock()
  }

  override func stopObserving() {
    stateLock.lock()
    hasListeners = false
    stateLock.unlock()
  }

  override func invalidate() {
    stateLock.lock()
    let reqId = activeRequestId
    activeRequestId = nil
    stateLock.unlock()
    if let reqId = reqId {
      _ = commandBackend.cancel(requestId: reqId)
    }
    super.invalidate()
  }

  // MARK: - Status & Bootstrap

  @objc(getSandboxStatus:rejecter:)
  func getSandboxStatus(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      self.workspaceManager.ensureInitialized()
      let ready = self.healthManager.isRuntimeReady()
      let activeId = self.workspaceManager.getActiveWorkspaceId()
      let activeDir: URL
      do {
        activeDir = try self.workspaceManager.resolveWorkspace(activeId).dir
      } catch {
        reject("SANDBOX_STATUS_ERROR", error.localizedDescription, error)
        return
      }
      let versions = self.commandBackend.runtimeVersions()
      let pyVer = versions["python3"] ?? IosBuiltinCommandBackend.pendingPhase2Version
      let nodeVer = versions["node"] ?? IosBuiltinCommandBackend.nodeRuntimeVersion
      let gitVer = versions["git"] ?? IosBuiltinCommandBackend.pendingPhase2Version

      let envConfig: [String: Any] = [
        "schemaVersion": 1,
        "workspacePath": activeDir.path,
        "runtimes": [
          "python3": ["available": pyVer != IosBuiltinCommandBackend.pendingPhase2Version, "version": pyVer],
          "node": ["available": true, "version": nodeVer],
          "git": ["available": gitVer != IosBuiltinCommandBackend.pendingPhase2Version, "version": gitVer],
        ],
      ]

      resolve([
        "primaryAbi": Self.primaryAbi,
        "supportedAbis": [Self.primaryAbi],
        "isEmulatorAbi": Self.isSimulatorAbi,
        "pluginPackage": Self.builtinRuntimeId,
        "pluginInstalled": true,
        "pluginBound": true,
        "rootfsReady": ready,
        "pluginVersion": Self.pluginVersion,
        "aidlVersion": Self.aidlVersion,
        "capabilities": Self.capabilities,
        "activeWorkspaceId": activeId,
        "workspacePath": activeDir.path,
        "envConfig": envConfig,
        "foregroundServiceRunning": false,
      ])
    }
  }

  @objc(getPluginStatus:rejecter:)
  func getPluginStatus(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      self.workspaceManager.ensureInitialized()
      let ready = self.healthManager.isRuntimeReady()
      let versions = self.commandBackend.runtimeVersions()
      let activeId = self.workspaceManager.getActiveWorkspaceId()

      resolve([
        "installed": true,
        "bound": true,
        "rootfsReady": ready,
        "nativeBinariesReady": true,
        "abi": Self.primaryAbi,
        "aidlVersion": Self.aidlVersion,
        "capabilities": Self.capabilities,
        "activeWorkspaceId": activeId,
        "pythonVersion": versions["python3"] ?? IosBuiltinCommandBackend.pendingPhase2Version,
        "nodeVersion": versions["node"] ?? IosBuiltinCommandBackend.nodeRuntimeVersion,
        "gitVersion": versions["git"] ?? IosBuiltinCommandBackend.pendingPhase2Version,
        "pluginVersion": Self.pluginVersion,
      ])
    }
  }

  @objc(bootstrapRuntime:rejecter:)
  func bootstrapRuntime(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      self.setActiveRequestId("bootstrap")
      let versions = self.commandBackend.runtimeVersions()
      let result = self.healthManager.runSelfTest(
        workspaceManager: self.workspaceManager,
        tools: versions,
        commandBackend: self.commandBackend,
        onLog: { [weak self] stream, chunk in
          self?.emitSandboxEvent(type: stream, requestId: "bootstrap", stream: stream, chunk: chunk)
        }
      )
      self.clearActiveRequestId("bootstrap")
      let exitCode = result.ok ? 0 : -1
      self.emitSandboxEvent(type: "complete", requestId: "bootstrap", exitCode: exitCode, errorMessage: result.errorMessage)
      resolve([
        "ok": result.ok,
        "exitCode": exitCode,
        "errorMessage": result.errorMessage as Any? ?? NSNull(),
      ])
    }
  }

  // MARK: - Command Execution & Cancellation

  @objc(execCommand:workspaceName:resolver:rejecter:)
  func execCommand(
    _ command: String,
    workspaceName: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      let trimmed = command.trimmingCharacters(in: .whitespacesAndNewlines)
      if trimmed.isEmpty {
        reject("INVALID_COMMAND", "Command cannot be empty", nil)
        return
      }
      do {
        let safeWorkspace = try IosWorkspaceManager.sanitizeRelativeWorkspaceName(workspaceName)
        let requestId = "cmd-\(UUID().uuidString)"
        let map = try self.runCommandSync(requestId: requestId, command: trimmed, workspaceId: safeWorkspace, cwd: "", timeoutMs: IosBuiltinCommandBackend.defaultTimeoutMs, extraEnv: [:], emitMeta: false)
        resolve(map)
      } catch let err as IosSandboxError {
        reject(err.code, err.localizedDescription, err)
      } catch {
        reject("EXEC_COMMAND_ERROR", error.localizedDescription, error)
      }
    }
  }

  @objc(execCommandV2:optionsJson:resolver:rejecter:)
  func execCommandV2(
    _ requestId: String,
    optionsJson: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      do {
        self.workspaceManager.ensureInitialized()
        let data = optionsJson.data(using: .utf8) ?? Data("{}".utf8)
        let parsed = (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
        let command = ((parsed["command"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if command.isEmpty {
          reject("INVALID_COMMAND", "Command cannot be empty", nil)
          return
        }
        let safeWorkspace = try IosWorkspaceManager.sanitizeRelativeWorkspaceName(parsed["workspaceId"] as? String)
        let rawCwd = ((parsed["cwd"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if rawCwd.hasPrefix("/") || rawCwd.replacingOccurrences(of: "\\", with: "/").split(separator: "/").contains("..") {
          reject("PATH_TRAVERSAL", "Invalid cwd: \(rawCwd)", nil)
          return
        }
        let timeoutMs = (parsed["timeoutMs"] as? Int) ?? IosBuiltinCommandBackend.defaultTimeoutMs
        let extraEnv = Self.parseEnvJson(parsed["envJson"])
        let safeRequestId = requestId.trimmingCharacters(in: .whitespacesAndNewlines)
        let reqId = safeRequestId.isEmpty ? "cmd-\(UUID().uuidString)" : safeRequestId

        let map = try self.runCommandSync(
          requestId: reqId,
          command: command,
          workspaceId: safeWorkspace,
          cwd: rawCwd,
          timeoutMs: timeoutMs,
          extraEnv: extraEnv,
          emitMeta: true
        )
        resolve(map)
      } catch let err as IosSandboxError {
        reject(err.code, err.localizedDescription, err)
      } catch {
        reject("EXEC_V2_ERROR", error.localizedDescription, error)
      }
    }
  }

  @objc(execInPlugin:cwd:resolver:rejecter:)
  func execInPlugin(
    _ command: String,
    cwd: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      let trimmed = command.trimmingCharacters(in: .whitespacesAndNewlines)
      if trimmed.isEmpty {
        reject("INVALID_COMMAND", "Command cannot be empty", nil)
        return
      }
      do {
        let safeWorkspace = try IosWorkspaceManager.sanitizeRelativeWorkspaceName(cwd)
        let requestId = "exec-\(UUID().uuidString)"
        let map = try self.runCommandSync(requestId: requestId, command: trimmed, workspaceId: safeWorkspace, cwd: "", timeoutMs: IosBuiltinCommandBackend.defaultTimeoutMs, extraEnv: [:], emitMeta: false)
        resolve(map)
      } catch let err as IosSandboxError {
        reject(err.code, err.localizedDescription, err)
      } catch {
        reject("EXEC_PLUGIN_ERROR", error.localizedDescription, error)
      }
    }
  }

  @objc(cancelCommand:rejecter:)
  func cancelCommand(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      self.stateLock.lock()
      let reqId = self.activeRequestId
      self.stateLock.unlock()
      guard let reqId = reqId, !reqId.isEmpty else {
        resolve(false)
        return
      }
      resolve(self.commandBackend.cancel(requestId: reqId))
    }
  }

  @objc(cancelCommandById:resolver:rejecter:)
  func cancelCommandById(
    _ requestId: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      let trimmed = requestId.trimmingCharacters(in: .whitespacesAndNewlines)
      let target: String?
      if !trimmed.isEmpty {
        target = trimmed
      } else {
        self.stateLock.lock()
        target = self.activeRequestId
        self.stateLock.unlock()
      }
      guard let id = target, !id.isEmpty else {
        resolve(false)
        return
      }
      resolve(self.commandBackend.cancel(requestId: id))
    }
  }

  // MARK: - Workspaces & File Operations

  @objc(manageWorkspaces:resolver:rejecter:)
  func manageWorkspaces(
    _ actionJson: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      self.workspaceManager.ensureInitialized()
      let result = self.workspaceManager.handleActionJson(actionJson) { [weak self] _ in
        guard let self = self else { return false }
        self.stateLock.lock()
        defer { self.stateLock.unlock() }
        return self.activeRequestId != nil && self.activeRequestId != "bootstrap"
      }
      resolve(result)
    }
  }

  @objc(workspaceFileOp:resolver:rejecter:)
  func workspaceFileOp(
    _ opJson: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      self.workspaceManager.ensureInitialized()
      resolve(self.fileService.handleOpJson(opJson, workspaceManager: self.workspaceManager))
    }
  }

  @objc(exportWorkspaceFileToCache:relPath:resolver:rejecter:)
  func exportWorkspaceFileToCache(
    _ workspaceId: String?,
    relPath: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      do {
        self.workspaceManager.ensureInitialized()
        let uri = try self.fileService.exportWorkspaceFileToCache(
          workspaceId: workspaceId,
          relPath: relPath,
          workspaceManager: self.workspaceManager
        )
        resolve(uri)
      } catch let err as IosSandboxError {
        reject(err.code, err.localizedDescription, err)
      } catch {
        reject("EXPORT_FILE_ERROR", error.localizedDescription, error)
      }
    }
  }

  @objc(listWorkspaceFiles:resolver:rejecter:)
  func listWorkspaceFiles(
    _ relPath: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      do {
        self.workspaceManager.ensureInitialized()
        let entries = try self.fileService.listWorkspaceFiles(relPath: relPath, workspaceManager: self.workspaceManager)
        resolve(entries)
      } catch let err as IosSandboxError {
        reject(err.code, err.localizedDescription, err)
      } catch {
        reject("LIST_FILES_ERROR", error.localizedDescription, error)
      }
    }
  }

  @objc(readWorkspaceFile:resolver:rejecter:)
  func readWorkspaceFile(
    _ relPath: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      do {
        self.workspaceManager.ensureInitialized()
        let content = try self.fileService.readWorkspaceFile(relPath: relPath, workspaceManager: self.workspaceManager)
        resolve(content)
      } catch let err as IosSandboxError {
        reject(err.code, err.localizedDescription, err)
      } catch {
        reject("READ_FILE_ERROR", error.localizedDescription, error)
      }
    }
  }

  @objc(writeWorkspaceFile:content:resolver:rejecter:)
  func writeWorkspaceFile(
    _ relPath: String,
    content: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      do {
        self.workspaceManager.ensureInitialized()
        let res = try self.fileService.writeWorkspaceFile(relPath: relPath, content: content, workspaceManager: self.workspaceManager)
        resolve(res)
      } catch let err as IosSandboxError {
        reject(err.code, err.localizedDescription, err)
      } catch {
        reject("WRITE_FILE_ERROR", error.localizedDescription, error)
      }
    }
  }

  // MARK: - Runtime Health & Keep-Alive Compatibility

  @objc(manageRuntimeHealth:resolver:rejecter:)
  func manageRuntimeHealth(
    _ actionJson: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    ioQueue.async { [weak self] in
      guard let self = self else { return }
      self.workspaceManager.ensureInitialized()
      let result = self.healthManager.handleActionJson(
        actionJson,
        workspaceManager: self.workspaceManager,
        toolsProvider: { [weak self] in self?.commandBackend.runtimeVersions() ?? [:] },
        rebuildFn: { [weak self] in
          guard let self = self else { return false }
          return self.healthManager.runSelfTest(
            workspaceManager: self.workspaceManager,
            tools: self.commandBackend.runtimeVersions()
          ).ok
        }
      )
      resolve(result)
    }
  }

  @objc(getKeepAliveStatus:rejecter:)
  func getKeepAliveStatus(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    resolve([
      "foregroundServiceRunning": false,
      "ignoringBatteryOptimizations": true,
      "supported": false,
    ])
  }

  @objc(openBatteryOptimizationSettings:rejecter:)
  func openBatteryOptimizationSettings(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    resolve(false)
  }

  @objc(startAgentForegroundService:resolver:rejecter:)
  func startAgentForegroundService(
    _ taskTitle: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    resolve(false)
  }

  @objc(stopAgentForegroundService:rejecter:)
  func stopAgentForegroundService(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    resolve(true)
  }

  // MARK: - Internal Helpers

  private func runCommandSync(
    requestId: String,
    command: String,
    workspaceId: String,
    cwd: String,
    timeoutMs: Int,
    extraEnv: [String: String],
    emitMeta: Bool
  ) throws -> [String: Any] {
    if healthManager.isSafeMode() {
      let msg = "iOS native sandbox is in SAFE_MODE after repeated errors. Run recover_retry or recover_rebuild."
      if emitMeta {
        emitSandboxEvent(
          type: "meta",
          requestId: requestId,
          stream: "meta",
          chunk: IosWorkspaceManager.jsonString(["durationMs": 0, "timedOut": false, "cancelled": false])
        )
      }
      emitSandboxEvent(type: "complete", requestId: requestId, exitCode: -1, errorMessage: msg)
      return [
        "status": "error",
        "exitCode": -1,
        "stdout": "",
        "stderr": msg,
        "pluginPackage": Self.builtinRuntimeId,
        "primaryAbi": Self.primaryAbi,
        "cwd": cwd.isEmpty ? workspaceId : cwd,
        "requestId": requestId,
        "workspaceName": workspaceId,
        "durationMs": 0,
        "timedOut": false,
        "cancelled": false,
      ]
    }

    let (resolvedId, wsDir) = try workspaceManager.resolveWorkspace(workspaceId)
    workspaceManager.touchWorkspace(resolvedId)

    let outLock = NSLock()
    var stdoutBuf = ""
    var stderrBuf = ""

    setActiveRequestId(requestId)
    let outcome = commandBackend.execute(
      requestId: requestId,
      command: command,
      workspaceRoot: wsDir,
      relativeCwd: cwd,
      timeoutMs: timeoutMs,
      extraEnv: extraEnv,
      onLog: { [weak self] stream, chunk in
        let normalized = (stream == "stderr") ? "stderr" : "stdout"
        outLock.lock()
        if normalized == "stderr" {
          stderrBuf.append(chunk)
        } else {
          stdoutBuf.append(chunk)
        }
        outLock.unlock()
        self?.emitSandboxEvent(type: normalized, requestId: requestId, stream: normalized, chunk: chunk)
      }
    )
    clearActiveRequestId(requestId)

    if emitMeta {
      let metaChunk = IosWorkspaceManager.jsonString([
        "durationMs": outcome.durationMs,
        "timedOut": outcome.timedOut,
        "cancelled": outcome.cancelled,
      ])
      emitSandboxEvent(type: "meta", requestId: requestId, stream: "meta", chunk: metaChunk)
    }
    emitSandboxEvent(
      type: "complete",
      requestId: requestId,
      exitCode: Int(outcome.exitCode),
      errorMessage: outcome.errorMessage
    )

    outLock.lock()
    let finalStdout = stdoutBuf
    var finalStderr = stderrBuf
    outLock.unlock()

    if outcome.exitCode != 0, let err = outcome.errorMessage, !err.isEmpty, finalStderr.isEmpty {
      finalStderr = err
    }

    let status: String
    if outcome.cancelled {
      status = "cancelled"
    } else if outcome.timedOut {
      status = "timeout"
    } else if outcome.exitCode == 0 {
      status = "ok"
    } else {
      status = "error"
    }

    return [
      "status": status,
      "exitCode": Int(outcome.exitCode),
      "stdout": finalStdout,
      "stderr": finalStderr,
      "pluginPackage": Self.builtinRuntimeId,
      "primaryAbi": Self.primaryAbi,
      "cwd": cwd.isEmpty ? resolvedId : cwd,
      "requestId": requestId,
      "workspaceName": resolvedId,
      "durationMs": Double(outcome.durationMs),
      "timedOut": outcome.timedOut,
      "cancelled": outcome.cancelled,
    ]
  }

  private func emitSandboxEvent(
    type: String,
    requestId: String,
    stream: String? = nil,
    chunk: String? = nil,
    exitCode: Int? = nil,
    errorMessage: String? = nil
  ) {
    stateLock.lock()
    let listening = hasListeners
    stateLock.unlock()
    guard listening else { return }

    var payload: [String: Any] = [
      "type": type,
      "requestId": requestId,
    ]
    if let stream = stream { payload["stream"] = stream }
    if let chunk = chunk { payload["chunk"] = chunk }
    if let exitCode = exitCode { payload["exitCode"] = exitCode }
    if let errorMessage = errorMessage { payload["errorMessage"] = errorMessage }
    sendEvent(withName: Self.sandboxEventName, body: payload)
  }

  private func setActiveRequestId(_ id: String) {
    stateLock.lock()
    activeRequestId = id
    stateLock.unlock()
  }

  private func clearActiveRequestId(_ id: String) {
    stateLock.lock()
    if activeRequestId == id {
      activeRequestId = nil
    }
    stateLock.unlock()
  }

  private static func parseEnvJson(_ raw: Any?) -> [String: String] {
    if let dict = raw as? [String: String] {
      return dict
    }
    if let dict = raw as? [String: Any] {
      var out: [String: String] = [:]
      for (k, v) in dict {
        out[k] = String(describing: v)
      }
      return out
    }
    if let str = raw as? String,
       !str.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
       let data = str.data(using: .utf8),
       let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
      var out: [String: String] = [:]
      for (k, v) in obj {
        out[k] = String(describing: v)
      }
      return out
    }
    return [:]
  }
}
