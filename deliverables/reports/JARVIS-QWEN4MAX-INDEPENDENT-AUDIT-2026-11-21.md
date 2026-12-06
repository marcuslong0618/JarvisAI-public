# JarvisAI · Qwen4-Max 独立只读审计报告

- 审计日期：2026-11-21（macOS，Darwin x86_64）
- 审计代理：Qwen4-Max（OpenCode 主代理，单代理顺序执行四个子任务；原计划两批并发子代理因配额限制改为单代理）
- 审计性质：独立只读审计。交付报告一律作为"待核对声明"，全部结论以当前源码 + 项目外探针实跑证据为准。
- 证据基线：代码态 `37dba07`（见 §1 基线链与有效期矩阵）。

## 0. 铁律遵守声明

| 铁律 | 遵守情况 |
|---|---|
| 严格只读、零修改 | 审计代理未修改任何项目源码/配置/测试/迁移；未执行任何 git 写操作（add/commit/push/reset/clean/checkout/stash/worktree 均未用）；唯一写入的项目文件为本报告 |
| 生产库/生产服务 | `jme/data/jme.db` 全程未读未写；8777 端口服务未触碰；所有探针使用项目外临时 SQLite 与 :memory: Qdrant |
| 敏感文件 | `.jme_token`、`.p1_grant_key` 未读取未打印；探针鉴权使用测试常量 token（conftest 公开测试值）与自建临时库 |
| 探针位置 | 全部探针脚本/临时库位于 `/private/var/folders/yx/.../T/opencode/audit-2026-11-21/{A,B,C,D,main}/`（项目外），审计结束后全部删除（§11） |
| 不采信交付报告 | JKG-INT-02~05、JME-MEMORY-CONTEXT-01、JMR-06、MCE-01 等报告均逐条对码核验，矛盾处列为 B 级 |
| 诚实分级 | A=阻断/严重，B=应修/报告与代码不符，C=建议/已知边界；"自动化通过/探针验证/未覆盖/未真机验收"分别标注 |

## 1. 基线链与审计期间外部变更（重要）

审计期间仓库被**其他代理**推进两次，审计代理全程只读，以下为客观记录：

| 时点（+0800） | 事件 | 对审计证据的影响 |
|---|---|---|
| 22:33 审计开始 | HEAD `3edbc7c`，main 领先 origin 2；工作区 9 项未提交（JKG worker/lease 在途：6 改 + 3 新） | 基线快照（status/diff/models）存于项目外 main/ 目录 |
| 22:51 | 外部提交 `37dba07 feat(jkg): add a leased worker...`（并推送） | 审计代理逐字节比对：6 个已跟踪文件 diff 与基线快照 **IDENTICAL**；3 个新文件即原未跟踪文件。**全部后端全量测试与 A/B/C/D 探针均运行于此内容态** |
| 23:36–23:50 | 外部未提交增量（JKG extraction-quality）：改 `jme/app/jkg/extraction.py`、`initializer.py` + 5 个测试文件；新增 `quality.py`、`tests/_fixtures/jkg_extraction_eval.py`、`tests/test_jkg_quality.py`、`docs/03-功能模块/JKG/JKG-EXTRACTION-QUALITY.md` | 晚于全部探针与后端全量；**不在本次证据覆盖范围**，需后续增量审计 |
| ~23:55 | 外部 docs 提交 `a95f95c`、`49f1220`（MCE 报告文档，已推送）；当前 HEAD `49f1220`，extraction-quality 增量仍未提交 | 纯文档，不改代码 |

**证据有效期矩阵**（当前 HEAD 49f1220 视角）：

| 模块/文件 | 证据采集态 | 当前是否仍有效 |
|---|---|---|
| 后端全量 2332 测试 + P0 门禁 | 37dba07 内容态（22:48–22:52 运行） | 对 37dba07 有效；extraction-quality 未提交增量改变收集数，需重跑 |
| A：lifecycle/config/adapter/routes/ingestor/governance/worker/lease | 37dba07（探针 22:59–23:05） | 这些文件未被外部增量修改 → 对当前 HEAD 仍有效；**A 的 e2e 探针依赖 extraction.py 规则，该文件 23:38 被外部修改 → 建图细节需对增量复核**（停摆/开关/鉴权/脱敏结论不依赖 extraction 细节，仍成立） |
| B：memory_context_service/routes/context/前端检索链 | 37dba07（探针 23:10–23:22） | 相关文件未变 → 有效 |
| C：auto_memory/lifecycle_service/hybrid_search/vector_store/approved_protection | 37dba07（探针 23:28–23:40） | 相关文件未变（auto_memory mtime 11-18）→ 有效 |
| D：jmr query/bridge/auto_execute/cost_governance/container | 37dba07（探针 23:49–23:50） | 相关文件未变 → 有效 |
| 前端 tsc/jest | 23:53 运行（前端源码自 37dba07 未变） | 对 37dba07 与 49f1220 均有效 |

