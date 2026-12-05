// 存档详情：信息 / 地图 / 查找 / 设置 / 指令台。只出 HTML，地图在 world.js 里画
import { esc, block, hours, ago } from '../ui.js';
import { icon } from '../icons.js';
import { lvChip } from './agentView.js';

const chip = (cls, ic, text) => `<span class="chip ${cls}">${ic ? icon(ic, 13) : ''}${esc(text)}</span>`;
const ico = (tone, name) => `<span class="ico ${tone}">${icon(name, 16)}</span>`;
const seg = (act, list, cur, extra = '') => `<div class="seg" role="group">${list.map(([v, t]) => `<button type="button" data-act="${act}" data-v="${v}" ${extra} class="${String(cur) === v ? 'on' : ''}" aria-pressed="${String(cur) === v}">${t}</button>`).join('')}</div>`;
const n0 = (n) => Math.round(n).toLocaleString('zh-CN');
export const xyz = (p) => (p.length === 3 ? `${n0(p[0])}, ${n0(p[1])}, ${n0(p[2])}` : `${n0(p[0])}, ${n0(p[1])}`);

export const RULES = [
    ['keepInventory', '死亡不掉落'],
    ['doDaylightCycle', '昼夜更替'],
    ['mobGriefing', '生物会破坏方块'],
    ['doFireTick', '火会蔓延'],
];

export const STYPES = {
    village: ['村庄', 32], outpost: ['掠夺者前哨站', 350], desert_temple: ['沙漠神殿', 45], jungle_temple: ['丛林神庙', 120],
    swamp_hut: ['女巫小屋', 280], monument: ['海底神殿', 200], mansion: ['林地府邸', 15], shipwreck: ['沉船', 190],
    ruined_portal: ['废弃传送门', 0], stronghold: ['要塞', 260], ancient_city: ['远古城市', 300],
};

// 存档页：列表或者某个世界的详情
export function worldList(c) {
    const i = c.inst;
    const head = `<div class="toolbar">
        <p class="note grow">点击「进入」直接启动并进入该世界；点击「详情」查看地图、建筑与世界设置。${i.sync.on ? '已开启同步，退出游戏后将自动上传快照。' : ''}</p>
        <button type="button" class="btn" data-act="nw-open">${icon('plus')}新建世界</button>
    </div>`;
    if (!i.worlds.length) return head + '<section class="card"><h3>暂无存档</h3><p>进入游戏创建世界，或点击「新建世界」在此预设。</p></section>';
    return `${head}<div class="rows">${i.worlds.map((w) => `<div class="row world" data-row="${w.id}">
        ${block(w.skyblock ? 'diamond' : 'grass', 32)}
        <span class="tx"><span class="nm">${esc(w.name)}</span><span class="sb">${esc(w.mode)} · ${esc(w.diff)} · ${w.fresh ? '未进入' : esc(ago(w.last))}</span></span>
        <span class="mono sb">${esc(w.size)}</span>
        <span class="tags">
            <button type="button" class="btn sm" data-act="world-play" data-v="${esc(w.name)}">${icon('play', 13)}进入</button>
            <button type="button" class="btn sm" data-act="world-open" data-v="${w.id}">${icon('globe', 13)}详情</button>
            ${i.sync.on && w.history.length ? `<button type="button" class="btn sm" data-act="sync-hist" data-v="${w.id}">${icon('history', 13)}历史</button>` : ''}
        </span>
    </div>`).join('')}</div>`;
}

export function worldDetail(c, w) {
    const tabs = [['info', '信息'], ['map', '地图'], ['find', '查找'], ['edit', '设置'], ['cmd', '指令台']];
    return `<div class="wd-head">
        <button type="button" class="btn ghost sm" data-act="world-back">${icon('chevron', 14)}返回列表</button>
        <span class="wd-title">${block(w.skyblock ? 'diamond' : 'grass', 26)}<span class="tx"><span class="nm">${esc(w.name)}</span><span class="sb">${esc(w.mode)} · ${esc(w.diff)} · ${esc(w.size)}</span></span></span>
        <span class="sp"></span>
        <button type="button" class="btn sm" data-act="backup" data-v="${esc(w.name)}">备份</button>
        <button type="button" class="btn sm pri" data-act="world-play" data-v="${esc(w.name)}">${icon('play', 13)}进入</button>
    </div>
    <div class="wd-tabs">${seg('wtab', tabs, c.S.wtab)}</div>
    <div class="wd-body" id="wdBody">${wdBody(c, w)}</div>`;
}

