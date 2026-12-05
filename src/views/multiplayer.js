// 联机标签：「现在一起玩」（临时联机）和「常驻服务器」，以及开服、导入两个侧边面板。只出 HTML，事件在 mp.js 里接
import { esc, head } from '../ui.js';
import { icon } from '../icons.js';

const ico = (tone, name) => `<span class="ico ${tone}">${icon(name, 16)}</span>`;
const chip = (cls, ic, text) => `<span class="chip ${cls}">${ic ? icon(ic, 13) : ''}${esc(text)}</span>`;
const segH = (k, list, cur) => `<div class="seg" role="group">${list.map(([v, t]) => `<button type="button" data-act="hf-seg" data-k="${k}" data-v="${v}" class="${cur === v ? 'on' : ''}" aria-pressed="${cur === v}">${t}</button>`).join('')}</div>`;

export const onMods = (i) => i.mods.filter((m) => m.on);
export const serverMods = (i) => onMods(i).filter((m) => !m.client);
export const clientMods = (i) => onMods(i).filter((m) => m.client);
const newest = (i) => [...i.worlds].sort((a, b) => b.last - a.last)[0];
const modsText = (i) => (i.loader ? `同样的 ${onMods(i).length} 个 Mod` : '同样的版本');

export function mpView(c) {
    const mode = c.S.mpMode === 'host' ? 'host' : 'now';
    return `<div class="modes" data-on="${mode}" role="tablist" aria-label="联机方式">
        <i class="mode-ind" aria-hidden="true"></i>
        ${modeBtn(mode, 'now', 'users', '即时联机', '由房主开启世界，好友免费加入')}
        ${modeBtn(mode, 'host', 'server', '常驻服务器', '24 小时在线，好友随时可玩')}
    </div>
    <div class="mp-body" id="mpBody">${mpBody(c)}</div>`;
}

const modeBtn = (cur, v, ic, t, s) => `<button type="button" role="tab" class="mode${cur === v ? ' on' : ''}" data-act="mp-mode" data-v="${v}" aria-selected="${cur === v}">
    <span class="mode-ic">${icon(ic, 20)}</span><span class="tx"><span class="nm">${t}</span><span class="sb">${s}</span></span></button>`;

export function mpBody(c) {
    return c.S.mpMode === 'host' ? hostView(c) : roomCard(c) + altCard(c);
}

// ---------- 现在一起玩 ----------
export function roomCard(c) {
    const i = c.inst;
    const room = i.room;
    const r = c.RUN.get(i.id);
    if (room?.phase === 'open') return openRoom(i, room);
    if (room?.phase === 'route') {
        return `<section class="card room" id="roomCard">
            <h3>${ico('violet', 'users')}正在创建房间${chip('acc', 'zap', '智能选路')}</h3>
            <ol class="route">${room.steps.map((s) => `<li class="${s.done ? 'done' : s.run ? 'run' : ''}"><span class="sic">${s.done ? icon('check', 13) : ''}</span><span class="tx"><span class="nm">${esc(s.t)}</span><span class="sb">${s.done ? esc(s.sub) : '&nbsp;'}</span></span></li>`).join('')}</ol>
        </section>`;
    }
    if (r?.phase === 'running') {
        const body = room?.phase === 'lan'
            ? `<p>已检测到局域网端口（<b class="mono">${room.port}</b>），创建房间即可邀请好友加入。</p>
               <div class="actions"><button type="button" class="btn pri" data-act="mp-open">${icon('users')}创建房间</button></div>`
            : room?.phase === 'wait'
                ? `<p class="waitline"><i class="dot busy"></i>请在游戏暂停菜单中点击「对局域网开放」，启动器将自动识别端口。</p>`
                : `<p>请在游戏暂停菜单中点击「对局域网开放」，启动器会自动检测端口并提示邀请。</p>
                   <div class="actions"><button type="button" class="btn pri" data-act="mp-lan">${icon('users')}已开放局域网</button></div>`;
        return `<section class="card room" id="roomCard"><h3>${ico('violet', 'users')}邀请好友联机${chip('ok', 'play', '游戏运行中')}</h3>${body}</section>`;
    }
    const busy = !!r || i.installing;
    return `<section class="card room" id="roomCard">
        <h3>${ico('violet', 'users')}邀请好友联机${chip('', '', '未开启')}</h3>
        <ol class="how">
            <li><b>进入世界</b><span>启动「${esc(i.name)}」并进入存档</span></li>
            <li><b>开放局域网</b><span>在暂停菜单点击「对局域网开放」，启动器将自动检测端口</span></li>
            <li><b>发送邀请码</b><span>好友打开后自动同步${modsText(i)}并直接加入</span></li>
        </ol>
        <div class="actions"><button type="button" class="btn pri" data-act="mp-start" id="mpStart"${busy ? ' disabled' : ''}>${icon('play')}启动游戏并开房</button></div>
    </section>`;
}

