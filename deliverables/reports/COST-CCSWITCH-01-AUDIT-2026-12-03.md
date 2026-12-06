# COST-CCSWITCH-01 独立只读复核报告

| 项目 | 值 |
| --- | --- |
| 任务 | COST-CCSWITCH-01（JarvisAI 预算系统同步 CC Switch 用量统计） |
| 复核角色 | 独立只读复核 Agent（不参与实现，不采信车道汇报） |
| 复核日期 | 2026-12-03 |
| 仓库 / worktree | `JarvisAI` → `.agents/worktrees/dsh-875ad6c5-083f` |
| 回退点 | tag `pre-cost-ccswitch-01` = `8bf32f0af9c763d5bb58771f6bbe58f14d7e598f` |
| 被复核 HEAD | `ceeef2e4ebd70d71fbf690ce3658b71e0764374b`（`1337d37` + `ceeef2e`） |
| 复核范围 | `git diff pre-cost-ccswitch-01..HEAD`（27 文件，+6706 / −179） |
| 探针目录 | `/tmp/cost_ccswitch_probe/`（项目外，只读） |
| 模型路由 | 任务书指定 `cc-switch-open-code-go/claude-haiku-5-5`（medium）；宿主未暴露模型选择参数，按宿主实际路由执行，复核范围与铁律不变 |

---

## 1. 复核结论

**PASS-with-notes** — 只读约束、`settings_config` 零查询零外泄、去重口径、HTTP 契约、硬停边界、零 DDL、零触碰 `jme/` 与 migrations 全部独立验证通过；三套门禁复跑数字与实现者自报一致；真实库四舍五入到 6 位的四类金额/计数 24/24 对拍 `match=true`。**无阻断问题**，另有 6 条非阻断风险/建议记录在第 6 节（其中 N1 为口径上值得后续留意、当前未生效的潜在漏算路径）。

---

## 2. 门禁独立复跑结果（我自己重跑，非引用汇报）

执行顺序：严格串行，同一终端会话，`2026-12-03T13:32:34Z` 起。完整日志：`/tmp/cost_ccswitch_probe_gates.log`。

| # | 命令 | 我的精确结果 | 退出码 | 与自报一致性 |
| --- | --- | --- | --- | --- |
| 1 | `npx tsc --noEmit` | **0 行诊断输出**（无 error / 无 warning） | `TSC_EXIT=0` | 一致 |
| 2 | `npx jest --runInBand` | **Test Suites: 1 skipped, 113 passed, 113 of 114 total**；**Tests: 4 skipped, 1187 passed, 1191 total**；Snapshots: 0；Time: 31.306 s | `JEST_EXIT=0` | 一致 |
| 3 | `cd pc-bridge && python3 -m unittest discover -s tests -t .` | **Ran 70 tests in 22.133s — OK** | `PY_EXIT=0` | 一致 |

补充：`python3 -V` = 3.9.6，`node -v` = v26.13.1；`cc_switch_usage.py` 全部注解走 `from __future__ import annotations`，3.9 下可运行（实测已跑通）。

---

## 3. 逐条铁律核对表

### 3.1 `pc-bridge/cc_switch_usage.py`