## 2. 总体结论

| 模块 | 判定 | 依据 |
|---|---|---|
| JKG-INT-02 ~ INT-05 | **不通过**（阻断缺陷待修） | A-1 游标永久停摆（A 级，探针证实，正常负载即触发，INT-05 报告自认未修且与"无遗漏窗口"声明矛盾）；其余鉴权/三态/脱敏/幂等/隐私/零 I/O 全部通过 |
| JME-MEMORY-CONTEXT-01（MCE 基础版）A-1/A-2/B-1 复审 | **有条件通过** | A-1 CLOSED、A-2 CLOSED（独立探针 10/10）、B-1 主模式 CLOSED；新发现 B-1a 复合词误匹配（B）、降级模式召回缺口（C）、报告计数/描述不符（B） |
| JEA-01 自动记忆写入 & 自动治理 | **不通过**（阻断缺陷待修） | C-1 自动路径向量漏同步根因仍在：MERGED/ARCHIVED 孤儿向量在 hybrid-search `status=ACTIVE` 结果中复活（A 级，探针铁证）；闸门/保护/审计前镜像全部通过；C-2 数值更正误判（B） |
| JMR 残余未闭环项 | **有条件通过** | 四个前次残余项（D-1~D-4）**全部仍未闭环**，均 B 级；无新增 A 级；JMR-00~08 已审计 PASS 范围不受影响 |

**是否允许进入 MCE-01 的明确意见**：MCE-01A（只读项目上下文重建）代码已在仓库且其前端来源展示已提交；本次 B 子任务确认其依赖的 `/memories/context` 主路径与客户端闸门整改闭环。**允许 MCE-01 系列继续**，但附强制前置条件：
1. **修复 A-1（JKG 游标停摆）之前，不得在生产启用 JKG worker 自动增量同步**（37dba07 的 worker 包裹同一 lifecycle.tick，会静默停摆并持续漏同步）；
2. **修复 C-1（JEA 向量孤儿）之前，不得在生产启用 auto_merge/auto_expire 自动治理**（退役内容会以 ACTIVE 身份回到 hybrid-search，并经 404 回退路径进入聊天）；
3. MCE 读取 JKG 派生数据时，上述两缺陷会传导为项目上下文缺失/陈旧，修复后需对 MCE-JKG 组合路径补一次集成复核。

## 3. A/B/C 缺陷汇总表

### A 级（阻断/严重，2 项）

| ID | 模块 | 位置 | 缺陷 | 探针证据 | 实际影响 | 最小修复 |
|---|---|---|---|---|---|---|
| A-1 | JKG | `jme/app/jkg/lifecycle.py:532-546,601-607` + `jme/app/governance/projection.py:244-248` | 60s 重叠窗口回退时丢弃 id 游标（`after_id=""`）；窗口内 ≥limit 行时每次 tick 重读同一页，`cursor_after==cursor_before`，永久停摆且 `ok=true/errors=0/truncated=true` 全静默 | s1：250 条真实 CREATE（0.45s 内）→ tick1/2/3 同游标同 200 行；尾部 50 条永不入图；`rebuild_cursor()` 后仍停摆 | 任何 60s 内 ≥200 条审计行的真实负载（批量导入/自动治理/活跃使用）使增量同步永久停摆并持续漏同步；worker（37dba07）与 INT-05 收尾（100 轮后 FAILED）均受累；reconcile 无法发现无图来源记忆 | 重叠重读与旧游标去重且保证页越过旧游标：页末 ≤cursor_before 且页满时同 tick 内继续以 cursor_before 为 keyset 后读；cursor_after 取实际最后行。补"截断批次后第二次 tick 前进"回归 |
| C-1 | JEA | `jme/app/services/auto_memory.py:635,690,763` + `jme/app/services/lifecycle_service.py:97,137-166` + `jme/app/services/hybrid_search_service.py:200-210` | AutoMemoryService 构造未接线 LifecycleService（默认 MemoryService 无 embedding/vector_store）→ 向量钩子静默空转；hybrid fusion 对 vector-only 命中不复核 rec.status | C4：auto_merge 后点集不变={a,b}，产物无点(PENDING)，来源 (MERGED,INDEXED)，delete_calls=[]；**hybrid.search(status="ACTIVE") 返回两条 MERGED 来源**；auto_expire 后过期点仍在(ARCHIVED,INDEXED) | 退役（合并/过期）内容以 ACTIVE 身份回到 /hybrid-search；前端 404 回退旧路径无状态复核 → 可进入聊天；vector_status 虚假声明；合并产物向量不可见。/context 主路径因自身 status 复核受保护 | AutoMemoryService 注入接线 memory_service；hybrid fusion 对 vector-only 命中强制 rec.status==请求 status；自动批处理后可选 reconcile_vector_state。补 auto_merge/auto_expire 后 hybrid 不返回退役行回归 |

