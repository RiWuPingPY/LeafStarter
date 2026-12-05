// AI 助手面板：一条时间线。读东西直接读；动手之前先问；能撤回的先建快照
import { esc } from '../ui.js';
import { icon } from '../icons.js';

export const LV = { read: ['只读', 'eye'], rev: ['可撤回', 'undo'], ext: ['影响外部', 'globe'], irr: ['不可撤回', 'alert'] };
export const lvChip = (k) => `<span class="lv ${k}">${icon(LV[k][1], 12)}${LV[k][0]}</span>`;

// 对话用的那个源：名字 · 模型
export const modelChip = (c) => {
    const s = c.aiFor('chat');
    return s ? `${s.name} · ${s.model || '未设置模型'}` : '';
};
const CAP = { '2w': '2 万', '10w': '10 万', none: '不限' };

export function agentPanel(c, A) {
    const ready = c.aiReady();
    return `<section class="drawer agent" role="dialog" aria-label="AI 助手">
        <header class="dr-head"><h2>${icon('sparkles', 18)}AI 助手</h2>${ready ? `<span class="chip acc ag-model">${esc(modelChip(c))}</span>` : ''}<span class="sp"></span>
            ${c.real && ready ? `<button type="button" class="iconbtn" data-act="ag-reset" aria-label="新建会话" title="新建会话">${icon('refresh')}</button>` : ''}
            <button type="button" class="iconbtn" data-act="ai-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="ag-body" id="agBody">${ready ? `<div class="ag-list" id="agList">${A.items.length ? A.items.map(agItem).join('') : welcome(c)}</div>` : empty(c)}</div>
        <footer class="ag-foot" id="agFoot">${agFoot(c, A)}</footer>
    </section>`;
}

function empty(c) {
    if (c.real) {
        return `<div class="ag-empty">
        <span class="ag-hero">${icon('sparkles', 26)}</span>
        <h3>尚未配置 AI 源</h3>
        <p>配置 AI 源后，可用于深度排查疑难崩溃、分析 Mod 兼容性及调整游戏配置。</p>
        <div class="actions"><button type="button" class="btn pri" data-act="ai-settings">${icon('plus')}前往配置</button></div>
        <ul class="ag-points">
            <li>${icon('cpu', 14)}<span>支持 Claude、DeepSeek、通义千问、Kimi、智谱及本机 Ollama / LM Studio</span></li>
            <li>${icon('shield', 14)}<span>API Key 仅加密保存在本地，发送日志前自动脱敏路径与 IP</span></li>
            <li>${icon('undo', 14)}<span>涉及修改的操作均会请求确认，并支持随时撤回</span></li>
        </ul>
    </div>`;
    }
    return `<div class="ag-empty">
        <span class="ag-hero">${icon('sparkles', 26)}</span>
        <h3>尚未配置 AI 源</h3>
        <p>配置 AI 源后，可用于排查疑难崩溃、搭配整合包及优化游戏性能。</p>
        <div class="actions"><button type="button" class="btn pri" data-act="ai-demo">${icon('sparkles')}试用示例配置</button><button type="button" class="btn" data-act="ai-settings">前往配置</button></div>
        <ul class="ag-points">
            <li>${icon('cpu', 14)}<span>支持主流云端大模型与本机 Ollama / LM Studio，可按用途分别指定</span></li>
            <li>${icon('shield', 14)}<span>发送前自动脱敏本机路径、IP 与敏感凭据，支持发送前预览</span></li>
            <li>${icon('undo', 14)}<span>涉及修改的操作均会请求确认并自动创建快照</span></li>
        </ul>
    </div>`;
}

function welcome(c) {
    if (c.real) {
        const n = c.inst ? `「${esc(c.inst.name)}」` : '当前实例';
        return `<div class="ag-welcome">
        <p>可协助读取崩溃日志、检查 Mod 依赖、调整内存与 Java 设置，或从 Modrinth 安装 Mod。所有修改操作执行前均会请求确认。</p>
        <div class="ag-sugs">
            <button type="button" data-act="ag-sug" data-v="crash">分析 ${n} 的崩溃原因</button>
            <button type="button" data-act="ag-sug" data-v="mods">检查 ${n} 是否缺少前置 Mod</button>
            <button type="button" data-act="ag-sug" data-v="perf">评估 ${n} 的内存与 Java 配置</button>
        </div>
    </div>`;
    }
    return `<div class="ag-welcome">
        <p>可协助分析日志、排查 Mod 冲突及优化实例性能。所有修改操作执行前均会请求确认。</p>
        <div class="ag-sugs">
            <button type="button" data-act="ag-sug" data-v="crash">分析「空岛生存」崩溃原因</button>
            <button type="button" data-act="ag-sug" data-v="pack">搭配一套科技向整合包</button>
            <button type="button" data-act="ag-sug" data-v="perf">优化「生存一服」运行帧率</button>
        </div>
    </div>`;
}

