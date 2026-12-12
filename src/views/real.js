// 真程序里和原型不一样的几块界面：数据都来自后端，还没做的功能不放假数据，直接说在做
import { esc, ago, block, head, clock, hours } from '../ui.js';
import { icon } from '../icons.js';
import { aiRealPanel, mcpRealPanel } from './ai-real.js';
import { editionPanel, editionCards } from '../edition-real.js';
import { pluginCards } from './plugins-real.js';
import { updatePanel } from '../update-real.js';
import { sharePendingCallout } from '../share-real.js';

const ico = (tone, name) => `<span class="ico ${tone}">${icon(name, 16)}</span>`;
const chip = (cls, text) => `<span class="chip ${cls}">${esc(text)}</span>`;
const seg = (act, list, cur, extra = '') => `<div class="seg" role="group">${list.map(([v, t]) => `<button type="button" data-act="${act}" data-v="${v}" ${extra} class="${String(cur) === v ? 'on' : ''}" aria-pressed="${String(cur) === v}">${t}</button>`).join('')}</div>`;
const loadingCard = (what) => `<section class="card"><h3>${ico('sky', 'refresh')}正在加载${what}</h3><p>正在读取实例目录，请稍候。</p></section>`;
const errorCard = (i) => `<section class="card"><h3>${ico('bad', 'alert')}无法读取实例文件</h3><p>${esc(i.loadError)}</p>
    <div class="actions"><button type="button" class="btn" data-act="real-rescan">${icon('refresh')}重新扫描</button></div></section>`;

// ---------- 实例：概览 ----------
export function realOverview(c) {
    const i = c.inst;
    if (i.installing) {
        return `<section class="card"><h3>${ico('sky', 'download')}正在安装${chip('acc', `${i.installing.pct}%`)}</h3>
            <p>${esc(i.installing.stage)}。可在右下角或「任务」页查看实时进度。</p></section>`;
    }
    if (i.loadError) return errorCard(i);
    const ed = editionCards(c) + pluginCards(c);
    const loading = !i.loaded;
    const off = i.mods.filter((m) => !m.on).length;
    const modCard = !i.loader
        ? `<section class="card"><h3>${ico('amber', 'package')}Mod${chip('', '原版')}</h3><p>原版实例不支持安装 Mod</p></section>`
        : `<section class="card"><h3>${ico('amber', 'package')}Mod${loading ? '' : chip(off ? 'warn' : 'ok', off ? `${off} 个已禁用` : '全部启用')}</h3>
            <p>${loading ? '正在加载…' : i.mods.length ? `共 ${i.mods.length} 个` : '暂无 Mod'}</p>
            ${i.missingDeps?.length ? depsCallout(i) : ''}
            <div class="actions"><button type="button" class="btn" data-act="tab" data-tab="mods">${icon('list')}管理 Mod</button><button type="button" class="btn" data-act="folder" data-v="mods">${icon('folder')}mods 目录</button></div></section>`;
    const worlds = i.worlds.slice(0, 3);
    const worldCard = `<section class="card"><h3>${ico('sky', 'globe')}存档${loading ? '' : chip('', `${i.worlds.length} 个`)}</h3>
        ${loading ? '<p>正在加载…</p>' : worlds.length
            ? `<div class="mini-rows">${worlds.map((w) => `<div class="mrow"><span class="tx"><span class="nm">${esc(w.name)}</span><span class="sb">上次保存 ${ago(w.last)}</span></span></div>`).join('')}</div>`
            : '<p>暂无存档，进入游戏创建世界后将自动显示。</p>'}
        ${!loading && i.shotCount ? `<p class="note">包含 ${i.shotCount} 张游戏截图</p>` : ''}
        <div class="actions"><button type="button" class="btn" data-act="folder" data-v="saves">${icon('folder')}存档目录</button></div></section>`;
    const howCard = runCard(c, i);
    const busy = !!c.RUN.get(i.id);
    return `${ed}${realBisect(c)}${realCrashBanner(c)}<div class="actions">
        <button type="button" class="btn" data-act="folder" data-v="">${icon('folder')}打开目录</button>
        <button type="button" class="btn" data-act="inst-rename"${busy ? ' disabled' : ''}>${icon('keyboard')}重命名</button>
        <button type="button" class="btn" data-act="inst-copy"${busy ? ' disabled' : ''}>${icon('copy')}复制实例</button>
        <button type="button" class="btn" data-act="inst-shortcut">${icon('monitor')}桌面快捷方式</button>
        <button type="button" class="btn" data-act="pack-export" title="生成分享码或导出整合包">${icon('send')}分享</button>
        <button type="button" class="btn ghost danger" data-act="inst-del"${busy ? ' disabled' : ''}>${icon('trash')}删除</button>
    </div>
    ${sharePendingCallout(i)}
    <div class="grid2">${packCard(c, i)}${modCard}${perfCard(c, i)}${gpuCard(c, i)}${zhCard(c, i)}${worldCard}${c.plugOff('sync') ? '' : syncCard(c, i)}${howCard}</div>`;
}

// 可能缺少前置：能一键补全；正常进过世界就说明不缺，会自动消失
function depsCallout(i) {
    const ids = [...new Set(i.missingDeps.map(([, d]) => d))];
    return `<div class="callout warn deps">${icon('alert', 14)}<span>可能缺少前置：${esc(ids.slice(0, 4).join('、'))}${ids.length > 4 ? ' 等' : ''}</span>
        <span class="acts"><button type="button" class="btn sm pri" data-act="deps-fix"${i.depsBusy ? ' disabled' : ''}>${i.depsBusy ? '正在查找…' : '补全'}</button><button type="button" class="btn sm ghost" data-act="deps-ignore" title="不再提示这几个前置">忽略</button></span></div>`;
}

// ---------- 概览的状态卡：一眼看状态，能直接点（照概念版） ----------
// 从整合包装的实例：看有没有新版本，一键更新（你改过的配置、自己加的 Mod 不动）
function packCard(c, i) {
    const p = i.cfgReal?.pack;
    if (!p || i.loading) return '';
    const u = i.packUpd;
    const state = !u ? '' : u.loading ? '<p class="note">正在检查更新…</p>' : u.error ? `<p class="callout warn">${icon('alert', 14)}<span>${esc(u.error)}</span></p>`
        : u.source === 'file' ? '<p class="note">本地导入的整合包不支持在线检查，可通过新整合包文件更新。</p>'
        : (u.newer ? `<p>发现新版本 <b>${esc(u.latest)}</b></p>` : `<p class="note">当前 ${esc(u.mcNow || '游戏版本')} 已是最新。</p>`)
            + (u.other ? `<p class="note">另有适用于 ${esc(u.other.mc?.slice(-1)[0] || '新版游戏')} 的 ${esc(u.other.latest)}，升级后存档将无法降级。</p>` : '');
    return `<section class="card"><h3>${ico('violet', 'package')}整合包${chip('', esc(p.version || ''))}</h3>
        <p>${esc(p.name || '整合包')}</p>${state}
        <div class="actions">${u?.newer ? `<button type="button" class="btn pri" data-act="pack-upd">${icon('download')}更新至 ${esc(u.latest)}</button>` : p.project ? `<button type="button" class="btn" data-act="pack-check"${u?.loading ? ' disabled' : ''}>${icon('refresh')}检查更新</button>` : ''}
            ${u?.other ? `<button type="button" class="btn ghost" data-act="pack-upd" data-v="other">切换至 ${esc(u.other.mc?.slice(-1)[0] || '')}</button>` : ''}
            <button type="button" class="btn ghost" data-act="pack-upd-file">${icon('folder')}从文件更新</button></div>
        <p class="note">更新会保留自定义配置与额外 Mod，旧文件将自动备份。</p></section>`;
}

function perfCard(c, i) {
    if (!i.loader || i.loading) return '';
    const n = (i.cfgReal?.perfMods || []).length;
    return `<section class="card"><h3>${ico('amber', 'zap')}流畅优先${chip(n ? 'ok' : '', n ? '已启用' : '未启用')}</h3>
        <p>${n ? `已安装 ${n} 个性能优化 Mod，可随时一键移除` : '一键添加常用性能优化 Mod，提升帧率稳定性'}</p>
        <div class="actions">${n ? `<button type="button" class="btn" data-act="perf-remove">移除优化包</button>` : `<button type="button" class="btn pri" data-act="perf-open">${icon('zap')}添加优化包</button>`}</div></section>`;
}

function gpuCard(c, i) {
    const g = c.R.gpus || [];
    // 只有一块显卡时没什么可选的，不占地方
    if (g.length < 2) return '';
    const high = !!i.cfgReal?.gpuHigh;
    return `<section class="card"><h3>${ico('sky', 'cpu')}显卡${chip(high ? 'ok' : 'warn', high ? '独立显卡' : '可能使用核显')}</h3>
        <p>${esc(g.map((x) => x.name).join(' + '))}</p>
        ${high ? '' : `<div class="actions"><button type="button" class="btn pri" data-act="gpu-high">${icon('zap')}切换至独显</button></div>`}</section>`;
}

