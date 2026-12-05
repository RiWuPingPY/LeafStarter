// 实例页：头部、标签、各标签的内容。这里只出 HTML，事件统一在 app.js 里接
import { esc, ago, hours, clock, block } from '../ui.js';
import { icon } from '../icons.js';
import { mpView } from './multiplayer.js';
import { crashBanner } from './fix.js';
import { worldList, worldDetail } from './world.js';
import { gpuCard, zhCard, zhTag, zhSub, zhState } from './tools.js';
import { realOverview, realWorlds, realPending, realEmpty, realConfig, modUpdates, zhPanel, zhChip } from './real.js';
import { realServers } from './server-real.js';
import { editionHome } from '../edition-real.js';

export const TABS = [['overview', '概览'], ['mods', 'Mod'], ['worlds', '存档'], ['shots', '截图'], ['servers', '联机'], ['logs', '日志'], ['config', '设置']];

const chip = (cls, ic, text) => `<span class="chip ${cls}">${ic ? icon(ic, 13) : ''}${esc(text)}</span>`;
const seg = (act, list, cur) => `<div class="seg" role="group">${list.map(([v, t]) => `<button type="button" data-act="${act}" data-v="${v}" class="${cur === v ? 'on' : ''}" aria-pressed="${cur === v}">${t}</button>`).join('')}</div>`;

export function instanceView(c) {
    const i = c.inst;
    if (!i && c.real) return realEmpty(c);
    if (!i) {
        return `<div class="page"><section class="card"><h3>暂无实例</h3><p>点击左上角 ＋ 或按 <kbd>Ctrl K</kbd> 创建新实例。</p></section></div>`;
    }
    // 头图：每个实例一幅自己的像素风景，云在上面慢慢飘
    return `<header class="hero" id="hero">
        <canvas class="scene" id="heroScene" aria-hidden="true"></canvas>
        <div class="clouds" aria-hidden="true"><canvas id="heroClouds"></canvas></div>
        <div class="hero-in">
            <div class="hero-title">${block(i.block, 40)}<div class="ititle"><h1>${esc(i.name)}</h1><div class="meta">${meta(i, c)}</div></div></div>
            <div class="chips" id="hstat">${statusChips(i, c)}</div>
        </div>
    </header>
    ${minimal(c) ? '' : `<nav class="tabs" id="tabs" role="tablist" aria-label="实例内容">${tabsHTML(c)}<i class="ind" id="tabInd" aria-hidden="true"></i></nav>`}
    <div class="body" id="body">${tabBody(c)}</div>`;
}

const ico = (tone, name) => `<span class="ico ${tone}">${icon(name, 16)}</span>`;

// 简洁界面：藏起截图，和没装的功能包的入口
// 真程序里先只有概览、Mod、存档：截图、联机、日志、实例设置还没有后端
const REAL_TABS = ['overview', 'mods', 'worlds', 'servers', 'logs', 'config'];
// 脚本插件能加实例页的标签（contributes.tab）
const plugTabs = (c) => (c.R?.plug?.contrib?.scripts || []).filter((s) => s.tab).slice(0, 4).map((s) => [`plug:${s.plugin}`, String(s.tab.title || s.name).slice(0, 8)]);
export const visibleTabs = (c) => (c.real ? [...TABS.filter(([k]) => REAL_TABS.includes(k) && !(k === 'servers' && c.plugOff('mp') && c.plugOff('server'))), ...plugTabs(c)] : TABS.filter(([k]) => !(c.S.simple && (k === 'shots' || (k === 'servers' && !c.S.ext.mp))) && !(k === 'servers' && c.plugOff('mp'))));
const minimal = (c) => c.S.distOn && c.S.dist.minimal;

