# JarvisAI — 开发环境与构建

## 0. P1/T1.1 环境实测与版本锁定（2026-11-09）

> 本节为 P1/T1.1 的当前有效记录。下方第 1 节是早期记录，保留作历史，不再作为当前环境依据。
> 设备信息（iPhone 14 Pro / iOS 27.0.1 / Expo Go 58.0.5）来自用户确认；SDK 兼容性来自 App Store、Expo 官方 versions API 与 npm registry 的实际核验。**本阶段尚未完成真机项目运行测试，不能写成已通过。**

| 项目 | 实测/确认值 | 来源 | 说明 |
|---|---|---|---|
| 执行日期 | 2026-11-09 | 本机 | P1/T1.1 |
| 操作系统 | Windows 10 Pro 19045，64 位 | 本机 | — |
| Node.js | 24.19.0 | 本机 `node -v` | 满足 Expo 58 engines |
| npm | 11.17.0 | 本机 `npm -v` | — |
| Git | 2.55.0.windows.5 | 本机 `git --version` | 已初始化仓库，未提交 |
| Expo CLI | 58.1.19 | 本机 `npx expo --version` | 仅 CLI 版本，不是项目 SDK |
| iPhone | iPhone 14 Pro | 用户确认 | — |
| iOS | 27.0.1 | 用户确认 | — |
| Expo Go | 58.0.5 | 用户确认 + App Store 核验 | 支持 SDK 58 |
| 目标 SDK | Expo SDK 58 | 官方 versions API 核验后锁定 | — |
| expo | `~58.0.23` | npm registry / 官方模板 | 候选锁定版本 |
| React | 19.3.0 | 官方模板 | 模板声明值 |
| React Native | 0.88.1 | 官方模板 | 模板声明值 |
| TypeScript | `~6.0.3` | 官方模板 | 不手动升级到 npm 最新版 |
| expo-router | 58.0.30 | npm registry | SDK 58 兼容候选；正式安装以 `npx expo install` 解析为准 |
| Git 分支 | `main` | `git branch -m main` | 尚未提交 |

**版本锁定规则**：P1 锁定后不随意升级 SDK 或核心依赖；升级必须单独开任务并经用户确认。

### 0.1 T1.1 临时脚手架核验（2026-11-09）

- CLI：`create-expo-app@5.0.0`，模板 `blank-typescript`（`sdk-58`），npm 模板包 `expo-template-blank-typescript@58.0.32`。
- 模板实际声明：`expo ~58.0.23`、`expo-status-bar ~58.0.4`、`react 19.3.0`、`react-native 0.88.1`、`typescript ~6.0.3`、`@types/react ~19.3.0`。
- 模板未包含 `babel.config.js`、`node_modules`、`package-lock.json`、`README.md`；生成时使用了 `--no-install`，未安装任何依赖。
- 临时目录：`%TEMP%\jarvis-scaffold`；未复制到 `D:\JarvisAI`，未执行启动或真机测试。

### 0.2 T1.2 正式工程依赖锁定（2026-11-09）

- 正式工程已建立，`package.json` 与 `package-lock.json` 已生成；`main` 为 `expo-router/entry`。
- 实际版本：`expo 58.0.23`、`react 19.3.0`、`react-dom 19.3.0`、`react-native 0.88.1`、`expo-router 58.0.30`、`typescript 6.0.3`、`jest-expo 58.0.14`、`jest 30.5.2`、`@testing-library/react-native 14.1.0`。
- 其它 Expo 模块：`expo-linking 58.0.16`、`expo-constants 58.0.15`、`expo-status-bar 58.0.4`、`expo-symbols 58.0.4`、`expo-sqlite 58.0.15`、`expo-secure-store 58.0.2`、`expo-file-system 58.0.13`、`expo-crypto 58.0.7`、`expo-clipboard 58.0.4`、`expo-font 58.0.11`、`react-native-safe-area-context 5.11.1`、`react-native-screens 4.30.1`。
- lockfile：`lockfileVersion 3`，1109 个包，全部 resolved 指向 `https://registry.npmmirror.com`，integrity 字段完整。
- 兼容性调整：`newArchEnabled` 被 SDK 58 配置 schema 拒绝，已移除；RNTL 14 内置 matchers，已移除不存在的 `extend-expect` 配置；`tsc` 脚本因与 `node_modules/.bin/tsc` 冲突，改名为 `typecheck`；为解决 expo-router 的 optional peer 冲突，显式加入 `react-dom 19.3.0`。
- 已知镜像缺口：npmmirror 缺少 `@noxcturnal/noxcturnal-win32-x64-msvc@0.1.12` 与 `@noxcturnal/noxcturnal-linux-arm64-gnu@0.1.12`（可选原生 worker），导致 `npm ci` 的 lockfile 校验失败；默认 Expo 配置未启用 `experiments.noxcturnalTransformWorker`，`npm install` 与当前检查可用。未切换 npm 源，待用户确认处理方式。
- `npm audit --omit=dev` 无法执行：npmmirror 返回 `[NOT_IMPLEMENTED] /-/npm/v1/security/*`；未切换源。
- 本阶段未执行 `expo start`、未做真机验收、未提交 Git。

