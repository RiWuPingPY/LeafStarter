// 左栏的整理：整栏收起、目录折叠、拖拽排序、置顶、右键菜单、多选后批量转移 / 删除、新建实例目录。
// 排序、置顶、折叠、目录的名字是界面上的偏好，存在本机；转移、删除、新建目录走后端（只在桌面版里）
import { $, $$, esc, store, toast, ask, askText, askCheck } from './ui.js';
import { icon } from './icons.js';
import { REAL, invoke, R } from './real.js';

const DEF = { mini: false, closed: [], dirOrder: [], pinDirs: [], pins: [], order: {}, names: {} };
const saved = store.get('railOrg', {}) || {};
export const ORG = {};
for (const [k, v] of Object.entries(DEF)) ORG[k] = Array.isArray(v) ? (Array.isArray(saved[k]) ? saved[k] : []) : typeof v === 'object' ? (saved[k] && typeof saved[k] === 'object' && !Array.isArray(saved[k]) ? saved[k] : {}) : typeof saved[k] === typeof v ? saved[k] : v;
export const saveOrg = () => store.set('railOrg', ORG);

// 多选：实例 id，和 'dir:' + 目录 id
export const PICK = new Set();
let anchor = null; // Shift 连选的起点

export const dirName = (d) => ORG.names[d.id] || d.name;
const rank = (list, id) => {
    const k = list.indexOf(id);
    return k < 0 ? 1e9 : k;
};
const toggle = (list, id, on) => {
    const k = list.indexOf(id);
    if (on && k < 0) list.push(id);
    if (!on && k >= 0) list.splice(k, 1);
};

// 目录：置顶的在前，再按拖过的顺序，没排过的保持扫描时的顺序
export function sortDirs(dirs) {
    return dirs
        .map((d, k) => ({ d, k }))
        .sort((a, b) => (ORG.pinDirs.includes(b.d.id) - ORG.pinDirs.includes(a.d.id)) || (rank(ORG.dirOrder, a.d.id) - rank(ORG.dirOrder, b.d.id)) || (a.k - b.k))
        .map((x) => x.d);
}

// 目录里的实例：置顶的在前，再按拖过的顺序
export function sortInsts(dirId, list) {
    const order = ORG.order[dirId] || [];
    return list
        .map((i, k) => ({ i, k }))
        .sort((a, b) => (ORG.pins.includes(b.i.id) - ORG.pins.includes(a.i.id)) || (rank(order, a.i.id) - rank(order, b.i.id)) || (a.k - b.k))
        .map((x) => x.i);
}

// 实例改了名、转移到别的目录以后 id 变了：置顶、排序跟着换
export function renameId(from, to) {
    const p = ORG.pins.indexOf(from);
    if (p >= 0) ORG.pins[p] = to;
    for (const list of Object.values(ORG.order)) {
        const k = list.indexOf(from);
        if (k >= 0) list[k] = to;
    }
    saveOrg();
    // 「这几个前置其实不缺」的记录也跟过去
    const ok = store.get('depOk', {});
    if (ok[from]) {
        ok[to] = ok[from];
        ok[from] = undefined;
        store.set('depOk', JSON.parse(JSON.stringify(ok)));
    }
}

// 置顶的总排在前面：拖进置顶那几个中间就算置顶，拖到它们后面就取消；正好落在分界处不变
function pinByPos(pins, ids, id) {
    const pos = ids.indexOf(id);
    const n = ids.filter((x) => x !== id && pins.includes(x)).length;
    if (pos < n) toggle(pins, id, true);
    else if (pos > n) toggle(pins, id, false);
}

const mi = (act, ic, label, attrs = '', danger = false) => `<button type="button" class="pop-item${danger ? ' danger' : ''}" data-act="${act}" ${attrs}>${icon(ic, 15)}<span class="tx"><span class="nm">${label}</span></span></button>`;
const sep = '<div class="pop-sep"></div>';

