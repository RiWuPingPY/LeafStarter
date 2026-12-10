// 皮肤工作台页面。只出 HTML，画布和 3D 预览在 skin.js 里接
import { esc, head } from '../ui.js';
import { icon } from '../icons.js';
import { rigHTML, genHTML } from '../skin.js';

const seg = (act, list, cur) => `<div class="seg" role="group">${list.map(([v, t]) => `<button type="button" data-act="${act}" data-v="${v}" class="${String(cur) === v ? 'on' : ''}" aria-pressed="${String(cur) === v}">${t}</button>`).join('')}</div>`;
const SW = ['#1F1D26', '#E6C3A5', '#A8754E', '#F4F4F4', '#C0392B', '#E67E22', '#E9C12E', '#2E8B57', '#2E6FD8', '#22305A', '#6D4ED6', '#F08DB6', '#7A4E2D', '#7A7A80'];
const EX = ['穿蓝色卫衣、戴黑框眼镜的程序员', '戴红色围巾和毛线帽的学生', '金色长发、穿白色裙子', '穿西装的上班族', '厨师', '忍者'];

export function skinView(c) {
    const K = c.S.skin;
    const a = c.ACCOUNTS.find((x) => x.id === c.S.account) || c.ACCOUNTS[0];
    const tools = [['brush', `${icon('wrench', 13)}画笔`], ['fill', `${icon('package', 13)}填充`], ['pick', `${icon('eye', 13)}取色`], ['erase', `${icon('x', 13)}橡皮`]];
    const routes = [['draw', '文字描述生成'], ['img', '图像模型生成'], ['comfy', '本机 ComfyUI']];
    const routeNote = {
        draw: '默认模式：通过文字模型解析外观描述并绘制标准皮肤布局，稳定且低成本。',
        img: '使用生图模型生成角色正反面后自动像素化映射，适合作为初稿调整。',
        comfy: '连接本机 ComfyUI 或 SD WebUI，调用社区专属皮肤模型。',
    }[K.route];
    // 左边分标签：手绘编辑、AI 生成、历史；右边 3D 预览一直在。以前四张卡片从上往下排，AI 生成在第一屏下面，不滚动发现不了
    const tab = ['edit', 'ai', 'hist'].includes(K.tab) ? K.tab : 'edit';
    const tabs = [['edit', `${icon('wrench', 13)}手绘编辑`], ['ai', `${icon('sparkles', 13)}AI 生成`], ['hist', `${icon('history', 13)}${c.real ? '历史与披风' : '历史版本'}`]];
    const edit = `<div class="toolbar">${seg('sk-tool', tools, K.tool)}${seg('sk-layer', [['0', '身体层'], ['1', '外套层']], String(K.layer))}
                    <label class="tick"><input type="checkbox" id="skMirror"${K.mirror ? ' checked' : ''}>左右镜像</label>
                    <span class="sp"></span><button type="button" class="iconbtn" data-act="sk-undo" aria-label="撤销" title="撤销（Ctrl Z）">${icon('undo', 16)}</button></div>
                <div class="toolbar sw">${SW.map((col) => `<button type="button" class="swatch${K.color.toLowerCase() === col.toLowerCase() ? ' on' : ''}" style="--c:${col}" data-act="sk-sw" data-v="${col}" aria-label="颜色 ${col}"></button>`).join('')}
                    <label class="swatch pick" style="--c:${K.color}" title="自定义颜色"><input type="color" id="skColor" value="${K.color}" aria-label="自定义颜色"></label>
                    <span class="sp"></span>${seg('sk-part', [['all', '全部'], ['head', '头'], ['body', '身体'], ['arm', '手臂'], ['leg', '腿']], K.part)}</div>
                <div class="uvbox"><canvas id="skinCv" width="64" height="64" aria-label="皮肤展开图，按住拖动绘制"></canvas><canvas id="skinMask" width="64" height="64" aria-hidden="true"></canvas><i class="uvgrid" aria-hidden="true"></i></div>
                <p class="note" id="skinHover">移动鼠标至像素格可查看对应部位</p>`;
    const ai = `<div class="sk-ai">
                <p class="note">用一句话描述想要的外观，生成后可切换到「手绘编辑」继续精修。</p>
                ${c.real ? '' : seg('sk-route', routes, K.route)}
                ${c.real ? '' : `<p class="note">${routeNote}</p>`}
                <div class="ag-input"><textarea id="skinDesc" rows="3" placeholder="描述想要的皮肤外观，例如：穿蓝色卫衣、戴黑框眼镜的程序员">${esc(K.gen?.text || '')}</textarea>
                    <button type="button" class="send" data-act="sk-gen" aria-label="生成"${K.busy ? ' disabled' : ''}>${icon('sparkles', 16)}</button></div>
                <div class="sk-refs">${(K.refs || []).map((r, k) => `<span class="ref"><img src="${r.url}" alt="${esc(r.name)}" title="${esc(r.name)}"><button type="button" class="x" data-act="sk-ref-del" data-k="${k}" aria-label="移除参考图">${icon('x', 12)}</button></span>`).join('')}${(K.refs || []).length < 6 ? `<label class="ref add" for="skRefFile" title="支持多张图片，可直接粘贴或拖入">${icon('image', 16)}<span>${K.refs?.length ? '添加' : '参考图'}</span></label><input type="file" id="skRefFile" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden>` : ''}</div>
                <div class="sk-ex">${EX.map((x) => `<button type="button" data-act="sk-ex" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>
                <div id="skGen">${genHTML(K)}</div></div>`;
    const hist = `${c.real ? capes(K) : ''}
                <h3><span class="ico sky">${icon('history', 16)}</span>历史版本</h3>
                ${K.hist.length ? `<div class="thumbs">${K.hist.map((h, k) => `<button type="button" class="thumb" data-act="sk-hist" data-k="${k}" title="恢复至此版本"><img src="${h.url}" alt=""><span>${esc(h.label)}<small>${h.at}</small></span></button>`).join('')}</div>` : '<p>每次生成、导入或应用前均会自动留存历史记录。</p>'}
                <dl class="facts">
                    <dt>微软正版</dt><dd>自动上传至 Minecraft 官方档案，支持切换已有披风</dd>
                    <dt>离线账户</dt><dd>仅本地可见；多人联机如需展示皮肤，建议使用外置登录或 CustomSkinLoader</dd>
                    <dt>主页展示</dt><dd>应用后将同步更新实例头图中的角色形象</dd>
                </dl>`;
    return `<div class="page skinpage" id="page">
        <div class="page-h">
            <button type="button" class="btn ghost sm" data-act="skin-back">${icon('chevron', 14)}返回</button>
            <h1>皮肤工作台</h1>
            <span class="chip">${head(a.face, 16)}${esc(a.name)} · ${esc(a.label)}</span>
            <span class="sp"></span>
            <label class="btn" for="skinFile">${icon('upload')}导入 PNG</label><input type="file" id="skinFile" accept="image/png" hidden>
            ${(c.real ? a.kind === 'msa' : a.id === 'msa') ? `<button type="button" class="btn" data-act="skin-import">${icon('download')}从正版档案导入</button>` : ''}
            <button type="button" class="btn pri" data-act="skin-up">${icon('check')}应用皮肤</button>
        </div>
        <div class="skin-grid">
            <section class="card sk-main">
                <div class="sk-tabs" role="tablist">${seg('sk-tab', tabs, tab)}</div>
                ${tab === 'ai' ? ai : tab === 'hist' ? hist : edit}
            </section>
            <section class="card sk-3d">
                <div class="stage" id="skinStage"><div class="turn" id="skinTurn" style="transform:rotateX(${K.rx}deg) rotateY(${K.ry}deg)"><div class="${K.pose === 'walk' ? 'walk' : ''}" style="transform-style:preserve-3d">${rigHTML(K.slim)}</div></div><span class="floor" aria-hidden="true"></span></div>
                <div class="toolbar">${seg('sk-slim', [['0', 'Steve · 粗臂'], ['1', 'Alex · 细臂']], K.slim ? '1' : '0')}
                    ${seg('sk-pose', [['stand', '站立'], ['walk', '行走']], K.pose)}
                    <label class="tick"><input type="checkbox" id="skOuter"${K.outer ? ' checked' : ''}>外套层</label>
                    <span class="sp"></span><button type="button" class="btn sm" data-act="sk-face" data-v="front">正面</button><button type="button" class="btn sm" data-act="sk-face" data-v="back">背面</button></div>
                <p class="note">拖动模型可 360° 旋转预览。</p>
            </section>
        </div>
    </div>`;
}

// 真程序：正版档案上的披风（只能选自己有的）
function capes(K) {
    const p = K.profile;
    if (!p) return '';
    if (p.loading) return '<p class="note">正在加载正版档案…</p>';
    if (p.error) return `<p class="note">无法读取正版档案：${esc(p.error)}</p>`;
    if (!p.capes?.length) return '<p class="note">当前账户暂无可用披风。</p>';
    const on = p.capes.find((x) => x.active);
    return `<h3><span class="ico violet">${icon('user', 16)}</span>披风</h3>
        <div class="sk-capes">${p.capes.map((x) => `<button type="button" class="btn sm${x.active ? ' pri' : ''}" data-act="sk-cape" data-v="${esc(x.id)}">${esc(x.alias || '披风')}</button>`).join('')}<button type="button" class="btn sm${on ? '' : ' pri'}" data-act="sk-cape" data-v="">隐藏披风</button></div>`;
}
