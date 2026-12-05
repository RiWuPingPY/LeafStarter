// 插件页：已装 / 插件市场 / 定制版制作器；装插件前的权限确认；关于页。只出 HTML
import { esc, block } from '../ui.js';
import { icon } from '../icons.js';
import { OFFICIAL, MARKET, PERM, LAYER, TIER, distManifest } from '../plugins.js';

const chip = (cls, ic, text) => `<span class="chip ${cls}">${ic ? icon(ic, 12) : ''}${esc(text)}</span>`;
const seg = (act, list, cur) => `<div class="seg" role="group">${list.map(([v, t]) => `<button type="button" data-act="${act}" data-v="${v}" class="${String(cur) === v ? 'on' : ''}" aria-pressed="${String(cur) === v}">${t}</button>`).join('')}</div>`;
const n0 = (n) => (n >= 10000 ? (n / 10000).toFixed(1) + ' 万' : n.toLocaleString('zh-CN'));
export const tierChip = (t) => `<span class="tier t-${t}">${icon(TIER[t][1], 12)}${TIER[t][0]}</span>`;
export const layerChip = (l) => `<span class="chip xs">${LAYER[l]}</span>`;
const permRow = (p) => {
    const [t, lv] = PERM[p.split(':')[0]] || [p, 'low'];
    const host = p.includes(':') && p.startsWith('net:') ? p.slice(4) : '';
    return `<li class="pv-${lv}">${icon(lv === 'high' ? 'alert' : lv === 'mid' ? 'globe' : 'eye', 14)}<span>${esc(host ? t.replace('{host}', host) : t)}</span>${lv === 'high' ? '<b>高危</b>' : ''}</li>`;
};

export function pluginsView(c) {
    const S = c.S;
    const tab = S.ptab;
    const n = Object.keys(S.plug.inst).length + OFFICIAL.length + (S.plug.dev ? 1 : 0);
    return `<div class="page" id="page">
        <div class="page-h"><h1>插件</h1><span class="sp"></span>
            ${seg('ptab', [['installed', `已安装 ${n}`], ['market', '插件市场'], ['dist', '定制版']], tab)}</div>
        ${S.safe ? `<div class="banner calm" role="status">${icon('shield', 20)}<div class="tx"><b>安全模式</b><p>当前未加载第三方插件，官方内置模块正常运行。启动时按住 Ctrl 可随时进入此模式。</p></div><div class="actions"><button type="button" class="btn pri" data-act="safe-off">退出安全模式</button></div></div>` : ''}
        ${tab === 'market' ? market(c) : tab === 'dist' ? distBuilder(c) : installed(c)}
    </div>`;
}