function openRoom(i, room) {
    // 邀请码第一次出现时一个字一个字落下来；之后重画不再播
    const code = [...room.code].map((ch, k) => `<span style="--k:${k}">${ch === '-' ? '<i>-</i>' : esc(ch)}</span>`).join('');
    const ver = `${i.mc} · ${i.loader ? `${i.loader} ${i.loaderVer} · ${onMods(i).length} 个 Mod` : '原版'}`;
    return `<section class="card room open" id="roomCard">
        <h3>${ico('violet', 'users')}联机房间<span class="chip ok" id="roomLive"><i class="dot run"></i>${liveText(room)}</span>
            <span class="push chip acc" title="优先直连，无法直连时自动经中继转发">${icon('zap', 13)}P2P · ${esc(room.route)} · ${room.ping} ms</span></h3>
        <div class="invite">
            <div class="code mono${room.fresh ? ' fresh' : ''}" aria-label="邀请码 ${esc(room.code)}">${code}</div>
            <div class="actions">
                <button type="button" class="btn pri" data-act="mp-copy" data-v="${esc(room.code)}">${icon('copy')}复制邀请码</button>
                <button type="button" class="btn" data-act="mp-copy" data-v="leafstarter://join/${esc(room.code)}">${icon('link')}复制链接</button>
                <button type="button" class="btn" data-act="mp-qr">${icon('qr')}二维码</button>
            </div>
        </div>
        <p class="carry">${icon('package', 15)}<span>邀请码包含实例配置：<b>${esc(ver)}</b>。好友使用 LeafStarter 加入时将自动同步相同环境。</span></p>
        <div class="friends" id="friends">${friendRows(room)}</div>
        <div class="actions"><span class="note">端口 ${room.port} · 邀请码 2 小时内有效，关闭房间后立即失效</span><span class="sp"></span><button type="button" class="btn ghost danger" data-act="mp-close">${icon('x')}关闭房间</button></div>
    </section>`;
}

export const liveText = (room) => (room.friends.length ? `${room.friends.length} 人在线` : '等待加入');

export function friendRows(room) {
    if (!room.friends.length) return '<div class="friend empty"><i class="dot busy"></i>等待好友使用邀请码加入</div>';
    return room.friends.map((f) => `<div class="friend" data-row="${f.id}">${head(f.face, 30)}
        <span class="tx"><span class="nm">${esc(f.name)}</span><span class="sb">${esc(f.via)}</span></span>
        <span class="chip ${f.ping < 60 ? 'ok' : 'warn'}">${esc(f.route)} · ${f.ping} ms</span></div>`).join('');
}

