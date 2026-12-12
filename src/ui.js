// 小工具：DOM、偏好存储、时间格式、提示与撤销、像素画
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 界面记住的东西（上次的实例、页面、主题）；读不到就用默认值。
// 真程序里放在后端（数据目录的 ui.json），启动时跟第一屏的数据一起拿来 prime，写的时候攒一下再存：
// WebView2 冷启动时第一次碰 localStorage 要等它打开存储库，实测卡 0.8 秒。浏览器里打开的原型照旧用 localStorage
let mem = null;
let writer = null;
let timer = 0;
export const store = {
    prime(obj, write) {
        mem = obj && typeof obj === 'object' ? obj : {};
        writer = write;
    },
    get(k, d) {
        if (mem) return k in mem ? mem[k] : d;
        try {
            const v = localStorage.getItem('ls:' + k);
            return v == null ? d : JSON.parse(v);
        } catch {
            return d;
        }
    },
    set(k, v) {
        if (mem) {
            mem[k] = v;
            clearTimeout(timer);
            timer = setTimeout(() => writer?.(mem), 200);
            return;
        }
        try {
            localStorage.setItem('ls:' + k, JSON.stringify(v));
        } catch {}
    },
};

const pad = (n) => String(n).padStart(2, '0');
const dayStart = (t) => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();

export function ago(ts) {
    const d = Date.now() - ts;
    if (d < 60e3) return '刚刚';
    if (d < 3600e3) return `${Math.floor(d / 60e3)} 分钟前`;
    const t = new Date(ts);
    const days = Math.round((dayStart(new Date()) - dayStart(t)) / 864e5);
    const hm = `${pad(t.getHours())}:${pad(t.getMinutes())}`;
    if (days === 0) return `今天 ${hm}`;
    if (days === 1) return `昨天 ${hm}`;
    if (days < 7) return `${days} 天前`;
    return `${t.getMonth() + 1}月${t.getDate()}日`;
}

