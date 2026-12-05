// 出错就修好：规则认出来的直接给修复按钮；认不出来的给「让 AI 查」和「二分查冲突」（不用 AI）
import { esc } from '../ui.js';
import { icon } from '../icons.js';

export function crashBanner(c) {
    const i = c.inst;
    if (i.bisect) return bisectCard(i);
    if (c.RUN.get(i.id)?.phase !== 'crashed') return '';
    if (i.diag) {
        return `<div class="banner" role="alert">${icon('alert', 20)}<div class="tx"><b>${esc(i.diag.title)}<span class="rule-tag">自动诊断</span></b><p>${esc(i.diag.detail)}</p></div>
            <div class="actions"><button type="button" class="btn pri" id="crashFix" data-act="crash-fix">${icon('wrench')}${esc(i.diag.fix)}</button><button type="button" class="btn ghost" data-act="crash-dismiss">忽略</button></div></div>`;
    }
    if (i.crashDemo === 'conflict' && c.plugOn('crashrules')) {
        return `<div class="banner" role="alert">${icon('alert', 20)}<div class="tx"><b>游戏崩溃：Glimmer Render 0.4.2 与 Sodium 冲突<span class="rule-tag">社区规则匹配</span></b><p>已知兼容性问题：Glimmer Render 0.4.2 在 Sodium 环境下会引发渲染异常，升级至 0.4.3 即可修复。</p></div>
            <div class="actions"><button type="button" class="btn pri" id="crashFix" data-act="plug-fix">${icon('wrench')}更新 Glimmer Render 至 0.4.3</button><button type="button" class="btn ghost" data-act="crash-dismiss">忽略</button></div></div>`;
    }
    if (i.crashDemo === 'conflict') {
        return `<div class="banner" role="alert">${icon('alert', 20)}<div class="tx"><b>游戏异常退出，未匹配到已知原因</b><p>渲染阶段发生异常，堆栈涉及 Glimmer Render 与 Sodium。</p></div>
            <div class="actions">
                <button type="button" class="btn pri" id="crashFix" data-act="ai-crash">${icon('sparkles')}AI 诊断${c.aiReady() ? '' : '（需配置 AI 源）'}</button>
                <button type="button" class="btn" data-act="bisect-start">${icon('split')}二分排查冲突</button>
                <button type="button" class="btn ghost" data-act="crash-dismiss">忽略</button>
            </div></div>`;
    }
    return '';
}

// 方块墙：每个 Mod 一格，二分时一轮一轮暗下去，最后只剩捣乱的那个
export function tileState(b, m) {
    const u = m.unit || m.id;
    if (b.found === u) return 'culprit';
    if (b.testing?.includes(u)) return 'off';
    if (b.suspects.includes(u)) return 'sus';
    return 'clear';
}

export function bisectHead(b) {
    if (b.found && b.phase === 'done') return '<span class="chip ok">已定位</span>';
    return `<span class="chip acc"><i class="dot busy"></i>第 ${Math.max(1, b.log.length)} 轮 · 剩余 ${b.suspects.length} 组待排查</span>`;
}

export function bisectLog(b) {
    return b.log.map((e, k) => {
        if (e.verify) {
            return `<li class="${e.state}"><b>最终验证</b>仅禁用 ${esc(e.name)} 并启动${e.state === 'run' ? '…' : ' → 正常启动，已确认冲突'}</li>`;
        }
        const res = e.state === 'run' ? '正在测试启动…' : e.state === 'ok' ? '正常 → 冲突位于已禁用组' : '仍崩溃 → 冲突位于启用组';
        return `<li class="${e.state}"><b>第 ${k + 1} 轮</b>禁用 ${e.n} 个 Mod → ${res}</li>`;
    }).join('');
}

export function bisectFoot(b, i) {
    if (b.phase !== 'done') return '<button type="button" class="btn ghost" data-act="bisect-cancel">停止并还原</button>';
    const m = i.mods.find((x) => (x.unit || x.id) === b.found);
    return `<button type="button" class="btn pri" data-act="bisect-apply">${icon('check')}仅禁用 ${esc(m?.name || '冲突项')}</button>
        <button type="button" class="btn" data-act="ai-crash">${icon('sparkles')}AI 排查替代方案</button>
        <button type="button" class="btn ghost" data-act="bisect-cancel">全部还原</button>`;
}

export function bisectFound(b, i) {
    if (b.phase !== 'done') return '';
    const m = i.mods.find((x) => (x.unit || x.id) === b.found);
    return `${icon('check', 15)}<span>已定位冲突 Mod：<b>${esc(m?.name || '')}</b>（共 ${b.log.length - 1} 轮排查，范围 ${b.mods.length} 个 Mod）。</span>`;
}

function bisectCard(i) {
    const b = i.bisect;
    const tiles = b.mods.map((m) => `<span class="bt ${tileState(b, m)}" data-m="${m.id}" style="--h:${m.h}" title="${esc(m.name)}">${esc(m.name[0])}</span>`).join('');
    return `<section class="card bisect" id="bisectCard">
        <h3><span class="ico violet">${icon('split', 16)}</span>二分排查冲突 Mod<span id="bHead">${bisectHead(b)}</span></h3>
        <p class="note">自动备份当前 Mod 开关状态，逐轮折半测试并保留必要前置，结束后可一键还原。</p>
        <div class="btiles" id="bTiles">${tiles}</div>
        <div class="blegend"><span><i class="bt sus"></i>待排查</span><span><i class="bt off"></i>本轮禁用</span><span><i class="bt clear"></i>已排除</span><span><i class="bt culprit"></i>冲突源</span></div>
        <ol class="brounds" id="bLog">${bisectLog(b)}</ol>
        <p class="bfound" id="bFound"${b.phase === 'done' ? '' : ' hidden'}>${bisectFound(b, i)}</p>
        <div class="actions" id="bFoot">${bisectFoot(b, i)}</div>
    </section>`;
}
