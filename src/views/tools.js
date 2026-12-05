// 工具类的界面：显卡与渲染器、中文情况、Mod 外链、补全中文、设置模板、局外新建世界。只出 HTML
import { esc } from '../ui.js';
import { icon } from '../icons.js';
import { renderers, modLinks, PC } from '../data.js';

const chip = (cls, ic, text) => `<span class="chip ${cls}">${ic ? icon(ic, 13) : ''}${esc(text)}</span>`;
const ico = (tone, name) => `<span class="ico ${tone}">${icon(name, 16)}</span>`;
const seg = (act, list, cur, extra = '') => `<div class="seg" role="group">${list.map(([v, t]) => `<button type="button" data-act="${act}" data-v="${v}" ${extra} class="${String(cur) === v ? 'on' : ''}" aria-pressed="${String(cur) === v}">${t}</button>`).join('')}</div>`;
const num = (n) => n.toLocaleString('zh-CN');

// ---------- 显卡与渲染器（概览里的卡片） ----------
export function gpuCard(i, c) {
    const gpu = i.cfg.gpu || c.GLOBAL.gpu;
    const seen = i.gpuSeen;
    const wrong = seen === 'i' && gpu !== 'high';
    const head = wrong ? chip('warn', 'alert', '上次使用核显') : gpu === 'high' ? chip('ok', 'check', '独立显卡') : '';
    const seenText = (!seen ? '尚未运行' : seen === 'i' ? `${PC.gpus.i}（核显）` : `${PC.gpus.d}（独显）`) + (seen !== 'd' && gpu === 'high' ? ' · 下次启动将切换至独显' : '');
    const list = renderers(i.loader);
    const have = (n) => i.mods.find((m) => m.name === n);
    const rows = list.map((r) => {
        const m = have(r.name);
        const clash = r.conflicts?.filter((n) => have(n)?.on);
        const act = m
            ? m.on ? `<span class="chip ok">${icon('check', 12)}已安装</span>` : '<span class="chip">已禁用</span>'
            : clash?.length
                ? `<button type="button" class="btn sm" data-act="rd-clash" data-v="${esc(r.name)}">${icon('alert', 13)}存在冲突</button>`
                : `<button type="button" class="btn sm" data-act="rd-add" data-v="${esc(r.name)}">${icon('plus', 13)}安装</button>`;
        return `<div class="mrow"><span class="tx"><span class="nm">${esc(r.name)}${r.exp ? ' <span class="chip warn xs">实验</span>' : ''}</span><span class="sb wrap">${esc(r.why)}</span></span>${act}</div>`;
    }).join('');
    return `<section class="card">
        <h3>${ico('sky', 'cpu')}显卡与渲染器${head}</h3>
        <dl class="facts">
            <dt>本机显卡</dt><dd>${esc(PC.gpus.d)} + ${esc(PC.gpus.i)}</dd>
            <dt>上次使用</dt><dd${wrong ? ' class="warnt"' : ''}>${esc(seenText)}</dd>
        </dl>
        ${wrong ? `<p>检测到上次游戏运行在核显上，建议切换至独立显卡以提升帧率，随时可恢复默认。</p>
            <div class="actions"><button type="button" class="btn pri" data-act="gpu-fix">${icon('zap')}切换至独显</button><button type="button" class="btn ghost" data-act="tab" data-tab="config">性能调度</button></div>` : ''}
        ${list.length ? `<div class="mini-rows rd">${rows}</div>` : '<p>原版不支持渲染器 Mod，可在「设置」中调整显卡与性能调度。</p>'}
    </section>`;
}

// ---------- 中文情况 ----------
export const zhState = (m, i) => (['ai', 'mt', 'off'].includes(m.zh) && !i.zhPack?.on ? 'none' : m.zh);
const ZHN = { own: '自带中文', cfpa: '社区汉化', ai: 'AI 汉化', mt: '机翻汉化', off: '离线汉化', none: '未汉化' };

export function zhCount(i) {
    const n = { own: 0, cfpa: 0, fill: 0, none: 0, lines: 0 };
    for (const m of i.mods) {
        const z = zhState(m, i);
        if (z === 'own') n.own += 1;
        else if (z === 'cfpa') n.cfpa += 1;
        else if (z === 'none') {
            n.none += 1;
            n.lines += m.lines || 0;
        } else if (z !== 'na') n.fill += 1;
    }
    return n;
}