| 核对项 | 结论 | 证据 |
| --- | --- | --- |
| 真的 `mode=ro` | ✅ | `cc_switch_usage.py:244-248` `_db_uri()` 生成 `file:<pct-encoded>?mode=ro`；`250-252` `sqlite3.connect(_db_uri(path), uri=True, timeout=2.0)` |
| 短连接 + `finally` 关闭 | ✅ | `250-257` `@contextmanager readonly_connection`，`try/finally: connection.close()`；两处调用点均用 `with`（`459`、`594`） |
| 无任何写操作 / DDL | ✅ | 全文件 SQL 动词扫描（`insert|update|delete|create|alter|drop|attach|pragma|vacuum|replace`）只命中 `str.replace(day=1)`（`398`、`467`）；唯一 DDL 相关动作是 `294-298` 的只读 `SELECT name FROM sqlite_master` |
| 连接真不可写（运行期证明） | ✅ | 对模块自己的 `readonly_connection` 下 `CREATE TABLE` / `INSERT` / `UPDATE` 全部 `sqlite3.OperationalError: attempt to write a readonly database` |
| Decimal 解析 + 空串/脏值回退 0 | ✅ | `121-142` `to_decimal()` 覆盖 None/Decimal/bool/int/float/NaN/±inf/空串/非数值文本；`145-156` `money()` 用 `Decimal("0.000001")` + `ROUND_HALF_UP` |
| 输出 6 位小数 | ✅ | `52` `MONEY_QUANT`；探针断言 `money(Decimal("0.0000005"))==0.000001`、`1.23456749→1.234567`；HTTP 响应金额小数位 ≤ 6 |
| cuttoff 去重（同日不双算） | ✅ | `301-303` `cutoff = MAX(date)`；`394-411` `_collect()`：`date <= cutoff` 只读 rollups、`date > cutoff` 只读 logs；探针在**同一天**同时铺 rollups(1.000001) 与 logs(99.0×2)，结果只计 1.000001（`daily_trend[T-5]=1.000001`） |
| `cutoff=None`（无 rollups）路径 | ✅ | 探针删除全部 rollups 后实跑：`range=224.25`、`today=5.0`、`trend=6 点`，与设计值一致（此时 trap 日的 198.0 才应被计入） |
| SQL 中无 `settings_config` | ✅ | 全仓 grep：`settings_config` 仅出现在 `pc-bridge/tests/test_cc_switch_usage.py:38,60`（测试夹具建表/哨兵） |
| `providers` 只取 `id, app_type, name` | ✅ | `311` `SELECT id, app_type, name FROM providers`；`providers` 表缺失时 `312-313` 静默降级 |
| 异常 → 200 + `available:false`，不 500 | ✅ | `443-464`（`db_not_found` / `db_unavailable`）、`578-610` 同构；`_ensure_schema` 缺表抛 `UsageUnavailable` 被捕获；HTTP 层实测 200（见 4.2） |
| 本地自然日/自然月口径 | ✅ | `today=datetime.now().date()`（`208-209`）、`month_start=today.replace(day=1)`（`398`、`467`）、logs 用 `_day_start_epoch` 本地零点边界（`219-220`、`379-381`） |
| `daily_trend` 升序 | ✅ | `541-548` `for day in sorted(trend)`；探针 + 真实库均验证升序 |
| 不读/不写 `~/.jarvis-bridge` | ✅ | 探针全部显式传 `db_path`，`resolve_db_path` 在 `106-109` 提前返回，`read_config_option` 从未被调用；`JARVIS_BRIDGE_HOME` 指向 `/tmp/cost_ccswitch_probe/fake_bridge_home` |
| 无 print / logging 泄漏面 | ✅ | `grep print(\|logging\|logger` 于该文件 = 0 命中 |

### 3.2 `pc-bridge/server.py`

| 核对项 | 结论 | 证据 |
| --- | --- | --- |
| 两条路由在鉴权之后 | ✅ | `_route()` 中 `181: self._authorize()` 先于 `200-208` 的 `usage/cc-switch/*` 分支；实测无 token/错 token → 401，且 `POST` 无 token 返回 **401**（证明鉴权先于方法校验） |
| 非 GET → 405 | ✅ | `202-203` `if method != "GET": raise BridgeError(405,...)`；实测 `POST summary`/`POST logs` 均 405 + `method_not_allowed` |
| `days` 钳制 1..90 / 默认 30 | ✅ | `125-133` `_int_param` + `clamp_days`；实测 `0→1`、`1000→90`、`-5→1`、`abc→30`、空值→30、缺省→30、`45→45` |
| `limit` 钳制 1..100 / 默认 50 | ✅ | `185-186` `clamp_limit`；实测 `0→1` 条、`1000→100` 上限、`abc→50` |
| `app_type` 白名单 | ✅ | `51` `APP_TYPE_RE=^[a-zA-Z0-9_-]{1,32}$`；`135-144` 失败即 `BridgeError(400,"invalid_request")`；实测 `bad value!` 与 `../../etc` 均 400 |
| 既有接口未被改动 | ✅ | diff 仅新增 `cc_switch_db_path` 参数（默认 `None`）、两个 `BridgeApp` 方法与两个 helper；`server.py` 其余分支逐字未变（`git diff` 为纯新增块） |
| 未知路径仍 404 | ✅ | `usage/cc-switch/other`、`usage/cc-switch/summary/extra` 实测 404 |
| 绝不 500 | ✅ | `?days=%%%`、`?limit=1e9`、`?days=99999999999999999999` 实测全 200 |

