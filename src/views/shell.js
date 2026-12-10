// 外壳：左栏实例列表、账户、启动按钮。启动按钮在任何页面都在同一个位置
import { esc, block, head, clock } from '../ui.js';
import { icon } from '../icons.js';
import { ORG, PICK, dirName, sortDirs, sortInsts } from '../rail.js';

const match = (i, q) => `${i.name} ${i.mc} ${i.loader || '原版'}`.toLowerCase().includes(q);
// 定制版预览时左栏只有定制包带来的实例
const pool = (c) => c.INSTANCES.filter((i) => !!i.distro === !!c.S.distOn);

// 按显示顺序分好组：置顶、拖过的顺序；筛选时只留对得上的，折叠的目录筛选时也展开
function groups(c) {
    const q = c.S.filter.trim().toLowerCase();
    return sortDirs(c.DIRS)
        .map((d) => ({ d, list: sortInsts(d.id, pool(c).filter((i) => i.dir === d.id && (!q || match(i, q)))), closed: !q && ORG.closed.includes(d.id) }))
        // 自己加的空目录也显示（刚新建的，好往里放实例）；筛选时只看有结果的
        .filter((g) => g.list.length || (!q && g.d.manual));
}

// 左栏当前看得见的实例，按显示顺序（列表顺序不随游玩时间变，位置好记）
export function visibleIds(c) {
    return groups(c).flatMap((g) => (g.closed ? [] : g.list.map((i) => i.id)));
}

export function railHTML(c) {
    const q = c.S.filter.trim();
    const gs = groups(c);
    if (!gs.length) {
        return q ? `<p class="rail-empty">未找到「${esc(c.S.filter)}」，按 <kbd>Esc</kbd> 清空筛选。</p>`
            : `<p class="rail-empty">暂无实例，点击上方 ＋ 新建。</p>${newDirRow(c)}`;
    }
    // 选中的高亮是单独一层，换实例时它滑过去，列表项本身不动
    return '<i class="rail-sel" id="railSel" aria-hidden="true"></i>' + gs.map((g) => groupHTML(g, c)).join('') + (q ? '' : newDirRow(c));
}

const newDirRow = (c) => (c.real ? `<button type="button" class="g-new" data-act="dir-new" title="选择或新建一个文件夹，作为新的实例目录">${icon('folderPlus', 14)}<span>新建实例目录</span></button>` : '');

function groupHTML({ d, list, closed }, c) {
    const pinned = ORG.pinDirs.includes(d.id);
    const picked = PICK.has('dir:' + d.id);
    const hasSel = closed && list.some((i) => i.id === c.S.inst);
    const body = closed ? '' : list.length ? list.map((i) => itemHTML(i, c)).join('') : '<p class="g-empty">暂无实例，可将实例拖到这里</p>';
    return `<div class="gblock${closed ? ' closed' : ''}" data-dir="${esc(d.id)}">
        <div class="group${picked ? ' pick' : ''}${hasSel ? ' has-sel' : ''}" data-act="grp" data-id="${esc(d.id)}" role="button" aria-expanded="${!closed}" title="${ORG.mini ? `${esc(dirName(d))}&#10;` : ''}${esc(d.path)}">
            <span class="gchk" aria-hidden="true">${icon('check', 11)}</span>${icon('chevron', 12)}<span class="gn">${esc(dirName(d))}</span>${pinned ? `<span class="gpin" title="已置顶">${icon('pin', 11)}</span>` : ''}<span class="gc">${list.length}</span>
            <button type="button" class="gm" data-act="grp-menu" data-id="${esc(d.id)}" aria-label="目录操作" title="更多操作">${icon('more', 15)}</button>
        </div>${body}</div>`;
}

function itemHTML(i, c) {
    const sel = i.id === c.S.inst;
    const picked = PICK.has(i.id);
    const pinned = ORG.pins.includes(i.id);
    return `<button type="button" class="item${sel ? ' sel' : ''}${picked ? ' pick' : ''}" data-act="sel" data-id="${esc(i.id)}" role="option" aria-selected="${sel}"${ORG.mini ? ` title="${esc(i.name)} · ${esc(i.mc)}"` : ''}>
        <span class="ichk" aria-hidden="true">${icon('check', 12)}</span>${block(i.block, 32)}
        <span class="tx"><span class="nm">${pinned ? `<span class="ipin" title="已置顶">${icon('pin', 11)}</span>` : ''}${esc(i.name)}</span><span class="sb">${esc(i.mc)} · ${i.loader ? esc(i.loader) : '原版'}</span></span>
        <span class="st" data-st="${esc(i.id)}">${railStatus(i, c)}</span>
    </button>`;
}

export function railStatus(i, c) {
    const r = c.RUN.get(i.id);
    if (i.installing) return `<span class="ring" style="--p:${i.installing.pct}" title="安装中 ${i.installing.pct}%"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8"/><circle class="fg" cx="10" cy="10" r="8"/></svg></span>`;
    if (r?.phase === 'running') return '<i class="dot run" title="运行中"></i>';
    if (r?.phase === 'crashed') return '<i class="dot bad" title="已崩溃"></i>';
    if (r) return '<i class="dot busy" title="正在启动"></i>';
    if (i.sync.on) return `<span class="syncmark" title="已开启设备同步">${icon('smartphone', 13)}</span>`;
    return '';
}