function zhCard(c, i) {
    if (!i.loader || c.plugOff('zh') || !i.mods.length) return '';
    const z = c.R.zh.get(i.id);
    if (!z || z.loading || z.error) {
        return `<section class="card"><h3>${ico('ok', 'globe')}模组汉化</h3>
            ${z?.loading ? '<p class="note">正在扫描 Mod 语言文件…</p>' : `<div class="actions"><button type="button" class="btn" data-act="zh-look">${icon('search')}检测汉化状态</button></div>`}</section>`;
    }
    const mods = z.mods || [];
    const own = mods.filter((m) => m.total && m.own >= m.total).length;
    const filled = mods.filter((m) => m.total && m.own < m.total && !m.missing).length;
    const none = mods.filter((m) => m.total && m.missing).length;
    const bar = (n, cls) => (n ? `<i class="zb-${cls}" style="flex:${n}"></i>` : '');
    return `<section class="card"><h3>${ico('ok', 'globe')}模组汉化${chip(none ? 'warn' : 'ok', none ? `${none} 个待汉化` : '已全部汉化')}</h3>
        <div class="zbar" aria-hidden="true">${bar(own, 'own')}${bar(filled, 'cfpa')}${bar(none, 'none')}</div>
        <div class="zleg"><span><i class="zb-own"></i>自带 ${own}</span><span><i class="zb-cfpa"></i>已补全 ${filled}</span><span><i class="zb-none"></i>未汉化 ${none}</span></div>
        ${none ? `<div class="actions"><button type="button" class="btn pri" data-act="tab" data-tab="mods">${icon('globe')}一键汉化</button></div>` : ''}</section>`;
}

// 运行状态：运行中显示时长，没在跑就说上次怎样
function runCard(c, i) {
    const r = c.RUN.get(i.id);
    let body;
    if (r?.phase === 'running') body = `${chip('ok', '运行中')}</h3><p>已运行 <b class="mono" id="runClock">${clock(Math.floor((Date.now() - r.started) / 1000))}</b>。关闭游戏窗口或点击右下角「结束」退出。</p>`;
    else if (r?.phase === 'crashed') body = `${chip('bad', '已崩溃')}</h3><p>请查看上方崩溃诊断信息。</p>`;
    else if (r) body = `${chip('acc', '正在启动')}</h3><p>${esc(r.detail || '准备中')}，进度见右下角启动按钮。</p>`;
    else if (!i.lastRun) body = `${chip('', '未运行')}</h3><p>点击右下角「启动」或按 <kbd>Enter</kbd> 开始游戏，首次启动将自动补全文件与 Java。</p>`;
    else if (i.lastRun.ok) body = `${chip('', '正常退出')}</h3><p>${ago(i.lastRun.at)}${i.lastRun.min ? ` · 游玩 ${hours(i.lastRun.min)}` : ''}</p>`;
    else body = `${chip('bad', '上次崩溃')}</h3><p>${ago(i.lastRun.at)} · 可在日志中查看详情。</p>`;
    const hasLog = r?.log?.length || i.lastLog?.length;
    return `<section class="card"><h3>${ico('violet', 'play')}运行状态${body}
        ${hasLog ? `<div class="actions"><button type="button" class="btn" data-act="tab" data-tab="logs">${icon('file')}查看日志</button></div>` : ''}</section>`;
}

// 崩溃了：退出码、崩溃报告里的原因；按规则分析和一键修复在 M3
export function realCrashBanner(c) {
    const i = c.inst;
    const r = c.RUN.get(i.id);
    if (r?.phase !== 'crashed') return '';
    const k = r.crash || {};
    const d = k.diag;
    if (d) {
        return `<div class="banner" role="alert">${icon('alert', 20)}<div class="tx"><b>游戏崩溃：${esc(d.title)}<span class="rule-tag">自动诊断</span></b><p class="pre">${esc(d.detail)}</p></div>
        <div class="actions">${d.fix ? `<button type="button" class="btn pri" id="crashFix" data-act="crash-fix-real">${icon('wrench')}${esc(d.fixLabel)}</button>` : bisectBtn(i)}${k.report ? `<button type="button" class="btn" data-act="crash-open">${icon('file')}崩溃报告</button>` : ''}<button type="button" class="btn" data-act="tab" data-tab="logs">${icon('list')}查看日志</button><button type="button" class="btn ghost" data-act="crash-dismiss">忽略</button></div></div>`;
    }
    const why = k.desc ? `错误信息：${k.desc}${k.exc ? `（${k.exc}）` : ''}` : k.report ? '已生成崩溃报告，可打开查看详情。' : '未生成崩溃报告，请查看日志末尾。';
    return `<div class="banner" role="alert">${icon('alert', 20)}<div class="tx"><b>游戏异常退出${k.code != null ? `（退出码 ${k.code}）` : ''}</b><p>${esc(why)} 未匹配到已知原因。${i.mods.filter((m) => m.on).length >= 2 ? '可使用二分排查自动定位冲突 Mod。' : ''}</p></div>
        <div class="actions">${bisectBtn(i, true)}<button type="button" class="btn" data-act="ai-crash">${icon('sparkles')}AI 诊断${c.aiReady() ? '' : '（需配置 AI 源）'}</button>${k.report ? `<button type="button" class="btn" data-act="crash-open">${icon('file')}崩溃报告</button>` : ''}<button type="button" class="btn" data-act="tab" data-tab="logs">${icon('list')}查看日志</button><button type="button" class="btn ghost" data-act="crash-dismiss">忽略</button></div></div>`;
}

// ---------- 账户 ----------
export function realAcctPop(c) {
    const list = c.R.accounts;
    return (list.length ? list.map((a) => `<button type="button" class="pop-item" data-act="acct-switch" data-id="${esc(a.id)}">${head('steve', 22)}<span class="tx"><span class="nm">${esc(a.name)}</span><span class="sb">${kindText(a)}</span></span>${a.id === c.S.account ? icon('check', 14) : ''}</button>`).join('') + '<div class="pop-sep"></div>' : '<p class="pop-note">暂无账户。微软正版可加入正版服务器，离线账户仅支持单人与离线服务器。</p>')
        + `<button type="button" class="pop-item" data-act="acct-add-msa">${icon('plus')}<span class="tx"><span class="nm">添加微软账户</span></span></button>`
        + `<button type="button" class="pop-item" data-act="acct-add-off">${icon('plus')}<span class="tx"><span class="nm">添加离线账户</span></span></button>`
        + `<button type="button" class="pop-item" data-act="acct-add-ygg">${icon('plus')}<span class="tx"><span class="nm">添加外置登录</span></span></button>`
        + (c.plugOff('skin') ? '' : `<div class="pop-sep"></div><button type="button" class="pop-item" data-act="skin">${icon('user')}<span class="tx"><span class="nm">皮肤工作台</span></span></button>`);
}

export const kindText = (a) => (a.kind === 'msa' ? '微软正版' : a.kind === 'ygg' ? `外置登录 · ${a.server || ''}` : '离线');

// 外置登录：服务器地址、账号、密码；账号下有好几个角色时再选一个
export function realYggDrawer(c) {
    const d = c.S.drawer;
    const busy = d.state === 'busy';
    let body;
    if (d.state === 'choose') {
        body = `<p>「${esc(d.server)}」下有 ${d.profiles.length} 个角色，请选择用于游戏的角色：</p>
            <div class="rows">${d.profiles.map((p) => `<button type="button" class="row pick" data-act="ygg-pick" data-id="${esc(p.id)}">${head('steve', 26)}<span class="tx"><span class="nm">${esc(p.name)}</span><span class="sb mono">${esc(p.id)}</span></span></button>`).join('')}</div>`;
    } else {
        body = `<label class="field" for="yggServer"><span>认证服务器</span><input id="yggServer" type="text" value="${esc(d.server || '')}" autocomplete="off" placeholder="例如 littleskin.cn"${busy ? ' disabled' : ''}></label>
            <div class="chips-row">${[...YGG_PRESETS, ...(c.R.plug?.contrib?.yggPresets || []).filter((x) => x.url && x.name).slice(0, 8).map((x) => [x.name, x.url, x.pluginName])].map(([n, u, by]) => `<button type="button" class="btn sm" data-act="ygg-preset" data-v="${esc(u)}"${by ? ` title="由插件「${esc(by)}」提供"` : ''}>${esc(n)}</button>`).join('')}</div>
            <label class="field" for="yggUser"><span>账号</span><input id="yggUser" type="text" value="${esc(d.user || '')}" autocomplete="username" placeholder="皮肤站邮箱或用户名"${busy ? ' disabled' : ''}></label>
            <label class="field" for="yggPass"><span>密码</span><input id="yggPass" type="password" autocomplete="current-password"${busy ? ' disabled' : ''}></label>
            <small class="note">密码仅用于本次认证，不会在本地保存</small>`;
    }
    return `<section class="drawer" role="dialog" aria-label="外置登录">
        <header class="dr-head"><h2>外置登录</h2><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body">${body}${d.err ? `<p class="callout warn">${icon('alert', 14)}<span>${esc(d.err)}</span></p>` : ''}</div>
        <footer class="dr-foot"><span class="hint">${busy ? '正在登录…' : ''}</span>
            ${d.state === 'choose' ? '' : `<button type="button" class="go" id="drCreate" data-act="dr-create"${busy ? ' disabled' : ''}>${icon('user', 22)}<span class="txt"><span class="lbl">登录</span><span class="sub">外置认证</span></span><kbd>Enter</kbd></button>`}</footer>
    </section>`;
}

