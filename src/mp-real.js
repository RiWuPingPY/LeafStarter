// 真程序：临时联机（M5）——游戏开了局域网就提示邀请朋友、生成邀请码、用邀请码建实例并直接进。后端在 commands/mp.rs
import { $, toast, esc, ask } from './ui.js';
import { icon } from './icons.js';
import { invoke, listen, R } from './real.js';
import { realMpBody } from './views/server-real.js';

const KIND = { lan: '局域网', ipv6: '公网 IPv6', radmin: 'Radmin VPN', server: '自定义地址', p2p: 'P2P 跨网联机' };
const HOURS = [[0, '长期有效'], [2, '2 小时'], [24, '24 小时'], [168, '7 天']];
const ico = (tone, name) => `<span class="ico ${tone}">${icon(name, 16)}</span>`;
const chip = (cls, text) => `<span class="chip ${cls}">${text}</span>`;
const running = (c, i) => {
    const r = c.RUN.get(i.id);
    return !!r && r.phase !== 'crashed';
};

// 「联机 → 现在一起玩」：没开游戏 → 开了游戏等对局域网开放 → 开了局域网 → 邀请码发出去、看谁进来了
export function mpNow(c) {
    return roomCard(c) + altCard(c);
}

function roomCard(c) {
    const i = c.inst;
    const M = c.R.mp || {};
    const port = M.ports?.[i.id];
    const inv = M.invite?.key === i.id ? M.invite : null;
    const join = `<button type="button" class="btn sm ghost push" data-act="mp-join">${icon('download', 13)}通过邀请码加入</button>`;
    if (inv) return openRoom(c, i, inv, port);
    if (port) {
        return `<section class="card room"><h3>${ico('violet', 'users')}邀请好友联机${chip('ok', '已开放局域网')}${join}</h3>
            <p>已检测到局域网端口 <b class="mono">${port}</b>，生成邀请码发送给好友即可加入。</p>
            <div class="actions"><button type="button" class="btn pri" data-act="mp-invite">${icon('link')}生成邀请码</button>${inviteOpts(c)}</div></section>`;
    }
    if (running(c, i)) {
        return `<section class="card room"><h3>${ico('violet', 'users')}邀请好友联机${chip('ok', '游戏运行中')}${join}</h3>
            <p class="waitline"><i class="dot busy"></i>请在游戏暂停菜单中点击「对局域网开放」</p>
            <div class="actions mp-manual"><input id="mpPort" type="text" inputmode="numeric" placeholder="或手动输入端口号" aria-label="端口"><button type="button" class="btn" data-act="mp-invite">生成邀请码</button></div></section>`;
    }
    const mods = i.loader ? `相同的 ${i.mods.filter((m) => m.on).length} 个 Mod` : '相同的游戏版本';
    return `<section class="card room"><h3>${ico('violet', 'users')}邀请好友联机${chip('', '未开启')}${join}</h3>
        <ol class="how">
            <li><b>进入世界</b><span>启动「${esc(i.name)}」并进入存档</span></li>
            <li><b>开放局域网</b><span>在暂停菜单点击「对局域网开放」，启动器会自动检测端口</span></li>
            <li><b>发送邀请码</b><span>好友粘贴后将自动匹配${mods}并加入世界</span></li>
        </ol>
        <div class="actions"><button type="button" class="btn pri" data-act="launch"${i.installing ? ' disabled' : ''}>${icon('play')}启动游戏</button></div></section>`;
}