// ---------- 已装 ----------
function installed(c) {
    const S = c.S;
    const P = S.plug;
    const revoked = Object.keys(P.revoked).filter((id) => P.inst[id]);
    const off = (id) => OFFICIAL.find((o) => o.id === id);
    const offRows = OFFICIAL.map((o) => {
        const pack = o.kind === 'pack';
        const has = pack ? S.ext[o.id] : !P.off[o.id];
        const busy = S.extBusy === o.id;
        const act = pack
            ? busy ? `<span class="bar w live" data-extp="${o.id}"><i style="--p:${S.extPct || 0}%"></i></span><span class="mono sb" data-extt="${o.id}">${S.extStage} ${S.extPct}%</span>`
                : has ? `<button type="button" class="btn sm ghost" data-act="ext-del" data-v="${o.id}">移除</button>` : `<button type="button" class="btn sm" data-act="ext-add" data-v="${o.id}">${icon('download', 13)}${o.ondemand ? '下载' : '安装'}（${o.size}）</button>`
            : `<input type="checkbox" class="switch" data-poff="${o.id}"${has ? ' checked' : ''} aria-label="启用${o.name}">`;
        return `<div class="prow${has ? '' : ' off'}"><span class="ptile official">${icon(o.ic, 17)}</span>
            <span class="tx"><span class="nm">${o.name}${tierChip('official')}${pack ? layerChip('native') : '<span class="chip xs">内置</span>'}</span><span class="sb wrap">${o.desc}${pack ? ` · ${o.size}` : ''}</span></span>
            <span class="tags">${act}</span></div>`;
    }).join('');
    const mine = S.plug.dev ? devRow(S) : '';
    const third = Object.entries(P.inst).map(([id, st]) => {
        const p = MARKET.find((x) => x.id === id);
        if (!p) return '';
        const rv = P.revoked[id];
        const live = st.on && !rv && !S.safe;
        return `<div class="prow${live ? '' : ' off'}${rv ? ' revoked' : ''}" data-row="p-${id}"><span class="ptile" style="--h:${p.h}">${esc(p.name[0])}</span>
            <span class="tx"><span class="nm">${esc(p.name)}${tierChip(rv ? 'revoked' : p.tier)}${layerChip(p.layer)}<span class="mono sb">${esc(st.ver || p.ver)}</span></span>
                <span class="sb wrap">${rv ? `<b class="badt">安全吊销（已自动停用）：</b>${esc(rv)}` : `${esc(p.by)} · ${esc(p.short || p.desc)}`}</span>
                ${p.adds ? `<span class="sb wrap adds">${icon('plug', 12)}${esc(p.adds)}</span>` : ''}
                <span class="perms">${p.perms.length ? p.perms.map((x) => `<span class="chip xs pv-${(PERM[x.split(':')[0]] || [, 'low'])[1]}">${esc((PERM[x.split(':')[0]] || [x])[0].replace('{host}', x.slice(4)).replace(/（.*）/, ''))}</span>`).join('') : '<span class="chip xs">无需权限</span>'}</span></span>
            <span class="tags">${rv ? `<button type="button" class="btn sm ghost danger" data-act="plug-del" data-v="${id}">卸载</button>` : `<input type="checkbox" class="switch" data-pon="${id}"${st.on ? ' checked' : ''}${S.safe ? ' disabled' : ''} aria-label="启用${esc(p.name)}"><button type="button" class="iconbtn" data-act="plug-del" data-v="${id}" aria-label="卸载${esc(p.name)}" title="卸载">${icon('trash', 15)}</button>`}</span></div>`;
    }).join('');
    return `${revoked.length ? `<div class="banner" role="alert">${icon('alert', 20)}<div class="tx"><b>已自动停用 ${revoked.length} 个存在安全风险的插件</b><p>插件市场已吊销以下插件，建议立即卸载。受隔离机制保护，插件无法获取你的登录凭据或密钥。</p></div></div>` : ''}
    <div class="toolbar">
        <button type="button" class="btn" data-act="plug-check"${S.plugChecking ? ' disabled' : ''}>${icon('refresh')}${S.plugChecking ? '正在检查…' : '检查更新'}</button>
        <button type="button" class="btn" data-act="safe-on"${S.safe ? ' disabled' : ''}>${icon('shield')}进入安全模式</button>
        <span class="sp"></span>
        <label class="tick"><input type="checkbox" id="devMode"${S.plug.dev ? ' checked' : ''}>开发者模式</label>
    </div>
    <h3 class="sh">${icon('check', 14)}官方模块与扩展</h3>
    <p class="note">可按需启用或关闭内置模块，关闭后对应入口将自动隐藏。</p>
    <div class="plist">${offRows}</div>
    <h3 class="sh">${icon('plug', 14)}第三方插件</h3>
    <div class="plist">${mine}${third || '<div class="prow empty">暂未安装第三方插件，可前往「插件市场」浏览。</div>'}</div>
    <p class="note">所有插件均在隔离沙箱中运行，无法访问账户凭据与本地密钥。</p>`;
}

function devRow(S) {
    const d = S.devp;
    return `<div class="prow${d.err ? ' off revoked' : ''}"><span class="ptile dev">${icon('terminal', 16)}</span>
        <span class="tx"><span class="nm">我的第一个插件${tierChip('dev')}${layerChip('script')}<span class="mono sb">0.0.${d.n}</span></span>
            <span class="sb wrap">${d.err ? `<b class="badt">运行异常（已停用）：</b><span class="mono">${esc(d.err)}</span>` : '本地目录 D:\\code\\my-plugin · 支持保存后热重载'}</span></span>
        <span class="tags">${d.err ? '<button type="button" class="btn sm" data-act="dev-fix">重新启用</button>' : '<button type="button" class="btn sm" data-act="dev-reload">热重载</button><button type="button" class="btn sm ghost" data-act="dev-crash">模拟异常</button>'}</span></div>`;
}

