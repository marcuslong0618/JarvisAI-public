//! 系统托盘菜单：在线状态 / 打开主窗口 / 暂停服务 / 退出。
//!
//! 四件事，每一件的存在理由都不同：
//!
//! - **在线状态**：关掉窗口后用户唯一能看到「核心还在不在」的地方。它不是装饰，
//!   而是关闭按钮行为的前提（见 `lib.rs`：关窗只是隐藏）。
//! - **打开主窗口**：托盘里必须能回到界面，否则隐藏窗口等于丢窗口。
//! - **暂停服务**：临时停掉核心而不退出应用。这是笔记本用户的真实需求 ——
//!   开会时不想让一个 HTTP 服务留在后台。
//! - **退出**：真正退出，并且**先**关核心再退进程，否则会留下孤儿进程占着端口。
//!
//! 菜单文案随状态变化（`运行中` / `已暂停` / `已退出`），因为一个永远显示
//! 「运行中」的托盘图标比没有托盘更有害。
//!
//! 实现上有一点容易踩：`TrayIcon` 没有「把菜单取回来」的 getter，而且
//! **`TrayIcon` 一旦被 drop，图标就从托盘消失**。所以这里必须自己留住 `TrayIcon`
//! 和两个需要改文案的 `MenuItem`，放进受管状态（[`TrayHandles`]）。

use std::sync::Mutex;

use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Wry,
};

/// 托盘的菜单项 id。字符串而非枚举：Tauri 的菜单事件给的是 `MenuId(String)`。
pub const ITEM_STATUS: &str = "status";
pub const ITEM_PHONE: &str = "phone";
pub const ITEM_METRICS: &str = "metrics";
pub const ITEM_BRIEFING: &str = "briefing";
pub const ITEM_SHOW: &str = "show";
pub const ITEM_QUICK_CHAT: &str = "quick_chat";
pub const ITEM_PAUSE: &str = "pause";
pub const ITEM_RESTART: &str = "restart";
pub const ITEM_LOGS: &str = "logs";
pub const ITEM_QUIT: &str = "quit";

/// 托盘图标的 id。
const TRAY_ID: &str = "jarvis";

/// 托盘上显示的状态。界面只从这里取文案，避免两处各写一套。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayStatus {
    Running,
    Paused,
    Stopped,
}

impl TrayStatus {
    pub fn label(self) -> &'static str {
        match self {
            TrayStatus::Running => "状态：运行中",
            TrayStatus::Paused => "状态：已暂停",
            TrayStatus::Stopped => "状态：已退出",
        }
    }

    /// 「暂停 / 恢复」按钮上的文案。已退出时给出的是「恢复」——此时进程不在，
    /// 用户唯一想要的动作就是把它拉起来。
    pub fn pause_label(self) -> &'static str {
        match self {
            TrayStatus::Running => "暂停服务",
            TrayStatus::Paused | TrayStatus::Stopped => "恢复服务",
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct TraySummary {
    pub status: TrayStatus,
    pub paired_devices: u64,
    pub today_cost_cny: f64,
    pub active_runs_count: u64,
    pub morning_briefing_enabled: bool,
}

impl Default for TraySummary {
    fn default() -> Self {
        Self {
            status: TrayStatus::Running,
            paired_devices: 0,
            today_cost_cny: 0.0,
            active_runs_count: 0,
            morning_briefing_enabled: false,
        }
    }
}

impl TraySummary {
    pub fn phone_label(&self) -> String {
        if self.paired_devices > 0 {
            format!("手机：已连接 ({} 台)", self.paired_devices)
        } else {
            "手机：等待连接".to_string()
        }
    }

    pub fn metrics_label(&self) -> String {
        format!(
            "今日花费：¥{:.2} · 运行中 {} 项",
            self.today_cost_cny, self.active_runs_count
        )
    }

    pub fn briefing_label(&self) -> &'static str {
        if self.morning_briefing_enabled {
            "定时晨报：已启用"
        } else {
            "定时晨报：已暂停"
        }
    }
}

