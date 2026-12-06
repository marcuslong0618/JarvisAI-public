# JMR-DEVICE-TEST-01 · JarvisAI 2.0 iPhone 真机实测报告

> **任务**：JMR-DEVICE-TEST-01 · iPhone 真机实测
> **日期**：2026-11-17（GMT+8）
> **项目**：`D:\JarvisAI`
> **实际执行模型**：DeepSeek V4.1 Flash（Provider `opencode-go`，Model ID `deepseek-v4.1-flash`，会话标记 `1017`）
> **结论**：App 基础交互、真实 AI 聊天、JME 连接与检索、JMR 后端 API、审核链路、数据隔离均通过；**iOS 端没有 JMR 提案/审核 UI，成本页未接入真实数据**，两项按 BLOCKED 记录。未发现 A 类问题。

---

## 1. 真机与环境

| 项 | 实际值 | 来源 |
|---|---|---|
| 手机 | **iPhone 14 Pro** | 用户在手机“关于本机”读取 |
| iOS | **27.0.1** | 用户读取 |
| Expo Go | **58.0.8** | 用户读取 |
| Expo SDK | `~58.0.23` | `package.json` |
| Expo CLI | `58.1.19` | `npx expo --version` |
| Node | `v24.19.0` | `node --version` |
| Windows | Windows 10 专业版 10.0.19045 | `Win32_OperatingSystem` |
| 运行方式 | **Expo Go + `npx expo start --tunnel`** | 实际启动 |
| Expo Tunnel URL | `http://<USER>-expo-tunnel.on.expo.app` | Expo 日志 |
| Windows LAN IP | `192.168.1.4` | `ipconfig` |
| 手机 LAN IP | `192.168.1.243` | 后端访问日志 |
| 后端 | `python -m app.main`，`JME_ALLOW_REMOTE=1`、`JME_HOST=0.0.0.0`、`JME_PORT=8777` | 实际启动 |
| 生产治理开关 | **运行时 `governance_active=false`**；未设置 `JME_P1_GOVERNANCE_ENABLED` | `/api/v1/jmr/status` + 进程环境 |
| 数据库 | v6，`schema_migrations=[1..6]` | 只读查询 |

说明：`system_settings.p1.governance_enabled` 在库中存在历史值 `1`，这是此前 `install_p1_schema` 的安装标记；代码运行态只看 `JME_P1_GOVERNANCE_ENABLED`/Settings，本次该开关未设置，`governance_active=false`。该历史值未被本任务修改。

---

## 2. 前端启动日志

证据：`deliverables/evidence/jmr-device-test-01/expo-startup-and-runtime.log`

```text
Starting project at D:\JarvisAI
Starting Metro Bundler
Waiting on http://<USER>-expo-tunnel.on.expo.app
Logs for your project will appear below.
iOS Bundled 1382ms node_modules\expo-router\entry.js (1366 modules)
iOS Bundled 12ms src\services\repositories\sqliteChatRepository.ts
...
INFO  [JarvisAI:info] chat request started {"providerId":"prv_mwin4w2m_3012","modelId":"deepseek-v4.1-flash","conversationId":"conv_mwc0z95x_g","messageCount":24,"estimatedInputTokens":4267}
INFO  [JarvisAI:info] chat request completed {"providerId":"prv_mwin4w2m_3012","modelId":"deepseek-v4.1-flash","conversationId":"conv_mwc0z95x_g","totalMs":10222,"latencyMs":10220,"usageSource":"provider","finishReason":"stop","outputChars":288}
```

---

## 3. 后端启动日志

证据：`deliverables/evidence/jmr-device-test-01/backend-initial.log`、`backend-restart.log`

```text
INFO:     Started server process [18340]
INFO:     Application startup complete.
INFO:     Uvicorn running on http://0.0.0.0:8777 (Press CTRL+C to quit)
INFO:     192.168.1.243:65507 - "GET /health HTTP/1.1" 200 OK
INFO:     192.168.1.243:65507 - "GET /api/v1/memories/candidates?page=1&page_size=100 HTTP/1.1" 200 OK
INFO:     192.168.1.243:65513 - "GET /api/v1/memories/hybrid-search?... 200 OK
```

受控停机阶段，Expo 日志出现：

```text
WARN  [JarvisAI:warn] JME health check failed {"code":"network"}
```

恢复后，后端重新监听 `0.0.0.0:8777`，手机再次出现 `/health`、`/memories`、`/candidates` 200。

---

