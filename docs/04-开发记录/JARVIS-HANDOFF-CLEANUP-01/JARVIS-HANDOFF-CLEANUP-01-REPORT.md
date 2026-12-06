# JARVIS-HANDOFF-CLEANUP-01 执行报告

> 任务编号：JARVIS-HANDOFF-CLEANUP-01
> 执行日期：2026-11-20
> 代码基线：`main` @ `7f813cd`（执行前，与 `origin/main` 一致）
> 任务性质：文档整合 + 安全遗留处置。**未改业务代码、未改数据库结构、未 commit、未 push、未部署。**
> 授权来源：负责人 2026-11-20 对四项清单的「都干」指令。

---

## 0. 结论

四项全部完成。

| # | 事项 | 结果 |
|---|---|---|
| 1 | 交接文档合并 | 根 `DEVELOPMENT-HANDOFF.md` 重写为**唯一入口**；11-17 版移入归档并加「已归档」横幅；`docs/10-Agent交接/当前交接/` 目录消失 |
| 2 | README 刷新 | 日期、基线、测试数字、JMR 状态、成本状态全部更新；补 FastEmbed 环境说明与 A-01 警告；修 1 条坏链 |
| 3 | `TESTING-AND-QUALITY.md` | 新增 §2.0 当前基线（1546/1546、724/4），原 §2 降为 §2.1「11-17 历史记录」 |
| 4 | 安全遗留 | 两处密钥材料与全量备份移出仓库目录；**现役签名密钥已真正轮换**（`08645269cc82caa4` → `53184a35d83e5b90`） |

顺带修掉 32 条因目录重组而失效的相对链接。剩余 7 条是**有意保留**的（见 §6）。

---

## 1. 交接文档合并

### 1.1 问题

仓库里同时存在两份自称「当前最新」的交接文档，且内容互相矛盾：

| 文件 | 声明 | 实际 |
|---|---|---|
| 根 `DEVELOPMENT-HANDOFF.md` | 正文 11-17，顶部有「时效声明」 | 11-17 基线 |
| `docs/10-Agent交接/当前交接/DEVELOPMENT-HANDOFF.md` | 「**这是当前最新交接文档**」「根目录那份处于未提交修改状态」 | 根文件当时**已提交**，该声明自相矛盾；本文同样停在 `71311ed` |

两份都把「后端 998 / 995 / 3」当现状，而 11-20 实跑是 1546 / 1546 / 0。

### 1.2 处置

| 动作 | 文件 |
|---|---|
| 完全重写为 11-20 版 | `DEVELOPMENT-HANDOFF.md`（根，469 行） |
| `git mv` 到归档并加横幅 | `docs/09-历史归档/历史文档索引/DEVELOPMENT-HANDOFF-2026-11-17.md` |
| 删除空目录 | `docs/10-Agent交接/当前交接/` |
| 归档索引加「不再维护」说明 | `docs/09-历史归档/历史文档索引/README.md` |

归档版顶部新增一张**新旧结论对照表**，逐条列出失效项（HEAD、后端/前端数字、JMR 状态、JKG、成本 Tab、密钥轮换），避免后来者误用。

### 1.3 新交接文档结构变化

保留原骨架，但把结论更新到 11-20，并补上三条旧文档没有的事实：

1. **JMR 已完成六轮独立审计并 PASS**，不再是「未验收 / 无 HTTP / 无 UI」。
2. **A-05 新增**：`JarvisAI_2.zip` 内含现役 token 与现役密钥（见 §4）。
3. **§9 新增**：显式列出五份历史交接文件并标注「别再读」。

`docs/DOCUMENT_INDEX.md` 同步调整：09 归档 28 → 29，10 Agent交接 2 → 1，根 HANDOFF 状态由「历史快照」改为「当前」。

---

## 2. README 刷新

