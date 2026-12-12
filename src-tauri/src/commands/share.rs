//! 分享码的命令（格式、加密、下载在 content::share）：
//! - 分享者：生成分享码、看自己的分享、取消、存补充包；网上下不到的文件在同一个网络里可以直接给对方
//! - 对方：读分享码、装成新实例或者在同版本的实例里新建一组 Mod；没拿到的文件记在实例里，概览上提示补齐

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::base::task;
use crate::base::util::now_ms;
use crate::commands::instance::root_of;
use crate::content::share::{self, Entry, Lan, Manifest, Pending};
use crate::game::modgroups;
use crate::state::{err, AppState, CmdResult};
use crate::sync::lan::ShareServe;

// ---------- 分享者 ----------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MineFile {
    pub entry: Entry,
    pub abs: String,
    /// 网上下不到
    pub offline: bool,
}

/// 自己生成过的分享（存在 <数据目录>/shares.json，过期的自动丢掉）
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Mine {
    pub id: String,
    pub code: String,
    /// 实例 key（目录 id/实例名）
    pub inst: String,
    pub name: String,
    pub mc: String,
    pub loader: String,
    pub at: u64,
    pub exp: u64,
    pub revoke: String,
    /// 在同一个网络里直接给文件
    pub lan: bool,
    pub files: Vec<MineFile>,
    pub extras: usize,
    #[serde(default)]
    pub skipped: usize,
}

fn mine_path(data: &Path) -> PathBuf {
    data.join("shares.json")
}

fn load_mine(data: &Path) -> Vec<Mine> {
    let now = now_ms();
    std::fs::read(mine_path(data)).ok().and_then(|b| serde_json::from_slice::<Vec<Mine>>(&b).ok()).unwrap_or_default().into_iter().filter(|m| m.exp > now).collect()
}

fn save_mine(data: &Path, list: &[Mine]) -> anyhow::Result<()> {
    crate::base::util::write_json(&mine_path(data), &serde_json::to_value(list)?)
}

fn register(st: &AppState, m: &Mine) {
    if !m.lan {
        return;
    }
    let files = m.files.iter().map(|f| (f.entry.sha1.to_lowercase(), PathBuf::from(&f.abs))).collect();
    st.lan.shares.lock().unwrap().insert(m.id.clone(), Arc::new(ShareServe { key: share::lan_key(&m.code), files }));
}

/// 过期的分享不再给文件
fn prune(app: &AppHandle) -> Vec<Mine> {
    let st = app.state::<AppState>();
    let list = load_mine(&st.data_dir);
    let live: std::collections::HashSet<&str> = list.iter().map(|m| m.id.as_str()).collect();
    let before = st.lan.shares.lock().unwrap().len();
    st.lan.shares.lock().unwrap().retain(|id, _| live.contains(id.as_str()));
    if st.lan.shares.lock().unwrap().len() != before {
        crate::commands::lan::release_server(app);
    }
    list
}

/// 打开时：没过期、开着直接接收的分享接着给文件
pub fn restore(app: &AppHandle) {
    let st = app.state::<AppState>();
    let list = load_mine(&st.data_dir);
    let mut any = false;
    for m in list.iter().filter(|m| m.lan) {
        register(&st, m);
        any = true;
    }
    if any {
        let h = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Err(e) = crate::commands::lan::ensure_server(&h).await {
                eprintln!("分享码的局域网直传没开起来：{e:#}");
            }
        });
    }
}

fn view(m: &Mine) -> Value {
    let count = |f: &dyn Fn(&MineFile) -> bool| m.files.iter().filter(|x| f(x)).count();
    let offline: Vec<&str> = m.files.iter().filter(|f| f.offline).map(|f| f.entry.name()).collect();
    json!({
        "id": m.id, "code": share::pretty(&m.code), "inst": m.inst, "name": m.name, "mc": m.mc, "loader": m.loader,
        "at": m.at, "exp": m.exp, "lan": m.lan, "extras": m.extras, "skipped": m.skipped,
        "mods": count(&|f| f.entry.path.starts_with("mods/")),
        "packs": count(&|f| !f.entry.path.starts_with("mods/")),
        "mr": count(&|f| f.entry.mr.is_some()),
        "cf": count(&|f| f.entry.mr.is_none() && f.entry.cf.is_some()),
        "offline": offline,
    })
}

