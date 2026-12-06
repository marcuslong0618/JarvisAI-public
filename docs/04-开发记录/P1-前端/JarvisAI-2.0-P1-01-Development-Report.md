# JarvisAI 2.0 · P1-01 开发整合报告

**开发基线整理、权威规格升级与统一治理基座建设（含 v5→v6 迁移）**

| 项 | 值 |
|---|---|
| 报告版本 | 唯一整合报告（执行说明 + 测试证据 + 独立审查 + 风险登记 + 状态台账更新合并） |
| 完成时间 | 2026-11-12 20:44 GMT+8 |
| 工作区 | `D:\JarvisAI` |
| Git 分支 / HEAD | `main` / `bd3361b987d9865f853fc61dfc10a0819d757499`（HEAD 未变，未提交任何 Git 写操作） |
| 用户指令链 | ① P1-01 正式任务书 → ②「先看 jme 的 v6 数据库有没有，有的话按照 v6 数据再执行，没有就停止」（实测无 v6，已停止）→ ③「迁移到V6，然后再V6基础上干」（本批次据此执行） |
| 主交付物 | 本文件（唯一）；权威规格 `docs/JarvisAI-2.0-Authority-Spec.md`；唯一主状态台账 `JARVISAI_MASTER_STATUS.md` §6 |

---

## 0. 一页速览

| 结论项 | 真实结果 |
|---|---|
| v5→v6 主库迁移 | **成功**。`schema_migrations = [1,2,3,4,5,6]`，v6 对象 **18/18**，29 条追加式 DDL，单事务，`integrity=ok` |
| 原始记忆安全 | 35 条记忆行数不变，内容摘要 `db531bac77cf3efd809e4eb14a385839d3ab5e67b248f76e3069f252349d5a69` 迁移前后逐字一致；零历史行改写、零 DROP、零 DELETE |
| P1 治理基座 | P1-A / B / C / D / E **代码已交付**：12 个新增治理模块 + 1 个独立升级器 + 1 个验收测试文件；**独立审查裁定不通过，3 项 P0 缺陷未修复** |
| 全量回归 | **`403 passed, 1 warning in 122.52s`，EXIT_CODE=0**；安全门禁 `27/27 + 19/19 + 40/40`，执行期 `67/67/67/0/0`。测试通过不等于安全验收通过 |
| 权威规格 | V2.0 Upgrade 已形成，四项冻结基线未改；JKG 四关系由新规格正式定义，旧研究版本作废；**§3/§4.2/§8/§13 四处「全覆盖」表述已被独立审查证伪，见 §10.2 / U-11** |
| P0 迁移阻断 | **保持不变**：`migrations.py` 未修改，四个写入入口仍抛 `MigrationBlocked` |
| RK-01 | **仍未修复**：`--noconftest` 复验 `EXIT=0 / GATE_LINES=0 / 403 tests collected` |
| P0-03A 最终验收 | **口径不变**：整改部分完成，最终验收不通过，唯一 P0 阻塞项仍为 RK-01 |
| 独立审查裁定 | **不通过**（`p1-reviewer` 只读审查：3 项【实测确认】P0 + 4 项 P1 + 6 项 P2，全文见 §10.2） |
| 本批次验收裁定 | **不通过**。代码与迁移已交付、全量回归全绿，但独立审查实测证明：签名密钥可由客户端共享 token 离线伪造（P0-1）、ORM 门被 raw SQL 全面绕过（P0-2）、派生投影可间接取得写连接（P0-3）；叠加 RK-01 未消除、治理默认关闭、派生模块本体未实现。**不宣称功能验收完成**，3 项 P0 均登记为 U-08 / U-09 / U-10 未修复 |

> 本批次对生产数据库执行了**真实写入**（v5→v6 迁移 + P1 追加表）。该动作由用户 20:20 的指令「迁移到V6，然后再V6基础上干」明确授权，覆盖任务书第八节「不执行生产迁移」的原限制；执行前已完成完整备份，全过程追加式、可回滚、有前后结构检查。此冲突如实登记，不作淡化。

---

## 1. 任务目标

依据 P1-01 任务书，本批次目标为：① 整理仓库、消除阻塞项；② 正式升级 JarvisAI 2.0 权威架构规格；③ 启动 P1 统一治理基座建设（P1-A~E）；④ 建立后续 JMR / JKG / JPA 可安全接入的基础接口；⑤ 保证现有 JME 功能与历史数据兼容。四项冻结决策（JME 唯一权威底座 / JKG Minimal / JPA L0–L2 / 权威规格 Upgrade）不得修改。

用户后续追加的前置门禁与迁移指令，把「数据库基线」从「盘点」推进到「实际升级到 v6 后在 v6 基础上开发」。

---

## 2. 仓库基线（真实盘点，非推断）

### 2.1 Git 与工作区

`git -C D:/JarvisAI status --porcelain=v1` 在盘点时输出 **200 行**：44+ 个既有 `M`、2 个已暂存 `D`（`JarvisAI.zip`、`jme/data/jme-server.err`）、大量 `??`（含 40+ 份历史报告、App 侧 TypeScript 模块、JME 安全整改文件）。**全部保留**，未 reset、未 checkout、未覆盖、未提交。仅一个分支 `main`，最后 5 次提交为 `bd3361b feat(JME-5)`、`e549b3a chore(JME-4)`、`bb6c72a feat(T1.4)`、`2c221af T1.4 baseline`、`…`。

### 2.2 JME 现状（源码证据）

| 项 | 事实 | 源码位置 |
|---|---|---|
| 迁移定义 | `MIGRATIONS` v1..v6，`code_version=6` | `jme/app/database/migrations.py:50,337,659` |
| 迁移入口 | `apply_pending` / `initialize` / `rollback_v6` / `initialize_database` **全部抛 `MigrationBlocked`**，拒绝路径零数据库访问 | `migrations.py:731,761,765,770` |
| 应用启动 | `create_app()` 不打开数据库连接、不跑迁移 | `jme/app/main.py:34-53` |
| 测试配置 | `pytest.ini`：`testpaths=tests`、`addopts=-q`；依赖 `fastapi / uvicorn / pydantic / SQLAlchemy / pytest / httpx / qdrant-client / fastembed` | `jme/pytest.ini`、`jme/requirements.txt` |
| 测试防线 | `conftest.py` 含 P0-03A 门禁、AST 双档扫描、环境隔离、配置守卫、路径白名单；27 例安全专项 + 40 例整改专项 | `jme/tests/conftest.py` |
| 003-C 预留 | `grants` 表有 `signature / key_version / nonce / scope_json / status`，但**无任何签发/验证/消费代码** | `migrations.py:432` |
| 授权现状 | `AUTH_PASSED` 注明「reserved for 003-C; never emitted」；`SERVER_ACTOR` / `actor_label` / `required_grants_json` 是标签与声明；含 `SENSITIVE_PII` 候选一律拒绝 | `security_gate.py:40`、`approval_service.py:48,103,190-194` |
| 内容指纹 | 明确声明「不是 Grant 签名」，003-C 需独立密钥生命周期 | `app/core/fingerprint.py:14` |
| 审计表 | `memory_audit_logs(id, memory_id, action, actor, detail_json, created_at)` 已存在 | `app/database/models.py:174`（本轮改动后的行号） |
| 预算实现 | `BudgetGuard` 用 `system_settings.llm.spent_cny` / `llm.period_start`，滚动 30 天 | `app/services/llm/budget.py` |

### 2.3 旧规格 / README / 模块文档冲突

`docs/spec/01-项目总体架构设计.md:13,92,297` 规定 V1.0 不做向量检索、不引入向量库、不实现智能体；而 JME-4 已实现 FTS5 + 本地 Qdrant 混合检索（加权 RRF k=60），JPA L0–L2 属主动能力。研究文档 `JarvisAI-2.0-Three-Modules-Architecture.md:26` 已把「双底座并存」列为风险。冲突已在 V2.0 权威规格 §0.1 的裁决表中逐条消解，**旧文档全部保留**。

### 2.4 低风险阻塞项清理结论

盘点后**未发现证据充分且低风险的既有阻塞项**：重复实现、废弃接口、空壳测试、失效配置均无可删证据。未删除任何既有代码、测试、配置；未放宽断言；未升级依赖；未做大规模重构。唯一「清理」是把**本轮自己产生的** pytest 临时目录（`.p1-tmp` / `.p1-run2` / `.p1-run3` / `.p1-v6-rehearsal`）移出 `jme/` 的 AST 扫描范围，归档到 `<HOME>/AppData/Local/Temp/p1-archive-20261112/`；移动而非删除，且不影响任何用户数据。

---

## 3. 前置门禁：v6 数据库核查与「先停止」

用户 20:16 指令要求先确认 v6 数据库是否存在，没有就停止。实测（sqlite3 `mode=ro`，零写入）结果：

| 库 | 大小 | `schema_migrations` | v6 对象 /18 | 判定 |
|---|---|---|---|---|
| `jme/data/jme.db`（主库） | 245760 B | `[1,2,3,4,5]` | 0/18 | **v5** |
| `jme/backups/jme-20261111-093321.db` | 204800 B | `[1,2,3]` | 0/18 | v3 |
| `jme/backups/jme-20261111-101241.db` | 217088 B | `[1,2,3,4]` | 0/18 | v4 |
| `jme/backups/jme-live-backup.db` | 118784 B | `[1,2]` | 0/18 | v2 |
| `jme-backups/**` 共 8 个 | 90112–245760 B | v1×3 / v2×2 / v3 / v4 | 0/18 | 全 ≤v4 |

