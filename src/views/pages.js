// 下载、任务、设置三页，以及「新建实例」侧边面板
import { esc, ago, head } from '../ui.js';
import { icon } from '../icons.js';
import { loaderVersion } from '../data.js';
import { lvChip } from './agentView.js';
import { PRESETS, KIND, USES, PARAMS, paramsFor, ready, isImg, MCP_CLIENTS } from '../aisrc.js';
import { realDownload, realSettings } from './real.js';

const seg = (act, list, cur, extra = '') => `<div class="seg" role="group">${list.map(([v, t]) => `<button type="button" data-act="${act}" data-v="${v}" ${extra} class="${String(cur) === v ? 'on' : ''}" aria-pressed="${String(cur) === v}">${t}</button>`).join('')}</div>`;

// ---------- 下载 ----------
const TYPES = [['mod', 'Mod'], ['pack', '整合包'], ['rp', '资源包'], ['shader', '光影']];

export function downloadView(c) {
    if (c.real) return realDownload(c);
    const d = c.S.dl;
    return `<div class="page" id="page">
        <div class="page-h"><h1>下载</h1><span class="chip warn">示例结果</span></div>
        <div class="toolbar">
            <label class="filter grow" for="dlQ">${icon('search', 14)}<input id="dlQ" type="text" placeholder="搜索 Modrinth 和 CurseForge" value="${esc(d.q)}" autocomplete="off"></label>
            ${seg('dl-type', TYPES, d.type)}
        </div>
        <div class="toolbar" id="dlTargetBar">${targetBar(c)}</div>
        <div class="rows" id="dlList">${dlList(c)}</div>
    </div>`;
}

export function dlTarget(c) {
    return c.byId(c.S.dl.target) || c.inst;
}

export function targetBar(c) {
    if (c.S.dl.type === 'pack') return '<span class="note">整合包将安装为新实例，后台安装期间可继续使用其他功能。</span>';
    const t = dlTarget(c);
    if (!t) return '';
    return `<label class="note" for="dlTarget">安装至</label>
        <select id="dlTarget">${c.INSTANCES.map((i) => `<option value="${i.id}"${i.id === t.id ? ' selected' : ''}>${esc(i.name)}（${esc(i.mc)} · ${i.loader ? esc(i.loader) : '原版'}）</option>`).join('')}</select>
        <span class="note">${c.S.dl.type === 'mod' ? '仅显示适配当前实例的 Mod' : ''}</span>`;
}

function results(c) {
    const d = c.S.dl;
    const q = d.q.trim().toLowerCase();
    const t = dlTarget(c);
    return c.CATALOG[d.type].filter((it) => (!q || `${it.name} ${it.sum} ${it.by}`.toLowerCase().includes(q)) && (d.type !== 'mod' || !t?.loader || it.loaders.includes(t.loader)));
}

export function dlList(c) {
    const d = c.S.dl;
    const t = dlTarget(c);
    const list = results(c);
    if (d.type === 'mod' && t && !t.loader) return `<div class="row empty">「${esc(t.name)}」为原版实例，不支持 Mod。请切换实例或新建 Fabric / Forge 实例。</div>`;
    if (!list.length) return `<div class="row empty">未找到「${esc(d.q)}」，请尝试更换关键词。</div>`;
    // 加载时的占位行和结果行一样高、一样多，结果出来时页面不会跳
    if (d.loading) return list.map(() => '<div class="row dl skel" aria-hidden="true"><span class="sk sq"></span><span class="sk ln"></span><span class="sk bt"></span></div>').join('');
    return list.map((it) => {
        const key = d.type === 'pack' ? `pack:${it.id}` : `${t?.id}:${it.id}`;
        const has = d.installed[key] === 'done' || (d.type === 'mod' && t?.mods.some((m) => m.name === it.name));
        const busy = d.installed[key] === 'busy';
        const label = d.type === 'pack' ? '安装实例' : '安装';
        const btn = has
            ? `<button type="button" class="btn sm" disabled>${icon('check', 13)}${d.type === 'pack' ? '已安装' : '已安装'}</button>`
            : busy
                ? '<button type="button" class="btn sm" disabled>安装中…</button>'
                : `<button type="button" class="btn sm pri" data-act="dl-install" data-id="${it.id}">${icon('download', 13)}${label}</button>`;
        const extra = d.type === 'pack' ? `${esc(it.mc)} · ${esc(it.loader)}` : d.type === 'mod' ? esc(it.loaders.join(' / ')) : '';
        return `<div class="row dl">
            <span class="tile lg" style="--h:${it.h}">${esc(it.name[0])}</span>
            <span class="tx"><span class="nm">${esc(it.name)} <span class="by">${esc(it.by)}</span></span><span class="sb">${esc(it.sum)}</span></span>
            <span class="tags"><span class="chip">${it.src}</span>${extra ? `<span class="chip mono">${extra}</span>` : ''}</span>
            ${btn}
        </div>`;
    }).join('');
}

