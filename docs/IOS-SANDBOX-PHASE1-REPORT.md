# iOS 原生沙盒 Phase 1 交付汇报

日期：2027-01-01　　分支：`release/3.2.0`　　版本：`3.2.0-ios-phase1`　　运行时标识：`builtin:ios-sandbox-phase1`

## 1. 红线遵守情况

| 红线 | 结果 |
| --- | --- |
| 不破坏既有 Android 单 APK 未提交改动 | 完整保留既有工作区改动，未修改 `native/android/` 与 `android/` |
| 不执行 `git reset` / `git checkout --` / `git commit` / `git push` | 均未执行 |
| 协议纯净（零 GPLv3） | 仅使用 Apple 系统框架（`Foundation` / `JavaScriptCore`）与自研 Apache-2.0 Swift/ObjC 代码 |
| 生成物不纳入 Git 追踪 | `ios/`、`Pods/`、`android/`、`*.xcframework` 均保持忽略状态 |
| UI 极简黑白灰 + 圆角胶囊 | 零渐变、零 emoji，沿用 `useColorTheme` 令牌 |

## 2. 架构与模块清单

### iOS 原生模块 `native/ios/sandbox/`（Apache-2.0，6 个文件）
- `IosWorkspaceManager.swift`：在 `Documents/jarvis_sandbox/workspaces/` 下管理多工作区（`default` + `list` / `create` / `switch` / `rename` / `delete` / `reset`），元数据原子落盘至 `workspaces_meta.json`，线程安全（`NSLock`），严格拦截 `..`、绝对路径、空字节与符号链接越界（含未创建路径的祖先目录校验）。
- `IosWorkspaceFileService.swift`：同时兼容 `"action"`（JS 桥）与 `"op"`（Android 约定），实现 `list`（含递归树）、`read`（行范围/字节分片 + UTF-8 安全裁剪 + >128 KB 大文件只读标记）、`write`（覆盖/追加）、`mkdir`、`delete`、`rename`、`search`、`stat` 与缓存导出（`exportWorkspaceFileToCache`）。
- `IosCommandBackend.swift`：
  - 定义可扩展协议 `SandboxCommandBackend` 与 `SandboxExternalCommandProvider`，预留 Phase 2 `ios_system` / `Python3.xcframework` / `libgit2.xcframework` 挂载点。
  - 内置轻量 Shell 解析与执行器：支持引号/转义/环境变量展开、`>`/`>>` 重定向、`2>/dev/null`/`2>&1`、`;`/`&&`/`||` 链式执行及 `pwd`/`cd`/`ls`/`cat`/`echo`/`mkdir`/`rm`/`cp`/`mv`/`touch`/`head`/`tail`/`wc`/`grep`/`find`/`env`/`export`/`uname`/`which`/`true`/`false`。
  - 内置原生 `JavaScriptCore`（`JSContext`）执行器：支持 `node -v`、`node -e`、`node <script.js>`、`js <script.js>`，注入 `console.log/info/warn/error`、`process` 与工作区受限 `fs`/`require`（`readFileSync`/`writeFileSync`/`appendFileSync`/`readdirSync`/`existsSync`/`mkdirSync`/`unlinkSync`）；采用独立 `JSVirtualMachine` + 后台队列 `DispatchSemaphore` 超时中止 + 协同取消令牌 + 256 KB UTF-8 安全输出截断。
  - 对尚未接入 Phase 2 XCFramework 的 `python3` / `python` / `pip` / `pip3` / `git` 返回结构化退出码 `127` 与 `pending-phase2` 提示，不崩溃、不挂起。
- `IosRuntimeHealthManager.swift`：持久化 `lkg.json` 与 `.jarvis_ios_runtime_ready`（位于 `workspaces/` 之外），支持 `NORMAL` / `STARTING` / `PROBATION` / `SAFE_MODE` 状态机与 3 步自检（`[1/3]` 工作区、`[2/3]` `JavaScriptCore`、`[3/3]` 能力上报）；返回 JSON 同时携带顶层 `LkgSnapshot` 字段与 `ok`/`action`/`health`。
- `JarvisSandboxModule.swift`：继承 `RCTEventEmitter`（`@objc(JarvisSandbox)`），实现与 Android `JarvisSandboxModule.kt` 1:1 对齐的 19 个桥接方法与 3 个事件，`requiresMainQueueSetup()` 返回 `false`。
- `JarvisSandboxModule.m`：`RCT_EXTERN_MODULE(JarvisSandbox, RCTEventEmitter)` 导出声明，全部 selector 与 Swift 实现严格一致。

