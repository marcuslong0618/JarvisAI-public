# JARVISAI_MASTER_STATUS.md · 项目主状态台账

> ⚠️ **时效声明（2026-11-20 由 JARVIS-HANDOFF-CLEANUP-01 追加）**
>
> 本文件正文停在 **2026-11-12 / HEAD `bd3361b`**，其中 P0 至 JMR-FINISH-01 的许多结论已过时（JMR 已完成六轮独立审计并 PASS、JKG 核心已落盘、成本 Tab 已接入、后端基线已到 1546）。
>
> **接手入口只认仓库根 [`DEVELOPMENT-HANDOFF.md`](DEVELOPMENT-HANDOFF.md)。** 本文件保留为“分阶段状态台账”的历史记录，正文未改写。
>
> 本文自称“唯一主状态台账”的前提已不成立：2026-11-17 之后的阶段状态不再在此维护。

---

## 2026-12-26 开发进度同步（移动端 Android 主力化 Phase 1 与稳定性修复）

- **核心交付项**：
  1. **Android 主力化 Phase 1 骨架**：完成 `app.json` 前台服务与通知权限对齐、`npx expo prebuild --platform android` 原生工程切出，以及纯 Apache-2.0 Kotlin 原生桥接 `JarvisSandboxModule` / `JarvisAgentForegroundService` 设计；移动端上线纯黑白「Linux 沙盒」管理页（`app/sandbox.tsx`、`LinuxSandboxScreen.tsx`，含单顶栏修复与 iOS 非 Android 平台友好降级卡片）及对话页「随身编程沙盒」开关与 `L2/L3` 审批确认条（`SandboxCodingBar.tsx`、`linux_file_ops` / `linux_exec`）。
  2. **云同步契约对齐**：对齐 `src/services/auth/authClient.ts` 与 `app/account.tsx` 对 `/v1/sync/push`、`GET /v1/sync/pull` 的 `namespace`（`preferences`）与 `records` 结构。
  3. **SQLite 持久化外键修复**：修复 `SqliteChatRepository`（`resolvePersistedModelId` 校验与 `ensureConversationExists` 事务前置保护）与 `chatStore.ts` `persistenceQueue`（跳过已删除会话的残留写入），消除 `Error code 19: FOREIGN KEY constraint failed`。
  4. **SSE 流式错误与推理内容兜底**：升级 `sseParser.ts` 与 `authClient.ts` 的 `streamCloudChatCompletion`，识别 SSE `error` 事件、兼容 JSON 响应体并兜底 `reasoning_content`，避免错误响应被渲染为「这条消息没有内容」。
- **验证情况**：
  - `tests/unit/sandboxBridge.test.ts`、`tests/unit/linuxSandboxScreen.test.tsx`、`tests/unit/jarvisHubAuth.test.ts`、`tests/unit/chatForeignKeyGuard.test.ts`、`tests/db/chatPersistence.test.js`、`tests/unit/chatStore.test.ts` 全部通过；
  - 改动文件 `npx tsc --noEmit` 0 个报错；
  - 待后续项：本机 Android Studio SDK Manager 重装完整 NDK `27.1.12297006` 并启动模拟器完成 `./gradlew assembleDebug` 与 `adb install -r` 实机安装验收。

---

## v3.2.1 里程碑同步（2026-12-25）

- **核心交付项**：
  1. **桌面端极速文件搜索 V2（`desktop/daemon/app/services/fast_search_index.py`）**：纯 Python 标准库 SQLite WAL + FTS5 搜索引擎（办公文档白名单、内部缓存与敏感目录拉黑、独立 `PRAGMA query_only = ON` 只读查询连接、两阶段并发索引、中文 2-gram 正文穿透、GB2312 拼音首字母、自然时间/来源/格式词解析、同大小 SHA-256 跨软件去重、版本簇折叠与 `diff_files` / `open` / `locate` / `copy` 闭环）；工作台新增「极速搜文件」黑白极简面板（`FastSearchPanel.tsx`），`jai_chat` `file_search` 透传来源/片段/版本字段。
  2. **桌面端体验修复**：修复 `MarkdownContent.tsx` 对话区 Markdown 管道表格渲染、历史会话标题省略号截断与侧栏账户卡片防重叠。
  3. **Windows 秒级热更新脚本（`desktop/win/sync-win-hot.ps1`）**：支持自动检测安装目录并镜像同步 `daemon/app` 与 `web/dist`，重启桌面端与端口 `7890` 健康探活，修改前后端无需重编 Rust / NSIS。
  4. **纯静态单色极简官网（`website/`）**：支持四端 `v3.1.0` 直链下载、自动操作系统识别高亮与 `SHA256SUMS.txt` 校验，可直接部署至 Cloudflare Pages（`trumpcard.cn`）。