| 项 | 改前 | 改后 |
|---|---|---|
| 快照日期 | 2026-11-19 / `858935d` | 2026-11-20 / `7f813cd` |
| 后端 pytest | 1352 通过 / 0 失败 / 0 跳过 | **1546 收集 / 1546 通过 / 0 失败 / 0 跳过** |
| 前端 Jest | 724 / 4 / 0 | 724 / 4 / 0（核实一致，未变） |
| JMR 记忆反思 | 待验收 | **可用**（六轮审计 PASS） |
| 成本中心 | 可用（未提 UI） | 可用 + 注明成本 Tab 已展示流水（COST-UI-01） |
| 记忆页 | 未提 JMR | 补「JMR 反思工作区」 |
| 新增行 | — | `环境注意`：FastEmbed 缓存路径与门禁 exit 2 的关系 |
| 快速开始 | 无警告 | 顶部加 **A-01** 警告：新环境无受支持初始化路径 |
| 坏链 | `docs/JarvisAI-2.0-Authority-Spec.md` | `docs/01-架构设计/JarvisAI-2.0-Authority-Spec.md` |

测试命令也改了：原来只给 `pytest -q`，现在给两个入口 —— 推荐的 `scripts/run_tests.py`，以及带 `FASTEMBED_CACHE_PATH` 的 `pytest -q`。

---

## 3. `TESTING-AND-QUALITY.md`

原文 §2 标题是「本次实测结果（2026-11-17）」，里面的 998 / 995 / 3 与 465 / 2 / 4 是当日现场记录。**没有删改这些数字**，而是：

- 在 §2 之前插入 **§2.0 当前基线（2026-11-20 实跑）**，给出 1546/1546、67/67 安全专项、`safety=27/27 remediation=40/40`、724/4、70 个测试文件 / 1239 个 test 函数。
- 原 §2 标题改为 **§2.1 本次实测结果（2026-11-17 历史记录）**。
- §2.0 里补一段 FastEmbed 说明：`test_embedding.py::test_fastembed_real_onnx_generation` 在模型未缓存时 `skip`，而门禁把任何 skip 判为失败并 exit 2；模型实际在 `jme/data/models`，测试未传 `cache_dir`，fastembed 默认查 `%TEMP%/fastembed_cache`。设置 `FASTEMBED_CACHE_PATH` 后即 1546/1546。**这是环境性跳过，不是代码缺陷。**

这样历史可追溯，现状也不会被旧数字误导。

---

## 4. 安全遗留处置

### 4.1 先核实，再动手

在移动或轮换任何东西之前，先做只读核实。

| 核实项 | 方法 | 结果 |
|---|---|---|
| 泄露密钥是否等于现役密钥 | 对两个文件分别算 HMAC 指纹 | **不等**：泄露 `fa5ae172123ef01b`，现役 `08645269cc82caa4` |
| 泄露值是否出现在 Git 历史 | 遍历 1134 个 blob 搜原始字节 | **是**，1 处（`2d05c68:jme/.p1_grant_key`） |
| 现役值是否出现在 Git 历史 | 同上 | **否**，0 处 |
| 库内指纹由谁签发 | 用两把钥匙重算 12 条候选指纹 | **12/12 匹配现役**，0 匹配泄露值 |
| 仓库可见性 | `gh repo view` | **PRIVATE** |
| `grants` 表 | 只读查询 | **0 行**（无已签发 grant 可失效） |
| 文件时间 | `dir /tw` | 泄露副本 11-12 22:04；现役 11-16 10:04 |

**结论**：泄露值曾在 11-12 至 11-16 之间被当作运行密钥（`data_dir` 当时指向 `jme/`），之后配置修正到 `jme/data/` 并生成了新密钥。库内所有指纹都由新密钥签发，说明泄露值**从未签发过当前仍在使用的任何凭据**。但这不代表不用处理 —— 现役密钥本身曾躺在仓库根目录的 263 MB 备份 zip 里。

### 4.2 移出仓库

