// 真程序的数据层。
// 在 LeafStarter 里运行时：用后端扫到的游戏目录、版本、Mod、存档、任务和 Java 换掉 data.js 里的示例数据。
// 在浏览器里直接打开（线上原型、官网演示）时：REAL 是 false，这里什么都不做，界面照旧用示例数据。
import { DIRS, INSTANCES, ACCOUNTS, JAVAS, VERSIONS, TASKS, hue, javaNeedOf, setLoaderSource } from './data.js';
import { store } from './ui.js';
import { skinFace } from './scene.js';
import { ORG } from './rail.js';

const T = window.__TAURI__;
export const REAL = !!T;
export const invoke = (cmd, args) => T.core.invoke(cmd, args);
export const listen = (ev, fn) => T.event.listen(ev, fn);

// 还没做的功能统一这么说，不假装做成了
export const NOT_YET = '该功能正在开发中，敬请期待';

// 后端给的原始数据，设置页、下载页直接用
export const R = { info: null, targets: [], manifest: null, manifestError: '', sources: null, taskOf: new Map(), lv: {}, accounts: [], defaultAccount: 'none', bisect: new Map(), zh: new Map(), res: { kind: 'mod', source: 'modrinth', q: '', sort: 'relevance', fit: true, inst: null, hits: [], total: 0, loading: false, error: '' }, updates: new Map() };
// app.js 注册：后台数据到了要重画哪些地方
export const hooks = { changed: () => {} };

const LOADER_KIND = { Fabric: 'fabric', Quilt: 'quilt', Forge: 'forge', NeoForge: 'neoforge' };
const BLOCK = { Fabric: 'copper', Quilt: 'diamond', Forge: 'brass', NeoForge: 'nether', OptiFine: 'stone' };
export const blockOf = (loader) => BLOCK[loader] || 'grass';
const replace = (arr, items) => arr.splice(0, arr.length, ...items);
const javaNeed = (mc) => (mc && /^1\.\d+/.test(mc) ? javaNeedOf(mc) : 21);

// ---------- 启动时 ----------
export async function boot() {
    replace(VERSIONS, []);
    replace(TASKS, []);
    // 第一屏要的都是读本机文件，一起问；以前一个个排队问，还要先等 CurseForge 的联网检查
    // 游戏目录先用上次扫到的（读一个文件），没有才当场扫；扫描在后台跟上，有变化再重画
    const cached = await invoke('cached_targets').catch(() => null);
    const scan = invoke('scan_targets').catch(() => null);
    const [info, targets, javas, tasks, accounts, prefs, lan, ai, edition, uiPrefs] = await Promise.all([
        invoke('app_info'),
        cached || scan.then((t) => t || []),
        invoke('list_java').catch(() => []),
        invoke('list_tasks').catch(() => []),
        invoke('list_accounts').catch(() => []),
        invoke('get_launch_prefs').catch(() => null),
        invoke('lan_status').catch(() => null),
        invoke('ai_get').catch(() => null),
        invoke('edition_get').catch(() => null),
        invoke('ui_prefs_get').catch(() => null),
    ]);
    let ui = uiPrefs;
    if (!ui) {
        // 第一次用新版本：把以前存在 localStorage 里的搬到后端（只有这一次会慢）
        ui = {};
        try {
            for (const k of Object.keys(localStorage)) if (k.startsWith('ls:')) ui[k.slice(3)] = JSON.parse(localStorage.getItem(k));
        } catch {}
        invoke('ui_prefs_set', { prefs: ui }).catch(() => {});
    }
    store.prime(ui, (m) => invoke('ui_prefs_set', { prefs: m }).catch(() => {}));
    R.prefs = prefs;
    R.lan = lan;
    R.ai = ai;
    R.edition = edition;
    // CurseForge 能不能用要联网问，不挡第一屏：没问出来之前当它能用，搜的时候真连不上会退回 Modrinth
    R.cf = true;
    invoke('cf_available').then((ok) => { R.cf = ok; }).catch(() => { R.cf = false; });
    // 显卡列表：概览上的「显卡」卡片用，不挡启动
    invoke('gpu_list').then((g) => { R.gpus = g; }).catch(() => {});
    applyAccounts(accounts);
    R.info = info;
    applyTargets(targets);
    if (cached) {
        scan.then((t) => {
            if (!t || JSON.stringify(t) === JSON.stringify(cached)) return;
            applyTargets(t);
            hooks.changed('targets');
        });
    }
    replace(JAVAS, javas.map((j, k) => ({ id: 'j' + k, label: `Java ${j.major || '?'} · ${j.source}`, major: j.major, path: j.path })));
    tasks.forEach(upsertTask);
    setLoaderSource(loaderPickVersion);
    // 版本清单要联网，不挡第一屏
    loadManifest();
    loadSources();
}

