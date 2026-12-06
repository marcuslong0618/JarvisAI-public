# JarvisAI 2.0.1 本次更新报告

> 范围：设置页改版、账户接口预留、关于页（开源版）、应用图标替换。
> 依据：`git status` / `git diff --stat` 实际输出，未运行真机或模拟器。

## 1. 变更总览

| 类别 | 文件 | 说明 |
|---|---|---|
| 版本 | `app.json`、`package.json` | 版本 1.0.0 → 2.0.1 |
| 设置页 | `app/(tabs)/settings.tsx` | 按截图重排，新增账户卡与退出登录 |
| 路由 | `app/_layout.tsx` | 注册 `account`、`register`、`users` 二级页面 |
| 关于页 | `src/features/about/AboutScreen.tsx` | 显示版本、构建类型、作者、开源地址、商业版联系 |
| 署名常量 | `src/constants/projectInfo.ts`（新增） | 只读常量，`Object.freeze` |
| 账户（预留） | `src/services/auth/authClient.ts`（新增） | 接口占位，全部返回「未配置」 |
| 账户状态 | `src/stores/authStore.ts`（新增） | 登录态，token 存 SecureStore |
| 二级页面 | `app/account.tsx`、`app/register.tsx`、`app/users.tsx`（新增） | 账户与安全、注册、用户管理 |
| 图标 | `assets/*.png`（6 个） | 替换为新 logo |
| 测试 | `tests/unit/aboutScreen.test.tsx`、`tests/unit/settingsScreen.test.tsx` | 断言更新为新结构 |

备份：旧图标在 `assets/_backup_logo_20261204_102353/`（未纳入版本控制）。

## 2. 设置页

按截图结构分组：

1. 账户卡（头像、名称、ID）
2. 账户与安全 / 权限管理
3. 通知设置 / 外观与主题（行内分段控件：跟随系统、浅色、深色）/ 语言设置
4. 成本控制设置 / 记忆管理 / 关于 JarvisAI / 帮助与支持 / 开源许可
5. 人格、Provider、知识图谱、联网搜索
6. 退出登录（仅登录后显示）
7. 高级：破甲模式、隐私说明、JME 设置、PC Bridge

**与截图的差异**

- 未登录时账户卡显示「未登录」，不显示截图中的 `Jarvis / user_001`，避免伪造账号。
- 「通知设置」「帮助与支持」显示「未配置」，没有对应页面。
- 「记忆管理」跳转到 `/(tabs)/memory`，「成本控制设置」跳转到 `/(tabs)/budget`。

## 3. 账户接口（预留）

- `authClient` 的所有方法（注册、登录、登出、查询用户、改角色、删除用户）都抛出 `NOT_CONFIGURED`。
- 界面会显示「账户服务尚未配置」，不会创建本地假账号。
- token 只写入 SecureStore，不写日志。
- 接入真实后端时只需替换 `authClient.ts` 内的实现，界面与 store 不需要改动。

## 4. 关于页（开源版）

| 字段 | 值 |
|---|---|
| 应用版本 | 2.0.1 |
| 构建类型 | 开源版 |
| 作者 | Marcuslong0618 |
| 开源地址 | https://github.com/marcuslong0618/JarvisAI-public（可点击） |
| 许可证 | Apache-2.0 |
| 商业版咨询 | marcuslong@qq.com（点击发邮件） |

字段来自 `src/constants/projectInfo.ts`，版本号不再读取运行时元数据。

**未实现**：需求中的「修改作者或地址后项目无法运行」。Apache-2.0 允许修改与再分发，附加此类限制会伤害下游用户，因此改为醒目展示署名与商业联系方式。

## 5. 图标

| 文件 | 尺寸 | 说明 |
|---|---|---|
| `icon.png` | 1024×1024 | RGB 无 alpha，符合 App Store 要求（iOS 实际使用） |
| `favicon.png` | 48×48 | Web |
| `splash-icon.png` | 512×512 | 启动页，白底 |
| `android-icon-foreground.png` | 432×432 | 透明底 logo，84% 像素透明 |
| `android-icon-monochrome.png` | 432×432 | 白色剪影 |
| `android-icon-background.png` | 432×432 | 纯白 |

Android 背景为白色，而 `app.json` 中 `adaptiveIcon.backgroundColor` 为深色 `#0a0a0f`，两者未统一，需要你决定。

## 6. 验证

| 项目 | 结果 |
|---|---|
| `npx tsc --noEmit` | 通过（exit 0） |
| `tests/unit/settingsScreen.test.tsx` | 2/2 通过 |
| `tests/unit/aboutScreen.test.tsx` | 6/6 通过 |
| `tests/unit/jmeSettingsSection.test.tsx` | 1 个失败，在未改动的 HEAD 上同样失败，属原有问题 |
| Metro 开发服务器 | 运行中，`http://localhost:8081/status` 返回 `packager-status:running` |
| 真机 / 模拟器视觉检查 | **NOT RUN** |
| 原生构建（`expo run:ios` / EAS） | **NOT RUN** |

## 7. 已知问题与待办

1. **Expo Go 不显示新图标**：图标在原生构建时烘焙，需 `npx expo run:ios` 或 EAS 构建。
2. **iOS bundle ID 仍是占位值** `com.example.jarvisai`，提交 App Store 前必须修改。
3. **Android 自适应背景色不一致**：图标白色、配置深色。
4. **版本号三处维护**：`projectInfo.ts`、`app.json`、`package.json`，建议合并为单一来源。
5. **账户后端未接入**：注册、登录、用户管理均为占位。
6. **`jmeSettingsSection` 测试原有失败**，未修复。
7. **误写副本待清理**：`<HOME>\JarvisAI-public` 中可能仍有早先误写的 auth 文件，需手动删除。

## 8. 回滚

```powershell
cd D:\JarvisAI-private\JarvisAI-public
git checkout -- app.json package.json app/_layout.tsx "app/(tabs)/settings.tsx" src/features/about/AboutScreen.tsx tests/unit assets
Remove-Item app/account.tsx,app/register.tsx,app/users.tsx,src/constants/projectInfo.ts -Force
Remove-Item -Recurse src/services/auth,src/stores/authStore.ts -Force
```

图标回滚也可以直接从备份目录复制：

```powershell
Copy-Item "assets\_backup_logo_20261204_102353\*" assets\ -Force
```