export function zhCard(i) {
    if (!i.loader) {
        return `<section class="card"><h3>${ico('ok', 'globe')}模组汉化${chip('ok', 'check', '原版自带')}</h3><p>原版已内置简体中文。安装 Mod 后可在此一键检测并补全缺失汉化。</p></section>`;
    }
    const n = zhCount(i);
    const seg2 = (k, v) => (v ? `<i class="zb-${k}" style="flex:${v}" title="${v}"></i>` : '');
    const pack = i.zhPack;
    return `<section class="card">
        <h3>${ico('ok', 'globe')}模组汉化${n.none ? chip('warn', '', `${n.none} 个待汉化`) : chip('ok', 'check', '已全部汉化')}</h3>
        <div class="zbar" aria-hidden="true">${seg2('own', n.own)}${seg2('cfpa', n.cfpa)}${seg2('fill', n.fill)}${seg2('none', n.none)}</div>
        <div class="zleg"><span><i class="zb-own"></i>自带 ${n.own}</span><span><i class="zb-cfpa"></i>社区汉化 ${n.cfpa}</span>${n.fill ? `<span><i class="zb-fill"></i>已补全 ${n.fill}</span>` : ''}<span><i class="zb-none"></i>未汉化 ${n.none}</span></div>
        ${pack ? `<div class="kvline"><span>${icon('package', 14)}汉化资源包 · ${pack.n} 条词条</span><input type="checkbox" class="switch" id="zhPackSw" ${pack.on ? 'checked' : ''} aria-label="启用汉化资源包"></div>` : ''}
        ${n.none ? `<p>${n.none} 个 Mod 共缺 ${num(n.lines)} 条中文词条。优先应用社区汉化包，剩余词条自动补全为独立资源包。</p>
            <div class="actions"><button type="button" class="btn pri" data-act="zh-open">${icon('sparkles')}一键汉化</button></div>` : ''}
    </section>`;
}

// Mod 行里的中文标记：只标需要注意的，自带和社区汉化写在副标题里
export function zhTag(m, i) {
    const z = zhState(m, i);
    if (z === 'none') return '<span class="chip warn">未汉化</span>';
    if (['ai', 'mt', 'off'].includes(z)) return `<span class="chip acc">${ZHN[z]}</span>`;
    return '';
}
export const zhSub = (m, i) => (['own', 'cfpa'].includes(zhState(m, i)) ? ` · ${ZHN[zhState(m, i)]}` : '');

// ---------- Mod 外链（小弹层） ----------
export function linksPop(m) {
    return `<div class="pop-h">${esc(m.name)} 相关链接</div>`
        + modLinks(m).map(([ic, t, url]) => `<button type="button" class="pop-item" data-act="link-open" data-v="${esc(url)}">${icon(ic, 16)}<span class="tx"><span class="nm">${t}</span><span class="sb mono">${esc(url)}</span></span>${icon('link', 13)}</button>`).join('')
        + '<p class="pop-note">可快速访问项目主页、源代码、Wiki 或在 MC百科 中搜索。</p>';
}

// ---------- 补全中文（右侧面板） ----------
const ENG = {
    ai: ['sparkles', 'AI 翻译', '结合游戏术语表与上下文，译文最自然'],
    mt: ['globe', '机器翻译', '接入主流翻译 API，速度快且成本低'],
    off: ['cpu', '离线翻译', '纯本机运行，无需联网（需下载离线模型）'],
};
const GLOSS = [['Iron Ingot', '铁锭'], ['Redstone Dust', '红石粉'], ['Crafting Table', '工作台'], ['Nether Star', '下界之星'], ['Ender Pearl', '末影珍珠']];

