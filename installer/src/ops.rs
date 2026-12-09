//! 安装、卸载真正动手的部分：解包、注册表、快捷方式、结束正在运行的启动器。界面在 main.rs
//!
//! 装到哪：默认 %LOCALAPPDATA%\LeafStarter（只给当前用户装，不要管理员权限）；装过的按原来的位置。
//! 和以前 NSIS 安装包登记的位置、名字完全一样，所以覆盖安装、自动更新、「应用和功能」里卸载都接得上：
//!   HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\LeafStarter   卸载登记（自动更新会改这里的版本号）
//!   HKCU\Software\PingYi\LeafStarter                                     安装位置
//!   HKCU\Software\Classes\leafstarter                                     leafstarter:// 邀请链接
//!   开始菜单、桌面的 LeafStarter.lnk（AppUserModelID com.leafhub.leafstarter，任务栏固定和跳转列表靠它）

use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::Deserialize;
use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};
use winreg::RegKey;

pub type Result<T> = std::result::Result<T, String>;

/// 装进去的东西叫什么、登记在哪。调试版设了 LS_SETUP_TEST=1 时全部换成测试用的名字，不碰真的安装
pub struct Ident {
    pub name: &'static str,
    pub reg_key: &'static str,
    pub company_key: &'static str,
    pub dir_name: &'static str,
    pub lnk: &'static str,
    pub protocol: bool,
    pub aumid: &'static str,
    /// 启动器自己的数据目录名（%APPDATA% 和 %LOCALAPPDATA% 下面各一个）
    pub data_id: &'static str,
}

pub fn ident() -> &'static Ident {
    static REAL: Ident = Ident {
        name: "LeafStarter",
        reg_key: "LeafStarter",
        company_key: r"Software\PingYi\LeafStarter",
        dir_name: "LeafStarter",
        lnk: "LeafStarter.lnk",
        protocol: true,
        aumid: "com.leafhub.leafstarter",
        data_id: "com.leafhub.leafstarter",
    };
    static TEST: Ident = Ident {
        name: "LeafStarter 安装测试",
        reg_key: "LeafStarterSetupTest",
        company_key: r"Software\PingYi\LeafStarterSetupTest",
        dir_name: "LeafStarterSetupTest",
        lnk: "LeafStarter 安装测试.lnk",
        protocol: false,
        aumid: "com.leafhub.leafstarter.setuptest",
        data_id: "com.leafhub.leafstarter.setuptest",
    };
    if cfg!(debug_assertions) && std::env::var("LS_SETUP_TEST").is_ok_and(|v| v == "1") {
        &TEST
    } else {
        &REAL
    }
}

pub const EXE: &str = "leafstarter.exe";
pub const UNINSTALLER: &str = "uninstall.exe";
/// 卸载时删的文件：装进去的，加上自动更新留下的
const OURS: &[&str] = &[
    EXE,
    "leafstarter.exe.new",
    "leafstarter.exe.old",
    "leafstarter.exe.download",
    "leafstarter.exe.download.part",
    ".leafstarter-write-test",
    UNINSTALLER,
    "LICENSE",
    "NOTICE",
    "THIRD-PARTY-LICENSES.txt",
];

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn hkcu() -> RegKey {
    RegKey::predef(HKEY_CURRENT_USER)
}

fn uninstall_key() -> String {
    format!(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\{}", ident().reg_key)
}

// ---------- 包 ----------

#[derive(Debug, Clone, Deserialize)]
pub struct Entry {
    pub name: String,
    pub size: u64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Header {
    pub version: String,
    pub files: Vec<Entry>,
}

/// 包的格式：brotli 压缩的 [头的长度 u32 LE][头 JSON][各文件内容依次排]
fn open_payload(payload: &'static [u8]) -> Result<(Header, impl Read)> {
    let mut r = brotli_decompressor::Decompressor::new(payload, 1 << 16);
    let mut n = [0u8; 4];
    r.read_exact(&mut n).map_err(|_| "安装包损坏".to_string())?;
    let len = u32::from_le_bytes(n) as usize;
    if len > 1 << 20 {
        return Err("安装包损坏".into());
    }
    let mut h = vec![0u8; len];
    r.read_exact(&mut h).map_err(|_| "安装包损坏".to_string())?;
    let header: Header = serde_json::from_slice(&h).map_err(|_| "安装包损坏".to_string())?;
    for f in &header.files {
        // 只收一层的文件名：包里写什么路径都不能装到外面去
        if f.name.is_empty() || f.name.contains(['/', '\\', ':']) || f.name.starts_with('.') {
            return Err("安装包损坏".into());
        }
    }
    Ok((header, r))
}

pub fn header(payload: &'static [u8]) -> Option<Header> {
    if payload.is_empty() {
        return None;
    }
    open_payload(payload).ok().map(|(h, _)| h)
}

// ---------- 位置 ----------

fn known_folder(id: &windows::core::GUID) -> Option<PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{SHGetKnownFolderPath, KF_FLAG_DEFAULT};
    unsafe {
        let p = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).ok()?;
        let s = p.to_string().ok();
        CoTaskMemFree(Some(p.0 as *const _));
        s.map(PathBuf::from)
    }
}

