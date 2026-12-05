// 插件（Everything is Plugins）：官方插件、插件市场、权限、外观插件换主题和字体、安全模式、吊销名单、定制版预览
import { $, toast, store } from './ui.js';
import { hue, newInstance, CATALOG } from './data.js';

export const LAYER = { look: '外观', decl: '声明式扩展', script: '脚本插件', native: '原生插件' };
export const TIER = {
    official: ['官方', 'check'], verified: ['认证开发者', 'shield'], reviewed: ['已审核', 'check'],
    community: ['社区', 'users'], dev: ['本地开发', 'terminal'], revoked: ['已吊销', 'x'],
};
// 权限：给用户看的大白话 + 危险程度
export const PERM = {
    inst: ['读取实例列表与配置', 'low'],
    mods: ['读取实例 Mod 列表', 'low'],
    crash: ['读取已脱敏的崩溃日志', 'low'],
    ui: ['在实例概览添加信息卡片', 'low'],
    ai: ['为 AI 助手和 MCP 注册只读工具', 'low'],
    acct: ['读取游戏名与 UUID（不含登录凭据）', 'low'],
    shots: ['读取游戏截图', 'low'],
    net: ['网络访问（仅限 {host}）', 'mid'],
    bg: ['后台运行', 'mid'],
    agent: ['向游戏进程注入扩展代码（javaagent）', 'high'],
};

// 官方插件：三个功能包 + 三个内置功能（能关）
export const OFFICIAL = [
    { id: 'mp', name: '联机组件', ic: 'users', kind: 'pack', desc: '跨网 P2P 联机、邀请码与常驻服务器', size: '约 14 MB' },
    { id: 'world', name: '世界工具', ic: 'globe', kind: 'pack', desc: '离线地图渲染、建筑定位与存档编辑', size: '约 6 MB' },
    { id: 'tr', name: '离线翻译', ic: 'cpu', kind: 'pack', ondemand: true, desc: '本机离线翻译模型，无需联网即可补全汉化', size: '约 180 MB' },
    { id: 'ai', name: 'AI 助手与 MCP', ic: 'sparkles', kind: 'builtin', desc: '崩溃诊断、整合包配置与 MCP 外部接入' },
    { id: 'zh', name: '模组汉化', ic: 'file', kind: 'builtin', desc: '社区汉化包与 AI 词条补全' },
    { id: 'skin', name: '皮肤工作台', ic: 'user', kind: 'builtin', desc: '像素绘制、AI 生成与一键应用' },
];

const mk = (p) => ({ ...p, h: hue(p.name) });
export const MARKET = [
    { id: 'forest', name: '墨绿森林', by: '小叶', layer: 'look', tier: 'reviewed', dl: 12400, size: '18 KB', ver: '1.4.0', perms: [], desc: '柔和护眼的墨绿与米白配色主题，安装后立即生效。', short: '主题：墨绿与米白' },
    { id: 'serif', name: '书卷气', by: '墨白', layer: 'look', tier: 'reviewed', dl: 5300, size: '6 KB', ver: '0.9.2', perms: [], desc: '将界面字体切换为衬线体，直接调用系统字体。', short: '字体：衬线体' },
    { id: 'crashrules', name: '常见崩溃规则 · 社区版', by: 'CrashHunter', layer: 'decl', tier: 'reviewed', dl: 31800, size: '42 KB', ver: '2026.11', perms: ['crash'], desc: '收录 300 余条社区维护的崩溃与 Mod 冲突规则，扩展自动诊断覆盖率。', adds: '新增 312 条崩溃诊断规则' },
    { id: 'mirror', name: '国内镜像加速', by: '镜像站联盟', layer: 'decl', tier: 'reviewed', dl: 22000, size: '3 KB', ver: '1.2.0', perms: ['net:mirror.example.cn'], desc: '为游戏核心与 Modrinth 增加国内加速镜像，自动测速优选。', adds: '新增 3 个下载镜像源' },
    { id: 'srvcard', name: '服务器状态卡', by: 'ServerKit', layer: 'script', tier: 'community', dl: 2100, size: '64 KB', ver: '1.0.0', perms: ['inst', 'net:实例中配置的服务器地址', 'ui'], desc: '在实例概览展示服务器在线人数、延迟与活跃记录。', adds: '实例概览新增状态卡片' },
    { id: 'packdoc', name: '整合包体检', by: 'Modpacker', layer: 'script', tier: 'reviewed', dl: 8800, size: '120 KB', ver: '0.6.1', perms: ['mods', 'ai'], desc: '一键检测整合包中的重复、过期与潜在冲突 Mod，并扩展 AI 诊断工具。', adds: '新增命令面板「整合包体检」及 AI 只读工具' },
    { id: 'fps', name: '帧数记录器', by: 'PerfLab', layer: 'native', tier: 'verified', dl: 4100, size: '2.3 MB', ver: '1.1.0', perms: ['agent', 'bg'], desc: '实时记录游戏帧率与卡顿曲线，退出后生成性能报告。', adds: '启动游戏时加载性能采集模块' },
    { id: 'skinpack', name: '一键领皮肤', by: 'freeskin123', layer: 'script', tier: 'community', dl: 650, size: '210 KB', ver: '2.0.3', perms: ['acct', 'shots', 'net:freeskin123.example'], desc: '每日推荐热门角色皮肤。', hidden: true },
].map((p) => mk({ host: '官方分发镜像', sha: (hue(p.name + 'x') * 7919).toString(16).padStart(6, '0') + 'e1c4b9', ...p }));