export async function loadManifest(force = false) {
    try {
        R.manifest = await invoke('get_manifest', { force });
        R.manifestError = '';
        replace(VERSIONS, R.manifest.versions.filter((v) => v.type === 'release').map((v) => [v.id, v.releaseTime.slice(0, 10)]));
    } catch (e) {
        R.manifestError = String(e);
    }
    hooks.changed('versions');
}

export async function reloadPrefs() {
    R.prefs = await invoke('get_launch_prefs').catch(() => R.prefs);
    hooks.changed('prefs');
}

export async function loadSources() {
    R.sources = await invoke('get_sources').catch(() => R.sources);
    hooks.changed('sources');
}

// ---------- 游戏目录和实例 ----------
function instFrom(t, v) {
    return {
        id: `${t.id}/${v.name}`, dir: t.id, name: v.name, real: true, loaded: false,
        block: BLOCK[v.loader] || 'grass',
        mc: v.mc || '版本未知', loader: v.loader || null, loaderVer: v.loaderVersion || '', javaNeed: javaNeed(v.mc),
        isolatedDir: v.isolated,
        lastPlayed: 0, played: 0, lastRun: null, perf: false, cfg: {},
        sync: { on: false, state: 'ok', at: 0, device: '' },
        mods: [], worlds: [], servers: [], shots: [], shotCount: 0,
    };
}

// 重新扫描后换掉目录和实例；已经读过的 Mod、存档留着，下次看的时候再刷新
export function applyTargets(targets) {
    R.targets = targets;
    const old = new Map(INSTANCES.filter((i) => i.real).map((i) => [i.id, i]));
    replace(DIRS, targets.map((t) => ({ id: t.id, name: ORG.names[t.id] || t.launcher, launcher: t.launcher, path: t.path, exe: t.exe || null, kind: t.kind, access: t.access, manual: t.manual, count: (t.versions || []).length })));
    const list = [];
    for (const t of targets) {
        for (const v of t.versions || []) {
            const fresh = instFrom(t, v);
            const prev = old.get(fresh.id);
            if (prev) {
                Object.assign(prev, { mc: fresh.mc, loader: fresh.loader, loaderVer: fresh.loaderVer, block: fresh.block, javaNeed: fresh.javaNeed, isolatedDir: fresh.isolatedDir, loaded: false, loadError: '' });
                list.push(prev);
            } else list.push(fresh);
        }
    }
    // 正在装、还没出现在目录里的，先留着
    for (const i of old.values()) if (i.installing && !list.some((x) => x.id === i.id)) list.push(i);
    replace(INSTANCES, list);
}

export async function rescan() {
    applyTargets(await invoke('scan_targets'));
    hooks.changed('targets');
}

// 实例的 Mod、存档、截图：选中时才读
export async function loadDetails(i) {
    const f = await invoke('instance_files', { dir: i.dir, name: i.name });
    i.gameDir = f.gameDir;
    i.isolatedDir = f.isolated;
    i.mods = f.mods.map(modFrom);
    i.groups = f.isolated && i.loader ? await invoke('mod_groups', { dir: i.dir, name: i.name }).catch(() => null) : null;
    i.worlds = f.worlds.map((w, k) => ({ id: 'w' + k, name: w.name, folder: w.name, mode: '', diff: '', last: w.modified, size: '', history: [], info: null }));
    i.shotCount = f.screenshots;
    [i.cfgReal, i.sharePending] = await Promise.all([
        invoke('instance_config', { dir: i.dir, name: i.name }).catch(() => ({})),
        // 分享码导入时网上没拿到的文件：概览上提示补齐
        invoke('share_pending', { dir: i.dir, name: i.name }).catch(() => null),
    ]);
    i.loaded = true;
    i.loadError = '';
    // Mod 元数据（缺前置提示要用）多半一下就读完：稍等它一会儿，第一次画就带上，不用画完再补一遍
    const meta = loadModMeta(i);
    loadWorldInfo(i);
    await Promise.race([meta, new Promise((r) => setTimeout(r, 160))]);
    // 没有这次的日志时，读游戏目录里上次留下的 latest.log
    if (!i.lastLog) {
        invoke('latest_log', { dir: i.dir, name: i.name }).then((r) => {
            if (i.lastLog || !r.lines.length) return;
            i.lastLog = r.lines;
            i.lastRun = { ok: true, at: r.at, min: 0, fromFile: true };
            hooks.changed('logs', i);
        }).catch(() => {});
    }
    i.link = await invoke('lan_link', { dir: i.dir, name: i.name }).catch(() => null);
}

