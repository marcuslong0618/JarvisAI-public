# JARVIS-CORE-FINISH-01 集成报告

- 任务：JarvisAI 2.0 核心功能完善冲刺
- 日期：2026-11-18
- 分支：`main`
- 基线 HEAD：`71311ede10b160865ffcd42d3e5117a524fde452`
- 执行模型：DeepSeek V4.1 Flash 1017
- Provider：`opencode-go`（模型 ID `deepseek-v4.1-flash`）
- 总结果：**PASS（含 1 项部分验证）**——三个模块均在 iPhone 真机完成验收；JMR 提案列表可区分性修复只完成单元验证，尚未真机复验

---

## 1. 总览

| 模块 | 结果 | 说明 |
|---|---|---|
| JEA-01 非敏感记忆自动写入 | PASS | 真实写入 JME，敏感 HOLD，凭据 DENY |
| JMR-UI-01 iOS 提案/审核 | PASS（提案可区分性待复验） | 真实列表、详情、人工审核、运行控制；页面可滚动 |
| COST-UI-01 成本中心 | PASS | 真实流水、真实 20 元开发预算；无演示数据 |
| 数据库 v6 | PASS | 无迁移、无新表、无新字段 |
| 全量回归 | PASS | 后端 1040 / 前端 518 / TypeScript 0 错误 |
| iPhone 真机 | PASS（1 项部分验证） | 自动记忆、身份问答、JMR、成本四项均通过；提案 ID 显示修复待复验 |

## 2. 模块结果

### 2.1 JEA-01 自动记忆

- 新增 `AutoMemoryService`，普通事实创建候选并调用 `ApprovalService.review(approve)`；
- 显式记忆请求识别 + 强第一人称资料识别，普通聊天 `NO_INTENT`；
- 健康、住址、财务、性、宗教、政治 → `PROTECTED` / `PENDING_AUTHORIZATION`；
- 凭据 → `DENIED`，不产生候选；
- 重复 → `DUPLICATE`；冲突 → `CONFLICT` 候选；写入失败 → `FAILED`；
- 只有真实权威记忆行存在才返回 `SAVED`；
- 记忆 Tab 支持总览、搜索、类型筛选、修改（JW-03 申请 + 审批）、两步遗忘。

真机结果：

- 「记住我喜欢喝美式咖啡」→ 回执“已保存到长期记忆”，记忆 Tab 可见并带“自动写入”；
- 真实库已有 `我叫梅凯龙`、`我喜欢喝美式咖啡`，`metadata.engine="auto-memory"`；
- 新会话问「我是谁？」→ 回答包含「梅凯龙」。

### 2.2 JMR-UI-01

- 记忆 Tab 内新增 `JMR 提案` 子页，不新增第五 Tab；
- 状态卡、提案列表、状态筛选、详情、冲突/过期标记、人工批准/拒绝、审核意见、运行卡；
- 审核真实调用 `POST /api/v1/jmr/proposals/{id}/review`，成功后重新读取服务端状态；
- 审核身份固定 `JarvisAI-iOS`，界面明确“未验证”，不伪造人类身份；
- 自动执行授权保持 `false`，**未实现自动审批**（符合任务安全要求）；
- 修复 JMR 页面纵向滚动：根节点改为 `ScrollView`，记忆 Tab 子容器改为 `flex:1`；
- 验收后追加修复：同规则提案 ID 共享前缀导致列表全部显示相同文字；已改为哈希尾段 + 来源记忆短 ID + 置信度“未提供”（真实库 69 条提案 / 69 个不同来源对，无重复数据）。

### 2.3 COST-UI-01

- 只读本机 App SQLite：`api_usage_logs`、`budget_periods`、`budget_reservations`；
- 今日/本月成本、Token、请求数、流水、开发预算 20 元、已用、剩余、百分比、治理级别；
- 日/月/单次预算无数据源 → “未配置”，不显示虚假 0 元；
- 治理页新增 JMR 状态只读卡（日/月预算为 0 → 未配置；自动执行显示关闭）；
- 无演示数据、无写入预算、无恢复演示数据入口。

## 3. 文件改动清单

### 3.1 JEA-01 / 记忆 Tab

新增：

- `jme/app/core/personal_sensitivity.py`
- `jme/app/services/auto_memory.py`
- `jme/tests/test_auto_memory.py`
- `src/components/memory/JmeMemoryEditModal.tsx`

修改：

- `jme/app/api/routes/extraction.py`
- `jme/app/schemas/extraction.py`
- `jme/app/container.py`
- `src/types/jme.ts`
- `src/services/jme/jmeClient.ts`
- `src/services/jme/memoryRetrievalService.ts`
- `src/services/ai/personaPromptBuilder.ts`
- `src/stores/chatStore.ts`
- `src/stores/jmeManagementStore.ts`
- `src/features/chat/ChatScreen.tsx`
- `app/(tabs)/memory.tsx`
- `app/jme.tsx`
- `tests/unit/jmeClient.test.ts`
- `tests/unit/chatStoreMemoryExtraction.test.ts`
- `tests/unit/memoryRetrievalService.test.ts`
- `tests/unit/memoryScreen.test.tsx`