pub fn local_appdata() -> PathBuf {
    known_folder(&windows::Win32::UI::Shell::FOLDERID_LocalAppData).or_else(|| std::env::var_os("LOCALAPPDATA").map(PathBuf::from)).unwrap_or_else(|| PathBuf::from(r"C:\"))
}

fn roaming_appdata() -> Option<PathBuf> {
    known_folder(&windows::Win32::UI::Shell::FOLDERID_RoamingAppData).or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
}

fn start_menu() -> Option<PathBuf> {
    known_folder(&windows::Win32::UI::Shell::FOLDERID_Programs)
}

fn desktop() -> Option<PathBuf> {
    known_folder(&windows::Win32::UI::Shell::FOLDERID_Desktop)
}

/// 已经装过：(位置, 版本)
pub fn installed() -> Option<(PathBuf, String)> {
    let k = hkcu().open_subkey_with_flags(uninstall_key(), KEY_READ).ok();
    let from_uninst = k.as_ref().and_then(|k| k.get_value::<String, _>("InstallLocation").ok()).map(|s| s.trim().trim_matches('"').to_string());
    let from_company = hkcu().open_subkey_with_flags(ident().company_key, KEY_READ).ok().and_then(|k| k.get_value::<String, _>("").ok());
    let dir = from_uninst.filter(|s| !s.is_empty()).or(from_company).map(PathBuf::from)?;
    if !dir.join(EXE).is_file() {
        return None;
    }
    let ver = k.and_then(|k| k.get_value::<String, _>("DisplayVersion").ok()).unwrap_or_default();
    Some((dir, ver))
}

pub fn default_dir() -> PathBuf {
    installed().map(|(d, _)| d).unwrap_or_else(|| local_appdata().join(ident().dir_name))
}

/// 用户选的文件夹：不是空的、也不是装过的地方，就在里面建一个 LeafStarter（和大多数安装程序一样）
pub fn normalize_pick(p: &Path) -> PathBuf {
    let name_ok = p.file_name().is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case(ident().dir_name));
    let empty = std::fs::read_dir(p).map(|mut r| r.next().is_none()).unwrap_or(true);
    if name_ok || empty || p.join(EXE).is_file() {
        p.to_path_buf()
    } else {
        p.join(ident().dir_name)
    }
}

/// 能不能装在这里：能写、不是系统目录、不在根目录
pub fn check_dir(dir: &Path) -> Result<()> {
    let s = dir.to_string_lossy().to_string();
    if !dir.is_absolute() || s.len() < 4 {
        return Err("请选择一个文件夹".into());
    }
    if dir.parent().is_none() {
        return Err("不能直接装在磁盘根目录，请选择一个文件夹".into());
    }
    let lower = s.to_lowercase();
    let win = std::env::var("WINDIR").unwrap_or_else(|_| r"C:\Windows".into()).to_lowercase();
    if lower.starts_with(&win) {
        return Err("不能装在系统目录".into());
    }
    // 找到已经存在的那一层，试着在里面写一下
    let mut probe = dir.to_path_buf();
    while !probe.exists() {
        match probe.parent() {
            Some(p) => probe = p.to_path_buf(),
            None => return Err("这个位置不存在".into()),
        }
    }
    if probe.is_file() {
        return Err("这里有一个同名文件，请换一个位置".into());
    }
    let t = probe.join(format!(".ls-setup-{}", std::process::id()));
    match std::fs::write(&t, b"x") {
        Ok(_) => {
            let _ = std::fs::remove_file(&t);
            Ok(())
        }
        Err(_) => Err("这个位置没有写入权限，请换一个位置".into()),
    }
}

/// 所在磁盘还剩多少（字节）
pub fn free_space(dir: &Path) -> Option<u64> {
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let mut probe = dir.to_path_buf();
    while !probe.exists() {
        probe = probe.parent()?.to_path_buf();
    }
    let w = wide(&probe.to_string_lossy());
    let mut free = 0u64;
    unsafe { GetDiskFreeSpaceExW(windows::core::PCWSTR(w.as_ptr()), Some(&mut free), None, None).ok()? };
    Some(free)
}

// ---------- 正在运行的启动器 ----------

/// 跑着的、程序就是 exe 的那些进程
pub fn running(exe: &Path) -> Vec<u32> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    let want = exe.to_string_lossy().to_lowercase();
    let mut out = vec![];
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return out };
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut ok = Process32FirstW(snap, &mut e).is_ok();
        while ok {
            let name = String::from_utf16_lossy(&e.szExeFile[..e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len())]);
            if name.eq_ignore_ascii_case(EXE) && e.th32ProcessID != std::process::id() {
                if let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, e.th32ProcessID) {
                    let mut buf = [0u16; 1024];
                    let mut n = buf.len() as u32;
                    if QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, windows::core::PWSTR(buf.as_mut_ptr()), &mut n).is_ok() && String::from_utf16_lossy(&buf[..n as usize]).to_lowercase() == want {
                        out.push(e.th32ProcessID);
                    }
                    let _ = CloseHandle(h);
                }
            }
            ok = Process32NextW(snap, &mut e).is_ok();
        }
        let _ = CloseHandle(snap);
    }
    out
}