const YGG_PRESETS = [['LittleSkin', 'littleskin.cn']];

export function realMsaDrawer(c) {
    const d = c.S.drawer;
    let body;
    if (d.state === 'loading') body = '<p class="note">正在获取微软登录代码…</p>';
    else if (d.state === 'err') body = `<p class="callout warn">${icon('alert', 14)}<span>${esc(d.msg)}</span></p>`;
    else if (d.state === 'ok') body = `<p class="callout">${icon('check', 14)}<span>登录成功：<b>${esc(d.name)}</b>，已设为默认账户。</span></p>`;
    else body = `<p>在浏览器中打开 <b class="mono">${esc(d.uri)}</b>，输入下方代码并登录拥有 Minecraft 的微软账户。</p>
        <div class="msa-code mono" aria-label="登录代码">${esc(d.code)}</div>
        <p class="note">网页验证完成后将自动登录，代码 ${Math.max(1, Math.round((d.expires - Date.now()) / 60000))} 分钟内有效。登录凭据仅加密存储在本地。</p>`;
    const primary = d.state === 'wait'
        ? `${icon('copy', 22)}<span class="txt"><span class="lbl">复制代码并打开网页</span><span class="sub">${esc(d.code)}</span></span>`
        : d.state === 'err'
            ? `${icon('refresh', 22)}<span class="txt"><span class="lbl">重试</span><span class="sub">重新获取代码</span></span>`
            : `${icon('check', 22)}<span class="txt"><span class="lbl">完成</span><span class="sub">关闭面板</span></span>`;
    return `<section class="drawer" role="dialog" aria-label="添加微软账户">
        <header class="dr-head"><h2>添加微软账户</h2><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body">${body}</div>
        <footer class="dr-foot"><span class="hint">${d.state === 'wait' ? '等待网页完成验证…' : ''}</span>
            <button type="button" class="go" id="drCreate" data-act="dr-create"${d.state === 'loading' ? ' disabled' : ''}>${primary}</button></footer>
    </section>`;
}

export function realOffDrawer(c) {
    const d = c.S.drawer;
    return `<section class="drawer" role="dialog" aria-label="添加离线账户">
        <header class="dr-head"><h2>添加离线账户</h2><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body">
            ${d.blocked ? `<p class="callout warn">${icon('alert', 14)}<span>${esc(d.blocked)}</span></p>` : `<label class="field" for="offName"><span>游戏名称</span><input id="offName" type="text" value="${esc(d.name || '')}" maxlength="16" autocomplete="off" placeholder="例如 Steve"></label>
            <small class="note">支持 3–16 位英文字母、数字或下划线</small>`}
            ${d.err ? `<p class="callout warn">${icon('alert', 14)}<span>${esc(d.err)}</span></p>` : ''}
        </div>
        <footer class="dr-foot"><span class="hint"></span>
            <button type="button" class="go" id="drCreate" data-act="dr-create"${d.blocked ? ' disabled' : ''}>${icon('plus', 22)}<span class="txt"><span class="lbl">添加</span><span class="sub">离线账户</span></span><kbd>Enter</kbd></button></footer>
    </section>`;
}

function accountsPanel(c) {
    const list = c.R.accounts;
    return `<section class="panel"><h2 class="ph">账户</h2>
        <div class="rows">${list.length ? list.map((a) => `<div class="row acct-row">
            ${head('steve', 30)}
            <span class="tx"><span class="nm">${esc(a.name)}</span><span class="sb">${esc(kindText(a))}</span></span>
            <span class="acts">${a.id === c.S.account ? `${a.kind === 'msa' && !c.plugOff('skin') ? `<button type="button" class="btn sm" data-act="skin">${icon('user', 13)}更换皮肤</button>` : ''}${chip('ok', '默认账户')}` : `<button type="button" class="btn sm" data-act="acct-switch" data-id="${esc(a.id)}">设为默认</button>`}
            <button type="button" class="btn sm ghost danger" data-act="acct-del" data-id="${esc(a.id)}">移除</button></span>
        </div>`).join('') : '<div class="row empty">暂无账户</div>'}</div>
        <div class="actions"><button type="button" class="btn" data-act="acct-add-msa">${icon('plus')}微软账户</button><button type="button" class="btn" data-act="acct-add-off">${icon('plus')}离线账户</button><button type="button" class="btn" data-act="acct-add-ygg">${icon('plus')}外置登录</button></div>
    </section>`;
}

// ---------- 实例：Mod 和存档还在读的时候 ----------
export function realPending(c, what) {
    const i = c.inst;
    if (i.installing) return realOverview(c);
    if (i.loadError) return errorCard(i);
    return i.loaded ? '' : loadingCard(what);
}

// ---------- 实例：存档 ----------
export function realWorlds(c) {
    const i = c.inst;
    const wait = realPending(c, '存档');
    if (wait) return wait;
    const head = `<div class="toolbar">
        <span class="grow"></span>
        <button type="button" class="btn" data-act="folder" data-v="saves">${icon('folder')}存档目录</button>
    </div>`;
    if (!i.worlds.length) return head + '<section class="card"><h3>暂无存档</h3><p>进入游戏创建世界后将显示在这里。</p></section>';
    return `${head}<div class="rows">${i.worlds.map((w) => worldRow(c, w)).join('')}</div>`;
}

// ---------- 没有实例 ----------
export function realEmpty(c) {
    const dirs = c.DIRS.filter((d) => d.access === 'direct');
    return `<div class="page"><section class="card"><h3>${dirs.length ? '当前目录暂无游戏实例' : '未找到游戏目录'}</h3>
        <p>${dirs.length ? `已检测到 ${dirs.map((d) => esc(d.name)).join('、')} 目录，尚未安装游戏版本。` : 'LeafStarter 会自动识别常见启动器的游戏目录，你也可以手动添加 .minecraft 文件夹。'}</p>
        <div class="actions"><button type="button" class="btn pri" data-act="new-inst"${dirs.length ? '' : ' disabled'}>${icon('plus')}新建实例</button><button type="button" class="btn" data-act="real-add-dir">${icon('folder')}添加 .minecraft 目录</button><button type="button" class="btn" data-act="real-rescan">${icon('refresh')}重新扫描</button></div>
    </section></div>`;
}

// ---------- 下载：先只有游戏版本 ----------
const TYPE = { release: '正式版', snapshot: '快照', old_beta: '远古 Beta', old_alpha: '远古 Alpha' };

export function realDownload(c) {
    const r = c.R.res;
    const tabs = seg('res-kind', [['mod', 'Mod'], ['modpack', '整合包'], ['resourcepack', '资源包'], ['shader', '光影'], ['game', '游戏版本']], r.kind);
    if (r.kind !== 'game') return `<div class="page" id="page"><div class="page-h"><h1>下载</h1>${tabs}</div>${resSearch(c)}</div>`;
    return `<div class="page" id="page">
        <div class="page-h"><h1>下载</h1>${tabs}</div>
        
        <div class="toolbar">
            <label class="filter grow" for="dlVq">${icon('search', 14)}<input id="dlVq" type="text" placeholder="筛选版本，例如 1.20" value="${esc(c.S.dlvq)}" autocomplete="off"></label>
            ${seg('dlv', [['release', '正式版'], ['snapshot', '快照'], ['old', '远古版本']], c.S.dlv)}
        </div>
        <div class="rows" id="dlList">${realDlRows(c)}</div>
    </div>`;
}

export function realDlRows(c) {
    const m = c.R.manifest;
    if (!m) {
        if (c.R.manifestError) return `<div class="row empty">无法获取版本列表：${esc(c.R.manifestError)} <button type="button" class="btn sm" data-act="dl-retry">重试</button></div>`;
        return Array.from({ length: 6 }, () => '<div class="row dl skel" aria-hidden="true"><span class="sk sq"></span><span class="sk ln"></span><span class="sk bt"></span></div>').join('');
    }
    const q = c.S.dlvq.trim().toLowerCase();
    const t = c.S.dlv;
    const all = m.versions.filter((v) => (q ? v.id.toLowerCase().includes(q) : t === 'old' ? v.type.startsWith('old') : v.type === t));
    if (!all.length) return `<div class="row empty">未找到版本「${esc(c.S.dlvq)}」</div>`;
    const list = all.slice(0, 80);
    return list.map((v) => {
        const latest = v.id === m.latest.release || v.id === m.latest.snapshot;
        return `<div class="row dl">
            ${block(v.type === 'release' ? 'grass' : v.type === 'snapshot' ? 'copper' : 'cobble', 30)}
            <span class="tx"><span class="nm mono">${esc(v.id)}${latest ? ' <span class="chip ok">最新</span>' : ''}</span><span class="sb">${TYPE[v.type] || v.type} · ${esc(v.releaseTime.slice(0, 10))}</span></span>
            <button type="button" class="btn sm pri" data-act="dl-mc" data-v="${esc(v.id)}">${icon('plus', 13)}安装实例</button>
        </div>`;
    }).join('') + (all.length > list.length ? `<div class="row empty">还有 ${all.length - list.length} 个版本，请输入版本号筛选</div>` : '');
}