### B 级（应修/报告与代码不符，9 项）

| ID | 模块 | 位置 | 缺陷 | 证据 | 最小修复 |
|---|---|---|---|---|---|
| A-2 | JKG | `lifecycle.py:395-401` vs `adapter.py:111-113`/`config.py:191-192` | `_state()` 用纯函数 resolve_enabled(env_value=None) 不回退 os.environ：①无 DB 行+JME_JKG_ENABLED=1 → adapter ready / lifecycle disabled（文档化 env-only 模式同步永不运行）；②行=1+env=0 kill switch → adapter disabled / lifecycle ready，tick 逐条 JkgDisabledError 但**游标照常推进**，kill switch 期间 feed 被消费丢弃 → 派生数据丢失 | s2 两方向探针 inconsistent=true；kill 方向 cursor_after 非空、graph 全 0 | `_state()` 传 env_value=os.environ.get(JKG_ENABLED_ENV)；补两方向集成回归 |
| B-1a | MCE | `memory_context_service.py:130-134,238-254` | 单字框架启发式放行复合词：「酒店有酒吧」命中酒、「停车场有车位」命中车（框架词"有"在 6 字窗内即放行） | 探针双模式 hotel_bar_injected=true、parking_injected=true；既有测试只覆盖无框架词"卸车" | 单字主题要求词尾/独立词或复合词黑名单；补回归 |
| B-doc | MCE | `JME-MEMORY-CONTEXT-01-REPORT.md` §12/§16/§17 | 报告与代码不符：§12 称 13 个 e2e（实际 12）；§16 称 8 例（表列 7）；§17 称新增 4 例（实际 5）且描述"子串包含判定"（代码已是更严框架匹配） | grep `^def test_`=12；代码 :284-289 | 更正计数与描述 |
| C-2 | JEA | `core/auto_governance.py:316-325,260-275` + `_ATTRIBUTE_VOCAB` | 数值更正误判：sim≥0.80 宽松 DUPLICATE 捷径先于值比较；_tokens_equivalent 0.75 容忍吞掉数值差异；预算不在属性词表 | C5：「请记住 Atlas 项目预算为 250 万元」→ DUPLICATE 丢弃（100 万保持权威）；带"已经改为"标记 → INDEPENDENT → 新旧共存 | 值比较数值/日期感知；宽松 DUPLICATE 前置 value_differs；扩词表或对齐 detectors salient 度量；补回归 |
| D-1 | JMR | `routes/jmr.py:104` + `jmr/query.py:330-332` + `api/errors.py:85-91` | 非法 status/rule → 未捕获 ValueError → 500 internal_error（应 4xx） | d1：?status=BOGUS→500、?rule=BOGUS→500（P1 表已安装复现）；合法值 200 | 路由枚举/白名单校验或 ValueError→422；conflict_class 同修 |
| D-2 | JMR | `schemas/jmr.py:121` + `query.py:73,307-319` + `auto_execute.py:63-64` + `bridge.py:489-492` | ①/jmr/status automatic_execution_authorized 恒 false（Literal[False]），与 /jmr/auto-execute enabled=true 永久矛盾；②自动审计 authorization_verification_result=OWNER_AUTHORIZED_AUTOMATION 断言未发生的验证（开启经共享 Token，人工路径诚实标 NOT_VERIFIED） | d2：真实 enable 后两端点矛盾探针 | status 实读 auto_execute state；自动审计 verification 改 NOT_VERIFIED+独立 automation_policy 标记 |
| D-3 | JMR | `governance/cost_governor.py:55` + `jmr/cost_governance.py:414-424,501-509` + JMR-06 报告 §19.1/§19.2 | 容器路径 task_token_limit/task_call_limit/rate_limit_per_minute 任何 env 均无效（CostGovernor 裸 GovernanceConfig() 全 0 + pick() governor 优先遮蔽 JME_JMR_COST_* env 默认）；§19.1 已补但未披露 JME_JMR_COST_TASK_TOKEN/CALL/RATE 亦死路、JME_P1_TASK_BUDGET_CNY 回退不成立；§19.2 指引部分不可达 | d3/d3b：JME_P1_*=12345/77/5/9.9 与 JME_JMR_COST_TASK_TOKEN_LIMIT=999 → 全 0；仅 JME_JMR_COST_TASK_BUDGET_CNY=9.9 生效 | CostGovernor 默认 from_settings(settings)；或 pick 补 env_names；更正 §19.1/§19.2；补容器 env 矩阵特征测试 |
| D-4 | JMR | `jmr/bridge.py:294-298,382` + `jmr/service.py:703-705,981,1255,1286` | exact_tokens 未接入 JMR evaluate/assert_writable/assert_safe_text（_exact_tokens 仅用于日志脱敏）；JME/JKG 路径已接线 | 代码核验（对照 MemoryService/auto_memory/JkgIngestor 均传 exact_tokens） | JMR 各闸门统一传 self._exact_tokens()；补 live-token 注入回归 |
| A-5* | JKG | `config.py:159`（37dba07） | 行尾空白（git diff --check） | baseline diff --check | 卫生清理（*列入 B 表仅为汇总，实质 C 级卫生项，见 §4） |