function altCard(c) {
    const i = c.inst;
    const room = i.room?.phase === 'open' ? i.room : null;
    const sak = c.S.sakura;
    const later = '<span class="note nowrap">开启房间后显示</span>';
    const row = (tone, ic, name, tag, addr, note, extra) => `<div class="addr${addr ? '' : ' dim'}">
        <span class="ico ${tone}">${icon(ic, 16)}</span>
        <span class="tx"><span class="nm">${name}${tag}</span><span class="sb">${note}</span></span>
        ${addr ? `<span class="av mono">${esc(addr)}</span><button type="button" class="iconbtn sm" data-act="mp-copy" data-v="${esc(addr)}" aria-label="复制地址" title="复制">${icon('copy', 14)}</button>` : `<span class="av">${extra}</span>`}
    </div>`;
    const sakExtra = sak === true ? later : sak === 'busy' ? '<button type="button" class="btn sm" disabled>连接中…</button>' : '<button type="button" class="btn sm" data-act="mp-sakura">连接 Sakura Frp</button>';
    return `<section class="card alt">
        <h3>${ico('sky', 'globe')}其他启动器加入</h3>
        <p>将下方地址分享给好友即可连接；如包含 Mod，可导出整合包一并发送。</p>
        <div class="addrs">
            ${row('ok', 'zap', 'IPv6 直连', chip('ok', '', '低延迟'), room ? `[2408:8256:3a81:1c0::4c1a]:${room.port}` : '', '已检测到公网 IPv6，双方均支持时可点对点直连', later)}
            ${row('amber', 'cloud', 'Sakura Frp 穿透', chip('', '', '第三方隧道'), room && sak === true ? 'frp-hz.example.net:35612' : '', sak === true ? '已启用内网穿透隧道，带宽限额以 Sakura Frp 账户为准' : '绑定 Sakura Frp 账号以自动创建穿透隧道', sakExtra)}
            ${row('violet', 'link', 'Radmin VPN', chip('', '', '已检测到'), room ? `26.18.40.7:${room.port}` : '', '已检测到本地 Radmin VPN 虚拟局域网地址', later)}
        </div>
        <div class="actions"><button type="button" class="btn" data-act="export">${icon('package')}导出整合包（.mrpack）</button><span class="note">支持导入至其他主流启动器</span></div>
    </section>`;
}

// ---------- 常驻服务器 ----------
function hostView(c) {
    const i = c.inst;
    const top = i.srv ? (i.srv.phase === 'setup' ? setupCard(c, i) : srvCard(i)) : `<div class="grid2">${cloudCard(i)}${importCard()}</div>`;
    return `${top}
    <div class="toolbar"><h2 class="sh">服务器列表</h2><span class="note">点击「进入」自动启动游戏并连接服务器</span><span class="sp"></span><button type="button" class="btn" data-act="servers-ping">${icon('refresh')}刷新</button></div>
    <div class="rows" id="srvRows">${serverRows(c)}</div>`;
}

function cloudCard(i) {
    const n = onMods(i).length;
    const spec = !i.loader ? '2 核 2G' : n > 60 ? '4 核 8G' : '2 核 4G';
    return `<section class="card">
        <h3>${ico('violet', 'cloud')}云服务器一键部署</h3>
        <p>当前实例（${i.loader ? `${n} 个 Mod` : '原版'}）推荐 <b>${spec}</b> 轻量服务器。连接服务器后，启动器将自动完成环境配置与开服。</p>
        <p class="note">建议选择距离玩家较近的地域节点。</p>
        <div class="actions">
            <button type="button" class="btn pri" data-act="host-wizard">${icon('server')}连接已有主机</button>
            <button type="button" class="btn" data-act="host-buy" data-v="阿里云">阿里云轻量</button>
            <button type="button" class="btn" data-act="host-buy" data-v="腾讯云">腾讯云轻量</button>
        </div>
    </section>`;
}

function importCard() {
    return `<section class="card">
        <h3>${ico('sky', 'upload')}导入已有服务器</h3>
        <p>接入现有服务器，统一进行启停控制、控制台管理、存档备份与 Mod 同步。</p>
        <div class="actions">
            <button type="button" class="btn" data-act="host-import" data-v="addr">仅添加地址</button>
            <button type="button" class="btn" data-act="host-import" data-v="ssh">${icon('terminal')}SSH 连接</button>
            <button type="button" class="btn" data-act="host-import" data-v="panel">MCSManager / 翼龙面板</button>
        </div>
    </section>`;
}

