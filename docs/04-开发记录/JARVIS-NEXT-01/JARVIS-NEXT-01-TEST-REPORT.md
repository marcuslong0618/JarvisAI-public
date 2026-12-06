# JARVIS-NEXT-01 测试报告

> 任务：JARVIS-NEXT-01
> 日期：2026-11-18
> 基线 HEAD：`71311ede10b160865ffcd42d3e5117a524fde452`（分支 `main`）
> 说明：本轮没有删除、跳过或降低任何既有测试断言。Jest 的 4 个 skipped 与 1 个 skipped suite 均为任务前基线状态。

---

## 1. 测试结论

| 项目 | 任务前基线 | 任务后结果 | 变化 |
|---|---:|---:|---|
| TypeScript（`tsc --noEmit`） | 0 errors | **0 errors** | 无 |
| Jest 测试套件 | 74 passed / 1 skipped / 75 total | **78 passed / 1 skipped / 79 total** | +4 套件 |
| Jest 测试用例 | 521 passed / 4 skipped / 525 total | **548 passed / 4 skipped / 552 total** | **+27 passed** |
| 后端 pytest | 1083 passed / 0 failed / 0 skipped | **1085 passed / 0 failed / 0 skipped** | **+2 passed** |
| Expo iOS bundle（Metro export） | 未执行 | 见 §7 | — |
| iPhone 14 Pro 真机 | 未执行 | **未执行（无设备访问）** | — |

**结论：自动化回归通过；真机验收未完成，不能宣称真机 PASS。**

---

## 2. 任务前基线证据

### 2.1 TypeScript

命令：

```powershell
npx tsc --noEmit
```

结果：`TSC_EXIT=0`，无输出。

### 2.2 Jest

命令：

```powershell
npx jest --runInBand
```

结果：

```
Test Suites: 1 skipped, 74 passed, 74 of 75 total
Tests:       4 skipped, 521 passed, 525 total
Time:        28.589 s
```

日志：`deliverables/evidence/jarvis-next-01/_next01_jest_baseline.log`

### 2.3 后端 pytest

命令（项目虚拟环境）：

```powershell
cd jme
.\.venv\Scripts\python.exe -m pytest -q
```

结果：

```
[P0-03A GATE(plugin)] RESULT collected=1083 executed=1083 passed=1083 failed=0 skipped=0 collect_only=False
```

日志：`deliverables/evidence/jarvis-next-01/_next01_pytest_baseline.log`

> P0 门禁禁止子集运行；基线使用全量 pytest。

---

## 3. 任务后结果

### 3.1 TypeScript

```powershell
npx tsc --noEmit
```

结果：`TSC_EXIT=0`，0 errors。

### 3.2 Jest 全量

```powershell
npx jest --runInBand --silent
```

结果：

```
Test Suites: 1 skipped, 78 passed, 78 of 79 total
Tests:       4 skipped, 548 passed, 552 total
Time:        23.56 s
```

日志：`deliverables/evidence/jarvis-next-01/jest-final2.log`

### 3.3 后端全量

```powershell
cd jme
.\.venv\Scripts\python.exe -m pytest -q
```

结果：

```
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0
[P0-03A GATE(plugin)] RESULT collected=1085 executed=1085 passed=1085 failed=0 skipped=0 collect_only=False
```

日志：`deliverables/evidence/jarvis-next-01/_next01_pytest_after1.log`

新增 2 个安全回归用例：

1. `test_review_requires_api_token`：无 Token 调用审核接口返回 401，提案保持 PENDING。
2. `test_human_like_actor_is_only_a_claim_not_verified_identity`：
   - `actor="administrator"` 只作为 `client_actor_claim` 保存；
   - 审计 `actor` 是服务端 `svc:jmr-review-bridge`；
   - `authentication_level=API_TOKEN_SHARED`；
   - `authorization_verification_result=NOT_VERIFIED`。

---

## 4. 新增 / 更新的前端测试

