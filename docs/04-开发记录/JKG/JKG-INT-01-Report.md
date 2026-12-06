# JKG-INT-01 交付报告

> 任务：JKG Schema 显式安装器的覆盖缺口补齐（空库、memory 表完整性、禁止自动安装）与文档更新
> 日期：2026-11-20
> 基线提交：`8ebc738 fix: refuse backup dirs in data dir; map post-commit faults to unknown state`
> 状态：**主代理验收通过（按用户决定跳过独立审计）。** **未对任何真实数据库执行安装。**

---

## 1. 任务状态

**主代理验收通过（按用户决定跳过独立审计）。**

- 新增 8 个测试与 1 个测试工厂函数，全量测试 1630 → 1638，0 失败，0 跳过。主代理复核整改又新增 1 个测试（全新解释器导入），全量 1639。
- 未修改安装器与任何生产代码。两轮复核整改亦只改测试与文档，但为新增测试登记了一条静态门禁豁免（`jme/tests/conftest.py`）；第三轮复核将这条豁免从 (file, rule) 收窄为绑定单一测试函数，见 §4.6.1 与 §4.6.5。
- 独立审计未执行：用户在验收阶段决定跳过独立审计，直接由主代理验收。因此**本报告不声称通过独立审计**；如有需要，后续仍可单独发起只读审计。

---

## 2. 实现内容

本任务只补测试与文档，不改变安装器行为。补齐的四类缺口：

1. **空数据库**（Gap 1）：完整 v6 结构、零业务行的库安装成功；不含 JME 表的 SQLite 文件被拒绝（`JKG-INST-005`）且字节不变。
2. **memory 表完整性**（Gap 2）：对 `memory_records`、`memory_candidates` 分别计算行数与有序行的 SHA-256，并断言成功安装、拒绝安装、回滚三种结果前后逐字节一致，种子行内容仍可读。
3. **API 不自动安装**（Gap 3）：用真实 FastAPI 应用发出真实请求（`GET /health`、`GET /api/v1/memories`、`POST /api/v1/memories`、再次 `GET`），之后临时库中无任何 `jkg_*` 对象。
4. **启动不自动安装**（Gap 4）：经 `TestClient(create_app(...))` 启动并关闭 lifespan（无请求），之后无 JKG 对象；导入 `app.main`、`app.container` 后仍无 JKG 对象（该导入为缓存命中，只证明缓存命中无副作用）；另加全新解释器子进程导入用例（主代理复核整改新增，见 §4.6）；静态检查：`app/jkg/__init__.py` 不含 `execute(`，且 `JKG_SCHEMA_STATEMENTS` 仅在 `app/jkg/` 内被引用。

---

## 3. 修改文件

| 文件 | 类型 | 原因 |
|---|---|---|
| `jme/tests/test_upgrade_to_jkg.py` | 修改（`git diff --numstat`：+267 行 / -0 行） | 新增 8 个测试、5 个辅助函数、2 个常量；新增 `TestClient` 与 `create_app` 导入；复核整改新增 `test_fresh_interpreter_import_creates_no_jkg_object` 与 `_sqlite_header`，并将启动用例改名（见 §4.6）；第三轮整改把模块级 `import subprocess` 改为该用例体内的局部导入，使文件内不再存在可被连带放行的模块级 subprocess 导入（见 §4.6.5） |
| `jme/tests/conftest.py` | 修改（`git diff --numstat`：+58 行 / -29 行） | `P0_ALLOWLIST` 新增一条 `(tests/test_upgrade_to_jkg.py, import:subprocess)` 豁免，并将 `symbols` 绑定到单一测试函数；`_p0_enclosing_symbols` 扩展到 `Import` / `ImportFrom` / `Attribute` 节点，`p0_scan_source` 的两处 `import:subprocess` 发射均携带 `enclosing`（见 §4.6.1、§4.6.5） |
| `jme/tests/_fixtures/schema_factory.py` | 修改（+6 行） | 新增 `_test_only_v6_empty_db(manager)`：调用 `_test_only_apply_all(manager, upto=6)`，不调用 `_seed_rows` / `_seed_v6_rows` |
| `docs/03-功能模块/JKG/JKG-INT-01-Installer-Runbook.md` | 修改 | 新增 §2.1「安装前检查与空库解释」与 §9「禁止自动安装」；后续文档补齐阶段又新增 §3.1、§5.5，扩充 §5.1 与 §8；复核整改更新 §9 的导入检查说明 |
| `docs/03-功能模块/JKG/JKG-INT-01-Stage-Ledger.md` | 修改 | 阶段 1 的测试计数改为 66 项 / 54 个，并记录三项 P3 整改已关闭 |
| `docs/03-功能模块/JKG/JKG-INT-01-Test-Report.md` | 修改 | 更新环境说明、收集计数、R8/R9/R10 运行记录、当前结果、§6 测试矩阵、§7、§8；复核整改重写 R8/R9 证据段（见 §4.6.2） |
| `docs/04-开发记录/JKG/JKG-INT-01-Report.md` | 新增 | 本文件 |

**生产代码未修改。** `jme/scripts/upgrade_to_jkg.py` 与 `jme/app/` 下无任何改动。只读核对（第三轮整改后实测）：`git diff --stat -- jme/app jme/scripts` 无输出；`git status --short -- jme docs` 中 `jme/` 下只有上表三个测试文件为已修改状态（`tests/_fixtures/schema_factory.py` +6/-0、`tests/conftest.py` +58/-29、`tests/test_upgrade_to_jkg.py` +267/-0），`docs/` 下为 3 个已跟踪文档修改 + 1 个新增本报告。未执行任何 git 写操作。