### 3.3 `src/services/cost/ccSwitchSyncService.ts` / `src/stores/ccSwitchCostStore.ts`

| 核对项 | 结论 | 证据 |
| --- | --- | --- |
| 不 import `budgetGuard` | ✅ | `1-23` 导入清单只有 `SqlDb` 类型、`bridgeClient`、`types/*`；全文件 grep `budgetGuard` 只在注释（`29`、`types/ccSwitchUsage.ts:20`）出现 |
| 不改写 `governance.hardStop` | ✅ | `ccSwitchSyncService.ts` / `ccSwitchCostStore.ts` 全文件无 `governance` / `hardStop` 标识符；`src/services/budget/budgetGuard.ts` 不在 diff 内，且不 import 任何 cost/ccswitch 模块 |
| 同步失败无手机端准入副作用 | ✅ | `649-697` `syncCcSwitchUsage` 所有失败折叠为 `CcSwitchSyncResult`（不 throw）；`loadUnifiedLedger`（`738-781`）任一侧失败只降级该侧；`ccSwitchCostStore.ts:108-159` 失败仅 `set({status,message})`。反向依赖仅 `budget.tsx` / `ledger.tsx`，两者都是展示层（见 3.4） |
| `app_settings` 键 = `cost.cc_switch_sync` | ✅ | `37` `CC_SWITCH_SYNC_KEY = 'cost.cc_switch_sync'`；读写走 `187-191` / `209-217` |
| 零 DDL | ✅ | 全 diff 无 `CREATE/ALTER/DROP TABLE|INDEX`、无 `PRAGMA`（grep 于 `src/services/cost|stores|components/cost|app/ledger.tsx|app/(tabs)/budget.tsx|types|bridgeClient` = 0 命中）；`ON CONFLICT(setting_key)` 与既有 `app_settings(setting_key TEXT PRIMARY KEY)` 匹配（`migrations/v001Init.ts:20-25`），`value_type` CHECK 含 `'json'` |
| 三态合并口径 | ✅ | `340-410`：mobile 今日/本月取 snapshot；mobile range 取 `dailyTrend` 求和（`DAILY_TREND_DAYS=30`，`costCenterRepository.ts:30`）与 pc 30 天窗口对齐；`all = mobile + pc` 逐字段可加；`dailyTrend` 为日期并集不截断 |
| 汇率兜底与 6 位精度 | ✅ | `87-89` 非法汇率回落 7.2；`75-80` `roundCny()` 6 位；`validateCcSwitchSyncSettings` 硬区间 `(0,100]`、常用区间 1–20 仅提示 |
| 网络失败固定中文文案 | ✅ | `55-67` 固定文案表，`588-592` 只映射 `PcBridgeError.code`，不拼接地址/令牌/服务端原文（`bridgeClient` 侧 401 亦不携带 token，见 `tests/unit/ccSwitchBridgeClient.test.ts:249`） |

### 3.4 `app/(tabs)/budget.tsx` / `app/ledger.tsx`

| 核对项 | 结论 | 证据 |
| --- | --- | --- |
| 硬停展示仍只依赖手机端 snapshot | ✅ | `PolicyCard`（`632-717`）的颜色/文案全部取 `snapshot.governance.hardStop`、`hardStopEnabled`、`level`、`thresholds`；电脑端只追加一行说明（`707-711`） |
| 电脑端数据只进展示/预警行 | ✅ | `707-711` 仅在 `includePcInAlerts && ccSwitchAvailable && pc.monthCny>0` 时显示「含电脑端折算 …（仅用于预警展示，不参与硬停判定）」；`719-750` `PcSummarySection` 独立分组；50/80/90% 行（`680-682`）只读 `level` |
| 手机端账本不被电脑端状态阻塞 | ✅ | `244-310`：loading/error 只取 `useCostStore`；`289` 渲染条件为 `status==='ready' && snapshot!==null`，与 `ccStatus` 无关；`208-226` 的副作用失败只改 cc store |
| 「手机端」scope 不发电脑端请求 | ✅ | `212-226` `if (cancelled \|\| scope === 'mobile') return;`（测试 `does not fire computer-side requests while the mobile scope is selected`） |
| 30 天趋势 7 点截断已解开 | ✅ | 全 diff 无 `slice(0,7)`/`slice(-7)`；`OverviewTrend.tsx:44-52` 默认 `mode=30`，`trendSeries.ts:14-37` 按窗口补 0、长度严格等于 days；测试 `switches the trend between 30 days and 7 days without truncating the series` |
| `/ledger` 已从 P4 占位改为真实账本 | ✅ | 全仓 `grep "P4" app/ src/` = 0 命中；`ledger.tsx` 全文为真实实现（`loadUnifiedLedger` + `LedgerEntryRow` + 全部/手机端/电脑端筛选 + 空态而非 0 元占位），并有 4 组渲染/降级测试 |
| 汇率/预警开关可写回 | ✅ | `CostSettingsSection.tsx:65` `saveSettings({includeInAlerts})`；非法汇率中文提示且不落库（测试 `rejects an invalid exchange rate with a Chinese hint and never persists it`） |

