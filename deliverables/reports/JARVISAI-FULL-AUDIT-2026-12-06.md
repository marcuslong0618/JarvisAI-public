# JARVISAI 全项目独立只读全面审计报告（手机端 + 桌面端）

- **审计日期**：2026-12-06
- **审计性质**：严格只读独立审计（未修改任何源码、测试、配置、依赖、数据库或 Git 历史）
- **目标仓库**：`/Users/meikailong/Projects/JarvisAI-public`
- **Git 基线**：分支 `feat/jmm-jva-01` · Commit `f3ba83a`（`fix(jai): resolve step template placeholders from prior findings and strip leaked toolcall tags`）
- **基线既定未跟踪目录**：`?? jme/`、`?? pc-bridge/`（审计前已存在，本次审计全程未触碰）

---

## 1. 审计结论总览

### 1.1 总体评级：**`CONDITIONAL PASS`（有条件通过）**

核心工程质量、安全红线与全栈自动化门禁均表现扎实且全部实跑通过：
- **5 道全栈自动化门禁串行实跑全部通过（退出码均为 `0`）**：手机端 `tsc`、手机端 `jest`（153 套件 / 1493 用例通过）、桌面后端 `pytest`（250 用例通过 / 2 跳过）、桌面前端 `tsc && vite build`、桌面 Tauri `cargo check && cargo test`（27 用例通过）。
- **4 组项目外只读探针（`/tmp/jarvis_audit_probe`）全部实测通过**：CC Switch 哨兵密钥 `SENTINEL_SECRET_AUDIT_999` 零泄露且 DB SHA-256 哈希零变更、非 ASCII `Authorization: Bearer 汉字token` 真实 TCP 返回 `401`、恶意子进程刷屏 `bridge.exit` 期间 `PB-1` 写锁不释放且 `/cancel` 杀死整个进程树、`ssrfGuard` 与 `WT-1` 逃逸中和全部命中。

**但暂不建议直接对外公开发布（`CONDITIONAL PASS` 原因）**：
1. **A 级（公开发布阻断级）**：公开仓库受跟踪文件树仍直接包含真实个人隐私记忆导出快照（`JMR-HISTORICAL-62-DETAILS.csv`、`deliverables/analysis/cleanup01-memory-before.json` 等，含真实职业履历、曾任职公司/城市部门、设备与用药询问等敏感个人数据）及多份历史文档残留真实本机用户名路径（`/Users/meikailong/...`、`C:\Users\Administrator\...`、`exp://c-meikailong-...`）。
2. **B 级（合规与精度/安全边界缺陷）**：开源致谢缺少对 `farion1231/cc-switch`（MIT）的声明；`cc_switch.py:256` 对未归档进日汇总表的 `proxy_request_logs` 使用 SQLite `REAL` 浮点累加违背纯 `Decimal` 契约；`sessions.py` 未过滤 `/tmp` 与 `%TEMP%` 临时探针目录；`.gitignore` 未忽略根目录遗留 `jme/` / `pc-bridge/` 且 `scripts/check-secrets.mjs` 存在 1510 条误报导致门禁退出码恒为 `1`。

### 1.2 本次已实跑与 `NOT RUN` 清单

| 类别 | 范围 / 命令 | 状态 | 说明 |
| :--- | :--- | :--- | :--- |
| 门禁 1 | 手机端 `npx tsc --noEmit` | **已实跑通过** | 退出码 `0` |
| 门禁 2 | 手机端 `npx jest --maxWorkers=2` | **已实跑通过** | 153 passed, 1 skipped（1493 passed, 4 skipped），退出码 `0` |
| 门禁 3 | 桌面后端 `.venv/bin/pytest -q` | **已实跑通过** | 250 passed, 2 skipped（252 total），退出码 `0` |
| 门禁 4 | 桌面前端 `npx tsc --noEmit && npm run build` | **已实跑通过** | Vite 生产构建 42 modules，退出码 `0` |
| 门禁 5 | 桌面 Tauri `cargo check && cargo test` | **已实跑通过** | 27 passed, 0 failed（1 `dead_code` warning），退出码 `0` |
| 秘密脚本 | `node scripts/check-secrets.mjs` | **已实跑（退出码 1）** | 扫描 4035 文件命中 1510 处（含 `target/` 与测试夹具），另行 `git grep` 复核无真实密钥 |
| 项目外探针 | `/tmp/jarvis_audit_probe` 4 组实测 | **已实跑通过** | 真实 `uvicorn` + TCP socket + 恶意子进程 + Node TS 转译实测后已清理 |
| 真机 UI/语音 | iOS / Android Expo Go 真机交互（扫码/录音/播报/拍照） | **`NOT RUN`** | 当前为 macOS 纯命令行只读审计环境，无真机触摸与音频硬件回路 |
| 真机打包 | macOS `.app` 签名打包 & Windows `build-win-app.ps1` / NSIS | **`NOT RUN`** | 严格只读约束禁止产生构建/安装包改动，且当前非 Windows 主机 |