export function tabsHTML(c) {
    const i = c.inst;
    const count = { mods: i.loader ? i.mods.length : '', worlds: i.worlds.length, shots: i.shots.length, servers: c.real ? (c.R.srv?.list.filter((x) => x.inst === i.id).length || '') : i.servers.length };
    // 「联机」标签：房间开着亮绿点，正在开服亮紫点
    const live = i.room?.phase === 'open' ? '<i class="dot run tabdot" title="房间运行中"></i>' : i.srv?.phase === 'setup' ? '<i class="dot busy tabdot" title="正在部署服务器"></i>' : '';
    return visibleTabs(c).map(([k, t]) => {
        const on = c.S.tab === k;
        const n = count[k] ?? '';
        const tail = k === 'servers' && live ? live : n !== '' ? `<span class="n">${n}</span>` : '';
        return `<button type="button" role="tab" data-act="tab" data-tab="${k}" class="${on ? 'on' : ''}" aria-selected="${on}">${t}${tail}</button>`;
    }).join('');
}

function meta(i, c) {
    const dir = c.DIRS.find((d) => d.id === i.dir);
    return [
        `<span class="mono">${esc(i.mc)} · ${i.loader ? `${esc(i.loader)} ${esc(i.loaderVer)}` : '原版'}</span>`,
        c.real ? '' : `<span>${i.lastPlayed ? '上次游玩 ' + ago(i.lastPlayed) : '未运行'}</span>`,
        i.played ? `<span>共 ${hours(i.played)}</span>` : '',
        i.dir !== 'own' && !c.real ? `<span title="${esc(dir.path)}">${esc(dir.name)}</span>` : '',
        c.real && dir ? `<span title="${esc(dir.path)}">${esc(dir.name)}</span>` : '',
    ].join('');
}

export function statusChips(i, c) {
    const r = c.RUN.get(i.id);
    if (i.installing) return chip('acc', 'download', `安装中 ${i.installing.pct}%`);
    if (r?.phase === 'running') return chip('ok', 'play', '运行中');
    if (r?.phase === 'crashed') return chip('bad', 'alert', '已崩溃');
    if (r) return chip('acc', 'zap', '正在启动');
    const out = [];
    if (c.real) {
        // 实机：配对过设备的显示「已同步」，真加了优化 Mod 的显示「流畅优先」
        if (i.link && !c.plugOff('sync')) out.push(chip('ok', 'smartphone', '已同步'));
        if (i.cfgReal?.perfMods?.length) out.push(chip('', 'zap', '流畅优先'));
        return out.join('');
    }
    if (i.sync.on) out.push(i.sync.state === 'up' ? chip('acc', 'cloud', '上传中') : chip('ok', 'smartphone', '已同步'));
    if (i.perf) out.push(chip('', 'zap', '流畅优先'));
    return out.join('');
}

export function tabBody(c) {
    if (minimal(c)) return c.real ? editionHome(c) : distroCards(c, c.inst);
    const tab = visibleTabs(c).some(([k]) => k === c.S.tab) ? c.S.tab : 'overview';
    if (c.real && tab === 'overview') return realOverview(c);
    if (c.real && tab.startsWith('plug:')) {
        const s = (c.R?.plug?.contrib?.scripts || []).find((x) => `plug:${x.plugin}` === tab);
        return s ? `<section class="panel"><iframe class="plug-frame tall" sandbox="allow-scripts" data-plugin="${esc(s.plugin)}" title="${esc(s.name)}"></iframe><p class="note">这一页由插件「${esc(s.name)}」提供</p></section>` : '';
    }
    if (c.real && tab === 'worlds') return realWorlds(c);
    if (c.real && tab === 'config') return realConfig(c);
    if (c.real && tab === 'servers') return realServers(c);
    switch (tab) {
        case 'mods': return mods(c);
        case 'worlds': return worlds(c);
        case 'shots': return shots(c);
        case 'servers': return c.S.ext.mp ? mpView(c) : mpGate(c);
        case 'logs': return logs(c);
        case 'config': return config(c);
        default: return overview(c);
    }
}

