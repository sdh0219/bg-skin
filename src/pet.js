'use strict';
/**
 * 桌宠引擎（纯 Node，不依赖 vscode API，便于沙箱测试）。
 *
 * 像素风 SVG 小宠物 + 情绪（idle / happy / worried / sleep）+ 台词库 + Webview 页面。
 * 宠物住在侧边栏的 Webview 视图里（官方 API），不改 VS Code 核心文件、不注入脚本。
 */

const GRID_W = 16;

// 像素图：'.' 透明，o 描边，f 毛色，l 浅色（肚皮/口鼻），t 耳内
const SPRITES = {
  cat: [
    '................',
    '..oo........oo..',
    '.ofto......otfo.',
    '.offooooooooffo.',
    '.offffffffffffo.',
    '.offffffffffffo.',
    '.offffffffffffo.',
    '.offffffffffffo.',
    '.offffffffffffo.',
    '..offffffffffo..',
    '..ofllllllllfo..',
    '..ofllllllllfo..',
    '..offllllllffo..',
    '...oooooooooo...',
  ],
  dog: [
    '................',
    '.oo..........oo.',
    '.offo......offo.',
    '.offfoooooofffo.',
    '.offffffffffffo.',
    '.offffffffffffo.',
    '.offfllllllfffo.',
    '.offllllllllffo.',
    '.offllllllllffo.',
    '..offllllllffo..',
    '..ofllllllllfo..',
    '..ofllllllllfo..',
    '..offllllllffo..',
    '...oooooooooo...',
  ],
};

const COMMON = { k: '#2b2330', w: '#ffffff', b: '#f59aa5', s: '#6ec3f0', n: '#e0707a' };

const PET_TYPES = {
  blueWhale: { id: 'blueWhale', name: '小蓝鲸', shape: 'whale', sound: '噗', palette: {} },
  orangeCat: {
    id: 'orangeCat',
    name: '橘猫',
    shape: 'cat',
    sound: '喵',
    palette: { ...COMMON, o: '#4a2f1d', f: '#f2a24d', l: '#fde6bd', t: '#f4a6a0' },
  },
  grayCat: {
    id: 'grayCat',
    name: '灰猫',
    shape: 'cat',
    sound: '喵',
    palette: { ...COMMON, o: '#343b4a', f: '#9aa5b8', l: '#e8ebf2', t: '#f1b3c0' },
  },
  shiba: {
    id: 'shiba',
    name: '柴犬',
    shape: 'dog',
    sound: '汪',
    palette: { ...COMMON, o: '#5a3318', f: '#e48a3a', l: '#fff0d4', t: '#f0a98f' },
  },
};

const MOODS = ['idle', 'happy', 'worried', 'sleep'];

// 脸部像素：[x, y, w, h, 色键]
const NOSE = [[7, 7, 2, 1, 'n']];
const FACES = {
  idle: [[4, 5, 1, 2, 'k'], [11, 5, 1, 2, 'k']],
  happy: [
    [3, 6, 1, 1, 'k'], [4, 5, 1, 1, 'k'], [5, 6, 1, 1, 'k'],
    [10, 6, 1, 1, 'k'], [11, 5, 1, 1, 'k'], [12, 6, 1, 1, 'k'],
    [2, 7, 2, 1, 'b'], [12, 7, 2, 1, 'b'],
    [7, 8, 2, 1, 'k'],
  ],
  worried: [
    [4, 5, 2, 2, 'k'], [10, 5, 2, 2, 'k'], [4, 5, 1, 1, 'w'], [10, 5, 1, 1, 'w'],
    [3, 4, 2, 1, 'k'], [11, 4, 2, 1, 'k'],
    [13, 3, 1, 2, 's'],
    [7, 8, 2, 1, 'k'], [6, 9, 1, 1, 'k'], [9, 9, 1, 1, 'k'],
  ],
  sleep: [[4, 6, 2, 1, 'k'], [10, 6, 2, 1, 'k']],
};

function normalizePetType(id) {
  return PET_TYPES[id] ? id : 'blueWhale';
}

function normalizeMood(m) {
  return MOODS.includes(m) ? m : 'idle';
}

function rect(x, y, w, h, fill) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
}

// ---------------------------------------------------------------- 矢量小蓝鲸（原创形象）