WAL 交叉验证：`jme.db-wal`（914672 B）内 `grants` / `approval_events` / `block_events` / `device_registry` 文本命中均为 **0**。唯一 v6 库是基线测试由 `tests/_fixtures/schema_factory.py:382 _test_only_apply_all()` 生成的 125 个隔离临时库（versions `[1..6]`），非 JME 实库，不计入判定。

**结论：无 v6 实库，按指令停止**，未启动 P1 开发，未改源码、未执行迁移、未生成报告。随后用户 20:20 下达「迁移到V6，然后再V6基础上干」，停止条件解除。

---

## 4. v5 → v6 追加式迁移

### 4.1 为什么不解除 `MigrationBlocked`

`migrations.py` 的四个写入入口是 P0-03A 安全整改的验收对象，27 例 `test_startup_safety.py` 明确断言它们抛 `MigrationBlocked` 且拒绝路径零数据库访问。改掉会破坏现有回归并推翻 P0 验收记录。因此采用**独立显式通道**：`jme/scripts/upgrade_to_v6.py` 只把 v6 的 SQL 当作数据从 `MIGRATIONS` 读取，静态白名单证明其追加性，在单事务中执行；不 patch、不 wrap、不 monkeypatch `MigrationRunner`。`migrations.py` 与 `main.py` 均未被修改。

### 4.2 迁移前备份（`manifest.json`）

目录 `jme/backups/pre-v6-20261112-122112/`：

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `jme.db` | 245760 | `32d034c6d6f3e5cf182efd83ca1b85d6514536f379e0ac4e2166e209e12a6d5f` |
| `jme.db-wal` | 914672 | `f9027b819c2dccf6b12c5af6fc1aeaa27ca3a04032b89375e7210aa2871ed154` |
| `jme.db-shm` | 32768 | `b547a9d97a6ca0aec293b9e74d11d40db73accd89e3fbecbcfd2747931b20283` |
| `jme-v5-consistent-snapshot.db`（SQLite backup API 合并 WAL） | 323584 | `87c1def57709c3c5a5f100a9db09658cc7526a2b544547bdf020a7148c02ce38` |

### 4.3 迁移前主库结构（`mode=ro` 只读导出）

22 张表（含 FTS5 影子表）；`memory_records` 35 行 / 19 列（无 `source_candidate_id`）；`memory_candidates` 12 行 / 17 列（无 v6 安全列）；`memory_audit_logs` 41 行；`system_settings` 2 行（`jme.fts5_enabled=1`、`jme.schema_version=5`）；`PRAGMA integrity_check = ok`。v6 的 18 个对象一个都不存在，29 条 DDL 可干净应用。

### 4.4 隔离副本演练（全部动态测试只用临时库）

| # | 场景 | 命令 | 真实输出 / 退出码 |
|---|---|---|---|
| 1 | dry-run | `--db <副本>` | `STATUS=DRY_RUN`、`VERSIONS_BEFORE=[1,2,3,4,5]`、`V6_OBJECTS=0/18`、`INTEGRITY=ok`，`EXIT=0` |
| 2 | 首次升级 | `--db <副本> --apply` | `STATUS=UPGRADED`、`VERSIONS_AFTER=[1,2,3,4,5,6]`、`V6_OBJECTS=18/18`、`STATEMENTS executed=29 … total=29`、`DATA_COMPATIBLE=True`、`EXIT=0` |
| 3 | 幂等重跑（修复后） | `--db <副本> --apply` | `STATUS=ALREADY_V6`、`STATEMENTS executed=0`、`EXIT=0` |
| 4 | 只读复核 | `--verify-only` | `STATUS=INSPECTED`、`18/18`、`EXIT=0` |
| 5 | 失败路径：PARTIAL_V6 | 保留 v6 对象、删除 version=6 标记后 `--apply` | `{"status":"REFUSED","error":"PARTIAL_V6: … present=[…18 项…]"}`，`EXIT=2` |
| 6 | 失败路径：v4 库 | 对 `[1,2,3,4]` 库 `--apply` | `{"status":"REFUSED","error":"expected versions [1, 2, 3, 4, 5], got [1, 2, 3, 4]"}`，`EXIT=2` |
| 7 | 失败路径：中途 DDL 报错 | 注入 `ALTER TABLE no_such_table …` | `UpgradeFailed: … no such table`；回滚后 `versions=[1,2,3,4,5]`、`v6 objects 0/18`、`memory rows=35` |

演练中发现并修复 1 个真实缺陷：`ALREADY_V6` 返回字典缺 `statements_skipped_idempotent`，导致幂等重跑打印时 `KeyError` / `EXIT=1`；补齐字段后复跑 `EXIT=0`。该缺陷与修复如实记录，未删测试、未降断言。

### 4.5 主库实际执行（用户授权）

```
前置：STATUS=INSPECTED / VERSIONS_BEFORE=[1,2,3,4,5] / V6_OBJECTS=0/18 / MEMORY_CONTENT_SHA256=db531bac…a69 / INTEGRITY=ok / EXIT=0
执行：STATUS=UPGRADED / VERSIONS_AFTER=[1,2,3,4,5,6] / V6_OBJECTS=18/18
      STATEMENTS executed=29 skipped_idempotent=0 total=29
      ROW_COUNTS={'memory_records':35,'memory_candidates':12,'memory_audit_logs':41,'memory_sources':2, 其余 0}
      MEMORY_CONTENT_SHA256=db531bac…a69 / INTEGRITY=ok / DATA_COMPATIBLE=True / EXIT=0
复核：STATUS=INSPECTED / [1,2,3,4,5,6] / 18/18 / EXIT=0
```

v6 的 29 条 SQL 全为 `ALTER TABLE … ADD COLUMN` / `CREATE TABLE IF NOT EXISTS` / `CREATE … INDEX IF NOT EXISTS`；新增列全部 nullable 或带默认值，历史行不被改写。仅 `system_settings.jme.schema_version` 由 `5` 更新为 `6`，不涉及任何 `memory_*` 行。

### 4.6 在 v6 基础上安装 P1 追加表

`install_p1_schema()` 对主库执行 4 条 `CREATE … IF NOT EXISTS`：

| 检查 | 结果 |
|---|---|
| BEFORE | `p1_object_count=0/4`、`p1_schema_version=null`、`memory_records_rows=35` |
| INSTALLED | `p1_objects_present=["p1_tasks","p1_task_events","idx_p1_tasks_status","idx_p1_task_events_task"]`、`4/4`、`p1_schema_version="1"`、`data_compatible=true`、`postcheck_problems=[]` |
| 幂等重跑 | `{"status":"INSTALLED","idempotent":true,"data_compatible":true,"objects":4,"memory_rows":35}` |
| AFTER | `4/4`、`p1_tasks=0` 行、`p1_task_events=0` 行、`memory_records_rows=35` |

P1 表走**独立版本线** `system_settings.p1.schema_version`，不写 `schema_migrations`、不改 `MIGRATIONS`（保持 v1..v6 冻结），因此不影响 P0 检视逻辑。

### 4.7 主库最终只读结构核验

```json
{"versions":[1,2,3,4,5,6],"v6_objects":18,"v6_total":18,"p1_objects":4,"p1_total":4,
 "memory_rows":35,"memory_content_sha256":"db531bac77cf3efd809e4eb14a385839d3ab5e67b248f76e3069f252349d5a69",
 "integrity":"ok","jme_schema_version":"6","p1_schema_version":"1"}
```

回滚 / 停用策略：文件级恢复备份三件套（禁止 `DROP TABLE`），或 `deactivate_p1_schema()` 把 `p1.governance_enabled` 置 `0` 做逻辑停用，保留全部表与行。`scripts/upgrade_to_v6.py --rollback-plan` 打印人工步骤，脚本自身从不执行 DROP。

---

## 5. 架构规格变更（V2.0 Upgrade）

新增 `docs/JarvisAI-2.0-Authority-Spec.md`（234 行），作为**升级后的唯一权威规格**。旧 `docs/spec/01..12`、`docs/ARCHITECTURE.md`、`README.md` 全部保留为历史证据，冲突时以新规格为准。规格按 `[冻结]/[规格]/[已实现·P1-01]/[规格·未实现]/[现状]/[风险]` 六类标注，**没有把研究建议写成已实现功能**。

覆盖任务书第五节的 14 项：① JME 唯一权威底座 ② 原始/派生数据区别 ③ 统一写入治理 ④ 可信身份与签名授权（含 003-C 现状复核表） ⑤ JMR 审批机制 ⑥ JKG Minimal ⑦ JPA L0–L2 ⑧ 审计 ⑨ 成本与熔断 ⑩ 任务调度 ⑪ 迁移兼容 ⑫ 单向依赖 ⑬ 溯源防循环 ⑭ 安全边界与禁止事项。

### 5.1 四项冻结基线（未改）

| 项目 | 冻结决策 | 落地 |
|---|---|---|
| 记忆权威底座 | JME 唯一 | 所有写入落 `memory_records`，派生模块只读投影 |
| JKG | Minimal | 规格定义三实体 / 四关系 / 三张表；**代码未实现** |
| JPA | L0–L2 | 规格定义边界；L3–L5 明确禁止；**代码未实现** |
| 权威规格 | Upgrade | 升版不废弃，`docs/spec/01` 保留 |

### 5.2 JKG 四种关系（本规格正式定义，旧版本作废）

旧研究文档 `JarvisAI-2.0-Three-Modules-Architecture.md:425` 的 `WORKS_AT / PARTICIPATED_IN / RELATED_TO / DERIVED_FROM` 属 `[架构建议]`，**不再沿用**。V2.0 规格 §6.2 定义的四关系：