export function createRail(api) {
    const { S } = api;
    const moves = new Map(); // 转移中的实例：旧 id → 新 id（扫描回来后选中、置顶跟过去）

    const pool = () => api.INSTANCES.filter((i) => !!i.distro === !!S.distOn);
    const dirOf = (id) => api.DIRS.find((d) => d.id === id);
    const instsIn = (dirId) => sortInsts(dirId, pool().filter((i) => i.dir === dirId));
    const running = (i) => {
        const r = api.RUN.get(i.id);
        return !!r && r.phase !== 'crashed';
    };

    function applyMini() {
        $('#app').classList.toggle('rail-mini', ORG.mini);
        const b = $('#railMini');
        if (b) {
            b.title = ORG.mini ? '展开侧栏（Ctrl B）' : '收起侧栏（Ctrl B）';
            b.setAttribute('aria-label', ORG.mini ? '展开侧栏' : '收起侧栏');
            b.setAttribute('aria-expanded', String(!ORG.mini));
        }
    }

    function setMini(on) {
        ORG.mini = on;
        saveOrg();
        applyMini();
        if (on) PICK.clear();
        api.paintRail();
        // 主区宽度变了：头图、指示条按新尺寸重画
        window.dispatchEvent(new Event('resize'));
    }

    // ---------- 多选 ----------
    function pickClick(el, e) {
        const id = el.dataset.id;
        const mod = e && (e.ctrlKey || e.metaKey);
        if (e?.shiftKey && anchor) {
            const ids = api.visibleIds();
            const a = ids.indexOf(anchor);
            const b = ids.indexOf(id);
            if (a >= 0 && b >= 0) {
                for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) PICK.add(x);
                api.paintRail();
                return true;
            }
        }
        if (!mod && !PICK.size) return false;
        if (PICK.has(id)) PICK.delete(id);
        else PICK.add(id);
        anchor = id;
        if (!PICK.size) anchor = null;
        api.paintRail();
        return true;
    }

    function batchHTML() {
        if (!PICK.size || ORG.mini) return '';
        const insts = [...PICK].filter((x) => !x.startsWith('dir:')).length;
        const dirs = PICK.size - insts;
        const what = [insts ? `${insts} 个实例` : '', dirs ? `${dirs} 个目录` : ''].filter(Boolean).join('、');
        return `<div class="rb-top"><b>已选 ${what}</b><span class="sp"></span><button type="button" class="link" data-act="pick-all">全选</button><button type="button" class="link" data-act="pick-done">完成</button></div>
            <div class="rb-act">${insts ? `<button type="button" class="btn sm" data-act="pick-move">${icon('folderIn', 14)}转移</button>` : ''}
            <button type="button" class="btn sm" data-act="pick-pin">${icon('pin', 14)}置顶</button>
            <button type="button" class="btn sm ghost danger" data-act="pick-del">${icon('trash', 14)}删除</button></div>`;
    }

    // ---------- 右键菜单 ----------
    function instMenu(i) {
        const pinned = ORG.pins.includes(i.id);
        const others = api.DIRS.filter((d) => d.id !== i.dir && d.access !== 'saf' && (d.access ?? 'direct') === 'direct');
        // 在线预览（官网演示）里复制、删除用原型自己的动作，没有的给个提示
        const A = REAL ? { ren: 'inst-rename', copy: 'inst-copy', del: 'inst-del' } : { ren: 'rail-demo', copy: 'copy', del: 'del-inst' };
        return mi('launch', 'play', '启动')
            + mi('rm-pin', 'pin', pinned ? '取消置顶' : '置顶', `data-id="${esc(i.id)}"`)
            + sep
            + mi(A.ren, 'pen', '重命名')
            + mi(A.copy, 'copy', '复制实例')
            + (others.length ? mi('rm-move', 'folderIn', '转移到…', `data-id="${esc(i.id)}"`) : '')
            + mi('folder', 'folder', '打开文件夹', 'data-v=""')
            + sep
            + mi('rm-pick', 'checkSquare', '选择多个', `data-id="${esc(i.id)}"`)
            + mi(A.del, 'trash', '删除', '', true);
    }

    function dirMenu(d) {
        const pinned = ORG.pinDirs.includes(d.id);
        const closed = ORG.closed.includes(d.id);
        return mi('rm-new-inst', 'plus', '在此新建实例', `data-id="${esc(d.id)}"`)
            + mi('rm-pin-dir', 'pin', pinned ? '取消置顶' : '置顶', `data-id="${esc(d.id)}"`)
            + mi('rm-rename-dir', 'pen', '重命名', `data-id="${esc(d.id)}"`)
            + mi('grp', 'chevron', closed ? '展开' : '折叠', `data-id="${esc(d.id)}"`)
            + mi('rm-fold-all', 'list', ORG.closed.length >= api.DIRS.length ? '全部展开' : '全部折叠')
            + ((d.access ?? 'direct') === 'direct' ? mi('rm-open-dir', 'folder', '打开文件夹', `data-id="${esc(d.id)}"`) : '')
            + sep
            + mi('rm-pick', 'checkSquare', '选择多个', `data-id="dir:${esc(d.id)}"`)
            + mi('rm-del-dir', 'trash', '移除目录…', `data-id="${esc(d.id)}"`, true);
    }

    function moveMenu(i) {
        const others = api.DIRS.filter((d) => d.id !== i.dir && (d.access ?? 'direct') === 'direct');
        return `<div class="pop-sub">转移「${esc(i.name)}」到</div>` + others.map((d) => mi('rm-move-to', 'folder', esc(dirName(d)), `data-id="${esc(i.id)}" data-to="${esc(d.id)}" title="${esc(d.path)}"`)).join('');
    }

    function onContext(e) {
        const el = e.target.closest('#railList .item, #railList .group');
        e.preventDefault();
        if (!el) return;
        const id = el.dataset.id;
        if (el.classList.contains('item')) {
            // 右键哪个就先选中哪个（像资源管理器一样），菜单里的操作都对它
            api.select(id);
            const i = api.byId(id);
            if (i) api.openPopAt(e.clientX, e.clientY, instMenu(i), 'menu');
        } else {
            const d = dirOf(id);
            if (d) api.openPopAt(e.clientX, e.clientY, dirMenu(d), 'menu');
        }
    }

    // ---------- 转移、删除 ----------
    async function transfer(ids, to) {
        const d = dirOf(to);
        const list = ids.map(api.byId).filter((i) => i && i.dir !== to);
        if (!d || !list.length) return;
        if (!REAL) return toast('预览模式不支持转移实例，桌面版可用');
        const busy = list.filter(running);
        if (busy.length) return toast(`「${busy.map((i) => i.name).join('、')}」正在运行，请先关闭游戏`);
        const names = list.length > 3 ? `「${list.slice(0, 3).map((i) => i.name).join('」「')}」等 ${list.length} 个实例` : `「${list.map((i) => i.name).join('」「')}」`;
        const shared = list.filter((i) => !i.isolatedDir);
        const note = shared.length ? `\n${shared.map((i) => `「${i.name}」`).join('')}未开启版本隔离，存档和 Mod 在原目录的公共文件夹里，不会随之转移。` : '';
        if (!(await ask(`将${names}转移到「${dirName(d)}」？\n版本文件夹会整体移动过去，所需的原版、库和资源文件会一并带上，到新目录后无需重新下载。${note}`, { ok: '转移' }))) return;
        let ok = 0;
        for (const i of list) {
            try {
                await invoke('transfer_instance', { dir: i.dir, name: i.name, to });
                moves.set(i.id, `${to}/${i.name}`);
                ok++;
            } catch (e) {
                toast(`「${i.name}」无法转移：${e}`, { ms: 8000 });
            }
        }
        PICK.clear();
        api.paintRail();
        if (ok) toast(`正在转移 ${ok} 个实例，可在「任务」页查看进度`);
    }

    async function delInsts(list) {
        if (!list.length) return true;
        if (!REAL) return toast('预览模式不支持删除实例'), false;
        const busy = list.filter(running);
        if (busy.length) return toast(`「${busy.map((i) => i.name).join('、')}」正在运行，请先关闭游戏`), false;
        const names = list.length > 3 ? `「${list.slice(0, 3).map((i) => i.name).join('」「')}」等 ${list.length} 个实例` : `「${list.map((i) => i.name).join('」「')}」`;
        if (!(await ask(`确定将${names}移至回收站？\n开启了版本隔离的实例，其存档、Mod 与配置会一并移入；可在系统回收站中还原。`, { ok: '删除', danger: true }))) return false;
        let ok = 0;
        for (const i of list) {
            try {
                await invoke('delete_instance', { dir: i.dir, name: i.name });
                ok++;
            } catch (e) {
                toast(`「${i.name}」：${e}`, { ms: 8000 });
            }
        }
        if (ok) toast(`已将 ${ok} 个实例移至回收站`);
        return true;
    }

    // 移除目录：默认只从列表里拿掉（文件不动），勾上才连文件夹放进回收站
    async function delDirs(dirs) {
        if (!dirs.length) return true;
        if (!REAL) return toast('预览模式不支持移除目录'), false;
        const n = dirs.reduce((s, d) => s + pool().filter((i) => i.dir === d.id).length, 0);
        const busy = pool().filter((i) => dirs.some((d) => d.id === i.dir) && running(i));
        if (busy.length) return toast(`「${busy.map((i) => i.name).join('、')}」正在运行，请先关闭游戏`), false;
        const names = dirs.map((d) => `「${dirName(d)}」`).join('');
        const r = await askCheck(`从列表中移除${names}？\n默认只从 LeafStarter 中移除，文件夹里的实例和存档保留在磁盘上，可随时在「设置 → 游戏目录」重新添加。`,
            `同时将文件夹移至回收站（共 ${n} 个实例，含其中的存档）`, { ok: '移除', danger: true });
        if (!r) return false;
        if (r.checked && !(await ask(`再次确认：将${names}整个文件夹移至回收站？\n其中 ${n} 个实例及其存档、Mod 都会被移走。文件夹过大时系统可能提示无法放入回收站，届时可选择取消。`, { ok: '移至回收站', danger: true }))) return false;
        for (const d of dirs) {
            try {
                R.targets = await invoke('remove_target', { id: d.id, trash: !!r.checked });
                toggle(ORG.closed, d.id, false);
                toggle(ORG.pinDirs, d.id, false);
            } catch (e) {
                toast(`「${dirName(d)}」：${e}`, { ms: 8000 });
            }
        }
        saveOrg();
        toast(r.checked ? '已移除，文件夹已移至回收站' : '已从列表移除，本地文件夹未删除');
        return true;
    }

    async function delPicked() {
        const insts = [...PICK].filter((x) => !x.startsWith('dir:')).map(api.byId).filter(Boolean);
        const dirs = [...PICK].filter((x) => x.startsWith('dir:')).map((x) => dirOf(x.slice(4))).filter(Boolean);
        // 目录本身要移除的，里面的实例就不用单独删了
        const own = insts.filter((i) => !dirs.some((d) => d.id === i.dir));
        if (!(await delInsts(own))) return;
        if (!(await delDirs(dirs))) return;
        PICK.clear();
        await api.realRescan();
    }

    async function newDir() {
        if (!REAL) return toast('预览模式不支持新建目录，桌面版可用');
        let path;
        try {
            path = await invoke('pick_folder', { title: '选择或新建一个文件夹，作为新的实例目录' });
        } catch (e) {
            return toast(String(e));
        }
        if (!path) return;
        let targets;
        try {
            targets = await invoke('add_manual_dir', { path });
        } catch (e) {
            return toast(String(e));
        }
        const norm = (p) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
        const t = targets.find((x) => norm(x.path) === norm(path) || norm(x.path) === `${norm(path)}/.minecraft`);
        const base = path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '新目录';
        if (t) {
            const name = (await askText('为这个实例目录起个名字（只在 LeafStarter 中显示）：', base, { ok: '完成' }))?.trim();
            if (name) ORG.names[t.id] = name;
            toggle(ORG.closed, t.id, false);
            saveOrg();
        }
        api.applyTargets(targets);
        api.afterTargets();
        toast('已添加实例目录，新建实例时可选择装到这里');
    }

    // 扫描结果回来以后：转移完的实例，选中和置顶跟过去
    function afterScan() {
        for (const [from, to] of moves) {
            if (!api.byId(to)) continue;
            renameId(from, to);
            if (S.inst === from) S.inst = to;
            moves.delete(from);
        }
        for (const id of [...PICK]) if (!id.startsWith('dir:') ? !api.byId(id) : !dirOf(id.slice(4))) PICK.delete(id);
    }

    // ---------- 拖拽：同一目录里排顺序、拖到别的目录就是转移；目录之间也能排顺序 ----------
    function bindDrag() {
        const list = $('#railList');
        if (!list || list.dataset.drag) return;
        list.dataset.drag = '1';
        let d = null;
        let timer = 0;
        const line = () => $('#railDrop') || list.appendChild(Object.assign(document.createElement('i'), { id: 'railDrop', className: 'rail-drop' }));

        list.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || PICK.size || S.filter.trim()) return;
            if (e.target.closest('.gm, .g-new')) return;
            const el = e.target.closest('.item, .group');
            if (!el) return;
            d = { kind: el.classList.contains('item') ? 'inst' : 'dir', id: el.dataset.id, el, x0: e.clientX, y0: e.clientY, started: false, drop: null, vy: 0 };
        });

        function start(e) {
            d.started = true;
            const src = d.kind === 'dir' ? d.el : d.el;
            const r = src.getBoundingClientRect();
            d.dx = e.clientX - r.left;
            d.dy = e.clientY - r.top;
            const g = src.cloneNode(true);
            g.className += ' rail-ghost';
            g.removeAttribute('id');
            g.style.width = `${r.width}px`;
            document.body.appendChild(g);
            d.ghost = g;
            (d.kind === 'dir' ? d.el.closest('.gblock') : d.el).classList.add('dragging');
            list.classList.add('is-dragging');
            timer = setInterval(() => { if (d?.vy) list.scrollTop += d.vy; }, 16);
        }

        function target(e) {
            const lr = list.getBoundingClientRect();
            d.vy = e.clientY < lr.top + 36 ? -8 : e.clientY > lr.bottom - 36 ? 8 : 0;
            $$('.gblock.drop-into', list).forEach((x) => x.classList.remove('drop-into'));
            const under = document.elementFromPoint(e.clientX, e.clientY);
            const block = under?.closest('#railList .gblock');
            const ln = line();
            ln.style.opacity = 0;
            if (!block) return null;
            const dir = block.dataset.dir;
            if (d.kind === 'dir') {
                if (dir === d.id) return null;
                const r = block.getBoundingClientRect();
                const after = e.clientY > r.top + r.height / 2;
                ln.style.opacity = 1;
                ln.style.transform = `translateY(${(after ? block.offsetTop + block.offsetHeight : block.offsetTop) - 1}px)`;
                return { dir, after };
            }
            const from = api.byId(d.id)?.dir;
            if (dir !== from) {
                block.classList.add('drop-into');
                return { dir, move: true };
            }
            const it = under.closest('.item');
            if (!it || it.dataset.id === d.id) {
                return under.closest('.group') ? { dir, first: true } : null;
            }
            const r = it.getBoundingClientRect();
            const after = e.clientY > r.top + r.height / 2;
            ln.style.opacity = 1;
            ln.style.transform = `translateY(${(after ? it.offsetTop + it.offsetHeight : it.offsetTop) - 1}px)`;
            return { dir, ref: it.dataset.id, after };
        }

        window.addEventListener('pointermove', (e) => {
            if (!d) return;
            if (!d.started) {
                if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 6) return;
                start(e);
            }
            d.ghost.style.transform = `translate(${e.clientX - d.dx}px, ${e.clientY - d.dy}px)`;
            d.drop = target(e);
        });

        function cleanup() {
            clearInterval(timer);
            d?.ghost?.remove();
            $$('.dragging, .drop-into', list).forEach((x) => x.classList.remove('dragging', 'drop-into'));
            list.classList.remove('is-dragging');
            $('#railDrop')?.remove();
            d = null;
        }

        window.addEventListener('pointerup', () => {
            if (!d) return;
            if (!d.started) {
                d = null;
                return;
            }
            // 拖完松手时浏览器还会补一个 click：别让它再选中、再折叠一次
            const stop = (ev) => {
                ev.stopPropagation();
                ev.preventDefault();
            };
            window.addEventListener('click', stop, true);
            setTimeout(() => window.removeEventListener('click', stop, true), 0);
            const { kind, id, drop } = d;
            cleanup();
            if (!drop) return;
            if (kind === 'dir') {
                const ids = sortDirs(api.DIRS).map((x) => x.id).filter((x) => x !== id);
                const k = ids.indexOf(drop.dir);
                ids.splice(drop.after ? k + 1 : k, 0, id);
                ORG.dirOrder = ids;
                pinByPos(ORG.pinDirs, ids, id);
            } else if (drop.move) {
                return transfer([id], drop.dir);
            } else {
                const ids = instsIn(drop.dir).map((i) => i.id).filter((x) => x !== id);
                if (drop.first) ids.unshift(id);
                else {
                    const k = ids.indexOf(drop.ref);
                    ids.splice(drop.after ? k + 1 : k, 0, id);
                }
                ORG.order[drop.dir] = ids;
                pinByPos(ORG.pins, ids, id);
            }
            saveOrg();
            api.paintRail();
        });
        window.addEventListener('pointercancel', () => d && cleanup());
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && d?.started) {
                e.stopPropagation();
                cleanup();
            }
        }, true);
    }

    const actions = {
        'rail-mini': () => setMini(!ORG.mini),
        'rail-demo': () => {
            api.closePop();
            toast('预览模式不支持此操作，桌面版可用');
        },
        grp: (el, e) => {
            const id = el.dataset.id;
            api.closePop?.();
            if (e && (e.ctrlKey || e.metaKey || PICK.size) && !el.classList.contains('pop-item')) {
                const k = `dir:${id}`;
                if (PICK.has(k)) PICK.delete(k);
                else PICK.add(k);
                return api.paintRail();
            }
            toggle(ORG.closed, id, !ORG.closed.includes(id));
            saveOrg();
            api.paintRail();
        },
        'grp-menu': (el) => {
            const d = dirOf(el.dataset.id);
            if (!d) return;
            if (api.popAnchor() === el) return api.closePop();
            api.openPop(el, dirMenu(d), 'menu');
        },
        'dir-new': () => newDir(),
        'rm-pin': (el) => {
            api.closePop();
            toggle(ORG.pins, el.dataset.id, !ORG.pins.includes(el.dataset.id));
            saveOrg();
            api.paintRail();
        },
        'rm-pin-dir': (el) => {
            api.closePop();
            toggle(ORG.pinDirs, el.dataset.id, !ORG.pinDirs.includes(el.dataset.id));
            saveOrg();
            api.paintRail();
        },
        'rm-rename-dir': async (el) => {
            api.closePop();
            const d = dirOf(el.dataset.id);
            if (!d) return;
            const v = await askText(`重命名目录「${dirName(d)}」（只在 LeafStarter 中显示，不改动磁盘上的文件夹）：`, dirName(d));
            if (v == null) return;
            const name = v.trim();
            if (!name || name === d.launcher || name === d.orig) delete ORG.names[d.id];
            else ORG.names[d.id] = name;
            saveOrg();
            d.orig ??= d.launcher || d.name;
            d.name = ORG.names[d.id] || d.orig;
            api.paintRail();
            if (S.page === 'settings') api.paintView();
        },
        'rm-open-dir': (el) => {
            api.closePop();
            const d = dirOf(el.dataset.id);
            if (!d) return;
            if (!REAL) return toast(`预览模式目录：${d.path}`);
            invoke('open_path', { path: d.path }).catch((e) => toast(String(e)));
        },
        'rm-fold-all': () => {
            api.closePop();
            ORG.closed = ORG.closed.length >= api.DIRS.length ? [] : api.DIRS.map((d) => d.id);
            saveOrg();
            api.paintRail();
        },
        'rm-new-inst': (el) => {
            api.closePop();
            api.openDrawer(REAL ? { dir: el.dataset.id } : {});
        },
        'rm-move': (el) => {
            const i = api.byId(el.dataset.id);
            if (!i) return;
            const box = el.closest('.pop');
            if (box) box.innerHTML = moveMenu(i);
            box?.querySelector('button')?.focus();
        },
        'rm-move-to': (el) => {
            api.closePop();
            transfer([el.dataset.id], el.dataset.to);
        },
        'rm-pick': (el) => {
            api.closePop();
            if (ORG.mini) setMini(false);
            PICK.add(el.dataset.id);
            anchor = el.dataset.id.startsWith('dir:') ? null : el.dataset.id;
            api.paintRail();
        },
        'rm-del-dir': async (el) => {
            api.closePop();
            const d = dirOf(el.dataset.id);
            if (d && (await delDirs([d]))) await api.realRescan();
        },
        'pick-all': () => {
            for (const id of api.visibleIds()) PICK.add(id);
            api.paintRail();
        },
        'pick-done': () => {
            PICK.clear();
            api.paintRail();
        },
        'pick-pin': () => {
            const ids = [...PICK];
            const all = ids.every((x) => (x.startsWith('dir:') ? ORG.pinDirs.includes(x.slice(4)) : ORG.pins.includes(x)));
            for (const x of ids) {
                if (x.startsWith('dir:')) toggle(ORG.pinDirs, x.slice(4), !all);
                else toggle(ORG.pins, x, !all);
            }
            saveOrg();
            PICK.clear();
            api.paintRail();
            toast(all ? '已取消置顶' : '已置顶');
        },
        'pick-move': (el) => {
            const insts = [...PICK].filter((x) => !x.startsWith('dir:')).map(api.byId).filter(Boolean);
            const others = api.DIRS.filter((d) => (d.access ?? 'direct') === 'direct' && insts.some((i) => i.dir !== d.id));
            if (!others.length) return toast('没有其他可转移到的目录，可先新建实例目录');
            api.openPop(el, `<div class="pop-sub">将 ${insts.length} 个实例转移到</div>` + others.map((d) => mi('pick-move-to', 'folder', esc(dirName(d)), `data-to="${esc(d.id)}" title="${esc(d.path)}"`)).join(''), 'menu-above');
        },
        'pick-move-to': (el) => {
            api.closePop();
            transfer([...PICK].filter((x) => !x.startsWith('dir:')), el.dataset.to);
        },
        'pick-del': () => delPicked(),
    };

    return { actions, applyMini, setMini, pickClick, batchHTML, onContext, bindDrag, afterScan, moves };
}
