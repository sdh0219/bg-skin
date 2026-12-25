'use strict';
/**
 * 动效生成器（纯 Node，不依赖 vscode API）。
 *
 * 只产出 CSS + 少量装饰用 HTML（固定粒子元素，pointer-events: none），
 * 不注入任何 JS。三档效果：
 *  - stars：纯 CSS 星空闪烁（作用于 body::before，径向渐变星点 + 透明度呼吸），零 DOM 粒子
 *  - sakura：樱花飘落（18 片花瓣，border-radius 花形 + 交错相位摇摆下落）
 *  - rain：细雨蒙蒙（24 条雨丝，微斜 10° 快速斜落 + 交错相位）
 *
 * z-index 约定（behind 模式）：壁纸 -2，动效 -1，内容之上；
 * overlay 模式：壁纸 99998，动效 99999。
 */

const FX_START = '<!-- bg-skin-fx-start -->';
const FX_END = '<!-- bg-skin-fx-end -->';

const EFFECTS = {
  none: { id: 'none', name: '无动效', particles: 0 },
  sakura: { id: 'sakura', name: '樱花飘落', particles: 18 },
  stars: { id: 'stars', name: '星空闪烁', particles: 0 },
  rain: { id: 'rain', name: '细雨蒙蒙', particles: 24 },
};

const REDUCED_MOTION_CSS =
  '@media (prefers-reduced-motion: reduce) { .bg-skin-fx, .bg-skin-fx i, body::before { animation: none !important; } }';

function normalizeEffect(id) {
  return EFFECTS[id] ? id : 'none';
}

function effectDisplayName(id) {
  return (EFFECTS[normalizeEffect(id)] || EFFECTS.none).name;
}

/** 确定性伪随机（索引 + 动效类型派生），保证相位交错且每次生成字节一致。 */
function particleStyle(i, effectId) {
  const x = (i * 17 + 7) % 97;
  const s = (0.55 + (i % 5) * 0.1).toFixed(2);
  const o = (0.4 + (i % 4) * 0.12).toFixed(2);
  if (effectId === 'rain') {
    const dNum = Number((0.9 + ((i * 7) % 10) * 0.09).toFixed(2));
    const delay = -((i * 0.29 + 0.1) % dNum);
    return `--x:${x}%;--d:${dNum}s;--delay:${delay.toFixed(2)}s;--s:${s};--o:${o}`;
  }
  const d = 8 + ((i * 3) % 7);
  const delay = -((i * 1.73 + 0.5) % d);
  return `--x:${x}%;--d:${d}s;--delay:${delay.toFixed(2)}s;--s:${s};--o:${o}`;
}

/** 生成 42 颗确定性星空径向渐变星点，供主补丁与壁纸中心预览复用。 */
function buildStarsDots() {
  const dots = [];
  for (let i = 0; i < 42; i++) {
    const x = (i * 23 + 5) % 98;
    const y = (i * 37 + 11) % 96;
    const r = i % 5 === 0 ? 1.6 : 1.0;
    const a = 0.45 + (i % 4) * 0.15;
    dots.push(
      `    radial-gradient(${r}px ${r}px at ${x}% ${y}%, rgba(255,255,255,${a}) 50%, transparent 100%)`
    );
  }
  return dots.join(',\n');
}

/**
 * 动效 HTML（粒子容器）。stars / none 返回空字符串。
 * 形如：<div class="bg-skin-fx bg-skin-fx--sakura"><i style="..."></i>...</div>
 */
function buildEffectHtml(effect) {
  const e = EFFECTS[normalizeEffect(effect)];
  if (!e.particles) return '';
  const items = [];
  for (let i = 0; i < e.particles; i++) {
    items.push(`<i style="${particleStyle(i, e.id)}"></i>`);
  }
  return `<div class="bg-skin-fx bg-skin-fx--${e.id}">${items.join('')}</div>`;
}

/**
 * 动效 CSS。overlay=true 时粒子层抬到 99999。
 * effect=none 返回空字符串。
 */