---

## 4. `/tmp/cost_ccswitch_probe/` 探针记录

> 所有探针均在项目外运行，仅通过公开 API（`build_summary` / `build_logs` / `BridgeApp` + 真实 HTTP）调用，未 import 测试夹具、未复用实现内部逻辑作为对账基准。

### 4.1 合成库（哨兵 + chmod 444 + 零写入）

- 夹具：按我 `PRAGMA table_info` 实测到的真实表结构手写 `providers`（18 列）/ `proxy_request_logs` / `usage_daily_rollups`；`providers.settings_config` 写入哨兵 `sk-DO-NOT-LEAK-123`（第二条 provider 写 `sk-DO-NOT-LEAK-123-2`）。
- 数据设计（T=今天，cutoff=T-5）：rollups 覆盖 T-10..T-5（1.000001/天 + T-7 一条 codex 0.5 + T-8/T-9 脏值 `""`/`"abc"`）；logs 覆盖 T-4..T（2×2.5/天 + T-3/T-2 脏值 + T-1 codex 1.25）；**陷阱**：在 rollups 已覆盖的 T-5 再插 2 条 99.0 的日志。
- 结果：**31/31 断言通过**（`out_synth.txt`）：

| 断言 | 实际 |
| --- | --- |
| 响应体与 stdout/stderr 无哨兵 | 0 命中（stdout 捕获 0 字节） |
| `today_usd` / `month_usd` / `range_usd` | 5.0 / 16.25 / **32.750006**（手工 oracle 完全一致；陷阱 99.0×2 未被计入） |
| `request_count` / tokens | 20 / (730, 560, 6000, 60) 与 oracle 一致 |
| 库文件 sha256 / size+mtime | 探针前后完全相同 |
| 目录内新增 `-wal`/`-shm`/`-journal` | 无（只存在 `cc-switch.db`） |
| `0o444` 权限 | 保持 `0o444` |
| 父目录 `0o555`（真正只读目录） | `available:true`，仍正常出数 |
| 库不存在 | `available:false` / `reason=db_not_found`，汇总全 0、数组为空 |
| `chmod 000` 库 | `available:false` / `reason=db_unavailable` |
| 缺必需表的库 | `available:false` / `reason=db_unavailable` |
| WAL 模式库（带残留 `-wal`/`-shm`） | `available:true`，`today=3.25`（对真实库形态很关键） |

> 探针自身修正记录（说明 oracle 非复制实现）：首轮我漏算日志行 token 与 codex 日志行数，导致 2 处 `FAIL`；核对后确认是**我的期望值写错、模块输出正确**，修正 oracle 后 31/31。

### 4.2 HTTP 路由实打（临时端口 + 临时 token，合成库）

`BridgeApp` + `create_server(..., 0)`，token 为 `probe-` + 16 字节随机（输出中不打印）：**46/46 通过**（`out_http_synth.txt`）。

- 契约字段集：summary = `{available, reason, days, currency, as_of, totals, by_app, by_model, daily_trend}`；totals 8 键、by_app 7 键、by_model 4 键、daily_trend 3 键、logs 12 键——与任务书 §2.1/§2.2 完全一致；`currency="USD"`、`as_of` 以 `Z` 结尾、`created_at` 为 int 秒。
- 鉴权：无 token → 401 `unauthorized`；错 token → 401；`POST` 无 token → **401**（鉴权先于 405）；`POST` 带 token → 405 `method_not_allowed`。
- 钳制/白名单/降级/404/绝不 500 见 3.2；响应体 `settings_config` 与哨兵均 0 命中。

### 4.3 边界补充（`out_edge.txt`）