export function hours(min) {
    if (min < 60) return `${min} 分钟`;
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m && h < 10 ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

export function clock(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return h ? `${h}:${pad(m)}:${pad(sec % 60)}` : `${pad(m)}:${pad(sec % 60)}`;
}

export const stamp = () => {
    const t = new Date();
    return `[${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}]`;
};

// 提示放在主区左下角（右下角是启动按钮）。带撤销的提示可以按 Ctrl+Z
let undoStack = [];
export function toast(msg, { undo, ms = 3600, action } = {}) {
    const box = $('#toasts');
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button" class="link">撤销 <kbd>Ctrl Z</kbd></button>' : action ? `<button type="button" class="link">${esc(action.label)}</button>` : ''}`;
    box.append(el);
    const entry = { el, undo };
    let timer;
    entry.close = () => {
        clearTimeout(timer);
        undoStack = undoStack.filter((x) => x !== entry);
        el.classList.add('out');
        setTimeout(() => el.remove(), 160);
    };
    if (undo) {
        undoStack.push(entry);
        el.querySelector('button').addEventListener('click', () => {
            undo();
            entry.close();
        });
    }
    if (action) {
        el.querySelector('button').addEventListener('click', () => {
            action.run();
            entry.close();
        });
    }
    timer = setTimeout(entry.close, undo ? 8000 : ms);
    // 最多同时留三条
    const all = [...box.children];
    all.slice(0, Math.max(0, all.length - 3)).forEach((old) => {
        const e = undoStack.find((x) => x.el === old);
        if (e) e.close();
        else old.remove();
    });
    return entry;
}

export function undoLast() {
    const e = undoStack.at(-1);
    if (!e) return false;
    e.undo();
    e.close();
    return true;
}

// 方块图标：顶面一条 + 侧面 + 像素格，只用 CSS
export const block = (kind, size = 28) => `<i class="blk blk-${kind}" style="--s:${size}px" aria-hidden="true"></i>`;

// 玩家头像：8×8 的脸画进 canvas（示例皮肤，不是谁的真皮肤）
export const FACES = {
    steve: {
        rows: ['HHHHHHHH', 'HHHHHHHH', 'HSSSSSSH', 'SSSSSSSS', 'SWBSSBWS', 'SSSNNSSS', 'SSMSSMSS', 'SSMMMMSS'],
        pal: { H: '#3B2716', S: '#B98A6D', W: '#FFFFFF', B: '#4A3A8F', N: '#8A5A44', M: '#6B3B2A' },
    },
    pingyi: {
        rows: ['HHHHHHHH', 'HHHHHHHH', 'HHSSSSHH', 'HSSSSSSH', 'SWESSEWS', 'SSSNNSSS', 'SSSMMSSS', 'SSSSSSSS'],
        pal: { H: '#1F1D26', S: '#E6C3A5', W: '#FFFFFF', E: '#2E6B5E', N: '#CFA185', M: '#A8705E' },
    },
    // 联机演示里的两个朋友
    xiaoming: {
        rows: ['HHHHHHHH', 'HHHHHHHH', 'HSSSSSSH', 'SSSSSSSS', 'SWBSSBWS', 'SSSNNSSS', 'SSSMMSSS', 'SSSSSSSS'],
        pal: { H: '#5B3A1E', S: '#F0C8A0', W: '#FFFFFF', B: '#2B4C8C', N: '#D9A27C', M: '#B5655A' },
    },
    azhe: {
        rows: ['HHHHHHHH', 'HGGGGGGH', 'HSSSSSSH', 'SSSSSSSS', 'SWKSSKWS', 'SSSNNSSS', 'SSMMMMSS', 'SSSSSSSS'],
        pal: { H: '#101418', G: '#2F7D5B', S: '#C99A76', W: '#FFFFFF', K: '#22303A', N: '#A8775A', M: '#7A4A3A' },
    },
};
const faceCache = {};
// ---------- 原地更新：数据变了只改变了的文字和属性，节点留着（进度条的过渡、悬停、选中的文字都不断） ----------
// 把 a 改成 b 的样子，返回最后留在页面上的那个节点
export function morph(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) {
        a.replaceWith(b);
        return b;
    }
    if (a.nodeType === 3 || a.nodeType === 8) {
        if (a.data !== b.data) a.data = b.data;
        return a;
    }
    if (a.nodeType !== 1) return a;
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
    for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
    const ak = [...a.childNodes];
    const bk = [...b.childNodes];
    bk.forEach((n, i) => (ak[i] ? morph(ak[i], n) : a.appendChild(n)));
    for (let i = bk.length; i < ak.length; i++) ak[i].remove();
    return a;
}

// 一列带 data-k 的行：按 k 对上原来的行原地改，新的插进去，没了的拿掉
export function patchList(el, html) {
    const t = document.createElement('template');
    t.innerHTML = html;
    const next = [...t.content.children];
    if (!next.every((n) => n.dataset.k)) return morph(el, Object.assign(el.cloneNode(false), { innerHTML: html }));
    const old = new Map([...el.children].filter((x) => x.dataset.k).map((x) => [x.dataset.k, x]));
    next.forEach((n, i) => {
        const o = old.get(n.dataset.k);
        old.delete(n.dataset.k);
        const node = o ? morph(o, n) : n;
        if (el.children[i] !== node) el.insertBefore(node, el.children[i] || null);
    });
    while (el.children.length > next.length) el.lastElementChild.remove();
}

export function head(face, size = 32) {
    if (!(face in faceCache)) {
        try {
            const f = FACES[face] || FACES.steve;
            const c = document.createElement('canvas');
            c.width = c.height = 8;
            const g = c.getContext('2d');
            f.rows.forEach((row, y) => [...row].forEach((ch, x) => {
                g.fillStyle = f.pal[ch];
                g.fillRect(x, y, 1, 1);
            }));
            faceCache[face] = c.toDataURL();
        } catch {
            faceCache[face] = '';
        }
    }
    return `<img class="head" src="${faceCache[face]}" width="${size}" height="${size}" alt="">`;
}

// ---------- 启动器自己的确认框和输入框 ----------
// Tauri 的对话框插件把 window.confirm() 换成了异步的（返回 Promise，永远算「真」），
// 直接 if (!confirm(...)) 会不等回答就往下走。所以一律用这两个，await 拿到真正的回答：
//   ask(文字) → true / false        askText(文字, 默认值) → 字符串 / null（取消）
export function ask(message, { ok = '确定', cancel = '取消', danger = false } = {}) {
    return modal(message, { ok, cancel, danger, input: null });
}