const WHALE_EYES = {
  idle:
    '<g class="whale-eyes">' +
    '<ellipse cx="58" cy="82" rx="9" ry="10.5" fill="#1a2142"/><circle cx="54.5" cy="77.5" r="3.6" fill="#fff"/><circle cx="61.5" cy="86" r="1.7" fill="#fff"/>' +
    '<ellipse cx="94" cy="82" rx="9" ry="10.5" fill="#1a2142"/><circle cx="90.5" cy="77.5" r="3.6" fill="#fff"/><circle cx="97.5" cy="86" r="1.7" fill="#fff"/>' +
    '</g>',
  happy:
    '<g fill="none" stroke="#1a2142" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M49 87 Q58 72 67 87"/><path d="M85 87 Q94 72 103 87"/></g>',
  worried:
    '<g>' +
    '<ellipse cx="58" cy="84" rx="9.5" ry="11" fill="#1a2142"/><circle cx="55" cy="79" r="4" fill="#fff"/><circle cx="61" cy="88" r="1.8" fill="#fff"/>' +
    '<ellipse cx="94" cy="84" rx="9.5" ry="11" fill="#1a2142"/><circle cx="91" cy="79" r="4" fill="#fff"/><circle cx="97" cy="88" r="1.8" fill="#fff"/>' +
    '<path d="M46 66 L68 61" stroke="#1a2142" stroke-width="3.6" stroke-linecap="round"/><path d="M106 66 L84 61" stroke="#1a2142" stroke-width="3.6" stroke-linecap="round"/>' +
    '<path d="M112 62 Q118 72 112 77 Q106 72 112 62 Z" fill="#8fd3ff" stroke="#4aa3e6" stroke-width="1.2"/>' +
    '</g>',
  sleep:
    '<g fill="none" stroke="#1a2142" stroke-width="4" stroke-linecap="round">' +
    '<path d="M49 84 Q58 92 67 84"/><path d="M85 84 Q94 92 103 84"/></g>',
};

const WHALE_MOUTH = {
  idle: '<path d="M68 101 Q76 108 84 101" fill="none" stroke="#1a2142" stroke-width="3.4" stroke-linecap="round"/>',
  happy:
    '<path d="M64 98 Q76 120 88 98 Z" fill="#1a2142"/><path d="M68 108 Q76 104 84 108 Q76 116 68 108 Z" fill="#ff7f93"/>',
  worried:
    '<path d="M67 106 Q71 100 76 105 Q81 110 85 104" fill="none" stroke="#1a2142" stroke-width="3.2" stroke-linecap="round"/>',
  sleep: '<ellipse cx="76" cy="104" rx="4" ry="3" fill="#1a2142" opacity="0.85"/>',
};

function buildWhaleSvg(mood) {
  const m = normalizeMood(mood);
  const bodyD = 'M24 100 C22 56 62 28 106 30 C144 32 166 58 170 88 C171 108 160 126 138 138 C116 150 70 150 46 134 C32 124 25 112 24 100 Z';
  const blush = m === 'happy' ? 0.85 : 0.55;
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 165" class="pet-svg whale-svg mood-' + m + '">' +
    '<defs>' +
    '<linearGradient id="wBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7cc4ff"/><stop offset="0.55" stop-color="#3f8cf0"/><stop offset="1" stop-color="#2a5fd0"/></linearGradient>' +
    '<linearGradient id="wBelly" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#cfe6ff"/></linearGradient>' +
    '<linearGradient id="wFin" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4b95f2"/><stop offset="1" stop-color="#2656c4"/></linearGradient>' +
    '<radialGradient id="wShine" cx="0.35" cy="0.25" r="0.6"><stop offset="0" stop-color="#ffffff" stop-opacity="0.55"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>' +
    '</defs>' +
    '<clipPath id="wClip"><path d="' + bodyD + '"/></clipPath>' +
    '<ellipse cx="98" cy="152" rx="70" ry="7" fill="rgba(20,40,90,0.22)"/>' +
    // 喷水（开心时显示）
    '<g class="spout" fill="#bfe6ff" stroke="#7cc4ff" stroke-width="1.2">' +
    '<path d="M80 34 Q76 14 70 8 Q84 12 80 34 Z"/><path d="M84 34 Q92 14 100 10 Q92 26 84 34 Z"/><circle cx="68" cy="6" r="3"/><circle cx="102" cy="8" r="3"/><circle cx="84" cy="2" r="2.6"/></g>' +
    // 尾巴（摆动）
    '<g class="whale-tail">' +
    '<path d="M146 98 C170 98 186 80 182 52 L170 58 C170 76 160 86 142 86 Z" fill="url(#wBody)"/>' +
    '<path d="M182 52 C170 54 160 46 158 34 C170 32 180 40 182 52 Z" fill="url(#wFin)"/>' +
    '<path d="M182 52 C194 50 204 42 206 30 C194 30 184 40 182 52 Z" fill="url(#wFin)"/></g>' +
    // 身体
    '<path d="' + bodyD + '" fill="url(#wBody)"/>' +
    // 肚皮 + 喉沟
    '<g clip-path="url(#wClip)">' +
    '<path d="M34 112 C48 138 104 148 140 130 C120 122 68 126 34 112 Z" fill="url(#wBelly)"/>' +
    '<ellipse cx="72" cy="52" rx="34" ry="18" fill="url(#wShine)" transform="rotate(-14 72 52)"/></g>' +
    '<g fill="none" stroke="#a9cdf5" stroke-width="1.6" stroke-linecap="round"><path d="M56 128 Q70 132 84 130"/><path d="M62 135 Q76 139 90 137"/><path d="M72 141 Q84 144 96 142"/></g>' +
    // 胸鳍
    '<path d="M96 112 C104 134 124 142 132 134 C122 130 112 122 108 108 Z" fill="url(#wFin)"/>' +
    // 腮红
    '<ellipse cx="40" cy="100" rx="9" ry="6" fill="#ff8fa6" opacity="' + blush + '"/>' +
    '<ellipse cx="112" cy="100" rx="9" ry="6" fill="#ff8fa6" opacity="' + blush + '"/>' +
    WHALE_EYES[m] +
    WHALE_MOUTH[m] +
    '</svg>'
  );
}