### 3.2 JMR-UI-01

新增：

- `src/types/jmr.ts`
- `src/services/jmr/jmrClient.ts`
- `src/stores/jmrStore.ts`
- `src/features/jmr/JmrWorkspace.tsx`
- `src/features/jmr/index.ts`
- `tests/unit/jmrClient.test.ts`
- `tests/unit/jmrStore.test.ts`
- `tests/unit/jmrWorkspace.test.tsx`

修改：

- `app/(tabs)/memory.tsx`（嵌入 JMR 子页与待审核数）
- `src/features/jmr/JmrWorkspace.tsx`（滚动修复）

### 3.3 COST-UI-01

新增：

- `src/services/cost/costCenterRepository.ts`
- `src/services/cost/costCenterMath.ts`
- `src/services/cost/costCenterProvider.ts`
- `src/services/cost/jmrCostStatus.ts`
- `tests/unit/costCenter.test.ts`
- `tests/unit/costCenterScreen.test.tsx`

修改：

- `src/types/cost.ts`
- `src/stores/costStore.ts`
- `app/(tabs)/budget.tsx`
- `tests/unit/costScreen.test.tsx`

### 3.4 文档 / 证据

- `deliverables/reports/JEA-01-AUTO-MEMORY-REPORT.md`
- `deliverables/reports/JMR-UI-01-REPORT.md`
- `deliverables/reports/COST-UI-01-REPORT.md`
- `deliverables/reports/JARVIS-CORE-FINISH-01-INTEGRATION-REPORT.md`
- `deliverables/evidence/jarvis-core-finish-01/`
- `SMALL-ISSUES-BACKLOG.md`（追加 CORE-B01~B09）

## 4. 真实 API 调用链

### 4.1 自动记忆

```text
iOS 聊天完成
  → POST /api/v1/memories/auto-remember
  → AutoMemoryService
  → 敏感性/凭据/去重/冲突
  → ApprovalService.review(approve)
  → memory_records + approval_events + memory_audit_logs
  → 回执 SAVED/PROTECTED/DUPLICATE/CONFLICT/DENIED/FAILED
```

### 4.2 身份问答

```text
iOS 发送「我是谁？」
  → GET /api/v1/memories/hybrid-search?q=我是谁
  → 若命中身份问题：追加 q=用户姓名 名字 称呼
  → 合并去重（同 memory_id 取高分）
  → buildMemoryContext（Persona 策略、字符预算）
  → system prompt 注入
  → 真实 LLM 请求
```

### 4.3 JMR

```text
GET  /api/v1/jmr/status
GET  /api/v1/jmr/proposals?status=&page=&page_size=
GET  /api/v1/jmr/proposals/{id}
GET  /api/v1/jmr/conflicts
POST /api/v1/jmr/proposals/{id}/review
GET  /api/v1/jmr/runs/{task_id}
POST /api/v1/jmr/runs/{task_id}/pause|resume|cancel
```

### 4.4 成本

```text
iOS 成本 Tab
  → 本机 SQLite api_usage_logs（entry_source='app', voided_at IS NULL, ledger='dev'）
  → budget_periods（ledger='dev', period_key='once'）
  → budget_reservations（未过期预留）
  → 只读快照
  → CNY 展示
```

## 5. 数据库状态

| 项目 | 状态 | 证据 |
|---|---|---|
| 后端 schema 版本 | v6 | `schema_migrations` 最大版本 6 |
| 新增迁移 | 无 | 未修改 `jme/app/database/migrations.py` 或迁移版本 |
| 新增表/字段/索引 | 无 | 未执行 DDL |
| App SQLite 迁移 | v001~v006 未改 | 未新增 v007 |
| JMR 数据表 | 既有 `p1_tasks` / `p1_task_events` | 本次未建表 |
| 生产预算 | 20 CNY 未改 | `budget_periods` 只读 |
| 治理开关 | 未启用 | `JME_P1_GOVERNANCE_ENABLED` 未设置 |
| JMR 自动执行 | 关闭 | `/jmr/status` 返回 `automatic_execution_authorized=false` |

## 6. 数据安全核查