// ---------- 概览 ----------
function overview(c) {
    const i = c.inst;
    const r = c.RUN.get(i.id);
    return `${crashBanner(c)}${i.distro ? distroCards(c, i) : ''}
    <div class="actions">
        <button type="button" class="btn" data-act="folder" data-v="">${icon('folder')}打开目录</button>
        <button type="button" class="btn" data-act="verify">${icon('refresh')}校验文件</button>
        <button type="button" class="btn" data-act="export">${icon('package')}导出整合包</button>
        <button type="button" class="btn" data-act="copy">${icon('copy')}复制实例</button>
        <button type="button" class="btn ghost danger" data-act="del-inst">${icon('trash')}删除</button>
    </div>
    <div class="grid2">${syncCard(i, r)}${perfCard(i)}${gpuCard(i, c)}${c.plugOff('zh') ? '' : zhCard(i)}${runCard(i, r)}${recentWorlds(i)}${c.plugOn('srvcard') && i.servers.length ? srvCard(i) : ''}</div>`;
}

// 定制版：服主的公告和服务器，放在最上面
function distroCards(c, i) {
    const D = c.S.dist;
    const s = i.servers[0];
    return `${D.notice ? `<section class="card notice"><h3>${ico('sky', 'sparkles')}公告<span class="chip xs">${esc(D.author)}</span></h3><p>${esc(D.notice)}</p></section>` : ''}
    ${s ? `<section class="card"><h3>${ico('violet', 'server')}${esc(s.name)}<span class="chip ok">${esc(s.players)} 在线</span></h3>
        <div class="mini-rows"><div class="mrow"><span class="tx"><span class="nm mono">${esc(s.addr)}</span><span class="sb">启动后自动连接服务器 · 延迟 ${s.ping} ms</span></span><button type="button" class="btn sm pri" data-act="server-play" data-v="${esc(s.addr)}">${icon('play', 13)}进服</button></div></div></section>` : ''}`;
}

// 插件「服务器状态卡」画的卡片（正式版里它跑在隔离环境里，只能拿到服务器地址）
function srvCard(i) {
    return `<section class="card plug-card"><h3>${ico('sky', 'plug')}服务器状态<span class="chip xs">插件 · 服务器状态卡</span></h3>
        <div class="mini-rows">${i.servers.map((s) => `<div class="mrow"><span class="tx"><span class="nm">${esc(s.name)}</span><span class="sb">${esc(s.players)} 在线 · ${s.ping} ms · 今日在线：小明、阿哲</span></span></div>`).join('')}</div>
        <p class="note">由第三方插件提供，仅在隔离环境中读取服务器地址。</p></section>`;
}

// 联机功能包没装：入口还在，写清楚要装什么
function mpGate(c) {
    const busy = c.S.extBusy === 'mp';
    return `<section class="card gate">
        <h3>${ico('violet', 'package')}安装联机组件</h3>
        <p>联机组件（约 14 MB）支持跨网络创建或加入房间，按需安装，安装后即可使用。</p>
        <div class="actions">${busy ? `<span class="bar w live" data-extp="mp"><i style="--p:${c.S.extPct || 0}%"></i></span><span class="mono sb" data-extt="mp">${c.S.extStage || ''} ${c.S.extPct || 0}%</span>` : `<button type="button" class="btn pri" data-act="ext-add" data-v="mp">${icon('download')}安装联机组件（约 14 MB）</button>`}</div>
    </section>`;
}

function syncCard(i, r) {
    const s = i.sync;
    if (!s.on) {
        return `<section class="card">
            <h3>${ico('ok', 'smartphone')}设备同步${chip('', '', '未启用')}</h3>
            <p>开启后，此实例的 Mod、配置与存档将自动同步至关联设备，方便随时续玩。</p>
            <div class="actions"><button type="button" class="btn pri" data-act="sync-on">${icon('cloud')}开启同步</button></div>
        </section>`;
    }
    const state = s.state === 'up' ? chip('acc', 'cloud', '上传中') : chip('ok', 'check', '已同步');
    const first = i.worlds[0];
    return `<section class="card">
        <h3>${ico('ok', 'smartphone')}设备同步${state}<input type="checkbox" class="switch push" id="syncSwitch" checked aria-label="设备同步"></h3>
        <dl class="facts">
            <dt>最近同步</dt><dd>${s.state === 'up' ? '正在上传最新更改' : `${ago(s.at)} · 电脑端`}</dd>
            <dt>关联设备</dt><dd>${esc(s.device)}</dd>
            <dt>当前状态</dt><dd>${r?.phase === 'running' ? '本机运行中' : '空闲'}</dd>
        </dl>
        ${first ? `<div class="actions"><button type="button" class="btn" data-act="sync-hist" data-v="${first.id}">${icon('history')}「${esc(first.name)}」历史版本</button></div>` : ''}
    </section>`;
}