---

## 4. 测试结果

### 4.1 运行命令

```text
cd <HOME>/Documents/JAI/JarvisAI/jme
.venv/bin/python -m pytest tests -p no:cacheprovider -q
```

环境：macOS（Darwin 22.6.0，x86_64），Python 3.13.18，`FASTEMBED_CACHE_PATH` 未设置。

未单独运行 `tests/test_upgrade_to_jkg.py`：门禁对部分运行按设计拒绝（见 Test Report R1）。

### 4.2 修改前基线（R8）

退出码 0。

```text
[P0-03A GATE(plugin)] RESULT collected=1630 executed=1630 passed=1630 failed=0 skipped=0 collect_only=False
```

### 4.3 修改后全量（R9）

退出码 0。输出的门禁行（逐字摘录）：

```text
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=1638 filters=none collect_only=False ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=1638 executed=1638 passed=1638 failed=0 skipped=0 collect_only=False
```

汇总（以门禁输出为准；`-q` 模式下 pytest 自身的 `N passed` 行未输出）：

| 指标 | 数值 |
|---|---|
| collected | 1638 |
| executed | 1638 |
| passed | 1638 |
| failed | 0 |
| **skipped** | **0（已确认）** |
| 门禁 safety | 27/27 |
| 门禁 remediation | 40/40 |
| 门禁 critical | 19/19 |
| filters | none |
| 退出码 | 0 |

计数关系：1638 = 1630（修改前）+ 8（新增）。1630 = 1573（既有基线口径，未在 d012230 上核实）+ 57（修改前 `test_upgrade_to_jkg.py` 收集项）。修改后 `test_upgrade_to_jkg.py` 收集 65 项，其中 53 个 `def test_` 函数（参数化展开）。`test_jkg_core.py` 收集 35 项。

### 4.3.1 当前全量（R10，主代理复核整改后）

退出码 0。门禁行（逐字摘录，共 4 行）：

```text
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=1639 filters=none collect_only=False ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=1639 executed=1639 passed=1639 failed=0 skipped=0 collect_only=False
```

静态门禁：`[P0-03A AST] 扫描 233 个 .py；档1 命中 32（豁免后违规 0）；档2 已知风险 28`。

计数：1639 = 1638（R9）+ 1（全新解释器导入用例）。`test_upgrade_to_jkg.py` 收集 66 项，其中 54 个 `def test_` 函数；两个数字均实测得出（`pytest --collect-only` 按文件统计；`grep -c 'def test_'`），不是估算。

### 4.4 失败与修复

本轮**无失败**。新增 8 项测试在首次全量运行即全部通过；未出现需要修改安装器的缺陷。

---

### 4.5 主代理独立复核

以下数据由主代理独立测量，本节只转录这组数据，不另加结论。所用数据库均为用 SQLite backup API（WAL 安全）从真实库生成的临时副本，非真实库本体。

| 步骤 | 实测结果 |
|---|---|
| 临时副本 + `--mode inspect` | `status = INSPECTED`、`state_before = ABSENT`、`state_after = ABSENT`、`statements_planned = 12`、`error_code = null` |
| 同一副本 + `--mode install` | `status = INSTALLED`、`state_before = ABSENT`、`state_after = INSTALLED`、`statements_executed = 12`、`error_code = null`，且 `jme_before == jme_after` 为 True |
| 安装后校验 | 15 个 jkg 对象均在；版本键为 `'1'`；`schema_migrations` 为 `[1,2,3,4,5,6]`；`PRAGMA foreign_key_check` 为空 |
| `memory_records` | 安装前后均为 183 行，有序行 SHA-256 相同 |
| `memory_candidates` | 安装前后均为 24 行，有序行 SHA-256 相同 |
| 同一文件第二次 `--mode install` | `status = ALREADY_INSTALLED`、`statements_executed = 0`，memory 表摘要仍然相同 |
| 真实库 `jme/data/jme.db` | 从未被写入：mtime 保持 `2026-11-19 19:36:23`，仍无任何 jkg 对象，`schema_migrations` 最大值为 6 |

全部操作使用临时副本，临时目录已在事后删除。

---

### 4.6 主代理复核发现与整改

主代理对上一轮交付做了独立复核，提出两项 P3 缺陷；第三轮复核又提出一项 P3 缺陷（豁免粒度过宽）。三项均已整改，未改生产代码。

#### 4.6.1 缺陷一：导入断言无法实际生效（测试真实性）

**原来错在哪：** `test_upgrade_to_jkg.py` 在模块导入期已执行 `from app.main import create_app`（文件第 24 行）。因此旧用例体内的 `import app.container` / `import app.main` 是 `sys.modules` 缓存命中，不执行任何模块级代码；“导入不建 JKG 对象”这半句断言无法证伪。

**怎么验证它是错的：** 在一个全新解释器中单独执行 `import app.main, app.container`（`JME_DATA_DIR` 指向 `/tmp` 下的一次性目录），进程退出码 0，零数据库文件、零 `jkg_` 对象。即：**行为本身是对的**，缺陷只在于原用例无法证明它。因此只改测试，不改生产代码。

**改了什么：**