/// 结束这些进程，等它们真的退出（文件才放得开）
pub fn kill(pids: &[u32]) {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE};
    for &pid in pids {
        unsafe {
            if let Ok(h) = OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, false, pid) {
                let _ = TerminateProcess(h, 0);
                WaitForSingleObject(h, 5000);
                let _ = CloseHandle(h);
            }
        }
    }
}

// ---------- 快捷方式 ----------

struct Com;
impl Com {
    fn init() -> Com {
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        }
        Com
    }
}
impl Drop for Com {
    fn drop(&mut self) {
        unsafe { windows::Win32::System::Com::CoUninitialize() };
    }
}

fn make_shortcut(lnk: &Path, target: &Path, dir: &Path) -> Result<()> {
    use windows::core::{Interface, HSTRING};
    use windows::Win32::Storage::EnhancedStorage::PKEY_AppUserModel_ID;
    use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
    use windows::Win32::System::Com::{CoCreateInstance, IPersistFile, CLSCTX_INPROC_SERVER};
    use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
    let _com = Com::init();
    unsafe {
        let sl: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).map_err(|e| format!("建不了快捷方式：{e}"))?;
        sl.SetPath(&HSTRING::from(target.as_os_str())).map_err(|e| e.to_string())?;
        sl.SetWorkingDirectory(&HSTRING::from(dir.as_os_str())).map_err(|e| e.to_string())?;
        sl.SetIconLocation(&HSTRING::from(target.as_os_str()), 0).map_err(|e| e.to_string())?;
        sl.SetDescription(&HSTRING::from("Minecraft 启动器")).map_err(|e| e.to_string())?;
        let ps: IPropertyStore = sl.cast().map_err(|e| e.to_string())?;
        ps.SetValue(&PKEY_AppUserModel_ID, &PROPVARIANT::from(ident().aumid)).map_err(|e| e.to_string())?;
        ps.Commit().map_err(|e| e.to_string())?;
        let pf: IPersistFile = sl.cast().map_err(|e| e.to_string())?;
        if let Some(p) = lnk.parent() {
            let _ = std::fs::create_dir_all(p);
        }
        pf.Save(&HSTRING::from(lnk.as_os_str()), true).map_err(|e| format!("快捷方式存不下：{e}"))?;
    }
    Ok(())
}

/// 快捷方式指向哪里（读不了就是 None）
fn shortcut_target(lnk: &Path) -> Option<PathBuf> {
    use windows::core::{Interface, HSTRING};
    use windows::Win32::System::Com::{CoCreateInstance, IPersistFile, CLSCTX_INPROC_SERVER, STGM_READ};
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
    let _com = Com::init();
    unsafe {
        let sl: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
        let pf: IPersistFile = sl.cast().ok()?;
        pf.Load(&HSTRING::from(lnk.as_os_str()), STGM_READ).ok()?;
        let mut buf = [0u16; 1024];
        sl.GetPath(&mut buf, std::ptr::null_mut(), 0).ok()?;
        let s = String::from_utf16_lossy(&buf[..buf.iter().position(|&c| c == 0).unwrap_or(0)]);
        (!s.is_empty()).then(|| PathBuf::from(s))
    }
}