/// 必须活到进程结束的托盘对象。
///
/// `TrayIcon` 是引用计数的：最后一个实例 drop 时图标被移除。把句柄放进受管状态
/// 是最省事的「活到结束」，同时让 `refresh` 能直接改文案。
struct TrayHandles {
    // 只为了让图标活着。字段本身不被读取，所以显式允许未使用。
    #[allow(dead_code)]
    icon: TrayIcon<Wry>,
    // 注意：`TrayIcon<R>` 的类型参数有默认值（`= Wry`），而 `MenuItem<R>` 没有。
    // 漏写 `<Wry>` 就是一处必然的编译错误，所以这里全部显式写出。
    status_item: MenuItem<Wry>,
    phone_item: MenuItem<Wry>,
    metrics_item: MenuItem<Wry>,
    briefing_item: MenuItem<Wry>,
    pause_item: MenuItem<Wry>,
}

/// 受管状态。`refresh` 可能来自任意线程（启动线程、命令、托盘回调的后台线程），
/// 所以用 `Mutex` 包住。`MenuItem` / `TrayIcon` 的设置方法会自己派发回主线程。
#[derive(Default)]
pub struct TrayState {
    handles: Mutex<Option<TrayHandles>>,
}

/// 建立托盘。必须在 `setup` 里、主线程上调用。
///
/// 图标由调用方传入：`App::default_window_icon()` 在 `setup` 里可用，
/// 而我们不依赖 `AppHandle` 上未核实的同名方法。
pub fn build(app: &AppHandle, icon: Option<Image<'_>>) -> tauri::Result<()> {
    let initial = TraySummary::default();
    let status = MenuItem::with_id(
        app,
        ITEM_STATUS,
        initial.status.label(),
        false,
        None::<&str>,
    )?;
    let phone = MenuItem::with_id(app, ITEM_PHONE, initial.phone_label(), false, None::<&str>)?;
    let metrics = MenuItem::with_id(app, ITEM_METRICS, initial.metrics_label(), false, None::<&str>)?;
    let briefing = MenuItem::with_id(app, ITEM_BRIEFING, initial.briefing_label(), false, None::<&str>)?;
    let show = MenuItem::with_id(app, ITEM_SHOW, "打开 Jarvis", true, None::<&str>)?;
    let quick_chat_item = MenuItem::with_id(app, ITEM_QUICK_CHAT, "快速对话", true, None::<&str>)?;
    let pause = MenuItem::with_id(
        app,
        ITEM_PAUSE,
        initial.status.pause_label(),
        true,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, ITEM_QUIT, "退出", true, None::<&str>)?;
    let restart = MenuItem::with_id(app, ITEM_RESTART, "重启核心", true, None::<&str>)?;
    let logs = MenuItem::with_id(app, ITEM_LOGS, "查看日志目录", true, None::<&str>)?;
    let separator_top = PredefinedMenuItem::separator(app)?;
    let separator_bottom = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[
            &status,
            &phone,
            &metrics,
            &briefing,
            &separator_top,
            &show,
            &quick_chat_item,
            &pause,
            &restart,
            &logs,
            &separator_bottom,
            &quit,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Jarvis Desktop")
        .menu(&menu)
        // 左键直接开窗是桌面应用的通行预期；菜单只走右键。
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().0.as_str() {
            ITEM_SHOW => show_main(app),
            ITEM_QUICK_CHAT => quick_chat(app),
            ITEM_PAUSE => toggle_pause(app),
            ITEM_RESTART => restart_core(app),
            ITEM_LOGS => crate::commands::open_log_dir(app),
            ITEM_QUIT => crate::commands::shutdown_and_exit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });

    if let Some(icon) = icon {
        builder = builder.icon(icon);
    }
    let tray_icon = builder.build(app)?;

    let state = app.state::<TrayState>();
    let mut guard = state
        .handles
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    *guard = Some(TrayHandles {
        icon: tray_icon,
        status_item: status,
        phone_item: phone,
        metrics_item: metrics,
        briefing_item: briefing,
        pause_item: pause,
    });
    Ok(())
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// 显示/聚焦主窗口并把焦点切到「对话」输入框。
pub fn quick_chat(app: &AppHandle) {
    show_main(app);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.eval("window.dispatchEvent(new CustomEvent('jarvis:focus-chat'))");
    }
}