- **验证情况**：
  - `desktop/daemon`：`pytest` 全量与专项（含 `test_fast_search.py`、`test_media_ops.py`）通过；
  - `desktop/web`：`npm run build`（`tsc --noEmit && vite build`）通过；
  - 本机 `D:\JAID\Jarvis Desktop` 已通过 `sync-win-hot.ps1` 实测热更新生效，实时检索接口 `elapsed_ms` 约 40–60 ms。

---

## v2.1.0 里程碑同步（2026-12-05）

- **统一单仓与版本对齐**：手机端（`package.json`、`app.json`、`src/constants/projectInfo.ts`）与桌面端（`desktop/daemon`、`desktop/web`、`desktop/src-tauri`）统一升级至 `v2.1.0`。
- **核心交付项**：
  1. 手机端 + 桌面端统一单仓架构（`desktop/daemon` + `desktop/web` + `desktop/src-tauri`）。
  2. 双模 JME 与双向增量同步（手机本地 SQLite 与桌面内置 JME 统一视图及同步）。
  3. 桌面内置 JME + CC Switch 成本管控 + 电脑端模型统一管理与同步。
  4. Expo Go 单开关局域网发现配对（`desktopLinkStore` + 扫码/局域网自动发现）。
  5. 首页「远程项目」原生 Agent 历史对话与续聊（Claude Code / Codex / OpenCode 会话读取与续聊）。
- **诚实口径与待完成项**：
  - `desktop/src-tauri` 源码、守护进程监管逻辑与配置已合并就绪，当前环境待安装 Rust 工具链完成原生包编译与端到端真机打包验证。
  - 真机多场景交互细节仍在持续打磨中。

> 本文件是 JarvisAI 项目**唯一**主状态台账。创建依据：本次任务要求更新
> `JARVISAI_MASTER_STATUS.md`；经检查项目根目录与 `deliverables/reports/`
> 均不存在同名或等效状态台账文件（`README.md` 的「当前状态」是产品介绍
> 章节且已过时，`docs/CHANGELOG.md` 是变更日志模板与阶段验收记录模板，
> `docs/PROJECT.md` 是 V1.0 范围说明，三者均不是状态台账）。因此只创建
> 本文件，不重复创建第二套。

| 项目 | 值 |
| --- | --- |
| 最后更新 | 2026-11-12 18:10 GMT+8 |
| 工作区 | `D:\JarvisAI` |
| Git 分支 / HEAD | `main` / `bd3361b987d9865f853fc61dfc10a0819d757499` |
| 工作区状态 | 44+ 个其他阶段既有 `M`、2 个已暂存 `D`、大量 `??`；**全部保留，未清理未提交** |
| 当前任务 | P0-03A-REMEDIATION（实施后安全缺口整改与复验） |
| 任务性质 | 正式代码整改，非只读审查 |

---

## 1. 总体状态

| 领域 | 状态 | 说明 |
| --- | --- | --- |
| P0-03A 批次 A+B 安全防线 | 已实施（上游） | 测试期 AST 双档扫描、环境隔离、配置守卫、路径白名单、27 例安全专项 |
| **P0-03A 整改（本轮）** | **已实施，等待用户与 ChatGPT 最终验收** | 六项整改 R1–R6，详见 `deliverables/reports/P0-03A-Remediation-Execution-Report.md` |
| 全量测试 | **382 passed / 0 failed / 0 skipped / exit 0**（四次独立运行一致：118.22s / 86.17s / 93.50s / 56.77s） | `cd jme && .venv/Scripts/python.exe -B -m pytest tests/ -o addopts= -q` |
| 安全门禁 | 无条件强制，`collected=27/27 critical=19/19 remediation=40/40`，执行期 `executed=67 passed=67 skipped=0` | 6 类人为削减全部 exit 2 |
| 生产数据库 | v5，三件套 SHA 与 P0-02A 基线逐字一致 | 本轮零连接、零 SQL、零迁移、零备份/恢复 |
| 第一阶段迁移策略 | 全部拒绝，零数据库访问 | `apply_pending()` 拒绝判断前置；离线诊断归位 `plan_pending()` |
| 生产服务 | **未启动** | 未调用生产 API、未读取生产 token |
| 批次 C | **未实施** | 启动保护、connection.py 全局 pragma、backup/restore 整改、App 侧 TS、v5 副本验证 |
| JKG / JMR / JPA 功能开发 | **未开始** | 任务书第九节明确禁止本轮进入 |
| CI | 仓库无 `.github/workflows` 或其它 CI 配置 | 本地入口为 `pytest tests/ -o addopts= -q` |

---

## 2. 本轮整改六项结论