---

## 1. 本机环境实测（2026-11-09）

> 历史记录：以下为早期环境实测，保留；当前有效记录见第 0 节。

在 `<HOME>\WorkBuddy\2026-11-06-15-28-22` 下执行：

```
node -v            → v22.22.2
npm -v             → 10.9.7
git --version      → git version 2.55.0.windows.3
npx expo --version → 58.1.19
where opencode     → 未安装（Could not find files for the given pattern(s)）
JarvisAI/          → 不存在，已创建 JarvisAI/docs
```

结论：Node / npm / Git / Expo CLI 满足开发要求，OpenCode 需另行安装。

### 1.1 安装 OpenCode

```bash
npm i -g opencode-ai
opencode --version
```

若公司网络限制 npm 全局安装，改用：

```bash
npm i --prefix "$USERPROFILE/.local" opencode-ai
export PATH="$USERPROFILE/.local/node_modules/.bin:$PATH"
```

### 1.2 iPhone 预览所需

- iPhone 14 Pro 与电脑同一 Wi-Fi。
- App Store 安装 **Expo Go**（SDK 版本需与项目匹配；候选为 Expo SDK 58，P1 先确认 Expo Go 实际支持版本并锁定，不无条件使用 latest；若版本不符则走 dev build）。
- Windows 无法跑 iOS 模拟器，必须真机。真机首次连接需要 Expo 账号（免费）。

## 2. 创建工程

```bash
cd "<HOME>/WorkBuddy/2026-11-06-15-28-22"
# 仅当 latest 生成的 SDK 与已确认的 Expo Go SDK 一致时使用；正式步骤见 docs/spec/11
npx create-expo-app@latest JarvisAI --template blank-typescript
cd JarvisAI
```

`blank-typescript` 模板不带 Expo Router，需手动接入：

```bash
npx expo install expo-router react-native-safe-area-context react-native-screens \
  expo-linking expo-constants expo-status-bar
```

`package.json` 增加：

```json
{
  "main": "expo-router/entry",
  "scripts": {
    "start": "expo start",
    "ios": "expo start --ios",
    "android": "expo start --android",
    "tsc": "tsc --noEmit",
    "lint": "expo lint"
  }
}
```

`app.json` 关键字段：

```json
{
  "expo": {
    "name": "JarvisAI",
    "slug": "jarvisai",
    "scheme": "jarvisai",
    "version": "1.0.0",
    "orientation": "portrait",
    "userInterfaceStyle": "automatic",
    "newArchEnabled": true,
    "ios": {
      "supportsTablet": false,
      "bundleIdentifier": "com.<yourname>.jarvisai",
      "infoPlist": { "NSFaceIDUsageDescription": "用于解锁本地加密备份" }
    },
    "plugins": ["expo-router", "expo-secure-store", "expo-sqlite"],
    "experiments": { "typedRoutes": true }
  }
}
```

## 3. 依赖清单

| 包 | 用途 | 阶段 |
|---|---|---|
| expo | 运行时与工具链 | P1 |
| expo-router | 文件路由 | P1 |
| react-native-safe-area-context | 安全区（刘海/底部条） | P1 |
| react-native-screens | 原生屏幕栈 | P1 |
| expo-constants / expo-linking | 路由与深链依赖 | P1 |
| expo-status-bar | 状态栏样式 | P1 |
| zustand | 轻量状态 | P1 |
| expo-sqlite | 本地库 | P2 |
| expo-secure-store | Keychain 存 Key | P2 |
| expo-file-system | 备份导出/导入 | P2 |
| expo-document-picker | 选择备份文件恢复 | P6 |
| expo-sharing | 导出分享 | P6 |
| react-native-markdown-display | Markdown 渲染 | P3 |
| react-native-svg | 图标与趋势图 | P4 |
| expo-crypto | 备份加密的随机数与哈希 | P6 |
| @react-native-async-storage/async-storage | 轻量 KV 兜底 | P1（可选） |

禁止引入：axios、redux、任何 UI 组件库（RN Elements / Paper / NativeBase）。界面手写，避免样式与 Apple 风格冲突。

安装统一用 `npx expo install <pkg>`，由 Expo 决定与当前 SDK 兼容的版本，不要用 `npm i` 直接装 RN 相关包。

## 4. TypeScript 严格配置