- `usage_daily_rollups` 全空 → `cutoff=None` 走纯 logs 路径：`today=5.0 / month=16.25 / range=224.25 / trend=6`，与设计一致（此时陷阱日 198.0 才应被计入）。
- `days=1`：`today=range=5.0`，`month=16.25`（`min(window_start, month_start)` 的取窗逻辑正确，1 天窗口不会把本月截断）。
- `days=0→1`、`days=999→90`。

### 4.4 真实库对拍（`mode=ro` 直连，未复制整库）

真实库事实（只读查得，未读 `settings_config`，未读令牌/请求头）：

- `journal_mode=wal`；`quick_check=ok`；库 33.5 MB / 38618 条日志。
- `usage_daily_rollups`：93 行 / 31 个不同日期，`2026-07-27 .. 2026-11-03`。
- `proxy_request_logs`：`created_at` 为 **integer 秒**（min `1793753197`=2026-11-04 08:46:37+08，max `1796304685`=2026-12-03 21:31:25+08）；`total_cost_usd` 为 TEXT；脏值（NULL/空串/非数值）= **0** 行。
- **rollups 与 logs 日期区间零重叠**（rollups 止于 11-03，logs 起于 11-04），因此"同日双算"在真实数据上不会发生；`logs_dropped_as_rolled_up = 0`。
- 日志侧 `provider_id` 全部为合成值：`_opencode_session` 21287、`_workbuddy_session` 11099、`_dsh_session` 3528、`new-provider` 1518、`opencode-go-messages` 798、`_dsh_account_session` 349、`_agy_session` 37、`new-provider-2` 1、`opencode-zen-responses` 1；与 `providers.id` 交集 = **0**。

对拍方法：模块调用被**两次独立直算**夹住（真实库为 WAL、cc-switch 持续写入），模块值须落在区间内；8 个字段（today/month/range/request_count/4 类 token）全部 6 位小数比较（`out_real_compare.txt`）。

| days | cutoff | today_usd | month_usd | range_usd | request_count | match |
| --- | --- | --- | --- | --- | --- | --- |
| 7 | 2026-11-03 | 0.515774 | 0.515774 | 8.584558 | 4460 | **8/8 true** |
| 30 | 2026-11-03 | 0.515774 | 0.515774 | **134.773187** | **38618** | **8/8 true** |
| 90 | 2026-11-03 | 0.515774 | 0.515774 | 179.266279 | 44371 | **8/8 true** |

- tokens（30 天）：in `205430876` / out `36162812` / cache_read `7517987473` / cache_creation `39169312`，两次独立直算与模块三方一致。
- `days=90` 命中混合路径（69 条 rollup 行 + 38618 条日志行）仍 8/8 `match=true` → 分界与去重在真实数据上成立。
- 汇总：**24/24 字段 `match=true`（`ALL_MATCH=True`）**。

真实库 HTTP 实打（`out_http_real.txt`）：summary `200 / 306 ms`、logs `200 / 2 ms`、无 token `401`；响应体无 `settings_config`、无 `sk-` 前缀串；`by_model` 25 条中 `provider_name` 非空 **0** 条（原因见 6-N2）；`daily_trend` 25 点（30 个自然日中有 5 天零流水，契约只返回有数据日，前端 `buildTrendPoints` 补 0）。

耗时（本机实测）：`build_summary(days=30)` **0.298 s**、`build_summary(days=90)` **0.304 s**、`build_logs(limit=50)` **0.002 s**。

---

## 5. 红线核对