// ---------- 任务 ----------
export function tasksView(c) {
    return `<div class="page" id="page">
        <div class="page-h"><h1>任务</h1><span class="sp"></span><button type="button" class="btn" data-act="tasks-clear">清除已完成</button></div>
        <p class="note">下载、安装与同步任务均在后台运行。</p>
        <div class="rows" id="taskList">${taskRows(c)}</div>
    </div>`;
}

export function taskRows(c) {
    if (!c.TASKS.length) return '<div class="row empty">暂无任务</div>';
    return c.TASKS.map((t) => `<div class="row task" data-k="${esc(t.id)}">
        <span class="ticon ${t.state}">${icon(t.state === 'done' ? 'check' : t.state === 'fail' ? 'alert' : 'download', 15)}</span>
        <span class="tx"><span class="nm">${esc(t.title)}</span><span class="sb${t.state === 'fail' ? ' tnote' : ''}">${esc(t.stage || t.sub)}</span>${t.state === 'run' ? `<span class="bar"><i style="--p:${t.pct}%"></i></span>` : ''}${t.meta ? `<span class="sb mono tmeta">${esc(t.meta)}</span>` : ''}${t.note && t.state !== 'run' ? `<span class="sb tnote">${esc(t.note)}</span>` : ''}</span>
        <span class="sb mono">${t.state === 'run' ? t.pct + '%' : ago(t.at)}</span>
    </div>`).join('');
}

// ---------- 设置 ----------
const KEYS = [
    ['Enter', '启动当前实例'],
    ['↑ ↓', '切换实例'],
    ['Ctrl K', '打开命令面板'],
    ['/', '筛选左侧实例'],
    ['Esc', '关闭弹窗与侧边栏'],
    ['Ctrl Z', '撤销删除操作'],
    ['Ctrl 1–5', '切换 实例 / 下载 / 任务 / 插件 / 设置'],
    ['按住 Ctrl 启动', '进入安全模式（不加载第三方插件）'],
];