```json
{
  "extends": "expo/tsconfig.base",
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "exactOptionalPropertyTypes": false,
    "baseUrl": ".",
    "paths": { "@/*": ["src/*"] }
  },
  "include": ["**/*.ts", "**/*.tsx", ".expo/types/**/*.ts", "expo-env.d.ts"]
}
```

`exactOptionalPropertyTypes` 关掉：Expo 与 RN 的类型定义里有大量 `foo?: T` 与 `foo: T | undefined` 混用，开启后报错量大于收益。

验收命令：

```bash
npx tsc --noEmit
```

要求：0 error。warning 允许存在但需在提交信息中记录。

## 5. 启动与真机预览

```bash
cd JarvisAI
npx expo start --clear
```

终端显示二维码后：

1. iPhone 打开「相机」，对准二维码。
2. 点击弹出的 Expo Go 链接。
3. 首次加载 30–60 秒（打包 JS bundle）。

若手机连不上（同一 Wi-Fi 但局域网隔离，常见于公司网络）：

```bash
npx expo start --tunnel
```

`--tunnel` 需要 `@expo/ngrok`，首次会提示安装。tunnel 模式延迟高但能穿透内网。

## 6. iOS 独立安装

### 6.1 方案对比

| 方案 | 成本 | 有效期 | 限制 |
|---|---|---|---|
| Expo Go | 0 | 长期 | 只能跑 JS 层；缺少自定义原生模块；启动需连开发机或已发布更新 |
| EAS Build + 免费证书（Personal Team） | 0 | 7 天，需重签 | 需 Apple ID（免费）；每 7 天重装一次 |
| EAS Build + 付费开发者账号 | $99/年 | 1 年 | 项目定位个人自用，暂不购买 |
| 本地 Xcode 构建 | 0 | 7 天（免费证书） | 需要 Mac，Windows 无法直接构建 |
| AltStore / SideStore 自签 | 0 | 7 天，自动重签 | 需一台常开设备做 AltServer |

推荐路径：先在 Windows 上把 P1–P6 用 Expo Go 跑通，到 P7 再决定签名方式。若最终只是自用，`EAS Build` + Personal Team 7 天重签够用，且全流程不需要 Mac。

### 6.2 EAS Build 步骤

```bash
npm i -g eas-cli
eas login
eas build:configure
```

`eas.json`：

```json
{
  "cli": { "version": ">= 5.0.0", "appVersionSource": "local" },
  "build": {
    "preview": {
      "distribution": "internal",
      "ios": { "simulator": false, "buildConfiguration": "Release" }
    },
    "production": { "ios": { "buildConfiguration": "Release" } }
  }
}
```

构建：

```bash
eas build --platform ios --profile preview
```

完成后终端给出安装链接，iPhone Safari 打开安装。首次安装需在「设置 → 通用 → VPN与设备管理」信任证书。

Bundle Identifier 必须与 `app.json` 里 `ios.bundleIdentifier` 一致，首次构建后不可更改（改了就是另一个 App，数据不共享）。

### 6.3 免费证书 7 天过期

过期后 App 打不开（闪退）。重新 `eas build` 并用同一 Bundle ID 覆盖安装，本地 SQLite 数据保留（沙盒不随重装清除，除非先卸载）。

跑一个日历提醒，每 6 天重签一次，避免中途失效。

## 7. Git 规范

```bash
cd JarvisAI
git init
printf 'node_modules/\n.expo/\ndist/\n*.jks\n*.p8\n*.p12\n*.mobileprovision\n.env\n.env.*\n*.jvbackup\nios/\nandroid/\n' > .gitignore
git add -A
git commit -m "P1: 初始化 Expo + TypeScript 工程"
```

提交信息：`P<阶段>: <模块> <动作>`，例：`P3: provider 接入 OpenAI-compatible 流式`。

分支：`main` 保持可运行；功能在 `feat/<模块>` 上做，完成后合并。个人项目不强制 PR。

禁止提交：`eas.json` 里的密钥字段、任何 `*.jvbackup`、`.env`。

## 8. 每阶段检查清单

```bash
npx tsc --noEmit          # 类型
npx expo-doctor           # 依赖兼容性
npx expo start --clear    # 能启动
```

三项全过再提交。

## 9. 常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| `Unable to resolve module` | 缓存脏 | `npx expo start --clear`；仍失败则 `rm -rf node_modules .expo && npm i` |
| 手机扫码后白屏 | bundle 未加载完 / 网络隔离 | 等 60s；改用 `--tunnel` |
| `SDK version mismatch` | Expo Go 版本与新 SDK 不符 | 降 SDK 或改用 dev build |
| SecureStore 在模拟器报错 | 模拟器 Keychain 受限 | 用真机测 |
| `withExclusiveTransactionAsync is not a function` | expo-sqlite 版本过低 | `npx expo install expo-sqlite` 升到 SDK 对应版本 |