function perfCard(i) {
    if (!i.loader) {
        return `<section class="card">
            <h3>${ico('amber', 'zap')}流畅优先${chip('', '', '原版')}</h3>
            <p>原版不支持安装优化 Mod，可新建 Fabric 实例并勾选「流畅优先」。</p>
        </section>`;
    }
    const list = i.mods.filter((m) => m.perf);
    if (i.perf) {
        return `<section class="card">
            <h3>${ico('amber', 'zap')}流畅优先${chip('ok', 'check', '已启用')}</h3>
            <p>已启用 ${list.length} 个优化 Mod（${esc(list.slice(0, 3).map((m) => m.name).join('、'))} 等），可随时一键移除。</p>
            <div class="actions"><button type="button" class="btn" data-act="perf-off">移除优化包</button></div>
        </section>`;
    }
    return `<section class="card">
        <h3>${ico('amber', 'zap')}流畅优先${chip('', '', '未启用')}</h3>
        <p>一键安装适配 ${esc(i.loader)} ${esc(i.mc)} 的性能优化 Mod 组合，随时可移除。</p>
        <div class="actions"><button type="button" class="btn pri" data-act="perf-on" id="perfOn">${icon('zap')}启用</button></div>
    </section>`;
}

function runCard(i, r) {
    let body;
    if (i.installing) {
        body = `${chip('acc', 'download', '安装中')}</h3><p>安装完成后即可启动，进度见右下角按钮。</p>`;
    } else if (r?.phase === 'running') {
        body = `${chip('ok', 'play', '运行中')}</h3><p>已运行 <b class="mono" id="runClock">${clock(Math.floor((Date.now() - r.started) / 1000))}</b>。${i.sync.on ? '退出游戏后将自动同步存档。' : ''}</p>`;
    } else if (r?.phase === 'crashed') {
        body = `${chip('bad', 'alert', '已崩溃')}</h3><p>请查看上方崩溃诊断信息。</p>`;
    } else if (r) {
        body = `${chip('acc', 'zap', '正在启动')}</h3><p>进度见右下角启动按钮。</p>`;
    } else if (!i.lastRun) {
        body = `${chip('', '', '未运行')}</h3><p>点击右下角「启动」或按 <kbd>Enter</kbd> 开始游戏。</p>`;
    } else if (i.lastRun.ok) {
        body = `${chip('', 'check', '正常退出')}</h3><p>${ago(i.lastRun.at)} · 游玩 ${hours(i.lastRun.min)}</p>`;
    } else {
        body = `${chip('bad', 'alert', '上次崩溃')}</h3><p>${ago(i.lastRun.at)} · 可在日志中查看详情。</p>`;
    }
    return `<section class="card"><h3>${ico('violet', 'clock')}运行状态${body}
        <div class="actions"><button type="button" class="btn" data-act="tab" data-tab="logs">${icon('file')}查看日志</button></div></section>`;
}

function recentWorlds(i) {
    const list = [...i.worlds].sort((a, b) => b.last - a.last).slice(0, 2);
    return `<section class="card">
        <h3>${ico('sky', 'globe')}最近存档</h3>
        ${list.length
            ? `<div class="mini-rows">${list.map((w) => `<div class="mrow"><span class="tx"><span class="nm">${esc(w.name)}</span><span class="sb">${esc(w.mode)} · ${ago(w.last)}</span></span><button type="button" class="btn sm" data-act="world-play" data-v="${esc(w.name)}">${icon('play', 13)}进入</button></div>`).join('')}</div>`
            : '<p>暂无存档，进入游戏创建世界后将自动显示。</p>'}
    </section>`;
}