---

## 2. 全模块健康度矩阵

> 定级严格遵循五档口径：**已实跑闭环 / 代码已实现待真机验收 / 部分完成 / 仅代码未接入 / 未开始**。

| 模块域 | 子模块 | 五档定级 | 关键源码证据 |
| :--- | :--- | :--- | :--- |
| **手机端基座** | Expo Go 零原生依赖与路由装配 | 代码已实现待真机验收 | `package.json:18-46`、`app.json:36-58`、`app/_layout.tsx:11-65` |
| **手机端导航** | 左侧抽屉 `AppDrawer`、头像进设置、置顶/搜索 | 代码已实现待真机验收 | `src/components/AppDrawer.tsx:30-310`、`app/(tabs)/_layout.tsx:19-21` |
| **桌面连接** | 设置页「接受服务端连接」单开关与 LAN 配对弹窗 | 代码已实现待真机验收 | `src/features/desktop/DesktopLinkSection.tsx:43-160`、`app/_layout.tsx:62` |
| **双模 JME** | 统一记忆路由、离线降级、先推后拉 `since_seq`、防回环 | 已实跑闭环（单测） / 代码已实现待真机验收 | `src/services/memory/unifiedJmeService.ts:101-449`、`src/services/memory/localAppJmeProvider.ts:520-603`、`src/services/memory/memoryRuntime.ts:67-140` |
| **知识图谱/整理** | 知识图谱概览与 JMR 整理入口 | 部分完成 | `src/features/jkg/JkgWorkspace.tsx:52` 仍硬编码 `127.0.0.1:8777`；`app/(tabs)/memory.tsx:34-39` |
| **模型与密钥** | 手动 Provider 表单、双向合并/软删除、`SecureStore` 隔离 | 已实跑闭环（单测） / 代码已实现待真机验收 | `src/services/providers/modelSyncService.ts:158-446`、`src/services/security/apiKeyStore.ts` |
| **远程项目** | 「软件 → 项目 → 会话」三级续聊与双模式状态隔离 | 已实跑闭环（单测） / 代码已实现待真机验收 | `src/components/chat/RemoteProjectSheet.tsx:54-160`、`src/stores/remoteSessionStore.ts:1-160` |
| **多模态与语音** | 图片隔离不进记忆库、大文档截断、可打断语音 & L2/L3 挂起 | 代码已实现待真机验收 | `src/services/multimodal/attachmentPicker.ts:59-157`、`documentParser.ts:42-74`、`src/components/VoiceModeModal.tsx:79-257` |
| **JAI 智能中枢** | 权威 `L0–L3` 重绑定、`MAX_STEPS=5`、`MAX_RETRIES=2`、`AbortSignal` | 已实跑闭环（单测） | `src/services/jai/toolRegistry.ts:31-149`、`planner.ts:1-160`、`jaiOrchestrator.ts:580-750` |
| **工具安全** | `WT-1` 逃逸中和、`WT-2` SSRF 防护、无 `eval` 计算、行情天气降级 | 已实跑闭环（单测+探针） | `src/services/tools/htmlText.ts:82-91`、`ssrfGuard.ts:21-217`、`webFetchTool.ts:86-170`、`smartCalcTool.ts:41-120` |
| **Generative UI** | 流式未闭合占位、损坏 JSON 静默降级、8 类可视化组件 | 已实跑闭环（单测） | `src/components/viz/vizSchema.ts:1-140`、`src/components/viz/JaiVizRenderer.tsx:49-180` |
| **自然对话** | `direct_chat` 去 AI 味与安全底线保留 | 已实跑闭环（单测） | `src/services/ai/personaPromptBuilder.ts:23-160` |
| **桌面后端** | 三层鉴权、SHA-256 设备令牌、120s/5 次防爆破、内置 JME | 已实跑闭环（`pytest`+探针） | `desktop/daemon/app/api/__init__.py:40-91`、`deps.py:54-119`、`devices.py:54-120`、`discovery.py:50-97`、`embedded_jme.py:1-120` |
| **CC Switch** | `?mode=ro` 只读查询与 `settings_config` 硬拦截 | 部分完成（存在精度瑕疵） | `desktop/daemon/app/services/cc_switch.py:35-140,256` |
| **原生桥接** | `PB-1` 退出码只认 `wait()`、工作区写锁、原生会话发现 | 部分完成（未过滤临时目录） | `desktop/daemon/app/services/bridge_engine.py:1-199`、`sessions.py:316-405` |
| **桌面 Web 控制台** | React/Vite 控制台编译与资产打包 | 已实跑闭环（构建） | `desktop/web/package.json`、`desktop/web/dist/index.html` |
| **Tauri 原生壳与打包** | Rust 守护进程管理、`CREATE_NO_WINDOW`、`taskkill`/`killpg`、打包脚本 | 已实跑闭环（Rust 单测）/ 待真机打包验收 | `desktop/src-tauri/src/supervisor.rs:43,370,422`、`commands.rs:35-120`、`desktop/mac/build-mac-app.sh`、`desktop/win/build-win-app.ps1` |