### C 级（建议/已知边界，7 项）

| ID | 模块 | 位置 | 内容 |
|---|---|---|---|
| A-3 | JKG | `lifecycle.py:100-105` | >60s 迟到提交永不重放（测试钉住）；reconcile 不发现无来源记忆；恢复靠回填。建议运维文档明示长事务风险 |
| A-4 | JKG | `adapter.py:91-114` vs `lifecycle.py:377-384` | 运行时关开关：lifecycle 立即停、读 API 缓存继续服务至重启（s5 探针）。两侧 docstring 各自声明，建议统一活读或状态端点明示 |
| A-5 | JKG | `config.py:159` | 37dba07 行尾空白（卫生） |
| B-1b | MCE | `memory_context_service.py:427-430,532-545` | FTS 降级模式（embedding disabled）单字主题狗/猫漏召回（FTS 二字组候选漏助词拆分；scan 只兜底 search_text 缺失行）。向量可用时无此问题。建议降级子串候选扫描或文档明示 |
| C-3 | JEA | `approval_service.py:378-381` | 审批链记忆 vector_status=PENDING 无增量索引（既有设计，依赖手动 rebuild_index）；JEA 自动保存记忆向量不可见直至重建。建议补增量索引或文档明示 |
| C-4 | JEA | `lifecycle_service.py:143-155` | _remove_vector Qdrant 删除失败仍标 REMOVED（乐观声明，仅 warning）；建议失败标 FAILED |
| C-5 | JEA | `lifecycle_service.py:1196-1201,1224` | supersede 不预置 PENDING，重索引失败遗留 stale INDEXED（失败路径边界） |

## 4. 子任务 A：JKG-INT-02 ~ INT-05 逐项核验

探针：`probe_a.py`（s1 游标停摆 / s2 开关一致性 / s3 端到端 / s4 HTTP 面 / s5 缓存不对称），临时库均在外置目录，真实 MIGRATIONS v1..v6 SQL + 授权 JKG DDL + 真实 MemoryService 写入链 + TestClient。

1. **导入零 I/O / 零隐式建表 / 零反向 import：PASS**
   - 子进程导入 app.main+app.container：sys.modules 中 app.jkg/app.mce 均 []（main.py:211/221 工厂内导入；container 属性体懒导入）；空 JME_DATA_DIR 导入前后目录均空、无 jme.db。
   - JME Core（app/services、app/repositories、app/database）对 jkg/mce 零 import；唯一 core→derived 为 `forget_service.py:627` 的 jmr.store.DerivedStore（JMR-08 审计 P1-8 授权同事务逻辑失效，已审计边界）。
   - JKG DDL 仅 scripts/upgrade_to_jkg.py 与测试工厂执行；app/ 内 jkg.schema 引用全为只读。
2. **HTTP 面：PASS**
   - 路由清点：当前 25 个（INT-05 时点 23 + 37dba07 worker 2），与报告"23 接口"时点口径一致。
   - 鉴权：25/25 无 Token 均 401（auth_sweep non_401=[]）；main.py:213-217 路由器级 token_dependency。
   - 三态：disabled→/status 200 disabled、/nodes 503 jkg_disabled；schema_not_ready→/status 200 列缺失表、/nodes 503 jkg_schema_not_ready、/sync/tick 200 skipped；ready→200。/status、/sync/status、/worker/status 恒 200。
   - 分页：page_size=101→422；total 精确透传；valid_only 截断 total=null（query.py:279），前端 readNullableCount/mapPageMeta/formatTotal 全链路保持 null（jkgClient.ts:159-172/313-328，JkgWorkspace.tsx:94-103）。>1000 边大规模截断未实测（MAX_SCAN=1000 代码核验）。
   - 出口脱敏：凭据形 name 节点 → name/normalized_key 同步 [REDACTED]、metadata=null、sensitivity=CREDENTIAL（governance.py:73/140-149）；edge sources 仅 id/status/validity/invalidation，无 content（探针 source_keys 核验）。
   - 日志/错误不泄漏正文/Token：_error_record 仅 type+code；_log_payload 对生成标识符豁免有文档化论证；前端 scrubToken/describeError 不透出堆栈/token。
