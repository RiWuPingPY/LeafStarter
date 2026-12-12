// 发官方通知单：检查 → 签名 → 传到 R2，启动器 30 分钟内收到。格式和用法见 bulletin/README.md
//
//   node scripts/notice.mjs [--channel stable|beta] [--file bulletin/stable.json] [--dry-run]
//
// 签名用更新私钥（LS_UPDATE_KEY，默认 D:/Document/LeafStarter-keys/update.key），和自动更新是同一把。
// 撤销：把文件里的内容删掉再发一次。只删 R2 上的文件没用——启动器会一直用手上最后一份签过名的
import { execFileSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => {
    const i = args.indexOf('--' + n);
    return i >= 0 ? args[i + 1] : d;
};
const has = (n) => args.includes('--' + n);
const channel = opt('channel', 'stable');
if (!['stable', 'beta'].includes(channel)) throw new Error('频道只有 stable 和 beta');
const file = resolve(root, opt('file', `bulletin/${channel}.json`));
const SITE = 'https://leafstarter.pingyi.me';
const BUCKET = 'leafstarter-releases';
const FEATURES = { p2p: 'P2P 联机', lan: '局域网互传', share: '分享码', ai: 'AI 助手', mcp: '外部 AI 接入', market: '插件市场', plugins: '第三方插件' };
const OS = ['windows', 'android', 'linux', 'macos'];
const VER = /^\d+(\.\d+){0,3}(-[\w.]+)?$/;

const problems = [];
const bad = (msg) => problems.push(msg);

// ---------- 读 ----------
const src = JSON.parse(readFileSync(file, 'utf8'));
// 以 _ 开头的键是给人看的备注，不发出去
const strip = (v) => (Array.isArray(v) ? v.map(strip) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith('_')).map(([k, x]) => [k, strip(x)])) : v);
const doc = strip(src);
for (const k of Object.keys(doc)) if (!['notices', 'update', 'off', 'plugins', 'files', 'hosts'].includes(k)) bad(`不认识的字段「${k}」`);