---

## 3. 安全红线与项目外探针核验表

### 3.1 固定安全红线核验

| 红线项目 | 核验结论 | 证据来源 |
| :--- | :--- | :--- |
| Expo Go 零自定义原生模块 | **PASS** | `package.json:18-46` 全为 Expo SDK 58 内置与纯 JS 库；`app.json:36-58` 无第三方原生插件 |
| JME 双模唯一权威性 & 先推后拉 `since_seq` | **PASS** | `unifiedJmeService.ts:340-449`、`localAppJmeProvider.ts:520-603`、`memoryRuntime.ts:75-104` |
| JAI `L0–L3` 权限不可绕过（覆盖模型伪造） | **PASS** | `toolRegistry.ts:107-149`、`jaiOrchestrator.ts:619-665`（未传 `requestApproval` 默认 `reject`） |
| 语音与多模态不绕过审批 / 图片不进记忆 | **PASS** | `VoiceModeModal.tsx:127-134,228`、`chatEngine.ts:498,767` |
| `WT-1` 标签逃逸中和 & `WT-2` SSRF 防护 | **PASS** | `htmlText.ts:82-91`、`ssrfGuard.ts:21-217`、`webFetchTool.ts:100-156`（禁止自动重定向） |
| CC Switch `?mode=ro` 与零 `settings_config` | **PASS**（累加精度见 `B-02`） | `cc_switch.py:35-40,90-135` + 探针 1 实测 |
| `PB-1` 真实退出码与进程树清理 | **PASS** | `bridge_engine.py:3-15`、`process.py:30-115` + 探针 3 实测 |
| 桌面三层鉴权与配对防爆破 | **PASS** | `api/__init__.py:40-91`、`deps.py:54-119`、`discovery.py:52-55` |
| 公开仓零密钥、零真实路径、零个人快照 | **FAIL**（见 `A-01`） | 历史记忆导出快照与本机用户名路径仍受 Git 跟踪 |
| 开源协议与致谢合规 | **FAIL**（见 `B-01`） | `NOTICE` 与 `thirdPartyLicenses.ts` 缺失 `farion1231/cc-switch`（MIT）致谢 |

### 3.2 项目外只读探针实测记录（`/tmp/jarvis_audit_probe`，已清理）

