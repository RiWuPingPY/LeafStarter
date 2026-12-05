// AI 助手：按脚本演示几个场景。正式版是本机 Rust 后端里的循环 + 工具注册表 + 权限分级，
// 这里只把「读东西直接读、动手前先问、能撤回的先建快照、发出去之前打码」的手感做出来
import { $, toast } from './ui.js';
import { conflictCrash } from './data.js';
import { agentPanel, agItem, agMeta } from './views/agentView.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PREVIEW_CRASH = [
    '—— crash-reports/crash-2026-11-22_21.40.12-client.txt（节选）——',
    'Description: Rendering chunk',
    'java.lang.NullPointerException: Cannot invoke "class_4588.method_22918(...)" because "buffer" is null',
    '    at glimmer.render.FoliageHooks.emit(FoliageHooks.java:88)',
    '    at me.jellysquid.mods.sodium.client.render.chunk.compile.tasks.ChunkBuilderMeshingTask.execute(…:141)',
    '-- System Details --',
    'Java: 17.0.13 · 内存上限 4096 MB',
    '游戏目录: C:\\Users\\«用户名»\\Games\\.minecraft\\versions\\空岛生存',
    '启动参数: --username PingYi --uuid «已隐藏» --accessToken «已隐藏»',
].join('\n');

