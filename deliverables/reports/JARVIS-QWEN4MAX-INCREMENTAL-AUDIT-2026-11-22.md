# JarvisAI 第二阶段增量独立只读审计报告（Qwen4-Max）

- 审计日期：2026-11-22（Windows，PowerShell）
- 审计代理：Qwen4-Max（OpenCode 主代理，**单代理顺序执行**）
- 证据基线：`HEAD = 809f62d0f56590d0299e44215fd35ff946f97a99`（`main`，与 `origin/main` 一致）
- 审计范围：`6e71cf6`、`45f3b59`、`e8d6366`、`9aac904`、`d4b09d7`、`9b26ab8`、`9f3fbb4`
- 审计性质：严格只读独立复审。交付报告一律作为**待核对声明**，全部结论以源码 + 亲自实跑命令 + 项目外探针为证。

> 并行度说明：任务开始时曾分派 2 个只读调查子代理，均被取消/配额超限终止（`Allocated quota exceeded`）。
> 用户随后将上限收紧为 1 个智能体，**本报告全部结论均由主代理亲自取证**，未采用任何子代理摘要。

---

## 1. 一句话终审裁定

**CONDITIONAL PASS。**

- **① 是否准许重启本机生产 `8777` 并执行 JKG 软失效 `dry_run`？**
  **准许**（技术层面）。A-1 / C-1 两个 A 级阻断缺陷已亲自探针验证关闭；`dry_run=true` 经文件 SHA-256 + 逐表计数 + `sqlite_master` 三重比对证实**严格零写**；6 个提交零 DDL、零反向写入。
  **但附两条强制说明**：(a) 本机 `8777` 当前**并未监听**（`Get-NetTCPConnection -LocalPort 8777 -State Listen` 返回空），所谓"重启"实为**启动**；(b) 启动生产服务属生产操作，按项目规则需**用户单独显式授权**，本审计不代为决定、也未执行。

- **② 是否准许给第二阶段关门并启动 `MCE-01B` / `UI-POLISH-01`？**
  **有条件准许**。五条红线全部 PASS，P0 缺陷 **0 项**，可以关门。但存在 **3 项 P1**（见 §3），其中 `P1-01` 会使软失效机制在后续规则演化中**永久失效**，建议先修或书面接受风险再进入下一阶段；三项均不阻断只读性质的 `MCE-01B` / `UI-POLISH-01` 开工。

---

## 2. 五条红线逐项核验表

