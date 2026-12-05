//! 无边框全屏：游戏按窗口模式启动，窗口一出来就去掉边框、铺满它所在的显示器。
//!
//! 为什么不用游戏自己的全屏：那是独占全屏，进出都要切一次显示模式。显示器开着 HDR 时，
//! 每次切换（打开游戏、切到桌面、再切回来）都要黑好几秒。无边框窗口不切显示模式，切换是瞬间的。
//!
//! 游戏里按 F11 照样能进独占全屏；再按一次回到带边框的窗口时，这里会再把它铺满。
//!
//! 窗口比屏幕高 1 像素（多出的一行在屏幕外，看不见）：和屏幕严丝合缝的无边框窗口，显卡驱动（NVIDIA 的 OpenGL）
//! 会当成独占全屏来处理，开着 HDR 照样切显示模式、照样黑屏；差 1 像素它就不这么认了。
//!
//! GLFW 不知道边框被我们去掉了：游戏之后再设一次窗口大小（NeoForge 把预加载窗口交给游戏时就会），
//! 它会按「带边框」去算外框，窗口四边各大出一圈、画面被裁掉。所以铺过的窗口要一直盯着，没对齐就再铺一次。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
#[cfg(windows)]
use std::time::Duration;

/// 盯着游戏窗口的后台线程；丢掉这个值线程就停
pub struct Borderless(Arc<AtomicBool>);

impl Borderless {
    /// 盯着这个进程的游戏窗口：一出现带边框的就铺满屏幕，直到游戏退出
    pub fn watch(pid: u32) -> Borderless {
        let stop = Arc::new(AtomicBool::new(false));
        #[cfg(windows)]
        {
            let s = stop.clone();
            let _ = std::thread::Builder::new().name("borderless".into()).spawn(move || {
                let mut fitted = std::collections::HashSet::new();
                while !s.load(Ordering::Relaxed) {
                    imp::sweep(pid, &mut fitted);
                    // 窗口出来之前看得勤一点，免得先看到一个小窗口再变大
                    std::thread::sleep(Duration::from_millis(if fitted.is_empty() { 100 } else { 250 }));
                }
            });
        }
        #[cfg(not(windows))]
        let _ = pid;
        Borderless(stop)
    }
}

impl Drop for Borderless {
    fn drop(&mut self) {
        self.0.store(true, Ordering::Relaxed);
    }
}

/// 游戏窗口的窗口类：26.x 换成了 SDL（SDL_app），1.13 起到 1.21 是 GLFW（GLFW30），1.12 及以前是 LWJGL 2（LWJGL）。
/// GLFW 自己的隐藏辅助窗口（GLFW3 Helper）不可见，会在可见性那一步被跳过
#[cfg_attr(not(windows), allow(dead_code))]
fn is_game_class(name: &str) -> bool {
    name.starts_with("GLFW") || name == "LWJGL" || name == "SDL_app"
}

#[cfg(windows)]
mod imp {
    use std::collections::HashSet;

    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible, IsZoomed, SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE, GWL_STYLE, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER, SW_RESTORE, WS_CAPTION, WS_EX_CLIENTEDGE, WS_EX_DLGMODALFRAME, WS_EX_STATICEDGE,
        WS_EX_WINDOWEDGE, WS_MAXIMIZEBOX, WS_POPUP, WS_THICKFRAME,
    };

    struct Found {
        pid: u32,
        windows: Vec<HWND>,
    }

    unsafe extern "system" fn each(h: HWND, l: LPARAM) -> BOOL {
        // SAFETY: l 是 sweep 里传进来的 &mut Found，EnumWindows 返回前一直有效
        let found = unsafe { &mut *(l.0 as *mut Found) };
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(h, Some(&mut pid)) };
        if pid == found.pid && unsafe { IsWindowVisible(h) }.as_bool() {
            let mut buf = [0u16; 64];
            let n = unsafe { GetClassNameW(h, &mut buf) };
            if n > 0 && super::is_game_class(&String::from_utf16_lossy(&buf[..n as usize])) {
                found.windows.push(h);
            }
        }
        true.into()
    }

    /// 把这个进程的游戏窗口铺满屏幕。`fitted`：铺过的窗口（句柄），之后被游戏挪歪了要再铺
    pub fn sweep(pid: u32, fitted: &mut HashSet<isize>) {
        let mut found = Found { pid, windows: vec![] };
        // SAFETY: 回调只在 EnumWindows 执行期间被调用，found 活得比它长
        let _ = unsafe { EnumWindows(Some(each), LPARAM(&mut found as *mut Found as isize)) };
        for &h in &found.windows {
            // SAFETY: h 是刚枚举到的窗口句柄；窗口要是这期间关了，下面的调用只会失败，不会出错
            unsafe { fit(h, fitted) };
        }
    }

    fn same(a: &RECT, b: &RECT) -> bool {
        (a.left, a.top, a.right, a.bottom) == (b.left, b.top, b.right, b.bottom)
    }

    unsafe fn fit(h: HWND, fitted: &mut HashSet<isize>) {
        unsafe {
            if IsIconic(h).as_bool() {
                return;
            }
            let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
            if !GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &mut mi).as_bool() {
                return;
            }
            let screen = mi.rcMonitor;
            let target = RECT { bottom: screen.bottom + 1, ..screen };
            let style = GetWindowLongPtrW(h, GWL_STYLE) as u32;
            if style & (WS_CAPTION.0 | WS_THICKFRAME.0) == 0 {
                // 已经没边框：没铺过的不归我们管（Mod 的无边框小窗）；和屏幕一样大的是游戏自己进了独占全屏（F11），也不动；
                // 铺过的、现在又对不齐，就是被游戏按带边框的算法挪歪了，再铺一次
                let mut now = RECT::default();
                if !fitted.contains(&(h.0 as isize)) || GetWindowRect(h, &mut now).is_err() || same(&now, &target) || same(&now, &screen) {
                    return;
                }
            } else {
                if IsZoomed(h).as_bool() {
                    let _ = ShowWindow(h, SW_RESTORE);
                }
                let style = GetWindowLongPtrW(h, GWL_STYLE) as u32;
                SetWindowLongPtrW(h, GWL_STYLE, ((style & !(WS_CAPTION.0 | WS_THICKFRAME.0 | WS_MAXIMIZEBOX.0)) | WS_POPUP.0) as isize);
                let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
                SetWindowLongPtrW(h, GWL_EXSTYLE, (ex & !(WS_EX_DLGMODALFRAME.0 | WS_EX_CLIENTEDGE.0 | WS_EX_STATICEDGE.0 | WS_EX_WINDOWEDGE.0)) as isize);
                fitted.insert(h.0 as isize);
            }
            let r = target;
            let _ = SetWindowPos(h, None, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_FRAMECHANGED | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_NOACTIVATE);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn game_window_classes() {
        assert!(is_game_class("GLFW30"));
        assert!(is_game_class("LWJGL"));
        assert!(is_game_class("SDL_app"));
        assert!(!is_game_class("SunAwtFrame"));
        assert!(!is_game_class("IME"));
    }
}
