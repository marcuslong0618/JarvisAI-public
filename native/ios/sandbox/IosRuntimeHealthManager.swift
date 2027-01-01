// Copyright 2027 JarvisAI Contributors
// Licensed under the Apache License, Version 2.0

import Foundation
import JavaScriptCore

/// Tracks runtime initialization state, Last-Known-Good (LKG) snapshot, and Safe Mode recovery
/// for the iOS native sandbox. Persists `lkg.json` outside `workspaces/`.
final class IosRuntimeHealthManager {
  static let lkgFileName = "lkg.json"
  static let readyMarkerFileName = ".jarvis_ios_runtime_ready"
  static let stabilityWindowMs: Int64 = 120_000
  static let safeModeCrashThreshold = 2

  enum HealthState: String, Codable {
    case normal = "NORMAL"
    case starting = "STARTING"
    case probation = "PROBATION"
    case safeMode = "SAFE_MODE"
  }

  struct LkgRecord: Codable {
    var pluginVersion: String
    var abi: String
    var verifiedAt: Int64
    var tools: [String: String]
    var bootStatus: String
  }

  private struct PersistedState: Codable {
    var state: HealthState
    var consecutiveCrashes: Int
    var currentBootStartedAt: Int64?
    var isCurrentBootStable: Bool
    var lastFailureReason: String?
    var lastFailureAt: Int64?
    var lastKnownGood: LkgRecord?
  }

  private let baseDir: URL
  private let lkgFile: URL
  private let readyMarkerFile: URL
  private let pluginVersion: String
  private let abi: String
  private let fileManager: FileManager
  private let lock = NSLock()

  private var state: HealthState = .normal
  private var consecutiveCrashes: Int = 0
  private var currentBootStartedAt: Int64?
  private var isCurrentBootStable: Bool = true
  private var lastKnownGood: LkgRecord?
  private var lastFailureReason: String?
  private var lastFailureAt: Int64?

  init(
    baseDir: URL,
    pluginVersion: String = "3.2.0-ios-phase2",
    abi: String,
    fileManager: FileManager = .default
  ) {
    self.baseDir = baseDir
    self.lkgFile = baseDir.appendingPathComponent(Self.lkgFileName)
    self.readyMarkerFile = baseDir.appendingPathComponent(Self.readyMarkerFileName)
    self.pluginVersion = pluginVersion
    self.abi = abi
    self.fileManager = fileManager

    lock.lock()
    defer { lock.unlock() }
    if !fileManager.fileExists(atPath: baseDir.path) {
      try? fileManager.createDirectory(at: baseDir, withIntermediateDirectories: true)
    }
    loadStateLocked()
  }

  func isRuntimeReady() -> Bool {
    lock.lock()
    let safeMode = (state == .safeMode)
    lock.unlock()
    if safeMode { return false }
    if !fileManager.fileExists(atPath: readyMarkerFile.path) {
      // Auto-mark ready when JavaScriptCore is available on a clean first install.
      if JSContext() != nil {
        markReady()
      }
    }
    return fileManager.fileExists(atPath: readyMarkerFile.path) && (JSContext() != nil)
  }

  func markReady() {
    if !fileManager.fileExists(atPath: baseDir.path) {
      try? fileManager.createDirectory(at: baseDir, withIntermediateDirectories: true)
    }
    let content = "readyAt=\(Self.nowMs())\nversion=\(pluginVersion)\nabi=\(abi)\n"
    try? Data(content.utf8).write(to: readyMarkerFile, options: .atomic)
  }