3. **INT-04/05 闭环：部分 PASS（缺陷见 A-1/A-2/A-3）**
   - UPDATE→CONTENT_UPDATED_STALE：marked_stale=1；sync_memory 仅清 MEMORY_* 前缀（service.py:483-488），STALE 不被状态同步复活；再入图经 reactivate_reasons=(CONTENT_STALE_REASON,)（ingestor.py:228）重证明。
   - DELETED/MERGED 误复活：遗忘后 re-tick reactivated=0；直接 ingest 已删记忆→SOURCE_NOT_ELIGIBLE；已删记忆 STALE 来源保持失效（s3 两条均 invalidated）。MERGED 活体路径未实测（静态同路径+既有测试覆盖）。
   - 单条失败隔离：逐条 try/except、错误仅 type+code、游标推进（设计意图；与 A-2②叠加时全局失败也推进游标，属缺陷）。
   - snapshot_at 收尾：initializer.py:611-656 reconcile→reset_cursor_for_init(snapshot_at)→tick 排空；设计正确，排空判据被 A-1 破坏（burst 时 100 轮耗尽 FAILED，_LIFECYCLE_PAGE=200/_LIFECYCLE_MAX_ROUNDS=100）。
4. **_state() 与 JME_JKG_ENABLED=1 不一致：仍存在（A-2，s2 两方向探针）。** 生产用 DB 行启用（JKG-PROD-ENABLE-01:73-80 未设 env）→ 方向①潜伏；方向②在运维使用文档化 kill switch 且 worker 开启时可达。
5. **端到端探针（s3）：PASS** 真实写入→建图（1 记忆→2 节点 1 边 1 来源）；re-tick/直接 re-ingest 幂等 0 新增；PII 记忆真实写入成功但 ingest skipped=SENSITIVE_DUAL_AUTH_REQUIRED 无图来源；凭据记忆写入即 CredentialBlockedError；注入记忆 skipped=PROMPT_INJECTION_SUSPECTED；真实两步遗忘→tick sources_invalidated=1/edges_invalidated=2/reason=MEMORY_DELETED。
6. **worker/lease（37dba07）：PASS（静态+探针）** 默认关闭；run_once 恒不抛、skip 正常（WORKER_DISABLED 探针）；dry_run 不取租约不写；lease CAS 获取/过期接管 stolen_from/heartbeat 拒过期/owner-only release/finally 无条件释放；status 恒 200 只读无建表。**worker 继承 A-1/A-2。**

红线：Schema v6 冻结 PASS（MIGRATIONS 仅 v1..v6，migrations.py:51-337；37dba07 零 DDL）；权威边界 PASS（ReadOnlyProjection.for_module("JKG")，写仅 jkg_* 与 jkg.sync.*/jkg.worker.* 键）；安全隐私 PASS；门禁真实性见 §8。

## 5. 子任务 B：JME-MEMORY-CONTEXT-01 A-1/A-2/B-1 复审

探针：`probe_b.py`（真实容器写入链 container.memory_service，含 search_text 与向量索引）+ 项目外 jest 配置驱动真实 MemoryRetrievalService 的 10 例独立探针。