| 文件 | 大小 | 去向 |
|---|---|---|
| `JarvisAI_2.zip` | 275,662,714 B | `D:\JarvisAI-private\JarvisAI_2.zip` |
| `jme\.p1_grant_key`（泄露值） | 64 B | `D:\JarvisAI-private\leaked-p1-grant-key\jme-root.p1_grant_key` |
| `data\.jme_token`（根目录散落副本） | 43 B | `D:\JarvisAI-private\stray\data-root.jme_token` |

目标目录里有 `_README.txt` 记录来源、大小、sha256 前 16 位，并写明「不要拷回仓库」。**文件未删除**，负责人可自行决定后续销毁或加密归档。

`JarvisAI.zip`（152,974 B）**保留**：核实过 54 个条目全是 V1.0 前端快照，无 token、无密钥、无数据库。

### 4.3 密钥轮换

```
轮换前指纹  08645269cc82caa4
轮换后指纹  53184a35d83e5b90
密钥长度    64 hex 字符（32 字节）
写入方式    临时文件 + os.replace + chmod 0600
验证        用生产加载器 app.governance.key_material.load_grant_key 回读，指纹一致
```

轮换在服务停止状态下执行（执行前确认 `127.0.0.1:8777` 无监听、无 python 进程）。

**已知后果（诚实记录）**：轮换后库内 12 条 `content_fingerprint` 全部失配。这是 `fingerprint.py` 注释里写明的 fail-closed 行为 —— 「Rotating the P1 grant key invalidates existing fingerprints (fail-closed: stale approvals are refused, not silently accepted). Key rotation therefore requires re-scanning pending candidates.」

- 10 条 `APPROVED`：指纹只在审批时比对，已入库记忆不受影响。
- 2 条 `PENDING_AUTHORIZATION`（内容均为「我住在杭州」，`source_id` 为空，无关联记录）：本来就因 `SENSITIVE_PII` 授权未实现（003-C）而无法审批，轮换后错误码会从 `pii_authorization_required` 变成 `stale_content_fingerprint` —— 但 PII 检查在前（`approval_service.py:219`），实际仍返回 PII 错误。
- 代码里**没有**重算候选指纹的接口，只有 `legacy_rescan_required` 的报错分支。已登记为 `HANDOFF01-B01`。

**未做**：`grant_key_version` 未递增。理由：`grants` 表 0 行，没有需要失效的 grant；且该值只能靠环境变量设置，仓库无 `.env` 加载机制，写进代码等于制造一个没人会设的开关。这项留作可选加固。

**未做**：Git 历史改写。它会重写所有 commit hash，且已克隆的副本仍需各自处理，只能算补刀；且需要强制推送，属明显越权。

---

## 5. 链接修复

### 5.1 问题成因

`JARVIS-DOCS-CLASSIFICATION-01` 把文档从扁平目录按分类拆到 `00-项目总览/` … `10-Agent交接/`，但**没有改正文里的相对链接**。所有 `./DEVELOPMENT-HANDOFF.md`、`./SYSTEM-ARCHITECTURE.md` 这类同目录引用全部失效。

### 5.2 修复方式

用「文件名 → 唯一真实路径」索引重算相对路径，只在目标文件名在 `docs/` 下**唯一**时才改写，避免猜错。共改写 30 条，覆盖 14 个文件：

| 文件 | 修复数 |
|---|---|
| `docs/03-功能模块/Memory/MEMORY-SYSTEM.md` | 4 |
| `docs/01-架构设计/SYSTEM-ARCHITECTURE.md` | 4 |
| `docs/03-功能模块/Cost/COST-CENTER.md` | 3 |
| `docs/03-功能模块/Provider/AI-MODEL-ARCHITECTURE.md` | 3 |
| `docs/03-功能模块/iOS界面/IOS-UI-AND-INTERACTION.md` | 3 |
| 其余 9 个文件 | 各 1–2 |

### 5.3 前后对比（同一套判定函数，HEAD vs 工作区）