export function i18nDrawer(c) {
    const d = c.S.drawer;
    const i = c.byId(d.id);
    const none = i.mods.filter((m) => zhState(m, i) === 'none');
    const pick = none.filter((m) => d.pick.includes(m.id));
    const lines = pick.reduce((a, m) => a + (m.lines || 0), 0);
    const n = zhCount(i);
    let body;
    if (d.phase === 'plan') {
        const trSrc = c.aiFor('tr');
        const engNote = {
            ai: trSrc ? `使用 AI 源：<b>${esc(trSrc.name)}</b> · <span class="mono">${esc(trSrc.model || '未设置模型')}</span>` : '尚未配置 AI 源。<button type="button" class="link" data-act="ai-settings">前往设置</button>',
            mt: '使用设置中配置的翻译 API',
            off: c.S.ext.tr ? '本机离线翻译模型已就绪' : '需下载离线翻译模型（约 180 MB），下载后可纯本机运行',
        }[d.engine];
        const est = {
            ai: `预计消耗约 ${num(Math.round(lines * 46 / 100) * 100)} token`,
            mt: `预计约 ${num(lines * 38)} 字符`,
            off: `本机处理，预计约 ${Math.max(1, Math.round(lines / 400))} 分钟`,
        }[d.engine];
        body = `<div class="field"><span>汉化优先级</span>
                <ol class="tiers">
                    <li class="done"><b>Mod 自带中文</b><small>${n.own} 个，保持原样</small></li>
                    <li class="done"><b>社区人工汉化</b><small>${n.cfpa} 个，优先应用 CFPA 汉化包</small></li>
                    <li class="run"><b>自动补全剩余词条</b><small>${none.length} 个 Mod · ${num(none.reduce((a, m) => a + (m.lines || 0), 0))} 条待翻译</small></li>
                </ol></div>
            <div class="field"><span>翻译引擎</span>
                <div class="engs">${Object.entries(ENG).map(([k, [ic, t, s]]) => `<button type="button" class="eng${d.engine === k ? ' on' : ''}" data-act="zh-eng" data-v="${k}" aria-pressed="${d.engine === k}">${icon(ic, 18)}<span class="tx"><span class="nm">${t}</span><span class="sb wrap">${s}</span></span></button>`).join('')}</div>
                <small class="note">${engNote}</small>
                ${d.engine === 'off' && !c.S.ext.tr ? `<div class="actions">${c.S.extBusy === 'tr' ? `<span class="bar w live" data-extp="tr"><i style="--p:${c.S.extPct || 0}%"></i></span><span class="mono sb" data-extt="tr">${c.S.extPct || 0}%</span>` : `<button type="button" class="btn sm" data-act="ext-add" data-v="tr">${icon('download', 13)}下载离线模型（约 180 MB）</button>`}</div>` : ''}
            </div>
            <div class="field"><span>选择 Mod</span>
                <div class="picks">${none.map((m) => `<label class="tick pk"><input type="checkbox" data-zhpick="${m.id}"${d.pick.includes(m.id) ? ' checked' : ''}><span class="tile sm" style="--h:${m.h}">${esc(m.name[0])}</span><span class="tx"><span class="nm">${esc(m.name)}</span><span class="sb">${num(m.lines || 0)} 条</span></span></label>`).join('')}</div></div>
            <div class="field"><span>内置术语表</span>
                <div class="gloss">${GLOSS.map(([a, b]) => `<span><span class="mono">${a}</span>${icon('chevron', 12)}<b>${b}</b></span>`).join('')}</div>
                <small class="note">自动匹配原版与社区标准译名，确保游戏专有名词翻译一致。</small></div>
            <div class="est">${icon('clock', 15)}<span><b>${num(lines)} 条</b> · ${est}</span></div>`;
    } else {
        const rows = d.run.map((r) => `<div class="zrow ${r.state}"><span class="tile sm" style="--h:${r.h}">${esc(r.name[0])}</span>
            <span class="tx"><span class="nm">${esc(r.name)}</span><span class="sb wrap">${r.state === 'wait' ? `${num(r.lines)} 条 · 等待中` : r.state === 'run' ? `翻译中 ${num(r.done)} / ${num(r.lines)}` : `完成 ${num(r.lines - r.bad)} 条${r.bad ? `，<b class="warnt">${r.bad} 条因格式占位符异常保留原文</b>` : ''}`}</span>
            ${r.state === 'run' ? `<span class="bar live"><i style="--p:${Math.round((r.done / r.lines) * 100)}%"></i></span>` : ''}</span>
            <span class="sic">${r.state === 'done' ? icon('check', 12) : ''}</span></div>`).join('');
        body = `<div class="zrows">${rows}</div>
            ${d.phase === 'done' ? `<section class="card flat in">
                <h3>${ico('ok', 'package')}已生成资源包「LeafStarter 汉化补全」</h3>
                <p>资源包已自动置顶启用，未修改原 Mod 文件，随时可在资源包列表中关闭。</p>
                <div class="samples">${SAMPLES.map(([k, en, zh, bad]) => `<div class="smp${bad ? ' bad' : ''}"><span class="mono sb">${esc(k)}</span><span class="mono">${esc(en)}</span><span>${bad ? `${icon('x', 12)}${esc(zh)} <small>格式符缺失，已保留原文</small>` : esc(zh)}</span></div>`).join('')}</div>
                <ul class="ag-points">
                    <li>${icon('shield', 14)}<span>译文仅保存在本机资源包中，支持随时关闭或移除</span></li>
                    <li>${icon('refresh', 14)}<span>内置增量缓存：Mod 更新后仅翻译新增或变动词条</span></li>
                </ul>
            </section>` : ''}`;
    }
    const busy = d.phase === 'run';
    const can = d.phase === 'done' || (pick.length && !(d.engine === 'ai' && !c.aiFor('tr')) && !(d.engine === 'off' && !c.S.ext.tr));
    const lbl = d.phase === 'done' ? '完成' : busy ? '翻译中…' : '开始汉化';
    const sub = d.phase === 'done' ? '返回 Mod 列表' : busy ? '支持后台运行，可关闭面板' : `${pick.length} 个 Mod · ${num(lines)} 条 · ${ENG[d.engine][1]}`;
    return `<section class="drawer" role="dialog" aria-label="模组汉化">
        <header class="dr-head"><h2>模组汉化 · ${esc(i.name)}</h2><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body" id="zhBody">${body}</div>
        <footer class="dr-foot">
            <span class="hint">${d.phase === 'plan' ? '自动校验游戏格式占位符' : d.phase === 'run' ? '正在后台翻译' : '资源包已就绪，下次启动生效'}</span>
            <button type="button" class="go${busy ? ' busy' : ''}" id="drCreate" data-act="dr-create"${can && !busy ? '' : ' disabled'}>${busy ? '<span class="fill" style="--p:' + d.pct + '%"></span>' : ''}${icon(d.phase === 'done' ? 'check' : 'sparkles', 22)}<span class="txt"><span class="lbl">${lbl}</span><span class="sub">${esc(sub)}</span></span>${busy ? '' : '<kbd>Enter</kbd>'}</button>
        </footer>
    </section>`;
}