| 名称 | 方向 | subject → object | 约束 |
|---|---|---|---|
| `WORKS_ON` | Person → Project | Person → Project | `(subject_id,predicate,object_id)` 唯一；`jkg_edge_sources` 至少 1 行 |
| `ATTENDS` | Person → Event | Person → Event | 同上 |
| `BELONGS_TO` | Event → Project | Event → Project | 同上 |
| `KNOWS` | Person → Person | Person → Person | 同上，且强制 `subject_id != object_id` |

三张表：`jkg_nodes` / `jkg_edges` / `jkg_edge_sources`；每条边必须通过 `jkg_edge_sources.memory_id NOT NULL` 追溯到原始 `memory_records.id`。禁止 Neo4j、闭包表、双时间、版本链、递归 CTE 多跳推理，遍历深度上限 1。

---

## 6. 执行内容（P1-A ~ P1-E）

所有组件位于 `jme/app/governance/`，通过 `build_governance(manager, settings, enforce=…)` 组装；`app/p1_gate.py` 是零应用依赖的独立门状态模块，供 ORM 层安全引用（避免循环导入）。

### 6.1 P1-A 统一授权与写入治理

- `identity.py`（397 行）：`TrustedPrincipal`（服务端 HMAC 签发，唯一构造路径为 `issue()` / `from_verified_api_token()`）；`SignedGrant`（HMAC-SHA256 覆盖 12 个字段，独立域分离密钥 `jme/p1-signed-grant/v1`，与内容指纹 `jme/content-fingerprint/v1` 不同）；`GrantAuthority` 复用 v6 `grants` 表做签发 / 验证 / 一次性消费 / 撤销，含 `key_version` 轮换、nonce 唯一、TTL、scope 绑定、状态检查。空密钥 fail-closed 抛 `GrantKeyError`。
- `write_governor.py`（519 行）：`WriteGovernor.authorize()` 顺序校验身份 MAC → `MEMORY_WRITE` 能力 → grant 的 subject / operation / object / grants 绑定 → `GrantAuthority.verify()` → `CostGovernor.enforce()` → 审计 → 返回 `WriteContext`；`GovernedMemoryGateway` 提供 `create_memory` / `update_memory` / `delete_memory` / `import_memories` / `approve_candidate`，复用 `MemoryService` 但把写入包在 `authorized_write()` 上下文里。
- **运行时强制**：`app/database/models.py:26` 的 `_scan_persisted_text`（授权门在 `:41-55`）在 `before_insert` / `before_update` 检查 `is_active()` 与 `current_write_context()`；治理激活时，任何 `memory_records` / `memory_candidates` 的 INSERT/UPDATE 无授权上下文即抛 `UnauthorizedWriteError`，并触发拒绝审计回调。因此直接创建、批量导入、审批提交、生命周期写入、裸 ORM 写入全部落到同一道门。
- **不信任客户端声明**：`actor` / `actor_label` / `SERVER_ACTOR` / `required_grants_json` 只作为数据处理；审计 `actor` 恒为服务端派生 `principal_id`。`required_grants_json` 从 DB 文本读取的逻辑属于既有 `ApprovalService`，P1 不把它用作身份。
- 签章失败一律拒绝：签名不符、过期、`key_version` 不符、状态非 `ISSUED`、`scope_json` 不符、subject / operation / object 不匹配、重放（`CONSUMED`）均抛 `GrantVerificationError` 并写 DENIED 审计。

### 6.2 P1-B AuditBus

`audit_bus.py`（156 行）复用 `memory_audit_logs`（通过 `MemoryRepository.add_audit`），**未建第二套审计表**。`action=P1:<operation>:<status>`，`actor=可信主体 id`，`detail_json` 固定含 12 个字段，其中任务书要求的 9 项全覆盖：可信主体 / 操作类型 / 操作对象 / 触发来源 / 执行时间 / 执行状态 / 失败原因 / 关联任务 ID / 关联运行 ID。状态 `ALLOWED / DENIED / SUCCEEDED / FAILED`；拒绝（含 ORM 门拒绝）用独立 session 写入，失败事务不会抹掉审计。

### 6.3 P1-C CostGovernor

`cost_governor.py`（234 行）复用 `BudgetGuard`（`system_settings.llm.spent_cny` / `llm.period_start`），**未建第二套独立成本账本**。同一 `system_settings` 表下用 `p1.cost.*` 键扩展：任务级预算、批次上限、Token 上限、模型调用次数上限、每分钟频率上限、预算耗尽强制阻断、异常调用计数与熔断（`trip` / `reset_breaker` / `anomaly`）。检查顺序：熔断 → 频率 → 任务预算 → Token → 批次 → 调用次数 → `BudgetGuard.check()`。参数全部外置到 `JME_P1_*` 环境变量与 `GovernanceConfig`，`0` 表示不启用该上限。

### 6.4 P1-D 统一任务治理基础

`task_registry.py`（323 行）+ `schema.py`（181 行）。表 `p1_tasks` / `p1_task_events`。状态机 `CREATED → RUNNING → PAUSED → RUNNING`、`RUNNING → SUCCEEDED|FAILED|CANCELLED`、`PAUSED → RUNNING|CANCELLED`、`FAILED → CREATED`（`recover` 只重置状态、`replay_side_effects=False`）、终态 `SUCCEEDED/CANCELLED`。能力：创建、查询、暂停、恢复、取消、查询执行状态、查询执行记录、失败记录、安全恢复。幂等：重复 `create(task_id)` 返回已有任务；重复 `pause` / `cancel` 返回 `noop=True` 且不追加事件。首期无 Agent Runtime、无第二套调度守护进程。

### 6.5 P1-E 只读投影

`projection.py`（188 行）。`ReadOnlyProjection` 只发 SELECT，返回 `MappingProxyType` 不可变记录，携带 `lineage = {authority:'JME', table:'memory_records', memory_id, source_candidate_id}`；`for_module()` 只允许 `JMR/JKG/JPA`，返回 `ModuleProjection`（`__slots__` 只有 `module` 与父投影，**不持有 DatabaseManager**，结构上无法开写 session）。派生模块的所有建议必须进入现有审批体系（`memory_candidates` / `ApprovalService`），不得直接改原始记忆。

### 6.6 第四阶段：RK-01 并行整改状态（保留，不宣称修复）

| 要求 | 本批次处理 |
|---|---|
| 保留问题记录 | 本文件 §0 / §9 / §12 与 `JARVISAI_MASTER_STATUS.md` §6 均记录 |
| 不得宣称已修复 | 全文未出现「已修复」表述 |
| 不得通过跳过测试或删除安全检查解决 | 未删任何测试、未放宽断言、未改 `conftest.py` |
| 安排独立修复与复验 | 复验已独立执行（§9.4）；修复方案沿用 P0-03A 整合报告 §8.3（抽 `pytest11` 独立插件 + 统一入口 wrapper + CI 固化），**本批次未实施** |
| 不得把普通测试通过等同于安全验收通过 | §0 明确写「本批次验收裁定：不通过」「测试通过不等于安全验收通过」；独立审查亦单独裁定不通过 |

---

## 7. 修改文件与新增模块

### 7.1 修改的既有文件（1 个）

| 文件 | 改动 | 行数 |
|---|---|---|
| `jme/app/database/models.py` | 新增 `p1_gate` 导入；`_scan_persisted_text()` 开头加授权上下文检查 + 拒绝审计回调（不改变 003-B1 内容扫描逻辑） | 250 → 277 |

**未修改**：`app/main.py`（P0 批次 C 禁区）、`app/container.py`、`app/config.py`、`app/database/migrations.py`、`app/services/memory_service.py`、`app/services/approval_service.py`、`tests/conftest.py`、`pytest.ini`、任何既有测试文件、任何 App 侧 TypeScript 文件。

### 7.2 新增文件（16 个）

| 文件 | 行数 | 职责 |
|---|---:|---|
| `jme/scripts/upgrade_to_v6.py` | 410 | 独立显式 v5→v6 追加式升级器：静态 DDL 白名单、前置/后置检查、单事务、幂等、失败回滚、`--rollback-plan` |
| `jme/app/p1_gate.py` | 107 | ContextVar 授权上下文、进程级开关、`UnauthorizedWriteError`、拒绝回调（零应用依赖） |
| `jme/app/governance/__init__.py` | 151 | `Governance` 组装、`build_governance()` / `deactivate_governance()`、拒绝审计回调注册 |
| `jme/app/governance/config.py` | 106 | `GovernanceConfig` + `from_env()` / `from_settings()`，全部参数外置 |
| `jme/app/governance/context.py` | 27 | `p1_gate` 的薄 re-export |
| `jme/app/governance/errors.py` | 31 | 治理异常（继承 `JmeError`） |
| `jme/app/governance/identity.py` | 397 | 可信主体 + 签名 grant + `GrantAuthority`（复用 v6 `grants` 表） |
| `jme/app/governance/schema.py` | 181 | P1 两表追加式安装器、前后检查、幂等、逻辑停用 |
| `jme/app/governance/audit_bus.py` | 156 | 复用 `memory_audit_logs` 的统一审计 |
| `jme/app/governance/cost_governor.py` | 234 | 复用 `BudgetGuard` 的统一成本治理与熔断 |
| `jme/app/governance/task_registry.py` | 323 | 任务状态机与执行记录 |
| `jme/app/governance/projection.py` | 188 | 不可变只读投影 |
| `jme/app/governance/write_governor.py` | 519 | 统一授权决策 + 唯一写入门面 |
| `jme/tests/test_p1_governance.py` | 577 | 21 例 P1 验收测试 |
| `docs/JarvisAI-2.0-Authority-Spec.md` | 234 | V2.0 升级权威规格 |
| `deliverables/reports/JarvisAI-2.0-P1-01-Development-Report.md` | 本文件 | 唯一整合报告 |