| 项 | 结论 | 关键产物 |
| --- | --- | --- |
| R1 测试安全门禁 + A-4/A-6 端到端 | 常规入口已修复；`--noconftest` 是未消除的 P0 边界（RK-01） | `jme/tests/conftest.py`、`jme/tests/test_p0_remediation_gate.py` |
| R2 迁移拒绝路径 | 已修复，零数据库访问 | `jme/app/database/migrations.py`、`test_p0_remediation_r2.py` |
| R3 dry-run 零写入 | 已修复，零持久化副作用 | `jme/app/services/initial_import.py`、`test_p0_remediation_r3.py` |
| R4 生产访问旁路 | 调用链/脚本/测试会话层有效控制；进程级阻断边界已明确列出 | `jme/app/core/production_guard.py`、`scratch_check.py`、`scratch_probe.py`、`test_p0_remediation_r4.py` |
| R5 并发修改防护 | 单一写入者、修改前后哈希/备份/diff 齐备、无并发写入 | `.workbuddy/p0-03a-remediation-backup/` |
| R6 独立复核 | **两位相互独立的只读 Agent 均已完成**：`general-purpose-1` 裁定「部分通过 / 验收不通过」，`general-purpose-2` 裁定「部分通过（不判通过，也不判不通过）」；主 Agent 依任务书第八条 administrative 裁定「最终验收不通过」 | `P0-03A-Remediation-Independent-Review.md` |

---

## 3. 交付物索引

| 文件 | 内容 |
| --- | --- |
| `deliverables/reports/P0-03A-Remediation-Execution-Report.md` | 整改执行总报告 |
| `deliverables/reports/P0-03A-Remediation-Test-Evidence.md` | 测试命令、统计、关键证据 |
| `deliverables/reports/P0-03A-Remediation-Independent-Review.md` | 独立审查结果（五分类） |
| `deliverables/reports/P0-03A-Remediation-Risk-Register.md` | 遗留风险、影响范围、下一阶段方案 |
| `JARVISAI_MASTER_STATUS.md` | 本文件 |

上游报告（未改动）：`JarvisAI-Memory-2-P0-03A-Batch-A-B-Implementation-Report.md`、
`JarvisAI-Memory-2-P0-03A-Safety-Gap-Review.md`、`JarvisAI-Memory-2-P0-03-Implementation-Report.md`。

---

## 4. 未决事项与阻塞项

| # | 事项 | 状态 |
| --- | --- | --- |
| 1 | RK-01：`--noconftest` 使整套测试防线失效（EXIT=0、门禁 0 行输出） | **P0 未修复**，需下一阶段独立审批（抽独立 pytest 插件 + 统一入口 wrapper + CI 固化） |
| 1a | RK-13 `PYTEST_ADDOPTS` 注入检测死代码、RK-14 `--collect-only` 不对账、RK-15 关键用例同名空壳替换、RK-17 R5 无自动机制 | **独立审查新发现**，均需单独批次修复 |
| 2 | 进程级生产访问阻断 | 架构边界，需 OS 级 ACL / 只读挂载 / 低权账户 |
| 3 | 批次 C 全部排除项 | 未实施，需另行授权 |
| 4 | 上游 P0-03A §14 八项待决（P0-05 启动保护方案 B、P2-07 口径统一等） | 未裁定 |
| 5 | 历史第三方并发写入者归属 | 未查明（本轮已排除本团队） |
| 6 | 生产库 v5 副本独立验证、一致性备份 | 未做 |

---

## 5. 下一步

1. 等待用户与 ChatGPT 对整改报告做最终验收。
2. 单独审批 RK-01 的 `--noconftest` 加固方案，不要与功能开发混批。
3. 任何生产迁移审批前先完成备份/恢复整改与 v5 副本验证。
4. 保持第一阶段运行纪律：不启动服务、不调用生产 API、不执行迁移/备份脚本。
5. **本轮结束后立即停止**：不进入 P0-05 以外的新架构重构，不进入 JKG / JMR / JPA 功能开发。

---

## 6. P1-01 状态更新（2026-11-12 20:44 GMT+8）

> 本节由唯一整合报告 `deliverables/reports/JarvisAI-2.0-P1-01-Development-Report.md` 同步写入。本文件仍是项目**唯一**主状态台账，未新建第二套台账，§1–§5 全部保留为上一批次历史记录。P1-01 是用户另行下达的新开发批次，与 §5 第 5 条的「上一批次结束后停止」不构成冲突。