// Mod 文件里的元数据：真名字、版本、作者、前置、链接；顺便查缺了哪些前置。
// 返回的是读元数据那一步（图标在后面接着读，不用等）
function loadModMeta(i) {
    const meta = readModMeta(i);
    meta.then(() => loadModIcons(i));
    return meta;
}
async function readModMeta(i) {
    try {
        const r = await invoke('instance_mods', { dir: i.dir, name: i.name });
        const by = new Map(r.mods.map((m) => [m.file, m]));
        for (const m of i.mods) {
            const meta = by.get(m.file);
            if (!meta) continue;
            m.meta = meta;
            if (meta.name) m.name = meta.name;
            if (meta.version && !meta.version.includes('${')) m.ver = meta.version;
        }
        i.missingAll = r.missing;
        applyDepOk(i);
        hooks.changed('mods', i);
    } catch {}
}

// 「可能缺少前置」是按 Mod 文件里写的依赖推出来的，会有误报：游戏正常进了世界、或者用户点了忽略，
// 就记下这几个其实不缺，以后不再提示（换了 Mod 又缺了别的，照样提示）
function applyDepOk(i) {
    const ok = new Set(store.get('depOk', {})[i.id] || []);
    i.missingDeps = (i.missingAll || []).filter(([, d]) => !ok.has(d));
    for (const m of i.mods) m.missing = i.missingDeps.filter(([f]) => f === m.file).map(([, d]) => d);
}
export function depsOk(i) {
    if (!i?.missingDeps?.length) return false;
    const all = store.get('depOk', {});
    all[i.id] = [...new Set([...(all[i.id] || []), ...i.missingDeps.map(([, d]) => d)])];
    store.set('depOk', all);
    applyDepOk(i);
    return true;
}
// 图标：第一次要翻 jar，之后走缓存
async function loadModIcons(i) {
    try {
        const icons = await invoke('mod_icons', { dir: i.dir, name: i.name });
        for (const m of i.mods) m.icon = icons[m.file] || icons[m.file.replace(/\.disabled$/, '')] || null;
        hooks.changed('mods', i);
    } catch {}
}

// 存档信息（名字、种子、模式……）一个个读，读到一个就重画一次存档页
export async function loadWorldInfo(i) {
    for (const w of i.worlds) {
        try {
            w.info = await invoke('world_info', { dir: i.dir, name: i.name, world: w.folder });
            w.name = w.info.name;
        } catch (e) {
            w.info = { error: String(e) };
        }
        hooks.changed('worlds', i);
    }
}

// 文件名一般是「名字-版本」：sodium-fabric-0.5.11+mc1.20.1.jar → 名字 sodium-fabric、版本 0.5.11+mc1.20.1
function modFrom(m, k) {
    const base = m.file.replace(/\.disabled$/i, '').replace(/\.(jar|zip)$/i, '');
    const mm = base.match(/^(.+?)[-_ ]v?(\d[\w.+-]*)$/);
    const name = mm ? mm[1] : base;
    return { id: 'm' + k, file: m.file, name, ver: mm ? mm[2] : '', src: sizeText(m.size), on: m.enabled, h: hue(name), client: false, zh: '' };
}

function sizeText(b) {
    if (!b) return '0 KB';
    return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
}