### Expo Config Plugin `plugins/withJarvisSandbox.js`
- 保留现有 Android 注入逻辑不变。
- 新增 `withJarvisSandboxIosSources`：将 6 个 Swift/ObjC 文件复制至 `ios/JarvisAI/Sandbox/`，幂等在 `JarvisAI-Bridging-Header.h` 中补齐 `#import <React/RCTBridgeModule.h>` 与 `#import <React/RCTEventEmitter.h>`。
- 新增 `withJarvisSandboxIosXcodeProject`：注册进 `JarvisAI/Sandbox` Xcode Group 与 Sources Build Phase（防重复），确认 `SWIFT_OBJC_BRIDGING_HEADER` 配置，并显式幂等链接 `JavaScriptCore.framework` 至 `PBXFrameworksBuildPhase`（兼容 Expo 模板已存在 `PBXFileReference` 但未加入链接阶段的情况）。

### 前端与工具层解锁
- `src/services/sandbox/sandboxTypes.ts`：扩展 `PluginCapability`（`'builtin' | 'ios_jsc'`）。
- `src/services/sandbox/sandboxBridge.ts`：放行 `Platform.OS === 'ios'`，修复 `getSandboxStatus()` 返回真实 `Platform.OS`，为 `SandboxExecResult['status']` 补充 `'timeout' | 'cancelled'`，提示文案平台中立化。
- `src/services/sandbox/sandboxSupervisor.ts`：`PluginCompatibilityInput` 新增可选 `platform` 字段，准确输出 iOS 未就绪提示。
- `src/services/sandbox/sandboxTools.ts`：`isLocalSandboxToolAvailable()` 放行 `ios`，AI 工具 `run_local_sandbox` 描述区分 iOS Phase 1 与 Android Mini-Linux。
- `src/stores/sandboxStore.ts`：调用 `evaluatePluginCompatibility` 时传入 `platform: status.platform`。
- `src/features/sandbox/LinuxSandboxScreen.tsx`：标题在 iOS 显示「iOS 原生沙盒」，准确展示 `Node: JSC (iOS Native) · Python / Git: Phase 2 待接入`、iOS 快捷自检、重新自检按钮与工作区切换。
- `src/features/sandbox/SandboxSettingsSection.tsx`：`keepAlive.supported === false` 时隐藏 Android 专属前台保活与电池优化白名单按钮，安全说明改为 `iOS Keychain / SecureStore`。
- `src/components/chat/SandboxCodingBar.tsx`：核查无 `Platform.OS` 限制，沿用原黑白灰圆角胶囊 UI。

## 3. Android / iOS 接口对齐矩阵

### 暴露方法（`NativeModules.JarvisSandbox`，19 个方法）

| 方法 | 返回 / 说明 | iOS Phase 1 行为 |
| --- | --- | --- |
| `getSandboxStatus()` | 状态对象（含 `envConfig.runtimes`、`capabilities`） | `pluginPackage: "builtin:ios-sandbox-phase1"`, `aidlVersion: 2`, `primaryAbi: "arm64"`, `isEmulatorAbi` 按编译目标区分 |
| `getPluginStatus()` | 运行时与工具版本对象 | `nodeVersion: "JSC (iOS Native)"`, `pythonVersion: "pending-phase2"`, `gitVersion: "pending-phase2"` |
| `bootstrapRuntime()` | `{ ok, exitCode, errorMessage }` | 执行 3 步自检并通过 `JarvisSandboxEvent` 流式输出 `[1/3]`–`[3/3]` 与 `complete` |
| `execCommand(command, workspaceName)` | `{ status, exitCode, stdout, stderr, ... }` | 走 `IosBuiltinCommandBackend`（默认 60s 超时） |
| `execCommandV2(requestId, optionsJson)` | 同上，含 `durationMs`, `timedOut`, `cancelled` | 流式推送 `stdout` / `stderr` / `meta` / `complete` |
| `cancelCommand()` | `Bool` | 取消当前活跃请求 |
| `cancelCommandById(requestId)` | `Bool` | 按 `requestId` 精确取消 |
| `manageWorkspaces(actionJson)` | JSON 字符串（含 `ok`, `activeWorkspaceId`, `workspaces`） | 支持 `list` / `create` / `switch` / `rename` / `delete` / `reset`；错误同时含 `error` 与 `errorMessage` |
| `workspaceFileOp(opJson)` | JSON 字符串 | 兼容 `"action"` / `"op"`；支持 `list` / `read` / `write` / `mkdir` / `delete` / `rename` / `search` / `stat` |
| `exportWorkspaceFileToCache(workspaceId, relPath)` | `file://<Caches>/jarvis-sandbox-share/...` | 安全校验后复制至 Caches 目录供系统分享 |
| `manageRuntimeHealth(actionJson)` | JSON 字符串 | 支持 `status` / `recover_retry` / `recover_rebuild` / `evaluate_stability` / `self_test`；顶层平铺 `LkgSnapshot` 字段 |
| `getKeepAliveStatus()` | `{ foregroundServiceRunning, ignoringBatteryOptimizations, supported }` | 返回 `supported: false`（iOS 无前台常驻服务） |
| `openBatteryOptimizationSettings()` | `Bool` | 返回 `false` |
| `listWorkspaceFiles(relPath)` | `SandboxFileEntry[]` | 委托 `IosWorkspaceFileService` |
| `readWorkspaceFile(relPath)` | `String` | 1 MB 读取上限 + 路径越界拦截 |
| `writeWorkspaceFile(relPath, content)` | `{ ok, path, bytes }` | 原子写入 + 路径越界拦截 |
| `execInPlugin(command, cwd)` | 同 `execCommand` | 携带 `pluginPackage`、`primaryAbi`、`cwd` |
| `startAgentForegroundService(taskTitle)` | `Bool` | 返回 `false`（兼容占位） |
| `stopAgentForegroundService()` | `Bool` | 返回 `true`（兼容占位） |