| 领域 | 上一状态（§1） | 本轮状态 |
| --- | --- | --- |
| 生产数据库 | v5，三件套哈希固定 | **v6**：`schema_migrations=[1,2,3,4,5,6]`，v6 对象 18/18；另装 P1 追加对象 4/4（`p1_tasks` / `p1_task_events` 及两索引）。35 条原始记忆行数与内容摘要 `db531bac…a69` 前后不变，`integrity=ok` |
| 迁移阻断 | 四入口全 `MigrationBlocked`，零数据库访问 | **保持不变**：`migrations.py` 未被修改，MIGRATIONS 仍为 v1..v6。v5→v6 由独立显式通道 `jme/scripts/upgrade_to_v6.py`（用户 2026-11-12 授权）执行，非解除阻断、非绕过 |
| 权威规格 | V1.0 `docs/spec/01-项目总体架构设计.md` | **V2.0 Upgrade**：`docs/JarvisAI-2.0-Authority-Spec.md`；冲突时以新规格为准，旧文档全部保留 |
| P1 统一治理基座 | 未开始 | **代码已交付但独立审查裁定不通过**：P1-A~E 五个组件 + 21 例验收测试；`p1-reviewer` 只读审查给出 3 项【实测确认】P0（签名密钥可由客户端 token 离线伪造 / ORM 门被 raw SQL 全面绕过 / 派生投影可间接取得写连接），均**未修复** |
| JMR / JKG / JPA | 未开始 | **规格已定义，模块本体未实现**；JKG 三表、JPA 建议卡片与 HTTP 路由未落地 |
| 全量测试 | 382 passed / exit 0 | **403 passed / 0 failed / exit 0**（`403 passed, 1 warning in 122.52s`）；门禁 `27/27 + 19/19 + 40/40`，执行期 `67/67/67/0/0`。测试通过不等于安全验收通过 |
| 权威规格一致性 | — | V2.0 已形成，但 §3/§4.2/§8/§13 四处「全覆盖」表述被独立审查 P2-5 证伪，待修订（U-11） |
| RK-01 | P0 未修复 | **仍未修复**：`--noconftest` 实测 `EXIT=0 / GATE_LINES=0 / 403 tests collected`；保留独立状态，未宣称修复 |
| P0-03A 最终验收 | 整改部分完成，最终验收不通过 | **不变**：整改部分完成，最终验收不通过，唯一 P0 阻塞项仍为 RK-01 |
| **本批次验收裁定** | — | **不通过**（独立审查不通过 + 3 项 P0 未修复 + RK-01 未消除 + 治理默认关闭）。不宣称功能验收完成；详见整合报告 §0 / §10.2 |

### 6.1 本轮新增未完成项（不掩盖）

| ID | 事项 | 状态 |
| --- | --- | --- |
| U-01 | 治理进程级开关默认关闭；接入应用启动路径需改 `jme/app/main.py`（P0 批次 C 禁区） | 下一批，需单独授权 |
| U-02 | `ApprovalService` 的 `SENSITIVE_PII` 双授权与 `AUTH_PASSED` 接入签名 grant | 下一批；当前保持原 fail-closed 拒绝 |
| U-03 | JMR / JKG / JPA 模块本体、JKG 三张表、JPA HTTP 路由 | 规格定义完成，代码未实现 |
| U-04 | RK-01 独立修复与复验（抽独立 pytest 插件 + 统一入口 wrapper + CI 固化） | 未安排进本批次，状态保持 P0 |
| U-05~U-07 | App 侧接入、密钥轮换演练、纯 raw SQL 写入封堵 | 未修复；U-07 已被独立审查 P0-2 实测确认（`approval_service.py:301` / `search_index.py:44` 即现存 raw UPDATE） |
| **U-08** | **签名密钥与客户端共享 token 物理隔离**（独立审查 P0-1） | **P0 未修复**；需用户裁定独立密钥来源（密钥文件 / `JME_P1_GRANT_KEY` / Ed25519） |
| **U-09** | **写入治理门下沉到连接级 + 收编两条 raw 写入口**（独立审查 P0-2） | **P0 未修复** |
| **U-10** | **只读投影结构性隔离**（独立审查 P0-3） | **P0 未修复** |
| U-11 / U-12 | 规格四处不实表述修订（§3/§4.2/§8/§13）；独立审查 P1/P2 共 10 项（grant TOCTOU、TaskRegistry 断链、审计可伪造、成本非原子、测试恒真断言等） | 未修复，详见整合报告 §10.2 |

### 6.2 备份与回滚锚点

`jme/backups/pre-v6-20261112-122112/`（`manifest.json`）：`jme.db` 245760 B / `32d034c6…d5f`；`jme.db-wal` 914672 B / `f9027b81…54`；`jme.db-shm` 32768 B / `b547a9d9…83`；一致性快照 `jme-v5-consistent-snapshot.db` 323584 B / `87c1def5…38`。回滚为文件级恢复，禁止 `DROP TABLE`。

---

## 7. P1 安全收口状态（2026-11-12 21:38 GMT+8）

> 依据《P1 安全收口至 P5 核心模块完整验收及 iOS 真机测试任务书》第三节；阶段报告 `deliverables/reports/JarvisAI-2.0-P1-Security-Closure-Report.md`。本文件仍是唯一主状态台账。