function setupCard(c, i) {
    const s = i.srv;
    const done = s.steps.filter((x) => x.state === 'done').length;
    const failed = s.steps.find((x) => x.state === 'fail');
    const pct = Math.round((done / s.steps.length) * 100);
    return `<section class="card setup${failed ? ' failed' : ''}" id="setupCard">
        <h3>${ico(failed ? 'amber' : 'violet', 'terminal')}自动部署进度${chip(failed ? 'warn' : 'acc', failed ? 'alert' : 'zap', failed ? `第 ${s.steps.indexOf(failed) + 1} 步失败` : `${done} / ${s.steps.length}`)}<span class="push mono sb">${esc(s.ip)} · ${esc(s.cloud)}</span></h3>
        <span class="bar${failed ? '' : ' live'}"><i style="--p:${pct}%"></i></span>
        <ol class="steps">${s.steps.map((x, k) => stepRow(x, k, s.open === k)).join('')}</ol>
        ${failed ? `<div class="stuck">
            <p><b>${esc(failed.err)}</b>${esc(failed.why)}</p>
            <div class="actions">
                <button type="button" class="btn pri" data-act="host-ai">${icon('sparkles')}AI 诊断${c.aiReady() ? '' : '（需配置 AI 源）'}</button>
                <button type="button" class="btn" data-act="host-retry">${icon('refresh')}重试此步骤</button>
                <button type="button" class="btn ghost" data-act="host-manual" aria-expanded="${!!s.manual}">手动处理说明</button>
            </div>
            ${s.manual ? '<p class="note">请将服务器上的 <span class="mono">/etc/apt/sources.list</span> 更换为国内镜像源后点击「重试此步骤」，已完成步骤将自动跳过。</p>' : ''}
        </div>` : '<p class="note">部署支持断点续传，点击任意步骤可展开详细输出。</p>'}
    </section>`;
}

function stepRow(x, k, open) {
    const sic = x.state === 'done' ? icon('check', 13) : x.state === 'fail' ? icon('x', 13) : x.state === 'run' ? '' : k + 1;
    const cmd = (x.cmd || []).map((l) => `<span class="p">$</span> ${esc(l)}`).join('\n');
    const out = (x.out || []).map((l) => `<span class="o">${esc(l)}</span>`).join('\n');
    return `<li class="step ${x.state}${open ? ' open' : ''}">
        <button type="button" class="step-h" data-act="step-tog" data-k="${k}" aria-expanded="${open}">
            <span class="sic">${sic}</span>
            <span class="tx"><span class="nm">${esc(x.t)}</span>${x.sub ? `<span class="sb">${esc(x.sub)}</span>` : ''}</span>
            ${x.dur ? `<span class="sb mono">${x.dur}</span>` : ''}
        </button>
        ${open ? `<pre class="cmdbox">${cmd}${cmd && out ? '\n' : ''}${out}</pre>` : ''}
    </li>`;
}

const stat = (k, v, p) => `<div class="stat"><span class="k">${k}</span><b class="mono">${esc(v)}</b>${p != null ? `<span class="bar"><i style="--p:${p}%"></i></span>` : ''}</div>`;