export function acctHTML(c) {
    const a = c.ACCOUNTS.find((x) => x.id === c.S.account) || c.ACCOUNTS[0];
    return `${head(a.face, 30)}<span class="tx"><span class="nm">${esc(a.name)}</span><span class="sb">${esc(a.label)}${c.real ? '' : ' · 默认账户'}</span></span>${icon('chevron', 14)}`;
}

// 启动按钮：状态变了才整块重画，进度和文字原地改，免得按下去的那一刻按钮被换掉
export function launchKey(c) {
    const i = c.inst;
    if (!i) return 'none';
    if (i.installing) return i.id + ':install';
    const r = c.RUN.get(i.id);
    return i.id + ':' + (!r ? 'idle' : r.phase === 'running' ? 'run' : r.phase === 'crashed' ? 'bad' : 'busy');
}

export function launchVals(c) {
    const i = c.inst;
    if (!i) return { lbl: '新建实例', sub: '暂无可用实例' };
    if (i.installing) return { lbl: `安装中 ${i.installing.pct}%`, sub: i.installing.stage, p: i.installing.pct };
    const r = c.RUN.get(i.id);
    const a = c.account(i);
    if (c.real) {
        if (!r) return { lbl: '启动', sub: a.none ? '请先添加账户' : `${i.name} · ${a.name}` };
        switch (r.phase) {
            case 'account': return { lbl: '验证账户', sub: r.detail || a.name, p: 4 };
            case 'files': return { lbl: `校验文件 ${r.pct || 0}%`, sub: r.detail || '', p: 6 + Math.round((r.pct || 0) * 0.74) };
            case 'java': return { lbl: r.java ? `启动 Java ${r.java}` : '准备 Java', sub: r.detail || i.name, p: 84 };
            case 'window': return { lbl: '等待游戏窗口', sub: i.name, p: 95 };
        }
    }
    if (!r) return { lbl: '启动', sub: `${i.name} · ${a.name}` };
    switch (r.phase) {
        case 'account': return { lbl: '验证账户', sub: a.id === 'msa' ? '微软账户有效' : '离线账户', p: 6 };
        case 'files': return { lbl: `校验文件 ${r.pct}%`, sub: r.missing ? `正在补全 ${r.missing} 个文件` : '文件完整', p: 6 + Math.round(r.pct * 0.74) };
        case 'java': return { lbl: `启动 Java ${r.java}`, sub: i.name, p: 84 };
        case 'window': return { lbl: '等待游戏窗口', sub: r.opts?.v ? `启动后自动进入「${r.opts.v}」` : i.name, p: 95 };
        case 'running': return { lbl: '运行中', sub: `${clock(Math.floor((Date.now() - r.started) / 1000))} · 点击查看日志` };
        case 'crashed': return { lbl: '游戏崩溃', sub: '点击查看原因与修复方案' };
    }
    return { lbl: '', sub: '' };
}

export function launchHTML(c) {
    return plugLaunch(c) + launchMain(c);
}

// 脚本插件能在启动按钮旁边放一个小按钮（contributes.launch），点了打开它的页面
function plugLaunch(c) {
    const list = (c.R?.plug?.contrib?.scripts || []).filter((s) => s.launch && s.page).slice(0, 2);
    return list.map((s) => `<button type="button" class="iconbtn plug-launch" data-act="pl-open" data-id="${esc(s.plugin)}" title="${esc(s.launch.title || s.name)}（插件）" aria-label="${esc(s.launch.title || s.name)}">${icon('plug', 16)}</button>`).join('');
}

function launchMain(c) {
    const kind = launchKey(c).split(':')[1] || 'none';
    const v = launchVals(c);
    const inner = (ic) => `<span class="orb">${icon(ic, 18)}</span><span class="txt"><span class="lbl">${esc(v.lbl)}</span><span class="sub">${esc(v.sub)}</span></span>`;
    switch (kind) {
        case 'idle':
            return `<button type="button" class="go" data-act="launch" aria-keyshortcuts="Enter">${inner('play')}<kbd>Enter</kbd></button>`;
        case 'busy':
            return `<button type="button" class="go busy" style="--p:${v.p}%" aria-busy="true"><span class="fill"></span>${inner('zap')}</button>`;
        case 'install':
            return `<button type="button" class="go busy" style="--p:${v.p}%" aria-busy="true"><span class="fill"></span>${inner('download')}</button>`;
        case 'run':
            return `<button type="button" class="stopbtn" data-act="stop" title="结束游戏" aria-label="结束游戏">${icon('stop', 16)}<span>结束</span></button>`
                + `<button type="button" class="go run" data-act="run-log"><span class="orb live">${icon('play', 18)}</span><span class="txt"><span class="lbl">${esc(v.lbl)}</span><span class="sub">${esc(v.sub)}</span></span></button>`;
        case 'bad':
            return `<button type="button" class="go bad" data-act="crash-view">${inner('alert')}</button>`;
        default:
            return `<button type="button" class="go" data-act="new-inst">${inner('plus')}</button>`;
    }
}