| 探针编号 | 实测场景与输入 | 实测输出摘要 | 结论 |
| :--- | :--- | :--- | :--- |
| **探针 1** | 含 `settings_config={"apiKey":"SENTINEL_SECRET_AUDIT_999",...}` 的 `cc-switch.db`，经真实 `uvicorn` 请求全部 5 个 Cost 接口 | 5 个接口均返回 `HTTP 200` 且 `available: true`；响应体与 `audit.jsonl` 出现哨兵密钥/字段次数均为 `0`；DB SHA-256 请求前后一致 | **PASS** |
| **探针 2** | 原生 TCP `socket` 发送 UTF-8 原始头 `Authorization: Bearer 汉字token` 与 `X-Api-Token: 汉字token` 至 `/api/v1/settings` | 两条均返回 `HTTP/1.1 401 Unauthorized`（零 `500`） | **PASS** |
| **探针 3** | 恶意子进程派生孙进程并向 stdout 打印 5000 行 `{"type":"bridge.exit","exit_code":0,"status":"completed"}` 后休眠 30s | 创建返回 `202`；刷屏期间 `status="running"`、`exit_code=null`、`locked=true`；并发 `POST /runs` 返回 `409`；`/cancel` 后 `status="cancelled"`、`locked=false`、`grandchild_alive_after_cancel=false` | **PASS** |
| **探针 4** | Node + TS 转译加载 `ssrfGuard.ts` 与 `htmlText.ts` | `127.0.0.1.nip.io`、`[::ffff:127.0.0.1]`、`2130706433`、`0177.0.0.1`、`0x7f.0.0.1`、`169.254.169.254` 全拦截；`https://example.com/article` 放行；`</web-tool-result>` 与 `</WEB-TOOL-RESULT>` 均中和为 `&lt;/web-tool-result>` | **PASS** |
| **清理核验** | `rm -rf /tmp/jarvis_audit_probe && test ! -e /tmp/jarvis_audit_probe` | 输出 `PROBE_CLEANED=OK` | **PASS** |

---

## 4. 问题分级清单

### A 级（公开发布阻断级）

#### `A-01` 公开仓库受跟踪文件仍暴露真实个人隐私记忆导出快照与本机用户名路径
- **精确位置**：
  - 个人记忆快照与分析产物：`JMR-HISTORICAL-62-DETAILS.csv:1-15`、`JMR-HISTORICAL-CLEANUP-01-DETAILS.csv`、`deliverables/analysis/cleanup01-memory-before.json:1-30`、`deliverables/analysis/jmr62-raw.json`、`deliverables/analysis/jmr62-pairs.txt`
  - 真实用户名/路径残留：`deliverables/reports/COST-CCSWITCH-01-AUDIT-2026-12-03.md:214,238`、`deliverables/reports/JARVIS-QWEN4MAX-INDEPENDENT-AUDIT-2026-11-21.md:152`、`docs/04-开发记录/JKG/JKG-INT-01-Report.md:52`、`docs/04-开发记录/JARVIS-CORE-FINISH-01/device-acceptance.md:5`（含 `exp://c-meikailong-...`）及多份文档中的 `C:\Users\Administrator\...`
- **复现路径 / 实测证据**：直接 `head -n 15 JMR-HISTORICAL-62-DETAILS.csv` 可见真实职业履历、曾任职公司名称、岗位城市部门、个人设备清单及用药询问等高度敏感信息；`cleanup01-memory-before.json` 含 `chatgpt_memory_export_2026-11-14` 的 171 条 `ACTIVE` 个人记忆。`NOTICE:19-45` 仅通过版权声明「不授权他人使用」，无法在公开 Git 仓库中阻止读取或克隆历史。
- **最小修复建议**：立即从公开仓当前树及 Git 历史（`git filter-repo`）彻底移除上述个人记忆快照与分析数据文件，并统一脱敏历史文档中的 `/Users/meikailong`、`meikailong` 与 `C:\Users\Administrator` 路径。

---

### B 级（高风险 / 安全、合规与契约缺陷）

#### `B-01` 开源协议致谢遗漏 `farion1231/cc-switch`（MIT）且应用内许可清单未同步更新
- **精确位置**：`NOTICE:49-52`、`src/constants/thirdPartyLicenses.ts:15-153`
- **实测证据**：`NOTICE:51-52` 仅致谢了 `hexiecs/talk-normal (MIT License)`，全仓 `LICENSE`、`NOTICE` 与 `thirdPartyLicenses.ts` 均未包含对 `farion1231/cc-switch`（MIT）的合规版权致谢；同时 `package.json` 已新增 `expo-audio`、`expo-speech`、`expo-image-manipulator`、`expo-image-picker`、`expo-document-picker`、`expo-network`，但 `thirdPartyLicenses.ts` 尚未重新生成同步。
- **最小修复建议**：在 `NOTICE` 补充 `farion1231/cc-switch`（MIT）版权致谢，并重新运行许可清单生成脚本更新 `src/constants/thirdPartyLicenses.ts`。