| 检查项 | 结果 | 说明 |
|---|---|---|
| 普通记忆走 JME 正式服务 | PASS | 只经 `ApprovalService.review` 写权威记忆 |
| 直接 SQL 写 `memory_records` | 未发生 | 无绕过 Lifecycle/Approval |
| 健康信息自动持久化 | 未发生 | `PROTECTED`，0 条权威记忆 |
| 住址/财务/性/宗教/政治 | 未自动写入 | 参数化测试全部 `PROTECTED` |
| 手机号等 PII | 未自动写入 | 候选内容脱敏后 HOLD |
| 凭据持久化 | 未发生 | `DENIED`，候选 0 行 |
| 重复记忆 | 不重复写 | `DUPLICATE` |
| 冲突记忆 | 不自动覆盖 | `CONFLICT` 候选待审核 |
| 写入失败伪成功 | 未发生 | `FAILED`，无 `memory_id` |
| 遗忘后检索 | PASS | 状态 `DELETED`，测试通过 |
| JMR 绕过 JME | 未发生 | 审核桥接走既有生命周期服务 |
| JMR 前端伪造审核成功 | 未发生 | 只认服务端 `status/audit_id` |
| 成本数据伪造 | 未发生 | 全部来自真实 SQLite |
| 预算门禁 | 未改变 | 20 元硬顶、阈值未改 |

## 7. 测试结果

### 7.1 前端

```powershell
npx tsc --noEmit
```

结果：**PASS**，0 错误。

```powershell
npx jest --runInBand
```

结果：

```text
Test Suites: 1 skipped, 74 passed, 74 of 75 total
Tests:       4 skipped, 518 passed, 522 total
```

说明：4 个 skip 为既有跳过项，本次未新增跳过、未删除断言。最终一轮 Jest 日志：`deliverables/evidence/jarvis-core-finish-01/frontend-jest-final2.log`。

### 7.2 后端

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```

结果：

```text
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0
[P0-03A GATE(plugin)] RESULT collected=1040 executed=1040 passed=1040 failed=0 skipped=0
```

P0-03A 安全/整改门禁：`safety=27/27 remediation=40/40 total=1040 ok=True`。

### 7.3 专项测试

| 专项 | 结果 |
|---|---|
| JEA 自动记忆（17 用例） | PASS |
| JMR 客户端/store/界面（31 用例） | PASS |
| 成本中心（20 用例） | PASS |
| 遗留成本页回归（2 用例） | PASS |
| 身份检索扩展（1 用例） | PASS |
| JME 记忆 Screen（9 用例） | PASS |
| JMR 提案可区分性（1 用例） | PASS |

## 8. iPhone 真机验收

设备：iPhone 14 Pro / iOS 27.0.1 / Expo Go 58.0.8
后端：`http://192.168.1.4:8777`
Tunnel：`exp://<USER>-expo-tunnel.on.expo.app`

| 验收项 | 结果 | 证据 |
|---|---|---|
| 四 Tab 正常 | PASS | 用户确认 |
| 主题/布局正常 | PASS | 用户确认 |
| 记忆自动写入 | PASS | 「记住我喜欢喝美式咖啡」保存回执 + 记忆 Tab 可见 |
| 记忆来源/自动写入标签 | PASS | 真实 `metadata.engine="auto-memory"` |
| 新会话「我是谁」 | PASS | 回答包含「梅凯龙」 |
| JMR 提案页滚动 | PASS | 修复后用户确认 |
| JMR 提案卡片可区分 | 部分验证 | 单元测试 PASS；**尚未在新 Bundle 上真机复验**（修复本身为显示层，未改后端/数据） |
| JMR 详情/审核入口 | PASS | 用户确认；设备日志实际 `POST /review` 返回 200（两次） |
| 成本真实金额/流水/预算 | PASS | 用户确认；无演示数据 |
| 身份扩展检索真实执行 | PASS | 设备日志：`q=我是谁` 后追加 `q=用户姓名 名字 称呼`，随后 LLM 请求完成 |
| 网络错误提示 | PASS | 既有错误态保留 |
| 页面滚动 | PASS | 记忆/JMR/成本均正常 |
| 崩溃/白屏 | 未发现 | 验收过程无崩溃 |

未采集本轮截图；证据以真实数据库行、后端日志和用户真机确认记录在 `deliverables/evidence/jarvis-core-finish-01/device-acceptance.md` 与 `device-api-log-excerpt.txt`。

## 9. A 类问题

**无未隔离 A 类问题。**

说明：开发过程中曾出现两次“看起来失败”的现象，均定位为工具/构建假象，不是产品缺陷：

1. 通过 PowerShell 管道向 Python 传中文时被转成 `?`，导致本地探针误报 `NO_INTENT`；改用 UTF-8 文件/真实 HTTP 后返回 `SAVED`/`DUPLICATE`。
2. 真机初期仍运行旧 Bundle，未包含 `autoRemember` 调用；重新加载新 Tunnel 后完成真实写入。

JMR 列表不可滚动曾阻断真机验收，已在本任务修复并复测通过。JMR 提案“看起来全部相同”为显示层缺陷（`shortId` 截断），数据层无重复，已修复并补测试。

