# 第二阶段本机生产落地与收官报告（STAGE2-PROD-LANDING-01）

- 日期：2026-11-22
- 仓库：`D:\JarvisAI`，分支 `main`
- 起始基线：`d941da8dad8b914c8378104a70cd6b5ec685f647`
- 执行方式：单代理串行，按用户授权执行
- 用户授权范围：启动本机 8777 生产服务；JKG 陈旧节点可逆软失效（先演练后执行）；历史 Qdrant 孤儿向量一次安全对账
- 用户追加指示（本次收官）：执行上一步提出的三项待决事项（停止 8777、补建 PENDING 向量索引、提交并推送两份报告）

---

## 0. 结论

| 项 | 结果 |
|---|---|
| 生产库备份 | 完成，`integrity_check=ok`，schema v6，`memory_records=184` |
| 本机 8777 服务 | 启动后 `/health`=200，收官时已按指示停止，端口已关闭 |
| JKG 陈旧节点软失效 | 完成，12 个 v1 遗留节点 `INVALID`，ACTIVE 节点列表为空 |
| Qdrant 历史孤儿对账 | 完成，孤儿 4 → 0 |
| 8 条 PENDING 向量补建 | 完成，全部 `INDEXED`，一致性复核通过 |
| `memory_records` 损失 | 0（184 → 184） |
| 报告提交 | 两份报告已提交推送（`77f41ac`）；本报告未提交，见第 8 节 |

---

## 1. 红线遵守

| 红线 | 遵守情况 |
|---|---|
| 先备份再写操作 | 遵守。写操作前已生成 `jme.db` 一致性备份及冷拷贝；写 Qdrant 前已备份 Qdrant 目录 |
| 零密钥泄露 | 遵守。`.jme_token` 仅作为请求头在内存中使用，未在终端或报告中打印；已做 token 明文命中检查（0 命中） |
| 零 DDL / 零改源码 | 遵守。未修改仓库代码、配置、`jme/app/database/`，未执行 DDL |
| 不触碰无关未提交文件 | 遵守。`deliverables/reports/JARVISAI-PROJECT-STRUCTURE-REPORT-2026-11-20.md`（M）与 `.opencode/`（??）未纳入任何 add/commit |

---

## 2. 备份