fn same_path(a: &Path, b: &Path) -> bool {
    a.to_string_lossy().trim_end_matches('\\').eq_ignore_ascii_case(b.to_string_lossy().trim_end_matches('\\'))
}

/// 这个快捷方式是不是指向装在 dir 里的启动器（指向别处的是用户自己建的，别删）
fn ours(lnk: &Path, dir: &Path) -> bool {
    lnk.is_file() && shortcut_target(lnk).is_none_or(|t| t.parent().is_some_and(|p| same_path(p, dir)))
}

pub fn desktop_shortcut_exists() -> bool {
    desktop().is_some_and(|d| d.join(ident().lnk).is_file())
}

// ---------- 装 ----------

pub struct Options {
    pub dir: PathBuf,
    pub desktop: bool,
}

/// 装。progress(已完成, 总量, 说明)
pub fn install(payload: &'static [u8], opts: &Options, progress: &mut dyn FnMut(u64, u64, &str)) -> Result<()> {
    let (header, mut r) = open_payload(payload)?;
    let dir = &opts.dir;
    check_dir(dir)?;
    std::fs::create_dir_all(dir).map_err(|e| format!("建不了安装目录：{e}"))?;
    let exe = dir.join(EXE);
    // 还开着的启动器先关掉，不然 exe 换不了
    let pids = running(&exe);
    if !pids.is_empty() {
        progress(0, 1, "正在关闭 LeafStarter");
        kill(&pids);
    }
    let total: u64 = header.files.iter().map(|f| f.size).sum::<u64>().max(1);
    let mut done = 0u64;
    progress(0, total, "正在解压文件");
    // 先全部解到 .ls-new，都成功了再一个个换上：中途出错不会留下一半新一半旧
    let mut staged = vec![];
    let mut buf = vec![0u8; 256 * 1024];
    for f in &header.files {
        let tmp = dir.join(format!("{}.ls-new", f.name));
        let mut out = std::fs::File::create(&tmp).map_err(|e| format!("写不了 {}：{e}", f.name))?;
        let mut left = f.size;
        while left > 0 {
            let n = (left as usize).min(buf.len());
            r.read_exact(&mut buf[..n]).map_err(|_| "安装包损坏".to_string())?;
            out.write_all(&buf[..n]).map_err(|e| format!("写不了 {}：{e}", f.name))?;
            left -= n as u64;
            done += n as u64;
            progress(done.min(total - 1), total, "正在解压文件");
        }
        drop(out);
        staged.push((tmp, dir.join(&f.name)));
    }
    progress(total - 1, total, "正在完成安装");
    for (tmp, dst) in &staged {
        let mut ok = false;
        // 杀毒软件扫描、刚退出的进程可能还占着一小会儿：多试几次
        for _ in 0..20 {
            let _ = std::fs::remove_file(dst);
            // 改名不行（个别环境下 AppData 被重定向到别的盘）就复制
            if std::fs::rename(tmp, dst).is_ok() || std::fs::copy(tmp, dst).is_ok() {
                let _ = std::fs::remove_file(tmp);
                ok = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
        if !ok {
            for (t, _) in &staged {
                let _ = std::fs::remove_file(t);
            }
            return Err(format!("{} 被占用，换不上新文件。请关闭 LeafStarter 后重试", dst.file_name().unwrap_or_default().to_string_lossy()));
        }
    }
    // 自动更新留下的旧文件
    for n in ["leafstarter.exe.new", "leafstarter.exe.old", "leafstarter.exe.download", "leafstarter.exe.download.part"] {
        let _ = std::fs::remove_file(dir.join(n));
    }
    register(dir, &header.version, total)?;
    if let Some(sm) = start_menu() {
        make_shortcut(&sm.join(ident().lnk), &exe, dir)?;
    }
    if opts.desktop {
        if let Some(d) = desktop() {
            make_shortcut(&d.join(ident().lnk), &exe, dir)?;
        }
    }
    notify_assoc();
    progress(total, total, "安装完成");
    Ok(())
}

fn register(dir: &Path, version: &str, bytes: u64) -> Result<()> {
    let id = ident();
    let exe = dir.join(EXE);
    let q = |p: &Path| format!("\"{}\"", p.display());
    let e = |x: std::io::Error| format!("写不了注册表：{x}");
    let (k, _) = hkcu().create_subkey(uninstall_key()).map_err(e)?;
    k.set_value("DisplayName", &id.name).map_err(e)?;
    k.set_value("DisplayVersion", &version).map_err(e)?;
    k.set_value("Publisher", &"PingYi").map_err(e)?;
    k.set_value("DisplayIcon", &q(&exe)).map_err(e)?;
    k.set_value("InstallLocation", &q(dir)).map_err(e)?;
    k.set_value("UninstallString", &q(&dir.join(UNINSTALLER))).map_err(e)?;
    k.set_value("QuietUninstallString", &format!("{} /S", q(&dir.join(UNINSTALLER)))).map_err(e)?;
    k.set_value("MainBinaryName", &EXE).map_err(e)?;
    k.set_value("URLInfoAbout", &"https://leafstarter.pingyi.me").map_err(e)?;
    k.set_value("EstimatedSize", &((bytes / 1024) as u32)).map_err(e)?;
    k.set_value("NoModify", &1u32).map_err(e)?;
    k.set_value("NoRepair", &1u32).map_err(e)?;
    let (c, _) = hkcu().create_subkey(id.company_key).map_err(e)?;
    c.set_value("", &dir.to_string_lossy().to_string()).map_err(e)?;
    if id.protocol {
        let (p, _) = hkcu().create_subkey(r"Software\Classes\leafstarter").map_err(e)?;
        p.set_value("", &"URL:LeafStarter").map_err(e)?;
        p.set_value("URL Protocol", &"").map_err(e)?;
        let (i, _) = p.create_subkey("DefaultIcon").map_err(e)?;
        i.set_value("", &format!("{},0", exe.display())).map_err(e)?;
        let (cmd, _) = p.create_subkey(r"shell\open\command").map_err(e)?;
        cmd.set_value("", &format!("{} \"%1\"", q(&exe))).map_err(e)?;
    }
    Ok(())
}

fn notify_assoc() {
    use windows::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
}

// ---------- 卸 ----------

/// 这个文件夹像不像装 LeafStarter 的地方（卸载前核对，免得删错）
pub fn looks_installed(dir: &Path) -> bool {
    dir.join(EXE).is_file() || dir.join(UNINSTALLER).is_file()
}

/// 卸载。purge：连启动器的数据（账户、设置、下载的 Java 等）一起删；游戏目录从来不动
pub fn uninstall(dir: &Path, purge: bool, progress: &mut dyn FnMut(u64, u64, &str)) -> Result<()> {
    let id = ident();
    let total = if purge { 5 } else { 4 };
    let exe = dir.join(EXE);
    progress(0, total, "正在关闭 LeafStarter");
    kill(&running(&exe));
    progress(1, total, "正在删除程序文件");
    for n in OURS {
        let p = dir.join(n);
        for _ in 0..10 {
            if !p.exists() || std::fs::remove_file(&p).is_ok() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(200));
        }
    }
    // 只删空的文件夹：用户自己放进去的东西不动
    let _ = std::fs::remove_dir(dir);
    progress(2, total, "正在移除快捷方式");
    for lnk in [start_menu(), desktop()].into_iter().flatten().map(|d| d.join(id.lnk)) {
        if ours(&lnk, dir) {
            let _ = std::fs::remove_file(&lnk);
        }
    }
    progress(3, total, "正在清理注册信息");
    let _ = hkcu().delete_subkey_all(uninstall_key());
    let _ = hkcu().delete_subkey_all(id.company_key);
    let _ = hkcu().delete_subkey(r"Software\PingYi");
    if id.protocol {
        let cmd: Option<String> = hkcu().open_subkey_with_flags(r"Software\Classes\leafstarter\shell\open\command", KEY_READ).ok().and_then(|k| k.get_value("").ok());
        if cmd.is_some_and(|c| c.to_lowercase().contains(&exe.to_string_lossy().to_lowercase())) {
            let _ = hkcu().delete_subkey_all(r"Software\Classes\leafstarter");
        }
    }
    notify_assoc();
    if purge {
        progress(4, total, "正在删除启动器数据");
        for base in [roaming_appdata(), Some(local_appdata())].into_iter().flatten() {
            let d = base.join(id.data_id);
            if d.is_dir() {
                let _ = std::fs::remove_dir_all(&d);
            }
        }
    }
    progress(total, total, "已卸载");
    Ok(())
}

// ---------- 杂项 ----------

/// 选文件夹（系统的对话框，挂在安装窗口下面）
pub fn pick_folder(owner: isize, start: &Path) -> Option<PathBuf> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, IShellItem, SHCreateItemFromParsingName, FOS_FORCEFILESYSTEM, FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, SIGDN_FILESYSPATH};
    let _com = Com::init();
    unsafe {
        let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).ok()?;
        let o = d.GetOptions().ok()?;
        d.SetOptions(o | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST).ok()?;
        let _ = d.SetTitle(&HSTRING::from("选择安装位置"));
        let mut s = start.to_path_buf();
        while !s.is_dir() {
            match s.parent() {
                Some(p) => s = p.to_path_buf(),
                None => break,
            }
        }
        if let Ok(item) = SHCreateItemFromParsingName::<_, _, IShellItem>(&HSTRING::from(s.as_os_str()), None) {
            let _ = d.SetFolder(&item);
        }
        d.Show(Some(HWND(owner as *mut _))).ok()?;
        let r = d.GetResult().ok()?;
        let p = r.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
        let s = p.to_string().ok();
        windows::Win32::System::Com::CoTaskMemFree(Some(p.0 as *const _));
        s.map(PathBuf::from)
    }
}

