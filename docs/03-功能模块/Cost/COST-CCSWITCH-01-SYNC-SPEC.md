# COST-CCSWITCH-01 · CC Switch 用量统计 → JarvisAI 预算系统 对接规范

> 基线 2026-12-03，只读实测 `~/.cc-switch/cc-switch.db`（34.8 MB，WAL 活跃）。性质：**规范/未实施**，不含代码改动，结论均附 SQL 或源码行号。
> 一句话：CC Switch 是**外部客户端的旁路用量账**，JarvisAI 是**自身请求的预算账**；默认不合并，本文给出不污染门禁的对接路径。前置：[`COST-CENTER.md`](./COST-CENTER.md)、[`DATABASE-DESIGN.md`](../../02-技术规范/DATABASE-DESIGN.md)。

**目录**：[1 摘要](#1-结论摘要) · [2 事实基线](#2-数据源事实基线实测) · [3 字段映射](#3-字段映射) · [4 金额口径](#4-金额口径与精度损失) · [5 幂等](#5-幂等策略) · [6 只读访问](#6-只读访问方式) · [7 增量算法](#7-增量同步算法) · [8 隔离方案](#8-口径融合风险与隔离方案) · [9 未决问题](#9-未决问题清单) · [10 依据与冲突](#10-依据索引与事实冲突记录)

## 1. 结论摘要

| # | 结论 | 依据 |
|---|---|---|
| 1 | 两表**时间窗口不相交**，单源都不完整：rollup 2026-07-27→11-03（93 行/$60.298318），logs 2026-11-04→12-03（38,358 行/$134.539887） | §2.1 |
| 2 | 87/93 行 `cache_read_tokens > input_tokens`，直接映射 `cached_input_tokens` 会 100% 触发 `CHECK (cached_input_tokens <= input_tokens)` | `v001Init.ts:194` |
| 3 | 金额走 `CAST → ceil → ×fx → ceil` 两段取整（与 `costMath` 同构），全量偏差 +106,191 micro（¥0.106） | `costMath.ts:49,72`、§4.3 |
| 4 | 幂等键必须是 **rollup 六列主键哈希**；`(date, model)` 折叠在别名场景下会静默少计或重计 | §5.3 |
| 5 | 必须 `?mode=ro`；`immutable=1` 在活跃 WAL 下**少读 76 行、水位落后 1,200 秒** | §6.1 实测 |
| 6 | 直写 `bp_dev_once` 会让门禁瞬间 `exhausted`：外部用量 ¥434.15 ≈ **21.7×** 的 20 元预算 | §8.1 |
| 7 | 同步不能在 RN App 内跑：`~/.cc-switch` 不在沙箱，`SqlDb` 只暴露单一 `databasePath` | `sqlDb.ts:13-21` |

## 2. 数据源事实基线（实测）

复现：`sqlite3 "file:$HOME/.cc-switch/cc-switch.db?mode=ro" '<SQL>'`。

### 2.1 覆盖窗口 —— 不相交

| 表 | 行数 | 日期范围 | 金额 |
|---|---|---|---|
| `usage_daily_rollups` | 93（31 个日期，7,012 请求） | 2026-07-27 → **2026-11-03** | $60.298318 |
| `proxy_request_logs` | 38,358（持续增长） | **2026-11-04** → 2026-12-03 | $134.539887 |

`SELECT COUNT(*) FROM usage_daily_rollups WHERE date >= '2026-11-04'` → **0**；`SELECT MIN(created_at), MAX(created_at) FROM proxy_request_logs` → `1793753197, 1796302886`。
**`proxy_request_logs.created_at` 是 epoch 秒，不是毫秒**（按 `/1000` 解析会得到 1970-01-22）。JarvisAI 侧是毫秒（`sqliteBudgetLedger.ts:209` `Date.now()`），换算 `× 1000`。

### 2.2 客户端集合不一致 → rollup 是旧世代归档

rollups：`workbuddy` 89 行/6,932 请求、`codex` 3/78、`zcode` 1/2。logs：`opencode` 21,287、`workbuddy` 11,099、`dsh` 3,617、`zcode` 2,318、`agy` 37。rollup 有 `codex` 而无 `opencode`/`dsh`/`agy`，logs 反之 → **不能假设 rollup 是 logs 的聚合**。

### 2.3 字段健康度

| 检查 | rollups 实测 | 影响 |
|---|---|---|
| `pricing_model` 非空 | **0/93**（全空串） | 六列主键退化为五列，仍不可按 `(date, model)` 折叠 |
| `request_model = model`；按 `(date, model)` 分组 = **93 组 = 93 行** | 93/93；93 组 | 当前无差异且恰不重复，语义上可不同，**不可写进实现假设** |
| `success_count = request_count` | 93/93 | 不承载失败；失败只在 logs 的 `status_code`（8 行 500） |
| `avg_latency_ms = 0` | 89/93 | 延迟列基本无数据 → 必须 `NULLIF(...,0)` |
| `input_token_semantics` | 93/93 = **2**（logs 另有 21,287 行 = 0） | 决定 §3.3 拆分规则 |
| `total_cost_usd=0` 且 tokens>0 | **17 行/1,991 请求/10.14M input** | 未定价 ≠ 免费 |
| `cache_read > input` | **87/93**（cache Σ1,213,010,284 vs input Σ49,305,721） | 与 CHECK 冲突，§3.3 |
| `provider_id` 取值 | `_workbuddy_session`/`_codex_session`/`bigmodel-standard-api` | **合成哨兵**，非 `providers.id`，FK 必置 NULL |

logs 同病：11,817 行 `total_cost_usd='0'` 但 tokens>0；10 个模型（10,996 行）在 `model_pricing` 无单价——`hy4-free`/`*-free` 属真免费，`LongCat-2.5-Preview`/`space-bunny`/`qwen4-max-preview` 属真缺价。

## 3. 字段映射

目标列：`v001Init.ts:163-198` + `v003ProviderRuntime.ts:64-72`（快照列）。

### 3.1 `usage_daily_rollups` → `api_usage_logs`

| CC Switch 列 | 目标列 | 转换 |
|---|---|---|
| `date` TEXT | `created_at` | **合成**该日本地 00:00 毫秒（rollup 无时刻，日趋势只到日粒度） |
| `app_type` | `provider_name` | `ccswitch:<app_type>`（`NOT NULL`，`:172`） |
| `provider_id` | `provider_id` | **强制 NULL**（`REFERENCES providers(id)` `:171`）；原值进 `note` |
| `model` | `api_model_id`+`model_name` / `model_id` | 前两者原样双写（`api_model_id NOT NULL` `:175`）；`model_id` **强制 NULL**（`REFERENCES models(id)` `:173`） |
| `request_model`/`pricing_model`/`request_count`/`input_token_semantics` | `note` | 原样 JSON；前两者是主键之一必须参与 §5 哈希；**一行 rollup = 一行日志**，`request_count` 仅入 note，不得展开成 N 行（会与明细源交叉重复） |
| `success_count` | `request_status` | 相等 → `'success'`；不等需人工裁决（本期不出现） |
| `input_tokens`/`cache_read_tokens`/`cache_creation_tokens` | `input_tokens`/`cached_input_tokens` | 见 §3.3 |
| `output_tokens`；`total_cost_usd` TEXT | `output_tokens`；`original_amount_micro`+`cost_micro_cny` | 1:1；金额见 §4.2 |
| `avg_latency_ms` | `latency_ms` | `0 → NULL`（写 0 会被当真实 1ms） |
| — | `id` / 账务列 / 常量列 | `id='ccsw:r:'+sha1(六列)`（§5.3）；`period_id`/`ledger`/`entry_source`/`usage_source` 由 §8.2 定；`attempt_no`=1、`reserved_micro_cny`=0、`voided_at`=`NULL`（`:193` 仅 manual 行可作废） |

### 3.2 `proxy_request_logs` → `api_usage_logs`

| CC Switch 列 | 目标列 | 转换 |
|---|---|---|
| `request_id`（PK，`dsh:4cf52ddb-…`） | `id` | `'ccsw:l:' + request_id`，天然唯一 |
| `created_at`（**秒**） | `created_at` | `× 1000` |
| `app_type`/`data_source`；`provider_id` | `provider_name`；`provider_id` | `ccswitch:<app_type>`；`provider_id` 强制 NULL（`opencodezen`/`codingpass` 与 JarvisAI `providers` 不同源） |
| `model` | `api_model_id`+`model_name`（原样）、`model_id=NULL` | 同 §3.1 |
| `request_model`/`pricing_model`/`is_streaming`/`cost_multiplier`/`session_id` | `note` | 原样 JSON |
| `input/cache_read/cache_creation_tokens`；`output_tokens`/`latency_ms` | 同 §3.1 | 同一归一化；后两者 1:1 |
| `total_cost_usd`；`status_code` | `original_amount_micro`/`cost_micro_cny`；`request_status` | §4.2；`2xx → 'success'`、`5xx → 'failed'`（实测 8 行 500） |
| `input_cost_usd` 等分项 | — | 丢弃（`total_cost_usd` 为准；实测分项之和等于总额） |

### 3.3 token 归一化（解决 CHECK 冲突）

`input_token_semantics = 2` 表示 **cache 与 input 独立计量**（input 不含 cache 读），故 87/93 行 `cache_read > input`。

| 方案 | 规则 | 判定 |
|---|---|---|
| **A（推荐）** | `input_tokens ← input + cache_read + cache_creation`；`cached_input_tokens ← cache_read` | 满足 `:194` CHECK；token 总量守恒；金额不重算故 `billedInput` 失真不影响账 |
| B / C | B：`cached ← min(cache_read, input)`；C：拆多行 | B 满足 CHECK 但丢 1,163M cache token 可视量；C 违反「一行一次请求」(`:157-159`)，否决 |

**必须写明**：导入行 `cost_micro_cny` **不得**由 `costMath.computeCostMicroCny()` 反算——A 方案下 `billedInput = 0`（`costMath.ts:43`），输入费用会被算成 0。

## 4. 金额口径与精度损失

### 4.1 汇率来源

存储 `app_settings['fx.usd_cny']`，种子 `'7.2'`，`value_type='real'`（`v001Init.ts:328`）；来源标记 `fx.usd_cny_source='manual'`（`v003ProviderRuntime.ts:91`）；无 UI，改汇率需直接改库（`COST-CENTER.md` §5）；缺失时抛 `MissingFxRateError`，**不得当 0 放行**（`costMath.ts:19-24, 66-68`）。

### 4.2 转换链（与 `costMath` 同构）

```text
usd       = Number(total_cost_usd)       // TEXT → float64，实测最长 10 位小数
micro_usd = Math.ceil(usd * 1_000_000)   // 对齐 costMath.ts:49
micro_cny = Math.ceil(micro_usd * fx)    // 对齐 costMath.ts:72；fx 必须 >0 且有限
```

`original_currency='USD'`、`fx_usd_cny=fx`（`:192` 要求 USD 行带汇率）；`*_price_per_mtok_snapshot` 三列填 `NULL`（CC Switch 只给总额，不暴露单价）。

### 4.3 精度损失（实测）

| 取整方案 | rollups (micro) | logs (micro) | 相对「先求和再取整」 |
|---|---|---|---|
| **两段 ceil（推荐）** | 434,148,216 | 968,793,376 | rollup +327；logs **+106,191**（¥0.106，0.011%） |
| round 再 ceil | 434,147,910 | 968,697,326 | rollup +21；logs +10,141 |
| 末位单次 ceil | 434,147,889 | 968,687,185 | 基准 |

选两段 ceil：复用 `costMath` 规则，偏差 ≤2 micro/行且方向可解释。**不得**为「好看」改成 round——会让导入账与 App 自身账取整方向相反，无法对账。
其它损失：① `total_cost_usd` 由 CC Switch 自身定价表算出，与 `model_prices` 必然不同 → 只能采信不可重算；② rollup 无时刻，跨天边界无法还原（≤1 天误差）；③ `date` 时区由源主机决定，未确认前按 `Asia/Shanghai`（Q5）；④ 缺价/免费模型 `'0'` 与真实零花费不可区分。

## 5. 幂等策略

### 5.1 关键事实

| 事实 | 依据 |
|---|---|
| `api_usage_logs` **只有 `id` 主键**，无业务唯一键（仅 `ix_usage_period`/`ix_usage_created`/`ix_usage_model`） | `v001Init.ts:164, 196-198` |
| `usage_daily_rollups` 主键 = `(date, app_type, provider_id, model, request_model, pricing_model)`；`session_usage_dedup` 主键 `(data_source, request_id)`，且 `semantic_id` 与 `request_id` **24,005/24,005 完全相同**、`has_entry_id` 全 1 | `.schema`/实测 |
| dedup 覆盖 4 源：`workbuddy_session` 18,031 / `dsh_session` 3,617 / `zcode_session` 2,320 / `agy_session` 37；**缺 `opencode_session`**（21,287 行无偿键） | 实测 |
| `workbuddy_session` 18,031 − logs 11,099 = **6,932 = rollup 期 workbuddy 请求数** → 明细被裁剪、dedup 留孤儿行 | 实测 |

### 5.2 dedup 不能用作 rollup 的幂等键
dedup 粒度是**单请求**（`request_id`），rollup 粒度是**六维日聚合**，集合不可映射（rollup 期明细已被裁剪）。故：rollup 行用六列主键构造 id，logs 行用 `request_id` 构造 id，前缀 `ccsw:r:` / `ccsw:l:` 互不覆盖。

### 5.3 确定性 id（核心要求）

```text
rollupId = 'ccsw:r:' + sha1hex(date ‖0x1f‖ app_type ‖0x1f‖ provider_id ‖0x1f‖
                              model ‖0x1f‖ request_model ‖0x1f‖ pricing_model)[0..32]
logId    = 'ccsw:l:' + request_id
```

**为什么必须六列**：主键中 `request_model`/`pricing_model` 允许与 `model` 不同。只按 `(date, model)` 生成 id，一旦同模型同日出现两个 `request_model`（实测 logs 中 `deepseek-v4.1-flash` 与 `deepseek-v4.1-flash-1017` 即别名关系），两行碰撞 → 后者被 `INSERT OR IGNORE` 静默吞掉（**少计**）；改用 `UPDATE` 覆盖则**重计**。两种错法都要在设计上排除。当前按六列/按 `(date, model)` 都恰唯一是巧合（`pricing_model` 全空串所致），不能当约束。`INSERT OR IGNORE` 依赖 `id` 主键冲突即天然幂等，无需新表。

### 5.4 双源交叉保护

`SELECT COUNT(*) FROM usage_daily_rollups WHERE date BETWEEN ?logMinDate AND ?logMaxDate;` ≠ 0 → 中止并上报。当前为 0；若将来 rollup 补算 11-04 起日期，同一请求同时出现在两源，「都导一遍」等于 2× 重计。

## 6. 只读访问方式

### 6.1 必须 `mode=ro`，禁止 `immutable=1`（实测对照）

| 打开方式 | `proxy_request_logs` 行数 | `MAX(created_at)` |
|---|---|---|
| `file:cc-switch.db?mode=ro` | 38,213 | 1796302886 |
| `file:cc-switch.db?immutable=1` | **38,137** | 1796301686（落后 **1,200 s**） |

`immutable=1` 声明「文件不会变化」，SQLite 因此**跳过 `-wal` 只读主库文件**。而 `journal_mode=wal`，`-wal` 4,466,112 字节、mtime 21:01 晚于主库 20:41——已提交未检查点的事务全在 WAL 里，`immutable=1` 会静默丢数据。**这是数据正确性问题，不是性能选项。**

### 6.2 其它要求

| 项 | 要求 | 原因 |
|---|---|---|
| URI | `file:<abs>?mode=ro`，**不加** `immutable`/`nolock` | 以只读身份参与 WAL 读标记，不写主库 |
| 重试 | `busy_timeout` 3000–5000 ms，`SQLITE_BUSY` 指数退避 3 次 | CC Switch 本体持续写入，与读标记竞争 |
| 事务时长 / 检查点 | 单查询 < 2 s，**不得**跨天长游标；**绝不**执行 `PRAGMA wal_checkpoint`/`VACUUM` | 长读标记阻塞检查点 → `-wal` 无界增长（已 4.4 MB 并在涨）；检查点/`VACUUM` 都是写操作 |
| `-shm` / 备份 | 需可读，打不开则复制三件套；快照**必须** `db`+`-wal`+`-shm` | 只读 WAL 需 shm 索引；只复制 `.db` = 踩 `immutable=1` 的坑 |

### 6.3 架构边界：同步不在 App 内跑
`~/.cc-switch/` 是桌面应用目录，不在 Expo/RN 沙箱；`sqlDb.ts:13-21` 的 `SqlDb` 只暴露单一 `databasePath`，无跨库 attach。仓库已有桌面载体 `pc-bridge/`（Python：`__main__.py`/`server.py`）。分工：**桌面侧抽取+转换 → 产出 `api_usage_logs` 行 → App 侧 `INSERT OR IGNORE` 消费**，两端不跨库 JOIN。

## 7. 增量同步算法

### 7.1 水位线

| 源 | 水位线 | 存储 |
|---|---|---|
| rollup | `MAX(date)`（`YYYY-MM-DD` 字典序即时间序） | `app_settings['cost.ccswitch.sync.v1']`（复用 KV 表，模式同 `budgetSettings.ts:17`，不新增表） |
| logs | `MAX(created_at)`（**秒**） | 同上 |

状态：`{"rollupMaxDate":"2026-11-03","logMaxCreatedAtSec":1796302886,"schemaV":1,"lastRunAt":…}`

### 7.2 伪代码

```text
sync_ccswitch(dryRun):
  fx=readFxRate(); st=loadState('cost.ccswitch.sync.v1'); nowSec=floor(now()/1000)
  # fx 取自 app_settings['fx.usd_cny']，缺失/<=0 → MissingFxRateError；st 无则全量

  # 阶段0 双源重叠闸门（硬前置）
  IF overlap(rollupRange∪st.rollupMaxDate, logRange∪st.logMaxCreatedAtSec):
      THROW OverlappingSourceError(交集日期)    # 实测当前交集为空，放行

  # 阶段1 rollup 归档（幂等，可全量重放）
  rows = SELECT * FROM usage_daily_rollups WHERE date > st.rollupMaxDate
         ORDER BY date, app_type, provider_id, model, request_model, pricing_model
  FOR r IN rows:
      r.id = 'ccsw:r:' + sha1(六列)[0..32]        # §5.3
      row  = mapRollup(r, fx)                     # §3.1 字段 + §3.3 归一化 + §4.2 两段 ceil
      INSERT OR IGNORE INTO api_usage_logs row    # entry_source='app', usage_source='provider'
      IF changes()=0 THEN skipped++ ELSE inserted++
  IF rows NOT EMPTY: st.rollupMaxDate = MAX(rows.date)

  # 阶段2 明细增量（回看窗口 + 迟到行容错）
  fromSec = st.logMaxCreatedAtSec IS NULL ? -inf : st.logMaxCreatedAtSec - 2*86400
  logs = SELECT * FROM proxy_request_logs
         WHERE created_at > fromSec AND created_at <= nowSec - 120   # 留 2min 结算窗口
         ORDER BY created_at ASC
  FOR l IN logs:
      row = mapLog(l, fx)                         # §3.2；created_at = l.created_at*1000
      row.request_status = 2xx ? 'success' : 'failed'   # entry_source='app' 允许 failed（:191）
      INSERT OR IGNORE INTO api_usage_logs row    # id='ccsw:l:'+l.request_id
  IF logs NOT EMPTY: st.logMaxCreatedAtSec = MAX(logs.created_at)

  # 阶段3 仅在全部提交成功后推进水位
  IF NOT dryRun: saveState(st)
  RETURN {inserted,skipped,rollupMaxDate,logMaxCreatedAtSec}
```

要点：① 水位线只在事务成功后推进，`INSERT OR IGNORE` 让失败重跑免费；② 水位线取**源端时钟**不取本地 `Date.now()`（源库来自另一台机器）；③ 回看窗口必须与确定性 `id` 配套，否则等于重复计数；④ 秒→毫秒只在写入时换算一次，比较时不混用。

## 8. 口径融合风险与隔离方案

### 8.1 污染路径（已定位到行）

```text
CC Switch 数据 ──写入──▶ api_usage_logs.period_id='bp_dev_once'
  sqliteBudgetLedger.ts:118-126  SELECT SUM(cost_micro_cny) FROM api_usage_logs
                                 WHERE period_id=? AND voided_at IS NULL   ← 无 source 过滤
  budgetGuard.ts:228-236  hardStopEnabled && (level=='exhausted' || consumed+required>total)
                            → throw BudgetExhaustedError
```

**量级**：rollup ¥434.15（434,148,216 micro）= 20 元预算（`budgetSettings.ts:16` 的 `20_000_000`）的 **21.7 倍**；logs ¥968.79 = **48.4 倍**；合计 ¥1,402.94 = **70 倍**；单行最大 ¥43.81（`LongCat-2.5-Preview` 2026-10-24）。**一次性写入即 `exhausted` + 硬停，App 无法再发真实请求。**
第二条路径：`costCenterRepository.ts:32-33` 的 `APP_USAGE_WHERE = entry_source='app' AND voided_at IS NULL AND ledger='dev'` —— 只要 `ledger='dev'`，外部用量会**同时**污染成本页的已用/日趋势/异常记录。隔离必须同时挡住门禁与成本页两处。

### 8.2 隔离方案对比

| 方案 | 做法 | 门禁 | 成本页 | 迁移成本 | 判定 |
|---|---|---|---|---|---|
| **A·独立周期** | 新建 `budget_periods` 行 `(ledger='runtime', period_key='YYYY-MM')`，导入行挂该 `period_id` | ✅ 门禁按 `bp_dev_once` 过滤，天然隔离 | ❌ 只读 `ledger='dev'` 看不到 | 0（纯数据） | **本期推荐**：先保证不被打爆 |
| C·加 `source` 维度 | v008 重建 `api_usage_logs` 加 `source TEXT NOT NULL DEFAULT 'app'`，读路径加过滤 | ✅ 改 1 处 | ✅ 改 1 处 | 高（SQLite 改 CHECK 须整表重建，手法同 `v003ProviderRuntime.ts:19-60`） | 中期正解 |
| D·独立表 | 新表 `external_usage_rollups` 不进账本，成本页 UNION 展示「外部用量」分区 | ✅ | ➕ 新查询 | 中（v008 建表 + 1 处展示） | 若要「分账」走这条 |

**约束提醒**：方案 A 受 `v001Init.ts:150-158` 限制——`budget_periods` 有 `CHECK (total_micro_cny > 0)` 与 `UNIQUE(ledger, period_key)`。为一本无上限的「外部用量账」硬填非 0 预算语义上是谎话，**填什么由产品决定**（Q6）。

### 8.3 明确不做
① 不改 `bp_dev_once.total_micro_cny`（不靠调大预算容纳外部用量）；② 不改 `costMath` 的 ceil 规则；③ 不把 `cost_micro_cny` 写 0 再记 note——违反 `COST-CENTER.md` §1-3「不伪装 0 成本」；④ 不在 `costCenterRepository` 加 `entry_source` 白名单当隔离——该列只有 `app|manual` 两值（`:168`），挡不住外部行。

## 9. 未决问题清单

| # | 问题 | 候选 | 影响 |
|---|---|---|---|
| Q1 | 外部客户端花费**是否计入** App 的 20 元预算？ | 不计（推荐）/ 计入 / 只计指定客户端 | 决定 §8.2 选 A 还是 C |
| Q2 | 若计入，汇率以谁为准：`app_settings fx.usd_cny`(7.2) 还是 CC Switch 内部定价？ | 统一用 JarvisAI 汇率（可追溯 + 缺失保护） | §4 |
| Q3 | 历史（仅 rollup，日粒度）与近期（秒级明细）是否同页展示？ | 分区间标注粒度 | 成本页信息架构 |
| Q4 | 免费模型（logs 11,817 行 `$0`）与缺价模型是否需在 UI 区分标注？ | 区分：`note.priced=false` | 「空白被误读为 0 花费」（`COST-CENTER.md` §6） |
| Q5 | `usage_daily_rollups.date` 的时区口径（源库来自 Windows 主机） | 需运维确认，默认 `Asia/Shanghai` | 跨天边界与日趋势 |
| Q6 | 方案 A 的 `budget_periods.total_micro_cny` 填什么（CHECK 强制 >0） | 填导入总额 / 改走独立表绕开 | **阻塞** §8.2-A |
| Q7 | 源端明细会被裁剪（6,932 条 dedup 孤儿行可证），是否归档原始明细？ | 归档 NDJSON / 只保 rollup | 长期对账能力 |
| Q8 | 同步触发：手动 / 启动时 / 定时？ | 手动 + 启动一次 | 与「先定义唯一口径」顺序耦合 |
| Q9 | 是否允许把三件套复制进 App 沙箱（iOS 读不到 `~/.cc-switch`）？ | 桌面侧转换，不复制 34.8 MB 库 | §6.3 架构 |

## 10. 依据索引与事实冲突记录

### 10.1 代码依据

| 主题 | 位置 |
|---|---|
| `api_usage_logs` DDL + 4 条 CHECK；`budget_periods` CHECK；汇率种子 `fx.usd_cny=7.2` | `migrations/v001Init.ts:163-198`、`:139-158`、`:328` |
| 快照列（v3.2）；`fx.usd_cny_source='manual'` | `migrations/v003ProviderRuntime.ts:64-72`、`:91` |
| ceil 取整两处；`MissingFxRateError` | `budget/costMath.ts:49,72`、`:19-24,66-68` |
| `getUsedMicroCny`（无 source 过滤）；`insertUsageLog` 无 source 列 | `budget/sqliteBudgetLedger.ts:118-126`、`:194-237` |
| 硬停触发；预算常量 20 CNY；成本页 `APP_USAGE_WHERE` | `budget/budgetGuard.ts:228-236`；`budget/budgetSettings.ts:16`；`cost/costCenterRepository.ts:20-33` |
| `SqlDb` 单库边界 | `database/sqlDb.ts:13-21` |
| 最新迁移 v007 → 新增需 v008 | `migrations/v007ConversationProject.ts` |

### 10.2 与 Lead 侦察事实的差异（均已实测复核）

| # | Lead 口径 | 实测 | 说明 |
|---|---|---|---|
| D1 | `proxy_request_logs` 38,137 行 | `mode=ro` 38,213 → 已增至 38,358 | **38,137 恰是 `immutable=1` 读数**，少 76 行——本身就是 §6.1 的反面教材 |
| D2 | rollup 是「同步首选数据源」 | 与 logs **窗口不相交**（≤11-03 vs ≥11-04），客户端集合也不同 | 单源丢一半以上数据，必须双源 |
| D3 | app_type 分布 workbuddy 89 / codex 3 / zcode 1 | 仅对 rollups 成立；logs 为 opencode 21,287 / workbuddy 11,099 / dsh 3,617 / zcode 2,318 / agy 37 | 两表是不同世代的事实 |
| D4 | 「只按 `(date, model)` 覆盖会重复计数」 | 方向正确；补充 `pricing_model` **93/93 空串**，按 `(date, model)` 当前恰 93 组 = 93 行 | 风险是**潜在**非当前已发生，实现不能依赖该巧合 |
| D5 | dedup 主键 `(data_source, request_id)` | 正确；补充 `semantic_id ≡ request_id`（24,005/24,005）、`has_entry_id` 全 1、**不含 `opencode_session`** | dedup 无法为 rollup 提供幂等（§5.2） |
| D6 | 存在 `success_count` | 93/93 等于 `request_count` | 不承载失败信息，失败只在 logs 的 `status_code` |
| D7 | 未提 `avg_latency_ms` 可用性 | 89/93 行为 0 | 映射必须 `NULLIF(...,0)` |
| D8 | 未提 `cache_read` 与 `input` 的量级关系 | 87/93 行 `cache_read > input` | 直接映射违反 `:194`，会 100% 插入失败 |
| D9 | 累计 $60.2983 | 精确 `60.298318`；`total_cost_usd` 最长 **10 位小数** | 精度足以整数化，无实质损失 |
| D10 | （未提及） | `session_log_sync` 存 `<HOME>\.codex\…` 等 Windows 路径 | 该库来自 Windows 主机，时区/路径语义需确认（Q5） |

> **仓库文档过期点**：`docs/02-技术规范/DATABASE-DESIGN.md:308` 标注 `api_usage_logs` 为「写入；**成本页不读**」，而 `costCenterRepository.ts:20-33` 明确从该表读取（COST-UI-01）。以源码为准：该表已是成本页读取来源。本文不改动 DATABASE-DESIGN，仅记录。

---

*规范状态：DRAFT / 未实施。落地前需回答 Q1、Q2、Q6。*
