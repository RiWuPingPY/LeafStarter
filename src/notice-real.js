// 真程序：官方通知与风险应对（后端 notice.rs）。
// - 通知：一条一条弹，关掉的不再弹（「每次都提醒」的下次打开还会弹）
// - 要求更新：整个窗口盖一层，自动下载新版本，好了点「立即重启」；在这之前不能启动游戏（后端也拦着）
// 通知里的链接只在用户点了以后用浏览器打开；这里不做任何通知单「让做」的事，只显示
import { esc } from './ui.js';
import { icon } from './icons.js';
import { invoke, listen, R } from './real.js';

const SITE = 'https://leafstarter.pingyi.me';
const LEVEL = { info: ['sparkles', '通知'], warn: ['alert', '提醒'], critical: ['shield', '重要通知'] };

export function createNotice() {
    let state = { notices: [], forced: null, off: [] };
    let shown = null;
    const done = new Set();
    let gate = null;

    const apply = (s) => {
        if (!s) return;
        state = s;
        R.notice = s;
        paintGate();
        next();
    };
    invoke('notice_state').then(apply).catch(() => {});
    listen('notice-state', (e) => apply(e.payload));
    listen('update-state', (e) => {
        if (!gate) return;
        // 服务器上没有更新的版本：说明通知单写错了，后端已经不拦，这边也撤掉
        if (e.payload.phase === 'latest') invoke('notice_state').then(apply).catch(() => {});
        else paintGate(e.payload);
    });

    // ---------- 通知弹窗 ----------
    function next() {
        if (shown || state.forced) return;
        const n = state.notices.find((x) => !done.has(x.id));
        if (n) show(n);
    }

    function show(n) {
        shown = n.id;
        const [ic, tag] = LEVEL[n.level] || LEVEL.info;
        const prev = document.activeElement;
        const wrap = document.createElement('div');
        wrap.className = 'ask-scrim ntc-scrim';
        wrap.innerHTML = `<div class="ntc lv-${esc(n.level)}" role="alertdialog" aria-modal="true" aria-labelledby="ntcT" aria-describedby="ntcB">
            <div class="ntc-tag">${icon(ic, 14)}<span>${tag}</span></div>
            ${n.title ? `<h2 id="ntcT" class="ntc-t">${esc(n.title)}</h2>` : ''}
            ${n.body ? `<p id="ntcB" class="ntc-b">${esc(n.body)}</p>` : ''}
            <div class="ask-act">${n.link ? `<button type="button" class="btn" data-a="link">${esc(n.link.label)}</button>` : ''}<button type="button" class="btn pri" data-a="ok">知道了</button></div>
        </div>`;
        const close = () => {
            wrap.remove();
            document.removeEventListener('keydown', key, true);
            prev?.focus?.();
            done.add(n.id);
            shown = null;
            invoke('notice_dismiss', { id: n.id }).catch(() => {});
            next();
        };
        const key = (e) => {
            e.stopPropagation();
            if (e.key === 'Escape' || e.key === 'Enter') {
                e.preventDefault();
                close();
            }
        };
        wrap.addEventListener('click', (e) => {
            e.stopPropagation();
            const a = e.target.closest('[data-a]')?.dataset.a;
            if (a === 'link') invoke('open_path', { path: n.link.url }).catch(() => {});
            else if (a === 'ok') close();
        });
        document.addEventListener('keydown', key, true);
        document.body.appendChild(wrap);
        wrap.querySelector('[data-a="ok"]').focus();
    }

    // ---------- 要求更新 ----------
    function paintGate(st) {
        const f = state.forced;
        if (!f) {
            if (gate) {
                gate.remove();
                gate = null;
                setInert(false);
                next();
            }
            return;
        }
        const first = !gate;
        if (first) {
            gate = document.createElement('div');
            gate.className = 'force-scrim';
            gate.setAttribute('role', 'alertdialog');
            gate.setAttribute('aria-modal', 'true');
            gate.setAttribute('aria-labelledby', 'forceT');
            gate.addEventListener('click', onGate);
            gate.addEventListener('keydown', (e) => e.stopPropagation());
            document.body.appendChild(gate);
            setInert(true);
        }
        const s = st || R.update?.status || { phase: 'idle' };
        const pct = Math.max(0, Math.min(100, s.pct || 0));
        let line = '正在检查更新…';
        let acts = '';
        if (s.phase === 'downloading') line = `正在下载新版本 ${esc(s.latest || '')}（${pct}%）`;
        else if (s.phase === 'ready') {
            line = `${esc(s.latest || '新版本')} 已就绪`;
            acts = `<button type="button" class="btn pri" data-a="restart">${icon('refresh', 14)}立即重启</button>`;
        } else if (s.phase === 'manual') {
            line = '请前往官网下载新版本';
            acts = `<button type="button" class="btn pri" data-a="site">${icon('globe', 14)}前往官网</button>`;
        } else if (s.phase === 'error') {
            line = `下载失败：${esc(s.error || '网络异常')}`;
            acts = `<button type="button" class="btn" data-a="site">前往官网</button><button type="button" class="btn pri" data-a="retry">${icon('refresh', 14)}重试</button>`;
        }
        gate.innerHTML = `<div class="force">
            <i class="leaf big" aria-hidden="true"></i>
            <h2 id="forceT">需要更新</h2>
            <p class="force-msg">${esc(f.reason || '当前版本已停止服务，更新后即可继续使用。')}</p>
            <p class="force-ver">当前 ${esc(f.current)} · 需要 ${esc(f.below)} 或更高</p>
            <div class="force-st" role="status"><span>${line}</span>${s.phase === 'downloading' ? `<span class="bar"><i style="width:${pct}%"></i></span>` : ''}</div>
            ${acts ? `<div class="force-act">${acts}</div>` : ''}
        </div>`;
        gate.querySelector('.force-act .pri')?.focus();
        // 刚盖上：还没在下载就开始下（自动更新关着也下）
        if (first && !['checking', 'downloading', 'ready'].includes(s.phase)) invoke('update_check').catch(() => {});
    }

    function onGate(e) {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a === 'restart') invoke('update_restart').catch((err) => {
            const msg = gate?.querySelector('.force-st span');
            if (msg) msg.textContent = String(err);
        });
        else if (a === 'site') invoke('open_path', { path: SITE }).catch(() => {});
        else if (a === 'retry') {
            paintGate({ phase: 'checking' });
            invoke('update_check').catch(() => {});
        }
    }

    // 盖着的时候底下的界面点不到、Tab 也走不进去；提示条留着
    function setInert(on) {
        for (const el of document.body.children) {
            if (el === gate || el.id === 'toasts' || el.tagName === 'SCRIPT') continue;
            if (on) el.inert = true;
            else el.inert = false;
        }
    }

    return {};
}