// ---------- Mod ----------
function mods(c) {
    const i = c.inst;
    if (!i.loader) {
        return `<section class="card"><h3>原版实例不支持 Mod</h3><p>如需安装 Mod，请新建包含 Fabric、Forge 或 NeoForge 的实例。</p>
            <div class="actions"><button type="button" class="btn pri" data-act="new-inst">${icon('plus')}新建实例</button></div></section>`;
    }
    const wait = c.real ? realPending(c, 'Mod') : '';
    if (wait) return wait;
    if (c.real) {
        return `${modGroups(c)}<div class="toolbar">
        <label class="filter grow" for="modQ">${icon('search', 14)}<input id="modQ" type="text" placeholder="筛选 Mod" value="${esc(c.S.modQ)}" autocomplete="off"></label>
        ${seg('mods-f', [['all', '全部'], ['on', '已启用'], ['off', '已禁用']], c.S.modFilter)}
        <span class="sp"></span>
        <button type="button" class="btn" data-act="mod-check">${icon('refresh')}检查更新</button>
        <button type="button" class="btn" data-act="zh-real">${icon('globe')}模组汉化</button>
        <button type="button" class="btn" data-act="res-go">${icon('plus')}添加 Mod</button>
        <button type="button" class="iconbtn" data-act="folder" data-v="mods" aria-label="打开 mods 目录" title="打开 mods 目录">${icon('folder', 16)}</button>
    </div>
    ${modUpdates(c)}
    ${zhPanel(c)}
    <p class="note" id="modCount">${modCount(i, c)}</p>
    <div class="rows" id="modRows">${modRows(c)}</div>`;
    }
    const upd = i.mods.filter((m) => m.update).length;
    return `<div class="toolbar">
        <label class="filter grow" for="modQ">${icon('search', 14)}<input id="modQ" type="text" placeholder="筛选 Mod" value="${esc(c.S.modQ)}" autocomplete="off"></label>
        ${seg('mods-f', [['all', '全部'], ['on', '已启用'], ['off', '已禁用'], ['upd', '有更新']], c.S.modFilter)}
        <span class="sp"></span>
        ${upd ? `<button type="button" class="btn" data-act="mods-up" id="modsUp">${icon('arrowUp')}全部更新（${upd}）</button>` : ''}
        ${!c.plugOff('zh') && i.mods.some((m) => zhState(m, i) === 'none') ? `<button type="button" class="btn" data-act="zh-open">${icon('globe')}模组汉化</button>` : ''}
        <button type="button" class="btn" data-act="add-mod">${icon('plus')}添加 Mod</button>
    </div>
    <p class="note" id="modCount">${modCount(i)}</p>
    <div class="rows" id="modRows">${modRows(c)}</div>`;
}

// Mod 组：一个实例存几套 Mod，点一下换。联机时朋友的 Mod 不一样，新建一组就行，不用重下游戏
function modGroups(c) {
    const g = c.inst.groups;
    if (!g) return '';
    const one = g.groups.length < 2;
    return `<div class="mgroups" role="group" aria-label="Mod 配置组">
        <span class="mg-l">Mod 组</span>
        ${g.groups.map((x) => `<span class="mg${x.active ? ' on' : ''}">
            <button type="button" class="mg-b" data-act="mg-switch" data-v="${esc(x.id)}" ${x.active ? 'aria-pressed="true" title="当前使用"' : `title="切换至此组（${x.on} 个已启用）"`}>${esc(x.name)}<small>${x.on}</small></button>
            ${x.active ? `<button type="button" class="mg-x" data-act="mg-rename" data-v="${esc(x.id)}" aria-label="重命名「${esc(x.name)}」" title="重命名">${icon('pen', 12)}</button>`
                : `<button type="button" class="mg-x" data-act="mg-del" data-v="${esc(x.id)}" aria-label="删除「${esc(x.name)}」" title="删除此组">${icon('x', 12)}</button>`}
        </span>`).join('')}
        <button type="button" class="mg-add" data-act="mg-new">${icon('plus', 13)}新建组</button>
        ${one ? '<small class="mg-tip">可在同一实例下管理多套 Mod 组合，联机切换更便捷</small>' : ''}
    </div>`;
}