- 改名：`test_startup_lifespan_and_module_import_create_no_jkg_object` → `test_lifespan_and_reimport_cache_hit_create_no_jkg_object`。docstring 改为只声称“lifespan 启停 + 一次 re-import 缓存命中”，并明说缓冲命中不能证明全新解释器，指向新用例。原有 lifespan 断言全部保留。
- 新增 `test_fresh_interpreter_import_creates_no_jkg_object`：用 `sys.executable -c` 启动真实子进程（`cwd=jme/`，剥除全部 `JME_*`，数据目录指向 `tmp_path`）导入 `app.container, app.main, app.jkg`；子进程打印 `IMPORT-OK` 以证明导入真的执行了；然后断言目标目录内任何 SQLite 文件都不含 `jkg_`/`idx_jkg_`/`uq_jkg_`/`sqlite_autoindex_jkg_` 对象（完全没建库同样属通过），末尾用一次真实安装作检测器正控（15 个对象）。
- `tests/conftest.py` 的 `P0_ALLOWLIST` 新增一条 `(tests/test_upgrade_to_jkg.py, import:subprocess)` 豁免。**本轮的登记方式后来被复核判定过宽，已在 §4.6.5 改为绑定到单一具名函数**；本条只保留当时的事实陈述，不再代表当前实现（当时 `import:subprocess` 规则不产出 `enclosing` 字段，无法用 `symbols` 收窄，因此按 (file, rule) 粒度登记）。

#### 4.6.2 缺陷二：不可复现的证据路径（文档）

**原来错在哪：** `JKG-INT-01-Test-Report.md` §3 末尾把 R8/R9 的证据归到 `/tmp/claude-1000/-tmp-magpie-claude-work-1000/88cbd1b4-.../scratchpad/baseline.txt` 与 `final.txt`。那是一个子代理的私有 scratch 目录，读者无法访问或重现。

**怎么验证它是错的：** 两个路径位于本机临时目录，目录名含会话 UUID；任何其他环境上都不存在，也无法从仓库重建。

**改了什么：** 删除这两条路径，改为写明可复现的环境与命令（macOS / Darwin 22.6.0 / Python 3.13.18，`jme/.venv/bin/python -m pytest tests -p no:cacheprovider -q`），并把两条门禁汇总行逐字引为持久证据：

```text
[P0-03A GATE(plugin)] RESULT collected=1630 executed=1630 passed=1630 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=1638 executed=1638 passed=1638 failed=0 skipped=0 collect_only=False
```

同期修正了 `JKG-INT-01-Report.md` §3 中一句已经不成立的断言（原文说 `jme/` 下“仅有两个测试文件为已修改状态”，实际已是三个），并补上 `conftest.py` 与 `Stage-Ledger.md` 两行；表内的行数改为实测的 `git diff --numstat` 值。

#### 4.6.3 整改后的计数

全量从 1638 变为 1639（+1）。`test_upgrade_to_jkg.py` 从 65 项 / 53 个 `def test_` 变为 66 项 / 54 个。三项均为实测：`pytest --collect-only` 按文件统计得 66；`grep -c 'def test_'` 得 54；全量门禁行得 1639。

#### 4.6.4 新用例的变异验证（它真的会失败）

一个只能通过的测试和没有测试一样，因此对新增用例做了一次真实变异。

**变异：** 在 `app/jkg/__init__.py` 末尾临时追加一个在模块导入期被调用的函数，读取数据目录环境变量下的 `jme.db`、逐条执行 `JKG_SCHEMA_STATEMENTS` 并提交；即模拟“导入即安装”这个缺陷。

**结果（实测）：**

```text
[P0-03A GATE(plugin)] RESULT collected=1639 executed=1639 passed=1637 failed=2 skipped=0 collect_only=False
FAILED tests/test_upgrade_to_jkg.py::test_fresh_interpreter_import_creates_no_jkg_object
FAILED tests/test_upgrade_to_jkg.py::test_jkg_package_executes_no_schema_statement_and_only_it_references_the_ddl
```

失败的断言（子进程用例）：`assert {'/private/var/...': [... 'uq_jkg_nodes_type_key', ...]} == {}`。

**说明：** 两个用例独立报错，但失效原因不同——子进程用例是运行时捕获，另一个是静态的字面量 `execute(` 检查。因此这一变异不是“只有一个测试在真正防护”。

**回滚：** 用变异前的字节副本还原 `app/jkg/__init__.py`，`git diff --stat -- app/jkg/__init__.py` 无输出；重跑全量后回到 `collected=1639 executed=1639 passed=1639 failed=0`。生产代码最终零改动。

> 注：变异代码里用 `"JME_" + "DATA_DIR"` 拼接环境变量名，因此没有触发档1 的 `jme_data_dir` 字面量规则。这是测试基准的盲区，但不是本文主张的安全保证。

#### 4.6.5 缺陷三：豁免粒度过宽，整文件 subprocess 被放行（第三轮复核）

**原来错在哪：** §4.6.1 登记的 `(tests/test_upgrade_to_jkg.py, import:subprocess)` 豁免没有 `symbols` 字段，因此覆盖**整个文件**：该文件中任意位置新增的 `import subprocess` / `subprocess.*` / `os.system` 都会被自动豁免。日后若有人在这个文件里新增一个直接对真实数据库先 `sqlite3` 再 `subprocess` 的用例，静态门禁会默默放行——而这正是门禁存在的目的。（该理由当时声称“`import:subprocess` 不产出 `enclosing`，无法用 `symbols` 收窄”。这半句在**当时的代码上**是事实，但它是实现的内置限制，不是不可修的约束；把它当理由登记豁免，是用限制换粒度。）

