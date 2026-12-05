// AI 源：可以配好几个，按用途分配；高级参数按模型能力显示。另外是 MCP 一键接入和功能包
import { $, toast, store, esc } from './ui.js';
import { icon } from './icons.js';

// 常见服务商做成预设：地址、模型、能力都填好
export const PRESETS = {
    claude: { name: 'Claude', kind: 'anthropic', base: 'https://api.anthropic.com', model: 'claude-opus-5-5', models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'], tools: true, vision: true, params: ['max', 'effort', 'stop', 'headers', 'extra'], note: '该模型不支持 temperature 与 top_p 参数，可通过「推理强度」调整输出风格' },
    deepseek: { name: 'DeepSeek', kind: 'openai', base: 'https://api.deepseek.com', model: 'deepseek-chat', tools: true, vision: false, params: ['temp', 'top_p', 'max', 'stop', 'extra'] },
    qwen: { name: '通义千问', kind: 'openai', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', tools: true, vision: false, params: ['temp', 'top_p', 'max', 'stop', 'seed', 'extra'] },
    kimi: { name: 'Kimi', kind: 'openai', base: 'https://api.moonshot.cn/v1', model: '', tools: true, vision: false, params: ['temp', 'top_p', 'max', 'stop', 'extra'] },
    glm: { name: '智谱', kind: 'openai', base: 'https://open.bigmodel.cn/api/paas/v4', model: '', tools: true, vision: false, params: ['temp', 'top_p', 'max', 'stop', 'extra'] },
    custom: { name: 'OpenAI 兼容接口', kind: 'openai', base: '', model: '', unknown: true },
    ollama: { name: '本机 Ollama', kind: 'ollama', base: 'http://127.0.0.1:11434', model: 'qwen2.5:7b', local: true, tools: true, vision: false, params: ['temp', 'top_p', 'ctx', 'seed', 'extra'] },
    llama: { name: '本机 llama.cpp / LM Studio', kind: 'openai', base: 'http://127.0.0.1:8080/v1', model: '', local: true, unknown: true },
    comfy: { name: '本机 ComfyUI', kind: 'image', base: 'http://127.0.0.1:8188', model: '皮肤工作流（社区模型）', local: true, params: ['steps', 'size', 'seed'] },
    imgcloud: { name: '云端生图', kind: 'image', base: '', model: '', params: ['size', 'steps', 'seed'] },
};
export const GROUPS = [['云端', ['claude', 'deepseek', 'qwen', 'kimi', 'glm', 'custom']], ['本机', ['ollama', 'llama']], ['生图（皮肤用）', ['comfy', 'imgcloud']]];
export const KIND = { anthropic: 'Anthropic', openai: 'OpenAI 兼容', ollama: 'Ollama', image: '生图' };
export const USES = [['chat', '对话与诊断', '需支持工具调用'], ['tr', '模组翻译', '建议选择高性价比模型'], ['img', '皮肤生图', '用于皮肤工作台'], ['cmd', '指令生成', '用于局外指令台']];
export const PARAMS = {
    temp: ['temperature', 'range', 0, 2, 0.1, 0.7],
    top_p: ['top_p', 'range', 0, 1, 0.05, 1],
    max: ['最大输出', 'num', 4096, 'token'],
    ctx: ['上下文长度', 'num', 8192, 'token'],
    effort: ['推理强度', 'seg', ['low', 'medium', 'high'], 'medium'],
    stop: ['停止词', 'text', '', '用逗号隔开'],
    seed: ['随机种子', 'text', '', '留空就随机'],
    headers: ['自定义请求头', 'text', '', '比如 X-Org: 123'],
    extra: ['额外参数', 'text', '', 'JSON，原样透传给接口'],
    steps: ['步数', 'num', 28, ''],
    size: ['尺寸', 'text', '512x512', ''],
};
const ALL = ['temp', 'top_p', 'max', 'ctx', 'effort', 'stop', 'seed', 'headers', 'extra'];

// 这个源该显示哪些高级参数：认得的模型只显示它支持的；认不出的全部放开并提示
export function paramsFor(src) {
    const p = PRESETS[src.p];
    if (p.kind === 'image') return { list: p.params, note: '' };
    if (p.unknown || (p.kind === 'anthropic' && !/^claude-/.test(src.model))) return { list: ALL, note: '自定义模型已开放全部高级参数，部分参数可能不被服务端支持，建议先测试连接', warn: true };
    if (p.models && src.model && !p.models.includes(src.model)) return { list: p.params, note: p.note || '' };
    return { list: p.params, note: p.note || '' };
}
export const ready = (s) => !!s && (s.key || PRESETS[s.p].local);
export const isImg = (s) => PRESETS[s.p].kind === 'image';

export function createAiSrc(api) {
    const { S } = api;
    const saved = store.get('ai', null);
    S.ai = saved || { list: [], use: {}, edit: null };
    S.ai.edit = null;
    const save = () => store.set('ai', { list: S.ai.list, use: S.ai.use });
    const byId = (id) => S.ai.list.find((s) => s.id === id);
    // 老版本原型只存了一个服务商：转成一个源
    if (!saved) {
        const old = store.get('aiProvider', 'none');
        if (old && old !== 'none' && PRESETS[old === 'openai' ? 'custom' : old]) add(old === 'openai' ? 'custom' : old, { key: store.get('aiKey', false) }, true);
    }

    function add(p, extra = {}, quiet) {
        const pr = PRESETS[p];
        const n = S.ai.list.filter((s) => s.p === p).length;
        const s = { id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), p, name: pr.name + (n ? ` ${n + 1}` : ''), base: pr.base, model: pr.model, key: false, test: null, prm: {}, ...extra };
        S.ai.list.push(s);
        // 用途还空着的，先分给它
        for (const [u] of USES) {
            if (S.ai.use[u] && byId(S.ai.use[u])) continue;
            if ((u === 'img') === isImg(s)) S.ai.use[u] = s.id;
        }
        if (!quiet) save();
        return s;
    }
    const aiFor = (use) => {
        const s = byId(S.ai.use[use]);
        return ready(s) ? s : null;
    };

    function repaint(focusId) {
        if (S.page === 'settings') api.paintView();
        api.agent?.rerender();
        if (focusId) requestAnimationFrame(() => $(`[data-src="${focusId}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    }

    function test(id) {
        const s = byId(id);
        if (!s) return;
        s.test = { state: 'run' };
        repaint();
        setTimeout(() => {
            const p = PRESETS[s.p];
            if (!ready(s)) s.test = { state: 'fail', msg: '未填写 Key' };
            else if (!s.model && p.kind !== 'image') s.test = { state: 'fail', msg: '未填写模型名称' };
            else s.test = { state: 'ok', ms: p.local ? 120 + Math.round(Math.random() * 80) : 480 + Math.round(Math.random() * 500), tools: p.unknown ? null : !!p.tools, vision: p.unknown ? null : !!p.vision, kind: p.kind };
            repaint();
        }, 800);
    }

    // ---------- MCP 一键接入 ----------
    S.mcpw = store.get('mcpw', {});
    const saveMcp = () => store.set('mcpw', S.mcpw);

    // ---------- 功能包 ----------
    S.ext = { mp: true, world: false, tr: false, ...store.get('ext', {}) };
    S.simple = store.get('simple', false);
    S.extBusy = null;
    const saveExt = () => store.set('ext', S.ext);

    function extInstall(id) {
        const P = PACKS[id];
        if (S.ext[id]) return;
        if (S.extBusy) return toast(`正在安装「${PACKS[S.extBusy].name}」，请稍候`);
        S.extBusy = id;
        S.extPct = 0;
        S.extStage = P.stages[0][1];
        repaintExt();
        const t = api.addTask(`安装组件 · ${P.name}`, P.from);
        api.runTask(t, P.ms, () => {
            S.ext[id] = true;
            S.extBusy = null;
            saveExt();
            repaintExt();
            toast(`已安装「${P.name}」`);
        }, (pct) => {
            S.extPct = pct;
            S.extStage = P.stages.filter(([at]) => pct >= at).at(-1)[1];
            t.stage = S.extStage;
            document.querySelectorAll(`[data-extp="${id}"] i`).forEach((el) => el.style.setProperty('--p', pct + '%'));
            document.querySelectorAll(`[data-extt="${id}"]`).forEach((el) => { el.textContent = `${S.extStage} ${pct}%`; });
        });
    }
    function extRemove(id) {
        const P = PACKS[id];
        if (id === 'mp' && api.INSTANCES.some((i) => i.room || i.srv?.phase === 'setup')) return toast('请先关闭联机房间或等待服务器部署完成后再移除');
        S.ext[id] = false;
        saveExt();
        repaintExt();
        toast(`已移除「${P.name}」，释放 ${P.size}`, {
            undo: () => {
                S.ext[id] = true;
                saveExt();
                repaintExt();
            },
        });
    }
    function repaintExt() {
        if (S.page === 'settings') api.paintView();
        else if (S.page === 'home') {
            api.paintTabs();
            api.paintBody();
        }
        if (S.drawer?.kind === 'i18n') api.paintDrawer();
    }

    return {
        aiFor, add, save,
        demo() {
            const s = add('claude', { key: true });
            for (const [u] of USES) if (u !== 'img' && !aiFor(u)) S.ai.use[u] = s.id;
            save();
        },
        extInstall,
        actions: {
            'ais-add': (el) => api.openPop(el, addPop(), 'below'),
            'ais-new': (el) => {
                api.closePop(false);
                const s = add(el.dataset.v);
                S.ai.edit = s.id;
                repaint(s.id);
            },
            'ais-edit': (el) => {
                S.ai.edit = S.ai.edit === el.dataset.id ? null : el.dataset.id;
                repaint();
            },
            'ais-test': (el) => test(el.dataset.id),
            'ais-model': (el) => {
                const s = byId(el.dataset.id);
                s.model = el.dataset.v;
                s.test = null;
                save();
                repaint();
            },
            'ais-effort': (el) => {
                const s = byId(el.dataset.id);
                s.prm.effort = el.dataset.v;
                save();
                repaint();
            },
            'ais-del': (el) => {
                const s = byId(el.dataset.id);
                const k = S.ai.list.indexOf(s);
                const use = { ...S.ai.use };
                S.ai.list.splice(k, 1);
                for (const [u] of USES) if (S.ai.use[u] === s.id) delete S.ai.use[u];
                save();
                repaint();
                toast(`已移除「${s.name}」${s.key ? '及相关密钥' : ''}`, {
                    undo: () => {
                        S.ai.list.splice(k, 0, s);
                        S.ai.use = use;
                        save();
                        repaint();
                    },
                });
            },
            'mcp-write': (el) => api.openPop(el, mcpPop(el.dataset.v), 'below'),
            'mcp-write-yes': (el) => {
                const c = MCP_CLIENTS.find((x) => x[0] === el.dataset.v);
                api.closePop(false);
                S.mcpw[c[0]] = true;
                saveMcp();
                repaint();
                toast(`已写入 ${c[1]} 配置（原文件已备份），重启 ${c[1]} 后生效`, {
                    undo: () => {
                        S.mcpw[c[0]] = false;
                        saveMcp();
                        repaint();
                    },
                });
            },
            'mcp-unwrite': (el) => {
                S.mcpw[el.dataset.v] = false;
                saveMcp();
                repaint();
                toast('已从客户端配置中移除 LeafStarter 条目');
            },
            'ext-add': (el) => extInstall(el.dataset.v),
            'ext-del': (el) => extRemove(el.dataset.v),
            editions: (el) => api.openPop(el, editionsPop(), 'below'),
        },
        input(t) {
            const id = t.dataset.ais;
            if (!id) return false;
            const s = byId(id);
            const f = t.dataset.f;
            if (f === 'key') {
                s.key = t.value.trim().length > 0 || s.key;
                const st = $(`[data-keyst="${id}"]`);
                if (st) {
                    st.textContent = s.key ? '已保存' : '未填写';
                    st.classList.toggle('ok', s.key);
                }
            } else if (f.startsWith('prm:')) s.prm[f.slice(4)] = t.value;
            else {
                s[f] = t.value;
                if (f === 'name') {
                    const nm = $(`[data-srcname="${id}"]`);
                    if (nm) nm.textContent = t.value || '未命名';
                }
            }
            s.test = f === 'name' || f.startsWith('prm:') ? s.test : null;
            save();
            api.agent?.rerender();
            return true;
        },
        change(t) {
            if (t.dataset.use) {
                S.ai.use[t.dataset.use] = t.value || undefined;
                save();
                repaint();
                return true;
            }
            if (t.dataset.ais && (t.dataset.f === 'model' || t.dataset.f === 'key')) {
                repaint();
                return true;
            }
            if (t.dataset.ais && t.dataset.f?.startsWith('prm:') && t.type === 'range') {
                return true;
            }
            return false;
        },
    };
}

function addPop() {
    return '<div class="pop-h">添加 AI 源</div>' + GROUPS.map(([g, ks]) => `<div class="pop-sub">${g}</div>` + ks.map((k) => {
        const p = PRESETS[k];
        return `<button type="button" class="pop-item" data-act="ais-new" data-v="${k}">${icon(p.kind === 'image' ? 'image' : p.local ? 'monitor' : 'cloud', 16)}<span class="tx"><span class="nm">${esc(p.name)}</span><span class="sb">${KIND[p.kind]}${p.base ? ' · ' + esc(p.base.replace(/^https?:\/\//, '')) : ' · 自定义地址'}</span></span></button>`;
    }).join('')).join('');
}

// ---------- MCP 客户端 ----------
const SNIP_JSON = ['"mcpServers": {', '  "leafstarter": { "command": "leafstarter", "args": ["--mcp"] }', '}'];
export const MCP_CLIENTS = [
    ['code', 'Claude Code', '~/.claude.json', true, SNIP_JSON],
    ['desktop', 'Claude 桌面版', '%APPDATA%\\Claude\\claude_desktop_config.json', true, SNIP_JSON],
    ['codex', 'Codex', '~/.codex/config.toml', true, ['[mcp_servers.leafstarter]', 'command = "leafstarter"', 'args = ["--mcp"]']],
    ['cursor', 'Cursor', '~/.cursor/mcp.json', false, SNIP_JSON],
    ['trae', 'Trae', '', false, SNIP_JSON],
];
function mcpPop(id) {
    const c = MCP_CLIENTS.find((x) => x[0] === id);
    return `<div class="pop-h">写入 ${esc(c[1])} 配置</div>
        <p class="pop-note big">将修改 <span class="mono">${esc(c[2])}</span>，仅新增以下内容并自动备份原文件。</p>
        <pre class="diff mono">${c[4].map((l) => `<span class="add">+ ${esc(l)}</span>`).join('\n')}</pre>
        <div class="pop-act"><button type="button" class="btn sm pri" data-act="mcp-write-yes" data-v="${c[0]}">确认写入</button><button type="button" class="btn sm ghost" data-act="pop-close">取消</button></div>`;
}

// ---------- 功能包 ----------
export const PACKS = {
    mp: { name: '联机组件', inside: '跨网联机核心组件', size: '约 14 MB', ms: 1600, perms: ['网络访问', '后台服务'], from: '约 14 MB · 官方下载源', stages: [[0, '下载中'], [70, '校验签名与完整性'], [92, '完成安装']] },
    world: { name: '世界工具', inside: '地图渲染与结构定位组件', size: '约 6 MB', ms: 1300, perms: ['读取存档'], from: '约 6 MB · 官方下载源', stages: [[0, '下载中'], [70, '校验签名与完整性'], [92, '完成安装']] },
    tr: { name: '离线翻译', inside: '本地离线翻译模型', size: '约 180 MB', ms: 3400, perms: ['离线运行'], from: '约 180 MB · 模型仓库', stages: [[0, '下载模型'], [82, '校验完整性'], [95, '完成安装']], ondemand: true },
};

function editionsPop() {
    return `<div class="pop-h">版本说明</div>
        <div class="pop-row">${icon('package', 15)}<span class="tx"><span class="nm">标准安装版（推荐）</span><span class="sb wrap">支持自动更新与邀请链接直达，扩展组件按需安装</span></span><span class="chip ok">当前版本</span></div>
        <div class="pop-row">${icon('file', 15)}<span class="tx"><span class="nm">便携精简版</span><span class="sb wrap">免安装运行，所有配置保存于同级 data 目录</span></span></div>
        <div class="pop-row">${icon('folder', 15)}<span class="tx"><span class="nm">便携完整版</span><span class="sb wrap">预装联机组件与世界工具，解压即用</span></span></div>`;
}