| 文件 | 用例数 | 覆盖 |
|---|---:|---|
| `tests/unit/appInfo.test.ts` | 5 | 版本/ Build 动态读取；版本变化；缺失显示“未提供”；Expo Go/Dev Client/Standalone/Web 区分；SDK 依赖回退 |
| `tests/unit/aboutScreen.test.tsx` | 6 | 关于页渲染；版本与 Build 变化；未知状态；许可证入口；package.json / Expo SDK 区分 |
| `tests/unit/licensesScreen.test.tsx` | 3 | 19 个直接依赖；真实版本/许可证；许可证全文；无全文时如实说明 |
| `tests/unit/jmrWorkspace.test.tsx` | 9 | 真实概览/维护状态/历史；待确认差异；详情双方原文；确认与忽略二次确认；筛选；JMR 不可用；空状态；高级工具；深色主题 |
| `tests/unit/memoryScreen.test.tsx` | 10 | 更新“整理”Tab 名称；整理中心委派；既有记忆列表/搜索/编辑/两步遗忘/错误/刷新 |
| `tests/unit/memoryCareModel.test.ts` | 10 | 计数/维护状态/历史状态/审批影响/快照解析/相对时间/ID 区分 |
| `tests/unit/settingsScreen.test.tsx` | 2 | 主题切换；关于入口跳转 `/about` 与动态版本 |

### 4.1 关键断言

- JMR 中心不得显示演示数字：`expect(screen.queryByText(/演示数据/)).toBeNull()`。
- 待确认差异必须来自真实提案：卡片标题为“记忆差异 1 条”，点击调用 `loadDetail('proposal-1')`。
- 审核必须二次确认：点击“保留现状，结束检查”后出现“结束本次检查？”，确认后才调用 `review('proposal-1','approve','')`。
- 忽略必须说明影响：确认框写明“不会改写、合并或删除任何记忆”。
- JMR 不可用时不得显示“没有待确认的差异”空成功态。
- 关于页版本变化：`1.2.3/42` → `2.0.0/7` → `3.1.4/108` 分别渲染，证明没有硬编码。
- 许可证覆盖真实安装包：遍历 `THIRD_PARTY_LICENSES` 逐个断言名称存在；`react@19.3.0` 显示 MIT 全文；`expo-router` 无全文时显示“未随包提供许可证全文”。
- 深色主题下关键内容仍渲染。

---

## 5. 62 条历史提案分析验证

| 验证项 | 结果 |
|---|---|
| CSV 行数 | **62** |
| 唯一提案 ID | **62** |
| 全部为 PENDING | 是 |
| 规则分布 | CONFLICT 61 / STATUS_CHANGE 1 |
| 分类分布 | 真实冲突 1 / 重复表达 21 / 明确更新 0 / 不再可比 40 |
| 来源指纹重算一致 | 62 / 62 |
| 确定性 ID 重算一致 | 62 / 62 |
| 来源状态已变化（MERGED） | 9 |
| 分析前 `memory_records` | ACTIVE 171 / DELETED 5 / MERGED 7 |
| 分析后 `memory_records` | ACTIVE 171 / DELETED 5 / MERGED 7 |
| 分析前 `memory_corrections` | PENDING 62 / REJECTED 1 / RESOLVED 5 / VOID 1 |
| 分析后 `memory_corrections` | PENDING 62 / REJECTED 1 / RESOLVED 5 / VOID 1 |
| Schema 最大版本 | 6（前/后一致） |

验证脚本：`deliverables/analysis/tools/_next01_validate_csv.py`
日志/输出：任务记录；CSV 为 `JMR-HISTORICAL-62-DETAILS.csv`。

---

## 6. 后端回归与权限测试

### 6.1 全量回归

- 1085 passed，0 failed，0 skipped。
- 没有删除或改写既有测试断言。
- 既有 JMR 安全用例继续通过：
  - 通用 lifecycle 路由不能审核 JMR 行（409 `jmr_review_required`）；
  - 来源变化 → VOID + 409；
  - TTL 过期 → VOID + 409；
  - 非人类 actor → 403；
  - 重复审核不会创建第二条权威记忆。

### 6.2 权限边界