| 项 | 上一状态（§6） | 本阶段状态 |
| --- | --- | --- |
| P0-1 签名密钥 | 由 `api_token` 派生，可离线伪造 | **已修复**：`app/governance/key_material.py` 服务端独有密钥（env 或 0600 独立文件），`KEY_SCHEME` v2，`verify()` 校验 issued_at；动态反例验证 token 派生 MAC ≠ 服务端 MAC |
| P0-2 写入绕过 | ORM 门被 raw SQL / Core / bulk 全面绕过 | **已修复**：连接级 `before_cursor_execute` 门（每 engine 注册，fail-closed 语句分类）+ 保留 ORM 门；四类绕过实测被拒，授权上下文内可收编 |
| P0-3 投影隔离 | `_projection._manager` 可拿回写连接 | **已修复**：`ReadOnlyProjection` 只存路径、`mode=ro` 连接；`ModuleProjection` 只持读函数与路径，写入探针被拒；digest 覆盖全列 |
| RK-01 | `--noconftest` → `EXIT=0 / GATE_LINES=0` | **第二轮完全闭合**：`jme/p0_gate_dist/` pytest11 分发包 + `pytest.ini required_plugins` + 统一入口 `scripts/run_tests.py`；`--noconftest` 与 `-o addopts=` 组合实测 `GATE_LINES=2`，`-k` / `--ignore` 削减 `EXIT=2`。部署前置：新环境需安装该分发包 |
| 统一治理接入 | 仅测试调用，未接应用 | **已接入**：`config.p1_governance_enabled`（默认关）、`Container.governance`、`integration.authorized_operation` 包装 MemoryService / ApprovalService、`/api/v1/p1/*` 路由；启用态 7 例 HTTP 测试通过，现有 `/api/v1/memories` 在治理开启时仍可写 |
| 全量回归 | 403 passed | **456 passed / 0 failed / EXIT=0**（`456 passed, 1 warning in 124.80s`）；conftest 门禁 `67/67/67`，独立插件门禁 `456/456/456`（各轮日志 440 / 451 / 456 均保留） |
| 数据库 | v6 + P1 表 4/4 | **无新增表/列、无迁移**；`schema_migrations` 仍 `[1..6]`；新增本地服务端密钥文件 `<data_dir>/.p1_grant_key` |
| 测试计数 / 断言 | 27 / 40 下限 | **未改计数、未删用例、未降断言**；2 例旧测试随接入更新为更强断言（新增服务端主体 / grant / 审计校验 + raw SQL 拒绝） |

### 7.1 未完成与限制条件

| ID | 事项 | 状态 |
| --- | --- | --- |
| U-P1-01 | 裸跑 `pytest --noconftest -o addopts=` 仍绕过插件；wrapper 与 CI 纪律层拒绝该参数 | CONDITIONAL 限制，需 `pytest11` 分发包才能进程级强制 |
| U-P1-02 | 独立审查 P1/P2 共 10 项（grant TOCTOU、TaskRegistry 断链、审计可伪造、成本非原子、恒真断言、规格四处不实表述等） | 按任务书登记后续，未扩大范围 |
| U-P1-03 | 治理默认关闭，生产启用需用户裁定 | 已完成接入与启用态测试 |
| U-P1-04 / 05 | PII 双授权接入签名 grant、密钥轮换与多进程一致性演练 | 下一批次 |
| R-17 / R-18 | 并行工作线登记的 P0 流程事件仍未裁定 | 裁定权归项目负责人与 ChatGPT |

### 7.2 后续阶段准入

P2（JMR）准入条件：P1 独立复核给出 PASS / CONDITIONAL PASS 且限制条件不影响核心业务闭环；`456 passed` 保持；各轮 P0 反例复核通过；本报告与台账同步完成；**用户对 §7.4 的架构边界作出裁定**。**独立复核结论与阶段裁定见阶段报告 §6 / §10 / §12。**

### 7.3 第二轮安全收口（2026-11-12 22:08 GMT+8）

第一轮独立复核 `p1-closure-reviewer` 裁定**不通过**，实测确认 3 项 P0：① 治理启用后默认不激活（首个业务请求绕过整条防线）；② SQLite 触发器内部写绕过 Engine 门；③ `ModuleProjection` 经函数 `__globals__` + 明文路径取得可写连接（`engine.raw_connection()` 同样绕过）。另有 3 项 P1、4 项 P2。复核同时确认**未删测试 / 未降断言 / 未改计数**（27/40 常量一致、440 collected=440 executed、0 skipped）。

第二轮按 7 条复评条件全部修复（详见阶段报告 §11）：`create_app` 启动即激活；每条 DBAPI 连接 `set_authorizer` 拦触发器与 raw 连接；投影改不透明 token；`maintenance_write` 收编 GET / FTS / 向量状态；`service_principal` 取 `grant_key_version`；`p0_gate_dist` pytest11 分发包闭合 RK-01 残留；`content_fingerprint` 去 `api_token` 化并保持 003-B1 fail-closed 契约。附带 P2：分类器写动词检测、`TrustedPrincipal` max-age。

- 全量回归 **`451 passed / EXIT=0`**，两个门禁同时在位；新增 `jme/tests/test_p1_closure_v2.py` 等动态反例。
- 第二轮独立复评 Agent `p1-recheck` **在途，结论未回传**；第一轮「不通过」未由本台账自行撤销。
- **本阶段裁定：CONDITIONAL HOLD**，P2 不放行。
- 新增威胁模型边界 RK-P1-G：可执行任意 Python 的派生模块需独立进程 + OS 只读权限才能彻底隔离（已写入 `projection.py` 类 docstring）。
- 部署前置：新环境必须先安装 `jme/p0_gate_dist/` 分发包，否则 `required_plugins` 会让 pytest 拒绝启动。
- **P2–P6 均未执行**；P6 环境阻碍（Windows 10、无 Xcode / iOS 工具链、无 `ios/` 工程）已提前核实，未伪造任何真机测试结果。