合计新增/修改源码 3918 行（含 `models.py` 277 行）。Git 状态：`M jme/app/database/models.py`；`?? jme/app/governance/`、`?? jme/app/p1_gate.py`、`?? jme/scripts/upgrade_to_v6.py`、`?? jme/tests/test_p1_governance.py`、`?? docs/JarvisAI-2.0-Authority-Spec.md`、`?? deliverables/reports/JarvisAI-2.0-P1-01-Development-Report.md`；另有 `M JARVISAI_MASTER_STATUS.md`（状态台账更新）。

---

## 8. 数据库结构变化

| 类别 | 对象 | 数量 | 方式 |
|---|---|---:|---|
| v6 新增列 | `memory_records.source_candidate_id`（1 列）；`memory_candidates` 的 10 个安全列（`scan_status` / `decision_version` / `content_fingerprint` / `ruleset_version` / `required_grants_json` / `message_id` / `turn_id` / `app_decision_reported` / `server_security_result` / `final_result`） | 11 | `ALTER TABLE … ADD COLUMN`，全部 nullable / 带默认值 |
| v6 新表 | `block_events` / `extraction_events` / `approval_events` / `grants` / `device_registry` / `pairing_codes` / `memory_rejections` / `secret_key_versions` | 8 | `CREATE TABLE IF NOT EXISTS` |
| v6 索引 | `uq_memory_records_candidate` / `idx_candidates_scan_status` / `uq_block_events_turn` / `idx_block_events_message` / `uq_extraction_events_turn` / `idx_extraction_events_conversation` / `uq_approval_success` / `idx_approval_unknown` / `idx_approval_idem` / `idx_grants_candidate` | 10 | `CREATE … INDEX IF NOT EXISTS` |
| **v6 对象合计** | | **18** | 29 条 SQL = 11 `ALTER TABLE … ADD COLUMN` + 8 `CREATE TABLE IF NOT EXISTS` + 10 `CREATE … INDEX IF NOT EXISTS`；18 个可检视对象 = 8 张表 + 10 个索引 |
| P1 新表 | `p1_tasks` / `p1_task_events` | 2 | `CREATE TABLE IF NOT EXISTS` |
| P1 索引 | `idx_p1_tasks_status` / `idx_p1_task_events_task` | 2 | 同上 |
| 版本线 | `schema_migrations` 追加 `version=6`；`system_settings.jme.schema_version: 5→6`；新增 `p1.schema_version=1`、`p1.governance_enabled=1` | — | 只新增标记行 / 更新系统设置，不动任何 `memory_*` 行 |

**未做**：`DROP TABLE` / `DROP COLUMN` / `DELETE` / 历史行 `UPDATE` / 数据库重建 / 备份恢复 / 生产服务启动 / 生产凭证读取。所有动态测试在隔离临时库（外部 `basetemp`）执行。

---

## 9. 测试命令与真实结果

### 9.1 环境与基线

| 命令 | 结果 |
|---|---|
| `python --version` / `python -m pytest --version` | `Python 3.13.14` / `pytest 9.2.0`（系统 Python **无 fastapi**，全量基线 `EXIT=4`，`ModuleNotFoundError: No module named 'fastapi'`） |
| `./.venv/Scripts/python.exe -m pytest --version` | `pytest 9.2.0`；`fastapi 0.162.2` / `sqlalchemy 2.1.8` |
| 迁移前 venv 全量基线 `./.venv/Scripts/python.exe -m pytest -q` | `EXIT_CODE=1`：门禁 `[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0`，进度条 382 点全通过；但环境侧 `[safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED] {"count":683,…}` 拦截了 pytest 对系统 temp 旧目录的批量清理，pytest 未打印汇总行即以 1 退出。**这是环境 hook 干扰，不是测试失败**；后续统一改用外部 `--basetemp` 规避 |

### 9.2 权威全量回归（最终）

```
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest -o addopts="" -q \
  --basetemp="<HOME>/AppData/Local/Temp/p1-pytest-final2"
```

**真实输出**：

```
[P0-03A AST] 扫描 129 个 .py；档1 命中 30（豁免后违规 0）；档2 已知风险 23
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
403 passed, 1 warning in 122.52s (0:02:02)
```

**EXIT_CODE=0；通过 403；失败 0；跳过 0。** 403 = 原有 382 + 新增 21 例 P1 验收测试。档2 已知风险由 21 增至 23，新增两条来自 `scripts/upgrade_to_v6.py:118,260` 的 `call:sqlite3.connect`（tier2 只记录、不阻断，属 P0 既有策略）。1 条 warning 为 `StarletteDeprecationWarning: Using httpx with starlette.testclient is deprecated`，与 P1 无关。

同一命令在修复前的两次迭代如实记录：

| 迭代 | 结果 | 处理 |
|---|---|---|
| 第 1 次全量 | `EXIT=1`，2 例失败：`test_all_original_write_entry_points_are_covered_by_orm_gate`（`PendingRollbackError`，`with session, raises` 顺序错误）、`test_global_llm_budget_exhaustion_blocks`（用了 `limit_cny=0` 的 BudgetGuard 实例，恒不阻断） | 修正测试：把 `pytest.raises` 包在 session 外层；用 `replace(settings, llm_budget_cny=1.0)` 构造带上限的 CostGovernor |
| 第 2 次全量 | `EXIT=3`，`INTERNALERROR> P0AstScanError: AST 解析失败: .p1-run2/test_a6_07_scan_tree_fails_clo0/broken_case.py` | 把本轮产生的 `.p1-*` 临时目录移出 `jme/`（归档到系统 temp），改用外部 `--basetemp`；未改任何测试断言、未改 `conftest.py` |
| 第 3 / 4 次全量 | `EXIT=0` / `403 passed` | 稳定 |

### 9.3 12 项验收逐条映射

| # | 任务书验收项 | 对应测试（全部在 `tests/test_p1_governance.py`） | 结果 |
|---|---|---|---|
| 1 | 未授权原始记忆写入被拒绝 | `test_unauthorized_original_write_is_refused` | PASS，`UnauthorizedWriteError`，行数不变 |
| 2 | 所有原始记忆写入口经过统一治理 | `test_all_original_write_entry_points_are_covered_by_orm_gate`（service 直写 / 裸 ORM `MemoryRecord` / 裸 ORM `MemoryCandidate` 三种路径）、`test_approval_submission_also_goes_through_the_door` | PASS，三种绕过全被拒 |
| 3 | 客户端伪造 actor 不能获得权限 | `test_client_forged_actor_cannot_gain_privilege`、`test_principal_mac_cannot_be_forged_by_copying_fields` | PASS，审计 actor 恒为 `svc:p1-governance-test` |
| 4 | 签名 grant 验证失败时拒绝操作 | `test_invalid_grant_signature_is_refused`、`test_grant_replay_expiry_and_operation_binding_are_refused`、`test_unsigned_claim_cannot_replace_a_signed_grant` | PASS，signature_mismatch / CONSUMED 重放 / 过期 / 操作绑定 / 无 grant 全拒绝 |
| 5 | 审计记录完整 | `test_audit_records_carry_all_nine_fields` | PASS，9 字段齐全 + 拒绝独立 session |
| 6 | 预算耗尽后阻断后台调用 | `test_task_budget_exhaustion_blocks_background_call`、`test_global_llm_budget_exhaustion_blocks`、`test_anomaly_trips_the_circuit_breaker`、`test_task_token_and_batch_caps` | PASS |
| 7 | 任务取消、暂停、恢复状态正确 | `test_task_pause_resume_cancel_and_failure_recovery` | PASS，8 个事件、状态机完整 |
| 8 | 多次重复触发具有幂等性 | `test_repeated_gateway_trigger_is_idempotent`、`test_p1_schema_is_append_only_idempotent_and_compatible`（含 P1 schema 重跑）、`test_task_pause_resume_cancel_and_failure_recovery`（重复 create/pause/cancel） | PASS |
| 9 | 派生模块无法修改原始记忆 | `test_derived_modules_cannot_modify_original_memory` | PASS，`MappingProxyType` 赋值抛 `TypeError`，`assert_read_only()` 为真 |
| 10 | 原始记忆不因反思/图谱/主动任务被自动覆盖 | `test_original_memory_never_overwritten_by_derived_flow` | PASS，模拟 JMR/JKG/JPA 三模块读取后内容摘要不变 |
| 11 | 现有 JME 回归测试通过 | 全量 403 passed 中原有 382 例全部通过；`test_p0_migration_block_is_unchanged_by_p1` 额外断言 MIGRATIONS 仍为 v1..v6 且 `apply_pending()` 仍抛 `MigrationBlocked` | PASS |
| 12 | 测试门禁绕过有独立状态和验证证据 | 见 §9.4；`test_p0_migration_block_is_unchanged_by_p1` 注释明确 RK-01 状态不在代码里冒充已修复 | PASS（状态真实） |

另有 `test_governed_write_succeeds_with_verified_identity_and_grant`、`test_update_and_delete_also_require_a_signed_grant` 覆盖正向写入与变更链路。

### 9.4 RK-01 独立复验（当前代码状态）

```
cd D:/JarvisAI/jme
./.venv/Scripts/python.exe -m pytest tests/ --noconftest --collect-only -q -o addopts= -p no:cacheprovider
```

**真实输出**：`RK01_EXIT=0`、`GATE_LINES=0`、`403 tests collected in 3.26s`。