## 10. B 类问题

已登记到 `SMALL-ISSUES-BACKLOG.md`：

- CORE-B01：`RESOLVED` 归一化为 `APPROVED`，无法独立筛选。
- CORE-B02：运行接口无 `created_at`、无任务列表 API。
- CORE-B03：无独立冲突聚合页。
- CORE-B04：成本流水仅最近 50 条，无分页。
- CORE-B05：日/月/单次预算无本地数据源，固定未配置。
- CORE-B06：敏感候选无 App 内授权入口（保持 fail-closed）。
- CORE-B07：切换会话未主动清空旧记忆回执 Banner。
- CORE-B08：语义等价的姓名记忆可能共存，文本去重不做实体级合并。
- CORE-B09：62 条待审核冲突提案需逐条人工审核；批量操作涉及审核安全边界，待负责人决策。

## 11. 未完成 / 明确未实现

1. **JMR 自动审批**：按任务安全要求不实现，提案必须人工审核。
2. **JMR 自动调度/自动执行**：保持关闭，未开启。
3. 敏感记忆授权 UI：当前只 HOLD，不自动写入；后续需经过批准的授权机制。
4. JMR 运行列表与创建时间：后端 API 未提供，页面如实显示“未提供/暂无”。
5. JMR 完整审核历史：API 只暴露快照与最近回执。
6. 成本日/月/单次预算：本地账本无维度，固定“未配置”。
7. 本轮未采集截图证据。
8. **JMR 提案 ID 显示修复的真机复验**：单元测试通过，尚未在 iPhone 新 Bundle 上确认。
9. 62 条待审核冲突提案的批量处理：涉及审核安全边界，未实现。

## 12. Git 工作区

- 分支：`main`
- HEAD：`71311ede10b160865ffcd42d3e5117a524fde452`
- 未执行 `commit`、`push`、`reset --hard`、`clean`、`checkout`、`stash`；
- 工作区包含本次改动、上一任务 JMR-FINISH-01 的未提交改动，以及既有文档改动；
- 未删除、未覆盖任何他人未提交修改；
- 新增/修改文件清单见第 3 节，完整状态以 `git status` 为准；
- 验收后已停止本地后端与 Expo 进程；未删除任何仓库内证据或报告文件。

## 13. 并行 Agent 分工与集成

| 角色 | 范围 | 结果 |
|---|---|---|
| 主 Agent | JEA-01 后端、自动记忆接入、记忆 Tab、身份检索、集成、全量测试、报告 | 完成 |
| Agent B | 仅 `src/types/jmr.ts`、`src/services/jmr/**`、`src/stores/jmrStore.ts`、`src/features/jmr/**`、JMR 测试 | 完成，30 测试通过 |
| Agent C | 仅 `src/types/cost.ts`、`src/services/cost/**`、`src/stores/costStore.ts`、`app/(tabs)/budget.tsx`、成本测试 | 完成，20 测试通过 |

文件所有权约束执行情况：

- Agent B/C 未修改 `jme/` 后端、`app/(tabs)/memory.tsx`、聊天/JME store；
- 主 Agent 负责跨模块集成：记忆 Tab 嵌入 JMR、成本治理页 JMR 状态卡、JMR 滚动修复、成本旧测试更新；
- Agent 各自测试通过后，主 Agent 重新执行 tsc、全量 Jest、全量后端和真机验收，未把子任务测试当作集成结果。

模型披露：

- 主 Agent：DeepSeek V4.1 Flash 1017，Provider `opencode-go`；
- Agent B/C：未显式指定模型，使用运行环境默认模型；其报告未单独记录模型版本，此处如实披露该元数据缺口。

## 14. 交付物

- `deliverables/reports/JEA-01-AUTO-MEMORY-REPORT.md`
- `deliverables/reports/JMR-UI-01-REPORT.md`
- `deliverables/reports/COST-UI-01-REPORT.md`
- `deliverables/reports/JARVIS-CORE-FINISH-01-INTEGRATION-REPORT.md`
- `deliverables/evidence/jarvis-core-finish-01/device-acceptance.md`
- `deliverables/evidence/jarvis-core-finish-01/device-api-log-excerpt.txt`
- `deliverables/evidence/jarvis-core-finish-01/backend-pytest-final.log`
- `deliverables/evidence/jarvis-core-finish-01/backend-pytest-final.xml`
- `deliverables/evidence/jarvis-core-finish-01/frontend-jest-final.log`
- `deliverables/evidence/jarvis-core-finish-01/typescript-final.txt`
- `deliverables/evidence/jarvis-core-finish-01/jmr-proposal-distinctness.txt`
- `deliverables/evidence/jarvis-core-finish-01/jmr-proposal-distinctness.py`
- `deliverables/evidence/jarvis-core-finish-01/frontend-jest-final2.log`