function srvCard(i) {
    const s = i.srv;
    return `<section class="card srv" id="srvCard">
        <h3>${ico('ok', 'server')}${esc(s.title)}${chip('ok', '', '运行中')}<span class="push mono sb">${esc(s.ip)}:25565</span></h3>
        <div class="stats">${stat('在线', `${s.online} / 20`)}${stat('TPS', '20.0')}${stat('内存', '1.9 / 4 GB', 47)}${stat('下次备份', s.backup ? '今天 04:00' : '未启用')}</div>
        <dl class="facts">
            <dt>主机配置</dt><dd>${esc(s.machine)}</dd>
            <dt>服务端</dt><dd>${esc(s.soft)}</dd>
            <dt>验证模式</dt><dd>${esc(s.login)}</dd>
        </dl>
        <div class="actions">
            <button type="button" class="btn pri" data-act="server-play" data-v="${esc(s.ip)}">${icon('play')}进入服务器</button>
            <button type="button" class="btn" data-act="srv-invite">${icon('users')}邀请好友</button>
            <button type="button" class="btn${s.showConsole ? ' on' : ''}" data-act="srv-console" aria-pressed="${!!s.showConsole}">${icon('terminal')}控制台</button>
            <button type="button" class="btn" data-act="srv-backup">${icon('history')}立即备份</button>
            <button type="button" class="btn" data-act="srv-restart">${icon('refresh')}重启</button>
            <button type="button" class="btn ghost" data-act="srv-pull">${icon('download')}下载存档</button>
        </div>
        ${s.invite ? `<p class="carry">${icon('link', 15)}<span>邀请码 <b class="mono">${esc(s.invite)}</b>（已复制）：好友导入后将自动匹配实例配置并进入服务器。</span></p>` : ''}
        ${s.showConsole ? `<div class="console"><pre id="srvLog" tabindex="0">${s.console.map((l) => esc(l)).join('\n')}</pre><label class="cin" for="srvCmd"><span class="mono">&gt;</span><input id="srvCmd" type="text" placeholder="输入控制台指令，例如 list、say 大家好" autocomplete="off"></label></div>` : ''}
    </section>`;
}

export function serverRows(c) {
    const list = c.inst.servers;
    if (!list.length) return '<div class="row empty">暂无服务器。游戏内保存、部署或导入的服务器将显示在这里。</div>';
    return list.map((s) => {
        const lvl = s.ping < 60 ? 'ok' : s.ping < 150 ? 'warn' : 'bad';
        return `<div class="row server" data-row="${s.id}">
            <span class="tile" style="--h:${(s.name.length * 53) % 360}">${icon('server', 16)}</span>
            <span class="tx"><span class="nm">${esc(s.name)} <span class="mono sb">${esc(s.addr)}</span></span><span class="sb">${esc(s.motd)}</span></span>
            <span class="sb mono">${esc(s.players)}</span>
            <span class="ping ${lvl}"><i></i><i></i><i></i><span class="mono">${s.ping} ms</span></span>
            <button type="button" class="btn sm" data-act="server-play" data-v="${esc(s.addr)}">${icon('play', 13)}进入</button>
        </div>`;
    }).join('');
}