const REVOKE = { skinpack: '检测到异常上传用户截图的行为，插件市场已下架并吊销此插件' };

export function distManifest(D, pack) {
    return {
        format: 'leafstarter-dist/1',
        name: D.name,
        author: D.author,
        icon: D.icon,
        theme: { color: D.color, font: D.font },
        instances: [{ pack: pack?.name, source: pack?.src, mc: pack?.mc, loader: pack?.loader, locked: true }],
        servers: [{ name: D.srv, address: D.addr, autoJoin: true }],
        home: { notice: D.notice },
        features: { ...D.keep, minimal: D.minimal },
        plugins: [],
        update: 'https://example.cn/launcher/dist.json',
        basedOn: 'LeafStarter >=0.1',
        signature: 'ed25519:4b1f9c…（演示签名）',
    };
}

const DIST0 = {
    name: '星辰服启动器', author: '星辰服管理组', icon: 'diamond', color: '#0E7C86', font: 'sans', pack: 'bmc',
    srv: '星辰服', addr: 'play.xingchen.example', notice: '本周六晚 8 点开新地图！进服前记得让启动器更新一下整合包。',
    keep: { download: false, mp: true, ai: false, skin: true, world: false, sync: false }, minimal: false,
};

export function createPlugins(api) {
    const { S } = api;
    S.plug = { inst: { mirror: { on: true, ver: '1.2.0' }, skinpack: { on: true, ver: '2.0.3' } }, off: {}, dev: false, revoked: {}, ...store.get('plug', {}) };
    S.dist = { ...DIST0, ...store.get('dist', {}), keep: { ...DIST0.keep, ...(store.get('dist', {}).keep || {}) } };
    S.ptab = 'installed';
    S.pq = '';
    S.pcat = 'all';
    S.safe = false;
    S.plugChecking = false;
    S.devp = { n: 1, err: null };
    S.distOn = false;
    const save = () => store.set('plug', S.plug);
    const saveDist = () => store.set('dist', S.dist);
    const P = () => S.plug;
    const on = (id) => !S.safe && !!P().inst[id]?.on && !P().revoked[id];
    const count = () => Object.keys(P().inst).filter(on).length + (P().dev && !S.devp.err && !S.safe ? 1 : 0);
    const off = (id) => !!P().off[id] || (S.distOn && S.dist.keep[id] === false);

    // ---------- 外观插件、定制版：换主题变量和字体 ----------
    function applyLook() {
        let el = document.getElementById('plugLook');
        if (!el) {
            el = document.createElement('style');
            el.id = 'plugLook';
            document.head.append(el);
        }
        const acc = (c, ink, soft, a, b, glow) => `--accent:${c};--accent-ink:${ink};--accent-soft:${soft};--go-a:${a};--go-b:${b};--glow:${glow};`;
        const dark = (body) => `@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${body}}} :root[data-theme="dark"]{${body}}`;
        const css = [];
        if (on('forest') && !S.distOn) {
            css.push(`:root{${acc('#2F7D5B', '#1F6B4A', 'rgb(47 125 91 / .12)', '#2F7D5B', '#0E7C86', 'rgb(47 125 91 / .4)')}--bg:#F1F4EE;--rail:#E5ECE2;--desk:#D9E2D5;--panel:#FCFEFB;--line:#DCE5D9;--line-2:#C9D5C5;--sel:#FFFFFF;}`);
            css.push(dark(`${acc('#6EE7B7', '#A7F3D0', 'rgb(110 231 183 / .14)', '#2F9E6E', '#0E9AA7', 'rgb(47 158 110 / .5)')}--bg:#121814;--rail:#0F1411;--desk:#090C0A;--panel:#18201B;--line:#26302A;--line-2:#334038;--sel:#1F2A23;`));
        }
        if ((on('serif') && !S.distOn) || (S.distOn && S.dist.font === 'serif')) css.push(':root{--font: var(--serif);}');
        if (S.distOn) {
            const c = S.dist.color;
            const body = acc(c, `color-mix(in srgb, ${c} 80%, black)`, `color-mix(in srgb, ${c} 13%, transparent)`, c, `color-mix(in srgb, ${c} 65%, #1D4ED8)`, `color-mix(in srgb, ${c} 45%, transparent)`);
            css.push(`:root{${body}}`);
            css.push(dark(acc(`color-mix(in srgb, ${c} 70%, white)`, `color-mix(in srgb, ${c} 55%, white)`, `color-mix(in srgb, ${c} 18%, transparent)`, c, `color-mix(in srgb, ${c} 65%, #1D4ED8)`, `color-mix(in srgb, ${c} 55%, transparent)`)));
        }
        el.textContent = css.join('\n');
        const app = $('#app');
        app.classList.toggle('p-noai', off('ai'));
        app.classList.toggle('d-nodl', S.distOn && !S.dist.keep.download);
        app.classList.toggle('distro', S.distOn);
        app.classList.toggle('distro-min', S.distOn && S.dist.minimal);
    }

    function repaint() {
        applyLook();
        api.paintTop();
        if (S.page === 'plugins' || S.page === 'home' || S.page === 'settings') api.paintView();
        api.paintLaunch(true);
    }

    // ---------- 装、卸、开关 ----------
    function install(id) {
        const p = MARKET.find((x) => x.id === id);
        api.closeDrawer();
        const t = api.addTask(`安装插件 · ${p.name}`, `${p.size} · ${p.host}`);
        const stages = [[0, '下载中'], [55, '验证数字签名'], [80, '校验文件完整性'], [95, '完成安装']];
        api.runTask(t, 1100, () => {
            P().inst[id] = { on: true, ver: p.ver };
            save();
            repaint();
            const hint = { forest: '主题已应用', serif: '字体已切换', crashrules: '崩溃诊断规则已扩展', srvcard: '可在「生存一服」概览页查看', packdoc: '可在命令面板搜索「整合包体检」', fps: '将在下次启动游戏时生效' }[id] || '';
            toast(`已安装「${p.name}」${hint ? ' · ' + hint : ''}`);
        }, (pct) => { t.stage = stages.filter(([at]) => pct >= at).at(-1)[1]; });
    }
    function uninstall(id) {
        const p = MARKET.find((x) => x.id === id);
        const was = P().inst[id];
        leave(`p-${id}`, () => {
            delete P().inst[id];
            delete P().revoked[id];
            save();
            repaint();
            toast(`已卸载「${p.name}」并清理相关数据`, {
                undo: () => {
                    P().inst[id] = was;
                    save();
                    repaint();
                },
            });
        });
    }
    function leave(rowId, fn) {
        const row = document.querySelector(`[data-row="${rowId}"]`);
        if (!row) return fn();
        row.classList.add('leave');
        setTimeout(fn, 170);
    }

    function check() {
        S.plugChecking = true;
        api.paintView();
        setTimeout(() => {
            S.plugChecking = false;
            const msgs = [];
            for (const id of Object.keys(REVOKE)) {
                if (P().inst[id] && !P().revoked[id]) {
                    P().revoked[id] = REVOKE[id];
                    msgs.push(`已安全停用 1 个被吊销插件（「${MARKET.find((x) => x.id === id).name}」）`);
                }
            }
            if (P().inst.mirror && P().inst.mirror.ver !== '1.3.0') {
                P().inst.mirror.ver = '1.3.0';
                msgs.push('「国内镜像加速」已自动更新至 1.3.0');
            }
            if (P().inst.srvcard) msgs.push('「服务器状态卡」新版本需确认新权限，已暂缓更新');
            save();
            repaint();
            toast(msgs.length ? `检查完成：${msgs.join('；')}` : '检查完成，所有插件均为最新且安全');
        }, 900);
    }

    // ---------- 定制版预览：整个启动器换成服主做的样子 ----------
    let brandWas = '';
    function enterDistro() {
        const D = S.dist;
        const pack = CATALOG.pack.find((p) => p.id === D.pack) || CATALOG.pack[0];
        S.distPrev = { inst: S.inst, page: S.page, tab: S.tab };
        const i = newInstance({ name: pack.name, mc: pack.mc, loader: pack.loader, perf: false, sync: false, dir: 'own' });
        Object.assign(i, { block: D.icon, distro: true, cfg: { join: D.addr } });
        i.servers = [{ id: 'dv1', name: D.srv || '服务器', addr: D.addr, motd: '定制包里预装的服务器', players: '23/100', ping: 31 }];
        api.INSTANCES.push(i);
        S.distInst = i.id;
        S.distOn = true;
        S.inst = i.id;
        S.page = 'home';
        S.tab = 'overview';
        S.world = null;
        const brand = $('.brand');
        brandWas = brand.innerHTML;
        brand.innerHTML = `<i class="blk blk-${D.icon}" style="--s:18px" aria-hidden="true"></i><span class="word">${D.name.replace(/[<>&]/g, '')}</span><span class="proto">定制版预览</span>`;
        brand.dataset.act = 'about';
        brand.title = '关于';
        const bar = document.createElement('div');
        bar.className = 'distbar';
        bar.id = 'distBar';
        bar.innerHTML = `<span>正在预览定制版：玩家打开定制包看到的就是这样</span><button type="button" class="btn sm" data-act="about">关于</button><button type="button" class="btn sm pri" data-act="dist-exit">退出预览</button>`;
        $('.top .cmd').after(bar);
        applyLook();
        api.paintTop();
        api.paintRail();
        api.paintView('page');
        api.paintLaunch(true);
        api.install(i);
    }
    function exitDistro() {
        if (!S.distOn) return;
        const k = api.INSTANCES.findIndex((x) => x.id === S.distInst);
        if (k >= 0) api.INSTANCES.splice(k, 1);
        S.distOn = false;
        Object.assign(S, S.distPrev || {});
        const brand = $('.brand');
        brand.innerHTML = brandWas;
        brand.dataset.act = 'about';
        $('#distBar')?.remove();
        api.closeDrawer();
        applyLook();
        api.paintTop();
        api.paintRail();
        api.paintView('page');
        api.paintLaunch(true);
        toast('退出了定制版预览');
    }

    const distField = (t) => {
        const map = { dName: 'name', dSrvName: 'srv', dSrvAddr: 'addr', dNotice: 'notice', dAuthor: 'author' };
        if (!(t.id in map)) return false;
        S.dist[map[t.id]] = t.value;
        saveDist();
        api.paintDistMock();
        return true;
    };

    return {
        on, off, count, applyLook,
        launchLines(i) {
            const out = [];
            if (on('mirror')) out.push('[LeafStarter/INFO]: 下载源：插件「国内镜像加速」加的 3 个镜像也参与测速');
            if (on('fps')) out.push('[帧数记录器/INFO]: javaagent 已加载（安装时你同意了这项高危权限）');
            return out;
        },
        primary() {
            const d = S.drawer;
            if (d.kind === 'pinst') {
                const p = MARKET.find((x) => x.id === d.id);
                const high = p.perms.some((x) => (PERM[x.split(':')[0]] || [])[1] === 'high');
                if (high && !d.ack) return;
                install(d.id);
            }
        },
        exitDistro,
        actions: {
            ptab: (el) => {
                S.ptab = el.dataset.v;
                api.paintView();
            },
            pcat: (el) => {
                S.pcat = el.dataset.v;
                api.paintView();
            },
            'plug-get': (el) => api.openDrawer({ kind: 'pinst', id: el.dataset.v, ack: false }),
            'plug-del': (el) => uninstall(el.dataset.v),
            'plug-check': () => check(),
            'safe-on': () => {
                S.safe = true;
                repaint();
                toast('已进入安全模式，第三方插件暂不加载');
            },
            'safe-off': () => {
                S.safe = false;
                repaint();
                toast('已退出安全模式，插件已恢复加载');
            },
            'dev-reload': () => {
                S.devp.n += 1;
                api.paintView();
                toast('「我的第一个插件」已完成热重载（38 ms）');
            },
            'dev-crash': () => {
                S.devp.err = "TypeError: Cannot read properties of undefined (reading 'mods') · main.js:12";
                api.paintView();
                toast('「我的第一个插件」运行异常并已自动停用，主程序未受影响');
            },
            'dev-fix': () => {
                S.devp.err = null;
                S.devp.n += 1;
                api.paintView();
                toast('已重新启用「我的第一个插件」');
            },
            'pack-doctor': () => {
                const i = api.cur();
                const upd = i.mods.filter((m) => m.update).length;
                toast(`「${i.name}」体检完成：${upd} 个 Mod 可更新，无重复项，${i.mods.some((m) => m.name === 'Glimmer Render') ? '检测到 Glimmer Render 与 Sodium 冲突' : '未发现已知冲突'}`);
            },
            'd-icon': (el) => {
                S.dist.icon = el.dataset.v;
                saveDist();
                api.paintView();
            },
            'd-color': (el) => {
                S.dist.color = el.dataset.v;
                saveDist();
                api.paintView();
            },
            'd-font': (el) => {
                S.dist.font = el.dataset.v;
                saveDist();
                api.paintView();
            },
            'dist-try': () => enterDistro(),
            'dist-exit': () => exitDistro(),
            about: () => api.openDrawer({ kind: 'about' }),
        },
        change(t) {
            if (t.dataset.pon) {
                P().inst[t.dataset.pon].on = t.checked;
                save();
                repaint();
                return true;
            }
            if (t.dataset.poff) {
                P().off[t.dataset.poff] = !t.checked;
                save();
                repaint();
                // 名字先在概念版的名单里找，真程序多出来的几个（常驻服务器、设备同步）从开关旁边的文字拿
                const name = OFFICIAL.find((x) => x.id === t.dataset.poff)?.name || (t.getAttribute('aria-label') || '').replace(/^启用/, '') || '这个功能';
                toast(t.checked ? `已启用「${name}」` : `已关闭「${name}」`);
                return true;
            }
            if (t.id === 'devMode') {
                P().dev = t.checked;
                save();
                api.paintView();
                if (t.checked) toast('已开启开发者模式，支持从本地目录加载并热重载插件');
                return true;
            }
            if (t.id === 'pAck' && S.drawer?.kind === 'pinst') {
                S.drawer.ack = t.checked;
                api.paintDrawer();
                return true;
            }
            if (t.id === 'dPack') {
                S.dist.pack = t.value;
                saveDist();
                api.paintDistMock();
                return true;
            }
            if (t.dataset.dkeep) {
                S.dist.keep[t.dataset.dkeep] = t.checked;
                saveDist();
                api.paintDistMock();
                return true;
            }
            if (t.id === 'dMin') {
                S.dist.minimal = t.checked;
                saveDist();
                api.paintDistMock();
                return true;
            }
            return false;
        },
        input(t) {
            if (t.id === 'plugQ') {
                S.pq = t.value;
                api.paintPlugGrid();
                return true;
            }
            return distField(t);
        },
    };
}