### 7.4 第二轮复评与第三轮修复（2026-11-12 22:35 GMT+8）

- 第二轮独立复评 `p1-recheck` 裁定**不通过**：① 投影 `view.read_memories.__func__.__globals__` 等价残留（可解析 db_path 后 `sqlite3.connect` 写库，绕过三层门）；② 启用态 `/memories/extract`、`/memories/import` 返回 403；③ `maintenance_write` 全局放行、DDL 未保护、`CREATE_TRIGGER` 判据无效。复评确认①启动即激活、②DBAPI 门、④核心 CRUD 无 500、⑤key_version、⑥RK-01（含 `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1` → `Missing required plugins`）、⑦无 token 派生密钥残留、分类器 15 变体 0 mismatch **全部闭合**；451 collected=451 executed、0 skipped、27/40 未改。
- 第三轮修复：extract / import 改为**服务入口**授权（避免 repository 层授权导致 SQLite `database is locked`）；`maintenance_write` 收窄为列级白名单；raw DBAPI 的 DROP/ALTER/CREATE DDL 纳入 `SQLITE_DENY`；删除无效分支与误导性 helper。新增 5 例动态反例，全量 **`456 passed / EXIT=0`**。
- **唯一未闭合项**：投影「派生模块只读」的**进程内绝对隔离**。只要派生模块能执行任意 Python，即可经 `__builtins__.__import__` 或自行 `sqlite3.connect(db_path)` 绕过所有进程内门；单进程架构无法闭合，需**独立只读查询进程 + OS 只读句柄**。复评明确此限制**不影响 HTTP 核心业务闭环**，但直接影响 P1 宣称的安全目标。
- **本阶段裁定：CONDITIONAL HOLD（待用户裁定）**，P2 暂不放行。用户选项：**A（建议）** 接受「受限调用方 + 独立进程/OS 只读权限」为部署硬前置，把进程内绝对隔离降级为 P1 后续项并放行 P2；**B** 保持 HOLD，新增独立只读查询进程后重新独立验收。主 Agent 不再做第四轮同进程等价修补（任务书第十节禁止无限期审查）。

---

## 8. 项目负责人裁定、第三轮独立复核与 P2 准入（2026-11-12 23:0x GMT+8）

> 依据《JarvisAI 2.0 · P1 CONDITIONAL PASS 正式架构裁定与 P2 JMR 开发任务书》。本文件仍是**唯一**主状态台账，§1–§7.4 全部保留为历史记录；§7.4 的「CONDITIONAL HOLD（待用户裁定）」已被本节的正式裁定取代。独立复核报告：`deliverables/reports/JarvisAI-2.0-P1-Third-Round-Independent-Review.md`。

### 8.1 正式裁定与准入

| 项 | 状态 |
|---|---|
| 项目负责人裁定 | **方案 A：P1 安全收口 CONDITIONAL PASS**，有条件放行 P2 JMR；**不得标记为正式 PASS**、不得宣称单进程架构实现任意派生模块强制只读隔离 |
| 第三轮独立复核 `p1-third-review`（只读、与开发 Agent 分离） | **CONDITIONAL PASS**；无超出裁定范围的可利用 P0；限制条件**不影响 JMR 核心业务闭环** |
| 代码基线 | `main` / HEAD `bd3361b987d9865f853fc61dfc10a0819d757499`（执行前重新核对）；工作区 223 项既有改动全部保留，无 Git 写操作 |
| 全量回归 | 复核 Agent 实跑 `456 passed, 1 warning in 138.25s`；主 Agent 独立复跑 `456 passed, 1 warning in 135.50s`，EXIT=0；conftest 门禁 `67/67/67`、插件门禁 `456/456/456`，`0 skipped`、27/40 常量一致、无测试删除 / 降断言 / 排除用例 |
| 启用态 HTTP | 15 条路径全部 200/201，无 403/500（CRUD / GET(touch) / 搜索 / FTS 重建 / 审批 / Extract / Import） |
| RK-01 | 运行时门禁实测闭合（`GATE_LINES=2`、削减 `EXIT=2`、`PYTEST_DISABLE_PLUGIN_AUTOLOAD=1` → `EXIT=4`）；**§14 #10 `[冻结]` 条款不擅改，是否重裁 RK-01 状态由项目负责人裁定** |
| **P2 JMR 准入** | ✅ **放行**（须先完成设计审查、每个核心功能先定验收标准再实现） |
| JKG / JPA / P6 iOS / 生产治理开关 / 生产库迁移 | **均未执行**；不得擅自提前启动 |

### 8.2 完整风险登记（既有 10 条一条未删、未弱化）