// 生成邀请码时的选项：开不开 P2P、有效期
function inviteOpts(c) {
    const M = c.R.mp || {};
    return `<label class="tick" title="支持跨网络直连或中继，首次启用需下载约 30 MB 联机组件"><input type="checkbox" id="mpP2p"${M.p2p !== false ? ' checked' : ''}>跨网 P2P</label>
        <select id="mpHours" aria-label="邀请码有效期">${HOURS.map(([h, t]) => `<option value="${h}"${(M.hours || 0) === h ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
}

function openRoom(c, i, inv, port) {
    const v = inv.invite;
    // 邀请码有两千来字，只把开头当「门牌号」显示，复制的是整串
    const head = inv.code.slice(0, 13);
    const code = [...head].map((ch, k) => `<span style="--k:${k}">${esc(ch)}</span>`).join('') + '<span><i>…</i></span>';
    const players = Object.keys(c.R.mp.players?.[i.id] || {});
    const LD = { fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt' };
    const ver = `${v.mc}${v.loader ? ` · ${LD[v.loader] || v.loader} ${v.lv}` : ''}${v.mods.length ? ` · ${v.mods.length} 个 Mod` : ''}`;
    return `<section class="card room open"><h3>${ico('violet', 'users')}联机房间${chip('ok', `<i class="dot run"></i>${players.length ? `${players.length} 人在线` : '等待加入'}`)}
            <button type="button" class="btn sm ghost push" data-act="mp-join">${icon('download', 13)}通过邀请码加入</button></h3>
        <div class="invite">
            <div class="code mono${inv.fresh ? ' fresh' : ''}" aria-label="邀请码">${code}</div>
            <div class="actions">
                <button type="button" class="btn pri" data-act="mp-copy" data-v="code">${icon('copy')}复制邀请码</button>
                <button type="button" class="btn" data-act="mp-copy" data-v="link">${icon('link')}复制链接</button>
            </div>
        </div>
        <p class="carry">${icon('package', 15)}<span>同步配置：<b>${esc(ver)}</b>${v.cf?.length ? `（${v.cf.length} 个来自 CurseForge）` : ''}${v.miss.length ? `，另有 ${v.miss.length} 个本地 Mod 需手动分享：${esc(v.miss.join('、'))}` : ''}</span></p>
        <div class="friends">${players.length ? players.map((n) => `<div class="friend">${headImg(n)}<span class="tx"><span class="nm">${esc(n)}</span></span><span class="chip ok">在线</span></div>`).join('') : '<div class="friend empty"><i class="dot busy"></i>等待好友使用邀请码加入</div>'}</div>
        <p class="note">${v.et ? `${icon('globe', 13)} P2P 跨网通道已开启${c.R.mp.p2pOff ? '（已关闭）' : ''}` : inv.p2pError ? `P2P 启动失败：${esc(inv.p2pError)}` : '未启用 P2P，仅支持局域网、IPv6 或虚拟局域网直连'}${v.exp ? ` · 有效期至 ${new Date(v.exp).toLocaleString()}` : ''}</p>
        <div class="actions"><span class="note">端口 ${port || v.addrs[0]?.p || ''} · 退出游戏后房间自动关闭</span><span class="sp"></span>
            ${v.et && !c.R.mp.p2pOff ? `<button type="button" class="btn ghost" data-act="mp-close" title="关闭后当前邀请码立即失效">${icon('x', 13)}关闭房间</button>` : ''}
            <button type="button" class="btn ghost" data-act="mp-invite">${icon('refresh', 13)}刷新邀请码</button></div>
        <div class="actions">${inviteOpts(c)}
            <button type="button" class="btn sm ghost" data-act="pack-export" data-v="file" title="方便使用其他启动器的好友导入相同 Mod">${icon('package', 13)}导出整合包</button>
            ${i.loader ? `<button type="button" class="btn sm ghost" data-act="mp-offline" title="安装 Custom LAN 以支持离线账户加入局域网世界">${icon('users', 13)}允许离线加入</button>` : ''}</div>
    </section>`;
}

// 朋友的头像：没有皮肤就用首字母
const headImg = (n) => `<span class="tile" style="--h:${[...n].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 7)}">${esc(n[0] || '?')}</span>`;

function altCard(c) {
    const i = c.inst;
    const M = c.R.mp || {};
    const port = M.ports?.[i.id];
    const hosts = M.hosts;
    const TONE = { ipv6: ['ok', 'zap'], lan: ['sky', 'wifi'], radmin: ['violet', 'link'] };
    const TAG = { ipv6: '直连推荐', lan: '同局域网', radmin: '已连接' };
    const rows = !hosts ? '<div class="addr dim"><span></span><span class="tx"><span class="sb">正在检测可用地址…</span></span></div>'
        : hosts.length ? hosts.map((h) => {
            const [tone, ic] = TONE[h.kind] || ['sky', 'globe'];
            const addr = port ? (h.host.includes(':') ? `[${h.host}]:${port}` : `${h.host}:${port}`) : '';
            return `<div class="addr${addr ? '' : ' dim'}"><span class="ico ${tone}">${icon(ic === 'wifi' ? 'globe' : ic, 16)}</span>
                <span class="tx"><span class="nm">${KIND[h.kind] || h.kind}${chip(h.kind === 'ipv6' ? 'ok' : '', TAG[h.kind] || '')}</span></span>
                ${addr ? `<span class="av mono">${esc(addr)}</span><button type="button" class="iconbtn sm" data-act="mp-copy" data-v="addr" data-a="${esc(addr)}" aria-label="复制地址" title="复制">${icon('copy', 14)}</button>` : '<span class="av note">开放局域网后显示</span>'}
            </div>`;
        }).join('')
            : '<div class="addr dim"><span class="ico">' + icon('alert', 16) + '</span><span class="tx"><span class="nm">未检测到可用直连地址</span></span><span class="av"></span></div>';
    return `<section class="card alt"><h3>${ico('sky', 'globe')}其他启动器加入<button type="button" class="iconbtn sm push" data-act="mp-hosts" aria-label="刷新地址" title="刷新地址">${icon('refresh', 14)}</button></h3>
        <p>将下方地址发送给好友即可连接；如包含 Mod，可导出整合包一并分享。</p>
        <div class="addrs">${rows}</div>
        ${i.loader ? `<div class="actions"><button type="button" class="btn" data-act="pack-export" data-v="file">${icon('package')}导出整合包</button></div>` : ''}
    </section>`;
}

const inst = (key) => esc(key.split('/').slice(1).join('/'));

// 邀请码带的 Mod：从哪装、几个要找房主要
function modLine(inv) {
    const parts = [];
    if (inv.mods.length) parts.push(`${inv.mods.length} 个来自 Modrinth`);
    if (inv.cf?.length) parts.push(`${inv.cf.length} 个来自 CurseForge`);
    if (inv.miss.length) parts.push(`${inv.miss.length} 个需向房主获取（${esc(inv.miss.join('、'))}）`);
    return parts.join('；') || '无 Mod';
}

// 本机能怎么进：一样的实例直接进 > 别的组正好是这套就切过去 > 版本一样的实例里新建一组 Mod（不用重下游戏）
function joinChoices(r) {
    const out = [];
    let pri = true;
    const cls = () => (pri ? ((pri = false), 'btn pri') : 'btn');
    if (r.same.length) {
        out.push(`<button type="button" class="${cls()}" data-act="mj-go" data-v="${esc(r.same[0])}">${icon('play', 13)}使用「${inst(r.same[0])}」加入</button>`);
    }
    for (const g of (r.groups || []).slice(0, 2)) {
        out.push(`<button type="button" class="${cls()}" data-act="mj-group" data-v="${esc(g.key)}" data-g="${esc(g.group)}">${icon('layers', 13)}切换至「${esc(g.name)}」· ${esc(g.groupName)} 组</button>`);
    }
    for (const f of (r.fit || []).slice(0, 2)) {
        out.push(`<button type="button" class="${cls()}" data-act="mj-group" data-v="${esc(f.key)}" data-g="">${icon('plus', 13)}在「${esc(f.name)}」中新建 Mod 组（${f.need ? `需下载 ${f.need} 个` : '已齐备'}${f.have ? `，复用 ${f.have} 个` : ''}）</button>`);
    }
    if (!out.length) return '';
    const tip = r.groups?.length || r.fit?.length ? '复用同版本游戏核心并独立隔离 Mod，联机结束后可随时切回原配置。' : '游戏版本与 Mod 配置完全匹配。';
    return `<div class="actions mj-choices">${out.join('')}</div><p class="note">${tip}</p>`;
}

export function mpJoinDrawer(c) {
    const d = c.S.drawer;
    const r = d.read;
    const dirs = c.DIRS.filter((x) => x.access === 'direct');
    let body = `<label class="field" for="mjCode"><span>邀请码</span><textarea id="mjCode" rows="3" class="mono" placeholder="粘贴 LS1. 开头的邀请码">${esc(d.code || '')}</textarea></label>
        <div class="actions"><button type="button" class="btn" data-act="mj-read"${d.busy ? ' disabled' : ''}>${d.busy ? '正在解析…' : '解析邀请码'}</button></div>`;
    if (d.error) body += `<p class="callout warn">${icon('alert', 14)}<span>${esc(d.error)}</span></p>`;
    if (r) {
        const inv = r.invite;
        const ok = r.reach.filter((x) => x.ok);
        body += `<dl class="facts"><dt>实例</dt><dd>${esc(inv.name)}</dd><dt>版本</dt><dd>${esc(inv.mc)} ${inv.loader ? `${esc(inv.loader)} ${esc(inv.lv)}` : '原版'}</dd><dt>Mod</dt><dd>${modLine(inv)}</dd>
            <dt>连接方式</dt><dd>${r.reach.map((x) => `${x.ok ? '✅' : '✖'} ${esc(KIND[x.kind] || x.kind)} <span class="mono">${esc(x.addr)}</span>`).join('<br>')}</dd></dl>
            ${r.hours >= 24 ? `<p class="callout warn">${icon('alert', 14)}<span>该邀请码生成于 ${r.hours} 小时前，房主可能已关闭房间。</span></p>` : ''}
            ${ok.length ? '' : `<p class="callout warn">${icon('alert', 14)}<span>当前无法连通任何地址，房主可能未开启房间或网络不可达。你仍可先创建实例，稍后再加入。</span></p>`}
            ${joinChoices(r)}
            <label class="field" for="mjDir"><span>安装目录</span><select id="mjDir">${dirs.map((x) => `<option value="${esc(x.id)}"${x.id === d.dir ? ' selected' : ''}>${esc(x.name)} · ${esc(x.path)}</option>`).join('')}</select></label>
            <label class="field" for="mjName"><span>实例名称</span><input id="mjName" type="text" value="${esc(d.name || `${inv.name}（联机）`)}"></label>
            <div class="actions"><button type="button" class="btn ${r.same.length || r.groups?.length || r.fit?.length ? '' : 'pri'}" data-act="mj-build">${icon('download', 13)}创建新实例并加入</button></div>
            ${r.fit?.length ? '<p class="note">创建新实例将重新下载游戏核心，建议优先使用上方已有实例的 Mod 组。</p>' : ''}`;
    }
    return `<section class="drawer" role="dialog" aria-label="通过邀请码加入"><header class="dr-head"><h2>通过邀请码加入</h2><span class="sp"></span><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭">${icon('x')}</button></header><div class="dr-body">${body}</div></section>`;
}

export function createMp(api) {
    const { S } = api;
    R.mp = { hosts: null, ports: {}, invite: null, extra: '', pending: null, players: {} };
    const repaint = () => S.page === 'home' && S.tab === 'servers' && api.paintBody();
    async function hosts() {
        R.mp.hosts = null;
        repaint();
        R.mp.hosts = await invoke('mp_hosts').catch(() => []);
        repaint();
    }
    hosts();
    // 点了邀请链接（leafstarter://join/LS1.…）打开的：直接弹「用邀请码加入」并读出来
    const openLink = (l) => {
        // 分享码链接（leafstarter://share/XXXXX-…）：打开「导入分享码」
        if (/^leafstarter:\/\/share\//i.test(String(l))) return api.shareImport?.(decodeURIComponent(String(l).replace(/^leafstarter:\/\/share\//i, '')));
        const code = decodeURIComponent(String(l).replace(/^leafstarter:\/\/join\//i, ''));
        if (!code.startsWith('LS1.')) return toast('无效的邀请链接');
        api.openDrawer({ kind: 'mpjoin', dir: api.defaultDir(), code });
        requestAnimationFrame(() => actions['mj-read']());
    };
    setTimeout(() => invoke('mp_take_link').then((l) => l && openLink(l)).catch(() => {}), 600);
    listen('deep-link', (e) => {
        invoke('mp_take_link').catch(() => {});
        openLink(e.payload);
    });
    // 游戏开了局域网：记下端口，右下角问一句
    listen('lan-open', (e) => {
        const { key, port } = e.payload;
        if (api.plugOff?.('mp') || R.mp.ports[key] === port) return;
        R.mp.ports[key] = port;
        const i = api.byId(key);
        toast(`「${i?.name || '游戏'}」已开放局域网（端口 ${port}）`, { ms: 15000, action: { label: '生成邀请码', run: () => {
            if (i) api.selectGo(i.id);
            api.setTab('servers');
            requestAnimationFrame(() => actions['mp-invite']());
        } } });
        repaint();
    });
    // 朋友进出：开了局域网以后，游戏日志里的 joined / left the game
    listen('lan-player', (e) => {
        const { key, name, joined } = e.payload;
        if (!R.mp.ports[key]) return;
        const p = (R.mp.players[key] ||= {});
        if (joined) {
            if (p[name]) return;
            p[name] = Date.now();
            toast(`${name} 加入了房间`);
        } else delete p[name];
        repaint();
    });
    // 游戏关了：房间跟着没了
    listen('launch-state', (e) => {
        const { key, phase } = e.payload;
        if (!['exited', 'crashed', 'failed'].includes(phase)) return;
        delete R.mp.ports[key];
        delete R.mp.players[key];
        if (R.mp.invite?.key === key) {
            if (R.mp.invite.invite?.et) invoke('mp_p2p_stop', { key, room: null }).catch(() => {});
            R.mp.invite = null;
        }
        if (R.mp.joined?.key === key) {
            invoke('mp_p2p_stop', { key: null, room: R.mp.joined.room }).catch(() => {});
            R.mp.joined = null;
        }
        repaint();
    });
    // 联机进不去：后端从日志里认出了原因
    listen('mp-hint', (e) => {
        const i = api.byId(e.payload.key);
        toast(`${i ? `「${i.name}」` : ''}${e.payload.text}`, { ms: 15000 });
    });
    // 照邀请码建的实例装好了：直接进
    listen('task-update', (e) => {
        const p = R.mp.pending;
        if (!p || e.payload.id !== p.task || e.payload.state === 'running') return;
        R.mp.pending = null;
        if (e.payload.state !== 'done') return;
        setTimeout(() => {
            const i = api.byId(p.key);
            if (i) {
                api.selectGo(i.id);
                go(i, p.addr, p.code);
            } else toast('联机实例已就绪，请在左侧列表选择启动');
        }, 2500);
    });
    // 进朋友的世界：直连地址直接进；P2P 先起 EasyTier、等转发通了再进
    async function go(i, addr, code) {
        if (addr !== 'p2p') return api.launchJoin(i, addr);
        toast('正在通过 P2P 连接房主（预计 45 秒内）…', { ms: 6000 });
        try {
            const r = await invoke('mp_p2p_join', { code });
            R.mp.joined = { key: i.id, room: r.room };
            api.launchJoin(i, r.addr);
        } catch (e) {
            toast(String(e), { ms: 12000 });
        }
    }
    const actions = {
        'mp-hosts': () => hosts(),
        'mp-invite': async () => {
            const i = api.cur();
            const port = Number($('#mpPort')?.value || R.mp.ports[i.id]);
            if (!port || port < 1024 || port > 65535) return toast('请先在游戏中开放局域网，或输入有效端口号');
            R.mp.ports[i.id] = port;
            if ($('#mpP2p')) R.mp.p2p = $('#mpP2p').checked;
            if ($('#mpHours')) R.mp.hours = Number($('#mpHours').value) || 0;
            const p2p = R.mp.p2p !== false;
            if (p2p) toast('正在创建 P2P 联机房间…', { ms: 4000 });
            try {
                const r = await invoke('mp_invite', { dir: i.dir, name: i.name, port, extra: R.mp.extra || null, p2p, hours: R.mp.hours || null });
                R.mp.p2pOff = false;
                if (r.p2pError) toast(`P2P 通道启动失败，邀请码仅含直连地址：${r.p2pError}`, { ms: 9000 });
                // fresh：邀请码头几个字落下来的动画只播这一次
                R.mp.invite = { key: i.id, ...r, fresh: true };
                repaint();
                R.mp.invite.fresh = false;
                navigator.clipboard.writeText(r.code).then(() => toast('邀请码已复制'), () => {});
            } catch (e) {
                toast(String(e), { ms: 8000 });
            }
        },
        // 关掉 P2P 房间：这个邀请码就进不来了（已经在玩的朋友会掉线）
        'mp-close': async () => {
            const i = api.cur();
            if (!(await ask('确定关闭 P2P 联机房间吗？在线好友将断开连接，当前邀请码也会失效。'))) return;
            await invoke('mp_p2p_stop', { key: i.id, room: null });
            R.mp.p2pOff = true;
            repaint();
        },
        // 朋友用离线账户：给主人的实例装 Custom LAN（开局域网时能关正版验证）
        'mp-offline': async () => {
            const i = api.cur();
            if (!(await ask(`为「${i.name}」安装 Custom LAN？\n安装并重启游戏后，可在「对局域网开放」界面关闭正版验证，以允许离线账户加入。`))) return;
            try {
                const plan = await invoke('content_plan', { dir: i.dir, name: i.name, kind: 'mod', project: 'custom-lan', version: null, source: 'modrinth' });
                await invoke('content_install', { dir: i.dir, name: i.name, kind: 'mod', items: plan.items || plan });
                toast('正在安装 Custom LAN，完成后请重启游戏', { ms: 6000 });
            } catch (e) {
                toast(`安装失败：${e}`, { ms: 8000 });
            }
        },
        'mp-copy': (el) => {
            const v = R.mp.invite;
            const k = el.dataset.v;
            const text = k === 'addr' ? el.dataset.a : !v ? '' : k === 'link' ? `leafstarter://join/${v.code}` : v.code;
            if (!text) return;
            navigator.clipboard.writeText(text).then(() => toast(k === 'addr' ? '地址已复制' : '已复制'), () => toast('复制失败，请重试'));
        },
        // 「现在一起玩 / 常驻服务器」：指示条滑过去，只换下面的内容
        'mp-mode': (el) => {
            S.mpMode = el.dataset.v;
            api.save?.();
            const m = $('.modes');
            const body = $('#mpBody');
            if (!m || !body) return api.paintBody();
            m.dataset.on = S.mpMode;
            m.querySelectorAll('.mode').forEach((b) => {
                const on = b.dataset.v === S.mpMode;
                b.classList.toggle('on', on);
                b.setAttribute('aria-selected', on);
            });
            body.innerHTML = realMpBody(api.ctx(), S.mpMode);
            body.classList.remove('swap');
            void body.offsetWidth;
            body.classList.add('swap');
        },
        'mp-join': () => api.openDrawer({ kind: 'mpjoin', dir: api.defaultDir() }),
        'mj-read': async () => {
            const d = S.drawer;
            d.code = $('#mjCode')?.value.trim();
            if (!d.code) return toast('请先粘贴邀请码');
            d.busy = true;
            d.error = '';
            d.read = null;
            api.paintDrawer();
            try {
                d.read = await invoke('mp_invite_read', { code: d.code });
            } catch (e) {
                d.error = String(e);
            }
            d.busy = false;
            api.paintDrawer();
        },
        'mj-go': async (el) => {
            const d = S.drawer;
            const i = api.byId(el.dataset.v);
            const addr = d.read.reach.find((x) => x.ok)?.addr || d.read.reach[0]?.addr;
            api.closeDrawer();
            if (i) {
                api.selectGo(i.id);
                go(i, addr, d.code);
            }
        },
        'mj-group': async (el) => {
            const d = S.drawer;
            const i = api.byId(el.dataset.v);
            if (!i) return toast('未找到该实例，请尝试重新扫描');
            try {
                const task = await invoke('mp_join_group', { code: d.code, dir: i.dir, name: i.name, group: el.dataset.g || null });
                R.mp.pending = { task, key: i.id, addr: d.read.reach.find((x) => x.ok)?.addr || d.read.reach[0]?.addr, code: d.code };
                api.closeDrawer();
                toast(el.dataset.g ? '切换 Mod 组后将自动启动并加入房间' : '正在下载联机 Mod，完成后将自动启动加入，进度见「任务」页', { ms: 7000 });
            } catch (e) {
                toast(String(e), { ms: 7000 });
            }
        },
        'mj-build': async () => {
            const d = S.drawer;
            const dir = $('#mjDir')?.value;
            const name = $('#mjName')?.value.trim();
            if (!dir || !name) return toast('请选择安装目录并填写实例名称');
            try {
                const task = await invoke('mp_join_build', { code: d.code, dir, name });
                R.mp.pending = { task, key: `${dir}/${name}`, addr: d.read.reach.find((x) => x.ok)?.addr || d.read.reach[0]?.addr, code: d.code };
                api.closeDrawer();
                toast('正在创建联机实例，完成后将自动启动加入，进度见「任务」页', { ms: 7000 });
            } catch (e) {
                toast(String(e), { ms: 7000 });
            }
        },
    };
    return { actions };
}