| 范围 | 修复前 | 修复后 |
|---|---|---|
| 当前有效文档（`09-历史归档/` 以外） | **42** | **7** |
| `09-历史归档/` | 63 | 65 |
| 合计 | **105** | **72** |

归档数从 63 涨到 65，是因为迁入的 11-17 交接文档自带 4 条旧链接，而归档索引头部重写又移除了 2 条 —— 两边相抵 +2。

当前有效文档剩下的 7 条**不是缺陷**：

- `docs/06-审核报告/独立审计/License-Audit.md` 6 条 —— 指向 `LICENSE`、`NOTICE.md`、`THIRD_PARTY_NOTICES.md`。这三个文件**确实不存在**，这正是该审计报告的结论本身。补上等于篡改审计记录。
- `docs/08-路线图/研究资料/Research-C-Proactive.md` 1 条 —— `/automation/cron-jobs` 是在引用 openclaw 仓库的站内路径，不是本地文件。

归档目录剩 65 条，已在归档索引顶部声明「链接不再维护」，并登记为 `HANDOFF01-B02`。

---

## 6. 改动文件清单

### 6.1 新增

| 文件 | 说明 |
|---|---|
| `docs/04-开发记录/JARVIS-HANDOFF-CLEANUP-01/JARVIS-HANDOFF-CLEANUP-01-REPORT.md` | 本报告 |

### 6.2 重写

| 文件 | 说明 |
|---|---|
| `DEVELOPMENT-HANDOFF.md` | 11-20 版，唯一交接入口 |

### 6.3 移动

| 从 | 到 | 方式 |
|---|---|---|
| `docs/10-Agent交接/当前交接/DEVELOPMENT-HANDOFF.md` | `docs/09-历史归档/历史文档索引/DEVELOPMENT-HANDOFF-2026-11-17.md` | `git mv` + 顶部加归档横幅 |

### 6.4 修改

| 文件 | 改动 |
|---|---|
| `README.md` | 日期/基线/测试数字/JMR/成本；A-01 警告；FastEmbed 说明；1 条链接 |
| `docs/02-技术规范/TESTING-AND-QUALITY.md` | 新增 §2.0；原 §2 → §2.1 |
| `docs/DOCUMENT_INDEX.md` | 归档计数、10 目录计数、根 HANDOFF 状态 |
| `docs/00-项目总览/PROJECT-OVERVIEW.md` | 基线 11-20；HANDOFF 链接 |
| `docs/07-决策记录/DEVELOPMENT-STANDARDS.md` | HANDOFF 路径 |
| `docs/09-历史归档/历史文档索引/README.md` | 顶部改为归档声明 |
| `SMALL-ISSUES-BACKLOG.md` | 更新 `JW03-B03`；新增 `HANDOFF01-B01/B02`；追加变更记录 |
| `JARVISAI_MASTER_STATUS.md` | 顶部加时效声明，指向根 HANDOFF（正文未改写） |
| 8 个分类文档 | 相对链接修复 |

### 6.5 仓库外（非 Git 改动）

