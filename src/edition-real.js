// 真程序：定制版（M14）——套用定制包、设置里的定制版面板、制作器。后端在 commands/edition.rs
import { $, toast, esc, ask } from './ui.js';
import { icon } from './icons.js';
import { invoke, R } from './real.js';

const seg = (act, list, cur) => `<div class="seg" role="group">${list.map(([v, t]) => `<button type="button" data-act="${act}" data-v="${v}" class="${String(cur) === v ? 'on' : ''}" aria-pressed="${String(cur) === v}">${t}</button>`).join('')}</div>`;
const FEATS = [['download', '下载页'], ['ai', 'AI 助手'], ['skin', '皮肤工作台'], ['world', '世界工具'], ['mp', '常驻服务器'], ['sync', '设备同步']];
// 能锁住、不让玩家改的设置（和后端 edition::LOCKS 一致）
const LOCKS = [['theme', '主题与动效'], ['sources', '下载源、代理与限速'], ['java', 'Java'], ['instances', '实例的新建、删除与重命名'], ['launchArgs', '实例内存与 JVM 参数']];
const COLORS = ['#0E7C86', '#2F7D5B', '#6D4ED6', '#C0392B', '#E67E22', '#2E6FD8', '#1F1D26'];

// 定制包 → 原型里定制版用的那套状态（主题、留哪些功能、极简）
export function applyEdition(api) {
    const e = R.edition;
    const { S } = api;
    const on = !!e && !e.error;
    S.distOn = on;
    const app = $('#app');
    if (on) {
        S.dist = {
            name: e.name, author: e.author, icon: 'grass', color: e.theme.color, font: e.theme.font,
            keep: { ...e.features }, minimal: e.minimal, notice: e.home.notice,
            srv: e.servers[0]?.name || '', addr: e.servers[0]?.address || '', pack: '',
        };
        document.title = `${e.name}（基于 LeafStarter）`;
    } else {
        document.title = 'LeafStarter';
    }
    const word = $('.brand .word');
    if (word) word.textContent = on ? e.name : 'LeafStarter';
    const proto = $('.brand .proto');
    if (proto) {
        proto.textContent = on ? '基于 LeafStarter' : '';
        proto.title = on ? '由 LeafStarter 驱动' : '';
    }
    for (const [k] of FEATS) app.classList.toggle(`d-no${k}`, on && e.features[k] === false);
    for (const [k] of LOCKS) app.classList.toggle(`lk-${k}`, on && (e.lock || []).includes(k));
    if (on && e.pluginsAdded?.length) setTimeout(() => toast(`已自动安装定制包附带插件：${e.pluginsAdded.join('、')}`, { ms: 6000 }), 800);
    api.applyLook?.();
}

// 实例页顶上：公告、服务器、定制包带的整合包
export function editionCards(c) {
    const e = c.R.edition;
    if (!e || e.error) return '';
    const p = e.pack || {};
    const installed = p.name && c.INSTANCES.some((i) => i.name === p.name);
    return `${e.splash ? `<section class="card ed-splash"><img src="${e.splash}" alt="${esc(e.name)}"></section>` : ''}${e.home.notice ? `<section class="card ed-notice"><h3>${icon('alert', 16)}公告</h3><p>${esc(e.home.notice)}</p></section>` : ''}
        ${e.servers.length ? `<section class="card"><h3>${icon('server', 16)}服务器</h3><div class="rows">${e.servers.map((s) => `<div class="row"><span class="tx"><span class="nm">${esc(s.name || s.address)}</span><span class="sb mono">${esc(s.address)}</span></span><button type="button" class="btn sm ghost" data-act="srv-copy" data-v="${esc(s.address)}">${icon('copy', 13)}复制地址</button></div>`).join('')}</div></section>` : ''}
        ${p.name && !installed && (e.hasPack || p.modrinth) ? `<section class="card"><h3>${icon('package', 16)}${esc(p.name)}</h3><p>${esc(e.name)} 推荐整合包（${esc(p.mc || '')} ${esc(p.loader || '')}），点击即可安装为新实例。</p><div class="actions"><button type="button" class="btn pri" data-act="ed-pack">${icon('download')}安装整合包</button></div></section>` : ''}`;
}

// 极简：只有公告、服务器和启动
export function editionHome(c) {
    return `${editionCards(c)}${c.inst ? `<section class="card"><h3>${esc(c.inst.name)}</h3><p class="note">${esc(c.inst.mc)} ${c.inst.loader ? esc(c.inst.loader) : ''}</p></section>` : ''}`;
}