| 风险 | 当前处理 | 对 JMR 闭环 |
|---|---|---|
| 进程内任意 Python 代码隔离不足 | **已接受的 CONDITIONAL 限制**（方案 A） | 不影响 HTTP 闭环；JMR 按受信任内部模块设计，禁止加载不可信第三方 Python；不得把 `assert_read_only()==True` 当隔离证据 |
| 独立查询进程尚未完成 | **生产部署硬前置**（IPC 授权 + OS 只读句柄 + 异常处理 + 逃逸测试 + 独立复核 + 负责人验收） | 不影响 P2 开发 |
| grant 消费 TOCTOU | 后续安全修复与复核（实测两线程 verify 同一 ISSUED 均 True） | JMR 不自行签发 / 消费 grant，原始记忆写一律经 `GovernedMemoryGateway`，以 task_id+run_id+源 id 幂等去重 |
| TaskRegistry 与治理链路不完整 | 后续治理强化 | JMR 调度层显式 `AuditBus.record` + `CostGovernor.enforce/record` 补偿 |
| 审计伪造及审计完整性 | 后续安全强化 | JMR 只用固定 `trigger="JMR"` 与固定服务端主体，不接收客户端身份串 |
| 成本账本非原子 | 后续治理强化 | `enforce` 前置 / `record` 后置；非 `CostBlockedError` 异常不吞、走 `TaskRegistry.fail` |
| PII 双授权与 `AUTH_PASSED` | **保持 fail-closed，未完成前不得开放** | JMR 派生文本自行 `assert_writable` |
| 密钥轮换与多进程一致性 | 后续专项验证 | JMR 不接触密钥、不缓存 principal/grant |
| 规格中不准确的完整覆盖表述 | **已修订 5 处非冻结事实表述**（§8.4）；§14 #10 冻结条款冲突只登记提请裁定 | 以源码事实为准 |
| 数据库迁移 R-17 / R-18 | 单独保持待裁定状态 | JMR 不执行迁移、不新增表列、不连生产库 |
| Windows 缺 iOS 构建工具链 | P6 前准备 macOS + Xcode 环境 | 与 P2 无关；不得伪造真机结果 |

**本轮新增 4 条（第三轮复核实测，补登记）**：

| ID | 级别 | 内容 | 处置 |
|---|---|---|---|
| RK-P1-H | P1 | `projection.py:68-69,94-107,326-361` 的 `assert_read_only()` 在 `__globals__` 逃逸后仍返回 `read_only: True`（自证式断言），并经 `/api/v1/p1/status`、`/api/v1/p1/memories` 暴露；`:68-69` 注释与实测不符 | 不得当隔离证据；待批准后改字段名 / 加 `boundary` 声明 / 修注释 |
| RK-P1-I | P2 | `p1_gate.py:248-257,203-204`：maintenance 窗口内多种 DDL 未被 authorizer 拒绝（业务数据改写仍被拒，窗口仅 3 个服务端固定点，HTTP 不可达） | 待批准后把 DDL deny 移到窗口分支之前 |
| RK-P1-J | P2 | `p1_gate.py:264-278,269`：`REINDEX` 判据失效（arg1 为索引名、arg2 为 None）；`SQLITE_DROP_TRIGGER` default 13 与真实值 16 不符 | 待批准后改用表级判定、删除错误 default |
| RK-P1-K | P2 | DDL action 集合未覆盖 VIEW / ANALYZE / VTABLE 等，防御纵深不全 | 后续统一「非白名单即 DENY」 |

**待批准小修**：上述三项涉及 `projection.py` / `p1_gate.py`（P1 核心安全模块），按任务书第七部分须先提交修改理由、影响范围、测试方案，经项目负责人批准后单独实施；本批次**未改这两处代码**。

### 8.3 历史口径合并（不篡改历史行）

§7.1 U-P1-01「裸跑 `-o addopts=` 仍绕过插件」与 §7.3「`p1-recheck` 在途、结论未回传」均为**当时状态记录**，保留原文；当前事实以 §7.4、§8.1 与第三轮独立复核报告为准：`p0_gate_dist` pytest11 分发包 + `required_plugins` 已闭合裸跑残留，第二轮复评结论已回传并被本次裁定收口。§6 的 P1-01「不通过」为上一批次独立审查结论，不因本裁定撤销其历史效力。

### 8.4 权威规格修订

`docs/JarvisAI-2.0-Authority-Spec.md` 修订 5 处**非 `[冻结]`** 事实性表述：§3:62（三层门归因 + 派生表不在保护范围）、§3:64（`enforce` 默认 True + 启动即激活）、§4.2:84（服务端独有密钥 + `p1-hmac-sha256-v2`）、§5:92（`ApprovalService` / `LifecycleService` 职责归属）、§8:134-137（审计字段齐备 ≠ 不可伪造）、§13:197（投影非进程级隔离）。**未改动** §0 / §6 / §7 / §11 / §14 冻结内容。逐条 diff 见 `JarvisAI-2.0-P2-JMR-Architecture-Design.md`。