const SAMPLES = [
    ['item.techreborn.industrial_centrifuge', 'Industrial Centrifuge', '工业离心机'],
    ['techreborn.tooltip.energy', '§aEnergy: %1$s / %2$s', '§a能量：%1$s / %2$s'],
    ['glimmer_render.option.sway', 'Foliage sway strength: %s', '植被摆动强度：%s'],
    ['glimmer_render.tip.glow', 'Glows §e%d§r blocks away', '在 %d 格外发光', true],
];

// ---------- 设置模板：键位、FOV 等，从一个实例套用到别的实例 ----------
export const TMPL_ITEMS = [
    ['keys', '键位', (i) => `${i.loader ? 63 : 42} 项${i.loader ? '（含 21 项 Mod 键位）' : ''}`],
    ['fov', '视野（FOV）', () => '90'],
    ['sens', '鼠标灵敏度', () => '112%'],
    ['view', '视距', () => '12 区块'],
    ['sound', '音量', () => '主音量 70% · 音乐 20%'],
    ['gui', '界面缩放', () => '3'],
    ['lang', '语言', () => '简体中文'],
];
const oldKeys = (mc) => { const [, b] = mc.split('.').map(Number); return b <= 12; };

export function tmplDrawer(c) {
    const d = c.S.drawer;
    const src = c.byId(d.from);
    const targets = c.INSTANCES.filter((x) => x.id !== src.id);
    const picked = targets.filter((x) => d.to.includes(x.id));
    const items = TMPL_ITEMS.filter(([k]) => d.items[k]);
    const conv = picked.filter((x) => oldKeys(x.mc) !== oldKeys(src.mc));
    return `<section class="drawer" role="dialog" aria-label="复制游戏设置">
        <header class="dr-head"><h2>复制游戏设置</h2><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body">
            <label class="field" for="tmFrom"><span>来源实例</span>
                <select id="tmFrom">${c.INSTANCES.map((x) => `<option value="${x.id}"${x.id === src.id ? ' selected' : ''}>${esc(x.name)}（${esc(x.mc)}）</option>`).join('')}</select></label>
            <div class="field"><span>同步项目</span>
                <div class="picks">${TMPL_ITEMS.map(([k, t, v]) => `<label class="tick pk"><input type="checkbox" data-tmitem="${k}"${d.items[k] ? ' checked' : ''}><span class="tx"><span class="nm">${t}</span><span class="sb">${esc(v(src))}</span></span></label>`).join('')}</div></div>
            <div class="field"><span>目标实例</span>
                <div class="picks">${targets.map((x) => `<label class="tick pk"><input type="checkbox" data-tmto="${x.id}"${d.to.includes(x.id) ? ' checked' : ''}>${'<i class="blk blk-' + x.block + '" style="--s:22px" aria-hidden="true"></i>'}<span class="tx"><span class="nm">${esc(x.name)}</span><span class="sb">${esc(x.mc)} · ${x.loader ? esc(x.loader) : '原版'}${oldKeys(x.mc) !== oldKeys(src.mc) ? ' · 自动转换键位格式' : ''}</span></span></label>`).join('')}</div></div>
            ${conv.length && d.items.keys ? `<p class="callout">${icon('refresh', 14)}<span>${esc(conv.map((x) => x.name).join('、'))} 属于跨代版本，应用时将自动转换键位格式，不兼容的 Mod 键位会自动跳过。</span></p>` : ''}
            <label class="check" for="tmDefault"><input type="checkbox" id="tmDefault"${d.asDefault ? ' checked' : ''}>
                <span><b>设为新建实例默认模板</b><small>后续创建新实例时自动应用此配置</small></span></label>
            <p class="note">应用前会自动备份目标实例的原有配置，支持一键撤销。</p>
        </div>
        <footer class="dr-foot">
            <span class="hint">已选 ${items.length} 项</span>
            <button type="button" class="go" id="drCreate" data-act="dr-create"${picked.length && items.length ? '' : ' disabled'}>${icon('keyboard', 22)}<span class="txt"><span class="lbl">应用设置</span><span class="sub">${picked.length ? `同步至 ${picked.length} 个实例` : '请选择目标实例'}</span></span><kbd>Enter</kbd></button>
        </footer>
    </section>`;
}