**怎么验证它是错的：** 在 `(b)` 合成源码上直接调用 `p0_scan_source(filename="tests/test_upgrade_to_jkg.py")`，源内只有一个**别的名字**的函数含 `import subprocess`。用整改前的豁免形态（无 `symbols`，finding 无 `enclosing`）扫描时，该 finding 的 `_p0_is_exempt` 返回 `True`（即整文件放行）；用整改后的形态扫描时返回 `False`。两个值均为本机实测，不是推理。

**改了什么（仅 `jme/tests/conftest.py` 与一个测试文件）：**

1. `_p0_enclosing_symbols` 原本只给 `ast.Call` 建映射；现在为 `ast.Call` / `ast.Attribute` / `ast.Import` / `ast.ImportFrom` 四种节点都记录所在函数（迭代遍历、无文件系统访问，成本与原来同阶）。`Call` 的行为**未变**：`call:sqlite3.connect` 与 `call:db_manager` 报出的函数名逐个比对过前后快照，全树 60 条 finding 中只有 2 条 `enclosing` 发生变化，且都是 `import:subprocess`（见下）。
2. `p0_scan_source` 的两处 `import:subprocess` 发射（import 分支和 `subprocess.*` / `os.system` / `os.popen` 调用分支）都改为传 `enclosing`，与 Call 分支一致。
3. `P0_ALLOWLIST` 该条改为 `"symbols": ("test_fresh_interpreter_import_creates_no_jkg_object",)`，注释与 `reason` 改写：不再声称规则无法收窄，改为明确“只绑定这一个测试函数”。
4. 连带把 `test_upgrade_to_jkg.py` 的**模块级** `import subprocess`（原第 16 行）改为该测试函数体内的**局部导入**。这不是可选的美化：收窄后模块级导入的 `enclosing` 是 `"<module>"`，不再被豁免，门禁会正确地拦它；改用局部导入使这个文件里不存在“模块级 subprocess 导入”这一可被连带放行的形态。

**收窄真的生效了吗（实测，合成源码直接调 `p0_scan_source`）：**

| 场景（filename 均为 `tests/test_upgrade_to_jkg.py`） | `enclosing` | `_p0_is_exempt` |
|---|---|---|
| (a) 真实文件的两条 `import:subprocess`（:969 局部导入、:983 `subprocess.run`） | `test_fresh_interpreter_import_creates_no_jkg_object` | `True`（均豁免） |
| (b) **另一个名字的函数**里的 `import subprocess` | `test_some_other_test_that_shells_out_to_the_real_database` | **`False`（不再豁免）** |
| (c) 模块级 `import subprocess` | `"<module>"` | **`False`（不再豁免）** |
| (d) 同名函数体内的 `import subprocess` | `test_fresh_interpreter_import_creates_no_jkg_object` | `True` |

**没有改变任何既有豁免条目的行为（实测）：** 对比方法：在同一个进程内把扫描器还原成整改前的形态—— `_p0_enclosing_symbols` 退回“只给 `ast.Call` 建映射”、`p0_scan_source` 的 `import:subprocess` finding 剥掉 `enclosing`、该条豁免退回不带 `symbols`，即完整复原整改前行为——然后新旧两种形态各自对 `jme/` 全树跑一遍。结果：finding 总数两边均为 60，`PRE-only` 与 `POST-only` 两个差集均为空（没有任何一条 finding 因本次改动而新增或消失）；`enclosing` 发生变化的仅上述 2 条 `import:subprocess`；**豁免状态发生翻转的 finding 数为 0**（既没有原本豁免的变成违规，也没有原本违规的变成豁免——后者尤其要紧，否则改动本身就是在放宽门禁）；档1 违规两边均为 0。所有**不带 `symbols`** 的条目（7 条 `call:db_manager`、1 条 `call:sqlite3.connect`、3 条 `known_risk`）保持原 (file, rule) 粒度——因为它们对应的规则不传 `enclosing`，finding 中不会多出该字段。

> 方法学说明：不能用 `git show HEAD:jme/tests/conftest.py` 当“整改前”基准。HEAD（`8ebc738`）是上一个已提交点，**尚未包含**上一轮未提交的这条 `import:subprocess` 豁免；拿它对比会得到“整改前反而更严”的错误结论（实测：在 HEAD 版本上跑 (b)(c) 两个探针，返回均为 `exempt=False`）。真正的基准是本轮修改前的工作树状态，因此采用上面的内存复原法。

**未绑定 symbols 的豁免条目计数（门禁原生输出，前后对比）：**

```text
整改前：[P0-03A AST] 已知风险提示：P0_ALLOWLIST 未绑定 symbols 的豁免条目 9 条（仍是 (file, rule) 粒度放行，未收窄到具名函数）；已绑定 symbols 的条目 3 条
整改后：[P0-03A AST] 已知风险提示：P0_ALLOWLIST 未绑定 symbols 的豁免条目 8 条（仍是 (file, rule) 粒度放行，未收窄到具名函数）；已绑定 symbols 的条目 4 条
```

即：未绑定条目 9 → 8（降 1），已绑定条目 3 → 4（升 1），总数仍为 15 条。

