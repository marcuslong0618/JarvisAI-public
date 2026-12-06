# JARVIS-CORE-FINISH-01 真机验收记录

- 设备：iPhone 14 Pro / iOS 27.0.1 / Expo Go 58.0.8
- 后端：Windows 10 / `http://192.168.1.4:8777`（`JME_HOST=0.0.0.0`）
- Expo Tunnel（2026-11-18 验证）：`exp://<USER>-expo-tunnel.on.expo.app`
- 数据源：真实 JME `jme/data/jme.db`；真实 App SQLite 成本账本

## 1. 自动记忆

用户操作：在对话发送「记住我喜欢喝美式咖啡」，聊天显示“已保存到长期记忆”，记忆 Tab 可见新记忆并带“自动写入”标签。

真实数据库证据（只读查询）：

```text
70837e923d044bfa9f94791ad1bdcf7e | 我喜欢喝美式咖啡 | PROFILE | ACTIVE | 2026-11-18T00:53:04.832535+00:00
metadata: {"candidate_id": "e563cd3e49f847078e01f59254683a4b", "engine": "auto-memory", "extracted": true}

ad1d37a9c0764994b7cb3d5a3497ff87 | 我叫梅凯龙 | PROFILE | ACTIVE | 2026-11-17T10:23:17.109567+00:00
metadata: {"candidate_id": "58c160944d9945219d6526cebaad164d", "engine": "auto-memory", "extracted": true}
```

候选状态：

```text
e563cd3e49f847078e01f59254683a4b | APPROVED | 我喜欢喝美式咖啡 | auto-memory | MANUALLY_APPROVED | ALLOWED
58c160944d9945219d6526cebaad164d | APPROVED | 我叫梅凯龙       | auto-memory | MANUALLY_APPROVED | ALLOWED
```

说明：`MANUALLY_APPROVED` 是既有 `ApprovalService` 对“经审批写入”的统一结果标签；自动记忆路径由服务端调用审批服务，不需要用户逐条点击。

## 2. 新会话身份问答

用户操作：新开会话，发送「我是谁？」。结果：助手回答包含「梅凯龙」。

真实检索证据（`GET /api/v1/memories/hybrid-search?q=姓名`）：

```text
d3f0484a3a474d89b55e6b481543cde8 | 用户姓名为梅凯龙，出生日期 2003-06-18。 | score 1.0
```

本轮修复前的 `q=我是谁` 结果中姓名记忆排在第 6 位；修复后身份类问题会追加一次 `用户姓名 名字 称呼` 真实 JME 检索并合并结果，再由既有 `buildMemoryContext` 注入 system prompt。

## 3. JMR 提案

用户操作与结果：

- 记忆 Tab →「JMR 提案」可上下滚动。
- 提案列表、状态筛选、提案详情可打开。
- 详情内提供批准/拒绝与审核意见；本轮确认页面与详情正常。
- 历史设备会话已实际提交 `POST /api/v1/jmr/proposals/{id}/review`，后端返回 200（见服务端日志）。
- `automatic_execution_authorized` 显示为 `false`；未实现自动审批，符合安全边界。

## 4. 成本 Tab

用户确认：成本 Tab 显示真实金额、真实调用流水与 20 元开发预算，无模拟金额。

技术来源：本机 App SQLite `api_usage_logs`（`entry_source='app' AND voided_at IS NULL`）、`budget_periods`（`ledger='dev' AND period_key='once'`）、`budget_reservations`。未采集具体金额截图，报告不虚构任何数值。

## 5. 总体体验

用户确认：四 Tab 正常、页面滚动正常、网络错误有提示、后台服务恢复正常。

## 6. 追加验收：JMR 提案列表可区分性

用户反馈（2026-11-18 09:07 截图）：JMR 提案页 5 张卡片全部显示 `提案 jmr-CONFLICT…`，疑似重复数据。

只读核查（`memory_corrections`）：

```text
total_rows=69
distinct_ids=69
distinct_source_pairs=69
duplicate_pairs=0
pending=62
```

结论：数据无重复；旧 `shortId` 截取前 12 字符恰好只含 `jmr-CONFLICT` 前缀，导致显示相同。

修复后显示（同一数据）：

```text
jmr-CONFLICT-30453b64c2fe33e1 -> 提案 30453b64c2…（含来源记忆 07285275 / a8a84f29）
jmr-CONFLICT-34c161fdf3aae27d -> 提案 34c161fdf3…
```

该修复属显示层变更，未修改后端 API、未修改任何提案数据。修复后全量 Jest 518 通过。**修复后尚未在新 Bundle 上真机复验**，因此真机状态记为“部分验证”。

## 7. 数据库

- `schema_migrations` 最大版本：`6`
- 本轮未新增迁移、未新增表或字段。
- JME 真实库记忆总数（验收时）：173