/// 用浏览器打开（只给自己的网站和源码仓库）
pub fn open_url(url: &str) {
    use windows::core::HSTRING;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    const OK: &[&str] = &["https://leafstarter.pingyi.me", "https://github.com/RiWuPingPY/LeafStarter", "https://go.microsoft.com/fwlink/"];
    if !OK.iter().any(|p| url.starts_with(p)) || url.chars().any(|c| c.is_whitespace() || c == '"') {
        return;
    }
    unsafe {
        ShellExecuteW(None, &HSTRING::from("open"), &HSTRING::from(url), None, None, SW_SHOWNORMAL);
    }
}

/// Windows 11 上窗口圆角（Windows 10 没有这个，保持直角）
pub fn round_corners(hwnd: isize) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND};
    unsafe {
        let pref = DWMWCP_ROUND;
        let _ = DwmSetWindowAttribute(HWND(hwnd as *mut _), DWMWA_WINDOW_CORNER_PREFERENCE, &pref as *const _ as *const _, std::mem::size_of_val(&pref) as u32);
    }
}

pub fn message_box(text: &str, yes_no: bool) -> bool {
    use windows::core::HSTRING;
    use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, IDYES, MB_ICONINFORMATION, MB_OK, MB_YESNO};
    unsafe { MessageBoxW(None, &HSTRING::from(text), &HSTRING::from("LeafStarter"), if yes_no { MB_YESNO | MB_ICONINFORMATION } else { MB_OK | MB_ICONINFORMATION }) == IDYES }
}

/// 起一个不跟着这边走的进程
pub fn spawn_detached(exe: &Path, args: &[&str]) -> bool {
    use std::os::windows::process::CommandExt;
    let mut c = std::process::Command::new(exe);
    c.args(args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    if let Some(d) = exe.parent() {
        c.current_dir(d);
    }
    c.creation_flags(0x0000_0008 | 0x0100_0000);
    if c.spawn().is_ok() {
        return true;
    }
    c.creation_flags(0x0000_0008);
    c.spawn().is_ok()
}

/// 退出几秒后删掉这些文件 / 文件夹（卸载程序删自己、界面用过的临时目录）
pub fn delete_later(files: &[PathBuf], dirs: &[PathBuf]) {
    use std::os::windows::process::CommandExt;
    let mut cmd = String::from("ping -n 4 127.0.0.1 >nul");
    for f in files {
        cmd.push_str(&format!(" & del /f /q \"{}\"", f.display()));
    }
    for d in dirs {
        cmd.push_str(&format!(" & rmdir /s /q \"{}\"", d.display()));
    }
    let _ = std::process::Command::new("cmd.exe").raw_arg(format!("/d /c \"{cmd}\"")).creation_flags(0x0800_0000 | 0x0000_0008).spawn();
}