**全量回归（实测）：** 整改前与整改后各自的完整门禁行：

```text
整改前：[P0-03A GATE(plugin)] RESULT collected=1639 executed=1639 passed=1639 failed=0 skipped=0 collect_only=False
整改后：[P0-03A GATE(plugin)] RESULT collected=1639 executed=1639 passed=1639 failed=0 skipped=0 collect_only=False
```

`[P0-03A AST]` 首行两边均为 `扫描 233 个 .py；档1 命中 32（豁免后违规 0）；档2 已知风险 28`。

**遗留风险（不声称已完全解决）：** 收窄只覆盖“测试源码里的静态可见形态”。(i) `getattr` / `importlib` / 字符串拼接出的模块名仍在检测边界外，这条本来就是本门禁自述的边界，不是本缺陷；(ii) 其余 8 条未绑定 `symbols` 的旧条目仍是 (file, rule) 粒度，属既有已知风险 RK-11，本轮未扩大也未修复。

**真实门禁的变异验证（证明收窄不是纸上工夫）：** 把探针 (b) 直接注入真实文件——在 `tests/test_upgrade_to_jkg.py` 的 `_sqlite_header` 之前插入一个名为 `test_future_test_shelling_out_to_the_real_database` 的函数，体内 `import subprocess` 并对真实库跑 `sqlite3`——然后跑全量。门禁**拒绝启动**，退出码 2：

```text
[P0-03A 档1 FAIL-CLOSED] tests/** 存在未豁免违规：
  tests/test_upgrade_to_jkg.py:951 [import:subprocess]
  tests/test_upgrade_to_jkg.py:953 [import:subprocess]
  tests/test_upgrade_to_jkg.py:953 [literal:prod_db_path]
请修正测试代码，或在 P0_ALLOWLIST 登记具体文件+具体规则+允许原因。
[P0-03A AST] 扫描 233 个 .py；档1 命中 35（豁免后违规 3）；档2 已知风险 28
```

关键是前两行：两条 `import:subprocess` 均被判为违规。在整改前的 (file, rule) 豁免下，这两条会被默默放行（只剩 `literal:prod_db_path` 一条违规）。变异文件已用字节副本还原（`cmp` 确认与变异前逐字节相同），还原后全量回到 `collected=1639 executed=1639 passed=1639 failed=0 skipped=0`。

---

## 5. 覆盖矩阵

### 5.1 任务书 §八 的 17 项

编号与文字取自任务书 §八「测试要求」原文。每个测试名均已打开源码核对，「验证依据」列只描述源码中实际存在的断言。

> **第 1 项的两种读法（分别由测试固定）：** (a) 完整 JME v6 结构、零业务行的库安装成功；(b) 不含 JME 表的有效 SQLite 文件被拒绝（`JKG-INST-005`）。采用 fail-closed 解释的理由：`jkg_edge_sources` 对 `memory_records(id)` 有外键，没有 JME 表的文件无法承载 JKG 结构，安装器也不替用户创建 JME 表。详见 Runbook §2.1。

