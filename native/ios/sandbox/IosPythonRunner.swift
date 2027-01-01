// Copyright 2027 JarvisAI Contributors
// Licensed under the Apache License, Version 2.0

import Foundation

/// Phase 2 native CPython 3.12 runner backed by BeeWare `Python.xcframework` (PSF-2.0).
/// Intercepts `SystemExit` cleanly inside Python so scripts cannot terminate the iOS App process.
final class IosPythonRunner: SandboxExternalCommandProvider {
  let providerId = "ios-python3"

  private let initLock = NSLock()
  private var initAttempted = false
  private var initialized = false
  private var initError: String?

  func canHandle(commandName: String) -> Bool {
    return commandName == "python3" || commandName == "python"
  }

  func ensureInitialized() -> (ok: Bool, error: String?) {
    initLock.lock()
    defer { initLock.unlock() }
    if initAttempted {
      return (initialized, initError)
    }
    initAttempted = true

    guard IosPythonBridgeIsAvailable() else {
      initialized = false
      initError = "Python.xcframework is not linked in this build."
      return (false, initError)
    }

    guard let resourceRoot = Bundle.main.resourceURL else {
      initialized = false
      initError = "Unable to locate App Bundle resource directory."
      return (false, initError)
    }

    let pythonHome = resourceRoot.appendingPathComponent("python-stdlib")
    guard FileManager.default.fileExists(atPath: pythonHome.appendingPathComponent("lib/python3.12").path) else {
      initialized = false
      initError = "Missing bundled python-stdlib/lib/python3.12 resource."
      return (false, initError)
    }

    let dynloadURL = pythonHome.appendingPathComponent("lib/python3.12/lib-dynload")
    let dynloadPath = FileManager.default.fileExists(atPath: dynloadURL.path) ? dynloadURL.path : nil

    var bridgeErr: NSError?
    let ok = IosPythonBridgeInitialize(pythonHome.path, dynloadPath, &bridgeErr)
    if ok {
      initialized = true
      initError = nil
      return (true, nil)
    } else {
      initialized = false
      initError = bridgeErr?.localizedDescription ?? "Python initialization failed."
      return (false, initError)
    }
  }

  func runtimeVersion(for commandName: String) -> String? {
    guard canHandle(commandName: commandName) else { return nil }
    let status = ensureInitialized()
    guard status.ok else { return nil }
    return IosPythonBridgeVersionString()
  }

  func execute(
    commandName: String,
    args: [String],
    cwd: URL,
    workspaceRoot: URL,
    env: [String: String],
    shouldStop: @escaping () -> Bool,
    onStdout: @escaping (String) -> Void,
    onStderr: @escaping (String) -> Void
  ) -> Int32 {
    let status = ensureInitialized()
    guard status.ok else {
      onStderr("\(commandName): \(status.error ?? "Python runtime unavailable")\n")
      return 127
    }

    // Reject obvious workspace escape on script path when positional script argument is passed.
    if let first = args.first, !first.hasPrefix("-") {
      let candidate = first.hasPrefix("/")
        ? URL(fileURLWithPath: first).standardizedFileURL
        : cwd.appendingPathComponent(first).standardizedFileURL
      let rootPath = workspaceRoot.standardizedFileURL.path
      if candidate.path != rootPath && !candidate.path.hasPrefix(rootPath + "/") {
        onStderr("\(commandName): access denied outside workspace: \(first)\n")
        return 1
      }
    }

    let rc = IosPythonBridgeExecute(
      args,
      cwd.path,
      env,
      { shouldStop() },
      { chunk in onStdout(chunk) },
      { chunk in onStderr(chunk) }
    )
    return Int32(rc)
  }
}