export function agFoot(c, A) {
    const ready = c.aiReady();
    return `<div class="ag-input">
            <textarea id="agInput" rows="2" placeholder="${ready ? '描述你的问题，例如：进服卡顿如何排查' : '请先在设置中配置 AI 源'}"${ready ? '' : ' disabled'}></textarea>
            <button type="button" class="send" id="agSend" data-act="ag-send" aria-label="发送"${ready && !A.busy ? '' : ' disabled'}>${icon('send', 16)}</button>
        </div>
        <p class="ag-meta" id="agMeta">${agMeta(c, A)}</p>`;
}

const capText = (n) => (!n ? '不限' : n >= 10000 ? `${n / 10000} 万` : String(n));
export const agMeta = (c, A) => c.real
    ? `${icon('shield', 12)}<span>已开启隐私脱敏 · 已用 ${(A.tokens / 1000).toFixed(1)}k / 上限 ${capText(c.R.ai?.cap)}</span>`
    : agMetaProto(c, A);
const agMetaProto = (c, A) => `${icon('shield', 12)}<span>已开启隐私脱敏${c.S.aiPreview ? ' · 可预览' : ''} · 已用 ${(A.tokens / 1000).toFixed(1)}k / 上限 ${CAP[c.S.aiCap] || '10 万'}</span>`;

const mark = (s) => esc(s).replace(/«([^»]*)»/g, '<mark>$1</mark>');

export function agItem(it) {
    switch (it.kind) {
        case 'user':
            return `<div class="ag-msg me" id="${it.id}">${esc(it.text)}</div>`;
        case 'say':
            return `<div class="ag-msg ai" id="${it.id}">${it.html}</div>`;
        case 'think':
            return `<div class="ag-think" id="${it.id}"><i></i><i></i><i></i><span>思考中</span></div>`;
        case 'note':
            return `<p class="ag-note${it.err ? ' err' : ''}" id="${it.id}">${esc(it.text)}</p>`;
        case 'tool':
            return `<div class="ag-tool ${it.state}" id="${it.id}">
                <span class="sic">${it.state === 'done' ? icon('check', 12) : it.state === 'fail' ? icon('x', 12) : ''}</span>
                <span class="tx"><span class="nm">${esc(it.title)}</span><span class="sb">${esc(it.detail)}</span></span>${lvChip(it.level)}
                ${it.preview && it.state === 'done' ? `<details class="ag-prev"><summary>${icon('eye', 12)}查看已发送内容（已脱敏）</summary><pre>${mark(it.preview)}</pre></details>` : ''}
                ${it.undo ? `<div class="ag-undo">${it.undone ? `<span class="ag-res no">${icon('undo', 13)}已撤回</span>` : `<button type="button" class="btn sm ghost" data-act="ag-undo" data-id="${it.id}">${icon('undo', 13)}撤回此步骤</button>`}</div>` : ''}
            </div>`;
        case 'confirm': {
            const res = { yes: '已允许', all: '本次会话已全部允许', no: '已拒绝' }[it.state];
            return `<div class="ag-confirm lv-${it.level}${it.state === 'wait' ? ' wait' : ''}" id="${it.id}">
                <div class="h">${lvChip(it.level)}<b>${esc(it.title)}</b>${it.from ? `<span class="chip">${esc(it.from)}</span>` : ''}</div>
                <p>${esc(it.detail)}</p>
                ${it.cmd ? `<pre class="cmdbox">${it.cmd.map((l) => `<span class="p">$</span> ${esc(l)}`).join('\n')}</pre>` : ''}
                <div class="actions">${it.state === 'wait'
                    ? `<button type="button" class="btn sm pri" data-act="ag-yes" data-id="${it.id}">${it.level === 'ext' ? '执行' : '允许'}</button>${it.level === 'rev' ? `<button type="button" class="btn sm" data-act="ag-all" data-id="${it.id}">本次会话均允许</button>` : ''}<button type="button" class="btn sm ghost" data-act="ag-no" data-id="${it.id}">拒绝</button>`
                    : `<span class="ag-res ${it.state}">${it.state === 'no' ? icon('x', 13) : icon('check', 13)}${res}</span>`}</div>
            </div>`;
        }
    }
    return '';
}
