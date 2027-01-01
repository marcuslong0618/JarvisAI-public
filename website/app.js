(function () {
  "use strict";

  var runtimeConfig = window.JARVIS_CONFIG || {};
  var API_BASE = String(runtimeConfig.API_BASE || "https://api.trumpcard.cn").replace(/\/+$/, "");

  var state = {
    lang: "zh",
    totalRegistered: 0,
    maxSeats: 150,
    remainingTotal: 150,
    isFull: false,
    openSignupEnabled: false,
    tier1Remaining: 20,
    tier2Limit: 130,
    tier2Remaining: 130,
    statsLoaded: false,
    statsError: false,
    otpCooldown: 0,
    otpTimer: null,
    captchaToken: "",
    deviceFingerprint: "",
    signupRef: ""
  };

  var i18n = {
    zh: {
      nav_perks: "预注册福利",
      nav_register: "立即预注册",
      nav_features: "最新功能",
      nav_timeline: "开发历程",
      nav_roadmap: "未来规划",
      nav_downloads: "四端下载",
      nav_cta: "抢占内测名额",
      hero_pill: "JarvisAI v3.2.0 正式版发布（2027-01-01） · Android 48 MB 单包直装 · iOS 21 MB 原生沙盒 · 新注册送 50 积分",
      hero_title: "开源跨端个人 AI 中枢",
      hero_sub: "内测上线时间已定档 <strong>2027 年 1 月 11 日</strong>，<strong>首测仅限前 150 名（满额即止）</strong>。立即预注册即送 <strong>200 积分（约合 1,000 万 Token）</strong> 与稀缺旗舰模型体验权益；全员尊享 <strong>内测用户称号</strong> 及 <strong>未来正式版永久 7 折</strong>。",
      cd_label: "内测正式上线：<strong>2027-01-11 00:00 (UTC+8)</strong>",
      rec_fp_note: "已绑定设备指纹哈希与当前网络，2027 年 1 月 11 日内测上线后可直接登录四端客户端使用。欢迎加入官方 QQ 交流群 678591767 获取最新内测包与更新通知。",
      hero_btn_primary: "立即预注册 · 领 200 积分 →",
      hero_btn_secondary: "查看分级内测席位",
      meta_1: "客户端 Apache-2.0 开源 · 云端独立托管",
      meta_2: "Android v3.2.0 单包直装（48 MB） · iOS v3.2.0 无签名包（21 MB） · 桌面端 v3.2.2",
      meta_qq: "官方 QQ 交流群：678591767（点击复制）",
      meta_3: "单设备与单 IP 限注册 1 个账号（IP 经加盐哈希脱敏，不存明文）",
      meta_github: "GitHub 开源仓库 →",
      stat_total_label: "首测限量 150 人 · 已预注册",
      unit_people_cap: "/ 150 位",
      stat_total_note: "满额即止 · 实时锁定",
      stat_t1_label: "第 1–20 名 · 首发席位",
      stat_t1_unit: "/ 20 剩余",
      stat_t1_note: "200 积分 + 全系 8 款模型",
      stat_t2_label: "第 21–150 名 · 先锋席位",
      stat_t2_unit: "/ 130 剩余",
      stat_t2_note: "200 积分 + 6 款主力模型",
      stat_all_label: "全员共享权益",
      stat_all_val: "7 折 <small>永久</small>",
      stat_all_note: "专属「内测用户」称号",
      perks_title: "分级内测席位",
      perks_desc: "按服务端原子顺序号自动判定名次，积分注册即刻到账，名额先到先得。",
      perks_jump: "去锁定我的名次 ↓",
      t1_badge: "首发限量",
      t2_badge: "早期先锋",
      t3_badge: "开放注册",
      t3_headline: "0 积分 · 免费注册",
      unit_credits: "积分",
      t1_eq: "约合 1,000 万 Token 免费额度",
      t2_eq: "约合 1,000 万 Token 免费额度",
      t3_eq: "150 席满额后自动开放普通账号注册",
      gift_model: "专属开放模型范围",
      t1_model_v: "全系 8 款（独享 GPT-6.3 Astra + Claude Opus 5.6）",
      t1_l1: "#01–#20 首发专属席位",
      t1_l2: "独享旗舰 GPT-6.3 Astra 与 Claude Opus 5.6",
      t1_l3: "完整解锁全系 8 款官方云端模型",
      t2_model_v: "开放 6 款（Sonnet 5.6 / Carbon / Sol / DeepSeek / Hydrogen / Haiku）",
      t2_l1: "#21–#150 先锋内测席位",
      t2_l2: "开放 6 款主力模型（含 Claude Sonnet 5.6 与 Gemini 4 Carbon）",
      t2_l3: "含 200 积分约 1,000 万 Token 体验额度",
      gift_model_3: "开放通道与自带 Key",
      t3_model_v: "BYOK + 3 款基础官方通道",
      perk_badge: "专属「内测用户」身份称号",
      perk_discount: "未来正式版永久 7 折",
      perk_priority: "优先体验四端公测新版本",
      perk_sync: "支持桌面端与移动端云同步",
      t3_l1: "支持自带 API Key（BYOK）与本地模型接入",
      t3_l2: "开放 DeepSeek-V4.1-Flash / Hydrogen / Haiku 通道",
      t3_l3: "可加官方 QQ 群 678591767 关注后续放号",
      remaining_label: "剩余席位",
      status_label: "开放状态",
      status_open: "150 席满额后自动开启",
      full_title: "首测 150 个名额已满",
      full_desc: "感谢支持！当前首测 150 席已全部锁定，欢迎加入官方 QQ 群 678591767 关注第二批放号通知。",
      open_full_title: "首轮 150 个赠送席位已满 · 现已开放普通账号注册（支持自带 API Key 与本地模型，同步开放 3 款基础官方通道）",
      open_full_desc: "当前注册的普通账号不含首轮 200 积分与 1–150 号内测席位权益，但可在 2027 年 1 月 11 日起使用自带 API Key / 本地模型及 3 款基础官方通道登录四端。",
      btn_full: "首测 150 个名额已满",
      btn_open_submit: "立即注册普通账号（BYOK / 基础通道）",
      u_tag_1: "内测全员共享：专属「内测用户」称号",
      u_tag_2: "未来正式版永久 7 折",
      u_tag_3: "多端云同步与公测新版本优先体验",
      u_rule: "防刷说明：系统校验设备唯一指纹与加盐哈希 IP（不存明文），单设备与单 IP 限注册 1 个账号；实际 Token 消耗以对应模型倍率为准。",
      reg_title: "立即完成内测预注册",
      reg_desc: "通过邮箱验证码 30 秒完成建号，桌面端与手机端共用同一 JarvisHub 账号与积分余额。",
      lbl_email: "邮箱地址",
      btn_otp: "获取邮箱验证码",
      lbl_otp: "6 位邮箱验证码",
      lbl_pwd: "设置密码（至少 8 位）",
      lbl_nick: "昵称（选填）",
      lbl_captcha: "人机算术验证",
      captcha_loading: "加载中...",
      btn_captcha_refresh: "换一张",
      btn_submit: "立即预注册并领取内测权益",
      btn_submitting: "正在提交注册...",
      privacy_note: "隐私说明：邮箱仅用于验证码校验与登录，IP 与设备指纹仅存不可逆加盐哈希，绝不存储明文。",
      rec_done: "预注册成功 · 权益已到账",
      rec_badge: "内测用户",
      rec_email_k: "注册邮箱",
      rec_credits_k: "已到账积分",
      rec_model_k: "专属赠送模型",
      rec_disc_k: "正式版权益",
      rec_disc_v: "内测称号 · 永久 7 折",
      btn_reset: "返回注册表单",
      guide_title: "内测权益与上手指南",
      g1_t: "注册即刻锁席",
      g1_p: "按顺序自动锁定前 20 名（200 积分 + 全系 8 款模型）或 21–150 名（200 积分 + 6 款主力模型），名次与积分注册完成即刻到账。",
      g2_t: "1 月 11 日正式开启内测",
      g2_p: "全端（macOS / Windows / Android / iOS）通用同一账号，2027 年 1 月 11 日正式开启内测后登录即可使用已到账积分，并自动享受未来正式版永久 7 折权益。",
      g3_t: "官方内测交流群",
      g3_p: "加入官方 QQ 群，第一时间获取四端内测安装包、版本更新日志与开发者直接支持。",
      qq_pill_text: "QQ 群：678591767",
      feat_title: "最新上线功能",
      feat_desc: "开源客户端 + 轻量云端中枢，兼顾开箱即用与彻底可控的本地执行。",
      ft_all: "全部",
      ft_desktop: "桌面端",
      ft_mobile: "移动端",
      ft_cloud: "云端与安全",
      f1_t: "桌面端 Codex 工作台",
      f1_p: "深度融合官方 Apache-2.0 Codex Sidecar 引擎与系统原生沙盒，支持长耗时流式代码修改、多轮任务执行与 L0–L3 分级审批护栏。",
      f2_t: "即搜索 × 文件管理融合",
      f2_p: "毫秒级定位桌面、下载及微信/企微文件，右侧抽屉直出代码/文本/图片预览，支持 Dry-Run 批量归类与一键撤销，删除仅入系统废纸篓。",
      f3_t: "内置 4 套开源效率 Skills",
      f3_p: "首批内置下载目录整理、周报摘要、Git Diff 安全审计、表格日志汇总 4 套插件技能，支持可视化开关持久化与本地工作流扩展。",
      f4_t: "手机远程控电脑",
      f4_p: "Android 与 iOS 手机端均可连接桌面端工作台，远程检索电脑文件、下发指令调度桌面端 Codex 并在审批确认后实时回传执行结果。",
      f5_t: "Android 原生沙盒基座",
      f5_p: "主 App 保持纯 Apache-2.0 轻量合规，已完成 Android 原生沙盒前台服务、跨进程桥接接口与双架构（Debug/Release）自动化构建流水线。",
      f6_t: "云端额度 & BYOK 双轨中枢",
      f6_p: "既可开箱即用 JarvisHub 统一账号、跨端云同步与积分池，也可随时切换自带 API Key 或本地模型，全链路算术验证码与防刷限流安全加固。",
      tl_title: "开发历程与关键时间线",
      tl_desc: "从底层架构奠基、四端发布到内测前夕的每一次真实迭代记录。",
      tl_b_done: "已完成",
      tl_b_latest: "最新版本",
      tl_b_launch: "内测正式上线",
      tl1_t: "v2.0 架构奠基 & JarvisMind 1.0 开源",
      tl1_p: "确立全端纯黑白极简设计语言；正式开源 MIT 协议 AI 记忆引擎 JarvisMind 1.0（含 MCP Server 与插件体系）；完成 PC Bridge 跨端通信原型与 Phase 4 安全闭环。",
      tl2_t: "v3.0 桌面指令中心 & JarvisHub 云端雏形",
      tl2_p: "完成 macOS / Windows 桌面端（Tauri 2 + Python FastAPI 本地守护进程）重构，上线本地 AI Tool-Use、多模型费用看板与媒体工作流，并启动跨端统一账号中枢研发。",
      tl3_t: "v3.1.0 四端正式版发布 & 即搜索引擎立项",
      tl3_p: "JarvisAI v3.1.0 正式覆盖 macOS、Windows、Android、iOS 四端，官网 trumpcard.cn 上线；同步落地本地毫秒级「即搜索」文件索引原型。",
      tl4_t: "v3.2.x / v4.0 预览：Codex 融合、即搜索文件管理与预注册上线",
      tl4_p: "桌面端深度融合官方 Codex Sidecar 引擎、4 套内置 Skills 与「即搜索 × 文件管理」安全闭环；移动端上线远程控桌面端与 Android 沙盒基座；JarvisHub 生产环境（api.trumpcard.cn）与分级限量内测预注册系统全面就绪。",
      tl5_t: "JarvisAI 限量内测全端开启",
      tl5_p: "2027 年 1 月 11 日正式开启内测。所有预注册用户直接登录四端客户端，即刻启用已到账的 200 积分、分级模型体验权益与「内测用户」身份标识。",
      rm_title: "未来将实现的功能",
      rm_desc: "内测开启后持续演进，围绕「随身可编程、越用越懂你、多端无感协同」三大方向推进。",
      rm_s_dev: "开发中",
      rm_s_design: "架构设计中",
      rm_s_plan: "规划中",
      rm1_t: "跨端原生沙盒性能与生态演进",
      rm1_p: "在 v3.2.0 已上线的 Android 单包内置 Mini-Linux 沙盒（Python 3.12 / Node 22 / Git）与 iOS 原生沙盒（Python 3.12 / JSC / libgit2 / ios_system）基础上，持续优化多工作区协作与后台保活体验。",
      rm2_t: "JarvisMind 主动记忆引擎深度融合",
      rm2_p: "对话结束后后台异步智能提取个人偏好、项目上下文与关键决策，通过四路门控（忽略 / 新增 / 更新 / 强化）自动沉淀跨端长期记忆，支持本地与云端双模式协同提取。",
      rm3_t: "跨网安全中继与多节点远程协同",
      rm3_p: "在现有局域网直连基础上升级端到端加密公网中继，出门在外也能用手机安全唤醒并调度家中或办公室的多台电脑，随时查看进度、审批高危操作与接收产物。",
      rm4_t: "开放 Skills 生态与自动化定时工作流",
      rm4_p: "上线社区 Skills 与 MCP 工具商店，支持自然语言创建定时巡检、文档汇总与跨端通知任务；同步面向所有内测用户兑现正式版永久 7 折权益。",
      dl_title: "四端客户端（Apache-2.0 开源）",
      dl_desc: "预注册账号将在 2027 年 1 月 11 日正式内测上线后全端通用。",
      dl_github: "访问 GitHub 仓库 →",
      dl_mac_p: "最新内测版 · Tauri 2 + Codex + 即搜索",
      dl_win_p: "最新内测版 · x64 安装包 + 文件管理",
      dl_and_p: "主力版本 · 远程控电脑 & 沙盒基座",
      dl_ios_title: "iOS · v3.2+ 轻量版",
      dl_ios_p: "轻量客户端 · 远程控桌面端与云同步",
      dl_btn: "查看说明",
      qq_title: "加入 JarvisAI 官方 QQ 交流群",
      qq_desc: "第一时间获取 2027 年 1 月 11 日内测安装包、版本更新日志、问题反馈与开发者直接交流。",
      qq_copy_btn: "复制群号",
      footer_meta: "客户端 Apache-2.0 开源 · 云端独立托管",
      footer_qq: "QQ 交流群 678591767"
    },
    en: {
      nav_perks: "Beta Seats",
      nav_register: "Pre-Register",
      nav_features: "Latest",
      nav_timeline: "Timeline",
      nav_roadmap: "Roadmap",
      nav_downloads: "Downloads",
      nav_cta: "Claim Beta Seat",
      hero_pill: "JarvisAI v3.2.0 (2027-01-01) · Android 48 MB Single APK · iOS 21 MB Native Sandbox · 50 Free Credits",
      hero_title: "Open-Source Cross-Platform AI Hub",
      hero_sub: "Closed Beta launches on <strong>Jan 11, 2027</strong>, capped at <strong>150 seats for Batch #1</strong>. Pre-register now for <strong>200 credits (~10M tokens)</strong> and tiered model access, plus a <strong>Beta Member</strong> badge and <strong>permanent 30% off</strong> the official release.",
      cd_label: "Beta Launch: <strong>2027-01-11 00:00 (UTC+8)</strong>",
      rec_fp_note: "Device fingerprint hash and network verified. Sign in across all 4 platforms on Jan 11, 2027. Join our official QQ Group 678591767 for beta builds and updates.",
      hero_btn_primary: "Pre-Register Now · Claim 200 Credits →",
      hero_btn_secondary: "View Tiered Beta Seats",
      meta_1: "Apache-2.0 Open-Source Client · Managed Cloud",
      meta_2: "Android v3.2.0 (48 MB APK) · iOS v3.2.0 (21 MB Unsigned IPA) · Desktop v3.2.2",
      meta_qq: "Official QQ Group: 678591767 (Copy)",
      meta_3: "1 Account per Device & IP (Salted IP Hash, No Plaintext)",
      meta_github: "GitHub Repository →",
      stat_total_label: "Batch #1 Cap · Pre-Registered",
      unit_people_cap: "/ 150 seats",
      stat_total_note: "Capped at 150 seats",
      stat_t1_label: "Rank #1–20 · Founders",
      stat_t1_unit: "/ 20 left",
      stat_t1_note: "200 Credits + All 8 Models",
      stat_t2_label: "Rank #21–150 · Pioneers",
      stat_t2_unit: "/ 130 left",
      stat_t2_note: "200 Credits + 6 Core Models",
      stat_all_label: "For All Beta Users",
      stat_all_val: "30% Off <small>Forever</small>",
      stat_all_note: "Exclusive Beta Member Badge",
      perks_title: "Tiered Beta Seats",
      perks_desc: "Assigned automatically by atomic server rank. Credits land immediately upon signup.",
      perks_jump: "Lock My Rank ↓",
      t1_badge: "First 20",
      t2_badge: "Pioneers",
      t3_badge: "Open Access",
      t3_headline: "0 Credits · Free",
      unit_credits: "Credits",
      t1_eq: "Approx. 10M free tokens",
      t2_eq: "Approx. 10M free tokens",
      t3_eq: "Open registration unlocks automatically after 150 seats",
      gift_model: "Model Access Scope",
      t1_model_v: "All 8 Models (Exclusive GPT-6.3 Astra + Claude Opus 5.6)",
      t1_l1: "Rank #01–#20 Founder Beta Seats",
      t1_l2: "Exclusive GPT-6.3 Astra & Claude Opus 5.6 access",
      t1_l3: "Full access to all 8 official cloud models",
      t2_model_v: "6 Models (Sonnet 5.6 / Carbon / Sol / DeepSeek / Hydrogen / Haiku)",
      t2_l1: "Rank #21–#150 Pioneer Beta Seats",
      t2_l2: "Access 6 core models incl. Claude Sonnet 5.6 & Gemini 4 Carbon",
      t2_l3: "Includes 200 credits (~10M tokens) upon signup",
      gift_model_3: "Open Channels & BYOK",
      t3_model_v: "BYOK + 3 Base Official Channels",
      perk_badge: "Exclusive \"Beta Member\" title",
      perk_discount: "Permanent 30% off official release",
      perk_priority: "Early access to 4-platform builds",
      perk_sync: "Desktop & mobile cloud sync",
      t3_l1: "Bring your own API Key (BYOK) or local models",
      t3_l2: "Access DeepSeek-V4.1-Flash, Hydrogen & Haiku channels",
      t3_l3: "Join QQ Group 678591767 for future batch updates",
      remaining_label: "Seats Left",
      status_label: "Availability",
      status_open: "Opens after 150 seats fill",
      full_title: "All 150 Beta Seats Are Taken",
      full_desc: "Batch #1 (150 seats) is now full. Join our official QQ Group 678591767 for Batch #2 release announcements.",
      open_full_title: "All 150 Batch #1 bonus seats are taken · Open account signup is now active (BYOK, local models & 3 base official channels)",
      open_full_desc: "Open accounts do not include the Batch #1 200 credits or Rank #1–150 perks, but can sign in across all 4 platforms starting Jan 11, 2027 with BYOK, local models, and 3 base channels.",
      btn_full: "All 150 Beta Seats Full",
      btn_open_submit: "Register Open Account (BYOK / Base Channels)",
      u_tag_1: "All Beta Users: Exclusive Beta Member Title",
      u_tag_2: "Permanent 30% Off Official Release",
      u_tag_3: "Cross-Device Cloud Sync & Early Builds",
      u_rule: "Anti-abuse: Verified via unique device fingerprint and salted IP hash (no plaintext stored). Strictly 1 account per device & IP.",
      reg_title: "Complete Pre-Registration",
      reg_desc: "Verify your email in 30 seconds. One JarvisHub account works across desktop and mobile.",
      lbl_email: "Email Address",
      btn_otp: "Send Email Code",
      lbl_otp: "6-Digit Email Code",
      lbl_pwd: "Password (8+ chars)",
      lbl_nick: "Nickname (Optional)",
      lbl_captcha: "Arithmetic Verification",
      captcha_loading: "Loading...",
      btn_captcha_refresh: "Refresh",
      btn_submit: "Pre-Register & Claim Perks",
      btn_submitting: "Submitting...",
      privacy_note: "Privacy: Email is used solely for verification and login; IP and device fingerprint are stored only as irreversible salted hashes.",
      rec_done: "Pre-Registration Complete",
      rec_badge: "Beta Member",
      rec_email_k: "Email",
      rec_credits_k: "Credits Granted",
      rec_model_k: "Model Access",
      rec_disc_k: "Release Discount",
      rec_disc_v: "Beta Title · Permanent 30% Off",
      btn_reset: "Back to Form",
      guide_title: "Beta Perks & Quick Start Guide",
      g1_t: "Instant Seat Allocation",
      g1_p: "Automatically locks Rank #1–20 (200 credits + all 8 models) or Rank #21–150 (200 credits + 6 core models) upon signup.",
      g2_t: "Beta Launch on Jan 11",
      g2_p: "One account works across macOS, Windows, Android, and iOS—your credits and permanent 30% official-release discount activate automatically on Jan 11, 2027.",
      g3_t: "Official Beta Community",
      g3_p: "Join our official QQ Group for 4-platform beta installers, release notes, and direct developer updates.",
      qq_pill_text: "QQ Group: 678591767",
      feat_title: "Latest Features",
      feat_desc: "Open-source client with lightweight cloud hub—instant setup with full local control.",
      ft_all: "All",
      ft_desktop: "Desktop",
      ft_mobile: "Mobile",
      ft_cloud: "Cloud & Security",
      f1_t: "Desktop Codex Workbench",
      f1_p: "Integrates the official Apache-2.0 Codex Sidecar engine with OS-native sandboxing, streaming code edits, and L0–L3 approval guardrails.",
      f2_t: "Fast Search × File Manager",
      f2_p: "Millisecond search across Desktop, Downloads, and WeChat/WeCom with inline preview, Dry-Run batch organize, Undo, and Trash-only deletion.",
      f3_t: "4 Built-In Open-Source Skills",
      f3_p: "Ships with Downloads Organizer, Weekly Report Digest, Git Diff Security Audit, and Table/Log Summary skills with persistent toggles.",
      f4_t: "Remote Desktop Bridge",
      f4_p: "Control your desktop workbench from Android or iOS—search PC files remotely and dispatch Codex tasks with mobile approval.",
      f5_t: "Android Native Sandbox Foundation",
      f5_p: "Keeps the main app pure Apache-2.0 while adding native foreground service, IPC bridge hooks, and automated dual-APK CI builds.",
      f6_t: "Cloud Credits & BYOK Dual-Track",
      f6_p: "Start with JarvisHub credits and cross-device sync out of the box, or switch anytime to BYOK or local models—protected by arithmetic captcha & anti-abuse rate limiting.",
      tl_title: "Development History & Timeline",
      tl_desc: "Every real milestone from initial architecture and 4-platform launch to our Jan 11 Beta.",
      tl_b_done: "Shipped",
      tl_b_latest: "Latest",
      tl_b_launch: "Beta Launch",
      tl1_t: "v2.0 Architecture & JarvisMind 1.0 Open-Source",
      tl1_p: "Established the monochrome minimalist UI, open-sourced JarvisMind 1.0 (MIT) with MCP Server & plugins, and completed the PC Bridge prototype.",
      tl2_t: "v3.0 Desktop Command Center & JarvisHub Foundation",
      tl2_p: "Rebuilt macOS/Windows desktop on Tauri 2 + FastAPI daemon with local Tool-Use, multi-model cost dashboard, and unified cloud auth.",
      tl3_t: "v3.1.0 4-Platform Release & Fast Search Prototype",
      tl3_p: "Launched JarvisAI v3.1.0 across macOS, Windows, Android, and iOS alongside trumpcard.cn and the millisecond Fast Search engine.",
      tl4_t: "v3.2.x / v4.0 Preview: Codex Fusion, File Manager & Pre-Registration",
      tl4_p: "Shipped Codex Sidecar, 4 built-in Skills, Fast Search × File Manager, Mobile Remote Bridge, Android sandbox foundation, and hardened pre-registration on api.trumpcard.cn.",
      tl5_t: "JarvisAI Closed Beta Official Launch",
      tl5_p: "Going live on Jan 11, 2027. Pre-registered members sign in immediately across all 4 platforms with 200 credits and tiered model access ready.",
      rm_title: "Future Roadmap",
      rm_desc: "Post-launch priorities focused on portable coding, proactive memory, and seamless multi-device orchestration.",
      rm_s_dev: "In Progress",
      rm_s_design: "In Design",
      rm_s_plan: "Planned",
      rm1_t: "Cross-Platform Built-in Sandbox Evolution",
      rm1_p: "Building on v3.2.0 built-in Android Mini-Linux (Python 3.12 / Node 22 / Git) and iOS native sandbox (Python 3.12 / JSC / libgit2 / ios_system) with faster multi-workspace collaboration.",
      rm2_t: "JarvisMind Proactive Memory Fusion",
      rm2_p: "Async post-chat extraction of preferences, projects, and decisions with 4-way gating (Ignore / Add / Update / Reinforce) across local and cloud extractors.",
      rm3_t: "Encrypted Cross-Network Relay & Multi-Node Control",
      rm3_p: "Upgrade LAN bridge to end-to-end encrypted relay so your phone can securely orchestrate multiple home or office desktops from anywhere.",
      rm4_t: "Open Skills Marketplace & Scheduled Workflows",
      rm4_p: "Community Skills & MCP directory, natural-language scheduled automations, and permanent 30% off official release pricing for all Beta Members.",
      dl_title: "4-Platform Clients (Apache-2.0)",
      dl_desc: "Your pre-registered account unlocks all 4 platforms when Beta launches on Jan 11, 2027.",
      dl_github: "View GitHub Repo →",
      dl_mac_p: "Latest Beta · Tauri 2 + Codex + Fast Search",
      dl_win_p: "Latest Beta · x64 Installer + File Manager",
      dl_and_p: "Primary Build · Remote Bridge & Sandbox Core",
      dl_ios_title: "iOS · v3.2+ Lite",
      dl_ios_p: "Lightweight Client · Remote PC & Cloud Sync",
      dl_btn: "Release Info",
      qq_title: "Join the Official JarvisAI QQ Group",
      qq_desc: "Get Jan 11 Beta builds, release notes, and direct developer support in our community group.",
      qq_copy_btn: "Copy Group ID",
      footer_meta: "Apache-2.0 Open-Source Client · Managed Cloud",
      footer_qq: "QQ Group 678591767"
    }
  };

  function el(id) {
    return document.getElementById(id);
  }

  function showToast(msg) {
    var t = el("toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._tid);
    t._tid = setTimeout(function () {
      t.classList.remove("show");
    }, 3200);
  }

  function setError(msg) {
    var box = el("formError");
    if (!box) return;
    if (!msg) {
      box.classList.remove("show");
      box.textContent = "";
    } else {
      box.textContent = msg;
      box.classList.add("show");
    }
  }

  function computeFingerprint() {
    var storageKey = "jarvis_device_fp_v1";
    try {
      var saved = localStorage.getItem(storageKey);
      if (saved && saved.length >= 16) {
        return saved;
      }
    } catch (_) {}

    var raw = [
      navigator.userAgent || "",
      navigator.language || "",
      String(screen.width) + "x" + String(screen.height),
      Intl.DateTimeFormat().resolvedOptions().timeZone || "",
      String(navigator.hardwareConcurrency || 0)
    ].join("|");

    var h1 = 2166136261;
    var h2 = 33554467;
    for (var i = 0; i < raw.length; i++) {
      var c = raw.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 16777619);
      h2 ^= c + i;
      h2 = Math.imul(h2, 16777619);
    }
    var fp =
      "web_" +
      (h1 >>> 0).toString(16).padStart(8, "0") +
      (h2 >>> 0).toString(16).padStart(8, "0") +
      "_" +
      raw.length.toString(16).padStart(4, "0");

    try {
      localStorage.setItem(storageKey, fp);
    } catch (_) {}
    return fp;
  }

  function applyFullState() {
    var banner = el("fullBanner");
    var bannerTitle = el("fullBannerTitle");
    var bannerDesc = el("fullBannerDesc");
    var sendBtn = el("sendOtpBtn");
    var submitBtn = el("submitBtn");
    if (banner) {
      banner.classList.toggle("is-hidden", !state.isFull);
    }
    if (state.isFull && state.openSignupEnabled) {
      if (bannerTitle) bannerTitle.textContent = i18n[state.lang].open_full_title;
      if (bannerDesc) bannerDesc.textContent = i18n[state.lang].open_full_desc;
      if (sendBtn && state.otpCooldown <= 0) sendBtn.disabled = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = i18n[state.lang].btn_open_submit || i18n[state.lang].btn_submit;
      }
    } else if (state.isFull) {
      if (bannerTitle) bannerTitle.textContent = i18n[state.lang].full_title;
      if (bannerDesc) bannerDesc.textContent = i18n[state.lang].full_desc;
      if (sendBtn) sendBtn.disabled = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = i18n[state.lang].btn_full;
      }
    } else {
      if (bannerTitle) bannerTitle.textContent = i18n[state.lang].full_title;
      if (bannerDesc) bannerDesc.textContent = i18n[state.lang].full_desc;
      if (sendBtn && state.otpCooldown <= 0) sendBtn.disabled = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = i18n[state.lang].btn_submit;
      }
    }
  }

  function renderSeats() {
    var remNote = el("statRemainNote");
    var t2Limit = state.tier2Limit || 130;
    if (el("statTotal")) el("statTotal").textContent = String(state.totalRegistered);
    var capEl = el("statTotalCap");
    if (capEl) {
      capEl.textContent = state.lang === "zh"
        ? "/ " + state.maxSeats + " 位"
        : "/ " + state.maxSeats + " seats";
    }
    if (remNote) {
      if (state.statsError && !state.statsLoaded) {
        remNote.textContent = state.lang === "zh"
          ? "实时席位加载中（可正常提交预注册）"
          : "Live seat count unavailable (registration open)";
      } else if (state.isFull && state.openSignupEnabled) {
        remNote.textContent = state.lang === "zh"
          ? "首测 " + state.maxSeats + " 席已满 · 已开放普通/BYOK 注册"
          : "Batch #1 (" + state.maxSeats + ") full · Open / BYOK signup active";
      } else if (state.isFull) {
        remNote.textContent = state.lang === "zh"
          ? "首测 " + state.maxSeats + " 席已满 · 加群等第二批"
          : "Batch #1 (" + state.maxSeats + ") full · Join group for Batch #2";
      } else {
        remNote.textContent = state.lang === "zh"
          ? "剩余 " + state.remainingTotal + " 席 · 满额即止"
          : state.remainingTotal + " seats left · Capped at " + state.maxSeats;
      }
    }
    if (el("statTier1")) el("statTier1").textContent = String(state.tier1Remaining);
    if (el("statTier2")) el("statTier2").textContent = String(state.tier2Remaining);

    if (el("barTier1Text")) el("barTier1Text").textContent = state.tier1Remaining + " / 20";
    if (el("barTier1Fill")) el("barTier1Fill").style.width = ((state.tier1Remaining / 20) * 100) + "%";

    if (el("barTier2Text")) el("barTier2Text").textContent = state.tier2Remaining + " / " + t2Limit;
    if (el("barTier2Fill")) el("barTier2Fill").style.width = ((state.tier2Remaining / t2Limit) * 100) + "%";
    applyFullState();
  }

  function fetchPreregisterStats() {
    return fetch(API_BASE + "/v1/auth/preregister-stats", { method: "GET" })
      .then(function (resp) {
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        return resp.json();
      })
      .then(function (data) {
        state.statsLoaded = true;
        state.statsError = false;
        if (typeof data.total_registered === "number") {
          state.totalRegistered = data.total_registered;
        }
        if (typeof data.max_seats === "number") {
          state.maxSeats = data.max_seats;
        }
        if (typeof data.remaining_total === "number") {
          state.remainingTotal = data.remaining_total;
        }
        if (typeof data.is_full === "boolean") {
          state.isFull = data.is_full;
        }
        if (typeof data.open_signup_enabled === "boolean") {
          state.openSignupEnabled = data.open_signup_enabled;
        }
        if (typeof data.tier1_remaining === "number") {
          state.tier1Remaining = data.tier1_remaining;
        }
        if (typeof data.tier2_limit === "number") {
          state.tier2Limit = data.tier2_limit;
        }
        if (typeof data.tier2_remaining === "number") {
          state.tier2Remaining = data.tier2_remaining;
        }
        renderSeats();
      })
      .catch(function () {
        state.statsError = true;
        renderSeats();
      });
  }

  function fetchMathCaptcha() {
    var img = el("captchaImg");
    var loading = el("captchaLoading");
    var input = el("captchaInput");
    state.captchaToken = "";
    if (input) input.value = "";
    if (img) {
      img.classList.add("is-hidden");
      img.removeAttribute("src");
    }
    if (loading) {
      loading.textContent = state.lang === "zh" ? "加载中..." : "Loading...";
      loading.classList.remove("is-hidden");
    }

    return fetch(API_BASE + "/v1/auth/captcha", {
      method: "GET",
      cache: "no-store"
    })
      .then(function (resp) {
        if (!resp.ok) throw new Error("captcha_http_" + resp.status);
        return resp.json();
      })
      .then(function (data) {
        if (!data || !data.captcha_token || !data.svg_data_uri) {
          throw new Error("invalid_captcha_payload");
        }
        state.captchaToken = String(data.captcha_token);
        if (img) {
          img.src = String(data.svg_data_uri);
          img.classList.remove("is-hidden");
        }
        if (loading) {
          loading.classList.add("is-hidden");
        }
      })
      .catch(function () {
        state.captchaToken = "";
        if (img) {
          img.classList.add("is-hidden");
        }
        if (loading) {
          loading.textContent = state.lang === "zh" ? "点击重试" : "Retry";
          loading.classList.remove("is-hidden");
        }
      });
  }

  function applyLang() {
    var dict = i18n[state.lang];
    document.querySelectorAll("[data-i18n]").forEach(function (node) {
      var key = node.getAttribute("data-i18n");
      if (dict[key] !== undefined) {
        if (key === "hero_sub" || key === "stat_all_val" || key === "cd_label") {
          node.innerHTML = dict[key];
        } else {
          node.textContent = dict[key];
        }
      }
    });
    el("langToggle").textContent = state.lang === "zh" ? "EN" : "中文";
    if (el("otpInput")) {
      el("otpInput").placeholder = state.lang === "zh" ? "输入收到的 6 位数字验证码" : "Enter 6-digit code";
    }
    if (el("pwdInput")) {
      el("pwdInput").placeholder = state.lang === "zh" ? "至少 8 位字符，建议包含字母与数字" : "At least 8 characters";
    }
    if (el("nickInput")) {
      el("nickInput").placeholder = state.lang === "zh" ? "例如：Marcus" : "e.g. Marcus";
    }
    var captchaInputEl = el("captchaInput");
    if (captchaInputEl) {
      captchaInputEl.placeholder = state.lang === "zh" ? "输入右侧计算结果" : "Enter result";
    }
    if (el("sendOtpBtn") && state.otpCooldown <= 0) {
      el("sendOtpBtn").textContent = dict.btn_otp;
    }
    renderSeats();
  }

  function scrollToRegister() {
    el("register").scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(function () {
      var input = el("emailInput");
      if (input) input.focus();
    }, 420);
  }

  function startOtpCooldown(seconds) {
    var btn = el("sendOtpBtn");
    clearInterval(state.otpTimer);
    state.otpCooldown = seconds || 60;
    btn.disabled = true;
    btn.textContent = state.otpCooldown + "s";
    state.otpTimer = setInterval(function () {
      state.otpCooldown -= 1;
      if (state.otpCooldown <= 0) {
        clearInterval(state.otpTimer);
        btn.disabled = false;
        btn.textContent = i18n[state.lang].btn_otp;
      } else {
        btn.textContent = state.otpCooldown + "s";
      }
    }, 1000);
  }

  function getHoneypots() {
    var w = el("hp-website");
    var h = el("hp-field");
    return {
      website: w ? w.value : "",
      hp_field: h ? h.value : ""
    };
  }

  function parseApiError(data, fallback) {
    if (data && data.error && data.error.message) {
      return String(data.error.message);
    }
    return fallback;
  }

  // Bindings
  el("navCta").addEventListener("click", scrollToRegister);
  el("heroRegisterBtn").addEventListener("click", scrollToRegister);
  el("perksJumpBtn").addEventListener("click", scrollToRegister);

  el("langToggle").addEventListener("click", function () {
    state.lang = state.lang === "zh" ? "en" : "zh";
    applyLang();
    updateCountdown();
  });

  if (el("captchaImgBtn")) {
    el("captchaImgBtn").addEventListener("click", function () {
      fetchMathCaptcha();
    });
  }
  if (el("captchaRefreshBtn")) {
    el("captchaRefreshBtn").addEventListener("click", function () {
      fetchMathCaptcha();
    });
  }

  el("sendOtpBtn").addEventListener("click", function () {
    setError("");
    var email = el("emailInput").value.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError(state.lang === "zh" ? "请输入有效的邮箱地址" : "Please enter a valid email address");
      return;
    }
    var captchaAnswer = el("captchaInput") ? el("captchaInput").value.trim() : "";
    if (!state.captchaToken) {
      setError(state.lang === "zh" ? "请先等待或点击刷新图形验证码" : "Please load the verification image first");
      return;
    }
    if (!/^\d{1,4}$/.test(captchaAnswer)) {
      setError(state.lang === "zh" ? "请输入右侧图形算术计算结果" : "Please enter the math verification result");
      return;
    }

    var btn = el("sendOtpBtn");
    btn.disabled = true;
    var hp = getHoneypots();
    var payload = {
      email: email,
      purpose: "register",
      captcha_token: state.captchaToken,
      captcha_answer: captchaAnswer,
      website: hp.website,
      hp_field: hp.hp_field
    };

    fetch(API_BASE + "/v1/auth/send-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    })
      .then(function (resp) {
        return resp.json().then(function (data) {
          return { ok: resp.ok, data: data };
        });
      })
      .then(function (res) {
        if (!res.ok) {
          if (res.data && res.data.error && res.data.error.code === "preregister_full") {
            state.isFull = true;
            state.remainingTotal = 0;
            renderSeats();
            setError(parseApiError(res.data, i18n[state.lang].full_desc));
            return;
          }
          btn.disabled = false;
          fetchMathCaptcha();
          setError(parseApiError(res.data, state.lang === "zh" ? "验证码发送失败，请稍后再试" : "Failed to send code"));
          return;
        }
        var cd = Number(res.data.cooldown_seconds || 60);
        startOtpCooldown(cd);
        fetchMathCaptcha();
        showToast(
          state.lang === "zh"
            ? "验证码已发送至 " + email + "，请填写新图形验证码完成注册。"
            : "Verification code sent to " + email + ". Enter the refreshed math code to register."
        );
      })
      .catch(function () {
        btn.disabled = false;
        setError(state.lang === "zh" ? "网络异常，无法连接注册服务" : "Network error, please try again");
      });
  });

  el("regForm").addEventListener("submit", function (e) {
    e.preventDefault();
    setError("");
    var email = el("emailInput").value.trim().toLowerCase();
    var otp = el("otpInput").value.trim();
    var pwd = el("pwdInput").value;
    var nick = el("nickInput").value.trim();
    var captchaAnswer = el("captchaInput") ? el("captchaInput").value.trim() : "";

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError(state.lang === "zh" ? "请输入有效的邮箱地址" : "Please enter a valid email");
      return;
    }
    if (!/^\d{6}$/.test(otp)) {
      setError(state.lang === "zh" ? "请输入 6 位邮箱验证码" : "Please enter the 6-digit email code");
      return;
    }
    if (pwd.length < 8) {
      setError(state.lang === "zh" ? "密码长度至少为 8 位" : "Password must be at least 8 characters");
      return;
    }
    if (!state.captchaToken) {
      setError(state.lang === "zh" ? "请先等待或点击刷新图形验证码" : "Please load the verification image first");
      return;
    }
    if (!/^\d{1,4}$/.test(captchaAnswer)) {
      setError(state.lang === "zh" ? "请输入右侧图形算术计算结果" : "Please enter the math verification result");
      return;
    }

    var submitBtn = el("submitBtn");
    submitBtn.disabled = true;
    submitBtn.textContent = i18n[state.lang].btn_submitting;

    var hp = getHoneypots();
    var payload = {
      email: email,
      otp_code: otp,
      password: pwd,
      display_name: nick,
      nickname: nick,
      device_fingerprint: state.deviceFingerprint,
      platform: "web",
      captcha_token: state.captchaToken,
      captcha_answer: captchaAnswer,
      website: hp.website,
      hp_field: hp.hp_field
    };
    if (state.signupRef) {
      payload.ref = state.signupRef;
    }

    fetch(API_BASE + "/v1/auth/register", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Jarvis-Platform": "web"
      },
      body: JSON.stringify(payload)
    })
      .then(function (resp) {
        return resp.json().then(function (data) {
          return { ok: resp.ok, data: data };
        });
      })
      .then(function (res) {
        submitBtn.disabled = false;
        submitBtn.textContent = i18n[state.lang].btn_submit;

        if (!res.ok) {
          if (res.data && res.data.error && res.data.error.code === "preregister_full") {
            state.isFull = true;
            state.remainingTotal = 0;
            renderSeats();
            setError(parseApiError(res.data, i18n[state.lang].full_desc));
            return;
          }
          fetchMathCaptcha();
          setError(parseApiError(res.data, state.lang === "zh" ? "预注册失败，请检查输入信息" : "Registration failed"));
          return;
        }

        var d = res.data || {};
        var isOpenTier = d.account_tier === "open" || d.preregister_rank == null;
        if (isOpenTier) {
          var openCredits = Number(d.bonus_credits || 0);
          if (el("recDone")) {
            el("recDone").textContent = state.lang === "zh"
              ? "账号注册成功 · 普通/BYOK 席位"
              : "Account Registered · Open / BYOK Tier";
          }
          el("recRank").textContent = state.lang === "zh"
            ? "普通 / BYOK 席位"
            : "Open / BYOK Tier";
          if (el("recBadge")) {
            el("recBadge").textContent = state.lang === "zh" ? "普通账号" : "Open Member";
          }
          el("recEmail").textContent = email;
          el("recCredits").textContent = state.lang === "zh"
            ? openCredits + " 积分（支持自带 API Key / 本地模型）"
            : openCredits + " Credits (BYOK / Local Models)";
          el("recModel").textContent = state.lang === "zh"
            ? "自带 API Key / 本地模型"
            : "BYOK / Local Models";
          if (el("recDiscV")) {
            el("recDiscV").textContent = state.lang === "zh"
              ? "下批赠送额度优先通知"
              : "Priority notice for next bonus batch";
          }
          if (el("recFpNote")) {
            el("recFpNote").textContent = state.lang === "zh"
              ? "账号注册成功（普通/BYOK 席位）——2027 年 1 月 11 日起可使用自带 API Key / 本地模型登录四端，并优先获得后续批次赠送额度通知。"
              : "Account registered (Open / BYOK Tier) — Sign in across all 4 platforms starting Jan 11, 2027 with your own API Key or local models, with priority notice for future bonus batches.";
          }

          el("regForm").classList.add("is-hidden");
          el("receiptCard").classList.add("show");
          fetchPreregisterStats();
          showToast(
            state.lang === "zh"
              ? "账号注册成功（普通 / BYOK 席位）。"
              : "Account registered (Open / BYOK Tier)."
          );
          return;
        }

        var rank = Number(d.preregister_rank || 0);
        var credits = Number(d.bonus_credits || 100);
        var model = String(d.granted_model || "").trim() ||
          (state.lang === "zh" ? "云端标准模型池 + BYOK" : "Standard Cloud Pool + BYOK");
        var tokenEq = credits >= 200
          ? (state.lang === "zh" ? "约 1,000 万 Token" : "~10M Tokens")
          : (state.lang === "zh" ? "约 500 万 Token" : "~5M Tokens");

        if (el("recDone")) el("recDone").textContent = i18n[state.lang].rec_done;
        if (el("recBadge")) el("recBadge").textContent = i18n[state.lang].rec_badge;
        if (el("recDiscV")) el("recDiscV").textContent = i18n[state.lang].rec_disc_v;
        if (el("recFpNote")) el("recFpNote").textContent = i18n[state.lang].rec_fp_note;
        el("recRank").textContent =
          state.lang === "zh"
            ? "第 #" + rank + " 位内测用户"
            : "Beta Member #" + rank;
        el("recEmail").textContent = email;
        el("recCredits").textContent =
          credits + (state.lang === "zh" ? " 积分（" : " Credits (") + tokenEq + (state.lang === "zh" ? "）" : ")");
        el("recModel").textContent = model;

        el("regForm").classList.add("is-hidden");
        el("receiptCard").classList.add("show");
        fetchPreregisterStats();
        showToast(
          state.lang === "zh"
            ? "预注册成功！你是第 #" + rank + " 位内测用户。"
            : "Success! You are Beta Member #" + rank + "."
        );
      })
      .catch(function () {
        submitBtn.disabled = false;
        submitBtn.textContent = i18n[state.lang].btn_submit;
        setError(state.lang === "zh" ? "网络异常，请稍后重试" : "Network error, please try again");
      });
  });

  el("resetFormBtn").addEventListener("click", function () {
    el("receiptCard").classList.remove("show");
    el("regForm").classList.remove("is-hidden");
    el("otpInput").value = "";
    el("pwdInput").value = "";
    setError("");
    fetchMathCaptcha();
  });

  function copyTextWithFallback(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.className = "sr-copy-ta";
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); } catch (_) {}
        document.body.removeChild(ta);
      });
    }
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.className = "sr-copy-ta";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (_) {}
    document.body.removeChild(ta);
    return Promise.resolve();
  }

  document.querySelectorAll(".copy-qq-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      copyTextWithFallback("678591767").then(function () {
        showToast(
          state.lang === "zh"
            ? "已复制官方 QQ 交流群号：678591767。"
            : "Copied QQ Group ID: 678591767."
        );
      });
    });
  });

  document.querySelectorAll(".dl-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var p = btn.getAttribute("data-platform");
      showToast(
        state.lang === "zh"
          ? p + " 客户端将于 2027-01-11 内测正式上线并同步开放最新构建包，请先完成预注册。"
          : p + " builds open on Jan 11, 2027 for Beta launch. Please pre-register first."
      );
    });
  });

  // Feature category filter
  document.querySelectorAll(".filter-tab").forEach(function (tab) {
    tab.addEventListener("click", function () {
      document.querySelectorAll(".filter-tab").forEach(function (t) {
        t.classList.remove("active");
      });
      tab.classList.add("active");
      var filter = tab.getAttribute("data-filter") || "all";
      document.querySelectorAll(".feature-card").forEach(function (card) {
        var cat = card.getAttribute("data-cat");
        var show = filter === "all" || cat === filter;
        card.classList.toggle("hidden", !show);
      });
    });
  });

  // Live countdown to 2027-01-11 00:00:00 UTC+8
  var launchTargetMs = Date.parse("2027-01-11T00:00:00+08:00");
  var countdownTimer = null;
  function updateCountdown() {
    var node = el("launchCountdown");
    if (!node) return;
    var diff = launchTargetMs - Date.now();
    if (diff <= 0) {
      node.textContent = state.lang === "zh" ? "内测已正式上线" : "Beta is Live";
      return;
    }
    var days = Math.floor(diff / 86400000);
    var hours = Math.floor((diff % 86400000) / 3600000);
    var mins = Math.floor((diff % 3600000) / 60000);
    var secs = Math.floor((diff % 60000) / 1000);
    var pad = function (n) { return String(n).padStart(2, "0"); };
    node.textContent =
      state.lang === "zh"
        ? "倒计时 " + days + " 天 " + pad(hours) + ":" + pad(mins) + ":" + pad(secs)
        : "T-" + days + "d " + pad(hours) + ":" + pad(mins) + ":" + pad(secs);
  }

  function resolveSignupRef() {
    var refRe = /^[a-z0-9_-]{1,32}$/;
    var storageKey = "jarvis_signup_ref";
    try {
      var params = new URLSearchParams(window.location.search || "");
      var raw = params.get("ref");
      if (raw) {
        var cleaned = raw.trim().toLowerCase();
        if (refRe.test(cleaned)) {
          try { localStorage.setItem(storageKey, cleaned); } catch (e) {}
          return cleaned;
        }
      }
    } catch (e) {}
    try {
      var saved = localStorage.getItem(storageKey);
      if (saved) {
        var cleanedSaved = saved.trim().toLowerCase();
        if (refRe.test(cleanedSaved)) return cleanedSaved;
      }
    } catch (e) {}
    return "";
  }

  // Init: start countdown immediately on local clock, independent of API calls
  state.signupRef = resolveSignupRef();
  state.deviceFingerprint = computeFingerprint();
  updateCountdown();
  clearInterval(countdownTimer);
  countdownTimer = setInterval(updateCountdown, 1000);
  applyLang();
  fetchMathCaptcha();
  fetchPreregisterStats();
})();
