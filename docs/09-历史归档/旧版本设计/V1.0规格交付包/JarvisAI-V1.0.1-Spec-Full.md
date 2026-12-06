# JarvisAI V1.0.1 技术规格（完整版）

> 生成日期：2026-11-09
> 状态：V1.0.1 第二轮审查修订完成。未创建业务代码，未调用真实付费 API。
> 项目根目录：`D:\JarvisAI`
> 权威顺序：`docs/PROJECT.md` 的红线 → 本规格 → 旧文档。
> 说明：本文件由 `docs/spec/` 自动合并生成。Mermaid 代码块可在 GitHub、Typora、VS Code Mermaid 插件或 https://mermaid.live 中渲染。

---

## 本版本修订要点

1. 预算月份只允许 01–12，拒绝 `2026-00` / `2026-13` / `2026-19`。
2. V1 不自动重试任何请求；手动重试是新请求、新流水。
3. 隐私描述明确：本地持久化，但模型请求会发送必要上下文给所选服务商。
4. 备份默认加密；明文需主动选择并风险确认。
5. Expo SDK 先确认 Expo Go 兼容性，再锁定；禁止无条件 latest。
6. 四个 Tab：对话、记忆、成本、设置。
7. Provider 路径与能力可配置；LongCat / OpenCode Go 走 Custom Provider；Responses API 不支持。
8. 数据库自检 42 项通过；类型契约严格模式 0 error。

---

## 文件清单

| # | 文档 | 行数 | 大小 |
|---|---|---:|---:|
| 1 | V1.0.1 交付说明 | 242 | 8.4 KB |
| 2 | 项目入口 README | 50 | 2.4 KB |
| 3 | 产品定位、范围与工程红线 | 112 | 6.7 KB |
| 4 | 开发环境与构建（部分待 P1 更新） | 256 | 7.8 KB |
| 5 | V1.0.1 技术规格索引 | 195 | 10.4 KB |
| 6 | 01 项目总体架构设计 | 320 | 20.8 KB |
| 7 | 02 工程目录结构 | 254 | 16.5 KB |
| 8 | 03 数据库设计 | 623 | 35.9 KB |
| 9 | 04 API 接口设计 | 419 | 28.2 KB |
| 10 | 05 长期记忆引擎设计 | 391 | 17.7 KB |
| 11 | 06 成本控制系统设计 | 487 | 22.1 KB |
| 12 | 07 UI 页面与交互规范 | 442 | 20.6 KB |
| 13 | 08 安全设计 | 316 | 14.7 KB |
| 14 | 09 测试方案 | 348 | 16.8 KB |
| 15 | 10 分阶段开发任务清单（44 项） | 649 | 34.0 KB |
| 16 | 11 第一阶段实施指令 | 449 | 14.7 KB |
| 17 | 12 技术风险与待确认事项 | 203 | 20.2 KB |
| 18 | 附录 A：数据库结构 v1（可执行 SQL） | 341 | 19.9 KB |
| 19 | 附录 B：类型契约（Provider、预算、路由、记忆、备份） | 537 | 16.8 KB |
| 20 | 附录 C：数据库结构自检脚本（42 项） | 359 | 18.5 KB |
| 21 | 附录 D：变更记录与阶段验收模板 | 156 | 8.1 KB |

---

## 目录

1. V1.0.1 交付说明（`deliverables/DELIVERY-V1.0.1.md`）
2. 项目入口 README（`README.md`）
3. 产品定位、范围与工程红线（`docs/PROJECT.md`）
4. 开发环境与构建（部分待 P1 更新）（`docs/DEVELOPMENT.md`）
5. V1.0.1 技术规格索引（`docs/spec/README.md`）
6. 01 项目总体架构设计（`docs/spec/01-项目总体架构设计.md`）
7. 02 工程目录结构（`docs/spec/02-工程目录结构.md`）
8. 03 数据库设计（`docs/spec/03-数据库设计.md`）
9. 04 API 接口设计（`docs/spec/04-API接口设计.md`）
10. 05 长期记忆引擎设计（`docs/spec/05-长期记忆引擎设计.md`）
11. 06 成本控制系统设计（`docs/spec/06-成本控制系统设计.md`）
12. 07 UI 页面与交互规范（`docs/spec/07-UI页面与交互规范.md`）
13. 08 安全设计（`docs/spec/08-安全设计.md`）
14. 09 测试方案（`docs/spec/09-测试方案.md`）
15. 10 分阶段开发任务清单（44 项）（`docs/spec/10-分阶段开发任务清单.md`）
16. 11 第一阶段实施指令（`docs/spec/11-第一阶段实施指令.md`）
17. 12 技术风险与待确认事项（`docs/spec/12-技术风险与待确认事项.md`）
18. 附录 A：数据库结构 v1（可执行 SQL）（`docs/spec/schema/v1_init.sql`）
19. 附录 B：类型契约（Provider、预算、路由、记忆、备份）（`docs/spec/contracts/jarvis-contracts.d.ts`）
20. 附录 C：数据库结构自检脚本（42 项）（`docs/spec/schema/verify_v1_schema.mjs`）
21. 附录 D：变更记录与阶段验收模板（`docs/CHANGELOG.md`）

---


<!-- ===== FILE: deliverables/DELIVERY-V1.0.1.md ===== -->

# JarvisAI V1.0.1 技术规格交付说明

> 生成日期：2026-11-09
> 版本：V1.0.1（第二轮审查修订）
> 状态：架构与技术文档阶段完成。**未创建业务代码，未调用真实付费 API。**
> 原 V1.0 交付包保留在 `deliverables/`，本版本不覆盖原文件。

---

## 1. 本版本修订内容

| 编号 | 修订 | 原因 | 影响文件 |
|---|---|---|---|
| 1 | 预算周期月份只允许 01–12 | 原 CHECK 允许 `2026-00`、`2026-13`、`2026-19` | `v1_init.sql`、`03`、`verify_v1_schema.mjs`、`09` |
| 2 | V1 取消所有自动重试 | `fetch` 异常无法可靠区分“未发出”与“已发出但响应丢失”；重发可能重复计费而本地只记一次 | `04`、`06`、`09`、`10`、`12`、`v1_init.sql` |
| 3 | 明确“一次用户请求 = 一条流水” | 原 SQL 注释“每次尝试一行”与 API“自动重试只结算一次”冲突 | `v1_init.sql`、`03`、`04`、`06` |
| 4 | 隐私边界改写 | 原 PROJECT 写“全部数据落在本机”，不准确 | `PROJECT.md`、`01`、`08`、`README.md` |
| 5 | 备份默认加密 | 原 PROJECT 写“可选加密”，与安全设计不统一 | `PROJECT.md`、`01`、`03`、`07`、`08` |
| 6 | Expo SDK 锁定规则 | 不得一边锁 SDK 58，一边无条件使用 latest 模板 | `01`、`10`、`11`、`12`、`DEVELOPMENT.md` |
| 7 | 四个 Tab 统一 | 原 PROJECT P1 写“三个页面” | `PROJECT.md`、`12` |
| 8 | Provider 路径与能力可配置 | 不假定所有供应商兼容 `/models`、`/chat/completions`、SSE、usage、`max_tokens` | `v1_init.sql`、`contracts`、`01`、`03`、`04`、`09`、`10`、`12` |
| 9 | LongCat / OpenCode Go 统一走 Custom Provider | 不内置未核实的模型 ID、价格、路径与能力 | `01`、`04`、`12` |
| 10 | Responses API 明确为 V1 不支持 | 避免误以为兼容 Responses 协议 | `PROJECT.md`、`01`、`04` |

---

## 2. 数据库修订

### 2.1 预算周期

```sql
CHECK ((ledger = 'dev' AND period_key = 'once')
    OR (ledger = 'runtime'
        AND period_key GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'
        AND CAST(substr(period_key, 6, 2) AS INTEGER) BETWEEN 1 AND 12))
```

新增测试：

- 接受：`2026-01`、`2026-06`、`2026-12`
- 拒绝：`2026-00`、`2026-13`、`2026-19`

### 2.2 Provider 能力字段

新增：

- `chat_completions_path`：默认 `/chat/completions`，必须以 `/` 开头
- `models_path`：默认 `/models`，必须以 `/` 开头
- `supports_usage`：默认 1；为 0 时一律按本地估算记账

保留并按需配置：

- `supports_stream`
- `supports_stream_usage`
- `supports_models_endpoint`
- `max_tokens_field`（在 `models` 表）
- `thinking_mode`（在 `models` 表）
- `supports_temperature`（在 `models` 表）

### 2.3 流水规则

- 每次尝试一行，不得合并。
- V1 不自动重试，因此一次用户请求 = 一次尝试 = 一行流水。
- `attempt_no` 在 V1 恒为 1；手动重试是新请求，新流水。
- 未来若引入协议级重试，每次尝试必须单独一行、单独计费，预留覆盖全部尝试。

---

## 3. 网络错误重试结论

**V1 不自动重试任何请求。**

原因：

1. `fetch` 抛出异常时，客户端无法可靠判断请求是否已经到达服务商。
2. 如果服务商已处理并计费，而客户端重发且本地只记一次，会导致本地费用少于可能实际费用。
3. 无法可靠区分时，按最保守策略处理：不自动重试，网络错误按预留额计入。

用户手动重试：

- 重新路由、重新门禁、新预留、新流水。
- 首次请求与手动重试各保留一条流水，账本只多不少。

---

## 4. 隐私与备份

### 4.1 隐私边界

- 本地持久化：会话、消息、记忆、账本、设置、Key。
- 外部传输：模型请求会把必要的 system 提示词、最近消息、可能注入的记忆、模型 ID 与输出设置发送给用户选择的服务商。
- 不自建服务器、不云同步、不做账号。
- 用户可查看服务商 Base URL，并对自定义服务商的信任负责。
- 不再使用“所有数据只在本机”的表述。

### 4.2 备份

- 默认 AES-256-GCM 加密。
- 明文导出必须主动选择并勾选风险确认，未勾选时不可导出。
- API Key 不在备份中；恢复后需要重新录入。

---

## 5. SDK 锁定与页面数量

### 5.1 SDK

1. P1 先记录 iPhone 上 Expo Go 实际支持的 SDK。
2. 若支持 SDK 58，则锁定 58；否则锁定其支持的最新稳定版。
3. 使用对应官方模板，不无条件使用 `create-expo-app@latest`。
4. 提交 `package.json` 与 `package-lock.json`。
5. 升级 SDK 必须单独任务并经用户确认。

### 5.2 页面

统一为四个 Tab：

- 对话
- 记忆
- 成本
- 设置

模型、流水、备份等作为二级页面，不增加第五个 Tab。

---

## 6. Provider 扩展

V1 只保留 `openai_chat` 协议。DeepSeek、OpenAI、LongCat、OpenCode Go 的接入方式：

| 供应商 | 接入方式 | 说明 |
|---|---|---|
| DeepSeek | `vendor_preset = deepseek` | 预置地址、路径、能力、峰谷规则；仍需实际验证 |
| OpenAI | `vendor_preset = openai` | 地址、模型、价格、参数待验证 |
| LongCat | `vendor_preset = custom` | 不内置模型 ID、价格、路径、能力 |
| OpenCode Go | `vendor_preset = custom` | 不内置模型 ID、价格、路径、能力 |
| 其它兼容服务 | `vendor_preset = custom` | 逐项配置并验证 |

逐项能力：

- 对话路径
- 模型列表路径
- 是否支持模型列表
- 是否支持流式
- 是否返回 usage
- 流式是否返回 usage
- 输出上限字段
- 思考模式
- temperature
- 鉴权方式（V1 默认 Bearer；非 Bearer 必须实测）

Responses API：**V1 不支持**。

---

## 7. 测试结果

2026-11-09 实际运行：

| 检查 | 命令 | 结果 |
|---|---|---|
| 数据库自检 | `node docs/spec/schema/verify_v1_schema.mjs` | **42 项全部通过** |
| 类型契约 | TypeScript 5.9.3 严格模式编译 | **0 error** |
| 文档结构 | 44 个任务、13 份 Markdown | **0 问题** |
| 文档链接 | 21 份 Markdown、9 个链接 | **0 断链** |

数据库测试从 33 项增加到 42 项，新增 9 项：

- 自定义 Provider 路径与能力可配置（1）
- 对话路径必须以 `/` 开头（1）
- 模型列表路径必须以 `/` 开头（1）
- `2026-01` / `2026-06` / `2026-12` 接受（3）
- `2026-00` / `2026-13` / `2026-19` 拒绝（3）

非法数据拒绝用例从 14 个增加到 19 个。

---

## 8. 仍存在的风险

| 风险 | 说明 | 处理阶段 |
|---|---|---|
| Expo Go SDK 兼容性 | 尚未在 iPhone 上确认 | P1 |
| iOS FTS5 trigram | Node 通过，真机未验证 | P2 |
| `VACUUM INTO` | Node 通过，expo-sqlite 未验证 | P2/P6 |
| 独占事务并发 | 真机未验证 | P4 |
| 网络错误是否已计费 | 无法可靠判断，V1 用“不重试 + 保守计费” | P3/P4 |
| LongCat / OpenCode Go 能力 | 路径、鉴权、SSE、usage、max_tokens 未验证 | P3 |
| OpenAI 模型与价格 | 未核实 | P3 |
| GPT-6.1 Sol | 未核实到该名称 | 立即 |
| EAS 免费证书安装 | 未验证 | P7 |
| PBKDF2 性能 | Hermes 耗时未测 | P6 |

完整清单见 `docs/spec/12-技术风险与待确认事项.md`。

---

## 9. 是否建议冻结 V1.0.1

**建议冻结 V1.0.1 作为 P1 开发基线**，理由：

1. 必须修复的 3 项已完成，并有可执行测试。
2. SQL、TypeScript 契约、文档三者已同步。
3. 数据库自检 42 项通过，类型契约 0 error。
4. 剩余风险集中在“真机/供应商验证”，属于 P1–P3 的实施验证，不再是文档设计缺口。

**冻结前建议用户确认**：

1. Expo Go 实际支持的 SDK 版本。
2. 是否初始化 Git 并开始 P1。
3. 是否接受“不自动重试、手动重试为新请求”的策略。
4. 是否接受 LongCat / OpenCode Go 统一走 Custom Provider。

---

## 10. 包内容

```
JarvisAI-V1.0.1-Spec/
├── DELIVERY-V1.0.1.md
├── README.md
├── JarvisAI-V1.0.1-Spec-Full.md
├── JarvisAI-V1.0.1-Spec-Core.md
├── docs/
│   ├── PROJECT.md
│   ├── CHANGELOG.md
│   ├── DEVELOPMENT.md
│   └── spec/
│       ├── README.md
│       ├── 01–12
│       ├── schema/v1_init.sql
│       ├── schema/verify_v1_schema.mjs
│       └── contracts/jarvis-contracts.d.ts
```

原 V1.0 文件保留：

- `JarvisAI-V1.0-Spec.zip`
- `JarvisAI-V1.0-Spec-Full.md`
- `JarvisAI-V1.0-Spec-Core.md`
- `DELIVERY.md`

---


<!-- ===== FILE: README.md ===== -->

# JarvisAI

个人自用的 iPhone AI 助手。React Native + Expo + TypeScript，本地优先，无自建服务端，无账号，无上架。数据默认本地持久化；模型请求会把必要上下文发送给所选服务商。

## 文档

| 文件 | 内容 |
|---|---|
| [docs/PROJECT.md](docs/PROJECT.md) | 定位、V1.0 范围、阶段验收、工程红线 |
| [docs/spec/README.md](docs/spec/README.md) | **V1.0 技术规格（权威）**：架构、目录、数据库、API、记忆、成本、UI、安全、测试、任务清单 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 早期初稿：分层、目录、数据流、主题、性能（冲突处以 spec 为准） |
| [docs/DATABASE.md](docs/DATABASE.md) | 早期初稿：表结构、索引、迁移、备份格式 |
| [docs/API.md](docs/API.md) | 早期初稿：Provider 接口、流式实现、错误处理、路由 |
| [docs/BUDGET.md](docs/BUDGET.md) | 早期初稿：双账本、计价、并发预留、预警 |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | 环境、依赖、构建、Git 规范 |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | 变更与阶段验收记录 |
| [deliverables/DELIVERY-V1.0.1.md](deliverables/DELIVERY-V1.0.1.md) | V1.0.1 技术规格交付包：zip、完整合并版、核心合并版；v1.0 原包保留 |

## 快速开始

```bash
cd JarvisAI
npm install          # P1 生成 package.json 后可用
npx tsc --noEmit
npx expo start --clear
```

iPhone 用相机扫终端二维码，在 Expo Go 中打开。手机与电脑需同一 Wi-Fi；内网隔离时加 `--tunnel`。

## 当前状态

P0：文档完成。**V1.0.1 技术规格第二轮修订完成**，代码尚未开始。下一步是 `docs/spec/11-第一阶段实施指令.md` 的 P1。

规格文档自检（2026-11-09 第二轮）：

- `node docs/spec/schema/verify_v1_schema.mjs` → **42 项全部通过**
- TypeScript 契约严格模式编译 → 0 error
- 文档结构 44 项任务、0 断链
- 未调用真实付费 API，未创建业务代码

环境实测（2026-11-09）：Node v24.19.0 / npm 11.17.0 / git 2.55.0.windows.5。Expo SDK 候选 58，P1 时按 iPhone 上 Expo Go 实际支持的版本锁定，不无条件使用 latest。

## 约束

- API Key 只进 SecureStore
- 价格来自数据库表，不写死在代码里
- 预算不足不静默放行
- 路由只向低价降级，不自动升价
- 数据库只 `ALTER` 迁移，不 drop 重建

---


<!-- ===== FILE: docs/PROJECT.md ===== -->

# JarvisAI V1.0 — 项目说明

## 1. 定位

个人自用的 iPhone AI 助手。不上架 App Store，不做多用户，不做账号体系，不自建服务器。数据默认保存在本机；使用模型时，必要的对话上下文会发送给用户选择的模型服务商。

参考对象是钢铁侠的 J.A.R.V.I.S.：一个安静的、记得住事的、知道自己花了多少钱的助手。

### 1.1 数据边界与隐私

| 项目 | 说明 |
|---|---|
| 本地持久化 | 会话、消息、记忆、账本、设置保存在本机 SQLite；API Key 保存在 iOS Keychain（SecureStore） |
| 外部传输 | 发起模型请求时，App 会把**必要的对话上下文**发送给用户选择的服务商，包括 system 提示词、最近的消息、可能注入的长期记忆、模型 ID 与最大输出设置 |
| 服务商处理 | 服务商可能按其隐私政策记录请求；这部分不受 App 控制。用户应在选择服务商前查看其政策 |
| 不自建服务器 | App 不经过自有网关，不把数据上传到本项目控制的服务器 |
| 不云同步 | V1 不做账号、云同步、跨设备同步 |
| 记忆注入 | 记忆可能被注入模型上下文；用户可全局关闭记忆，或在单个会话中关闭（`memory_mode = off`） |
| 服务商选择 | 用户可添加、修改服务商，并查看其 Base URL；自定义服务商的信任责任由用户承担 |
| 遥测 | V1 不接入分析或崩溃上报 SDK |
| 删除 | 用户可在设置中清空本地数据；备份文件由用户自行保管，删除 App 数据不会自动删除已导出的备份 |

**禁止表述**：“所有数据都只在本机”“数据绝不离开设备”。准确表述是：“数据默认本地持久化；模型请求会把必要上下文发送给所选服务商。”

## 2. V1.0 的范围边界

### 做

| 模块 | 内容 |
|---|---|
| 对话 | 多模型对话、多轮上下文、流式输出、停止/重生成/复制/删除 |
| 模型接入 | DeepSeek、OpenAI-compatible、自定义 Base URL；LongCat、OpenCode Go 等通过 Custom Provider 接入；模型切换 |
| 路由 | 手动模式（用户指定即用）+ 自动模式（按任务类型选模型） |
| 成本 | 请求前预估、请求中预留、请求后结算、分模型统计、双预算账本 |
| 记忆 | 本地记忆库、候选提取、去重、检索、增删改查 |
| 数据 | SQLite 持久化、备份导出（默认加密）、备份恢复；明文导出必须主动选择并确认风险 |
| 界面 | Apple 原生风格、深浅色、iPhone 14 Pro 优先适配 |

### 不做

- 注册 / 登录 / 云同步
- 服务端代理、自有网关
- 向量检索（V1.0 用 SQLite FTS5，向量留到 V2）
- 语音交互、工具调用（留接口位，不实现）
- Responses API（V1 只实现 OpenAI-compatible Chat Completions；Responses 留到 V2）
- 后台管理系统、Web 端

## 3. 技术栈锁定

| 层 | 选型 | 说明 |
|---|---|---|
| 框架 | React Native + Expo | 官方稳定版，不追新；SDK 版本在 P1 按 iPhone 上 Expo Go 实际支持版本锁定，AI 不得擅自升级 |
| 语言 | TypeScript | `strict: true`，不允许 `any` 逃逸（必要时 `unknown` + 收窄） |
| 路由 | Expo Router | 文件路由 |
| 数据库 | expo-sqlite | 原生 SQLite，支持 WAL |
| 密钥 | expo-secure-store | Keychain，仅存 API Key |
| 状态 | Zustand | 轻量，不做全局大 store |
| 请求 | fetch + ReadableStream | 不引入 axios |
| 构建 | EAS Build（免费额度）/ 本地 Xcode | 二选一，见 DEVELOPMENT.md |

依赖新增须在 `docs/DEVELOPMENT.md` 的依赖清单里登记用途与体积影响。

## 4. 预算

| 账本 | 额度 | 统计口径 |
|---|---:|---|
| 开发账本 | 200 元（一次性） | App 内调用 + 手动登记的 OpenCode / 编辑器调用 |
| 运行账本 | 100 元 / 月 | App 内日常使用 |

两本账独立核算，不互相抵扣。详见 `docs/BUDGET.md`。

开发账本分配建议：DeepSeek Flash 80 / DeepSeek V4-Pro 25 / GPT 类模型 75（名称与价格待核实）/ 预留 20。可在总额不变的前提下调整。

## 5. 阶段计划与验收

| 阶段 | 内容 | 验收硬指标 |
|---|---|---|
| P1 | 基础工程 | `npx tsc --noEmit` 零错误；iPhone 真机预览可打开；四个 Tab（对话、记忆、成本、设置）可导航；Git 首次提交 |
| P2 | 数据库与存储 | 杀进程重启后会话与消息仍在；Key 不在 SQLite 任何表；`user_version` 迁移不丢数据 |
| P3 | 模型接入 | DeepSeek 与自定义端点均可流式对话；停止生成 200ms 内断开；4xx 不重试；网络错误不自动重试，用户手动重试视为新请求 |
| P4 | 成本中心 | 每次请求必有 usage 记录；并发 10 请求不越过预算；无 usage 时 `is_estimated=1` 并在 UI 标注 |
| P5 | 长期记忆 | 记忆可增删改查；同义重复不重复入库；检索注入不超过配置上限条数 |
| P6 | 体验优化 | 流式滚动 60fps 不掉帧；深浅色全页面覆盖；备份→清库→恢复 数据一致 |
| P7 | 独立安装 | 打包 ipa 装到个人 iPhone，连续运行 72h 无崩溃，数据持久 |

每个阶段结束提交一次 Git，提交信息格式 `P<n>: <模块> <动作>`。

## 6. 关键约束（工程红线）

1. API Key 只进 SecureStore。不进源码、不进 SQLite、不进日志、不进 Git。
2. 价格不写死在业务代码。所有单价来自 `model_prices` 表，可改、可追溯生效时间。
3. 预算不足不静默放行。拦截时必须给出可见提示，并说明是哪个账本、差多少钱。
4. 路由不自动升级到更贵的模型。降级只往低价方向走。
5. 聊天记录不无差别写进长期记忆。必须经过候选提取 + 去重 + 授权。
6. 数据库升级只允许 `ALTER` / 新建表 + 数据迁移，禁止 drop 后重建。
7. 不把全部功能写进一个页面文件。页面只做渲染与事件分发。
8. 不假定供应商兼容。`/chat/completions` 路径、`/models`、SSE、usage、`max_tokens` 字段必须逐项配置或经过实际验证；LongCat、OpenCode Go 等一律通过 Custom Provider 接入。
9. 不得宣称“所有数据只在本机”。必须明确：本地持久化，但模型请求会把必要上下文发送给用户选择的服务商。
10. 备份默认加密；明文导出必须由用户主动选择并确认风险。

## 7. 交付物清单

- [x] 开发文档（本目录 7 份）
- [ ] 可运行源码
- [ ] iOS 构建配置（`eas.json` / Bundle ID / 签名说明）
- [ ] 数据库结构（见 `DATABASE.md`，落地为 `src/services/database/migrations/`）
- [ ] DeepSeek Provider / OpenAI-compatible Provider
- [ ] 模型路由、成本计算、预算监控、长期记忆模块
- [ ] 备份与恢复
- [ ] 测试报告
- [ ] Git 提交记录

---


<!-- ===== FILE: docs/DEVELOPMENT.md ===== -->

# JarvisAI — 开发环境与构建

## 1. 本机环境实测（2026-11-09）

在 `<HOME>\WorkBuddy\2026-11-06-15-28-22` 下执行：

```
node -v            → v22.22.2
npm -v             → 10.9.7
git --version      → git version 2.55.0.windows.3
npx expo --version → 58.1.19
where opencode     → 未安装（Could not find files for the given pattern(s)）
JarvisAI/          → 不存在，已创建 JarvisAI/docs
```

结论：Node / npm / Git / Expo CLI 满足开发要求，OpenCode 需另行安装。

### 1.1 安装 OpenCode

```bash
npm i -g opencode-ai
opencode --version
```

若公司网络限制 npm 全局安装，改用：

```bash
npm i --prefix "$USERPROFILE/.local" opencode-ai
export PATH="$USERPROFILE/.local/node_modules/.bin:$PATH"
```

### 1.2 iPhone 预览所需

- iPhone 14 Pro 与电脑同一 Wi-Fi。
- App Store 安装 **Expo Go**（SDK 版本需与项目匹配；候选为 Expo SDK 58，P1 先确认 Expo Go 实际支持版本并锁定，不无条件使用 latest；若版本不符则走 dev build）。
- Windows 无法跑 iOS 模拟器，必须真机。真机首次连接需要 Expo 账号（免费）。

## 2. 创建工程

```bash
cd "<HOME>/WorkBuddy/2026-11-06-15-28-22"
# 仅当 latest 生成的 SDK 与已确认的 Expo Go SDK 一致时使用；正式步骤见 docs/spec/11
npx create-expo-app@latest JarvisAI --template blank-typescript
cd JarvisAI
```

`blank-typescript` 模板不带 Expo Router，需手动接入：

```bash
npx expo install expo-router react-native-safe-area-context react-native-screens \
  expo-linking expo-constants expo-status-bar
```

`package.json` 增加：

```json
{
  "main": "expo-router/entry",
  "scripts": {
    "start": "expo start",
    "ios": "expo start --ios",
    "android": "expo start --android",
    "tsc": "tsc --noEmit",
    "lint": "expo lint"
  }
}
```

`app.json` 关键字段：

```json
{
  "expo": {
    "name": "JarvisAI",
    "slug": "jarvisai",
    "scheme": "jarvisai",
    "version": "1.0.0",
    "orientation": "portrait",
    "userInterfaceStyle": "automatic",
    "newArchEnabled": true,
    "ios": {
      "supportsTablet": false,
      "bundleIdentifier": "com.<yourname>.jarvisai",
      "infoPlist": { "NSFaceIDUsageDescription": "用于解锁本地加密备份" }
    },
    "plugins": ["expo-router", "expo-secure-store", "expo-sqlite"],
    "experiments": { "typedRoutes": true }
  }
}
```

## 3. 依赖清单

| 包 | 用途 | 阶段 |
|---|---|---|
| expo | 运行时与工具链 | P1 |
| expo-router | 文件路由 | P1 |
| react-native-safe-area-context | 安全区（刘海/底部条） | P1 |
| react-native-screens | 原生屏幕栈 | P1 |
| expo-constants / expo-linking | 路由与深链依赖 | P1 |
| expo-status-bar | 状态栏样式 | P1 |
| zustand | 轻量状态 | P1 |
| expo-sqlite | 本地库 | P2 |
| expo-secure-store | Keychain 存 Key | P2 |
| expo-file-system | 备份导出/导入 | P2 |
| expo-document-picker | 选择备份文件恢复 | P6 |
| expo-sharing | 导出分享 | P6 |
| react-native-markdown-display | Markdown 渲染 | P3 |
| react-native-svg | 图标与趋势图 | P4 |
| expo-crypto | 备份加密的随机数与哈希 | P6 |
| @react-native-async-storage/async-storage | 轻量 KV 兜底 | P1（可选） |

禁止引入：axios、redux、任何 UI 组件库（RN Elements / Paper / NativeBase）。界面手写，避免样式与 Apple 风格冲突。

安装统一用 `npx expo install <pkg>`，由 Expo 决定与当前 SDK 兼容的版本，不要用 `npm i` 直接装 RN 相关包。

## 4. TypeScript 严格配置

```json
{
  "extends": "expo/tsconfig.base",
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "exactOptionalPropertyTypes": false,
    "baseUrl": ".",
    "paths": { "@/*": ["src/*"] }
  },
  "include": ["**/*.ts", "**/*.tsx", ".expo/types/**/*.ts", "expo-env.d.ts"]
}
```

`exactOptionalPropertyTypes` 关掉：Expo 与 RN 的类型定义里有大量 `foo?: T` 与 `foo: T | undefined` 混用，开启后报错量大于收益。

验收命令：

```bash
npx tsc --noEmit
```

要求：0 error。warning 允许存在但需在提交信息中记录。

## 5. 启动与真机预览

```bash
cd JarvisAI
npx expo start --clear
```

终端显示二维码后：

1. iPhone 打开「相机」，对准二维码。
2. 点击弹出的 Expo Go 链接。
3. 首次加载 30–60 秒（打包 JS bundle）。

若手机连不上（同一 Wi-Fi 但局域网隔离，常见于公司网络）：

```bash
npx expo start --tunnel
```

`--tunnel` 需要 `@expo/ngrok`，首次会提示安装。tunnel 模式延迟高但能穿透内网。

## 6. iOS 独立安装

### 6.1 方案对比

| 方案 | 成本 | 有效期 | 限制 |
|---|---|---|---|
| Expo Go | 0 | 长期 | 只能跑 JS 层；缺少自定义原生模块；启动需连开发机或已发布更新 |
| EAS Build + 免费证书（Personal Team） | 0 | 7 天，需重签 | 需 Apple ID（免费）；每 7 天重装一次 |
| EAS Build + 付费开发者账号 | $99/年 | 1 年 | 项目定位个人自用，暂不购买 |
| 本地 Xcode 构建 | 0 | 7 天（免费证书） | 需要 Mac，Windows 无法直接构建 |
| AltStore / SideStore 自签 | 0 | 7 天，自动重签 | 需一台常开设备做 AltServer |

推荐路径：先在 Windows 上把 P1–P6 用 Expo Go 跑通，到 P7 再决定签名方式。若最终只是自用，`EAS Build` + Personal Team 7 天重签够用，且全流程不需要 Mac。

### 6.2 EAS Build 步骤

```bash
npm i -g eas-cli
eas login
eas build:configure
```

`eas.json`：

```json
{
  "cli": { "version": ">= 5.0.0", "appVersionSource": "local" },
  "build": {
    "preview": {
      "distribution": "internal",
      "ios": { "simulator": false, "buildConfiguration": "Release" }
    },
    "production": { "ios": { "buildConfiguration": "Release" } }
  }
}
```

构建：

```bash
eas build --platform ios --profile preview
```

完成后终端给出安装链接，iPhone Safari 打开安装。首次安装需在「设置 → 通用 → VPN与设备管理」信任证书。

Bundle Identifier 必须与 `app.json` 里 `ios.bundleIdentifier` 一致，首次构建后不可更改（改了就是另一个 App，数据不共享）。

### 6.3 免费证书 7 天过期

过期后 App 打不开（闪退）。重新 `eas build` 并用同一 Bundle ID 覆盖安装，本地 SQLite 数据保留（沙盒不随重装清除，除非先卸载）。

跑一个日历提醒，每 6 天重签一次，避免中途失效。

## 7. Git 规范

```bash
cd JarvisAI
git init
printf 'node_modules/\n.expo/\ndist/\n*.jks\n*.p8\n*.p12\n*.mobileprovision\n.env\n.env.*\n*.jvbackup\nios/\nandroid/\n' > .gitignore
git add -A
git commit -m "P1: 初始化 Expo + TypeScript 工程"
```

提交信息：`P<阶段>: <模块> <动作>`，例：`P3: provider 接入 OpenAI-compatible 流式`。

分支：`main` 保持可运行；功能在 `feat/<模块>` 上做，完成后合并。个人项目不强制 PR。

禁止提交：`eas.json` 里的密钥字段、任何 `*.jvbackup`、`.env`。

## 8. 每阶段检查清单

```bash
npx tsc --noEmit          # 类型
npx expo-doctor           # 依赖兼容性
npx expo start --clear    # 能启动
```

三项全过再提交。

## 9. 常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| `Unable to resolve module` | 缓存脏 | `npx expo start --clear`；仍失败则 `rm -rf node_modules .expo && npm i` |
| 手机扫码后白屏 | bundle 未加载完 / 网络隔离 | 等 60s；改用 `--tunnel` |
| `SDK version mismatch` | Expo Go 版本与新 SDK 不符 | 降 SDK 或改用 dev build |
| SecureStore 在模拟器报错 | 模拟器 Keychain 受限 | 用真机测 |
| `withExclusiveTransactionAsync is not a function` | expo-sqlite 版本过低 | `npx expo install expo-sqlite` 升到 SDK 对应版本 |

---


<!-- ===== FILE: docs/spec/README.md ===== -->

# JarvisAI V1.0 技术规格

> **状态**：规格草案 v1.0.1（2026-11-09 第二轮修订）。
> **用途**：让另一个 AI 编程工具（OpenCode + DeepSeek）只依靠本目录，就能理解架构并按阶段实施，不需要重新设计系统。
> **范围**：本阶段只做架构、技术调研与文档。**未创建任何业务代码**，未调用真实付费 API。
> **项目根目录**：`D:\JarvisAI`。产品红线仍以 `docs/PROJECT.md` 第 6 节为准。

---

## 1. 文档优先级

从高到低：

1. `docs/PROJECT.md`：产品定位、范围、阶段验收、工程红线。
2. `docs/spec/`：本目录，V1.0 技术规格。
3. `docs/ARCHITECTURE.md`、`DATABASE.md`、`API.md`、`BUDGET.md`、`DEVELOPMENT.md`：早期初稿。与 spec 冲突处，以 spec 为准；冲突清单见 `12-技术风险与待确认事项.md` 第 3 节。
4. `README.md`：项目入口。

**权威数据源**：

| 内容 | 权威文件 |
|---|---|
| 数据库结构 | `schema/v1_init.sql`（可执行验证） |
| 数据类型与服务契约 | `contracts/jarvis-contracts.d.ts`（可编译验证） |
| 业务规则 | `01`–`08` 文档 |
| 任务与验收 | `10`、`09` |
| 未核实信息 | `12` |

---

## 2. 阅读顺序

### 人类读者

1. `01-项目总体架构设计.md`：先看目标、技术选型、架构图、账本边界。
2. `02-工程目录结构.md`：知道代码放哪、依赖怎么走。
3. `03-数据库设计.md`：表、字段、索引、迁移、备份视角。
4. `04-API接口设计.md`：Provider、流式、超时、重试、路由。
5. `06-成本控制系统设计.md`：预算怎么算、怎么拦。
6. `05-长期记忆引擎设计.md`：记忆怎么提取、去重、注入。
7. `07-UI页面与交互规范.md`：页面长什么样、怎么操作。
8. `08-安全设计.md`：Key、日志、备份、清空数据。
9. `09-测试方案.md`：怎么测、怎么验收。
10. `10-分阶段开发任务清单.md`：按任务实施。
11. `11-第一阶段实施指令.md`：P1 的直接指令。
12. `12-技术风险与待确认事项.md`：开工前必看。

### AI 编程工具

1. 先读 `PROJECT.md` 第 6 节与 `12` 第 2–5 节（红线与未核实项）。
2. 读 `01`、`02`、`04`、`06`（架构、目录、接口、预算）。
3. 读当前阶段对应的任务（`10`）与测试（`09`）。
4. 读 `schema/v1_init.sql` 与 `contracts/jarvis-contracts.d.ts`。
5. 严格按 `10` 的任务顺序执行，不提前实现后续阶段。

---

## 3. 文档索引

| 文件 | 内容 | 关键产出 |
|---|---|---|
| `01-项目总体架构设计.md` | 目标、边界、技术选型、技术调整、架构图、模块、数据流、状态机、账本边界、扩展点、非功能目标 | Mermaid 架构图与调用链 |
| `02-工程目录结构.md` | 完整目录树、职责、路由表、依赖规则、命名、禁止入库文件 | 目录树 |
| `03-数据库设计.md` | 12 张业务表、字段、索引、外键、设置键、派生查询、并发规则、迁移、备份视角、数据生命周期 | 数据库设计 |
| `04-API接口设计.md` | 厂商差异、请求/响应、SSE、超时、中止、重试、模型探测、路由、服务接口、上下文、错误码 | API 定义 |
| `05-长期记忆引擎设计.md` | 分类、槽位、提取规则、归一化、去重、冲突、评分、检索、注入、生命周期、验收 | 记忆设计 |
| `06-成本控制系统设计.md` | 两本账、价格与峰谷、token、费用公式、周期、门禁、预留、结算、恢复、并发、手动登记、统计、偏差 | 成本设计 |
| `07-UI页面与交互规范.md` | 主题 token、导航、组件、逐页规范、文案、状态、动效、可访问性、性能 | UI 规范 |
| `08-安全设计.md` | 威胁模型、Key 生命周期、敏感信息、数据库保护、日志、备份加密、网络、仓库、验收 | 安全设计 |
| `09-测试方案.md` | 分层、工具、单元、数据库、Mock、预算并发、集成、真机、性能、门禁、报告模板 | 测试方案 |
| `10-分阶段开发任务清单.md` | P1–P7 共 44 个任务，每项含目标、依赖、文件、步骤、测试、验收、复杂度 | 开发任务清单 |
| `11-第一阶段实施指令.md` | P1 的可执行步骤、命令、文件要求、验收、失败处理、汇报模板 | 第一阶段指令 |
| `12-技术风险与待确认事项.md` | 24 项风险、17 项决策、25 处旧文档冲突、19 项已核实事实、19 项待验证 | 风险与待确认 |
| `schema/v1_init.sql` | 可执行 DDL、索引、触发器、初始数据 | SQL 草案 |
| `schema/verify_v1_schema.mjs` | 42 项结构自检 | 可重复运行的验证 |
| `contracts/jarvis-contracts.d.ts` | 类型契约，仅类型声明 | TypeScript 定义 |

---

## 4. 已完成的验证

以下为 2026-11-09 在本机实际运行的结果：

| 验证 | 命令 | 结果 |
|---|---|---|
| 数据库结构 | `node docs/spec/schema/verify_v1_schema.mjs` | **42 项全部通过**（Node v24.19.0，SQLite 3.53.3） |
| 类型契约 | `npx -y -p typescript@5.9.3 tsc --noEmit --strict ... docs/spec/contracts/jarvis-contracts.d.ts` | **0 error** |
| 环境版本 | `node -v`、`npm -v`、`git --version` | Node v24.19.0、npm 11.17.0、git 2.55.0.windows.5 |

**这些结果证明什么、不证明什么**：

- 证明：SQL 在 SQLite 上语法正确、约束与外键生效、FTS5 trigram 可用、预算求和公式正确、删除策略符合预期；类型契约在严格模式下自洽。
- 不证明：iOS 真机上的 expo-sqlite 行为、Expo Go 兼容性、UI 实际效果、性能指标。
- 未验证项见 `12` 第 5 节，必须在对应阶段真机确认。

---

## 5. 核心术语

| 术语 | 含义 |
|---|---|
| Provider | 模型服务商配置（DeepSeek、OpenAI 兼容、自定义） |
| 协议（protocol） | 当前只有 `openai_chat`，即 Chat Completions 兼容格式；Responses API 不支持 |
| 厂商预设（vendor_preset） | `deepseek` / `openai` / `custom`，决定默认地址、能力与峰谷规则；LongCat、OpenCode Go 等走 custom |
| `api_model_id` | 真正发送给服务商的模型参数 |
| `display_name` | 仅界面显示的名称 |
| 账本（ledger） | `dev`（开发，200 元一次性）或 `runtime`（运行，100 元/月） |
| 录入来源（entry_source） | `app`（自动记录）或 `manual`（手动登记） |
| 用量来源（usage_source） | `provider` / `estimated` / `reserved` / `manual` / `none` |
| 预留（reservation） | 请求放行时写入的在途金额，结算后删除 |
| 门禁（authorize） | 请求前的预算检查与预留 |
| 结算（settle） | 请求后的流水写入与预留释放 |
| 槽位（slot_key） | 记忆冲突检测的固定字段，如 `profile.city` |
| 归一化键（normalized_key） | 去标点、空格、大小写后的记忆指纹 |
| 候选（candidate） | 规则提取但尚未确认的记忆 |
| micro-CNY | 1 元 = 1,000,000 的整数金额单位 |

---

## 6. 关键决策速览

| 决策 | 结论 |
|---|---|
| 目标平台 | iPhone 14 Pro，iOS 真机，Expo Go 优先 |
| SDK | 候选 SDK 58；P1 按 Expo Go 实际支持锁定，禁止无条件 latest |
| 数据库 | expo-sqlite，WAL，12 张业务表，FTS5 trigram；预算月份 01–12 |
| 密钥 | SecureStore，`jarvisai.apikey.<provider_id>` |
| 备份 | 逻辑 JSON + **默认 AES-256-GCM**（PBKDF2 210,000 轮）；明文需主动确认 |
| 金额 | micro-CNY 整数 |
| 账本 | dev / runtime 两本，独立核算 |
| 自动路由 | 默认模型价格为上限，不自动升价 |
| 预算 | 50% 提示，80% 限制，90% 逐次确认，100% 硬停（不可解除） |
| 超时 | 首包 60 秒 / 空闲 45 秒 / 总 600 秒 |
| 重试 | **V1 不自动重试**；手动重试是新请求，新预留、新流水 |
| 记忆 | 规则提取，不调用模型；auto_save 默认关闭 |
| 测试 | 默认 Mock；真实 API 仅在批准后做一次小额冒烟 |

---

## 7. 如何用这套文档驱动开发

1. **不要一次性实现全部**。按 `10` 的 P1–P7 顺序。
2. **每个任务开始前**：读任务对应的文档章节；确认前置依赖已完成。
3. **每个任务结束后**：运行该任务的测试；在 `docs/CHANGELOG.md` 追加实测输出。
4. **遇到文档冲突**：以 `PROJECT.md` 红线 → `docs/spec/` → 旧文档的顺序决策；仍不确定时问用户。
5. **遇到【待验证】**：先在真机或官方文档验证，再写代码；验证结果写回 `12`。
6. **不允许**：跳过测试、伪造实测结果、把未验证功能写成已完成、擅自升级 SDK、写入真实 Key。

---

## 8. 文档维护

| 变更类型 | 需要更新的文件 |
|---|---|
| 修改表结构 | `schema/v1_init.sql`、`03`、`contracts`，并重新运行 42 项验证 |
| 修改接口/错误码 | `04`、`contracts`，并重新编译类型 |
| 修改预算规则 | `06`、`03`（如涉及字段）、`04`（如涉及路由） |
| 修改记忆规则 | `05`、`03`（如涉及字段）、测试语料 |
| 修改 UI | `07`、`02`（如涉及路由或组件） |
| 新增依赖 | `02`、`DEVELOPMENT.md`、`08`（如涉及安全） |
| 阶段完成 | `docs/CHANGELOG.md`、`09` 的报告模板 |

**版本号**：本目录为 `spec v1.0`。重大变更（表结构、接口不兼容）升 `v2.0`，并保留旧版迁移说明。

---

## 9. 当前未决问题（摘要）

详见 `12` 第 2 节。开工前建议先确认：

1. Expo Go 支持的 SDK 版本（决定 P1）。
2. 是否初始化 Git 仓库并做 P1 首次提交。
3. 所有错误均不自动重试、手动重试视为新请求，是否接受。
4. 100% 预算不可临时解除是否接受。
5. 明文备份是否保留（默认加密，明文需主动确认）。
6. “GPT-6 Luna / GPT-6.1 Sol”名称未核实，是否从预算表移除或保留备注。
7. LongCat、OpenCode Go 是否接受统一走 Custom Provider（不内置预设）。

---

## 10. 本次交付清单

- [x] 10 份技术文档（01–10）
- [x] 第一阶段实施指令（11）
- [x] 技术风险与待确认事项（12）
- [x] 完整工程目录结构（02）
- [x] 数据库 SQL 草案（`schema/v1_init.sql`）
- [x] 数据库结构自检（`schema/verify_v1_schema.mjs`，42 项通过）
- [x] API 接口定义（`contracts/jarvis-contracts.d.ts`，严格模式编译通过）
- [x] Mermaid 架构图（01）
- [x] 分阶段开发任务清单（10）
- [x] V1.0.1 交付包（zip / Full / Core，42 项自检通过）
- [ ] 可运行代码（P1 开始）
- [ ] 真机测试记录（P1 开始）

---


<!-- ===== FILE: docs/spec/01-项目总体架构设计.md ===== -->

# 01 项目总体架构设计

> 状态：规格草案 v1.0.1（2026-11-09 第二轮修订）。代码尚未开始。
> 权威来源：`schema/v1_init.sql`（数据库）、`contracts/jarvis-contracts.d.ts`（类型契约）。
> 与本文冲突时，以产品红线 `docs/PROJECT.md` 第 6 节为准。

---

## 1. 目标与边界

**目标**：个人自用的 iPhone AI 助手（iPhone 14 Pro 优先，Apple 原生风格）。能够多模型对话、记住用户明确告知的信息、清楚地知道花了多少钱。数据默认保存在本机；发起模型请求时，必要的对话上下文会发送给用户选择的模型服务商。

**V1.0 不做**：账号与登录、云同步、自建服务端、向量检索、语音输入输出、工具调用与智能体、会话自动摘要（需要额外模型调用）、Responses API、Web 端、App Store 上架。

### 1.1 设计原则落点

| 原则 | 本设计的落点 |
|---|---|
| 本地优先，不依赖自建服务器 | 数据主要持久化在 SQLite；唯一外部通道是用户配置的模型服务商接口，请求会携带必要的对话上下文 |
| Provider 与具体模型解耦 | `AIProvider` 接口只负责协议；模型参数在 `models` 表 |
| 模型显示名与真实 API Model ID 分离 | `models.display_name`（仅界面）与 `models.api_model_id`（仅发送）；契约中为 `displayName` 与 `apiModelId` |
| 协议与厂商区分 | `providers.protocol`（当前只有 `openai_chat`）与 `providers.vendor_preset`（`deepseek` / `openai` / `custom`）分开存储 |
| 长期记忆不只依赖聊天记录 | 独立的 `memories` 与 `memory_candidates` 表，记忆来自用户确认，不是消息回放 |
| 关键数据可查看、可修改、可删除 | 07 文档规定每类数据的查看、编辑、删除入口；流水仅支持作废（见 06 第 11 节） |
| 数据库可扩展 | `PRAGMA user_version` 迁移机制，只允许追加迁移（见 03 第 11 节） |
| 不为复杂而复杂 | 无 Redux、无 UI 组件库、无向量库、无 SQLCipher；12 张业务表 |
| 不写伪代码式设计 | 所有接口以 TypeScript 契约形式给出，可用 `tsc` 编译验证 |
| 每个功能有验收标准 | 10 文档每项任务都有验收标准 |

---

## 2. 技术选型（2026-11-09 核实）

版本信息来自 npm registry 与 Expo 官方 SDK 58 文档。`latest` 只用于调研，**不是版本锁定依据**；实际 SDK 版本在 P1 按 iPhone 上 Expo Go 的支持情况确定。

| 层 | 选型 | 版本（核实值） | 选择理由 | 代价与风险 | 状态 |
|---|---|---|---|---|---|
| 应用框架 | React Native + Expo | 候选：`expo` 58.0.23；`react-native` 0.88.1（随 SDK 安装） | 计划使用 Expo Go 真机预览 | 旧文档写的 “SDK 54 及以上” 已过时；不得无条件使用 latest | **候选 SDK 58**。P1 先核对 iPhone 上 Expo Go 支持的版本，再锁定 |
| 路由 | Expo Router | `expo-router` 58.0.30 | 文件路由，原生 Tabs 与 Stack | 无 | 采用 |
| 语言 | TypeScript（strict） | 版本由 `npx expo install typescript` 决定 | 类型安全 | npm latest 为 7.0.2，不手动指定，以 Expo 兼容版本为准 | 采用 |
| 数据库 | expo-sqlite | `expo-sqlite` 58.0.15 | 原生 SQLite，支持 WAL；`enableFTS` 默认开启（含 FTS5） | `withExclusiveTransactionAsync` 使用新连接，需要写入串行（见 03 第 9 节） | 采用 |
| 检索 | FTS5 trigram | 随 expo-sqlite | 可匹配中文子串（Node 内置 SQLite 3.53.3 已验证） | 少于 3 个字的查询无法命中，需 LIKE 兜底 | 采用 |
| 密钥 | expo-secure-store | `expo-secure-store` 58.0.2 | iOS Keychain；键名允许字母、数字、`.`、`-`、`_` | 卸载重装后数据仍保留（iOS Keychain 特性），需在清空数据时删除 | 采用 |
| 网络与流式 | `expo/fetch` | 随 `expo` 58.0.23 | 显式导入后可用 `response.body.getReader()` 读取 SSE；SDK 58 起 iOS 与 Android 默认全局 fetch 也已替换 | 需真机验证中止与长连接行为 | 采用，始终显式 `import { fetch } from 'expo/fetch'` |
| 文件 | `expo-file-system`（新 API：`File`、`Directory`、`Paths`） | 58.0.13 | 备份导出与导入；`File.digest()` 可计算 SHA-256 | 旧 API 只能用 `expo-file-system/legacy` | 采用 |
| 加密 | `expo-crypto`（AES-256-GCM、`randomUUID`、`digestStringAsync`） + `@noble/hashes`（PBKDF2-HMAC-SHA256） | `expo-crypto` 58.0.7；`@noble/hashes` 2.4.0 | AES 用系统原生实现；PBKDF2 在 expo-crypto 中不存在，只能用纯 JS | PBKDF2 在 Hermes 上的耗时待真机测量 | 采用，待基准测试 |
| 状态管理 | Zustand | 5.1.0 | 轻量，不做全局大 store | 无 | 采用 |
| Markdown | `react-native-markdown-display` | 7.0.2 | 渲染助手回复中的代码块与列表 | 维护活跃度待验证 | P3 前验证，不行则替换 |
| 复制 | `expo-clipboard` | 58.0.4 | 复制消息 | 无 | 采用 |
| 系统分享与选文件 | `expo-sharing` 58.0.22、`expo-document-picker` 58.0.4 | — | 备份文件分享与恢复时选择文件 | Expo Go 是否支持待验证 | 待验证（P6 前） |
| 图标 | `expo-symbols`（SF Symbols） | 58.0.4 | Apple 原生图标 | Expo Go 支持待验证；不支持则改用 `@expo/vector-icons` | 待验证（P1） |
| 触感反馈 | `expo-haptics` | 58.0.7 | 发送与停止时的轻触反馈 | 可选 | 可选 |
| 应用锁 | `expo-local-authentication` | 58.0.2 | 可选的 Face ID 应用锁，默认关闭 | 需要 `NSFaceIDUsageDescription` | 可选（P7 评估） |
| 测试 | Jest + `jest-expo` 58.0.14 + `@testing-library/react-native` | — | Expo 官方测试预设 | 无 | 采用 |
| 数据库结构测试 | `node:sqlite`（Node 内置） | 本机 Node v24.19.0 | 零新增依赖，已用于 `verify_v1_schema.mjs` | 需要 Node 22.13 及以上 | 采用 |

### 2.1 Expo SDK 版本锁定规则

| 步骤 | 规定 |
|---|---|
| 1 | P1 第一天在 iPhone 上打开 Expo Go，记录其支持的 SDK 版本 |
| 2 | 若 Expo Go 支持 SDK 58，则锁定 SDK 58；否则锁定 Expo Go 支持的最新稳定 SDK |
| 3 | 使用与该 SDK 对应的官方模板创建工程，**不得无条件执行 `create-expo-app@latest`**；若 latest 恰好匹配，记录证据后再使用 |
| 4 | 锁定后提交 `package.json` 与 `package-lock.json`；记录 `expo`、`react-native`、`expo-router` 等实际版本 |
| 5 | 升级 SDK 必须单独开任务，经用户确认，并完成 `expo-doctor`、真机回归、数据库迁移回归 |
| 6 | AI 不得以“最新版本更好”为理由擅自升级 SDK 或核心依赖 |

### 2.2 Provider 能力配置（不得假定兼容）

V1 只实现 `openai_chat` 协议（OpenAI-compatible Chat Completions）。以下能力逐项配置，并在接入时实际验证：

| 能力 | 配置位置 | 默认 | 说明 |
|---|---|---|---|
| 对话路径 | `providers.chat_completions_path` | `/chat/completions` | 自定义服务商可能是 `/v1/chat/completions` 或其它路径 |
| 模型列表路径 | `providers.models_path` | `/models` | 仅在 `supports_models_endpoint = 1` 时调用 |
| 是否支持模型列表 | `providers.supports_models_endpoint` | 1 | 不支持时手动录入模型 ID |
| 是否支持流式 | `providers.supports_stream` | 1 | 不支持时用非流式回退 |
| 是否返回 usage | `providers.supports_usage` | 1 | 不支持时始终按本地估算记账 |
| 流式是否返回 usage | `providers.supports_stream_usage` | 0 | 支持时发送 `stream_options.include_usage` |
| 输出上限字段 | `models.max_tokens_field` | `max_tokens` | 可选 `max_tokens` / `max_completion_tokens` / `omit` |
| 思考模式 | `models.thinking_mode` | `omit` | 仅 DeepSeek 发送 `thinking` |
| temperature | `models.supports_temperature` | 1 | 关闭时不发送 |
| 峰谷时段 | `providers.peak_schedule_json` | 空 | 仅已知规则的服务商填写 |

**接入策略**：

- DeepSeek：使用 `vendor_preset = deepseek`，路径与能力按官方文档预置，仍需实际验证。
- OpenAI：使用 `vendor_preset = openai`，参数以官方文档与 `/models` 探测为准。
- LongCat、OpenCode Go 等：一律使用 `vendor_preset = custom`，不内置模型 ID、价格、路径或能力，必须由用户填写并测试。
- Responses API：V1 **不支持**，不实现 `/responses` 端点；留到 V2 评估。

**明确不引入**：axios（`fetch` 已够用）、redux、任何 UI 组件库（RN Paper、RN Elements、NativeBase）、`react-native-svg`（趋势图用 View 绘制）、SQLCipher（V1 不用，见 08 第 4 节）、向量数据库、大型 AI 框架（自研轻量 Provider，便于控制请求与计费）、`@noble/ciphers`（AES 由 expo-crypto 提供）。

---

## 3. 技术调整建议（需确认，未确认前不改变核心路线）

| 编号 | 调整 | 原因 | 成本与影响 |
|---|---|---|---|
| T1 | 备份改为**逻辑 JSON 导出 + 默认 AES-GCM 加密**，不复制数据库文件 | 直接复制 WAL 数据库可能不一致；JSON 可排除 Key、可校验、可按表恢复；默认加密降低泄露风险 | 文件比物理备份略大；恢复需要事务导入；明文导出必须主动确认 |
| T2 | 加密采用 **expo-crypto 的 AES-256-GCM + @noble/hashes 的 PBKDF2** | expo-crypto 不提供 PBKDF2；纯 JS AES 比原生慢 | 新增一个依赖（`@noble/hashes`，npm 解包约 0.7 MB） |
| T3 | **不使用 `react-native-svg`** | 趋势图只需要条形图，用 View 即可 | 少一个依赖 |
| T4 | 所有写入经**串行写队列**，预算门禁额外使用 `withExclusiveTransactionAsync` | 官方文档说明：独占事务期间，其它异步写入会以 `database is locked` 失败 | 无新依赖，代码需统一封装 |
| T5 | 中文检索用 **FTS5 trigram**，替代旧文档的 unicode61 | unicode61 对没有空格的中文整句分词，检索基本失效 | 少于 3 字的查询走 LIKE |
| T6 | 价格支持**峰谷时段**（`model_prices.time_band`） | DeepSeek 官方价格分峰谷，且高峰价是低峰价的 2 倍 | 价格表多一个维度；取价逻辑更复杂 |
| T7 | 金额统一用 **micro-CNY 整数**（1 元 = 1,000,000） | 浮点累加会造成预算判断误差 | 展示时需要换算 |
| T8 | `messages` 不再保存 token 与费用，**账本只以 `api_usage_logs` 为准** | 避免两处数据不一致 | 查询某条消息的费用需要关联查询 |
| T9 | 模型上下文与最大输出优先从服务商模型列表接口探测（路径可配置） | DeepSeek 的模型列表返回 `context_window`、`max_output_tokens`，减少手工填写和猜测 | 依赖服务商是否提供该接口与字段；缺失时回退为手动填写 |
| T10 | 技术口径更新为 **候选 Expo SDK 58** | 当前最新版本，但 Expo Go 兼容性未验证 | P1 先核对 Expo Go，再锁定；AI 不得擅自升级 |

---

## 4. 系统架构图

```mermaid
flowchart TB
  subgraph UI["界面层 app/（Expo Router，只渲染与分发事件）"]
    Home["首页：对话列表与预算条"]
    Chat["聊天页：chat/[id]"]
    Memory["记忆中心"]
    Budget["成本中心与流水"]
    Settings["设置、模型与服务商、备份"]
  end
  subgraph Feature["业务编排层 src/features/（不含 JSX）"]
    ChatSvc["chat：发送、流式、停止、重生成"]
    RouteSvc["routing：任务分类与模型选择（纯函数）"]
    BudgetSvc["budget：取价、门禁、预留、结算"]
    MemSvc["memory：提取、去重、冲突、检索"]
    ModelSvc["models：服务商、模型、价格"]
    BackupSvc["backup：导出、导入、加解密"]
  end
  subgraph Infra["基础设施层 src/services/（不依赖 React）"]
    AI["ai：openai_chat 协议实现与错误映射"]
    DB["database：连接、迁移、写队列、仓储"]
    Secure["secure：SecureStore 封装"]
    Crypto["crypto：AES-GCM 与 PBKDF2"]
    Files["files：备份文件读写"]
  end
  subgraph Native["系统能力"]
    SQLite[("expo-sqlite 数据库文件")]
    Keychain[("iOS Keychain")]
    FileSys[("文件系统")]
  end
  Ext["模型服务商 HTTPS：DeepSeek / OpenAI 兼容 / 自定义"]

  UI --> Feature
  Feature --> Infra
  DB --> SQLite
  Secure --> Keychain
  Files --> FileSys
  AI -- "fetch 流式 SSE" --> Ext
```

**依赖方向（单向向下，违反即视为缺陷）**：
- `app/` 只能导入 `src/features/` 与 `src/components/`，不能直接导入 `src/services/`。
- `src/features/` 可导入 `src/services/`、`src/stores/`、`src/types/`、`src/constants/`。
- `src/services/` 不得导入 React、React Native 组件或 `src/features/`。
- `src/features/routing/`、`src/features/budget/cost.ts`、`src/features/memory/normalize.ts` 等纯逻辑文件不得做任何 I/O，便于单元测试。

---

## 5. 模块划分

| 模块 | 职责 | 主要目录（见 02） | 依赖 | 阶段 |
|---|---|---|---|---|
| 设置 settings | 读写 `app_settings`，按 `value_type` 解析 | `features/settings`、`services/database/repositories/settingsRepo.ts` | database | P2 |
| 数据库 database | 连接、PRAGMA、写队列、迁移、仓储 | `services/database/` | expo-sqlite | P2 |
| 安全 security | SecureStore、脱敏、日志门禁、应用锁（可选） | `services/secure/`、`utils/redact.ts`、`utils/logger.ts` | expo-secure-store | P2 起 |
| 服务商与模型 models | 服务商、模型、价格的增删改查；Key 录入；`/models` 探测 | `features/models/`、`services/ai/` | database、secure、ai | P3 |
| AI 协议 ai | `openai_chat` 实现、SSE 解析、超时、中止、错误映射、估算 | `services/ai/` | expo/fetch | P3 |
| 路由 routing | 任务分类、候选筛选、价格上限、升级建议 | `features/routing/`（纯函数） | 无 | P3 |
| 对话 chat | 发送编排、上下文截断、消息持久化、停止与重生成 | `features/chat/` | ai、database、routing、budget、memory | P3 |
| 预算 budget | 取价、门禁、预留、结算、统计、手动登记、启动恢复 | `features/budget/` | database | P4 |
| 记忆 memory | 规则提取、归一化、去重、冲突、评分、检索与注入 | `features/memory/` | database | P5 |
| 备份 backup | 导出、导入、校验、加密、恢复前备份 | `features/backup/`、`services/crypto/`、`services/files/` | database、crypto、files | P6 |
| 界面 ui | 主题、基础组件、业务组件 | `src/components/`、`src/constants/theme.ts` | 无 | P1 起 |

---

## 6. 关键数据流与调用链

### 6.1 一次对话：发送、门禁、流式、结算

```mermaid
sequenceDiagram
  autonumber
  participant U as 用户
  participant P as 聊天页
  participant C as 对话用例 sendMessage
  participant R as 路由 resolve
  participant G as 预算门禁 authorize
  participant A as Provider streamChat
  participant L as 结算 settle
  participant D as SQLite
  U->>P: 点击发送
  P->>C: sendMessage 输入
  C->>D: 写入用户消息 status 为 done
  C->>R: 任务分类与候选模型
  R-->>C: 选中模型或失败原因
  C->>G: 价格快照、估算输入、最大输出
  alt 被拒绝或需要确认
    G-->>C: denied 或 confirm_required
    C-->>P: blocked，附账本与差额
  else 放行
    G-->>C: allowed 与 reservationId
    C->>D: 写入助手消息 status 为 streaming
    C->>A: streamChat 请求
    loop 每个增量
      A-->>C: onDelta 文本
      C-->>P: 批量刷新界面
    end
    A-->>C: ChatOutcome 含 usage 与状态
    C->>L: settle 结算
    L->>D: 写流水并删除预留，同一事务
    C->>D: 更新助手消息最终状态
    C-->>P: completed
  end
```

### 6.2 长期记忆候选（对话结束后异步执行）

1. 触发条件：助手消息 `status = done`，且 `memory.enabled = true`，且会话 `memory_mode = normal`。
2. 只扫描**用户**消息，不扫描助手消息（避免模型幻觉被写入记忆）。
3. 规则提取 → 归一化 → 与记忆库比对（精确键、槽位、相似度）→ 写入 `memory_candidates`（`pending` / `conflict` / `merged`）。
4. 若 `memory.auto_save = true` 且置信度 ≥ 0.9 且无冲突，则直接入库，状态为 `auto_saved`，可撤销。
5. 全程不调用模型，不阻塞界面。

### 6.3 备份与恢复

- **导出**：暂停写队列 → 按表读取 → 规范化 JSON → SHA-256 → **默认 AES-GCM 加密** → 写入临时文件 → 系统分享表。明文导出必须由用户主动选择并勾选风险确认。
- **恢复**：选择文件 → 校验魔数与格式 → 校验 SHA-256 与行数 → 创建"恢复前备份"（`VACUUM INTO`）→ 单个事务内清空业务表并导入 → 账本只合并不覆盖 → 失败整体回滚。

### 6.4 应用启动（不发起任何网络请求）

1. 打开数据库，设置 `journal_mode = WAL`、`foreign_keys = ON`。
2. 读取 `user_version`，必要时迁移（迁移前执行 `VACUUM INTO` 备份）。失败则进入恢复页。
3. 把 `messages.status = streaming` 的行改为 `stopped`，`error_code = INTERRUPTED`。
4. 结算已过期的预留（按保守规则计入流水，见 06 第 9 节）。
5. 确保当前运行账本周期存在。
6. 清理已过期的临时记忆。
7. 加载设置，渲染首页。

---

## 7. 核心状态机

### 7.1 助手消息状态

```mermaid
stateDiagram-v2
  [*] --> streaming: 门禁放行后创建
  streaming --> done: 正常结束
  streaming --> stopped: 用户点击停止
  streaming --> stopped: 应用中断后启动恢复
  streaming --> error: 请求失败
  done --> [*]
  stopped --> [*]
  error --> [*]
```

重新生成或手动重试会删除原助手消息（或保留为 error），并以新请求创建新的 `streaming` 消息，**重新经过门禁**。

### 7.2 预留状态

```mermaid
stateDiagram-v2
  [*] --> reserved: 门禁放行，写入 budget_reservations
  reserved --> settled: 结算，写入 api_usage_logs 并删除预留
  reserved --> interrupted: 过期且未结算（启动恢复）
  interrupted --> settled: 按保守规则写入流水
  settled --> [*]
```

---

## 8. 账本与供应商边界（必须区分）

| 费用来源 | 是否进入 App 账本 | 账本 | 录入方式 | 说明 |
|---|---|---|---|---|
| App 日常对话 | 是 | 运行账本 `runtime` | 自动 | 默认 |
| App 开发测试对话（会话设为 `dev`） | 是 | 开发账本 `dev` | 自动 | 会话顶部显示横幅 |
| OpenCode、编辑器、其他工具的模型调用 | 否（App 不读取其账单） | 开发账本 `dev` | 手动登记（`entry_source = manual`） | 用户在成本中心录入 |
| ChatGPT Plus / Pro 等消费订阅 | **否，不是 API 额度** | 无 | 不录入 | 订阅费用与 API 按量计费是两件事，订阅不包含 API 免费额度（OpenAI API 需在 API 平台单独充值，**待验证**） |
| DeepSeek 赠送余额 | 是（按官方单价计入） | 对应账本 | 自动 | 赠送余额只影响扣款顺序，不是免费额度；账本仍按官方单价记录 |
| OpenCode 模型目录中的 `opencode-go/*` 价格 | 否 | 无 | 不使用 | 该价格属于 OpenCode 的供应商通道，单位为美元，仅供参考，不作为预算价格来源 |

---

## 9. 扩展点（只留接口位，V1 不实现）

| 扩展 | 预留位置 | V1 状态 | 未来改动范围 |
|---|---|---|---|
| 语音输入输出 | `src/services/speech/`（仅 README 占位，P7 后评估） | 不实现 | 新增服务，不改数据库 |
| 工具调用 | `ChatCompletionRequest` 新增 `tools`；`services/ai/openaiChat/parse.ts` 解析 `tool_calls` | 不实现 | 需修改契约并新增迁移 |
| 智能体 | `src/features/agents/`（未创建） | 不实现 | 新增模块 |
| 新协议（Anthropic、Gemini） | 实现新的 `AIProvider`，新增 `protocol` 枚举值 | 不实现 | 修改 CHECK 约束需要表重建（见 03 第 11 节） |
| 向量检索 | `memories` 增加 `embedding BLOB`（V2 迁移） | 不实现 | 新增列与索引 |

---

## 10. 非功能目标

| 指标 | 目标值 | 测量方法 | 阶段 |
|---|---|---|---|
| 流式渲染帧率 | 目标 60 fps，不低于 55 fps | iPhone 上开启 Performance Monitor 观察 UI 线程，记录录屏 | P6 |
| 会话列表首屏（1000 条） | 目标 100 ms 以内 | 真机打点计时（开发构建） | P6 |
| 冷启动到可操作 | 目标 2 秒以内（不含首次迁移） | 真机计时 | P2 |
| 预算门禁单次耗时（不含网络） | 目标 50 ms 以内 | 单元测试计时与真机计时 | P4 |
| 记忆检索（1000 条记忆） | 目标 30 ms 以内 | 单元基准测试 | P5 |
| 停止生成到断开连接 | 200 ms 以内（PROJECT 验收项） | 开发构建打点：`abort()` 到 `reader.cancel()` 完成 | P3 |
| 备份导出（约 1 万条消息） | 目标 15 秒以内 | 真机计时，**待验证** | P6 |

以上均为目标值，P3 至 P6 真机测试后以实测结果更新。

---

## 11. 与旧文档的关系

`docs/` 根目录下的 `ARCHITECTURE.md`、`DATABASE.md`、`API.md`、`BUDGET.md`、`DEVELOPMENT.md` 是本规格之前的初稿。它们与本规格冲突之处，以 `docs/spec/` 为准。具体冲突清单见 `12-技术风险与待确认事项.md` 第 3 节。`PROJECT.md` 的产品范围、阶段验收和工程红线仍然有效。

---


<!-- ===== FILE: docs/spec/02-工程目录结构.md ===== -->

# 02 工程目录结构

> 状态：规格草案 v1.0.1（2026-11-09 第二轮修订）。目录在 P1 才会真正创建。本文只规定结构、职责与依赖规则。
> 项目根目录：`D:\JarvisAI`（即 README 中的 `JarvisAI/`）。当前已存在 `README.md` 与 `docs/`，**任何阶段都不得覆盖这两者**。

---

## 1. 完整目录树

```
D:\JarvisAI\
├── README.md                       项目入口与文档索引（已存在；P0 追加规格索引）
├── package.json                    依赖与脚本（P1 生成）
├── app.json                        Expo 配置：名称、Bundle ID、插件、权限说明（P1）
├── tsconfig.json                   TypeScript 严格配置（P1）
├── babel.config.js                 Expo 默认配置（P1，由模板生成）
├── jest.config.js                  Jest 配置，使用 jest-expo 预设（P1）
├── eas.json                        EAS 构建配置，不含任何密钥（P7）
├── .gitignore                      忽略规则（P1，规则见 08 第 8 节）
│
├── app/                            Expo Router 路由。只渲染与分发事件，不写业务逻辑
│   ├── _layout.tsx                 根 Stack：主题、数据库就绪门禁、启动任务（P1 占位，P2 接入）
│   ├── +not-found.tsx              404 页（P1）
│   ├── recovery.tsx                数据库迁移失败时的恢复页（P2）
│   ├── (tabs)/                     底部 Tab 分组
│   │   ├── _layout.tsx             Tab 配置：首页、记忆、成本、设置（P1）
│   │   ├── index.tsx               首页：对话列表与预算条（P1 占位，P2 接入真实数据）
│   │   ├── memory.tsx              记忆中心（P1 占位，P5 实现）
│   │   ├── budget.tsx              成本中心（P1 占位，P4 实现）
│   │   └── settings.tsx            设置（P1 占位，P2 起逐步实现）
│   ├── chat/
│   │   └── [id].tsx                聊天页；id 为 new 时新建会话（P2 最小闭环，P3 接入模型）
│   ├── models/
│   │   ├── index.tsx               模型与服务商列表（P3）
│   │   ├── provider/[id].tsx       服务商编辑；id 为 new 时新建（P3）
│   │   └── model/[id].tsx          模型编辑与价格列表（P3 基础，P4 价格完善）
│   ├── ledger.tsx                  流水明细：只读，可作废手动登记（P4）
│   └── backup.tsx                  备份与恢复（P6）
│
├── src/
│   ├── components/                 展示组件。不做数据访问，不导入 features 以外的业务模块
│   │   ├── ui/                     基础组件：Screen、Card、GroupedSection、Row、Banner、EmptyState、SegmentedControl、Sheet、Badge、ProgressBar
│   │   ├── chat/                   MessageBubble、MarkdownMessage、Composer、ModelChip、StreamCursor、RouteNotice、ErrorBanner
│   │   ├── budget/                 LedgerHeroCard、BudgetStrip、TrendBars、ShareBar、ConfirmBudgetSheet、ManualEntrySheet
│   │   └── memory/                 MemoryRow、MemoryEditSheet、CandidateCard、ConflictCard
│   │
│   ├── features/                   用例层：业务编排。可以有副作用，但不写 JSX
│   │   ├── chat/                   sendMessage.ts、regenerate.ts、stopGeneration.ts、buildContext.ts（上下文截断）、titleFromText.ts、useChatSession.ts
│   │   ├── routing/                classifyTask.ts、resolveRoute.ts（纯函数）、routeRules.ts（任务与角色顺序常量）
│   │   ├── budget/                 cost.ts（纯）、levels.ts（纯）、periods.ts（周期计算，纯）、gate.ts（authorize）、settle.ts、manualLedger.ts、recovery.ts、statusQueries.ts
│   │   ├── memory/                 normalize.ts（纯）、rules.ts（规则表）、extract.ts（纯）、dedupe.ts（纯）、conflict.ts、score.ts（纯）、retrieve.ts、lifecycle.ts、slots.ts（槽位字典）
│   │   ├── models/                 providerService.ts、modelService.ts、priceService.ts、probeModels.ts、presets.ts（厂商预设：地址、路径、能力、峰谷，不含模型 ID；LongCat/OpenCode Go 走 custom）
│   │   ├── backup/                 exportBackup.ts、importBackup.ts、format.ts（纯：魔数与头部编解码）、manifest.ts（纯：校验）
│   │   └── settings/               settingsService.ts、settingsKeys.ts（键名、类型、默认值）
│   │
│   ├── services/                   基础设施。可替换，不依赖 React
│   │   ├── ai/
│   │   │   ├── providerFactory.ts      按 vendor_preset 创建 AIProvider（当前只有 openai_chat）
│   │   │   ├── errors.ts               HTTP 与异常 → ProviderError（纯函数）
│   │   │   ├── timeouts.ts             首包、空闲、总超时控制器
│   │   │   ├── estimateTokens.ts       token 估算（纯函数，规则见 04 第 9 节）
│   │   │   ├── mockProvider.ts         MockProvider，仅用于 __DEV__ 与测试
│   │   │   └── openaiChat/
│   │   │       ├── client.ts           OpenAIChatProvider：streamChat、listModels（使用 expo/fetch）
│   │   │       ├── requestBody.ts      请求体组装（纯函数）
│   │   │       ├── sse.ts              SSE 行解析（纯函数）
│   │   │       ├── usage.ts            usage 解析（纯函数）
│   │   │       ├── finishReason.ts     finish_reason 映射（纯函数）
│   │   │       └── models.ts           /models 响应解析（纯函数）
│   │   │
│   │   ├── database/
│   │   │   ├── sqlDb.ts                SqlDb 接口：生产用 expo-sqlite 适配，测试用 node:sqlite 适配
│   │   │   ├── connection.ts           打开数据库，设置 PRAGMA，记录 databasePath
│   │   │   ├── writeQueue.ts           串行写队列 runWrite(fn)：所有写入必须经过它
│   │   │   ├── transaction.ts          withExclusiveWrite(fn)：包装 withExclusiveTransactionAsync
│   │   │   ├── migrate.ts              迁移器：user_version、迁移前备份、事务执行
│   │   │   ├── migrations/
│   │   │   │   ├── index.ts            迁移注册表，只允许追加
│   │   │   │   └── v001_init.ts        由 scripts/gen-migration.mjs 从 v1_init.sql 生成，禁止手改
│   │   │   └── repositories/           仓储：唯一允许写 SQL 的地方；负责 snake_case ↔ camelCase 映射
│   │   │       ├── settingsRepo.ts
│   │   │       ├── providersRepo.ts
│   │   │       ├── modelsRepo.ts
│   │   │       ├── pricesRepo.ts
│   │   │       ├── conversationsRepo.ts
│   │   │       ├── messagesRepo.ts
│   │   │       ├── usageRepo.ts
│   │   │       ├── budgetRepo.ts
│   │   │       ├── memoriesRepo.ts
│   │   │       └── candidatesRepo.ts
│   │   │
│   │   ├── secure/
│   │   │   └── apiKeyStore.ts          SecureStore 封装：键名、保存、读取、删除、掩码显示
│   │   ├── crypto/
│   │   │   ├── pbkdf2.ts               @noble/hashes 的 PBKDF2 封装
│   │   │   └── backupCipher.ts         expo-crypto 的 AES-256-GCM 封装
│   │   ├── files/
│   │   │   └── backupFiles.ts          expo-file-system 读写、临时文件、系统分享
│   │   └── system/
│   │       ├── clock.ts                时间源（可注入，测试用固定时间）
│   │       └── ids.ts                  UUID 生成（expo-crypto randomUUID）
│   │
│   ├── stores/                     Zustand：只放会话态（当前会话、流式缓冲、发送状态、数据库就绪）
│   │   ├── chatStore.ts
│   │   └── appStore.ts
│   │
│   ├── hooks/                      通用 hook：useFocusRefresh、useThrottledValue、useColorTheme。不包含业务
│   │
│   ├── types/
│   │   ├── jarvis-contracts.d.ts   从 docs/spec/contracts 复制，P1 完成，不得随意改
│   │   └── viewModels.ts           界面视图模型（由 features 组装，供组件使用）
│   │
│   ├── constants/
│   │   ├── theme.ts                语义颜色、字号、间距、圆角
│   │   ├── budgetLevels.ts         50 / 80 / 90 / 100 阈值
│   │   ├── defaults.ts             默认设置值（必须与 v1_init.sql 中的 seed 一致）
│   │   └── limits.ts               文本长度、超时、上下文相关常量
│   │
│   └── utils/
│       ├── money.ts                micro-CNY 与人民币展示格式
│       ├── time.ts                 北京时间换算、周期 key、峰谷时段判断
│       ├── redact.ts               脱敏：Key、Bearer、长十六进制串
│       ├── logger.ts               唯一允许调用 console 的文件，生产构建不输出
│       ├── asyncLock.ts            JS 层互斥锁（与数据库事务配合使用）
│       └── format.ts               通用格式化（日期、百分比、字节数）
│
├── tests/                          自动化测试（Jest），目录结构镜像 src
│   ├── unit/                       纯函数单元测试
│   ├── db/                         数据库测试：迁移、约束、预算并发（SqlDb 适配器）
│   ├── integration/                用例测试：MockProvider + 内存数据库
│   ├── device/                     真机测试清单（Markdown，不是代码）
│   └── fixtures/
│       ├── sse/                    SSE 样本：标准流、带 usage、半行、心跳、断流
│       └── prices/                 价格样本（JSON）
│
├── tools/
│   └── mock-openai/                本地 OpenAI 兼容模拟服务（Node），不进入 App 包
│       ├── server.mjs              HTTP 服务：/chat/completions、/models
│       └── scenarios.mjs           场景定义：正常、无 usage、超时、断流、401、402、429、500
│
├── scripts/
│   ├── gen-migration.mjs           从 docs/spec/schema/v1_init.sql 生成 migrations/v001_init.ts
│   └── check-secrets.mjs           提交前扫描疑似密钥（P1 起可用）
│
├── assets/                         图标与启动图（P1 沿用模板，P6 替换）
│
└── docs/
    ├── PROJECT.md                  产品定位、范围、阶段验收、工程红线（仍有效）
    ├── ARCHITECTURE.md             旧初稿（与 spec 冲突处以 spec 为准）
    ├── DATABASE.md                 旧初稿（同上）
    ├── API.md                      旧初稿（同上）
    ├── BUDGET.md                   旧初稿（同上）
    ├── DEVELOPMENT.md              环境与构建（P1 时更新版本与环境实测）
    ├── CHANGELOG.md                变更与阶段验收记录
    └── spec/                       V1.0 技术规格（权威来源）
        ├── README.md               索引、阅读顺序、文档优先级
        ├── 01-项目总体架构设计.md
        ├── 02-工程目录结构.md
        ├── 03-数据库设计.md
        ├── 04-API接口设计.md
        ├── 05-长期记忆引擎设计.md
        ├── 06-成本控制系统设计.md
        ├── 07-UI页面与交互规范.md
        ├── 08-安全设计.md
        ├── 09-测试方案.md
        ├── 10-分阶段开发任务清单.md
        ├── 11-第一阶段实施指令.md
        ├── 12-技术风险与待确认事项.md
        ├── schema/
        │   ├── v1_init.sql         数据库结构（权威 DDL）
        │   └── verify_v1_schema.mjs 结构自检（42 项，Node 内置 SQLite）
        └── contracts/
            └── jarvis-contracts.d.ts  类型契约（权威定义）
```

---

## 2. 路由表（Expo Router）

| 路由 | 文件 | 用途 | 进入方式 | 阶段 |
|---|---|---|---|---|
| `/` | `app/(tabs)/index.tsx` | 首页：对话列表、预算条、新建对话 | Tab | P1 占位，P2 真数据 |
| `/memory` | `app/(tabs)/memory.tsx` | 记忆中心 | Tab | P1 占位，P5 |
| `/budget` | `app/(tabs)/budget.tsx` | 成本中心 | Tab | P1 占位，P4 |
| `/settings` | `app/(tabs)/settings.tsx` | 设置 | Tab | P1 占位，P2 起 |
| `/chat/new` | `app/chat/[id].tsx` | 新建会话后跳转到真实 id | 首页“新对话” | P2 |
| `/chat/:id` | `app/chat/[id].tsx` | 聊天页 | 首页列表 | P2 |
| `/models` | `app/models/index.tsx` | 模型与服务商 | 设置 | P3 |
| `/models/provider/new` 与 `/models/provider/:id` | `app/models/provider/[id].tsx` | 服务商编辑 | 模型列表 | P3 |
| `/models/model/:id` | `app/models/model/[id].tsx` | 模型编辑与价格 | 模型列表 | P3–P4 |
| `/ledger` | `app/ledger.tsx` | 流水明细 | 成本中心 | P4 |
| `/backup` | `app/backup.tsx` | 备份与恢复 | 设置 | P6 |
| `/recovery` | `app/recovery.tsx` | 数据库迁移失败恢复页 | 启动门禁自动跳转 | P2 |

约束：
- 路由文件的默认导出只做布局与事件分发，业务逻辑放在 `src/features/`。
- 不使用动态路由保存敏感信息（Key 不放在 URL 参数里）。
- 不使用 `router.push` 传递大对象，只传 id。

---

## 3. 依赖规则

| 来源 | 允许导入 | 禁止导入 |
|---|---|---|
| `app/` | `src/features/`、`src/components/`、`src/stores/`、`src/constants/`、`src/types/` | `src/services/`、`src/utils/redact.ts` 以外的数据访问代码 |
| `src/components/` | `src/constants/`、`src/types/`、`src/utils/`（纯函数） | `src/services/`、`src/features/`、`expo-sqlite` |
| `src/features/` | `src/services/`、`src/stores/`、`src/types/`、`src/constants/`、`src/utils/` | `src/components/`、`app/`、React 组件 |
| `src/services/` | `src/types/`、`src/constants/`、`src/utils/`、Expo 与 RN 的非 UI 模块 | `src/features/`、`src/components/`、`app/`、React |
| `src/utils/` | 只允许依赖标准库与纯函数 | 任何 I/O 模块（除 `logger.ts` 与 `redact.ts` 外） |
| `tests/` | 任意 `src/` | 无 |

违反依赖规则的代码在代码评审中直接退回。P1 可以用 `eslint` 的 `no-restricted-imports` 规则自动检查（可选）。

---

## 4. 命名约定

| 对象 | 约定 | 示例 |
|---|---|---|
| 普通模块 | `camelCase.ts` | `estimateTokens.ts` |
| React 组件 | `PascalCase.tsx` | `MessageBubble.tsx` |
| 路由文件 | Expo Router 规则 | `app/chat/[id].tsx` |
| 测试文件 | `*.test.ts` 或 `*.test.tsx`，与被测文件同名 | `tests/unit/money.test.ts` |
| 仓储 | `xxxRepo.ts`，导出函数集合，不用 class | `messagesRepo.ts` |
| 数据库列名 | `snake_case` | `budget_periods.period_key` |
| TypeScript 字段 | `camelCase`，由仓储映射 | `periodKey` |
| 设置键 | `dot.case` | `budget.runtime.monthly_micro_cny` |
| 错误码 | `UPPER_SNAKE` | `BUDGET_EXHAUSTED` |
| SecureStore 键 | `jarvisai.apikey.<providers.id>` | `jarvisai.apikey.8f3a…` |
| 常量 | 文件内 `UPPER_SNAKE` | `const MAX_RETRY = 1` |

---

## 5. 禁止入库的文件（`.gitignore` 必须覆盖）

| 类别 | 模式 | 原因 |
|---|---|---|
| 依赖与构建产物 | `node_modules/`、`.expo/`、`dist/`、`web-build/` | 体积大，可重新生成 |
| 原生工程 | `ios/`、`android/` | 由 CNG 生成，P7 前不提交 |
| 密钥与证书 | `*.jks`、`*.p8`、`*.p12`、`*.mobileprovision`、`.env`、`.env.*` | 泄露风险 |
| 数据库与备份 | `*.db`、`*.db-wal`、`*.db-shm`、`*.jvbackup`、`backups/` | 聊天与记忆等隐私数据 |
| 临时文件 | `*.log`、`.DS_Store`、`Thumbs.db` | 与项目无关 |

`eas.json` 可以入库，但不得包含任何密钥字段。

---

## 6. 根目录已有文件的处理规则

1. `README.md`、`docs/` 已存在。P1 脚手架生成后，**只允许追加或合并**，不允许覆盖。
2. 脚手架推荐在临时目录生成，再复制到 `D:\JarvisAI`，复制前列出即将覆盖的文件，经用户确认。
3. 旧文档 `docs/ARCHITECTURE.md` 等不删除，不改写内容。冲突处以 `docs/spec/` 为准，归档时机由用户决定（见 12 第 4 节）。

---


<!-- ===== FILE: docs/spec/03-数据库设计.md ===== -->

# 03 数据库设计

> 状态：规格草案 v1.0.1（2026-11-09 第二轮修订）。权威 DDL：`schema/v1_init.sql`。结构自检：`node docs/spec/schema/verify_v1_schema.mjs`（2026-11-09 本机运行，42 项全部通过，SQLite 3.53.3）。
> 本文中的字段名为数据库列名（snake_case）。TypeScript 契约中对应 camelCase（例如 `period_key` ↔ `periodKey`），映射只在仓储层完成。

---

## 1. 概览

| 项目 | 规定 |
|---|---|
| 引擎 | expo-sqlite 58.0.15 内置的 SQLite。真机版本待验证（P2 记录 `sqlite_version()`） |
| 数据库文件 | 文件名 `jarvisai.db`。目录以 `db.databasePath` 实测为准，**不硬编码路径** |
| 连接设置 | 打开后立即执行：`PRAGMA journal_mode = WAL;`、`PRAGMA foreign_keys = ON;`、`PRAGMA busy_timeout = 5000;`（busy_timeout 的默认值未在官方文档中说明，待真机验证后固定） |
| 版本号 | `PRAGMA user_version`。V1 目标版本为 `1` |
| 业务表 | 12 张，外加 1 个 FTS5 虚拟表和 3 个触发器 |
| 不存储 | API Key、Authorization 头、请求体与响应体原文、服务商原始 usage JSON |

---

## 2. 字段约定

| 类型 | 约定 | 原因 |
|---|---|---|
| 主键 | `TEXT`，UUID v4（`expo-crypto` 的 `randomUUID()`）。例外：`memories.rid` 为 `INTEGER PRIMARY KEY`；初始数据使用固定 id（如 `bp_dev_once`）；流水使用 `u_<reservationId>` 保证结算幂等 | UUID 便于备份合并；`rid` 作为 FTS5 行号，VACUUM 后保持稳定；固定 id 便于迁移与幂等 |
| 时间 | `INTEGER`，Unix 毫秒（UTC） | 避免秒与毫秒混用 |
| 金额 | `INTEGER`，micro-CNY（1 元 = 1,000,000） | 整数运算，避免浮点误差导致预算判断错误 |
| 单价 | `REAL`，单位为“每 100 万 token 的原币种金额” | 与服务商定价页一致，便于人工核对 |
| 布尔 | `INTEGER`，只允许 0 或 1 | SQLite 没有原生布尔类型 |
| 枚举 | `TEXT` + `CHECK (x IN (...))` | 数据库层拒绝非法值 |
| JSON | `TEXT` + `CHECK (x IS NULL OR json_valid(x))` | 仅用于峰谷规则与额外请求头 |
| 外键 | 显式声明 `ON DELETE` 策略（见第 6 节） | 删除行为可预测 |

---

## 3. 实体关系

```mermaid
erDiagram
  providers ||--o{ models : "包含"
  models ||--o{ model_prices : "价格版本"
  conversations ||--o{ messages : "包含"
  models ||--o{ messages : "生成"
  budget_periods ||--o{ api_usage_logs : "归入周期"
  budget_periods ||--o{ budget_reservations : "在途预留"
  budget_periods ||--o{ budget_overrides : "临时解除"
  conversations ||--o{ api_usage_logs : "产生"
  messages ||--o{ api_usage_logs : "对应"
  providers ||--o{ api_usage_logs : "服务商快照"
  models ||--o{ api_usage_logs : "模型快照"
  conversations ||--o{ memories : "来源会话"
  messages ||--o{ memories : "来源消息"
  memories ||--o{ memory_candidates : "冲突或结果"
  conversations ||--o{ memory_candidates : "来源会话"
```

---

## 4. 表结构

### 4.1 `app_settings` 应用设置

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| setting_key | TEXT | 主键 | 键名，`dot.case`，清单见第 7 节 |
| setting_value | TEXT | NOT NULL | 值的字符串形式 |
| value_type | TEXT | NOT NULL，CHECK（string / integer / real / boolean / json） | 决定如何解析 |
| updated_at | INTEGER | NOT NULL | 毫秒时间戳 |

### 4.2 `providers` 服务商

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | TEXT | 主键 | UUID |
| name | TEXT | NOT NULL，非空，唯一索引 `ux_providers_name` | 界面显示名，如 “DeepSeek” |
| vendor_preset | TEXT | NOT NULL，CHECK（deepseek / openai / custom） | 厂商预设，决定默认地址与能力；LongCat、OpenCode Go 等使用 `custom` |
| protocol | TEXT | NOT NULL，默认 `openai_chat`，CHECK（openai_chat） | 协议类型。V1 只有一种；**不支持 Responses API** |
| base_url | TEXT | NOT NULL，必须以 `https://` 或 `http://` 开头 | 不含末尾斜杠。`http://` 只允许开发期局域网，见 08 第 7 节 |
| chat_completions_path | TEXT | NOT NULL，默认 `/chat/completions`，必须以 `/` 开头 | 对话路径。自定义服务商可能是 `/v1/chat/completions` |
| models_path | TEXT | NOT NULL，默认 `/models`，必须以 `/` 开头 | 模型列表路径。仅在 `supports_models_endpoint = 1` 时调用 |
| enabled | INTEGER | 默认 1 | 0 时该服务商下所有模型不可用 |
| supports_stream | INTEGER | 默认 1 | 是否使用流式；不支持时走非流式回退 |
| supports_usage | INTEGER | 默认 1 | 是否返回 usage；0 时一律按本地估算记账 |
| supports_stream_usage | INTEGER | 默认 0 | 流式是否返回 usage。DeepSeek 最后一个内容块附带 usage（官方确认） |
| supports_models_endpoint | INTEGER | 默认 1 | 是否支持模型列表接口；不支持时手动录入模型 ID |
| peak_schedule_json | TEXT | 可空，JSON 合法 | 峰谷规则（`PeakSchedule`）。为空表示全天同价 |
| extra_headers_json | TEXT | 可空，JSON 合法 | 额外请求头。**禁止包含 Authorization** |
| health_status | TEXT | 默认 unknown，CHECK（unknown / ok / failed） | 最近一次连通性测试结果 |
| health_checked_at | INTEGER | 可空 | 最近一次测试时间 |
| health_latency_ms | INTEGER | 可空，≥ 0 | 最近一次测试耗时 |
| health_error_code | TEXT | 可空 | 最近一次错误码（不含消息原文） |
| sort_order | INTEGER | 默认 0 | 列表排序 |
| created_at | INTEGER | NOT NULL | |
| updated_at | INTEGER | NOT NULL | |

### 4.3 `models` 模型

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | TEXT | 主键 | UUID |
| provider_id | TEXT | NOT NULL，外键 → providers.id，CASCADE | |
| api_model_id | TEXT | NOT NULL，非空 | **真实 API 模型参数，只有它会发送给服务商** |
| display_name | TEXT | NOT NULL，非空 | **仅界面显示**，禁止发送 |
| role_tag | TEXT | 可空，CHECK（fast / pro / reasoning / review） | 路由角色。为空表示只能手动选择 |
| enabled | INTEGER | 默认 0 | 启用前必须已有有效价格（应用层校验） |
| context_window_tokens | INTEGER | 默认 32768，> 0 | 上下文窗口。来源见 `params_source` |
| max_output_tokens | INTEGER | 默认 2048，1 到 393216 | 单次最大输出的**硬上限**；实际请求取 `chat.default_max_output_tokens`，并受此值截断 |
| max_tokens_field | TEXT | 默认 max_tokens，CHECK（max_tokens / max_completion_tokens / omit） | 请求体中输出上限的字段名 |
| thinking_mode | TEXT | 默认 omit，CHECK（omit / enabled / disabled） | 仅 DeepSeek 发送 `thinking` 参数 |
| supports_temperature | INTEGER | 默认 1 | 是否发送 temperature |
| first_token_timeout_ms | INTEGER | 默认 60000，5000 到 600000 | 首个增量超时 |
| idle_timeout_ms | INTEGER | 默认 45000，5000 到 600000 | 流中两次增量之间的最长间隔 |
| id_source | TEXT | 默认 manual，CHECK（manual / probed） | 模型 ID 来源 |
| params_source | TEXT | 默认 manual，CHECK（manual / probed / preset） | 上下文与输出上限的来源 |
| created_at | INTEGER | NOT NULL | |
| updated_at | INTEGER | NOT NULL | |
| — | — | UNIQUE（provider_id, api_model_id） | 同一服务商内模型 ID 不重复 |

### 4.4 `model_prices` 价格（版本化，只追加）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | TEXT | 主键 | |
| model_id | TEXT | NOT NULL，外键 → models.id，CASCADE | |
| time_band | TEXT | 默认 all_day，CHECK（all_day / peak / off_peak） | 峰谷时段 |
| currency | TEXT | NOT NULL，CHECK（CNY / USD） | 原币种 |
| input_price_per_mtok | REAL | NOT NULL，≥ 0 | 未命中缓存的输入单价 |
| cache_hit_price_per_mtok | REAL | 可空，≥ 0 | 命中缓存的输入单价。为空则按输入单价计 |
| output_price_per_mtok | REAL | NOT NULL，≥ 0 | 输出单价 |
| effective_from | INTEGER | NOT NULL | 生效时间（毫秒） |
| source_type | TEXT | NOT NULL，CHECK（official_page / manual / imported） | 价格来源类型 |
| source_note | TEXT | 可空 | 官方页面 URL 与核对日期 |
| created_at | INTEGER | NOT NULL | |
| — | — | UNIQUE（model_id, time_band, effective_from） | 同一时段同一生效时间只能有一条 |

**规则**：改价 = 插入新行，禁止 UPDATE 旧行。取价 SQL 见第 8.2 节。

### 4.5 `conversations` 会话

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | TEXT | 主键 | |
| title | TEXT | NOT NULL，默认 `新对话`，非空 | 首条用户消息的前 20 个字，可手动修改 |
| model_id | TEXT | 可空，外键 → models.id，SET NULL | 最近使用的模型（手动选择时记录） |
| ledger | TEXT | 默认 runtime，CHECK（runtime / dev） | 本会话产生的费用归入哪个账本 |
| memory_mode | TEXT | 默认 normal，CHECK（normal / off） | off 时不提取候选、不注入记忆 |
| is_archived | INTEGER | 默认 0 | 归档 |
| last_message_at | INTEGER | 可空 | 最后一条消息时间 |
| created_at | INTEGER | NOT NULL | |
| updated_at | INTEGER | NOT NULL | |

### 4.6 `messages` 消息

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | TEXT | 主键 | |
| conversation_id | TEXT | NOT NULL，外键 → conversations.id，CASCADE | |
| seq | INTEGER | NOT NULL，≥ 1，与 conversation_id 唯一 | 会话内顺序，在写入事务中计算 `MAX(seq)+1` |
| role | TEXT | NOT NULL，CHECK（user / assistant） | system 提示词不入库，构造请求时拼接 |
| content | TEXT | NOT NULL，默认空串 | 正文（Markdown 原文） |
| status | TEXT | 默认 done，CHECK（streaming / done / stopped / error） | 用户消息只能是 done（CHECK 约束） |
| model_id | TEXT | 可空，外键 → models.id，SET NULL | 生成该回复的模型 |
| model_name_snapshot | TEXT | 可空 | 生成时的显示名，模型删除后仍可显示 |
| route_reason | TEXT | 可空 | 例如 `manual`、`auto:fast`、`auto:pro` |
| error_code | TEXT | 可空 | 错误码，如 `INTERRUPTED`、`TIMEOUT_IDLE`，不含消息原文 |
| created_at | INTEGER | NOT NULL | |
| updated_at | INTEGER | NOT NULL | |

**不在本表保存 token 与费用**，费用只在 `api_usage_logs` 中（见第 1 节约定与 TASK T8）。

### 4.7 `budget_periods` 预算周期

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | TEXT | 主键 | 初始数据中的开发账本 id 为 `bp_dev_once` |
| ledger | TEXT | NOT NULL，CHECK（dev / runtime） | |
| period_key | TEXT | NOT NULL | dev 必须为 `once`；runtime 必须为 `YYYY-MM`，月份 01–12 |
| period_start_at | INTEGER | NOT NULL | 周期开始（运行账本为北京时间当月 1 日 00:00） |
| period_end_at | INTEGER | 可空，且 > start | 结束时间；dev 为空 |
| total_micro_cny | INTEGER | NOT NULL，> 0 | 本周期额度 |
| created_at | INTEGER | NOT NULL | |
| updated_at | INTEGER | NOT NULL | 调整额度时更新 |
| — | — | UNIQUE（ledger, period_key） | |

> 数据库 CHECK 已校验月份为 01–12：`2026-00`、`2026-13`、`2026-19` 均被拒绝；应用层仍需在生成周期键时做同样校验。

### 4.8 `api_usage_logs` 调用流水（账本）

每次请求结算一行。手动登记也写在这里（`entry_source = manual`）。

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | TEXT | 主键 | |
| created_at | INTEGER | NOT NULL | 请求开始时间（用于统计日期与周期归属） |
| period_id | TEXT | NOT NULL，外键 → budget_periods.id，RESTRICT | 被引用的周期不能删除 |
| ledger | TEXT | NOT NULL，CHECK（dev / runtime） | 与周期的 ledger 一致（应用层校验） |
| entry_source | TEXT | NOT NULL，CHECK（app / manual） | 自动记录或手动登记 |
| request_status | TEXT | NOT NULL，CHECK（success / failed / aborted / interrupted） | 手动登记固定为 success |
| usage_source | TEXT | NOT NULL，CHECK（provider / estimated / reserved / manual / none） | 见下方“用量来源” |
| provider_id | TEXT | 可空，外键 → providers.id，SET NULL | 服务商被删除后置空 |
| provider_name | TEXT | NOT NULL | 名称快照，手动登记时为用户填写的标签 |
| model_id | TEXT | 可空，外键 → models.id，SET NULL | |
| model_name | TEXT | NOT NULL | 显示名快照 |
| api_model_id | TEXT | NOT NULL | 实际发送的模型参数快照；手动登记填 `-` |
| conversation_id | TEXT | 可空，外键 → conversations.id，SET NULL | 会话删除后保留流水 |
| message_id | TEXT | 可空，外键 → messages.id，SET NULL | |
| attempt_no | INTEGER | 默认 1，≥ 1 | 本次请求的尝试次数。V1 不自动重试，恒为 1；未来协议级重试每次尝试单独一行并递增 |
| input_tokens | INTEGER | 默认 0，≥ 0 | 输入 token，包含缓存命中部分 |
| cached_input_tokens | INTEGER | 默认 0，≥ 0，≤ input_tokens | 命中缓存的输入 token |
| output_tokens | INTEGER | 默认 0，≥ 0 | 输出 token（是否包含思考 token 待验证，见 06 第 3 节） |
| original_currency | TEXT | NOT NULL，CHECK（CNY / USD） | 原币种 |
| original_amount_micro | INTEGER | 默认 0，≥ 0 | 原币种金额（micro 单位） |
| fx_usd_cny | REAL | 可空，> 0；原币种为 USD 时必填 | 结算时的汇率快照 |
| cost_micro_cny | INTEGER | 默认 0，≥ 0 | **人民币费用（micro-CNY），预算只用这一列** |
| reserved_micro_cny | INTEGER | 默认 0，≥ 0 | 预留时的金额，用于对账 |
| latency_ms | INTEGER | 可空，≥ 0 | 请求耗时 |
| note | TEXT | 可空 | 手动登记的备注 |
| voided_at | INTEGER | 可空，仅 manual 行可设置 | 作废时间。作废后不计入任何统计 |

**CHECK 约束**：
- `entry_source = 'manual'` 当且仅当 `usage_source = 'manual'`。
- `entry_source = 'app'` 时 `request_status` 可以是任意值；`manual` 时只能是 `success`。
- `original_currency = 'USD'` 时必须有 `fx_usd_cny`。
- 只有手动登记可以被作废。
- `cached_input_tokens ≤ input_tokens`。

**用量来源（usage_source）**：

| 值 | 含义 | 界面标注 |
|---|---|---|
| provider | 服务商返回的 usage | 实测 |
| estimated | 服务商没有返回 usage，本地估算 | 估算 |
| reserved | 无 usage，且按规则保守计入预留额 | 估算（保守） |
| manual | 用户手动登记 | 手动 |
| none | 服务商明确拒绝、确定未计费，费用为 0 | 不计费 |

`is_estimated` 的口径：`usage_source IN ('estimated', 'reserved')`。

### 4.9 `budget_reservations` 在途预留

请求放行时插入，结算时删除，启动时清理过期行。

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | TEXT | 主键 | 即 `reservationId` |
| period_id | TEXT | NOT NULL，外键 → budget_periods.id，RESTRICT | |
| ledger | TEXT | NOT NULL，CHECK（dev / runtime） | |
| provider_id | TEXT | 可空，外键，SET NULL | |
| provider_name | TEXT | NOT NULL | |
| model_id | TEXT | 可空，外键，SET NULL | |
| model_name | TEXT | NOT NULL | |
| api_model_id | TEXT | NOT NULL | |
| conversation_id | TEXT | 可空，外键，SET NULL | |
| price_id | TEXT | 可空，**无外键** | 价格行 id（价格行只追加，不会被删除，但模型删除会级联删除价格行，因此不加外键） |
| time_band | TEXT | NOT NULL，CHECK（all_day / peak / off_peak） | 本次请求实际使用的时段 |
| price_currency | TEXT | NOT NULL，CHECK（CNY / USD） | |
| input_price_per_mtok | REAL | NOT NULL，≥ 0 | **价格快照**：结算时使用这里的值，不再重新查价 |
| cache_hit_price_per_mtok | REAL | NOT NULL，≥ 0 | 已解析（为空时已回退为输入单价） |
| output_price_per_mtok | REAL | NOT NULL，≥ 0 | |
| fx_usd_cny | REAL | 可空，> 0；币种为 USD 时必填 | 汇率快照 |
| reserved_micro_cny | INTEGER | NOT NULL，≥ 0 | 预留金额（按峰谷最高价计算，见 06 第 7 节） |
| input_tokens_estimated | INTEGER | NOT NULL，≥ 0 | 预留时的输入估算（已含安全余量） |
| max_output_tokens | INTEGER | NOT NULL，≥ 1 | 预留时的输出上限 |
| attempt_no | INTEGER | 默认 1，≥ 1 | V1 恒为 1；与流水规则一致 |
| created_at | INTEGER | NOT NULL | |
| expires_at | INTEGER | NOT NULL，> created_at | = created_at + timeout + 60 秒 |

### 4.10 `budget_overrides` 临时解除 80% 限制

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | TEXT | 主键 | |
| period_id | TEXT | NOT NULL，外键 → budget_periods.id，CASCADE | 周期删除时一并删除 |
| scope | TEXT | 默认 restrict_80，CHECK（restrict_80） | 只能解除 80% 的限制；**100% 停止不可解除** |
| created_at | INTEGER | NOT NULL | |
| expires_at | INTEGER | NOT NULL，> created_at | 解除到期时间（1 小时或本周期结束） |
| note | TEXT | 可空 | 用户备注 |

### 4.11 `memories` 长期记忆

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| rid | INTEGER | 主键（rowid 别名） | FTS5 行号，VACUUM 后稳定 |
| id | TEXT | NOT NULL，唯一 | 业务 id，外键引用它 |
| memory_type | TEXT | NOT NULL，CHECK（profile / preference / project / fact / todo / temp） | 分类，见 05 第 2 节 |
| content | TEXT | NOT NULL，去首尾空白后 1 到 500 字符 | 记忆正文 |
| normalized_key | TEXT | NOT NULL，1 到 500 字符 | 归一化指纹，用于去重 |
| slot_key | TEXT | 可空；非空时全库唯一（部分唯一索引） | 冲突检测槽位，如 `profile.city` |
| importance | INTEGER | 默认 3，1 到 5 | 重要性 |
| origin | TEXT | NOT NULL，CHECK（manual / rule / auto） | 来源方式 |
| source_conversation_id | TEXT | 可空，外键，SET NULL | |
| source_message_id | TEXT | 可空，外键，SET NULL | |
| access_count | INTEGER | 默认 0，≥ 0 | 被注入次数 |
| last_used_at | INTEGER | 可空 | 最近一次被注入的时间 |
| expires_at | INTEGER | 可空 | 临时记忆的到期时间 |
| created_at | INTEGER | NOT NULL | |
| updated_at | INTEGER | NOT NULL | |
| — | — | UNIQUE（memory_type, normalized_key） | 归一化后重复不入库 |

### 4.12 `memories_fts` 全文检索（FTS5 外部内容表）

| 项目 | 规定 |
|---|---|
| 类型 | `fts5`，`content='memories'`，`content_rowid='rid'`，`tokenize='trigram'` |
| 索引字段 | 仅 `content` |
| 同步方式 | 三个触发器：`trg_memories_ai`（插入）、`trg_memories_ad`（删除）、`trg_memories_au`（更新 content） |
| 查询 | 查询词 ≥ 3 个字符：`MATCH '"词"'`；< 3 个字符：`content LIKE '%词%'` |
| 备份 | 不备份索引。恢复后执行 `INSERT INTO memories_fts(memories_fts) VALUES('rebuild')` |

### 4.13 `memory_candidates` 记忆候选

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | TEXT | 主键 | |
| content | TEXT | NOT NULL，1 到 500 字符 | 候选正文 |
| memory_type | TEXT | NOT NULL，CHECK（同 memories） | |
| normalized_key | TEXT | NOT NULL | |
| slot_key | TEXT | 可空 | |
| suggested_importance | INTEGER | 默认 3，1 到 5 | |
| confidence | REAL | NOT NULL，0 到 1 | 规则置信度 |
| rule_code | TEXT | NOT NULL | 规则编号，见 05 第 4 节 |
| status | TEXT | 默认 pending，CHECK（pending / conflict / accepted / auto_saved / merged / rejected / undone） | 状态机见 05 第 10 节 |
| conflict_memory_id | TEXT | 可空，外键 → memories.id，SET NULL | 冲突对象 |
| resolved_memory_id | TEXT | 可空，外键 → memories.id，SET NULL | 入库后的记忆 |
| source_conversation_id | TEXT | 可空，外键，SET NULL | |
| source_message_id | TEXT | 可空，外键，SET NULL | |
| created_at | INTEGER | NOT NULL | |
| resolved_at | INTEGER | 可空 | 处理时间 |

### 4.14 表清单汇总

| # | 表 | 类别 | 行数级别（个人使用预估） | 是否备份 |
|---|---|---|---|---|
| 1 | app_settings | 配置 | < 50 | 是 |
| 2 | providers | 配置 | < 10 | 是（不含 Key） |
| 3 | models | 配置 | < 100 | 是 |
| 4 | model_prices | 配置 | < 1000 | 是 |
| 5 | conversations | 数据 | < 5000 | 是 |
| 6 | messages | 数据 | < 100000 | 是 |
| 7 | budget_periods | 账本 | < 100 | 是 |
| 8 | api_usage_logs | 账本 | < 100000 | 是 |
| 9 | budget_reservations | 运行时 | 通常 0 到 3 | 否 |
| 10 | budget_overrides | 运行时 | < 20 | 是 |
| 11 | memories | 数据 | < 2000 | 是 |
| 12 | memory_candidates | 数据 | < 5000 | 是 |
| — | memories_fts | 派生索引 | 与 memories 相同 | 否（重建） |

---

## 5. 索引清单

| 索引 | 表 | 字段 | 类型 | 用途 |
|---|---|---|---|---|
| ux_providers_name | providers | name | 唯一 | 名称不重复 |
| （自动） | models | provider_id, api_model_id | 唯一 | 同一服务商内 ID 不重复，同时覆盖按服务商查询 |
| ix_models_route | models | enabled, role_tag | 普通 | 路由候选筛选 |
| （自动） | model_prices | model_id, time_band, effective_from | 唯一 | 取价，可反向扫描取最新 |
| ix_conv_list | conversations | is_archived, updated_at DESC | 普通 | 首页列表分页 |
| （自动） | messages | conversation_id, seq | 唯一 | 按会话顺序加载消息 |
| （自动） | budget_periods | ledger, period_key | 唯一 | 定位当前周期 |
| ix_usage_period | api_usage_logs | period_id, voided_at | 普通 | 预算已花金额求和 |
| ix_usage_created | api_usage_logs | created_at DESC | 普通 | 流水列表与今日统计 |
| ix_usage_model | api_usage_logs | model_id, created_at DESC | 普通 | 分模型统计 |
| ix_resv_period | budget_reservations | period_id | 普通 | 在途预留求和 |
| ix_resv_expires | budget_reservations | expires_at | 普通 | 过期清理 |
| ix_override_period | budget_overrides | period_id, expires_at | 普通 | 查询有效解除 |
| ux_memories_slot | memories | slot_key | 唯一，部分索引（slot_key 非空） | 同一槽位只能有一条记忆 |
| （自动） | memories | memory_type, normalized_key | 唯一 | 精确去重 |
| ix_memories_list | memories | memory_type, importance DESC, updated_at DESC | 普通 | 记忆中心列表与注入候选 |
| ix_memories_expires | memories | expires_at | 普通，部分索引 | 临时记忆清理 |
| ix_cand_status | memory_candidates | status, created_at DESC | 普通 | 待确认列表 |
| ix_cand_key | memory_candidates | memory_type, normalized_key, status | 普通 | 候选去重与拒绝抑制 |

---

## 6. 外键与删除策略

| 子表.字段 | 父表 | 删除父行时 | 理由 |
|---|---|---|---|
| models.provider_id | providers | CASCADE | 删除服务商即删除其模型 |
| model_prices.model_id | models | CASCADE | 价格属于模型 |
| conversations.model_id | models | SET NULL | 会话保留，只清空模型引用 |
| messages.conversation_id | conversations | CASCADE | 删除会话即删除消息 |
| messages.model_id | models | SET NULL | 消息保留，显示名用快照 |
| api_usage_logs.period_id | budget_periods | **RESTRICT** | 账本周期不能被删除 |
| api_usage_logs.provider_id / model_id | providers / models | SET NULL | **流水永久保留**，快照字段保留名称 |
| api_usage_logs.conversation_id / message_id | conversations / messages | SET NULL | **删除会话不影响账本** |
| budget_reservations.period_id | budget_periods | RESTRICT | 有在途预留时不能删除周期 |
| budget_reservations.provider_id / model_id / conversation_id | — | SET NULL | 与流水同理 |
| budget_overrides.period_id | budget_periods | CASCADE | 解除记录随周期删除 |
| memories.source_conversation_id / source_message_id | conversations / messages | SET NULL | 记忆独立存在，删除会话不删记忆 |
| memory_candidates.conflict_memory_id / resolved_memory_id | memories | SET NULL | 候选记录保留 |
| memory_candidates.source_conversation_id / source_message_id | conversations / messages | SET NULL | |

**验证结果**：`verify_v1_schema.mjs` 已验证“删除会话后流水保留且字段置空”“删除服务商后流水保留名称快照”“被流水引用的周期不能删除”。

---

## 7. 设置键清单（`app_settings`）

| 键 | 类型 | 默认值 | 说明 | 修改入口 |
|---|---|---|---|---|
| ui.theme_mode | string | system | system / light / dark | 设置 → 外观 |
| route.mode | string | manual | manual / auto。默认手动，避免意外切换 | 设置 → 路由 |
| route.default_model_id | string | 空串 | 默认模型，同时是自动模式的价格上限 | 设置 → 路由 |
| route.suggest_upgrade | boolean | true | 是否显示“建议改用更高价模型”提示 | 设置 → 路由 |
| fx.usd_cny | real | 7.2 | 美元兑人民币汇率，**待确认**，由用户手动维护 | 设置 → 费用 |
| budget.runtime.monthly_micro_cny | integer | 100000000 | 新建运行账本周期时使用的额度（100 元） | 设置 → 费用 |
| memory.enabled | boolean | true | 记忆功能总开关 | 设置 → 记忆 |
| memory.auto_save | boolean | false | 高置信候选是否自动入库（可撤销） | 设置 → 记忆 |
| memory.inject_limit | integer | 8 | 每次最多注入的记忆条数 | 设置 → 记忆 |
| memory.inject_max_tokens | integer | 600 | 注入记忆的 token 上限（估算） | 设置 → 记忆 |
| memory.temp_ttl_days | integer | 7 | 临时记忆默认有效天数 | 设置 → 记忆 |
| memory.suppress_rejected_days | integer | 30 | 被拒绝的候选多少天内不再提示 | 设置 → 记忆 |
| chat.max_history_tokens | integer | 6000 | 历史消息的 token 上限（估算） | 设置 → 对话 |
| chat.default_max_output_tokens | integer | 2048 | 默认最大输出，会被模型上限截断 | 设置 → 对话 |
| chat.temperature | real | 0.7 | 仅在模型支持且未开启思考模式时发送 | 设置 → 对话 |
| chat.system_prompt | string | 你是 JarvisAI，一个安静、可靠、简洁的个人助手。 | 系统提示词 | 设置 → 对话 |
| security.app_lock_enabled | boolean | false | 应用锁（P7 评估，默认关闭） | 设置 → 安全 |

**编码规则**：boolean 存为 `'true'` / `'false'`；integer 存为十进制字符串；real 存为十进制字符串；json 存为 JSON 字符串。解析失败时使用 `defaults.ts` 中的默认值并记录一条脱敏日志。

---

## 8. 派生查询

### 8.1 预算已花金额（含在途预留）

```sql
SELECT
  (SELECT COALESCE(SUM(cost_micro_cny), 0)
     FROM api_usage_logs
    WHERE period_id = :periodId AND voided_at IS NULL) AS spent,
  (SELECT COALESCE(SUM(reserved_micro_cny), 0)
     FROM budget_reservations
    WHERE period_id = :periodId AND expires_at > :now) AS reserved,
  (SELECT COALESCE(SUM(cost_micro_cny), 0)
     FROM api_usage_logs
    WHERE period_id = :periodId AND voided_at IS NULL
      AND usage_source IN ('estimated', 'reserved')) AS estimated;
```

说明：`:now` 为毫秒时间戳，必须由调用方传入（便于测试注入固定时间）。

### 8.2 取价（按时段与生效时间）

```sql
SELECT *
  FROM model_prices
 WHERE model_id = :modelId
   AND time_band = :band
   AND effective_from <= :now
 ORDER BY effective_from DESC
 LIMIT 1;
```

- `:band` 由 `services/system` 的时间函数根据 `providers.peak_schedule_json` 计算。没有峰谷规则时固定为 `all_day`。
- 结果为空：抛出 `PRICE_NOT_FOUND`，**禁止按 0 计费**。
- 有峰谷规则但某时段没有价格：直接报 `PRICE_NOT_FOUND`，不回退到其它时段（避免按错误价格计费）。

### 8.3 今日消费（北京时间）

```sql
SELECT COALESCE(SUM(cost_micro_cny), 0) AS today
  FROM api_usage_logs
 WHERE ledger = :ledger
   AND voided_at IS NULL
   AND created_at >= :todayStartBjMs
   AND created_at <  :tomorrowStartBjMs;
```

`:todayStartBjMs` 由调用方计算：`Date.UTC(y, m, d) - 8 * 3600 * 1000`（北京时间 00:00）。

### 8.4 按模型汇总（本期）

```sql
SELECT COALESCE(model_id, model_name) AS model_key,
       MAX(model_name) AS model_name,
       SUM(cost_micro_cny) AS cost_micro_cny,
       SUM(input_tokens) AS input_tokens,
       SUM(output_tokens) AS output_tokens,
       COUNT(*) AS calls
  FROM api_usage_logs
 WHERE period_id = :periodId AND voided_at IS NULL
 GROUP BY model_key
 ORDER BY cost_micro_cny DESC;
```

### 8.5 按天趋势（近 30 天，北京时间）

按 `((created_at + 8 * 3600 * 1000) / 86400000)` 取整得到北京日序号，缺失的日期补 0，在应用层完成。

---

## 9. 写入与并发规则

| 规则 | 说明 |
|---|---|
| R1 所有写入经写队列 | 通过 `writeQueue.runWrite(fn)` 串行执行。读取不需要排队 |
| R2 预算门禁与结算用独占事务 | `withExclusiveWrite(fn)` 包装 `db.withExclusiveTransactionAsync`。回调内只能使用回调参数 `txn` |
| R3 独占事务使用新连接 | 官方文档说明：`withExclusiveTransactionAsync` 运行在**新连接**上，主连接上的 `PRAGMA foreign_keys` 不适用于该事务。因此门禁代码必须显式检查父记录是否存在 |
| R4 独占事务期间其它写入会失败 | 官方文档说明：其它异步写入会以 `database is locked` 失败。因此 R1 的写队列是必需的，不能省略 |
| R5 事务内禁止网络请求 | 事务只包含数据库操作。网络请求前后分别开启独立事务 |
| R6 消息写入节流 | 助手流式内容每 500 毫秒或每 200 个字符写一次数据库，结束时写最终值 |
| R7 双重互斥 | 门禁同时使用 JS 层 `asyncLock` 与数据库独占事务，防止进程内并发穿透 |
| R8 时间由外部注入 | 所有计时逻辑使用 `services/system/clock.ts`，测试可替换 |

---

## 10. 启动恢复规则

| 步骤 | 条件 | 动作 |
|---|---|---|
| 1 | `messages.status = 'streaming'` | 改为 `stopped`，`error_code = 'INTERRUPTED'`，`updated_at = now` |
| 2 | `budget_reservations.expires_at < now` | 生成一行流水：`request_status = 'interrupted'`，`usage_source = 'reserved'`，`cost_micro_cny = reserved_micro_cny`；删除该预留。整个过程在一个独占事务内完成 |
| 3 | 每次启动 | 执行 `PRAGMA foreign_key_check`。有违规记录时进入只读提示，不自动修改数据 |
| 4 | 每次启动 | 删除 `memories.expires_at < now` 的临时记忆，并记录删除数量（脱敏日志） |
| 5 | 每次启动 | 确保当前运行账本周期存在（`INSERT OR IGNORE`） |

---

## 11. 迁移策略

### 11.1 机制

| 项目 | 规定 |
|---|---|
| 版本号 | `PRAGMA user_version`，整数，从 0 开始递增 |
| 注册表 | `services/database/migrations/index.ts`：`[{ version: 1, up: applyV001 }, …]`，**只允许追加** |
| 异步要求 | `up` 必须返回 Promise，调用处必须 `await`（修正旧文档的同步调用问题） |
| 事务 | 每个版本单独一个事务；版本号写入与结构变更在同一事务内 |
| 备份 | 若数据库已存在且需要迁移，先执行 `VACUUM INTO 'backups/pre_migration_v<n>_<时间戳>.db'`。备份目录位于 `documentDirectory` 下。保留最近 3 份 |
| 失败处理 | 事务回滚，写入 `MIGRATION_FAILED`，跳转 `app/recovery.tsx`。**不删除旧库文件**，不进入写入状态 |
| 版本高于应用支持 | `user_version` 大于代码支持的最大版本时，拒绝打开，提示更新应用，不做任何写入 |

### 11.2 允许的变更

| 变更 | 方法 |
|---|---|
| 新建表、索引、触发器 | `CREATE TABLE / INDEX / TRIGGER` |
| 新增列（可为空或带默认值） | `ALTER TABLE ... ADD COLUMN` |
| 数据迁移 | `INSERT ... SELECT`、`UPDATE` |
| 修改 CHECK 约束、删除列、修改外键 | **表重建**（见 11.3） |
| 修改 FTS 分词或结构 | 删除旧 FTS 表与触发器，重新创建，最后执行 `rebuild` |

### 11.3 表重建流程（修改 CHECK 或删除列时）

1. 在事务**外**执行 `PRAGMA foreign_keys = OFF`。
2. 开启事务。
3. `CREATE TABLE <表>__new (...)`，使用新结构。
4. `INSERT INTO <表>__new SELECT ... FROM <表>`，显式列出字段。
5. `DROP TABLE <表>`。
6. `ALTER TABLE <表>__new RENAME TO <表>`。
7. 重建该表的索引与触发器。
8. 执行 `PRAGMA foreign_key_check`，有违规则回滚。
9. 提交事务。
10. 在事务**外**执行 `PRAGMA foreign_keys = ON`。

示例（新增 `role = 'tool'` 时）：修改 `messages` 的 CHECK，按上述流程执行。

### 11.4 禁止事项

- 禁止 `DROP TABLE` 后不带数据迁移地重建。
- 禁止修改已发布版本的迁移代码（只允许追加新版本）。
- 禁止在迁移中调用网络。
- 禁止在迁移中使用 `withExclusiveTransactionAsync`（会切换到新连接，`PRAGMA foreign_keys` 不生效）。
- 禁止手改 `v001_init.ts`。它由 `scripts/gen-migration.mjs` 从 `v1_init.sql` 生成。

---

## 12. 备份中的数据库视角

| 项目 | 规定 |
|---|---|
| 导出格式 | 逻辑 JSON（`BackupPayload`，见 `contracts/jarvis-contracts.d.ts`） |
| 加密 | **默认 AES-256-GCM**；明文导出必须由用户主动选择并勾选风险确认 |
| 包含的表 | app_settings、providers、models、model_prices、conversations、messages、budget_periods、api_usage_logs、budget_overrides、memories、memory_candidates |
| 不包含 | budget_reservations（运行时数据）、memories_fts（派生索引）、API Key（不在数据库中）、`sqlite_*` 系统表 |
| 校验 | `manifest.sha256` 对 `tables` 节点的规范化 JSON 计算 SHA-256；`manifest.counts` 与行数逐表比对 |
| 恢复 | 单个独占事务：清空业务表（按外键逆序）→ 插入（按外键顺序）→ 账本表只做 `INSERT OR IGNORE` → 重建 FTS → 校验计数 |
| 账本合并 | `api_usage_logs` 与 `budget_periods` 只合并不覆盖，防止旧备份把已花金额“变少”（见 06 第 12 节） |
| 恢复前安全备份 | 恢复前执行 `VACUUM INTO backups/pre_restore_<时间戳>.db` |
| 恢复后 Key | 备份不含 Key。恢复后服务商的 Key 需要重新录入，界面必须提示 |

---

## 13. 数据生命周期

| 数据 | 用户可删除 | 删除后的影响 | 备注 |
|---|---|---|---|
| 会话与消息 | 是 | 消息级联删除；流水保留，关联字段置空 | 删除前二次确认 |
| 调用流水 | **否**（只能作废手动登记） | 不适用 | 保证预算不因删除历史而“变少” |
| 手动登记流水 | 可作废 | 作废后不计入统计，保留记录 | 不支持编辑，作废后重新录入 |
| 记忆 | 是 | 候选的 resolved 字段置空 | |
| 记忆候选 | 是 | 无 | |
| 服务商与模型 | 是 | 模型删除后，流水保留名称快照 | 删除服务商前提示影响范围 |
| 价格 | 否（只能新增版本） | 不适用 | 历史价格用于追溯 |
| 设置 | 可重置为默认 | 无 | |
| 预算周期 | 否 | 不适用 | 被流水引用时无法删除（RESTRICT） |
| 备份文件 | 由用户在系统文件中管理 | 不影响数据库 | App 不自动保存备份副本，除 `pre_migration` 与 `pre_restore` |

---

## 14. 待验证事项（真机）

| 编号 | 项目 | 验证方法 | 阶段 |
|---|---|---|---|
| D1 | iOS 上 SQLite 版本与 FTS5 trigram 可用性 | 执行 `SELECT sqlite_version()` 与一条 trigram 查询，记录结果 | P2 |
| D2 | `busy_timeout` 默认值 | 并发写入时观察是否立即报 `database is locked` | P2 |
| D3 | `VACUUM INTO` 在 expo-sqlite 中可用 | 执行后检查备份文件可重新打开 | P2 |
| D4 | `withExclusiveTransactionAsync` 与主连接的并发行为 | 用 10 个并发门禁请求测试（见 09 第 6 节） | P4 |
| D5 | `db.databasePath` 的实际路径 | 在开发菜单中打印并记录 | P2 |
| D6 | 独占事务内 FK 不生效的影响 | 在事务中插入不存在的 period_id，确认被应用层校验拦截 | P4 |

---

## 15. 结构自检

- 文件：`docs/spec/schema/verify_v1_schema.mjs`（Node 内置 SQLite）。
- 运行：`node docs/spec/schema/verify_v1_schema.mjs`，要求 Node ≥ 22.13。
- 结果（2026-11-09，Node v24.19.0，SQLite 3.53.3）：**42 项全部通过**。覆盖：表清单、FTS5 与触发器、初始数据、密钥字段扫描、费用公式、预算求和、外键、19 个非法数据拒绝用例、FTS 同步、VACUUM INTO 备份、删除策略，以及运行账本月份 01/06/12 接受与 00/13/19 拒绝、自定义 Provider 路径与能力配置。
- 该结果只证明 SQL 在 SQLite 上正确，不代表 iOS 真机上已验证（见第 14 节）。

---


<!-- ===== FILE: docs/spec/04-API接口设计.md ===== -->

# 04 API 接口设计

> 状态：规格草案 v1.0.1（2026-11-09 第二轮修订）。类型权威定义：`contracts/jarvis-contracts.d.ts`。
> 官方信息核实日期：2026-11-09，来源：DeepSeek API 文档（`api-docs.deepseek.com/zh-cn/`）与 OpenCode 模型目录。
> 标记说明：**【已核实】** 来自官方文档原文；**【待验证】** 尚未核实，禁止在代码中当作事实使用。

---

## 1. 范围

| 类别 | 内容 |
|---|---|
| 外部接口 | 仅模型服务商的 HTTPS 接口。App 没有服务端，不提供任何对外接口 |
| 内部接口 | 应用内服务的 TypeScript 契约（第 8 节），权威定义在 `contracts/jarvis-contracts.d.ts` |
| V1 实现的协议 | `openai_chat`：`POST {baseUrl}{chat_completions_path}` 与 `GET {baseUrl}{models_path}`；路径逐服务商配置 |
| V1 不实现 | Anthropic Messages、OpenAI Responses API、FIM 补全、Files、余额查询（V2 再评估） |

---

## 2. 厂商差异

| 项目 | deepseek（`vendor_preset = deepseek`） | openai（`vendor_preset = openai`） | custom（`vendor_preset = custom`） |
|---|---|---|---|
| 默认 Base URL | `https://api.deepseek.com`【已核实】 | `https://api.openai.com/v1`【待验证】 | 用户输入（必须 `https://`；开发期可用局域网 `http://`，见 08 第 7 节） |
| 对话接口 | `POST {base}` + `chat_completions_path`，默认 `/chat/completions`【已核实】 | 默认 `/chat/completions`【待验证】 | **由用户配置** `chat_completions_path`，例如 `/chat/completions` 或 `/v1/chat/completions` |
| 模型列表 | `GET {base}` + `models_path`，默认 `/models`【已核实】，返回 `data[].id`、`context_window`、`max_output_tokens`、`effort.supported_levels` | 默认 `/models`【待验证】 | **由用户配置** `models_path`；可能不支持，由 `supports_models_endpoint` 控制 |
| 鉴权 | `Authorization: Bearer <key>`【已核实】 | 同左【待验证】 | 通常同左，但必须实际验证；`extra_headers` 不得覆盖 Authorization |
| 模型 ID | `deepseek-flash`、`deepseek-v4-pro`【已核实】。旧名 `deepseek-v4-flash` 虽仍可调用但已下线，本规格不使用。`deepseek-chat`、`deepseek-reasoner` 未出现在当前文档中，**不使用** | 以模型列表接口探测为准【待验证】。用户提到的“GPT-6 Luna”“GPT-6.1 Sol”未在 OpenCode 模型目录或官方文档中核实到，**不得写入代码** | 用户录入 |
| 输出上限字段 | `max_tokens`，取值 1 到 384K；思考模式未传时默认 64K（`reasoning_effort = max` 时为 128K）【已核实】 | 推理模型用 `max_completion_tokens`【待验证】 | 按 `models.max_tokens_field` |
| 思考模式 | 请求体 `thinking: {type: enabled \| disabled}`，**默认开启**；`reasoning_effort` 取值 none / low / high / max，默认 high【已核实】 | 不适用【待验证】 | 不发送 |
| temperature | 思考模式下被忽略，不报错【已核实】 | 推理模型可能拒绝【待验证】 | 由 `supports_temperature` 决定 |
| 流式 | 支持【已核实】 | 支持【待验证】 | 由 `supports_stream` 控制；不支持时走非流式回退 |
| usage | 支持【已核实】 | 支持【待验证】 | 由 `supports_usage` 控制；不返回时按本地估算记账 |
| 流式用量 | `stream_options.include_usage`；流的最后一个内容块始终附带整次请求的 usage，且 `choices` 只有一个元素、增量为空、`finish_reason` 非空【已核实】 | `stream_options.include_usage` 返回最后一个 chunk 的 usage【待验证】 | 默认不假设支持，`supports_stream_usage = 0` |
| usage 字段 | `prompt_tokens`（= 命中 + 未命中）、`completion_tokens`、`prompt_cache_hit_tokens`、`prompt_cache_miss_tokens`、`prompt_tokens_details.cached_tokens`、`completion_tokens_details.reasoning_tokens`【已核实】 | `prompt_tokens`、`completion_tokens`、`prompt_tokens_details.cached_tokens`【待验证】 | 同 OpenAI 结构，缺失则视为无 usage |
| finish_reason | stop、length、content_filter、tool_calls、insufficient_system_resource、aborted【已核实】 | 同左【待验证】 | 按第 4.3 节映射 |
| 推理内容 | 增量与最终消息中有 `reasoning_content`【已核实】。V1 **不展示、不保存、不回传**（请求未携带 tools 时无需回传） | 不适用 | 忽略 |
| 峰谷价格 | 有：北京时间周一至周五（不含法定节假日）9:00–12:00、14:00–18:00 为高峰，其余为空闲，空闲价是高峰价的一半【已核实】 | 待验证 | 无 |
| 推理 token 是否计入 completion_tokens 与计费 | **待验证**：文档未明确说明，需要用一次小额真实请求核对（需用户批准） | 待验证 | — |

**LongCat、OpenCode Go 等供应商**：

- 一律使用 `vendor_preset = custom` 接入，**不内置**模型 ID、价格、Base URL、路径或能力。
- 必须逐项验证：对话路径、`/models` 是否存在、SSE 是否可用、usage 是否返回、输出上限字段是 `max_tokens` 还是 `max_completion_tokens`。
- 任何一项无法确认时，按“不支持”处理：不流式、不探测、按本地估算计费、手动填写模型参数。
- V1 默认使用 `Authorization: Bearer <key>`。若供应商需要其它鉴权方式，只能通过 `extra_headers` 补充，**不能移除或覆盖 Authorization**；接入前必须验证，验证失败则不支持。
- Responses API 不属于 `openai_chat` 协议，V1 **不实现**。

---

## 3. 请求规范

### 3.1 端点与头部

| 项 | 规定 |
|---|---|
| 方法与路径 | `POST {baseUrl}{chat_completions_path}`，路径来自 `providers.chat_completions_path`，默认 `/chat/completions` |
| 头部 | `Authorization: Bearer <apiKey>`；`Content-Type: application/json`；流式时加 `Accept: text/event-stream` |
| 额外头部 | 来自 `providers.extra_headers_json`。**禁止覆盖 Authorization、Content-Type、Accept**，运行时校验，违规则拒绝保存 |
| 超时 | 由第 5 节的首包、空闲、总超时控制，不使用 `fetch` 默认超时 |
| 客户端 | `import { fetch } from 'expo/fetch'`，始终显式导入，不依赖全局 fetch |

### 3.2 请求体字段

| 字段 | 来源 | 规则 |
|---|---|---|
| `model` | `models.api_model_id` | 原样发送。**禁止发送 display_name** |
| `messages` | 第 9 节的上下文拼装结果 | 数组，角色为 system / user / assistant，content 为字符串 |
| `stream` | 能力与调用方式 | 流式为 `true`；`supports_stream = 0` 时为 `false` 并模拟单次增量 |
| `stream_options` | 能力 | 仅当 `stream = true` 且 `supports_stream_usage = 1` 时发送 `{"include_usage": true}` |
| `max_tokens` 或 `max_completion_tokens` | `maxOutputTokens`（由门禁决定） | **必须显式发送**。字段名由 `max_tokens_field` 决定。`omit` 时不发送，仅用于服务商文档确认其默认值可接受的情况 |
| `temperature` | `chat.temperature` | 仅当 `supports_temperature = 1` 且 `thinking_mode ≠ enabled` 时发送 |
| `thinking` | `models.thinking_mode` | `omit` 不发送；`enabled` 发送 `{"type":"enabled"}`；`disabled` 发送 `{"type":"disabled"}`。**仅 `vendor_preset = deepseek` 时发送** |
| `reasoning_effort` | — | V1 不发送，使用服务商默认值（high） |
| `tools`、`response_format` | — | V1 不发送 |

### 3.3 请求示例（不含密钥）

```json
{
  "model": "deepseek-flash",
  "messages": [
    { "role": "system", "content": "你是 JarvisAI，一个安静、可靠、简洁的个人助手。" },
    { "role": "user", "content": "你好" }
  ],
  "stream": true,
  "stream_options": { "include_usage": true },
  "max_tokens": 2048,
  "temperature": 0.7,
  "thinking": { "type": "disabled" }
}
```

注意：示例中的 `temperature` 只有在 `thinking` 为 `disabled` 时才会生效，与官方文档一致【已核实】。

---

## 4. 响应解析规范

### 4.1 非流式（`stream = false`）

| 字段 | 解析规则 |
|---|---|
| 内容 | `choices[0].message.content`，为 null 时视为空串 |
| 结束原因 | `choices[0].finish_reason`，按第 4.3 节映射 |
| 用量 | `usage.prompt_tokens`、`usage.completion_tokens`；`cachedInputTokens` 取 `prompt_cache_hit_tokens`，缺失时取 `prompt_tokens_details.cached_tokens`，再缺失为 0 |
| 无 usage | `usage.source = 'estimated'`，按第 9.1 节估算 |

### 4.2 流式（SSE，`stream = true`）

**读取方式**：`const reader = response.body.getReader()`；使用 `TextDecoder`（`stream: true`）解码；按 `\n` 切行，兼容 `\r\n`；半行保留在缓冲区。

**行规则**：

| 行内容 | 处理 |
|---|---|
| 空行 | 忽略（SSE 事件分隔） |
| 以 `:` 开头 | 忽略（注释或心跳） |
| `data: [DONE]` | 流结束标记。若尚未收到 finish_reason，则状态为 success，finishReason 为 unknown |
| `data: {json}` | 解析 JSON。解析失败时计入 `parseErrors`，连续 3 次失败则返回 `MALFORMED_RESPONSE`；单次失败忽略 |
| 其它前缀 | 忽略 |

**JSON 块规则**：

| 字段 | 处理 |
|---|---|
| `choices[0].delta.content` | 非空字符串时追加到结果并调用 `onDelta` |
| `choices[0].delta.reasoning_content` | 忽略 |
| `choices[0].finish_reason` | 非空时记录，映射见第 4.3 节 |
| `usage` | 出现在任意块（通常是最后一个）时记录为 provider 用量。DeepSeek 的 usage 在最后一个内容块中【已核实】 |

**流异常结束**：流在未收到 `[DONE]` 与 finish_reason 的情况下关闭，视为 `NETWORK_ERROR`（连接中断），保留已收到的内容，状态为 failed，`chargePolicy = reserved`。

### 4.3 finish_reason 映射

| 服务商值 | FinishReason | 请求状态 | 界面提示 |
|---|---|---|---|
| stop | stop | success | 无 |
| length | length | success | “已达到输出上限，回答可能不完整” |
| content_filter | content_filter | success | “内容被服务商过滤” |
| tool_calls | unknown | failed，`MALFORMED_RESPONSE` | V1 不发送 tools，出现即视为异常 |
| insufficient_system_resource | unknown | failed，`SERVER_ERROR` | “服务商资源不足，请稍后重试” |
| aborted | aborted | aborted | 无 |
| 缺失或其它 | unknown | 有内容则 success，无内容则 failed | 无 |

---

## 5. 超时、中止与重试

### 5.1 超时

| 超时 | 来源 | 默认值 | 触发后的错误码 | 说明 |
|---|---|---|---|---|
| 首包超时 | `models.first_token_timeout_ms` | 60 秒 | `TIMEOUT_FIRST_TOKEN` | 从发送请求到收到第一个非空增量 |
| 空闲超时 | `models.idle_timeout_ms` | 45 秒 | `TIMEOUT_IDLE` | 每收到一个字节重置计时器 |
| 总超时 | 常量 `TOTAL_TIMEOUT_MS = 600000` | 10 分钟 | `TIMEOUT_TOTAL` | 硬上限，防止无限等待 |

推理模型首包可能较慢。建议在 `thinking_mode = enabled` 时把首包超时设为 120 秒，具体值由用户调整，**待真机验证**。

### 5.2 中止（用户停止）

| 步骤 | 动作 |
|---|---|
| 1 | 用户点击停止，调用 `AbortController.abort()` |
| 2 | 读取循环退出，调用 `reader.cancel()` |
| 3 | 返回 `status = aborted`，`error.code = ABORTED`，`content` 为已收到的全部文本 |
| 4 | 助手消息更新为 `stopped`，保留内容 |
| 5 | 结算：有 usage 按 usage；无 usage 按 `chargePolicy = reserved` 计入预留额（保守，见 06 第 8 节） |

**性能目标**：从点击停止到 `reader.cancel()` 完成不超过 200 毫秒（PROJECT 验收项）。该指标在 P3 真机测试中打点验证。

### 5.3 重试与流水规则

**V1 决策：不自动重试任何请求。**

原因：JavaScript 的 `fetch` 异常无法可靠区分“请求尚未发出”和“请求已发出但响应丢失”。后者可能已被服务商处理并计费；如果自动重发，而本地只记一次，会出现“本地费用少于可能实际费用”的情况。V1 无法可靠区分，因此统一不自动重试。

| 规则 | 说明 |
|---|---|
| 自动重试 | **禁止**。网络错误、超时、5xx、429、解析错误、流中断都不自动重发 |
| 网络错误处理 | `NETWORK_ERROR`，`retryable = false`，`chargePolicy = reserved`，界面提供“手动重试”按钮 |
| 用户手动重试 | 视为**新请求**：重新路由、重新门禁、新预留、新流水。`attempt_no = 1` |
| 流水记录 | **一次用户请求 = 一条流水**（成功、失败、中止、中断各一条）；不得把多次尝试合并成一条 |
| `attempt_no` | V1 恒为 1。未来若实现协议级重试，每次尝试必须单独一行、单独计费，且预留必须覆盖全部尝试 |
| 禁止 | 无限重试；因失败把 `fast` 换成 `pro` 或 `reasoning`；静默降级到其它模型重试；复用旧预留做第二次请求 |

**与 PROJECT 的关系**：PROJECT 已明确“网络错误不自动重试，用户手动重试视为新请求”，本规格与其一致。未来若要引入自动重试，必须先解决“请求是否已发送”的可靠判定或使用服务商幂等键（**待验证**），并重新审查本表。

**SQL 注释同步**：`api_usage_logs` 的注释明确“每次尝试一行；V1 一次请求 = 一次尝试 = 一行流水”。

---

## 6. 模型列表探测（`GET {baseUrl}{models_path}`）

| 项 | 规定 |
|---|---|
| 触发 | 用户在“服务商”页点击“获取模型列表” |
| 解析 | `data[]`：`id` → `apiModelId`；`name` → `name`；`context_window` → `contextWindowTokens`；`max_output_tokens` → `maxOutputTokens`；`effort.supported_levels` → `supportedEffortLevels`。字段缺失时为 null |
| 入库 | 用户勾选后创建 `models` 行：`id_source = probed`；`context_window_tokens`、`max_output_tokens` 有值时 `params_source = probed`，否则 `manual` |
| 默认值 | 新建模型 `enabled = 0`、`role_tag = NULL`、`thinking_mode = disabled`（DeepSeek 默认开启思考模式，显式关闭以避免意外输出费用）。**启用前必须录入价格**，并由用户选择角色 |
| 输出上限 | `max_output_tokens` 是**硬上限**，不是每次请求的实际值。实际值取 `chat.default_max_output_tokens`，再受模型硬上限与上下文余量截断（见 06 第 6.1 节） |
| 失败 | `supports_models_endpoint = 0` 或返回 404 时，提示用户手动录入 `api_model_id` |
| 费用 | **待验证**：官方文档未说明模型列表接口是否计费。预期不消耗 token |

---

## 7. 模型路由

### 7.1 模式

| 模式 | 行为 | 失败时 |
|---|---|---|
| manual | 使用会话当前选择的模型 | 返回 `failed`，**不替换** |
| auto | 按任务类型选择角色，并受价格上限约束 | 返回 `failed`，附原因 |

### 7.2 任务分类（纯函数 `classifyTask`，按顺序匹配，首个命中即返回）

| 顺序 | 规则（正则，不区分大小写） | 结果 |
|---|---|---|
| 1 | 包含三个反引号（代码围栏），或匹配 `报错|堆栈|异常|traceback|stack ?trace|exception`，或匹配 `function\s|class\s|import\s.+\sfrom` | `code_review` |
| 2 | 匹配 `评估|权衡|利弊|选型|架构|方案对比|优缺点` | `evaluation` |
| 3 | 匹配 `证明|推导|为什么|原理|推理|逻辑` | `reasoning` |
| 4 | 长度 > 3000 字符 | `long_text` |
| 5 | 长度 > 200 字符 | `qa` |
| 6 | 其它 | `chat` |

分类规则是 V1 的起点，**需要用 50 条以上真实样本测试（P3 验收，待验证）**。

### 7.3 角色候选顺序（常量 `TASK_ROLE_ORDER`）

| taskKind | 候选角色（依次尝试） |
|---|---|
| chat | fast → pro |
| qa | fast → pro |
| long_text | pro → fast |
| reasoning | reasoning → pro |
| code_review | review → reasoning → pro |
| evaluation | reasoning → review → pro |

### 7.4 自动模式的决策流程（`resolveRoute`，纯函数）

```
输入：RouteInput

1. mode = manual
     取 manualModelId 对应的候选
     若 enabled、providerEnabled、hasCredentials、basePriceCny != null 全部满足 → selected（reason = manual）
     否则 → failed（code 依次为 MODEL_DISABLED / PROVIDER_DISABLED / KEY_MISSING / PRICE_NOT_FOUND）
     结束

2. mode = auto
   2.1 defaultModelId 为空 → failed（NO_DEFAULT_MODEL）
   2.2 默认模型必须 enabled、providerEnabled、hasCredentials 且 basePriceCny 非空；
       否则 → failed（MODEL_DISABLED / PROVIDER_DISABLED / KEY_MISSING / PRICE_NOT_FOUND）
   2.3 ceiling = 默认模型的 basePriceCny
       说明：basePriceCny 取该模型所有时段（peak / off_peak / all_day）的最高基准价，
       保证任何时段都不会自动选择比默认模型更贵的模型
   2.4 roles = TASK_ROLE_ORDER[taskKind]
   2.5 对每个 role 依次：
         pool = candidates 中同时满足：
                 roleTag == role
                 enabled、providerEnabled、hasCredentials
                 basePriceCny != null 且 basePriceCny ≤ ceiling
                 若 budgetLevel ≥ restrict，且 role ∈ {reasoning, review}，则排除（记为 excluded: BUDGET_RESTRICTED）
         若 pool 非空 → 取 basePriceCny 最小者，进入 2.6
   2.6 selected（reason = auto，taskKind）
         suggestedUpgradeModelId：
           若 suggestUpgrade 为真，且 taskKind ∈ {code_review, evaluation, reasoning}，
           且选中模型的 role 不属于 {reasoning, review}，
           则在不受 ceiling 限制的候选中找 role ∈ {reasoning, review} 且可用的最便宜模型
   2.7 所有角色都没有候选：
         若 excluded 中存在因预算限制被排除的记录，且没有其它候选 → failed（ROUTE_RESTRICTED）
         否则 → failed（ROUTE_NO_CANDIDATE），excluded 列出原因
```

**禁止**：自动选择比默认模型更贵的模型；失败后自动换模型；把 `fast` 升级为 `reasoning` 作为失败回退。

### 7.5 结果处理

| 结果 | 界面行为 |
|---|---|
| selected | 助手消息记录 `model_id` 与 `route_reason`。若有 `suggestedUpgradeModelId`，在回复上方显示可点击的提示条：“此任务建议改用 X（基准价约为当前的 N 倍），点击切换”。**不自动切换** |
| failed | 对话页显示原因与“手动选择模型”按钮，不发送请求 |

---

## 8. 内部服务接口

以下为应用内服务的函数签名。参数与返回值的完整类型见 `contracts/jarvis-contracts.d.ts`。

| 服务 | 函数签名 | 职责 | 所在目录 |
|---|---|---|---|
| ChatService | `sendMessage(input: SendMessageInput): Promise<SendMessageResult>` | 写入用户消息 → 路由 → 门禁 → 流式调用 → 结算 → 更新消息状态 → 触发记忆候选 | `features/chat/sendMessage.ts` |
| ChatService | `regenerate(messageId: Id, signal: AbortSignal): Promise<SendMessageResult>` | 删除指定助手消息后重新请求（重新门禁） | `features/chat/regenerate.ts` |
| ChatService | `stopGeneration(requestKey: string): void` | 调用对应请求的 `AbortController.abort()` | `features/chat/stopGeneration.ts` |
| Router | `resolveRoute(input: RouteInput): RouteDecision` | 纯函数，见第 7 节 | `features/routing/resolveRoute.ts` |
| Router | `classifyTask(text: string): TaskKind` | 纯函数，见第 7.2 节 | `features/routing/classifyTask.ts` |
| PriceService | `resolvePriceSnapshot(modelId: Id, provider: ProviderConfig, nowMs: EpochMs): Promise<PriceSnapshot \| null>` | 按峰谷规则取价，无价返回 null | `features/models/priceService.ts` |
| PriceService | `maxBandBasePriceCny(modelId: Id, nowMs: EpochMs): Promise<number \| null>` | 取所有时段中最高的基准价，用于路由比较 | `features/models/priceService.ts` |
| PriceService | `maxBandRates(modelId: Id, nowMs: EpochMs): Promise<ReservationRates \| null>` | 取所有时段中最高的输入与输出单价，用于预留金额 | `features/models/priceService.ts` |
| BudgetGate | `authorize(input: AuthorizeInput): Promise<AuthorizeDecision>` | 预算门禁，见 06 第 6 节 | `features/budget/gate.ts` |
| BudgetGate | `settle(input: SettleInput): Promise<void>` | 结算，见 06 第 8 节 | `features/budget/settle.ts` |
| BudgetGate | `recoverExpired(nowMs: EpochMs): Promise<number>` | 启动时结算过期预留，返回处理数量 | `features/budget/recovery.ts` |
| BudgetGate | `addManualUsage(input: ManualUsageInput): Promise<Id>` | 手动登记（开发账本或运行账本） | `features/budget/manualLedger.ts` |
| BudgetGate | `voidManualUsage(usageId: Id, nowMs: EpochMs): Promise<void>` | 作废手动登记 | `features/budget/manualLedger.ts` |
| ModelService | `probeModels(providerId: Id, signal: AbortSignal): Promise<ModelListResult>` | 调用 `{baseUrl}{models_path}` | `features/models/probeModels.ts` |
| ModelService | `testConnection(providerId: Id, signal: AbortSignal): Promise<ProviderError \| null>` | 连通性测试，null 表示成功 | `features/models/providerService.ts` |
| SecretStore | `saveApiKey(providerId: Id, apiKey: string): Promise<void>` | 校验格式后写入 SecureStore | `services/secure/apiKeyStore.ts` |
| SecretStore | `readApiKey(providerId: Id): Promise<string \| null>` | 只在请求前读取，结果不得存入状态或日志 | `services/secure/apiKeyStore.ts` |
| SecretStore | `hasApiKey(providerId: Id): Promise<boolean>` | 只返回是否存在 | `services/secure/apiKeyStore.ts` |
| SecretStore | `deleteApiKey(providerId: Id): Promise<void>` | 删除 | `services/secure/apiKeyStore.ts` |
| MemoryService | `extractCandidates(input: { conversationId: Id; messageId: Id; text: string; nowMs: EpochMs }): Promise<number>` | 规则提取并写入候选，返回新增数量 | `features/memory/extract.ts` |
| MemoryService | `retrieveForPrompt(input: { query: string; nowMs: EpochMs }): Promise<RetrievedMemory[]>` | 检索并更新访问计数 | `features/memory/retrieve.ts` |
| BackupService | `exportBackup(options: { encrypt: boolean; passphrase: string \| null }): Promise<string>` | 返回临时文件 URI | `features/backup/exportBackup.ts` |
| BackupService | `importBackup(fileUri: string, passphrase: string \| null): Promise<BackupManifest>` | 校验并恢复 | `features/backup/importBackup.ts` |

**实现约定**：
- 所有服务函数不得抛出未捕获的异常。失败以返回值表达，异常在 `features` 层转换为 `AppErrorCode`。
- 所有需要时间的函数接收 `nowMs` 参数，或从 `services/system/clock.ts` 读取，便于测试注入。
- `readApiKey` 的返回值只允许传给 `CallContext.credentials`，不得赋值给 React 状态。

---

## 9. 上下文拼装与 token 估算

### 9.1 估算函数（`estimateTokens.ts`）

| 名称 | 公式 | 依据 |
|---|---|---|
| 文本估算 | `ceil(cjk × 0.6 + other × 0.3)`，`cjk` 为中日韩字符数，`other` 为其它字符数 | DeepSeek 官方文档：1 个英文字符约 0.3 token，1 个中文字符约 0.6 token【已核实】 |
| 消息估算 | `Σ (文本估算(content) + 4) + 2` | 每条消息的角色与分隔开销 **待校准**（P4 用真实 usage 校准） |
| 预留输入量 | `ceil(消息估算 × 1.2)` | 预留时增加 20% 安全余量 |

**校准**：P4 阶段记录“估算输入”与“服务商返回的输入”的比值，样本不少于 30 条。若系统性偏差超过 ±20%，调整系数（待验证）。

### 9.2 上下文拼装

| 步骤 | 规则 |
|---|---|
| 1 | system 内容 = `chat.system_prompt` + 记忆块（第 9.3 节，受 `memory.inject_max_tokens` 限制） |
| 2 | `inputBudget = min(chat.max_history_tokens, model.context_window_tokens − maxOutputTokens − 512)` |
| 3 | 当前用户消息必须包含。若 `estimate(system + 当前消息)` 超过 `inputBudget`，返回 `CONTEXT_TOO_LONG` |
| 4 | 从最新历史消息往前逐条加入，直到加入下一条会超出 `inputBudget` 为止。**不跳过中间的消息** |
| 5 | 最终顺序：system → 历史（从旧到新）→ 当前用户消息 |
| 6 | 若有消息被截断，界面显示“已省略较早的 N 条消息”。截断不写入数据库 |

### 9.3 记忆注入格式

放在 system 消息中、`chat.system_prompt` 之后：

```
【用户长期记忆（仅供参考，可能过时；与当前问题无关时忽略）】
- [偏好] 回答尽量简洁
- [个人] 住在北京
```

每次注入的条数上限为 `memory.inject_limit`，token 上限为 `memory.inject_max_tokens`。详见 05 第 9 节。

---

## 10. 错误规范化

### 10.1 HTTP 与异常映射

| 来源 | 条件 | ProviderErrorCode | retryable | chargePolicy | 界面动作 |
|---|---|---|---|---|---|
| HTTP 400 | 请求格式错误 | BAD_REQUEST | false | none | 显示服务商消息（脱敏）；提示检查参数 |
| HTTP 401 / 403 | 认证失败 | AUTH_FAILED | false | none | 跳转服务商页，提示更新 Key |
| HTTP 402 | 余额不足 | PAYMENT_REQUIRED | false | none | 提示服务商余额不足，需到服务商平台充值 |
| HTTP 404 | 模型或地址不存在 | NOT_FOUND | false | none | 提示检查 Base URL 与模型 ID |
| HTTP 408 | 请求超时（服务商侧） | SERVER_ERROR | false | reserved | 手动重试 |
| HTTP 422 | 参数错误 | BAD_REQUEST | false | none | 同 400 |
| HTTP 429 | 请求速率或并发超限 | RATE_LIMITED | false | none | 提示稍后手动重试 |
| HTTP 500、502、503、504 | 服务器错误 | SERVER_ERROR | false | reserved | 手动重试 |
| fetch 抛出异常 | 网络错误、DNS、TLS；无法确认请求是否已发送 | NETWORK_ERROR | **false** | reserved | 不自动重试；提示检查网络，提供“手动重试”（新请求） |
| 首包超时 | 第 5.1 节 | TIMEOUT_FIRST_TOKEN | false | reserved | 手动重试 |
| 空闲超时 | 第 5.1 节 | TIMEOUT_IDLE | false | reserved | 保留已收到内容，标记为 error |
| 总超时 | 第 5.1 节 | TIMEOUT_TOTAL | false | reserved | 同上 |
| 用户停止 | 第 5.2 节 | ABORTED | false | reserved（无 usage 时） | 消息标记为 stopped |
| 流中途断开 | 第 4.2 节 | NETWORK_ERROR | false（已有内容，不重试） | reserved | 保留已收到内容，标记为 error |
| JSON 或 SSE 解析失败 | 第 4.2 节 | MALFORMED_RESPONSE | false | reserved | 手动重试 |
| 其它 | — | UNKNOWN | false | reserved | 显示通用错误与错误码 |

**结算策略说明**：`chargePolicy = none` 只用于服务商明确拒绝、确定没有生成内容的情况（400、401、402、403、404、422、429）。其它无 usage 的失败按预留额保守计入，这是有意的选择，代价是可能高估。

### 10.2 错误消息脱敏

| 规则 | 说明 |
|---|---|
| 长度 | 最长 300 字符 |
| 替换 | `sk-[A-Za-z0-9]{8,}` → `sk-***`；`Bearer\s+\S+` → `Bearer ***`；长度 ≥ 32 的十六进制串 → `***` |
| 内容 | 只保留服务商返回的错误摘要，不保留完整响应体、请求头、请求体 |
| 日志 | 只允许记录错误码、HTTP 状态码、耗时、模型显示名，不记录消息正文 |

### 10.3 应用层错误码

| AppErrorCode | 触发 | 用户看到 | 计费 |
|---|---|---|---|
| KEY_MISSING | 调用前未保存 Key | 去设置 Key | 否 |
| PROVIDER_DISABLED / MODEL_DISABLED | 服务商或模型被禁用 | 去启用 | 否 |
| PRICE_NOT_FOUND | 当前时段没有有效价格 | 指明模型，去补价格 | 否 |
| CONTEXT_TOO_LONG | 当前消息超过上下文预算 | 请缩短内容 | 否 |
| NO_DEFAULT_MODEL | 自动模式下未设置默认模型 | 去设置默认模型 | 否 |
| ROUTE_NO_CANDIDATE | 自动模式没有可用候选 | 显示排除原因，提供手动选择 | 否 |
| ROUTE_RESTRICTED | 预算达到 80%，推理与审查模型被限制 | 提供手动选择或临时解除 | 否 |
| BUDGET_CONFIRM_REQUIRED | 预算达到 80% 或 90%，需确认 | 确认弹窗（账本、已用、本次预估最大值） | 否（确认后才预留） |
| BUDGET_EXHAUSTED | 预算达到 100% | 拒绝，显示账本与超出金额 | 否 |
| BUDGET_INSUFFICIENT | 预估超过剩余额度，降低输出上限后仍不足 | 同上，显示差额 | 否 |
| DB_ERROR / MIGRATION_FAILED | 数据库错误 | 进入恢复页 | — |
| BACKUP_INVALID / BACKUP_DECRYPT_FAILED / RESTORE_FAILED | 备份相关 | 显示具体原因（不含路径细节） | — |

---

## 11. 测试用的 Mock 接口

- `MockProvider` 实现 `AIProvider`，按场景脚本返回增量、usage 与错误，不发起网络请求。
- `tools/mock-openai/server.mjs` 提供与 DeepSeek 响应格式一致的本地 HTTP 服务，用于真机和集成测试。场景清单见 09 第 5 节。
- 默认所有自动化测试只使用 Mock。调用真实服务商必须经用户明确批准，并限制 `max_tokens ≤ 32`、预算上限 ≤ 1 元。

---


<!-- ===== FILE: docs/spec/05-长期记忆引擎设计.md ===== -->

# 05 长期记忆引擎设计

> 状态：规格草案 v1.0.1（2026-11-09 第二轮修订）。表结构见 03 第 4.11–4.13 节；类型见 `contracts/jarvis-contracts.d.ts` 的 MemoryItem / MemoryCandidate / ExtractedCandidate。
> 核心约束：V1 的记忆提取**不调用模型**，全部由本地规则完成；自动保存默认关闭；模型回复永远不会成为记忆来源。

---

## 1. 目标与边界

**目标**：让助手记住用户明确告知的稳定信息（称呼、所在城市、偏好、项目状态），在相关对话中少量注入，并且用户随时可以查看、修改、删除。

**V1 不做**：
- 不调用模型做记忆提取或摘要（避免额外费用与幻觉）。
- 不做向量检索（V1 用 FTS5 trigram；向量留到 V2）。
- 不做跨设备同步。
- 不自动把整段聊天记录写入记忆。
- 不做记忆之间的自动推理（例如由“住在北京”推出“在中国”）。

**默认策略**：

| 设置 | 默认值 | 效果 |
|---|---|---|
| `memory.enabled` | true | 关闭后不提取候选、不注入记忆；已有记忆保留 |
| `memory.auto_save` | false | 关闭时所有候选都需要用户确认 |
| `memory.inject_limit` | 8 | 每次最多注入 8 条 |
| `memory.inject_max_tokens` | 600 | 注入内容的估算 token 上限 |
| `memory.temp_ttl_days` | 7 | 临时记忆的有效天数 |
| `memory.suppress_rejected_days` | 30 | 被拒绝的候选 30 天内不再提示 |

会话级开关：`conversations.memory_mode = off` 时，该会话**既不提取也不注入**，用于敏感话题。

---

## 2. 记忆分类

| memory_type | 含义 | 典型内容 | 默认重要性 | 可设槽位 | 有效期 |
|---|---|---|---|---|---|
| profile | 个人档案：称呼、城市、职业 | “我叫小林”“住在北京” | 4 | 是 | 长期 |
| preference | 稳定偏好：回答长度、语言、风格 | “回答尽量简洁”“用中文回答” | 3 | 是 | 长期 |
| project | 项目状态、技术栈、当前目标 | “JarvisAI 使用 Expo + TypeScript” | 3 | 否 | 长期 |
| fact | 其它稳定事实 | “我的主力电脑是 Windows” | 3 | 否 | 长期 |
| todo | 待办或计划，带明确时间 | “周五前提交备份功能” | 3 | 否 | 可设到期 |
| temp | 临时上下文 | “这周在外地出差” | 2 | 否 | 默认 7 天 |

**槽位（slot_key）**：用于检测“同一件事的不同说法”。只有 profile 与 preference 使用槽位。

| slot_key | 语义 | 归一化后的比较对象 |
|---|---|---|
| `profile.name` | 用户称呼 | 名字文本 |
| `profile.city` | 常住城市 | 城市文本 |
| `profile.occupation` | 职业 | 职业文本 |
| `preference.reply_length` | 回答长度偏好 | 简洁 / 详细 |
| `preference.reply_language` | 回答语言偏好 | 中文 / 英文 |
| `preference.style` | 其它表达风格 | 风格文本 |

槽位由规则映射到固定值，**不允许**模型或用户随意新增槽位；新增槽位要改代码与本文档。

---

## 3. 数据模型

### 3.1 两张表的分工

| 表 | 角色 | 生命周期 |
|---|---|---|
| `memory_candidates` | 候选池：规则提取但尚未确认的内容；冲突记录；自动保存的审计线索 | 处理后保留，用于“撤销”和“不再提示” |
| `memories` | 已确认的记忆，检索与注入只读这张表 | 用户删除或过期清理 |

### 3.2 字段语义补充

| 字段 | 规则 |
|---|---|
| `normalized_key` | 由第 4 节的归一化函数生成，最长 500 字符。相同 `memory_type + normalized_key` 视为完全重复 |
| `slot_key` | 见第 2 节。非空时全库唯一：同一槽位只能有一条记忆 |
| `confidence` | 规则置信度，0 到 1，由规则表给出，不由用户输入 |
| `rule_code` | 规则编号（R01–R12），用于统计与调试 |
| `origin` | `manual` 用户手动添加；`rule` 候选确认；`auto` 自动保存 |
| `status` | 候选状态机见第 10 节 |

---

## 4. 提取（规则引擎）

### 4.1 触发

| 条件 | 说明 |
|---|---|
| 助手消息完成（`status = done`）后异步触发 | 不阻塞界面 |
| `memory.enabled = true` | 总开关 |
| 会话 `memory_mode = normal` | 会话级开关 |
| 只扫描**用户**消息 | 模型回复不进入提取 |
| 每次最多产生 3 个候选 | 防止一条消息刷出大量记忆 |

### 4.2 提取前过滤

满足以下任一条件的句子**不提取**：

1. 长度 < 4 或 > 200 字符。
2. 包含疑似密钥：`sk-`、`Bearer`、`api[_-]?key`、长度 ≥ 32 的连续十六进制串。
3. 包含身份证号、手机号、邮箱、银行卡号形态的字符串。
4. 位于代码围栏内。
5. 是问句（以 `？`、`?`、`吗`、`呢` 结尾），除非同时命中“记住”规则。

### 4.3 规则表（V1 起点，P5 用真实语料校准）

| 编号 | 规则（正则示例） | memory_type | slot_key | 生成内容 | importance | confidence |
|---|---|---|---|---|---|---|
| R01 | `我叫(?!什么|啥|谁)([\u4e00-\u9fa5A-Za-z]{1,12})` | profile | profile.name | “我叫{1}” | 5 | 0.95 |
| R02 | `我(?:现在)?住在([\u4e00-\u9fa5A-Za-z]{2,12})` | profile | profile.city | “住在{1}” | 4 | 0.90 |
| R03 | `我(?:是|做)([\u4e00-\u9fa5A-Za-z]{2,10}(?:工程师|设计师|产品经理|程序员|老师|医生|学生))` | profile | profile.occupation | “职业是{1}” | 3 | 0.85 |
| R04 | `(?:回答|回复)(?:尽量|要|请)?(简洁|简短|详细|展开)` | preference | preference.reply_length | “回答偏好：{1}” | 3 | 0.85 |
| R05 | `(?:用|使用)(中文|英文)(?:回答|回复)` | preference | preference.reply_language | “回答语言：{1}” | 3 | 0.90 |
| R06 | `我(?:更)?(?:喜欢|偏好|习惯)(.{2,30})` | preference | preference.style | “偏好：{1}” | 3 | 0.70 |
| R07 | `记住[：:，,\s]*(.{2,80})` | fact | 无 | “{1}” | 4 | 0.95 |
| R08 | `我(?:正在|准备|计划)(做|开发|写|学)(.{2,50})` | project | 无 | “{1}{2}” | 3 | 0.75 |
| R09 | `(?:项目|JarvisAI)(?:使用|用)(.{2,60})` | project | 无 | “项目：{1}” | 3 | 0.70 |
| R10 | `([\u4e00-\u9fa5A-Za-z]{2,20})(?:之前|以前|前|截止)(?:要|得|需要)?(?:完成|做完|提交)` | todo | 无 | “待办：{1}” | 3 | 0.65 |
| R11 | `(?:这周|本周|最近|这两天)(.{2,40})` | temp | 无 | “临时：{1}” | 2 | 0.60 |
| R12 | 用户手动添加（界面） | 用户选择 | 用户选择 | 用户输入 | 用户选择（默认 3） | 1.0 |

**规则维护要求**：
- 每条规则必须能独立开关（配置在 `features/memory/rules.ts`，用常量数组）。
- 修改正则必须同时更新本表与测试语料。
- 规则只处理中文与简单英文，不追求多语言。

### 4.4 提取输出

```ts
interface ExtractedCandidate {
  content: string;          // 已截断到 500 字符
  memoryType: MemoryType;
  slotKey: string | null;
  suggestedImportance: number;
  confidence: number;
  ruleCode: string;
}
```

### 4.5 示例

| 用户原话 | 命中 | 结果 |
|---|---|---|
| “我叫小林，住在北京。” | R01、R02 | 两个候选：“我叫小林”（profile.name）、“住在北京”（profile.city） |
| “以后回答尽量简洁。” | R04 | “回答偏好：简洁”（preference.reply_length） |
| “记住我的 API Key 是 sk-abc…” | 4.2 过滤 | 不提取 |
| “你叫什么名字？” | 问句过滤 | 不提取 |
| “我的项目使用 Expo 和 TypeScript。” | R09 | “项目：Expo 和 TypeScript” |

> 示例仅用于说明规则行为，P5 必须用不少于 100 条真实句子测试，精确率目标 ≥ 0.9，召回率目标 ≥ 0.6（见 09 第 9 节）。

---

## 5. 归一化

`features/memory/normalize.ts`（纯函数）：

1. Unicode NFKC 规范化。
2. 全部转小写（英文）。
3. 去除首尾空白。
4. 去除所有空白字符（含全角空格）。
5. 去除中英文标点：`，。！？；：、,.!?;:'"“”‘’（）()【】[]《》<>—…·`。
6. 去除开头无意义词：`请`、`以后`、`今后`、`以后都`。
7. 截断到 500 字符。

**示例**：

| 原文 | normalized_key |
|---|---|
| “我叫小林。” | `我叫小林` |
| “请用中文回答。” | `用中文回答` |
| “回答尽量简洁！” | `回答尽量简洁` |

`normalized_key` 不是语义指纹，只解决“标点、空格、大小写、口头前缀”级别的重复。语义同义去重由第 6 节的相似度与第 7 节的槽位处理。

---

## 6. 去重

按以下顺序判断，命中即停止：

| 顺序 | 条件 | 处理 | 候选状态 |
|---|---|---|---|
| 1 | 同 `memory_type` 且 `normalized_key` 完全相同 | 若已存在记忆的重要性更低，则提升到候选的建议值；`updated_at` 更新 | `merged` |
| 2 | 同 `memory_type`，字符二元组 Jaccard 相似度 ≥ 0.85，且最近 500 条记忆中存在匹配 | 视为重复，保留原记忆，取较高重要性 | `merged` |
| 3 | 存在相同 `slot_key` 但内容不同 | 视为冲突 | `conflict` |
| 4 | 均未命中 | 新建候选 | `pending` |

**字符二元组 Jaccard**：

```
A = 归一化后字符串的相邻二字组合集合
B = 已有记忆的相邻二字组合集合
similarity = |A ∩ B| / |A ∪ B|
```

示例：“我住北京” → {我住, 住北, 北京}；“我住在北京” → {我住, 住在, 在北, 北京}。交集 2，并集 5，相似度 0.4，**不判为重复**；但两者的槽位都是 `profile.city`，所以会进入冲突流程。

**已知限制**：真正的同义句（“我喜欢咖啡”与“我爱喝咖啡”）不会被自动判重。V1 接受这个限制，由用户确认时处理；**不得在验收中承诺“同义去重”**。PROJECT 中 P5 的验收标准应按本规格理解为“归一化后重复与同槽位冲突不重复入库”。

**拒绝抑制**：同一 `memory_type + normalized_key` 的候选被用户拒绝后，`memory.suppress_rejected_days` 天内不再生成同键候选。

---

## 7. 冲突检测与处理

### 7.1 判定

新候选的 `slot_key` 非空，且 `memories` 中已存在相同 `slot_key` 的记录，内容归一化后不同，则状态为 `conflict`，写入 `conflict_memory_id`。

### 7.2 用户在记忆中心看到的选择

| 按钮 | 动作 |
|---|---|
| 替换 | 删除旧记忆（或将其内容改为新值），新记忆入库，`resolved_memory_id` 指向新记忆；候选状态 `accepted` |
| 保留旧 | 候选状态 `rejected`，不写入 |
| 都保留（新记忆不占槽位） | 新记忆入库，`slot_key = NULL`，`resolved_memory_id` 指向新记忆；候选状态 `accepted` |

**默认建议**：界面把“替换”作为主按钮，并显示旧记忆的创建时间。

### 7.3 不做的事

- 不自动“融合”两条冲突内容（容易产生不准确的合成记忆）。
- 不根据时间自动判断哪条更新（用户可能只是改口又改回）。
- 不在后台静默丢弃冲突。

---

## 8. 重要性评分

`importance` 为 1 到 5，由规则基础分加上调整项，最后截断：

```
score = baseByType(memoryType) + (ruleCode == 'R07' ? +1 : 0)
importance = clamp(round(score), 1, 5)
```

| memory_type | baseByType |
|---|---|
| profile | 4 |
| preference | 3 |
| project | 3 |
| fact | 3 |
| todo | 3 |
| temp | 2 |

- 用户可在记忆详情中手动修改 1 到 5。
- “记住……”显式指令额外 +1（最高 5）。
- 不做基于访问频率的自动升降级（V1 保持可解释）。

---

## 9. 检索与注入

### 9.1 检索算法（`retrieveForPrompt`）

输入：`query`（当前用户消息）、`nowMs`。

```
1. 若 memory.enabled = false → 返回空数组
2. 候选池 =
     a) 常驻：memory_type IN ('profile','preference') AND importance >= 4，
        按 importance DESC, updated_at DESC，最多 ceil(inject_limit / 2) 条
     b) 查询命中：
        - query 归一化后长度 >= 3：FTS5 MATCH，查询词用双引号包裹并转义内部双引号，
          取前 inject_limit * 3 条
        - 长度 < 3：content LIKE '%query%'（转义 % 与 _），LIMIT inject_limit * 3
     c) 最近更新：updated_at DESC，最多 20 条
3. 排除：expires_at < nowMs 的临时记忆
4. 对并集打分：
     score = importance * 0.5
           + 时间衰减 * 0.3
           + 查询相关度 * 0.2
   时间衰减 = 1 / (1 + daysSinceUpdate / 30)
   查询相关度 = 命中的查询词数 / 查询词总数（中文按二字组切分）
5. 排序：score DESC, importance DESC, updated_at DESC
6. 依次选取，直到达到 inject_limit 条或注入 token 超过 inject_max_tokens
7. 对选中的记忆：access_count += 1，last_used_at = nowMs（经写队列批量更新）
8. 返回 RetrievedMemory[]
```

**为什么常驻条数只占一半**：保证注入内容既有稳定档案，也有与当前问题相关的记忆，避免某类记忆挤占全部额度。

### 9.2 注入格式

```
【用户长期记忆（仅供参考，可能过时；与当前问题无关时忽略）】
- [个人] 我叫小林
- [偏好] 回答尽量简洁
```

- 类型标签映射：profile → 个人，preference → 偏好，project → 项目，fact → 事实，todo → 待办，temp → 临时。
- 每条一行，内容截断到 100 字符。
- 总 token 估算不超过 `memory.inject_max_tokens`。
- 注入位置：system 消息中、`chat.system_prompt` 之后（见 04 第 9.3 节）。

### 9.3 不注入的情况

| 条件 | 原因 |
|---|---|
| `memory.enabled = false` | 用户关闭 |
| 会话 `memory_mode = off` | 会话级关闭 |
| 记忆已过期 | `expires_at < nowMs` |
| `memory_type = temp` 且剩余有效期不足 1 天 | 可能已经过时，避免误导 |
| 注入后 token 超限 | 按分数从低到高舍弃 |

---

## 10. 更新、删除与撤销

### 10.1 状态机

```mermaid
stateDiagram-v2
  [*] --> pending: 规则提取且无重复
  [*] --> conflict: 同槽位不同值
  [*] --> merged: 完全重复或高相似
  [*] --> auto_saved: 自动保存开启且置信度 >= 0.9
  pending --> accepted: 用户确认
  pending --> rejected: 用户拒绝
  conflict --> accepted: 用户选择替换或都保留
  conflict --> rejected: 用户保留旧值
  auto_saved --> undone: 用户撤销
  accepted --> [*]
  rejected --> [*]
  merged --> [*]
  undone --> [*]
```

### 10.2 操作

| 操作 | 规则 |
|---|---|
| 手动添加 | 直接创建记忆，`origin = manual`，同时创建一条 `accepted` 候选作为审计记录（可选） |
| 编辑记忆 | 修改 content 后重新计算 `normalized_key`；若与已有记忆冲突，提示用户；`updated_at` 更新，FTS 触发器自动同步 |
| 删除记忆 | 二次确认后硬删除；相关候选保留，`resolved_memory_id` 置空 |
| 撤销自动保存 | 仅对 `origin = auto` 且候选状态为 `auto_saved` 的记录可用：删除记忆，候选状态改为 `undone` |
| 临时记忆过期 | 启动时删除 `expires_at < nowMs` 的 temp 记忆；删除数量写入脱敏日志 |
| 删除会话 | 记忆保留，`source_conversation_id` / `source_message_id` 置空 |
| 关闭记忆功能 | 不删除已有记忆，只停止提取与注入 |

### 10.3 审计与可追溯

- 每条记忆都记录来源（手动 / 规则编号 / 自动保存）与来源消息 id。
- 记忆中心详情页显示来源会话标题（可点击跳转，如果会话仍存在）。
- V1 不保存完整修改历史；如需回滚，依靠备份。

---

## 11. 持久化与备份

| 项目 | 规定 |
|---|---|
| 备份表 | `memories`、`memory_candidates` 必须备份 |
| FTS | 不备份 `memories_fts`，恢复后执行 `rebuild` |
| 恢复后的外键 | 若来源会话或消息不在备份中，恢复时置空（导入顺序：服务商 → 模型 → 价格 → 预算周期 → 会话 → 消息 → 记忆 → 候选 → 流水） |
| 删除会话后 | 恢复备份时不要恢复指向已删除会话的悬空引用；导入时校验 |

---

## 12. 验收标准（P5）

| 编号 | 验收项 | 方法 |
|---|---|---|
| M1 | 记忆可增删改查 | 手动添加、编辑、删除各 1 条，重启后状态正确 |
| M2 | 完全重复不入库 | 同一句话发送 20 次，`memories` 只有 1 条，候选 20 条中 19 条为 `merged` |
| M3 | 同槽位冲突不覆盖 | 先存“住在北京”，再说“住在上海”，生成 `conflict` 候选，不自动覆盖；选择替换后只剩 1 条 |
| M4 | 提取精确率 | 100 条标注语料，精确率 ≥ 0.9，召回率 ≥ 0.6（规则可调） |
| M5 | 不提取敏感信息 | 含 Key、手机号、邮箱、身份证号的 10 条句子全部不产生候选 |
| M6 | 注入条数与 token 上限 | 100 条记忆下，注入不超过 `inject_limit` 条且估算 token 不超过 `inject_max_tokens` |
| M7 | 中文检索 | 3 字以上查询走 FTS 命中；2 字查询走 LIKE 命中；检索耗时 < 30 ms（1000 条） |
| M8 | 自动保存可撤销 | 开启 auto_save，触发一条自动保存，撤销后记忆删除、候选为 `undone` |
| M9 | 会话级关闭 | `memory_mode = off` 的会话不产生候选，也不注入 |
| M10 | 删除会话不删记忆 | 删除来源会话后记忆仍在，来源字段为空 |

---

## 13. 文件与函数清单

| 文件 | 内容 | 纯函数 |
|---|---|---|
| `features/memory/normalize.ts` | 归一化、二元组、Jaccard | 是 |
| `features/memory/rules.ts` | 规则表（R01–R12）、过滤规则 | 是（数据） |
| `features/memory/slots.ts` | 槽位字典与类型映射 | 是 |
| `features/memory/extract.ts` | 过滤、规则匹配、生成候选 | 是 |
| `features/memory/dedupe.ts` | 重复与相似度判断 | 是 |
| `features/memory/conflict.ts` | 冲突判定与处理动作 | 部分是（判定纯，写库不纯） |
| `features/memory/score.ts` | 重要性评分、检索排序公式 | 是 |
| `features/memory/retrieve.ts` | 检索、注入格式化、访问计数 | 否 |
| `features/memory/lifecycle.ts` | 确认、拒绝、编辑、删除、撤销、过期清理 | 否 |
| `tests/unit/memory-*.test.ts` | 归一化、规则、去重、冲突、评分 | — |

---


<!-- ===== FILE: docs/spec/06-成本控制系统设计.md ===== -->

# 06 成本控制系统设计

> 状态：规格草案 v1.0.1（2026-11-09 第二轮修订）。金额单位统一为 **micro-CNY 整数**（1 元 = 1,000,000）。表结构见 03 第 4.4、4.7–4.10、4.8 节；类型见 `contracts/jarvis-contracts.d.ts` 的 BudgetSnapshot / AuthorizeDecision / SettleInput。
> 目标：任何时候都能回答三个问题——这笔请求花了多少、这个月还剩多少、为什么被拦。

---

## 1. 两本账

| 账本 | `ledger` | 周期键 | 额度 | 统计口径 |
|---|---|---|---|---|
| 开发账本 | `dev` | `once` | 200 元（一次性） | App 内开发测试会话 + 手动登记的开发工具 API 费用 |
| 运行账本 | `runtime` | `YYYY-MM`（北京时间月） | 100 元 / 月 | App 内日常使用 |

**规则**：

1. 两本账独立核算，互不抵扣。
2. 每笔 App 调用归入哪个账本，由 `conversations.ledger` 决定。新会话默认 `runtime`；开发测试时手动切换为 `dev`。
3. 手动登记由用户选择账本。
4. 账本金额只来自 `api_usage_logs.cost_micro_cny`（排除 `voided_at` 非空的行）与未过期的 `budget_reservations.reserved_micro_cny`。

### 1.1 什么算 API 费用

| 项目 | 是否计入账本 | 说明 |
|---|---|---|
| App 调用模型 API | 是 | 自动记录 |
| OpenCode / 编辑器等工具**按量计费**的 API 调用 | 是（开发账本，手动登记） | App 读不到其账单，只能手动录入 |
| ChatGPT Plus / Pro 等**消费订阅** | **否** | 订阅不是 API 额度，不能当作 API 免费额度；不要录入 API 账本 |
| OpenCode 等工具的**订阅制**费用 | **否** | 不是按 token 的 API 费用；如需记录，记在备注里，不进入预算计算（V2 可增加“订阅费用”分类） |
| DeepSeek 赠送余额 | 是（按官方单价） | 赠送余额只影响扣款顺序，不是免费；账本按官方单价记录 |
| 供应商赠送的免费 token 额度 | 视同正常调用计价 | 是否计费以实际账单为准；账本保持保守，不按 0 计 |

### 1.2 开发账本初始分配建议

| 用途 | 金额 | 说明 |
|---|---:|---|
| DeepSeek Flash（`deepseek-flash`） | 80 元 | 名称与价格已核实 |
| DeepSeek V4 Pro（`deepseek-v4-pro`） | 25 元 | 名称与价格已核实 |
| GPT 类模型（“GPT-6 Luna”“GPT-6.1 Sol”等） | 75 元 | **模型名称与价格未核实**，按旧文档保留额度，实际使用前先确认 |
| 预留 | 20 元 | 临时支出 |
| 合计 | 200 元 | |

> 开发账本的使用必须手动记录。**不得**因为“反正是开发预算”就无上限调用真实 API。

---

## 2. 价格管理

### 2.1 价格来源

| 来源 | `source_type` | 要求 |
|---|---|---|
| 服务商官方定价页 | `official_page` | 必须填写 `source_note`：URL + 抓取日期 |
| 用户手工录入 | `manual` | 必须填写备注（例如“按账单截图”） |
| 导入的价格文件 | `imported` | 文件本身要留档，备注文件名与日期 |

**任何价格在录入后必须由用户确认一次**，界面显示“价格来源”和“生效时间”。没有确认的价格不参与自动路由。

### 2.2 版本化

- 改价 = 插入新行，`effective_from` 设为改价时刻。
- 禁止 UPDATE 已有价格行。
- 取价按 `effective_from <= now` 取最新一条。
- 历史流水保留当时的金额，不随价格变化改写。

### 2.3 峰谷时段

DeepSeek 官方价格分高峰与空闲：

| 项目 | 规则 |
|---|---|
| 时区 | 北京时间（UTC+8，无夏令时） |
| 高峰 | 周一至周五（不含中国法定节假日）9:00–12:00、14:00–18:00 |
| 空闲 | 其余时间（含周末） |
| 关系 | 空闲价 = 高峰价的一半（官方页面原文） |

存储方式：

1. `providers.peak_schedule_json` 保存时段规则，例如：

```json
{
  "timezone": "Asia/Shanghai",
  "peak": [
    { "days": [1, 2, 3, 4, 5], "windows": [["09:00", "12:00"], ["14:00", "18:00"]] }
  ]
}
```

2. `model_prices.time_band` 保存 `peak` / `off_peak` 两套价格；没有峰谷规则的服务商用 `all_day`。
3. 运行时由 `services/system` 的 `resolveTimeBand(now, schedule)` 计算当前时段。
4. **节假日未内置日历**：V1 把法定节假日按高峰处理（保守高估）。需要精确时由用户手动调整价格或时段规则，**待验证**。

### 2.4 已核实的 DeepSeek 价格（示例，录入前请复核）

来源页面：`https://api-docs.deepseek.com/zh-cn/quick_start/pricing`，抓取日期 2026-11-09。单位：人民币 / 100 万 token。

| 模型 ID | 时段 | 输入（缓存未命中） | 输入（缓存命中） | 输出 |
|---|---|---:|---:|---:|
| `deepseek-flash` | 空闲 | 1.00 | 0.02 | 4.00 |
| `deepseek-flash` | 高峰 | 2.00 | 0.04 | 8.00 |
| `deepseek-v4-pro` | 空闲 | 4.50 | 0.15 | 13.50 |
| `deepseek-v4-pro` | 高峰 | 9.00 | 0.30 | 27.00 |

注意事项：

- 这是**官方直连价格**，不是 OpenCode Go 目录的价格（后者为美元且属于另一条通道，仅作参考）。
- 官方页面说明价格可能调整，录入时必须以当时页面为准。
- 页面同时说明：思考模式默认开启，`max_tokens` 在思考模式下默认 64K；因此 App **必须显式发送 `max_tokens`**，否则一次请求可能产生远高于预期的费用。

### 2.5 未核实的价格

- OpenAI 直连价格：**待验证**。在用户核实前，不预置任何 OpenAI 价格，模型保持 `enabled = 0`。
- “GPT-6 Luna”“GPT-6.1 Sol”：名称未在官方文档核实，不得作为内置模型写入代码。

---

## 3. Token 统计

### 3.1 用量来源（按优先级）

| 优先级 | 来源 | 判断条件 | 记录 |
|---|---|---|---|
| 1 | 服务商 usage | 响应或流末尾返回了 usage | `usage_source = provider` |
| 2 | 本地估算 | 请求成功但无 usage | `usage_source = estimated` |
| 3 | 保守预留 | 请求失败或中止且无 usage，且 `chargePolicy = reserved` | `usage_source = reserved` |
| 4 | 明确不计费 | 服务商拒绝（400/401/402/403/404/422/429） | `usage_source = none`，金额 0 |
| — | 手动登记 | 用户输入 | `usage_source = manual` |

### 3.2 字段口径

| 字段 | 口径 |
|---|---|
| `input_tokens` | 输入 token 总数，包含缓存命中部分。对应 DeepSeek 的 `prompt_tokens` |
| `cached_input_tokens` | 命中缓存的输入 token。对应 `prompt_cache_hit_tokens` 或 `prompt_tokens_details.cached_tokens` |
| `output_tokens` | 输出 token。对应 `completion_tokens`。**思考 token 是否包含在内待验证**（见第 13 节） |
| `original_currency` / `original_amount_micro` | 原币种金额（micro 单位） |
| `fx_usd_cny` | 结算时的人民币汇率快照 |
| `cost_micro_cny` | 人民币金额，预算只用这一列 |
| `reserved_micro_cny` | 预留金额，仅用于对账 |

### 3.3 估算函数

见 04 第 9.1 节。当前系数来自 DeepSeek 官方文档：中文约 0.6 token/字，英文约 0.3 token/字符。**该系数需要在 P4 校准**。

---

## 4. 费用计算

### 4.1 公式

```
missTokens = max(0, inputTokens - cachedTokens)
rawMicro   = round(missTokens × inputPrice + cachedTokens × cacheHitPrice + outputTokens × outputPrice)
```

因为单价是“每 100 万 token 的金额”，而金额单位是 micro（百万分之一），所以 `token 数 × 单价` 恰好等于 micro 金额。

```
若 price.currency == 'USD':
  original_amount_micro = rawMicro
  cost_micro_cny        = round(rawMicro × fxUsdCny)
否则:
  original_amount_micro = rawMicro
  cost_micro_cny        = rawMicro
```

- 只在最终结果四舍五入一次（`Math.round`）。
- `cacheHitPrice` 为 null 时，仓储层在生成 `PriceSnapshot` 时回退为 `inputPrice`（偏保守）。
- 不允许按 0 计费放行。

### 4.2 示例

`deepseek-flash` 空闲时段，输入 1200 token（其中缓存命中 800），输出 300：

```
missTokens = 400
rawMicro = 400×1.00 + 800×0.02 + 300×4.00
         = 400 + 16 + 1200
         = 1616 micro-CNY = 0.001616 元
```

结果与 `verify_v1_schema.mjs` 中的计算一致。

### 4.3 展示

| 场景 | 格式 |
|---|---|
| 单条流水 | `¥0.0016`（4 位小数）；小于 0.0001 显示 `<¥0.0001` |
| 预算 | `¥12.34 / ¥100.00`（2 位小数） |
| 估算 | `约 ¥0.0016（估算）` |
| 手动登记 | `¥50.00（手动）` |

---

## 5. 预算周期

### 5.1 周期定义

| 账本 | 周期键 | 开始 | 结束 |
|---|---|---|---|
| dev | `once` | 首次启动（迁移时写入，`period_start_at = 0` 表示不限制起始） | 无 |
| runtime | `YYYY-MM` | 北京时间当月 1 日 00:00 | 下月 1 日 00:00 |

### 5.2 周期创建

- 迁移时写入开发账本行：`total_micro_cny = 200_000_000`。
- 每次启动与每次门禁前调用 `ensureRuntimePeriod(nowMs)`：
  - 计算北京时间当前月份的 `period_key`。
  - 若不存在，插入一行，金额取 `app_settings['budget.runtime.monthly_micro_cny']`。
  - 使用 `INSERT OR IGNORE`，并发安全。
- 修改月度额度：只影响新周期；当前周期需在设置页单独调整（显示“仅本周期”）。

### 5.3 时区

所有周期与“今日”统计均按北京时间（UTC+8，无夏令时）计算。实现时用固定偏移，不引入时区库。

---

## 6. 请求前门禁（authorize）

### 6.1 决策顺序

```
1. 模型与服务商检查
   - 模型 enabled、服务商 enabled、Key 存在
   - 任一不满足 → denied（MODEL_DISABLED / PROVIDER_DISABLED / KEY_MISSING）
2. 取价
   - resolveTimeBand(now) → band
   - 取当前时段价格快照 PriceSnapshot；无价 → denied（PRICE_NOT_FOUND）
   - 取所有时段最高费率 ReservationRates；无价 → denied（PRICE_NOT_FOUND）
3. 周期
   - ensureRuntimePeriod(now)（runtime 账本）
4. 估算与输出上限
   - inputEstimate = ceil(estimateTokens(messages) × 1.2)
   - maxOut = min(requestedMaxOutputTokens, model.max_output_tokens,
                model.context_window_tokens − inputEstimate − 512)
   - maxOut < 256 → denied（CONTEXT_TOO_LONG）
5. 预留金额
   - reserved = round(inputEstimate × rates.inputPrice
                    + maxOut × rates.outputPrice)（USD 再乘汇率）
6. 读取预算（同一独占事务内）
   - spent、reserved、estimated、total
   - usedRatio = (spent + reserved) / total
7. 100% 硬停
   - usedRatio >= 1.0 → denied（BUDGET_EXHAUSTED，附账本、已用、超出金额）
   - 100% 不可临时解除；只能由用户显式调整本月额度
8. 本次是否放得下
   - 若 spent + reserved + reservedThis > total：
       按剩余额度反算 maxOut：maxOut = floor((remain − 输入预留) / outputPrice)
       （remain 与 outputPrice 必须换算到同一币种；USD 价格先按当前汇率折算）
       若 maxOut < 256 → denied（BUDGET_INSUFFICIENT，附差额）
       否则使用缩小后的 maxOut 与新的 reserved
9. 阈值判定
   - usedRatio >= 0.9 → confirm_required（每次请求都要确认）
   - usedRatio >= 0.8：
       - 手动模式 → confirm_required（携带本次预估最大值）
       - 自动模式 + role ∈ {reasoning, review} → denied（ROUTE_RESTRICTED），除非有有效解除
       - 其它自动模式 → 放行
   - usedRatio >= 0.5 → 放行，界面显示黄色提示条
10. 写入预留（reservation），返回 allowed（含 reservationId、maxOutputTokens、reserved、BudgetSnapshot）
```

**说明**：

- 第 8 步的“缩小输出上限”只在预算尾段发生；缩小后会在界面提示“为控制预算，本次输出上限调整为 N token”。
- 第 9 步的确认是**每次请求独立**的：确认只对本次有效，不写入设置。
- 路由层已经按 80% 规则过滤候选（04 第 7.4 节），门禁层的检查是第二道防线。

### 6.2 临时解除（override）

| 项目 | 规定 |
|---|---|
| 作用范围 | 仅解除 80% 的路由限制，以及 80%–90% 之间手动模式的确认 |
| 不解除 | 90% 的逐次确认；100% 的硬停 |
| 时长 | 1 小时 / 本周期结束（二选一） |
| 记录 | `budget_overrides` 一行；界面显示“已临时解除 80% 限制，至 HH:mm” |
| 审计 | 解除时在成本中心记录一条界面可见的提示（不写流水，避免污染账本） |

**100% 不可解除的理由**：预算上限是用户给自己定的硬约束。需要更多额度时，用户应显式调整本月额度，而不是临时绕过。

### 6.3 提示与拦截文案

| 场景 | 文案要求 |
|---|---|
| 50% | “本月运行账本已使用 52%，剩余 ¥48.00” |
| 80% | “已使用 81%，自动模式将跳过推理与审查模型；可在成本中心临时解除” |
| 90% 确认 | “已使用 92%，本次请求预估最多 ¥1.23。继续发送？”（按钮：取消 / 发送） |
| 100% | “运行账本已用尽（¥100.00 / ¥100.00），本次请求被拒绝。本次最多需要 ¥1.23，超出 ¥1.23。” |
| 余额不足 | “运行账本剩余 ¥0.40，本次请求至少需要 ¥1.23，差额 ¥0.83。” |

**禁止**：静默放行；只显示“预算不足”而不说明账本与差额。

---

## 7. 预留（reservation）

| 项目 | 规定 |
|---|---|
| 金额 | 按**最高时段费率**计算，且假设缓存命中为 0（保守） |
| 输入 | `ceil(估算输入 × 1.2)` |
| 输出 | 第 6.1 步确定的 `maxOut` |
| 过期 | `created_at + max(firstTokenTimeout, idleTimeout) + 60 秒` |
| 重试 | **V1 不自动重试**。用户手动重试视为新请求，必须新预留、新门禁、新流水；不得复用旧预留 |
| 唯一性 | 每次放行生成一个 UUID |
| 并发 | JS 互斥锁 + `withExclusiveTransactionAsync`；回调内只使用 `txn` |
| 外键 | 独占事务运行在新连接上，`PRAGMA foreign_keys` 不生效；插入前必须显式校验 `period_id`、`provider_id`、`model_id`、`conversation_id` 是否存在 |

**为什么用最高费率**：请求可能跨越峰谷边界（例如 11:59 发出、12:01 返回），用最高费率保证不超支。结算时按请求开始时刻的时段价格计算，差额在结算时释放。

---

## 8. 结算（settle）

### 8.1 流程

```
1. 开启独占事务
2. 读取 reservation（按 id）
   - 不存在：说明已被启动恢复处理或重复结算。记录一条脱敏错误，结束（不重复计费）
3. 计算金额（使用 reservation 中的价格快照与汇率快照）
   - provider / estimated：按 4.1 公式
   - reserved：cost = reserved_micro_cny
   - none：cost = 0
4. 写入 api_usage_logs
   - id 采用 `u_<reservationId>`，与预留一一对应，天然幂等
   - 字段来自 reservation 与本次结果
   - **一次用户请求只写一条流水**；V1 不自动重试，`attempt_no` 恒为 1
5. 删除 reservation
6. 提交
```

### 8.2 结算矩阵

| 请求结果 | 有 usage | chargePolicy | usage_source | 费用 |
|---|---|---|---|---|
| 成功 | 是 | — | provider | 按 usage 计算 |
| 成功 | 否 | — | estimated | 按估算计算 |
| 中止 | 是 | — | provider | 按 usage 计算 |
| 中止 | 否 | reserved | reserved | 等于预留额 |
| 失败 | 是 | — | provider | 按 usage 计算 |
| 失败 | 否 | none | none | 0 |
| 失败 | 否 | reserved | reserved | 等于预留额 |
| 启动恢复（中断） | 否 | reserved | reserved | 等于预留额 |

**失败与拒绝的区别**：只有 400、401、402、403、404、422、429 是“服务商明确拒绝”，`chargePolicy = none`。网络错误、5xx、超时、解析错误、断流一律 `reserved`（保守）。

### 8.3 结算幂等

- 流水 id = `u_<reservationId>`，主键冲突时不再插入。
- 预留删除与流水插入在同一事务。
- 重复调用 `settle` 不会重复计费。

---

## 9. 启动恢复

| 步骤 | 动作 |
|---|---|
| 1 | 查找 `expires_at < now` 的预留 |
| 2 | 每条生成流水：`request_status = interrupted`，`usage_source = reserved`，`cost = reserved_micro_cny`，`note = '进程中断，按预留额保守计入'`，id = `u_<reservationId>` |
| 3 | 删除该预留 |
| 4 | 以上在同一独占事务内完成 |
| 5 | 保证幂等：若流水 id 已存在，跳过插入但删除预留 |

**为什么按预留额**：进程中断时无法知道服务商是否计费、计费多少。宁可高估，也不让预算被悄悄突破。

---

## 10. 并发控制

| 层 | 机制 |
|---|---|
| 进程内 | `utils/asyncLock.ts`：所有 `authorize` 与 `settle` 排队执行 |
| 数据库 | `withExclusiveTransactionAsync`：事务期间其它写入会失败，必须配合写队列 |
| 写队列 | `services/database/writeQueue.ts`：普通写入（消息、设置）与门禁事务串行 |
| 测试 | 预算只够 3 次时，并发发起 10 个 `authorize`，必须恰好 3 个 `allowed`，7 个 `denied` |

**已知风险**：exclusive 事务使用新连接，可能导致 `database is locked`。P4 必须在真机上验证，并确保所有写入都经过写队列；若仍出现，重试一次（仅数据库操作，不涉及网络）。

---

## 11. 手动登记与作废

### 11.1 手动登记

| 字段 | 规则 |
|---|---|
| 账本 | 用户选择 dev / runtime |
| 金额 | 人民币或美元；美元必须填汇率 |
| 标签 | 必填，例如“OpenCode（DeepSeek）” |
| 备注 | 可空 |
| 时间 | 默认当前时间，可改为过去时间（不能晚于当前时间） |
| 记录 | `entry_source = manual`、`usage_source = manual`、`request_status = success`、`attempt_no = 1` |

### 11.2 作废

- 只能作废手动登记（数据库 CHECK 已强制）。
- 作废写入 `voided_at`，不删除记录。
- 作废后不计入预算与统计，流水页显示删除线 + “已作废”。
- 不支持编辑；需要修改时先作废再重新登记。

### 11.3 与自动记录的区别

| 项目 | 自动 | 手动 |
|---|---|---|
| 来源标签 | 实测 / 估算 / 保守 | 手动 |
| 可作废 | 否 | 是 |
| 参与预算 | 是 | 是（未作废时） |
| 明细 | 有 token、模型、延迟 | 只有金额与备注 |

界面必须分开显示两个数字：“App 自动记录”和“手动登记”，不允许合并成一个无法解释的总额。

---

## 12. 统计口径

| 指标 | 口径 |
|---|---|
| 本期已花 | 当前账本周期内、未作废流水的 `cost_micro_cny` 之和 |
| 今日消费 | 北京时间今日 00:00 起、未作废流水之和 |
| 其中估算 | `usage_source IN ('estimated','reserved')` 的金额，单独一行 |
| 手动登记 | `entry_source = 'manual'` 且未作废的金额 |
| 在途预留 | 未过期预留之和，界面显示“处理中” |
| 单模型消费 | 按 `model_id` 聚合；模型删除后按 `model_name` 快照聚合 |
| 趋势 | 近 30 天按北京日聚合，缺失日补 0 |
| 调用次数 | 流水行数（手动登记也计 1 次，界面需标注） |
| 平均单次成本 | 本期金额 / 本期自动调用次数，手动登记不计入分母 |

**备份恢复时的账本合并**：恢复只对 `api_usage_logs` 与 `budget_periods` 做 `INSERT OR IGNORE`，不删除现有行。这样旧备份不会让已花金额变少。恢复后重新计算统计即可。

**与供应商账单对账**：V1 不自动对账。用户可每月在成本中心手动记录“账单核对备注”（V2 增加字段）；差异不影响预算判断。

---

## 13. 已知偏差（有意接受）

| 偏差 | 影响 | 方向 |
|---|---|---|
| 字符估算 token，中文误差约 ±20% | 预留与估算金额有偏差 | 预留额外加 20% 余量 |
| 预留按最高时段费率、缓存命中为 0 | 在途金额偏高 | 偏高（安全） |
| 中止/失败无 usage 时按预留额计 | 可能高估 | 偏高（安全） |
| 法定节假日按高峰计价 | 可能高估 | 偏高（安全） |
| 思考 token 是否计入 `completion_tokens` 未核实 | 输出费用可能低估或高估 | **待验证** |
| 汇率手动维护 | 美元金额有偏差 | 由用户负责 |
| 不自动读取供应商账单 | 可能与实际账单有差异 | 用户每月手动核对 |
| 网络异常无法区分请求是否已发出 | 自动重试可能重复计费 | V1 **不自动重试**；按预留额保守计入，可能高估，不会低估 |
| 用户手动重试时首次请求可能已计费 | 两次请求各记一条流水 | 两条流水都保留，账本只多不少 |

**原则**：所有偏差优先选择“高估”而不是“低估”，保证预算不被悄悄突破。

---

## 14. 验收标准（P4）

| 编号 | 验收项 | 方法 |
|---|---|---|
| C1 | 每次真实请求都有流水 | 发起 5 次请求（Mock 与 1 次真实小额），流水 5 行，金额非空 |
| C2 | 并发 10 个请求不越预算 | 预算只够 3 次时并发 10 个 `authorize`，恰好 3 个通过 |
| C3 | 无 usage 时标记估算 | 使用 Mock 返回无 usage，`usage_source = estimated`，界面显示“估算” |
| C4 | 100% 拦截 | 构造已用 100% 的周期，请求被拒绝，提示账本与差额 |
| C5 | 90% 确认 | 构造 92%，首次返回 `confirm_required`，确认后放行 |
| C6 | 80% 路由限制 | 自动模式下推理模型被排除；临时解除后可选中 |
| C7 | 中止结算 | 流式输出中途停止，流水为 `aborted`，金额不为 0（无 usage 时） |
| C8 | 崩溃恢复 | 强制结束 App 后重启，过期预留转为 `interrupted` 流水 |
| C9 | 手动登记与作废 | 登记 1 元，预算减少；作废后预算恢复，记录保留 |
| C10 | 周期切换 | 修改设备时间到下月，`ensureRuntimePeriod` 创建新周期，额度为 100 元 |
| C11 | 网络错误不自动重试 | Mock 网络异常，只写 1 条 failed/reserved 流水；不出现第二次请求 |

---

## 15. 函数与文件清单

| 文件 | 内容 | 纯函数 |
|---|---|---|
| `features/budget/cost.ts` | 4.1 公式、micro 换算、展示格式 | 是 |
| `features/budget/levels.ts` | 50/80/90/100 阈值与 `BudgetLevel` | 是 |
| `features/budget/periods.ts` | 北京时间周期键、起止时间、`ensureRuntimePeriod` 的纯计算部分 | 部分是 |
| `features/budget/gate.ts` | `authorize` | 否 |
| `features/budget/settle.ts` | `settle` | 否 |
| `features/budget/recovery.ts` | 过期预留结算 | 否 |
| `features/budget/statusQueries.ts` | 8.1 求和、今日、按模型、趋势 | 否 |
| `features/budget/manualLedger.ts` | 手动登记与作废 | 否 |
| `features/models/priceService.ts` | 取价、峰谷判定、最高费率 | 部分是 |
| `services/system/clock.ts` | 可注入时间源 | 否 |
| `features/budget/__tests__` 或 `tests/unit/budget-*.test.ts` | 公式、阈值、周期边界 | — |

---


<!-- ===== FILE: docs/spec/07-UI页面与交互规范.md ===== -->

# 07 UI 页面与交互规范

> 状态：规格草案 v1.0.1（2026-11-09 第二轮修订）。路由与文件对应关系见 02 第 2 节。视觉目标：Apple 原生风格，信息密度低，层级清楚，不做“AI 科技感”。
> 适用设备：iPhone 14 Pro（393 × 852 pt）。最低支持 iOS 17（**待确认**，见 12）。

---

## 1. 设计原则

1. **系统优先**：能用系统组件（Tab、Stack、Sheet、Alert、List）就不自绘。导航栏、返回手势、滚动回弹保持原生。
2. **语义色**：界面只使用 `theme.ts` 的语义 token，不写死颜色。深浅色共用一套 token。
3. **信息分层**：主要操作不超过 1 个主按钮；金额、估算、手动登记必须可区分。
4. **可解释**：预算拦截、路由选择、估算金额都能点开看到原因。
5. **可恢复**：删除有二次确认；备份与恢复有明确结果；错误有下一步动作。
6. **低动效**：只使用系统转场、轻触反馈与流式光标；不做循环动画。

---

## 2. 主题与基础样式

### 2.1 颜色 Token（`src/constants/theme.ts`）

| Token | Light | Dark | 用途 |
|---|---|---|---|
| bg | `#FFFFFF` | `#000000` | 页面背景 |
| bgGrouped | `#F2F2F7` | `#000000` | 分组列表背景 |
| bgElevated | `#FFFFFF` | `#1C1C1E` | 卡片、输入框 |
| bgSecondary | `#F2F2F7` | `#1C1C1E` | 次级填充 |
| text | `#000000` | `#FFFFFF` | 主文本 |
| textSecondary | `#3C3C43`（60%） | `#EBEBF5`（60%） | 次要文本 |
| textTertiary | `#3C3C43`（30%） | `#EBEBF5`（30%） | 占位、时间 |
| separator | `#C6C6C8` | `#38383A` | 分割线 |
| accent | `#0A84FF` | `#0A84FF` | 主操作、链接 |
| userBubble | `#0A84FF` | `#0A84FF` | 用户气泡 |
| userBubbleText | `#FFFFFF` | `#FFFFFF` | 用户气泡文字 |
| aiBubble | `#F2F2F7` | `#1C1C1E` | 助手气泡 |
| aiBubbleText | `#000000` | `#FFFFFF` | 助手气泡文字 |
| danger | `#FF3B30` | `#FF453A` | 删除、错误 |
| warning | `#FF9500` | `#FF9F0A` | 50% / 80% 提示 |
| success | `#34C759` | `#30D158` | 成功、连通 |
| estimate | `#8E8E93` | `#8E8E93` | “估算 / 手动”标签 |

### 2.2 字号与行高

| Token | 字号 / 行高 | 用途 |
|---|---|---|
| largeTitle | 34 / 41 | 首页、成本中心大标题 |
| title1 | 28 / 34 | 页面标题 |
| title2 | 22 / 28 | 分区标题 |
| body | 17 / 22 | 正文、列表主文本 |
| subheadline | 15 / 20 | 次要信息 |
| footnote | 13 / 18 | 时间、标签、说明 |
| caption | 11 / 13 | 角标 |

支持 Dynamic Type：正文使用系统缩放；按钮、标签设置 `maxFontSizeMultiplier = 1.4`，避免布局破裂。金额等宽显示使用 `fontVariant: ['tabular-nums']`。

### 2.3 间距与圆角

- 间距只使用 4 的倍数：4 / 8 / 12 / 16 / 20 / 24 / 32。
- 页面水平边距 16；分组列表使用 inset 卡片，圆角 16。
- 圆角三档：10（小控件）、16（卡片/输入框）、22（大卡片/Sheet）。
- 触控目标不小于 44 × 44 pt。

---

## 3. 导航结构

```mermaid
flowchart LR
  Tabs["Tab：首页 / 记忆 / 成本 / 设置"]
  Chat["聊天 /chat/:id"]
  Models["模型与服务商 /models"]
  Provider["服务商编辑 /models/provider/:id"]
  Model["模型编辑 /models/model/:id"]
  Ledger["流水 /ledger"]
  Backup["备份与恢复 /backup"]
  Recovery["恢复页 /recovery"]
  Tabs --> Chat
  Tabs --> Models
  Models --> Provider
  Models --> Model
  Tabs --> Ledger
  Tabs --> Backup
  Tabs -. 启动失败 .-> Recovery
```

| Tab | 标题 | 图标（SF Symbols，待验证） |
|---|---|---|
| 首页 | 对话 | `bubble.left.and.bubble.right` |
| 记忆 | 记忆 | `brain` |
| 成本 | 成本 | `yensign.circle`（或 `chart.pie`） |
| 设置 | 设置 | `gearshape` |

- 聊天页、模型页、流水页、备份页从右侧推入，支持边缘返回。
- 确认弹窗优先使用底部 Sheet（`presentation: 'pageSheet'` 或自定义卡片）；破坏性操作使用系统 `Alert`。
- 不使用嵌套 Tab；不把模型管理放进设置深处（设置页提供入口即可）。

---

## 4. 共享组件

| 组件 | 视觉 | 行为 |
|---|---|---|
| Screen | 背景、安全区、可选大标题 | 统一水平边距 |
| Card | `bgElevated`，圆角 16，内边距 16 | 可点击时整卡高亮 |
| GroupedSection | 分组标题 + 卡片列表 | 分隔线左缩进 16 |
| Row | 左标题、右值/开关/箭头 | 最小高度 44 |
| Banner | 左侧图标 + 文案 + 可选按钮 | 四种：info / warning / danger / success |
| EmptyState | SF Symbol + 标题 + 说明 + 主按钮 | 居中 |
| SegmentedControl | 系统风格 | 两个或三个选项 |
| Sheet | 圆角 22，顶部把手 | 支持下滑关闭 |
| BudgetStrip | 两条账本进度 | 点击进入成本中心 |
| EstimateTag | 灰底小标签 | “估算” / “手动” |
| ConfirmBudgetSheet | 金额、账本、差额、取消/发送 | 90% 确认与不足提示共用 |
| ProgressBar | 4 pt 高，圆角 | 颜色随阈值变化 |

---

## 5. 页面规范

### 5.1 首页 `/`

**布局（从上到下）**

1. 大标题“对话”，右上角“新建”按钮（`square.and.pencil`）。
2. 预算条 `BudgetStrip`：运行账本与开发账本各一行，显示已用/额度与进度；点击进入成本中心。
3. 搜索框（可选，P6）：按标题与消息内容过滤。
4. 会话列表（`FlatList`，inset 分组卡片）：
   - 标题（最多 1 行，超出截断）
   - 最后一条消息摘要（1 行）
   - 模型显示名 + 账本标签（`DEV` 才显示）
   - 相对时间（今天显示 HH:mm，昨天显示“昨天”，更早显示 M月d日）
5. 底部安全区。

**数据**：`conversations` 按 `is_archived = 0, updated_at DESC` 分页，每页 50。

**操作**

| 操作 | 方式 | 结果 |
|---|---|---|
| 新建对话 | 右上角按钮 | 创建会话并跳转 `/chat/:id`，不立即请求模型 |
| 打开会话 | 点击行 | 进入聊天页 |
| 归档 | 左滑“归档” | `is_archived = 1`，列表移除 |
| 删除 | 左滑“删除” | 系统 Alert 二次确认后级联删除消息 |
| 查看归档 | 列表底部“已归档”入口（P6） | 进入归档列表 |

**状态**

| 状态 | 表现 |
|---|---|
| 首次加载 | 骨架屏 3 行 |
| 空 | `EmptyState`：“还没有对话”，按钮“开始第一段对话” |
| 加载失败 | Banner：“无法读取本地数据库”，按钮“重试”；不显示假数据 |

### 5.2 聊天页 `/chat/:id`

**顶部**

- 返回按钮、会话标题（可点击重命名）、模型 Chip。
- 账本徽标：`DEV` 时显示橙色小标签，提示“此会话计入开发账本”。
- 右上角菜单：重命名、清空消息、会话设置（记忆开关、账本切换）、删除会话。

**消息区**

- 普通 `FlatList`（非 inverted），初始滚动到底部；键盘弹出时保持到底部。
- 用户气泡：右对齐，`userBubble`，最大宽度 78%，圆角 22（右下角 6）。
- 助手气泡：左对齐，`aiBubble`，最大宽度 92%，Markdown 渲染。
- 流式光标：助手气泡末尾竖线，1 秒闪烁（Reduce Motion 时静止）。
- 时间：只在每组消息首条显示，`footnote`，`textTertiary`。
- 助手回复底部：模型显示名、耗时、费用（有流水时）、“估算”标签。点击费用打开流水详情 Sheet。
- 被截断提示：顶部小字“已省略较早的 N 条消息”。

**输入区**

- 多行输入框（1–6 行），圆角 22，`bgSecondary`。
- 左侧“+”菜单（P3 只放“插入记忆”占位，不实现）。
- 右侧发送按钮（`arrow.up.circle.fill`），无文字时禁用。
- 发送中：按钮变为停止（`stop.circle.fill`），点击立即停止。
- 字符上限 8000，超出时显示计数并禁止发送。

**交互流程**

| 操作 | 行为 |
|---|---|
| 发送 | 立即插入用户消息 → 若没有可用模型/Key/价格，显示错误 Banner 并提供入口；否则流式输出 |
| 停止 | 200 ms 内断开，消息标记 stopped，保留内容 |
| 重新生成 | 对指定助手消息：二次确认（“会重新计费”）→ 删除该消息 → 重新请求 |
| 复制 | 长按气泡 → 复制（`expo-clipboard`），轻触反馈 |
| 删除单条 | 长按 → 删除，二次确认 |
| 模型切换 | 点击模型 Chip → 底部 Sheet 选择已启用模型；切换只影响后续消息 |
| 自动模式 | 顶部显示“自动 · fast”或“自动 · pro”；结果中的升级建议显示为可点击提示条 |
| 预算确认 | 90% 或 80% 手动模式：弹出 `ConfirmBudgetSheet`，显示账本、已用、本次预估最大值；确认后继续 |
| 预算拒绝 | Banner：账本、已用、本次需要、差额；按钮“去成本中心” |
| 错误 | Banner + 错误码 + 重试按钮；401 显示“去更新 Key” |
| 离开页面 | 流式请求**继续**，首页对应会话显示“生成中”小圆点；再次进入可看到最新内容（P6 可选） |

**敏感信息提示**：发送前检查文本是否包含疑似 Key（`sk-…`、`Bearer …`、长十六进制串）。命中时弹窗：“内容可能包含密钥，仍要发送吗？”默认取消。

### 5.3 模型与服务商 `/models`

**布局**

1. 大标题“模型”。
2. 分组“服务商”：
   - 行：名称、Base URL 主机、状态圆点（unknown / ok / failed）、模型数量。
   - 点击进入 `/models/provider/:id`。
   - 底部“添加服务商”。
3. 分组“模型”（按服务商分组）：
   - 显示名 + 角色标签 + 开关
   - `api_model_id`（等宽小字，灰色）
   - 价格摘要：`输入 ¥1.00 / 输出 ¥4.00 / 1M（空闲）`；无价格显示红色“未设置价格”
   - 未启用时整行 60% 透明度
4. 分组“路由”：
   - 默认模型（同时是自动模式价格上限）
   - 自动/手动模式切换
   - 升级建议开关

**操作**

| 操作 | 说明 |
|---|---|
| 添加服务商 | 选择预设：DeepSeek / OpenAI / 自定义；预填 Base URL 与能力，模型 ID 不预填 |
| 获取模型列表 | 调用 `/models`；展示结果，勾选导入；失败时提示手动录入 |
| 测试连接 | 显示耗时或错误码；结果写入 `health_*` |
| 启用模型 | 必须已有价格；否则弹窗引导去设置价格 |
| 设置角色 | fast / pro / reasoning / review / 无 |
| 设为默认 | 写入 `route.default_model_id`；提示“自动模式不会选择比它更贵的模型” |
| 删除 | 二次确认；提示流水会保留名称快照 |

### 5.4 服务商编辑 `/models/provider/:id`

| 区块 | 字段 | 规则 |
|---|---|---|
| 基本信息 | 名称、Base URL | 名称唯一；URL 必须 https（开发期局域网 http 例外） |
| 认证 | API Key | 安全输入框；已保存时显示“已保存（末四位 ****）”与“替换 / 删除”；不显示完整 Key |
| 能力 | 流式、流式用量、模型列表 | 开关；DeepSeek 预设默认开启流式用量 |
| 高级 | 额外请求头 | 键值对；禁止 Authorization / Content-Type / Accept |
| 价格规则 | 峰谷时段 | DeepSeek 预设只读展示；自定义可清空 |
| 健康 | 最近测试 | 时间、耗时、错误码、测试按钮 |
| 危险区 | 删除服务商 | 二次确认，提示模型、价格、Key 一并删除（流水保留） |

**保存校验**：Base URL 可解析、无末尾斜杠、协议合法；Key 非空且长度 ≥ 8（不校验具体格式，因为各厂商不同）。

### 5.5 模型编辑 `/models/model/:id`

| 区块 | 内容 |
|---|---|
| 基本信息 | 显示名、API Model ID、服务商（只读）、启用开关 |
| 参数 | 上下文窗口、最大输出、`max_tokens` 字段名、思考模式、temperature 支持、首包/空闲超时 |
| 来源 | `ID 来源`（手动/探测）、`参数来源`（手动/探测/预设）；只读展示 |
| 价格 | 价格列表（时段、输入、缓存命中、输出、生效时间、来源）；“新增价格”打开表单 |
| 角色 | fast / pro / reasoning / review / 无 |
| 危险区 | 删除模型（二次确认） |

**参数录入辅助**：上下文与最大输出旁显示“从 /models 探测”按钮；探测值写入后 `params_source = probed`。

### 5.6 记忆中心 `/memory`

**布局**

1. 大标题“记忆”。
2. 分段控件：全部 / 待确认 / 冲突 / 已自动保存（带数量角标）。
3. 搜索框：按内容检索（FTS 或 LIKE）。
4. 列表：
   - 记忆：内容（最多 2 行）、类型标签、重要性点（1–5）、来源、最近使用时间。
   - 候选：内容、规则编号、置信度、“保存 / 忽略”。
   - 冲突：新旧内容并排显示，按钮“替换 / 保留旧 / 都保留”。
5. 底部“记忆设置”入口。

**操作**

| 操作 | 说明 |
|---|---|
| 添加记忆 | 右上角“+”，选择类型、输入内容、重要性、槽位（仅 profile/preference） |
| 编辑 | 点击记忆 → Sheet 编辑内容与重要性；槽位不可随意改 |
| 删除 | Sheet 内删除，二次确认 |
| 确认候选 | 保存 → 入库，候选 `accepted`；忽略 → `rejected` |
| 撤销自动保存 | 自动保存的记忆行显示“撤销”，点击后删除记忆，候选 `undone` |
| 清空临时记忆 | 设置中提供，二次确认 |

**状态**：空态区分“还没有记忆”和“没有待确认候选”。

### 5.7 成本中心 `/budget`

**布局**

1. 大标题“成本”。
2. 分段控件：运行 / 开发。
3. 主卡片：
   - 已用金额 / 额度（大字）
   - 进度条（颜色：<50% 蓝，≥50% 黄，≥80% 橙，≥90% 红，≥100% 红）
   - “其中估算 ¥X.XX”“处理中 ¥X.XX”
   - 剩余金额
4. 统计行：今日 / 本期 / 手动登记（三列）。
5. 趋势：近 30 天柱状图（View 绘制），点击某天显示当天金额。
6. 分模型：横向占比条 + 金额 + 调用次数。
7. 操作：
   - “流水明细” → `/ledger`
   - “登记开发费用” → Sheet
   - “调整本月额度” → Sheet（仅运行账本）
   - “临时解除 80% 限制” → Sheet（1 小时 / 本周期）
8. 提示区：估算与手动登记的口径说明（可折叠）。

**状态**

| 状态 | 表现 |
|---|---|
| 无价格 | 顶部 Banner：“有 N 个模型未设置价格，自动路由不会选择它们” |
| 无流水 | 空态“还没有调用记录” |
| 数据加载失败 | Banner + 重试 |

### 5.8 流水明细 `/ledger`

- 按时间倒序，分页每次 50 条。
- 每行：时间、模型显示名、状态标签（成功/失败/中止/中断）、金额、来源标签（实测/估算/保守/手动）、API 模型 ID（小字）。
- 点击展开：输入/缓存/输出 token、延迟、服务商、会话标题（可跳转）、错误码。
- 手动登记行：显示“作废”按钮；作废后整行删除线。
- 不支持编辑或删除自动流水。

### 5.9 设置 `/settings`

| 分组 | 行 | 行为 |
|---|---|---|
| 模型与路由 | 模型与服务商、默认模型、路由模式、升级建议 | 进入子页或切换 |
| 外观 | 主题（跟随系统/浅色/深色） | 分段选择 |
| 对话 | 系统提示词、历史预算、默认最大输出、temperature | 子页编辑；temperature 说明“思考模式下不生效” |
| 记忆 | 记忆开关、自动保存、注入条数、注入 token 上限、临时记忆天数、清空过期记忆 | 开关/步进器 |
| 费用 | 汇率、运行账本月度额度、开发账本说明 | 数字输入 |
| 数据 | 备份与恢复、数据库位置（只读展示） | 进入 `/backup` |
| 安全 | 应用锁（默认关，P7 评估）、清空全部数据 | 二次确认；清空前强制备份 |
| 关于 | 版本、构建号、文档入口 | 只读 |

**清空全部数据**：输入“删除”确认；删除数据库、备份临时文件、所有 SecureStore Key；完成后回到首次启动状态。必须明确告知“API Key 也会被删除”。

### 5.10 备份与恢复 `/backup`

**导出**

- **默认加密**。加密输入口令（≥ 8 位）并确认；提示“忘记口令无法恢复”。
- 明文导出不是默认选项：必须主动选择，并勾选“我了解备份包含全部聊天与记忆，且不会被口令保护”；未勾选时“导出”按钮禁用。
- 导出中：进度条与取消按钮（取消仅停止导出，不删除已有临时文件）。
- 完成：系统分享表（`expo-sharing`）；若不可用，显示文件路径与“复制路径”。

**恢复**

- 选择文件 → 显示备份摘要（创建时间、版本、表计数、是否加密）→ 二次确认“当前数据将被替换”。
- 恢复前自动创建安全备份（`VACUUM INTO`），失败则中止。
- 恢复中：不可取消；显示步骤（校验 → 解密 → 导入 → 重建索引）。
- 完成：提示“API Key 不在备份中，需要重新录入”；列出缺少 Key 的服务商。
- 失败：显示原因（文件损坏 / 口令错误 / 版本过新），当前数据保持不变。

### 5.11 恢复页 `/recovery`

- 只在迁移失败或数据库无法打开时出现。
- 显示：当前 `user_version`、应用支持版本、错误码、备份目录提示。
- 操作：
  - “重试迁移”（仅当错误可重试）
  - “从备份恢复”（跳转 `/backup`，只允许选择备份文件）
  - “导出当前数据库”（`VACUUM INTO` 后分享，便于人工排查）
- 不提供“删除数据库重新开始”的一键按钮；如需重置，走设置中的清空流程。

---

## 6. 文案规范

| 场景 | 规范 | 示例 |
|---|---|---|
| 金额 | 人民币符号 + 2 位小数；单条流水 4 位 | `¥12.34`、`¥0.0016` |
| 估算 | 必须带“约”或“估算”标签 | `约 ¥0.0016（估算）` |
| 手动 | 必须标注 | `¥50.00（手动）` |
| 预算拦截 | 账本 + 已用 + 需要 + 差额 | 见 06 第 6.3 节 |
| 错误 | 用户能做什么 + 错误码（小字） | “API Key 无效，请更新。错误码：AUTH_FAILED” |
| 破坏性操作 | 说明后果，不使用“确定/取消”以外的模糊词 | “删除后无法恢复，消息将一并删除。” |
| 不使用 | “出错了”“未知错误”“请稍后再试”单独出现 | — |

---

## 7. 状态与反馈

| 状态 | 规范 |
|---|---|
| 加载 | 首屏骨架屏；列表分页显示底部 spinner；不要全屏遮罩 |
| 空 | 图标 + 一句说明 + 一个主操作 |
| 错误 | Banner 或整页错误态；必须给出重试或跳转 |
| 成功 | 轻量：轻触反馈 + 顶部短暂 toast（1.5 秒） |
| 进行中 | 按钮内 spinner；禁止重复点击 |
| 离线 | 顶部 Banner“网络不可用”，发送按钮仍可点击，失败后按错误处理 |

---

## 8. 动效与触感

| 场景 | 效果 |
|---|---|
| 发送 / 停止 | `expo-haptics` 的 `impactAsync(Light)` |
| 预算拦截 | `notificationAsync(Warning)` |
| 删除确认 | `notificationAsync(Success)` |
| 流式光标 | 1 秒闪烁；Reduce Motion 时静止 |
| 页面转场 | 系统默认 |
| 不使用 | 循环呼吸灯、粒子、渐变扫光 |

---

## 9. 可访问性

| 项目 | 要求 |
|---|---|
| Dynamic Type | 支持系统字号；按钮和标签限制最大 1.4 倍 |
| VoiceOver | 所有图标按钮有 `accessibilityLabel`；金额读作“十二元三角四分” |
| 对比度 | 正文对比度 ≥ 4.5:1；次要文本 ≥ 3:1 |
| 触控 | ≥ 44 × 44 pt |
| Reduce Motion | 关闭闪烁与位移动画 |
| 颜色 | 预算状态同时用文字/图标表达，不只靠颜色 |

---

## 10. 性能约定

1. 流式增量写入 ref 缓冲，`requestAnimationFrame` 每帧最多刷新一次；不逐字 `setState`。
2. 助手长消息按段落拆分为 memo 组件；Markdown 渲染结果缓存。
3. 列表使用 `keyExtractor`、`getItemLayout`（固定高度行）与 `removeClippedSubviews`。
4. 首页与流水页只加载当前页；不把全部历史放入 Zustand。
5. 金额与时间格式化使用纯函数，避免每次渲染创建 `Intl` 实例。
6. 目标：流式渲染 UI 帧率 ≥ 55 fps；首页首屏 < 100 ms（1000 条会话）；见 01 第 10 节。

---

## 11. 验收标准（P6）

| 编号 | 验收项 | 方法 |
|---|---|---|
| U1 | 深浅色覆盖全部页面 | 逐页切换，无写死颜色、无不可读文本 |
| U2 | Dynamic Type 不破版 | 系统字号调到最大，走查 5 个主页面 |
| U3 | 空态/错误态/加载态齐全 | 断网、空库、数据库异常各触发一次 |
| U4 | 预算拦截可解释 | 90% 与 100% 场景各一次，文案含账本与差额 |
| U5 | 流式 60fps 目标 | 真机 Performance Monitor，长回答（> 3000 字） |
| U6 | 停止 200 ms | 打点计时 |
| U7 | 删除有二次确认 | 会话、消息、记忆、模型、清空数据逐项检查 |
| U8 | 备份恢复全流程 | 导出 → 清空 → 恢复 → 数据一致 | 
| U9 | 敏感信息提醒 | 输入含 `sk-` 的文本，弹窗出现 |
| U10 | 原生手感 | 返回手势、滚动回弹、Sheet 下滑关闭正常 |

---


<!-- ===== FILE: docs/spec/08-安全设计.md ===== -->

# 08 安全设计

> 状态：规格草案 v1.0.1（2026-11-09 第二轮修订）。适用范围：个人自用、单设备、无自建服务端。安全目标不是“对抗国家级攻击”，而是“设备丢失、误分享、日志泄露、备份泄露”这几类现实风险。
>
> 数据边界：聊天、记忆、账本默认本地持久化；发起模型请求时，必要的对话上下文会发送给用户选择的服务商。App 不做云同步，也不经过自有网关。
> 相关文档：03 数据库、04 错误处理、06 备份与恢复、07 清空数据流程。

---

## 1. 威胁模型

| 威胁 | 场景 | 影响 | V1 对策 |
|---|---|---|---|
| 设备丢失 / 被拿走 | 手机未锁屏或锁屏密码被知 | 聊天、记忆、Key 泄露 | 依赖 iOS 锁屏与沙盒；可选应用锁（P7）；不把 Key 写入数据库 |
| 肩窥 | 公共场合查看聊天 | 隐私泄露 | 不显示完整 Key；敏感页面可加应用锁（可选） |
| 日志泄露 | 开发日志、崩溃日志、控制台 | Key 或聊天内容泄露 | 生产不输出日志；统一脱敏；禁止打印请求体 |
| 备份泄露 | 备份文件发给别人或丢失 | 全部数据泄露 | 默认加密；明文导出需显式确认；Key 不在备份中 |
| 恶意或不可信服务商 | 自定义 Base URL 指向第三方 | 聊天内容被收集 | 用户自行选择；界面显示目标主机；HTTPS 强制 |
| 提示词注入 | 聊天内容包含恶意指令 | V1 无工具调用，影响有限 | 不执行模型返回的任何指令；不自动写入记忆 |
| 依赖供应链 | npm 包被投毒 | 代码执行、数据泄露 | 锁定版本、`npm audit`、不引入来源不明的包 |
| 截屏 / 应用切换器快照 | iOS 多任务界面显示聊天内容 | 隐私泄露 | 进入后台时显示遮罩（P6 可选） |
| 剪贴板 | 复制消息后其它 App 读取 | 内容泄露 | 只复制用户主动选择的内容；不自动复制 Key |

**明确不在 V1 范围**：越狱设备、恶意键盘、系统级间谍软件、物理拆机取证、供应链攻击的深度防御。

---

## 2. API Key 存储

### 2.1 存储位置与命名

| 项目 | 规定 |
|---|---|
| 存储 | `expo-secure-store`（iOS Keychain，`kSecClassGenericPassword`） |
| 键名 | `jarvisai.apikey.<providers.id>`。键名允许字母、数字、`.`、`-`、`_`（官方文档确认） |
| 值 | 只存 Key 本身，不存 JSON、不存服务商配置 |
| 可访问性 | `keychainAccessible = WHEN_UNLOCKED_THIS_DEVICE_ONLY`（设备解锁后可读，不随备份迁移到新设备） |
| 认证 | V1 不启用 `requireAuthentication`（Expo Go 不支持；P7 如需 Face ID 再评估） |
| 同步 | 不使用 iCloud 同步 |

### 2.2 生命周期

| 阶段 | 规则 |
|---|---|
| 录入 | 安全输入框（`secureTextEntry`），不显示明文；保存前校验长度 ≥ 8、无首尾空白 |
| 保存 | 直接写入 SecureStore；成功后清空输入框状态 |
| 显示 | 只显示“已保存”与末四位（读取后在内存中截取，立即丢弃完整值）；不提供“查看完整 Key” |
| 使用 | 只在发起请求前读取，作为 `ProviderCredentials` 传入 Provider；**禁止**写入 Zustand、React state、日志、错误对象 |
| 更换 | 覆盖写入同一键名 |
| 删除 | 删除服务商时删除；清空全部数据时删除；用户可单独删除 |
| 卸载重装 | iOS Keychain 会保留（官方文档明确说明），因此“清空全部数据”必须显式删除 Key；不能依赖卸载 |

### 2.3 禁止事项

- 禁止把 Key 写入 SQLite、`app_settings`、备份、日志、错误消息、URL、剪贴板。
- 禁止在 UI 中显示完整 Key（包括调试构建）。
- 禁止把 Key 放进 `expo-constants` 的 `extra` 或环境变量后打包进 bundle。
- 禁止在截图、录屏、文档示例中使用真实 Key。

### 2.4 验证清单

- `git grep -nE 'sk-[A-Za-z0-9]{8,}'` 无结果（排除测试夹具中的假 Key）。
- 数据库所有表全文搜索 Key 前缀无结果。
- 备份文件解压/解码后搜索 Key 前缀无结果。
- 日志（开发构建）搜索 `Bearer`、`sk-` 无结果。

---

## 3. 敏感信息处理

| 数据 | 敏感级别 | 处理 |
|---|---|---|
| API Key | 最高 | SecureStore；不落库、不落日志、不进备份 |
| 聊天正文 | 高 | 只在 SQLite；不上传除模型服务商外的任何地方 |
| 记忆内容 | 高 | 只在 SQLite；注入时只发送相关条目 |
| 模型服务商地址 | 中 | SQLite；界面显示主机名 |
| 金额与用量 | 中 | SQLite；备份包含 |
| 设备标识 | 低 | 不采集 |

**发送前检查**：用户消息命中疑似密钥模式时，弹窗确认（见 07 第 5.2 节）。这是“防手滑”，不是安全边界。

**记忆提取过滤**：包含密钥、手机号、邮箱、身份证号、银行卡号形态的句子不生成候选（05 第 4.2 节）。

**模型回复**：V1 不把模型回复写入长期记忆；不执行回复中的指令；不自动打开链接（Markdown 链接需用户点击，且用系统浏览器打开）。

---

## 4. 本地数据库保护

### 4.1 V1 方案

| 层 | 措施 |
|---|---|
| 沙盒 | 数据库位于 App 沙盒的 `Documents` 下，其它 App 无法直接读取（iOS 沙盒） |
| 设备锁 | 依赖 iOS 文件数据保护与锁屏密码；V1 不显式设置 `NSFileProtection`，使用系统默认值（**待真机确认具体级别**） |
| Files App | 不开启 `UIFileSharingEnabled`，数据库不出现在“文件”App 中 |
| 备份 | iTunes/iCloud 设备备份会包含 App 沙盒；如果用户启用 iCloud 备份，数据库会进入备份。V1 不额外禁止（个人设备），但在设置页说明 |
| 应用锁 | 可选，默认关闭；P7 评估 `expo-local-authentication` |
| 截屏 | V1 不阻止截屏；P6 可选“进入后台时显示遮罩” |

### 4.2 为什么 V1 不用 SQLCipher

- expo-sqlite 支持 `useSQLCipher`，但**官方文档明确说明 SQLCipher 不支持 Expo Go**，必须 prebuild 并自建原生包。
- V1 的目标是先在 Expo Go 中跑通；引入 SQLCipher 会增加 P1–P6 的构建复杂度。
- V1 的敏感数据主要是聊天与 Key；Key 已在 Keychain，聊天由 iOS 沙盒保护。
- **V2 可选**：启用 SQLCipher，密码存 SecureStore；需要 dev build 与迁移方案（导出 → 加密重建 → 导入）。届时必须做数据迁移测试。

### 4.3 清空数据

按顺序执行：

1. 停止所有进行中的请求。
2. 关闭数据库连接。
3. 删除数据库文件及 `-wal`、`-shm`。
4. 删除 `backups/` 下的迁移备份与恢复安全备份。
5. 删除所有 `jarvisai.apikey.*`（遍历 providers 表后再删除数据库，或先记录 id 列表）。
6. 清理临时目录中的导出文件。
7. 重启应用，回到首次启动状态。

**提示文案**：“将删除全部聊天、记忆、账本和 API Key，且无法恢复。建议先导出加密备份。”

---

## 5. 日志与错误信息

### 5.1 日志规则

| 规则 | 说明 |
|---|---|
| 唯一入口 | 只有 `src/utils/logger.ts` 可以调用 `console.*`。ESLint 规则禁止其它文件直接调用 |
| 生产静默 | `__DEV__` 为 false 时不输出任何日志 |
| 允许记录 | 错误码、HTTP 状态码、耗时、模型显示名、表名、迁移版本、记录数量 |
| 禁止记录 | API Key、Authorization、请求体、响应体、消息正文、记忆正文、备份口令、完整文件路径 |
| 脱敏 | 所有进入日志的字符串先经过 `redact()` |
| 崩溃 | V1 不接入第三方崩溃上报；依靠系统日志与用户手动导出数据库 |

### 5.2 脱敏函数

```ts
// src/utils/redact.ts
export function redact(input: string): string {
  return input
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-***')
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer ***')
    .replace(/\b[A-Fa-f0-9]{32,}\b/g, '***');
}
```

补充规则：
- 错误消息最长 300 字符。
- 不把服务商返回的完整 JSON 放进 `AIError.message`，只放摘要。
- 备份口令不进入任何错误对象；解密失败统一提示“口令错误或文件损坏”。

### 5.3 错误码与用户文案

| 层 | 内容 |
|---|---|
| 界面 | 用户能做什么 + 错误码（小字） |
| 日志 | 错误码 + HTTP 状态 + 耗时 + 模型显示名 |
| 数据库 | `messages.error_code` 只存错误码，不存消息原文 |

---

## 6. 备份安全

**默认策略：所有备份默认加密。** 明文导出是例外，必须由用户主动选择并完成风险确认。

### 6.1 加密格式（版本 1）

```
偏移   长度   内容
0      8      Magic：4A 56 42 41 4B 01 00 00（"JVBAK" + 版本 1 + 保留 2 字节）
8      4      迭代次数（uint32，大端），默认 210000
12     16     Salt（随机）
28     N      AES-256-GCM 封装数据：12 字节 IV + 密文 + 16 字节 Tag
```

- 密钥派生：PBKDF2-HMAC-SHA256（`@noble/hashes`），输出 32 字节。
- 加密：`expo-crypto` 的 `AESEncryptionKey.import(keyBytes)` + `aesEncryptAsync(plainBytes, key, { nonce: { length: 12 } })`；`AESSealedData.combined()` 得到 IV + 密文 + Tag。
- AAD：使用偏移 0–27 的头部字节（base64 编码后传入 `additionalData`），防止头部被篡改。
- 解密：校验 Magic → 读取迭代次数（允许范围 100000–1000000）→ 派生密钥 → `AESSealedData.fromCombined()` → `aesDecryptAsync`。
- 迭代次数写入头部，未来可提高而不影响旧备份。
- 口令：至少 8 位，输入两次确认；**不保存口令**，忘记无法恢复。

### 6.2 明文导出（例外）

- 默认加密；明文导出不是默认选项。
- 用户必须主动选择“明文导出”，并勾选“我了解风险”后才可继续；未勾选时导出按钮禁用。
- 文件内容为 JSON，包含全部聊天与记忆。
- 分享前再次显示警告：“明文备份可以被任何人读取，请勿发送到聊天工具或云盘。”

### 6.3 恢复校验顺序

1. 文件是否以 Magic 开头：是则按加密流程，否则按明文 JSON 解析。
2. 迭代次数范围校验。
3. 解密（失败统一提示“口令错误或文件损坏”）。
4. 解析 JSON，校验 `format = jarvisai-backup`、`formatVersion = 1`。
5. `schemaVersion` 不得高于当前应用支持的版本。
6. 校验 `sha256` 与 `counts`。
7. 校验表名白名单，拒绝未知表。
8. 恢复前创建安全备份（`VACUUM INTO`）。
9. 单事务导入；失败回滚。

### 6.4 备份文件管理

- 备份文件写入 `Paths.cache` 下的临时文件，分享后由系统清理；App 不长期保存用户备份。
- `pre_migration_*` 与 `pre_restore_*` 安全备份保留在 `Paths.document/backups/`，最多 3 份。
- 备份目录不开启 Files App 共享。

---

## 7. 网络与传输

| 规则 | 说明 |
|---|---|
| 协议 | 只允许 `https://`。`http://` 仅允许开发期局域网地址（`localhost`、`127.0.0.1`、`192.168.x.x`、`10.x.x.x`、`172.16–31.x.x`），且必须显式确认 |
| ATS | iOS 默认阻止明文 HTTP。Expo Go 的 ATS 配置不可改；本地 mock 服务可能无法在 Expo Go 中通过 HTTP 访问（**待验证**）。自动化测试优先使用 App 内 MockProvider，不依赖本地 HTTP |
| 证书 | 不使用自签名证书；不实现证书固定（个人项目，收益低） |
| 重定向 | `expo/fetch` 默认跟随重定向；若目标主机变化，视为不可信，记录警告（V1 不做深度校验） |
| 代理 | 不读取系统代理设置；不使用第三方代理 |
| 超时 | 见 04 第 5 节；所有请求都必须有超时与中止 |
| 数据最小化 | 只发送当前会话所需的消息、system 提示与相关记忆；不发送账本、设置、Key 以外的本地数据 |

**显示目标主机**：服务商编辑页与聊天页的模型 Chip 长按可显示“将发送到 api.deepseek.com”，防止用户误配自定义地址。

---

## 8. 仓库与构建安全

### 8.1 `.gitignore`

```
node_modules/
.expo/
dist/
web-build/
ios/
android/
*.jks
*.p8
*.p12
*.mobileprovision
.env
.env.*
*.db
*.db-wal
*.db-shm
*.jvbackup
backups/
*.log
.DS_Store
Thumbs.db
```

### 8.2 提交前检查

| 检查 | 命令 / 方法 |
|---|---|
| 疑似 Key | `node scripts/check-secrets.mjs`（P1 创建） |
| 数据库文件 | `git status --ignored` 确认未跟踪 |
| 备份文件 | 同上 |
| 文档示例 | 示例中的 Key 一律用 `sk-***` |
| 依赖 | `npm audit --omit=dev`，高危漏洞必须处理或记录理由 |

`scripts/check-secrets.mjs` 规则：
- 扫描 `git diff --cached` 的文本文件。
- 命中 `sk-[A-Za-z0-9]{8,}`、`Bearer [A-Za-z0-9._-]{20,}`、`-----BEGIN (RSA |EC )?PRIVATE KEY-----` 时退出码 1。
- 允许测试夹具中的假 Key，但必须带 `test-only` 注释或放在 `tests/fixtures/fake-*` 白名单。

### 8.3 `eas.json`

- 不包含任何密钥。
- 签名证书由 EAS 管理，不写入仓库。
- 构建日志中不得打印环境变量。

### 8.4 导出合规

按 expo-secure-store 官方文档，在 `app.json` 设置：

```json
{ "expo": { "ios": { "config": { "usesNonExemptEncryption": false } } } }
```

该设置表示 App 只使用豁免类加密（Keychain、标准 HTTPS、备份加密）。最终以 EAS 提交时 Apple 的问卷为准，**待 P7 验证**。

---

## 9. 应用锁与截屏（可选，P7）

| 功能 | 方案 | 默认 |
|---|---|---|
| 应用锁 | `expo-local-authentication`，启动或回到前台时 Face ID；失败 3 次回退到系统锁屏 | 关闭 |
| 后台遮罩 | 监听 `AppState` 变为 `inactive` 时显示纯色遮罩，`active` 时移除 | 开启（P6 实现） |
| 截屏阻止 | V1 不实现（需要原生模块，Expo Go 不支持） | — |

应用锁开启后，Key 的 `requireAuthentication` 仍保持关闭，因为每次请求都弹 Face ID 不可用；应用锁只保护界面入口。

---

## 10. 安全验收清单（P6/P7）

| 编号 | 检查项 | 方法 |
|---|---|---|
| S1 | Key 不在数据库 | 全表搜索 `sk-`、`Bearer`，无结果 |
| S2 | Key 不在备份 | 导出加密与明文备份各一份，搜索无结果 |
| S3 | Key 不在日志 | 开发构建跑完整流程，搜索控制台输出无结果 |
| S4 | Key 不在 Git | `check-secrets.mjs` 通过 |
| S5 | 清空数据彻底 | 清空后重启，无会话、无记忆、无 Key；数据库文件不存在 |
| S6 | 卸载重装 | 重装后 Key 仍在（iOS 特性），必须通过“清空数据”删除；文档与界面提示 |
| S7 | 备份口令错误 | 输入错误口令，提示“口令错误或文件损坏”，原数据不变 |
| S8 | 明文导出警告 | 不勾选风险确认时无法导出 |
| S9 | 错误消息脱敏 | 构造带 Key 的错误消息，界面与日志均不出现完整 Key |
| S10 | 后台遮罩 | 进入多任务界面，聊天内容不可见 |
| S11 | HTTPS 校验 | 输入 `http://example.com` 被拒绝（开发期局域网除外） |
| S12 | 无遥测 | 抓包确认除模型服务商外无其它请求 |

---


<!-- ===== FILE: docs/spec/09-测试方案.md ===== -->

# 09 测试方案

> 状态：规格草案 v1.0.1（2026-11-09 第二轮修订）。原则：默认只用 Mock，不产生真实 API 费用；数据库结构用 Node 内置 SQLite 做自动验证；iOS 特有行为必须真机确认。
> 当前已验证：`node docs/spec/schema/verify_v1_schema.mjs` 共 42 项通过（2026-11-09，Node v24.19.0，SQLite 3.53.3）。这不代表真机已通过。

---

## 1. 测试分层

| 层 | 范围 | 工具 | 运行环境 | 是否联网 |
|---|---|---|---|---|
| 静态检查 | TypeScript、依赖兼容 | `tsc --noEmit`、`expo-doctor` | Windows | 否（安装依赖时除外） |
| 单元测试 | 纯函数：费用、token 估算、SSE 解析、路由、归一化、评分、周期计算 | Jest | Node | 否 |
| 数据库测试 | 迁移、约束、外键、FTS、预算并发 | Jest + `node:sqlite` 适配器 | Node | 否 |
| 集成测试 | 发送流程、结算、恢复、备份导入导出 | Jest + MockProvider + 内存数据库 | Node | 否 |
| 接口模拟测试 | Provider 与真实 SSE 格式的兼容性 | 本地 Mock 服务（可选）或 App 内 MockProvider | Node / 真机 | 否（本地） |
| 真机测试 | Expo Go、Keychain、文件系统、性能、交互 | 人工清单 + 开发构建打点 | iPhone 14 Pro | 仅在批准后调用真实 API |

---

## 2. 工具与命令

| 用途 | 命令 | 通过标准 |
|---|---|---|
| 类型检查 | `npx tsc --noEmit` | 0 error |
| 依赖检查 | `npx expo-doctor` | 无 error；warning 记录在提交信息 |
| 单元/集成测试 | `npx jest --runInBand` | 全部通过；核心纯函数覆盖率 ≥ 90% |
| 数据库结构 | `node docs/spec/schema/verify_v1_schema.mjs` | 42 项全通过 |
| 启动 | `npx expo start --clear` | 二维码可打开 |
| 接口 Mock 服务（可选） | `node tools/mock-openai/server.mjs` | 端口可访问，场景可切换 |

**Jest 配置要求**：
- 使用 `jest-expo` 预设（58.0.14）。
- `testPathIgnorePatterns` 排除 `tools/` 与 `docs/`。
- 纯函数测试使用 `testEnvironment: 'node'`；组件测试使用 `jest-expo` 默认环境。
- 时间与随机数必须可注入：测试中固定 `nowMs` 与 `randomUUID`。

**覆盖率目标**：
- `features/budget/cost.ts`、`levels.ts`、`periods.ts`：≥ 95%。
- `services/ai/openaiChat/sse.ts`、`requestBody.ts`、`usage.ts`：≥ 95%。
- `features/routing/`：≥ 90%。
- `features/memory/normalize.ts`、`dedupe.ts`、`score.ts`：≥ 90%。
- UI 组件不设覆盖率硬指标，以真机走查为主。

---

## 3. 单元测试清单

| 模块 | 用例 | 关键断言 |
|---|---|---|
| 费用 `cost.ts` | CNY 输入、缓存命中、无缓存命中、输出 | 与手算结果一致；四舍五入只发生一次 |
| 费用 | USD + 汇率 7.2 | `cost_micro_cny` 正确；原币金额保留 |
| 费用 | 缓存命中 token = 输入 token | 未命中部分为 0 |
| 费用 | 金额为 0 | 返回 0，不产生负数 |
| 阈值 `levels.ts` | 0、49.999%、50%、79.999%、80%、89.999%、90%、99.999%、100%、120% | 分别映射 normal / warn / restrict / confirm / stop |
| 周期 `periods.ts` | 北京时间月末 23:59、月初 00:00 | 周期键与起止时间正确；不跨月错位 |
| 周期 | 闰年 2 月、12 月转 1 月 | 正确 |
| token 估算 | 纯中文、纯英文、中英混合、空串、emoji | 系数符合 04 第 9.1 节；emoji 计入 other |
| SSE `sse.ts` | 单行完整、半行跨 chunk、`\r\n`、心跳 `:`、空行、`[DONE]` | 增量顺序正确；半行不丢 |
| SSE | 最后一个块带 usage 且 delta 为空 | usage 被记录，正文不追加空串 |
| SSE | 连续 3 个坏 JSON、坏行后恢复 | 前者报 `MALFORMED_RESPONSE`，后者继续 |
| usage `usage.ts` | DeepSeek 字段、OpenAI 字段、缺失字段、0 值 | 正确回退；`source` 正确 |
| 请求体 `requestBody.ts` | 流式/非流式、`max_tokens`/`max_completion_tokens`/omit、thinking、temperature 开关 | 字段存在性与值符合 04 第 3.2 节 |
| Provider 能力 | 默认路径、自定义 `/v1/...` 路径、无 `/models`、无 SSE、无 usage、路径缺少前导 `/` | 按能力回退；无 usage 时标 estimated；非法路径被拒绝 |
| 网络错误 | 不自动重试；`retryable = false`；手动重试生成新请求 | 一次请求只有一条流水；不重复计费 |
| 路由 `classifyTask.ts` | 代码块、报错、评估、推理、长文本、短问答 | 分类符合 7.2 节；边界 200/3000 |
| 路由 `resolveRoute.ts` | 手动模式、自动模式、价格上限、80% 限制、默认模型缺失 | 不选比默认更贵的模型；失败码正确 |
| 路由 | 升级建议 | 只建议，不自动切换 |
| 记忆 `normalize.ts` | 标点、空格、大小写、口头前缀、全角字符 | 归一化结果符合 05 第 5 节 |
| 记忆 `dedupe.ts` | 完全相同、二元组相似 0.85、槽位冲突、无关 | 状态正确 |
| 记忆 `score.ts` | 重要性、时间衰减、查询命中 | 排序稳定 |
| 脱敏 `redact.ts` | `sk-`、`Bearer`、长十六进制、普通文本 | 只替换敏感片段，不破坏普通文本 |
| 备份格式 `format.ts` | Magic、迭代次数、salt 长度、默认加密、明文需显式标记 | 编解码往返一致；默认路径为加密 |

---

## 4. 数据库测试

### 4.1 结构自检（已实现）

`docs/spec/schema/verify_v1_schema.mjs` 覆盖 42 项：

| 类别 | 内容 |
|---|---|
| 结构 | `user_version = 1`、12 张业务表、FTS5 与 3 个触发器 |
| 初始数据 | 开发账本 200 元、17 项默认设置 |
| 安全 | 忽略注释后扫描，确认无 Key 相关字段 |
| 计算 | 费用公式、预算求和（已花 + 在途） |
| 约束 | 19 个非法数据拒绝用例 |
| 预算周期 | `2026-01` / `2026-06` / `2026-12` 接受；`2026-00` / `2026-13` / `2026-19` 拒绝 |
| Provider 能力 | 自定义对话路径、模型列表路径、流式/usage/模型列表开关可配置；路径必须以 `/` 开头 |
| 外键 | `foreign_key_check` 无违规 |
| FTS | 3 字中文命中、2 字回退 LIKE、更新/删除同步、完整性检查 |
| 备份 | `VACUUM INTO` 副本可重新打开且计数一致 |
| 删除策略 | 删会话流水保留、删服务商流水保留名称快照 |
| 完整性 | `PRAGMA integrity_check = ok` |

**扩展要求（P2 补充）**：
- 用 Node `node:sqlite` 适配 `SqlDb` 接口，让仓储与迁移代码可以在 Jest 中运行。
- 迁移测试：空库 → v1；重复执行幂等；`user_version` 正确。
- 写入串行测试：并发调用 `runWrite`，确认没有交错。
- 消息序号测试：同一会话并发插入，`seq` 不重复。

### 4.2 真机数据库测试（P2）

| 编号 | 用例 | 方法 |
|---|---|---|
| DB1 | 冷启动建库 | 首次安装打开 App，开发菜单打印 `databasePath` 与 `sqlite_version()` |
| DB2 | 迁移幂等 | 连续重启 3 次，`user_version` 保持 1 |
| DB3 | 迁移备份 | 人为把 `user_version` 改为 0 后重启，`backups/pre_migration_*` 生成 |
| DB4 | 外键生效 | 尝试删除被流水引用的周期，必须失败 |
| DB5 | FTS trigram | 插入中文记忆，3 字查询命中，2 字查询走 LIKE |
| DB6 | 独占事务 | 门禁事务期间发其它写入，观察是否 `database is locked`；写队列必须避免 |
| DB7 | 杀进程恢复 | 流式中强制结束 App，重启后消息为 stopped，预留结转为 interrupted |

---

## 5. Mock 与接口模拟

### 5.1 App 内 MockProvider（默认）

`services/ai/mockProvider.ts` 实现 `AIProvider`，按脚本返回：

| 场景 ID | 行为 |
|---|---|
| `ok-stream` | 每 30 ms 返回一个增量，末尾带 usage |
| `ok-stream-no-usage` | 同上，但不带 usage |
| `ok-nonstream` | `supportsStream = false`，一次返回全文 |
| `slow-first-token` | 首包延迟 70 秒（用于首包超时测试） |
| `stall-mid-stream` | 返回 3 个增量后停止发送（用于空闲超时） |
| `drop-mid-stream` | 返回 3 个增量后结束流，不发 `[DONE]` |
| `malformed-json` | 连续返回坏 JSON |
| `http-400/401/402/404/422/429/500/503` | 返回对应错误 |
| `models-ok` / `models-404` | `/models` 成功或 404 |
| `thinking` | 返回 `reasoning_content` + `content` |
| `length` / `content_filter` | 对应 finish_reason |
| `abort-test` | 无限流，直到被中止 |

### 5.2 本地 Mock 服务（可选）

`tools/mock-openai/server.mjs` 提供与 OpenAI 兼容的 HTTP 接口：
- `POST /chat/completions`，支持 `stream: true`。
- `GET /models`。
- 通过请求头 `x-mock-scenario` 或路径参数切换场景。

**限制**：Expo Go 的 ATS 可能阻止局域网 HTTP（见 08 第 7 节，**待验证**）。因此：
- 自动化测试优先使用 App 内 MockProvider；本地服务只用于 Node 侧的协议解析测试与可选的 dev build 真机测试。
- 若必须在 Expo Go 中连本地服务，先验证 ATS；不行则用 HTTPS 隧道或跳过。

### 5.3 真实 API 使用政策

| 规则 | 说明 |
|---|---|
| 默认 | 所有测试使用 Mock |
| 例外 | 只允许在 P3、P4、P7 各做一次“真实接口冒烟” |
| 前置 | 用户明确批准；Key 已配置；开发账本有余额 |
| 限额 | `max_tokens ≤ 32`、输入 ≤ 100 字符、单次预算上限 ≤ 1 元 |
| 记录 | 把这次调用手动登记到开发账本（或由 App 自动记录为 dev） |
| 禁止 | 自动化测试脚本直接调用真实 API；在 CI 中调用；用真实 API 做压力测试 |

**冒烟测试脚本（人工执行，不自动化）**：
1. 新建会话，账本设为 dev。
2. 选择 `deepseek-flash`，`thinking = disabled`，`max_tokens = 32`。
3. 发送“回复一个字：好”。
4. 确认：流式输出、`usage` 记录、流水金额、停止按钮可用。
5. 记录实际输入/输出 token 与估算值的偏差。

---

## 6. 预算与并发测试

| 编号 | 用例 | 步骤 | 期望 |
|---|---|---|---|
| B1 | 公式正确 | 输入 1200（缓存 800）、输出 300、空闲价 | 1616 micro-CNY |
| B2 | 峰值价 | 同一请求在高峰时段 | 3232 micro-CNY |
| B3 | 并发不穿透 | 预算只够 3 次，10 个 `authorize` 并发 | 3 个 allowed，7 个 denied |
| B4 | 预留过期 | 预留过期后调用 `recoverExpired` | 生成 interrupted 流水，预留删除 |
| B5 | 恢复幂等 | 连续调用 `recoverExpired` 两次 | 第二次不新增流水 |
| B6 | 90% 确认 | 已用 92%，未确认 | `confirm_required`；确认后 allowed |
| B7 | 100% 停止 | 已用 100% | `BUDGET_EXHAUSTED`，无预留 |
| B8 | 80% 自动限制 | 已用 82%，自动模式，推理模型 | 排除；无其它候选时 `ROUTE_RESTRICTED` |
| B9 | 临时解除 | 80% 限制下创建 override | 自动模式可选推理模型；90% 仍需确认 |
| B10 | 缩小输出 | 剩余额度只能支持 800 输出 | `maxOutputTokens = 800`；低于 256 则拒绝 |
| B11 | 月度切换 | 时间改为下月 1 日 | 新周期创建，额度 100 元 |
| B12 | 手动作废 | 登记 1 元后作废 | 预算恢复；流水保留且不计入 |
| B13 | 备份合并 | 恢复旧备份 | 已花金额不减少（账本只合并不覆盖） |
| B14 | 汇率换算 | USD 价格 1.0，汇率 7.2 | 7.2 元（micro 正确） |

**并发测试实现**：`Promise.all(Array.from({length: 10}, () => gate.authorize(...)))`，在 Node 适配器与真机各跑一次。

---

## 7. 集成测试

| 编号 | 流程 | 期望 |
|---|---|---|
| I1 | 发送成功 | 用户消息、助手消息、流水各 1 条；消息状态 done |
| I2 | 用户中止 | 助手消息 stopped；流水 aborted；内容保留 |
| I3 | 401 | 写 0 费 none 流水（留痕）；消息 error；提示更新 Key |
| I4 | 网络错误 | **不自动重试**；写 1 条 failed/reserved 流水；`attempt_no = 1`；消息 error |
| I5 | 网络错误后用户手动重试 | 手动重试是**新请求**：新预留、新流水；两条流水都保留，`attempt_no` 均为 1 |
| I6 | 无 usage | 流水 estimated；界面显示“估算” |
| I7 | 上下文截断 | 只发送最近的 N 条；界面提示省略数量 |
| I8 | 记忆候选 | 用户说“我叫小林”，候选生成；确认后进入 memories |
| I9 | 记忆注入 | 已存“回答简洁”，新对话的 system 消息包含该记忆 |
| I10 | 备份导出 → 清空 → 恢复 | 表计数一致；消息、记忆、账本一致；Key 需要重录 |
| I11 | 迁移失败 | 进入 recovery 页；原数据不变 |
| I12 | 删除会话 | 消息删除；流水保留；记忆保留 |

---

## 8. iOS 真机测试清单

### 8.1 基础（P1）

- [ ] Expo Go 扫码可打开
- [ ] 实际 SDK 版本已按 Expo Go 锁定，`package.json` 与 `package-lock.json` 已记录
- [ ] 四个 Tab（对话、记忆、成本、设置）可切换，返回手势正常
- [ ] 深浅色切换，无写死颜色
- [ ] Dynamic Type 最大字号不破版
- [ ] 冷启动 2 秒内可操作（不含首次迁移）

### 8.2 数据（P2）

- [ ] 创建会话与消息，杀进程重启后仍在
- [ ] Key 保存后重启仍可读取
- [ ] Key 不出现在数据库（用开发菜单导出检查）
- [ ] `user_version` 迁移不丢数据
- [ ] 数据库路径与 `sqlite_version()` 已记录

### 8.3 流式（P3）

- [ ] DeepSeek 流式输出正常（需批准的真实调用）
- [ ] Mock 流式输出正常
- [ ] Custom Provider 无 `/models`、无 SSE、无 usage 时按回退路径工作
- [ ] 停止生成：点击到断开 ≤ 200 ms（打点）
- [ ] 首包超时、空闲超时按预期触发
- [ ] 锁屏后回到 App，流式状态正确（继续或失败）
- [ ] 切换页面后流式继续，首页显示“生成中”
- [ ] 网络切换（Wi-Fi → 蜂窝）后错误可恢复

### 8.4 成本（P4）

- [ ] 每次请求有流水
- [ ] 90% 确认弹窗
- [ ] 100% 拦截
- [ ] 并发 10 个请求不越预算
- [ ] 手动登记与作废
- [ ] 月度切换创建新周期

### 8.5 记忆（P5）

- [ ] 规则提取准确率（人工抽样 20 条）
- [ ] 冲突处理（替换/保留/都保留）
- [ ] 中文检索
- [ ] 注入条数与 token 上限
- [ ] 会话级关闭不提取不注入

### 8.6 体验与备份（P6）

- [ ] 流式帧率 ≥ 55 fps（Performance Monitor）
- [ ] 会话列表 1000 条首屏 < 100 ms
- [ ] 备份默认加密导出
- [ ] 明文导出必须勾选风险确认，未勾选时不可导出
- [ ] 备份恢复（含错误口令）
- [ ] 清空数据彻底
- [ ] 进入多任务界面显示遮罩
- [ ] VoiceOver 走查 5 个页面

### 8.7 独立安装（P7）

- [ ] EAS 或 AltStore 安装成功
- [ ] 连续运行 72 小时无崩溃
- [ ] 杀进程、重启、锁屏、切换网络后数据完整
- [ ] 免费证书过期后重装，数据保留（覆盖安装）
- [ ] 清空数据后 Key 被删除

---

## 9. 性能测试

| 指标 | 目标 | 方法 | 阶段 |
|---|---|---|---|
| 流式 UI 帧率 | ≥ 55 fps，目标 60 | iPhone 开启 Performance Monitor，录制 3000 字回答 | P6 |
| 首页首屏 | < 100 ms（1000 条会话） | 开发构建打点：`useEffect` 到首帧 | P6 |
| 冷启动 | < 2 秒（不含迁移） | 录屏逐帧或打点 | P2 |
| 预算门禁 | < 50 ms | Jest 计时 + 真机打点 | P4 |
| 记忆检索 | < 30 ms（1000 条） | 基准测试脚本 | P5 |
| 停止生成 | ≤ 200 ms | 打点：`abort()` 到 `reader.cancel()` 完成 | P3 |
| 备份导出 | < 15 秒（约 1 万条消息） | 真机计时 | P6 |

**说明**：以上为目标值，未实测前不得写成“已达成”。测试结果记录在 `docs/CHANGELOG.md` 的阶段验收中。

---

## 10. 缺陷分级与发布门禁

| 级别 | 定义 | 处理 |
|---|---|---|
| P0 | 数据丢失、Key 泄露、预算穿透、无法启动 | 立即修复，阻断发布 |
| P1 | 主要功能不可用（无法发送、无法恢复备份） | 当前阶段内修复 |
| P2 | 次要功能异常、文案错误、布局问题 | 可延后，但需记录 |
| P3 | 体验优化 | 记录到 P6 |

**阶段门禁**：

| 阶段 | 必须通过 |
|---|---|
| P1 | `tsc` 0 error、`expo-doctor` 无 error、SDK 与 Expo Go 一致、package-lock 已提交、真机四个 Tab 可切换 |
| P2 | DB1–DB7、杀进程数据仍在、Key 不在数据库 |
| P3 | 流式、停止 200 ms、错误映射、Mock 全部场景、无自动重试、Custom Provider 回退、一次批准的真实冒烟 |
| P4 | B1–B14、C1–C11 |
| P5 | M1–M10 |
| P6 | U1–U10、S1–S12、备份恢复全流程 |
| P7 | 72 小时稳定、独立安装、数据持久 |

---

## 11. 测试报告模板

每个阶段结束时，把以下内容追加到 `docs/CHANGELOG.md`：

```markdown
## [P<n>] - YYYY-MM-DD

### 变更
- 文件：<路径> —— <做了什么>

### 测试
- `npx tsc --noEmit` → <错误数>
- `npx expo-doctor` → <通过/警告>
- `node docs/spec/schema/verify_v1_schema.mjs` → <通过数>
- `npx jest --runInBand` → <通过/失败数>
- 真机：<设备、iOS 版本、Expo Go 版本、操作、结果>

### 性能
- 流式帧率：<实测值或“未测”>
- 停止生成：<实测值或“未测”>
- 首页首屏：<实测值或“未测”>

### 遗留
- <问题 + 影响 + 计划阶段>

### 预算
- 本次开发产生的真实 API 费用：<金额，未调用则写 0>
- 开发账本剩余：<金额>
```

---


<!-- ===== FILE: docs/spec/10-分阶段开发任务清单.md ===== -->

# 10 分阶段开发任务清单

> 状态：规格草案 v1.0.1（2026-11-09 第二轮修订）。执行者：OpenCode + DeepSeek（日常编码），GPT 类模型用于架构评审（名称与价格待核实）。
> 复杂度：S（半天内）、M（1–2 天）、L（3–5 天）、XL（5 天以上）。按个人项目、AI 辅助开发估算，仅作排序参考。
> 通用规则：每个任务开始前先读对应文档；每个阶段结束运行 09 的门禁测试，并更新 `docs/CHANGELOG.md`。

---

## 阶段总览

| 阶段 | 目标 | 任务数 | 关键验收 |
|---|---|---|---|
| P1 | 工程骨架与四个 Tab | 6 | `tsc` 0 error、真机可打开、可切换 Tab |
| P2 | 数据库、Key、最小会话持久化 | 7 | 杀进程重启数据仍在、Key 不在数据库 |
| P3 | Provider、流式、聊天闭环 | 8 | Mock 全场景通过、停止 ≤ 200 ms、真实冒烟（需批准） |
| P4 | 价格、预算门禁、结算、成本中心 | 7 | 每次请求有流水、并发 10 不穿透、拦截可解释 |
| P5 | 长期记忆 | 6 | 增删改查、去重、冲突、注入上限、中文检索 |
| P6 | 体验、备份、安全加固 | 6 | 深色/字号、备份恢复、安全清单 |
| P7 | 独立安装与稳定性 | 4 | 72 小时无崩溃、数据持久 |

**阶段顺序说明**：P3 的真实接口冒烟必须在 P4 的预算门禁完成后执行（T4.3、T4.4）。在 P4 完成前，P3 只使用 MockProvider，不调用真实付费 API。P3 的完整验收记录可以并入 P4 结束时提交。

---

## P1 基础工程

### T1.1 环境检查与版本锁定
- **目标**：确认 Node、npm、Git、Expo CLI、iPhone 上 Expo Go 的版本；按 Expo Go 实际支持情况锁定 SDK，不预设必须为 58。
- **前置依赖**：无。
- **文件**：`docs/DEVELOPMENT.md`（更新环境实测与版本表）。
- **步骤**：
  1. 执行 `node -v`、`npm -v`、`git --version`、`npx expo --version`，记录输出。
  2. 在 iPhone 上打开 Expo Go，记录其支持的 SDK 版本（App 内“设置”或启动页）。
  3. 若 Expo Go 支持 SDK 58，记录 `expo@58.0.23`、`expo-router@58.0.30` 为候选；否则改用 Expo Go 支持的最新稳定 SDK。
  4. 把最终版本、`package.json` 与 `package-lock.json` 一起写入/提交，注明“P1 锁定，不随意升级”。
  5. 记录锁定证据（Expo Go 版本截图或说明），未确认前不得执行脚手架命令。
- **测试**：命令输出与文档一致；Expo Go 能打开与锁定 SDK 对应的空白示例（可选）。
- **验收**：版本表完整，包含 Node、npm、Git、Expo SDK、Expo Go、iOS。
- **复杂度**：S。

### T1.2 脚手架生成与合并
- **目标**：在 `D:\JarvisAI` 建立 Expo + TypeScript + Expo Router 工程，且不覆盖已有 `README.md` 与 `docs/`。
- **前置依赖**：T1.1。
- **文件**：`package.json`、`app.json`、`tsconfig.json`、`babel.config.js`、`.gitignore`、`app/_layout.tsx` 等模板文件。
- **步骤**：
  1. 在临时目录执行与已锁定 SDK 对应的官方模板命令。**不得无条件使用 `@latest`**；只有当 latest 与已确认的 SDK 一致时才可使用，并记录证据。
  2. 检查模板是否已包含 Expo Router；未包含则按 Expo Router 手动安装文档安装 `expo-router`、`react-native-safe-area-context`、`react-native-screens`、`expo-linking`、`expo-constants`、`expo-status-bar`。
  3. 列出将被复制到 `D:\JarvisAI` 的文件；**与用户确认后再复制**。
  4. 复制时跳过 `README.md`、`docs/`、`.git/`。
  5. 执行 `npm install`，生成 `package-lock.json`。
  6. 设置 `package.json` 的 `main` 为 `expo-router/entry`，脚本包含 `start`、`ios`、`android`、`tsc`、`lint`、`test`。
- **测试**：`npx expo start --clear` 能启动；`npx tsc --noEmit` 无新增错误。
- **验收**：根目录文件齐全；已有文档未被修改；`npm install` 成功。
- **复杂度**：M。

### T1.3 配置、TypeScript 与 Jest
- **目标**：完成 app.json、tsconfig、Jest、ESLint（可选）与依赖安装。
- **前置依赖**：T1.2。
- **文件**：`app.json`、`tsconfig.json`、`jest.config.js`、`package.json`、`babel.config.js`。
- **步骤**：
  1. `app.json` 设置名称 JarvisAI、slug `jarvisai`、scheme `jarvisai`、竖屏、`userInterfaceStyle: automatic`、Bundle ID 占位、插件 `expo-router`、`expo-sqlite`（`enableFTS: true`）。`expo-secure-store` 插件暂不添加（基础 Keychain 不需要；P7 启用 Face ID 时再加）。
  2. `tsconfig.json` 开启 strict、`noUncheckedIndexedAccess`、`noImplicitOverride`、`noFallthroughCasesInSwitch`、`noUnusedLocals`、`noUnusedParameters`，配置 `@/*` 指向 `src/*`。
  3. 安装 P1 依赖：`zustand`、`expo-sqlite`、`expo-secure-store`、`expo-file-system`、`expo-crypto`、`expo-clipboard`、`expo-symbols`、`expo-font`、`@noble/hashes`、`jest-expo`、`@testing-library/react-native`、`@types/jest`。
  4. 配置 Jest：`preset: 'jest-expo'`，排除 `tools/`、`docs/`。
  5. 把 `docs/spec/contracts/jarvis-contracts.d.ts` 复制为 `src/types/jarvis-contracts.d.ts`。
  6. 更新 `.gitignore`，覆盖 08 第 8.1 节的模式。
- **测试**：`npx tsc --noEmit` 0 error；`npx jest --runInBand` 能运行（允许 0 个测试）。
- **验收**：配置与文档一致；`npx expo-doctor` 无 error。
- **复杂度**：M。

### T1.4 主题与基础组件
- **目标**：建立 Apple 风格的主题 token 与最小基础组件。
- **前置依赖**：T1.3。
- **文件**：`src/constants/theme.ts`、`src/components/ui/*`、`src/hooks/useColorTheme.ts`。
- **步骤**：
  1. 实现 07 第 2 节的 light/dark token。
  2. 实现 `Screen`、`Card`、`GroupedSection`、`Row`、`Banner`、`EmptyState`、`SegmentedControl`、`ProgressBar`、`Badge`。
  3. 支持系统字号缩放与 `maxFontSizeMultiplier`。
  4. 写一个组件展示页或 Story 占位（可放在 `app/(tabs)/settings.tsx` 的调试区，P1 后移除）。
- **测试**：深浅色切换无写死颜色；Dynamic Type 最大字号不破版。
- **验收**：基础组件可复用，样式全部来自 token。
- **复杂度**：M。

### T1.5 路由骨架与四个 Tab
- **目标**：实现 02 第 2 节的路由骨架与占位页。
- **前置依赖**：T1.4。
- **文件**：`app/_layout.tsx`、`app/+not-found.tsx`、`app/(tabs)/_layout.tsx`、四个 Tab 页、`app/chat/[id].tsx`、`app/models/index.tsx`、`app/ledger.tsx`、`app/backup.tsx`、`app/recovery.tsx`。
- **步骤**：
  1. 根 Stack：主题 Provider、`StatusBar`、数据库就绪门禁（P1 先放行）。
  2. Tab 布局：首页、记忆、成本、设置；图标使用 `expo-symbols`（不支持则回退 `@expo/vector-icons`）。
  3. 各页面放置标题、空态与入口按钮；不写业务数据。
  4. 首页放“新建对话”按钮，暂时跳转到 `/chat/new` 占位。
- **测试**：四个 Tab 可切换；深链 `jarvisai://chat/new` 可打开；返回手势正常。
- **验收**：真机 Expo Go 可打开并导航；无红屏。
- **复杂度**：M。

### T1.6 P1 门禁、真机预览与首次提交
- **目标**：完成 P1 验收并建立 Git 基线。
- **前置依赖**：T1.5。
- **文件**：`docs/CHANGELOG.md`、`docs/DEVELOPMENT.md`。
- **步骤**：
  1. 运行 `npx tsc --noEmit`、`npx expo-doctor`、`npx jest --runInBand`、`npx expo start --clear`。
  2. iPhone 真机打开，走查四个 Tab、深浅色、Dynamic Type。
  3. 在 `docs/CHANGELOG.md` 追加 P1 记录（实测输出，不写“已完成”）。
  4. `git init`（若尚未初始化），`git add -A`，提交 `P1: 初始化 Expo + TypeScript 工程`。
- **测试**：09 第 10 节的 P1 门禁。
- **验收**：`tsc` 0 error；真机可打开；提交存在；文档记录了真机与 SDK 版本。
- **复杂度**：S。

---

## P2 数据库与存储

### T2.1 数据库连接、写队列与 SqlDb 适配
- **目标**：建立可测试的数据库访问层。
- **前置依赖**：T1.6。
- **文件**：`src/services/database/sqlDb.ts`、`connection.ts`、`writeQueue.ts`、`transaction.ts`、`src/services/system/clock.ts`、`src/services/system/ids.ts`。
- **步骤**：
  1. 定义 `SqlDb` 接口（`execAsync`、`runAsync`、`getFirstAsync`、`getAllAsync`、`withTransactionAsync`、`withExclusiveTransactionAsync`、`closeAsync`、`databasePath`）。
  2. 实现 expo-sqlite 适配：打开 `jarvisai.db`，执行 WAL、foreign_keys、busy_timeout，记录 `databasePath`。
  3. 实现串行写队列 `runWrite`（Promise 链，错误不阻断后续）。
  4. 实现 `withExclusiveWrite`，回调只使用 `txn`。
  5. 实现 Node `node:sqlite` 适配器（仅测试用，放在 `tests/db/nodeSqlDb.ts`）。
- **测试**：并发 20 个 `runWrite` 不交错；Node 适配器可执行一条建表与查询。
- **验收**：数据库能打开；写队列测试通过；真机打印路径。
- **复杂度**：M。

### T2.2 迁移器与 v1 结构
- **目标**：把 `v1_init.sql` 落为可执行迁移，支持备份与失败恢复。
- **前置依赖**：T2.1。
- **文件**：`src/services/database/migrate.ts`、`migrations/index.ts`、`migrations/v001_init.ts`、`scripts/gen-migration.mjs`。
- **步骤**：
  1. 写生成脚本：读取 `docs/spec/schema/v1_init.sql`，去掉 `PRAGMA user_version`，生成 `v001_init.ts` 的模板字符串。
  2. 迁移器：读取 `user_version`，逐版本 `await up(db)`，事务内写版本号。
  3. 需要迁移时先 `VACUUM INTO backups/pre_migration_v<n>_<时间戳>.db`，保留最近 3 份。
  4. 失败回滚，抛 `MIGRATION_FAILED`，跳转 `/recovery`；不删除旧库。
  5. 版本高于支持范围时拒绝打开。
- **测试**：空库 → v1；重复执行幂等；`user_version = 1`；Node 适配器上跑通 `verify_v1_schema.mjs` 的同等结构检查。
- **验收**：迁移成功后 12 张表与 FTS 存在；失败路径进入恢复页。
- **复杂度**：M。

### T2.3 配置类仓储
- **目标**：实现设置、服务商、模型、价格的仓储。
- **前置依赖**：T2.2。
- **文件**：`repositories/settingsRepo.ts`、`providersRepo.ts`、`modelsRepo.ts`、`pricesRepo.ts`、`src/features/settings/settingsService.ts`、`settingsKeys.ts`。
- **步骤**：
  1. 每个仓储提供 `list/getById/insert/update/delete` 与必要的专用查询。
  2. 设置仓储按 `value_type` 解析，失败回退默认值并记录脱敏日志。
  3. 价格仓储提供 `latestForBand(modelId, band, now)`、`maxBandRates(modelId, now)`。
  4. 写操作全部经 `runWrite`。
- **测试**：CRUD 往返；设置解析；取价排序；无价返回 null。
- **验收**：字段映射正确（snake_case ↔ camelCase）；不写 SQL 到 features。
- **复杂度**：M。

### T2.4 会话与消息仓储
- **目标**：实现会话、消息的持久化与分页。
- **前置依赖**：T2.3。
- **文件**：`repositories/conversationsRepo.ts`、`messagesRepo.ts`。
- **步骤**：
  1. 会话：创建、重命名、归档、删除、按 `is_archived, updated_at DESC` 分页。
  2. 消息：插入用户消息（`seq = MAX+1`，事务内）、插入助手 streaming 行、节流更新内容、更新最终状态。
  3. 查询：按会话加载最近 N 条、加载更早一页、搜索（P6）。
  4. 删除会话级联删除消息。
- **测试**：并发插入不重复 seq；重启后数据仍在；删除会话后消息为 0。
- **验收**：T2.7 的持久化场景通过。
- **复杂度**：M。

### T2.5 Key 存储、脱敏与日志
- **目标**：实现 SecureStore 封装与安全日志。
- **前置依赖**：T2.1。
- **文件**：`src/services/secure/apiKeyStore.ts`、`src/utils/redact.ts`、`src/utils/logger.ts`。
- **步骤**：
  1. `apiKeyStore`：`saveApiKey`、`readApiKey`、`hasApiKey`、`deleteApiKey`；可访问性 `WHEN_UNLOCKED_THIS_DEVICE_ONLY`。
  2. `redact`：按 08 第 5.2 节实现并测试。
  3. `logger`：唯一允许 `console` 的文件；生产静默；所有字符串先脱敏。
  4. 增加 ESLint 规则或脚本检查其它文件不得直接 `console.*`（可选）。
- **测试**：保存/读取/删除；模拟器不可用时不崩溃；脱敏用例通过。
- **验收**：Key 不出现在 SQLite（全表搜索）；日志无 Key。
- **复杂度**：S。

### T2.6 首次启动初始化与恢复任务
- **目标**：完成默认设置、账本周期、启动恢复。
- **前置依赖**：T2.3、T2.4、T2.5。
- **文件**：`src/features/bootstrap.ts`、`src/features/budget/periods.ts`、`src/features/budget/recovery.ts`。
- **步骤**：
  1. 迁移已写入开发账本与默认设置；应用层再校验缺失项。
  2. `ensureRuntimePeriod(now)`：按北京时间创建当月周期，额度取设置。
  3. 启动恢复：`streaming` 消息改 stopped；过期预留结转（P4 完整实现，P2 先留接口）。
  4. 清理过期临时记忆（P5 实现）。
- **测试**：空库首次启动后设置齐全；跨月创建新周期；重复调用不重复插入。
- **验收**：首次启动可进入首页；账本周期存在。
- **复杂度**：M。

### T2.7 最小会话闭环与 P2 门禁
- **目标**：不接模型，能创建会话、写入用户消息、重启后仍在。
- **前置依赖**：T2.4、T2.6。
- **文件**：`app/(tabs)/index.tsx`、`app/chat/[id].tsx`、`src/features/chat/useChatSession.ts`（最小版）。
- **步骤**：
  1. 首页读取会话列表，空态可新建。
  2. 聊天页加载消息与输入框；发送后写入用户消息（不请求模型），显示“模型接入将在 P3 完成”的提示。
  3. 助手消息占位行（可选）不创建。
  4. 杀进程重启验证数据仍在。
  5. 运行 P2 门禁，更新 CHANGELOG，提交 `P2: SQLite 与 SecureStore`。
- **测试**：09 的 DB1–DB7 中可在 P2 执行的部分。
- **验收**：重启后会话与消息仍在；Key 不在数据库；迁移不丢数据。
- **复杂度**：M。

---

## P3 模型接入与聊天闭环

### T3.1 类型、错误映射、估算与 SSE 解析（纯函数）
- **目标**：先把可测试的纯逻辑做完。
- **前置依赖**：T2.7。
- **文件**：`src/services/ai/errors.ts`、`estimateTokens.ts`、`openaiChat/sse.ts`、`requestBody.ts`、`usage.ts`、`finishReason.ts`、`models.ts`、`src/features/routing/classifyTask.ts`、`resolveRoute.ts`、`routeRules.ts`。
- **步骤**：
  1. 按 04 第 10 节实现 HTTP → ProviderError 映射。
  2. 实现 token 估算（04 第 9.1 节）。
  3. 实现 SSE 行解析器（输入 chunk 字符串，输出事件数组与剩余缓冲）。
  4. 实现请求体组装与 usage/finish_reason 解析。
  5. 实现任务分类与路由选择（04 第 7 节）。
- **测试**：09 第 3 节对应用例全部通过；覆盖率 ≥ 90%。
- **验收**：纯函数不依赖 React、expo-sqlite、网络。
- **复杂度**：M。

### T3.2 OpenAI-compatible 客户端
- **目标**：实现流式与非流式请求、超时、中止。
- **前置依赖**：T3.1。
- **文件**：`src/services/ai/openaiChat/client.ts`、`src/services/ai/timeouts.ts`、`providerFactory.ts`。
- **步骤**：
  1. 显式 `import { fetch } from 'expo/fetch'`。
  2. 组装头部与请求体；禁止覆盖 Authorization。
  3. 使用 `AbortController` 合并外部 signal、首包超时、空闲超时、总超时。
  4. 读取 `response.body.getReader()`，用 `TextDecoder` 解码，交给 SSE 解析器。
  5. 非流式分支解析 JSON。
  6. 保证中止时 `reader.cancel()`，返回已收到内容。
- **测试**：Mock fetch 覆盖成功、401、429、500、超时、中止、半行、断流。
- **验收**：停止到取消 ≤ 200 ms（Node 模拟与真机各一次）。
- **复杂度**：L。

### T3.3 服务商预设、连通性测试与模型探测
- **目标**：支持 DeepSeek / OpenAI / 自定义服务商的配置与探测。
- **前置依赖**：T3.2。
- **文件**：`src/features/models/presets.ts`、`providerService.ts`、`probeModels.ts`、`modelService.ts`、`priceService.ts`（基础取价）。
- **步骤**：
  1. 预设：DeepSeek 地址 `https://api.deepseek.com`、默认路径、能力、峰谷规则；OpenAI 地址待验证；自定义空。
  2. LongCat、OpenCode Go 等不内置预设，统一走 `custom`；模型 ID、路径、能力、价格全部由用户填写并测试。
  3. `testConnection` 调用 `{baseUrl}{models_path}`，超时 10 秒，写入 health 字段；`supports_models_endpoint = 0` 时跳过并提示手动录入。
  4. `probeModels` 解析 `data[]` 的 id、context_window、max_output_tokens、effort。
  5. 导入模型：`enabled = 0`，角色为空，价格未设置，`thinking_mode = disabled`。
- **测试**：Mock `/models` 成功/404；超时；字段缺失。
- **验收**：服务商页可测试连接并导入模型；不写入任何模型 ID 常量。
- **复杂度**：M。

### T3.4 MockProvider 与测试夹具
- **目标**：在不联网的情况下覆盖全部流式与错误场景。
- **前置依赖**：T3.2。
- **文件**：`src/services/ai/mockProvider.ts`、`tests/fixtures/sse/*`、`tools/mock-openai/*`（可选）。
- **步骤**：
  1. 实现 09 第 5.1 节的全部场景。
  2. 支持按脚本逐块返回、延迟、错误、usage 有无。
  3. 本地 HTTP Mock 服务实现 `/chat/completions` 与 `/models`（可选）。
- **测试**：每个场景一个测试；中止场景不悬挂。
- **验收**：P3 的集成测试全部基于 Mock 通过。
- **复杂度**：M。

### T3.5 服务商与模型管理界面
- **目标**：用户能录入 Key、添加模型、设置角色与价格基础信息。
- **前置依赖**：T3.3、T2.5。
- **文件**：`app/models/index.tsx`、`app/models/provider/[id].tsx`、`app/models/model/[id].tsx`、`src/components/ui/*`。
- **步骤**：
  1. 服务商列表、添加、编辑、删除、测试连接。
  2. Key 安全输入与“已保存（末四位）”。
  3. 服务商高级项：对话路径、模型列表路径、流式、usage、流式 usage、模型列表开关；路径必须以 `/` 开头。
  4. 模型列表、探测导入、启用开关、角色选择、`max_tokens` 字段、thinking 模式、temperature 开关。
  5. 默认模型选择与“价格上限”说明。
  6. 价格表单（P4 完成峰谷与完整校验，P3 先支持 all_day）。
- **测试**：真机走查；Base URL 校验；Key 不显示完整值。
- **验收**：能完成“添加 DeepSeek → 输入 Key → 探测模型 → 启用一个模型”的流程。
- **复杂度**：L。

### T3.6 聊天页闭环
- **目标**：发送、流式渲染、停止、重生成、复制。
- **前置依赖**：T3.2、T3.4、T3.5。
- **文件**：`app/chat/[id].tsx`、`src/features/chat/sendMessage.ts`、`regenerate.ts`、`stopGeneration.ts`、`buildContext.ts`、`src/stores/chatStore.ts`、`src/components/chat/*`。
- **步骤**：
  1. 发送：写用户消息 → 取模型（暂时手动）→ 调 Mock/真实 Provider → 流式更新 → 写助手消息。
  2. 流式缓冲用 ref + `requestAnimationFrame` 批量刷新。
  3. 停止按钮调用 abort；消息 stopped。
  4. 重新生成：二次确认后删除旧助手消息，重新请求。
  5. 长按复制、删除单条消息。
  6. Markdown 渲染（先接 `react-native-markdown-display`，验证失败则替换）。
- **测试**：Mock 成功、无 usage、401、断流、中止；界面状态正确。
- **验收**：Mock 下完整闭环；不调用真实 API。
- **复杂度**：L。

### T3.7 错误提示、手动重试与真实冒烟（需批准）
- **目标**：完成错误处理与一次真实接口验证。
- **前置依赖**：T3.6；**真实冒烟还依赖 T4.3、T4.4 完成**。
- **文件**：`src/features/chat/sendMessage.ts`、`src/components/chat/ErrorBanner.tsx`、`docs/CHANGELOG.md`。
- **步骤**：
  1. **不实现自动重试**：`NETWORK_ERROR` 的 `retryable = false`，按预留额保守结算。
  2. 错误码映射到界面动作（401 去更新 Key、402 去充值等）；网络错误提供“手动重试”按钮。
  3. 手动重试作为新请求：重新门禁、新预留、新流水，`attempt_no = 1`。
  4. 发送前疑似 Key 检查。
  5. 在 P4 完成后，经用户批准，用 `deepseek-flash`、`max_tokens = 32` 做一次冒烟。
  6. 记录实际 token 与估算偏差。
- **测试**：网络错误不自动重试；手动重试产生两条独立流水；真实冒烟成功。
- **验收**：错误提示可执行；真实调用仅 1 次且记录在开发账本；本地费用不低于可能实际费用。
- **复杂度**：M。

### T3.8 P3 门禁与提交
- **目标**：完成 P3 验收。
- **前置依赖**：T3.7。
- **文件**：`docs/CHANGELOG.md`。
- **步骤**：运行 09 的 P3 门禁；真机走查；记录遗留；提交 `P3: Provider 接入 OpenAI-compatible 流式`。
- **测试**：Mock 全场景、自定义 Provider 路径与能力回退（无 `/models`、无 SSE、无 usage）、停止 200 ms、错误映射。
- **验收**：P3 门禁通过；真实冒烟记录（若 P4 未完成则标注延后）。
- **复杂度**：S。

---

## P4 成本中心

### T4.1 价格管理与峰谷
- **目标**：完整的价格录入、版本化、峰谷取价。
- **前置依赖**：T3.3。
- **文件**：`src/features/models/priceService.ts`、`src/utils/time.ts`、`app/models/model/[id].tsx`、价格表单组件。
- **步骤**：
  1. 实现 `resolveTimeBand`（北京时间、星期、时段）。
  2. 实现 `latestForBand`、`maxBandRates`、`PriceSnapshot` 组装。
  3. 价格表单：时段、币种、输入/缓存/输出、生效时间、来源与备注。
  4. 改价只插新行；列表显示历史版本。
  5. 无价模型不可启用；界面提示。
- **测试**：峰谷边界（08:59/09:00/12:00/13:59/14:00/18:00）、周末、无规则、缺时段。
- **验收**：同一模型可配置峰谷两套价格；取价正确。
- **复杂度**：M。

### T4.2 预算周期与统计查询
- **目标**：周期创建、已花/在途/估算查询。
- **前置依赖**：T4.1、T2.6。
- **文件**：`src/features/budget/periods.ts`、`statusQueries.ts`、`repositories/usageRepo.ts`、`budgetRepo.ts`。
- **步骤**：
  1. 实现 `ensureRuntimePeriod`（INSERT OR IGNORE）。
  2. 实现 03 第 8.1–8.5 节的查询。
  3. 实现今日、本期、按模型、近 30 天趋势。
  4. 所有时间边界由调用方传入。
- **测试**：跨月、闰年、空数据、作废排除、估算单独统计。
- **验收**：查询结果与手算一致；性能 < 50 ms（1000 条流水）。
- **复杂度**：M。

### T4.3 预算门禁 authorize
- **目标**：实现 06 第 6 节的全部决策与原子预留。
- **前置依赖**：T4.2。
- **文件**：`src/features/budget/gate.ts`、`levels.ts`、`src/utils/asyncLock.ts`。
- **步骤**：
  1. 实现 10 步决策流程。
  2. 计算预留（最高费率、无缓存、20% 余量）。
  3. 在独占事务内读取与插入；显式校验外键引用。
  4. 实现 80% 手动确认、90% 逐次确认、100% 停止。
  5. 实现输出上限缩小与 256 下限。
  6. 实现 override 查询。
- **测试**：B3、B6–B10、B14；并发 10 个请求。
- **验收**：并发不穿透；拦截文案含账本与差额。
- **复杂度**：L。

### T4.4 结算与启动恢复
- **目标**：结算幂等、崩溃恢复、预留释放。
- **前置依赖**：T4.3。
- **文件**：`src/features/budget/settle.ts`、`recovery.ts`。
- **步骤**：
  1. 结算事务：读预留 → 计算 → 写流水（id = `u_<reservationId>`）→ 删除预留。
  2. 结算矩阵（06 第 8.2 节）。
  3. 启动恢复：过期预留结转 interrupted，幂等。
  4. 消息 streaming → stopped。
- **测试**：B4、B5；重复结算不重复计费；中止与失败场景。
- **验收**：每次请求恰好一条流水；崩溃后预算不减少。
- **复杂度**：M。

### T4.5 手动登记与作废
- **目标**：开发工具 API 费用可手动记录。
- **前置依赖**：T4.2。
- **文件**：`src/features/budget/manualLedger.ts`、`src/components/budget/ManualEntrySheet.tsx`。
- **步骤**：
  1. 表单：账本、金额、币种、汇率、标签、备注、时间。
  2. 写入流水（manual / manual / success）。
  3. 作废：写 `voided_at`，不删除。
  4. 流水页区分自动与手动。
- **测试**：B12；作废后预算恢复；不能作废自动流水。
- **验收**：开发账本可准确反映外部 API 费用；与运行账本不混算。
- **复杂度**：S。

### T4.6 成本中心与流水页
- **目标**：实现 07 第 5.7–5.8 节。
- **前置依赖**：T4.2、T4.5。
- **文件**：`app/(tabs)/budget.tsx`、`app/ledger.tsx`、`src/components/budget/*`。
- **步骤**：
  1. 账本切换、主卡片、进度条、估算与在途。
  2. 统计行、趋势柱、分模型占比。
  3. 流水明细、展开详情、作废。
  4. 调整本月额度、临时解除 80%。
  5. 口径说明折叠区。
- **测试**：U4；深浅色；空态。
- **验收**：金额与查询一致；估算/手动标签清晰。
- **复杂度**：L。

### T4.7 P4 门禁与提交
- **目标**：完成 P4 验收。
- **前置依赖**：T4.6。
- **文件**：`docs/CHANGELOG.md`。
- **步骤**：运行 B1–B14、C1–C10；真机并发测试；记录；提交 `P4: 成本中心与预算门禁`。
- **测试**：09 的 P4 门禁。
- **验收**：每次请求有流水；并发不越预算；拦截可解释。
- **复杂度**：S。

---

## P5 长期记忆

### T5.1 记忆仓储与检索
- **目标**：实现 memories / candidates 的 CRUD 与 FTS。
- **前置依赖**：T4.7。
- **文件**：`repositories/memoriesRepo.ts`、`candidatesRepo.ts`。
- **步骤**：
  1. CRUD、按类型/重要性排序、分页。
  2. 精确键查询、槽位查询。
  3. FTS MATCH（≥ 3 字）与 LIKE（< 3 字）。
  4. 访问计数批量更新。
- **测试**：M7；CRUD 往返；FTS 更新/删除同步。
- **验收**：1000 条记忆检索 < 30 ms。
- **复杂度**：M。

### T5.2 归一化、去重、提取、评分（纯函数）
- **目标**：完成 05 第 4–8 节的可测试逻辑。
- **前置依赖**：T5.1。
- **文件**：`features/memory/normalize.ts`、`rules.ts`、`slots.ts`、`extract.ts`、`dedupe.ts`、`score.ts`。
- **步骤**：
  1. 归一化与二元组 Jaccard。
  2. 过滤规则（密钥、手机号、邮箱、问句、代码块）。
  3. R01–R12 规则表。
  4. 去重与冲突判定。
  5. 重要性评分。
- **测试**：09 第 3 节记忆用例；100 条语料；M4、M5。
- **验收**：精确率 ≥ 0.9、召回率 ≥ 0.6；敏感信息 0 命中。
- **复杂度**：L。

### T5.3 候选生命周期与冲突处理
- **目标**：候选确认、拒绝、合并、自动保存、撤销。
- **前置依赖**：T5.2。
- **文件**：`features/memory/lifecycle.ts`、`conflict.ts`。
- **步骤**：
  1. 状态机（05 第 10 节）。
  2. 保存：写 memories，更新候选。
  3. 拒绝与抑制期。
  4. 冲突三选项。
  5. 自动保存（置信度 ≥ 0.9）与撤销。
- **测试**：M2、M3、M8。
- **验收**：每次操作后候选与记忆状态一致。
- **复杂度**：M。

### T5.4 检索注入与会话级开关
- **目标**：把记忆注入 system，并尊重开关。
- **前置依赖**：T5.3、T3.6。
- **文件**：`features/memory/retrieve.ts`、`features/chat/buildContext.ts`。
- **步骤**：
  1. 实现 05 第 9 节检索与打分。
  2. 常驻 + 查询命中 + 最近更新。
  3. 条数与 token 上限。
  4. 会话 `memory_mode = off` 时不提取不注入。
  5. 对话结束后异步提取。
- **测试**：M6、M9；注入格式；截断。
- **验收**：注入不超过上限；无记忆时不多出空块。
- **复杂度**：M。

### T5.5 记忆中心界面
- **目标**：实现 07 第 5.6 节。
- **前置依赖**：T5.3、T5.4。
- **文件**：`app/(tabs)/memory.tsx`、`src/components/memory/*`。
- **步骤**：
  1. 分段、搜索、列表、详情 Sheet。
  2. 候选与冲突卡片。
  3. 手动添加、编辑、删除。
  4. 撤销自动保存。
  5. 记忆设置入口。
- **测试**：M1、M10；深浅色；空态。
- **验收**：全部操作可用；来源可追溯。
- **复杂度**：L。

### T5.6 P5 门禁与提交
- **目标**：完成 P5 验收。
- **前置依赖**：T5.5。
- **文件**：`docs/CHANGELOG.md`。
- **步骤**：运行 M1–M10；真机走查；记录；提交 `P5: 长期记忆引擎`。
- **测试**：09 的 P5 门禁。
- **验收**：记忆可增删改查、去重、冲突、注入上限、中文检索。
- **复杂度**：S。

---

## P6 体验优化、备份与安全

### T6.1 流式渲染性能
- **目标**：达到 55 fps 以上，停止 ≤ 200 ms。
- **前置依赖**：T5.6。
- **文件**：`src/components/chat/MessageBubble.tsx`、`StreamCursor.tsx`、`src/stores/chatStore.ts`。
- **步骤**：
  1. rAF 批量刷新；段落级 memo。
  2. 长消息分段渲染。
  3. 列表优化（keyExtractor、getItemLayout、removeClippedSubviews）。
  4. 真机录屏与 Performance Monitor 记录。
- **测试**：U5、U6。
- **验收**：实测帧率 ≥ 55 fps；停止 ≤ 200 ms。
- **复杂度**：M。

### T6.2 深浅色、Dynamic Type、可访问性
- **目标**：完成 07 第 9 节。
- **前置依赖**：T5.5。
- **文件**：全部页面与组件。
- **步骤**：
  1. 逐页检查语义 token。
  2. 最大字号走查与修复。
  3. VoiceOver 标签与金额读法。
  4. Reduce Motion。
- **测试**：U1、U2、U9。
- **验收**：无写死颜色；最大字号不破版；VoiceOver 可用。
- **复杂度**：M。

### T6.3 备份导出与加密
- **目标**：实现 08 第 6 节。
- **前置依赖**：T4.4、T5.5。
- **文件**：`features/backup/exportBackup.ts`、`format.ts`、`manifest.ts`、`services/crypto/*`、`services/files/backupFiles.ts`、`app/backup.tsx`。
- **步骤**：
  1. 按表导出 JSON，排除运行时表与 FTS。
  2. 计算 SHA-256 与 counts。
  3. PBKDF2 + AES-256-GCM 封装（Magic、迭代次数、salt、IV、tag）。
  4. 写入临时文件，调用系统分享。
  5. **默认加密**；明文导出必须主动选择并勾选风险确认，未勾选时禁用导出。
- **测试**：S2；加密/明文往返；错误口令。
- **验收**：导出文件可被自己的导入流程读取；Key 不在文件中。
- **复杂度**：L。

### T6.4 备份恢复与账本合并
- **目标**：实现 03 第 12 节与 08 第 6.3 节。
- **前置依赖**：T6.3。
- **文件**：`features/backup/importBackup.ts`、`app/backup.tsx`。
- **步骤**：
  1. 校验 Magic/迭代次数/解密/JSON/SHA/counts/表白名单。
  2. 恢复前 `VACUUM INTO` 安全备份。
  3. 单事务清空业务表（外键逆序）→ 导入（正序）→ 账本 `INSERT OR IGNORE` → 重建 FTS。
  4. 失败回滚；提示 Key 需要重录。
- **测试**：I10、S7；旧备份不减少已花金额。
- **验收**：导出 → 清空 → 恢复后表计数、消息、记忆、账本一致。
- **复杂度**：L。

### T6.5 安全加固
- **目标**：完成 08 剩余项。
- **前置依赖**：T6.4。
- **文件**：`scripts/check-secrets.mjs`、`app.json`、`app/_layout.tsx`。
- **步骤**：
  1. `.gitignore` 完整。
  2. 密钥扫描脚本与提交前检查。
  3. 后台遮罩（`AppState`）。
  4. `usesNonExemptEncryption: false`。
  5. 清空数据流程（删库、删备份、删 Key）。
- **测试**：S1–S12。
- **验收**：安全清单全过；清空后无残留。
- **复杂度**：M。

### T6.6 P6 门禁与提交
- **目标**：完成 P6 验收。
- **前置依赖**：T6.5。
- **文件**：`docs/CHANGELOG.md`。
- **步骤**：运行 U1–U10、S1–S12、备份恢复全流程；记录性能实测；提交 `P6: 体验优化与备份恢复`。
- **测试**：09 的 P6 门禁。
- **验收**：全部通过或有明确记录的遗留。
- **复杂度**：S。

---

## P7 独立安装与稳定性

### T7.1 签名方案确认
- **目标**：确定 EAS Build + 免费证书 / AltStore / 本地 Mac 中的一种。
- **前置依赖**：T6.6。
- **文件**：`docs/DEVELOPMENT.md`、`eas.json`。
- **步骤**：
  1. 核实 EAS 免费账号是否支持 iOS 真机 internal distribution（**待验证**）。
  2. 确认 Bundle ID（首次构建后不可更改）。
  3. 配置 `eas.json`（不含密钥）。
  4. 记录重签周期与操作步骤。
- **测试**：`eas build:configure` 成功。
- **验收**：签名路径明确，成本与有效期记录。
- **复杂度**：M。

### T7.2 构建与安装
- **目标**：把 App 装到个人 iPhone。
- **前置依赖**：T7.1。
- **文件**：`eas.json`、`app.json`。
- **步骤**：
  1. `eas build --platform ios --profile preview`。
  2. 安装到 iPhone，信任证书。
  3. 首次启动、权限、数据库迁移验证。
  4. 记录安装链接与版本。
- **测试**：独立安装后可运行，不依赖开发机。
- **验收**：桌面图标可启动；数据在本地。
- **复杂度**：M。

### T7.3 72 小时稳定性
- **目标**：验证长期运行与数据持久。
- **前置依赖**：T7.2。
- **文件**：`docs/CHANGELOG.md`。
- **步骤**：
  1. 连续使用 72 小时，覆盖锁屏、切换网络、杀进程、低电量。
  2. 记录崩溃、卡顿、内存、数据库错误。
  3. 检查流水与预算是否一致。
- **测试**：无崩溃；数据完整；预算无穿透。
- **验收**：72 小时记录完整。
- **复杂度**：L（主要是等待与观察）。

### T7.4 收尾与打标签
- **目标**：完成 V1.0 交付。
- **前置依赖**：T7.3。
- **文件**：`README.md`、`docs/CHANGELOG.md`、`docs/DEVELOPMENT.md`。
- **步骤**：
  1. 更新 README 的当前状态与使用说明。
  2. 写入 P7 验收记录与遗留问题。
  3. Git 打标签 `v1.0.0`。
  4. 导出加密备份，验证可恢复。
- **测试**：全套门禁最后一次运行。
- **验收**：文档、代码、构建、备份四者一致。
- **复杂度**：S。

---

## 依赖关系图

```mermaid
flowchart LR
  P1["P1 工程骨架"] --> P2["P2 数据库与存储"]
  P2 --> P3["P3 模型接入（Mock）"]
  P3 --> P4["P4 成本中心"]
  P4 --> P3R["P3 真实冒烟（需批准）"]
  P4 --> P5["P5 长期记忆"]
  P5 --> P6["P6 体验与备份"]
  P6 --> P7["P7 独立安装"]
```

**关键路径**：P1 → P2 → P3（Mock）→ P4 → P5 → P6 → P7。任何阶段未通过门禁，不进入下一阶段。

---


<!-- ===== FILE: docs/spec/11-第一阶段实施指令.md ===== -->

# 11 第一阶段实施指令（P1）

> 执行对象：OpenCode + DeepSeek，或其它具备文件读写能力的编程工具。
> 本文件只覆盖 **P1 基础工程**。不要提前实现数据库、Provider、预算或记忆业务。
> 项目根目录：`D:\JarvisAI`。已有文件：`README.md`、`docs/`。**禁止覆盖或删除**.

---

## 0. 开始前必读

按顺序阅读：

1. `docs/PROJECT.md`：产品范围与工程红线。
2. `docs/spec/README.md`：文档索引与优先级。
3. `docs/spec/01-项目总体架构设计.md`：技术选型与分层。
4. `docs/spec/02-工程目录结构.md`：目录与依赖规则。
5. `docs/spec/07-UI页面与交互规范.md` 第 1–3 节：主题与导航。
6. `docs/spec/09-测试方案.md` 第 2、8.1、10 节：P1 测试与门禁。
7. `docs/spec/12-技术风险与待确认事项.md`：未核实信息，不得当作事实。

**开工前必须向用户确认的三件事**：

1. iPhone 上 Expo Go **实际支持的 SDK 版本**。SDK 58 只是候选，不得预设一定可用。
2. 是否允许在 `D:\JarvisAI` 初始化 Git 仓库并提交。
3. 脚手架文件复制清单（哪些文件会新增/覆盖）。

---

## 1. 目标与边界

### 1.1 P1 要完成

- Expo + TypeScript + Expo Router 工程可启动。
- 四个 Tab（对话、记忆、成本、设置）可导航。
- 主题 token 与基础组件可用，深浅色正常。
- TypeScript 严格模式 0 error。
- Jest 可运行。
- iPhone 真机 Expo Go 可打开。
- Git 首次提交。
- `docs/CHANGELOG.md` 记录 P1 实测。

### 1.2 P1 不做

- 不建数据库，不写迁移，不接 SecureStore。
- 不接任何模型 API，不写 Provider，不发网络请求。
- 不实现预算、记忆、备份。
- 不升级 Expo SDK，不引入 UI 组件库。
- 不删除或改写 `README.md`、`docs/` 下已有文档。
- 不写入任何真实 API Key。

---

## 2. 环境预检

在 `D:\JarvisAI` 打开 PowerShell，依次执行并记录输出：

```powershell
node -v
npm -v
git --version
npx expo --version
Get-Location
Get-ChildItem -Force
```

期望（2026-11-09 实测，可能变化）：

| 项目 | 实测值 | 要求 |
|---|---|---|
| Node | v24.19.0 | ≥ 22.13（Expo 58 要求 ^22.13 / ^24.3 / ≥26） |
| npm | 11.17.0 | ≥ 10 |
| Git | 2.55.0.windows.5 | 已安装 |
| Expo CLI | 未在本机项目内实测 | P1 时记录实际值 |

**如果 Node 不满足**：先安装 Node 24 LTS，不要用 Node 18。

**如果 Expo Go 不支持 SDK 58**：停止，向用户报告，改用 Expo Go 支持的最新稳定 SDK，并更新 `docs/DEVELOPMENT.md`。不要擅自降级或升级，也不要继续使用 `latest` 模板。

**版本锁定门槛**：在确认 Expo Go 的 SDK 版本之前，**不得执行步骤 1 的脚手架命令**。

---

## 3. 执行步骤

### 步骤 1：生成脚手架（临时目录，不直接覆盖项目）

**先决条件**：已记录 Expo Go 支持的 SDK，并在 `docs/DEVELOPMENT.md` 写明目标版本。以下命令只有在 `create-expo-app@latest` 生成的 SDK 与目标版本一致时才允许执行。

```powershell
# 仅在 create-expo-app@latest 生成的 SDK 与已确认的 Expo Go SDK 一致时执行
$temp = Join-Path $env:TEMP "jarvis-scaffold"
if (Test-Path $temp) { Remove-Item -Recurse -Force $temp }
npx create-expo-app@latest $temp --template blank-typescript --no-install
Get-Content "$temp\package.json" | Select-String '"expo"'
Get-ChildItem $temp -Force
```

**STOP 条件**：如果生成的 `expo` 版本与已确认的 Expo Go SDK 不一致，停止，不复制、不安装、不继续。向用户报告实际版本与目标版本，由用户确认使用哪个官方模板/命令。**不要自行猜测模板标签，不要盲目降级或升级。**

> 如果当前 `create-expo-app` 不支持 `--no-install`，先生成再删除 `$temp\node_modules`，不要把它复制进项目根目录。

要求：

- 记录模板生成的 Expo SDK 版本（查看 `$temp\package.json` 的 `expo`）。
- 如果模板已包含 `expo-router`，跳过手动安装；否则按 Expo Router 官方安装文档补齐。
- 不要在这个阶段 `npm install` 到项目根目录。
- 版本锁定后必须提交 `package.json` 与 `package-lock.json`。

### 步骤 2：列出复制清单并请用户确认

```powershell
$temp = Join-Path $env:TEMP "jarvis-scaffold"
Get-ChildItem $temp -Recurse -File | Where-Object {
  $_.FullName -notmatch '\\node_modules\\' -and
  $_.Name -ne 'README.md'
} | Select-Object -ExpandProperty FullName
```

复制规则：

| 来源 | 目标 | 规则 |
|---|---|---|
| `$temp\package.json` | `D:\JarvisAI\package.json` | 合并脚本与 main，不覆盖已有同名业务配置（当前不存在） |
| `$temp\app.json` | `D:\JarvisAI\app.json` | 按第 4 节修改 |
| `$temp\tsconfig.json` | `D:\JarvisAI\tsconfig.json` | 按第 4 节修改 |
| `$temp\babel.config.js` | `D:\JarvisAI\babel.config.js` | 保留模板内容 |
| `$temp\App.tsx` / `index.ts` | — | 使用 Expo Router 后不需要，跳过 |
| `$temp\assets\*` | `D:\JarvisAI\assets\` | 保留 |
| `$temp\.gitignore` | `D:\JarvisAI\.gitignore` | 合并 08 第 8.1 节规则 |
| `$temp\README.md` | — | **跳过** |
| `$temp\docs\` | — | **跳过** |

使用 `robocopy` 时注意：退出码 0–7 都表示成功，8 及以上才是失败。

### 步骤 3：安装依赖

在 `D:\JarvisAI`：

```powershell
npm install
npx expo install expo-router react-native-safe-area-context react-native-screens expo-linking expo-constants expo-status-bar
npx expo install expo-sqlite expo-secure-store expo-file-system expo-crypto expo-clipboard
npx expo install expo-symbols expo-font
npx expo install zustand
npm install @noble/hashes
npm install --save-dev jest-expo jest @types/jest @testing-library/react-native
```

**说明**：

- 统一使用 `npx expo install` 安装 Expo 相关包，由 Expo 选择与当前 SDK 兼容的版本。
- 不安装 `react-native-svg`、UI 组件库、axios、redux。
- `@noble/hashes` 在 P1 只是先装好，P6 备份加密才使用；如果希望减少 P1 体积，可以延后到 P6，但必须在 `docs/DEVELOPMENT.md` 登记。
- 安装后把实际版本写入 `docs/DEVELOPMENT.md` 的依赖表。

### 步骤 4：配置 `package.json`

需要包含：

```json
{
  "main": "expo-router/entry",
  "scripts": {
    "start": "expo start",
    "ios": "expo start --ios",
    "android": "expo start --android",
    "tsc": "tsc --noEmit",
    "test": "jest --runInBand",
    "lint": "expo lint"
  }
}
```

### 步骤 5：配置 `app.json`

```json
{
  "expo": {
    "name": "JarvisAI",
    "slug": "jarvisai",
    "scheme": "jarvisai",
    "version": "1.0.0",
    "orientation": "portrait",
    "userInterfaceStyle": "automatic",
    "newArchEnabled": true,
    "ios": {
      "supportsTablet": false,
      "bundleIdentifier": "com.example.jarvisai",
      "config": { "usesNonExemptEncryption": false }
    },
    "plugins": [
      "expo-router",
      ["expo-sqlite", { "enableFTS": true }]
    ],
    "experiments": { "typedRoutes": true }
  }
}
```

注意：

- `bundleIdentifier` 先用占位，P7 前确定后不可更改。
- 不添加 `NSFaceIDUsageDescription`，因为 P1 不使用 Face ID；P7 如启用应用锁再加。
- **不添加 `expo-secure-store` 插件**：基础 Keychain 读写不需要它；P7 如启用 Face ID 或 Android 备份配置再加。这样可以避免 P1 自动生成 Face ID 权限说明。
- 不开启 `UIFileSharingEnabled`。

### 步骤 6：配置 `tsconfig.json`

```json
{
  "extends": "expo/tsconfig.base",
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "exactOptionalPropertyTypes": false,
    "baseUrl": ".",
    "paths": { "@/*": ["src/*"] }
  },
  "include": ["**/*.ts", "**/*.tsx", ".expo/types/**/*.ts", "expo-env.d.ts"]
}
```

### 步骤 7：配置 Jest

`jest.config.js`：

```js
module.exports = {
  preset: 'jest-expo',
  testPathIgnorePatterns: ['/node_modules/', '/tools/', '/docs/'],
  setupFilesAfterEnv: ['@testing-library/react-native/extend-expect'],
};
```

先放一个最小测试 `tests/unit/smoke.test.ts`，确认 Jest 能运行。

### 步骤 8：创建目录骨架

按 02 第 1 节创建目录。P1 只创建实际用到的文件，不创建空目录占位（Git 不跟踪空目录）。至少需要：

```
app/_layout.tsx
app/+not-found.tsx
app/(tabs)/_layout.tsx
app/(tabs)/index.tsx
app/(tabs)/memory.tsx
app/(tabs)/budget.tsx
app/(tabs)/settings.tsx
app/chat/[id].tsx
src/components/ui/*
src/constants/theme.ts
src/hooks/useColorTheme.ts
src/types/jarvis-contracts.d.ts   ← 从 docs/spec/contracts 复制
src/utils/logger.ts
src/utils/redact.ts
tests/unit/smoke.test.ts
```

### 步骤 9：实现主题与基础组件

按 07 第 2 节实现 `theme.ts`：

- 只定义语义 token，不写死颜色到组件。
- 浅色/深色各一套。
- 字号、间距、圆角常量。
- `useColorTheme` 跟随系统，并提供设置覆盖接口（P1 可先只读系统）。

基础组件至少实现：

- `Screen`：安全区 + 背景 + 可选大标题。
- `Card`、`GroupedSection`、`Row`。
- `Banner`（info / warning / danger / success）。
- `EmptyState`。
- `SegmentedControl`。
- `ProgressBar`。

### 步骤 10：实现路由骨架

- 根 `app/_layout.tsx`：Stack + 主题 + StatusBar。P1 不做数据库初始化。
- `app/(tabs)/_layout.tsx`：四个 Tab，图标优先 `expo-symbols`；若 Expo Go 不支持，改用 `@expo/vector-icons`。
- 四个 Tab 页：标题、空态、一个主操作按钮。不要放假数据。
- `app/chat/[id].tsx`：标题“对话”，显示“模型接入将在 P3 完成”。
- `app/models/index.tsx`、`app/ledger.tsx`、`app/backup.tsx`、`app/recovery.tsx`：占位页，保证路由可解析。
- 首页“新建对话”按钮跳转 `/chat/new`。

### 步骤 11：复制类型契约

```powershell
New-Item -ItemType Directory -Force -Path D:\JarvisAI\src\types | Out-Null
Copy-Item D:\JarvisAI\docs\spec\contracts\jarvis-contracts.d.ts D:\JarvisAI\src\types\jarvis-contracts.d.ts
```

复制后**不要修改内容**。如果必须改，先改 `docs/spec/contracts` 并重新验证。

### 步骤 12：运行测试

```powershell
npx tsc --noEmit
npx expo-doctor
npx jest --runInBand
npx expo start --clear
```

要求：

- `tsc` 0 error。
- `expo-doctor` 无 error；warning 记录。
- Jest 至少 1 个测试通过。
- Expo 启动后二维码出现。

### 步骤 13：iPhone 真机验收

1. iPhone 与电脑同一 Wi-Fi。
2. 相机扫码，在 Expo Go 打开。
3. 走查：
   - 四个 Tab 可切换。
   - 深浅色切换（系统设置）。
   - Dynamic Type 最大字号不破版。
   - 返回手势正常。
   - 无红屏、无黄色警告（允许无害 warning，记录）。
4. 记录 iPhone 型号、iOS 版本、Expo Go 版本。

### 步骤 14：更新文档与提交

在 `docs/CHANGELOG.md` 追加 P1 记录，必须包含实测输出，不允许只写“已完成”。

```powershell
git init
git add -A
git status
git commit -m "P1: 初始化 Expo + TypeScript 工程"
```

提交前检查：

- `git status` 中没有 `*.db`、`.env`、备份文件、证书。
- 没有真实 API Key。
- `package.json` 与 `package-lock.json` 已包含在提交中，版本与锁定记录一致。
- `docs/` 与 `README.md` 的原有内容仍在。

---

## 4. 文件级要求

| 文件 | P1 必须包含 | 不允许 |
|---|---|---|
| `app/_layout.tsx` | Stack、主题、StatusBar | 数据库、网络请求 |
| `app/(tabs)/_layout.tsx` | 四个 Tab、图标、标题 | 业务数据 |
| `app/(tabs)/index.tsx` | 标题、空态、新建按钮 | 假会话数据 |
| `app/(tabs)/memory.tsx` | 标题、空态 | 记忆逻辑 |
| `app/(tabs)/budget.tsx` | 标题、空态 | 金额假数据 |
| `app/(tabs)/settings.tsx` | 分组占位：模型、外观、数据、关于 | 真实设置读写 |
| `app/chat/[id].tsx` | 标题、输入框占位、提示 | Provider 调用 |
| `src/constants/theme.ts` | 07 第 2 节全部 token | 组件内写死颜色 |
| `src/components/ui/*` | 基础组件 | 业务组件 |
| `src/types/jarvis-contracts.d.ts` | 与 docs/spec 一致 | 手改 |
| `src/utils/logger.ts` | 唯一 console 入口 | 生产输出 |
| `src/utils/redact.ts` | 08 第 5.2 节 | — |
| `.gitignore` | 08 第 8.1 节 | 漏掉 `*.db`、备份 |

---

## 5. 验收清单

- [ ] `node -v` 满足已锁定 SDK 的 Node 要求。
- [ ] Expo Go 实际支持的 SDK 已记录，工程 SDK 与其一致。
- [ ] `package.json` 与 `package-lock.json` 已提交，版本号与锁定记录一致。
- [ ] `npx tsc --noEmit` 0 error。
- [ ] `npx expo-doctor` 无 error。
- [ ] `npx jest --runInBand` 通过。
- [ ] `npx expo start --clear` 可启动。
- [ ] iPhone 真机可打开。
- [ ] 四个 Tab 可切换。
- [ ] 深浅色正常。
- [ ] Dynamic Type 最大字号不破版。
- [ ] `README.md` 与 `docs/` 未被覆盖。
- [ ] 没有真实 API Key。
- [ ] Git 首次提交完成。
- [ ] `docs/CHANGELOG.md` 有 P1 实测记录。

---

## 6. 禁止事项

1. 不创建数据库、迁移、Repository。
2. 不实现 Provider、SSE、预算、记忆、备份。
3. 不调用真实 API。
4. 不写入真实 Key。
5. 不升级 Expo SDK。
6. 不引入 UI 组件库、axios、redux、SVG 库。
7. 不删除或改写 `README.md`、`docs/` 已有文件。
8. 不把未测试的功能描述为完成。
9. 不在 `app/` 中写业务逻辑。
10. 不使用 `any` 逃避类型。

---

## 7. 失败处理

| 情况 | 处理 |
|---|---|
| Expo Go 支持的 SDK 与 58 不一致 | 停止，报告用户；改用 Expo Go 支持的最新稳定 SDK，更新文档并重新确认模板，不盲目使用 latest |
| `npm install` 失败 | 检查网络与 npm 镜像；不要删除 `package-lock.json` 后盲目重装 |
| `tsc` 报错 | 逐条修复；禁止用 `// @ts-ignore` 除非有注释说明原因 |
| 真机打不开 | 先试 `--tunnel`；仍失败则记录网络环境，不要改代码 |
| 脚手架覆盖风险 | 停止复制，先列出清单请用户确认 |
| Git 已有仓库 | 先 `git status`，不要 `git init` 覆盖历史 |

---

## 8. 完成后的汇报格式

```markdown
## P1 实施报告

### 完成内容
- <逐项列出>

### 修改/新增文件
- <路径> —— <说明>

### 测试结果
- `npx tsc --noEmit` → <错误数>
- `npx expo-doctor` → <通过/警告>
- `npx jest --runInBand` → <通过/失败>
- 真机 → <型号、iOS、Expo Go 版本、结果>

### 未完成/遗留
- <问题 + 原因 + 计划>

### 下一步
- <P2 的第一个任务>
```

---

## 9. P1 完成后的下一步

进入 `10-分阶段开发任务清单.md` 的 **T2.1 数据库连接、写队列与 SqlDb 适配**。在开始 P2 前，先确认：

- P1 的门禁全部通过。
- `docs/DEVELOPMENT.md` 的版本表已更新。
- 用户已确认 Git 提交。
- 没有未提交的敏感文件。

---


<!-- ===== FILE: docs/spec/12-技术风险与待确认事项.md ===== -->

# 12 技术风险与待确认事项

> 状态：规格草案 v1.0.1（2026-11-09 第二轮修订）。
> 用途：让执行者知道哪些是事实、哪些是假设、哪些必须停下来问用户。
> 规则：标注【待验证】的内容不得在代码中当作事实；验证后必须更新本文档与相关文档。

---

## 1. 风险登记

| 编号 | 风险 | 概率 | 影响 | 触发信号 | 缓解措施 | 阶段 |
|---|---|---|---|---|---|---|
| R1 | iPhone 上的 Expo Go 不支持候选 SDK 58 | 中 | 阻断 P1 真机验收 | 扫码提示 SDK mismatch | 先确认 Expo Go 实际支持版本；锁定其支持的最新稳定 SDK；不盲目使用 latest | P1 |
| R2 | Expo Go 不包含 `expo-document-picker` / `expo-sharing` / `expo-symbols` | 中 | 备份、图标功能受限 | 导入时报模块不存在 | 先查 Expo Go 支持列表；不支持则 P6 改用 dev build，图标回退 `@expo/vector-icons` | P1/P6 |
| R3 | iOS 上 FTS5 trigram 不可用 | 低 | 中文检索退化 | `CREATE VIRTUAL TABLE` 报错 | 回退 LIKE 检索；或改用 unicode61 + LIKE；在 P2 验证 | P2 |
| R4 | `withExclusiveTransactionAsync` 使用新连接导致 `database is locked` | 中 | 预算门禁或消息写入失败 | 日志出现 database is locked | 所有写入走写队列；门禁串行；必要时只重试数据库操作一次 | P4 |
| R5 | 独占事务内 `PRAGMA foreign_keys` 不生效 | 高（官方文档已说明） | 可能插入悬空外键 | `foreign_key_check` 违规 | 门禁内显式校验父记录；P4 测试 | P4 |
| R6 | `VACUUM INTO` 在 expo-sqlite 中不可用 | 低 | 迁移/恢复前备份失败 | 执行报错 | 回退为关闭连接后复制文件；或使用 `serializeAsync` 导出 | P2/P6 |
| R7 | PBKDF2 210,000 轮在 Hermes 上过慢 | 中 | 备份导出/恢复卡顿 | 真机耗时 > 3 秒 | 降低到 120,000 并在头部记录；或改用原生实现（需 dev build） | P6 |
| R8 | token 估算偏差超过 ±20% | 中 | 预留与估算不准 | P4 校准样本偏差大 | 调整系数；预留保持 20% 余量 | P4 |
| R9 | 思考 token 是否计入 `completion_tokens` 未确认 | 中 | 输出费用可能低估 | 与账单对比异常 | 用一次小额真实请求核对；必要时按 `reasoning_tokens` 补充计费 | P4 |
| R10 | DeepSeek 价格或峰谷规则调整 | 中 | 账本与实际账单不符 | 官方页面价格变化 | 价格版本化；每月人工核对；不写死价格 | 持续 |
| R11 | OpenAI 模型 ID、价格、参数未核实 | 高 | 无法正确接入 OpenAI | 调用 404 或计费错误 | 不预置 OpenAI 模型；用户用 `/models` 探测并手动确认价格 | P3 |
| R12 | 未核实到“GPT-6.1 Sol”这个模型名 | 高 | 预算分配与文档误导 | 已查来源（OpenCode 模型目录、DeepSeek 文档）中查不到 | 不写入代码；预算表中标注“名称待核实”，确认后再分配额度 | 立即 |
| R13 | EAS 免费账号不支持 iOS 真机 internal distribution | 中 | P7 无法安装 | `eas build` 要求付费账号 | 改用 AltStore/SideStore 或本地 Mac 构建；P7 前验证 | P7 |
| R14 | `react-native-markdown-display` 不兼容新架构或无人维护 | 中 | 聊天页渲染异常 | 渲染报错或布局错乱 | P3 前做最小验证；替换为 `react-native-marked` 或自写轻量渲染 | P3 |
| R15 | iOS 后台会挂起流式请求 | 高 | 切后台后回答中断 | 回到前台发现流已停 | 明确策略：切后台继续尝试，失败则标记 stopped；P3 真机验证 | P3 |
| R16 | iOS Keychain 卸载重装后仍保留 Key | 高（官方文档确认） | 用户以为已清空 | 重装后仍能调用 | “清空全部数据”显式删除 Key；界面提示 | P6 |
| R17 | ATS 阻止 Expo Go 访问局域网 HTTP Mock 服务 | 中 | 本地接口模拟不可用 | 请求被 ATS 拒绝 | 自动化测试用 App 内 MockProvider；本地服务只用于 Node 或 dev build | P3 |
| R18 | 备份文件过大导致内存不足 | 中 | 导出/恢复失败 | 大备份 OOM | 分表读取、分批写入；必要时改为流式 JSON | P6 |
| R19 | 开发账本被 OpenCode 等工具悄悄用超 | 中 | 超出 200 元 | 账单高于记录 | 手动登记；优先 DeepSeek Flash；每周核对 | 持续 |
| R20 | 范围蔓延（语音、工具、智能体） | 中 | 拖延 V1 | 新需求插入 | 严格按 PROJECT 的“不做”清单；V2 再评估 | 持续 |
| R21 | 用户无编程基础，AI 修改未经验证 | 中 | 数据丢失或功能不可用 | 直接接受 AI 输出 | 每阶段门禁；不跳过测试；重要修改前备份 | 持续 |
| R22 | 依赖供应链风险 | 低 | 数据泄露或构建失败 | `npm audit` 高危 | 锁定 lockfile；不引入来源不明包；定期审计 | 持续 |
| R23 | 网络异常无法可靠区分“请求未发出”与“已发出但响应丢失” | 高 | 自动重试可能重复计费，而本地只记一次 | 账单高于本地流水 | **V1 不自动重试**；网络错误按预留额保守计入；手动重试视为新请求并单独记账 | P3/P4 |
| R24 | LongCat、OpenCode Go 等 Custom Provider 的路径、鉴权、SSE、usage、`max_tokens` 能力不一致 | 高 | 接入失败、计费失真 | 404、401、无流、usage 缺失 | 全部走 `custom`；路径与能力逐项配置；无法确认时按“不支持”回退并估算；非 Bearer 鉴权必须实测 | P3 |

---

## 2. 待用户确认的决策

| 编号 | 决策 | 可选方案 | 推荐 | 影响 |
|---|---|---|---|---|
| Q1 | 目标 Expo SDK | SDK 58 / Expo Go 支持的最新稳定版 | 先确认 Expo Go；支持则 58，否则用其支持的最新稳定版 | 决定 P1 能否真机预览 |
| Q2 | 开发机系统 | Windows 10 / Windows 11 | 以实际机器为准，文档写“Windows” | 命令与路径 |
| Q3 | 网络错误、5xx、429 是否自动重试 | 不重试 / 最多 1 次 | **全部不自动重试**；用户手动重试视为新请求 | 无法可靠判断请求是否已计费，避免本地少记费用 |
| Q4 | 100% 预算是否可临时解除 | 可解除 / 不可解除 | **不可解除**；只能调整本月额度 | 预算硬约束 |
| Q5 | 80% 临时解除的范围 | 仅路由 / 路由+确认 / 全部 | 仅解除路由限制与 80–90% 手动确认 | 90% 仍需逐次确认 |
| Q6 | 明文备份是否提供 | 不提供 / 需风险确认后提供 | 默认加密；明文必须主动选择并勾选风险确认 | 便利性 vs 泄露风险 |
| Q7 | 是否启用 SQLCipher | V1 启用 / V2 再评估 | **V2 再评估** | Expo Go 不支持，启用会阻断真机预览 |
| Q8 | 是否启用应用锁 | 默认开 / 默认关 | 默认关，P7 评估 | 便利性 vs 隐私 |
| Q9 | 默认路由模式 | 手动 / 自动 | **手动** | 避免意外费用 |
| Q10 | DeepSeek 思考模式默认 | 开启 / 关闭 | fast 角色关闭；reasoning 角色开启 | 费用与回答质量 |
| Q11 | 运行账本月度额度 | 固定 100 / 可调 | 固定 100，可调但需确认 | 预算 |
| Q12 | 开发账本起始时间 | 首次启动 / 项目开始日 | 首次启动 | 统计口径 |
| Q13 | 备份格式 | 逻辑 JSON / 物理 DB | 逻辑 JSON | 可校验、可排除 Key |
| Q14 | `fx.usd_cny` 默认值 | 7.2 / 实时 | 7.2，手动维护 | 美元价格换算 |
| Q15 | 旧文档是否归档 | 保留 / 移到 `docs/archive/` | 先保留，P7 再归档 | 避免误删 |
| Q16 | 是否初始化 Git 仓库 | 是 / 否 | 是，P1 首次提交 | 版本管理 |
| Q17 | 是否为 LongCat / OpenCode Go 内置预设 | 内置 / 统一 custom | **统一 custom**，不内置模型 ID、价格、路径 | 避免假定兼容与写错价格 |

---

## 3. 与旧文档的冲突（以本规格为准）

| 编号 | 旧文档位置 | 旧内容 | 本规格 | 原因 |
|---|---|---|---|---|
| C1 | `PROJECT.md` 第 5 节 | 旧版曾写 P1“三个页面可导航” | **已修订为四个 Tab（对话、记忆、成本、设置）** | 与 02/07 的导航一致 |
| C2 | `ARCHITECTURE.md` 第 2 节 | `documentDirectory + 'sqlite/'` 硬编码 | 以 `db.databasePath` 实测为准 | 路径与大小写不确定 |
| C3 | `ARCHITECTURE.md` 第 8 节 | “expo-crypto + 纯 JS 兜底”做 AES-GCM | expo-crypto 的 AES-GCM + `@noble/hashes` 的 PBKDF2 | expo-crypto 不提供 PBKDF2 |
| C4 | `DATABASE.md` 第 1 节 | 9 张表 | 12 张业务表 + FTS5 | 新增 memory_candidates、budget_overrides，拆分账本字段 |
| C5 | `DATABASE.md` 第 1.9 节 | unicode61 分词 | trigram + LIKE 回退 | 中文检索可用性 |
| C6 | `DATABASE.md` 第 2 节 | `up` 同步调用、不 await | `up` 返回 Promise，必须 await | 旧写法会导致事务提前提交 |
| C7 | `DATABASE.md` 第 3 节 | 备份为 zip + 复制 DB | 逻辑 JSON 导出 | WAL 一致性、排除 Key、可校验 |
| C8 | `API.md` 第 2 节 | 总超时 60 秒 | 首包 60 秒 / 空闲 45 秒 / 总 600 秒 | 长回答会被总超时误杀 |
| C9 | `API.md` 第 2 节 | 无 usage 时 `estimated: !supportsUsage` | 无 usage 一律 `estimated` | 避免 `supportsUsage=true` 时错误标记为实测 |
| C10 | `API.md` 第 3 节 | 429/5xx 可重试 | **V1 不自动重试任何请求**；手动重试是新请求 | 无法判断是否已发送或计费，避免本地少记 |
| C11 | `API.md` 第 4 节 | 角色顺序 fast→pro，可能升价 | 默认模型价格上限，自动模式不选择更贵模型 | 工程红线“只降级不升价” |
| C12 | `BUDGET.md` 第 1 节 | `usage_type` 含 manual_import | `ledger` + `entry_source` 拆分 | 手动登记也能正确归入 dev/runtime |
| C13 | `BUDGET.md` 第 3 节 | 已花不含 aborted | 已花含 aborted / interrupted | 中止与中断可能已产生费用 |
| C14 | `BUDGET.md` 第 3 节 | 预留只按当前时段 | 预留按最高时段费率 | 跨峰谷边界不超支 |
| C15 | `BUDGET.md` 第 4 节 | 100% 可临时解除 | 100% 不可解除，只能调整额度 | 预算硬约束 |
| C16 | `ARCHITECTURE.md` 第 6 节 | 错误码只有 `BUDGET` | 拆分 `ProviderErrorCode` 与 `AppErrorCode` | 预算、路由、价格错误不在同一层 |
| C17 | `DEVELOPMENT.md` 第 1/2 节 | 路径为 `C:\Users\...\WorkBuddy\...` | `D:\JarvisAI` | 实际项目位置 |
| C18 | `DEVELOPMENT.md` 第 2 节 | “SDK 54 及以上” | **已修订为候选 SDK 58**，P1 按 Expo Go 实际支持锁定 | 版本未锁定，不得无条件 latest |
| C19 | `DEVELOPMENT.md` 第 6 节 | EAS 免费证书可直接真机安装 | 标记【待验证】 | EAS 免费账号能力不确定 |
| C20 | `README.md` 快速开始 | 当前可 `npm install` | P1 完成后才可用 | 当前没有 package.json |
| C21 | `CHANGELOG.md` P0 | “9 张表” | 12 张业务表 | 与 C4 同步 |
| C22 | `DEVELOPMENT.md` 第 1 节 | Node v22.22.2 / npm 10.9.7 | 2026-11-09 实测 Node v24.19.0 / npm 11.17.0 | 环境已变化，P1 需重新记录 |
| C23 | `PROJECT.md` 第 1 节 | “全部数据落在本机” | 本地持久化；模型请求把必要上下文发送给所选服务商 | 原表述不准确 |
| C24 | `PROJECT.md` 第 2 节 | 备份“可选加密” | 备份默认加密；明文需主动确认 | 统一安全策略 |
| C25 | `API.md` / `DATABASE.md` | 固定 `/chat/completions` 与 `/models` | `chat_completions_path` / `models_path` 可配置 | 不得假定所有供应商路径一致 |

> 旧文档不删除、不改写。P7 收尾时再由用户决定是否归档。执行时以 `docs/spec/` 为准。

---

## 4. 已核实的事实（截至 2026-11-09）

| 编号 | 事实 | 来源 |
|---|---|---|
| F1 | Expo SDK 58 为当前最新；`expo` 58.0.23、`expo-router` 58.0.30、`expo-sqlite` 58.0.15、`expo-secure-store` 58.0.2、`expo-file-system` 58.0.13、`expo-crypto` 58.0.7 | npm registry `latest` |
| F2 | Expo 58 要求 Node `^22.13.0 \|\| ^24.3.0 \|\| ^26.0.0 \|\| >=27.0.0` | npm `expo` engines |
| F3 | expo-sqlite 的 `enableFTS` 默认 `true`，包含 FTS3/FTS4/FTS5 | Expo SQLite 文档（SDK 58） |
| F4 | SQLCipher 不支持 Expo Go | Expo SQLite 文档（SDK 58） |
| F5 | `withExclusiveTransactionAsync` 运行在新连接；期间其它异步写入会 `database is locked`；主连接的 `PRAGMA foreign_keys` 不适用于该事务 | Expo SQLite 文档（SDK 58） |
| F6 | `expo/fetch` 支持 `response.body.getReader()` 流式读取；SDK 58 起 iOS/Android 默认全局 fetch 也已替换 | Expo `expo` 包文档（SDK 58） |
| F7 | `expo-file-system` 提供 `File`、`Directory`、`Paths`、`File.digest()`、`VACUUM` 之外的读写 API | Expo FileSystem 文档（SDK 58） |
| F8 | `expo-crypto` 提供 AES-256-GCM、`randomUUID`、SHA-256；**不提供 PBKDF2** | Expo Crypto 文档（SDK 58） |
| F9 | SecureStore 键名允许字母、数字、`.`、`-`、`_`；iOS Keychain 数据在卸载重装后可能保留；`requireAuthentication` 在 Expo Go 中不支持 | Expo SecureStore 文档（SDK 58） |
| F10 | DeepSeek Base URL 为 `https://api.deepseek.com`；模型 ID 为 `deepseek-flash`、`deepseek-v4-pro`；旧名 `deepseek-v4-flash` 已下线 | DeepSeek 文档（2026-11-09） |
| F11 | DeepSeek 思考模式默认开启；`max_tokens` 思考模式未传时默认 64K；temperature 在思考模式下被忽略 | DeepSeek 文档（2026-11-09） |
| F12 | DeepSeek 流式最后一个内容块附带 usage；`stream_options.include_usage` 控制是否每个块都带 usage | DeepSeek 文档（2026-11-09） |
| F13 | DeepSeek 价格分峰谷：`deepseek-flash` 空闲 1 / 0.02 / 4，高峰 2 / 0.04 / 8（元/百万 token）；`deepseek-v4-pro` 空闲 4.5 / 0.15 / 13.5，高峰 9 / 0.30 / 27 | DeepSeek 价格页（2026-11-09） |
| F14 | DeepSeek 错误码：400、401、402、422、429、500、503 | DeepSeek 错误码页（2026-11-09） |
| F15 | OpenCode 模型目录中存在 `opencode-go/deepseek-v4.1-flash`、`opencode-go/deepseek-v4-pro`、`opencode-go/gpt-6-luna`；**没有** `gpt-6.1-sol`，也没有直连 OpenAI 的供应商 | OpenCode 模型目录 |
| F16 | 本机 Node v24.19.0、npm 11.17.0、git 2.55.0.windows.5；Node 内置 SQLite 3.53.3，FTS5 trigram 可用 | 本机实测 |
| F17 | `v1_init.sql` 在 SQLite 3.53.3 上执行通过；`verify_v1_schema.mjs` **42 项通过** | 本机实测（2026-11-09 第二轮） |
| F18 | `jarvis-contracts.d.ts` 在 TypeScript 5.9.3 严格模式下编译通过 | 本机实测 |
| F19 | 数据库 CHECK 已拒绝 `2026-00`、`2026-13`、`2026-19`，接受 `2026-01`、`2026-06`、`2026-12`；Custom Provider 的 `chat_completions_path` / `models_path` / `supports_usage` 可配置且路径必须以 `/` 开头 | 本机实测（42 项自检） |

---

## 5. 未核实事项（必须在对应阶段验证）

| 编号 | 事项 | 为什么重要 | 验证方法 | 阶段 |
|---|---|---|---|---|
| V1 | Expo Go 当前支持的 SDK 版本 | 决定 P1 能否真机预览 | iPhone 打开 Expo Go 查看；或扫码测试 | P1 |
| V2 | Expo Go 是否包含 document-picker / sharing / symbols | 决定备份与图标方案 | 在 Expo Go 中导入并调用 | P1/P6 |
| V3 | iOS 上 SQLite 版本与 FTS5 trigram | 中文检索可用性 | `SELECT sqlite_version()`；建 trigram 表并查询 | P2 |
| V4 | `busy_timeout` 默认值与 `database is locked` 行为 | 并发写入稳定性 | 并发写测试 | P2/P4 |
| V5 | `VACUUM INTO` 在 expo-sqlite 中可用 | 迁移与恢复前备份 | 真机执行并重新打开副本 | P2 |
| V6 | `withExclusiveTransactionAsync` 与写队列的配合 | 预算并发正确性 | 10 并发门禁测试 | P4 |
| V7 | DeepSeek 思考 token 是否计入 `completion_tokens` 与计费 | 输出费用准确性 | 一次 `max_tokens=32` 的真实调用，对比 usage 与账单 | P4 |
| V8 | OpenAI Base URL、模型 ID、`max_completion_tokens`、`stream_options` | OpenAI 接入 | 官方文档 + `/models` 探测 | P3 |
| V9 | “GPT-6 Luna”“GPT-6.1 Sol”是否为官方模型名 | 避免写死错误 ID | 官方模型页 / API 探测 | P3 |
| V10 | EAS 免费账号能否做 iOS 真机 internal distribution | P7 安装路径 | 查阅 EAS 文档或试构建 | P7 |
| V11 | `expo-symbols` 在 Expo Go 中的可用性 | Tab 图标 | 真机调用 | P1 |
| V12 | `react-native-markdown-display` 与新架构兼容性 | 聊天渲染 | 最小页面验证 | P3 |
| V13 | iOS 后台挂起对流式请求的影响 | 切后台体验 | 真机切后台/回前台 | P3 |
| V14 | PBKDF2 210,000 轮在 Hermes 的耗时 | 备份体验 | 真机基准测试 | P6 |
| V15 | 数据库文件的 iOS 数据保护级别 | 安全说明准确性 | 查 Apple 文档或实测 | P6 |
| V16 | 免费证书 7 天过期后的覆盖安装是否保留数据 | P7 使用方式 | 实测或查文档 | P7 |
| V17 | LongCat、OpenCode Go 的实际对话路径、SSE、usage、`max_tokens` 字段 | Custom Provider 接入 | 用真实 Key 做一次最小请求；逐项记录 | P3 |
| V18 | Custom Provider 不支持 `/models` 或 SSE 时的回退体验 | 接入可用性 | Mock + 本地服务测试 | P3 |
| V19 | 是否存在可靠方式判断“请求未发出” | 未来是否可恢复自动重试 | 研究 `fetch` 错误类型、连接探测、供应商幂等键 | V2 |

---

## 6. 需要立即修正的文档问题

| 编号 | 位置 | 问题 | 处理 |
|---|---|---|---|
| D1 | `PROJECT.md` 第 4 节 | “GPT-6 Luna / GPT-6.1 Sol”未核实 | **已改为“GPT 类模型（名称与价格待核实）”**；不写入代码 |
| D2 | `PROJECT.md` 第 5 节 | P1“三个页面” | **已修订为四个 Tab**（对话、记忆、成本、设置） |
| D3 | `DEVELOPMENT.md` 第 1/2 节 | 路径与 Node 版本过期 | P1 时更新 |
| D4 | `README.md` 快速开始 | 当前无 package.json | 标注“P1 完成后可用” |
| D5 | `CHANGELOG.md` P0 | “9 张表” | spec 已用 12 张业务表；P0 历史记录保留，新增说明以 spec 为准 |
| D6 | `DATABASE.md` / `API.md` / `BUDGET.md` | 与 spec 冲突 | 保留原文，加一句“以 docs/spec 为准”或 P7 归档 |

**注意**：以上旧文档的修改需要用户确认，不能在 P1 中擅自改写。

---

## 7. 来源清单

| 来源 | URL | 用途 |
|---|---|---|
| DeepSeek 首次调用 | `https://api-docs.deepseek.com/zh-cn/` | Base URL、模型名 |
| DeepSeek 模型与价格 | `https://api-docs.deepseek.com/zh-cn/quick_start/pricing` | 价格、峰谷、上下文 |
| DeepSeek Chat Completions | `https://api-docs.deepseek.com/zh-cn/api/create-chat-completion` | 参数、usage、finish_reason |
| DeepSeek Token 用量 | `https://api-docs.deepseek.com/zh-cn/quick_start/token_usage` | token 估算系数 |
| DeepSeek 错误码 | `https://api-docs.deepseek.com/zh-cn/quick_start/error_codes` | 错误映射 |
| DeepSeek 思考模式 | `https://api-docs.deepseek.com/zh-cn/guides/thinking_mode` | thinking 参数 |
| DeepSeek 模型列表 | `https://api-docs.deepseek.com/zh-cn/api/list-models` | `/models` 字段 |
| Expo SQLite | `https://docs.expo.dev/versions/latest/sdk/sqlite/` | FTS、事务、SQLCipher |
| Expo SecureStore | `https://docs.expo.dev/versions/latest/sdk/securestore/` | Keychain、键名、卸载行为 |
| Expo FileSystem | `https://docs.expo.dev/versions/latest/sdk/filesystem/` | File/Directory/Paths |
| Expo Crypto | `https://docs.expo.dev/versions/latest/sdk/crypto/` | AES-GCM、randomUUID |
| Expo 包 | `https://docs.expo.dev/versions/latest/sdk/expo/` | expo/fetch 流式 |
| npm registry | `https://registry.npmjs.org/` | 版本号 |
| LongCat / OpenCode Go | 未提供已核实的官方文档链接（待验证） | 不内置参数；统一走 Custom Provider |

---

## 8. 规格变更记录

| 日期 | 变更 | 影响文档 |
|---|---|---|
| 2026-11-09 | 建立 spec 01–12、schema v1、contracts | 全部 |
| 2026-11-09 | 金额改为 micro-CNY 整数 | 01、03、06、contracts、schema |
| 2026-11-09 | 账本拆分为 ledger + entry_source | 03、06、schema |
| 2026-11-09 | 价格增加峰谷时段 | 03、04、06、schema |
| 2026-11-09 | FTS 改为 trigram + LIKE 回退 | 03、05、schema |
| 2026-11-09 | 备份改为逻辑 JSON + AES-GCM/PBKDF2 | 01、03、08 |
| 2026-11-09 | 流式改为首包/空闲/总超时，仅网络错误重试 | 04 |
| 2026-11-09 | 路由增加默认模型价格上限 | 04、06 |
| 2026-11-09 | usage_source 增加 none（明确不计费） | 03、06、schema、contracts |
| 2026-11-09 | 第二轮：预算月份校验拒绝 00/13/19 | schema、03、09、12 |
| 2026-11-09 | 第二轮：V1 取消所有自动重试，手动重试视为新请求 | 04、06、09、10、12、schema |
| 2026-11-09 | 第二轮：Provider 路径与能力可配置，LongCat/OpenCode Go 走 custom | 01、03、04、09、10、12、schema、contracts |
| 2026-11-09 | 第二轮：隐私边界、默认加密备份、SDK 锁定规则、四个 Tab 统一 | PROJECT、01、07、08、10、11、12 |

---


<!-- ===== FILE: docs/spec/schema/v1_init.sql ===== -->

## 附录 A：数据库结构 v1（可执行 SQL）

```sql
-- =====================================================================
-- JarvisAI V1.0 数据库结构 v1（草案，P2 冻结前可修订）
-- 对应文档：docs/spec/03-数据库设计.md
-- 执行方式：由迁移器在一个事务内执行。本文件不包含 PRAGMA foreign_keys /
--           journal_mode（连接级设置由代码完成）。文件末尾写入 user_version = 1。
--
-- 全局约定
--   * 主键 id：TEXT，UUID v4（expo-crypto randomUUID）。memories 额外使用 rid 作为 FTS 行号。
--   * 时间：INTEGER，Unix 毫秒（UTC）。
--   * 金额：INTEGER，micro-CNY（1 元 = 1000000）。单价 REAL，单位 “每 100 万 token 的原币种金额”。
--   * 布尔：INTEGER 0/1。枚举：TEXT + CHECK。
--   * 本库任何表都不保存 API Key、Authorization 头、请求体或响应体原文。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 应用设置（键值对，值统一存 TEXT，value_type 决定解析方式）
-- ---------------------------------------------------------------------
CREATE TABLE app_settings (
  setting_key   TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  value_type    TEXT NOT NULL CHECK (value_type IN ('string','integer','real','boolean','json')),
  updated_at    INTEGER NOT NULL
);

-- ---------------------------------------------------------------------
-- 2. 服务商（不含 API Key，Key 存于 SecureStore，键名 jarvisai.apikey.<providers.id>）
--    V1 只支持 openai_chat 协议；Responses API 暂不支持。
--    LongCat、OpenCode Go 等一律用 vendor_preset='custom' 接入，能力逐项配置并验证。
-- ---------------------------------------------------------------------
CREATE TABLE providers (
  id                       TEXT PRIMARY KEY,
  name                     TEXT NOT NULL CHECK (length(trim(name)) > 0),
  vendor_preset            TEXT NOT NULL CHECK (vendor_preset IN ('deepseek','openai','custom')),
  protocol                 TEXT NOT NULL DEFAULT 'openai_chat' CHECK (protocol IN ('openai_chat')),
  base_url                 TEXT NOT NULL CHECK (base_url LIKE 'https://%' OR base_url LIKE 'http://%'),
  chat_completions_path    TEXT NOT NULL DEFAULT '/chat/completions' CHECK (chat_completions_path LIKE '/%'),
  models_path              TEXT NOT NULL DEFAULT '/models' CHECK (models_path LIKE '/%'),
  enabled                  INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  supports_stream          INTEGER NOT NULL DEFAULT 1 CHECK (supports_stream IN (0,1)),
  supports_usage           INTEGER NOT NULL DEFAULT 1 CHECK (supports_usage IN (0,1)),
  supports_stream_usage    INTEGER NOT NULL DEFAULT 0 CHECK (supports_stream_usage IN (0,1)),
  supports_models_endpoint INTEGER NOT NULL DEFAULT 1 CHECK (supports_models_endpoint IN (0,1)),
  peak_schedule_json       TEXT CHECK (peak_schedule_json IS NULL OR json_valid(peak_schedule_json)),
  extra_headers_json       TEXT CHECK (extra_headers_json IS NULL OR json_valid(extra_headers_json)),
  health_status            TEXT NOT NULL DEFAULT 'unknown' CHECK (health_status IN ('unknown','ok','failed')),
  health_checked_at        INTEGER,
  health_latency_ms        INTEGER CHECK (health_latency_ms IS NULL OR health_latency_ms >= 0),
  health_error_code        TEXT,
  sort_order               INTEGER NOT NULL DEFAULT 0,
  created_at               INTEGER NOT NULL,
  updated_at               INTEGER NOT NULL
);
CREATE UNIQUE INDEX ux_providers_name ON providers(name);

-- ---------------------------------------------------------------------
-- 3. 模型（display_name 只给 UI 看；api_model_id 才会发送给服务商）
-- ---------------------------------------------------------------------
CREATE TABLE models (
  id                     TEXT PRIMARY KEY,
  provider_id            TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
  api_model_id           TEXT NOT NULL CHECK (length(trim(api_model_id)) > 0),
  display_name           TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
  role_tag               TEXT CHECK (role_tag IS NULL OR role_tag IN ('fast','pro','reasoning','review')),
  enabled                INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  context_window_tokens  INTEGER NOT NULL DEFAULT 32768 CHECK (context_window_tokens > 0),
  max_output_tokens      INTEGER NOT NULL DEFAULT 2048 CHECK (max_output_tokens BETWEEN 1 AND 393216),
  max_tokens_field       TEXT NOT NULL DEFAULT 'max_tokens' CHECK (max_tokens_field IN ('max_tokens','max_completion_tokens','omit')),
  thinking_mode          TEXT NOT NULL DEFAULT 'omit' CHECK (thinking_mode IN ('omit','enabled','disabled')),
  supports_temperature   INTEGER NOT NULL DEFAULT 1 CHECK (supports_temperature IN (0,1)),
  first_token_timeout_ms INTEGER NOT NULL DEFAULT 60000 CHECK (first_token_timeout_ms BETWEEN 5000 AND 600000),
  idle_timeout_ms        INTEGER NOT NULL DEFAULT 45000 CHECK (idle_timeout_ms BETWEEN 5000 AND 600000),
  id_source              TEXT NOT NULL DEFAULT 'manual' CHECK (id_source IN ('manual','probed')),
  params_source          TEXT NOT NULL DEFAULT 'manual' CHECK (params_source IN ('manual','probed','preset')),
  created_at             INTEGER NOT NULL,
  updated_at             INTEGER NOT NULL,
  UNIQUE (provider_id, api_model_id)
);
CREATE INDEX ix_models_route ON models(enabled, role_tag);

-- ---------------------------------------------------------------------
-- 4. 价格（版本化，只追加不修改；time_band 支持峰谷价）
-- ---------------------------------------------------------------------
CREATE TABLE model_prices (
  id                       TEXT PRIMARY KEY,
  model_id                 TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  time_band                TEXT NOT NULL DEFAULT 'all_day' CHECK (time_band IN ('all_day','peak','off_peak')),
  currency                 TEXT NOT NULL CHECK (currency IN ('CNY','USD')),
  input_price_per_mtok     REAL NOT NULL CHECK (input_price_per_mtok >= 0),
  cache_hit_price_per_mtok REAL CHECK (cache_hit_price_per_mtok IS NULL OR cache_hit_price_per_mtok >= 0),
  output_price_per_mtok    REAL NOT NULL CHECK (output_price_per_mtok >= 0),
  effective_from           INTEGER NOT NULL,
  source_type              TEXT NOT NULL CHECK (source_type IN ('official_page','manual','imported')),
  source_note              TEXT,
  created_at               INTEGER NOT NULL,
  UNIQUE (model_id, time_band, effective_from)
);

-- ---------------------------------------------------------------------
-- 5. 会话
-- ---------------------------------------------------------------------
CREATE TABLE conversations (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL DEFAULT '新对话' CHECK (length(trim(title)) > 0),
  model_id        TEXT REFERENCES models(id) ON DELETE SET NULL,
  ledger          TEXT NOT NULL DEFAULT 'runtime' CHECK (ledger IN ('runtime','dev')),
  memory_mode     TEXT NOT NULL DEFAULT 'normal' CHECK (memory_mode IN ('normal','off')),
  is_archived     INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0,1)),
  last_message_at INTEGER,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);
CREATE INDEX ix_conv_list ON conversations(is_archived, updated_at DESC);

-- ---------------------------------------------------------------------
-- 6. 消息（不保存 token 与费用，费用只以 api_usage_logs 为准）
-- ---------------------------------------------------------------------
CREATE TABLE messages (
  id                  TEXT PRIMARY KEY,
  conversation_id     TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  seq                 INTEGER NOT NULL CHECK (seq >= 1),
  role                TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content             TEXT NOT NULL DEFAULT '',
  status              TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('streaming','done','stopped','error')),
  model_id            TEXT REFERENCES models(id) ON DELETE SET NULL,
  model_name_snapshot TEXT,
  route_reason        TEXT,
  error_code          TEXT,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  UNIQUE (conversation_id, seq),
  CHECK (role = 'assistant' OR status = 'done')
);

-- ---------------------------------------------------------------------
-- 7. 预算周期（dev = 'once'；runtime = 'YYYY-MM'，月份只允许 01–12）
-- ---------------------------------------------------------------------
CREATE TABLE budget_periods (
  id              TEXT PRIMARY KEY,
  ledger          TEXT NOT NULL CHECK (ledger IN ('dev','runtime')),
  period_key      TEXT NOT NULL,
  period_start_at INTEGER NOT NULL,
  period_end_at   INTEGER,
  total_micro_cny INTEGER NOT NULL CHECK (total_micro_cny > 0),
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  UNIQUE (ledger, period_key),
  CHECK ((ledger = 'dev' AND period_key = 'once')
      OR (ledger = 'runtime'
          AND period_key GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'
          AND CAST(substr(period_key, 6, 2) AS INTEGER) BETWEEN 1 AND 12)),
  CHECK (period_end_at IS NULL OR period_end_at > period_start_at)
);

-- ---------------------------------------------------------------------
-- 8. 调用流水（账本，只追加；会话/消息删除后保留，字段置空）
--    原则：每次尝试一行，不得把多次尝试合并成一行。
--    V1 不自动重试，因此一次用户请求 = 一次尝试 = 一行流水；手动重试视为新请求。
--    attempt_no 保留给未来的协议级重试，V1 恒为 1。
--    手动登记 entry_source='manual'，可作废（voided_at）。
-- ---------------------------------------------------------------------
CREATE TABLE api_usage_logs (
  id                    TEXT PRIMARY KEY,
  created_at            INTEGER NOT NULL,
  period_id             TEXT NOT NULL REFERENCES budget_periods(id) ON DELETE RESTRICT,
  ledger                TEXT NOT NULL CHECK (ledger IN ('dev','runtime')),
  entry_source          TEXT NOT NULL CHECK (entry_source IN ('app','manual')),
  request_status        TEXT NOT NULL CHECK (request_status IN ('success','failed','aborted','interrupted')),
  usage_source          TEXT NOT NULL CHECK (usage_source IN ('provider','estimated','reserved','manual','none')),
  provider_id           TEXT REFERENCES providers(id) ON DELETE SET NULL,
  provider_name         TEXT NOT NULL,
  model_id              TEXT REFERENCES models(id) ON DELETE SET NULL,
  model_name            TEXT NOT NULL,
  api_model_id          TEXT NOT NULL,
  conversation_id       TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  message_id            TEXT REFERENCES messages(id) ON DELETE SET NULL,
  attempt_no            INTEGER NOT NULL DEFAULT 1 CHECK (attempt_no >= 1),
  input_tokens          INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  cached_input_tokens   INTEGER NOT NULL DEFAULT 0 CHECK (cached_input_tokens >= 0),
  output_tokens         INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  original_currency     TEXT NOT NULL CHECK (original_currency IN ('CNY','USD')),
  original_amount_micro INTEGER NOT NULL DEFAULT 0 CHECK (original_amount_micro >= 0),
  fx_usd_cny            REAL CHECK (fx_usd_cny IS NULL OR fx_usd_cny > 0),
  cost_micro_cny        INTEGER NOT NULL DEFAULT 0 CHECK (cost_micro_cny >= 0),
  reserved_micro_cny    INTEGER NOT NULL DEFAULT 0 CHECK (reserved_micro_cny >= 0),
  latency_ms            INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),
  note                  TEXT,
  voided_at             INTEGER,
  CHECK ((entry_source = 'manual') = (usage_source = 'manual')),
  CHECK (entry_source = 'app' OR request_status = 'success'),
  CHECK (original_currency = 'CNY' OR fx_usd_cny IS NOT NULL),
  CHECK (voided_at IS NULL OR entry_source = 'manual'),
  CHECK (cached_input_tokens <= input_tokens)
);
CREATE INDEX ix_usage_period ON api_usage_logs(period_id, voided_at);
CREATE INDEX ix_usage_created ON api_usage_logs(created_at DESC);
CREATE INDEX ix_usage_model ON api_usage_logs(model_id, created_at DESC);

-- ---------------------------------------------------------------------
-- 9. 在途预留（请求前写入，结算时删除并写入 api_usage_logs；启动时清理过期行）
-- ---------------------------------------------------------------------
CREATE TABLE budget_reservations (
  id                     TEXT PRIMARY KEY,
  period_id              TEXT NOT NULL REFERENCES budget_periods(id) ON DELETE RESTRICT,
  ledger                 TEXT NOT NULL CHECK (ledger IN ('dev','runtime')),
  provider_id            TEXT REFERENCES providers(id) ON DELETE SET NULL,
  provider_name          TEXT NOT NULL,
  model_id               TEXT REFERENCES models(id) ON DELETE SET NULL,
  model_name             TEXT NOT NULL,
  api_model_id           TEXT NOT NULL,
  conversation_id        TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  price_id               TEXT,
  time_band              TEXT NOT NULL CHECK (time_band IN ('all_day','peak','off_peak')),
  price_currency         TEXT NOT NULL CHECK (price_currency IN ('CNY','USD')),
  input_price_per_mtok   REAL NOT NULL CHECK (input_price_per_mtok >= 0),
  cache_hit_price_per_mtok REAL NOT NULL CHECK (cache_hit_price_per_mtok >= 0),
  output_price_per_mtok  REAL NOT NULL CHECK (output_price_per_mtok >= 0),
  fx_usd_cny             REAL CHECK (fx_usd_cny IS NULL OR fx_usd_cny > 0),
  reserved_micro_cny     INTEGER NOT NULL CHECK (reserved_micro_cny >= 0),
  input_tokens_estimated INTEGER NOT NULL CHECK (input_tokens_estimated >= 0),
  max_output_tokens      INTEGER NOT NULL CHECK (max_output_tokens >= 1),
  attempt_no             INTEGER NOT NULL DEFAULT 1 CHECK (attempt_no >= 1),
  created_at             INTEGER NOT NULL,
  expires_at             INTEGER NOT NULL,
  CHECK (expires_at > created_at),
  CHECK (price_currency = 'CNY' OR fx_usd_cny IS NOT NULL)
);
CREATE INDEX ix_resv_period ON budget_reservations(period_id);
CREATE INDEX ix_resv_expires ON budget_reservations(expires_at);

-- ---------------------------------------------------------------------
-- 10. 临时解除 80% 限制（仅解除路由限制；100% 停止不可解除）
-- ---------------------------------------------------------------------
CREATE TABLE budget_overrides (
  id          TEXT PRIMARY KEY,
  period_id   TEXT NOT NULL REFERENCES budget_periods(id) ON DELETE CASCADE,
  scope       TEXT NOT NULL DEFAULT 'restrict_80' CHECK (scope IN ('restrict_80')),
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  note        TEXT,
  CHECK (expires_at > created_at)
);
CREATE INDEX ix_override_period ON budget_overrides(period_id, expires_at);

-- ---------------------------------------------------------------------
-- 11. 长期记忆
--     rid：INTEGER PRIMARY KEY（rowid 别名，VACUUM 后稳定），供 FTS5 外部内容表使用
-- ---------------------------------------------------------------------
CREATE TABLE memories (
  rid                    INTEGER PRIMARY KEY,
  id                     TEXT NOT NULL UNIQUE,
  memory_type            TEXT NOT NULL CHECK (memory_type IN ('profile','preference','project','fact','todo','temp')),
  content                TEXT NOT NULL CHECK (length(trim(content)) BETWEEN 1 AND 500),
  normalized_key         TEXT NOT NULL CHECK (length(normalized_key) BETWEEN 1 AND 500),
  slot_key               TEXT,
  importance             INTEGER NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  origin                 TEXT NOT NULL CHECK (origin IN ('manual','rule','auto')),
  source_conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  source_message_id      TEXT REFERENCES messages(id) ON DELETE SET NULL,
  access_count           INTEGER NOT NULL DEFAULT 0 CHECK (access_count >= 0),
  last_used_at           INTEGER,
  expires_at             INTEGER,
  created_at             INTEGER NOT NULL,
  updated_at             INTEGER NOT NULL,
  UNIQUE (memory_type, normalized_key)
);
CREATE UNIQUE INDEX ux_memories_slot ON memories(slot_key) WHERE slot_key IS NOT NULL;
CREATE INDEX ix_memories_list ON memories(memory_type, importance DESC, updated_at DESC);
CREATE INDEX ix_memories_expires ON memories(expires_at) WHERE expires_at IS NOT NULL;

-- 全文检索：trigram 分词，可匹配中文子串。查询词少于 3 个字符时改用 LIKE（见 05 文档）。
CREATE VIRTUAL TABLE memories_fts USING fts5(
  content,
  content='memories',
  content_rowid='rid',
  tokenize='trigram'
);

CREATE TRIGGER trg_memories_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, content) VALUES (new.rid, new.content);
END;

CREATE TRIGGER trg_memories_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content) VALUES ('delete', old.rid, old.content);
END;

CREATE TRIGGER trg_memories_au AFTER UPDATE OF content ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content) VALUES ('delete', old.rid, old.content);
  INSERT INTO memories_fts(rowid, content) VALUES (new.rid, new.content);
END;

-- ---------------------------------------------------------------------
-- 12. 记忆候选（待确认 / 冲突 / 自动保存可撤销）
-- ---------------------------------------------------------------------
CREATE TABLE memory_candidates (
  id                     TEXT PRIMARY KEY,
  content                TEXT NOT NULL CHECK (length(trim(content)) BETWEEN 1 AND 500),
  memory_type            TEXT NOT NULL CHECK (memory_type IN ('profile','preference','project','fact','todo','temp')),
  normalized_key         TEXT NOT NULL CHECK (length(normalized_key) BETWEEN 1 AND 500),
  slot_key               TEXT,
  suggested_importance   INTEGER NOT NULL DEFAULT 3 CHECK (suggested_importance BETWEEN 1 AND 5),
  confidence             REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  rule_code              TEXT NOT NULL,
  status                 TEXT NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending','conflict','accepted','auto_saved','merged','rejected','undone')),
  conflict_memory_id     TEXT REFERENCES memories(id) ON DELETE SET NULL,
  resolved_memory_id     TEXT REFERENCES memories(id) ON DELETE SET NULL,
  source_conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  source_message_id      TEXT REFERENCES messages(id) ON DELETE SET NULL,
  created_at             INTEGER NOT NULL,
  resolved_at            INTEGER
);
CREATE INDEX ix_cand_status ON memory_candidates(status, created_at DESC);
CREATE INDEX ix_cand_key ON memory_candidates(memory_type, normalized_key, status);

-- ---------------------------------------------------------------------
-- 初始数据（仅默认值；服务商、模型、价格由用户录入）
-- ---------------------------------------------------------------------
INSERT INTO budget_periods (id, ledger, period_key, period_start_at, period_end_at, total_micro_cny, created_at, updated_at)
VALUES ('bp_dev_once', 'dev', 'once', 0, NULL, 200000000, 0, 0);

INSERT INTO app_settings (setting_key, setting_value, value_type, updated_at) VALUES
  ('ui.theme_mode',                'system',  'string',  0),
  ('route.mode',                   'manual',  'string',  0),
  ('route.default_model_id',       '',        'string',  0),
  ('route.suggest_upgrade',        'true',    'boolean', 0),
  ('fx.usd_cny',                   '7.2',     'real',    0),
  ('budget.runtime.monthly_micro_cny', '100000000', 'integer', 0),
  ('memory.enabled',               'true',    'boolean', 0),
  ('memory.auto_save',             'false',   'boolean', 0),
  ('memory.inject_limit',          '8',       'integer', 0),
  ('memory.inject_max_tokens',     '600',     'integer', 0),
  ('memory.temp_ttl_days',         '7',       'integer', 0),
  ('memory.suppress_rejected_days','30',      'integer', 0),
  ('chat.max_history_tokens',      '6000',    'integer', 0),
  ('chat.default_max_output_tokens','2048',   'integer', 0),
  ('chat.temperature',             '0.7',     'real',    0),
  ('chat.system_prompt',           '你是 JarvisAI，一个安静、可靠、简洁的个人助手。', 'string', 0),
  ('security.app_lock_enabled',    'false',   'boolean', 0);

PRAGMA user_version = 1;
```

---


<!-- ===== FILE: docs/spec/contracts/jarvis-contracts.d.ts ===== -->

## 附录 B：类型契约（Provider、预算、路由、记忆、备份）

```ts
/**
 * JarvisAI V1.0 类型契约（权威定义，仅类型声明，无运行时代码）
 *
 * 对应文档：04-API接口设计.md、05-长期记忆引擎设计.md、06-成本控制系统设计.md、08-安全设计.md
 * 对应表结构：schema/v1_init.sql（字段名的 snake_case 与此处 camelCase 一一对应）
 *
 * 使用方式：P1 时复制为 src/types/jarvis-contracts.d.ts。
 * 约束：
 *   1. 任何类型都不得包含 API Key 字段；ProviderCredentials 只允许在内存中传递。
 *   2. 金额一律使用 MicroCny（整数）。单价字段单位是“每 100 万 token 的原币种金额”。
 *   3. 修改本文件必须同步修改相关文档，并记入 docs/CHANGELOG.md。
 */

// ---------------------------------------------------------------------------
// 基础类型
// ---------------------------------------------------------------------------

/** UUID v4，由 expo-crypto 的 randomUUID() 生成。 */
export type Id = string;
/** Unix 毫秒时间戳（UTC）。 */
export type EpochMs = number;
/** 整数金额，单位 micro-CNY：1 元 = 1_000_000。 */
export type MicroCny = number;

export type Ledger = 'dev' | 'runtime';
export type EntrySource = 'app' | 'manual';
export type Currency = 'CNY' | 'USD';
export type VendorPreset = 'deepseek' | 'openai' | 'custom';
/** 协议与厂商分离：V1 只实现 openai_chat（Chat Completions 兼容格式）。 */
export type Protocol = 'openai_chat';
export type RoleTag = 'fast' | 'pro' | 'reasoning' | 'review';
export type MaxTokensField = 'max_tokens' | 'max_completion_tokens' | 'omit';
export type ThinkingMode = 'omit' | 'enabled' | 'disabled';
export type TimeBand = 'all_day' | 'peak' | 'off_peak';
export type MessageRole = 'user' | 'assistant';
export type MessageStatus = 'streaming' | 'done' | 'stopped' | 'error';
export type RouteMode = 'manual' | 'auto';
export type MemoryType = 'profile' | 'preference' | 'project' | 'fact' | 'todo' | 'temp';
export type MemoryOrigin = 'manual' | 'rule' | 'auto';
export type CandidateStatus =
  | 'pending' | 'conflict' | 'accepted' | 'auto_saved' | 'merged' | 'rejected' | 'undone';
export type RequestStatus = 'success' | 'failed' | 'aborted' | 'interrupted';
/** none = 服务商明确拒绝且确定未计费（与 UsageReport.source 的 none 对应）。 */
export type UsageSource = 'provider' | 'estimated' | 'reserved' | 'manual' | 'none';
export type TaskKind = 'chat' | 'qa' | 'long_text' | 'reasoning' | 'code_review' | 'evaluation';
export type BudgetLevel = 'normal' | 'warn' | 'restrict' | 'confirm' | 'stop';

// ---------------------------------------------------------------------------
// 错误码（说明与 UI 映射见 04 第 10 节、07 第 6 节）
// ---------------------------------------------------------------------------

export type ProviderErrorCode =
  | 'AUTH_FAILED'
  | 'BAD_REQUEST'
  | 'PAYMENT_REQUIRED'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR'
  | 'TIMEOUT_FIRST_TOKEN'
  | 'TIMEOUT_IDLE'
  | 'TIMEOUT_TOTAL'
  | 'ABORTED'
  | 'MALFORMED_RESPONSE'
  | 'UNKNOWN';

export type AppErrorCode =
  | 'KEY_MISSING'
  | 'PROVIDER_DISABLED'
  | 'MODEL_DISABLED'
  | 'PRICE_NOT_FOUND'
  | 'CONTEXT_TOO_LONG'
  | 'NO_DEFAULT_MODEL'
  | 'ROUTE_NO_CANDIDATE'
  | 'ROUTE_RESTRICTED'
  | 'BUDGET_CONFIRM_REQUIRED'
  | 'BUDGET_EXHAUSTED'
  | 'BUDGET_INSUFFICIENT'
  | 'DB_ERROR'
  | 'MIGRATION_FAILED'
  | 'BACKUP_INVALID'
  | 'BACKUP_DECRYPT_FAILED'
  | 'RESTORE_FAILED'
  | 'UNKNOWN';

// ---------------------------------------------------------------------------
// 服务商与模型
// ---------------------------------------------------------------------------

/** 峰谷时段规则，时区固定为北京时间（UTC+8，无夏令时）。不在 peak 内的时段视为 off_peak。 */
export interface PeakSchedule {
  timezone: 'Asia/Shanghai';
  peak: ReadonlyArray<{
    /** 1 = 周一 … 7 = 周日 */
    days: ReadonlyArray<number>;
    /** [开始, 结束) 形如 ["09:00", "12:00"] */
    windows: ReadonlyArray<readonly [string, string]>;
  }>;
}

export interface ProviderCapabilities {
  supportsStream: boolean;
  /** 非流式或流式响应是否会返回 usage；false 时一律按本地估算记账。 */
  supportsUsage: boolean;
  /** 流式请求能否返回 usage（stream_options.include_usage 或服务商默认附带）。 */
  supportsStreamUsage: boolean;
  supportsModelsEndpoint: boolean;
}

export interface ProviderConfig {
  id: Id;
  name: string;
  vendorPreset: VendorPreset;
  protocol: Protocol;
  /** 不含末尾斜杠，例如 https://api.deepseek.com */
  baseUrl: string;
  /** 相对 baseUrl 的对话路径，必须以 / 开头，例如 /chat/completions 或 /v1/chat/completions。 */
  chatCompletionsPath: string;
  /** 相对 baseUrl 的模型列表路径，必须以 / 开头，例如 /models 或 /v1/models。 */
  modelsPath: string;
  enabled: boolean;
  capabilities: ProviderCapabilities;
  peakSchedule: PeakSchedule | null;
  /** 额外请求头。禁止包含 Authorization、Content-Type 等（运行时校验）。 */
  extraHeaders: Readonly<Record<string, string>>;
}

/** 只存在于内存中。禁止写入日志、数据库、错误对象、UI 状态或备份文件。 */
export interface ProviderCredentials {
  readonly apiKey: string;
}

export interface ModelConfig {
  id: Id;
  providerId: Id;
  /** 真实 API model 参数，发送给服务商。 */
  apiModelId: string;
  /** 仅用于界面显示，禁止发送给服务商。 */
  displayName: string;
  roleTag: RoleTag | null;
  enabled: boolean;
  contextWindowTokens: number;
  maxOutputTokens: number;
  maxTokensField: MaxTokensField;
  thinkingMode: ThinkingMode;
  supportsTemperature: boolean;
  firstTokenTimeoutMs: number;
  idleTimeoutMs: number;
  idSource: 'manual' | 'probed';
  paramsSource: 'manual' | 'probed' | 'preset';
}

export interface ModelPrice {
  id: Id;
  modelId: Id;
  timeBand: TimeBand;
  currency: Currency;
  /** 未命中缓存的输入单价（每 100 万 token） */
  inputPricePerMtok: number;
  /** 命中缓存的输入单价；null 时按 inputPricePerMtok 计费（偏保守）。 */
  cacheHitPricePerMtok: number | null;
  outputPricePerMtok: number;
  effectiveFrom: EpochMs;
  sourceType: 'official_page' | 'manual' | 'imported';
  sourceNote: string | null;
}

/** 价格快照：预留时写入 budget_reservations，结算时原样使用，保证同一请求价格一致。 */
export interface PriceSnapshot {
  priceId: Id;
  timeBand: TimeBand;
  currency: Currency;
  inputPricePerMtok: number;
  /** 已解析：ModelPrice.cacheHitPricePerMtok 为 null 时已回退为 inputPricePerMtok。 */
  cacheHitPricePerMtok: number;
  outputPricePerMtok: number;
  /** currency = 'USD' 时必须有值；CNY 时为 null。 */
  fxUsdCny: number | null;
}

// ---------------------------------------------------------------------------
// 对话与 Provider 调用
// ---------------------------------------------------------------------------

export interface ChatMessageInput {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatCompletionRequest {
  provider: ProviderConfig;
  model: ModelConfig;
  messages: ReadonlyArray<ChatMessageInput>;
  /** 必须显式传入，禁止省略。DeepSeek 思考模式未传 max_tokens 时默认可达 64K。 */
  maxOutputTokens: number;
  /** 仅当 model.supportsTemperature 为 true 且未开启思考模式时才发送。 */
  temperature: number | null;
}

export interface CallContext {
  credentials: ProviderCredentials;
  /** 用户停止或总超时都通过 signal 触发。 */
  signal: AbortSignal;
}

export interface StreamHandlers {
  /** 每次收到非空增量文本时调用。 */
  onDelta: (text: string) => void;
}

export interface UsageReport {
  /** provider：服务商返回；estimated：本地估算；none：无任何用量信息。 */
  source: 'provider' | 'estimated' | 'none';
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
}

export type FinishReason =
  | 'stop' | 'length' | 'content_filter' | 'tool_calls' | 'aborted' | 'unknown';

export interface ProviderError {
  code: ProviderErrorCode;
  httpStatus: number | null;
  /** 已脱敏，最长 300 字符。禁止包含请求头、Key 或完整响应体。 */
  message: string;
  /** V1 恒为 false：不自动重试。保留字段供未来协议级重试；用户手动重试是新请求。 */
  retryable: boolean;
  /** 无 usage 时的结算策略：none = 确定未计费；reserved = 按预留额保守计费。 */
  chargePolicy: 'none' | 'reserved';
}

export interface ChatOutcome {
  status: 'success' | 'aborted' | 'failed';
  /** 成功、停止或失败时已收到的全部文本（失败时可能为空）。 */
  content: string;
  finishReason: FinishReason;
  usage: UsageReport;
  error: ProviderError | null;
  /** 第几次尝试，从 1 开始。 */
  attempt: number;
  latencyMs: number;
  firstTokenMs: number | null;
}

export interface RemoteModelInfo {
  apiModelId: string;
  name: string | null;
  contextWindowTokens: number | null;
  maxOutputTokens: number | null;
  supportedEffortLevels: ReadonlyArray<string> | null;
}

export type ModelListResult =
  | { ok: true; models: ReadonlyArray<RemoteModelInfo> }
  | { ok: false; error: ProviderError };

export interface AIProvider {
  readonly providerId: string;
  streamChat(
    req: ChatCompletionRequest,
    ctx: CallContext,
    handlers: StreamHandlers
  ): Promise<ChatOutcome>;
  listModels(ctx: CallContext): Promise<ModelListResult>;
}

// ---------------------------------------------------------------------------
// 会话与消息（领域对象，与 conversations / messages 表对应）
// ---------------------------------------------------------------------------

export interface Conversation {
  id: Id;
  title: string;
  modelId: Id | null;
  ledger: 'runtime' | 'dev';
  memoryMode: 'normal' | 'off';
  isArchived: boolean;
  lastMessageAt: EpochMs | null;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export interface Message {
  id: Id;
  conversationId: Id;
  seq: number;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  modelId: Id | null;
  modelNameSnapshot: string | null;
  routeReason: string | null;
  errorCode: string | null;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export interface SendMessageInput {
  conversationId: Id;
  text: string;
  /** 用户在“预算 90% 确认”弹窗中点击继续时为 true，仅对本次请求有效。 */
  confirmBudget: boolean;
  signal: AbortSignal;
}

export type SendMessageResult =
  | {
      kind: 'completed';
      assistantMessageId: Id;
      status: 'done' | 'stopped' | 'error';
      errorCode: string | null;
    }
  | {
      kind: 'blocked';
      code: AppErrorCode;
      budget: BudgetSnapshot | null;
      requiredMicroCny: MicroCny | null;
      shortfallMicroCny: MicroCny | null;
    };

// ---------------------------------------------------------------------------
// 预算与成本
// ---------------------------------------------------------------------------

export interface BudgetSnapshot {
  ledger: Ledger;
  periodId: Id;
  periodKey: string;
  totalMicroCny: MicroCny;
  /** 已结算流水（排除作废）的合计。 */
  spentMicroCny: MicroCny;
  /** 在途预留的合计（未过期）。 */
  reservedMicroCny: MicroCny;
  /** spent 中 usage_source 为 estimated 或 reserved 的部分（界面需单独标注）。 */
  estimatedMicroCny: MicroCny;
  /** (spent + reserved) / total，可大于 1。 */
  usedRatio: number;
  level: BudgetLevel;
}

/**
 * 预留费率：同一模型所有时段中的最高输入、输出单价（保守）。
 * 预留时假设缓存命中为 0。结算时仍使用 PriceSnapshot（当前时段）。
 */
export interface ReservationRates {
  currency: Currency;
  inputPricePerMtok: number;
  outputPricePerMtok: number;
  fxUsdCny: number | null;
}

export interface AuthorizeInput {
  ledger: Ledger;
  conversationId: Id | null;
  provider: ProviderConfig;
  model: ModelConfig;
  /** 当前时段的价格快照，结算时使用。 */
  price: PriceSnapshot;
  /** 用于计算预留金额的最高费率。 */
  reservationRates: ReservationRates;
  messages: ReadonlyArray<ChatMessageInput>;
  requestedMaxOutputTokens: number;
  routeMode: RouteMode;
  roleTag: RoleTag | null;
  confirmed: boolean;
  nowMs: EpochMs;
  /** 用于计算预留过期时间：expires_at = nowMs + timeoutMs + 60 秒。 */
  timeoutMs: number;
}

export type AuthorizeDecision =
  | {
      kind: 'allowed';
      reservationId: Id;
      periodId: Id;
      /** 剩余预算不足时可能被下调，但不低于 256。 */
      maxOutputTokens: number;
      reservedMicroCny: MicroCny;
      budget: BudgetSnapshot;
    }
  | {
      kind: 'confirm_required';
      budget: BudgetSnapshot;
      requiredMicroCny: MicroCny;
    }
  | {
      kind: 'denied';
      code: AppErrorCode;
      budget: BudgetSnapshot | null;
      requiredMicroCny: MicroCny | null;
      shortfallMicroCny: MicroCny | null;
    };

export interface SettleInput {
  reservationId: Id;
  requestStatus: RequestStatus;
  usage: UsageReport;
  chargePolicy: 'none' | 'reserved';
  messageId: Id | null;
  attemptNo: number;
  latencyMs: number | null;
  nowMs: EpochMs;
}

export interface ManualUsageInput {
  ledger: Ledger;
  /** 手动登记时的人民币金额；原币种金额见 originalCurrency 与 originalAmountMicro。 */
  amountMicroCny: MicroCny;
  originalCurrency: Currency;
  originalAmountMicro: number;
  fxUsdCny: number | null;
  /** 例如 “OpenCode（DeepSeek）”。 */
  label: string;
  note: string | null;
  createdAt: EpochMs;
}

// ---------------------------------------------------------------------------
// 模型路由
// ---------------------------------------------------------------------------

export interface RouteCandidate {
  model: ModelConfig;
  providerEnabled: boolean;
  hasCredentials: boolean;
  /** 所有时段中的最高基准价 = 最高输入单价 + 最高输出单价（人民币 / 百万 token，USD 已折算）。用于价格上限比较；无价格为 null。 */
  basePriceCny: number | null;
}

export interface RouteInput {
  mode: RouteMode;
  manualModelId: Id | null;
  /** route.default_model_id：自动模式的价格上限，禁止自动选择比它更贵的模型。 */
  defaultModelId: Id | null;
  taskKind: TaskKind;
  budgetLevel: BudgetLevel;
  candidates: ReadonlyArray<RouteCandidate>;
  suggestUpgrade: boolean;
}

export type RouteDecision =
  | {
      kind: 'selected';
      modelId: Id;
      reason: 'manual' | 'auto';
      taskKind: TaskKind | null;
      /** 任务更适合的更高价模型；只提示，不自动切换。 */
      suggestedUpgradeModelId: Id | null;
    }
  | {
      kind: 'failed';
      code: AppErrorCode;
      excluded: ReadonlyArray<{ modelId: Id; reason: string }>;
    };

// ---------------------------------------------------------------------------
// 长期记忆
// ---------------------------------------------------------------------------

export interface MemoryItem {
  id: Id;
  memoryType: MemoryType;
  content: string;
  normalizedKey: string;
  slotKey: string | null;
  /** 1–5 */
  importance: number;
  origin: MemoryOrigin;
  sourceConversationId: Id | null;
  sourceMessageId: Id | null;
  accessCount: number;
  lastUsedAt: EpochMs | null;
  expiresAt: EpochMs | null;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export interface MemoryCandidate {
  id: Id;
  content: string;
  memoryType: MemoryType;
  normalizedKey: string;
  slotKey: string | null;
  suggestedImportance: number;
  /** 0–1 */
  confidence: number;
  ruleCode: string;
  status: CandidateStatus;
  conflictMemoryId: Id | null;
  resolvedMemoryId: Id | null;
  sourceConversationId: Id | null;
  sourceMessageId: Id | null;
  createdAt: EpochMs;
  resolvedAt: EpochMs | null;
}

/** 规则提取器的输出，尚未入库。 */
export interface ExtractedCandidate {
  content: string;
  memoryType: MemoryType;
  slotKey: string | null;
  suggestedImportance: number;
  confidence: number;
  ruleCode: string;
}

export interface RetrievedMemory {
  memory: MemoryItem;
  score: number;
  reason: 'pinned' | 'query' | 'recent';
}

// ---------------------------------------------------------------------------
// 备份
// ---------------------------------------------------------------------------

export interface BackupManifest {
  format: 'jarvisai-backup';
  formatVersion: 1;
  /** 对应 PRAGMA user_version */
  schemaVersion: number;
  appVersion: string;
  createdAt: EpochMs;
  encrypted: boolean;
  /** 每张表导出的行数 */
  counts: Readonly<Record<string, number>>;
  /** 对 tables 节点做规范化 JSON 后的 SHA-256（十六进制） */
  sha256: string;
}

export interface BackupPayload {
  manifest: BackupManifest;
  /** 键为表名，值为行数组。不包含 budget_reservations、memories_fts、API Key。 */
  tables: Readonly<Record<string, ReadonlyArray<Readonly<Record<string, unknown>>>>>;
}
```

---


<!-- ===== FILE: docs/spec/schema/verify_v1_schema.mjs ===== -->

## 附录 C：数据库结构自检脚本（42 项）

```js
// JarvisAI V1.0 数据库结构自检
// 用途：用 Node.js 内置 SQLite（node:sqlite）执行 v1_init.sql，验证建表、约束、
//       外键、FTS5 触发器、示例账本计算、删除策略与备份导出。
// 特点：不依赖 Expo，不访问网络，不写入项目目录（备份文件写入系统临时目录并删除）。
// 运行：node docs/spec/schema/verify_v1_schema.mjs
// 要求：Node.js >= 22.13（node:sqlite）

import { DatabaseSync } from 'node:sqlite';
import { readFileSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const schemaSql = readFileSync(join(here, 'v1_init.sql'), 'utf8');

let passCount = 0;
function pass(name) {
  passCount += 1;
  console.log(`PASS  ${name}`);
}
function check(name, fn) {
  fn();
  pass(name);
}
function mustFail(name, fn) {
  let failed = false;
  try {
    fn();
  } catch {
    failed = true;
  }
  assert.ok(failed, `${name}：本应被拒绝，但执行成功`);
  pass(`${name}（按预期被拒绝）`);
}

const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(schemaSql);

const one = (sql, ...params) => db.prepare(sql).get(...params);
const all = (sql, ...params) => db.prepare(sql).all(...params);
function insert(table, row) {
  const keys = Object.keys(row);
  const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
  return db.prepare(sql).run(...Object.values(row));
}

const T = Date.UTC(2026, 10, 9, 2, 0, 0);

check('user_version 为 1', () => {
  assert.equal(one('PRAGMA user_version').user_version, 1);
});

check('业务表齐全（12 张）', () => {
  const names = all(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'memories_fts%' ORDER BY name"
  ).map((r) => r.name);
  assert.deepEqual(names, [
    'api_usage_logs', 'app_settings', 'budget_overrides', 'budget_periods', 'budget_reservations',
    'conversations', 'memories', 'memory_candidates', 'messages', 'model_prices', 'models', 'providers',
  ]);
});

check('FTS5 虚拟表与 3 个同步触发器存在', () => {
  assert.ok(one("SELECT name FROM sqlite_master WHERE type='table' AND name='memories_fts'"));
  assert.equal(all("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'trg_memories_%'").length, 3);
});

check('初始数据：开发账本 200 元，默认设置 17 项', () => {
  assert.equal(one("SELECT total_micro_cny FROM budget_periods WHERE id='bp_dev_once'").total_micro_cny, 200000000);
  assert.equal(one('SELECT COUNT(*) AS n FROM app_settings').n, 17);
});

check('密钥相关字段不存在（忽略注释后扫描）', () => {
  const code = schemaSql.split('\n').map((line) => line.replace(/--.*$/, '')).join('\n');
  assert.doesNotMatch(code, /\b(api_?key|secret|authorization|password|bearer)\b/i);
});

// ---- 示例数据：DeepSeek 官方价格（2026-11-09 抓取，录入前需复核） ----
insert('providers', {
  id: 'prov_ds', name: 'DeepSeek', vendor_preset: 'deepseek', base_url: 'https://api.deepseek.com',
  supports_stream_usage: 1,
  peak_schedule_json: JSON.stringify({
    timezone: 'Asia/Shanghai',
    peak: [{ days: [1, 2, 3, 4, 5], windows: [['09:00', '12:00'], ['14:00', '18:00']] }],
  }),
  created_at: T, updated_at: T,
});
check('服务商写入（含峰谷 JSON）', () => {
  assert.equal(one("SELECT COUNT(*) AS n FROM providers WHERE id='prov_ds'").n, 1);
  assert.equal(one("SELECT chat_completions_path, models_path, supports_usage FROM providers WHERE id='prov_ds'").chat_completions_path, '/chat/completions');
});

insert('providers', {
  id: 'prov_custom', name: 'Custom Provider', vendor_preset: 'custom', base_url: 'https://api.example.com',
  chat_completions_path: '/v1/chat/completions', models_path: '/v1/models',
  supports_stream: 0, supports_usage: 0, supports_stream_usage: 0, supports_models_endpoint: 0,
  created_at: T, updated_at: T,
});
check('自定义 Provider 可配置路径与能力', () => {
  const p = one("SELECT * FROM providers WHERE id='prov_custom'");
  assert.equal(p.chat_completions_path, '/v1/chat/completions');
  assert.equal(p.models_path, '/v1/models');
  assert.equal(p.supports_stream, 0);
  assert.equal(p.supports_usage, 0);
  assert.equal(p.supports_stream_usage, 0);
  assert.equal(p.supports_models_endpoint, 0);
});
mustFail('对话路径必须以 / 开头', () => insert('providers', {
  id: 'prov_bad_path1', name: 'bad path 1', vendor_preset: 'custom', base_url: 'https://x.example',
  chat_completions_path: 'v1/chat/completions', created_at: T, updated_at: T,
}));
mustFail('模型列表路径必须以 / 开头', () => insert('providers', {
  id: 'prov_bad_path2', name: 'bad path 2', vendor_preset: 'custom', base_url: 'https://x.example',
  models_path: 'v1/models', created_at: T, updated_at: T,
}));

insert('models', {
  id: 'mdl_flash', provider_id: 'prov_ds', api_model_id: 'deepseek-flash', display_name: 'DeepSeek Flash',
  role_tag: 'fast', enabled: 1, context_window_tokens: 1000000, max_output_tokens: 384000,
  thinking_mode: 'disabled', created_at: T, updated_at: T,
});
const OFF = { input: 1, cacheHit: 0.02, output: 4 };
const PEAK = { input: 2, cacheHit: 0.04, output: 8 };
const SRC = 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing（2026-11-09 抓取）';
insert('model_prices', {
  id: 'pr_flash_off', model_id: 'mdl_flash', time_band: 'off_peak', currency: 'CNY',
  input_price_per_mtok: OFF.input, cache_hit_price_per_mtok: OFF.cacheHit, output_price_per_mtok: OFF.output,
  effective_from: T, source_type: 'official_page', source_note: SRC, created_at: T,
});
insert('model_prices', {
  id: 'pr_flash_peak', model_id: 'mdl_flash', time_band: 'peak', currency: 'CNY',
  input_price_per_mtok: PEAK.input, cache_hit_price_per_mtok: PEAK.cacheHit, output_price_per_mtok: PEAK.output,
  effective_from: T, source_type: 'official_page', source_note: SRC, created_at: T,
});

insert('conversations', { id: 'conv_1', title: '测试会话', model_id: 'mdl_flash', ledger: 'runtime', created_at: T, updated_at: T });
insert('messages', { id: 'msg_u1', conversation_id: 'conv_1', seq: 1, role: 'user', content: '你好', status: 'done', created_at: T, updated_at: T });
insert('messages', {
  id: 'msg_a1', conversation_id: 'conv_1', seq: 2, role: 'assistant', content: '', status: 'streaming',
  model_id: 'mdl_flash', model_name_snapshot: 'DeepSeek Flash', created_at: T, updated_at: T,
});

const RT_START = Date.UTC(2026, 9, 31, 16, 0, 0); // 2026-11-01 00:00 北京时间
const RT_END = Date.UTC(2026, 10, 30, 16, 0, 0);  // 2026-12-01 00:00 北京时间
insert('budget_periods', {
  id: 'bp_rt_2026_11', ledger: 'runtime', period_key: '2026-11', period_start_at: RT_START, period_end_at: RT_END,
  total_micro_cny: 100000000, created_at: T, updated_at: T,
});
for (const key of ['2026-01', '2026-06', '2026-12']) {
  insert('budget_periods', {
    id: `bp_rt_${key.replace('-', '_')}`, ledger: 'runtime', period_key: key,
    period_start_at: T, total_micro_cny: 1, created_at: T, updated_at: T,
  });
}
check('运行账本月份 2026-01 可接受', () => {
  assert.equal(one("SELECT COUNT(*) AS n FROM budget_periods WHERE period_key='2026-01'").n, 1);
});
check('运行账本月份 2026-06 可接受', () => {
  assert.equal(one("SELECT COUNT(*) AS n FROM budget_periods WHERE period_key='2026-06'").n, 1);
});
check('运行账本月份 2026-12 可接受', () => {
  assert.equal(one("SELECT COUNT(*) AS n FROM budget_periods WHERE period_key='2026-12'").n, 1);
});

// 一次已结算的 App 调用：输入 1200（命中缓存 800），输出 300，离峰价
// 费用（micro-CNY）= 未命中输入 400×1 + 命中 800×0.02 + 输出 300×4 = 1616
const miss = 400, hit = 800, out = 300;
const costMicro = Math.round(miss * OFF.input + hit * OFF.cacheHit + out * OFF.output);
check('费用公式：micro-CNY 计算结果为 1616', () => assert.equal(costMicro, 1616));
insert('api_usage_logs', {
  id: 'use_1', created_at: T, period_id: 'bp_rt_2026_11', ledger: 'runtime', entry_source: 'app',
  request_status: 'success', usage_source: 'provider', provider_id: 'prov_ds', provider_name: 'DeepSeek',
  model_id: 'mdl_flash', model_name: 'DeepSeek Flash', api_model_id: 'deepseek-flash',
  conversation_id: 'conv_1', message_id: 'msg_a1', attempt_no: 1,
  input_tokens: miss + hit, cached_input_tokens: hit, output_tokens: out,
  original_currency: 'CNY', original_amount_micro: costMicro, cost_micro_cny: costMicro, latency_ms: 1800,
});

// 一笔在途预留：输入估算 1000 token，最大输出 2048（按峰价上限预留）
// 预留（micro-CNY）= 1000×2 + 2048×8 = 18384
insert('budget_reservations', {
  id: 'rsv_1', period_id: 'bp_rt_2026_11', ledger: 'runtime', provider_id: 'prov_ds', provider_name: 'DeepSeek',
  model_id: 'mdl_flash', model_name: 'DeepSeek Flash', api_model_id: 'deepseek-flash', conversation_id: 'conv_1',
  price_id: 'pr_flash_peak', time_band: 'peak', price_currency: 'CNY',
  input_price_per_mtok: 2, cache_hit_price_per_mtok: 0.04, output_price_per_mtok: 8, fx_usd_cny: null,
  reserved_micro_cny: 18384, input_tokens_estimated: 1000, max_output_tokens: 2048,
  created_at: T, expires_at: T + 120000,
});

// 开发账本：手动登记 OpenCode 费用 50 元
insert('api_usage_logs', {
  id: 'use_dev_manual', created_at: T, period_id: 'bp_dev_once', ledger: 'dev', entry_source: 'manual',
  request_status: 'success', usage_source: 'manual', provider_name: 'OpenCode（手动登记）',
  model_name: '手动登记', api_model_id: '-', original_currency: 'CNY', original_amount_micro: 50000000,
  cost_micro_cny: 50000000, note: '示例：手动登记',
});

check('预算已花金额 = 已结算流水 + 在途预留（运行账本 20000 micro-CNY）', () => {
  const spent = one(
    `SELECT (SELECT COALESCE(SUM(cost_micro_cny),0) FROM api_usage_logs WHERE period_id = ? AND voided_at IS NULL)
          + (SELECT COALESCE(SUM(reserved_micro_cny),0) FROM budget_reservations WHERE period_id = ? AND expires_at > ?) AS spent`,
    'bp_rt_2026_11', 'bp_rt_2026_11', T
  ).spent;
  assert.equal(spent, 1616 + 18384);
});

check('开发账本已花金额含手动登记（50000000 micro-CNY）', () => {
  const spent = one(
    `SELECT COALESCE(SUM(cost_micro_cny),0) AS spent FROM api_usage_logs WHERE period_id = ? AND voided_at IS NULL`,
    'bp_dev_once'
  ).spent;
  assert.equal(spent, 50000000);
});

check('外键完整性（foreign_key_check 无违规）', () => {
  assert.equal(all('PRAGMA foreign_key_check').length, 0);
});

// ---- 约束：必须被拒绝的非法数据 ----
mustFail('重复消息序号', () => insert('messages', {
  id: 'msg_dup', conversation_id: 'conv_1', seq: 1, role: 'user', content: 'x', status: 'done', created_at: T, updated_at: T,
}));
mustFail('用户消息不能是 streaming 状态', () => insert('messages', {
  id: 'msg_bad_status', conversation_id: 'conv_1', seq: 3, role: 'user', content: 'x', status: 'streaming', created_at: T, updated_at: T,
}));
mustFail('App 流水不能标记为 manual 用量来源', () => insert('api_usage_logs', {
  id: 'use_bad1', created_at: T, period_id: 'bp_rt_2026_11', ledger: 'runtime', entry_source: 'app',
  request_status: 'success', usage_source: 'manual', provider_name: 'x', model_name: 'x', api_model_id: 'x',
  original_currency: 'CNY', cost_micro_cny: 1,
}));
mustFail('App 流水不能被作废（voided_at 仅限手动登记）', () => insert('api_usage_logs', {
  id: 'use_bad2', created_at: T, period_id: 'bp_rt_2026_11', ledger: 'runtime', entry_source: 'app',
  request_status: 'success', usage_source: 'provider', provider_name: 'x', model_name: 'x', api_model_id: 'x',
  original_currency: 'CNY', cost_micro_cny: 1, voided_at: T,
}));
mustFail('缓存命中 token 不能大于输入 token', () => insert('api_usage_logs', {
  id: 'use_bad3', created_at: T, period_id: 'bp_rt_2026_11', ledger: 'runtime', entry_source: 'app',
  request_status: 'success', usage_source: 'provider', provider_name: 'x', model_name: 'x', api_model_id: 'x',
  input_tokens: 10, cached_input_tokens: 20, original_currency: 'CNY', cost_micro_cny: 1,
}));
mustFail('USD 流水必须带汇率快照', () => insert('api_usage_logs', {
  id: 'use_bad4', created_at: T, period_id: 'bp_rt_2026_11', ledger: 'runtime', entry_source: 'app',
  request_status: 'success', usage_source: 'provider', provider_name: 'x', model_name: 'x', api_model_id: 'x',
  original_currency: 'USD', cost_micro_cny: 1,
}));
mustFail('运行账本周期键格式错误（应为 YYYY-MM）', () => insert('budget_periods', {
  id: 'bp_bad', ledger: 'runtime', period_key: '2026/11', period_start_at: 1, total_micro_cny: 1, created_at: T, updated_at: T,
}));
mustFail('运行账本月份 2026-00 被拒绝', () => insert('budget_periods', {
  id: 'bp_bad_00', ledger: 'runtime', period_key: '2026-00', period_start_at: 1, total_micro_cny: 1, created_at: T, updated_at: T,
}));
mustFail('运行账本月份 2026-13 被拒绝', () => insert('budget_periods', {
  id: 'bp_bad_13', ledger: 'runtime', period_key: '2026-13', period_start_at: 1, total_micro_cny: 1, created_at: T, updated_at: T,
}));
mustFail('运行账本月份 2026-19 被拒绝', () => insert('budget_periods', {
  id: 'bp_bad_19', ledger: 'runtime', period_key: '2026-19', period_start_at: 1, total_micro_cny: 1, created_at: T, updated_at: T,
}));
mustFail('服务商 base_url 协议非法', () => insert('providers', {
  id: 'prov_bad', name: 'bad', vendor_preset: 'custom', base_url: 'ftp://x', created_at: T, updated_at: T,
}));
mustFail('服务商 peak_schedule_json 非合法 JSON', () => insert('providers', {
  id: 'prov_bad2', name: 'bad2', vendor_preset: 'custom', base_url: 'https://x.example', peak_schedule_json: '{bad',
  created_at: T, updated_at: T,
}));
mustFail('模型 api_model_id 不能为空', () => insert('models', {
  id: 'mdl_bad', provider_id: 'prov_ds', api_model_id: '  ', display_name: 'x', created_at: T, updated_at: T,
}));
mustFail('记忆重要性超出 1..5', () => insert('memories', {
  rid: 900, id: 'mem_bad', memory_type: 'fact', content: '测试', normalized_key: 'ceshi', importance: 6,
  origin: 'manual', created_at: T, updated_at: T,
}));
mustFail('预留过期时间早于创建时间', () => insert('budget_reservations', {
  id: 'rsv_bad', period_id: 'bp_rt_2026_11', ledger: 'runtime', provider_name: 'x', model_name: 'x', api_model_id: 'x',
  time_band: 'all_day', price_currency: 'CNY', input_price_per_mtok: 1, cache_hit_price_per_mtok: 1, output_price_per_mtok: 1,
  reserved_micro_cny: 1, input_tokens_estimated: 1, max_output_tokens: 1, created_at: T, expires_at: T - 1,
}));
mustFail('删除被流水引用的预算周期（RESTRICT）', () => db.prepare("DELETE FROM budget_periods WHERE id='bp_rt_2026_11'").run());

// ---- 记忆与 FTS5 ----
insert('memories', {
  rid: 1, id: 'mem_1', memory_type: 'fact', content: '我的记忆库放在本地数据库里',
  normalized_key: '我的记忆库放在本地数据库里', origin: 'manual', created_at: T, updated_at: T,
});
insert('memories', {
  rid: 2, id: 'mem_2', memory_type: 'profile', content: '我住在北京', normalized_key: '我住在北京',
  slot_key: 'profile.city', origin: 'rule', created_at: T, updated_at: T,
});

check('FTS5 trigram：3 个字以上的中文子串可检索', () => {
  assert.deepEqual(all(`SELECT rowid AS rid FROM memories_fts WHERE memories_fts MATCH '"记忆库"'`).map((r) => r.rid), [1]);
});

check('FTS5 trigram：2 个字的查询检索为空（应改用 LIKE 兜底）', () => {
  assert.equal(all(`SELECT rowid AS rid FROM memories_fts WHERE memories_fts MATCH '"记忆"'`).length, 0);
  assert.equal(all(`SELECT rid FROM memories WHERE content LIKE '%记忆%'`).length, 1);
});

check('FTS5 更新触发器：修改内容后索引同步', () => {
  db.prepare("UPDATE memories SET content='我的备份文件放在本地', updated_at=? WHERE rid=1").run(T + 1);
  assert.equal(all(`SELECT rowid AS rid FROM memories_fts WHERE memories_fts MATCH '"记忆库"'`).length, 0);
  assert.deepEqual(all(`SELECT rowid AS rid FROM memories_fts WHERE memories_fts MATCH '"备份文件"'`).map((r) => r.rid), [1]);
});

check('FTS5 删除触发器：删除记忆后索引同步', () => {
  db.prepare('DELETE FROM memories WHERE rid=1').run();
  assert.equal(all(`SELECT rowid AS rid FROM memories_fts WHERE memories_fts MATCH '"备份文件"'`).length, 0);
});

check('FTS5 完整性检查通过', () => {
  db.prepare("INSERT INTO memories_fts(memories_fts) VALUES('integrity-check')").run();
});

mustFail('同一槽位（profile.city）不能存在两条记忆', () => insert('memories', {
  rid: 3, id: 'mem_3', memory_type: 'profile', content: '我住在上海', normalized_key: '我住在上海',
  slot_key: 'profile.city', origin: 'rule', created_at: T, updated_at: T,
}));

// ---- 备份导出（VACUUM INTO 可在打开的连接上生成一致性副本） ----
check('VACUUM INTO 生成的副本可重新打开且数据一致', () => {
  const file = join(tmpdir(), `jarvis-verify-${process.pid}.db`);
  if (existsSync(file)) rmSync(file);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  assert.ok(statSync(file).size > 0);
  const copy = new DatabaseSync(file);
  try {
    assert.equal(copy.prepare('PRAGMA user_version').get().user_version, 1);
    assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM api_usage_logs').get().n, 2);
  } finally {
    copy.close();
    rmSync(file);
  }
});

// ---- 删除策略：流水必须保留（账本不随会话/服务商删除而消失） ----
check('删除会话：级联删除消息，流水保留且关联字段置空', () => {
  const before = one('SELECT COUNT(*) AS n FROM api_usage_logs').n;
  db.prepare("DELETE FROM conversations WHERE id='conv_1'").run();
  assert.equal(one('SELECT COUNT(*) AS n FROM api_usage_logs').n, before);
  assert.equal(one("SELECT conversation_id, message_id FROM api_usage_logs WHERE id='use_1'").conversation_id, null);
  assert.equal(one("SELECT COUNT(*) AS n FROM messages WHERE conversation_id='conv_1'").n, 0);
});

check('删除服务商：级联删除模型与价格，流水保留服务商名称快照', () => {
  db.prepare("DELETE FROM providers WHERE id='prov_ds'").run();
  assert.equal(one("SELECT COUNT(*) AS n FROM model_prices").n, 0);
  const row = one("SELECT provider_id, provider_name FROM api_usage_logs WHERE id='use_1'");
  assert.equal(row.provider_id, null);
  assert.equal(row.provider_name, 'DeepSeek');
});

check('数据库完整性（integrity_check = ok）', () => {
  assert.equal(one('PRAGMA integrity_check').integrity_check, 'ok');
});

console.log(`\n全部通过：${passCount} 项`);
```

---


<!-- ===== FILE: docs/CHANGELOG.md ===== -->

# CHANGELOG

格式：`## [版本] - 日期` + 分类（新增 / 变更 / 修复 / 移除 / 安全）。阶段提交同步记录在本文件。

## [Unreleased]

### 新增
- 开发文档：PROJECT / ARCHITECTURE / DATABASE / API / BUDGET / DEVELOPMENT / CHANGELOG
- `docs/` 目录与工程骨架路径规划

### 待办
- P1 基础工程插件与页面骨架
- P2 SQLite 与 SecureStore
- P3 Provider 与流式
- P4 成本中心
- P5 长期记忆
- P6 体验优化
- P7 iOS 独立安装

---

## 阶段验收记录模板

每个阶段完成后在下方追加，写明实测输出，不写「已完成」三个字了事。

```markdown
## [P<n>] - YYYY-MM-DD

### 变更
- 文件：<路径> —— <做了什么>

### 实测
- `npx tsc --noEmit` → <输出摘要，错误数>
- `npx expo-doctor` → <通过项/警告项>
- 真机预览 → <页面、操作、现象>

### 遗留
- <问题 + 影响 + 计划处理阶段>
```

---

## [P0] - 2026-11-09

### 新增
- `JarvisAI/docs/PROJECT.md` 项目定位、范围边界、阶段验收硬指标、工程红线
- `JarvisAI/docs/ARCHITECTURE.md` 分层、目录、数据流、状态边界、主题、性能约束
- `JarvisAI/docs/DATABASE.md` 9 张表 DDL、索引、FTS5、`user_version` 迁移机制、备份格式
- `JarvisAI/docs/API.md` `AIProvider` 接口、OpenAI-compatible 实现、SSE 解析、错误规范化、路由规则
- `JarvisAI/docs/BUDGET.md` 双账本、费用公式、原子预留、预警阈值、统计口径
- `JarvisAI/docs/DEVELOPMENT.md` 环境实测、建工程命令、依赖清单、tsconfig、EAS 构建、Git 规范

### 实测
- `node -v` → v22.22.2
- `npm -v` → 10.9.7
- `git --version` → 2.55.0.windows.3
- `npx expo --version` → 58.1.19
- `where opencode` → 未安装
- `JarvisAI/` → 创建前不存在

### 遗留
- OpenCode 未安装，需 `npm i -g opencode-ai`
- iOS 真机预览依赖 Expo Go 与同一局域网，尚未验证
- Windows 无 iOS 模拟器，P1 验收必须走真机

---

## [SPEC v1.0] - 2026-11-09

### 新增
- `docs/spec/01-项目总体架构设计.md`：目标与边界、Expo SDK 58 选型、10 项技术调整、Mermaid 架构图与调用链、模块划分、状态机、账本边界、扩展位、非功能目标
- `docs/spec/02-工程目录结构.md`：完整目录树、职责、路由表、依赖规则、命名约定、禁止入库文件
- `docs/spec/03-数据库设计.md`：12 张业务表、字段、索引、外键与删除策略、设置键、派生查询、写入并发规则、迁移策略、备份视角、数据生命周期
- `docs/spec/04-API接口设计.md`：DeepSeek 已核实参数、请求/响应、SSE、首包/空闲/总超时、中止、重试、模型探测、路由算法、内部服务契约、上下文拼装、错误映射
- `docs/spec/05-长期记忆引擎设计.md`：6 类记忆、槽位、R01–R12 提取规则、归一化、去重、冲突、评分、检索注入、生命周期、验收
- `docs/spec/06-成本控制系统设计.md`：dev/runtime 双账本、峰谷价格、micro-CNY 公式、周期、门禁、预留、结算矩阵、启动恢复、并发、手动登记与作废、统计口径、已知偏差
- `docs/spec/07-UI页面与交互规范.md`：Apple 风格 token、四个 Tab、逐页规范、文案、状态、动效、可访问性、性能约定
- `docs/spec/08-安全设计.md`：威胁模型、Key 生命周期、日志脱敏、数据库保护、备份加密格式、网络规则、仓库检查、安全验收
- `docs/spec/09-测试方案.md`：测试分层、Mock 场景、数据库与预算并发测试、真机清单、性能指标、阶段门禁、报告模板
- `docs/spec/10-分阶段开发任务清单.md`：P1–P7 共 44 个任务，每项含目标、依赖、文件、步骤、测试、验收、复杂度
- `docs/spec/11-第一阶段实施指令.md`：P1 的可执行步骤、PowerShell 命令、文件要求、验收、失败处理、汇报模板
- `docs/spec/12-技术风险与待确认事项.md`：22 项风险、16 项决策、22 处旧文档冲突、18 项已核实事实、16 项待验证
- `docs/spec/schema/v1_init.sql`：可执行 DDL、索引、FTS5 trigram、触发器、初始设置与开发账本
- `docs/spec/schema/verify_v1_schema.mjs`：33 项数据库结构自检
- `docs/spec/contracts/jarvis-contracts.d.ts`：Provider、预算、路由、记忆、备份的类型契约
- `docs/spec/README.md`：文档索引、优先级、阅读顺序、术语、决策速览
- `deliverables/JarvisAI-V1.0-Spec.zip`、`JarvisAI-V1.0-Spec-Full.md`、`JarvisAI-V1.0-Spec-Core.md`：技术规格交付包（含 SQL、接口契约、Mermaid 图、44 项任务）

### 变更
- 金额统一为 micro-CNY 整数，避免浮点误差
- 账本拆分为 `ledger`（dev/runtime）与 `entry_source`（app/manual）
- 价格增加峰谷时段（DeepSeek 官方价格分高峰/空闲）
- 中文检索改为 FTS5 trigram，少于 3 字用 LIKE
- 备份改为逻辑 JSON + 可选 AES-256-GCM；PBKDF2 由 `@noble/hashes` 提供
- 流式超时改为首包/空闲/总超时；仅网络错误自动重试 1 次
- 自动路由增加默认模型价格上限，禁止自动升价
- 新增 `usage_source = none`，表示服务商明确拒绝且不计费
- 旧文档中“9 张表”的表述与 spec 冲突；以 spec 的 12 张业务表为准

### 实测
- `node docs/spec/schema/verify_v1_schema.mjs` → 33 项全部通过（Node v24.19.0，SQLite 3.53.3）
- `npx -y -p typescript@5.9.3 tsc --noEmit --strict ... docs/spec/contracts/jarvis-contracts.d.ts` → 0 error
- `node -v` → v24.19.0
- `npm -v` → 11.17.0
- `git --version` → 2.55.0.windows.5
- Node 内置 SQLite → 3.53.3，FTS5 trigram 可用

### 遗留
- 未创建任何业务代码；P1 尚未开始
- 未调用真实付费 API
- Expo Go 对 SDK 58 的支持、iOS 上 FTS5 trigram、`VACUUM INTO`、`withExclusiveTransactionAsync` 真机行为均未验证
- OpenAI 模型 ID/价格、“GPT-6 Luna”“GPT-6.1 Sol”名称未核实
- EAS 免费账号能否做 iOS 真机安装未核实
- 旧文档 `ARCHITECTURE.md` / `DATABASE.md` / `API.md` / `BUDGET.md` 与 spec 存在冲突，保留原文，待用户决定是否归档

---

## [SPEC v1.0.1] - 2026-11-09

### 修复
- 预算周期 `period_key` 增加月份校验：接受 `2026-01` / `2026-06` / `2026-12`，拒绝 `2026-00` / `2026-13` / `2026-19`
- V1 取消所有自动重试：`fetch` 异常无法可靠区分请求是否已发出；网络错误按预留额保守计入，用户手动重试视为新请求
- 明确“一次用户请求 = 一条流水”：`attempt_no` 在 V1 恒为 1；未来协议级重试每次尝试单独一行
- SQL 注释与 API 文档的重试/流水口径同步
- `PROJECT.md` 隐私表述改为：本地持久化，但模型请求会把必要上下文发送给所选服务商
- 所有文档统一为四个 Tab：对话、记忆、成本、设置

### 变更
- 备份默认加密；明文导出必须主动选择并勾选风险确认
- Expo SDK 先确认 Expo Go 兼容性，再锁定；禁止无条件使用 `create-expo-app@latest`
- Provider 新增可配置的 `chat_completions_path`、`models_path`、`supports_usage`
- LongCat、OpenCode Go 等统一走 Custom Provider，不内置模型 ID、价格、路径与能力
- 明确 V1 不支持 Responses API
- 类型契约同步新增 Provider 路径与 `supportsUsage`

### 测试
- `node docs/spec/schema/verify_v1_schema.mjs` → **42 项全部通过**（原 33 项，新增 9 项）
- 非法数据拒绝用例从 14 个增加到 19 个
- TypeScript 契约严格模式编译 → 0 error
- 文档结构：44 个任务、0 问题；相对链接 9 个、0 断链
- 未调用真实付费 API

### 交付
- 新增 `deliverables/JarvisAI-V1.0.1-Spec.zip`
- 新增 `JarvisAI-V1.0.1-Spec-Full.md`、`JarvisAI-V1.0.1-Spec-Core.md`、`DELIVERY-V1.0.1.md`
- 原 V1.0 ZIP、合并版与交付说明保留，不覆盖

### 遗留
- Expo Go 对候选 SDK 58 的支持未在 iPhone 上验证
- iOS 上 FTS5 trigram、`VACUUM INTO`、独占事务并发行为未验证
- LongCat / OpenCode Go 的路径、鉴权、SSE、usage、`max_tokens` 未验证
- OpenAI 模型与价格、GPT-6.1 Sol 名称未核实
- EAS 免费账号真机安装、PBKDF2 性能未验证

**结论**：建议冻结 V1.0.1 作为 P1 开发基线；真机与供应商验证按 P1–P3 执行。


---

> 文件结束。生成时间：2026-11-09T03:28:41.724Z。
> 自检：数据库结构 42 项通过；TypeScript 契约严格模式 0 error；文档链接 0 断链。
> 未验证事项见 `docs/spec/12-技术风险与待确认事项.md` 第 5 节。