## 4. 手机与后端网络连通

| 检查 | 结果 |
|---|---|
| iPhone Safari 打开 `http://192.168.1.4:8777/health` | **PASS**，HTTP 200，`status=ok`、`database_connected=true`、`schema_version=6` |
| App JME 连接状态 | **PASS**，“已连接” |
| 手机请求来源 | `192.168.1.243`，同网段 `192.168.1.0/24` |
| 后端自测 LAN 地址 | `http://192.168.1.4:8777/health` 200 |
| “手机不能使用 localhost” | 已避免；App 中配置 `http://192.168.1.4:8777` |

---

## 5. 真机测试结果

### A. App 启动与基础交互

| 测试 | 结果 | 证据 |
|---|---|---|
| Expo Go 扫码/URL 加载 | **PASS** | Expo 日志 iOS Bundled 1366 modules |
| 四个 Tab（对话/记忆/成本/设置）切换 | **PASS** | 用户实测 |
| 白屏、崩溃、布局错位 | **PASS（未发现）** | 用户实测 |
| 聊天输入框、键盘、滚动 | **PASS** | 用户实测 |
| 浅色/深色主题 | **PASS** | 用户实测 |

### B. 真实 AI 聊天

| 测试 | 结果 | 证据 |
|---|---|---|
| 手机发送真实消息 | **PASS** | Expo 日志 `chat request started` |
| AI 真实返回 | **PASS** | 日志 `providerId=prv_mwin4w2m_3012`、`modelId=deepseek-v4.1-flash`、`finishReason=stop`、`outputChars=288`、`usageSource=provider` |
| SSE 流式输出 | **PASS** | 用户实测流式；App 使用 `streamFetch` |
| 请求到达 JME 后端 | **PASS（检索链路）** | 后端日志 `GET /api/v1/memories/hybrid-search... 200` |
| 消息持久化 | **PASS** | 退出会话/重进后历史仍在（用户实测） |
| 网络异常提示 | **PASS（后端停机场景）** | Expo 日志 `JME health check failed {"code":"network"}`，App 未崩溃；用户确认提示正常 |

> AI Provider 请求由手机直接发往厂商 API，不经过 JME 后端；因此“AI 请求到达 JME 后端”只适用于 JME 记忆检索链路。真实模型回复由 Expo 日志的 provider/model/finishReason 证明。

### C. JMR 后端真实运行

| 测试 | 结果 | 证据 |
|---|---|---|
| `GET /api/v1/jmr/status` | **PASS** | HTTP 200，`p1_schema_installed=true`、`governance_active=false`、`automatic_execution_authorized=false` |
| `POST /api/v1/jmr/runs` | **PASS** | HTTP 200；task 1 产出 70 条 PENDING；task 2 幂等重跑 `created=0`、`skipped_idempotent=70` |
| `GET /api/v1/jmr/runs/{task_id}` | **PASS** | 两个 task 均 200、`SUCCEEDED`、`event_count=3` |
| `GET /api/v1/jmr/proposals` | **PASS** | HTTP 200，`total=70`，真实派生行 |
| `GET /api/v1/jmr/conflicts` | **PASS** | 初始 HTTP 200、`total=68`；审核 3 条后 PENDING 口径 65 |
| 不使用 Mock | **PASS** | 响应来自真实 SQLite，`proposal_id` 可在库中反查 |
| P1 schema 缺失 | **PASS** | v6 副本删除 P1 两表后：`status` 200 且 `p1_schema_installed=false`；`POST /runs` 409 `p1_schema_missing` |
| 自动执行授权关闭 | **PASS** | `automatic_execution_authorized=false` |

### D. JME/JMR 人工审核链路

| 测试 | 结果 | 说明 |
|---|---|---|
| 提案展示 | **BLOCKED** | **iOS 无 JMR 提案列表/详情/审核 UI**；仅 JME 候选与记忆有 UI。后端 API 正常，已登记 `DEVICE-B01` |
| 审核身份要求 | **PASS** | `actor=system` → HTTP 403 `non_human_actor_forbidden` |
| reject | **PASS** | HTTP 200，`status=REJECTED`，`audit_id` 存在 |
| approve | **PASS** | HTTP 200，`status=APPROVED`，`source=jmr_review_bridge`；未提供 `corrected_content`，`memory_records` 不变 |
| 过期提案 | **PASS** | 派生 metadata 设为过期后 review → HTTP 409，行置 `VOID` |
| 来源记忆变化 | **PASS（隔离 v6 副本）** | 修改副本源记忆后 review → HTTP 409 `jmr_source_stale`，行置 `VOID` |
| JMR 不直接写 memory_records/candidates | **PASS** | 静态扫描 0 命中；审核前后 `memory_records=172`、内容 SHA-256 不变；`memory_candidates=14` |
| 不存在绕过 LifecycleService 的入口 | **PASS** | 通用 `POST /memories/corrections/{id}/resolve` → 409 `jmr_review_required`，行保持 PENDING |

