// 真程序：常驻服务器（M10）的动作和事件。界面在 views/server-real.js，后端在 src-tauri/src/server
import { $, toast, ask } from './ui.js';
import { invoke, listen, R } from './real.js';
import { STEPS, srvWorldPop } from './views/server-real.js';

export function createServers(api) {
    const { S } = api;
    R.srv = { list: [], loaded: false, status: new Map(), steps: new Map() };
    const onTab = () => S.page === 'home' && S.tab === 'servers';
    const repaint = () => onTab() && api.paintBody();
    const byId = (id) => R.srv.list.find((x) => x.id === id);
    const val = (sel) => $(sel)?.value ?? '';
    const fail = (e) => toast(String(e), { ms: 7000 });

    async function load() {
        R.srv.list = await invoke('server_list').catch(() => R.srv.list);
        R.srv.loaded = true;
        repaint();
    }

    async function status(id) {
        R.srv.status.set(id, { loading: true });
        repaint();
        try {
            R.srv.status.set(id, await invoke('server_status', { id }));
        } catch (e) {
            R.srv.status.set(id, { error: String(e) });
        }
        repaint();
    }

    // 进到「联机」标签：查一下这个实例的服务器状态
    function enter() {
        const i = api.cur();
        if (!i) return;
        for (const s of R.srv.list.filter((x) => x.inst === i.id)) {
            if ((s.kind !== 'ssh' || s.setup) && !R.srv.status.get(s.id)) status(s.id);
        }
    }

    listen('server-step', (e) => {
        const p = e.payload;
        const m = R.srv.steps.get(p.id) || {};
        m[p.step] = { state: p.state, out: p.out };
        R.srv.steps.set(p.id, m);
        if (p.state === 'fail' || (p.state === 'done' && p.step === 'start')) load().then(() => p.state === 'done' && status(p.id));
        else repaint();
    });
    listen('servers-changed', () => load());
    load().then(() => onTab() && enter());

    // 加服务器面板：重画之前把已经填的记下来
    const keepAdd = () => {
        const d = S.drawer;
        if (!d) return;
        d.host = val('#saHost') || d.host;
        d.user = val('#saUser') || d.user;
        d.port = val('#saPort') || d.port;
        d.name = val('#saName') || d.name;
    };

    const actions = {
        'srv-add': () => api.openDrawer({ kind: 'srvadd', mode: 'pw' }),
        'sa-mode': (el) => {
            keepAdd();
            S.drawer.mode = el.dataset.v;
            api.paintDrawer();
        },
        'sa-go': async () => {
            keepAdd();
            const d = S.drawer;
            const i = api.cur();
            const form = { name: d.name || '', host: (d.host || '').trim(), sshPort: Number(d.port) || 22, user: d.user || 'root', password: d.mode === 'pw' ? val('#saPass') : null, keyText: d.mode === 'key' ? d.keyText || null : null, inst: i.id };
            if (!form.host) return toast('请输入服务器 IP');
            d.state = 'busy';
            d.error = '';
            api.paintDrawer();
            try {
                const v = await invoke('server_add_ssh', { form });
                api.closeDrawer();
                await load();
                toast(`已连接「${v.name}」，SSH 密钥已配置，点击「开始部署」即可开服`, { ms: 7000 });
            } catch (e) {
                d.state = '';
                d.error = String(e);
                api.paintDrawer();
            }
        },
        'panel-add': () => api.openDrawer({ kind: 'paneladd', pk: 'mcsm' }),
        'pa-kind': (el) => {
            S.drawer.base = val('#paBase');
            S.drawer.pk = el.dataset.v;
            S.drawer.list = null;
            S.drawer.pick = null;
            api.paintDrawer();
        },
        'pa-probe': async () => {
            const d = S.drawer;
            d.base = val('#paBase').trim();
            d.key = val('#paKey').trim() || d.key;
            if (!d.base || !d.key) return toast('请输入面板地址与 API Key');
            d.state = 'busy';
            d.error = '';
            api.paintDrawer();
            try {
                d.list = await invoke('panel_probe', { kind: d.pk, base: d.base, key: d.key });
                d.pick = d.list.length === 1 ? 0 : null;
            } catch (e) {
                d.error = String(e);
            }
            d.state = '';
            api.paintDrawer();
        },
        'pa-pick': (el) => {
            S.drawer.addr = val('#paAddr') || S.drawer.addr;
            S.drawer.pick = Number(el.dataset.v);
            api.paintDrawer();
        },
        'pa-go': async () => {
            const d = S.drawer;
            const x = d.list?.[d.pick];
            if (!x) return;
            const addr = val('#paAddr').trim();
            if (!addr) return toast('请输入游戏连接地址');
            try {
                await invoke('panel_add', { form: { kind: d.pk, base: d.base, key: d.key, panelInst: x.id, panelDaemon: x.daemon, name: x.name || '面板服', inst: api.cur().id, address: addr } });
                api.closeDrawer();
                await load();
                enter();
                toast('服务器已添加');
            } catch (e) {
                d.error = String(e);
                api.paintDrawer();
            }
        },
        'srv-setup': async (el) => {
            const id = el.dataset.id;
            R.srv.steps.set(id, {});
            try {
                await invoke('server_setup', { id, only: null });
                if (S.drawer?.kind === 'srvcfg') api.closeDrawer();
                toast('开始部署服务器，安装服务端可能需要数分钟');
            } catch (e) {
                fail(e);
            }
            repaint();
        },
        'srv-ai': (el) => {
            const s = byId(el.dataset.id);
            if (!s?.failed) return;
            const title = STEPS.find((x) => x[0] === s.failed[0])?.[1] || s.failed[0];
            api.agent?.ask?.(`我在部署服务器「${s.name}」（${s.mc} ${s.loader || '原版'}）时，「${title}」步骤失败。日志末尾如下：\n\n${s.failed[1].split('\n').slice(-30).join('\n')}\n\n请帮我分析原因并给出修复方案。`);
        },
        'srv-power': async (el) => {
            const { id, v } = el.dataset;
            if (v === 'stop' && !(await ask('确定停止服务器吗？当前在线玩家将断开连接。'))) return;
            el.disabled = true;
            try {
                toast(await invoke('server_power', { id, action: v }));
            } catch (e) {
                fail(e);
            }
            setTimeout(() => status(id), v === 'stop' ? 500 : 4000);
        },
        'srv-status': (el) => status(el.dataset.id),
        'srv-console': async (el) => {
            api.openDrawer({ kind: 'srvcon', id: el.dataset.id, out: [] });
            actions['srv-log'](el);
        },
        'srv-log': async (el) => {
            const d = S.drawer;
            try {
                d.log = (await invoke('server_log', { id: el.dataset.id, lines: 300 })) || '（暂无日志）';
            } catch (e) {
                d.log = String(e);
            }
            if (S.drawer === d) {
                api.paintDrawer();
                const l = $('#srvLog');
                if (l) l.scrollTop = l.scrollHeight;
            }
        },
        'srv-send': async () => {
            const d = S.drawer;
            const cmd = val('#srvCmd').trim();
            if (!cmd) return;
            let r;
            try {
                r = await invoke('server_cmd', { id: d.id, command: cmd });
            } catch (e) {
                r = String(e);
            }
            d.out.push([cmd, r]);
            api.paintDrawer();
            $('#srvCmd')?.focus();
        },
        'srv-sync': async (el) => {
            const s = byId(el.dataset.id);
            try {
                if (s.kind === 'ssh') await invoke('server_setup', { id: s.id, only: ['mods'] });
                else await invoke('panel_sync_mods', { id: s.id });
                toast('正在同步服务端 Mod，进度见「任务」页，完成后需重启服务器生效');
            } catch (e) {
                fail(e);
            }
        },
        'srv-backup': async (el) => {
            el.disabled = true;
            try {
                toast(await invoke('server_backup', { id: el.dataset.id }));
            } catch (e) {
                fail(e);
            }
            el.disabled = false;
        },
        'srv-world': (el) => {
            const s = byId(el.dataset.id);
            if (s) api.openPop(el, srvWorldPop(api.ctx(), s), 'above');
        },
        'srv-down': async (el) => {
            api.closePop();
            try {
                await invoke('server_world_down', { id: el.dataset.id });
                toast('正在下载服务端存档，进度见「任务」页');
            } catch (e) {
                fail(e);
            }
        },
        'srv-up': async (el) => {
            api.closePop();
            if (!(await ask('确定将此存档上传为服务器存档吗？原服务端存档将自动备份并重启服务器。'))) return;
            try {
                await invoke('server_world_up', { id: el.dataset.id, world: el.dataset.v });
                toast('正在上传存档，进度见「任务」页');
            } catch (e) {
                fail(e);
            }
        },
        'srv-cfg': (el) => api.openDrawer({ kind: 'srvcfg', id: el.dataset.id, prov: 'aliyun' }),
        'sc-save': async () => {
            const d = S.drawer;
            const s = byId(d.id);
            const patch = { name: val('#scName') };
            if (s.kind === 'ssh') {
                Object.assign(patch, { memMb: Number(val('#scMem')) || 0, port: Number(val('#scPort')) || 25565, online: !!$('#scOnline')?.checked, motd: val('#scMotd'), whitelist: val('#scWl').split('\n') });
            }
            try {
                await invoke('server_set', { id: d.id, patch });
                await load();
                api.paintDrawer();
                toast(s.setup ? '已保存，点击「重新部署」后生效' : '已保存');
            } catch (e) {
                fail(e);
            }
        },
        'fw-prov': (el) => {
            S.drawer.prov = el.dataset.v;
            api.paintDrawer();
        },
        'srv-fw': async (el) => {
            const ak = val('#fwAk').trim();
            const sk = val('#fwSk').trim();
            if (!ak || !sk) return toast('请完整填写密钥信息');
            el.disabled = true;
            try {
                toast(await invoke('server_firewall', { id: el.dataset.id, provider: S.drawer.prov || 'aliyun', ak, sk }), { ms: 7000 });
                const a = $('#fwAk');
                const b = $('#fwSk');
                if (a) a.value = '';
                if (b) b.value = '';
            } catch (e) {
                fail(e);
            }
            el.disabled = false;
        },
        'srv-harden': async (el) => {
            if (!(await ask('确定禁用该服务器的密码登录吗？禁用后仅允许使用 SSH 密钥连接。'))) return;
            try {
                toast(await invoke('server_harden', { id: el.dataset.id }));
            } catch (e) {
                fail(e);
            }
        },
        'srv-retrust': async (el) => {
            if (!(await ask('仅在重装服务器系统后需要重新信任主机指纹，确定继续吗？'))) return;
            try {
                const fp = await invoke('server_retrust', { id: el.dataset.id });
                await load();
                api.paintDrawer();
                toast(`已更新主机指纹：${fp}`);
            } catch (e) {
                fail(e);
            }
        },
        'srv-del': async (el) => {
            const s = byId(el.dataset.id);
            if (!s || !(await ask(`确定从启动器移除「${s.name}」吗？云服务器上的数据不会被删除。`))) return;
            await invoke('server_remove', { id: s.id }).catch(fail);
            api.closeDrawer();
            await load();
        },
        'srv-copy': (el) => navigator.clipboard.writeText(el.dataset.v).then(() => toast('已复制'), () => toast('复制失败')),
    };

    return {
        enter,
        load,
        actions,
        // 选密钥文件：读成文本放在面板状态里（不落盘）
        change(t) {
            if (t.id === 'saKey' && t.files?.[0]) {
                const f = t.files[0];
                if (f.size > 64 * 1024) {
                    toast('文件过大，请选择有效的 SSH 密钥文件');
                    return true;
                }
                f.text().then((txt) => {
                    keepAdd();
                    S.drawer.keyText = txt;
                    S.drawer.keyName = f.name;
                    api.paintDrawer();
                });
                return true;
            }
            return false;
        },
        keydown(e) {
            if (e.key === 'Enter' && e.target.id === 'srvCmd') {
                e.preventDefault();
                actions['srv-send']();
                return true;
            }
            return false;
        },
    };
}