export function wdBody(c, w) {
    if (w.fresh && c.S.wtab !== 'edit' && c.S.wtab !== 'info') {
        return `<section class="card"><h3>${ico('sky', 'globe')}尚未生成地形</h3><p>首次进入世界后将由游戏生成地形，之后即可在此查看地图与建筑。</p>
            <div class="actions"><button type="button" class="btn pri" data-act="world-play" data-v="${esc(w.name)}">${icon('play')}进入世界</button></div></section>`;
    }
    switch (c.S.wtab) {
        case 'map': return c.S.ext.world ? mapView(c, w) : packGate(c, '地图');
        case 'find': return c.S.ext.world ? findView(c, w) : packGate(c, '查找建筑');
        case 'edit': return editView(c, w);
        case 'cmd': return cmdView(c, w);
        default: return infoView(c, w);
    }
}

// 功能包没装：入口还在，写清楚要装什么、多大
function packGate(c, what) {
    const busy = c.S.extBusy === 'world';
    return `<section class="card gate">
        <h3>${ico('violet', 'package')}安装世界工具组件</h3>
        <p>${what}功能需要「世界工具」扩展组件（约 6 MB），支持离线地图渲染与结构定位，安装后立即可用。</p>
        <div class="actions">${busy ? `<span class="bar w live" data-extp="world"><i style="--p:${c.S.extPct || 0}%"></i></span><span class="mono sb" data-extt="world">${c.S.extStage || ''} ${c.S.extPct || 0}%</span>` : `<button type="button" class="btn pri" data-act="ext-add" data-v="world">${icon('download')}安装世界工具（约 6 MB）</button>`}</div>
    </section>`;
}

// ---------- 信息 ----------
function infoView(c, w) {
    const i = c.inst;
    const hp = w.hp ?? 20;
    const food = w.food ?? 20;
    const pips = (n, cls) => Array.from({ length: 10 }, (_, k) => `<i class="${cls}${n >= (k + 1) * 2 ? '' : n >= k * 2 + 1 ? ' half' : ' empty'}"></i>`).join('');
    const rules = RULES.map(([k, t]) => `<div class="mrow"><span>${t}</span><span class="mono sb">${k}</span>${w.rules[k] ? chip('ok', '', '开') : chip('', '', '关')}</div>`).join('');
    return `<div class="grid2">
        <section class="card">
            <h3>${ico('sky', 'globe')}世界信息</h3>
            <dl class="facts">
                <dt>种子</dt><dd class="seedline"><span class="mono">${esc(w.seed)}</span><button type="button" class="iconbtn sm" data-act="seed-copy" aria-label="复制种子" title="复制种子">${icon('copy', 14)}</button></dd>
                <dt>版本</dt><dd class="mono">${esc(i.mc)}${i.loader ? ` · ${esc(i.loader)}` : ''}</dd>
                <dt>模式</dt><dd>${esc(w.mode)} · ${esc(w.diff)}${w.cheats ? ' · 允许作弊' : ''}</dd>
                <dt>世界类型</dt><dd>${w.skyblock ? '空岛（整合包预设）' : esc(w.type || '默认')}</dd>
                <dt>游玩时长</dt><dd>${w.fresh ? '未进入' : hours(w.playMin)}</dd>
                <dt>出生点</dt><dd class="mono">${xyz(w.spawn)}</dd>
            </dl>
        </section>
        <section class="card">
            <h3>${ico('violet', 'user')}玩家 · ${esc(c.account(i).name)}</h3>
            ${w.fresh ? '<p>尚未进入该世界。</p>' : `<dl class="facts">
                <dt>位置</dt><dd><span class="mono">${xyz(w.pos)}</span> · 主世界</dd>
                <dt>生命</dt><dd class="pips">${pips(hp, 'heart')}<span class="mono sb">${hp}/20</span></dd>
                <dt>饱食度</dt><dd class="pips">${pips(food, 'food')}<span class="mono sb">${food}/20</span></dd>
                <dt>经验等级</dt><dd class="mono">${w.lvl}</dd>
            </dl>
            <div class="inv">${w.inv.map(([n, col, k]) => `<span class="slot" title="${esc(n)}${k ? ' × ' + k : ''}"><i style="--c:${col}"></i>${k ? `<b>${k}</b>` : ''}</span>`).join('')}${Array.from({ length: Math.max(0, 9 - w.inv.length) }, () => '<span class="slot"></span>').join('')}</div>`}
        </section>
        <section class="card">
            <h3>${ico('amber', 'sliders')}游戏规则</h3>
            <div class="mini-rows">${rules}</div>
            <div class="actions"><button type="button" class="btn sm" data-act="wtab" data-v="edit">${icon('wrench', 13)}编辑规则</button></div>
        </section>
        <section class="card">
            <h3>${ico('bad', 'alert')}死亡记录</h3>
            ${w.deaths.length ? `<div class="mini-rows">${w.deaths.map((d, k) => `<div class="mrow"><span class="mono">${xyz(d)}</span><button type="button" class="btn sm" data-act="map-goto" data-x="${d[0]}" data-z="${d[1]}" data-k="death${k}">${icon('eye', 13)}地图定位</button></div>`).join('')}</div>` : '<p>暂无死亡记录。</p>'}
        </section>
    </div>`;
}