| 检查 | 结果 |
|---|---|
| `/api/v1/jmr/*` 是否全部要求 API Token | 是（`main.py` 路由级依赖 + 审核用例） |
| 无 Token 审核 | 401，提案保持 PENDING |
| `actor` 是否作为身份 | 否；只作为 claim，审计 `NOT_VERIFIED` |
| 是否可通过 UI 隐藏按钮绕过 | 否；服务端强制 Token 与审核桥接 |
| JMR 是否直接写 `memory_records` / `memory_candidates` | 否；只写三张派生表 |
| 审核是否绕过 LifecycleService | 否 |
| 重复审核是否二次写入 | 否（既有测试 + lifecycle PENDING 条件更新） |
| 审计是否完整 | 是（JMR_REVIEW + correction 级审计） |

### 6.3 已知未修复

- 共享 API Token 无法证明自然人身份（A 类风险，见总报告 §8）。
- `_revalidate` 与 LifecycleService 写入之间存在窄窗口 TOCTOU（B 类，NEXT01-B09）。

---

## 7. Expo bundle 冒烟

命令：

```powershell
npx expo export --platform ios --output-dir <temp>
```

结果：**成功**。

```
iOS Bundled 20322ms node_modules\expo-router\entry.js (1326 modules)
› ios bundles (1): _expo/static/js/ios/entry-*.hbc (3.4MB)
Exported: <HOME>\AppData\Local\Temp\opencode\jarvis-next-01-export
```

- 该步骤只证明 Metro 能解析模块与资源，不等于真机运行。
- 新增的 `/about`、`/licenses`、整理中心与许可证数据均被 iOS bundle 正常打包。


---

## 8. 真机测试

**未执行。** 当前执行环境为 Windows，未连接可操作的 iPhone 14 Pro；没有可用的 iOS 模拟器或设备自动化桥。

- 不能把历史 `JMR-DEVICE-TEST-01` / `JME-AUTO-GOVERNANCE-01` 的 PASS 当作当前 HEAD 的 PASS。
- 不能把 Jest 渲染测试当作真机视觉/滚动/键盘/手势验收。
- 真机验收清单见 `JARVIS-NEXT-01-DEVICE-ACCEPTANCE.md`，等待负责人在 iPhone 14 Pro 上执行。

---

## 9. 未覆盖与风险

1. **真机视觉与交互**：滚动、返回、键盘、深浅色切换、小屏布局未在设备上验证。
2. **真实网络异常**：Jest 只验证 store 的 phase/错误分支；未在设备上切断 Wi-Fi 验证。
3. **JMR 真实列表 62 条**：前端只在 mock 数据下验证；未连接真实后端做 UI 级 62 条分页验收。
4. **性能**：整理中心是 ScrollView + 10 条/页列表，未做 FPS/内存测量。
5. **可访问性**：关键控件有 `accessibilityRole/Label`，未做 VoiceOver 全流程。
6. **审核身份**：自动化只能证明“未验证身份被如实记录”，不能证明具体自然人。
7. **62 条处理效果**：本轮禁止处理，未验证 approve/reject 后的真实状态变化。
8. **Expo 版本读取**：`expo-application` 未安装，独立构建的精确原生版本仍可能不同（NEXT01-B03）。

---

## 10. 复现命令汇总

```powershell
# 前端
cd D:\JarvisAI
npx tsc --noEmit
npx jest --runInBand

# 后端（P0 门禁要求全量）
cd D:\JarvisAI\jme
.\.venv\Scripts\python.exe -m pytest -q

# 62 条只读分析（不会写数据库）
cd D:\JarvisAI
python deliverables\analysis\tools\_next01_extract_62.py
python deliverables\analysis\tools\_next01_build_reports.py
python deliverables\analysis\tools\_next01_validate_csv.py
```

---

## 11. 结论

- 自动化测试：**PASS**（TS 0 errors；Jest 548 passed；pytest 1085 passed）。
- 数据完整性：**PASS**（62 条 PENDING 不变；171 ACTIVE 不变；Schema v6 不变）。
- 权限边界：**PASS（有限制）**（Token 强制；身份未验证且如实记录；JMR 不越权写）。
- 真机验收：**NOT TESTED**。
- 总体：**CONDITIONAL PASS**，等待真机验收与负责人决策。

