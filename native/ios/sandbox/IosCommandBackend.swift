// Copyright 2027 JarvisAI Contributors
// Licensed under the Apache License, Version 2.0

import Foundation
import JavaScriptCore

/// Execution result returned by any `SandboxCommandBackend`.
struct SandboxCommandOutcome {
  let exitCode: Int32
  let durationMs: Int64
  let timedOut: Bool
  let cancelled: Bool
  let errorMessage: String?
}

/// Extension point for Phase 2 native backends (e.g., ios_system, Python3.xcframework, libgit2.xcframework).
protocol SandboxExternalCommandProvider: AnyObject {
  var providerId: String { get }
  func canHandle(commandName: String) -> Bool
  func runtimeVersion(for commandName: String) -> String?
  func execute(
    commandName: String,
    args: [String],
    cwd: URL,
    workspaceRoot: URL,
    env: [String: String],
    shouldStop: @escaping () -> Bool,
    onStdout: @escaping (String) -> Void,
    onStderr: @escaping (String) -> Void
  ) -> Int32
}

extension SandboxExternalCommandProvider {
  func runtimeVersion(for commandName: String) -> String? {
    return providerId
  }
}

/// Extensible command execution backend protocol for the iOS native sandbox.
protocol SandboxCommandBackend: AnyObject {
  var backendId: String { get }
  func runtimeVersions() -> [String: String]
  func registerProvider(_ provider: SandboxExternalCommandProvider)
  func execute(
    requestId: String,
    command: String,
    workspaceRoot: URL,
    relativeCwd: String,
    timeoutMs: Int,
    extraEnv: [String: String],
    onLog: @escaping (_ stream: String, _ chunk: String) -> Void
  ) -> SandboxCommandOutcome
  func cancel(requestId: String) -> Bool
}

/// Thread-safe combined stdout/stderr byte limiter (256 KB default), aligned with Android OutputLimiter.kt.
final class IosOutputLimiter {
  static let maxOutputBytes = 256 * 1024
  static let truncationNotice = "\n[output truncated at 256 KB]\n"

  private let maxBytes: Int
  private let lock = NSLock()
  private var totalBytes = 0
  private var truncated = false

  init(maxBytes: Int = IosOutputLimiter.maxOutputBytes) {
    self.maxBytes = maxBytes
  }

  func consume(_ chunk: String) -> String? {
    lock.lock()
    defer { lock.unlock() }
    if truncated { return nil }
    if chunk.isEmpty { return "" }
    let bytes = Array(chunk.utf8)
    if totalBytes + bytes.count <= maxBytes {
      totalBytes += bytes.count
      return chunk
    }
    let remaining = max(maxBytes - totalBytes, 0)
    totalBytes = maxBytes
    truncated = true
    return Self.truncateUtf8(bytes, maxLen: remaining) + Self.truncationNotice
  }

  private static func truncateUtf8(_ bytes: [UInt8], maxLen: Int) -> String {
    if maxLen <= 0 { return "" }
    var end = min(maxLen, bytes.count)
    while end < bytes.count && end > 0 && (bytes[end] & 0xC0) == 0x80 {
      end -= 1
    }
    if end > 0 && end == maxLen {
      var start = end - 1
      while start > 0 && (bytes[start] & 0xC0) == 0x80 {
        start -= 1
      }
      let lead = bytes[start]
      let seqLen: Int
      if lead < 0x80 {
        seqLen = 1
      } else if (lead & 0xE0) == 0xC0 {
        seqLen = 2
      } else if (lead & 0xF0) == 0xE0 {
        seqLen = 3
      } else if (lead & 0xF8) == 0xF0 {
        seqLen = 4
      } else {
        seqLen = 1
      }
      if start + seqLen > end {
        end = start
      }
    }
    return String(bytes: bytes[0..<end], encoding: .utf8) ?? ""
  }
}

/// Phase 1 built-in command backend for iOS:
/// - Lightweight POSIX-like shell parser and builtins scoped strictly to the active workspace.
/// - Native `JavaScriptCore` (`JSContext`) runtime for `node` / `js` scripts with jailed `fs` & `path`.
/// - Structured non-crashing `pending-phase2` responses for `python3` and `git`.
final class IosBuiltinCommandBackend: SandboxCommandBackend {
  static let defaultTimeoutMs = 60_000
  static let maxTimeoutMs = 300_000
  static let maxCommandLength = 65_536
  static let nodeRuntimeVersion = "JSC (iOS Native)"
  static let pendingPhase2Version = "pending-phase2"

  private static let blockedEnvKeys: Set<String> = [
    "DYLD_INSERT_LIBRARIES",
    "DYLD_LIBRARY_PATH",
    "LD_PRELOAD",
    "LD_LIBRARY_PATH",
  ]

  private final class ExecutionToken {
    private let lock = NSLock()
    private var _cancelled = false
    private var _timedOut = false

    var isCancelled: Bool {
      lock.lock(); defer { lock.unlock() }; return _cancelled
    }
    var isTimedOut: Bool {
      lock.lock(); defer { lock.unlock() }; return _timedOut
    }
    var shouldStop: Bool {
      lock.lock(); defer { lock.unlock() }; return _cancelled || _timedOut
    }
    func cancel() {
      lock.lock(); defer { lock.unlock() }; _cancelled = true
    }
    func markTimedOut() {
      lock.lock(); defer { lock.unlock() }; _timedOut = true
    }
  }

  private struct ShellSegment {
    var tokens: [String]
    var redirectPath: String?
    var redirectAppend: Bool
    var suppressStderr: Bool
    var mergeStderrToStdout: Bool
    var nextOperator: ChainOperator
  }

  private enum ChainOperator {
    case end
    case always // ;
    case and    // &&
    case or     // ||
  }

  let backendId = "ios-builtin-phase1"
  private let workspaceManager: IosWorkspaceManager
  private let fileManager: FileManager
  private let executionQueue = DispatchQueue(label: "com.jarvisai.sandbox.ios.exec", attributes: .concurrent)

  private let stateLock = NSLock()
  private var activeTokens: [String: ExecutionToken] = [:]
  private var externalProviders: [SandboxExternalCommandProvider] = []

  init(workspaceManager: IosWorkspaceManager, fileManager: FileManager = .default) {
    self.workspaceManager = workspaceManager
    self.fileManager = fileManager
  }

  func runtimeVersions() -> [String: String] {
    var versions: [String: String] = [
      "node": Self.nodeRuntimeVersion,
      "python3": Self.pendingPhase2Version,
      "git": Self.pendingPhase2Version,
    ]
    stateLock.lock()
    let providers = externalProviders
    stateLock.unlock()
    for provider in providers {
      if provider.canHandle(commandName: "python3"),
         let ver = provider.runtimeVersion(for: "python3"),
         !ver.isEmpty {
        versions["python3"] = ver
      }
      if provider.canHandle(commandName: "git"),
         let ver = provider.runtimeVersion(for: "git"),
         !ver.isEmpty {
        versions["git"] = ver
      }
    }
    return versions
  }

  func registerProvider(_ provider: SandboxExternalCommandProvider) {
    stateLock.lock()
    defer { stateLock.unlock() }
    externalProviders.removeAll { $0.providerId == provider.providerId }
    externalProviders.append(provider)
  }

  func cancel(requestId: String) -> Bool {
    stateLock.lock()
    let token = activeTokens[requestId]
    stateLock.unlock()
    guard let token = token else { return false }
    token.cancel()
    return true
  }

