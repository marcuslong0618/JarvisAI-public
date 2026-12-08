export interface PrivacySection {
  title: string;
  items: readonly string[];
}

export const PRIVACY_POLICY_META = {
  title: 'JarvisAI 隐私政策',
  effectiveDate: '2026 年 12 月 8 日',
  scope: 'JarvisAI 移动端应用（iOS / Android）及 Jarvis Desktop 桌面端应用（macOS / Windows）',
  summary:
    '感谢您使用 JarvisAI。JarvisAI 是一款本地优先（Local-First）的开源个人 AI 助手。我们高度重视您的隐私与数据主权，本隐私政策旨在清晰、如实地说明我们如何处理您的数据、为何申请相关系统权限以及您对数据享有的控制权。',
  issuesUrl: 'https://github.com/marcuslong0618/JarvisAI-public/issues',
  contactEmail: 'kailongmei@gmail.com',
} as const;

export const PRIVACY_POLICY_SECTIONS: readonly PrivacySection[] = [
  {
    title: '一、核心原则：本地优先，开发者零收集',
    items: [
      '无中心化数据收集：JarvisAI 开发者不运营收集、存储、分析或出售用户聊天记录、长期记忆、本地文件、语音或 API 密钥的中心化服务器。',
      '数据完全归您掌控：您的所有核心数据均保存在您自己的终端设备中（手机本地数据库、系统安全存储区，以及您主动配对的个人电脑本地目录）。',
      '无广告追踪：本应用不集成第三方广告 SDK，不进行跨应用行为追踪（IDFA / App Tracking）。',
    ],
  },
  {
    title: '二、本地存储与跨设备同步的数据',
    items: [
      '1. 对话记录与长期记忆（JME / JKG）：默认仅保存在您的手机本地 SQLite 数据库中。仅当您在设置中主动开启「接受服务端连接」并通过 6 位核对码弹窗明确同意与个人电脑配对后，数据才会在手机与个人电脑之间通过局域网或私有虚拟专网双向同步。',
      '2. API 密钥与配对令牌：您自行填入的第三方大模型 API Key 与设备配对令牌仅加密保存在手机系统安全存储区（iOS Keychain / Android Keystore）及个人电脑受保护的配置目录中，绝不上传至开发者服务器，亦不写入明文日志。',
      '3. 桌面端用量统计（CC Switch）：启用桌面端成本看板时，应用仅以只读模式读取本机 ~/.cc-switch/cc-switch.db 中的用量与费用统计，严格隔离且绝不读取第三方服务商密钥字段。',
      '4. 本地文件、流媒体与系统操作：文件检索与免下载流媒体播放严格限定在您主动授权的白名单目录内，采用短时效单文件令牌传输，不暴露本机路径；文件清理、下载、安装或驱动本机 Coding Agent 均须您明确批准，清理仅移入系统废纸篓。',
    ],
  },
  {
    title: '三、您主动调用的第三方服务',
    items: [
      'JarvisAI 采用 BYOK（自带密钥）模式，以下数据仅在您主动发起对应请求时由您的设备直接发送至相关第三方服务，不经过 JarvisAI 开发者中转：',
      '1. 第三方大模型与语音服务商：对话、图片、文档或语音转写（STT）请求直接发送至您自行配置的服务商接口（如 OpenAI、Anthropic、Google、DeepSeek 或自定义兼容端点）。',
      '2. 联网搜索与实时数据工具：开启联网、查询行情或天气时，仅向对应公开接口（如 Yahoo Finance、Open-Meteo 或您配置的搜索引擎）发送必要查询词、城市名或标的代码。',
      '3. 应用更新检查：检查应用更新时，仅向 Expo Updates 或 GitHub Releases 公开接口请求版本元数据，不发送任何个人对话或记忆数据。',
    ],
  },
  {
    title: '四、系统权限申请说明',
    items: [
      '相机与相册权限（移动端）：仅在您主动拍照或选图进行视觉问答时使用，原始图片仅保留在本地沙盒，不写入长期记忆库。',
      '麦克风权限（移动端 / 桌面端）：仅在主动按住说话或进入语音模式时录音转写，临时音频用后及时清理。',
      '本地网络权限（iOS）：仅用于在同一 Wi-Fi 局域网内发现并连接您自己的 Jarvis Desktop 桌面端。',
      '文件、辅助功能与自动化权限（macOS 桌面端）：仅用于您授权目录的文件检索、流媒体服务、全局快捷键呼出及将清理文件移入废纸篓。',
    ],
  },
  {
    title: '五、您的数据权利与删除方式',
    items: [
      '随时查看、修改与删除：您可在应用内随时编辑或删除任意对话、长期记忆、模型配置、API Key 及已配对设备。',
      '彻底清除本地数据：卸载移动端应用，或删除电脑端 ~/.jarvis-desktop/ 配置与数据目录，即可彻底清除全部本地数据。',
      '未来可选云端账号说明：当前版本无需注册云端账号即可完整使用。如未来引入可选云端同步或订阅账号体系，我们将在上线前更新本隐私政策，并提供一键注销与彻底删除云端数据入口。',
    ],
  },
  {
    title: '六、未成年人保护',
    items: [
      '本应用主要面向具备完全民事行为能力的成年开发者与个人用户。若您未满 18 周岁（或所在司法辖区法定成年年龄），请在监护人的指导和同意下使用本应用及配置第三方 AI 服务。',
    ],
  },
  {
    title: '七、政策更新与联系我们',
    items: [
      '如因功能演进或法律法规要求更新本隐私政策，我们将在开源仓库及应用「关于」页面同步公布最新版本并更新生效日期。',
      '开源仓库 Issues：https://github.com/marcuslong0618/JarvisAI-public/issues',
      '联系邮箱：kailongmei@gmail.com',
    ],
  },
];