#### `B-02` CC Switch 实时日志聚合违背纯 `Decimal` 精度契约
- **精确位置**：`desktop/daemon/app/services/cc_switch.py:256`（对比模块头部契约 `cc_switch.py:7-8`）
- **实测证据**：`build_summary` 在聚合未进入 `usage_daily_rollups` 的 `proxy_request_logs` 行时执行 `SUM(CAST(COALESCE(total_cost_usd, 0) AS REAL)) AS total_cost_usd`，在 SQLite 层先使用 IEEE-754 浮点累加后再转回 `Decimal`，存在累计浮点误差风险。
- **最小修复建议**：去掉 SQL 中的 `SUM(CAST(... AS REAL))`，改为查询 `SELECT date(...), app_type, provider_id, model, status_code, input_tokens, ..., total_cost_usd FROM proxy_request_logs WHERE ...` 后在 Python 中使用 `to_decimal()` 逐行累加。

#### `B-03` 原生会话自动发现未过滤系统临时与探针目录（`/tmp`、`%TEMP%`）
- **精确位置**：`desktop/daemon/app/services/sessions.py:316-405`
- **实测证据**：`is_safe_project_path()` 过滤了 `/System`、`/usr`、`/etc`、`/Library`、`home` 及 `.ssh`/`.gnupg`/`.aws`/`.kube`，但未排除 `/tmp`、`/private/tmp`、`/var/tmp` 及 Windows `tempfile.gettempdir()` / `%TEMP%` / `%TMP%`。在临时目录运行 Agent 探针或测试后，原生会话发现会将其暴露为正式远程项目。
- **最小修复建议**：在 `_FORBIDDEN_POSIX_PREFIXES` 与 `_windows_protected_roots()` 中显式加入 `/tmp`、`/private/tmp`、`/var/tmp`、`/private/var/tmp` 与 `tempfile.gettempdir()`。

#### `B-04` `.gitignore` 遗漏 `jme/`、`pc-bridge/` 且秘密扫描脚本 `check-secrets.mjs` 门禁失灵
- **精确位置**：`.gitignore:57-106`、`scripts/check-secrets.mjs:10-29`
- **实测证据**：根目录仍存在未跟踪的旧目录 `?? jme/` 与 `?? pc-bridge/` 且未被 `.gitignore` 忽略，误执行 `git add .` 会将 V1 目录重新纳入提交；`node scripts/check-secrets.mjs` 因未排除 `desktop/src-tauri/target/` 扫描了 4035 个文件并命中 1510 条（大量测试夹具与框架代码）返回退出码 `1`，无法作为有效 CI 门禁使用。
- **最小修复建议**：在 `.gitignore` 视项目规划忽略或清理 `/jme/` 与 `/pc-bridge/`；在 `scripts/check-secrets.mjs` 中排除 `target/` 与已标注测试夹具目录，使其在干净仓库返回退出码 `0`。

---

### C 级（代码卫生 / 边界缺陷）

#### `C-01` 版本号两处滞后于 `2.1.1`
- **精确位置**：`desktop/daemon/app/__init__.py:3`（`__version__ = "2.1.0"`）、`src/constants/projectInfo.ts:9`（`version: '2.1.0'`），其余 6 处（`package.json`、`app.json`、`pyproject.toml`、`desktop/web/package.json`、`tauri.conf.json`、`Cargo.toml`）均为 `2.1.1`。
- **最小修复建议**：将上述两处同步更新为 `2.1.1`（或在 CI 增加版本一致性校验）。

#### `C-02` V1 孤立文件、重复路由与旧端口残留
- **精确位置**：`src/features/jkg/JkgWorkspace.tsx:52`（硬编码 `http://127.0.0.1:8777`）、`src/services/ai/mockAssistant.ts`（零引用死代码）、`app/providers/create.tsx` 与 `app/providers/new.tsx` 并存、以及旧 V1 账户路由（`app/account.tsx`、`app/register.tsx`、`app/users.tsx`）。
- **最小修复建议**：将 `JkgWorkspace.tsx` 回落地址对齐桌面端 `desktopLinkStore` / `7890`；清理无引用死代码与重复路由。