// ---------- 市场 ----------
function market(c) {
    const S = c.S;
    const q = S.pq.trim().toLowerCase();
    const list = MARKET.filter((p) => !p.hidden && (S.pcat === 'all' || p.layer === S.pcat) && (!q || `${p.name} ${p.desc} ${p.by}`.toLowerCase().includes(q)));
    return `<div class="toolbar">
        <label class="filter grow" for="plugQ">${icon('search', 14)}<input id="plugQ" type="text" placeholder="搜索插件、主题或规则包" value="${esc(S.pq)}" autocomplete="off"></label>
        ${seg('pcat', [['all', '全部'], ['look', '外观'], ['decl', '扩展规则'], ['script', '脚本插件'], ['native', '原生插件']], S.pcat)}
    </div>
    <p class="note">所有上架插件均经过数字签名与哈希校验，确保文件完整可信。</p>
    <div class="pgrid" id="plugGrid">${list.map((p) => {
        const st = S.plug.inst[p.id];
        return `<article class="pcard"><div class="ph-row"><span class="ptile lg" style="--h:${p.h}">${esc(p.name[0])}</span>
            <span class="tx"><span class="nm">${esc(p.name)}</span><span class="sb">${esc(p.by)}</span></span></div>
            <p>${esc(p.desc)}</p>
            <div class="pmeta">${tierChip(p.tier)}${layerChip(p.layer)}<span class="sb">${n0(p.dl)} 次安装 · ${p.size}</span></div>
            <div class="actions">${st ? `<button type="button" class="btn sm" disabled>${icon('check', 13)}已安装</button>` : `<button type="button" class="btn sm pri" data-act="plug-get" data-v="${p.id}">${icon('download', 13)}安装</button>`}</div>
        </article>`;
    }).join('') || '<p class="note">未找到相关插件。</p>'}</div>`;
}

// ---------- 装插件前：权限确认（右侧面板） ----------
export function installDrawer(c) {
    const d = c.S.drawer;
    const p = MARKET.find((x) => x.id === d.id);
    const high = p.perms.some((x) => (PERM[x.split(':')[0]] || [])[1] === 'high');
    const ok = !high || d.ack;
    return `<section class="drawer" role="dialog" aria-label="安装插件">
        <header class="dr-head"><h2>安装「${esc(p.name)}」</h2><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body">
            <div class="ph-row"><span class="ptile lg" style="--h:${p.h}">${esc(p.name[0])}</span><span class="tx"><span class="nm">${esc(p.name)} <span class="mono sb">${p.ver}</span></span><span class="sb">${esc(p.by)}</span></span></div>
            <div class="pmeta">${tierChip(p.tier)}${layerChip(p.layer)}</div>
            <p class="note">${esc(p.desc)}</p>
            ${p.tier === 'community' ? `<p class="callout warn">${icon('alert', 14)}<span>该社区插件未经人工代码审查，请仅安装来自可信作者的插件。</span></p>` : ''}
            <div class="field"><span>申请权限</span>
                ${p.perms.length ? `<ul class="perm-list">${p.perms.map(permRow).join('')}</ul>` : `<p class="callout">${icon('check', 14)}<span>${p.layer === 'look' ? '仅包含主题配色与样式资源，不执行脚本，无需任何权限。' : '纯数据扩展，不执行代码，无需任何权限。'}</span></p>`}</div>
            ${high ? `<p class="callout bad">${icon('alert', 14)}<span><b>高危权限提醒</b>：该插件将在游戏进程中注入代码，请仅授予高度信任的认证开发者。</span></p>
                <label class="check" for="pAck"><input type="checkbox" id="pAck"${d.ack ? ' checked' : ''}><span><b>我了解此权限的风险并信任该开发者</b><small>后续更新如申请新权限将再次征求确认</small></span></label>` : ''}
            <div class="field"><span>安全隔离保障</span>
                <ul class="perm-list never"><li>${icon('x', 14)}<span>无法读取账户登录凭据及本地密钥</span></li><li>${icon('x', 14)}<span>无法访问其他插件数据或静默安装插件</span></li></ul></div>
            <dl class="facts">
                <dt>来源</dt><dd>${esc(p.host)}</dd>
                <dt>签名校验</dt><dd>开发者 ${icon('check', 12)} · 插件市场 ${icon('check', 12)}</dd>
                <dt>完整校验</dt><dd class="mono">SHA-256 ${p.sha}…</dd>
            </dl>
        </div>
        <footer class="dr-foot">
            <span class="hint">安装后立即生效，无需重启</span>
            <button type="button" class="go" id="drCreate" data-act="dr-create"${ok ? '' : ' disabled'}>${icon('download', 22)}<span class="txt"><span class="lbl">安装</span><span class="sub">${p.size} · ${p.perms.length ? `${p.perms.length} 项权限` : '无需权限'}</span></span><kbd>Enter</kbd></button>
        </footer>
    </section>`;
}