迁移前 20:08 的同类复验为 `EXIT=0 / GATE_LINES=0 / 382 tests collected`。两次一致：`--noconftest` 使 `conftest.py` 根本不加载，门禁 / AST / 环境隔离 / 配置守卫 / 路径白名单整体失效。**RK-01 状态：未修复，P0 阻塞项。** 本批次未把普通测试通过等同于安全验收通过，P0-03A「整改部分完成，最终验收不通过」结论不变。

### 9.5 迁移与结构验证命令

| 命令 | 结果 |
|---|---|
| `./.venv/Scripts/python.exe scripts/upgrade_to_v6.py --db <隔离副本>` | `STATUS=DRY_RUN … EXIT=0` |
| `… --apply`（隔离副本） | `STATUS=UPGRADED / 18/18 / STATEMENTS executed=29 / DATA_COMPATIBLE=True / EXIT=0` |
| `… --apply`（重复） | `STATUS=ALREADY_V6 / executed=0 / EXIT=0` |
| `… --apply`（PARTIAL_V6 / v4 / 坏 DDL 三个副本） | `EXIT=2` / `EXIT=2` / 事务回滚后 `versions=[1..5]`、`0/18`、35 行 |
| `… --db D:/JarvisAI/jme/data/jme.db --apply` | `STATUS=UPGRADED / [1..6] / 18/18 / 29 条 / DATA_COMPATIBLE=True / EXIT=0` |
| `… --verify-only`（主库） | `STATUS=INSPECTED / [1,2,3,4,5,6] / 18/18 / INTEGRITY=ok / EXIT=0` |
| `install_p1_schema(主库)` 首跑 / 重跑 | `INSTALLED / 0→4 对象 / p1.schema_version=1 / 35 行`；重跑 `idempotent=true` |
| 主库最终只读结构核验 | `versions=[1..6] / v6 18/18 / p1 4/4 / memory_rows=35 / 摘要 db531bac…a69 / integrity=ok / jme.schema_version=6 / p1.schema_version=1` |

---

## 10. 独立审查意见

### 10.1 对 v6 迁移状态的独立只读审查（另一工作线，真实存在）

`deliverables/reports/JarvisAI-Database-v6-Migration-Audit.md`（1078 行，20:10–20:29）由另一条工作线的主 Agent + 3 个只读子 Agent 独立完成，全程只读、未执行迁移/回滚/备份/服务启动。其 T1 结论与本批次实测**零分歧**：

- 单选 **A**：主库已完整迁移至 v6 —— `schema_migrations` 追加 `(6,'memory_security_gate','2026-11-12T12:23:18.692845+00:00')`、v6 对象 **18/18**、v6 新列 **11/11**、行数 `35/12/41/2/4` 不变、`integrity_check=ok`、`foreign_key_check=[]`；`MEMORY_CONTENT_SHA256=db531bac…a69` 与 v5 快照逐字相同，历史记忆内容零改写。
- 该报告 §10.3 明确「A 是状态事实判定，不是验收结论」；§0.6 由它补定义了 7 项验收清单并实测全通过；§9 表格第 7 行独立复核 `upgrade_to_v6.py:274-285` 确实写 `jme.schema_version='6'`。
- 该报告 §4.1 / §11 登记两项风险，本批次**如实接收、不改写其原文**：**R-17（P0 流程事件）**「20:20–20:23 的变更未经该审计授权、执行者身份未查明、审批缺失」；**R-18（高）**「T0 三件套哈希基线在审计期间失效，T1 之后沿用 T0 哈希做零变更断言是错的」。

**澄清（本会话视角，不推翻上述登记）**：本会话 20:20 收到用户明确指令「迁移到V6，然后再V6基础上干」，v6 迁移与 P1 追加表安装均由本 Agent 依该指令执行，执行者即本会话；R-17 的「执行者未查明」是那条工作线在**其自身任务书**（明确禁止本审计执行迁移）范围内的如实记录，两条工作线的授权来源不同。该报告 §11 要求「由项目负责人 + ChatGPT 对既成迁移三选一裁定（接受 / 回滚 / 保留待验）」——本批次**未替用户做此裁定**，仅提供备份 `manifest.json`、完整前后结构核验与可复现命令；裁定权仍归用户。

### 10.2 对 P1 治理代码的独立审查 Agent（结论已回传）

独立只读 Agent `p1-reviewer` 在本轮收口后回传完整结论，**总体裁定：不通过**。复现环境 `jme/.venv/Scripts/python.exe`（SQLAlchemy 2.1.8 / pydantic 2.14.3 / pytest 9.2.0），实测只用 in-memory SQLite 或 `--collect-only`，未改任何项目文件。以下逐条照录，不软化、不删减。

#### P0（阻断级，3 项，全部【实测确认】）

**[P0-1] 签名密钥 = 客户端共享 API token，身份与授权可离线伪造**
`identity.py:43-45,67-71,110-114,141,160-164,209-211`；`config.py:73`；`core/security.py:33-48`。`_derive_key()` 用 `settings.api_token` 作 HMAC 密钥，域分离只是常量 context；而 `api_token` 正是客户端经 `X-API-Token` 明文持有的共享密钥（`security.py:46`）。任何持有 token 的 App / 本地进程 / 被攻陷依赖都能离线算出 `TrustedPrincipal.mac` 与 `SignedGrant.signature`。实测：`TrustedPrincipal.issue(S, subject_id="attacker@evil", grants=(MEMORY_WRITE,))` → `verify=True`；用 `hmac.new(token, b"jme/p1-trusted-principal/v1", sha256)` 重算 MAC 与 `p.mac` 相等。另 `issue()` 是公开无鉴权 classmethod，「服务端签发」只是调用位置约定；`verify()` 不校验 `issued_at<=now`。后果：规格 §4.2「客户端字符串永不作为身份 / 密钥不出进程内存」被证伪；`grants` 表是唯一额外门槛，本地文件访问可自插 ISSUED 行。建议：改用服务端独有独立随机密钥（`JME_P1_GRANT_KEY` / 独立密钥文件，与 api_token 物理隔离）或 Ed25519 非对称签名；`from_verified_api_token` 只做 subject 派生。

**[P0-2] ORM 门被 raw SQL / Core / Query.update 全面绕过**
`models.py:41-54,69-77,273-277`；`approval_service.py:301-318`；`search_index.py:43-46`。门只挂 mapper `before_insert/before_update`；`text()`、`Session.execute(update(Model))`、`Query.update()`、`bulk_*` 均不触发，`models.py:273-275` 注释自己承认 raw SQL 在事件之外。实测（activate 一个 `enforce=True` 的 governor 后）：A `session.execute(text("INSERT INTO memory_records(...)"))` → 无异常 rows=1；B `Session.execute(update(MemoryRecord).values(content="changed"))` → 无异常；C `session.query(MemoryRecord).update(...)` → 无异常；D 对照 `session.add(MemoryRecord(...)); flush()` → BLOCKED。生产代码 `approval_service.py:301` 正是 raw `UPDATE memory_candidates SET status=...`，`search_index.py:44` 是 raw `UPDATE memory_records SET search_text=...`；`/candidates/{id}/approve` 直连 `ApprovalService.review()`，Gateway 的 `authorized_write` 包裹对内部 raw SQL 完全无效。后果：规格 §3/§14.5「任何 INSERT/UPDATE 全部落到同一道门」被证伪，任务书「所有原始记忆写入必须经过统一治理」未达成。建议：门下沉到连接级（`before_cursor_execute` 解析拦截 / SQLite authorizer / DB trigger），收编现有 raw 写路径，补 raw SQL / bulk / Core 反例测试。

**[P0-3] 派生模块经 `ModuleProjection._projection._manager` 可拿回写连接**
`projection.py:50-52,155-159,176-188`；`test_p1_governance.py:477,484`。`ModuleProjection` 不直接持 `_manager`，但持 `_projection`，而 `ReadOnlyProjection.__init__` 把 manager 存为 `self._manager`；`assert_read_only()` 只查自身 `hasattr(self,"_manager")` 与方法名前缀，漏掉间接引用。实测：`v._projection._manager is m → True`，`assert_read_only()` 仍报 `read_only:True`。结合 P0-2 的 raw SQL 绕过即构成完整写路径。另 `content_digest()`（`projection.py:131-144`）只哈希 `content`，改 summary / metadata / status 或插新行 digest 不变，`test_original_memory_never_overwritten_by_derived_flow` 的相等断言覆盖不全。后果：规格 §13「结构上无法开写 session」被证伪；只读断言是自陈式恒真。建议：`ModuleProjection` 只持只读快照/闭包、不持父对象；投影用独立 `mode=ro` 连接；把「只读」断言改成尝试真实写入并断言被拒。

#### P1（4 项）

- **P1-1【静态推断 + grep 确认】治理生产默认完全未激活**：`cfg.enabled` / `JME_P1_GOVERNANCE_ENABLED` / `p1.governance_enabled` / `p1.v6_governance_enabled` 全仓无任何读取点；`build_governance(enforce=True)` 仅 `test_p1_governance.py:79` 一处调用，`main.py` 未改。当前生产状态下 `/memories`、`/candidates/{id}/approve`、`/extraction` 全部直连 `MemoryService` / `ApprovalService`。`deactivate_p1_schema()` 只改一个没人读的 setting，ORM 门并不会停。应把「未收编到启动路径」列为 P0 阻塞而非「兼容过渡」。
- **P1-2【静态推断】一次性 grant 的 TOCTOU 并发重放窗口**：`identity.py:323-360,362-377`；`write_governor.py:163-172,257-290,321-346`。`verify()` 独立 session 读 ISSUED，写入成功后才 `consume()`（又独立 session），非同一事务；两并发请求携同一 ISSUED grant 可各写一条记忆，写入后 consume 前崩溃则重启可重放。建议 consume 前移为写事务第一条语句，`verify+consume` 合并为 `BEGIN IMMEDIATE` 原子操作。
- **P1-3【静态推断 + grep】TaskRegistry 与统一治理断链**：`task_registry.py` 全文件的 create/start/pause/resume/cancel/fail/recover 无身份、签名、审计、成本校验；`CAP_TASK_MANAGE` / `CAP_SENSITIVE_PII` 除定义与测试 import 外零检查点。`create()` 先 SELECT 后 INSERT，撞 PK 抛 `IntegrityError` 而非幂等 noop；`transition()` 的 UPDATE 不带 `AND status=:expected`，并发可破坏状态机。
- **P1-4【静态推断】拒绝审计被静默吞异常、审计表可伪造**：`models.py:45-50` 的 hook 被 `except Exception: pass` 包裹，审计写失败时痕迹丢失且无告警；`AuditBus.record()` 公开且 `principal_id` 由调用方自由传入，`MemoryAuditLog` 未注册 ORM 门（`models.py:276-277`），任何代码可伪造 ALLOWED/SUCCEEDED 条目。