// ---------- 地图 ----------
function mapView(c, w) {
    const m = c.S.map;
    return `<div class="mapbox">
        <div class="map-wrap" id="mapWrap"><canvas id="wmap" aria-label="世界地图：拖动平移，滚轮缩放"></canvas>
            <div class="map-tools">
                ${seg('map-layer', [['surface', '地表'], ['under', '地下 Y -30'], ['nether', '下界']], m.layer)}
                <span class="sp"></span>
                <div class="zoom"><button type="button" class="iconbtn sm" data-act="map-zoom" data-v="-1" aria-label="放大" title="放大">${icon('plus', 15)}</button><button type="button" class="iconbtn sm" data-act="map-zoom" data-v="1" aria-label="缩小" title="缩小"><svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"/></svg></button></div>
            </div>
            <div class="map-read" id="mapRead">拖动平移，滚轮缩放</div>
        </div>
        <div class="map-foot">
            <div class="legend"><span><i class="lg-spawn"></i>出生点</span><span><i class="lg-me"></i>玩家位置</span><span><i class="lg-death"></i>死亡点</span><span><i class="lg-fog"></i>未探索区域</span></div>
            <span class="sp"></span>
            <button type="button" class="btn sm" data-act="map-home">${icon('home', 13)}出生点</button>
            <button type="button" class="btn sm" data-act="map-me">${icon('user', 13)}我的位置</button>
            <span class="mono sb" id="mapScale"></span>
        </div>
        <p class="note">已探索区域直接读取存档区块，未探索区域基于世界种子预览地形。</p>
    </div>`;
}