| # | 红线 | 状态 | 核验方式 | 精确证据 |
|---|---|---|---|---|
| 1 | JME Schema v6 零 DDL | **PASS** | `git diff --name-only`＋新增 DDL 正则扫描＋探针 `sqlite_master` 前后比对 | `git diff --name-only 6e71cf6~1 9f3fbb4 -- jme/app/database/ jme/scripts/` → **空**；`git diff 6e71cf6~1 9f3fbb4 -- jme/app/` 中 `^\+.*(CREATE TABLE\|ALTER TABLE\|DROP TABLE\|CREATE INDEX)` → **0 命中**；探针 S1/S4 `sqlite_master_identical=true`；临时库 `schema_migrations` 计数 = **6** |
| 2 | JME 唯一权威边界 / 零反向写入 | **PASS** | 静态 import/SQL 扫描＋探针权威表计数比对 | `jme/app/{services,repositories,database,core}/*.py` 中 `from ..jkg\|from ..mce\|import jkg\|import mce` → **0 命中**；`jme/app/{jkg,mce}/*.py` 中 `UPDATE/INSERT/DELETE memory_records\|memory_audit` → **0 命中**；S1 `counts_identical=true`（`memory_records` 250→250、`memory_audit_logs` 250→250）；S4 `auth_counts_unchanged=true` |
| 3 | 凭据/PII/注入双层拦截＋退役记忆不泄漏 | **PASS**（附 1 项契约缺口，见 P1-03） | 真实容器探针＋**故意重建孤儿向量点**的纵深防御测试＋MCE 消费侧源码核验 | S2：`auto_merge` 后来源 `MERGED/REMOVED`、向量点仅剩产物；`hybrid.search(status=ACTIVE)` 不返回来源；**故意把 MERGED 来源的向量点以 `payload.status=ACTIVE` 重新 upsert 后，hybrid 仍不返回它**（`C1_hybrid_filters_orphan=true`）；`auto_expire` 后 `ARCHIVED/REMOVED`、点已删、hybrid 不泄漏。根因修复：`container.py:139-141` 注入 `memory_service`；`hybrid_search_service.py:207-208` 新增 `rec.status != status → continue`；FTS 分支由 `memory_repository.py:104,109,118` 的 `JOIN memory_records m ... AND m.status=:status` 权威过滤。MCE 侧 `reconstructor.py:548-552` 三重过滤（`selected_ids` ∧ `source_memory_valid is True` ∧ `status=="ACTIVE"`）＋`:580,589` `valid_only=True` ∧ `edge.is_valid` |
| 4 | 零越界修改 | **PASS** | 生产库/模型目录/git 三重前后比对＋端口探测 | `jme/data/jme.db` SHA-256 审计前后**完全一致**：`352964C7FA3E4EF0E71F5FE4FC94FB2810C1742B0A02AE40C9D005D8EF2EDC55`；`jme/data/models` 全量文件清单与字节数前后**逐项一致**（含 0 字节 `model_optimized.onnx`，未发生下载）；`git status` 前后均为 `M deliverables/reports/JARVISAI-PROJECT-STRUCTURE-REPORT-2026-11-20.md` + `?? .opencode/`（**均非本审计产生**）；`8777` 全程未监听、未访问；全部探针位于项目外 `%TEMP%\opencode\jarvis_audit_2026_11_22\` |
| 5 | 全量回归与门禁实跑 | **PASS** | 亲自实跑后端全量＋门禁＋前端 `tsc`/`jest` | 后端：`2465 passed / 0 failed / 0 skipped`，exit 0；门禁 `collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False`、`filters=none`、`safety=27/27 remediation=40/40 critical=19/19`。前端：`tsc --noEmit` **exit 0 / 0 错误**；`jest --runInBand` **886 passed / 0 failed / 4 skipped**，exit 0（详见 §5.2 关于首轮 3 个失败的归因） |

### 2.1 后端实跑逐字摘录

命令（`D:/JarvisAI/jme`，`FASTEMBED_CACHE_PATH=D:/JarvisAI/jme/data/models`）：

```
./.venv/Scripts/python.exe -m pytest -q
```

未使用任何 `-k` / `-m` / `--ignore` / `--noconftest` / `--confcutdir` / `-o` 过滤。输出逐字：

```
[P0-03A AST] 扫描 286 个 .py；档1 命中 32（豁免后违规 0）；档2 已知风险 28
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=2465 filters=none collect_only=False ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=2465 executed=2465 passed=2465 failed=0 skipped=0 collect_only=False
```

exit 0。唯一 warning 为 `StarletteDeprecationWarning: Using httpx with starlette.testclient is deprecated`（环境性）。
收集数与执行数对账一致：**2465 = 2465**，`filters=none`，`collect_only=False`。

**关于 0 字节 ONNX 与 0 skipped**：本机 `jme/data/models/models--Qdrant--bge-small-zh-v1.5/snapshots/.../model_optimized.onnx` 及同目录 `config.json`/`tokenizer.json` 等**均为 0 字节**（Windows 符号链接失效），真实 94,781,076 字节 blob 位于 `blobs/9e/9eedf067...`。本次 `test_fastembed_real_onnx_generation`（`jme/tests/test_embedding.py:54-69`）**未跳过且通过**，说明 `provider.is_available` 为真并真实产出了 512 维 float 向量（该用例断言 `dimension==512`、`len(vec)==512`、`isinstance(vec[0], float)`）。即 fastembed 从 blob 侧解析成功，项目记忆 #35 描述的 skip 条件本次**未触发**。模型目录前后零变化，未发生网络下载。

---

## 3. 缺陷清单（P0 / P1 / P2 分级）

### P0（阻断）：**0 项**

前次审计的两个 A 级阻断缺陷均已亲自探针验证关闭：

| 前次 ID | 本次判定 | 关键证据 |
|---|---|---|
| A-1 JKG 游标永久停摆 | **CLOSED** | 探针 S1：250 条**真实 `MemoryService.create`** 写入（跨度 5.071s，落在 60s 窗口内，`search_text` 全部填充）→ tick1 `entries_read=200 truncated=true`；tick2 `entries_read=250 truncated=false`，游标**前进**，尾部 50 条全部消费；tick3 游标稳定、`ok=true`；**250 条全部入图**（`jkg_edge_sources` distinct memory = 250，251 节点 / 250 边）。修复位置 `lifecycle.py:563-607`（`_continue_past_cursor` 触发判据）、`:736-790`（同 tick 续读，`_MAX_CONTINUATION_ROUNDS=100`）、`:646-659`（游标只进不退）、`initializer.py:654-660`（`truncated is False` 亦为排空判据） |
| C-1 自动路径向量孤儿复活 | **CLOSED** | 探针 S2：`shares_same_vector_store_object=true`、`shares_same_embedding_object=true`；`auto_merge` 后来源点被删、`vector_status=REMOVED`；`auto_expire` 后过期点被删；**故意重建孤儿点后 hybrid 仍过滤**（纵深防御独立成立，不依赖删除是否成功） |

### P1（应修）：3 项

---

#### P1-01 · `reconcile_stale_nodes` 只扫首页且无 offset，陈旧节点可永久不可达

- **位置**：`jme/app/jkg/service.py:658`（`repo.list_nodes(status="ACTIVE", limit=limit, offset=0)`）、`:617-623`（方法签名无 offset）、`jme/app/api/routes/jkg.py:509-525`（路由无 offset）；排序见 `jme/app/jkg/repository.py:91`（`created_at ASC, node_id ASC`）
- **问题本质与触发路径**：扫描窗口恒为 ACTIVE 节点的**第一页**，且方法与路由**都不暴露 offset/游标**。当首页节点全部 `still_produced`（健康稳态，它们保持 ACTIVE）时，后续每次调用都重扫同一页，**位置在 `limit` 之后的陈旧节点永远不被评估**。`limit` 上限 `_MAX_STALE_LIMIT=1000`（`service.py:76`），故 ACTIVE 节点数 >1000 且前 1000 个健康时，其后的陈旧节点**用任何参数组合都无法触达**。`truncated=true` 如实报告了窗口不足，但**没有任何手段可以据此推进**。
- **证据（探针 S5 实测）**：构造 3 个健康节点（先建）+ 1 个陈旧节点（后建），连续 3 次 `reconcile_stale_nodes(dry_run=False, limit=3)`：

```
call1/call2/call3 均为：
  scanned_nodes=3  scanned_total=4  truncated=true
  nodes_invalidated=[]   skipped={still_produced:3, no_evaluable_source:0, extraction_failed:0}
