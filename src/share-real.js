// 真程序：分享实例（分享码 / 整合包文件）、导入分享码、补齐分享里网上没有的文件。
// 后端在 commands/share.rs（命令）和 content/share.rs（格式、加密、下载、局域网直传、补充包）
import { $, toast, esc, ask } from './ui.js';
import { icon } from './icons.js';
import { invoke, listen } from './real.js';

const SITE = 'https://leafstarter.pingyi.me';
const LD = { fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt' };
const loaderText = (l, v = '') => (l ? `${LD[l] || l}${v ? ` ${v}` : ''}` : '原版');
const mb = (b) => (b >= 1 << 30 ? `${(b / (1 << 30)).toFixed(1)} GB` : b >= 1 << 20 ? `${(b / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const day = (ms) => {
    const d = new Date(ms);
    return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
};
const instName = (key) => key.split('/').slice(1).join('/');

// 发给好友的那段话：直接粘贴整段也能认出分享码
export const shareText = (s) => [
    `「${s.name}」${s.mc} ${loaderText(s.loader)}${s.mods ? ` · ${s.mods} 个 Mod` : ''}`,
    `LeafStarter 分享码：${s.code}`,
    `打开 LeafStarter，点击「导入分享码」粘贴即可，${day(s.exp)}前有效。`,
    `${SITE}/s#${s.code}`,
].join('\n');

// 导出选项：[键, 名称, 说明]
const OPTS = [
    ['config', '配置文件', 'config、kubejs 等，让 Mod 的设置保持一致'],
    ['resourcepacks', '资源包', ''],
    ['shaderpacks', '光影包', ''],
    ['options', '游戏设置', '按键、画质、音量，会覆盖对方的设置'],
    ['servers', '服务器列表', ''],
];
const DEF = { config: true, resourcepacks: true, shaderpacks: true, options: false, servers: true, lan: true };

const foot = (inner) => `<footer class="dr-foot">${inner}</footer>`;
const goBtn = (ic, lbl, sub, dis) => `<button type="button" class="go" id="drCreate" data-act="dr-create"${dis ? ' disabled' : ''}>${icon(ic, 22)}<span class="txt"><span class="lbl">${lbl}</span><span class="sub">${sub}</span></span></button>`;
const cancelBtn = (dis) => `<button type="button" class="btn dr-cancel" data-act="dr-close"${dis ? ' disabled' : ''}>取消</button>`;
const head = (t) => `<header class="dr-head"><h2>${t}</h2><span class="sp"></span><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>`;
const errBox = (e) => (e ? `<p class="callout warn">${icon('alert', 14)}<span>${esc(e)}</span></p>` : '');

// ---------- 分享面板 ----------

function srcLine(r) {
    const off = r.offline.length;
    return `Modrinth ${r.mr} 个 · CurseForge ${r.cf} 个${off ? ` · 网上没有 ${off} 个` : ''}`;
}

function resultView(r) {
    const off = r.offline.length;
    return `<p class="callout">${icon('check', 14)}<span>分享码已生成并复制，发给好友即可。</span></p>
        <div class="msa-code mono sh-code" aria-label="分享码">${esc(r.code)}</div>
        <div class="actions"><button type="button" class="btn pri" data-act="sh-copy" data-id="${esc(r.id)}">${icon('copy', 14)}复制分享信息</button><button type="button" class="btn" data-act="sh-copy" data-id="${esc(r.id)}" data-v="code">仅复制分享码</button></div>
        <dl class="facts"><dt>内容</dt><dd>${r.mods} 个 Mod${r.packs ? `、${r.packs} 个资源包和光影` : ''}${r.extras ? `、${r.extras} 个配置文件` : ''}</dd>
            <dt>来源</dt><dd>${srcLine(r)}</dd><dt>有效期</dt><dd>${day(r.exp)}前</dd></dl>
        ${off ? `<div class="callout warn deps">${icon('alert', 14)}<span>${off} 个文件网上没有：${esc(r.offline.slice(0, 4).join('、'))}${off > 4 ? ' 等' : ''}。${r.lan ? '好友与你在同一网络时，可以直接从这台电脑接收（需保持 LeafStarter 打开）；不在同一网络时，' : '请'}保存补充包发给好友。</span>
            <span class="acts"><button type="button" class="btn sm" data-act="sh-fill" data-id="${esc(r.id)}">保存补充包</button></span></div>` : ''}
        ${r.skipped ? `<p class="note">${r.skipped} 个超过 4 MB 的配置文件没有包含。</p>` : ''}
        <div class="actions"><span class="sp"></span><button type="button" class="btn sm ghost danger" data-act="sh-revoke" data-id="${esc(r.id)}">取消分享</button></div>`;
}

function mineList(list) {
    if (!list?.length) return '';
    return `<div class="field"><span>进行中的分享</span><div class="rows sh-mine">${list.map((m) => `<div class="row">
        <span class="tx"><span class="nm mono">${esc(m.code)}</span><span class="sb">${day(m.exp)}前有效${m.offline.length ? ` · ${m.offline.length} 个文件需直接接收或补充包` : ''}</span></span>
        <span class="acts"><button type="button" class="btn sm" data-act="sh-copy" data-id="${esc(m.id)}">复制</button>${m.offline.length ? `<button type="button" class="btn sm" data-act="sh-fill" data-id="${esc(m.id)}">补充包</button>` : ''}<button type="button" class="btn sm ghost danger" data-act="sh-revoke" data-id="${esc(m.id)}">取消分享</button></span></div>`).join('')}</div></div>`;
}

export function shareDrawer(c) {
    const d = c.S.drawer;
    const i = c.byId(d.key);
    const code = d.mode === 'code';
    const tabs = `<div class="seg sh-mode" role="group">${[['code', '分享码'], ['file', '整合包文件']].map(([v, t]) => `<button type="button" data-act="sh-mode" data-v="${v}" class="${d.mode === v ? 'on' : ''}" aria-pressed="${d.mode === v}"${d.busy ? ' disabled' : ''}>${t}</button>`).join('')}</div>`;
    let body;
    if (code && d.result) body = resultView(d.result);
    else {
        const worlds = i?.worlds || [];
        body = `${tabs}<p class="note">${code ? '生成一串分享码，好友在 LeafStarter 中粘贴即可装好相同的游戏版本、Mod 和配置。' : '导出为 Modrinth 整合包（.mrpack），其他启动器也能导入。'}</p>
        <div class="field"><span>包含内容</span><div class="sh-opts">
            <label class="tick"><input type="checkbox" checked disabled> Mod${i?.mods?.length ? `（${i.mods.length} 个）` : ''}</label>
            ${OPTS.map(([k, t, tip]) => `<label class="tick"><input type="checkbox" data-opt="${k}"${d.opts[k] ? ' checked' : ''}${d.busy ? ' disabled' : ''}> ${t}${tip ? ` <small>${esc(tip)}</small>` : ''}</label>`).join('')}
        </div></div>
        ${code ? `<label class="tick sh-lan"><input type="checkbox" data-opt="lan"${d.opts.lan ? ' checked' : ''}${d.busy ? ' disabled' : ''}> 网上没有的文件，允许同一网络的设备直接从本机接收</label>
            <p class="note">分享内容加密后在 LeafStarter 服务器保存 7 天，只有拿到分享码的人能查看；Mod 由好友从 Modrinth、CurseForge 下载。世界存档请用整合包文件分享。</p>
            ${mineList(d.mine)}`
        : `<div class="field"><span>世界存档</span>${worlds.length ? `<div class="sh-opts">${worlds.map((w) => `<label class="tick"><input type="checkbox" data-world="${esc(w.folder)}"${d.worlds.includes(w.folder) ? ' checked' : ''}${d.busy ? ' disabled' : ''}> ${esc(w.name)}</label>`).join('')}</div>` : '<small class="note">暂无存档</small>'}</div>
            <div class="sh-row"><label class="field" for="shTitle"><span>整合包名称</span><input id="shTitle" type="text" value="${esc(d.title)}" autocomplete="off"${d.busy ? ' disabled' : ''}></label>
            <label class="field sh-ver" for="shVer"><span>版本号</span><input id="shVer" type="text" value="${esc(d.version)}" autocomplete="off"${d.busy ? ' disabled' : ''}></label></div>
            <div class="field"><span>保存位置</span><div class="sh-out"><span class="mono">${d.out ? esc(d.out) : '桌面'}</span><button type="button" class="btn sm" data-act="sh-out"${d.busy ? ' disabled' : ''}>更改…</button></div></div>`}`;
    }
    body += errBox(d.err);
    const footer = code && d.result
        ? foot(goBtn('check', '完成', '关闭面板'))
        : foot(`${cancelBtn(d.busy)}${goBtn(code ? 'link' : 'package', d.busy ? (code ? '正在生成…' : '正在导出…') : code ? '生成分享码' : '导出', code ? '7 天内有效' : '.mrpack 整合包', d.busy)}`);
    return `<section class="drawer" role="dialog" aria-label="分享实例">${head(`分享「${esc(i?.name || d.name)}」`)}<div class="dr-body">${body}</div>${footer}</section>`;
}

// ---------- 导入面板 ----------

function targets(r) {
    return [
        ...(r.groups || []).map((g) => ({ v: `${g.key}|${g.group}`, t: `${g.name} · 切换到「${g.groupName}」组（Mod 已齐全）` })),
        ...(r.fit || []).map((f) => ({ v: `${f.key}|`, t: `${f.name}（需下载 ${f.need} 个${f.have ? `，复用已有 ${f.have} 个` : ''}）` })),
    ];
}

export function shareImpDrawer(c) {
    const d = c.S.drawer;
    const r = d.read;
    const dirs = c.DIRS.filter((x) => x.access === 'direct');
    let body = `<label class="field" for="siCode"><span>分享码</span><input id="siCode" type="text" class="mono" value="${esc(d.text || '')}" placeholder="粘贴分享码，或好友发来的整段消息" autocomplete="off"${d.busy ? ' disabled' : ''}></label>
        <div class="actions"><button type="button" class="btn" data-act="si-read"${d.busy ? ' disabled' : ''}>${d.reading ? '正在读取…' : '读取'}</button></div>`;
    if (r) {
        const off = r.offline.length;
        const cands = targets(r);
        const group = d.mode === 'group' && cands.length;
        body += `<dl class="facts"><dt>名称</dt><dd>${esc(r.name)}</dd><dt>版本</dt><dd>${esc(r.mc)} · ${esc(loaderText(r.loader, r.lv))}</dd>
            <dt>内容</dt><dd>${r.mods} 个 Mod${r.packs ? `、${r.packs} 个资源包和光影` : ''}${r.extras ? `、${r.extras} 个配置文件` : ''}，共 ${mb(r.size)}</dd>
            <dt>来源</dt><dd>${srcLine(r)}</dd><dt>有效期</dt><dd>${day(r.exp)}前</dd></dl>
            ${off ? `<p class="callout warn">${icon('alert', 14)}<span>${off} 个文件网上没有（${esc(r.offline.slice(0, 4).join('、'))}${off > 4 ? ' 等' : ''}）。${r.lan ? '与分享者在同一网络时会自动直接接收；也可以' : '可以'}在导入后导入分享者发来的补充包。</span></p>` : ''}
            ${r.same?.length ? `<p class="note">已有 Mod 相同的实例「${esc(instName(r.same[0]))}」。</p>` : ''}
            <div class="field"><span>导入方式</span><div class="seg" role="group">
                <button type="button" data-act="si-mode" data-v="new" class="${group ? '' : 'on'}" aria-pressed="${!group}">新建实例</button>
                <button type="button" data-act="si-mode" data-v="group" class="${group ? 'on' : ''}" aria-pressed="${!!group}"${cands.length ? '' : ' disabled title="没有游戏版本和加载器相同、并开启了版本隔离的实例"'}>添加到已有实例</button></div></div>
            ${group
        ? `<label class="field" for="siTarget"><span>实例</span><select id="siTarget">${cands.map((x) => `<option value="${esc(x.v)}"${x.v === d.target ? ' selected' : ''}>${esc(x.t)}</option>`).join('')}</select></label>
                <p class="note">在该实例中新建一个 Mod 组并切换过去，原来的 Mod 留在原组，随时可以切回；配置文件只添加、不覆盖。</p>`
        : `<label class="field" for="siDir"><span>安装目录</span><select id="siDir">${dirs.map((x) => `<option value="${esc(x.id)}"${x.id === d.dir ? ' selected' : ''}>${esc(x.name)} · ${esc(x.path)}</option>`).join('')}</select></label>
                <label class="field" for="siName"><span>实例名称</span><input id="siName" type="text" value="${esc(d.name || r.name)}" autocomplete="off"></label>`}`;
    }
    body += errBox(d.err);
    const group = d.mode === 'group' && r && targets(r).length;
    return `<section class="drawer" role="dialog" aria-label="导入分享码">${head('导入分享码')}<div class="dr-body">${body}</div>
        ${foot(`${cancelBtn(d.busy)}${goBtn('download', d.busy ? '正在导入…' : '导入', group ? '新建 Mod 组' : '新建实例', d.busy || !r)}`)}</section>`;
}

// ---------- 概览：分享里还缺的文件 ----------

export function sharePendingCallout(i) {
    const p = i.sharePending;
    if (!p?.files?.length) return '';
    const n = p.files.length;
    return `<div class="callout warn deps sp-pending">${icon('alert', 14)}<span>来自「${esc(p.name)}」的分享还差 ${n} 个文件：${esc(p.files.slice(0, 3).map((f) => f.name).join('、'))}${n > 3 ? ' 等' : ''}</span>
        <span class="acts">${p.lan ? `<button type="button" class="btn sm pri" data-act="sp-lan"${i.spBusy ? ' disabled' : ''} title="与分享者在同一网络时，直接从对方的 LeafStarter 接收">${i.spBusy ? '正在接收…' : '直接接收'}</button>` : ''}<button type="button" class="btn sm${p.lan ? '' : ' pri'}" data-act="sp-pick" title="选择分享者发来的补充包，或者这几个文件本身">导入文件</button><button type="button" class="btn sm ghost" data-act="sp-clear">忽略</button></span></div>`;
}

// ---------- 动作 ----------

export function createShare(api) {
    const { S } = api;
    const copy = (text, msg) => navigator.clipboard.writeText(text).then(() => msg && toast(msg), () => toast('复制失败，请重试'));
    let pending = null; // 导入任务：做完了选中那个实例

    // 重画前把表单上的勾选和输入记下来
    function readForm() {
        const d = S.drawer;
        if (!d) return;
        if (d.kind === 'share') {
            document.querySelectorAll('#drawer [data-opt]').forEach((x) => (d.opts[x.dataset.opt] = x.checked));
            if (document.querySelector('#drawer [data-world]')) d.worlds = [...document.querySelectorAll('#drawer [data-world]:checked')].map((x) => x.dataset.world);
            if ($('#shTitle')) d.title = $('#shTitle').value;
            if ($('#shVer')) d.version = $('#shVer').value;
        } else if (d.kind === 'shareimp') {
            if ($('#siCode')) d.text = $('#siCode').value;
            if ($('#siDir')) d.dir = $('#siDir').value;
            if ($('#siName')) d.name = $('#siName').value;
            if ($('#siTarget')) d.target = $('#siTarget').value;
        }
    }
    const paint = () => api.paintDrawer();

    async function loadMine(d) {
        d.mine = await invoke('share_list', { inst: d.key }).catch(() => []);
        if (S.drawer === d) paint();
    }

    function open(i, mode = 'code') {
        if (!i) return;
        const d = { kind: 'share', key: i.id, name: i.name, mode, opts: { ...DEF }, worlds: [], title: i.name, version: '1.0.0', out: null, busy: false, err: '', result: null, mine: [] };
        api.openDrawer(d);
        loadMine(d);
    }

    function openImport(text = '') {
        api.openDrawer({ kind: 'shareimp', text, mode: 'new', dir: api.defaultDir(), name: '', target: '', busy: false, reading: false, err: '', read: null });
        if (text) requestAnimationFrame(() => read());
        else requestAnimationFrame(() => $('#siCode')?.focus());
    }

    const unique = (base) => {
        let n = base;
        for (let k = 2; api.INSTANCES.some((x) => x.name === n); k++) n = `${base} (${k})`;
        return n;
    };

    async function read() {
        const d = S.drawer;
        if (d?.kind !== 'shareimp' || d.reading) return;
        readForm();
        if (!d.text?.trim()) return toast('请先粘贴分享码');
        d.reading = true;
        d.err = '';
        d.read = null;
        paint();
        try {
            d.read = await invoke('share_read', { text: d.text });
            d.text = d.read.code;
            d.name = unique(d.read.name);
            d.mode = 'new';
            d.target = targets(d.read)[0]?.v || '';
        } catch (e) {
            d.err = String(e);
        }
        d.reading = false;
        if (S.drawer === d) paint();
    }

    async function primary() {
        const d = S.drawer;
        if (!d || d.busy) return;
        if (d.kind === 'shareimp') return importGo();
        if (d.result) return api.closeDrawer();
        readForm();
        const i = api.byId(d.key);
        if (!i) return;
        d.busy = true;
        d.err = '';
        paint();
        try {
            if (d.mode === 'code') {
                const r = await invoke('share_create', { dir: i.dir, name: i.name, opts: { ...d.opts } });
                d.result = r;
                d.mine = [r, ...(d.mine || []).filter((m) => m.id !== r.id)];
                copy(shareText(r));
            } else {
                const { lan, ...o } = d.opts;
                const r = await invoke('pack_export', { dir: i.dir, name: i.name, opts: { ...o, worlds: d.worlds }, title: d.title, version: d.version, out: d.out });
                api.closeDrawer();
                const dir = r.path.replace(/[\\/][^\\/]*$/, '');
                toast(`整合包已导出：${r.path}`, { ms: 9000, action: { label: '打开位置', run: () => invoke('open_path', { path: dir }).catch((e) => toast(String(e))) } });
                return;
            }
        } catch (e) {
            d.err = String(e);
        }
        d.busy = false;
        if (S.drawer === d) paint();
    }

    async function importGo() {
        const d = S.drawer;
        readForm();
        // 改过分享码（或者还没读）：先读
        if (!d.read || (d.text || '').trim() !== d.read.code) return read();
        const r = d.read;
        d.busy = true;
        d.err = '';
        paint();
        try {
            let task;
            let key;
            if (d.mode === 'group' && targets(r).length) {
                const [k, group] = (d.target || targets(r)[0].v).split('|');
                const i = api.byId(k);
                if (!i) throw new Error('找不到这个实例，请重新扫描');
                task = await invoke('share_group', { code: r.code, dir: i.dir, name: i.name, group: group || null });
                key = i.id;
            } else {
                const name = (d.name || '').trim();
                if (!d.dir || !name) throw new Error('请选择安装目录并填写实例名称');
                task = await invoke('share_install', { code: r.code, dir: d.dir, name });
                key = `${d.dir}/${name}`;
            }
            pending = { task, key };
            api.closeDrawer();
            toast('正在导入，可在「任务」页查看进度', { ms: 5000 });
        } catch (e) {
            d.err = String(e?.message || e);
            d.busy = false;
            if (S.drawer === d) paint();
        }
    }

    // 导入完成：选中那个实例；补齐提示要重新读
    listen('task-update', (e) => {
        if (!pending || e.payload.id !== pending.task || e.payload.state === 'running') return;
        const p = pending;
        pending = null;
        if (e.payload.state !== 'done') return;
        setTimeout(() => {
            const i = api.byId(p.key);
            if (!i) return;
            i.loaded = false;
            api.selectGo(i.id);
        }, 1500);
    });

    async function refreshPending(i, reload) {
        i.sharePending = await invoke('share_pending', { dir: i.dir, name: i.name }).catch(() => null);
        if (reload) {
            i.loaded = false;
            api.ensureDetails?.(i);
        }
        if (api.cur() === i) api.paintBody();
    }

    const findShare = (id) => {
        const d = S.drawer;
        return [d?.result, ...(d?.mine || [])].find((m) => m && m.id === id);
    };

    const actions = {
        'share-import': () => openImport(),
        'sh-mode': (el) => {
            const d = S.drawer;
            readForm();
            d.mode = el.dataset.v;
            d.err = '';
            paint();
        },
        'sh-out': async () => {
            const d = S.drawer;
            readForm();
            const p = await invoke('pack_save_path', { name: d.title || d.name }).catch(() => null);
            if (p && S.drawer === d) {
                d.out = p;
                paint();
            }
        },
        'sh-copy': (el) => {
            const s = findShare(el.dataset.id);
            if (s) copy(el.dataset.v === 'code' ? s.code : shareText(s), el.dataset.v === 'code' ? '分享码已复制' : '分享信息已复制');
        },
        'sh-fill': async (el) => {
            try {
                const r = await invoke('share_fill', { id: el.dataset.id });
                if (r) toast(`补充包已保存（${r.files} 个文件）：${r.path}`, { ms: 9000, action: { label: '打开位置', run: () => invoke('open_path', { path: r.path.replace(/[\\/][^\\/]*$/, '') }).catch(() => {}) } });
            } catch (e) {
                toast(String(e), { ms: 7000 });
            }
        },
        'sh-revoke': async (el) => {
            const d = S.drawer;
            const id = el.dataset.id;
            if (!(await ask('取消后分享码立即失效，好友将无法再导入。确定取消这个分享吗？', { ok: '取消分享', cancel: '保留', danger: true }))) return;
            try {
                await invoke('share_revoke', { id });
                if (d.result?.id === id) d.result = null;
                d.mine = (d.mine || []).filter((m) => m.id !== id);
                if (S.drawer === d) paint();
                toast('已取消分享');
            } catch (e) {
                toast(String(e), { ms: 7000 });
            }
        },
        'si-read': () => read(),
        'si-mode': (el) => {
            const d = S.drawer;
            readForm();
            d.mode = el.dataset.v;
            paint();
        },
        'sp-lan': async () => {
            const i = api.cur();
            if (!i || i.spBusy) return;
            i.spBusy = true;
            api.paintBody();
            try {
                const r = await invoke('share_pending_lan', { dir: i.dir, name: i.name });
                toast(r.got ? `已接收 ${r.got} 个文件${r.left ? `，还差 ${r.left} 个` : ''}` : '无法连接分享者：请确认对方的 LeafStarter 已打开，并且与你在同一网络', { ms: 7000 });
                i.spBusy = false;
                await refreshPending(i, r.got > 0);
            } catch (e) {
                i.spBusy = false;
                toast(String(e), { ms: 7000 });
                api.paintBody();
            }
        },
        'sp-pick': async () => {
            const i = api.cur();
            if (!i) return;
            try {
                const r = await invoke('share_pending_pick', { dir: i.dir, name: i.name });
                if (!r) return;
                toast(r.got ? `已导入 ${r.got} 个文件${r.left ? `，还差 ${r.left} 个` : ''}` : '所选文件和缺少的文件对不上', { ms: 6000 });
                await refreshPending(i, r.got > 0);
            } catch (e) {
                toast(String(e), { ms: 7000 });
            }
        },
        'sp-clear': async () => {
            const i = api.cur();
            if (!i || !(await ask('不再提示这些缺少的文件吗？之后需要时，可以让好友重新分享。', { ok: '忽略', cancel: '取消' }))) return;
            await invoke('share_pending_clear', { dir: i.dir, name: i.name }).catch(() => {});
            i.sharePending = null;
            api.paintBody();
        },
    };

    // 在分享码输入框里粘贴：直接读取
    document.addEventListener('paste', (e) => {
        if (e.target?.id !== 'siCode') return;
        setTimeout(() => read(), 0);
    });

    return { actions, open, openImport, primary, readForm };
}