export function editionPanel(c) {
    const e = c.R.edition;
    let cur;
    if (e?.error) cur = `<p class="callout warn">${icon('alert', 14)}<span>${esc(e.error)}</span></p>`;
    else if (e) {
        cur = `<div class="kv"><div class="k"><b>${esc(e.name)}</b><small>作者 ${esc(e.author || '未知')}${e.version ? ` · ${esc(e.version)}` : ''} · 签名 <span class="mono">${esc(e.fingerprint)}</span> · ${e.beside ? '同目录加载' : '已导入'}</small></div>
            <div class="v">${e.update ? `<button type="button" class="btn sm" data-act="ed-update">${icon('refresh', 13)}检查更新</button>` : ''}${e.beside ? '' : `<button type="button" class="btn sm ghost" data-act="ed-remove">移除</button>`}</div></div>`;
    } else {
        cur = `<div class="kv"><div class="k"><b>当前为标准版</b><small>可导入服务器或整合包专属定制包（.lsedition）</small></div>
            <div class="v"><button type="button" class="btn sm" data-act="ed-import">${icon('upload', 13)}导入定制包</button></div></div>`;
    }
    return `<section class="panel" id="edPanel"><h2 class="ph">专属定制版</h2>${cur}
        <div class="kv"><div class="k"><b>制作专属启动器</b><small>面向服主与整合包作者，可视化配置并导出定制包</small></div>
            <div class="v"><button type="button" class="btn sm" data-act="ed-make">${icon('package', 13)}制作定制包</button></div></div></section>`;
}

export function edMakerDrawer(c) {
    const d = c.S.drawer;
    const m = d.m;
    const f = (id, label, val, ph = '', cls = '') => `<label class="field" for="${id}"><span>${label}</span><input id="${id}" type="text" class="${cls}" value="${esc(val || '')}" placeholder="${esc(ph)}" autocomplete="off"></label>`;
    const base = (p) => (p ? p.split(/[\\/]/).pop() : '');
    const body = `<p class="note">签名指纹 <span class="mono">${esc(d.fp || '…')}</span>（后续发布更新需使用同一签名密钥）</p>
        ${f('emName', '启动器名称', m.name, '例如 星辰服启动器')}
        <div class="field-row">${f('emAuthor', '作者', m.author, '例如 星辰服管理组')}${f('emVer', '版本号', m.version, '1.0')}</div>
        <div class="field"><span>主题色</span><div class="picks-row">${COLORS.map((col) => `<button type="button" class="swatch${m.color === col ? ' on' : ''}" style="--c:${col}" data-act="em-color" data-v="${col}" aria-label="${col}"></button>`).join('')}</div></div>
        <div class="field"><span>字体</span>${seg('em-font', [['sans', '默认黑体'], ['serif', '衬线体']], m.font)}</div>
        <div class="field"><span>图标（PNG）</span><div class="inrow"><button type="button" class="btn sm" data-act="em-icon">${icon('image', 13)}${m.icon ? esc(base(m.icon)) : '选择图标'}</button></div></div>
        <div class="field"><span>预装整合包</span><div class="inrow"><button type="button" class="btn sm" data-act="em-pack">${icon('package', 13)}${m.packFile ? esc(base(m.packFile)) : '选择 .mrpack 文件'}</button><input id="emModrinth" type="text" class="mono" value="${esc(m.modrinth || '')}" placeholder="或填写 Modrinth 项目 ID"></div></div>
        <div class="field-row">${f('emPackName', '安装后的实例名称', m.packName, '例如 星辰服')}${f('emPackMc', '游戏版本与加载器（展示用）', m.packMc, '1.20.1 Fabric')}</div>
        <div class="field-row">${f('emSrv', '服务器名称', m.srv, '星辰服')}${f('emAddr', '服务器地址', m.addr, 'play.example.com', 'mono')}</div>
        <label class="field" for="emNotice"><span>主页公告</span><textarea id="emNotice" rows="2">${esc(m.notice || '')}</textarea></label>
        ${f('emUpdate', '更新地址（HTTPS，选填）', m.update, 'https://example.com/edition.lsedition', 'mono')}
        <div class="field"><span>启用功能</span>${FEATS.map(([k, t]) => `<label class="tick"><input type="checkbox" data-emfeat="${k}"${m.features[k] !== false ? ' checked' : ''}>${t}</label>`).join('')}</div>
        <div class="field"><span>锁定配置项</span>${LOCKS.map(([k, t]) => `<label class="tick"><input type="checkbox" data-emlock="${k}"${(m.lock || []).includes(k) ? ' checked' : ''}>${t}</label>`).join('')}</div>
        <div class="field"><span>启动画面（PNG，展示于主页顶部与快速启动窗口）</span><div class="inrow"><button type="button" class="btn sm" data-act="em-splash">${icon('image', 13)}${m.splash ? esc(base(m.splash)) : '选择图片'}</button>${m.splash ? '<button type="button" class="btn sm ghost" data-act="em-splash-x">清除</button>' : ''}</div></div>
        <div class="field"><span>预装插件（.lsplugin）</span><div class="inrow">${(m.plugins || []).map((p, k) => `<span class="chip">${esc(base(p))}<button type="button" class="x" data-act="em-plug-x" data-k="${k}" aria-label="移除">${icon('x', 11)}</button></span>`).join('')}<button type="button" class="btn sm" data-act="em-plug">${icon('plug', 13)}添加插件</button></div></div>
        <label class="tick"><input type="checkbox" id="emMin"${m.minimal ? ' checked' : ''}>极简模式（仅保留公告、服务器与启动按钮）</label>
        <div class="actions"><button type="button" class="btn pri" data-act="em-export">${icon('file')}导出定制包</button>${d.out ? `<button type="button" class="btn" data-act="em-try">${icon('play')}本机预览</button>` : ''}</div>
        ${d.out ? `<p class="note">已导出至 <span class="mono">${esc(d.out)}</span></p>` : ''}`;
    return `<section class="drawer wide" role="dialog" aria-label="制作定制包">
        <header class="dr-head"><h2>制作定制包</h2><span class="sp"></span><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body">${body}</div></section>`;
}