### 事件名（`NativeEventEmitter`）
- `JarvisSandboxEvent`：`{ type: 'stdout' | 'stderr' | 'meta' | 'complete', requestId, stream?, chunk?, exitCode?, errorMessage? }`
- `JarvisSandboxDisconnected`：`{ reason }`
- `JarvisSandboxAgentStopped`：`null`

## 4. 验证结果

| 验证项 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | `src/`（非测试）、`app/` 及所有修改的沙盒测试文件 **0 错误**（7 个未改动历史测试文件存在 16 个既有 TS 错误） |
| 沙盒专项 Jest（9 套 / 42 用例） | **9/9 通过（42 passed, 1.15s）** |
| 全量 Jest（191 套） | 181 套通过、1 跳过、10 套既有失败（如 `licensesScreen.test.tsx`，注：运行后已修复 `LinuxSandboxScreen` 默认命令输入导致的新增 1 处测试，沙盒 9 套已复跑全绿） |
| `EXPO_NO_TELEMETRY=1 npx expo prebuild --platform ios --no-install` | 通过；6 个 Swift/ObjC 文件与 Bridging Header 正确注入，`JavaScriptCore.framework` 显式链接逻辑已补齐并在 `project.pbxproj` 验证 |
| `pod install --project-directory=ios` | 成功（130 dependencies / 130 pods installed） |
| `xcodebuild` Debug Simulator（Xcode 27.3 / iOS 27.3 SDK） | **`** BUILD SUCCEEDED **`**（0 错误；5 个 Swift 文件与 `JarvisSandboxModule.m` 均编译通过且 0 警告） |
| `iPhone 18 Pro`（`E116A2E3-A13D-4B8B-8FEC-3EA1243867E3`）安装与启动 | `com.jarvisai.app` 启动成功（PID `81759`），3 秒后 `launchctl list` 确认存活无崩溃 |
| `git status --short` | `ios/`、`Pods/`、`android/`、`*.xcframework` 未被追踪；仅新增 `native/ios/` |

## 5. Phase 2 演进与待办

1. 在 `IosCommandBackend` 中通过 `SandboxExternalCommandProvider` 挂载 `ios_system`、`Python3.xcframework` 与 `libgit2.xcframework`，将 `python3` / `git` 从 `pending-phase2` 升级为真实可用运行时。
2. 在完整 iOS 真机环境执行签名打包与真机交互回归。
3. 另行跟进全量 Jest 中与本次无关的 10 个历史失败套件（如 `licensesScreen.test.tsx`）以及 7 个未改动测试文件的既有 TS 错误。
4. 后续如需在 CI 中校验，确保 runner 具备 Xcode 环境并验证 `expo prebuild --platform ios` 幂等复现（连续执行两次不重复插入 `PBXBuildFile`）。

## 6. 模拟器 / 真机验收清单

- [ ] 打开「iOS 原生沙盒」页面，确认标题为「iOS 原生沙盒」、摘要显示 `Node: JSC (iOS Native) · Python / Git: Phase 2 待接入`
- [ ] 点击「验证 Node (JSC)」、「查看工作区」、「系统信息」、「检测 Python (Phase 2)」，确认 `JSC` 正常执行且 `python3` 返回结构化 `pending-phase2` 提示
- [ ] 点击「重新自检」，确认 3 步日志正常输出且无崩溃
- [ ] 创建/切换/重命名/删除多个工作区，验证文件列表、编辑保存与 `..` 越界拦截
- [ ] 在聊天页打开「随身编程沙盒」开关，确认 AI 可调用 `run_local_sandbox` 与工作区工具且审批栏样式为极简黑白灰胶囊