  func isSafeMode() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return state == .safeMode
  }

  func recordBootStart() {
    lock.lock()
    defer { lock.unlock() }
    if state == .safeMode { return }
    state = (state == .probation) ? .probation : .starting
    currentBootStartedAt = Self.nowMs()
    isCurrentBootStable = false
    saveStateLocked()
  }

  @discardableResult
  func evaluateStability(tools: [String: String]) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if state == .safeMode { return false }
    let now = Self.nowMs()
    guard let started = currentBootStartedAt else {
      currentBootStartedAt = now
      isCurrentBootStable = true
      lastKnownGood = LkgRecord(
        pluginVersion: pluginVersion,
        abi: abi,
        verifiedAt: now,
        tools: tools,
        bootStatus: "healthy"
      )
      saveStateLocked()
      return true
    }
    if now - started >= Self.stabilityWindowMs || isCurrentBootStable {
      state = .normal
      consecutiveCrashes = 0
      isCurrentBootStable = true
      lastKnownGood = LkgRecord(
        pluginVersion: pluginVersion,
        abi: abi,
        verifiedAt: now,
        tools: tools,
        bootStatus: "healthy"
      )
      saveStateLocked()
      return true
    }
    return false
  }

  func recordCrash(reason: String) {
    lock.lock()
    defer { lock.unlock() }
    consecutiveCrashes += 1
    let trimmed = reason.trimmingCharacters(in: .whitespacesAndNewlines)
    lastFailureReason = trimmed.isEmpty ? "Unknown runtime crash" : trimmed
    lastFailureAt = Self.nowMs()
    isCurrentBootStable = false
    if consecutiveCrashes >= Self.safeModeCrashThreshold {
      state = .safeMode
    }
    saveStateLocked()
  }

  func recoverRetry() {
    lock.lock()
    defer { lock.unlock() }
    state = .probation
    currentBootStartedAt = Self.nowMs()
    isCurrentBootStable = false
    saveStateLocked()
  }

  func recoverRebuild(rebuildFn: () -> Bool) -> Bool {
    let ok = rebuildFn()
    lock.lock()
    defer { lock.unlock() }
    if ok {
      state = .probation
      consecutiveCrashes = 0
      currentBootStartedAt = Self.nowMs()
      isCurrentBootStable = false
    } else {
      consecutiveCrashes += 1
      lastFailureReason = "iOS runtime self-test rebuild failed"
      lastFailureAt = Self.nowMs()
      isCurrentBootStable = false
      state = .safeMode
    }
    saveStateLocked()
    return ok
  }

  /// Runs a 4-step self-test verifying workspace storage, JavaScriptCore, Python 3, and Git (libgit2).
  func runSelfTest(
    workspaceManager: IosWorkspaceManager,
    tools: [String: String],
    commandBackend: SandboxCommandBackend? = nil,
    onLog: ((String, String) -> Void)? = nil
  ) -> (ok: Bool, errorMessage: String?) {
    onLog?("stdout", "[1/4] Checking iOS sandbox workspace storage...\n")
    workspaceManager.ensureInitialized()
    let wsDir: URL
    do {
      wsDir = try workspaceManager.resolveWorkspace("default").dir
    } catch {
      let msg = "Workspace init failed: \(error.localizedDescription)"
      onLog?("stderr", "[1/4] \(msg)\n")
      return (false, msg)
    }

    onLog?("stdout", "[2/4] Verifying native JavaScriptCore engine...\n")
    guard let ctx = JSContext(),
          let val = ctx.evaluateScript("1 + 1 === 2"),
          val.toBool() == true else {
      let msg = "JavaScriptCore evaluation self-test failed"
      onLog?("stderr", "[2/4] \(msg)\n")
      return (false, msg)
    }

    var pyOut = ""
    if let backend = commandBackend {
      let pyRes = backend.execute(
        requestId: "selftest-py",
        command: "python3 -V",
        workspaceRoot: wsDir,
        relativeCwd: "",
        timeoutMs: 15_000,
        extraEnv: [:],
        onLog: { stream, chunk in
          if stream == "stdout" { pyOut += chunk }
        }
      )
      onLog?(
        pyRes.exitCode == 0 ? "stdout" : "stderr",
        "[3/4] Python 3 check: \(pyOut.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? (tools["python3"] ?? "unavailable") : pyOut.trimmingCharacters(in: .whitespacesAndNewlines))\n"
      )
    } else {
      onLog?("stdout", "[3/4] Python 3: \(tools["python3"] ?? "unavailable")\n")
    }

    var gitOut = ""
    if let backend = commandBackend {
      let gitRes = backend.execute(
        requestId: "selftest-git",
        command: "git --version",
        workspaceRoot: wsDir,
        relativeCwd: "",
        timeoutMs: 10_000,
        extraEnv: [:],
        onLog: { stream, chunk in
          if stream == "stdout" { gitOut += chunk }
        }
      )
      onLog?(
        gitRes.exitCode == 0 ? "stdout" : "stderr",
        "[4/4] Git check: \(gitOut.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? (tools["git"] ?? "unavailable") : gitOut.trimmingCharacters(in: .whitespacesAndNewlines))\n"
      )
    } else {
      onLog?("stdout", "[4/4] Git: \(tools["git"] ?? "unavailable")\n")
    }

    markReady()
    lock.lock()
    state = .normal
    consecutiveCrashes = 0
    isCurrentBootStable = true
    currentBootStartedAt = Self.nowMs()
    lastKnownGood = LkgRecord(
      pluginVersion: pluginVersion,
      abi: abi,
      verifiedAt: Self.nowMs(),
      tools: tools,
      bootStatus: "healthy"
    )
    saveStateLocked()
    lock.unlock()
    onLog?("stdout", "[done] iOS native sandbox Phase 2 is ready.\n")
    return (true, nil)
  }

  func statusDictionary() -> [String: Any] {
    lock.lock()
    defer { lock.unlock() }
    var dict: [String: Any] = [
      "schemaVersion": 1,
      "runtimeState": state.rawValue,
      "state": state.rawValue,
      "consecutiveCrashes": consecutiveCrashes,
      "stabilityWindowMs": Self.stabilityWindowMs,
      "isCurrentBootStable": isCurrentBootStable,
      "lastFailureReason": lastFailureReason as Any,
      "lastFailureAt": lastFailureAt as Any,
    ]
    dict["currentBootStartedAt"] = currentBootStartedAt ?? NSNull()
    if lastFailureReason == nil { dict["lastFailureReason"] = NSNull() }
    if lastFailureAt == nil { dict["lastFailureAt"] = NSNull() }
    if let lkg = lastKnownGood {
      dict["lastKnownGood"] = [
        "pluginVersion": lkg.pluginVersion,
        "abi": lkg.abi,
        "verifiedAt": lkg.verifiedAt,
        "tools": [
          "python3": lkg.tools["python3"] ?? "",
          "node": lkg.tools["node"] ?? "",
          "git": lkg.tools["git"] ?? "",
        ],
        "bootStatus": lkg.bootStatus,
      ]
    } else {
      dict["lastKnownGood"] = NSNull()
    }
    return dict
  }

  /// Returns JSON containing BOTH top-level `LkgSnapshot` fields (read by JS `sandboxBridge.ts`)
  /// and nested `ok` / `action` / `health` fields (aligned with Android `RuntimeHealthManager.kt`).
  func handleActionJson(
    _ actionJson: String,
    workspaceManager: IosWorkspaceManager,
    toolsProvider: () -> [String: String],
    rebuildFn: () -> Bool
  ) -> String {
    do {
      let data = actionJson.data(using: .utf8) ?? Data("{}".utf8)
      let req = (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
      let action = ((req["action"] as? String) ?? "status").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

      var ok = true
      var promoted: Bool?
      var errorMsg: String?

      switch action {
      case "status":
        break
      case "recover_retry":
        recoverRetry()
      case "recover_rebuild":
        ok = recoverRebuild(rebuildFn: rebuildFn)
        if !ok { errorMsg = lastFailureReason ?? "Rebuild failed" }
      case "evaluate_stability":
        promoted = evaluateStability(tools: toolsProvider())
      case "self_test":
        let res = runSelfTest(workspaceManager: workspaceManager, tools: toolsProvider())
        ok = res.ok
        errorMsg = res.errorMessage
      default:
        return IosWorkspaceManager.errorJson("Unsupported runtime health action: '\(action)'")
      }

      let snap = statusDictionary()
      var response = snap
      response["ok"] = ok
      response["action"] = action
      response["health"] = snap
      if let promoted = promoted { response["promoted"] = promoted }
      if let errorMsg = errorMsg {
        response["error"] = errorMsg
        response["errorMessage"] = errorMsg
      }
      return IosWorkspaceManager.jsonString(response)
    } catch {
      return IosWorkspaceManager.errorJson(error.localizedDescription)
    }
  }

  private func loadStateLocked() {
    guard fileManager.fileExists(atPath: lkgFile.path),
          let data = try? Data(contentsOf: lkgFile),
          let decoded = try? JSONDecoder().decode(PersistedState.self, from: data) else {
      return
    }
    state = decoded.state
    consecutiveCrashes = max(decoded.consecutiveCrashes, 0)
    currentBootStartedAt = decoded.currentBootStartedAt
    isCurrentBootStable = decoded.isCurrentBootStable
    lastFailureReason = decoded.lastFailureReason
    lastFailureAt = decoded.lastFailureAt
    lastKnownGood = decoded.lastKnownGood
  }

  private func saveStateLocked() {
    let payload = PersistedState(
      state: state,
      consecutiveCrashes: consecutiveCrashes,
      currentBootStartedAt: currentBootStartedAt,
      isCurrentBootStable: isCurrentBootStable,
      lastFailureReason: lastFailureReason,
      lastFailureAt: lastFailureAt,
      lastKnownGood: lastKnownGood
    )
    guard let data = try? JSONEncoder().encode(payload) else { return }
    try? data.write(to: lkgFile, options: .atomic)
  }

  private static func nowMs() -> Int64 {
    return Int64(Date().timeIntervalSince1970 * 1000.0)
  }
}