export function createEdition(api) {
    const { S } = api;
    const d = () => (S.drawer?.kind === 'edmaker' ? S.drawer : null);
    // 重画前把输入框里的记下来
    function keep() {
        const x = d();
        if (!x) return;
        const v = (id) => $(id)?.value ?? undefined;
        const m = x.m;
        for (const [k, id] of [['name', '#emName'], ['author', '#emAuthor'], ['version', '#emVer'], ['modrinth', '#emModrinth'], ['packName', '#emPackName'], ['packMc', '#emPackMc'], ['srv', '#emSrv'], ['addr', '#emAddr'], ['notice', '#emNotice'], ['update', '#emUpdate']]) {
            const val = v(id);
            if (val !== undefined) m[k] = val;
        }
        document.querySelectorAll('[data-emfeat]').forEach((cb) => {
            m.features[cb.dataset.emfeat] = cb.checked;
        });
        if (document.querySelector('[data-emlock]')) m.lock = [...document.querySelectorAll('[data-emlock]')].filter((cb) => cb.checked).map((cb) => cb.dataset.emlock);
        const mn = $('#emMin');
        if (mn) m.minimal = mn.checked;
    }
    const repaint = () => {
        keep();
        api.paintDrawer();
    };
    async function reload() {
        R.edition = await invoke('edition_get').catch(() => null);
        applyEdition(api);
        api.paintView();
    }
    return {
        actions: {
            'ed-import': async () => {
                const p = await invoke('edition_pick', { kind: 'edition' });
                if (!p) return;
                try {
                    const e = await invoke('edition_import', { path: p });
                    await reload();
                    toast(`已切换至「${e.name}」（作者：${e.author || '未知'}）`, { ms: 7000 });
                } catch (e) {
                    toast(String(e), { ms: 7000 });
                }
            },
            'ed-remove': async () => {
                if (!(await ask('确定移除当前定制包并恢复标准版吗？现有实例与存档不会受影响。'))) return;
                try {
                    await invoke('edition_remove');
                } catch (e) {
                    toast(String(e), { ms: 8000 });
                }
                await reload();
            },
            'ed-update': async () => {
                try {
                    const r = await invoke('edition_update');
                    if (r.updated) await reload();
                    toast(r.updated ? '定制包已更新' : '当前已是最新版本');
                } catch (e) {
                    toast(String(e), { ms: 7000 });
                }
            },
            'ed-pack': async () => {
                const e = R.edition;
                const dir = api.defaultDir();
                if (!dir) return toast('暂无可用游戏目录，请先在设置中添加');
                try {
                    if (e.hasPack) await invoke('pack_install', { path: await invoke('edition_pack'), dir, name: e.pack.name });
                    else await invoke('pack_install_modrinth', { project: e.pack.modrinth, version: null, dir, name: e.pack.name });
                    toast('开始安装整合包，进度见「任务」页');
                } catch (err) {
                    toast(String(err), { ms: 7000 });
                }
            },
            'ed-make': async () => {
                const e = R.edition && !R.edition.error ? R.edition : null;
                api.openDrawer({
                    kind: 'edmaker', out: '',
                    m: {
                        name: e?.name || '', author: e?.author || '', version: e?.version || '1.0', color: e?.theme.color || COLORS[0], font: e?.theme.font || 'sans',
                        icon: '', packFile: '', modrinth: e?.pack.modrinth || '', packName: e?.pack.name || '', packMc: e ? `${e.pack.mc} ${e.pack.loader}`.trim() : '',
                        srv: e?.servers[0]?.name || '', addr: e?.servers[0]?.address || '', notice: e?.home.notice || '', update: e?.update || '',
                        features: { ...(e?.features || {}) }, minimal: !!e?.minimal, lock: [...(e?.lock || [])], splash: '', plugins: [],
                    },
                });
                const fp = await invoke('edition_author').catch(() => '');
                if (d()) {
                    keep();
                    d().fp = fp;
                    api.paintDrawer();
                }
            },
            'em-color': (el) => {
                keep();
                d().m.color = el.dataset.v;
                api.paintDrawer();
            },
            'em-font': (el) => {
                keep();
                d().m.font = el.dataset.v;
                api.paintDrawer();
            },
            'em-icon': async () => {
                keep();
                const p = await invoke('edition_pick', { kind: 'icon' });
                if (p && d()) {
                    d().m.icon = p;
                    api.paintDrawer();
                }
            },
            'em-pack': async () => {
                keep();
                const p = await invoke('edition_pick', { kind: 'pack' });
                if (p && d()) {
                    d().m.packFile = p;
                    try {
                        const info = await invoke('pack_read', { path: p });
                        const m = d().m;
                        if (!m.packName) m.packName = info.name;
                        m.packMc = `${info.mc || ''} ${info.loader || ''}`.trim();
                    } catch {}
                    repaint();
                }
            },
            'em-splash': async () => {
                keep();
                const p = await invoke('edition_pick', { kind: 'splash' });
                if (p && d()) {
                    d().m.splash = p;
                    api.paintDrawer();
                }
            },
            'em-splash-x': () => {
                keep();
                d().m.splash = '';
                api.paintDrawer();
            },
            'em-plug': async () => {
                keep();
                const p = await invoke('edition_pick', { kind: 'plugin' });
                if (p && d() && !d().m.plugins.includes(p)) {
                    d().m.plugins.push(p);
                    api.paintDrawer();
                }
            },
            'em-plug-x': (el) => {
                keep();
                d().m.plugins.splice(Number(el.dataset.k), 1);
                api.paintDrawer();
            },
            'em-export': async () => {
                keep();
                const x = d();
                const m = x.m;
                if (!m.name.trim()) return toast('请填写启动器名称');
                const out = await invoke('edition_pick', { kind: 'save' });
                if (!out) return;
                const [mc, loader] = (m.packMc || '').split(/\s+/);
                const manifest = {
                    name: m.name, author: m.author, version: m.version, theme: { color: m.color, font: m.font }, features: m.features, minimal: m.minimal,
                    pack: { name: m.packName, mc: mc || '', loader: loader || '', modrinth: m.packFile ? '' : m.modrinth },
                    servers: m.addr ? [{ name: m.srv, address: m.addr }] : [], home: { notice: m.notice }, update: m.update.trim(), lock: m.lock || [],
                };
                try {
                    const r = await invoke('edition_build', { manifest, icon: m.icon || null, pack: m.packFile || null, out, splash: m.splash || null, plugins: m.plugins || [] });
                    x.out = r.path;
                    api.paintDrawer();
                    toast(`导出完成（${Math.max(1, Math.round(r.size / 1024))} KB），签名指纹 ${r.fingerprint}`, { ms: 7000 });
                } catch (e) {
                    toast(String(e), { ms: 7000 });
                }
            },
            'em-try': async () => {
                const x = d();
                if (!x?.out) return;
                try {
                    await invoke('edition_import', { path: x.out });
                    api.closeDrawer();
                    await reload();
                    toast('已切换至当前定制版，可在「设置 → 专属定制版」中随时恢复');
                } catch (e) {
                    toast(String(e));
                }
            },
        },
    };
}