// ---------- 设置 ----------
const KEYS = [
    ['Enter', '启动当前实例'],
    ['↑ ↓', '切换实例'],
    ['Ctrl K', '打开命令面板'],
    ['/', '筛选左侧实例'],
    ['Esc', '关闭弹窗与侧边栏'],
    ['Ctrl 1 2 3 4 5', '切换 实例 / 下载 / 任务 / 插件 / 设置'],
];

export function realSettings(c) {
    const S = c.S;
    const info = c.R.info || {};
    return `<div class="page" id="page">
        <div class="page-h"><h1>设置</h1></div>


        ${launchPanel(c)}

        ${accountsPanel(c)}

        <section class="panel" data-lock="theme"><h2 class="ph">外观</h2>
            <div class="kv"><div class="k"><b>主题</b></div>
                <div class="v">${seg('set', [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']], S.theme, 'data-k="theme"')}</div></div>
            <div class="kv"><div class="k"><b>动效</b>${window.matchMedia('(prefers-reduced-motion: reduce)').matches ? '<small>当前系统已开启减弱动态效果</small>' : ''}</div>
                <div class="v">${seg('set', [['full', '完整'], ['reduced', '精简'], ['system', '跟随系统']], S.motion, 'data-k="motion"')}</div></div>
        </section>

        ${c.plugOff('sync') ? '' : lanPanel(c)}

        ${c.plugOff('ai') ? '' : aiRealPanel(c)}

        ${c.plugOff('ai') ? '' : mcpRealPanel(c)}

        ${editionPanel(c)}

        ${sourcesPanel(c)}
        ${p2pPanel(c)}

        <section class="panel"><h2 class="ph">游戏目录</h2>
            
            <div class="rows">${c.DIRS.length ? c.DIRS.map((d) => `<div class="row dir">
                <span class="tile" style="--h:${(d.name.charCodeAt(0) * 37) % 360}">${esc(d.name[0] || '?')}</span>
                <span class="tx"><span class="nm">${esc(d.name)}</span><span class="sb mono">${esc(d.path)}</span></span>
                <span class="tags">${chip('', `${d.count} 个版本`)}${d.access === 'direct' ? '' : chip('warn', '只读')}</span>
                ${d.access === 'direct' ? `<button type="button" class="btn sm" data-act="dir-open" data-id="${esc(d.id)}">${icon('folder', 13)}打开</button>` : ''}
                ${d.manual ? `<button type="button" class="btn sm ghost danger" data-act="dir-del" data-id="${esc(d.id)}">移除</button>` : ''}
            </div>`).join('') : '<div class="row empty">暂无游戏目录</div>'}</div>
            <div class="actions"><button type="button" class="btn" data-act="real-add-dir">${icon('plus')}添加 .minecraft 目录</button><button type="button" class="btn" data-act="real-rescan">${icon('refresh')}重新扫描</button></div>
        </section>

        <section class="panel" data-lock="java"><h2 class="ph">Java</h2>
            
            <div class="rows">${c.JAVAS.length ? c.JAVAS.map((j) => `<div class="row java"><span class="tile" style="--h:28">${esc(String(j.major || '?'))}</span><span class="tx"><span class="nm">${esc(j.label)}</span><span class="sb mono">${esc(j.path)}</span></span></div>`).join('') : '<div class="row empty">未检测到本机 Java</div>'}</div>
            <div class="actions"><button type="button" class="btn" data-act="java-refresh">${icon('refresh')}重新检测</button></div>
        </section>

        <section class="panel"><h2 class="ph">快捷键</h2>
            <div class="keys">${KEYS.map(([k, t]) => `<span class="kk">${k.split(' ').map((x) => `<kbd>${x}</kbd>`).join('')}</span><span>${t}</span>`).join('')}</div>
        </section>
        ${updatePanel(c)}

        <section class="panel"><h2 class="ph">关于</h2>
            <div class="kv"><div class="k"><b>LeafStarter ${esc(info.version || '')}</b><small>Apache-2.0 · Copyright 2026 PingYi · 非 Minecraft 官方产品，未获 Mojang 或 Microsoft 批准或关联</small></div>
                <div class="v"><button type="button" class="btn sm" data-act="about">许可与第三方组件</button></div></div>
            <div class="kv"><div class="k"><b>数据目录</b><small class="mono">${esc(info.dataDir || '')}</small></div>
                <div class="v"><button type="button" class="btn sm" data-act="data-open">${icon('folder', 13)}打开</button></div></div>
        </section>
    </div>`;
}

// 启动：直接启动、游戏窗口出来以后、跳转列表（5.2）
function launchPanel(c) {
    const p = c.R.prefs;
    if (!p) return '';
    const last = p.recent[0];
    return `<section class="panel"><h2 class="ph">启动</h2>
        <div class="kv"><div class="k"><b>快速启动</b><small>${last ? `启动程序时直接运行「${esc(last.name)}」，按住 Shift 打开主界面` : '启动程序时直接运行最近游玩的实例'}</small></div>
            <div class="v"><input type="checkbox" class="switch" id="lpDirect"${p.directLaunch ? ' checked' : ''} aria-label="快速启动"></div></div>
        <div class="kv"><div class="k"><b>游戏启动后</b></div>
            <div class="v">${seg('lp-after', [['keep', '保持打开'], ['min', '最小化'], ['hide', '隐藏']], p.afterLaunch)}</div></div>
    </section>`;
}

// P2P 联机用的 EasyTier 节点（两边先连上节点交换地址，打不通就经它中转）
function p2pPanel(c) {
    const n = c.R.mpNodes;
    if (!n) return '';
    return `<section class="panel" data-lock="sources"><h2 class="ph">联机节点</h2>
        <div class="kv stack"><div class="k"><b>自定义 P2P 中继节点</b><small>每行一个节点地址（如 tcp://host:11010），留空使用默认节点；联机双方需保持一致</small></div>
            <textarea id="mpNodes" class="mono" rows="3" spellcheck="false" placeholder="${esc(n.defaults.join('\n'))}">${esc(n.nodes.join('\n'))}</textarea></div></section>`;
}