**本轮没有批准任何真实记忆写入**：approve 的是 CONFLICT 提案且未提供 `corrected_content`，只记录选择，不重写 `memory_records`。

### E. 成本治理

| 测试 | 结果 | 说明 |
|---|---|---|
| 成本页面打开 | **PASS** | 页面正常 |
| 真实成本数据展示 | **BLOCKED** | 页面明确显示“功能未接入/暂无可展示的成本数据”；客户端成本读取未接入（`DEVICE-B02`） |
| 预算门禁/超预算行为 | **NOT TESTED** | 设备 UI 无真实成本数据；后端 `CostGovernor` 门禁此前自动化测试通过，本任务未改预算、未做真机超预算注入 |
| 生产预算是否被修改 | **PASS（未修改）** | 未改环境变量、未改配置、未调用预算写入 |

### F. 网络与异常

| 测试 | 结果 | 说明 |
|---|---|---|
| 切换 Wi-Fi/移动网络 | **BLOCKED** | 关闭 Wi-Fi 后 **Expo Go 本身**提示 “There was a problem running the requested project. The network connection was lost.”，无法进入 App 内错误路径；恢复 Wi-Fi 后正常 |
| 后端连接失败提示 | **PASS** | 受控停止 Windows 后端后，Expo 日志 `JME health check failed {"code":"network"}`，用户确认提示正常、未崩溃；重启后恢复“已连接” |
| 请求超时 | **NOT TESTED** | 未构造可控超时（后端停机表现为连接失败，不是 8s 超时） |
| 重复提交 | **PASS** | 流式回复中再次点击发送，未产生重复消息/请求（用户实测） |
| App 后台恢复 | **PASS** | 切后台再回前台，会话与历史正常（用户实测） |
| 重新进入会话 | **PASS** | 历史消息仍在（用户实测） |

---

## 6. JMR API 证据

完整响应摘要：`deliverables/evidence/jmr-device-test-01/api-evidence-summary.md`

### 6.1 status

```json
{
  "governance_active": false,
  "p1_schema_installed": true,
  "p1_tables_present": ["p1_tasks", "p1_task_events"],
  "algorithm_version": "jmr-v1",
  "llm_online": false,
  "expired_pending": 0,
  "breaker_tripped": false,
  "automatic_execution_authorized": false,
  "daily_spend_cny": 0.0,
  "monthly_spend_cny": 0.0,
  "daily_budget_cny": 0.0,
  "monthly_budget_cny": 0.0
}
```

### 6.2 run

```json
{"data":{"task_id":"DEVICE-JMR-20261117-2","run_id":"device-run-2","status":"SUCCEEDED","created":{"MERGE":0,"CONFLICT":0,"STATUS_CHANGE":0,"SUMMARY":0},"skipped_idempotent":70,"memory_rows":169,"projection_digest":"38f61d6d635c90e107d5617390fc2d5d33ff6e478ee92c94d017edaa07f0d954","failure_reason":"","cost_cny":0.0,"cost_status":"ALLOW","degradation":"","retry_count":0,"retry_eligible":false,"expired_voided":0,"breaker_tripped":false}}
```

首轮 task 1 最终 `SUCCEEDED`，库中 70 条派生行归属 `task_id=DEVICE-JMR-20261117-1`；第二轮验证了真实 upsert 幂等（`skipped_idempotent=70`）。

### 6.3 P1 缺失

```json
HTTP 409
{"error":{"code":"p1_schema_missing","message":"P1 task tables are not installed; JMR runs require them (missing: p1_tasks, p1_task_events)","details":{"code":"p1_schema_missing","missing":["p1_tasks","p1_task_events"]}}}
```

### 6.4 review

- reject：HTTP 200，`status=REJECTED`。
- approve：HTTP 200，`status=APPROVED`，`authoritative=false`。
- 非人类 actor：HTTP 403 `non_human_actor_forbidden`。
- 过期：HTTP 409，行 `VOID`。
- 来源变化（隔离 v6 副本）：HTTP 409 `jmr_source_stale`，行 `VOID`。
- 通用 lifecycle 绕过：HTTP 409 `jmr_review_required`，行仍 `PENDING`。