- **A-1：CLOSED。** 根因修复在位（memory_context_service.py:419-420 正确解构 merged 元组）。探针：search_text 真实生成；POST /context 200 咖啡命中；身份问题 PROFILE 命中；search_text=NULL 历史行经 _scan_active_records 兜底命中（有界）；无关问题 200 空；无 Token 401；只读性快照差恰等于探针自插 legacy 行（audit/accessed 零变化）。e2e 测试已改真实写入链（前次 ORM 直插盲区已关）。
- **A-2：CLOSED（独立探针 10/10）。** 代码分支穷举：catch 仅 not_found→unavailable（memoryRetrievalService.ts:486-491）；空/闸门裁空→empty→null 不回退（:360-367/493-500）；500/超时/网络→rethrow→null；404 回退仍经 assembleMemoryContext 闸门（:599-624）。探针：200有项/200空/500/timeout/network/闸门清空 六分支 searchMemories 均未调用；404 回退发生且 sk-proj-/13812345678 被拦（droppedBySafety≥2）；404 全不安全→null；isUnsafeMemoryContent 形态全拦；外壳 header 先于 Memory 块。
- **B-1：主模式 CLOSED，残留 B-1a/B-1b。** lexical_match 五组（茶/狗/酒/车/猫）0.0→1.0；端到端向量可用模式 5/5 命中（deterministic 与真实 fastembed 各一次）；无关问题空。**新发现**：复合词误匹配（B-1a，B）与 FTS 降级模式狗/猫漏召回（B-1b，C）。
- **检查 4（只读+外壳顺序）：PASS。** personaPromptBuilder.ts:89 [SYSTEM_SAFETY_RULES, TOOL_AUTHORIZATION_RULES] 恒首→基础指令→人格→记忆（:107-130）；contextBuilder.ts:87-90 system 为 messages[0]；MEMORY_CONTEXT_HEADER 非指令规则先于每条记忆块（探针断言）。chatEngine.ts:279-284 未传 projectId → MCE 项目路径前端休眠（与 MCE-01 报告一致，后续工作）。
- **报告核对**：§16/§17 整改描述与代码一致（除 B-doc 计数/子串描述漂移）；§13 C-04 如实披露回退路径无过期/相关性二次过滤；§14 真机清单未执行（C-01 自认）。
- 探针方法学披露：首轮探针绕过向量索引致狗/猫假阴性，改真实容器链路后消失；embedding 关闭值为 "disabled" 非 "none"（"none" 落入 fastembed 默认并下载模型至探针目录，项目缓存未触碰）。

## 6. 子任务 C：JEA-01 自动记忆写入 & 自动治理

探针：C1 纯函数关系矩阵 / C2 闸门与保护 / C3 合并过期 / C4 孤儿向量铁证（含 hybrid 复活）/ C5 数值更正。

1. **敏感/凭据 fail-closed：PASS。** 凭据→DENIED credential_blocked（assert_writable 异常即拒，auto_memory.py:398-413；classify_candidate 二次拦截）；PII→PROTECTED sensitive_hold，候选 PENDING_AUTHORIZATION，含手机号记忆行=0；新事实→候选→ApprovalService.review 唯一权威写（:585-591），失败 FAILED 无记忆，成功需 source_candidate_id 回执（诚实口径）；更新走 supersede（入口闸门含 exact_tokens + ORM before_update）；合并产物取自既有已存储内容（max by length），不引入新文本。
2. **Qdrant 漏同步/MERGED 孤儿根因：仍在（C-1，A 级）。** 人工路径（container.lifecycle_service 接线）与遗忘路径（container.forget_service 接线）有效；**自动路径未接线**。C4 铁证见 §3。reconcile_vector_state 修复存在但仅手动路由（hybrid.py:73）。
3. **INTERNAL_SCOPE_REASONS 例外边界：PASS（设计内窄例外）。** 三注册理由（approved_protection.py:114-119）；supersede 为 auto_governance_update 唯一调用点（callgraph）；AUTO_UPDATE 审计 before/after 前镜像完整（C2 has_before_image=true），AUTH_NOT_VERIFIED 诚实标注；无 scope 直写已审批→403、未注册理由→拒绝、scope 内 immutable→拒绝（C2 三项探针）；ContextVar token 复位 finally 排空；require_write_authority 在 repo.update choke point 强制。残留注记：has_internal_scope() 无参任一 scope 即放行、非按记录绑定——当前块窄，扩展须保持。
4. **与 jmr/detectors 重复/冲突：非重复实现；度量口径冲突真实存在（并入 C-2）。** 共用 core.dedup；detectors salient-only+阈值参数化+MERGE>STATUS_CHANGE>CONFLICT；auto_governance 值核等价+显式标记。auto_governance 的 similarity 捷径重蹈 detectors 文档化警告（detectors.py:46-50）。
5. HTTP 端点 token-gated（extraction.py:42-96 经 main.py 路由器级鉴权；test_governance_endpoints_require_token 在案）。

## 7. 子任务 D：JMR 残余未闭环项

探针：d1（P1 表安装后非法参数）/ d2（真实 enable 端点）/ d3+d3b（env 生效矩阵）。