export function settingsView(c) {
    if (c.real) return realSettings(c);
    const S = c.S;
    const g = (key, opts) => `<select id="g-${key}" data-g="${key}">${opts.map(([v, t]) => `<option value="${v}"${c.GLOBAL[key] === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
    return `<div class="page" id="page">
        <div class="page-h"><h1>设置</h1></div>

        <section class="panel"><h2 class="ph">启动</h2>
            <div class="kv"><div class="k"><b>快速启动</b><small>打开程序时直接运行上次游玩的实例，按住 Shift 打开主界面</small></div>
                <div class="v"><button type="button" class="btn sm" data-act="preview-direct">${icon('play', 13)}预览</button><input type="checkbox" class="switch" id="setDirect" data-set="direct"${S.direct ? ' checked' : ''} aria-label="快速启动"></div></div>
            <div class="kv"><div class="k"><b>游戏启动后</b><small>主窗口状态</small></div>
                <div class="v">${seg('set', [['hide', '隐藏'], ['min', '最小化'], ['keep', '保持打开']], S.after, 'data-k="after"')}</div></div>
            <div class="kv"><div class="k"><b>Java</b><small>按游戏版本自动匹配，缺失时自动下载</small></div>
                <div class="v">${g('java', [['auto', '自动选择'], ...c.JAVAS.map((j) => [j.id, j.label])])}</div></div>
            <div class="kv"><div class="k"><b>内存</b><small>本机 16 GB，推荐分配 4 GB</small></div>
                <div class="v">${g('mem', [['auto', '自动（4 GB）'], ['2', '2 GB'], ['4', '4 GB'], ['6', '6 GB'], ['8', '8 GB']])}</div></div>
        </section>

        <section class="panel"><h2 class="ph">账户</h2>
            ${c.ACCOUNTS.map((a) => `<div class="kv"><div class="k acctk">${head(a.face, 28)}<span><b>${esc(a.name)}</b><small>${esc(a.label)}</small></span></div>
                <div class="v">${S.account === a.id ? `${c.plugOff('skin') ? '' : `<button type="button" class="btn sm" data-act="skin">${icon('user', 13)}更换皮肤</button>`}<span class="chip ok">默认账户</span>` : `<button type="button" class="btn sm" data-act="acct-switch" data-id="${a.id}">设为默认</button>`}</div></div>`).join('')}
            <div class="kv"><div class="k"><small>微软正版支持通过浏览器设备代码安全登录。</small></div>
                <div class="v"><button type="button" class="btn sm" data-act="acct-add">${icon('plus', 13)}微软账户</button><button type="button" class="btn sm" data-act="acct-add">${icon('plus', 13)}离线账户</button></div></div>
        </section>

        <section class="panel"><h2 class="ph">外观</h2>
            <div class="kv"><div class="k"><b>主题</b></div>
                <div class="v">${seg('set', [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']], S.theme, 'data-k="theme"')}</div></div>
            <div class="kv"><div class="k"><b>动效</b><small>${window.matchMedia('(prefers-reduced-motion: reduce)').matches ? '当前系统已开启减弱动态效果' : '选择「精简」将关闭过渡与动画效果'}</small></div>
                <div class="v">${seg('set', [['full', '完整'], ['reduced', '精简'], ['system', '跟随系统']], S.motion, 'data-k="motion"')}</div></div>
        </section>

        <section class="panel"><h2 class="ph">下载</h2>
            <div class="kv"><div class="k"><b>源选择模式</b><small>智能模式将根据实测速度自动切换最快节点</small></div>
                <div class="v">${seg('set', [['auto', '智能'], ['fixed', '固定']], S.src, 'data-k="src"')}</div></div>
            <div class="kv"><div class="k"><b>最大并发下载</b><small>同时下载的文件数</small></div>
                <div class="v"><input type="range" id="setThreads" min="4" max="64" step="4" value="24" aria-label="最大并发下载数"><b class="mono" id="threadsVal">24</b></div></div>
        </section>

        <section class="panel"><h2 class="ph">设备同步</h2>
            <div class="kv"><div class="k"><b>LeafHub 账号</b><small>用于跨设备同步，与游戏账户独立</small></div><div class="v"><span class="chip ok">${icon('check', 13)}PingYi 已登录</span></div></div>
            <div class="kv"><div class="k"><b>云端空间</b><small>相同 Mod 仅存储一份，每个存档保留最近 10 个快照</small></div>
                <div class="v"><span class="bar w"><i style="--p:15%"></i></span><span class="mono sb">312 MB / 2 GB</span></div></div>
        </section>

        ${aiPanel(c)}
        ${mcpPanel(c)}
        ${plugPanel(c)}
        ${mpPanel(c)}
        ${worldPanel(c)}

        <section class="panel"><h2 class="ph">快捷键</h2>
            <div class="keys">${KEYS.map(([k, t]) => `<span class="kk">${k.split(' ').map((x) => `<kbd>${x}</kbd>`).join('')}</span><span>${t}</span>`).join('')}</div>
        </section>
        <section class="panel"><h2 class="ph">关于</h2>
            <div class="kv"><div class="k"><b>LeafStarter 0.1.0</b><small>Apache-2.0 · Copyright 2026 PingYi · 非 Minecraft 官方产品，未获 Mojang 或 Microsoft 批准或关联</small></div>
                <div class="v"><button type="button" class="btn sm" data-act="about">许可与第三方组件</button></div></div>
        </section>
        <p class="note">当前为在线预览模式，展示内容为示例数据。</p>
    </div>`;
}

// ---------- 设置：AI 源、MCP、功能包、联机 ----------
function aiPanel(c) {
    const S = c.S;
    const L = S.ai.list;
    const perm = [
        ['read', '查看实例列表、读取日志、检查 Mod 与服务器状态', '自动执行'],
        ['rev', '开关或更新 Mod、调整内存与配置', '操作前自动备份并询问，支持单次会话免确认'],
        ['ext', '启动游戏、执行服务器命令、调用外部接口', '每次均需确认'],
        ['irr', '删除存档或服务器文件', '每次确认并先备份'],
    ];
    const useOf = (id) => USES.filter(([u]) => S.ai.use[u] === id).map(([, t]) => t);
    const rows = L.map((s) => {
        const p = PRESETS[s.p];
        const t = s.test;
        const st = !ready(s) ? '<span class="chip warn">未填 Key</span>' : t?.state === 'run' ? '<span class="chip acc">测试中…</span>' : t?.state === 'ok' ? `<span class="chip ok">${icon('check', 12)}${t.ms} ms</span>` : t?.state === 'fail' ? `<span class="chip bad">${esc(t.msg)}</span>` : '';
        const open = S.ai.edit === s.id;
        return `<div class="src${open ? ' open' : ''}" data-src="${s.id}">
            <button type="button" class="src-h" data-act="ais-edit" data-id="${s.id}" aria-expanded="${open}">
                <span class="ico ${p.kind === 'image' ? 'amber' : p.local ? 'sky' : 'violet'}">${icon(p.kind === 'image' ? 'image' : p.local ? 'monitor' : 'cloud', 16)}</span>
                <span class="tx"><span class="nm" data-srcname="${s.id}">${esc(s.name)}</span><span class="sb">${KIND[p.kind]} · <span class="mono">${esc(s.model || '未设置模型')}</span></span></span>
                <span class="tags">${useOf(s.id).map((u) => `<span class="chip">${u}</span>`).join('')}${st}</span>
                <span class="chev">${icon('chevron', 15)}</span>
            </button>
            ${open ? srcEditor(c, s) : ''}
        </div>`;
    }).join('');
    const uses = USES.map(([u, t, h]) => {
        const opts = L.filter((s) => (u === 'img') === isImg(s));
        const cur = S.ai.use[u] || '';
        const warn = u === 'chat' && cur && PRESETS[L.find((s) => s.id === cur)?.p]?.unknown ? '<small class="warnt">建议测试连接以确认是否支持工具调用</small>' : '';
        return `<div class="use"><span class="tx"><b>${t}</b><small>${h}</small>${warn}</span>
            <select data-use="${u}" aria-label="${t}使用的 AI 源">${u === 'img' && !opts.length ? '<option value="">无生图源（仅使用文字生成皮肤）</option>' : `<option value="">${u === 'chat' ? '停用' : '不使用'}</option>${opts.map((s) => `<option value="${s.id}"${cur === s.id ? ' selected' : ''}>${esc(s.name)}${ready(s) ? '' : '（未填 Key）'}</option>`).join('')}`}</select></div>`;
    }).join('');
    return `<section class="panel" id="aiPanel"><h2 class="ph">AI 助手</h2>
        <div class="kv"><div class="k"><b>AI 源</b><small>支持主流云端模型与本地模型服务，API Key 仅加密存储在本地</small></div>
            <div class="v"><button type="button" class="btn sm" data-act="ais-add">${icon('plus', 13)}添加 AI 源</button></div></div>
        ${L.length ? `<div class="srcs">${rows}</div>` : '<div class="kv"><div class="k"><small>暂无 AI 源。</small></div><div class="v"><button type="button" class="btn sm" data-act="ai-demo">试用示例配置</button></div></div>'}
        <div class="kv stack"><div class="k"><b>用途分配</b><small>可按场景分别指定模型，默认使用同一配置</small></div>
            <div class="uses">${uses}</div></div>
        <div class="kv"><div class="k"><b>单次会话 Token 上限</b><small>达到上限后自动暂停并提示</small></div>
            <div class="v">${seg('set', [['2w', '2 万'], ['10w', '10 万'], ['none', '不限']], S.aiCap, 'data-k="aiCap"')}</div></div>
        <div class="kv"><div class="k"><b>发送前预览内容</b><small>系统会自动脱敏本机路径、IP 与账户凭据</small></div>
            <div class="v"><input type="checkbox" class="switch" data-set="aiPreview"${S.aiPreview ? ' checked' : ''} aria-label="发送前预览内容"></div></div>
        <div class="perm">${perm.map(([k, what, how]) => `<div class="pr">${lvChip(k)}<span>${what}</span><b>${how}</b></div>`).join('')}
            <div class="pr"><span class="lv no">${icon('x', 12)}禁止访问</span><span>账户密钥明文、支付与密码修改</span><b>不可调用</b></div></div>
    </section>`;
}

const EFF = { low: '低', medium: '中', high: '高' };
function srcEditor(c, s) {
    const p = PRESETS[s.p];
    const P = paramsFor(s);
    const f = (k, label, val, ph = '', cls = 'wide') => `<label class="sf"><span>${label}</span><input type="text" class="${cls}" data-ais="${s.id}" data-f="${k}" value="${esc(val)}" placeholder="${esc(ph)}" autocomplete="off"></label>`;
    const prm = P.list.map((k) => {
        const [label, type, a, b, step, def] = PARAMS[k];
        const v = s.prm[k];
        if (type === 'range') return `<label class="sf"><span>${label} <b class="mono" data-rv="${s.id}:${k}">${v ?? def}</b></span><input type="range" min="${a}" max="${b}" step="${step}" value="${v ?? def}" data-ais="${s.id}" data-f="prm:${k}"></label>`;
        if (type === 'seg') return `<div class="sf"><span>${label}</span>${seg('ais-effort', a.map((x) => [x, EFF[x]]), v ?? b, `data-id="${s.id}"`)}</div>`;
        if (type === 'num') return f('prm:' + k, label + (b ? `（${b}）` : ''), v ?? a, '', 'wide mono');
        return f('prm:' + k, label, v ?? a, b);
    }).join('');
    const t = s.test;
    const caps = t?.state === 'ok'
        ? `<span class="caps"><span class="chip ok">${icon('check', 12)}已连接 · ${t.ms} ms</span>${t.kind === 'image' ? '' : t.tools == null ? '<span class="chip warn">工具调用未知</span>' : t.tools ? '<span class="chip ok">支持工具</span>' : '<span class="chip">不支持工具</span>'}${t.kind === 'image' ? '' : t.vision ? '<span class="chip ok">支持识图</span>' : t.vision === false ? '<span class="chip">不支持识图</span>' : ''}</span>`
        : '';
    return `<div class="src-b">
        <div class="sfs">
            ${f('name', '名称', s.name)}
            ${f('base', '接口地址', s.base, p.kind === 'image' ? 'http://127.0.0.1:8188' : 'https://…/v1', 'wide mono')}
            ${p.local ? '' : `<label class="sf"><span>API Key <span class="chip${s.key ? ' ok' : ''}" data-keyst="${s.id}">${s.key ? '已保存' : '未填写'}</span></span><input type="password" class="wide" data-ais="${s.id}" data-f="key" placeholder="${s.key ? '留空保持不变' : '粘贴 API Key'}" autocomplete="off"></label>`}
            ${f('model', '模型名称', s.model, p.kind === 'image' ? '工作流或模型名' : '填写服务商提供的模型 ID', 'wide mono')}
        </div>
        ${p.models ? `<div class="mchips">${p.models.map((m) => `<button type="button" class="chip${s.model === m ? ' acc' : ''}" data-act="ais-model" data-id="${s.id}" data-v="${m}">${m}</button>`).join('')}</div>` : ''}
        <div class="actions"><button type="button" class="btn sm" data-act="ais-test" data-id="${s.id}"${t?.state === 'run' ? ' disabled' : ''}>${icon('zap', 13)}${t?.state === 'run' ? '测试中…' : '测试连接'}</button>${caps}${t?.state === 'fail' ? `<span class="chip bad">${esc(t.msg)}</span>` : ''}<span class="sp"></span><button type="button" class="btn sm ghost danger" data-act="ais-del" data-id="${s.id}">${icon('trash', 13)}移除</button></div>
        <details class="adv"${P.warn ? ' open' : ''}><summary>${icon('sliders', 13)}高级参数 · ${P.list.length} 项</summary>
            ${P.note ? `<p class="callout${P.warn ? ' warn' : ''}">${icon(P.warn ? 'alert' : 'check', 14)}<span>${P.note}</span></p>` : ''}
            <div class="sfs">${prm}</div>
        </details>
    </div>`;
}

function mcpPanel(c) {
    const S = c.S;
    const snip = '{\n  "mcpServers": {\n    "leafstarter": { "command": "leafstarter", "args": ["--mcp"] }\n  }\n}';
    const calls = [
        ['Claude 桌面版', 'list_instances', 'read', '3 分钟前', ''],
        ['Claude 桌面版', 'set_memory「生存一服」6 GB', 'rev', '2 分钟前', ''],
        ['Cursor', 'launch「生存一服」', 'ext', '1 分钟前', '已确认'],
    ];
    return `<section class="panel"><h2 class="ph">MCP 服务</h2>
        <div class="kv"><div class="k"><b>允许外部 AI 客户端接入</b><small>支持 Claude Desktop、Cursor、Claude Code 等 MCP 客户端管理启动器</small></div>
            <div class="v"><input type="checkbox" class="switch" data-set="mcp"${S.mcp ? ' checked' : ''} aria-label="开放 MCP 服务"></div></div>
        ${S.mcp ? `
        <div class="kv"><div class="k"><b>权限级别</b><small>高影响操作始终会在 LeafStarter 窗口内请求确认</small></div>
            <div class="v"><label class="tick"><input type="checkbox" checked disabled aria-label="只读（默认开放）">${lvChip('read')}</label><label class="tick"><input type="checkbox" data-set="mcpRev"${S.mcpRev ? ' checked' : ''} aria-label="可撤回">${lvChip('rev')}</label><span class="tick">${lvChip('ext')}<small>需确认</small></span></div></div>
        <div class="kv stack"><div class="k"><b>快速接入</b><small>自动检测已安装的客户端并写入配置，写入前可预览变更</small></div>
            <div class="clients">${MCP_CLIENTS.map(([id, name, path, found]) => `<div class="client"><span class="ico ${found ? 'violet' : ''}">${icon('plug', 15)}</span><span class="tx"><span class="nm">${name}</span><span class="sb mono">${found ? esc(path) : '未检测到安装'}</span></span>${!found ? '<button type="button" class="btn sm" disabled>写入配置</button>' : S.mcpw[id] ? `<span class="chip ok">${icon('check', 12)}已接入</span><button type="button" class="btn sm ghost" data-act="mcp-unwrite" data-v="${id}">移除</button>` : `<button type="button" class="btn sm" data-act="mcp-write" data-v="${id}">写入配置</button>`}</div>`).join('')}</div></div>
        <div class="kv stack"><div class="k"><b>手动配置</b><small>将以下 JSON 添加至支持 MCP 的客户端配置中</small></div>
            <div class="snipbox"><pre class="snip mono" id="mcpSnip">${esc(snip)}</pre><button type="button" class="btn sm" data-act="mcp-copy">${icon('copy', 13)}复制</button></div></div>
        <div class="kv stack"><div class="k"><b>调用记录</b></div>
            <div class="calls">${calls.map(([who, what, lv, at, note]) => `<div class="call">${icon('plug', 14)}<span class="who">${who}</span><span class="mono what">${esc(what)}</span>${lvChip(lv)}<span class="sb">${at}${note ? ` · ${note}` : ''}</span></div>`).join('')}</div></div>` : ''}
    </section>`;
}

function mpPanel(c) {
    const S = c.S;
    const vault = S.ai.list.filter((s) => s.key).length + (S.sakura === true ? 1 : 0) + c.INSTANCES.filter((i) => i.srv).length;
    return `<section class="panel"><h2 class="ph">联机</h2>
        <div class="kv"><div class="k"><b>P2P 中继节点</b><small>直连失败时自动经中继转发</small></div>
            <div class="v">${seg('set', [['public', '公共节点'], ['own', '自定义节点']], S.relay, 'data-k="relay"')}</div></div>
        <div class="kv"><div class="k"><b>Sakura Frp 账号</b><small>为未使用 LeafStarter 的朋友创建内网穿透隧道</small></div>
            <div class="v">${S.sakura === true ? `<span class="chip ok">${icon('check', 13)}已连接</span><button type="button" class="btn sm ghost" data-act="mp-sakura-off">断开</button>` : S.sakura === 'busy' ? '<button type="button" class="btn sm" disabled>连接中…</button>' : '<button type="button" class="btn sm" data-act="mp-sakura">连接</button>'}</div></div>
        <div class="kv"><div class="k"><b>安全凭据库</b><small>SSH 密钥、API Key 等敏感凭据均加密保存在本地</small></div>
            <div class="v"><span class="chip">${icon('key', 13)}${vault} 项</span></div></div>
    </section>`;
}

// 功能包和插件都搬到了「插件」页；这里只留简洁界面和一个入口
function plugPanel(c) {
    const S = c.S;
    return `<section class="panel" id="extPanel"><h2 class="ph">插件与外观</h2>
        <div class="kv"><div class="k"><b>插件与扩展组件</b><small>管理官方扩展组件、第三方插件及专属定制包</small></div>
            <div class="v"><span class="chip">${c.plugCount()} 个第三方插件运行中</span><button type="button" class="btn sm" data-page="plugins">${icon('plug', 13)}前往插件页</button></div></div>
        <div class="kv"><div class="k"><b>简洁模式</b><small>隐藏不常用的侧栏与标签页入口</small></div>
            <div class="v"><input type="checkbox" class="switch" data-set="simple"${S.simple ? ' checked' : ''} aria-label="简洁模式"></div></div>
    </section>`;
}

function worldPanel(c) {
    return `<section class="panel"><h2 class="ph">存档工具</h2>
        <div class="kv"><div class="k"><b>局外指令台</b><small>无需启动游戏即可向存档执行指令，执行前自动创建快照</small></div>
            <div class="v"><input type="checkbox" class="switch" data-set="console"${c.S.console ? ' checked' : ''} aria-label="局外指令台"></div></div>
        <div class="kv"><div class="k"><b>修改前自动备份</b><small>对存档进行局外编辑或指令操作前均会自动创建快照</small></div>
            <div class="v"><span class="chip ok">${icon('check', 12)}始终开启</span></div></div>
    </section>`;
}

// ---------- 新建实例（侧边面板，主按钮和启动按钮在同一个位置） ----------
export function drawerView(c) {
    const d = c.S.drawer;
    if (!d) return '';
    const lv = loaderVersion(d.loader, d.mc);
    const bad = d.loader && lv === null;
    const waiting = d.loader && lv === undefined;
    const lvErr = c.real && d.loader && c.loaderInfo(d.loader, d.mc)?.state === 'error' ? c.loaderInfo(d.loader, d.mc).msg : '';
    const loaderNote = !d.loader ? '不安装加载器（原版）' : waiting ? `正在获取 ${d.loader} 适配版本…` : lvErr ? `获取 ${d.loader} 版本失败：${lvErr}` : bad ? `${d.loader} 暂不支持 ${d.mc}，请更换版本或加载器` : `推荐版本：${d.loader} ${lv}`;
    const dirs = c.real ? c.DIRS.filter((x) => x.access === 'direct') : c.DIRS;
    const blocked = bad || waiting || !d.name.trim() || (c.real && (!dirs.length || !c.VERSIONS.length));
    return `<section class="drawer" role="dialog" aria-label="新建实例">
        <header class="dr-head"><h2>新建实例</h2><span class="sp"></span>${c.real ? `<button type="button" class="btn sm ghost" data-act="share-import" title="用好友发来的分享码导入实例">${icon('link', 13)}导入分享码</button>` : ''}<button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body">
            <label class="field" for="drName"><span>实例名称</span><input id="drName" type="text" value="${esc(d.name)}" autocomplete="off"></label>
            <div class="field"><span>游戏版本</span>
                <label class="filter" for="drVq">${icon('search', 14)}<input id="drVq" type="text" placeholder="筛选版本，例如 1.20" value="${esc(d.vq)}" autocomplete="off"></label>
                <div class="vlist" id="drVlist" role="listbox" aria-label="游戏版本">${vlist(c)}</div>
                <small class="note">${c.real ? (c.VERSIONS.length ? '此处列出正式版本，快照与远古版本可在「下载」页安装' : '正在加载版本列表…') : '预览版本列表'}</small>
            </div>
            <div class="field"><span>Mod 加载器</span>
                ${seg('dr-loader', [['', '原版'], ['Fabric', 'Fabric'], ['Forge', 'Forge'], ['NeoForge', 'NeoForge'], ['Quilt', 'Quilt']], d.loader || '')}
                <small class="note${bad ? ' bad' : ''}">${esc(loaderNote)}</small>
            </div>
            <label class="check" for="drPerf"><input type="checkbox" id="drPerf"${d.perf && d.loader ? ' checked' : ''}${d.loader ? '' : ' disabled'}>
                <span><b>流畅优先</b><small>${d.loader ? '自动安装 Sodium、Lithium 等性能优化 Mod，随时可移除' : '原版不支持安装优化 Mod'}</small></span></label>
            ${c.real ? '' : `<label class="check" for="drSync"><input type="checkbox" id="drSync"${d.sync ? ' checked' : ''}>
                <span><b>设备同步</b><small>安装完成后同步至关联设备</small></span></label>`}
            <label class="field" for="drDir"><span>安装目录</span>
                ${dirs.length ? `<select id="drDir">${dirs.map((x) => `<option value="${x.id}"${d.dir === x.id ? ' selected' : ''}>${esc(x.name)} · ${esc(x.path)}</option>`).join('')}</select>` : `<span class="note">暂无游戏目录。<button type="button" class="btn sm" data-act="real-add-dir">添加 .minecraft 目录</button></span>`}</label>
        </div>
        <footer class="dr-foot">
            <span class="hint">支持后台安装</span>
            <button type="button" class="go" id="drCreate" data-act="dr-create"${blocked ? ' disabled' : ''}>${icon('download', 22)}<span class="txt"><span class="lbl">创建并安装</span><span class="sub">${esc(d.mc)} · ${d.loader ? esc(d.loader) : '原版'}</span></span><kbd>Enter</kbd></button>
        </footer>
    </section>`;
}

export function vlist(c) {
    const d = c.S.drawer;
    const q = d.vq.trim();
    if (c.real && !c.VERSIONS.length) return `<div class="vitem empty">${c.R.manifestError ? '无法获取版本列表，请检查网络后在「下载」页重试' : '正在加载版本列表…'}</div>`;
    const list = c.VERSIONS.filter(([v]) => !q || v.includes(q));
    if (!list.length) return `<div class="vitem empty">未找到「${esc(q)}」</div>`;
    return list.map(([v, date]) => `<button type="button" class="vitem${v === d.mc ? ' on' : ''}" data-act="dr-mc" data-v="${v}" role="option" aria-selected="${v === d.mc}"><span class="mono">${v}</span><span class="sb">${date}</span></button>`).join('');
}