// ---------- 云服务器开服（侧边面板） ----------
export function hostDrawer(c) {
    const d = c.S.drawer;
    const i = c.inst;
    const sm = serverMods(i);
    const cm = clientMods(i);
    const w = newest(i);
    const api = d.cloud === '腾讯云' ? '腾讯云 Lighthouse' : '阿里云 SWAS';
    const login = d.login === 'pw'
        ? `<label class="field" for="hfPw"><span>root 密码</span><input id="hfPw" type="password" data-hf="pw" placeholder="仅用于首次登录配置密钥，不保存" autocomplete="off"></label>
           <label class="check" for="hfLock"><input type="checkbox" id="hfLock" data-hf="lock"${d.lock ? ' checked' : ''}><span><b>配置密钥后禁用密码登录</b><small>验证密钥可用后自动关闭密码认证，提升安全性</small></span></label>`
        : d.login === 'pem'
            ? `<div class="field"><span>密钥文件</span><button type="button" class="btn" data-act="hf-pem">${icon('key')}${d.pem ? esc(d.pem) : '选择 .pem 密钥'}</button><small class="note">云平台创建密钥对时下载的私钥文件</small></div>`
            : '<p class="note">使用本机 <span class="mono">~/.ssh</span> 中的默认密钥进行连接。</p>';
    const fw = d.fw === 'ak'
        ? `<label class="field" for="hfAk"><span>AccessKey ID</span><input id="hfAk" type="text" class="mono" data-hf="ak" placeholder="仅含防火墙权限的子账号密钥" autocomplete="off"></label>
           <label class="field" for="hfSk"><span>AccessKey Secret</span><input id="hfSk" type="password" data-hf="sk" autocomplete="off"></label>
           <p class="note">自动通过 ${api} 接口放行 TCP 25565 端口，密钥仅本次使用且不保存。</p>`
        : '<p class="note">请在云控制台的防火墙设置中放行 TCP 25565 端口，配置后部署流程将自动检测。</p>';
    return `<section class="drawer" role="dialog" aria-label="云服务器部署">
        <header class="dr-head"><h2>云服务器部署</h2><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body">
            <div class="wstep"><span class="wn">1</span><div class="wb">
                <h4>连接服务器</h4>
                <label class="field" for="hfIp"><span>公网 IPv4</span><input id="hfIp" type="text" class="mono" data-hf="ip" value="${esc(d.ip)}" placeholder="例如 203.0.113.24" autocomplete="off"></label>
                <div class="field"><span>云服务商</span>${segH('cloud', [['阿里云', '阿里云'], ['腾讯云', '腾讯云'], ['其他', '其他']], d.cloud)}</div>
                <div class="field"><span>登录方式</span>${segH('login', [['pw', 'root 密码'], ['pem', '密钥文件'], ['nopw', '免密登录']], d.login)}</div>
                ${login}
            </div></div>
            <div class="wstep"><span class="wn">2</span><div class="wb">
                <h4>放行 25565 端口</h4>
                <p class="note">轻量服务器默认未开放游戏端口，需放行 TCP 25565。</p>
                ${d.cloud === '其他' ? '<p class="note">请在云控制台的安全组或防火墙中手动放行 TCP 25565。</p>' : segH('fw', [['ak', '使用子账号密钥自动放行'], ['console', '手动配置']], d.fw) + fw}
            </div></div>
            <div class="wstep"><span class="wn">3</span><div class="wb">
                <h4>部署内容</h4>
                <dl class="facts">
                    <dt>服务端</dt><dd>${i.loader ? `${esc(i.loader)} ${esc(i.loaderVer)}` : '原版'} · ${esc(i.mc)} · Java ${i.javaNeed}</dd>
                    ${i.loader ? `<dt>Mod</dt><dd>上传 ${sm.length} 个服务端 Mod，自动排除 ${cm.length} 个客户端 Mod${cm.length ? `（${esc(cm.slice(0, 3).map((m) => m.name).join('、'))}${cm.length > 3 ? ' 等' : ''}）` : ''}</dd>` : ''}
                </dl>
                ${w ? `<label class="check" for="hfWorld"><input type="checkbox" id="hfWorld" data-hf="world"${d.world ? ' checked' : ''}><span><b>上传存档「${esc(w.name)}」</b><small>${esc(w.size)}，作为服务器初始世界，支持随时下载回本地</small></span></label>` : ''}
                <label class="check" for="hfWl"><input type="checkbox" id="hfWl" data-hf="wl"${d.wl ? ' checked' : ''}><span><b>启用白名单</b><small>默认添加常用好友，后续可在控制台调整</small></span></label>
                <label class="check" for="hfBk"><input type="checkbox" id="hfBk" data-hf="bk"${d.bk ? ' checked' : ''}><span><b>每日 04:00 自动备份</b><small>保留最近 7 份，支持随时回滚</small></span></label>
                <p class="note inline-ic">${icon('shield', 13)}默认开启开机自启与异常自动重启。</p>
            </div></div>
        </div>
        <footer class="dr-foot">
            <span class="hint">预计需要数分钟</span>
            <button type="button" class="go" id="drCreate" data-act="dr-create"${d.ip.trim() ? '' : ' disabled'}>${icon('server', 22)}<span class="txt"><span class="lbl">开始部署</span><span class="sub" id="drSub">${hostSub(d)}</span></span><kbd>Enter</kbd></button>
        </footer>
    </section>`;
}