- **D-1 仍未修（B）**：?status=BOGUS→500、?rule=BOGUS→500（ValueError query.py:330-332 无处理器→errors.py:85-91 通用 500）；合法 PENDING→200；无 Token→401；缺 P1 表→409 p1_schema_missing（前置闸门正确）。
- **D-2 仍未修（B）**：真实 enable（acknowledge_risk+rules）→ /jmr/auto-execute enabled=true，/jmr/status automatic_execution_authorized=false（Literal[False] 结构锁死）。自动审计 OWNER_AUTHORIZED_AUTOMATION 双字段 vs 人工 API_TOKEN_SHARED/NOT_VERIFIED 口径冲突仍在。正面：enable fail-closed（审计失败回滚 enabled）、非人类 automation actor、完整 review bridge、MAX_BATCH=20。
- **D-3 仍未修且文档部分不准（B）**：容器路径 token/call/rate 三限任何 env 均 0（CostGovernor 裸 GovernanceConfig() + pick governor 优先）；仅 JME_JMR_COST_TASK_BUDGET_CNY 生效（9.9 探针）。§19.1/§19.2 已补（C-1/C-2 后）但两处不准确（JME_JMR_COST_TASK_TOKEN/CALL/RATE 死路未披露；JME_P1_TASK_BUDGET_CNY 回退不成立）；§19.2 指引部分不可达。
- **D-4 仍未修（B）**：JMR bridge/service 闸门均未传 exact_tokens（_exact_tokens 仅日志脱敏）；JME/JKG 已接线。无形状 live secret 可过 JMR 形状扫描（纵深防御缺口）。

## 8. 全量测试实跑证据（主代理独立重跑，不依赖子任务摘要/旧报告）

### 8.1 后端（代码态 37dba07，22:48–22:52 +0800）

命令（jme 目录）：
```
FASTEMBED_CACHE_PATH=<HOME>/Documents/JAI/JarvisAI/jme/data/models \
  .venv/bin/python scripts/run_tests.py -rs -p no:cacheprovider
```
环境：Python 3.13.18（jme/.venv），macOS；`-p no:cacheprovider` 仅防 .pytest_cache 写入，未使用任何 -k/-m/--ignore/--noconftest/--confcutdir/-o 过滤。

门禁与汇总（逐字摘录）：
```
[P0-03A AST] 扫描 279 个 .py；档1 命中 32（豁免后违规 0）；档2 已知风险 28
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=2332 filters=none collect_only=False ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=2332 executed=2332 passed=2332 failed=0 skipped=0 collect_only=False
2332 passed, 1 warning in 230.06s (0:03:50)
```
exit 0。**2332 passed / 0 failed / 0 skipped；P0-03A 67/67 真实执行（collect_only=False，filters=none）。** 1 warning 为 starlette httpx 弃用提示（环境性）。
运行后核验：git status 与基线差异完全由外部提交 37dba07 解释（§1）；`jme/data/models` 目录 ls -lR 前后 diff 为空（MODELS_UNCHANGED）。

### 8.2 前端（23:53 +0800，前端源码自 37dba07 未变）

```
npx tsc --noEmit        → exit 0，0 错误
npx jest --runInBand    → Test Suites: 1 skipped, 89 passed, 89 of 90 total
                          Tests:       4 skipped, 883 passed, 887 total
                          Time: 27.295 s，exit 0
```
**883 passed / 0 failed / 4 skipped**。4 个 skip 为既有平台/条件性跳过（MCE-01 时期即 4 skipped，非本次新增、非门禁失败）；后端 P0 门禁的 0-skip 要求不适用于前端 jest。1 个 skipped suite 同为既有。

### 8.3 口径声明

- 后端数字对 37dba07 内容态有效；当前工作区另有未提交 extraction-quality 增量（会改变收集数），**未在该增量上重跑全量**（属另一代理在途工作，需其完成后增量审计+重跑）。
- 测试通过数 ≠ 功能/安全验收：本次两个 A 级缺陷均在 2332 全绿下存在（盲区见 §9）。

## 9. 测试盲区清单（汇总）

| # | 盲区 | 后果 | 位置 |
|---|---|---|---|
| 1 | 无"截断批次后第二次 tick 前进"回归；截断测试只 tick 一次，重叠测试手工播种游标且行数远低于 limit | A-1 在全绿下漏网 | test_jkg_lifecycle.py:1037-1044/959-1010 |
| 2 | 生命周期夹具裸 SQL 直插记忆/审计行（仅遗忘走真实 HTTP 链） | 真实写入链产物（search_text/向量）不在多数生命周期用例中 | test_jkg_lifecycle.py:60-74/117-164 |
| 3 | env 开关集成场景零覆盖（全部测试无 JME_JKG_ENABLED 引用） | A-2 漏网 | grep 0 命中 |
| 4 | 自动治理向量对齐零断言（test_auto_memory 无 vector 引用；merge 测试只查 SQLite） | C-1 漏网 | test_auto_memory.py / test_auto_governance.py:272 |
| 5 | hybrid fusion 对 vector-only 命中无 status 复核断言 | C-1 复活路径漏网 | hybrid 测试 |
| 6 | 数值更正（属性词表外）无回归 | C-2 漏网 | auto_governance 测试 |
| 7 | 复合词误匹配（有框架词但语义无关）无回归；降级模式单字召回无回归 | B-1a/B-1b 漏网 | test_memory_context_e2e.py:175 |
| 8 | 非法 status/rule 无 4xx 回归；/jmr/status 与 /jmr/auto-execute 无跨端点一致性断言 | D-1/D-2 漏网 | jmr 测试 |
| 9 | 容器路径 cost env 生效矩阵无特征测试（§19.1 自称补了特征测试但覆盖不全）；JMR live exact-token 注入无回归 | D-3/D-4 漏网 | cost/jmr 测试 |
| 10 | INT-05 报告已知限制自认 A-1 却同时声称"无遗漏窗口" | 交付口径与代码不符 | JKG-INT-05-REPORT.md:53-54/167/184-185 |