| 编号 | 任务书场景 | 对应测试 | 验证依据（源码断言） |
|---|---|---|---|
| 1 | 空数据库安装成功 | 读法 (a)：`test_empty_v6_database_with_zero_business_rows_installs`；读法 (b)：`test_valid_sqlite_without_jme_tables_is_refused_and_byte_identical` | (a) 断言 `INSTALLED`、15 个 JKG 对象、版本键 `'1'`、两张 memory 表仍为 0 行；(b) 断言 `JKG-INST-005`、文件 SHA-256 不变、五路捕获不变、无 JKG 对象 |
| 2 | 正常 JME v6 数据库安装成功 | `test_fresh_install_on_v6_database_builds_exact_structure` | 断言 `INSTALLED`、`statements_executed == 12`、`error_code is None`，并对 JME 指纹与新增对象做校验（见第 11 项） |
| 3 | 重复安装 | `test_repeat_install_is_an_exact_noop` | 第二次安装断言 `ALREADY_INSTALLED`、`error_code is None`、退出码 0，五路捕获前后相等 |
| 4 | 部分安装状态 | `test_partial_jkg_tables_are_refused_without_repair` | 只存在 `jkg_nodes` 及其 3 个索引（`plan[:4]`）时断言 `JKG-INST-006`、退出码 2，五路捕获不变（不修补） |
| 5 | 缺失索引 | `test_missing_explicit_index_with_version_key_is_refused` | 缺少 `idx_jkg_edge_sources_edge` 且已写入版本键时断言 `JKG-INST-006`；`details` 中包含该索引名；五路捕获不变 |
| 6 | 缺失外键 | `test_foreign_key_mismatch_is_a_conflict`；外键数量断言见 `test_fresh_install_on_v6_database_builds_exact_structure` | 前者从 `jkg_edge_sources` 的 DDL 中删除 `REFERENCES memory_records(id) ON DELETE CASCADE` 后断言 `JKG-INST-008`（外键不一致归为冲突，不归为部分安装）。后者断言成功安装后 `jkg_edges` 与 `jkg_edge_sources` 各有 2 条外键、`jkg_nodes` 有 1 条外键 |
| 7 | Schema 版本异常 | `test_version_mismatch_on_complete_structure_is_refused`；`test_version_key_without_objects_is_refused`；`test_jme_preconditions_refuse_unexpected_versions_without_changes` | 完整结构下版本键为 `'2'` 断言 `JKG-INST-007` 且五路不变；只有版本键、无对象断言 `JKG-INST-007`；JME `schema_migrations` 中插入版本 7（`_test_only_version_too_new_db`）断言 `JKG-INST-005`、五路不变 |
| 8 | 未知数据库对象 | `test_unexpected_jkg_named_object_is_refused` | 在 `memory_records` 上创建 `idx_jkg_extra_probe` 后断言 `JKG-INST-009`，`details` 含 `unexpected:idx_jkg_extra_probe` |
| 9 | 安装中途异常 | `test_ddl_failure_rolls_back_every_statement`；`test_internal_error_after_commit_is_reported_as_unknown_state`；`test_unexpected_internal_error_is_reported_not_raised` | 第 5 条 DDL 抛出 `OperationalError`：断言 `ROLLED_BACK`、`JKG-INST-020`、退出码 3。提交后 `fingerprint` 抛出异常：断言 `UNKNOWN_STATE`、`JKG-INST-030`、退出码 4，且 15 个对象已存在。未预期异常：断言 `ERROR`、`JKG-INST-090`、退出码 5，五路不变。注意：最后一项替换的是 `build_plan`，异常发生在事务开始之前，不是事务中途 |
| 10 | 事务回滚 | `test_ddl_failure_rolls_back_every_statement`；`test_structure_verification_failure_rolls_back` | DDL 失败后 `sqlite_master`、JME 指纹、目录清单与 JKG 对象集合均与安装前一致。事务内注入 `idx_jkg_probe_extra` 后断言 `ROLLED_BACK`、`JKG-INST-021`，`sqlite_master` 与指纹不变 |
| 11 | 安装后结构校验 | `test_fresh_install_on_v6_database_builds_exact_structure` | 断言：JKG 表集合等于 3 张表；显式索引 9 个；唯一索引名为 `uq_jkg_nodes_type_key`、`uq_jkg_edges_triple`、`uq_jkg_edge_sources_edge_memory`；外键数量 2/2/1；CHECK 文本 3 条；版本键 `'1'`；`schema_migrations` 为 1..6；JME 指纹前后相等；新增对象恰为 15 个且名称前缀合法。提交后复核失败另见 `test_jme_row_changed_after_commit_is_reported_as_unknown_state`（`JKG-INST-030`） |
| 12 | memory_records 数据完整性 | `test_memory_tables_are_byte_identical_after_successful_install`；`test_memory_tables_are_byte_identical_after_refused_install`；`test_memory_tables_are_byte_identical_after_rolled_back_install` | 三种结果下，`memory_records` 的行数与按 `rowid` 排序的行 SHA-256 前后相等；种子行 `seed-mem` 内容仍为 `真实记忆内容-零写入验证` |
| 13 | memory_candidates 数据完整性 | 同第 12 项的三个测试（每个测试同时覆盖两张表） | 同一组断言对 `memory_candidates` 同样成立；种子行 `seed-cand` 内容仍为 `真实候选内容` |
| 14 | schema_migrations v6 不变 | `test_schema_migrations_change_rolls_back`；`test_fresh_install_on_v6_database_builds_exact_structure` | 前者在事务内把版本 6 的 `name` 改为 `probe` 后断言 `ROLLED_BACK`、`JKG-INST-021`、指纹不变。后者安装后断言 `schema_migrations` 版本为 `[1, 2, 3, 4, 5, 6]`。前置检查要求恰为 1..6，见 `test_missing_middle_migration_is_refused` |
| 15 | 禁止安装器自动修改 JME Schema | `test_non_content_change_to_a_jme_row_rolls_back`；`test_trigger_added_to_a_jme_table_rolls_back`；`test_schema_migrations_change_rolls_back`；`test_fresh_install_on_v6_database_builds_exact_structure`（指纹相等）；`test_allowlist_refuses_foreign_or_unsafe_statements`（10 例） | 事务内修改 `memory_records` 的非内容列、在其上添加触发器、修改 `schema_migrations`，均断言 `ROLLED_BACK`、`JKG-INST-021`，且 `sqlite_master` 或指纹不变。成功安装后 JME 指纹前后相等。白名单拒绝 `DROP`、`ALTER`、`CREATE TABLE IF NOT EXISTS memory_records`、非 JKG 名称且作用于 `memory_records` 的索引，以及混入 `UPDATE` 的语句 |
| 16 | 禁止启动自动安装 | 运行时：`test_lifespan_and_reimport_cache_hit_create_no_jkg_object`、`test_fresh_interpreter_import_creates_no_jkg_object`；静态：`test_installer_is_not_wired_into_runtime_or_migrations`、`test_jkg_package_executes_no_schema_statement_and_only_it_references_the_ddl` | 运行时：无请求的 `TestClient(create_app(...))` 启停后临时库无 JKG 对象；缓存命中的 re-import 同样无副作用；**全新解释器**（`sys.executable -c`，剥除全部 `JME_*`、数据目录指向 `tmp_path`）导入 `app.container, app.main, app.jkg` 后，目标目录内无任何 JKG 对象。静态：`app/` 与 `main.py` 不含 `upgrade_to_jkg`；`app/jkg/__init__.py` 不含 `execute(`；`JKG_SCHEMA_STATEMENTS` 只在 `app/jkg/` 内被引用 |
| 17 | 禁止 API 自动安装 | `test_serving_api_requests_never_creates_a_jkg_object` | 真实发出 `GET /health`、`GET /api/v1/memories`、`POST /api/v1/memories`、再次 `GET /api/v1/memories`，之后临时库无 JKG 对象。`POST` 是 JME 的正常写路径，不属于 JKG 写入 |