export function modCount(i, c) {
    const on = i.mods.filter((m) => m.on).length;
    if (i.real) return `已启用 ${on} / ${i.mods.length}`;
    return `已启用 ${on} / ${i.mods.length}，更改将在下次启动时生效。`;
}

export function modRows(c) {
    const i = c.inst;
    const q = c.S.modQ.trim().toLowerCase();
    const f = c.S.modFilter;
    const list = i.mods.filter((m) => (!q || m.name.toLowerCase().includes(q)) && (f === 'all' || (f === 'on' && m.on) || (f === 'off' && !m.on) || (f === 'upd' && m.update)));
    if (!list.length) return `<div class="row empty">${i.mods.length ? '未找到匹配的 Mod' : '暂无 Mod'}</div>`;
    if (i.real) {
        return list.map((m) => `<div class="row mod${m.on ? '' : ' off'}" data-row="${m.id}">
        <input type="checkbox" class="switch" data-mod="${m.id}" ${m.on ? 'checked' : ''} aria-label="启用 ${esc(m.name)}">
        ${m.icon ? `<img class="tile mic" src="${m.icon}" alt="" draggable="false">` : `<span class="tile" style="--h:${m.h}">${esc(m.name[0] || '?')}</span>`}
        <span class="tx" title="${esc(m.file)}"><span class="nm">${esc(m.name)}</span><span class="sb">${[m.ver ? `<span class="mono">${esc(m.ver)}</span>` : '', m.meta?.authors?.length ? esc(m.meta.authors.slice(0, 2).join('、')) : ''].filter(Boolean).join(' · ')}</span></span>
        <span class="tags">${m.missing?.length ? `<span class="chip warn" title="缺少前置依赖：${esc(m.missing.join('、'))}">缺前置 ${esc(m.missing.slice(0, 2).join('、'))}</span>` : ''}${zhChip(c, m)}</span>
        <button type="button" class="iconbtn" data-act="mod-links" data-id="${m.id}" aria-label="${esc(m.name)} 相关链接" title="相关链接">${icon('link', 15)}</button>
        <button type="button" class="iconbtn" data-act="mod-trash" data-id="${m.id}" aria-label="删除 ${esc(m.name)}" title="移至回收站">${icon('trash', 15)}</button>
    </div>`).join('');
    }
    return list.map((m) => `<div class="row mod${m.on ? '' : ' off'}" data-row="${m.id}">
        <input type="checkbox" class="switch" data-mod="${m.id}" ${m.on ? 'checked' : ''} aria-label="启用 ${esc(m.name)}">
        <span class="tile" style="--h:${m.h}">${esc(m.name[0])}</span>
        <span class="tx"><span class="nm">${esc(m.name)}</span><span class="sb"><span class="mono">${esc(m.ver)}</span> · ${m.src}${zhSub(m, i)}${m.note ? ' · ' + esc(m.note) : ''}</span></span>
        <span class="tags">${zhTag(m, i)}${m.perf ? '<span class="chip">流畅优先</span>' : ''}${m.update ? `<button type="button" class="btn sm" data-act="mod-up" data-id="${m.id}">${icon('arrowUp', 13)}更新至 ${esc(m.update)}</button>` : ''}</span>
        <button type="button" class="iconbtn" data-act="mod-links" data-id="${m.id}" aria-label="${esc(m.name)} 相关链接" title="相关链接">${icon('link', 15)}</button>
        <button type="button" class="iconbtn" data-act="mod-del" data-id="${m.id}" aria-label="删除 ${esc(m.name)}" title="删除">${icon('trash', 15)}</button>
    </div>`).join('');
}