// ---------- 定制版制作器 ----------
const BLOCKS = ['diamond', 'grass', 'brass', 'nether', 'copper', 'stone'];
const COLORS = ['#0E7C86', '#2F7D5B', '#C2410C', '#BE123C', '#7C3AED', '#1D4ED8'];
const KEEP = [['download', '下载页'], ['mp', '联机'], ['ai', 'AI 助手'], ['skin', '皮肤工作台'], ['world', '世界工具'], ['sync', '设备同步']];

function distBuilder(c) {
    const D = c.S.dist;
    const packs = c.CATALOG.pack;
    return `<p class="note">面向服主与整合包作者：无需编写代码，导出签名定制包并与 LeafStarter 一起分发，即可打造专属启动器并持续享受官方核心更新。</p>
    <div class="dist-grid">
        <section class="card">
            <h3><span class="ico violet">${icon('package', 16)}</span>定制包配置</h3>
            <label class="field" for="dName"><span>启动器名称</span><input id="dName" type="text" value="${esc(D.name)}" autocomplete="off"></label>
            <div class="field"><span>图标</span><div class="picks-row">${BLOCKS.map((b) => `<button type="button" class="pick-blk${D.icon === b ? ' on' : ''}" data-act="d-icon" data-v="${b}" aria-label="${b}">${block(b, 28)}</button>`).join('')}</div></div>
            <div class="field"><span>主题色</span><div class="picks-row">${COLORS.map((col) => `<button type="button" class="swatch${D.color === col ? ' on' : ''}" style="--c:${col}" data-act="d-color" data-v="${col}" aria-label="${col}"></button>`).join('')}</div></div>
            <div class="field"><span>字体</span>${seg('d-font', [['sans', '默认黑体'], ['serif', '衬线体']], D.font)}</div>
            <label class="field" for="dPack"><span>预装整合包</span><select id="dPack">${packs.map((p) => `<option value="${p.id}"${D.pack === p.id ? ' selected' : ''}>${esc(p.name)}（${esc(p.mc)} · ${esc(p.loader)}）</option>`).join('')}</select></label>
            <div class="field"><span>默认服务器</span><div class="inrow"><input id="dSrvName" type="text" value="${esc(D.srv)}" placeholder="服务器名称" autocomplete="off"><input id="dSrvAddr" type="text" class="mono" value="${esc(D.addr)}" placeholder="服务器地址" autocomplete="off"></div></div>
            <label class="field" for="dNotice"><span>主页公告</span><textarea id="dNotice" rows="2">${esc(D.notice)}</textarea></label>
            <div class="field"><span>启用功能</span><div class="picks keep">${KEEP.map(([k, t]) => `<label class="tick pk"><input type="checkbox" data-dkeep="${k}"${D.keep[k] ? ' checked' : ''}><span class="tx"><span class="nm">${t}</span></span></label>`).join('')}</div></div>
            <label class="check" for="dMin"><input type="checkbox" id="dMin"${D.minimal ? ' checked' : ''}><span><b>极简模式</b><small>隐藏侧栏与标签页，仅展示公告、服务器与启动按钮</small></span></label>
            <label class="field" for="dAuthor"><span>作者（显示于「关于」页）</span><input id="dAuthor" type="text" value="${esc(D.author)}" autocomplete="off"></label>
        </section>
        <section class="card dist-side">
            <h3><span class="ico sky">${icon('eye', 16)}</span>效果预览</h3>
            <div id="distMock">${distMock(c)}</div>
            <div class="actions"><button type="button" class="btn pri" data-act="dist-try">${icon('play')}预览效果</button><button type="button" class="btn" data-act="dist-export">${icon('file')}导出定制包</button></div>
            <ul class="ag-points">
                <li>${icon('shield', 14)}<span>使用作者密钥签名，「关于」页展示签名与作者信息</span></li>
                <li>${icon('check', 14)}<span>自动保留「基于 LeafStarter」技术署名</span></li>
                <li>${icon('refresh', 14)}<span>启动器内核跟随官方更新，定制包按自定义地址独立更新</span></li>
            </ul>
        </section>
    </div>`;
}