fn inst_info(state: &AppState, dir: &str, name: &str) -> CmdResult<(PathBuf, String, String, String)> {
    crate::instance::check_name(name).map_err(err)?;
    let root = root_of(state, dir)?;
    let gd = crate::instance::game_dir(&root, name).0;
    let t = state.targets.lock().unwrap();
    let v = t.iter().find(|t| t.id == dir).and_then(|t| t.versions.iter().find(|v| v.name == name)).ok_or("找不到这个实例")?;
    Ok((gd, v.mc.clone().ok_or("无法识别这个实例的游戏版本")?, v.loader.to_lowercase(), v.loader_version.clone().unwrap_or_default()))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CreateOpts {
    pub config: bool,
    pub resourcepacks: bool,
    pub shaderpacks: bool,
    pub options: bool,
    pub servers: bool,
    /// 网上没有的文件允许同一网络的设备直接从本机接收
    pub lan: bool,
}

impl Default for CreateOpts {
    fn default() -> Self {
        CreateOpts { config: true, resourcepacks: true, shaderpacks: true, options: false, servers: true, lan: true }
    }
}

/// 生成分享码
#[tauri::command]
pub async fn share_create(app: AppHandle, state: State<'_, AppState>, dir: String, name: String, opts: CreateOpts) -> CmdResult<Value> {
    crate::notice::gate("share").map_err(err)?;
    let (gd, mc, loader, lv) = inst_info(&state, &dir, &name)?;
    let mut kinds = vec!["mods"];
    if opts.resourcepacks {
        kinds.push("resourcepacks");
    }
    if opts.shaderpacks {
        kinds.push("shaderpacks");
    }
    let found = share::scan(&gd, &kinds).await.map_err(err)?;
    let gd2 = gd.clone();
    let (extras, skipped) = tauri::async_runtime::spawn_blocking(move || share::collect_extras(&gd2, opts.config, opts.options, opts.servers)).await.map_err(|e| e.to_string())?;
    if found.is_empty() && extras.is_empty() {
        return Err("这个实例没有可以分享的 Mod、资源包或配置".into());
    }
    let code = share::new_code();
    let id = share::id_of(&code);
    let offline = found.iter().filter(|f| f.offline).count();
    let lan = if opts.lan && offline > 0 {
        match crate::commands::lan::ensure_server(&app).await {
            Ok((port, hosts)) if !hosts.is_empty() => Some(Lan { hosts, port }),
            _ => None,
        }
    } else {
        None
    };
    let now = now_ms();
    let m = Manifest { v: 1, name: name.clone(), mc: mc.clone(), loader: loader.clone(), lv, files: found.iter().map(|f| f.entry.clone()).collect(), at: now, exp: now + share::DAYS * 86_400_000, lan: lan.clone() };
    let n_extras = extras.len();
    let code2 = code.clone();
    let blob = tauri::async_runtime::spawn_blocking(move || share::pack(&m, &extras).map(|p| share::seal(&code2, &p))).await.map_err(|e| e.to_string())?.map_err(err)?;
    let release = |app: &AppHandle| {
        if lan.is_some() {
            crate::commands::lan::release_server(app);
        }
    };
    if blob.len() > share::LIMIT {
        release(&app);
        return Err(format!("配置文件压缩后有 {}，超过 8 MB 上限。可以不勾选「配置文件」，或改用整合包文件分享", crate::base::util::human_size(blob.len() as u64)));
    }
    let revoke = share::hex(&crate::sync::crypto::random::<16>());
    let exp = match share::upload(&id, blob, &revoke).await {
        Ok(x) => x,
        Err(e) => {
            release(&app);
            return Err(err(e));
        }
    };
    let mine = Mine {
        id,
        code,
        inst: format!("{dir}/{name}"),
        name,
        mc,
        loader,
        at: now,
        exp,
        revoke,
        lan: lan.is_some(),
        files: found.into_iter().map(|f| MineFile { entry: f.entry, abs: f.abs.to_string_lossy().into_owned(), offline: f.offline }).collect(),
        extras: n_extras,
        skipped,
    };
    let mut list = load_mine(&state.data_dir);
    list.push(mine.clone());
    save_mine(&state.data_dir, &list).map_err(err)?;
    register(&state, &mine);
    Ok(view(&mine))
}

/// 自己的分享（`inst` 给了就只看这个实例的）
#[tauri::command]
pub fn share_list(app: AppHandle, inst: Option<String>) -> Vec<Value> {
    prune(&app).iter().filter(|m| inst.as_ref().is_none_or(|i| &m.inst == i)).rev().map(view).collect()
}

/// 取消分享：服务器上删掉，码立刻失效
#[tauri::command]
pub async fn share_revoke(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<()> {
    let list = load_mine(&state.data_dir);
    let Some(m) = list.iter().find(|m| m.id == id).cloned() else { return Ok(()) };
    share::revoke(&m.id, &m.revoke).await.map_err(err)?;
    let rest: Vec<Mine> = list.into_iter().filter(|x| x.id != id).collect();
    save_mine(&state.data_dir, &rest).map_err(err)?;
    state.lan.shares.lock().unwrap().remove(&id);
    crate::commands::lan::release_server(&app);
    Ok(())
}

/// 选一个保存位置（默认放桌面）
async fn save_dialog(app: &AppHandle, title: &str, file: &str, filter: (&str, &[&str])) -> Option<String> {
    #[cfg(not(target_os = "android"))]
    {
        use tauri_plugin_dialog::DialogExt;
        let (tx, rx) = tokio::sync::oneshot::channel();
        let mut d = app.dialog().file().set_title(title).set_file_name(file).add_filter(filter.0, filter.1);
        if let Some(desk) = dirs::desktop_dir() {
            d = d.set_directory(desk);
        }
        d.save_file(move |f| {
            let _ = tx.send(f.map(|p| p.to_string()));
        });
        rx.await.ok().flatten()
    }
    #[cfg(target_os = "android")]
    {
        let _ = (app, title, file, filter);
        None
    }
}

/// 存补充包：网上下不到的那几个文件打成一个 zip，对方不在同一个网络时用微信之类发过去
#[tauri::command]
pub async fn share_fill(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<Option<Value>> {
    let m = load_mine(&state.data_dir).into_iter().find(|m| m.id == id).ok_or("这个分享已过期或已取消")?;
    let files: Vec<(Entry, PathBuf)> = m.files.iter().filter(|f| f.offline).map(|f| (f.entry.clone(), PathBuf::from(&f.abs))).collect();
    if files.is_empty() {
        return Err("这次分享的文件都能在网上下载，不需要补充包".into());
    }
    let safe: String = m.name.chars().map(|c| if r#"\/:*?"<>|"#.contains(c) { '_' } else { c }).collect();
    let Some(out) = save_dialog(&app, "保存补充包", &format!("{safe}-补充包.zip"), ("补充包", &["zip"])).await else { return Ok(None) };
    let (name, out2) = (m.name.clone(), PathBuf::from(&out));
    let n = tauri::async_runtime::spawn_blocking(move || share::write_fill(&out2, &name, &files)).await.map_err(|e| e.to_string())?.map_err(err)?;
    Ok(Some(json!({ "path": out, "files": n })))
}

/// 导出整合包时选保存位置
#[tauri::command]
pub async fn pack_save_path(app: AppHandle, name: String) -> Option<String> {
    let safe: String = name.chars().map(|c| if r#"\/:*?"<>|"#.contains(c) { '_' } else { c }).collect();
    save_dialog(&app, "导出整合包", &format!("{safe}.mrpack"), ("Modrinth 整合包", &["mrpack"])).await
}

// ---------- 对方 ----------

/// 解开的内容先存一份（看完再装不用再下一次）；一天以上的清掉
async fn plain_of(state: &AppState, code: &str) -> anyhow::Result<Vec<u8>> {
    let dir = state.data_dir.join("share-in");
    let id = share::id_of(code);
    let p = dir.join(format!("{id}.zip"));
    if let Ok(b) = std::fs::read(&p) {
        if share::manifest(&b).is_ok() {
            return Ok(b);
        }
    }
    let blob = share::download(&id).await?;
    let plain = share::open(code, &blob)?;
    share::manifest(&plain)?;
    std::fs::create_dir_all(&dir)?;
    for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
        if e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|d| d.as_secs() > 86_400) {
            let _ = std::fs::remove_file(e.path());
        }
    }
    std::fs::write(&p, &plain)?;
    Ok(plain)
}

fn forget_plain(state: &AppState, code: &str) {
    let _ = std::fs::remove_file(state.data_dir.join("share-in").join(format!("{}.zip", share::id_of(code))));
}

fn code_in(text: &str) -> CmdResult<String> {
    share::find_code(text).ok_or_else(|| "没有找到分享码，请检查是否复制完整".to_string())
}

/// 读分享码：内容、本机哪些实例能直接加一组 Mod
#[tauri::command]
pub async fn share_read(state: State<'_, AppState>, text: String) -> CmdResult<Value> {
    crate::notice::gate("share").map_err(err)?;
    let code = code_in(&text)?;
    let plain = plain_of(&state, &code).await.map_err(err)?;
    let m = share::manifest(&plain).map_err(err)?;
    let want: Vec<(String, Option<String>)> = m.files.iter().filter(|f| f.path.starts_with("mods/")).map(|f| (f.name().to_string(), Some(f.sha1.to_lowercase()))).collect();
    let cands: Vec<(String, PathBuf, String)> = state
        .targets
        .lock()
        .unwrap()
        .iter()
        .filter(|t| t.access == "direct")
        .flat_map(|t| t.versions.iter().map(move |v| (t, v)))
        .filter(|(_, v)| v.mc.as_deref() == Some(m.mc.as_str()) && v.loader.to_lowercase() == m.loader)
        .map(|(t, v)| (format!("{}/{}", t.id, v.name), PathBuf::from(&t.path), v.name.clone()))
        .collect();
    let name = m.name.clone();
    let (same, groups, fit) = if m.loader.is_empty() { (vec![], vec![], vec![]) } else { tauri::async_runtime::spawn_blocking(move || crate::commands::mp::match_local(&want, &name, cands)).await.map_err(|e| e.to_string())? };
    let count = |f: &dyn Fn(&Entry) -> bool| m.files.iter().filter(|x| f(x)).count();
    Ok(json!({
        "code": share::pretty(&code), "name": m.name, "mc": m.mc, "loader": m.loader, "lv": m.lv, "at": m.at, "exp": m.exp,
        "mods": count(&|f| f.path.starts_with("mods/")),
        "packs": count(&|f| !f.path.starts_with("mods/")),
        "mr": count(&|f| f.mr.is_some()),
        "cf": count(&|f| f.mr.is_none() && f.cf.is_some()),
        "offline": m.files.iter().filter(|f| !f.online()).map(|f| f.name()).collect::<Vec<_>>(),
        "size": m.files.iter().map(|f| f.size).sum::<u64>(),
        "extras": share::extra_count(&plain),
        "lan": m.lan.is_some(),
        "same": same, "groups": groups, "fit": fit,
    }))
}

/// 下完以后：没拿到的先在同一个网络里找分享者要，还缺的记下来
async fn finish_missing(gd: &Path, code: &str, m: &Manifest, group: Option<String>, missing: Vec<Entry>, task: &Arc<task::TaskEntry>) -> anyhow::Result<usize> {
    let g2 = group.clone();
    let gd2 = gd.to_path_buf();
    let dest = move |e: &Entry| share::dest_of(&gd2, g2.as_deref(), &e.path);
    let left = match (&m.lan, missing.is_empty()) {
        (Some(lan), false) => share::fetch_lan(lan, code, missing, &dest, Some(task)).await,
        _ => missing,
    };
    let n = left.len();
    share::save_pending(gd, &Pending { name: m.name.clone(), code: code.to_string(), lan: m.lan.clone(), group, files: left, at: now_ms() })?;
    Ok(n)
}

fn done_note(prefix: String, left: usize, extras: usize) -> String {
    let mut s = prefix;
    if extras > 0 {
        s.push_str(&format!("，含 {extras} 个配置文件"));
    }
    if left > 0 {
        s.push_str(&format!("。还差 {left} 个文件网上没有，可在实例概览中补齐"));
    }
    s
}

/// 装成一个新实例
#[tauri::command]
pub async fn share_install(app: AppHandle, state: State<'_, AppState>, code: String, dir: String, name: String) -> CmdResult<u64> {
    crate::notice::gate("share").map_err(err)?;
    let code = code_in(&code)?;
    let plain = plain_of(&state, &code).await.map_err(err)?;
    let m = share::manifest(&plain).map_err(err)?;
    crate::instance::check_name(&name).map_err(err)?;
    let root = root_of(&state, &dir)?;
    if root.join("versions").join(&name).exists() {
        return Err(format!("已经有名为「{name}」的实例了，请换一个名称"));
    }
    let target = state.targets.lock().unwrap().iter().find(|t| t.id == dir && t.access == "direct").cloned().ok_or("找不到这个游戏目录")?;
    let task = state.tasks.create(format!("导入分享「{name}」"), format!("{} {}", m.mc, m.loader), format!("{} · {}", target.launcher, target.path));
    let id = task.snapshot().id;
    task::spawn_ticker(app.clone(), task.clone());
    let (net, data_dir) = (state.net.clone(), state.data_dir.clone());
    tauri::async_runtime::spawn(async move {
        let r: anyhow::Result<Option<String>> = async {
            let loader = match crate::game::loaders::LoaderKind::parse(&m.loader) {
                Some(k) if !m.lv.is_empty() => {
                    task.stage(format!("查找 {} {}", m.loader, m.lv));
                    let list = crate::game::loaders::list(&net, k, &m.mc).await?;
                    let v = list.into_iter().find(|x| x.version == m.lv || x.id.contains(m.lv.as_str())).ok_or_else(|| anyhow::anyhow!("找不到 {} {}", m.loader, m.lv))?;
                    Some(crate::game::install::LoaderReq { kind: k.label().into(), id: v.id, version: v.version })
                }
                _ => None,
            };
            let env = crate::game::install::Env { app: Some(app.clone()), net: net.clone(), data_dir };
            let req = crate::game::install::InstallRequest { target_id: target.id.clone(), mc_version: m.mc.clone(), name: name.clone(), loader, overwrite: false };
            crate::game::install::run(&env, target.clone(), req, task.clone()).await?;
            // 一律版本隔离：建了实例自己的 mods
            let gd = PathBuf::from(&target.path).join("versions").join(&name);
            std::fs::create_dir_all(gd.join("mods"))?;
            let gd2 = gd.clone();
            let dest = move |e: &Entry| share::dest_of(&gd2, None, &e.path);
            let missing = share::fetch(&net, &m.files, &dest, &HashMap::new(), &task).await?;
            task.stage("写入配置文件");
            let extras = share::extract_extras(&plain, &gd, true)?;
            let left = finish_missing(&gd, &code, &m, None, missing, &task).await?;
            Ok(Some(done_note(format!("已导入「{name}」：{} 个文件", m.files.len() - left), left, extras)))
        }
        .await;
        if r.is_ok() {
            forget_plain(&app.state::<AppState>(), &code);
        }
        task::finish(&app, &task, r);
        let _ = app.emit("targets-dirty", ());
    });
    Ok(id)
}

/// 在同版本的实例里新建一组 Mod（`group` 给了就是补齐并切到已有的那组）
#[tauri::command]
pub async fn share_group(app: AppHandle, state: State<'_, AppState>, code: String, dir: String, name: String, group: Option<String>) -> CmdResult<u64> {
    crate::notice::gate("share").map_err(err)?;
    let code = code_in(&code)?;
    let plain = plain_of(&state, &code).await.map_err(err)?;
    let m = share::manifest(&plain).map_err(err)?;
    crate::instance::check_name(&name).map_err(err)?;
    let root = root_of(&state, &dir)?;
    let (gd, isolated) = crate::instance::game_dir(&root, &name);
    if !isolated {
        return Err("这个实例没有开启版本隔离，无法新建 Mod 组，请导入为新实例".into());
    }
    crate::commands::modgroups::ensure_idle(&state, &dir, &name)?;
    let task = state.tasks.create(format!("给「{name}」添加分享的 Mod"), format!("{} {}", m.mc, m.loader), String::new());
    let id = task.snapshot().id;
    task::spawn_ticker(app.clone(), task.clone());
    let net = state.net.clone();
    tauri::async_runtime::spawn(async move {
        let r: anyhow::Result<Option<String>> = async {
            task.stage("查看本机已有的文件");
            let gd2 = gd.clone();
            let have = tokio::task::spawn_blocking(move || modgroups::all_files_by_sha1(&gd2)).await?;
            let (gid, fresh) = match group {
                Some(g) => (g, false),
                None => {
                    let gname = modgroups::unique_name(&gd, &format!("{}（分享）", m.name));
                    (modgroups::create(&gd, &gname, false, Some(format!("分享码 · {}", m.name)))?, true)
                }
            };
            let (gd2, g2) = (gd.clone(), gid.clone());
            let dest = move |e: &Entry| share::dest_of(&gd2, Some(&g2), &e.path);
            let missing = match share::fetch(&net, &m.files, &dest, &have, &task).await {
                Ok(x) => x,
                Err(e) => {
                    if fresh {
                        modgroups::discard(&gd, &gid);
                    }
                    return Err(e);
                }
            };
            // 配置只加不改：这个实例原来的配置是玩家自己的
            let extras = share::extract_extras(&plain, &gd, false)?;
            let left = finish_missing(&gd, &code, &m, Some(gid.clone()), missing, &task).await?;
            task.stage("切换 Mod 组");
            if let Err(e) = crate::commands::modgroups::ensure_idle(&app.state::<AppState>(), &dir, &name) {
                anyhow::bail!("{e}");
            }
            modgroups::switch(&gd, &gid)?;
            Ok(Some(done_note(format!("「{name}」已切换到「{}」的 Mod", m.name), left, extras)))
        }
        .await;
        if r.is_ok() {
            forget_plain(&app.state::<AppState>(), &code);
        }
        task::finish(&app, &task, r);
        let _ = app.emit("content-installed", json!({ "dir": dir, "name": name, "kind": "mod" }));
    });
    Ok(id)
}

// ---------- 对方：补齐没拿到的文件 ----------

fn gd_of(state: &AppState, dir: &str, name: &str) -> CmdResult<PathBuf> {
    crate::instance::check_name(name).map_err(err)?;
    Ok(crate::instance::game_dir(&root_of(state, dir)?, name).0)
}

fn pending_view(p: &Pending) -> Value {
    json!({ "name": p.name, "lan": p.lan.is_some(), "at": p.at, "files": p.files.iter().map(|f| json!({ "name": f.name(), "kind": f.path.split('/').next(), "size": f.size })).collect::<Vec<_>>() })
}

/// 这个实例还缺分享里的哪些文件（没有就是 null）
#[tauri::command]
pub fn share_pending(state: State<'_, AppState>, dir: String, name: String) -> CmdResult<Value> {
    let gd = gd_of(&state, &dir, &name)?;
    Ok(share::load_pending(&gd).map(|p| pending_view(&p)).unwrap_or(Value::Null))
}

/// 在同一个网络里直接从分享者那里拿
#[tauri::command]
pub async fn share_pending_lan(state: State<'_, AppState>, dir: String, name: String) -> CmdResult<Value> {
    let gd = gd_of(&state, &dir, &name)?;
    let mut p = share::load_pending(&gd).ok_or("没有需要补齐的文件")?;
    let lan = p.lan.clone().ok_or("分享者没有开启直接接收")?;
    let before = p.files.len();
    let (gd2, g2) = (gd.clone(), p.group.clone());
    let dest = move |e: &Entry| share::dest_of(&gd2, g2.as_deref(), &e.path);
    p.files = share::fetch_lan(&lan, &p.code, std::mem::take(&mut p.files), &dest, None).await;
    share::save_pending(&gd, &p).map_err(err)?;
    Ok(json!({ "got": before - p.files.len(), "left": p.files.len() }))
}

/// 选补充包或者那几个文件本身导入
#[tauri::command]
pub async fn share_pending_pick(app: AppHandle, state: State<'_, AppState>, dir: String, name: String) -> CmdResult<Option<Value>> {
    let gd = gd_of(&state, &dir, &name)?;
    let mut p = share::load_pending(&gd).ok_or("没有需要补齐的文件")?;
    #[cfg(not(target_os = "android"))]
    let picked: Option<Vec<String>> = {
        use tauri_plugin_dialog::DialogExt;
        let (tx, rx) = tokio::sync::oneshot::channel();
        app.dialog().file().set_title("选择补充包或缺少的文件").add_filter("补充包、Mod、资源包", &["zip", "jar"]).pick_files(move |f| {
            let _ = tx.send(f.map(|v| v.into_iter().map(|p| p.to_string()).collect::<Vec<_>>()));
        });
        rx.await.ok().flatten()
    };
    #[cfg(target_os = "android")]
    let picked: Option<Vec<String>> = {
        let _ = &app;
        None
    };
    let Some(paths) = picked else { return Ok(None) };
    let paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    let gd2 = gd.clone();
    let (got, p) = tauri::async_runtime::spawn_blocking(move || share::apply_files(&paths, &mut p, &gd2).map(|n| (n, p))).await.map_err(|e| e.to_string())?.map_err(err)?;
    share::save_pending(&gd, &p).map_err(err)?;
    Ok(Some(json!({ "got": got, "left": p.files.len() })))
}

/// 不补了：不再提示
#[tauri::command]
pub fn share_pending_clear(state: State<'_, AppState>, dir: String, name: String) -> CmdResult<()> {
    let gd = gd_of(&state, &dir, &name)?;
    let _ = std::fs::remove_file(gd.join("LeafStarter").join("share-pending.json"));
    Ok(())
}