---

## 7. 数据库状态核对

| 项 | 实测 |
|---|---|
| `schema_migrations` | `[1,2,3,4,5,6]` |
| `MIGRATIONS` | 长度 6，未改 |
| `memory_records` | 172 行 |
| `memory_candidates` | 14 行 |
| `memory_records` 内容 SHA-256 | `8904eb6f7de3881424581894ec162f2e73f67bc70f63d3af74f526c14aaaab80`（JMR run/审核前后不变） |
| JMR 派生行 | 70 条：68 CONFLICT / 1 STATUS_CHANGE / 1 SUMMARY；审核后 66 PENDING、1 REJECTED、1 RESOLVED、1 VOID、1 SUMMARY PENDING |
| `p1_tasks` / `p1_task_events` | 2 / 6（两个 DEVICE-JMR task） |
| 治理运行态 | `governance_active=false` |
| 迁移/DDL | 无；未执行任何迁移 |
| 生产预算 | 未修改 |

---

## 8. A 类 / B 类问题

### A 类重大问题

**未发现。**

未发现：核心功能不可用、数据丢失/错误、审批绕过、权限/安全漏洞、自动执行意外开启、关键 API 虚假成功。

### B 类问题（已追加到 `SMALL-ISSUES-BACKLOG.md`）

| 编号 | 问题 |
|---|---|
| `DEVICE-B01` | iOS 无 JMR 提案列表/详情/审核 UI；JMR 只能通过 HTTP API 验证。后端 API 正常，不影响既有 JME 候选审批 |
| `DEVICE-B02` | 成本 Tab 按设计显示“功能未接入”，不展示真实成本/预算；真机无法验证成本门禁展示 |
| `DEVICE-B03` | 临时空数据目录首次 JMR 审核会触发 FastEmbed 初始化/下载重试，请求可能超过 30 秒；生产模型缓存存在时未复现 |
| `DEVICE-B04` | 长会话出现 `VirtualizedList: You have a large list that is slow to update` 警告；用户未报告明显卡顿 |

---

## 9. 未覆盖内容

- iOS 端 JMR 提案 UI（不存在，见 `DEVICE-B01`）。
- summary approve / merge confirm 等会创建或改写权威记忆的 JMR 审核路径；本轮未获授权执行真实记忆写入。
- 成本页真实数据、预算预警、超预算停止的设备级验证。
- 设备 Wi-Fi 关闭后的 App 内网络错误（Expo Go 自身先丢失 Tunnel）。
- 精确 8 秒/请求超时注入。
- 生产治理激活态（本任务明确未启用）。
- JMR 长任务后台/定时执行（本任务明确未开启自动执行）。
- SSE 帧级抓包；仅以用户观察 + Expo 请求日志证明流式。

---

## 10. Git 工作区状态

| 项 | 值 |
|---|---|
| 分支 | `main` |
| HEAD | `71311ede10b160865ffcd42d3e5117a524fde452` |
| 工作区变更 | 54 项既有 JMR/文档/证据变更，全部保留 |
| Git 写操作 | 无 commit / push / reset / clean / checkout / stash |
| JMR 交付代码 | `jme/app/jmr/bridge.py`、`jme/app/api/routes/jmr.py`、`jme/app/jmr/service.py` 等仍在工作区 |
| 测试删除/跳过 | 无 |

---

## 11. 实际执行模型

- **模型**：DeepSeek V4.1 Flash
- **Provider / Model ID**：`opencode-go` / `deepseek-v4.1-flash`
- **会话标记**：`1017`
- **版本可核实性**：名称/版本来自当前会话环境声明；无法通过仓库文件或命令行独立验证服务端具体构建。
- **App 内对话模型**：`deepseek-v4.1-flash`（Expo 日志实际记录，与执行 Agent 模型无关）。

---

## 12. 停止声明

本任务已完成真机实测并停止：

- 不自动修复 `DEVICE-B01/02/03/04`；
- 不进入 JMR-UI、成本客户端或网络层新开发；
- 不启用生产治理、不迁移数据库、不修改生产预算；
- 不自动 commit / push / deploy；
- 等待负责人验收本报告。

测试结束后已停止 expo/Metro 与 `8777` 后端进程；临时 `8778/8779/8780` 验证实例也已关闭。