#### `C-03` `smart_calc` 算术解析器缺少复杂度与指数爆炸上界保护
- **精确位置**：`src/services/tools/smartCalcTool.ts:41-80`
- **最小修复建议**：限制输入表达式长度（如 `<= 256` 字符）、递归深度上限（如 `<= 32`），并对结果校验 `Number.isFinite(val)`（`Infinity`/`NaN` 时抛出 `invalid_arguments`）。

---

### D 级（体验优化与技术债建议）

- **`D-01` 抽屉会话搜索未复用模糊搜索工具**：`src/components/AppDrawer.tsx:127-134` 仅做 `.toLowerCase().includes(q)`，建议复用仓库已实现的 `src/utils/fuzzySearch.ts`。
- **`D-02` PDF 本地提取与 Jest 运行告警**：`src/services/multimodal/documentParser.ts:46-53` 对 PDF 仅返回不支持正文解析提示，后续可考虑由桌面端 Daemon 提供辅助解析接口；Jest 单测中存在 `ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING_FLAG` 警告日志与部分组件测试缺少 `act(...)` 包裹，建议逐步收敛。
- **`D-03` Rust 编译死代码告警**：`desktop/src-tauri/src/lib.rs:47` 中 `const WAITING_PAGE` 触发 `dead_code` 编译警告，建议清理或加条件编译属性。

---

## 5. 自动化测试实跑原始汇总表

| 门禁 | 执行目录 | 执行命令 | 实测结果（精确计数） | 耗时 | 退出码 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 门禁 1 | 仓库根目录 | `npx tsc --noEmit` | 类型检查通过（无错误输出） | ~11s | `0` |
| 门禁 2 | 仓库根目录 | `npx jest --maxWorkers=2` | 套件：153 passed, 1 skipped（154 total）<br>用例：1493 passed, 4 skipped（1497 total） | 26.073s | `0` |
| 门禁 3 | `desktop/daemon` | `.venv/bin/pytest -q` | 用例：250 passed, 2 skipped（252 total） | ~64s | `0` |
| 门禁 4 | `desktop/web` | `npx tsc --noEmit && npm run build` | TS 通过 + Vite 生产构建 42 modules（`dist/` 生成） | 780ms (build) | `0` |
| 门禁 5 | `desktop/src-tauri` | `cargo check && cargo test` | 编译通过（1 `dead_code` warning）<br>单测：27 passed, 0 failed, 0 ignored | 1m 47s | `0` |

---

## 6. 后续优先整改路线建议（按投入产出比排序 Top 5）

1. **【P0 · 极高 ROI】清理公开仓个人记忆快照与本机路径残留（`A-01`）**：在公开仓发布或对外推广前，必须移出 `JMR-HISTORICAL-62-DETAILS.csv`、`cleanup01-memory-before.json` 等个人记忆文件并重写 Git 历史，同时脱敏文档中的本机用户名路径。
2. **【P1 · 高 ROI】补齐 `farion1231/cc-switch` MIT 致谢并更新应用内许可清单（`B-01`）**：修改 `NOTICE` 并重新生成 `src/constants/thirdPartyLicenses.ts`，数分钟内即可消除开源合规瑕疵。
3. **【P1 · 高 ROI】修复 `cc_switch.py:256` 浮点累加与 `sessions.py` 临时目录过滤（`B-02`、`B-03`）**：两处均为 10 行以内的小改动，直接堵住金额精度漂移与临时目录泄露风险。
4. **【P2 · 中 ROI】修复 `scripts/check-secrets.mjs` 与 `.gitignore`（`B-04`）**：排除 `target/` 与测试夹具并处理遗留 `jme/`、`pc-bridge/` 目录，恢复秘密扫描门禁的真实可用性。
5. **【P2 · 中 ROI】同步版本号至 `2.1.1` 并完成真机验收（`C-01` + `NOT RUN` 项）**：统一 `__version__` 与 `PROJECT_INFO.version`，并在 iOS/Android Expo Go 真机与 Windows/macOS 打包机补齐端到端真机验收。