stale_reachable_by_repeated_calls_at_limit_3 = false
has_offset_param = false
wide_call(limit=1000): scanned_nodes=4 truncated=false nodes_invalidated=[59670870fa8f46f69a3c0f213aea1ce8]
```

  即：只有把 `limit` 放宽到覆盖全表才触达；重复调用**不产生任何进展**。
  （探针输出中 `stale_node_status_after_3_calls` 字段因求值顺序在 wide 调用之后，显示 INVALID，属探针字段命名瑕疵；**权威证据是三次调用的 `nodes_invalidated=[]` 与 `stale_reachable_by_repeated_calls_at_limit_3=false`**，此处如实披露。）
- **影响评估（诚实口径）**：对**本次待清理的 12 个 v1 遗留节点**影响很可能为零——它们由 `jkg-rules/1` 早期建立，`created_at` 靠前，落在首页内。该缺陷咬的是**后续规则演化**（rules/3 上线后产生的新陈旧节点），因此不阻断本次 `dry_run`，但会使这套机制在长期运维中静默失效。
- **最小修复建议**：给方法与路由增加 `offset`（或 `after_node_id` keyset 游标）参数并透传至 `repo.list_nodes`；或改为按 `updated_at`/`node_id` keyset 续扫并在报告中返回 `next_offset`。补一条"首页全健康 + 尾部陈旧节点，经翻页/续扫必须触达"的回归。

---

#### P1-02 · C-2 残留：非对称措辞的未标记数值更正被判 INDEPENDENT，旧值不退役

- **位置**：`jme/app/core/auto_governance.py:388`（`if shared_subject and (sim >= 0.80 or marked)`）、`:406`（`is_duplicate and sim >= 0.80`）
- **问题本质与触发路径**：C-2 的**原始 A 级形态已修复**（数值规范化 + 守卫前置于两个宽松 DUPLICATE 捷径，不再静默丢弃新值）。但守卫仍依赖 `sim >= 0.80` 这一**表面相似度地板**。当既有记忆缺少礼貌前缀而新句带前缀时，bigram Jaccard 被拉低到地板之下，守卫不触发，最终落到 `INDEPENDENT` → 新旧两个值**同时以 ACTIVE 共存**，既不产生 CONFLICT 提案、也不进入人工裁决，聊天召回可能取到陈旧值。
- **证据（探针 S3 实测，纯函数内部量）**：

| 新句 | 既有句 | `numeric_facts_differ` | `shared_subject` | `similarity` | `marked` | 守卫触发 | 最终 relation |
|---|---|---|---|---|---|---|---|
| 请记住 Atlas 项目预算为 250 万元 | Atlas 项目预算为 100 万元 | true | true | **0.65** | false | **false** | **INDEPENDENT** |
| Atlas 项目预算为 250 万元 | Atlas 项目预算为 100 万元 | true | true | 0.8667 | false | true | CONFLICT ✓ |
| Atlas 项目预算已经改为 250 万元 | Atlas 项目预算为 100 万元 | true | true | 0.5455 | **true** | true | UPDATE ✓ |

  数值规范化本身正确：`250 万元 → 2,500,000`、`100 万元 → 1,000,000`。
- **测试盲区（本项漏网原因）**：`jme/tests/test_auto_governance.py:676-690` 覆盖的是**无前缀对称对**（sim 0.8667）与**带标记对**；`:704-712` 的端到端用例两句**都带"请记住 "前缀**（故 sim 高、守卫触发、断言 CONFLICT 成立）。**前次审计 C-2 的原始复现串（新句带前缀、既有句不带）没有任何回归覆盖**。
- **最小修复建议**：数值更正守卫不要依赖表面相似度地板——当 `_numeric_facts_differ` 为真且 `shared_subject` 为真时，直接认定 `numeric_correction`（相似度仅用于无数字场景）；或在比较前剥离"请记住/帮我记住/记一下"等前缀再算相似度。补一条非对称前缀回归。

---

#### P1-03 · 软失效节点在默认 `/nodes` 列表中仍然可见，未解决其自述的用户可见问题

- **位置**：`jme/app/jkg/query.py:121-174`（`status: Optional[str] = None`，无默认过滤）、`jme/app/api/routes/jkg.py:178`（`status: Optional[JkgNodeStatus] = Query(default=None)`）
- **问题本质**：`d4b09d7` 的动机文档明确写「用户仍会看到『用户在物流快运行业』这类 PERSON 节点」（`JKG-RULE-EVOLUTION-SOFT-INVALIDATION.md:10-11`）。但软失效后，**默认节点列表依旧返回这些 INVALID 节点**；只有 `/overview` 计数与显式 `?status=ACTIVE` 才区分。边侧相反——`list_edges` 默认 `valid_only=True`，级联失效边**默认即被屏蔽**。节点与边的默认语义因此不对称。
- **证据（探针 S4 实测）**：

```
list_nodes_default_total = 3   list_nodes_default_contains_invalid = true
list_nodes_active_total  = 2   list_nodes_active_contains_invalid  = false
list_edges_default_total = 1   list_edges_default_contains_cascade = false
list_edges_valid_only_total = 1
```

- **诚实定性**：这**不是隐藏缺陷**——`JKG-RULE-EVOLUTION-SOFT-INVALIDATION.md:33-38` 明确声明「不改变既有的『节点永不隐藏』契约（`/nodes` 默认仍返回全部节点）」，`query.py:133-136` docstring 同样声明。因此它是**已文档化的设计选择与审计期望（"彻底屏蔽"）之间的口径差**。列 P1 是因为：若 iOS JKG 面板未显式传 `status=ACTIVE`，则本次清理**不会改变用户实际看到的垃圾节点**，功能收益无法兑现。
- **最小修复建议**：二选一——(a) 前端 JKG 面板默认传 `status=ACTIVE`（最小改动，保留后端契约）；(b) 把 `/nodes` 默认改为 `ACTIVE` 并同步修订契约文档与既有测试。**需负责人裁定**，不建议审计代为决定。MCE 侧不受影响（已在消费侧过滤，见 §2 红线 3）。

### P2（建议）：4 项

| 编号 | 位置 | 内容 | 最小建议 |
|---|---|---|---|
| P2-01 | `jme/app/jkg/service.py:664-668` | `edges, _edge_total = repo.list_edges(node_id=..., limit=_MAX_STALE_EDGES_PER_NODE=200, offset=0)` —— **`_edge_total` 被丢弃**，无截断标记。度数 >200 的节点，其第 200 条边之后的来源记忆不参与判定；若唯一仍产出该节点的来源在截断之外，节点会被**误失效**（可逆，但属假阳性） | 检测 `_edge_total > len(edges)` 时把该节点计入 `skipped`（新增 `edges_truncated` 计数），不判定 |
| P2-02 | `jme/app/core/auto_governance.py:50-51` | `_UPDATE_MARKERS` 含 `改成/改为/换成`，**不含 `改到`**。探针 S3 实测「会议改到 3 点」vs「会议在 2 点」→ `marked=false`、`sim=0.3333` → INDEPENDENT，时间更正不被识别 | 补 `改到/调整到/变为/推迟到/提前到` 等；属词表覆盖边界，与 P1-02 同源 |
| P2-03 | `jme/app/core/timeutils.py:11-12` | `utc_now_iso()` = `datetime.isoformat()`，**微秒为 0 时省略小数段**，时间戳非定长。keyset 分页在 SQL 与 Python 两侧都是字符串比较（`projection.py:246-248` vs `lifecycle.py:_entry_keyset`），二者**一致**故不产生停摆/漏读；但 60s 重叠窗口的算术用 `parse_iso`（时序）而分页用字符串序，混入 trailing-`Z` 格式的历史行时两种序可能不一致 | 统一为定长格式（如强制 `timespec="microseconds"`）；或在文档中把该边界写明。当前写入方全部产 `+00:00`，风险低 |
| P2-04 | `jme/app/jkg/lifecycle.py` 重叠窗口设计 | 排空稳态下每次 tick 仍重读并重处理**满页已消费旧行**（探针 S1 tick3 `entries_read=200`）。窗口锚定在游标而非当前时刻，故同一批旧行被反复处理。非停摆（`truncated=false`、游标稳定、数据已全消费），属重复开销 | 可在报告中标注 `replayed_entries` 以便运维观测；或缩短重叠窗口 |

---

## 4. 逐模块核验结论

### 模块 1 · P0 缺陷修复复审（`45f3b59`）

- **A-1：CLOSED**（探针 S1，见 §3）。边界条件逐项静态核验：
  - *同时间戳突发*：keyset 为 `(created_at, id)`，续读用严格 `>` 语义，页内按 id 去重（`seen`），续读行恒 > 游标故不可能与重叠页重复。
  - *跨页边界*：`_MAX_CONTINUATION_ROUNDS=100` × `limit≤500` 上限 50,000 行/tick；触顶返回 `truncated=True` 且**游标已前进**，下一 tick 继续 —— 两种出口都保证进展。
  - *防死循环*：循环计数硬上限；`cursor_after` 只在 `candidate >= cursor_before` 时采纳（`:646-659`），重叠页不会把游标拖回。
  - *幂等重入*：续读只在同一 tick 内追加，游标在处理后才落库；下游动作本身幂等（S1 tick3 重处理 200 行后图计数不变）。
  - *`initializer._hand_over` 排空*：新增 `if page.get("truncated") is False: break`（`:654-660`）。`truncated=False` 的两个来源（短页 / 续读排空）都构成排空证明，**不存在过早交接**；缺该键的旧页保留原 `entries_read` 判据，向后兼容。
- **C-1：CLOSED**（探针 S2，见 §3）。四态覆盖：`ACTIVE` 正常召回（正向对照）、`MERGED` 来源被过滤、`ARCHIVED` 过期被过滤、`DELETED` 由 SQLite 缺行分支 `continue` 过滤。查询入口覆盖：FTS 分支走权威表 SQL 过滤、vector-only 分支走新增复核、MCE 召回入口在消费侧三重过滤。
- **装配真实性**：`container.auto_memory_service` 与主路径共享**同一** `vector_store` 与 `embedding_provider` 对象（探针断言 `is` 同一性，非仅"有注入"）。

### 模块 2 · B 级缺陷清零与 `jkg-rules/2`

| 项 | 判定 | 证据 |
|---|---|---|
| A-2 开关一致性 | **FIXED** | `lifecycle.py:427-429` 现为 `resolve_enabled(..., env_value=os.environ.get(JKG_ENABLED_ENV))`，不再传 `None`；两个方向（env-only 启用 / DB 行+env kill-switch）的状态不一致根因已消除 |
| C-2 数值更正 | **部分 FIXED** | 原始 DUPLICATE 吞掉已修（守卫前置 + 金额规范化）；残留见 **P1-02** |
| D-1 非法参数 4xx | **FIXED** | `jmr/query.py:393,395,449` 改抛 `ValidationError`；`core/errors.py` 中 `ValidationError.status_code = 422`、`code="validation_error"`，经 `api/errors.py:28-31` 按 `exc.status_code` 返回，不再落通用 500 |
| D-2 状态一致性 | **FIXED** | `schemas/jmr.py:121` 由 `Literal[False]` 改为 `bool = False`（结构锁解除）；`jmr/query.py:327` 实读 `self._auto_execute_authorized()`，不再是常量 |
| D-3 cost 配置死路 | **FIXED** | `governance/cost_governor.py:60` 现为 `config if config is not None else GovernanceConfig.from_settings(settings)`，不再是裸 `GovernanceConfig()`；项目记忆 #43 描述的根因已消除 |
| D-4 exact_tokens 接线 | **FIXED** | `jmr/bridge.py:318,324,328,416` 与 `jmr/service.py:679,680,682,710,988,1264,1297` 均传 `exact_tokens=self._exact_tokens()` |
| B-1a 单字复合词 | **未独立实测**（见 §6） | 本轮预算优先投向 A 级复审与软失效探针；该项仅前次审计有探针证据，本次未重跑 |
| `jkg-rules/2` 抽取质量 | **未独立实测**（见 §6） | 同上；`6e71cf6` 的 `quality.py` / 评测夹具未在本轮逐项推演 |
| A-5 行尾空白 | **未核验** | 卫生项，本轮未执行 `git diff --check` |

### 模块 3 · MCE-01A 与 B-1 / B-2

- **B-2 截断标记覆写：FIXED**。`mce/budgeter.py:289` 现为 `snapshot.truncated = snapshot.truncated or truncated`（OR 累积，保留 reconstructor 已置的 cap/scan 截断），注释 `:286-288` 明确描述原缺陷；`:199,203,254,255,259` 全部为 `or` 累积，无覆写路径。
- **B-1 前端项目作用域 fail-closed：FIXED**。`src/services/jme/memoryRetrievalService.ts:337-351` 三个分支全部**直接返回、不落入通用路径**：`result` → 返回结果；`empty` → `return null`（注释明确"不能回退到与项目无关的通用记忆"）；`unavailable` → `return null`（注释明确"404/503/500/超时/网络异常时回退会把他项目记忆注入本项目会话"）。`:420-422` resolve 失败同样 fail-closed。未传 `projectId` 的通用路径行为不变。
- **退役记忆穿透 MCE：未发现路径**。`reconstructor.py:548-552` 要求 `source_memory_id ∈ selected_ids` ∧ `source_memory_valid is True` ∧ `status == "ACTIVE"`；`:580,589` 边侧 `valid_only=True` ∧ `edge.is_valid`。虽然 `:545` 的 `list_nodes` 调用**不带 status 过滤**，但消费侧过滤构成有效补偿（**这是"查询不屏蔽、消费侧屏蔽"的分层，不是漏洞**）。
- **未实测**：MCE 端到端 resolve 探针因 `MceAdapter` 无 `reconstructor` 属性而未跑通（探针 S5.d 报 `AttributeError`），故 MCE 屏蔽结论为**源码级核验**，非运行时实测。如实登记于 §6。

### 模块 4 · JKG 陈旧派生节点可逆软失效（`d4b09d7`）

探针 S4 实测，逐项：

| 检查项 | 结论 | 证据 |
|---|---|---|
| `dry_run=true` 严格只读 | **PASS** | `db_sha_unchanged=true`、`jkg_counts_unchanged=true`、`auth_counts_unchanged=true`、`sqlite_master_unchanged=true`、`node_statuses_unchanged=true`、`wrote=false`。源码侧 `service.py:745-746` 在任何写 session 之前 `return` |
| 可逆 | **PASS（节点）** | `upsert_node` 命中 INVALID 节点后 `status` 翻回 `ACTIVE`，`node_id` 不变。级联边保持 `INVALID` —— 这是**设计正确**：边需自身来源重新证明，不随节点自动复活 |
| 不触碰 JME schema v6 权威表 | **PASS** | 写入段 `service.py:761-774` 只改 `jkg_nodes.{status,metadata_json,updated_at}` 与 `jkg_edges.{...}`；`auth_counts_unchanged=true`、`sqlite_master_unchanged=true` |
| 不删除 | **PASS** | apply 后 `jkg_nodes=3 / jkg_edges=2 / jkg_edge_sources=2`，行数不减 |
| 合法 `jkg-rules/2` 节点不被误伤 | **PASS** | `legit_node_status=ACTIVE`、`project_node_status=ACTIVE`、`legit_edge_status=ACTIVE`；`skipped.still_produced=2` |
| 无可评估来源不判陈旧 | **PASS** | 来源记忆置 DELETED 后，节点保持 `ACTIVE`，计入 `skipped.no_evaluable_source=1`，不在 `nodes_invalidated` 中（`service.py:716-718` + `_produced_node_keys:788-793`） |
| 全部查询/统计/边/MCE 屏蔽 | **部分 PASS** | 边默认屏蔽 ✓；MCE 消费侧屏蔽 ✓（源码级）；**默认节点列表不屏蔽** → **P1-03** |
| 扫描窗口覆盖全表 | **FAIL** | → **P1-01**（无 offset，首页全健康时永久不可达）；边截断未处理 → **P2-01** |
| 空 `exact_tokens` | **符合文档** | `service.py:799` 传 `()`，方向保守（宁可保留不误失效），`JKG-RULE-EVOLUTION-SOFT-INVALIDATION.md:64-65` 已如实披露 |

### 模块 5 · JMR 治理启用分层（`9b26ab8`）与统一闭环 E2E（`9f3fbb4`）

**方向 D — 分层标志如实性：PASS。** `jmr/query.py:307-330` 全部为真实探测，无"把未激活伪装成已激活"：

| 标志 | 取值来源 | 是否如实 |
|---|---|---|
| `p1_schema_installed` | `:308-309` `present = self._p1_tables_present()`；`installed = all(name in present for name in P1_TABLES)` | ✓ 真实 schema 探测 |
| `p1_tables_present` | `:322` 直接透传探测结果 | ✓ |
| `governance_active` | `:320` `governance_is_active()` | ✓ 运行时实读 |
| `governance_runtime_active` | `:328` `governance_is_active()` | ✓ 运行时实读（与上同义） |
| `automatic_execution_authorized` | `:327` `self._auto_execute_authorized()` | ✓ 实读（D-2 已修） |
| `activation_source` / `p1_settings_schema_flag` | `:329-330` 独立实读 | ✓ 与运行时标志分离，便于区分"表已装"与"门已开" |

`governance_active` 默认关闭（`config.py:115` `p1_governance_enabled: bool = False`；`container.py:413-415` 未设开关即返回 `None`），与项目记忆 #64 一致。

**方向 F — E2E 真实性：PASS（强）。** `jme/tests/test_unified_memory_loop_e2e.py` 全文扫描：

- **`monkeypatch` / `MagicMock` / `Mock(` / `patch(` / `setattr` 命中数 = 0**。全文件唯一裸 SQL 是 `:44` `INSERT INTO system_settings`（启用 JKG 的配置开关，属合法前置）。
- 记忆创建走 `:60` `container.memory_service.create(...)` —— **真实写入路径**，`search_text` 被填充，不存在直插 ORM 对 FTS 不可见的盲区。
- 治理与派生走真实容器组件：`:145,199,231,279,292` `container.jkg_lifecycle.tick()`；`:233` `container.auto_memory_service.auto_merge()`；`:243` `auto_expire()`。
- 使用 `app / manager / client / auth_headers` 夹具 → 真实 `create_app` + `TestClient`，非自拼假 service。
- 4 个用例覆盖完整闭环：`:125` 大批量审计行下真实写入建图、`:177` MCE 经 JKG 一跳恢复项目状态、`:219` 自动治理退役后永不复活、`:266` 两步遗忘清空记忆+图谱+MCE 注入。

**G-1（ingestor `project_id` 透传）：未独立实测**，见 §6。README:73 自述"旧节点 project_id 元数据需重新 ingest 或回填（G-1 遗留）"，属已披露遗留项。

---

## 5. 测试盲区与只读探针实测记录

### 5.1 探针清单（全部位于项目外，审计后删除）

目录：`<HOME>\AppData\Local\Temp\opencode\jarvis_audit_2026_11_22\`

| 探针 | 目标 | 方法 | 结论 |
|---|---|---|---|
| `_harness.py` | 共用夹具 | 剥离全部 `JME_*` 环境变量；`FASTEMBED_CACHE_PATH` 指向**项目外**；直接执行 `MIGRATIONS` v1..v6 的 SQL 文本（不调用任何生产迁移入口）；`_assert_not_prod` 双重拒绝生产路径与探针根之外路径；JKG DDL 经 `validate_statements()` 装到临时库 | 全程未连接 `jme/data/jme.db` |
| `probe_s1.py` | A-1 游标停摆 | 真实容器 + 250 条真实 `MemoryService.create` + 真实 `container.jkg_lifecycle` | **A-1 CLOSED**；权威表与 `sqlite_master` 零变化 |
| `probe_s2.py` | C-1 向量孤儿 | 真实容器（deterministic embedding + 本地 Qdrant）+ `auto_merge`/`auto_expire` + **故意重建孤儿点** | **C-1 CLOSED**，纵深防御独立成立 |
| `probe_s3.py` | C-2 残留 | 纯函数内部量导出（`_numeric_facts` / `_subject_tokens` / `similarity` / `has_update_marker`） | 定位 **P1-02** 到 `sim=0.65 < 0.80` 这一精确条件 |
| `probe_s4.py` | 软失效 | dry_run 三重零写比对 + apply + 可逆 + 屏蔽 + 不可评估来源 | 核心行为全 PASS；发现 **P1-03** |
| `probe_s5.py` | 分页覆盖 | 3 健康节点先建 + 1 陈旧节点后建，limit=3 连续 3 次调用 | **P1-01 实证** |

### 5.2 前端首轮 3 个失败的归因（诚实口径）

- **首轮**（与后端全量/探针并发运行）：`Test Suites: 2 failed, 1 skipped, 87 passed`；`Tests: 3 failed, 4 skipped, 883 passed, 890 total`；`Time: 229.325 s`；exit 1。可见失败为 `tests/unit/jmrWorkspace.test.tsx:282` 的 `Exceeded timeout of 5000 ms for a test`。
- **次轮**（无任何并发负载，单独重跑，全量日志保留）：`Test Suites: 1 skipped, 89 passed, 89 of 90 total`；`Tests: 4 skipped, 886 passed, 890 total`；`Time: 43.362 s`；**exit 0**。
- **判定**：3 个失败为**并发负载导致的 5s 超时**，非代码缺陷。首轮 229s vs 次轮 43s（5.3 倍差）佐证机器负载是主因。**本报告采信次轮结果**，并如实披露首轮失败。
- 首轮命令用 `Select-Object -Last 25` 截断了输出，未能保留 3 个失败的完整清单；次轮已保留全量日志。此为取证方法瑕疵，如实登记。
- 4 个 skipped 为既有平台/条件性跳过（前次审计同为 4 skipped），后端门禁的 0-skip 要求不适用于 jest。

### 5.3 发现的测试盲区

| # | 盲区 | 后果 | 位置 |
|---|---|---|---|
| 1 | C-2 **非对称前缀**数值更正无回归（既有用例两句同带前缀，或无前缀对称对） | **P1-02** 在 2465 全绿下漏网 | `test_auto_governance.py:676-690, 704-712` |
| 2 | `reconcile_stale_nodes` **翻页/窗口覆盖**无回归；无用例构造"首页全健康 + 尾部陈旧" | **P1-01** 漏网 | `test_jkg_stale_nodes.py`（7 例均为单页全量场景） |
| 3 | 节点度 >200 的**边截断**无回归 | **P2-01** 漏网 | 同上 |
| 4 | `test_jkg_lifecycle.py` 多数用例仍用裸 SQL 直插记忆/审计行（前次审计盲区 2 **仍在**） | 真实写入链产物（`search_text`/向量）不在多数生命周期用例中 | `test_jkg_lifecycle.py:60-74, 117-164` |
| 5 | 生命周期用例的 `_memory_service(manager)` 无 embedding/vector 后端 | **属合理收窄**（JKG 不依赖向量），但意味着 A-1 回归未覆盖向量索引路径 | `test_jkg_lifecycle.py:1452-1459` |
| 6 | 默认 `/nodes` 是否应屏蔽 INVALID，无"用户可见性"断言 | **P1-03** 的口径差未被测试固定 | `test_jkg_stale_nodes.py` |

**正面认定**：前次审计盲区 1（"截断批次后第二次 tick 前进"无回归）**已关闭** —— `45f3b59` 新增的 `test_burst_inside_overlap_window_advances_cursor_and_consumes_tail` 与 `test_continuation_drains_multiple_pages_in_one_tick` 均走**真实 `MemoryService.create`**，并显式断言第二次 tick 游标前进、尾部消费、稳态不回退。`9f3fbb4` 的统一 E2E **零 mock**，是本轮见到的最扎实的一个测试文件。

---

## 6. 诚实验证边界

### 6.1 本次已亲自实跑

- 后端全量 `pytest -q`（2465/2465，0 failed / 0 skipped，门禁 67/67 真实执行，`filters=none`，`collect_only=False`，exit 0）
- 前端 `npx tsc --noEmit`（exit 0，0 错误）
- 前端 `npx jest --runInBand`（无负载重跑：886 passed / 0 failed / 4 skipped，exit 0）
- 6 个项目外真实路径探针（S1–S5 + harness），全部走真实容器/真实写入链/临时 SQLite
- 生产库 SHA-256、模型目录清单、`git status` 三重前后比对
- 全部只读 git 取证（`status` / `rev-parse` / `log` / `show` / `diff`）

### 6.2 本次**未**覆盖（不得据此宣称通过）

- **B-1a 单字主题复合词误匹配**：未重跑探针，仅前次审计有证据。本轮预算优先投向 A 级复审与软失效。
- **`6e71cf6` / `jkg-rules/2` 抽取质量**：`quality.py` 与评测夹具未逐项推演，中英文复合词/标点/长句的误抽漏抽未独立实测。
- **MCE 端到端 resolve 运行时实测**：探针 S5.d 因 `MceAdapter` 无 `reconstructor` 属性未跑通；MCE 屏蔽结论为**源码级**核验。
- **G-1 `project_id` 透传**（空/变更/删除三情形）：未独立实测；README:73 自述为遗留项。
- **A-5 行尾空白**：未执行 `git diff --check`。
- **`initializer._hand_over` 真实回填任务排空**：仅静态核验判据 + `tick` 层探针；未跑完整 backfill 任务验证 burst 下 100 轮内排空。
- **MERGED 活体合并、>1000 边截断、>60s 长事务迟到提交、LLM 反思引擎、`enforcement=on` 全预算矩阵**：未实测。
- **iOS 真机验收**：完全未做。JKG 面板、MCE 聊天注入、记忆来源面板均为静态审查 + 单测/探针。
- **生产库 / 生产服务验收**：`jme/data/jme.db` 全程未读未写；`8777` 未监听未访问；生产 JKG 图状态、生产 Qdrant 孤儿规模、生产 cost ledger 均未验证。

### 6.3 仍需人工验收的清单

1. **启动生产 `8777`**（当前未监听）—— 需用户单独显式授权。
2. **生产 JKG 软失效**：先 `POST /api/v1/jkg/sync/reconcile-stale-nodes?dry_run=true` 复核报告，确认 12 个 v1 节点均在 `nodes_invalidated` 内（注意 **P1-01**：若生产 ACTIVE 节点数 >`limit`，需把 `limit` 提到 1000 并核对 `truncated=false`），再显式 `dry_run=false`。
3. **P1-03 裁定**：iOS JKG 面板是否默认传 `status=ACTIVE`；否则本次清理不改变用户可见结果。
4. **iOS 真机**：JKG 面板节点/边展示、MCE 项目作用域注入与 fail-closed 降级体验、记忆来源面板。
5. **生产 Qdrant 孤儿规模**：C-1 修复只保证此后不再产生孤儿，**历史孤儿需一次 `reconcile_vector_state` 或 `rebuild_index`**（本次未验证生产规模）。

---

## 7. 只读 / 零污染核验

- 本审计 git 操作**仅只读**（`status` / `rev-parse` / `log` / `show` / `diff`）；**零 git 写操作**（未用 `add` / `commit` / `checkout` / `reset` / `stash` / `clean` / `push`）。
- 项目内唯一写入文件为**本报告**（沿用前次审计惯例与项目规则 #24：审计报告落 `deliverables/reports/`）。未修改任何源码、配置、测试、迁移或数据库。
- `jme/data/jme.db` SHA-256 前后一致：`352964C7FA3E4EF0E71F5FE4FC94FB2810C1742B0A02AE40C9D005D8EF2EDC55`。
- `jme/data/models` 全量清单与字节数前后逐项一致（**MODELS_UNCHANGED**），未发生下载。
- `git status` 残留项（`M deliverables/reports/JARVISAI-PROJECT-STRUCTURE-REPORT-2026-11-20.md`、`?? .opencode/`）**均先于本审计存在**，与审计无关。
- 敏感文件 `.jme_token` / `.p1_grant_key` 未读取未打印；探针鉴权使用自建测试常量 token。
- 全部探针脚本、临时 SQLite、本地 Qdrant、jest 日志位于项目外 `%TEMP%\opencode\jarvis_audit_2026_11_22\`，审计结束后删除。

---

## 8. 修复优先级建议

1. **P1-01**（软失效翻页）：建议进入下一阶段前修复，否则该机制在后续规则演化中静默失效。
2. **P1-02**（C-2 非对称措辞）：建议修复守卫对表面相似度的依赖，并补非对称前缀回归。
3. **P1-03**（默认节点可见性）：**需负责人裁定**契约取向，不建议审计代为决定。
4. **P2-01 ~ P2-04**：可排入后续清理批次。
5. **复审范围**：修复后重跑后端全量（0 failed / 0 skipped，门禁 67/67 真实执行）+ 前端 `tsc`/`jest`（**单独运行，避免并发负载造成假超时**）；补 B-1a / `jkg-rules/2` / G-1 / MCE 端到端四项本轮未覆盖的实测；真机与生产验收另列。

---

审计代理：Qwen4-Max（单代理）· 2026-11-22 · 证据基线 `809f62d` · 报告完