| 备份 | 路径 | 说明 |
|---|---|---|
| 一致性快照 | `jme\data\backups\jme_pre_stage2_close_20261122_111553.db` | 由 `scripts/backup_db.py` 生成；`integrity=ok`，schema v6；counts：`schema_migrations=6`、`system_settings=27`、`memory_records=184`、`memory_sources=2`、`memory_audit_logs=471` |
| 冷拷贝 | `jme\data\backups\jme_pre_stage2_close_20261122_111553_coldcopy.db` 及同名 `-wal`、`-shm` | 写操作前对 `jme.db` / `-wal` / `-shm` 三件套的字节拷贝 |
| Qdrant 目录 | `jme\data\backups\qdrant_pre_pending_index_20261122_111553\` | 含 `meta.json` 与 `collection\memories\storage.sqlite`（897,024 字节）；排除了 `.lock` |

说明：`backups/` 已被 `jme/.gitignore` 忽略。

---

## 3. 本机 8777 服务

- 启动方式：`D:\JarvisAI\jme\.venv\Scripts\python.exe -m app`，后台隐藏窗口，`FASTEMBED_CACHE_PATH=D:\JarvisAI\jme\data\models`，未设置 `JME_LAN_TEST`，监听 `127.0.0.1:8777`。
- 未使用 `scripts/start.ps1`，因为该脚本每次启动都会执行 `pip install`。
- 健康检查：`/health`=200。日志无 ERROR / Traceback。
- 日志：`jme\data\jme-prod-stage2.out.log`、`jme\data\jme-prod-stage2.err.log`。
- 进程：启动器 PID 与 uvicorn 子进程 PID 不同，`jme\data\jme-prod-stage2.pid` 记录的是最后一次启动的启动器 PID。
- 收官：已停止进程树，`8777` 端口关闭。

---

## 4. JKG 陈旧节点软失效

### 4.1 演练（`dry_run=true`）

- 接口：`POST /api/v1/jkg/sync/reconcile-stale-nodes?dry_run=true&limit=1000&offset=0`
- 只需一页：`scanned_nodes=12`，`scanned_total=12`，`truncated=false`，`next_offset=null`。
- 拟失效节点 12 个，`skipped` 各项均为 0（`no_evaluable_source=0`、`still_produced=0`、`extraction_failed=0`、`edges_truncated=0`）。
- 候选节点与测试夹具 `V1_GARBAGE` 记录的 12 条 `jkg-rules/1` 遗留节点逐一对应，例如"用户""用户在物流快运行业""JarvisAI 2.0 当前交付范围"等。未发现合法人物或项目核心节点，符合执行条件。
- 演练结果保存于 `<HOME>\AppData\Local\Temp\opencode\stage2_prod\dryrun.json`。

### 4.2 执行前复核

- 再次演练，候选 ID 集合与首次一致（`RECHECK_SAME_SET=True`，12 个）。

### 4.3 执行（`dry_run=false`）

- 单页完成：`wrote=true`，`nodes_invalidated=12`，`edges_invalidated` 返回 12 个条目（去重后 6 条唯一边）。
- 执行结果保存于 `<HOME>\AppData\Local\Temp\opencode\stage2_prod\apply.json`。

### 4.4 执行后核验

| 检查 | 结果 |
|---|---|
| `GET /jkg/overview` counts | `nodes=12`，`active_nodes=0`，`invalid_nodes=12`，`edges=6`，`sources=6` |
| `GET /jkg/nodes?status=ACTIVE` | `total=0`，无报错 |
| `GET /jkg/nodes?status=INVALID` | `total=12` |
| 默认 `GET /jkg/nodes`（不带 status） | `total=12`，与后端"节点永不隐藏"契约一致 |
| `jkg_nodes` 状态表 | `INVALID: 12` |
| `jkg_edges` 状态表 | `INVALID: 6` |
| `jkg_edge_sources` | `6` |

**注意**：ACTIVE 节点现为 0。当前规则对这 12 条记忆都不产出节点，因此图谱暂时为空，直到新记忆被抽取。这是预期结果，不是故障。

---

## 5. Qdrant 历史孤儿对账

### 5.1 对账前

- `GET /api/v1/memories/index/consistency`：`is_consistent=false`，`sqlite_active_count=172`，`qdrant_points_count=168`，`missing_in_qdrant=8`，`orphans_in_qdrant=4`。
- 4 个孤儿经只读查询核对，全部为 `status=MERGED`、`vector_status=INDEXED`，与 C-1 漏同步形态一致。
- 8 个缺失记录为 `ACTIVE/PENDING`，即没有对应向量点，不属于孤儿。

### 5.2 对账执行

- 接口：`POST /api/v1/memories/index/reconcile`（经运行中的服务调用，未直接打开 Qdrant，避免与服务的文件锁冲突）。
- 返回：`checked=12`，`marked_removed=7`，`deleted_points=4`。
- 该接口只处理非 ACTIVE 记录：删除其向量点，并把 `vector_status` 置为 `REMOVED`。它不修改 `status`，也不删除任何行。

### 5.3 对账后

| 检查 | 之前 | 之后 |
|---|---|---|
| 孤儿 | 4 | **0** |
| Qdrant 点数 | 168 | 164 |
| 缺失（ACTIVE 无点） | 8 | 8（留待第 6 节处理） |
| `memory_records` 总数 | 184 | 184 |
| 状态/向量分布 | `ACTIVE/INDEXED` 164、`ACTIVE/PENDING` 8、`DELETED/REMOVED` 5、`MERGED/INDEXED` 4、`MERGED/PENDING` 3 | `ACTIVE/INDEXED` 164、`ACTIVE/PENDING` 8、`DELETED/REMOVED` 5、`MERGED/REMOVED` 7 |

---

## 6. 8 条 PENDING 向量补建

### 6.1 方式选择

- 没有使用 `POST /index/rebuild`（即 `rebuild_index`）。该方法先调用 `recreate_collection`，会清空并重新嵌入全部 172 条 ACTIVE 记录，影响范围远大于"安全对账"的授权。
- 改为对 8 个 ID 逐条调用应用自身的 `MemoryService._index_record_safely`，即应用原有的增量索引路径。
- 执行脚本位于仓库外：`<HOME>\AppData\Local\Temp\opencode\stage2_prod\index_pending.py`。脚本只调用上述方法和读取，未调用 `recreate_collection`。
- 写入前预检：`embedding_available=True`，`vector_store_ready=True`。两项任一为假则不写入。

### 6.2 执行结果

8 条全部 `vector_status_after=INDEXED`：

- `15bdf58c`、`6a906566`、`828ba10c`、`870bf65c`、`af4dae91`、`c1ad14ac`、`e829d4fa`、`f6ec798e`

### 6.3 注意

这 8 条的内容包括用户档案信息（如姓名与出生日期）。依据项目规则 #27，个人信息暴露在记忆概览与上下文中属于非阻断项，因此照常索引；凭据类内容不在这 8 条之中。

---

## 7. 收官核验

- 8777 启动后复核一致性（服务已重启，仅用于复核）：

  | 字段 | 值 |
  |---|---|
  | `is_consistent` | **true** |
  | `sqlite_active_count` | 172 |
  | `qdrant_points_count` | 172 |
  | `missing_in_qdrant` | 0 |
  | `orphans_in_qdrant` | 0 |

- JKG：`nodes=12`，`active_nodes=0`，`invalid_nodes=12`，`edges=6`，`sources=6`，与第 4 节一致。
- `memory_records`：184（备份时为 184，收官时为 184，零损失）。
- 状态分布：`ACTIVE/INDEXED` 172、`DELETED/REMOVED` 5、`MERGED/REMOVED` 7。
- 收官时停止服务，端口 8777 已关闭。

---

## 8. Git 状态

- 报告提交：`77f41ac`（`docs:`）包含两份报告：`deliverables/reports/JARVIS-QWEN4MAX-INCREMENTAL-AUDIT-2026-11-22.md` 与 `docs/04-开发记录/STAGE2-P1-CLOSURE-01/`。已推送，`HEAD = origin/main = 77f41ac`。
- 本报告（`docs/04-开发记录/STAGE2-PROD-LANDING-01/`）为新增文件，**尚未提交**。
- 当前残留（先于本任务存在，未纳入提交）：
  - `M deliverables/reports/JARVISAI-PROJECT-STRUCTURE-REPORT-2026-11-20.md`
  - `?? .opencode/`

---

## 9. 过程中遇到的问题与处理

| 问题 | 处理 |
|---|---|
| 服务运行时复制 Qdrant 目录，遇到 `.lock` 被占用，备份不完整 | 停服后删除不完整备份，重新拷贝（排除 `.lock`） |
| `git grep` 参数顺序导致报错，扫描结果无效 | 改用 `Select-String` 重扫，结果为 1 命中，经人工确认是报告中引用的扫描正则本身，非凭据 |
| PowerShell 5.1 的 `Invoke-RestMethod` 对无 charset 的 JSON 按 Latin-1 解码，中文显示为乱码 | 改用 `RawContentStream` 按 UTF-8 解码后核对名称；数据本身正确 |
| 演练/执行返回的 `edges_invalidated` 同一条边出现两次 | 数据库状态正确（6 条唯一边 `INVALID`）。属于报告层的重复，未改代码，建议后续在服务层去重 |

---

## 10. 遗留事项与建议

1. **图谱为空**：12 条旧节点已全部失效，当前没有 ACTIVE 节点。新记忆被抽取后会重新产生节点。
2. **edges_invalidated 去重**：报告层重复，建议后续在 `reconcile_stale_nodes` 中去重。
3. **8777 的重新启动**：如需再次对外提供服务，使用上面第 3 节的启动方式，并先备份（当前备份仍有效）。
4. **本报告的提交**：本报告未提交，需要的话可单独作为 `docs:` 提交并推送。