/** 生成宠物 SVG（只含基础图形，无脚本、无外链）。 */
function buildPetSvg(typeId, mood) {
  const t = PET_TYPES[normalizePetType(typeId)];
  if (t.shape === 'whale') return buildWhaleSvg(mood);
  const m = normalizeMood(mood);
  const rows = SPRITES[t.shape];
  const body = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x];
      if (c === '.') {
        x++;
        continue;
      }
      let e = x;
      while (e < row.length && row[e] === c) e++;
      body.push(rect(x, y, e - x, 1, t.palette[c]));
      x = e;
    }
  });
  const eyes = FACES[m].map(([x, y, w, h, k]) => rect(x, y, w, h, t.palette[k]));
  const nose = NOSE.map(([x, y, w, h, k]) => rect(x, y, w, h, t.palette[k]));
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID_W} 15" shape-rendering="crispEdges" class="pet-svg mood-${m}">` +
    '<ellipse cx="8" cy="14.3" rx="6" ry="0.7" fill="rgba(0,0,0,0.22)"/>' +
    `<g class="pet-body">${body.join('')}<g class="pet-eyes">${eyes.join('')}</g>${nose.join('')}</g>` +
    '</svg>'
  );
}

// ---------------------------------------------------------------- 台词

const LINES = {
  saved: ['保存成功，Ctrl+S 是个好习惯 ✔', '又存一次，稳！', '代码已落盘，放心写～', '{s}！存好啦'],
  error: ['有报错…别慌，先看第一条', '红色波浪线出现了，深呼吸', 'Bug 来了！先读报错信息再动手', '{s}…报错了，一步步排查'],
  clear: ['报错清零，太棒了！🎉', '全绿！去喝口水奖励自己', '问题解决！要不要顺手 commit？'],
  buildOk: ['任务成功完成 ✅', '构建通过！', '跑通啦，{s}！'],
  buildFail: ['任务失败了，看看终端输出？', '没跑通，别急，一步步排查', '失败也是进度，先看日志'],
  chat: [
    '写累了就看看远处 👀',
    '记得喝水 💧',
    '先 commit 一下再继续？',
    '不会的就查文档，不丢人',
    '考试周也要好好吃饭哦',
    '今天的你也在好好努力～',
    '站起来活动一下肩颈吧',
    '把函数拆小一点，会更好调试',
  ],
  welcome: ['欢迎回来！', '你回来啦，继续加油', '{s}～等你好久了'],
  pet: ['{s}~ 被摸到了', '别戳啦，再戳要报 Bug 了 😼', '需要番茄钟吗？点下面的按钮', '陪你一起写代码～'],
  focusStart: ['专注 25 分钟，我陪着你！', '番茄钟开始，手机放远点～'],
  focusEnd: ['专注完成！休息 5 分钟吧', '干得漂亮！起来走走'],
  restEnd: ['休息结束，要继续下一个番茄吗？', '电量满格，回来写代码吧'],
  sleepy: ['zzz…（你好久没动了）', '我先眯一会儿…'],
};