### 8.5 模型与执行边界

本会话实际可用模型为 WorkBuddy 当前会话模型（Tencent Hunyuan Hy），主 Agent 与两个只读 Agent 均运行于该模型；**未调用** DeepSeek V4.1 Flash / GPT-6 High / GLM-5.3-Flash，不虚构模型调用。独立安全复核由分离的只读 Agent 完成，未由主开发 Agent 代替。本批次未连接生产凭证、未启动生产服务、未启用生产治理开关、未执行生产数据库迁移 / `DROP` / 清库 / 恢复 / 回滚、未删除测试 / 降低断言 / 修改计数、未伪造任何测试或真机结果。

### 8.6 下一阶段

P2 JMR：先出架构设计并做只读设计审查 → 每个核心功能先定验收标准 → 测试先行 + 实现 → 真实隔离库动态验收 + 全量回归 → 独立验收 Agent 复核 → 4 份报告与唯一主台账同步。**JMR 未通过独立验收前不得进入 JKG**；P2 完成后提交项目负责人与 ChatGPT 共同审查，**不自行宣布阶段验收**。

---

## 9. JMR-FINISH-01 冲刺交付（2026-11-17）

> 依据《WorkBuddy 冲刺总任务书：JMR-FINISH-01》。本节只追加当前事实，§1–§8 历史记录原文保留，不因本轮开发撤销其历史效力。最终裁定权归项目负责人；本台账不自行宣布 JMR 阶段验收通过。

### 9.1 交付范围

| 任务 | 当前状态 | 交付物 |
|---|---|---|
| JMR-01 独立验收 | 独立报告已重启 | `deliverables/reports/JMR-FINISH-01-JMR01-INDEPENDENT-REVIEW.md` |
| JMR-02 HTTP + Container | 完成 | `app/api/routes/jmr.py`、Container 懒装配、10 条端点、`tests/test_jmr_api.py` |
| JMR-03 审核桥接 | 完成 | `app/jmr/bridge.py`、通用 lifecycle 防绕过、`tests/test_jmr_review_bridge.py` |
| JMR-04 追溯/TTL/代数/并发 | 完成 | provenance 12 键、evidence、TTL、generation/watermark、`tests/test_jmr_provenance_expiry.py` |
| JMR-05 调度 | 完成 | 阶段超时、手动重试、持久化熔断、批量；无定时/后台执行 |
| JMR-06 成本治理 | 完成 | `cost_policy` 预算视图 + 现有 `CostGovernor`；日/月同表视图 |
| JMR-07 安全隐私 | 完成 | CREDENTIAL DENY、PII HOLD、sensitivity 元数据、无在线外发 |
| JMR-08 收口 | 工程收口完成，待负责人裁定 | `deliverables/reports/JMR-FINISH-01-FINAL-REPORT.md` |

### 9.2 验证数字（最终轮）

| 项 | 实际值 |
|---|---|
| 后端全量 | 1023 收集 / 1023 通过 / 0 失败 / 0 跳过 |
| 安全门禁 | `27/27 + 40/40`，`filters=none`，`skipped=0` |
| 前端 `tsc` | 退出码 0 |
| 前端 Jest | 467 通过 / 4 跳过 / 0 失败 |
| 数据库 | `MIGRATIONS=[1,2,3,4,5,6]`；零 DDL、零迁移 |
| 3 个历史失败 | 已按测试契约修正，未删除、未 skip、未降低断言 |
| JMR-01 独立复核 | 独立 Agent 对最终工作区复跑 1023/1023/0/0；十四条 14 PASS / 0 CONDITIONAL；建议提交负责人裁定为通过，保留 JMR-03 历史口径、JMR-05/06/07 条件与既有风险 |

### 9.3 边界与未完成

- 未启动 JKG / JPA / 语音 / 工具；未启用定时或后台自动任务；未启用生产治理开关；未连接生产库、未执行迁移。
- JMR-01 独立验收结论与 JMR-08 最终验收均待负责人裁定；独立 Agent 不自行宣布 PASS。
- 既有风险仍有效：签名密钥泄露到 Git 历史、共享 Token、无人员身份、进程内隔离不足、审计非密码学不可伪造、PII 双授权 U-02 未接通。
- JMR-03 依据冲刺任务书要求“与现有 JME 审批链正确衔接”，会调用现有 `LifecycleService`；这与历史任务拆解的保守路径不同，已在最终报告中登记。
- 2026-11-17 真机测试 `JMR-DEVICE-TEST-01`：iPhone 14 Pro / iOS 27.0.1 / Expo Go 58.0.8；App 基础交互、真实 AI 聊天、JME 检索、JMR 后端 API、审核链路通过；**无 JMR 提案 UI、成本页未接真实数据**（`DEVICE-B01/02`），未发现 A 类问题。见 `deliverables/reports/JMR-DEVICE-TEST-01-REPORT.md`。