/// 重启核心。和暂停同样会阻塞（等子进程退出），所以同样放进独立线程，不卡住事件循环。
fn restart_core(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(error) = crate::commands::restart(&app) {
            if let Some(sink) = app.state::<crate::supervisor::CoreState>().sink() {
                sink.line("app", &format!("restart_core failed: {error}"));
            }
            crate::commands::sync_tray(&app);
        }
    });
}

fn toggle_pause(app: &AppHandle) {
    // 菜单回调跑在主线程（事件循环）上，而暂停 / 恢复可能阻塞约 1.5 秒（等子进程退出）。
    // 放进独立线程，否则整个菜单与窗口会在这段时间里冻住。
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(error) = crate::commands::toggle(&app) {
            // 恢复失败是可预期的（比如 Python 不见了）。写进日志并刷新托盘，
            // 菜单会翻回「恢复服务」，用户至少知道没成功。
            if let Some(sink) = app.state::<crate::supervisor::CoreState>().sink() {
                sink.line("app", &format!("toggle_service failed: {error}"));
            }
            crate::commands::sync_tray(&app);
        }
    });
}

/// 刷新菜单里的状态行。核心意外退出或恢复后必须调用，否则托盘会一直说「运行中」。
///
/// 先把两个 `MenuItem` 克隆出来再释放锁，然后才去设置文案：设置文案会等待主线程，
/// 若此时仍持有锁，而主线程恰好也在等这把锁，就会死锁。
pub fn refresh_summary(app: &AppHandle, summary: TraySummary) {
    let items = {
        let state = app.state::<TrayState>();
        let guard = state
            .handles
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        guard.as_ref().map(|handles| {
            (
                handles.status_item.clone(),
                handles.phone_item.clone(),
                handles.metrics_item.clone(),
                handles.briefing_item.clone(),
                handles.pause_item.clone(),
            )
        })
    };
    if let Some((status_item, phone_item, metrics_item, briefing_item, pause_item)) = items {
        let _ = status_item.set_text(summary.status.label());
        let _ = phone_item.set_text(summary.phone_label());
        let _ = metrics_item.set_text(summary.metrics_label());
        let _ = briefing_item.set_text(summary.briefing_label());
        let _ = pause_item.set_text(summary.status.pause_label());
    }
}

#[allow(dead_code)]
pub fn refresh(app: &AppHandle, status: TrayStatus) {
    refresh_summary(
        app,
        TraySummary {
            status,
            ..TraySummary::default()
        },
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_track_the_live_state() {
        assert_eq!(TrayStatus::Running.label(), "状态：运行中");
        assert_eq!(TrayStatus::Paused.label(), "状态：已暂停");
        assert_eq!(TrayStatus::Stopped.label(), "状态：已退出");
    }

    #[test]
    fn the_pause_item_offers_the_opposite_action() {
        assert_eq!(TrayStatus::Running.pause_label(), "暂停服务");
        assert_eq!(TrayStatus::Paused.pause_label(), "恢复服务");
        // 已退出的进程不能「暂停」，此时那一项必须是「恢复」。
        assert_eq!(TrayStatus::Stopped.pause_label(), "恢复服务");
    }

    #[test]
    fn every_status_has_a_distinct_label() {
        // 三个状态共用一个文案等于没有状态：用户分不出「我在维护」和「它挂了」。
        let labels = [
            TrayStatus::Running.label(),
            TrayStatus::Paused.label(),
            TrayStatus::Stopped.label(),
        ];
        assert_eq!(
            labels
                .iter()
                .collect::<std::collections::HashSet<_>>()
                .len(),
            3
        );
    }

    #[test]
    fn tray_summary_formats_phone_cost_and_briefing_labels() {
        let s = TraySummary {
            status: TrayStatus::Running,
            paired_devices: 2,
            today_cost_cny: 12.5,
            active_runs_count: 3,
            morning_briefing_enabled: true,
        };
        assert_eq!(s.phone_label(), "手机：已连接 (2 台)");
        assert_eq!(s.metrics_label(), "今日花费：¥12.50 · 运行中 3 项");
        assert_eq!(s.briefing_label(), "定时晨报：已启用");

        let idle = TraySummary::default();
        assert_eq!(idle.phone_label(), "手机：等待连接");
        assert_eq!(idle.briefing_label(), "定时晨报：已暂停");
    }
}