#### P2（6 项）

- **P2-1** 治理一旦启用会破坏现有读取与审批接口：`memory_service.py:195-205` 的 `get(touch=True)`、`repository.py:144-146,180-187`、`approval_service.py:328-357` 在激活且无 context 时抛错；`models.py:30-32` 注释与实现矛盾。
- **P2-2** 成本账本非原子（`cost_governor.py:64-86,105-159,176-208`；`budget.py:81-106`）：`_read/_write` 各独立 session，`check()`/`record()` 无事务，`BudgetGuard.check()` 有 `_write` 副作用；`cost_governor.py:150` 的 `except Exception` 把 DB 故障伪装成 `global_budget:*`。
- **P2-3【实测确认】P1 验收测试无法单独运行**：`pytest tests/test_p1_governance.py --collect-only -q -p no:cacheprovider` → `[P0-03A GATE FAIL] 安全专项用例不足：收集 0，下限 27；整改专项 0/40`，`EXIT=2`。验收必须用全量 pytest；`--noconftest` 反成唯一能单跑的方式。
- **P2-4【静态推断】多处恒真 / 自证断言**：`test_p1_governance.py:131-135` 的 `assert_orm_gate_active()` 比较自身字段；`:477,484` 自陈只读；`:500-510` 自己 append 3 个 dict 后 `assert len==3` 恒真且 digest 只覆盖 content；`:289-298` 的「过期」用 `replace(expires_at=past)` 篡改字段未重算签名，命中的是签名检查而非真过期；`:435-456` 第二次调用命中 `idempotency_key` 直接返回，`authorize` 未执行，注释声称的「已消费 grant 重放被拒」未验证；`:542-559` `validate_statements()` 校验模块常量自身。
- **P2-5【静态推断】规格把未全覆盖写成全覆盖**：`docs/JarvisAI-2.0-Authority-Spec.md` §3:62 / §4.2:84-86 / §13:197 / §8:137 分别与 P0-2 / P0-1 / P0-3 / P1-4 冲突，违反 §14 第 9 条自身；§14 禁止事项缺「禁止用客户端共享 token 作为签名密钥」；§11:165 与 `upgrade_to_v6.py:331` 写的是两个不同且无人读的停用 key。**§6.2 四关系与 §6.1 字段自洽、无矛盾 ✓；RK-01 口径正确 ✓**。
- **P2-6** 零碎项：`__init__.py:148-151` 的 `deactivate_governance()` 无参会丢嵌套状态；`GrantKeyError` 是 RuntimeError 而非 ForbiddenError，`principal.verify()` 抛异常不会转干净 403；`write_governor.py:151` 的 `object_ref=="*"` 通配未在规格定义；`GrantAuthority.verify()` 自身不校验 subject/operation/object 绑定。

#### 独立审查总体裁定

**不通过**（部分组件方向正确，但核心安全目标未达成）。理由：P0-1 / P0-2 / P0-3 任一都使任务书四条硬要求（所有原始写入经统一治理 / 不信任客户端 / 签名 grant 未通过密码学验证必须拒绝 / 派生模块只读）落空；P1-1 进一步说明治理在生产默认完全未激活，即便激活也覆盖不到 raw 写入口。P0-03A 与 RK-01 口径未被破坏，但不足以抵消上述缺口。

#### 审查确认「做对的关键点」（照录）

`MIGRATIONS` 仍 v1..v6、四入口仍无条件阻断且 `test_p0_migration_block_is_unchanged_by_p1` 用 `real_migration_gate` 真验证；未宣称 RK-01 修复；审计复用 `memory_audit_logs`、成本复用 `BudgetGuard` 账本；P1 表独立版本线、CREATE IF NOT EXISTS 白名单、不接启动路径；签名 payload 覆盖 12 字段、`verify()` 逐项比对 DB 行、单请求路径的重放与篡改防护有效；`authorized_write` 用 ContextVar + `reset(token)`；客户端标签不被采信（三重校验方向正确，但被 P0-1 的密钥问题绕过）；`upgrade_to_v6.py` 只读数据 + 白名单 + 单事务 + 前后摘要比对；规格对未完成项标注较完整、JKG 四关系定义自洽。

**本批次对这 3 项 P0 的处理**：**未修复**。全部列入 §11 U-08 / U-09 / U-10 与 §12 风险登记。修复需用户先裁定独立密钥来源（新增密钥文件 / 环境变量或 Ed25519），且需改动连接级门与投影结构，不属于「低风险、证据充分」的可直接收口项，故未在本轮擅自改动。

### 10.3 主 Agent 自查（明确标注：非独立审查，已按 §10.2 结论修正）

| 级别 | 条目 | 性质 |
|---|---|---|
| **P0** | **ORM 门被 raw SQL / Core / Query.update 全面绕过** —— 独立审查已实测确认（§10.2 P0-2），并指出 `approval_service.py:301` / `search_index.py:44` 就是现存 raw UPDATE 写入口。本表上一版把它写成「静态推断、现有写入口全部覆盖」，该表述**已被证伪并作废** | **独立审查实测确认** |
| **P0** | **签名密钥由客户端共享 token 派生，身份与授权可离线伪造**（§10.2 P0-1）；上一版把「签名密钥与内容指纹域分离」列为做对的关键点，域分离本身成立，但**密钥来源不成立**，不能算作安全保证 | **独立审查实测确认** |
| **P0** | **派生投影可经 `_projection._manager` 拿回写连接**（§10.2 P0-3）；上一版「投影不可变且无 manager 引用」的表述**已被证伪并作废**（`MappingProxyType` 不可变仍成立，但「无 manager 引用」不成立） | **独立审查实测确认** |
| P1 | 治理进程级开关默认关闭（`p1_gate.is_active()` 默认 False），`build_governance(enforce=True)` 全仓仅测试文件一处调用 | **实测确认**（smoke 第 1 / 16 项；独立审查 P1-1 grep 复核） |
| P1 | `ApprovalService` 的 `SENSITIVE_PII` 双授权未接入签名 grant（U-02） | **实测 / 源码确认** |
| P2 | `grants.status` 一次性消费的 TOCTOU 并发窗口（独立审查 P1-2） | **静态推断** |
| — | 仍然成立的关键点：v6 迁移追加式且内容摘要零改写；审计复用 `memory_audit_logs`、成本复用 `BudgetGuard`，未建第二套账本；`MIGRATIONS` 仍 v1..v6、四入口仍 `MigrationBlocked`；RK-01 状态未被伪造；签名 payload 12 字段覆盖与单请求重放防护有效；`upgrade_to_v6.py` 单事务与前后摘要比对 | **实测 / 源码确认** |

**总体裁定（已按独立审查修正）**：**不通过**。代码与迁移已交付、全量回归 `403 passed`，但独立审查实测证明三项 P0 缺陷使核心安全目标未达成；叠加 RK-01 未消除、治理默认关闭、派生模块本体未实现。**不宣称功能验收完成**。P0-03A「整改部分完成，最终验收不通过」结论不变。

---

## 11. 未完成事项