export const hostSub = (d) => esc(`${d.cloud} · ${d.ip.trim() || '请填写 IP'}`);

// ---------- 导入已有服务器（侧边面板） ----------
export const importOk = (d) => !!(d.via === 'addr' ? d.addr.trim() : d.via === 'ssh' ? d.ip.trim() : d.url.trim());
export const importSub = (d) => esc(d.via === 'addr' ? d.addr.trim() || '请填写地址' : d.via === 'ssh' ? d.ip.trim() || '请填写 IP' : d.url.trim() || '请填写面板地址');

export function importDrawer(c) {
    const d = c.S.drawer;
    let body;
    if (d.via === 'addr') {
        body = `<label class="field" for="hfAddr"><span>服务器地址</span><input id="hfAddr" type="text" class="mono" data-hf="addr" value="${esc(d.addr)}" placeholder="例如 mc.example.com 或 203.0.113.9:25565" autocomplete="off"></label>
            <p class="note">添加至服务器列表，并支持生成邀请码分享地址与整合包。</p>`;
    } else if (d.via === 'ssh') {
        body = `<label class="field" for="hfIp"><span>服务器 IP</span><input id="hfIp" type="text" class="mono" data-hf="ip" value="${esc(d.ip)}" placeholder="例如 203.0.113.9" autocomplete="off"></label>
            <div class="field"><span>登录方式</span>${segH('login', [['pw', 'root 密码'], ['pem', '密钥文件'], ['nopw', '免密登录']], d.login)}</div>
            ${d.login === 'pw' ? '<label class="field" for="hfPw"><span>root 密码</span><input id="hfPw" type="password" data-hf="pw" placeholder="仅用于首次登录配置密钥" autocomplete="off"></label>' : ''}
            <p class="note">自动识别现有服务端目录并接入启停、控制台与备份功能，不修改原有配置。</p>`;
    } else {
        body = `<div class="field"><span>面板类型</span>${segH('panel', [['mcsm', 'MCSManager'], ['ptero', '翼龙 Pterodactyl']], d.panel)}</div>
            <label class="field" for="hfUrl"><span>面板地址</span><input id="hfUrl" type="text" class="mono" data-hf="url" value="${esc(d.url)}" placeholder="${d.panel === 'mcsm' ? '例如 http://203.0.113.9:23333' : '例如 https://panel.example.com'}" autocomplete="off"></label>
            <label class="field" for="hfKey"><span>${d.panel === 'mcsm' ? 'API Key' : '客户端 API Key'}</span><input id="hfKey" type="password" data-hf="key" autocomplete="off"></label>
            <p class="note">${d.panel === 'mcsm' ? '在 MCSManager「用户设置」中获取，建议使用仅限当前实例的子账号密钥。' : '在翼龙面板「Account › API Credentials」中创建客户端 API Key。'}</p>`;
    }
    return `<section class="drawer" role="dialog" aria-label="导入已有服务器">
        <header class="dr-head"><h2>导入已有服务器</h2><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body">
            <div class="field"><span>接入方式</span>${segH('via', [['addr', '仅添加地址'], ['ssh', 'SSH 连接'], ['panel', '面板服']], d.via)}</div>
            ${body}
        </div>
        <footer class="dr-foot">
            <span class="hint">凭据仅加密保存在本地</span>
            <button type="button" class="go" id="drCreate" data-act="dr-create"${importOk(d) ? '' : ' disabled'}>${icon('upload', 22)}<span class="txt"><span class="lbl">导入</span><span class="sub" id="drSub">${importSub(d)}</span></span><kbd>Enter</kbd></button>
        </footer>
    </section>`;
}