| 路径 | 内容 |
|---|---|
| `D:\JarvisAI-private\` | 上述三个敏感文件 + `_README.txt` 清单 |

### 6.6 数据库

**零结构变更。** `MIGRATIONS` 仍为 `[1..6]`，`schema_version=6`。

唯一的数据变动是**密钥文件内容**（`jme/data/.p1_grant_key`），不是数据库。

---

## 7. 验证

### 7.1 已执行

| 检查 | 结果 |
|---|---|
| 敏感文件已离开仓库树 | `JarvisAI_2.zip` / `jme/.p1_grant_key` / `data/.jme_token` 均 `Test-Path = False` |
| 现役密钥仍在位 | `jme/data/.p1_grant_key` 与 `jme/data/.jme_token` 均存在 |
| 服务能加载新密钥 | 生产加载器返回 `53184a35d83e5b90`，与文件一致 |
| 泄露值不在新密钥里 | 指纹不同 |
| 仓库可见性 | `gh repo view` → `PRIVATE` |
| `grants` 表 | 0 行（无待失效 grant） |
| 坏链计数（有效文档 / 合计） | **42 → 7**；105 → 72 |
| 前端 `tsc --noEmit` | 退出码 **0** |
| 前端 Jest | **85 个套件通过 / 1 跳过**；**724 通过 / 4 跳过 / 0 失败**（86 个文件） |

### 7.2 后端全量回归（2026-11-20 07:0x）

```
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0
[P0-03A GATE(plugin)] RESULT collected=1546 executed=1546 passed=1546 failed=0 skipped=0
```

**1546 收集 / 1546 通过 / 0 失败 / 0 跳过**，与轮换前基线一致。

> 第一次跑门禁时失败过一次：`test_startup_safety.py::test_g4_session_guard_enabled_and_stable` 报告 `jme.db-shm` 的 mtime 变了（size 与 sha256 都没变）。原因是本任务在 pytest 运行期间用只读连接查了生产库，WAL 模式会更新 `-shm` 的 mtime。**停止并发访问后重跑，全绿。** 这不是代码问题，也说明门禁确实在监控生产库是否被扰动——这一条值得记住：跑门禁时不要同时查生产库。

---

## 8. 执行记录（命令可复现）

```powershell
# 1. 核实密钥归属（只读）
D:\JarvisAI\jme\.venv\Scripts\python.exe <probe>\fingerprint_probe.py
#   live 08645269cc82caa4 / leaked fa5ae172123ef01b / identical False

D:\JarvisAI\jme\.venv\Scripts\python.exe <probe>\verify_fingerprints.py
#   轮换前: matched by live key 12 / leaked 0 / neither 0

# 2. 移出敏感文件
D:\JarvisAI\jme\.venv\Scripts\python.exe <probe>\move_secrets.py

# 3. 轮换
D:\JarvisAI\jme\.venv\Scripts\python.exe <probe>\rotate_key.py
#   before 08645269cc82caa4 -> after 53184a35d83e5b90

# 4. 回归
cd D:\JarvisAI\jme
$env:FASTEMBED_CACHE_PATH="D:\JarvisAI\jme\data\models"
./.venv/Scripts/python.exe -m pytest -q

# 5. 前端
cd D:\JarvisAI
npx tsc --noEmit
npx jest --runInBand
```

`<probe>` = `<HOME>\AppData\Local\Temp\opencode\`（探针脚本未留在仓库）。

---

## 9. 未做 / 边界

| 项 | 原因 |
|---|---|
| Git 历史改写（`filter-repo`） | 重写全部 commit hash + 强制推送，需单独授权 |
| 递增 `grant_key_version` | `grants` 表 0 行；该值只能靠环境变量，仓库无 `.env` 加载 |
| 修复归档目录的 65 条链接 | 归档目录明确「不再维护」，修它没有收益 |
| 补 `LICENSE` / `NOTICE.md` | 那是审计结论，补文件等于篡改记录；且是否开源属负责人的决策 |
| 删除 `D:\JarvisAI-private\` | 里面是唯一备份，是否销毁由负责人决定 |
| commit / push | 按任务约定，等待负责人确认 |
| 业务代码、数据库结构 | 不在本次范围 |

---

## 10. 下一步建议

1. **确认 `D:\JarvisAI-private\` 的处置**：加密归档到云盘后删除，或直接删除（里面是 11-19 的全量快照 + 两把已作废的密钥）。
2. **决定是否递增 `grant_key_version`**：如果未来要签发 SignedGrant（003-C），建议届时直接以 2 起步。
3. **`HANDOFF01-B01`**：如果将来需要保留轮换前的候选，需一个受审计的「重算候选指纹」管理接口。
4. 本次改动如需入库，按 `feat:` / `docs:` 前缀提交，**不要**把 `D:\JarvisAI-private\` 里的任何文件加回来。