  func execute(
    requestId: String,
    command: String,
    workspaceRoot: URL,
    relativeCwd: String,
    timeoutMs: Int,
    extraEnv: [String: String],
    onLog: @escaping (_ stream: String, _ chunk: String) -> Void
  ) -> SandboxCommandOutcome {
    let startMs = Self.nowMs()
    let trimmed = command.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty {
      return SandboxCommandOutcome(exitCode: -1, durationMs: 0, timedOut: false, cancelled: false, errorMessage: "Command cannot be empty")
    }
    if trimmed.count > Self.maxCommandLength {
      return SandboxCommandOutcome(exitCode: -1, durationMs: 0, timedOut: false, cancelled: false, errorMessage: "Command exceeds \(Self.maxCommandLength) characters")
    }

    let clampedTimeout = timeoutMs > 0 ? min(timeoutMs, Self.maxTimeoutMs) : Self.defaultTimeoutMs
    let token = ExecutionToken()
    let limiter = IosOutputLimiter()
    let logLock = NSLock()
    let emit: (String, String) -> Void = { stream, raw in
      guard !raw.isEmpty else { return }
      logLock.lock()
      let allowed = limiter.consume(raw)
      logLock.unlock()
      if let allowed = allowed, !allowed.isEmpty {
        onLog(stream, allowed)
      }
    }

    var env: [String: String] = [
      "HOME": "/workspace",
      "TERM": "xterm-256color",
      "PATH": "/usr/local/bin:/usr/bin:/bin",
      "LANG": "C.UTF-8",
      "JARVIS_SANDBOX_PLATFORM": "ios",
      "JARVIS_SANDBOX_BACKEND": backendId,
    ]
    for (k, v) in extraEnv where !Self.blockedEnvKeys.contains(k) && !v.contains("\0") {
      env[k] = v
    }

    stateLock.lock()
    activeTokens[requestId] = token
    stateLock.unlock()

    let semaphore = DispatchSemaphore(value: 0)
    var workerExitCode: Int32 = -1
    var workerError: String?

    executionQueue.async { [weak self] in
      defer { semaphore.signal() }
      guard let self = self else {
        workerError = "Sandbox backend deallocated"
        return
      }
      do {
        let initialCwd = try self.workspaceManager.resolveSafePath(
          in: workspaceRoot,
          relativePath: relativeCwd,
          allowRoot: true
        )
        let (code, err) = self.runChain(
          command: trimmed,
          workspaceRoot: workspaceRoot,
          initialCwd: initialCwd,
          env: &env,
          token: token,
          emit: emit
        )
        workerExitCode = code
        workerError = err
      } catch {
        let msg = "\(error.localizedDescription)\n"
        emit("stderr", msg)
        workerExitCode = 1
        workerError = error.localizedDescription
      }
    }

    let waitResult = semaphore.wait(timeout: .now() + .milliseconds(clampedTimeout))
    stateLock.lock()
    activeTokens.removeValue(forKey: requestId)
    stateLock.unlock()

    let durationMs = max(Self.nowMs() - startMs, 0)
    if waitResult == .timedOut {
      token.markTimedOut()
      let msg = "Command timed out after \(clampedTimeout)ms"
      return SandboxCommandOutcome(exitCode: -1, durationMs: durationMs, timedOut: true, cancelled: false, errorMessage: msg)
    }

    if token.isCancelled {
      return SandboxCommandOutcome(exitCode: -1, durationMs: durationMs, timedOut: false, cancelled: true, errorMessage: "Command cancelled")
    }

    return SandboxCommandOutcome(
      exitCode: workerExitCode,
      durationMs: durationMs,
      timedOut: false,
      cancelled: false,
      errorMessage: workerError
    )
  }

  // MARK: - Parser & Chain Runner