// ---------- 存档 ----------
function worlds(c) {
    const w = c.S.world && c.inst.worlds.find((x) => x.id === c.S.world);
    return w ? worldDetail(c, c.wmeta(w)) : worldList(c);
}

// ---------- 截图 ----------
function shots(c) {
    const i = c.inst;
    if (!i.shots.length) return '<section class="card"><h3>暂无截图</h3><p>游戏内按 F2 截图后将自动显示在这里。</p></section>';
    return `<div class="shots">${i.shots.map((s) => `<figure class="shot" data-row="${s.id}">
        <canvas data-scene="${i.block}" data-seed="${s.id}" aria-hidden="true"></canvas>
        <figcaption><span class="mono">${ago(s.at)}</span>
            <span class="shot-act"><button type="button" class="iconbtn sm" data-act="shot-copy" aria-label="复制截图" title="复制">${icon('copy', 14)}</button><button type="button" class="iconbtn sm" data-act="shot-del" data-id="${s.id}" aria-label="删除截图" title="删除">${icon('trash', 14)}</button></span>
        </figcaption>
    </figure>`).join('')}</div>`;
}

// ---------- 日志 ----------
function logs(c) {
    const i = c.inst;
    const r = c.RUN.get(i.id);
    const live = r && r.phase !== 'crashed';
    const label = live ? '实时日志' : r?.phase === 'crashed' ? '崩溃日志' : i.lastRun ? (i.lastRun.fromFile ? '上次日志 · ' : '上次运行 · ') + ago(i.lastRun.at) : '暂无日志';
    return `<div class="toolbar">
        ${chip(live ? 'ok' : '', live ? 'play' : 'file', label)}
        ${seg('log-f', [['all', '全部'], ['warn', '警告'], ['error', '错误']], c.S.logLevel)}
        <span class="sp"></span>
        <button type="button" class="btn" data-act="log-copy">${icon('copy')}复制</button>
        <button type="button" class="btn" data-act="folder" data-v="logs">${icon('folder')}日志目录</button>
    </div>
    <pre class="log" id="logBox" tabindex="0">${logText(c)}</pre>`;
}

const LEVEL = { warn: /\/(WARN|ERROR)\]/, error: /\/ERROR\]/ };
export function logText(c) {
    const i = c.inst;
    const r = c.RUN.get(i.id);
    const lines = (r ? r.log : i.lastLog) || [];
    const f = c.S.logLevel;
    const shown = lines.filter((l) => f === 'all' || LEVEL[f].test(l));
    if (!shown.length) return `<span class="t">${f === 'all' ? '（暂无日志输出）' : f === 'warn' ? '（无警告记录）' : '（无错误记录）'}</span>`;
    return shown.map(logLine).join('\n');
}
export function logLine(l) {
    const cls = /\/ERROR\]/.test(l) ? 'e' : /\/WARN\]/.test(l) ? 'w' : '';
    const m = l.match(/^(\[[\d:]+\]) (.*)$/);
    return m ? `<span class="t">${m[1]}</span> <span class="${cls}">${esc(m[2])}</span>` : esc(l);
}

// ---------- 实例设置 ----------
function cfgRows(c, i) {
    return [
        { key: 'java', label: 'Java', hint: '自动根据游戏版本匹配推荐版本', opts: [['auto', `自动（Java ${i.javaNeed}）`], ...c.JAVAS.map((j) => [j.id, j.label])] },
        { key: 'mem', label: '内存', hint: '本机 16 GB，推荐分配 4 GB', opts: [['auto', '自动（4 GB）'], ['2', '2 GB'], ['4', '4 GB'], ['6', '6 GB'], ['8', '8 GB']] },
        { key: 'win', label: '窗口大小', opts: [['854x480', '854 × 480'], ['1280x720', '1280 × 720'], ['1920x1080', '1920 × 1080'], ['full', '全屏']] },
        { key: 'isolate', label: '版本隔离', hint: '独立存放当前实例的存档、Mod 与配置', type: 'switch' },
        { key: 'account', label: '游戏账户', opts: [['default', '跟随默认账户'], ...c.ACCOUNTS.map((a) => [a.id, `${a.name}（${a.label}）`])] },
        { key: 'join', label: '启动后自动进服', opts: [['none', '不自动连接'], ...i.servers.map((s) => [s.addr, s.name])] },
        { key: 'jvm', label: 'JVM 参数', type: 'text', ph: '选填，例如 -XX:+UseZGC' },
        { key: 'pre', label: '启动前命令', type: 'text', ph: '启动游戏前自动执行的命令行' },
    ];
}