// ---------- 局外新建世界 ----------
export const canMakeWorld = (mc) => !oldKeys(mc);

export function worldDrawer(c) {
    const d = c.S.drawer;
    const i = c.byId(d.id);
    const ok = canMakeWorld(i.mc);
    return `<section class="drawer" role="dialog" aria-label="新建世界">
        <header class="dr-head"><h2>新建世界 · ${esc(i.name)}</h2><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body">
            ${ok ? '' : `<p class="callout warn">${icon('alert', 14)}<span>${esc(i.mc)} 暂不支持局外创建世界，请在游戏内创建（1.13 及以上版本支持）。</span></p>`}
            <label class="field" for="nwName"><span>世界名称</span><input id="nwName" type="text" value="${esc(d.name)}" autocomplete="off"></label>
            <div class="field"><span>世界种子</span>
                <div class="inrow"><input id="nwSeed" type="text" class="mono grow" value="${esc(d.seed)}" placeholder="留空自动随机" autocomplete="off"><button type="button" class="btn sm" data-act="nw-dice">${icon('refresh', 13)}随机生成</button></div></div>
            <div class="field"><span>游戏模式</span>${seg('nw-set', [['生存', '生存'], ['创造', '创造'], ['冒险', '冒险'], ['极限', '极限']], d.mode, 'data-k="mode"')}</div>
            <div class="field"><span>难度</span>${seg('nw-set', [['和平', '和平'], ['简单', '简单'], ['普通', '普通'], ['困难', '困难']], d.diff, 'data-k="diff"')}</div>
            <div class="field"><span>世界类型</span>${seg('nw-set', [['默认', '默认'], ['超平坦', '超平坦'], ['巨型生物群系', '巨型生物群系'], ['放大化', '放大化']], d.type, 'data-k="type"')}</div>
            <label class="check" for="nwCheats"><input type="checkbox" id="nwCheats"${d.cheats ? ' checked' : ''}><span><b>允许作弊</b><small>启用 /gamemode、/tp 等游戏指令</small></span></label>
            <label class="check" for="nwStruct"><input type="checkbox" id="nwStruct"${d.structs ? ' checked' : ''}><span><b>生成建筑</b><small>生成村庄、神殿、要塞等结构</small></span></label>
            <p class="note">将预生成世界配置文件，地形在首次进入游戏时自动生成。</p>
        </div>
        <footer class="dr-foot">
            <span class="hint">创建后可直接进入</span>
            <button type="button" class="go" id="drCreate" data-act="dr-create"${ok && d.name.trim() ? '' : ' disabled'}>${icon('globe', 22)}<span class="txt"><span class="lbl">创建世界</span><span class="sub">${esc(d.mode)} · ${esc(d.diff)} · ${esc(d.type)}</span></span><kbd>Enter</kbd></button>
        </footer>
    </section>`;
}