export function distMock(c) {
    const D = c.S.dist;
    const pack = c.CATALOG.pack.find((p) => p.id === D.pack);
    const nav = [['实例', true], ['下载', D.keep.download], ['任务', !D.minimal], ['设置', !D.minimal]].filter(([, v]) => v).map(([t]) => `<i>${t}</i>`).join('');
    return `<div class="mock${D.font === 'serif' ? ' serif' : ''}" style="--mc:${D.color}">
        <div class="mk-top">${block(D.icon, 14)}<b>${esc(D.name || '未命名启动器')}</b><span class="sp"></span>${nav}</div>
        <div class="mk-body">
            ${D.minimal ? '' : `<div class="mk-rail"><span class="on">${block(D.icon, 12)}${esc(pack?.name || '')}</span></div>`}
            <div class="mk-main">
                <div class="mk-hero" style="--mc:${D.color}"><b>${esc(pack?.name || '')}</b><small>${esc(pack?.mc || '')} · ${esc(pack?.loader || '')}</small></div>
                ${D.notice ? `<div class="mk-card"><b>公告</b>${esc(D.notice)}</div>` : ''}
                <div class="mk-card"><b>${esc(D.srv || '服务器')}</b><span class="mono">${esc(D.addr)}</span></div>
                <div class="mk-go">${icon('play', 12)}启动</div>
            </div>
        </div>
        <div class="mk-foot">基于 LeafStarter</div>
    </div>`;
}

export function distJSON(c) {
    return JSON.stringify(distManifest(c.S.dist, c.CATALOG.pack.find((p) => p.id === c.S.dist.pack)), null, 2);
}

// ---------- 关于 ----------
export function aboutDrawer(c) {
    const S = c.S;
    const D = S.distOn ? S.dist : null;
    const deps = [['MIT 或 Apache-2.0', 238], ['MIT', 62], ['Unicode-3.0', 19], ['Unlicense 或 MIT', 10], ['BSD-3-Clause', 7], ['MPL-2.0', 5], ['Zlib', 4], ['ISC', 4], ['其他宽松许可', 7]];
    return `<section class="drawer" role="dialog" aria-label="关于">
        <header class="dr-head"><h2>关于</h2><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body">
            ${D ? `<div class="about-h">${block(D.icon, 44)}<span class="tx"><b>${esc(D.name)}</b><small>作者：${esc(D.author)} · 已签名 ${icon('check', 12)}</small></span></div>
                <div class="based">${'<i class="leaf" aria-hidden="true"></i>'}<span><b>基于 LeafStarter 0.1.0</b><small>由 LeafStarter 核心驱动</small></span></div>` : `<div class="about-h"><i class="leaf big" aria-hidden="true"></i><span class="tx"><b>LeafStarter</b><small>0.1.0</small></span></div>`}
            <dl class="facts">
                <dt>许可协议</dt><dd>Apache-2.0 · Copyright 2026 PingYi</dd>
                <dt>项目源码</dt><dd class="mono">github.com/RiWuPingPY/LeafStarter</dd>
                <dt>品牌声明</dt><dd>基于开源代码二次分发时请使用独立名称并注明基于 LeafStarter</dd>
            </dl>
            <div class="field"><span>第三方开源组件</span>
                <div class="mini-rows"><div class="mrow"><span class="tx"><span class="nm">Lucide 图标</span><span class="sb">ISC / MIT</span></span></div>
                <div class="mrow"><span class="tx"><span class="nm">开源组件（共 356 项）</span><span class="sb wrap">${deps.map(([k, v]) => `${k} ${v}`).join(' · ')}</span></span></div></div>
                <small class="note">完整许可清单见桌面端安装目录中的 THIRD-PARTY-LICENSES.txt。</small></div>
            <p class="note">LeafStarter${D ? ` 及「${esc(D.name)}」` : ''}非 Minecraft 官方产品，未获 Mojang 或 Microsoft 批准或关联。</p>
        </div>
        <footer class="dr-foot"><span class="hint">${S.safe ? '安全模式' : `已启用 ${c.plugCount()} 个第三方插件`}</span></footer>
    </section>`;
}