function sourcesPanel(c) {
    const s = c.R.sources;
    if (!s) return '<section class="panel" data-lock="sources"><h2 class="ph">下载源</h2><p class="note">正在加载下载源…</p></section>';
    const st = s.settings;
    const max = Math.max(1, ...s.sources.map((x) => x.liveSpeed || x.testSpeed || 0));
    const speed = (b) => (b ? (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB/s' : Math.round(b / 1024) + ' KB/s') : '—');
    return `<section class="panel" data-lock="sources"><h2 class="ph">下载源</h2>
        <div class="kv"><div class="k"><b>源选择模式</b></div>
            <div class="v">${seg('rs-mode', [['auto', '智能'], ['fixed', '固定']], st.mode)}${st.mode === 'fixed' ? `<select id="rsPref" aria-label="固定下载源">${s.sources.map((x) => `<option value="${esc(x.id)}"${x.id === st.preferred ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : ''}</div></div>
        <div class="kv"><div class="k"><b>最大并发下载</b><small>同时下载的文件数</small></div>
            <div class="v"><input type="range" id="rsThreads" min="4" max="64" step="4" value="${st.threads}" aria-label="最大并发下载数"><b class="mono" id="rsThreadsVal">${st.threads}</b></div></div>
        <div class="kv"><div class="k"><b>下载限速</b><small>限制后台下载带宽占用</small></div>
            <div class="v"><select id="rsLimit" aria-label="下载限速">${[[0, '不限速'], [512, '512 KB/s'], [1024, '1 MB/s'], [2048, '2 MB/s'], [5120, '5 MB/s'], [10240, '10 MB/s']].map(([v, t]) => `<option value="${v}"${(st.limitKbps || 0) === v ? ' selected' : ''}>${t}</option>`).join('')}</select></div></div>
        ${(() => {
            const p = st.proxy || '';
            const mode = c.R.proxyCustom || (p && p !== 'none') ? 'custom' : p === 'none' ? 'none' : 'sys';
            return `<div class="kv"><div class="k"><b>网络代理</b><small>${mode === 'custom' ? '支持 http:// 或 socks5://，' : ''}修改后需重启启动器生效</small></div>
                <div class="v"><select id="rsProxyMode" aria-label="网络代理">${[['sys', '跟随系统'], ['none', '不使用'], ['custom', '自定义']].map(([v, t]) => `<option value="${v}"${mode === v ? ' selected' : ''}>${t}</option>`).join('')}</select>${mode === 'custom' ? `<input type="text" id="rsProxy" class="mono" value="${esc(p === 'none' ? '' : p)}" placeholder="http://127.0.0.1:7890" spellcheck="false" aria-label="代理地址">` : ''}</div></div>`;
        })()}
        <div class="rows">${s.sources.map((x, k) => {
            const sp = x.liveSpeed || x.testSpeed;
            return `<div class="row src-row">
                <span class="tile" style="--h:${k === 0 ? 150 : 210}">${k === 0 ? '★' : esc(String(x.rank))}</span>
                <span class="tx"><span class="nm">${esc(x.name)}${k === 0 ? ' <span class="chip ok">首选</span>' : ''}${x.cooling ? ' <span class="chip warn">冷却中</span>' : ''}</span>
                    <span class="sb">${esc(x.kind === 'official' ? '官方源' : x.base)}${x.lastError ? ` · 错误：${esc(x.lastError)}` : ''}</span>
                    <span class="bar"><i style="--p:${sp ? Math.max(4, (sp / max) * 100) : 0}%"></i></span></span>
                <span class="tags"><span class="chip mono">${x.latencyMs != null ? x.latencyMs + ' ms' : '—'}</span><span class="chip mono">${speed(sp)}</span><span class="chip mono">${x.ok}/${x.ok + x.fail}</span></span>
                ${x.builtin ? '' : `<button type="button" class="btn sm ghost danger" data-act="rs-del" data-id="${esc(x.id)}">移除</button>`}
            </div>`;
        }).join('')}</div>
        <div class="actions"><button type="button" class="btn" data-act="rs-test" id="rsTest">${icon('zap')}重新测速</button></div>
        <div class="kv"><div class="k"><b>添加自定义镜像</b><small>兼容 BMCLAPI 协议</small></div>
            <div class="v"><input type="text" id="rsName" class="wide" placeholder="镜像名称" autocomplete="off"><input type="text" id="rsBase" class="wide mono" placeholder="https://…" autocomplete="off"><button type="button" class="btn sm" data-act="rs-add">添加</button></div></div>
    </section>`;
}

// ---------- 实例设置：存在版本文件夹里，启动时读 ----------
export const gbOf = (mb) => `${Math.round((mb / 1024) * 10) / 10} GB`;

// 内存滑块：1 GB 起，最多给到本机的八成；「自动」时滑块停在自动算出来的位置，刻度也标在那
function memCtl(info, cur) {
    const total = info.totalMemoryMb || 0;
    const auto = info.autoMemoryMb || 4096;
    const max = total ? Math.max(2048, Math.floor((total * 0.8) / 512) * 512) : 16384;
    const v = Math.min(max, cur || auto);
    return `<div class="memctl${cur ? '' : ' auto'}">
        <input type="range" id="memRange" min="1024" max="${max}" step="512" value="${v}" data-rcfg="memory" aria-label="内存" list="memTicks"><datalist id="memTicks"><option value="${auto}"></option></datalist>
        <b class="mono" id="memVal">${gbOf(v)}</b>
        <button type="button" class="btn sm${cur ? '' : ' on'}" data-act="mem-auto" aria-pressed="${!cur}">自动</button></div>`;
}
const WIN = [['', '默认（854 × 480）'], ['1280x720', '1280 × 720'], ['1600x900', '1600 × 900'], ['1920x1080', '1920 × 1080'], ['borderless', '无边框全屏'], ['full', '独占全屏']];
// 两种全屏的区别：独占全屏进出都要切显示模式，开了 HDR 的显示器每次黑几秒
export const winHint = (v) => (v === 'borderless' ? '铺满屏幕，切换窗口不黑屏' : v === 'full' ? '切换窗口时会黑屏几秒，开了 HDR 更明显' : '');

export function realConfig(c) {
    const i = c.inst;
    const wait = realPending(c, '实例设置');
    if (wait) return wait;
    const g = i.cfgReal || {};
    const info = c.R.info || {};
    const total = info.totalMemoryMb || 0;
    const win = g.borderless ? 'borderless' : g.fullscreen ? 'full' : g.width ? `${g.width}x${g.height}` : '';
    const opt = (v, t, cur) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(t)}</option>`;
    const row = (label, hint, ctl) => `<div class="kv"><div class="k"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</div><div class="v">${ctl}</div></div>`;
    return `<p class="note">以下配置仅对当前实例生效</p>
    <section class="panel">
        ${row('内存', `本机 ${Math.round(total / 1024)} GB`, memCtl(info, g.memoryMb))}
        ${row('Java', `建议 Java ${i.javaNeed}`, `<select data-rcfg="java">${opt('', '自动', g.javaPath || '')}${c.JAVAS.map((j) => opt(j.path, j.label, g.javaPath || '')).join('')}${g.javaPath && !c.JAVAS.some((j) => j.path === g.javaPath) ? opt(g.javaPath, g.javaPath, g.javaPath) : ''}</select>`)}
        <div class="kv"><div class="k"><b>窗口</b><small id="winHint">${winHint(win)}</small></div><div class="v"><select data-rcfg="window">${WIN.map(([v, t]) => opt(v, t, win)).join('')}</select></div></div>
        ${row('JVM 参数', '', `<input type="text" class="wide mono" data-rcfg="jvm" value="${esc(g.jvmArgs || '')}" placeholder="例如 -XX:+UseZGC" autocomplete="off">`)}
    </section>
    ${perfPanel(c)}
    ${templatePanel(c)}`;
}

// ---------- 存档的一行：图标、名字、模式和版本、种子 ----------
const MODE = { survival: '生存', creative: '创造', adventure: '冒险', spectator: '旁观' };
const DIFF = { peaceful: '和平', easy: '简单', normal: '普通', hard: '困难' };
const DIM = { overworld: '主世界', the_nether: '下界', the_end: '末地' };
const mb = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : b >= 1048576 ? `${Math.round(b / 1048576)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const xyz = (p) => p.map((n) => Math.floor(n)).join(', ');

// 1.20 起游戏能用 --quickPlaySingleplayer 直接进某个世界（26.x 这种新版本号当然也行）
const quickPlay = (mc) => {
    const m = /^1\.(\d+)/.exec(mc || '');
    if (m) return Number(m[1]) >= 20;
    const snap = /^(\d\d)w/.exec(mc || '');
    if (snap) return Number(snap[1]) >= 23;
    return /^\d{2}\./.test(mc || '');
};

function worldRow(c, w) {
    const f = w.info;
    const pic = f?.icon ? `<img class="wicon" src="${f.icon}" alt="" width="34" height="34">` : block('grass', 34);
    let sub, more = '';
    if (!f) sub = '正在读取存档信息…';
    else if (f.error) sub = `无法读取存档信息：${esc(f.error)}`;
    else {
        sub = [f.hardcore ? '极限' : MODE[f.mode] || f.mode, !f.hardcore && f.difficulty ? DIFF[f.difficulty] || f.difficulty : '', f.cheats ? '允许作弊' : '', f.version ? esc(f.version) : '', f.days != null ? `第 ${f.days + 1} 天` : '', mb(f.size)]
            .filter(Boolean).join(' · ');
        const where = f.player ? `上次位置 ${DIM[f.player.dimension] || esc(f.player.dimension)} (${xyz(f.player.pos)})` : '';
        const spawn = f.spawn ? `出生点 (${f.spawn.join(', ')})` : '';
        more = [where, spawn].filter(Boolean).join(' · ');
    }
    const last = f?.lastPlayed || w.last;
    return `<div class="row world">
        ${pic}
        <span class="tx"><span class="nm">${esc(w.name)}${w.name !== w.folder ? ` <small class="mono">${esc(w.folder)}</small>` : ''}</span><span class="sb">${sub}</span>${more ? `<span class="sb">${more}</span>` : ''}<span class="sb">上次游玩 ${ago(last)}</span></span>
        ${f?.seed ? `<button type="button" class="btn sm mono" data-act="seed-copy" data-v="${esc(f.seed)}" title="复制种子">${icon('copy', 13)}${esc(f.seed)}</button>` : '<span></span>'}
        <span class="acts">${quickPlay(c.inst.mc) ? `<button type="button" class="btn sm" data-act="world-enter" data-v="${esc(w.folder)}" title="启动并直接进入该世界"${c.RUN.get(c.inst.id) ? ' disabled' : ''}>${icon('play', 13)}进入</button>` : ''}${c.plugOff('world') ? '' : `<button type="button" class="btn sm" data-act="wt-open" data-v="${esc(w.folder)}" title="查看地图与建筑">${icon('globe', 13)}地图</button>
        <button type="button" class="btn sm" data-act="wt-open" data-tab="edit" data-v="${esc(w.folder)}" title="编辑世界模式、难度、规则等设置">${icon('sliders', 13)}设置</button>`}
        <button type="button" class="btn sm" data-act="world-hist" data-v="${esc(w.folder)}" title="查看与恢复历史快照">${icon('history', 13)}历史</button>
        <button type="button" class="btn sm" data-act="folder" data-v="saves/${esc(w.folder)}" aria-label="打开「${esc(w.name)}」目录">${icon('folder', 13)}</button></span>
    </div>`;
}

// ---------- 设置模板：把别的实例的键位、视角、画面、语言声音套过来 ----------
const TG = [['keys', '键位'], ['view', '视角与鼠标'], ['video', '画面'], ['sound', '语言与声音']];

function templatePanel(c) {
    const i = c.inst;
    const others = c.INSTANCES.filter((x) => x.real && x.id !== i.id && !x.installing);
    if (!others.length) return '';
    const g = (x) => c.DIRS.find((d) => d.id === x.dir)?.name || '';
    return `<section class="panel"><h2 class="ph">复制游戏设置</h2>
        
        <div class="kv"><div class="k"><b>来源实例</b></div>
            <div class="v"><select id="tmplFrom" aria-label="来源实例">${others.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}（${esc(x.mc)}${g(x) ? ` · ${esc(g(x))}` : ''}）</option>`).join('')}</select></div></div>
        <div class="tmpl-groups">${TG.map(([v, t]) => `<label class="check" for="tg-${v}"><input type="checkbox" id="tg-${v}" data-tg="${v}"${v === 'keys' || v === 'view' ? ' checked' : ''}><span><b>${t}</b></span></label>`).join('')}</div>
        <div class="actions"><button type="button" class="btn pri" data-act="tmpl-apply"${c.RUN.get(i.id) ? ' disabled title="请先关闭游戏再应用设置"' : ''}>${icon('copy')}应用设置</button></div>
    </section>`;
}

// ---------- 二分查冲突 ----------
function bisectBtn(i, pri = false) {
    if (i.mods.filter((m) => m.on).length < 2) return '';
    return `<button type="button" class="btn${pri ? ' pri' : ''}" data-act="bisect-start">${icon('search')}二分排查冲突</button>`;
}

export function realBisect(c) {
    const i = c.inst;
    const b = c.R.bisect.get(i.id);
    if (!b) return '';
    if (b.phase === 'running' || b.phase === 'starting') {
        const last = b.last ? `上一轮（${b.last.count} 个 Mod）：${b.last.crashed ? (b.last.timedOut ? '超时' : '崩溃') : '正常'}（${b.last.secs} 秒）。` : '';
        return `<div class="banner info" role="status">${icon('search', 20)}<div class="tx"><b>正在排查冲突 Mod${b.step ? `（第 ${b.step} / 约 ${b.total} 轮）` : ''}</b>
            <p>${b.testing ? `当前测试 ${b.testing} / ${b.of} 个 Mod。` : '正在准备首轮测试…'}${last}过程中游戏窗口会自动启停，请勿手动操作，结束后将自动还原 Mod 状态。</p></div>
            <div class="actions"><button type="button" class="btn" data-act="bisect-cancel">${icon('x')}停止</button></div></div>`;
    }
    const files = b.files || [];
    const btns = files.map((f) => `<button type="button" class="btn${files.length === 1 ? ' pri' : ''}" data-act="bisect-disable" data-v="${esc(f.file)}">禁用「${esc(f.name)}」</button>`).join('');
    return `<div class="banner${files.length ? '' : ' info'}" role="status">${icon(files.length ? 'alert' : 'check', 20)}<div class="tx"><b>${files.length ? '已定位冲突 Mod' : b.phase === 'cancelled' ? '排查已停止' : '排查完成'}</b><p>${esc(b.msg || '')}${b.step ? ` 共测试 ${b.step} 轮。` : ''}</p></div>
        <div class="actions">${btns}<button type="button" class="btn ghost" data-act="bisect-dismiss">关闭</button></div></div>`;
}

// ---------- Mod 的链接 ----------
export function modLinksPop(m) {
    const meta = m.meta || {};
    const q = encodeURIComponent(meta.name || m.name);
    const links = [
        ['项目主页', meta.homepage], ['源代码', meta.sources], ['问题反馈', meta.issues],
        ['Modrinth 搜索', `https://modrinth.com/mods?q=${encodeURIComponent(meta.id || m.name)}`],
        ['MC百科 搜索', `https://search.mcmod.cn/s?key=${q}`],
    ].filter(([, u]) => u && /^https?:\/\//i.test(u));
    return `<div class="pop-h">${esc(m.name)}</div>`
        + (meta.authors?.length ? `<p class="pop-note">作者：${esc(meta.authors.join('、'))}</p>` : '')
        + (meta.description ? `<p class="pop-note">${esc(meta.description.slice(0, 240))}</p>` : '')
        + links.map(([t, u]) => `<button type="button" class="pop-item" data-act="open-url" data-v="${esc(u)}">${icon('link', 14)}<span class="tx"><span class="nm">${t}</span><span class="sb mono">${esc(u.replace(/^https?:\/\//, '').slice(0, 48))}</span></span></button>`).join('');
}

// ---------- 存档历史 ----------
const REASON = { manual: '手动备份', auto: '退出时自动备份', 'before-restore': '恢复前备份', 'before-sync': '同步前备份' };

export function worldHistPop(w, list) {
    const size = (b) => (b >= 1048576 ? `${Math.round(b / 1048576)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
    return `<div class="pop-h">「${esc(w.name)}」历史快照</div>`
        + (list === null ? '<p class="pop-note">正在加载…</p>' : list.length
            ? list.map((h, k) => `<div class="pop-row">${icon(h.device.includes('手机') ? 'smartphone' : 'monitor', 15)}<span class="tx"><span class="nm">${ago(h.at)} · ${esc(REASON[h.reason] || h.reason)}</span><span class="sb">${esc(h.device)} · ${h.files} 个文件 · ${size(h.size)}</span></span>${k === 0 ? '<span class="chip ok">最新</span>' : `<button type="button" class="btn sm" data-act="world-restore" data-v="${esc(w.folder)}" data-id="${esc(h.id)}">恢复</button>`}</div>`).join('')
            : '<p class="pop-note">暂无快照。退出游戏时会自动创建，也可立即手动备份。</p>')
        + `<div class="pop-act"><button type="button" class="btn sm" data-act="world-snap" data-v="${esc(w.folder)}">${icon('plus', 13)}立即备份</button></div>`;
}

// ---------- 手机电脑同步：局域网直传 ----------
function lanPanel(c) {
    const l = c.R.lan;
    if (!l) return '';
    const dev = (d, kind) => `<div class="row dir"><span class="tile" style="--h:${(d.name.charCodeAt(0) * 41) % 360}">${icon(kind === 'peer' ? 'monitor' : 'smartphone', 15)}</span>
        <span class="tx"><span class="nm">${esc(d.name)}</span><span class="sb">${kind === 'peer' ? '可同步实例与存档' : '已授权连接本机'} · ${ago(d.added)}配对</span></span>
        <span class="tags"></span>
        ${kind === 'peer' ? `<button type="button" class="btn sm" data-act="lan-browse" data-id="${esc(d.id)}">${icon('download', 13)}浏览实例</button>` : '<span></span>'}
        <button type="button" class="btn sm ghost danger" data-act="lan-forget" data-id="${esc(d.id)}">移除</button></div>`;
    const list = [...l.peers.map((d) => dev(d, 'peer')), ...l.clients.map((d) => dev(d, 'client'))];
    return `<section class="panel" id="lanPanel"><h2 class="ph">设备同步</h2>
        <p class="note">在同一局域网内直传实例与存档</p>
        <div class="kv"><div class="k"><b>本机名称</b></div>
            <div class="v"><b>${esc(l.me.name)}</b><button type="button" class="btn sm" data-act="lan-rename">${icon('keyboard', 13)}重命名</button></div></div>
        <div class="kv"><div class="k"><b>允许局域网连接</b>${l.enabled ? `<small>端口 ${l.port}</small>` : ''}</div>
            <div class="v"><input type="checkbox" class="switch" id="lanOn"${l.enabled ? ' checked' : ''} aria-label="允许局域网连接"></div></div>
        <div class="rows">${list.length ? list.join('') : '<div class="row empty">暂无已配对设备</div>'}</div>
        <div class="actions"><button type="button" class="btn pri" data-act="lan-code">${icon('smartphone')}生成配对码</button><button type="button" class="btn" data-act="lan-join">${icon('plus')}输入配对码</button></div>
    </section>`;
}

export function lanCodePop(p) {
    return `<div class="pop-h">配对新设备</div>
        <div class="lan-qr" aria-label="配对二维码">${p.svg}</div>
        <p class="pop-note">扫描二维码或在其他设备上输入下方配对码（10 分钟内有效）</p>
        <pre class="lan-code mono">${esc(p.code)}</pre>
        <div class="pop-act"><button type="button" class="btn sm" data-act="lan-copy" data-v="${esc(p.code)}">${icon('copy', 13)}复制配对码</button></div>`;
}

export function realLanDrawer(c) {
    const d = c.S.drawer;
    const dirs = c.DIRS.filter((x) => x.access === 'direct');
    let body;
    if (d.state === 'loading') body = '<p class="note">正在连接设备…</p>';
    else if (d.state === 'err') body = `<p class="callout warn">${icon('alert', 14)}<span>${esc(d.msg)}</span></p>`;
    else {
        body = `<p class="note">选择要同步到本机的实例。游戏核心将从下载源获取，Mod、配置与存档由「${esc(d.peerName)}」直传。</p>
            <label class="field" for="lanDir"><span>目标游戏目录</span><select id="lanDir">${dirs.map((x) => `<option value="${esc(x.id)}">${esc(x.name)} · ${esc(x.path)}</option>`).join('')}</select></label>
            <div class="rows">${d.list.length ? d.list.map((x) => `<div class="row lan-inst"><span class="tile" style="--h:${(x.name.charCodeAt(0) * 37) % 360}">${esc(x.name[0] || '?')}</span>
                <span class="tx"><span class="nm">${esc(x.name)}</span><span class="sb">${esc(x.mc || '未知版本')}${x.loader ? ` · ${esc(x.loader)} ${esc(x.loaderVersion || '')}` : ' · 原版'} · ${x.worlds.length} 个世界 · ${esc(x.launcher)}</span></span>
                <button type="button" class="btn sm" data-act="lan-pull" data-v="${esc(x.key)}">${icon('download', 13)}同步到本机</button></div>`).join('') : '<div class="row empty">对方暂无可用实例</div>'}</div>`;
    }
    return `<section class="drawer" role="dialog" aria-label="浏览设备实例">
        <header class="dr-head"><h2>${esc(d.peerName || '远端设备')} 的实例</h2><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body">${body}</div>
    </section>`;
}

function syncCard(c, i) {
    const l = i.link;
    if (!l) return '';
    const worlds = i.worlds.map((w) => {
        const synced = l.worlds?.[w.folder];
        return `<div class="mrow"><span class="tx"><span class="nm">${esc(w.name)}</span><span class="sb">${synced ? '已同步' : '未同步'}</span></span><button type="button" class="btn sm" data-act="lan-sync" data-v="${esc(w.folder)}"${c.RUN.get(i.id) ? ' disabled' : ''}>${icon('refresh', 13)}同步</button></div>`;
    }).join('');
    return `<section class="card"><h3>${ico('sky', 'smartphone')}与「${esc(l.peerName || '另一台设备')}」同步</h3>
        
        ${worlds ? `<div class="mini-rows">${worlds}</div>` : '<p class="note">当前实例暂无存档。</p>'}</section>`;
}

// ---------- 资源中心：搜索 Modrinth、装进实例 ----------
const KIND_NAME = { mod: 'Mod', resourcepack: '资源包', shader: '光影', modpack: '整合包' };
const num = (n) => (n >= 1e8 ? `${(n / 1e8).toFixed(1)} 亿` : n >= 1e4 ? `${Math.round(n / 1e4)} 万` : String(n));

export function resTarget(c) {
    const r = c.R.res;
    const ok = c.INSTANCES.filter((x) => x.real && !x.installing && (r.kind !== 'mod' || x.loader));
    return ok.find((x) => x.id === r.inst) || ok.find((x) => x.id === c.S.inst) || ok[0] || null;
}

function resSearch(c) {
    const r = c.R.res;
    const t = resTarget(c);
    const insts = c.INSTANCES.filter((x) => x.real && !x.installing && (r.kind !== 'mod' || x.loader));
    const dirs = c.DIRS.filter((x) => x.access === 'direct');
    const target = r.kind === 'modpack'
        ? `<div class="toolbar res-target"><span class="note">安装目录</span>
            <select id="packDir" aria-label="安装目录">${dirs.map((x) => `<option value="${esc(x.id)}">${esc(x.name)} · ${esc(x.path)}</option>`).join('')}</select>
            <span class="sp"></span><button type="button" class="btn" data-act="share-import">${icon('link')}导入分享码</button><button type="button" class="btn" data-act="pack-file">${icon('folder')}导入本地整合包</button></div>`
        : `<div class="toolbar res-target">
        <span class="note">安装至</span>
        <select id="resInst" aria-label="目标实例">${insts.map((x) => `<option value="${esc(x.id)}"${t && t.id === x.id ? ' selected' : ''}>${esc(x.name)}（${esc(x.mc)}${x.loader ? ` · ${esc(x.loader)}` : ''}）</option>`).join('')}</select>
        <label class="tick"><input type="checkbox" id="resFit"${r.fit ? ' checked' : ''}> 仅显示兼容版本</label>
        <span class="sp"></span><span class="note">来源：${r.source === 'curseforge' ? 'CurseForge' : 'Modrinth'}${r.via ? ' · 译名参考 MC百科' : r.total ? ` · 共 ${num(r.total)} 项` : ''}</span>
    </div>`;
    const head = `<div class="toolbar">
        <label class="filter grow" for="resQ">${icon('search', 14)}<input id="resQ" type="search" placeholder="搜索 ${KIND_NAME[r.kind]}，按回车确认" value="${esc(r.q)}" autocomplete="off"></label>
        ${seg('res-src', [['modrinth', 'Modrinth'], ['curseforge', 'CurseForge']], r.source)}
        ${seg('res-sort', [['relevance', '相关性'], ['downloads', '下载量'], ['updated', '最近更新']], r.sort)}
    </div>
    ${target}`;
    if (!t && r.kind === 'mod') return head + '<section class="card"><h3>暂无支持 Mod 的实例</h3><p>请先创建一个包含 Fabric、Forge 或 NeoForge 的实例。</p></section>';
    // 占位行和结果行一样高，结果出来时页面不跳；新出来的结果一行行淡入（只在刚搜到的那一次）
    const skel = (n) => Array.from({ length: n }, (_, k) => `<div class="row res skel" aria-hidden="true" style="--i:${k}"><span class="sk sq"></span><span class="sk-tx"><span class="sk ln"></span><span class="sk ln s"></span></span><span class="sk pill"></span></div>`).join('');
    const from = r.fresh ? r.freshFrom || 0 : Infinity;
    let body;
    if (r.source === 'curseforge' && !c.R.cf) body = `<p class="callout warn">${icon('alert', 14)}<span>CurseForge 暂时无法连接，请切换至 Modrinth</span></p>`;
    else if (r.error) body = `<p class="callout warn">${icon('alert', 14)}<span>${esc(r.error)}</span></p>`;
    else if (r.loading && !r.hits.length) body = skel(8);
    else if (!r.hits.length) body = '<div class="row empty">未找到相关结果，可尝试更换关键词或取消「仅显示兼容版本」</div>';
    else body = r.hits.map((h, k) => `<div class="row res${k >= from ? ' in' : ''}"${k >= from ? ` style="--i:${Math.min(k - from, 12)}"` : ''} data-act="res-open" data-id="${esc(h.id)}" tabindex="0">
        ${h.icon ? `<img class="ricon" src="${esc(h.icon)}" alt="" loading="lazy" width="40" height="40">` : `<span class="tile" style="--h:${(h.title.charCodeAt(0) * 37) % 360}">${esc(h.title[0] || '?')}</span>`}
        <span class="tx"><span class="nm">${esc(h.title)}${h.zh ? ` <span class="zh">${esc(h.zh)}</span>` : ''} <small>${esc(h.author)}</small></span><span class="sb">${esc(h.description)}</span></span>
        <span class="tags"><span class="chip">${icon('download', 12)} ${num(h.downloads)}</span></span>
    </div>`).join('') + (r.loading ? skel(3) : r.hits.length < r.total ? '<div class="actions"><button type="button" class="btn" data-act="res-more">加载更多</button></div>' : '');
    const unfit = r.unfit && r.hits.length && t ? `<p class="callout warn">${icon('alert', 14)}<span>以下项目暂无适配「${esc(t.name)}」的版本</span></p>` : '';
    return head + unfit + `<div class="rows" id="resList">${body}</div>`;
}

// 资源详情：介绍、链接、版本，装之前列出要带的前置
export function realResDrawer(c) {
    const d = c.S.drawer;
    const p = d.project;
    const t = resTarget(c);
    let body;
    if (d.state === 'loading') body = '<p class="note">正在加载…</p>';
    else if (d.state === 'err') body = `<p class="callout warn">${icon('alert', 14)}<span>${esc(d.msg)}</span></p>`;
    else if (d.state === 'plan') {
        body = `<p>将安装以下文件至「${esc(t?.name || '')}」：</p>
            <div class="rows">${d.plan.map((it) => `<div class="row plan"><span class="tx"><span class="nm">${esc(it.title || it.file.filename)} <span class="mono">${esc(it.version)}</span></span><span class="sb">${it.dep ? '必需前置（自动安装）' : '已选项目'}${it.replaces ? ` · 替换旧版 ${esc(it.replaces)}` : ''} · ${(it.file.size / 1048576).toFixed(1)} MB</span></span></div>`).join('')}</div>`;
    } else {
        const links = Object.entries({ [c.R.res.source === 'curseforge' ? 'CurseForge' : 'Modrinth']: p.links.page, 源代码: p.links.source, 问题反馈: p.links.issues, Wiki: p.links.wiki, Discord: p.links.discord, 'MC百科': `https://search.mcmod.cn/s?key=${encodeURIComponent(p.title)}` }).filter(([, u]) => u);
        body = `<div class="res-head">${p.icon ? `<img src="${esc(p.icon)}" alt="" width="56" height="56">` : ''}<div><p>${esc(p.description)}</p><p class="note">${num(p.downloads || 0)} 次下载${p.license ? ` · ${esc(p.license)}` : ''}${p.clientSide === 'required' && p.serverSide === 'unsupported' ? ' · 仅客户端' : ''}</p></div></div>
            <div class="chips-row">${links.map(([n, u]) => `<button type="button" class="btn sm" data-act="open-url" data-v="${esc(u)}">${icon('link', 12)}${n}</button>`).join('')}</div>
            <h3 class="sub">${d.pack ? '可用版本' : `适配「${esc(t?.name || '')}」的版本`}</h3>
            <div class="rows">${d.versions === null ? '<div class="row empty">正在加载…</div>' : d.versions.length ? d.versions.slice(0, 8).map((v) => `<div class="row ver"><span class="tx"><span class="nm mono">${esc(v.number)}</span><span class="sb">${v.kind === 'release' ? '正式版' : v.kind === 'beta' ? '测试版' : '开发版'} · ${esc(v.date.slice(0, 10))} · ${esc(v.gameVersions.slice(-3).join(' '))}</span></span><button type="button" class="btn sm" data-act="${d.pack ? 'pack-ver' : 'res-plan'}" data-v="${esc(v.id)}">安装</button></div>`).join('') : '<div class="row empty">暂无适配当前实例的版本</div>'}</div>`;
    }
    const primary = d.state === 'plan'
        ? `<button type="button" class="go" id="drCreate" data-act="dr-create">${icon('download', 22)}<span class="txt"><span class="lbl">确认安装</span><span class="sub">共 ${d.plan.length} 个文件</span></span></button>`
        : d.state === 'ok' && d.versions?.length ? `<button type="button" class="go" id="drCreate" data-act="dr-create">${icon('download', 22)}<span class="txt"><span class="lbl">${d.pack ? '安装为新实例' : `安装至「${esc(t?.name || '')}」`}</span><span class="sub">${d.pack ? '最新正式版' : '最新正式版 · 自动补全前置'}</span></span></button>` : '';
    return `<section class="drawer" role="dialog" aria-label="${esc(p?.title || '资源详情')}">
        <header class="dr-head"><h2>${esc(p?.title || d.title || '')}</h2><button type="button" class="iconbtn" data-act="dr-close" aria-label="关闭" title="关闭（Esc）">${icon('x')}</button></header>
        <div class="dr-body">${body}</div>
        <footer class="dr-foot"><span class="hint">${d.state === 'plan' ? '' : `来源：${c.R.res.source === 'curseforge' ? 'CurseForge' : 'Modrinth'}`}</span>${primary}</footer>
    </section>`;
}

// Mod 标签上的「检查更新」结果
export function modUpdates(c) {
    const u = c.R.updates.get(c.inst.id);
    if (!u) return '';
    if (u.loading) return '<p class="note">正在检查 Mod 更新…</p>';
    if (u.error) return `<p class="callout warn">${icon('alert', 14)}<span>${esc(u.error)}</span></p>`;
    if (!u.updates.length) return `<p class="note">已检查 ${u.known} / ${u.total} 个 Mod，均为最新版本。</p>`;
    return `<section class="panel upd"><h2 class="ph">可更新（${u.updates.length}）</h2>
        <p class="note">整合包中的 Mod 版本通常经过适配，批量更新可能引发兼容问题；旧文件将移至回收站。</p>
        <div class="rows">${u.updates.map((x, k) => `<div class="row upd-row"><span class="tx"><span class="nm">${esc(x.title)}</span><span class="sb mono">${esc(x.from)} → ${esc(x.to)}${x.kind !== 'release' ? '（测试版）' : ''}</span></span><button type="button" class="btn sm" data-act="mod-up-one" data-k="${k}">更新</button></div>`).join('')}</div>
        <div class="actions"><button type="button" class="btn pri" data-act="mod-up-all">${icon('arrowUp')}全部更新</button></div></section>`;
}

// ---------- 智能汉化（5.14） ----------
export function zhPanel(c) {
    if (c.plugOff('zh')) return '';
    const z = c.R.zh.get(c.inst.id);
    if (!z) return '';
    if (z.loading) return '<p class="note">正在扫描 Mod 语言文件…</p>';
    if (z.error) return `<p class="callout warn">${icon('alert', 14)}<span>${esc(z.error)}</span></p>`;
    const tok = Math.round((z.missingChars / 3.2) * 2.4 / 1000);
    return `<section class="panel zh"><h2 class="ph">模组汉化</h2>
        <p class="note">共 ${z.total} 条词条（自带 ${z.own}${z.community ? ` · 社区汉化 ${z.community}` : ''}${z.ai ? ` · AI 翻译 ${z.ai}` : ''} · <b>待补全 ${z.missing}</b>）。以独立资源包生效，不修改 Mod 原文件，随时可移除。</p>
        ${z.missing ? `<div class="kv"><div class="k"><b>使用社区汉化</b><small>优先应用 CFPA 社区人工汉化包，准确度更高</small></div><div class="v"><input type="checkbox" class="switch" id="zhCom" checked aria-label="使用社区汉化"></div></div>
        <div class="kv"><div class="k"><b>AI 补全剩余词条</b><small>${z.trSource ? `使用「${esc(z.trSource)}」结合游戏术语表翻译，预计消耗 ≤ ${Math.max(1, tok)}k token` : '未配置 AI 源，请先前往设置添加（仍可单独使用社区汉化）'}</small></div><div class="v"><input type="checkbox" class="switch" id="zhAi"${z.trSource ? ' checked' : ' disabled'} aria-label="AI 补全剩余词条"></div></div>` : ''}
        ${zhPick(z)}
        <div class="actions">${z.missing ? `<button type="button" class="btn pri" data-act="zh-run">${icon('globe')}开始汉化</button>` : ''}${z.pack ? `<button type="button" class="btn ghost" data-act="zh-remove">移除汉化包</button>` : ''}${z.trSource ? '' : '<button type="button" class="btn ghost" data-act="ai-settings">配置 AI 源</button>'}</div>
    </section>`;
}

// 只补其中几个：一个都不勾就是全部
function zhPick(z) {
    const miss = (z.mods || []).filter((m) => m.missing > 0).sort((a, b) => b.missing - a.missing);
    if (miss.length < 2) return '';
    return `<details class="zh-pick"><summary>选择特定 Mod（默认全部 ${miss.length} 个）</summary>
        <div class="zh-list">${miss.map((m) => `<label class="tick" title="${esc(m.file)}"><input type="checkbox" value="${esc(m.file)}"><span class="mono">${esc(m.file.replace(/\.jar$/i, ''))}</span><small>缺 ${m.missing} 条</small></label>`).join('')}</div></details>`;
}

export function zhChip(c, m) {
    if (c.plugOff('zh')) return '';
    const s = c.R.zh.get(c.inst.id)?.mods?.find((x) => x.file === m.file || x.file === m.file + '.disabled');
    if (!s || !s.total) return '';
    if (s.own >= s.total) return '<span class="chip ok">自带中文</span>';
    if (!s.missing) return `<span class="chip acc">${s.ai ? 'AI 汉化' : '社区汉化'}</span>`;
    return `<span class="chip warn" title="缺失 ${s.missing} 条中文">${s.own ? '部分汉化' : '未汉化'}</span>`;
}

// ---------- 流畅优先：性能调度和低配优化包（5.8） ----------
function perfPanel(c) {
    const i = c.inst;
    const g = i.cfgReal || {};
    const p = i.perf;
    const sw = (k, on, label, hint) => `<div class="kv"><div class="k"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</div><div class="v"><input type="checkbox" class="switch" data-rcfg="${k}"${on ? ' checked' : ''} aria-label="${label}"></div></div>`;
    const gpus = p?.gpus || c.R.gpus || [];
    const two = gpus.length > 1;
    let pack;
    if (!i.loader) pack = '<p class="note">原版不支持安装优化 Mod，可新建 Fabric 实例后启用。</p>';
    else if (!p) pack = `<div class="actions"><button type="button" class="btn" data-act="perf-load">${icon('search')}查看可用优化 Mod</button></div>`;
    else if (p.loading) pack = '<p class="note">正在获取适配版本…</p>';
    else if (p.error) pack = `<p class="callout warn">${icon('alert', 14)}<span>${esc(p.error)}</span></p>`;
    else {
        const label = { have: chip('ok', '已安装'), none: chip('', '暂无适配'), conflict: chip('warn', '冲突') };
        pack = `<div class="rows">${p.entries.map((e) => `<label class="row perf-row"${e.state === 'ok' ? ` for="pf-${esc(e.slug)}"` : ''}>
            ${e.state === 'ok' ? `<input type="checkbox" id="pf-${esc(e.slug)}" data-pf="${esc(e.slug)}" checked>` : '<span></span>'}
            <span class="tx"><span class="nm">${esc(e.name)}</span><span class="sb">${esc(e.what)}${e.note ? ` · ${esc(e.note)}` : ''}</span></span>
            <span class="tags">${label[e.state] || ''}</span></label>`).join('')}</div>
            <div class="actions">${p.entries.some((e) => e.state === 'ok') ? `<button type="button" class="btn pri" data-act="perf-apply">${icon('plus')}安装所选</button>` : ''}${p.added.length ? `<button type="button" class="btn ghost danger" data-act="perf-remove">移除已添加的 ${p.added.length} 个</button>` : ''}</div>`;
    }
    return `<section class="panel"><h2 class="ph">流畅优先</h2>
        ${gpus.length ? `<p class="note">已检测显卡：${gpus.map((x) => `${esc(x.name)}${x.vramMb >= 1024 ? `（${Math.round(x.vramMb / 1024)} GB 显存）` : ''}`).join('、')}</p>` : ''}
        ${sw('gpu', g.gpuHigh, '优先使用独立显卡', two ? '避免笔记本游戏默认运行在核显上' : '当前仅检测到单块显卡')}
        ${sw('prio', g.priorityHigh, '提高进程优先级', '')}
        ${sw('throttle', g.noThrottle, '后台保持全速运行', '')}
        <div class="hl-box${c.S.hl === 'perf' ? ' hl' : ''}" id="perfPack"><h3 class="sub">性能优化包</h3>
        ${pack}</div>
    </section>`;
}