| ID | 事项 | 真实状态 | 阻塞原因 / 下一批动作 |
|---|---|---|---|
| U-01 | 治理进程级开关**默认关闭**，`build_governance(enforce=True)` 需显式调用；应用启动路径（`app/main.py`、`app/container.py`）未接入 | 机制已交付并验证，但默认状态下现有写入口不受 P1 治理 | `app/main.py` 属 P0 批次 C 禁区，需用户单独授权；收编还需客户端配合签名 grant，不能单独上线 |
| U-02 | `ApprovalService` 的 `SENSITIVE_PII` 双授权与 `AUTH_PASSED` 未接入签名 grant | 签名授权已在 P1 层实现并通过测试，但审批事件仍恒 `NOT_VERIFIED`，PII 候选保持原 fail-closed 拒绝 | 需独立批次改 `approval_service.py` / `security_event_repository.py` 并配套回归；本批次不弱化既有拒绝 |
| U-03 | JMR / JKG / JPA **模块本体**、JKG 三张表、JPA 建议卡片、治理 HTTP 路由 | 规格已定义（`docs/JarvisAI-2.0-Authority-Spec.md` §5–§7、§6.1），代码未实现 | 本批次目标是「能安全接入的基础接口」，不是智能模块本体 |
| U-04 | RK-01 独立修复与复验 | **未修复**，复验证据见 §9.4 | 方案沿用 `P0-03A-Remediation-Consolidated-Report.md` §8.3；不与功能开发混批 |
| U-05 | App 侧 TypeScript 与 `src/services/jme/` 接入 P1 治理 | 未改任何 App 侧文件 | 需 U-01 完成后，由客户端配合签发 grant |
| U-06 | 治理开关的生产启用、密钥轮换演练（`key_version` 从 1→2）、多进程一致性 | 未执行 | 生产启用前必须专项验证；当前密钥由 `Settings.api_token` 派生，轮换 token 会使全部既有 grant 失效 |
| U-07 | 纯 raw SQL 写入路径的运行时封堵 | 未实现 | 独立审查 P0-2 实测：`text()` / `update(Model)` / `Query.update()` 全部绕过 ORM 门，且 `approval_service.py:301` / `search_index.py:44` 就是现存 raw UPDATE 写入口；需连接级门或 DB 触发器并收编这两条路径 |
| **U-08** | **签名密钥与客户端共享 token 物理隔离**（独立审查 P0-1） | **未修复，P0** | 需用户裁定密钥来源：独立随机密钥文件 / `JME_P1_GRANT_KEY` 环境变量 / Ed25519 非对称签名；当前任何持 `X-API-Token` 的调用方可离线伪造 `TrustedPrincipal.mac` 与 `SignedGrant.signature` |
| **U-09** | **写入治理门下沉到连接级**（独立审查 P0-2） | **未修复，P0** | `before_cursor_execute` 解析拦截 / SQLite authorizer / DB trigger 三选一；同时把 `ApprovalService` 与 `search_index.py` 的 raw UPDATE 收编进 Gateway；补 raw SQL / bulk / Core 反例测试 |
| **U-10** | **只读投影结构性隔离**（独立审查 P0-3） | **未修复，P0** | `ModuleProjection` 改为只持只读快照/闭包、不持父对象；投影改用 `mode=ro` 独立连接；`content_digest()` 覆盖全字段；只读断言改为「尝试真实写入并断言被拒」 |
| **U-11** | 权威规格 V2.0 四处「全覆盖」表述与实现不符（独立审查 P2-5） | 未修订 | `docs/JarvisAI-2.0-Authority-Spec.md` §3:62 / §4.2:84-86 / §13:197 / §8:137 需按 P0-2 / P0-1 / P0-3 / P1-4 改写为「目标态，尚未达成」；§14 禁止事项补「禁止用客户端共享 token 作签名密钥」；统一 `p1.governance_enabled` 与 `p1.v6_governance_enabled` 两个无人读的停用 key |
| U-12 | 独立审查 P1-2 / P1-3 / P1-4 / P2-1 / P2-2 / P2-4 / P2-6 共 11 项 | 未修复 | grant 消费 TOCTOU、TaskRegistry 断链与状态机并发、审计吞异常与可伪造、治理启用破坏现有读取接口、成本账本非原子、测试恒真断言、停用 key 死配置等；详见 §10.2 |

**未在报告中宣称完成的内容**：全量强制收编、PII 双授权可用、JKG/JPA 功能可用、RK-01 修复、**三项 P0 缺陷修复**、规格与实现一致性修订、安全最终验收通过。

---

## 12. 风险登记

| ID | 风险 | 等级 | 状态 / 证据 | 处置 |
|---|---|---|---|---|
| RK-01 | `--noconftest` 使整套 conftest 防线失效 | **P0** | 实测 `EXIT=0 / GATE_LINES=0 / 403 collected`，**未修复** | 独立批次：抽 `pytest11` 插件 + 统一入口 wrapper + CI 固化 |
| RK-P1-01 | 治理默认关闭，未启用时「所有写入口统一治理」不成立 | **P0**（独立审查 P1-1 要求升级） | `build_governance(enforce=True)` 全仓仅 `test_p1_governance.py:79` 一处调用；`cfg.enabled` / `JME_P1_GOVERNANCE_ENABLED` / `p1.governance_enabled` / `p1.v6_governance_enabled` 全仓零读取点 | 登记为 U-01；不再表述为「兼容过渡」，按阻断项处理 |
| RK-P1-02 | 生产库发生真实写入，与任务书第八节「不执行生产迁移」原条款冲突 | P1 | 用户 20:20 指令明确授权；备份哈希齐备、追加式、前后结构核验通过 | 保留备份与 `manifest.json`；回滚为文件级恢复 |
| RK-P1-03 | 独立升级器绕过了**形式上的**迁移阻断（虽然未修改 `migrations.py`） | P1 | `MigrationRunner.apply_pending()` 仍抛 `MigrationBlocked`（`test_p0_migration_block_is_unchanged_by_p1` 验证），但 v6 DDL 由另一入口执行 | 规格 §11 明确记录两条通道；后续任何 v7 迁移必须先解除阻断并走正式入口 |
| RK-P1-04 | 签名密钥由 `api_token` 派生，token 轮换会使所有已签发 grant 失效；无多进程/NAS 一致性方案 | P1 | `identity.py:_derive_key`，`key_version` 已预留但未演练轮换 | U-06；生产启用前完成专项验证 |
| RK-P1-05 | `ApprovalService` 的 PII 分支仍恒拒绝，签名 grant 未覆盖该高权限路径 | P1 | `approval_service.py:190-194` 未改 | U-02；当前保守拒绝，不降低安全性 |
| RK-P1-06 | AST 档2 已知风险由 21 增至 23（`scripts/upgrade_to_v6.py:118,260` 裸 `sqlite3.connect`） | P2 | 档2 只记录不阻断，属 P0 既有策略 | 若将来档2 改 fail-closed，需为该脚本补 `P0_ALLOWLIST` 具名函数豁免 |
| RK-P1-07 | 环境侧 `[safe-delete]` hook 使不带外部 `--basetemp` 的全量 pytest 以 `EXIT=1` 结束（测试本身 382 点全过） | P2 | 第一次基线实测 | 统一用 `--basetemp` 指向系统 temp 下的独立目录；不改变任何测试断言 |
| RK-P1-08 | `grants.status` 的消费依赖 `UPDATE … WHERE status='ISSUED'`，多进程并发下需靠 DB 行锁与 `rowcount` 判定 | P2 | 当前单进程；`consume()` 返回 `rowcount==1` | 已按一次性语义实现；多进程部署前需并发专项测试 |
| RK-P1-09 | ORM 门只注册在 `MemoryRecord` / `MemoryCandidate`；`memory_audit_logs` 等表不在此门内 | P2 | `models.py:276-277` | 这是 003-B1 既有边界，审计表由 AuditBus 独立写入，非原始记忆写入口 |
| RK-P1-10 | 并行工作线 `JarvisAI-Database-v6-Migration-Audit.md` 登记的 **R-17（P0 流程事件：迁移执行者未查明、审批缺失）** 与 **R-18（T0 哈希基线失效）** | **P0 / 高** | 该报告 §9 / §10.3 / §11；本会话澄清见 §10.1，但**不改写其登记** | 由项目负责人 + ChatGPT 对既成迁移三选一裁定（接受 / 回滚 / 保留待验）；本批次已提供备份与核验，未代做裁定 |
| **RK-P1-11** | **独立审查 P0-1：签名密钥 = 客户端共享 API token，身份与授权可离线伪造** | **P0** | 【实测确认】`identity.py:43-45,67-71,110-114` 用 `settings.api_token` 作 HMAC 密钥；离线重算 MAC 与 `TrustedPrincipal.mac` 相等；`issue()` 公开无鉴权 | U-08：需用户裁定独立密钥来源（密钥文件 / 环境变量 / Ed25519）后再改 |
| **RK-P1-12** | **独立审查 P0-2：ORM 门被 raw SQL / Core / Query.update 全面绕过** | **P0** | 【实测确认】三条写入路径全部无异常通过；生产代码 `approval_service.py:301` / `search_index.py:44` 即 raw UPDATE；对照 ORM insert 被 BLOCKED | U-09：门下沉到连接级 + 收编两条 raw 路径 + 补反例测试 |
| **RK-P1-13** | **独立审查 P0-3：派生模块可经 `_projection._manager` 拿回写连接** | **P0** | 【实测确认】`v._projection._manager is m → True` 而 `assert_read_only()` 仍报 True；`content_digest()` 只覆盖 content | U-10：投影结构性隔离 + 只读断言改为真实写入被拒 |
| RK-P1-14 | 独立审查 P1 / P2 共 10 项（grant TOCTOU、TaskRegistry 断链、审计可伪造、成本非原子、测试恒真断言、规格四处不实表述等） | P1 / P2 | §10.2 全文，含【实测确认】P2-3（P1 测试无法单跑，EXIT=2） | U-11 / U-12；随三项 P0 一并独立批次修复 |

---

## 13. 状态台账更新

项目**唯一**主状态台账 `JARVISAI_MASTER_STATUS.md` 已在本批次追加 §6「P1-01 状态更新」（§1–§5 全部保留为历史记录，未新建第二套台账）。同步的关键行：

| 领域 | 上一状态 | 本轮状态 |
|---|---|---|
| 生产数据库 | v5 | **v6**（`[1..6]`、18/18）+ P1 追加对象 4/4；35 条记忆内容与行数不变 |
| 迁移阻断 | 四入口全 `MigrationBlocked` | **保持不变**；v5→v6 由独立显式通道执行 |
| 权威规格 | V1.0 `docs/spec/01` | **V2.0 Upgrade** `docs/JarvisAI-2.0-Authority-Spec.md` |
| P1 治理基座 | 未开始 | **代码已交付**（P1-A~E + 21 例验收测试） |
| JMR / JKG / JPA | 未开始 | 规格已定义，模块本体未实现 |
| 全量测试 | 382 passed | **403 passed / 0 failed / EXIT=0** |
| RK-01 | P0 未修复 | **仍未修复**：`EXIT=0 / GATE_LINES=0 / 403 collected` |
| P0-03A 最终验收 | 整改部分完成，最终验收不通过 | **不变** |

