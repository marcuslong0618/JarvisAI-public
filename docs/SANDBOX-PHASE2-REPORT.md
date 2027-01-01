# Android 随身编程沙盒 Phase 2 交付汇报

日期：2026-12-29　　插件版本：`jarvis-minilinux-plugin v0.2.0`　　主仓：`JarvisAI-public`（版本号 `3.1.0` 未改动）

## 1. 红线遵守情况

| 红线 | 结果 |
| --- | --- |
| 不复制 AGPL-3.0 代码 | LKG / Safe Mode / 退避均为原创实现 |
| 不 push / 不发 Release | 双仓均未执行 |
| 不动 OTA `runtimeVersion: "3.1.0"` | `git diff app.json` 为空 |
| UI 极简黑白灰 + 圆角胶囊 | 无渐变、无装饰 emoji，沿用 `useColorTheme` 令牌 |

## 2. 架构与模块清单

### 插件仓 `d:\jarvis-minilinux-plugin`（GPL-2.0，v0.2.0 / versionCode 2）
- `IJarvisMiniLinuxService.aidl`：前 4 个方法冻结，末尾追加 `manageWorkspaces` / `workspaceFileOp` / `execCommandV2` / `manageRuntimeHealth`
- `WorkspaceManager.kt`：多工作区持久化（`workspaces_meta.json`），新建/切换/重命名/安全删除
- `WorkspaceFileService.kt`：目录树、分片只读、行范围读取、写入、搜索、防路径穿越
- `ProcessGroupTerminator.kt`：`SIGTERM` → 1.5s → `SIGKILL` 进程组真取消
- `RuntimeHealthManager.kt`：`rootfs` 之外的 `lkg.json`，2 分钟稳定窗，连续 2 次崩溃进入 `SAFE_MODE`，`PROBATION` 探测
- 升级 `ProotRunner` / `MiniLinuxService` / `SandboxPolicy` / `MainActivity` / `README`，新增 4 套 JUnit

### 主仓 `d:\JarvisAI-public`（Apache-2.0）
- 原生桥接：`JarvisSandboxModule.kt`、`LocalWorkspaceFallback.kt`、`withJarvisSandbox.js`
- 服务层：`sandboxTypes` / `sandboxBridge` / `sandboxSupervisor`（`5s/15s/45s` 退避）、`patchApplier`、`gitCredentialRunner`、`sandboxTools`（14 个 Codex 对齐工具）
- 安全：`SandboxGitCredentialStore`（SecureStore）、`redact.ts` 增强（PAT / OpenSSH / URL 凭证 / `scrubExactSecrets`）
- 附件落盘：完整写入 `uploads/<cleanFilename>`，保留中文、重名去重、拦截 `..`，向模型注入真实路径
- UI：工作区切换弹窗、文件浏览器（列表/目录树/排序）、预览编辑器（大文件分片只读）、保活与 GitHub 凭证面板、聊天底栏工作区胶囊、Safe Mode 恢复卡片

## 3. AIDL 兼容矩阵（对老版 plugin v0.1.0）

| 方法 | 版本 | v0.1.0 插件下的行为 |
| --- | --- | --- |
| `getPluginInfo` / `bootstrapRuntime` / `execCommand` / `cancelCommand` | v0.1.0 冻结 | 原样工作 |
| `manageWorkspaces` / `workspaceFileOp` | v0.2.0 | 自动回落 `LocalWorkspaceFallback` |
| `execCommandV2` | v0.2.0 | 降级为 `execCommand`，客户端计算耗时 |
| `manageRuntimeHealth` | v0.2.0 | 回落本地 `lkg.json` |

主 App 检测到 `aidlVersion < 2` 时显示温和升级提示，不闪退。

## 4. 验证结果

| 项目 | 结果 |
| --- | --- |
| 沙盒/多模态专项 Jest（9 套） | 39/39 通过 |
| `check:secrets` | PASS（0 findings） |
| 本次改动文件 TypeScript | 0 报错 |
| 主仓全量 Jest | 177 套通过 / 7 套失败 |
| 插件 Gradle（`testDebugUnitTest assembleDebug`） | **未执行成功**：本机无 JDK 17 与 Android SDK（`GRADLE_EXIT=9009`） |

说明：
- 7 个失败套件为 `memoryOrganizer`、`chatRealFlow`、`costCenter`、`jmrWorkspace`、`chatStore`、`budgetGuard`、`desktop/web viz.test.mjs`。其中 `memoryOrganizer`、`budgetGuard` 的报错落在预算/模型选择模块，与本次无关。**`chatStore` 与 `chatRealFlow` 的失败尚未逐项归因**，因本次修改过 `chatStore.ts`（发送前附件挂载与停止时取消命令），需要在干净基线上对比后再确认，此处不作"无关"断言。
- 插件仓 Kotlin 代码仅做了人工审计，**未经编译与单测验证**。

## 5. 待办与风险

1. 在含 JDK 17 + Android SDK 的机器或 CI 上跑通插件仓 `./gradlew testDebugUnitTest assembleRelease`。
2. 对比基线，确认 `chatStore.test.ts` / `chatRealFlow.test.js` 失败是否由本次 `chatStore.ts` 改动引入。
3. 本次属原生升级，**不得**走 `runtimeVersion: "3.1.0"` 的 OTA 通道；需另行规划新原生版本号后本地签名打包。
4. 新旧版本灰度：新主 App + 旧插件走降级；旧主 App + 新插件因前 4 个事务号冻结可运行。

## 6. 真机验收清单

- [ ] 旧插件 v0.1.0 + 新主 App：出现升级提示且命令正常；升级到 v0.2.0 后全能力可用
- [ ] 工作区新建/切换/重命名/删除；文件浏览器列表/树/排序/编辑保存/分享导出；>128KB 文件分片只读
- [ ] 中文文件名超长 `.py` 附件完整落盘 `uploads/`，重名追加 `-2`
- [ ] 长命令实时流式输出；点「停止」后子进程确实退出
- [ ] 电池优化白名单仅在用户点击后跳转；连续 2 次崩溃进入 Safe Mode，「重试」与「重建」均保留工作区数据
- [ ] PAT/SSH 凭证仅显示掩码；`git_push` 成功且工作区、聊天、日志中无明文凭证