function soundOf(typeId) {
  return PET_TYPES[normalizePetType(typeId)].sound;
}

/** rng 可注入（测试用），默认 Math.random。 */
function pickLine(kind, typeId, rng) {
  const list = LINES[kind] || [];
  if (!list.length) return '';
  const r = (rng || Math.random)();
  const line = list[Math.min(list.length - 1, Math.floor(r * list.length))];
  return line.replace(/\{s\}/g, soundOf(typeId));
}

/** 深夜提醒：凌晨 0-5 点强提醒，23 点预警；其余返回 null。 */
function nightLine(hour) {
  if (hour >= 0 && hour < 5) return `已经凌晨 ${hour} 点了，保存好代码去睡觉吧，Bug 明天还在`;
  if (hour >= 23) return '快到午夜了，早点收工？明天脑子更清醒';
  return null;
}

// ---------------------------------------------------------------- Webview 页面

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderPetHtml(cspSource, nonce) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${escapeHtml(cspSource)} data:; style-src 'unsafe-inline'; script-src 'nonce-${escapeHtml(nonce)}';" />
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 10px 12px 14px; overflow-x: hidden; color: var(--vscode-foreground); font-family: var(--vscode-font-family); font-size: 12px; }
  .stage { display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .bubble { min-height: 18px; max-width: 100%; padding: 5px 10px; border-radius: 10px; text-align: center; line-height: 1.45;
    background: var(--vscode-editorWidget-background, rgba(128,128,128,.18)); border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.3));
    opacity: 0; transition: opacity .2s ease; }
  .bubble.show { opacity: 1; }
  .pet { width: 168px; cursor: pointer; user-select: none; position: relative; }
  .pet svg { width: 100%; height: auto; display: block; }
  .name { font-weight: 600; }
  .sub { color: var(--vscode-descriptionForeground); font-size: 11px; text-align: center; }
  .zzz { position: absolute; right: -6px; top: -4px; font-size: 14px; display: none; }
  .pet.sleep .zzz { display: block; animation: floatz 2.4s ease-in-out infinite; }
  .pet.idle { animation: breathe 3.6s ease-in-out infinite; }
  .pet.sleep { animation: breathe 5s ease-in-out infinite; }
  .pet.happy { animation: hop .45s ease-out 4; }
  .pet.worried { animation: shake .28s linear 5; }
  .pet.idle .pet-eyes { transform-box: view-box; transform-origin: 8px 6px; animation: blink 4.8s infinite; }
  .whale-tail { transform-box: view-box; transform-origin: 148px 92px; animation: wag 2.6s ease-in-out infinite; }
  .mood-worried .whale-tail, .mood-sleep .whale-tail { animation: none; }
  .mood-worried .whale-tail { transform: rotate(14deg); }
  .pet.idle .whale-eyes { transform-box: view-box; transform-origin: 76px 82px; animation: blink 4.8s infinite; }
  .spout { opacity: 0; transform-box: view-box; transform-origin: 82px 34px; }
  .mood-happy .spout { opacity: 1; animation: spout 1.1s ease-out infinite; }
  @keyframes wag { 0%,100% { transform: rotate(-5deg); } 50% { transform: rotate(7deg); } }
  @keyframes spout { 0% { transform: translateY(8px) scale(.6); opacity: 0; } 40% { opacity: 1; } 100% { transform: translateY(-4px) scale(1); opacity: .2; } }
  @keyframes breathe { 0%,100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-1px) scale(1.015); } }
  @keyframes hop { 0% { transform: translateY(0); } 50% { transform: translateY(-12px); } 100% { transform: translateY(0); } }
  @keyframes shake { 0%,100% { transform: translateX(0); } 25% { transform: translateX(-3px); } 75% { transform: translateX(3px); } }
  @keyframes blink { 0%,92%,100% { transform: scaleY(1); } 95% { transform: scaleY(0.1); } }
  @keyframes floatz { 0%,100% { transform: translateY(0); opacity: .5; } 50% { transform: translateY(-6px); opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .pet, .pet .pet-eyes, .pet .whale-eyes, .whale-tail, .spout, .zzz { animation: none !important; } }
  .pomo { width: 100%; margin-top: 4px; }
  .pomo-bar { height: 6px; border-radius: 3px; background: var(--vscode-input-background, rgba(128,128,128,.2)); overflow: hidden; margin: 4px 0; }
  .pomo-fill { height: 100%; width: 0; background: var(--vscode-button-background, #0e639c); transition: width 1s linear; }
  .pomo-fill.rest { background: #2ea043; }
  button { width: 100%; padding: 5px 8px; border-radius: 6px; border: 1px solid transparent; cursor: pointer; font: inherit;
    background: var(--vscode-button-secondaryBackground, rgba(128,128,128,.2)); color: var(--vscode-button-secondaryForeground, inherit); }
  button.primary { background: var(--vscode-button-background, #0e639c); color: var(--vscode-button-foreground, #ffffff); }
  button:hover { border-color: var(--vscode-focusBorder); }
</style>
</head>
<body>
  <div class="stage">
    <div id="bubble" class="bubble"></div>
    <div id="pet" class="pet idle" title="点我摸摸头">
      <div id="svgHost"></div>
      <span class="zzz">💤</span>
    </div>
    <div class="name" id="petName">小蓝</div>
    <div class="sub" id="stats"></div>
    <div class="pomo">
      <div class="sub" id="pomoText">番茄钟未开始</div>
      <div class="pomo-bar"><div id="pomoFill" class="pomo-fill"></div></div>
      <button id="btnPomo" class="primary" type="button">开始番茄钟（25 + 5）</button>
      <button id="btnSwitch" type="button" style="margin-top:6px;">切换形象</button>
    </div>
  </div>
<script nonce="${escapeHtml(nonce)}">
(function () {
  var vscode = acquireVsCodeApi();
  var state = null;
  var lastSvg = '';
  var wasPomoActive = false;
  var pomoInited = false;
  function $(id) { return document.getElementById(id); }
  function fmt(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    var m = Math.floor(s / 60), r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }
  function renderSvg(svgText) {
    if (svgText === lastSvg) return;
    lastSvg = svgText;
    var host = $('svgHost');
    host.textContent = '';
    var doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    var node = doc.documentElement;
    if (node && node.nodeName === 'svg') host.appendChild(document.importNode(node, true));
  }
  function tick() {
    if (!state) return;
    var p = state.pomo;
    if (!p) {
      if (pomoInited && !wasPomoActive) return;
      pomoInited = true;
      wasPomoActive = false;
      $('pomoText').textContent = '番茄钟未开始';
      $('pomoFill').style.width = '0';
      $('btnPomo').textContent = '开始番茄钟（25 + 5）';
      return;
    }
    pomoInited = true;
    wasPomoActive = true;
    var fill = $('pomoFill');
    var left = p.endsAt - Date.now();
    var pct = Math.min(100, Math.max(0, (1 - left / p.totalMs) * 100));
    fill.style.width = pct + '%';
    fill.className = 'pomo-fill' + (p.phase === 'rest' ? ' rest' : '');
    $('pomoText').textContent = (p.phase === 'focus' ? '专注中 ' : '休息中 ') + fmt(left);
    $('btnPomo').textContent = '结束番茄钟';
  }
  function render() {
    if (!state) return;
    renderSvg(state.svg);
    $('pet').className = 'pet ' + state.mood;
    $('petName').textContent = state.name;
    var b = $('bubble');
    b.textContent = state.bubble || '';
    b.className = 'bubble' + (state.bubble ? ' show' : '');
    $('stats').textContent = '今日保存 ' + state.stats.saves + ' 次 · 专注 ' + state.stats.focusMin + ' 分钟';
    tick();
  }
  window.addEventListener('message', function (e) {
    if (e.data && e.data.type === 'state') { state = e.data.payload; render(); }
  });
  $('pet').addEventListener('click', function () { vscode.postMessage({ type: 'pet' }); });
  $('btnPomo').addEventListener('click', function () { vscode.postMessage({ type: 'pomodoro' }); });
  $('btnSwitch').addEventListener('click', function () { vscode.postMessage({ type: 'choosePet' }); });
  setInterval(tick, 1000);
  vscode.postMessage({ type: 'ready' });
})();
</script>
</body>
</html>`;
}

module.exports = {
  SPRITES,
  PET_TYPES,
  MOODS,
  LINES,
  normalizePetType,
  normalizeMood,
  buildPetSvg,
  buildWhaleSvg,
  pickLine,
  nightLine,
  soundOf,
  renderPetHtml,
};