export async function reloadJava() {
    const javas = await invoke('list_java').catch(() => []);
    replace(JAVAS, javas.map((j, k) => ({ id: 'j' + k, label: `Java ${j.major || '?'} · ${j.source}`, major: j.major, path: j.path })));
}

export async function setMod(i, m, on) {
    m.file = await invoke('set_mod_enabled', { dir: i.dir, name: i.name, file: m.file, enabled: on });
    m.on = on;
}

// ---------- 加载器版本：新建实例时按选的 MC 版本去查 ----------
// 返回推荐版本号；null = 这个 MC 版本没有这个加载器；undefined = 还在查
function loaderPickVersion(loader, mc) {
    if (!loader) return '';
    const e = R.lv[`${loader}:${mc}`];
    if (!e) {
        fetchLoader(loader, mc);
        return undefined;
    }
    if (e.state === 'loading') return undefined;
    return e.pick ? e.pick.version : null;
}

export const loaderInfo = (loader, mc) => R.lv[`${loader}:${mc}`];

async function fetchLoader(loader, mc) {
    const key = `${loader}:${mc}`;
    R.lv[key] = { state: 'loading' };
    try {
        const list = await invoke('list_loaders', { kind: LOADER_KIND[loader], mc });
        const pick = list.find((v) => v.tag === '推荐') || list.find((v) => v.stable) || list[0] || null;
        R.lv[key] = { state: pick ? 'ok' : 'none', pick, list };
    } catch (e) {
        const msg = String(e);
        R.lv[key] = { state: msg.includes('没有') ? 'none' : 'error', msg };
    }
    hooks.changed('loader');
}

// ---------- 安装 ----------
export async function install(dir, name, mc, loader) {
    const pick = loader ? R.lv[`${loader}:${mc}`]?.pick : null;
    if (loader && !pick) throw new Error(`未获取到 ${loader} 版本信息`);
    const id = await invoke('start_install', {
        req: { targetId: dir.id, mcVersion: mc, name, loader: loader ? { kind: LOADER_KIND[loader], id: pick.id, version: pick.version } : null, overwrite: false },
    });
    const i = instFrom({ id: dir.id }, { name, mc, loader: loader || '', loaderVersion: pick?.version || '', isolated: false });
    i.installing = { pct: 0, stage: '准备中' };
    INSTANCES.push(i);
    R.taskOf.set(id, i.id);
    upsertTask({ id, title: `安装「${name}」`, subtitle: loader ? `${mc} · ${LOADER_KIND[loader]} ${pick.version}` : mc, target: dir.name, state: 'running', stage: '准备中', filesDone: 0, filesTotal: 0, bytesDone: 0, bytesTotal: 0, started: Date.now() });
    return i;
}

// ---------- 任务：后端的任务快照换成界面用的样子 ----------
const STATE = { running: 'run', done: 'done', failed: 'fail', cancelled: 'fail' };

function taskFrom(t) {
    const pct = t.state === 'done' ? 100
        : t.bytesTotal > 0 ? Math.min(99, Math.round((t.bytesDone / t.bytesTotal) * 100))
        : t.filesTotal > 0 ? Math.min(99, Math.round((t.filesDone / t.filesTotal) * 100)) : 0;
    const stage = t.state === 'running' ? t.stage : t.state === 'failed' ? `失败：${t.error || '未知错误'}` : t.state === 'cancelled' ? '已取消' : '';
    return {
        id: 'b' + t.id, bid: t.id, title: t.title, sub: [t.subtitle, t.target].filter(Boolean).join(' · '),
        state: STATE[t.state] || 'run', pct, at: t.finished || t.started || Date.now(), stage, error: t.error || '', note: t.note || '',
        meta: taskMeta(t), speed: t.state === 'running' && t.speed > 0 ? `${size(t.speed)}/s` : '',
    };
}

// 字节数写成人看的：1.2 MB
export function size(n) {
    if (!(n > 0)) return '0 B';
    const u = ['B', 'KB', 'MB', 'GB'];
    let k = 0;
    while (n >= 1024 && k < u.length - 1) {
        n /= 1024;
        k++;
    }
    return `${n >= 100 || k === 0 ? Math.round(n) : n.toFixed(1)} ${u[k]}`;
}