## 10. 未覆盖项声明（诚实口径）

- **真机/iOS 验收未做**：JKG 面板、MCE 聊天注入、记忆来源面板均为静态审查+单测/探针；报告真机清单（MCE §14、JKG iOS）未执行。
- **生产库/生产服务未触碰**：jme/data/jme.db 未读未写；8777 未访问；生产 JKG 图状态、生产 Qdrant 孤儿规模、生产 cost ledger 均未验证（报告声明仅作待核对）。
- **外部在途增量未审计**：extraction-quality（quality.py/eval 夹具/extraction.py/initializer.py 改动）与 MCE docs 提交晚于证据采集，需增量审计。
- MERGED 活体合并、>1000 边截断、>60s 长事务迟到提交、LLM 反思引擎路径、enforcement=on 全预算 0 全矩阵：代码/既有测试核验，未全实测。
- 前端 4 skipped 未逐一展开归因（既有基线一致）。

## 11. Git 只读 / 零污染核验

- 审计代理 git 操作仅只读命令（rev-parse/status/log/diff/show）；**零 git 写操作**。
- 项目内写入仅本报告（deliverables/reports/JARVIS-QWEN4MAX-INDEPENDENT-AUDIT-2026-11-21.md）。
- 基线快照（22:33）：HEAD 3edbc7c + 9 项未提交；存于项目外 main/baseline-{status,head,diff,models}.txt。
- 外部提交 37dba07 内容与基线未提交增量逐字节一致（commit-vs-baseline.diff == baseline-diff.txt，IDENTICAL）；外部 docs 提交 a95f95c/49f1220 纯文档。
- 当前 git status 残留项（7 改 + 4 新）**全部为另一代理 extraction-quality 在途工作**（mtime 23:36–23:50，文件清单见 §1），与审计代理无关；审计代理探针全程在项目外。
- `jme/data/models` 前后 ls -lR diff 为空（MODELS_UNCHANGED）；后端测试 basetemp 在系统临时目录（jarvisai-pytest-*），pytest cache 已用 -p no:cacheprovider 禁用。
- 探针清理：A/B/C/D/main 全部探针脚本、临时 SQLite、:memory: Qdrant、jest 探针配置与 HF 下载缓存于审计结束后删除（清理记录见下）。

清理执行记录：
```
rm -rf /private/var/folders/yx/r3khd0412012jp0rqy1_17yr0000gn/T/opencode/audit-2026-11-21
```
（findings.md 证据已整合入本报告，探针关键代码与输出摘录见 §3-§7；临时目录删除后不再保留。）

## 12. 修复优先级与复审建议

1. **P0（阻断，生产启用前置）**：A-1 JKG 游标停摆；C-1 JEA 向量孤儿 + hybrid status 复核。两者修复前不得启用 JKG worker 自动同步与 JEA auto_merge/auto_expire。
2. **P1（应修）**：A-2 开关一致性（尤其 kill switch 方向游标推进）；C-2 数值更正；D-1 4xx；D-2 状态一致性+审计口径；D-3 cost 配置死路+文档更正；D-4 exact_tokens 接线；B-1a 复合词约束；B-doc 报告更正。
3. **P2（建议）**：A-3/A-4 文档与缓存语义；B-1b 降级召回；C-3 审批链增量索引；C-4/C-5 失败路径状态诚实；A-5 卫生。
4. **复审范围**：修复后重跑后端全量（含新增回归，0 failed/0 skipped，67/67 真实执行）+ 前端 tsc/jest；对 extraction-quality 在途增量单独增量审计；对 MCE-JKG 组合路径补集成复核；真机验收另列。

---
审计代理：Qwen4-Max（单代理）· 2026-11-21 · 证据基线 37dba07 · 报告完