/** "2026-12-10 20:00"（按北京时间）或毫秒数 → 毫秒数 */
function when(v, where) {
    if (v == null || v === '' || v === 0) return 0;
    if (typeof v === 'number') return v;
    const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${String(v).replace(' ', 'T')}+08:00`);
    if (Number.isNaN(t)) bad(`${where}：时间「${v}」看不懂，写成 2026-12-10 20:00`);
    return t || 0;
}
const ver = (v, where) => v && !VER.test(v) && bad(`${where}：版本号「${v}」不对`);
const oses = (l, where) => (l || []).forEach((o) => OS.includes(o) || bad(`${where}：系统「${o}」不认识（只有 ${OS.join(' / ')}）`));

// ---------- 通知 ----------
const ids = new Set();
doc.notices = (doc.notices || []).map((n, i) => {
    const at = `第 ${i + 1} 条通知`;
    if (!n.id) bad(`${at}没有 id（用来记谁看过，换内容时也换个 id）`);
    if (ids.has(n.id)) bad(`${at}：id「${n.id}」重复了`);
    ids.add(n.id);
    if (!n.title && !n.body) bad(`${at}：标题和正文都是空的`);
    if ((n.title || '').length > 60) bad(`${at}：标题超过 60 个字`);
    if ((n.body || '').length > 2000) bad(`${at}：正文超过 2000 个字`);
    if (n.level && !['info', 'warn', 'critical'].includes(n.level)) bad(`${at}：level 只能是 info / warn / critical`);
    if (n.link && !/^https:\/\/\S+$/.test(n.link.url || '')) bad(`${at}：链接只能是 https 地址`);
    if (n.link?.label && n.link.label.length > 8) bad(`${at}：链接按钮的字超过 8 个`);
    ver(n.from, at);
    ver(n.below, at);
    oses(n.os, at);
    return { ...n, start: when(n.start, at), end: when(n.end, at) };
});

// ---------- 要求更新 ----------
if (doc.update) {
    if (!doc.update.below) bad('update 要写 below（低于这个版本的要更新）');
    ver(doc.update.below, 'update');
    oses(doc.update.os, 'update');
}

// ---------- 停用、拦截 ----------
for (const k of Object.keys(doc.off || {})) if (!FEATURES[k]) bad(`off 里的「${k}」不认识（只有 ${Object.keys(FEATURES).join(' / ')}）`);
(doc.plugins || []).forEach((p, i) => p.id || bad(`plugins 第 ${i + 1} 项没有 id`));
(doc.files || []).forEach((f, i) => /^[0-9a-fA-F]{40}$/.test(f.sha1 || '') || bad(`files 第 ${i + 1} 项的 sha1 不是 40 位十六进制`));
(doc.hosts || []).forEach((h, i) => {
    if (!h.host || /[/:\s]/.test(h.host)) bad(`hosts 第 ${i + 1} 项只写域名，比如 mirror.example.com`);
    if (/(^|\.)pingyi\.me$/i.test(h.host || '')) bad(`hosts 第 ${i + 1} 项拦的是自己的网站`);
});

// ---------- 和线上对一对 ----------
const get = async (p) => (await fetch(`${SITE}${p}`, { headers: { 'cache-control': 'no-cache' } })).json();
const cmp = (a, b) => {
    const [x, y] = [a, b].map((v) => v.split('-')[0].split('.').map(Number));
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
    return (a.includes('-') ? -1 : 0) - (b.includes('-') ? -1 : 0);
};
const online = await get(`/api/update/${channel}`).catch(() => null);
if (doc.update?.below && online?.version && cmp(doc.update.below, online.version) > 0) {
    bad(`update.below 是 ${doc.update.below}，但 ${channel} 频道现在最新只有 ${online.version}：没人能更新到，先发版本再要求更新`);
}
const prev = await get(`/api/notice/${channel}`).catch(() => ({}));
let prevIssued = 0;
try {
    prevIssued = prev?.doc ? JSON.parse(prev.doc).issued || 0 : 0;
} catch {
    // 线上那份坏了：当作没有
}

if (problems.length) {
    console.error(`通知单有 ${problems.length} 处要改：\n  ${problems.join('\n  ')}`);
    process.exit(1);
}

// ---------- 签名 ----------
doc.issued = Math.max(Date.now(), prevIssued + 1);
const text = JSON.stringify(doc);
const keyFile = process.env.LS_UPDATE_KEY || 'D:/Document/LeafStarter-keys/update.key';
if (!existsSync(keyFile)) throw new Error(`找不到更新私钥：${keyFile}（用 LS_UPDATE_KEY 指过去）`);
const key = createPrivateKey({ key: Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'base64'), format: 'der', type: 'pkcs8' });
// 先确认这把钥匙对得上启动器里写死的公钥，不然发出去也没人认
const pub = createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
const known = [...readFileSync(join(root, 'src-tauri', 'src', 'update.rs'), 'utf8').match(/UPDATE_KEYS: &\[&str\] = &\[([^\]]*)\]/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
if (!known.includes(pub)) throw new Error('这把私钥不是启动器认的更新钥匙');
const sig = sign(null, Buffer.from(`LeafStarter notice\n${text}`), key).toString('base64');
const out = join(resolve(process.env.LS_BUILD_DIR || join(root, '..', '..', 'LeafStarter-build')), 'dist', `notice-${channel}.json`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ doc: text, sig }));

// ---------- 说一下发了什么 ----------
const lines = [];
for (const n of doc.notices) lines.push(`通知「${n.title || n.body.slice(0, 20)}」${n.below ? `（给 ${n.below} 以下）` : ''}${n.repeat ? '，每次打开都提醒' : ''}`);
if (doc.update) lines.push(`要求低于 ${doc.update.below} 的版本先更新`);
for (const [k, why] of Object.entries(doc.off || {})) lines.push(`停用${FEATURES[k]}${why ? `：${why}` : ''}`);
for (const p of doc.plugins || []) lines.push(`停用插件 ${p.id}`);
for (const f of doc.files || []) lines.push(`拦截文件 ${f.name || f.sha1}`);
for (const h of doc.hosts || []) lines.push(`停用镜像站 ${h.host}`);
console.log(`${channel} 频道的通知单：\n  ${lines.length ? lines.join('\n  ') : '（空的：撤销之前的所有通知和停用）'}`);
console.log(`签好了：${out}`);

if (has('dry-run')) {
    console.log('--dry-run：没有上传');
} else {
    const win = process.platform === 'win32';
    execFileSync(win ? 'npx.cmd' : 'npx', ['wrangler', 'r2', 'object', 'put', `${BUCKET}/notice/${channel}.json`, '--file', out, '--content-type', 'application/json', '--remote'], { stdio: 'inherit', cwd: join(root, 'site'), shell: win });
    console.log('已发布：启动器 30 分钟内收到（官网缓存 1 分钟）');
}