台账 §6.2 同时落盘备份锚点：`jme/backups/pre-v6-20261112-122112/` 四个文件及 SHA-256。

---

## 14. 下一阶段建议（按依赖顺序）

> **前置阻断（必须先于以下全部项）**：独立审查裁定**不通过**，三项 P0 未修复。在 U-08 / U-09 / U-10 闭合前，不得宣称「统一治理已建立」，也不得启用治理开关或把派生模块接入投影。修复顺序建议：① 用户裁定独立服务端密钥来源（新增密钥文件 / `JME_P1_GRANT_KEY` / Ed25519），改 `identity.py:_derive_key` 并补「持 token 客户端无法离线伪造」的实测反例；② 把写入门下沉到连接级（`before_cursor_execute` 或 SQLite authorizer），收编 `approval_service.py:301` 与 `search_index.py:44` 的 raw UPDATE，补 raw SQL / Core / bulk 三类反例；③ 重构 `ModuleProjection` 只持只读快照、投影走 `mode=ro` 连接，`content_digest()` 覆盖全字段，把只读断言改成真实写入被拒。随后重跑全量回归与独立审查复验。规格 U-11 同步修订四处不实表述。

1. **先处理 RK-01**（独立批次，不与功能开发混批）：按 `P0-03A-Remediation-Consolidated-Report.md` §8.3 把门禁抽成 `pytest11` 独立插件，提供固定参数的统一入口 wrapper，CI 固化；复验判据为 `--noconftest` 不再 `EXIT=0 / GATE_LINES=0`。
2. **U-01 治理收编**：在取得 `app/main.py` 授权后，把 `build_governance(enforce=True)` 接入应用启动，从已验证 token 派生 `TrustedPrincipal` 传给 API 层；同步改造 App 客户端签发 grant，并补齐现有 382 例回归所需的授权夹具。此项完成前不宣称「所有写入口已强制治理」。
3. **U-02 PII 双授权**：把 `GrantAuthority.verify()` 接入 `ApprovalService._load_and_verify()`，达标后才允许写 `AUTH_PASSED`；必须配套新增拒绝/过期/重放回归，不能只放行。
4. **U-06 密钥生命周期**：演练 `key_version` 轮换、多进程一致性、token 轮换后的 grant 失效策略，再谈生产启用。
5. **U-03 派生模块**：按规格 §6 落地 JKG 三表（`jkg_nodes` / `jkg_edges` / `jkg_edge_sources`），四种关系统一用 `WORKS_ON / ATTENDS / BELONGS_TO / KNOWS`；JPA 只做 L0–L2 建议卡片并进入现有审批体系；全部只读投影。
6. 每次后续迁移继续使用 `scripts/upgrade_to_v6.py` 的静态白名单与前后检查范式，禁止 `DROP TABLE` 回滚。

---

## 附录 A · 可复现命令清单

> 全部在 `D:/JarvisAI/jme` 下执行；`./.venv/Scripts/python.exe` 为项目虚拟环境（Python 3.13.14 / pytest 9.2.0）。系统 Python 缺 fastapi，`python -m pytest` 会 `EXIT=4`。

```bash
# A-1 只读核查任意库的 v6 / P1 状态
./.venv/Scripts/python.exe scripts/upgrade_to_v6.py --db D:/JarvisAI/jme/data/jme.db --verify-only
# 预期：STATUS=INSPECTED / VERSIONS=[1,2,3,4,5,6] / V6_OBJECTS=18/18 / INTEGRITY=ok / EXIT=0

# A-2 备份（迁移前必做，示例为本次真实目录）
# jme/backups/pre-v6-20261112-122112/manifest.json 已含四个文件的 SHA-256

# A-3 隔离副本演练（绝不在主库上试）
cp jme/backups/pre-v6-20261112-122112/jme-v5-consistent-snapshot.db <tmp>/test.db
./.venv/Scripts/python.exe scripts/upgrade_to_v6.py --db <tmp>/test.db            # DRY_RUN, EXIT=0
./.venv/Scripts/python.exe scripts/upgrade_to_v6.py --db <tmp>/test.db --apply     # UPGRADED, 18/18, EXIT=0
./.venv/Scripts/python.exe scripts/upgrade_to_v6.py --db <tmp>/test.db --apply     # ALREADY_V6, EXIT=0

# A-4 主库迁移（需用户明确授权）
./.venv/Scripts/python.exe scripts/upgrade_to_v6.py --db D:/JarvisAI/jme/data/jme.db --apply
# 预期：STATUS=UPGRADED / STATEMENTS executed=29 / DATA_COMPATIBLE=True / EXIT=0

# A-5 回滚/停用策略（只打印，不执行）
./.venv/Scripts/python.exe scripts/upgrade_to_v6.py --rollback-plan

# A-6 权威全量回归（必须用外部 basetemp，避开环境 safe-delete hook 与 AST 扫描）
./.venv/Scripts/python.exe -m pytest -o addopts="" -q \
  --basetemp="<HOME>/AppData/Local/Temp/p1-pytest-final2"
# 预期：403 passed, 1 warning in 122.52s；门禁 27/27 + 19/19 + 40/40；EXIT=0

# A-7 RK-01 独立复验（不修改代码）
./.venv/Scripts/python.exe -m pytest tests/ --noconftest --collect-only -q -o addopts= -p no:cacheprovider
# 实测：EXIT=0 / GATE_LINES=0 / 403 tests collected —— 证明 P0 阻塞项仍在

# A-8 主库 P1 追加表安装与幂等
./.venv/Scripts/python.exe -c "from app.governance.schema import install_p1_schema; ..."
# 预期：首次 INSTALLED / 4 对象 / p1.schema_version=1；重跑 idempotent=true

# A-9 Git 差异（只读）
git -C D:/JarvisAI status --porcelain=v1
git -C D:/JarvisAI diff -- jme/app/database/models.py
```

---

## 附录 B · 五分类严格区分

| 分类 | 本报告中的具体内容 |
|---|---|
| **源码证据** | §2.2 全部行号、`models.py` 的 ORM 门、`identity.py` 的签名实现、`migrations.py:731` 的阻断、`approval_service.py:190-194` 的 PII 拒绝、§7 文件清单与行数 |
| **实际测试结果** | §4.4 七项隔离演练、§4.5/§4.6 主库实测、§4.7 最终只读核验、§9.2 `403 passed / EXIT=0`、§9.4 RK-01 复验、§9.3 12 项验收映射；**§10.2 独立审查的四组实测**（P0-1 离线重算 MAC 相等、P0-2 三条 raw SQL/Core/Query.update 绕过且 ORM insert 对照被阻、P0-3 `v._projection._manager is m` 为真而 `assert_read_only()` 报真、P2-3 单文件 collect-only `EXIT=2`）。全部为真实命令回显，无编造哈希或退出码 |
| **文档描述** | §5 V2.0 权威规格内容、§0.1 冲突裁决表、§6.2 JKG 四关系定义、§11 未完成事项、§14 建议 |
| **推断** | §12「多进程并发下 `grants.status` 需靠行锁」（静态推断，未做并发实测）、「档2 改 fail-closed 后需补豁免」（静态推断）、「token 轮换会使既有 grant 失效」（由 `fingerprint.py` 既有风险 R-3 与派生逻辑推断，未演练） |
| **未验证 / 无法验证** | U-06 密钥轮换与多进程一致性、治理在真实 FastAPI 异步请求下的 ContextVar 行为（只在同步 tests/smoke 中验证）、生产服务启动后的端到端链路（本批次未启动服务）、JKG/JPA 运行时行为（未实现）、RK-01 修复效果（未修）、三项 P0 修复后的复验结论（未修）。**独立审查结论已回传，不再属于未验证项**；审查中的【静态推断】条目见 §10.2 P1/P2，未冒充实测 |

---

## 附录 C · 源码证据索引

| 主题 | 位置 |
|---|---|
| v6 迁移定义与 003-C `grants` 预留表 | `jme/app/database/migrations.py:50,337,432,565,731,761,765,770` |
| ORM 授权门（本轮唯一修改的既有文件） | `jme/app/database/models.py:14-19`（导入）、`:26-55`（`_scan_persisted_text` 授权门）、`:174`（`MemoryAuditLog`）、`:276-277`（门注册在 `MemoryRecord` / `MemoryCandidate`） |
| 独立 v6 升级器 | `jme/scripts/upgrade_to_v6.py:1-410`（`validate_v6_sql` :141、`precheck` :186、`apply` :238） |
| 进程级开关 / ContextVar / 拒绝回调 | `jme/app/p1_gate.py:1-107` |
| 可信主体与签名 grant | `jme/app/governance/identity.py:1-397`（`_derive_key` :62、`TrustedPrincipal` :78、`SignedGrant` :171、`GrantAuthority` :223） |
| 统一写入治理 | `jme/app/governance/write_governor.py:1-519`（`authorize` :118、`GovernedMemoryGateway` :274） |
| 审计 / 成本 / 任务 / 投影 / P1 表 | `audit_bus.py:1-156`、`cost_governor.py:1-234`、`task_registry.py:1-323`、`projection.py:1-188`、`schema.py:1-181` |
| 验收测试 | `jme/tests/test_p1_governance.py:1-577` |
| 权威规格 | `docs/JarvisAI-2.0-Authority-Spec.md:1-234` |
| 唯一主状态台账 | `JARVISAI_MASTER_STATUS.md:1-87`（新增 §6 在 :88 之后） |
| 上游 P0 验收口径 | `deliverables/reports/P0-03A-Remediation-Consolidated-Report.md:17,30,32,408,452,525` |