### 5.2 附加覆盖（超出任务书 17 项）

以下测试不对应任务书 §八 的编号，列出它们是为了说明安装器其余的保护机制。

| 附加覆盖 | 对应测试 | 验证内容 |
|---|---|---|
| DDL 计划与钉死摘要 | `test_plan_is_exactly_the_canonical_three_tables_and_nine_indexes`；`test_pinned_digest_matches_the_canonical_source`；`test_tampered_canonical_ddl_is_refused_by_the_pinned_digest`（2 例）；`test_plan_refuses_any_missing_canonical_statement` | 计划为 12 条语句；摘要与 `schema.py` 规范文本一致；篡改 CHECK 或默认值后 `JKG-INST-010` |
| 同名外部对象与 CHECK 篡改 | `test_external_index_with_jkg_name_is_a_conflict`；`test_check_constraint_mismatch_is_a_conflict` | 外部同名索引、CHECK 文本不一致均断言 `JKG-INST-008`（前者另断言五路不变） |
| 锁占用 | `test_lock_held_by_another_writer_is_refused_without_changes` | 另一连接持有 `BEGIN IMMEDIATE` 时断言 `JKG-INST-013`、退出码 2，五路不变 |
| 锁前竞态重新分类 | `test_state_changed_before_the_lock_is_reclassified_under_the_lock` | 锁前另一写入者已完整安装，报告 `ALREADY_INSTALLED`，JKG 对象仍为 15 个 |
| 事务内手动 COMMIT 与提交后 JME 变化 | `test_hook_that_commits_is_reported_as_unknown_state_not_rollback`；`test_jme_row_changed_after_commit_is_reported_as_unknown_state` | 事务在安装器内部结束时报告 `UNKNOWN_STATE`（`JKG-INST-030`，退出码 4）；提交后 JME 行变化同样报告 `UNKNOWN_STATE` |
| 备份 | `test_backup_restore_drill_round_trips_to_pre_install_state`；`test_backup_failure_leaves_database_untouched`；`test_backup_directory_inside_data_directory_is_refused` | 清单 SHA-256 与副本一致；副本指纹与安装前一致；备份失败（`JKG-INST-012`）不改库；备份目录位于 `data` 内被拒绝（`JKG-INST-001`） |
| 路径守卫 | `test_production_path_is_refused_before_any_io`；`test_unsupported_path_forms_are_refused_before_any_io`（3 例）；`test_traversal_into_data_directory_is_refused_before_any_io`；`test_hard_link_to_a_production_database_is_refused`；`test_hard_link_swapped_in_before_the_lock_is_refused_at_the_recheck`；`test_real_database_override_requires_non_empty_approval` | 生产路径与不支持的路径形式在任何连接之前被拒绝（`JKG-INST-001`、`JKG-INST-014`）；硬链接在锁前被替换后于复检时拒绝；覆盖必须给出非空审批编号（`JKG-INST-011`） |
| 文件与文件名 | `test_missing_file_is_refused_and_not_created`；`test_non_sqlite_file_is_refused_and_untouched`；`test_corrupt_body_after_sqlite_header_is_reported_not_raised`；`test_percent_and_hash_in_file_names_are_read_exactly` | 不存在（`JKG-INST-002`）、非 SQLite（`JKG-INST-003`）、损坏内容（`JKG-INST-004`）均不改动文件；`%`、`#`、空格按原样读取 |
| JME 指纹覆盖范围 | `test_fingerprint_covers_every_jme_table` | 指纹包含 `memory_records`、`memory_candidates`、`system_settings`、`schema_migrations`、`memory_audit_logs` |
| 只读默认与命令行 | `test_inspect_mode_is_the_default_and_writes_nothing`；`test_cli_reports_refusal_as_json_with_exit_code_two` | 默认 `inspect` 不写入；命令行拒绝时输出 JSON 且退出码为 2 |

> 注：`test_structure_verification_failure_rolls_back` 注入的是 JKG 命名的索引，因此归入第 10 项，没有归入第 15 项（第 15 项只使用 JME 对象的改动）。

---

## 6. 安装器安全机制

以下机制均在本轮前已存在，本轮只补测试，未改动实现（见 `jme/scripts/upgrade_to_jkg.py` 文件头与 Runbook §1–§5）：

- **显式入口**：仅 `main()` 可通过 `--mode install` 写入；`--mode` 默认 `inspect`（只读）。
- **DDL 来源与钉死**：DDL 只来自 `app.jkg.schema.JKG_SCHEMA_STATEMENTS`，规范文本 SHA-256 与 `EXPECTED_PLAN_SHA256` 不一致即拒绝。
- **白名单**：每条语句必须是 `CREATE ... IF NOT EXISTS`，对象名限定在 3 表 + 9 索引内，禁止分号、注释、DDL/DML 关键字。
- **路径守卫**：UNC、扩展路径（`\\?\`）、设备路径、`//` 形式一律拒绝；解析后位于 `jme/data` 内（字符串、祖先身份或硬链接）默认拒绝；覆盖需同时给出 `--allow-real-database` 与非空 `--approval-ref`（本轮未使用）。
- **前置检查**：文件存在、SQLite 头、`integrity_check = ok`、JME 表与列、`schema_migrations` 恰为 1..6。
- **状态分类**：ABSENT（安装）、INSTALLED（无操作）、其他全部拒绝，不修补。
- **单事务**：`BEGIN IMMEDIATE`；锁后重新分类；DDL 与校验在同一事务内；任何失败回滚。
- **指纹**：JME 全表全行、非 JKG 的 schema 对象（含触发器）、外键违例数，事务内与提交后各校验一次。
- **提交后复核**：新的只读连接重新分类与指纹比对；不一致报告为 `UNKNOWN_STATE`（退出码 4）。
- **可选备份**：SQLite backup API，SHA-256 manifest，备份指纹与源库一致后才继续。