function buildEffectCss(effect, overlay) {
  const id = normalizeEffect(effect);
  if (id === 'none') return '';

  const z = overlay ? '99999' : '-1';
  const base = [
    '.bg-skin-fx {',
    '  position: fixed;',
    '  top: 0; right: 0; bottom: 0; left: 0;',
    '  pointer-events: none;',
    `  z-index: ${z};`,
    '  overflow: hidden;',
    '  contain: strict;',
    '}',
  ];

  if (id === 'stars') {
    // 零 DOM 粒子：直接用 body::before 绘制星点并呼吸闪烁（body::after 为壁纸层）
    return [
      'body::before {',
      '  content: "";',
      '  position: fixed;',
      '  top: 0; right: 0; bottom: 0; left: 0;',
      '  pointer-events: none;',
      `  z-index: ${z};`,
      '  background-image:',
      buildStarsDots() + ';',
      '  background-repeat: no-repeat;',
      '  will-change: opacity;',
      '  animation: bg-skin-twinkle 4.5s ease-in-out infinite alternate;',
      '}',
      '@keyframes bg-skin-twinkle {',
      '  from { opacity: 0.35; }',
      '  to { opacity: 0.9; }',
      '}',
      REDUCED_MOTION_CSS,
    ].join('\n');
  }

  if (id === 'sakura') {
    return [
      ...base,
      '.bg-skin-fx--sakura i {',
      '  position: absolute;',
      '  top: -12px;',
      '  left: var(--x);',
      '  width: 10px;',
      '  height: 10px;',
      '  background: radial-gradient(ellipse at 30% 30%, #ffd1e3, #f8a4c8);',
      '  border-radius: 80% 0 80% 0;',
      '  opacity: var(--o);',
      '  transform: scale(var(--s));',
      '  will-change: transform;',
      '  animation: bg-skin-sakura-fall var(--d) linear infinite;',
      '  animation-delay: var(--delay);',
      '}',
      '@keyframes bg-skin-sakura-fall {',
      '  0% { transform: scale(var(--s)) translateY(-5vh) rotate(0deg); }',
      '  25% { transform: scale(var(--s)) translateY(25vh) translateX(2vw) rotate(95deg); }',
      '  50% { transform: scale(var(--s)) translateY(50vh) translateX(-1vw) rotate(185deg); }',
      '  75% { transform: scale(var(--s)) translateY(75vh) translateX(1.5vw) rotate(275deg); }',
      '  100% { transform: scale(var(--s)) translateY(110vh) translateX(-0.5vw) rotate(360deg); }',
      '}',
      REDUCED_MOTION_CSS,
    ].join('\n');
  }

  if (id === 'rain') {
    return [
      ...base,
      '.bg-skin-fx--rain i {',
      '  position: absolute;',
      '  top: -18px;',
      '  left: var(--x);',
      '  width: 1px;',
      '  height: 16px;',
      '  background: linear-gradient(transparent, rgba(174, 194, 224, 0.72));',
      '  opacity: var(--o);',
      '  transform: rotate(10deg);',
      '  will-change: transform;',
      '  animation: bg-skin-rain-fall var(--d) linear infinite;',
      '  animation-delay: var(--delay);',
      '}',
      '@keyframes bg-skin-rain-fall {',
      '  0% { transform: translate3d(0, -10vh, 0) rotate(10deg); }',
      '  100% { transform: translate3d(-6vw, 112vh, 0) rotate(10deg); }',
      '}',
      REDUCED_MOTION_CSS,
    ].join('\n');
  }

  return '';
}

/** 生成壁纸中心 Webview 预览舞台专用的纯 CSS 动效样式（作用域限定在 .preview-fx 容器）。 */
function buildPreviewEffectsCss() {
  return [
    '.preview-fx {',
    '  position: absolute;',
    '  inset: 0;',
    '  pointer-events: none;',
    '  overflow: hidden;',
    '}',
    '.preview-fx--stars {',
    '  background-image:',
    buildStarsDots() + ';',
    '  background-repeat: no-repeat;',
    '  animation: bg-skin-twinkle 4.5s ease-in-out infinite alternate;',
    '}',
    '@keyframes bg-skin-twinkle {',
    '  from { opacity: 0.35; }',
    '  to { opacity: 0.9; }',
    '}',
    '.preview-fx--sakura i {',
    '  position: absolute;',
    '  top: -12px;',
    '  left: var(--x);',
    '  width: 9px;',
    '  height: 9px;',
    '  background: radial-gradient(ellipse at 30% 30%, #ffd1e3, #f8a4c8);',
    '  border-radius: 80% 0 80% 0;',
    '  opacity: var(--o);',
    '  transform: scale(var(--s));',
    '  animation: bg-skin-preview-sakura-fall var(--d) linear infinite;',
    '  animation-delay: var(--delay);',
    '}',
    '@keyframes bg-skin-preview-sakura-fall {',
    '  0% { transform: scale(var(--s)) translateY(-16px) rotate(0deg); }',
    '  25% { transform: scale(var(--s)) translateY(80px) translateX(12px) rotate(95deg); }',
    '  50% { transform: scale(var(--s)) translateY(165px) translateX(-8px) rotate(185deg); }',
    '  75% { transform: scale(var(--s)) translateY(250px) translateX(10px) rotate(275deg); }',
    '  100% { transform: scale(var(--s)) translateY(340px) translateX(-4px) rotate(360deg); }',
    '}',
    '.preview-fx--rain i {',
    '  position: absolute;',
    '  top: -18px;',
    '  left: var(--x);',
    '  width: 1px;',
    '  height: 14px;',
    '  background: linear-gradient(transparent, rgba(174, 194, 224, 0.78));',
    '  opacity: var(--o);',
    '  transform: rotate(10deg);',
    '  animation: bg-skin-preview-rain-fall var(--d) linear infinite;',
    '  animation-delay: var(--delay);',
    '}',
    '@keyframes bg-skin-preview-rain-fall {',
    '  0% { transform: translate3d(0, -20px, 0) rotate(10deg); }',
    '  100% { transform: translate3d(-24px, 340px, 0) rotate(10deg); }',
    '}',
    '@media (prefers-reduced-motion: reduce) {',
    '  .preview-fx, .preview-fx i { animation: none !important; }',
    '}',
  ].join('\n');
}

/** 带标记的完整 FX HTML 块（含注释起止，便于剥离）。无粒子时返回 ''。 */
function buildFxBlock(effect) {
  const inner = buildEffectHtml(effect);
  if (!inner) return '';
  return `${FX_START}\n${inner}\n${FX_END}`;
}

module.exports = {
  FX_START,
  FX_END,
  EFFECTS,
  normalizeEffect,
  effectDisplayName,
  particleStyle,
  buildEffectHtml,
  buildEffectCss,
  buildPreviewEffectsCss,
  buildFxBlock,
};