// ---------- 查找 ----------
function findView(c, w) {
    const all = c.structs(w);
    const f = c.S.findType;
    const counts = {};
    all.forEach((s) => { counts[s.type] = (counts[s.type] || 0) + 1; });
    const types = Object.keys(STYPES).filter((t) => counts[t]);
    const list = all.filter((s) => f === 'all' || s.type === f);
    const gen = list.filter((s) => s.gen);
    const calc = w.skyblock ? [] : list.filter((s) => !s.gen);
    const row = (s) => `<div class="row find">
        <span class="stile" style="--h:${STYPES[s.type][1]}">${icon(s.type === 'village' ? 'home' : s.type === 'stronghold' || s.type === 'ancient_city' ? 'shield' : 'globe', 15)}</span>
        <span class="tx"><span class="nm">${esc(STYPES[s.type][0])}</span><span class="sb mono">X ${n0(s.x)} · Z ${n0(s.z)}${s.y != null ? ` · Y ${s.y}` : ''}</span></span>
        <span class="sb">距出生点 ${s.dist >= 1000 ? (s.dist / 1000).toFixed(1) + ' km' : n0(s.dist) + ' 格'}</span>
        <button type="button" class="btn sm" data-act="map-goto" data-x="${s.x}" data-z="${s.z}" data-k="${s.id}">${icon('eye', 13)}定位</button>
    </div>`;
    return `${w.skyblock ? `<p class="callout warn">${icon('alert', 14)}<span>空岛世界地形由整合包定制，仅列出已生成区域内的实际建筑。</span></p>` : ''}
    <div class="toolbar">
        ${seg('find-type', [['all', `全部 ${all.length}`], ...types.map((t) => [t, `${STYPES[t][0]} ${counts[t]}`])], f)}
    </div>
    <h3 class="sh">${icon('check', 14)}已探索区域（精确坐标）</h3>
    <div class="rows">${gen.length ? gen.map(row).join('') : '<div class="row empty">已探索区域内暂无此类建筑</div>'}</div>
    ${w.skyblock ? '' : `<h3 class="sh">${icon('sparkles', 14)}未探索区域（种子推算）</h3>
    <div class="rows">${calc.length ? calc.map(row).join('') : '<div class="row empty">附近未推算出此类建筑</div>'}</div>
    <p class="note">种子推算适用于原版地形生成规则，若安装了地形修改 Mod，坐标可能存在偏差。</p>`}`;
}