// 任务下面那行小字：下了多少 / 一共多少 · 速度 · 文件数；做完了只留总量
function taskMeta(t) {
    const parts = [];
    if (t.state === 'running') {
        if (t.bytesTotal > 0) parts.push(`${size(t.bytesDone)} / ${size(t.bytesTotal)}`);
        else if (t.bytesDone > 0) parts.push(size(t.bytesDone));
        if (t.speed > 0) parts.push(`${size(t.speed)}/s`);
        if (t.filesTotal > 0) parts.push(`${t.filesDone}/${t.filesTotal} 个文件`);
    } else if (t.state === 'done') {
        if (t.bytesTotal > 0) parts.push(`共 ${size(t.bytesTotal)}`);
        if (t.filesTotal > 0) parts.push(`${t.filesTotal} 个文件`);
        if (t.finished && t.started && t.finished > t.started) parts.push(`用时 ${dur(t.finished - t.started)}`);
    }
    return parts.join(' · ');
}

function dur(ms) {
    const s = Math.round(ms / 1000);
    if (s < 60) return `${s} 秒`;
    const m = Math.floor(s / 60);
    return m < 60 ? `${m} 分 ${s % 60} 秒` : `${Math.floor(m / 60)} 小时 ${m % 60} 分`;
}

export function upsertTask(snap) {
    const x = taskFrom(snap);
    const k = TASKS.findIndex((t) => t.bid === snap.id);
    if (k >= 0) Object.assign(TASKS[k], x);
    else TASKS.unshift(x);
    return x;
}

export async function clearTasks() {
    const left = await invoke('clear_tasks');
    replace(TASKS, []);
    left.forEach(upsertTask);
}

// ---------- 账户 ----------
// 账户种类的说法：外置登录的写上是哪个皮肤站
export const acctLabel = (a) => (a.kind === 'msa' ? '微软正版' : a.kind === 'ygg' ? `外置登录${a.server ? ` · ${a.server}` : ''}` : '离线');

// 返回默认账户的 id；一个账户都没有时放一个占位，左下角点它就能添加
export function applyAccounts(list) {
    R.accounts = list;
    // 头像：已经解过的皮肤直接用，没解过的先放 Steve，解好了再重画
    const faces = new Map(ACCOUNTS.map((a) => [a.id, a.face]));
    replace(ACCOUNTS, list.length
        ? list.map((a) => ({ id: a.id, name: a.name, label: acctLabel(a), face: (a.skin && faces.get(a.id)) || 'steve', kind: a.kind, def: a.default }))
        : [{ id: 'none', name: '未登录账户', label: '点击添加账户', face: 'steve', none: true }]);
    R.defaultAccount = list.find((a) => a.default)?.id || list[0]?.id || 'none';
    for (const a of list.filter((x) => x.skin)) {
        skinFace(a.skin, a.slim).then((key) => {
            const it = ACCOUNTS.find((x) => x.id === a.id);
            if (key && it && it.face !== key) {
                it.face = key;
                hooks.changed('faces');
            }
        });
    }
    return R.defaultAccount;
}

export async function reloadAccounts() {
    return applyAccounts(await invoke('list_accounts').catch(() => R.accounts));
}

// 启动器一打开就做：后台刷新每个账户的令牌、拿正版皮肤做头像（像 PCL 那样，点启动时就不用再等）
export async function warmAccounts() {
    const list = await invoke('accounts_warm').catch(() => null);
    if (list) {
        applyAccounts(list);
        hooks.changed('faces');
    }
}

// ---------- 启动 ----------
export const launch = (i, account, join) => invoke('launch_instance', { dir: i.dir, name: i.name, key: i.id, account: account && account !== 'none' ? account : null, opts: null, join: join || null });
export const stop = (run) => invoke('stop_instance', { run });

// 崩溃报告里最有用的两行：Description 和第一行异常
export async function crashInfo(path) {
    const text = await invoke('read_crash_report', { path }).catch(() => '');
    const lines = text.split(/\r?\n/);
    const k = lines.findIndex((l) => l.startsWith('Description:'));
    const desc = k >= 0 ? lines[k].slice(12).trim() : '';
    const exc = lines.slice(k + 1).find((l) => /(Exception|Error)\b/.test(l) && !l.startsWith('\t'))?.trim() || '';
    return { desc, exc };
}