  private func runChain(
    command: String,
    workspaceRoot: URL,
    initialCwd: URL,
    env: inout [String: String],
    token: ExecutionToken,
    emit: @escaping (String, String) -> Void
  ) -> (Int32, String?) {
    let segments = parseChain(command, env: env)
    var currentCwd = initialCwd
    var lastExit: Int32 = 0
    var lastError: String?
    var prevOp: ChainOperator = .always

    for segment in segments {
      if token.shouldStop {
        return (-1, token.isCancelled ? "Command cancelled" : "Command timed out")
      }
      let shouldRun: Bool
      switch prevOp {
      case .always, .end: shouldRun = true
      case .and: shouldRun = (lastExit == 0)
      case .or: shouldRun = (lastExit != 0)
      }
      prevOp = segment.nextOperator

      guard shouldRun else { continue }
      guard let cmdName = segment.tokens.first, !cmdName.isEmpty else { continue }
      let args = Array(segment.tokens.dropFirst())

      var redirectedStdout = ""
      let outHandler: (String) -> Void
      if segment.redirectPath != nil {
        outHandler = { chunk in redirectedStdout.append(chunk) }
      } else {
        outHandler = { chunk in emit("stdout", chunk) }
      }

      let errHandler: (String) -> Void
      if segment.suppressStderr {
        errHandler = { _ in }
      } else if segment.mergeStderrToStdout {
        errHandler = outHandler
      } else {
        errHandler = { chunk in emit("stderr", chunk) }
      }

      let (code, errMsg, nextCwd) = executeSingle(
        commandName: cmdName,
        args: args,
        workspaceRoot: workspaceRoot,
        cwd: currentCwd,
        env: &env,
        token: token,
        onStdout: outHandler,
        onStderr: errHandler
      )
      currentCwd = nextCwd
      lastExit = code
      lastError = errMsg

      if let redirectPath = segment.redirectPath {
        do {
          let target = try resolveFromCwd(redirectPath, cwd: currentCwd, workspaceRoot: workspaceRoot, allowRoot: false)
          let parent = target.deletingLastPathComponent()
          try workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: parent, allowRoot: true)
          if !fileManager.fileExists(atPath: parent.path) {
            try fileManager.createDirectory(at: parent, withIntermediateDirectories: true)
          }
          try workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: target, allowRoot: false)
          let data = Data(redirectedStdout.utf8)
          if segment.redirectAppend && fileManager.fileExists(atPath: target.path) {
            let handle = try FileHandle(forWritingTo: target)
            defer { try? handle.close() }
            try handle.seekToEnd()
            try handle.write(contentsOf: data)
          } else {
            try data.write(to: target, options: .atomic)
          }
        } catch {
          errHandler("redirect: \(error.localizedDescription)\n")
          lastExit = 1
          lastError = error.localizedDescription
        }
      }
    }

    return (lastExit, lastError)
  }

  private func parseChain(_ input: String, env: [String: String]) -> [ShellSegment] {
    var segments: [ShellSegment] = []
    var currentTokens: [String] = []
    var current = ""
    var inToken = false
    var inSingle = false
    var inDouble = false
    var redirectPath: String?
    var redirectAppend = false
    var expectRedirectTarget = false
    var suppressStderr = false
    var mergeStderr = false

    func flushToken() {
      guard inToken else { return }
      if expectRedirectTarget {
        if current == "/dev/null" {
          suppressStderr = true
        } else {
          redirectPath = current
        }
        expectRedirectTarget = false
      } else if current == "2>/dev/null" {
        suppressStderr = true
      } else if current == "2>&1" {
        mergeStderr = true
      } else {
        currentTokens.append(current)
      }
      current = ""
      inToken = false
    }

    func flushSegment(_ op: ChainOperator) {
      flushToken()
      if !currentTokens.isEmpty {
        segments.append(ShellSegment(
          tokens: currentTokens,
          redirectPath: redirectPath,
          redirectAppend: redirectAppend,
          suppressStderr: suppressStderr,
          mergeStderrToStdout: mergeStderr,
          nextOperator: op
        ))
      }
      currentTokens = []
      redirectPath = nil
      redirectAppend = false
      expectRedirectTarget = false
      suppressStderr = false
      mergeStderr = false
    }

    let chars = Array(input)
    var i = 0
    while i < chars.count {
      let c = chars[i]
      if inSingle {
        if c == "'" {
          inSingle = false
        } else {
          current.append(c)
        }
        i += 1
        continue
      }

      if c == "\\" && i + 1 < chars.count {
        inToken = true
        current.append(chars[i + 1])
        i += 2
        continue
      }

      if inDouble {
        if c == "\"" {
          inDouble = false
        } else if c == "$" {
          let (expanded, consumed) = expandVariable(chars, startIndex: i, env: env)
          current.append(expanded)
          i += consumed
          continue
        } else {
          current.append(c)
        }
        i += 1
        continue
      }

      if c == "'" {
        inToken = true
        inSingle = true
        i += 1
        continue
      }
      if c == "\"" {
        inToken = true
        inDouble = true
        i += 1
        continue
      }
      if c == "$" {
        inToken = true
        let (expanded, consumed) = expandVariable(chars, startIndex: i, env: env)
        current.append(expanded)
        i += consumed
        continue
      }
      if c == ";" {
        flushSegment(.always)
        i += 1
        continue
      }
      if c == "&" && i + 1 < chars.count && chars[i + 1] == "&" {
        flushSegment(.and)
        i += 2
        continue
      }
      if c == "|" && i + 1 < chars.count && chars[i + 1] == "|" {
        flushSegment(.or)
        i += 2
        continue
      }
      if c == ">" {
        if current == "2" {
          current = ""
          inToken = false
          // Check 2>/dev/null or 2>&1
          let rest = String(chars[(i + 1)...]).trimmingCharacters(in: .whitespaces)
          if rest.hasPrefix("&1") {
            mergeStderr = true
            i += 3
            continue
          }
          expectRedirectTarget = true
          i += 1
          continue
        }
        flushToken()
        if i + 1 < chars.count && chars[i + 1] == ">" {
          redirectAppend = true
          i += 2
        } else {
          redirectAppend = false
          i += 1
        }
        expectRedirectTarget = true
        continue
      }
      if c == " " || c == "\t" || c == "\n" || c == "\r" {
        flushToken()
        i += 1
        continue
      }

      inToken = true
      current.append(c)
      i += 1
    }

    flushSegment(.end)
    return segments
  }

  private func expandVariable(_ chars: [Character], startIndex: Int, env: [String: String]) -> (String, Int) {
    let nextIdx = startIndex + 1
    guard nextIdx < chars.count else { return ("$", 1) }

    if chars[nextIdx] == "{" {
      var j = nextIdx + 1
      var name = ""
      while j < chars.count && chars[j] != "}" {
        name.append(chars[j])
        j += 1
      }
      if j < chars.count && chars[j] == "}" {
        return (env[name] ?? "", (j - startIndex) + 1)
      }
      return ("${\(name)", j - startIndex)
    }

    var j = nextIdx
    var name = ""
    while j < chars.count && (chars[j].isLetter || chars[j].isNumber || chars[j] == "_") {
      name.append(chars[j])
      j += 1
    }
    if name.isEmpty { return ("$", 1) }
    return (env[name] ?? "", j - startIndex)
  }

  // MARK: - Command Dispatch

  private func executeSingle(
    commandName: String,
    args: [String],
    workspaceRoot: URL,
    cwd: URL,
    env: inout [String: String],
    token: ExecutionToken,
    onStdout: @escaping (String) -> Void,
    onStderr: @escaping (String) -> Void
  ) -> (exitCode: Int32, errorMessage: String?, nextCwd: URL) {
    // Allow Phase 2 registered external providers to intercept first.
    stateLock.lock()
    let providers = externalProviders
    stateLock.unlock()
    for provider in providers where provider.canHandle(commandName: commandName) {
      let code = provider.execute(
        commandName: commandName,
        args: args,
        cwd: cwd,
        workspaceRoot: workspaceRoot,
        env: env,
        shouldStop: { token.shouldStop },
        onStdout: onStdout,
        onStderr: onStderr
      )
      return (code, code == 0 ? nil : "Exited with code \(code)", cwd)
    }

    switch commandName {
    case "true":
      return (0, nil, cwd)
    case "false":
      return (1, nil, cwd)
    case "pwd":
      let rel = workspaceManager.relativePath(from: workspaceRoot, to: cwd)
      onStdout(rel.isEmpty ? "/workspace\n" : "/workspace/\(rel)\n")
      return (0, nil, cwd)
    case "cd":
      let targetArg = args.first ?? "/workspace"
      do {
        let next = try resolveFromCwd(targetArg, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: true)
        var isDir: ObjCBool = false
        guard fileManager.fileExists(atPath: next.path, isDirectory: &isDir), isDir.boolValue else {
          onStderr("cd: \(targetArg): No such directory\n")
          return (1, "No such directory", cwd)
        }
        return (0, nil, next)
      } catch {
        onStderr("cd: \(error.localizedDescription)\n")
        return (1, error.localizedDescription, cwd)
      }
    case "echo":
      return (execEcho(args, onStdout: onStdout), nil, cwd)
    case "ls":
      let code = execLs(args, cwd: cwd, workspaceRoot: workspaceRoot, onStdout: onStdout, onStderr: onStderr)
      return (code, code == 0 ? nil : "ls failed", cwd)
    case "cat":
      let code = execCat(args, cwd: cwd, workspaceRoot: workspaceRoot, token: token, onStdout: onStdout, onStderr: onStderr)
      return (code, code == 0 ? nil : "cat failed", cwd)
    case "mkdir":
      let code = execMkdir(args, cwd: cwd, workspaceRoot: workspaceRoot, onStderr: onStderr)
      return (code, code == 0 ? nil : "mkdir failed", cwd)
    case "rm":
      let code = execRm(args, cwd: cwd, workspaceRoot: workspaceRoot, onStderr: onStderr)
      return (code, code == 0 ? nil : "rm failed", cwd)
    case "cp":
      let code = execCp(args, cwd: cwd, workspaceRoot: workspaceRoot, onStderr: onStderr)
      return (code, code == 0 ? nil : "cp failed", cwd)
    case "mv":
      let code = execMv(args, cwd: cwd, workspaceRoot: workspaceRoot, onStderr: onStderr)
      return (code, code == 0 ? nil : "mv failed", cwd)
    case "touch":
      let code = execTouch(args, cwd: cwd, workspaceRoot: workspaceRoot, onStderr: onStderr)
      return (code, code == 0 ? nil : "touch failed", cwd)
    case "head":
      let code = execHeadTail(args, isHead: true, cwd: cwd, workspaceRoot: workspaceRoot, onStdout: onStdout, onStderr: onStderr)
      return (code, code == 0 ? nil : "head failed", cwd)
    case "tail":
      let code = execHeadTail(args, isHead: false, cwd: cwd, workspaceRoot: workspaceRoot, onStdout: onStdout, onStderr: onStderr)
      return (code, code == 0 ? nil : "tail failed", cwd)
    case "wc":
      let code = execWc(args, cwd: cwd, workspaceRoot: workspaceRoot, onStdout: onStdout, onStderr: onStderr)
      return (code, code == 0 ? nil : "wc failed", cwd)
    case "grep":
      let code = execGrep(args, cwd: cwd, workspaceRoot: workspaceRoot, token: token, onStdout: onStdout, onStderr: onStderr)
      return (code, code == 0 ? nil : "grep exited with \(code)", cwd)
    case "find":
      let code = execFind(args, cwd: cwd, workspaceRoot: workspaceRoot, token: token, onStdout: onStdout, onStderr: onStderr)
      return (code, code == 0 ? nil : "find failed", cwd)
    case "env":
      for (k, v) in env.sorted(by: { $0.key < $1.key }) {
        onStdout("\(k)=\(v)\n")
      }
      return (0, nil, cwd)
    case "export":
      for arg in args {
        let parts = arg.split(separator: "=", maxSplits: 1).map(String.init)
        if parts.count == 2, !Self.blockedEnvKeys.contains(parts[0]) {
          env[parts[0]] = parts[1]
        }
      }
      return (0, nil, cwd)
    case "uname":
      let code = execUname(args, onStdout: onStdout)
      return (code, nil, cwd)
    case "which":
      let code = execWhich(args, onStdout: onStdout, onStderr: onStderr)
      return (code, code == 0 ? nil : "command not found", cwd)
    case "node", "js":
      let (code, err) = execJavaScriptCore(
        args: args,
        cwd: cwd,
        workspaceRoot: workspaceRoot,
        env: env,
        token: token,
        onStdout: onStdout,
        onStderr: onStderr
      )
      return (code, err, cwd)
    case "python3", "python", "pip", "pip3":
      let msg = "[iOS Sandbox Phase 1] '\(commandName)' is pending-phase2 (planned via Python3.xcframework). Available now: node/js (JavaScriptCore) and built-in shell commands (pwd, ls, cat, echo, mkdir, rm, cp, mv, touch, head, tail, wc, grep, find, env, uname, which).\n"
      onStderr(msg)
      return (127, "pending-phase2: \(commandName)", cwd)
    case "git":
      let msg = "[iOS Sandbox Phase 1] 'git' is pending-phase2 (planned via libgit2.xcframework / ios_system). Available now: node/js (JavaScriptCore) and built-in shell commands.\n"
      onStderr(msg)
      return (127, "pending-phase2: git", cwd)
    default:
      let msg = "\(commandName): command not found in iOS Sandbox Phase 1 (built-in shell + JavaScriptCore).\n"
      onStderr(msg)
      return (127, "command not found: \(commandName)", cwd)
    }
  }

  // MARK: - Builtin Commands

  private func execEcho(_ args: [String], onStdout: (String) -> Void) -> Int32 {
    var noNewline = false
    var interpretEscapes = false
    var start = 0
    while start < args.count {
      let arg = args[start]
      if arg == "-n" {
        noNewline = true
        start += 1
      } else if arg == "-e" {
        interpretEscapes = true
        start += 1
      } else if arg == "-ne" || arg == "-en" {
        noNewline = true
        interpretEscapes = true
        start += 1
      } else {
        break
      }
    }
    var out = args[start...].joined(separator: " ")
    if interpretEscapes {
      out = out
        .replacingOccurrences(of: "\\n", with: "\n")
        .replacingOccurrences(of: "\\t", with: "\t")
        .replacingOccurrences(of: "\\r", with: "\r")
        .replacingOccurrences(of: "\\\\", with: "\\")
    }
    onStdout(noNewline ? out : out + "\n")
    return 0
  }

  private func execLs(
    _ args: [String],
    cwd: URL,
    workspaceRoot: URL,
    onStdout: (String) -> Void,
    onStderr: (String) -> Void
  ) -> Int32 {
    var showAll = false
    var longFormat = false
    var paths: [String] = []

    for arg in args {
      if arg.hasPrefix("-") && arg.count > 1 {
        for flag in arg.dropFirst() {
          if flag == "a" { showAll = true }
          if flag == "l" { longFormat = true }
        }
      } else {
        paths.append(arg)
      }
    }
    if paths.isEmpty { paths = ["."] }

    var exitCode: Int32 = 0
    for p in paths {
      do {
        let target = try resolveFromCwd(p, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: true)
        var isDir: ObjCBool = false
        guard fileManager.fileExists(atPath: target.path, isDirectory: &isDir) else {
          onStderr("ls: \(p): No such file or directory\n")
          exitCode = 1
          continue
        }
        if !isDir.boolValue {
          onStdout(formatLsEntry(target, isDir: false, longFormat: longFormat) + "\n")
          continue
        }
        let items = (try fileManager.contentsOfDirectory(at: target, includingPropertiesForKeys: [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey]))
          .filter { showAll || !$0.lastPathComponent.hasPrefix(".") }
          .filter { workspaceManager.isInsideRoot(root: workspaceRoot, target: $0) }
          .sorted { $0.lastPathComponent.lowercased() < $1.lastPathComponent.lowercased() }

        if paths.count > 1 {
          onStdout("\(p):\n")
        }
        for item in items {
          var itemDir: ObjCBool = false
          fileManager.fileExists(atPath: item.path, isDirectory: &itemDir)
          onStdout(formatLsEntry(item, isDir: itemDir.boolValue, longFormat: longFormat) + "\n")
        }
      } catch {
        onStderr("ls: \(error.localizedDescription)\n")
        exitCode = 1
      }
    }
    return exitCode
  }

  private func formatLsEntry(_ url: URL, isDir: Bool, longFormat: Bool) -> String {
    guard longFormat else { return url.lastPathComponent }
    let attrs = try? fileManager.attributesOfItem(atPath: url.path)
    let size = isDir ? 0 : ((attrs?[.size] as? NSNumber)?.intValue ?? 0)
    let date = (attrs?[.modificationDate] as? Date) ?? Date(timeIntervalSince1970: 0)
    let fmt = DateFormatter()
    fmt.locale = Locale(identifier: "en_US_POSIX")
    fmt.dateFormat = "MMM dd HH:mm"
    let perm = isDir ? "drwxr-xr-x" : "-rw-r--r--"
    return String(format: "%@ %8d %@ %@", perm, size, fmt.string(from: date), url.lastPathComponent)
  }

  private func execCat(
    _ args: [String],
    cwd: URL,
    workspaceRoot: URL,
    token: ExecutionToken,
    onStdout: (String) -> Void,
    onStderr: (String) -> Void
  ) -> Int32 {
    guard !args.isEmpty else {
      onStderr("cat: missing file operand\n")
      return 1
    }
    var exitCode: Int32 = 0
    for p in args {
      if token.shouldStop { return -1 }
      do {
        let target = try resolveFromCwd(p, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
        var isDir: ObjCBool = false
        guard fileManager.fileExists(atPath: target.path, isDirectory: &isDir) else {
          onStderr("cat: \(p): No such file or directory\n")
          exitCode = 1
          continue
        }
        if isDir.boolValue {
          onStderr("cat: \(p): Is a directory\n")
          exitCode = 1
          continue
        }
        let data = try Data(contentsOf: target)
        onStdout(String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self))
      } catch {
        onStderr("cat: \(error.localizedDescription)\n")
        exitCode = 1
      }
    }
    return exitCode
  }

  private func execMkdir(_ args: [String], cwd: URL, workspaceRoot: URL, onStderr: (String) -> Void) -> Int32 {
    let parents = args.contains("-p")
    let paths = args.filter { $0 != "-p" }
    guard !paths.isEmpty else {
      onStderr("mkdir: missing operand\n")
      return 1
    }
    var exitCode: Int32 = 0
    for p in paths {
      do {
        let target = try resolveFromCwd(p, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
        try fileManager.createDirectory(at: target, withIntermediateDirectories: parents)
      } catch {
        onStderr("mkdir: \(p): \(error.localizedDescription)\n")
        exitCode = 1
      }
    }
    return exitCode
  }

  private func execRm(_ args: [String], cwd: URL, workspaceRoot: URL, onStderr: (String) -> Void) -> Int32 {
    var recursive = false
    var force = false
    var paths: [String] = []
    for arg in args {
      if arg.hasPrefix("-") && arg.count > 1 {
        for flag in arg.dropFirst() {
          if flag == "r" || flag == "R" { recursive = true }
          if flag == "f" { force = true }
        }
      } else {
        paths.append(arg)
      }
    }
    guard !paths.isEmpty else {
      if force { return 0 }
      onStderr("rm: missing operand\n")
      return 1
    }
    var exitCode: Int32 = 0
    for p in paths {
      do {
        let target = try resolveFromCwd(p, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
        var isDir: ObjCBool = false
        guard fileManager.fileExists(atPath: target.path, isDirectory: &isDir) else {
          if !force {
            onStderr("rm: \(p): No such file or directory\n")
            exitCode = 1
          }
          continue
        }
        if isDir.boolValue && !recursive {
          onStderr("rm: \(p): is a directory\n")
          exitCode = 1
          continue
        }
        try fileManager.removeItem(at: target)
      } catch {
        if !force {
          onStderr("rm: \(p): \(error.localizedDescription)\n")
          exitCode = 1
        }
      }
    }
    return exitCode
  }

  private func execCp(_ args: [String], cwd: URL, workspaceRoot: URL, onStderr: (String) -> Void) -> Int32 {
    var recursive = false
    var paths: [String] = []
    for arg in args {
      if arg.hasPrefix("-") && arg.count > 1 {
        if arg.contains("r") || arg.contains("R") { recursive = true }
      } else {
        paths.append(arg)
      }
    }
    guard paths.count >= 2 else {
      onStderr("cp: missing file operand\n")
      return 1
    }
    do {
      let src = try resolveFromCwd(paths[0], cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
      var dst = try resolveFromCwd(paths[1], cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: true)
      var srcIsDir: ObjCBool = false
      guard fileManager.fileExists(atPath: src.path, isDirectory: &srcIsDir) else {
        onStderr("cp: \(paths[0]): No such file or directory\n")
        return 1
      }
      if srcIsDir.boolValue && !recursive {
        onStderr("cp: -r not specified; omitting directory '\(paths[0])'\n")
        return 1
      }
      var dstIsDir: ObjCBool = false
      if fileManager.fileExists(atPath: dst.path, isDirectory: &dstIsDir), dstIsDir.boolValue {
        dst = dst.appendingPathComponent(src.lastPathComponent)
      }
      try workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: dst, allowRoot: false)
      if fileManager.fileExists(atPath: dst.path) {
        try fileManager.removeItem(at: dst)
      }
      try fileManager.copyItem(at: src, to: dst)
      return 0
    } catch {
      onStderr("cp: \(error.localizedDescription)\n")
      return 1
    }
  }

  private func execMv(_ args: [String], cwd: URL, workspaceRoot: URL, onStderr: (String) -> Void) -> Int32 {
    let paths = args.filter { !$0.hasPrefix("-") }
    guard paths.count >= 2 else {
      onStderr("mv: missing file operand\n")
      return 1
    }
    do {
      let src = try resolveFromCwd(paths[0], cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
      var dst = try resolveFromCwd(paths[1], cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: true)
      guard fileManager.fileExists(atPath: src.path) else {
        onStderr("mv: \(paths[0]): No such file or directory\n")
        return 1
      }
      var dstIsDir: ObjCBool = false
      if fileManager.fileExists(atPath: dst.path, isDirectory: &dstIsDir), dstIsDir.boolValue {
        dst = dst.appendingPathComponent(src.lastPathComponent)
      }
      try workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: dst, allowRoot: false)
      if fileManager.fileExists(atPath: dst.path) {
        try fileManager.removeItem(at: dst)
      }
      try fileManager.moveItem(at: src, to: dst)
      return 0
    } catch {
      onStderr("mv: \(error.localizedDescription)\n")
      return 1
    }
  }

  private func execTouch(_ args: [String], cwd: URL, workspaceRoot: URL, onStderr: (String) -> Void) -> Int32 {
    guard !args.isEmpty else {
      onStderr("touch: missing file operand\n")
      return 1
    }
    var exitCode: Int32 = 0
    for p in args {
      do {
        let target = try resolveFromCwd(p, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
        if fileManager.fileExists(atPath: target.path) {
          try fileManager.setAttributes([.modificationDate: Date()], ofItemAtPath: target.path)
        } else {
          let parent = target.deletingLastPathComponent()
          try workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: parent, allowRoot: true)
          if !fileManager.fileExists(atPath: parent.path) {
            try fileManager.createDirectory(at: parent, withIntermediateDirectories: true)
          }
          fileManager.createFile(atPath: target.path, contents: Data())
        }
      } catch {
        onStderr("touch: \(p): \(error.localizedDescription)\n")
        exitCode = 1
      }
    }
    return exitCode
  }

  private func execHeadTail(
    _ args: [String],
    isHead: Bool,
    cwd: URL,
    workspaceRoot: URL,
    onStdout: (String) -> Void,
    onStderr: (String) -> Void
  ) -> Int32 {
    var lineCount = 10
    var files: [String] = []
    var i = 0
    while i < args.count {
      let arg = args[i]
      if arg == "-n", i + 1 < args.count, let n = Int(args[i + 1]) {
        lineCount = max(n, 0)
        i += 2
      } else if arg.hasPrefix("-n"), arg.count > 2, let n = Int(arg.dropFirst(2)) {
        lineCount = max(n, 0)
        i += 1
      } else if arg.hasPrefix("-"), arg.count > 1, let n = Int(arg.dropFirst()) {
        lineCount = max(n, 0)
        i += 1
      } else {
        files.append(arg)
        i += 1
      }
    }
    guard !files.isEmpty else {
      onStderr("\(isHead ? "head" : "tail"): missing file operand\n")
      return 1
    }
    var exitCode: Int32 = 0
    for f in files {
      do {
        let target = try resolveFromCwd(f, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
        let data = try Data(contentsOf: target)
        let text = String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self)
        var lines = text.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
        if lines.last == "" && text.hasSuffix("\n") { lines.removeLast() }
        let selected = isHead ? Array(lines.prefix(lineCount)) : Array(lines.suffix(lineCount))
        if files.count > 1 { onStdout("==> \(f) <==\n") }
        if !selected.isEmpty {
          onStdout(selected.joined(separator: "\n") + "\n")
        }
      } catch {
        onStderr("\(isHead ? "head" : "tail"): \(error.localizedDescription)\n")
        exitCode = 1
      }
    }
    return exitCode
  }

  private func execWc(
    _ args: [String],
    cwd: URL,
    workspaceRoot: URL,
    onStdout: (String) -> Void,
    onStderr: (String) -> Void
  ) -> Int32 {
    var showLines = false
    var showWords = false
    var showBytes = false
    var files: [String] = []
    for arg in args {
      if arg.hasPrefix("-") && arg.count > 1 {
        for flag in arg.dropFirst() {
          if flag == "l" { showLines = true }
          if flag == "w" { showWords = true }
          if flag == "c" { showBytes = true }
        }
      } else {
        files.append(arg)
      }
    }
    if !showLines && !showWords && !showBytes {
      showLines = true; showWords = true; showBytes = true
    }
    guard !files.isEmpty else {
      onStderr("wc: missing file operand\n")
      return 1
    }
    var exitCode: Int32 = 0
    for f in files {
      do {
        let target = try resolveFromCwd(f, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
        let data = try Data(contentsOf: target)
        let text = String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self)
        let lines = data.filter { $0 == 0x0A }.count
        let words = text.split { $0.isWhitespace }.count
        let bytes = data.count
        var parts: [String] = []
        if showLines { parts.append("\(lines)") }
        if showWords { parts.append("\(words)") }
        if showBytes { parts.append("\(bytes)") }
        parts.append(f)
        onStdout(parts.joined(separator: " ") + "\n")
      } catch {
        onStderr("wc: \(error.localizedDescription)\n")
        exitCode = 1
      }
    }
    return exitCode
  }

  private func execGrep(
    _ args: [String],
    cwd: URL,
    workspaceRoot: URL,
    token: ExecutionToken,
    onStdout: (String) -> Void,
    onStderr: (String) -> Void
  ) -> Int32 {
    var ignoreCase = false
    var showLineNum = false
    var recursive = false
    var invert = false
    var countOnly = false
    var filesOnly = false
    var positional: [String] = []

    for arg in args {
      if arg.hasPrefix("-") && arg.count > 1 && positional.isEmpty {
        for flag in arg.dropFirst() {
          if flag == "i" { ignoreCase = true }
          if flag == "n" { showLineNum = true }
          if flag == "r" || flag == "R" { recursive = true }
          if flag == "v" { invert = true }
          if flag == "c" { countOnly = true }
          if flag == "l" { filesOnly = true }
        }
      } else {
        positional.append(arg)
      }
    }

    guard let pattern = positional.first else {
      onStderr("grep: missing pattern\n")
      return 2
    }
    let targets = positional.count > 1 ? Array(positional.dropFirst()) : (recursive ? ["."] : [])
    guard !targets.isEmpty else {
      onStderr("grep: missing file operand\n")
      return 2
    }

    let regexOptions: NSRegularExpression.Options = ignoreCase ? [.caseInsensitive] : []
    let regex = try? NSRegularExpression(pattern: pattern, options: regexOptions)
    let showPrefix = recursive || targets.count > 1
    var foundAny = false

    func searchFile(_ url: URL, displayPath: String) {
      if token.shouldStop { return }
      guard let data = try? Data(contentsOf: url),
            let text = String(data: data, encoding: .utf8) else { return }
      let lines = text.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
      var matchCount = 0
      for (idx, line) in lines.enumerated() {
        let matched: Bool
        if let regex = regex {
          matched = regex.firstMatch(in: line, range: NSRange(location: 0, length: line.utf16.count)) != nil
        } else {
          matched = ignoreCase ? line.lowercased().contains(pattern.lowercased()) : line.contains(pattern)
        }
        let hit = invert ? !matched : matched
        if hit {
          foundAny = true
          matchCount += 1
          if filesOnly {
            onStdout("\(displayPath)\n")
            return
          }
          if !countOnly {
            var lineOut = ""
            if showPrefix { lineOut += "\(displayPath):" }
            if showLineNum { lineOut += "\(idx + 1):" }
            lineOut += "\(line)\n"
            onStdout(lineOut)
          }
        }
      }
      if countOnly {
        onStdout(showPrefix ? "\(displayPath):\(matchCount)\n" : "\(matchCount)\n")
      }
    }

    for t in targets {
      do {
        let resolved = try resolveFromCwd(t, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: true)
        var isDir: ObjCBool = false
        guard fileManager.fileExists(atPath: resolved.path, isDirectory: &isDir) else {
          onStderr("grep: \(t): No such file or directory\n")
          continue
        }
        if isDir.boolValue {
          guard recursive else {
            onStderr("grep: \(t): Is a directory\n")
            continue
          }
          if let enumerator = fileManager.enumerator(at: resolved, includingPropertiesForKeys: [.isRegularFileKey]) {
            for case let file as URL in enumerator {
              if token.shouldStop { return -1 }
              guard workspaceManager.isInsideRoot(root: workspaceRoot, target: file) else { continue }
              var fDir: ObjCBool = false
              if fileManager.fileExists(atPath: file.path, isDirectory: &fDir), !fDir.boolValue {
                let rel = workspaceManager.relativePath(from: cwd, to: file)
                searchFile(file, displayPath: rel.isEmpty ? file.lastPathComponent : rel)
              }
            }
          }
        } else {
          searchFile(resolved, displayPath: t)
        }
      } catch {
        onStderr("grep: \(error.localizedDescription)\n")
      }
    }
    return foundAny ? 0 : 1
  }

  private func execFind(
    _ args: [String],
    cwd: URL,
    workspaceRoot: URL,
    token: ExecutionToken,
    onStdout: (String) -> Void,
    onStderr: (String) -> Void
  ) -> Int32 {
    var rootArg = "."
    var nameRegex: NSRegularExpression?
    var typeFilter: String?
    var maxDepth: Int?
    var i = 0

    if i < args.count && !args[i].hasPrefix("-") {
      rootArg = args[i]
      i += 1
    }

    while i < args.count {
      let arg = args[i]
      if (arg == "-name" || arg == "-iname"), i + 1 < args.count {
        nameRegex = IosWorkspaceFileService.globToRegex(args[i + 1])
        i += 2
      } else if arg == "-type", i + 1 < args.count {
        typeFilter = args[i + 1]
        i += 2
      } else if arg == "-maxdepth", i + 1 < args.count, let d = Int(args[i + 1]) {
        maxDepth = max(d, 0)
        i += 2
      } else {
        i += 1
      }
    }

    do {
      let start = try resolveFromCwd(rootArg, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: true)
      guard fileManager.fileExists(atPath: start.path) else {
        onStderr("find: \(rootArg): No such file or directory\n")
        return 1
      }

      func walk(_ current: URL, depth: Int, display: String) {
        if token.shouldStop { return }
        guard workspaceManager.isInsideRoot(root: workspaceRoot, target: current) else { return }
        var isDir: ObjCBool = false
        fileManager.fileExists(atPath: current.path, isDirectory: &isDir)

        let typeOk: Bool
        switch typeFilter {
        case "f": typeOk = !isDir.boolValue
        case "d": typeOk = isDir.boolValue
        default: typeOk = true
        }

        let nameOk: Bool
        if let regex = nameRegex {
          let name = current.lastPathComponent
          nameOk = regex.firstMatch(in: name, range: NSRange(location: 0, length: name.utf16.count)) != nil
        } else {
          nameOk = true
        }

        if typeOk && nameOk {
          onStdout("\(display)\n")
        }

        if let maxDepth = maxDepth, depth >= maxDepth { return }
        guard isDir.boolValue,
              let children = try? fileManager.contentsOfDirectory(at: current, includingPropertiesForKeys: nil) else {
          return
        }
        for child in children.sorted(by: { $0.lastPathComponent.lowercased() < $1.lastPathComponent.lowercased() }) {
          let nextDisplay = display == "." ? "./\(child.lastPathComponent)" : "\(display)/\(child.lastPathComponent)"
          walk(child, depth: depth + 1, display: nextDisplay)
        }
      }

      walk(start, depth: 0, display: rootArg)
      return 0
    } catch {
      onStderr("find: \(error.localizedDescription)\n")
      return 1
    }
  }

  private func execUname(_ args: [String], onStdout: (String) -> Void) -> Int32 {
    #if arch(arm64)
    let arch = "arm64"
    #elseif arch(x86_64)
    let arch = "x86_64"
    #else
    let arch = "unknown"
    #endif
    let release = ProcessInfo.processInfo.operatingSystemVersionString
    if args.isEmpty || args.contains("-s") {
      onStdout("iOS\n")
    } else if args.contains("-m") {
      onStdout("\(arch)\n")
    } else if args.contains("-r") {
      onStdout("\(release)\n")
    } else {
      onStdout("iOS JarvisSandbox \(release) \(arch)\n")
    }
    return 0
  }

  private func execWhich(_ args: [String], onStdout: (String) -> Void, onStderr: (String) -> Void) -> Int32 {
    let builtins: Set<String> = [
      "pwd", "cd", "ls", "cat", "echo", "mkdir", "rm", "cp", "mv", "touch",
      "head", "tail", "wc", "grep", "find", "env", "export", "uname", "which", "true", "false",
    ]
    var exitCode: Int32 = 0
    for cmd in args {
      if builtins.contains(cmd) {
        onStdout("builtin:\(cmd)\n")
      } else if cmd == "node" || cmd == "js" {
        onStdout("javascriptcore:\(cmd)\n")
      } else if cmd == "python3" || cmd == "git" {
        onStderr("\(cmd): pending-phase2\n")
        exitCode = 1
      } else {
        onStderr("\(cmd): not found\n")
        exitCode = 1
      }
    }
    return exitCode
  }

  // MARK: - Native JavaScriptCore Executor

  private func execJavaScriptCore(
    args: [String],
    cwd: URL,
    workspaceRoot: URL,
    env: [String: String],
    token: ExecutionToken,
    onStdout: @escaping (String) -> Void,
    onStderr: @escaping (String) -> Void
  ) -> (Int32, String?) {
    if args.isEmpty {
      onStderr("node: interactive REPL is not supported; use 'node -e <code>' or 'node <script.js>'\n")
      return (1, "Missing script or -e expression")
    }

    if args[0] == "-v" || args[0] == "--version" {
      onStdout("\(Self.nodeRuntimeVersion)\n")
      return (0, nil)
    }

    var sourceCode = ""
    var scriptArgv: [String] = []
    var scriptDir = cwd

    if (args[0] == "-e" || args[0] == "--eval") && args.count >= 2 {
      sourceCode = args[1]
      scriptArgv = ["node", "-e"] + Array(args.dropFirst(2))
    } else {
      let scriptArg = args[0]
      do {
        let scriptURL = try resolveFromCwd(scriptArg, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
        var isDir: ObjCBool = false
        guard fileManager.fileExists(atPath: scriptURL.path, isDirectory: &isDir), !isDir.boolValue else {
          onStderr("node: cannot find module '\(scriptArg)'\n")
          return (1, "Module not found: \(scriptArg)")
        }
        let data = try Data(contentsOf: scriptURL)
        sourceCode = String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self)
        scriptDir = scriptURL.deletingLastPathComponent()
        scriptArgv = ["node", scriptArg] + Array(args.dropFirst())
      } catch {
        onStderr("node: \(error.localizedDescription)\n")
        return (1, error.localizedDescription)
      }
    }

    guard let vm = JSVirtualMachine(), let ctx = JSContext(virtualMachine: vm) else {
      onStderr("node: failed to initialize JavaScriptCore context\n")
      return (1, "JSC init failed")
    }

    var caughtError: String?
    ctx.exceptionHandler = { _, exception in
      let text = exception?.toString() ?? "Unknown JavaScript error"
      caughtError = text
    }

    let checkCancelled: () -> Bool = {
      if token.shouldStop {
        JSContext.current()?.exception = JSValue(newErrorFromMessage: "Execution cancelled or timed out", in: JSContext.current())
        return true
      }
      return false
    }

    let formatArgs: ([JSValue]) -> String = { values in
      values.map { val -> String in
        if val.isUndefined { return "undefined" }
        if val.isNull { return "null" }
        if val.isObject, let json = ctx.objectForKeyedSubscript("JSON"),
           let str = json.invokeMethod("stringify", withArguments: [val]),
           let s = str.toString(), s != "undefined" {
          return s
        }
        return val.toString() ?? ""
      }.joined(separator: " ")
    }

    // console
    let consoleObj = JSValue(newObjectIn: ctx)!
    let makeLogger: (String) -> (@convention(block) () -> Void) = { stream in
      return {
        if checkCancelled() { return }
        let jsArgs = (JSContext.currentArguments() as? [JSValue]) ?? []
        let line = formatArgs(jsArgs) + "\n"
        if stream == "stderr" {
          onStderr(line)
        } else {
          onStdout(line)
        }
      }
    }
    consoleObj.setObject(unsafeBitCast(makeLogger("stdout"), to: AnyObject.self), forKeyedSubscript: "log" as NSString)
    consoleObj.setObject(unsafeBitCast(makeLogger("stdout"), to: AnyObject.self), forKeyedSubscript: "info" as NSString)
    consoleObj.setObject(unsafeBitCast(makeLogger("stdout"), to: AnyObject.self), forKeyedSubscript: "warn" as NSString)
    consoleObj.setObject(unsafeBitCast(makeLogger("stderr"), to: AnyObject.self), forKeyedSubscript: "error" as NSString)
    ctx.setObject(consoleObj, forKeyedSubscript: "console" as NSString)

    // process
    let processObj = JSValue(newObjectIn: ctx)!
    processObj.setObject(scriptArgv, forKeyedSubscript: "argv" as NSString)
    processObj.setObject(env, forKeyedSubscript: "env" as NSString)
    processObj.setObject("ios", forKeyedSubscript: "platform" as NSString)
    processObj.setObject(Self.nodeRuntimeVersion, forKeyedSubscript: "version" as NSString)
    let cwdBlock: @convention(block) () -> String = { [weak self] in
      guard let self = self else { return "/workspace" }
      let rel = self.workspaceManager.relativePath(from: workspaceRoot, to: cwd)
      return rel.isEmpty ? "/workspace" : "/workspace/\(rel)"
    }
    processObj.setObject(unsafeBitCast(cwdBlock, to: AnyObject.self), forKeyedSubscript: "cwd" as NSString)
    ctx.setObject(processObj, forKeyedSubscript: "process" as NSString)

    // workspace-jailed fs bridge
    let fsObj = makeJailedFsObject(ctx: ctx, cwd: cwd, workspaceRoot: workspaceRoot, checkCancelled: checkCancelled)
    ctx.setObject(fsObj, forKeyedSubscript: "fs" as NSString)

    // minimal path shim
    let pathObj = makePathObject(ctx: ctx)

    // require shim
    let requireBlock: @convention(block) (String) -> JSValue? = { [weak self] moduleName in
      if checkCancelled() { return nil }
      if moduleName == "fs" || moduleName == "node:fs" {
        return fsObj
      }
      if moduleName == "path" || moduleName == "node:path" {
        return pathObj
      }
      guard let self = self else { return nil }
      let candidateName: String
      if moduleName.hasSuffix(".js") || moduleName.hasSuffix(".json") {
        candidateName = moduleName
      } else {
        candidateName = moduleName + ".js"
      }
      do {
        let modURL = try self.resolveFromCwd(candidateName, cwd: scriptDir, workspaceRoot: workspaceRoot, allowRoot: false)
        let data = try Data(contentsOf: modURL)
        let text = String(data: data, encoding: .utf8) ?? ""
        if modURL.pathExtension.lowercased() == "json" {
          return ctx.objectForKeyedSubscript("JSON")?.invokeMethod("parse", withArguments: [text])
        }
        let wrapped = "(function(exports, module, require) {\n\(text)\nreturn module.exports;\n})"
        let factory = ctx.evaluateScript(wrapped)
        let moduleObj = JSValue(newObjectIn: ctx)!
        let exportsObj = JSValue(newObjectIn: ctx)!
        moduleObj.setObject(exportsObj, forKeyedSubscript: "exports" as NSString)
        let reqFn = ctx.objectForKeyedSubscript("require")!
        return factory?.call(withArguments: [exportsObj, moduleObj, reqFn])
      } catch {
        ctx.exception = JSValue(newErrorFromMessage: "Cannot load module '\(moduleName)': \(error.localizedDescription)", in: ctx)
        return nil
      }
    }
    ctx.setObject(unsafeBitCast(requireBlock, to: AnyObject.self), forKeyedSubscript: "require" as NSString)

    ctx.evaluateScript(sourceCode)

    if token.shouldStop {
      return (-1, token.isCancelled ? "Command cancelled" : "Command timed out")
    }
    if let err = caughtError {
      onStderr("\(err)\n")
      return (1, err)
    }
    return (0, nil)
  }

  private func makeJailedFsObject(
    ctx: JSContext,
    cwd: URL,
    workspaceRoot: URL,
    checkCancelled: @escaping () -> Bool
  ) -> JSValue {
    let fsObj = JSValue(newObjectIn: ctx)!

    let existsSync: @convention(block) (String) -> Bool = { [weak self] rel in
      if checkCancelled() { return false }
      guard let self = self,
            let url = try? self.resolveFromCwd(rel, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: true) else {
        return false
      }
      return self.fileManager.fileExists(atPath: url.path)
    }

    let readFileSync: @convention(block) (String) -> String? = { [weak self] rel in
      if checkCancelled() { return nil }
      guard let self = self else { return nil }
      do {
        let url = try self.resolveFromCwd(rel, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
        let attrs = try self.fileManager.attributesOfItem(atPath: url.path)
        let size = (attrs[.size] as? NSNumber)?.intValue ?? 0
        if size > IosWorkspaceFileService.maxLegacyReadBytes {
          ctx.exception = JSValue(newErrorFromMessage: "fs.readFileSync: file exceeds 1MB limit", in: ctx)
          return nil
        }
        let data = try Data(contentsOf: url)
        return String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self)
      } catch {
        ctx.exception = JSValue(newErrorFromMessage: "fs.readFileSync: \(error.localizedDescription)", in: ctx)
        return nil
      }
    }

    let writeFileSync: @convention(block) (String, String) -> Void = { [weak self] rel, content in
      if checkCancelled() { return }
      guard let self = self else { return }
      do {
        let url = try self.resolveFromCwd(rel, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
        let parent = url.deletingLastPathComponent()
        try self.workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: parent, allowRoot: true)
        if !self.fileManager.fileExists(atPath: parent.path) {
          try self.fileManager.createDirectory(at: parent, withIntermediateDirectories: true)
        }
        try self.workspaceManager.verifyInsideRoot(root: workspaceRoot, candidate: url, allowRoot: false)
        try Data(content.utf8).write(to: url, options: .atomic)
      } catch {
        ctx.exception = JSValue(newErrorFromMessage: "fs.writeFileSync: \(error.localizedDescription)", in: ctx)
      }
    }

    let appendFileSync: @convention(block) (String, String) -> Void = { [weak self] rel, content in
      if checkCancelled() { return }
      guard let self = self else { return }
      do {
        let url = try self.resolveFromCwd(rel, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
        let data = Data(content.utf8)
        if self.fileManager.fileExists(atPath: url.path) {
          let handle = try FileHandle(forWritingTo: url)
          defer { try? handle.close() }
          try handle.seekToEnd()
          try handle.write(contentsOf: data)
        } else {
          try data.write(to: url, options: .atomic)
        }
      } catch {
        ctx.exception = JSValue(newErrorFromMessage: "fs.appendFileSync: \(error.localizedDescription)", in: ctx)
      }
    }

    let readdirSync: @convention(block) (String) -> [String] = { [weak self] rel in
      if checkCancelled() { return [] }
      guard let self = self else { return [] }
      do {
        let targetRel = rel.isEmpty ? "." : rel
        let url = try self.resolveFromCwd(targetRel, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: true)
        let items = try self.fileManager.contentsOfDirectory(at: url, includingPropertiesForKeys: nil)
        return items
          .filter { self.workspaceManager.isInsideRoot(root: workspaceRoot, target: $0) }
          .map { $0.lastPathComponent }
          .sorted()
      } catch {
        ctx.exception = JSValue(newErrorFromMessage: "fs.readdirSync: \(error.localizedDescription)", in: ctx)
        return []
      }
    }

    let mkdirSync: @convention(block) (String) -> Void = { [weak self] rel in
      if checkCancelled() { return }
      guard let self = self else { return }
      do {
        let url = try self.resolveFromCwd(rel, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
        try self.fileManager.createDirectory(at: url, withIntermediateDirectories: true)
      } catch {
        ctx.exception = JSValue(newErrorFromMessage: "fs.mkdirSync: \(error.localizedDescription)", in: ctx)
      }
    }

    let unlinkSync: @convention(block) (String) -> Void = { [weak self] rel in
      if checkCancelled() { return }
      guard let self = self else { return }
      do {
        let url = try self.resolveFromCwd(rel, cwd: cwd, workspaceRoot: workspaceRoot, allowRoot: false)
        try self.fileManager.removeItem(at: url)
      } catch {
        ctx.exception = JSValue(newErrorFromMessage: "fs.unlinkSync: \(error.localizedDescription)", in: ctx)
      }
    }

    fsObj.setObject(unsafeBitCast(existsSync, to: AnyObject.self), forKeyedSubscript: "existsSync" as NSString)
    fsObj.setObject(unsafeBitCast(readFileSync, to: AnyObject.self), forKeyedSubscript: "readFileSync" as NSString)
    fsObj.setObject(unsafeBitCast(writeFileSync, to: AnyObject.self), forKeyedSubscript: "writeFileSync" as NSString)
    fsObj.setObject(unsafeBitCast(appendFileSync, to: AnyObject.self), forKeyedSubscript: "appendFileSync" as NSString)
    fsObj.setObject(unsafeBitCast(readdirSync, to: AnyObject.self), forKeyedSubscript: "readdirSync" as NSString)
    fsObj.setObject(unsafeBitCast(mkdirSync, to: AnyObject.self), forKeyedSubscript: "mkdirSync" as NSString)
    fsObj.setObject(unsafeBitCast(unlinkSync, to: AnyObject.self), forKeyedSubscript: "unlinkSync" as NSString)
    return fsObj
  }

  private func makePathObject(ctx: JSContext) -> JSValue {
    let script = """
    ({
      join: function() {
        return Array.prototype.slice.call(arguments).filter(Boolean).join('/').replace(/\\/+/g, '/');
      },
      basename: function(p) {
        var s = String(p || '').replace(/\\/+$/, '');
        var idx = s.lastIndexOf('/');
        return idx >= 0 ? s.slice(idx + 1) : s;
      },
      dirname: function(p) {
        var s = String(p || '').replace(/\\/+$/, '');
        var idx = s.lastIndexOf('/');
        return idx > 0 ? s.slice(0, idx) : (idx === 0 ? '/' : '.');
      },
      extname: function(p) {
        var b = this.basename(p);
        var idx = b.lastIndexOf('.');
        return idx > 0 ? b.slice(idx) : '';
      }
    })
    """
    return ctx.evaluateScript(script) ?? JSValue(newObjectIn: ctx)!
  }

  // MARK: - Path Resolution Helpers

  private func resolveFromCwd(_ raw: String, cwd: URL, workspaceRoot: URL, allowRoot: Bool) throws -> URL {
    if raw.contains("\0") {
      throw IosSandboxError.pathTraversal("Path contains null byte")
    }
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "\\", with: "/")
    if trimmed == "/workspace" {
      return workspaceManager.canonicalURL(workspaceRoot)
    }
    if trimmed.hasPrefix("/workspace/") {
      let rel = String(trimmed.dropFirst("/workspace/".count))
      return try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: rel, allowRoot: allowRoot)
    }
    if trimmed.hasPrefix("/") {
      throw IosSandboxError.pathTraversal("Path outside /workspace is forbidden: '\(raw)'")
    }

    // Build combined relative segments from current cwd relative to workspaceRoot.
    let cwdRel = workspaceManager.relativePath(from: workspaceRoot, to: cwd)
    var stack = cwdRel.isEmpty ? [] : cwdRel.split(separator: "/").map(String.init)
    for seg in trimmed.split(separator: "/", omittingEmptySubsequences: true).map(String.init) {
      if seg == "." { continue }
      if seg == ".." {
        if stack.isEmpty {
          throw IosSandboxError.pathTraversal("Path traversal '..' escapes workspace boundary: '\(raw)'")
        }
        stack.removeLast()
      } else {
        stack.append(seg)
      }
    }
    let joined = stack.joined(separator: "/")
    return try workspaceManager.resolveSafePath(in: workspaceRoot, relativePath: joined, allowRoot: allowRoot)
  }

  private static func nowMs() -> Int64 {
    return Int64(Date().timeIntervalSince1970 * 1000.0)
  }
}