| 红线 | 结论 | 证据 |
| --- | --- | --- |
| 零触碰 `jme/` | ✅ | `git diff --name-only pre-cost-ccswitch-01..HEAD -- jme src/services/database/migrations` → **空**；再收窄 `-- src/services/database/` 也为空 |
| 零触碰 migrations / Schema v6 零 DDL | ✅ | 同上；新增前端代码零 DDL（见 3.3）；设置走既有 `app_settings` 键值表 |
| 未提交无关文件 | ✅ | 复核开始时 `git status --porcelain=v1 --untracked-files=all` → **空**；worktree 内无 `.opencode/`、`.dsh/`；被忽略项仅 `node_modules/`；两个 commit 的文件清单 = diff 清单（7 + 20 = 27 文件），无既有报告/夹具被带入。复核结束后唯一新增是本报告（`?? deliverables/reports/COST-CCSWITCH-01-AUDIT-2026-12-03.md`，未跟踪，交由主控按任务书第 3 条提交 `docs(audit)`） |
| 提交顺序与任务书一致 | ✅ | `1337d37 feat(pc-bridge)...` → `ceeef2e feat(cost)...`；`8bf32f0` 为 tag 指向的回退点 |
| 门禁结果真实 | ✅ | 由本报告第 2 节镜像重跑，数字一致；无断言被跳过/失败被隐藏——jest 的 `1 skipped suite / 4 skipped tests` 全部来自既有 `tests/integration/jmeHttp.test.js:61`（`const itIfServer = TOKEN.length > 0 ? it : it.skip`，本机无 `JARVISAI_HTTP_TOKEN` 时整组跳过），与本次新增的 4 个测试文件无关（新测试文件内 `describe.skip/it.skip` grep = 0） |
| 严格只读（本人） | ✅ | 复核期仓库唯一写入 = 本报告；未执行 `git add/commit/checkout/reset`、未改分支/tag；真实库全程 `mode=ro`（写入被 SQLite 拒绝，`out_readonly_proof.txt`），`quick_check=ok`，库文件 size/mtime 在探针前后不变；未复制真实库到 `/tmp`；未读取/未输出 `settings_config`、令牌、请求头 |
| 既有测试未被削弱 | ✅ | 对既有测试的改动只有 3 处 `tempfile.mkdtemp` → `make_temp_dir`（`tests/support.py`、`test_config_security.py`、`test_workspaces_and_adapter.py`），无断言删除/放宽 |

---

## 6. 风险与真机联调建议（均非阻断）

**N1｜潜在漏算路径：rollup 边界日（低概率，当前未生效，建议留意）**
`cutoff = MAX(usage_daily_rollups.date)` 的语义是"该日整日以 rollups 为准"。若 cc-switch 某天在**当日中途**写入一条当日 rollup 行，则 `cutoff == today`，当日全部 `proxy_request_logs` 被跳过，`today_usd`/`range_usd` 会少算当日尚未汇总的部分，直到 rollup 补齐。
现状证据：真实库 `MAX(date)=2026-11-03`，比今天早 30 天；rollups 与 logs 区间零重叠；`logs_dropped_as_rolled_up=0` → **当前无实际影响**。
建议（若 cc-switch 改为当日增量汇总再做）：当 `cutoff >= today` 时当日改走 logs，或在 `cutoff == today` 时用「rollup.request_count vs 当日日志行数」做一致性判定后择一。

**N2｜`provider_name` 在真实库全为 null（属预期行为，非缺陷）**
真实库 `proxy_request_logs.provider_id` 是 `_opencode_session` / `_workbuddy_session` / `_dsh_session` 一类**合成会话标识**（与 `providers.id` 交集 = 0），因此 `by_model[].provider_name` 30 天 25 条、90 天 36 条全为 null；`by_app[]` 按 `app_type` 聚合不受影响，前端 `ccSwitchAppLabel()` 已把 `opencode/codex/claude/dsh/...` 映射成可读工具名，账本/卡片仍可读。
可选改进：在 UI 里对 `provider_name === null` 回落展示 `app_type` 标签（`PcBreakdown` 的 meta 目前会省略 provider 段）。

**N3｜跨时区口径（仅手机与电脑不同时区时出现）**
电脑端 `daily_trend.date` 是 **PC 本地日**，手机端 `dailyTrend` 键是 **手机本地日**；两者不同时区时，同一天可能被拆成两行（各自另一侧为 0），总额不受影响、单日柱子会错位一格。手机与 Mac 同时区（当前场景）无影响。建议后续在 `daily_trend` 增加 `tz_offset` 或在合并时统一到设备本地日。

**N4｜`app_type` 白名单长度前后端不一致（潜伏，当前无调用方触发）**
客户端 `sanitizeCcSwitchAppTypeFilter` 允许 1–64 字符（`bridgeClient.ts:259-267`），服务端 `APP_TYPE_RE` 为 1–32（`cc_switch_usage.py:51`）：33–64 字符的过滤值会先通过客户端再被服务端 400。当前 `ledger.tsx` 与 store 均不传 `app_type`，属潜伏不一致；建议把客户端收紧到 32。

**N5｜`daily_trend` 只含有流水的日期（契约细节）**
30 天窗口当前返回 25 点而非 30 点。前端已用 `buildTrendPoints` 按 7/30 天窗口补 0，展示完整；仅提示外部消费方不要假设 `len(daily_trend) == days`（任务书示例亦为"有数据日"）。