const SCHED = (c) => [
    { key: 'gpu', label: '图形处理器', hint: '双显卡设备建议指定独立显卡以获得最佳帧率', opts: [['auto', '跟随系统'], ['high', `高性能：${c.PC.gpus.d}`], ['save', `节能：${c.PC.gpus.i}`]] },
    { key: 'pcore', label: '仅使用性能核', hint: `${c.PC.cpu}（区块生成依赖多线程，开启未必更快）`, type: 'switch', warn: true },
    { key: 'noeco', label: '后台保持全速', hint: '避免游戏切至后台时被系统限频降帧', type: 'switch' },
    { key: 'prio', label: '进程优先级', opts: [['normal', '正常'], ['above', '高于正常']] },
    { key: 'power', label: '游戏时切换高性能电源', hint: '游戏退出后自动恢复原有电源计划', type: 'switch' },
];

function cfgPanel(c, i, list) {
    return list.map((row) => {
        const ovr = row.key in i.cfg;
        const val = row.key === 'isolate' ? c.isolate(i) : ovr ? i.cfg[row.key] : c.GLOBAL[row.key];
        let ctl;
        if (row.type === 'switch') {
            ctl = `<input type="checkbox" class="switch" id="cfg-${row.key}" data-cfg="${row.key}" ${val ? 'checked' : ''} aria-label="${row.label}">`;
        } else if (row.type === 'text') {
            ctl = `<input type="text" class="mono wide" id="cfg-${row.key}" data-cfg="${row.key}" value="${esc(val)}" placeholder="${esc(row.ph)}" autocomplete="off">`;
        } else {
            ctl = `<select id="cfg-${row.key}" data-cfg="${row.key}">${row.opts.map(([v, t]) => `<option value="${esc(v)}"${String(val) === String(v) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
        }
        return `<div class="kv">
            <div class="k"><b>${row.label}</b>${row.hint ? `<small>${row.hint}</small>` : ''}</div>
            <div class="v"><span class="inh${ovr ? ' ovr' : ''}">${ovr ? '独立配置' : '跟随全局'}</span>${ovr ? `<button type="button" class="btn ghost sm" data-act="cfg-reset" data-k="${row.key}">重置</button>` : ''}${ctl}</div>
        </div>`;
    }).join('');
}

function config(c) {
    const i = c.inst;
    const t = c.S.tmplLast;
    return `<p class="note">未单独配置的选项将跟随全局设置，此处修改仅影响当前实例。</p>
    <section class="panel">${cfgPanel(c, i, cfgRows(c, i))}</section>
    <section class="panel"><h2 class="ph">性能调度</h2>${cfgPanel(c, i, SCHED(c))}</section>
    <section class="panel"><h2 class="ph">复制游戏设置</h2>
        <div class="kv"><div class="k"><b>键位、视角、画面与音频</b><small>在不同实例间同步游戏内选项，跨版本键位将自动转换。${t ? `上次已从「${esc(t.from)}」同步至 ${t.n} 个实例。` : ''}</small></div>
            <div class="v"><button type="button" class="btn sm" data-act="tmpl-open" data-v="out">${icon('keyboard', 13)}同步到其他实例</button><button type="button" class="btn sm" data-act="tmpl-open" data-v="in">从其他实例导入</button></div></div>
    </section>`;
}