export function createAgent(api) {
    const { S } = api;
    const A = { open: false, items: [], busy: false, allowRev: false, tokens: 0, pending: null, seq: 0 };
    const motion = () => (document.documentElement.dataset.motion === 'reduced' ? 'auto' : 'smooth');

    // ---------- 面板 ----------
    function render() {
        $('#agent').innerHTML = agentPanel(api.ctx(), A);
        const b = $('#agBody');
        if (b) b.scrollTop = b.scrollHeight;
    }
    function markBtn() {
        const b = $('#aiBtn');
        if (!b) return;
        b.classList.toggle('on', A.open);
        b.setAttribute('aria-expanded', A.open);
    }
    function open(scn, arg) {
        api.closeDrawer();
        api.closePop(false);
        if (!A.open) {
            A.open = true;
            render();
            markBtn();
        }
        if (scn) start(scn, arg);
        else setTimeout(() => $('#agInput')?.focus(), 60);
    }
    function close() {
        if (!A.open) return false;
        A.open = false;
        markBtn();
        const el = $('#agent .drawer');
        if (!el) return true;
        el.classList.add('out');
        setTimeout(() => {
            if (!A.open) $('#agent').innerHTML = '';
        }, 170);
        return true;
    }
    function foot() {
        const m = $('#agMeta');
        if (m) m.innerHTML = agMeta(api.ctx(), A);
        const s = $('#agSend');
        if (s) s.disabled = A.busy || !api.aiReady();
    }
    function scrollEnd() {
        const b = $('#agBody');
        if (b) b.scrollTo({ top: b.scrollHeight, behavior: motion() });
    }

    // ---------- 时间线 ----------
    function add(it) {
        it.id = 'ag' + ++A.seq;
        A.items.push(it);
        const list = $('#agList');
        if (list) {
            if (A.items.length === 1) list.innerHTML = '';
            list.insertAdjacentHTML('beforeend', agItem(it));
            list.lastElementChild?.classList.add('in');
            scrollEnd();
        }
        return it;
    }
    function drop(it) {
        A.items = A.items.filter((x) => x !== it);
        $('#' + it.id)?.remove();
    }
    function update(it) {
        const el = $('#' + it.id);
        if (el) el.outerHTML = agItem(it);
    }
    const spend = (n) => {
        A.tokens += n;
        foot();
    };
    const user = (text) => add({ kind: 'user', text });
    const say = (html) => {
        spend(600 + html.length * 3);
        return add({ kind: 'say', html });
    };
    async function think(ms) {
        const t = add({ kind: 'think' });
        await sleep(ms);
        drop(t);
    }
    async function tool(level, title, detail, { ms = 650, preview, fn } = {}) {
        const it = add({ kind: 'tool', level, title, detail, state: 'run', preview: S.aiPreview ? preview : null });
        await sleep(ms);
        fn?.();
        it.state = 'done';
        update(it);
        spend(preview ? 1800 : 500);
        return it;
    }
    // 动手之前问一句。「可撤回」那一级可以「这次会话都允许」，后面同级的就不再问
    function confirm(o) {
        if (o.level === 'rev' && A.allowRev) {
            add({ kind: 'note', text: `本次会话已自动放行可撤回操作：${o.title}` });
            return Promise.resolve(true);
        }
        const it = add({ kind: 'confirm', state: 'wait', ...o });
        scrollEnd();
        return new Promise((res) => { it.resolve = res; });
    }
    function answer(id, ok, all) {
        const it = A.items.find((x) => x.id === id);
        if (!it || it.state !== 'wait') return;
        if (all) A.allowRev = true;
        it.state = ok ? (all ? 'all' : 'yes') : 'no';
        update(it);
        it.resolve(ok);
    }
    async function waitRun(id) {
        for (let k = 0; k < 60; k++) {
            await sleep(300);
            const r = api.RUN.get(id);
            if (r?.phase === 'running') return true;
            if (r?.phase === 'crashed') return false;
        }
        return false;
    }

    // ---------- 场景 ----------
    const SCN = {
        async crash(arg = {}) {
            const i = api.byId(arg.id) || api.byId('sky');
            user(arg.text || `「${i.name}」刚才崩了，帮我查查`);
            await think(600);
            await tool('read', '读取崩溃报告', 'crash-reports/crash-2026-11-22_21.40.12-client.txt', { preview: PREVIEW_CRASH });
            await tool('read', '读取日志', 'logs/latest.log 最后 400 行');
            await tool('read', '列出 Mod', `${i.mods.length} 个 Mod 的版本和前置关系`);
            await tool('read', '查 Modrinth', 'Glimmer Render 的版本记录和更新说明', { ms: 800 });
            await think(900);
            if (!conflictCrash(i)) {
                say('<p>上次崩溃原因为 <b>Glimmer Render 0.4.2</b> 与 <b>Sodium</b> 冲突。当前 Glimmer Render 已更新或禁用，重新启动应不会再发生崩溃。</p>');
                return;
            }
            say('<p><b>已定位原因。</b>Glimmer Render 0.4.2 与 Sodium 0.5.11 同时修改了区块渲染：Sodium 替换了原版顶点缓冲，导致 Glimmer Render 在 <span class="mono">FoliageHooks.java:88</span> 写入空缓冲引发崩溃。</p><p>Glimmer Render 0.4.3 已修复与 Sodium 0.5.10 及以上版本的兼容性问题，建议直接更新以保留功能。</p>');
            const ok = await confirm({ level: 'rev', title: '将 Glimmer Render 更新至 0.4.3', detail: '更新前会为 mods 目录创建快照，可随时一键还原。' });
            if (!ok) return say('<p>已取消操作。如需手动处理，可在「模组」页更新或禁用 Glimmer Render，或使用「二分排查」进一步确认。</p>');
            await tool('rev', '创建快照', '「AI 修复前」· mods 目录 24 个文件', { ms: 450 });
            await tool('rev', '更新模组', 'Glimmer Render 0.4.2 → 0.4.3（Modrinth 下载并校验哈希）', { ms: 800, fn: () => api.fixGlimmer(i) });
            const go = await confirm({ level: 'ext', title: `启动「${i.name}」进行验证`, detail: '正常进入主菜单并加载世界即视为修复成功。' });
            if (!go) return say('<p>好的，稍后可手动启动验证，若仍崩溃可随时再次排查。</p>');
            const t = add({ kind: 'tool', level: 'ext', title: '启动游戏', detail: '等待进入主菜单…', state: 'run' });
            api.launch(i.id);
            const okRun = await waitRun(i.id);
            t.state = okRun ? 'done' : 'fail';
            t.detail = okRun ? '已正常进入主菜单并加载世界' : '再次崩溃';
            update(t);
            say(okRun
                ? '<p><b>已修复</b>，游戏正常运行。快照「AI 修复前」已保留，如需回退，可点击撤销或前往「模组」页恢复旧版本。</p>'
                : '<p>游戏仍发生崩溃。已整理两次日志报告供反馈给 Glimmer Render 作者，建议先禁用该模组以正常游玩。</p>');
        },

        async server(arg = {}) {
            const i = api.byId(arg.id) || api.mp.failedSetup();
            user(arg.text || '自动部署失败了，帮我排查一下');
            await think(600);
            const s = i?.srv;
            const x = s?.steps[s.k];
            if (!x || x.state !== 'fail') {
                say('<p>当前没有异常中断的部署流程。若部署过程中某一步骤失败，点击该步骤旁的「交给 AI 排查」即可。</p>');
                return;
            }
            await tool('read', '读取部署日志', `第 ${s.k + 1} 步「${x.t}」· 最后 30 行`, {
                preview: [`—— 部署第 ${s.k + 1} 步：${x.t}（最后 3 行）——`, ...x.failOut, `服务器：root@«${s.ip.replace(/\.\d+$/, '.x')}»    登录：密钥（«本地凭据库»）`].join('\n'),
            });
            await tool('read', '检查前置步骤', '连接登录、开放端口、系统识别均正常');
            await think(800);
            say('<p><b>问题源于软件源超时，服务器本身运行正常。</b>默认镜像源 <span class="mono">mirrors.cloud.example</span> 连续超时 3 次，前置步骤均已通过。</p><p>切换为清华大学镜像源并重新安装 Java 即可解决。</p>');
            const cmd = [
                'cp /etc/apt/sources.list /etc/apt/sources.list.bak',
                "sed -i 's#http://mirrors.cloud.example#https://mirrors.tuna.tsinghua.edu.cn#g' /etc/apt/sources.list",
                `apt-get update && apt-get install -y openjdk-${i.javaNeed}-jre-headless`,
            ];
            const ok = await confirm({ level: 'ext', title: `在服务器 ${s.ip} 执行 3 条命令`, detail: '将切换软件源配置，执行前会自动备份为 sources.list.bak。', cmd });
            if (!ok) return say('<p>已取消操作。你也可以参考部署步骤中的「手动处理说明」自行换源，随后点击「重试此步骤」。</p>');
            await tool('ext', '远程执行命令', `切换软件源并安装 Java ${i.javaNeed}`, { ms: 1500 });
            say(`<p>Java ${i.javaNeed}（${i.javaNeed}.0.13）已安装完成，部署将继续执行，可在「联机」页查看进度。</p>`);
            api.mp.resumeSetup(i);
        },

        async pack(arg = {}) {
            user(arg.text || '配置一个整合包：1.20.1 Fabric，科技向，轻薄本流畅运行');
            await think(700);
            await tool('read', '搜索 Modrinth', '科技 · Fabric · 1.20.1 · 按下载量');
            await tool('read', '检查兼容性与前置', '12 个候选，已过滤 3 个不兼容 1.20.1 的模组');
            await think(800);
            say(`<p>按「科技向、轻薄本流畅」筛选了 5 个核心模组，并搭配 6 个流畅优先优化模组：</p><ul class="ag-ul">
                <li><b>Create Fabric</b>：机械动力，核心科技玩法</li>
                <li><b>Tech Reborn</b>：电力与工业机器</li>
                <li><b>Applied Energistics 2</b>：自动化物流与存储</li>
                <li><b>EMI</b>、<b>Jade</b>：合成配方查询与方块信息提示</li>
                <li><b>Sodium</b>、<b>Lithium</b>、<b>FerriteCore</b> 等 6 个：性能优化组合，轻薄本亦可稳定流畅</li></ul>
                <p>前置模组（Fabric API、Reborn Core）将自动安装。</p>`);
            const ok = await confirm({ level: 'rev', title: '新建实例「科技向 1.20.1」并安装这 11 个模组', detail: '如不需要可随时删除该实例（移至回收站）。' });
            if (!ok) return say('<p>已取消操作。如需调整清单，直接告诉我即可（例如「将 AE2 替换为 Refined Storage」）。</p>');
            await tool('rev', '新建实例', '科技向 1.20.1 · Fabric 0.16.9', { ms: 500, fn: () => api.createPack() });
            say('<p>已开始安装，可在左侧查看进度。安装完成后按 <kbd>Enter</kbd> 即可启动。</p>');
        },

        async perf(arg = {}) {
            const i = api.byId('survival') || api.cur();
            user(arg.text || `优化「${i.name}」的运行帧率`);
            await think(600);
            await tool('read', '读取硬件信息', '16 GB 内存 · Intel Iris Xe 核显 · 笔记本已接电源');
            await tool('read', '读取实例配置', `流畅优先${i.perf ? '已开启' : '未开启'} · 内存自动（4 GB）· 视距 12`);
            await think(700);
            say(`<p>${i.perf ? '已启用流畅优先优化模组，' : ''}建议进一步调整以下参数：</p><ul class="ag-ul">
                <li>核显环境下 12 区块视距负载偏高，<b>调整为 10</b> 可显著稳定帧率且观感相近</li>
                <li>4 GB 内存分配合理，无需调高以免增加 GC 停顿</li></ul>`);
            const ok = await confirm({ level: 'rev', title: `将「${i.name}」的视距从 12 调整为 10`, detail: '修改 options.txt 前将自动备份，随时可恢复。' });
            if (!ok) return say('<p>已取消操作。</p>');
            await tool('rev', '修改 options.txt', 'renderDistance: 12 → 10（已备份至 options.txt.bak）', { ms: 450 });
            say('<p>修改完成，将在下次启动时生效。</p>');
        },
    };

    function start(scn, arg) {
        if (!api.aiReady()) {
            A.pending = [scn, arg];
            if (!A.open) open();
            else render();
            return;
        }
        if (A.busy) return toast('AI 正在处理上一个请求');
        A.busy = true;
        foot();
        SCN[scn](arg).finally(() => {
            A.busy = false;
            foot();
        });
    }

    function send() {
        const ta = $('#agInput');
        const text = ta?.value.trim();
        if (!text || A.busy) return;
        ta.value = '';
        const cur = api.cur();
        if (/崩|闪退|报错|crash/i.test(text)) return start('crash', { text, id: cur?.crashDemo === 'conflict' ? cur.id : 'sky' });
        if (/整合包|配一/.test(text)) return start('pack', { text });
        if (/流畅|卡顿|帧|fps/i.test(text)) return start('perf', { text });
        if (/开服|服务器|软件源/.test(text) && api.mp.failedSetup()) return start('server', { text });
        A.busy = true;
        foot();
        (async () => {
            user(text);
            await think(700);
            say('<p>当前预览模式仅支持演示预设场景（排查崩溃、修复部署、配置整合包、优化帧率）。在桌面版中可直接自由提问。</p>');
        })().finally(() => {
            A.busy = false;
            foot();
        });
    }

    function demo() {
        api.aiDemo();
        api.save();
        render();
        if (S.page === 'settings') api.paintView();
        else api.paintBody();
        toast('已填入演示配置（预览模式不调用真实模型）');
        if (A.pending) {
            const [s, a] = A.pending;
            A.pending = null;
            start(s, a);
        }
    }

    return {
        A,
        open,
        close,
        rerender: () => A.open && render(),
        send,
        actions: {
            'ai-open': () => (A.open ? close() : open()),
            'ai-close': () => close(),
            'ai-crash': () => open('crash', { id: S.inst }),
            'ai-demo': () => demo(),
            'ai-settings': () => {
                close();
                api.goPage('settings');
                requestAnimationFrame(() => $('#aiPanel')?.scrollIntoView({ block: 'start', behavior: motion() }));
            },
            'ag-sug': (el) => start(el.dataset.v, {}),
            'ag-send': () => send(),
            'ag-yes': (el) => answer(el.dataset.id, true),
            'ag-all': (el) => answer(el.dataset.id, true, true),
            'ag-no': (el) => answer(el.dataset.id, false),
        },
    };
}