// ---------- 设置（局外修改） ----------
function editView(c, w) {
    const d = c.S.wdraft;
    const run = c.RUN.get(c.inst.id)?.phase === 'running';
    const sel = (k, opts) => `<select data-wd="${k}" aria-label="${k}"${run ? ' disabled' : ''}>${opts.map(([v, t]) => `<option value="${v}"${String(d[k]) === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
    const sw = (k, on, label) => `<input type="checkbox" class="switch" data-wd="${k}"${on ? ' checked' : ''}${run ? ' disabled' : ''} aria-label="${label}">`;
    const dirty = c.wdirty(w);
    return `${run ? `<p class="callout warn">${icon('alert', 14)}<span>游戏正在运行，请先退出游戏后再编辑存档。</span></p>` : ''}
    <section class="panel">
        <div class="kv"><div class="k"><b>游戏模式</b></div><div class="v">${sel('mode', [['生存', '生存'], ['创造', '创造'], ['冒险', '冒险'], ['旁观', '旁观']])}</div></div>
        <div class="kv"><div class="k"><b>难度</b></div><div class="v">${sel('diff', [['和平', '和平'], ['简单', '简单'], ['普通', '普通'], ['困难', '困难']])}</div></div>
        <div class="kv"><div class="k"><b>允许作弊</b><small>启用 /gamemode、/tp 等游戏指令</small></div><div class="v">${sw('cheats', d.cheats, '允许作弊')}</div></div>
        ${RULES.map(([k, t]) => `<div class="kv"><div class="k"><b>${t}</b><small class="mono">${k}</small></div><div class="v">${sw('r:' + k, d.rules[k], t)}</div></div>`).join('')}
        <div class="kv"><div class="k"><b>时间</b></div><div class="v">${sel('time', [['keep', '保持不变'], ['day', '白天'], ['noon', '正午'], ['night', '夜晚']])}</div></div>
        <div class="kv"><div class="k"><b>天气</b></div><div class="v">${sel('weather', [['keep', '保持不变'], ['clear', '晴朗'], ['rain', '降雨'], ['thunder', '雷暴']])}</div></div>
    </section>
    <div class="actions">
        <button type="button" class="btn pri" data-act="wd-save"${dirty && !run ? '' : ' disabled'}>${icon('check')}保存修改</button>
        ${dirty ? '<button type="button" class="btn ghost" data-act="wd-reset">放弃修改</button>' : ''}
        <span class="note">保存前将自动备份存档，支持随时恢复。</span>
    </div>`;
}

// ---------- 指令台（默认关） ----------
function cmdView(c, w) {
    if (!c.S.console) {
        return `<section class="card">
            <h3>${ico('violet', 'terminal')}局外指令台${chip('', '', '未启用')}</h3>
            <p>无需启动游戏客户端即可向世界执行指令，执行完成后自动保存并关闭后台服务。</p>
            <ul class="ag-points">
                <li>${icon('undo', 14)}<span>每次执行前自动创建快照，支持一键回滚</span></li>
                <li>${icon('sparkles', 14)}<span>支持自然语言生成指令，执行前预览确认</span></li>
                <li>${icon('alert', 14)}<span>仅加载服务端 Mod，首次使用需下载服务端核心（约 48 MB）</span></li>
            </ul>
            <div class="actions"><button type="button" class="btn pri" data-act="wc-enable">${icon('terminal')}启用指令台</button></div>
        </section>`;
    }
    const W = c.S.wc;
    const run = c.RUN.get(c.inst.id)?.phase === 'running';
    const ai = c.aiFor('cmd');
    const st = { off: chip('', '', '未启动'), boot: chip('acc', 'zap', '正在启动'), on: chip('ok', 'check', '执行中'), dl: chip('acc', 'download', `下载服务端 ${W.pct || 0}%`) }[W.state];
    return `${run ? `<p class="callout warn">${icon('alert', 14)}<span>游戏正在运行，请先退出游戏后再使用指令台。</span></p>` : ''}
    <section class="card">
        <h3>${ico('violet', 'terminal')}指令台${st}</h3>
        <div class="ai-cmd">
            <label class="filter grow" for="wcAsk">${icon('sparkles', 14)}<input id="wcAsk" type="text" placeholder="描述你想执行的操作，例如：在出生点建造 9×9 玻璃平台" autocomplete="off"${run || !ai ? ' disabled' : ''}></label>
            <button type="button" class="btn" data-act="wc-ask"${run || !ai ? ' disabled' : ''}>生成指令</button>
        </div>
        <small class="note">${ai ? `当前使用 AI 源：${esc(ai.name)}。` : '未配置 AI 源，可直接输入 Minecraft 指令。'}示例：改成白天、天气转晴、开启死亡不掉落。</small>
        <div id="wcConfirm">${W.ask ? confirmCard(W.ask) : ''}</div>
        <div class="console">
            <pre id="wcLog" tabindex="0">${W.log.length ? W.log.map((l) => l).join('\n') : '<span class="o">（暂无执行记录）</span>'}</pre>
            <div class="cin"><span class="mono">&gt;</span><input id="wcCmd" type="text" placeholder="输入指令并回车，例如 /time set day" autocomplete="off"${run ? ' disabled' : ''}></div>
        </div>
        ${W.snaps.length ? `<div class="mini-rows">${W.snaps.map((s, k) => `<div class="mrow"><span class="tx"><span class="nm">${icon('history', 13)} 执行前快照 · ${esc(s.at)}</span><span class="sb mono">${esc(s.cmds.join('  '))}</span></span>${s.undone ? '<span class="chip">已回滚</span>' : `<button type="button" class="btn sm" data-act="wc-undo" data-k="${k}">${icon('undo', 13)}回滚</button>`}</div>`).join('')}</div>` : ''}
    </section>`;
}

export function confirmCard(a) {
    return `<div class="ag-confirm lv-rev${a.state === 'wait' ? ' wait' : ''}">
        <div class="h">${lvChip('rev')}<b>AI 生成了 ${a.cmds.length} 条指令</b></div>
        <p>${esc(a.say)}执行前将自动创建快照，支持一键回滚。</p>
        <pre class="cmdbox">${a.cmds.map((l) => `<span class="p">&gt;</span> ${esc(l)}`).join('\n')}</pre>
        <div class="actions">${a.state === 'wait' ? '<button type="button" class="btn sm pri" data-act="wc-yes">执行</button><button type="button" class="btn sm ghost" data-act="wc-no">取消</button>' : `<span class="ag-res ${a.state}">${a.state === 'no' ? icon('x', 13) + '已取消' : icon('check', 13) + '已执行'}</span>`}</div>
    </div>`;
}