---

## 7. 数据完整性验证结果

以下结论来自测试断言（见 §5 的测试名），本报告不引用哈希的具体取值。

- **成功安装**：`memory_records` 与 `memory_candidates` 的行数与有序行 SHA-256 在安装前后相等；种子行 `seed-mem`（内容 `真实记忆内容-零写入验证`）与 `seed-cand`（内容 `真实候选内容`）安装后可读且内容未变。测试先断言两表各 1 行。
- **拒绝安装**（部分 JKG 对象，`JKG-INST-006`）：两表哈希与行数不变，种子内容不变。
- **回滚**（第 5 条 DDL 注入失败，`JKG-INST-020`）：两表哈希与行数不变，无 JKG 对象残留，种子内容不变。
- **空库**：两表安装前后均为 0 行。版本键写入 `'1'`。JME 指纹（不含版本键行）安装前后一致，即除版本键外没有 JME 行变化（`test_fresh_install_on_v6_database_builds_exact_structure` 断言指纹前后一致；空库测试本身不断言指纹）。
- **非 JME SQLite**：文件 SHA-256 不变；`p0_capture_five_way`（主库、WAL、SHM、sqlite_master、逐表计数、目录清单、token 文件）前后一致。
- **API 与启动**：请求前后 JKG 对象集合为空；`POST /api/v1/memories` 会向临时库写入一条记忆，这是 JME 的正常写路径，不属于 JKG 写入。

---

## 8. 未完成事项

- **未对真实库 `jme/data/jme.db` 本体执行安装。** 该文件从未被写入：mtime 保持 `2026-11-19 19:36:23`，仍无任何 jkg 对象，`schema_migrations` 最大值为 6。安装与校验均在用 SQLite backup API 从其生成的临时副本上执行（§4.5），临时目录事后已删除。
- 面向真实库本体的安装与恢复演练仍需独立授权，本轮未执行。
- 未开放任何 API 路由或 UI；JKG 查询服务仍只在代码层面存在。
- 逻辑停用机制仍为**暂缓**：`system_settings['jkg.enabled']` 无读取方（见 Runbook §5.4）。
- `ROLLBACK` 失败分支（`JKG-INST-022`）仍只有代码路径，没有注入测试。
- 多进程并发写入未测试；锁测试为单进程双连接。
- §5.1 的 17 项编号与文字取自用户提供的任务书 §八原文；每个映射均已对照测试源码核对，但独立审计仍需对照任务书原件签收。
- 文档项的覆盖状态：任务书要求的安装成功判定、半安装状态处理、事务性 DDL 实证说明三项已分别成文于 Runbook §3.1、§5.5、§5.1，不再属未完成。
- 独立审计未执行（用户决定跳过；本轮为主代理验收，不是独立审计）。
- 全新解释器导入用例使单用例耗时增加约 2 秒（实测 1.9s）；全量仍远低于超时。
- 未提交（commit）、未推送。

---

## 9. 风险说明

1. **空库解释是测试固定的 fail-closed 决策。** 零行的完整 v6 库被接受，没有 JME 表的 SQLite 被拒绝。这一决策未经独立审计确认；真实库若形态不同，仍需按 Runbook §7 的前提执行。
2. **API 测试依赖测试专用开关。** `settings` fixture 设置了 `direct_write_enabled=True`，因此 `POST /api/v1/memories` 在测试中成功。生产默认关闭该开关，测试结论不能直接外推到生产默认配置。
3. **运行时证明范围有限。** `test_lifespan_and_reimport_cache_hit_create_no_jkg_object` 的 `import` 是缓存命中，只证明缓存命中无副作用；全新解释器的保证由 `test_fresh_interpreter_import_creates_no_jkg_object` 用真实子进程承担。迁移运行器只有静态检查。详见 Runbook §9「测试边界」。
4. **memory 表哈希的定义。** 哈希为每行 `repr(tuple(row))` 加换行后的有序 SHA-256，依赖 SQLite 返回值的 `repr` 稳定，且依赖 `ORDER BY rowid`（当前两表有 rowid，测试通过）。
5. **环境差异。** 本轮在 macOS 上运行；Test Report 中 R1–R7 记录的是 Windows 环境（`FASTEMBED_CACHE_PATH` 设为 `D:/JarvisAI/jme/data/models`）。INT-00 文档提示默认 FastEmbed 缓存下可能出现 1 个跳过；本轮未设置该变量，实测跳过为 0。两种环境的结果未交叉核对。
6. **计数来源。** 1573 基线仍未在 d012230 上核实，本报告沿用该口径并已注明。
7. **覆盖矩阵的编号。** 17 项编号取自用户提供的任务书 §八原文，审计时仍需对照任务书原件确认措辞一致。