export function askText(message, value = '', { ok = '确定', cancel = '取消' } = {}) {
    return modal(message, { ok, cancel, danger: false, input: String(value ?? '') });
}

// 带一个勾选项的确认：取消返回 null，确定返回 { checked }
export function askCheck(message, label, { ok = '确定', cancel = '取消', danger = false, checked = false } = {}) {
    return modal(message, { ok, cancel, danger, input: null, check: { label, checked } });
}

// 几选一：choices 是 [[值, 按钮文字], …]，最后一个是主按钮；Esc、点空白、「取消」返回 null
export function askPick(message, choices, { cancel = '取消' } = {}) {
    return new Promise((resolve) => {
        const prev = document.activeElement;
        const wrap = document.createElement('div');
        wrap.className = 'ask-scrim';
        wrap.innerHTML = `<div class="ask" role="alertdialog" aria-modal="true"><p class="ask-msg"></p><div class="ask-act"><button type="button" class="btn ghost" data-k="-1"></button>${choices.map((_, k) => `<button type="button" class="btn${k === choices.length - 1 ? ' pri' : ''}" data-k="${k}"></button>`).join('')}</div></div>`;
        wrap.querySelector('.ask-msg').textContent = message;
        wrap.querySelector('[data-k="-1"]').textContent = cancel;
        choices.forEach(([, label], k) => (wrap.querySelector(`[data-k="${k}"]`).textContent = label));
        const done = (k) => {
            wrap.remove();
            document.removeEventListener('keydown', key, true);
            prev?.focus?.();
            resolve(k >= 0 ? choices[k][0] : null);
        };
        const key = (e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
                e.preventDefault();
                done(-1);
            }
        };
        wrap.addEventListener('click', (e) => {
            e.stopPropagation();
            const k = e.target.closest('[data-k]')?.dataset.k;
            if (k != null) done(Number(k));
            else if (e.target === wrap) done(-1);
        });
        document.addEventListener('keydown', key, true);
        document.body.appendChild(wrap);
        wrap.querySelector(`[data-k="${choices.length - 1}"]`).focus();
    });
}

function modal(message, { ok, cancel, danger, input, check }) {
    return new Promise((resolve) => {
        const prev = document.activeElement;
        const wrap = document.createElement('div');
        wrap.className = 'ask-scrim';
        wrap.innerHTML = `<div class="ask" role="alertdialog" aria-modal="true"><p class="ask-msg"></p>${input != null ? '<input class="ask-in" type="text" autocomplete="off">' : ''}${check ? '<label class="ask-check"><input type="checkbox"><span></span></label>' : ''}<div class="ask-act"><button type="button" class="btn" data-a="no"></button><button type="button" class="btn ${danger ? 'danger-pri' : 'pri'}" data-a="yes"></button></div></div>`;
        wrap.querySelector('.ask-msg').textContent = message;
        wrap.querySelector('[data-a="no"]').textContent = cancel;
        wrap.querySelector('[data-a="yes"]').textContent = ok;
        const inp = wrap.querySelector('.ask-in');
        if (inp) inp.value = input;
        const box = wrap.querySelector('.ask-check input');
        if (box) {
            box.checked = !!check.checked;
            wrap.querySelector('.ask-check span').textContent = check.label;
        }
        const done = (yes) => {
            wrap.remove();
            document.removeEventListener('keydown', key, true);
            prev?.focus?.();
            resolve(input != null ? (yes ? inp.value : null) : check ? (yes ? { checked: box.checked } : null) : yes);
        };
        // 框开着时键盘只归它：Esc 取消、回车确定，别的快捷键不往下传
        const key = (e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
                e.preventDefault();
                done(false);
            } else if (e.key === 'Enter' && e.target !== box) {
                e.preventDefault();
                done(true);
            }
        };
        wrap.addEventListener('click', (e) => {
            e.stopPropagation();
            const a = e.target.closest('[data-a]')?.dataset.a;
            if (a) done(a === 'yes');
            else if (e.target === wrap) done(false);
        });
        document.addEventListener('keydown', key, true);
        document.body.appendChild(wrap);
        (inp || wrap.querySelector('[data-a="yes"]')).focus();
        inp?.select();
    });
}
