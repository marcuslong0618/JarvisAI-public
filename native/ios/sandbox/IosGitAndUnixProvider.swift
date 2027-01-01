// Copyright 2027 JarvisAI Contributors
// Licensed under the Apache License, Version 2.0

import Foundation

/// Phase 2 native Git (`Clibgit2.xcframework`, GPL-2.0 with linking exception)
/// and extended Unix commands (`ios_system.xcframework`, BSD-3-Clause) provider.
final class IosGitAndUnixProvider: SandboxExternalCommandProvider {
  let providerId = "ios-git-unix"

  private static let extendedUnixCommands: Set<String> = [
    "curl", "tar", "awk", "sed", "diff", "gzip", "gunzip",
    "env", "printenv", "whoami", "id", "uptime", "date", "stat", "readlink",
  ]

  func canHandle(commandName: String) -> Bool {
    if commandName == "git" {
      return IosGitBridgeIsAvailable()
    }
    if Self.extendedUnixCommands.contains(commandName) {
      return IosUnixBridgeIsAvailable() && IosUnixBridgeCanExecute(commandName)
    }
    return false
  }

  func runtimeVersion(for commandName: String) -> String? {
    if commandName == "git" {
      return IosGitBridgeVersionString()
    }
    if Self.extendedUnixCommands.contains(commandName), IosUnixBridgeIsAvailable() {
      return "ios_system 3.0.6 (BSD-3-Clause)"
    }
    return nil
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
    if shouldStop() {
      onStderr("\(commandName): cancelled before start\n")
      return 130
    }

    if commandName == "git" {
      let rc = IosGitBridgeExecute(
        args,
        cwd.path,
        workspaceRoot.path,
        env,
        { chunk in onStdout(chunk) },
        { chunk in onStderr(chunk) }
      )
      return Int32(rc)
    }

    let escapedArgs = args.map { shellQuote($0) }
    let fullLine = ([commandName] + escapedArgs).joined(separator: " ")
    let rc = IosUnixBridgeExecute(
      fullLine,
      cwd.path,
      env,
      { chunk in onStdout(chunk) },
      { chunk in onStderr(chunk) }
    )
    return Int32(rc)
  }

  private func shellQuote(_ value: String) -> String {
    if value.isEmpty { return "''" }
    let safe = value.allSatisfy { ch in
      ch.isLetter || ch.isNumber || "-_./=:@+".contains(ch)
    }
    if safe { return value }
    return "'" + value.replacingOccurrences(of: "'", with: "'\"'\"'") + "'"
  }
}