**N6｜`MergedCostTotals.requests` 语义混杂（当前未渲染）**
`mergeCostOverview` 的 mobile `requests` 取 `snapshot.total.requests`（全时），pc 侧取 30 天窗口 `request_count`；即 `all.requests` 是"全时手机 + 30 天电脑"。目前 UI 未展示该字段（`budget.tsx` 的请求数全部来自 `snapshot.*`），属潜伏语义问题。建议改为 mobile 侧也取窗口口径，或重命名注释明确。

**性能与真机联调建议**
- 单次 summary 约 **0.30 s**（38618 行、30 天窗口全部来自 logs，因 rollup frontier 落后 30 天；`proxy_request_logs(created_at)` 与 `(app_type, created_at DESC)` 均已有索引）。比任务书预估的 0.5–1.0 s 更快；客户端 zustand 只在 scope 切换/手动刷新时触网，可接受。若 cc-switch 的 rollups 追上当日，耗时会显著下降。
- 真机联调优先验证四件事：① 手机与 Mac 不同网段时 `PcBridgeClient` 8 s 超时（`PC_BRIDGE_TIMEOUT_MS`）下的提示文案与「仅显示手机端账本」降级；② 关闭「电脑端同步」开关后确认零请求（`ccSwitchCostStore.ts:114-123`）；③ `USD→CNY` 汇率改动后 `/ledger` 与电脑端卡片金额同步刷新；④ **硬停回归**：把电脑端额度打满/断网，确认手机端 `governance.hardStop` 与聊天准入完全不变（对应测试 `never touches the mobile hard-stop verdict`）。

---

## 7. 复现命令清单

```bash
# 0. 定位
cd <HOME>/Documents/JarvisAI-public/.agents/worktrees/dsh-875ad6c5-083f
git rev-parse HEAD pre-cost-ccswitch-01^{commit}      # ceeef2e… / 8bf32f0…
git diff --name-only pre-cost-ccswitch-01..HEAD
git diff --name-only pre-cost-ccswitch-01..HEAD -- jme src/services/database/migrations   # 必须为空
git status --porcelain=v1 --untracked-files=all                                          # 必须为空

# 1. 三套门禁（严格串行）
npx tsc --noEmit
npx jest --runInBand
cd pc-bridge && python3 -m unittest discover -s tests -t .

# 2. 合成库探针（哨兵 / chmod 444 / 零写入 / 降级）
cd /tmp/cost_ccswitch_probe
python3 synth_probe.py        # 31/31
python3 http_probe.py         # 46/46（临时端口 + 临时随机 token）
python3 edge_probe.py         # cutoff=None 路径、days=1、钳制

# 3. 真实库对拍（只读，mode=ro；每次 measure() 自带 mode=ro URI）
python3 schema_probe.py       # 只读表结构 / 时间单位 / 脏值统计（不读 settings_config）
python3 real_compare.py       # 8 字段 × 3 窗口 = 24/24 match=true
python3 http_real_probe.py    # 真实库 HTTP 200/401 与字段契约

# 4. 只读性证明（写语句被 SQLite 拒绝）
python3 - <<'PY'
import os,sys; sys.path.insert(0,"<HOME>/…/pc-bridge")
from cc_switch_usage import readonly_connection
from pathlib import Path
with readonly_connection(Path("/tmp/cost_ccswitch_probe/synth/cc-switch.db")) as c:
    c.execute("CREATE TABLE x(y TEXT)")   # -> OperationalError: attempt to write a readonly database
PY
```

证据文件：`/tmp/cost_ccswitch_probe_gates.log`、`/tmp/cost_ccswitch_probe/out_{schema,synth,http_synth,edge,real_compare,http_real,readonly_proof}.txt`。

---

### 复核者声明

本复核未修改任何仓库源码/测试/配置（唯一写入为本报告），未执行 `git add/commit/checkout/reset`，未改动分支或 tag；未读取或输出 `providers.settings_config`、任何令牌/请求头；未把真实库复制到 `/tmp`；未触碰 `~/.jarvis-bridge`（探针将 `JARVIS_BRIDGE_HOME` 指向 `/tmp/cost_ccswitch_probe/fake_bridge_home`，且显式传入 `db_path` 使配置读取路径被短路）。
