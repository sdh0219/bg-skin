'use strict';
/**
 * bg-skin 壁纸中心（Webview 面板）。
 *
 * 提供实时编辑器预览舞台、精选二次元预设馆、我的图库缩略图网格、
 * 外观/动效微调与智能换肤可视化配置。
 * 纯 Node 构建 HTML 的函数不依赖 vscode，可在沙箱测试中直接校验。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const presets = require('./presets');
const effects = require('./effects');
const patcher = require('./patcher');

let vscode = null;
try {
  vscode = require('vscode');
} catch (_) {
  // 纯 Node 沙箱测试环境允许仅加载 HTML 渲染函数
}

const MAX_GALLERY_BATCH = 60;

let activePanel = null;
let activeDeps = null;
let bootSignature = null;
let messageQueue = Promise.resolve();

function stateSignature(appRoot) {
  const s = patcher.readState(appRoot);
  return `${s.patched ? '1' : '0'}:${s.fingerprint || ''}`;
}

function setBootSignature(appRoot) {
  if (!bootSignature && appRoot) {
    bootSignature = stateSignature(appRoot);
  }
}

function makeNonce() {
  return crypto.randomBytes(16).toString('hex');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 计算预览层粒子列表，供 Webview 复用主引擎完全一致的分布参数。 */
function buildParticleSpecs() {
  const specs = {};
  for (const id of ['sakura', 'rain']) {
    const count = effects.EFFECTS[id].particles;
    specs[id] = [];
    for (let i = 0; i < count; i++) {
      specs[id].push(effects.particleStyle(i, id));
    }
  }
  return specs;
}

/**
 * 纯函数生成壁纸中心 Webview HTML。
 * 所有动态数据通过 postMessage 注入并由前端安全 DOM API 渲染。
 */
function renderShellHtml(cspSource, nonce) {
  const previewFxCss = effects.buildPreviewEffectsCss();
  const particleSpecsJson = JSON.stringify(buildParticleSpecs()).replace(/</g, '\\u003c');
  const effectOptionsJson = JSON.stringify(
    Object.values(effects.EFFECTS).map((e) => ({ id: e.id, name: e.name }))
  ).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; img-src ${escapeHtml(cspSource)} data:; style-src 'unsafe-inline'; script-src 'nonce-${escapeHtml(nonce)}';"
  />
  <title>bg-skin 壁纸中心</title>
  <style>
    :root {
      --bg: var(--vscode-editor-background, #1e1e1e);
      --fg: var(--vscode-editor-foreground, #cccccc);
      --muted: var(--vscode-descriptionForeground, #8c8c8c);
      --card: var(--vscode-sideBar-background, rgba(128, 128, 128, 0.08));
      --border: var(--vscode-panel-border, rgba(128, 128, 128, 0.25));
      --accent: var(--vscode-button-background, #0e639c);
      --accent-fg: var(--vscode-button-foreground, #ffffff);
      --accent-hover: var(--vscode-button-hoverBackground, #1177bb);
      --sec-bg: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.2));
      --sec-fg: var(--vscode-button-secondaryForeground, #cccccc);
      --input-bg: var(--vscode-input-background, rgba(0, 0, 0, 0.25));
      --input-fg: var(--vscode-input-foreground, #cccccc);
      --input-border: var(--vscode-input-border, rgba(128, 128, 128, 0.35));
      --focus: var(--vscode-focusBorder, #007fd4);
      --badge-ok: #2ea043;
      --badge-warn: #d29922;
      --radius: 10px;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px 24px 36px;
      color: var(--fg);
      background: var(--bg);
      font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
      font-size: 13px;
      line-height: 1.5;
    }
    button, select, input {
      font: inherit;
      color: inherit;
    }
    button {
      cursor: pointer;
      border: 1px solid transparent;
      border-radius: 6px;
      padding: 6px 12px;
      background: var(--sec-bg);
      color: var(--sec-fg);
      transition: opacity 0.15s ease, transform 0.08s ease, border-color 0.15s ease;
    }
    button:hover { opacity: 0.92; border-color: var(--focus); }
    button:active { transform: translateY(1px); }
    button.primary {
      background: var(--accent);
      color: var(--accent-fg);
      font-weight: 600;
    }
    button.primary:hover { background: var(--accent-hover); }
    button.warn-btn {
      background: rgba(210, 153, 34, 0.18);
      border-color: rgba(210, 153, 34, 0.65);
      color: #f2cc60;
      font-weight: 600;
    }
    button.danger-outline {
      background: transparent;
      border-color: var(--border);
    }
    .topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 14px;
      margin-bottom: 18px;
      border-bottom: 1px solid var(--border);
    }
    .brand {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
    }
    .brand h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 700;
      letter-spacing: 0.2px;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 11px;
      border: 1px solid var(--border);
      background: var(--card);
    }
    .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--muted);
    }
    .dot.on { background: var(--badge-ok); }
    .dot.warn { background: var(--badge-warn); }
    .top-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .hero {
      display: grid;
      grid-template-columns: minmax(320px, 1.35fr) minmax(290px, 1fr);
      gap: 18px;
      margin-bottom: 22px;
    }
    @media (max-width: 880px) {
      .hero { grid-template-columns: 1fr; }
    }
    .panel-box {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 14px;
    }
    .stage-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 10px;
    }
    .stage-title {
      font-weight: 600;
      font-size: 13px;
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .stage-sub {
      color: var(--muted);
      font-weight: 400;
      font-size: 12px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mock-vscode {
      position: relative;
      height: 290px;
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      user-select: none;
      --mock-bg: #1b1e28;
      --mock-chrome: #161821;
      --mock-fg: #d8dee9;
      --mock-muted: #7b849b;
      --mock-border: rgba(255, 255, 255, 0.08);
      background: var(--mock-bg);
      color: var(--mock-fg);
    }
    .mock-vscode.light {
      --mock-bg: #f6f8fa;
      --mock-chrome: #eaeef2;
      --mock-fg: #24292f;
      --mock-muted: #57606a;
      --mock-border: rgba(0, 0, 0, 0.09);
    }
    .preview-bg {
      position: absolute;
      inset: 0;
      background-repeat: no-repeat;
      background-position: center;
      background-size: cover;
      pointer-events: none;
      z-index: 1;
    }
    .preview-fx {
      z-index: 2;
    }
    .mock-vscode.mode-overlay .preview-bg { z-index: 5; }
    .mock-vscode.mode-overlay .preview-fx { z-index: 6; }
    .mock-titlebar {
      position: relative;
      z-index: 3;
      height: 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 10px;
      font-size: 11px;
      background: var(--mock-chrome);
      border-bottom: 1px solid var(--mock-border);
      color: var(--mock-muted);
    }
    .mock-dots { display: flex; gap: 5px; }
    .mock-dots span {
      width: 8px; height: 8px; border-radius: 50%; display: inline-block;
      background: rgba(140, 140, 140, 0.45);
    }
    .mock-body {
      position: relative;
      z-index: 3;
      flex: 1;
      display: flex;
      min-height: 0;
    }
    .mock-actbar {
      width: 30px;
      background: rgba(0, 0, 0, 0.14);
      border-right: 1px solid var(--mock-border);
      display: flex;
      flex-direction: column;
      align-items: center;
      padding-top: 8px;
      gap: 10px;
    }
    .mock-actbar i {
      width: 13px; height: 13px; border-radius: 3px;
      background: currentColor; opacity: 0.35; display: block;
    }
    .mock-sidebar {
      width: 105px;
      padding: 8px;
      font-size: 10px;
      border-right: 1px solid var(--mock-border);
      background: rgba(0, 0, 0, 0.08);
      color: var(--mock-muted);
    }
    .mock-sidebar .item { padding: 2px 4px; border-radius: 3px; margin-bottom: 2px; }
    .mock-sidebar .item.active { background: rgba(128, 128, 128, 0.2); color: var(--mock-fg); }
    .mock-editor {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .mock-tabs {
      height: 24px;
      display: flex;
      align-items: center;
      padding: 0 8px;
      gap: 8px;
      font-size: 10px;
      background: var(--mock-chrome);
      border-bottom: 1px solid var(--mock-border);
    }
    .mock-tab.active {
      color: var(--mock-fg);
      border-bottom: 1.5px solid #4fc1ff;
      padding: 3px 4px;
    }
    .mock-code {
      flex: 1;
      padding: 10px 14px;
      margin: 0;
      font-family: var(--vscode-editor-font-family, Consolas, "Courier New", monospace);
      font-size: 11.5px;
      line-height: 1.55;
      overflow: hidden;
    }
    .tok-kw { color: #c792ea; }
    .tok-fn { color: #82aaff; }
    .tok-str { color: #c3e88d; }
    .tok-num { color: #f78c6c; }
    .tok-cm { color: var(--mock-muted); font-style: italic; }
    .mock-vscode.light .tok-kw { color: #8250df; }
    .mock-vscode.light .tok-fn { color: #0550ae; }
    .mock-vscode.light .tok-str { color: #116329; }
    .mock-vscode.light .tok-num { color: #953800; }
    .mock-statusbar {
      position: relative;
      z-index: 3;
      height: 20px;
      padding: 0 10px;
      font-size: 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-top: 1px solid var(--mock-border);
      background: rgba(0, 0, 0, 0.16);
      color: var(--mock-muted);
    }
    .controls {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .ctrl-row {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .ctrl-label {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
    }
    .ctrl-val {
      font-variant-numeric: tabular-nums;
      color: var(--muted);
      font-size: 12px;
    }
    input[type="range"] {
      width: 100%;
      accent-color: var(--accent);
      cursor: pointer;
    }
    .seg {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 6px;
    }
    .seg.three { grid-template-columns: repeat(3, 1fr); }
    .seg.four { grid-template-columns: repeat(4, 1fr); }
    .seg button {
      padding: 5px 8px;
      font-size: 12px;
      background: var(--input-bg);
      border-color: var(--input-border);
    }
    .seg button.active {
      background: var(--accent);
      color: var(--accent-fg);
      border-color: var(--accent);
      font-weight: 600;
    }
    .ctrl-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 4px;
      padding-top: 10px;
      border-top: 1px solid var(--border);
    }
    .ctrl-actions .primary { flex: 1; min-width: 130px; }
    .tabs {
      display: flex;
      gap: 6px;
      margin-bottom: 14px;
      border-bottom: 1px solid var(--border);
      padding-bottom: 8px;
    }
    .tabs button {
      background: transparent;
      border-color: transparent;
      padding: 6px 14px;
      font-weight: 600;
      color: var(--muted);
    }
    .tabs button.active {
      background: var(--card);
      border-color: var(--border);
      color: var(--fg);
    }
    .tab-pane { display: none; }
    .tab-pane.active { display: block; }
    .section-bar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-bottom: 14px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 14px;
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      overflow: hidden;
      display: flex;
      flex-direction: column;
      transition: border-color 0.15s ease, transform 0.12s ease;
    }
    .card:hover {
      border-color: var(--focus);
      transform: translateY(-1px);
    }
    .card.is-current {
      border-color: var(--badge-ok);
      box-shadow: 0 0 0 1px var(--badge-ok);
    }
    .card.is-previewing {
      border-color: var(--focus);
    }
    .thumb-wrap {
      position: relative;
      aspect-ratio: 16 / 10;
      background: rgba(0, 0, 0, 0.25);
      overflow: hidden;
      cursor: pointer;
    }
    .thumb-wrap img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .thumb-badge {
      position: absolute;
      top: 8px;
      right: 8px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      background: rgba(0, 0, 0, 0.68);
      color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.2);
    }
    .thumb-badge.active {
      background: rgba(46, 160, 67, 0.9);
    }
    .card-body {
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      flex: 1;
    }
    .card-title {
      font-weight: 600;
      font-size: 13px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .card-desc {
      color: var(--muted);
      font-size: 11.5px;
      min-height: 32px;
    }
    .tag-row {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .tag {
      font-size: 10.5px;
      padding: 1px 6px;
      border-radius: 4px;
      border: 1px solid var(--border);
      color: var(--muted);
    }
    .card-actions {
      display: flex;
      gap: 6px;
      margin-top: auto;
      padding-top: 6px;
    }
    .card-actions button {
      flex: 1;
      padding: 4px 8px;
      font-size: 12px;
    }
    .smart-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 14px;
    }
    .smart-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .switch-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
    }
    .field-grid {
      display: grid;
      grid-template-columns: 82px 1fr;
      align-items: center;
      gap: 8px 10px;
      font-size: 12px;
    }
    select {
      width: 100%;
      padding: 5px 8px;
      border-radius: 6px;
      background: var(--input-bg);
      color: var(--input-fg);
      border: 1px solid var(--input-border);
    }
    .empty-box {
      padding: 32px 18px;
      text-align: center;
      border: 1px dashed var(--border);
      border-radius: var(--radius);
      color: var(--muted);
    }
    .toast {
      position: fixed;
      right: 22px;
      bottom: 22px;
      z-index: 999;
      background: var(--accent);
      color: var(--accent-fg);
      padding: 8px 14px;
      border-radius: 8px;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
      font-size: 12.5px;
      opacity: 0;
      pointer-events: none;
      transform: translateY(8px);
      transition: opacity 0.2s ease, transform 0.2s ease;
    }
    .toast.show {
      opacity: 1;
      transform: translateY(0);
    }
    .hidden { display: none !important; }
    ${previewFxCss}
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <h1>bg-skin 壁纸中心</h1>
      <span class="pill"><span id="statusDot" class="dot"></span><span id="statusText">加载中…</span></span>
      <span id="modePill" class="pill">behind</span>
      <span id="pendingPill" class="pill hidden"><span class="dot warn"></span><span>有修改待重载</span></span>
    </div>
    <div class="top-actions">
      <button id="btnReloadTop" class="warn-btn hidden" type="button">🔄 重载窗口生效</button>
      <button id="btnOpenPet" type="button">🐳 桌宠</button>
      <button id="btnToggleEnabled" type="button">开启 / 关闭</button>
      <button id="btnRestore" class="danger-outline" type="button">恢复原状</button>
    </div>
  </header>

  <section class="hero">
    <div class="panel-box">
      <div class="stage-header">
        <div class="stage-title">
          <span>实时编辑器预览</span>
          <span id="previewImageLabel" class="stage-sub">未选择壁纸</span>
        </div>
        <button id="btnPreviewTheme" type="button">预览底色：暗色</button>
      </div>
      <div id="mockVscode" class="mock-vscode">
        <div id="previewBg" class="preview-bg"></div>
        <div id="previewFx" class="preview-fx"></div>
        <div class="mock-titlebar">
          <div class="mock-dots"><span></span><span></span><span></span></div>
          <span>extension.js — bg-skin</span>
          <span>UTF-8</span>
        </div>
        <div class="mock-body">
          <div class="mock-actbar"><i></i><i></i><i></i><i></i></div>
          <div class="mock-sidebar">
            <div class="item">EXPLORER</div>
            <div class="item active">extension.js</div>
            <div class="item">src/patcher.js</div>
            <div class="item">src/effects.js</div>
            <div class="item">src/presets.js</div>
          </div>
          <div class="mock-editor">
            <div class="mock-tabs">
              <span class="mock-tab active">extension.js</span>
              <span class="mock-tab">patcher.js</span>
            </div>
            <pre class="mock-code"><span class="tok-cm">// bg-skin live wallpaper &amp; CSS effects preview</span>
<span class="tok-kw">async function</span> <span class="tok-fn">applyWallpaper</span>(preset) {
  <span class="tok-kw">const</span> opacity = <span class="tok-num">0.18</span>;
  <span class="tok-kw">const</span> effect = <span class="tok-str">'sakura'</span>;
  <span class="tok-kw">return</span> <span class="tok-fn">patchWorkbench</span>({ preset, opacity, effect });
}</pre>
          </div>
        </div>
        <div class="mock-statusbar">
          <span>main*</span>
          <span>bg-skin 壁纸中心 · 实时预览</span>
        </div>
      </div>
    </div>

    <div class="panel-box controls">
      <div class="ctrl-row">
        <div class="ctrl-label"><span>背景模式</span><span id="modeHint" class="ctrl-val">推荐：图在代码下方</span></div>
        <div class="seg" id="segMode">
          <button type="button" data-mode="behind">底层透出 (behind)</button>
          <button type="button" data-mode="overlay">全窗覆盖 (overlay)</button>
        </div>
      </div>

      <div class="ctrl-row">
        <div class="ctrl-label">
          <span id="opacityTitle">不透明度</span>
          <span id="opacityValue" class="ctrl-val">0.18</span>
        </div>
        <input id="rangeOpacity" type="range" min="0.02" max="1" step="0.01" value="0.18" />
      </div>

      <div class="ctrl-row">
        <div class="ctrl-label"><span>模糊半径</span><span id="blurValue" class="ctrl-val">0 px</span></div>
        <input id="rangeBlur" type="range" min="0" max="50" step="1" value="0" />
      </div>

      <div class="ctrl-row">
        <div class="ctrl-label"><span>位置 / 尺寸</span></div>
        <div class="seg three" id="segPosition">
          <button type="button" data-pos="cover">铺满 cover</button>
          <button type="button" data-pos="contain">完整 contain</button>
          <button type="button" data-pos="center">居中 center</button>
        </div>
      </div>

      <div class="ctrl-row">
        <div class="ctrl-label"><span>纯 CSS 动效</span></div>
        <div class="seg four" id="segEffect"></div>
      </div>

      <div class="ctrl-actions">
        <button id="btnApplyReload" class="primary" type="button">应用并重载</button>
        <button id="btnApplySave" type="button">仅保存补丁</button>
        <button id="btnResetDraft" type="button">重置</button>
      </div>
    </div>
  </section>

  <nav class="tabs" id="tabBar">
    <button type="button" class="active" data-tab="presets">精选预设馆</button>
    <button type="button" data-tab="gallery">我的图库</button>
    <button type="button" data-tab="smart">智能换肤</button>
  </nav>

  <section id="pane-presets" class="tab-pane active">
    <div class="section-bar">
      <span class="stage-sub">点击任意卡片即可在上方实时预览，支持一键套用壁纸与推荐动效</span>
      <button id="btnRandomPreset" type="button">🎲 随机换一套预设</button>
    </div>
    <div id="presetGrid" class="grid"></div>
  </section>

  <section id="pane-gallery" class="tab-pane">
    <div class="section-bar">
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <button id="btnAddImages" class="primary" type="button">+ 添加本地图片</button>
        <button id="btnSelectFolder" type="button">📁 绑定图库文件夹</button>
        <button id="btnClearFolder" class="hidden" type="button">解绑文件夹</button>
        <button id="btnRandomImage" type="button">🎲 随机切换</button>
      </div>
      <span id="gallerySummary" class="stage-sub"></span>
    </div>
    <div id="galleryGrid" class="grid"></div>
    <div id="galleryEmpty" class="empty-box hidden">暂无本地图库图片。点击上方「添加本地图片」或「绑定图库文件夹」即可开始打造你的专属壁纸库。</div>
    <div style="margin-top:14px;text-align:center;">
      <button id="btnLoadMore" class="hidden" type="button">加载更多图片</button>
    </div>
  </section>

  <section id="pane-smart" class="tab-pane">
    <div class="smart-grid">
      <div class="smart-card">
        <div class="switch-row">
          <div>
            <strong>按时段自动换肤</strong>
            <div class="stage-sub">每 5 分钟检查（优先级高于主题联动）</div>
          </div>
          <input id="chkTimePreset" type="checkbox" />
        </div>
        <div class="field-grid">
          <label for="selMorning">早晨 6-11</label><select id="selMorning"></select>
          <label for="selDay">白天 11-17</label><select id="selDay"></select>
          <label for="selEvening">傍晚 17-21</label><select id="selEvening"></select>
          <label for="selNight">深夜 21-6</label><select id="selNight"></select>
        </div>
      </div>

      <div class="smart-card">
        <div class="switch-row">
          <div>
            <strong>按亮 / 暗主题自动换肤</strong>
            <div class="stage-sub">切换 VS Code 颜色主题时静默对齐</div>
          </div>
          <input id="chkThemePreset" type="checkbox" />
        </div>
        <div class="field-grid">
          <label for="selLightPreset">亮色主题</label><select id="selLightPreset"></select>
          <label for="selDarkPreset">暗色主题</label><select id="selDarkPreset"></select>
        </div>

        <div class="switch-row" style="margin-top:6px;padding-top:10px;border-top:1px solid var(--border);">
          <div>
            <strong>启动时随机轮换图库</strong>
            <div class="stage-sub">需先绑定图库文件夹（且未开启智能换肤）</div>
          </div>
          <input id="chkRotateStartup" type="checkbox" />
        </div>

        <div style="margin-top:auto;padding-top:8px;">
          <button id="btnSaveSmart" class="primary" type="button" style="width:100%;">保存智能换肤设置</button>
        </div>
      </div>
    </div>
  </section>

  <div id="toast" class="toast"></div>

  <script nonce="${escapeHtml(nonce)}">
    (function () {
      const vscode = acquireVsCodeApi();
      const PARTICLE_SPECS = ${particleSpecsJson};
      const EFFECT_OPTIONS = ${effectOptionsJson};

      let appState = null;
      let draft = null;
      let previewLight = false;
      let galleryLimit = ${MAX_GALLERY_BATCH};

      const $ = (id) => document.getElementById(id);

      function showToast(msg) {
        if (!msg) return;
        const el = $('toast');
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(showToast._t);
        showToast._t = setTimeout(() => el.classList.remove('show'), 2600);
      }

      function renderEffectButtons() {
        const box = $('segEffect');
        box.textContent = '';
        for (const opt of EFFECT_OPTIONS) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.dataset.effect = opt.id;
          btn.textContent = opt.name;
          btn.addEventListener('click', () => {
            if (!draft) return;
            draft.effect = opt.id;
            renderPreview();
          });
          box.appendChild(btn);
        }
      }

      function renderSelectOptions(selectEl, presetsList, selectedId) {
        selectEl.textContent = '';
        for (const p of presetsList) {
          const opt = document.createElement('option');
          opt.value = p.id;
          opt.textContent = p.name;
          if (p.id === selectedId) opt.selected = true;
          selectEl.appendChild(opt);
        }
      }

      function renderPreview() {
        if (!draft) return;
        const mock = $('mockVscode');
        mock.classList.toggle('light', previewLight);
        mock.classList.toggle('mode-overlay', draft.mode === 'overlay');
        $('btnPreviewTheme').textContent = previewLight ? '预览底色：亮色' : '预览底色：暗色';

        const bg = $('previewBg');
        const op = draft.mode === 'overlay' ? draft.overlayOpacity : draft.opacity;
        if (draft.previewUri) {
          bg.style.backgroundImage = 'url("' + draft.previewUri + '")';
          bg.style.opacity = String(op);
          bg.style.filter = 'blur(' + draft.blur + 'px)';
          bg.style.backgroundSize = draft.position === 'center' ? 'auto' : draft.position;
          bg.style.backgroundPosition = 'center';
        } else {
          bg.style.backgroundImage = 'none';
          bg.style.opacity = '0';
        }
        $('previewImageLabel').textContent = draft.imageLabel || '未选择壁纸';

        // 动效层
        const fx = $('previewFx');
        fx.className = 'preview-fx';
        fx.textContent = '';
        if (draft.effect && draft.effect !== 'none') {
          fx.classList.add('preview-fx--' + draft.effect);
          const list = PARTICLE_SPECS[draft.effect] || [];
          for (const styleText of list) {
            const i = document.createElement('i');
            i.setAttribute('style', styleText);
            fx.appendChild(i);
          }
        }

        // 控件回显
        for (const btn of $('segMode').querySelectorAll('button')) {
          btn.classList.toggle('active', btn.dataset.mode === draft.mode);
        }
        $('modeHint').textContent = draft.mode === 'overlay'
          ? '保底：覆盖全窗水印（建议 0.05~0.15）'
          : '推荐：图在代码下方（建议 0.10~0.25）';

        const rangeOp = $('rangeOpacity');
        if (draft.mode === 'overlay') {
          $('opacityTitle').textContent = '覆盖层透明度 (overlay)';
          rangeOp.min = '0.01';
          rangeOp.max = '0.5';
          rangeOp.value = String(draft.overlayOpacity);
          $('opacityValue').textContent = Number(draft.overlayOpacity).toFixed(2);
        } else {
          $('opacityTitle').textContent = '背景透明度 (behind)';
          rangeOp.min = '0.02';
          rangeOp.max = '1';
          rangeOp.value = String(draft.opacity);
          $('opacityValue').textContent = Number(draft.opacity).toFixed(2);
        }

        $('rangeBlur').value = String(draft.blur);
        $('blurValue').textContent = draft.blur + ' px';

        for (const btn of $('segPosition').querySelectorAll('button')) {
          btn.classList.toggle('active', btn.dataset.pos === draft.position);
        }
        for (const btn of $('segEffect').querySelectorAll('button')) {
          btn.classList.toggle('active', btn.dataset.effect === draft.effect);
        }
      }

      function renderTopbar() {
        if (!appState) return;
        const dot = $('statusDot');
        dot.className = 'dot ' + (appState.enabled ? 'on' : '');
        $('statusText').textContent = appState.enabled
          ? (appState.patched ? '已启用' : '已启用（待补丁）')
          : '已关闭';
        $('modePill').textContent = appState.config.mode;
        $('btnToggleEnabled').textContent = appState.enabled ? '关闭背景' : '开启背景';
        $('pendingPill').classList.toggle('hidden', !appState.needsReload);
        $('btnReloadTop').classList.toggle('hidden', !appState.needsReload);
      }

      function renderPresets() {
        const grid = $('presetGrid');
        grid.textContent = '';
        for (const p of appState.presets) {
          const isCurrent = appState.currentPresetId === p.id;
          const isPreview = draft && draft.imageEntry === p.token;
          const card = document.createElement('div');
          card.className = 'card' + (isCurrent ? ' is-current' : '') + (isPreview ? ' is-previewing' : '');

          const thumbWrap = document.createElement('div');
          thumbWrap.className = 'thumb-wrap';
          const img = document.createElement('img');
          img.src = p.thumbUri;
          img.alt = p.name;
          img.loading = 'lazy';
          thumbWrap.appendChild(img);
          if (isCurrent) {
            const b = document.createElement('span');
            b.className = 'thumb-badge active';
            b.textContent = '当前使用';
            thumbWrap.appendChild(b);
          }
          thumbWrap.addEventListener('click', () => {
            draft.imageEntry = p.token;
            draft.previewUri = p.thumbUri;
            draft.imageLabel = p.name;
            draft.opacity = p.opacity;
            draft.blur = p.blur;
            draft.position = p.position;
            draft.mode = p.mode;
            draft.effect = p.effect;
            renderPreview();
            renderPresets();
            showToast('已载入「' + p.name + '」到实时预览');
          });

          const body = document.createElement('div');
          body.className = 'card-body';

          const title = document.createElement('div');
          title.className = 'card-title';
          title.textContent = p.name;

          const desc = document.createElement('div');
          desc.className = 'card-desc';
          desc.textContent = p.desc;

          const tags = document.createElement('div');
          tags.className = 'tag-row';
          for (const t of ['透明 ' + p.opacity, p.blur ? '模糊 ' + p.blur + 'px' : '清晰', p.effectName]) {
            const span = document.createElement('span');
            span.className = 'tag';
            span.textContent = t;
            tags.appendChild(span);
          }

          const actions = document.createElement('div');
          actions.className = 'card-actions';

          const btnPrev = document.createElement('button');
          btnPrev.type = 'button';
          btnPrev.textContent = '预览';
          btnPrev.addEventListener('click', () => thumbWrap.click());

          const btnApply = document.createElement('button');
          btnApply.type = 'button';
          btnApply.className = 'primary';
          btnApply.textContent = '一键应用';
          btnApply.addEventListener('click', () => {
            vscode.postMessage({ type: 'applyPreset', id: p.id, reload: false });
          });

          actions.appendChild(btnPrev);
          actions.appendChild(btnApply);
          body.appendChild(title);
          body.appendChild(desc);
          body.appendChild(tags);
          body.appendChild(actions);

          card.appendChild(thumbWrap);
          card.appendChild(body);
          grid.appendChild(card);
        }
      }

      function renderGallery() {
        const items = appState.gallery || [];
        const hasFolder = !!appState.config.imageFolder;
        $('btnClearFolder').classList.toggle('hidden', !hasFolder);
        $('gallerySummary').textContent = hasFolder
          ? '已绑定图库：' + appState.config.imageFolder + '（共 ' + items.length + ' 张）'
          : '已选本地图片 ' + items.length + ' 张';

        const grid = $('galleryGrid');
        grid.textContent = '';
        $('galleryEmpty').classList.toggle('hidden', items.length > 0);
        $('btnLoadMore').classList.toggle('hidden', items.length <= galleryLimit);

        const slice = items.slice(0, galleryLimit);
        for (const item of slice) {
          const card = document.createElement('div');
          card.className = 'card' + (item.isCurrent ? ' is-current' : '');

          const thumbWrap = document.createElement('div');
          thumbWrap.className = 'thumb-wrap';
          const img = document.createElement('img');
          img.src = item.thumbUri;
          img.alt = item.name;
          img.loading = 'lazy';
          thumbWrap.appendChild(img);
          if (item.isCurrent) {
            const b = document.createElement('span');
            b.className = 'thumb-badge active';
            b.textContent = '当前使用';
            thumbWrap.appendChild(b);
          }
          thumbWrap.addEventListener('click', () => {
            draft.imageEntry = item.entry;
            draft.previewUri = item.thumbUri;
            draft.imageLabel = item.name;
            renderPreview();
            showToast('已载入「' + item.name + '」到预览舞台');
          });

          const body = document.createElement('div');
          body.className = 'card-body';
          const title = document.createElement('div');
          title.className = 'card-title';
          title.textContent = item.name;
          title.title = item.entry;

          const actions = document.createElement('div');
          actions.className = 'card-actions';

          const btnUse = document.createElement('button');
          btnUse.type = 'button';
          btnUse.className = 'primary';
          btnUse.textContent = '设为壁纸';
          btnUse.addEventListener('click', () => {
            vscode.postMessage({ type: 'useImage', entry: item.entry });
          });

          actions.appendChild(btnUse);
          if (item.removable) {
            const btnDel = document.createElement('button');
            btnDel.type = 'button';
            btnDel.textContent = '移除';
            btnDel.addEventListener('click', () => {
              vscode.postMessage({ type: 'removeImage', entry: item.entry });
            });
            actions.appendChild(btnDel);
          }

          body.appendChild(title);
          body.appendChild(actions);
          card.appendChild(thumbWrap);
          card.appendChild(body);
          grid.appendChild(card);
        }
      }

      function renderSmart() {
        const c = appState.config;
        $('chkTimePreset').checked = !!c.autoPresetByTime;
        $('chkThemePreset').checked = !!c.autoPresetByTheme;
        $('chkRotateStartup').checked = !!c.rotateOnStartup;

        const tp = c.timePresets || {};
        renderSelectOptions($('selMorning'), appState.presets, tp.morning || 'forest');
        renderSelectOptions($('selDay'), appState.presets, tp.day || 'sakura');
        renderSelectOptions($('selEvening'), appState.presets, tp.evening || 'room');
        renderSelectOptions($('selNight'), appState.presets, tp.night || 'starry');
        renderSelectOptions($('selLightPreset'), appState.presets, c.lightPreset || 'sakura');
        renderSelectOptions($('selDarkPreset'), appState.presets, c.darkPreset || 'starry');
      }

      function resetDraftFromState() {
        if (!appState) return;
        const c = appState.config;
        draft = {
          imageEntry: c.images[0] || '',
          previewUri: appState.currentPreviewUri || '',
          imageLabel: appState.currentImageLabel || '未选择壁纸',
          opacity: c.opacity,
          overlayOpacity: c.overlayOpacity,
          blur: c.blur,
          position: c.position,
          mode: c.mode,
          effect: c.effect,
        };
      }

      function bindEvents() {
        $('btnOpenPet').addEventListener('click', () => vscode.postMessage({ type: 'showPet' }));
        $('btnToggleEnabled').addEventListener('click', () => vscode.postMessage({ type: 'toggleEnabled' }));
        $('btnRestore').addEventListener('click', () => vscode.postMessage({ type: 'restore' }));
        $('btnReloadTop').addEventListener('click', () => vscode.postMessage({ type: 'reloadWindow' }));
        $('btnPreviewTheme').addEventListener('click', () => {
          previewLight = !previewLight;
          renderPreview();
        });

        for (const btn of $('segMode').querySelectorAll('button')) {
          btn.addEventListener('click', () => {
            if (!draft) return;
            draft.mode = btn.dataset.mode;
            renderPreview();
          });
        }
        for (const btn of $('segPosition').querySelectorAll('button')) {
          btn.addEventListener('click', () => {
            if (!draft) return;
            draft.position = btn.dataset.pos;
            renderPreview();
          });
        }
        $('rangeOpacity').addEventListener('input', (e) => {
          if (!draft) return;
          const v = Number(e.target.value);
          if (draft.mode === 'overlay') draft.overlayOpacity = v;
          else draft.opacity = v;
          renderPreview();
        });
        $('rangeBlur').addEventListener('input', (e) => {
          if (!draft) return;
          draft.blur = Number(e.target.value);
          renderPreview();
        });

        $('btnApplyReload').addEventListener('click', () => {
          if (!draft) return;
          vscode.postMessage({ type: 'applyDraft', draft, reload: true });
        });
        $('btnApplySave').addEventListener('click', () => {
          if (!draft) return;
          vscode.postMessage({ type: 'applyDraft', draft, reload: false });
        });
        $('btnResetDraft').addEventListener('click', () => {
          resetDraftFromState();
          renderPreview();
          showToast('已重置为当前配置');
        });

        for (const btn of $('tabBar').querySelectorAll('button')) {
          btn.addEventListener('click', () => {
            for (const b of $('tabBar').querySelectorAll('button')) b.classList.remove('active');
            btn.classList.add('active');
            const tab = btn.dataset.tab;
            for (const p of document.querySelectorAll('.tab-pane')) p.classList.remove('active');
            $('pane-' + tab).classList.add('active');
          });
        }

        $('btnRandomPreset').addEventListener('click', () => vscode.postMessage({ type: 'randomPreset' }));
        $('btnAddImages').addEventListener('click', () => vscode.postMessage({ type: 'selectImages' }));
        $('btnSelectFolder').addEventListener('click', () => vscode.postMessage({ type: 'selectFolder' }));
        $('btnClearFolder').addEventListener('click', () => vscode.postMessage({ type: 'clearFolder' }));
        $('btnRandomImage').addEventListener('click', () => vscode.postMessage({ type: 'randomImage' }));
        $('btnLoadMore').addEventListener('click', () => {
          galleryLimit += ${MAX_GALLERY_BATCH};
          renderGallery();
        });

        $('btnSaveSmart').addEventListener('click', () => {
          vscode.postMessage({
            type: 'saveSmartSettings',
            payload: {
              autoPresetByTime: $('chkTimePreset').checked,
              timePresets: {
                morning: $('selMorning').value,
                day: $('selDay').value,
                evening: $('selEvening').value,
                night: $('selNight').value,
              },
              autoPresetByTheme: $('chkThemePreset').checked,
              lightPreset: $('selLightPreset').value,
              darkPreset: $('selDarkPreset').value,
              rotateOnStartup: $('chkRotateStartup').checked,
            },
          });
        });
      }

      window.addEventListener('message', (event) => {
        const msg = event.data;
        if (!msg || msg.type !== 'state') return;
        appState = msg.payload;
        resetDraftFromState();
        renderTopbar();
        renderPreview();
        renderPresets();
        renderGallery();
        renderSmart();
        if (msg.toast) showToast(msg.toast);
      });

      renderEffectButtons();
      bindEvents();
      vscode.postMessage({ type: 'ready' });
    })();
  </script>
</body>
</html>`;
}

function buildCenterHtml(webview, nonce) {
  return renderShellHtml(webview.cspSource, nonce || makeNonce());
}

/** 收集 Webview 需要读取本地图片的根目录并去重。 */
function collectLocalRoots(extensionPath, cfg) {
  const dirs = [
    path.join(extensionPath, 'presets', 'images'),
    cfg.imageFolder && fs.existsSync(cfg.imageFolder) ? cfg.imageFolder : null,
  ];
  for (const entry of cfg.images || []) {
    const resolved = presets.resolveImageEntry(entry, extensionPath);
    if (resolved && fs.existsSync(resolved)) {
      dirs.push(path.dirname(resolved));
    }
  }
  const seen = new Set();
  const roots = [];
  for (const d of dirs) {
    if (!d) continue;
    const key = path.resolve(d).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    roots.push(vscode.Uri.file(path.resolve(d)));
  }
  return roots;
}

/** 组装下发给壁纸中心前端的完整状态。 */
function buildPayload(webview, deps) {
  const { config, extensionPath } = deps;
  const cfg = config.getConfig();
  const currentDisk = config.resolveCurrentImage(cfg, extensionPath);
  const currentToken = presets.parsePresetToken(cfg.images[0]);

  let currentPresetId = currentToken ? currentToken.id : null;
  if (!currentPresetId && currentDisk) {
    const matched = presets.PRESETS.find((p) =>
      presets.isSamePresetEntry(currentDisk, p.id, extensionPath)
    );
    if (matched) currentPresetId = matched.id;
  }

  const presetCards = presets.PRESETS.map((p) => {
    const disk = presets.presetImagePath(p.file, extensionPath);
    return {
      ...p,
      token: presets.toPresetToken(p.id),
      effectName: effects.effectDisplayName(p.effect),
      thumbUri: fs.existsSync(disk) ? webview.asWebviewUri(vscode.Uri.file(disk)).toString() : '',
    };
  });

  // 我的图库：优先展示图库文件夹扫描列表或已选的本地图片（排除内置 preset: token）
  const rawGallery = cfg.imageFolder
    ? config.listImagesInFolder(cfg.imageFolder, deps.log)
    : (cfg.images || []).filter((entry) => !presets.parsePresetToken(entry));

  const gallery = [];
  for (const entry of rawGallery) {
    const resolved = presets.resolveImageEntry(entry, extensionPath);
    if (!resolved || !fs.existsSync(resolved)) continue;
    const isCurrent = !!currentDisk && path.resolve(resolved) === path.resolve(currentDisk);
    gallery.push({
      entry,
      name: path.basename(resolved),
      thumbUri: webview.asWebviewUri(vscode.Uri.file(resolved)).toString(),
      isCurrent,
      removable: !cfg.imageFolder,
    });
  }

  const appRoot = vscode.env.appRoot;
  setBootSignature(appRoot);
  const diskState = patcher.readState(appRoot);
  const needsReload = bootSignature !== null && stateSignature(appRoot) !== bootSignature;

  let currentImageLabel = '未选择壁纸';
  if (currentToken) currentImageLabel = currentToken.name;
  else if (currentDisk) currentImageLabel = path.basename(currentDisk);

  return {
    enabled: !!cfg.enabled,
    patched: !!diskState.patched,
    needsReload,
    config: cfg,
    presets: presetCards,
    currentPresetId,
    currentPreviewUri:
      currentDisk && fs.existsSync(currentDisk)
        ? webview.asWebviewUri(vscode.Uri.file(currentDisk)).toString()
        : '',
    currentImageLabel,
    gallery,
  };
}

function postState(toast) {
  if (!activePanel || !activeDeps) return;
  const cfg = activeDeps.config.getConfig();
  activePanel.webview.options = {
    enableScripts: true,
    localResourceRoots: collectLocalRoots(activeDeps.extensionPath, cfg),
  };
  const payload = buildPayload(activePanel.webview, activeDeps);
  activePanel.webview.postMessage({ type: 'state', payload, toast: toast || '' });
}

function refreshCenterPanel(toast) {
  if (activePanel) postState(toast);
}

async function handleWebviewMessage(msg, deps) {
  const { config, extensionPath, actions } = deps;
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case 'ready':
      postState();
      return;

    case 'showPet':
      vscode.commands.executeCommand('bgSkin.pet.focus');
      return;

    case 'reloadWindow':
      vscode.commands.executeCommand('workbench.action.reloadWindow');
      return;

    case 'toggleEnabled': {
      const cfg = config.getConfig();
      const next = !cfg.enabled;
      await config.updateSetting('enabled', next);
      const res = actions.applyFlow(next ? '背景已开启' : '背景已关闭', { silent: true });
      postState(res && res.ok ? (next ? '背景已开启，重载窗口生效' : '背景已关闭，重载窗口生效') : '');
      return;
    }

    case 'restore':
      await actions.cmdRestore();
      postState();
      return;

    case 'applyDraft': {
      const d = msg.draft || {};
      const cfg = config.getConfig();
      const updates = {
        enabled: true,
        mode: d.mode === 'overlay' ? 'overlay' : 'behind',
        position: ['cover', 'contain', 'center'].includes(d.position) ? d.position : 'cover',
        blur: Math.min(50, Math.max(0, Number(d.blur) || 0)),
        effect: effects.normalizeEffect(d.effect),
      };
      if (updates.mode === 'overlay') {
        updates.overlayOpacity = Math.min(0.5, Math.max(0.01, Number(d.overlayOpacity) || 0.08));
      } else {
        updates.opacity = Math.min(1, Math.max(0.02, Number(d.opacity) || 0.18));
      }
      if (d.imageEntry) {
        const rest = (cfg.images || []).filter((x) => x !== d.imageEntry);
        updates.images = [d.imageEntry, ...rest];
      }
      await config.updateSettings(updates);
      const res = actions.applyFlow('壁纸参数已保存', { silent: true });
      if (msg.reload && res && res.ok) {
        vscode.commands.executeCommand('workbench.action.reloadWindow');
        return;
      }
      postState(res && res.ok ? '已写入补丁，点击顶部「重载窗口生效」即可预览' : '');
      return;
    }

    case 'applyPreset': {
      const p = presets.findPreset(msg.id);
      if (!p) return;
      const ok = await actions.writePresetSettings(p);
      if (!ok) return;
      const res = actions.applyFlow(`已应用预设「${p.name}」`, { silent: true });
      if (msg.reload && res && res.ok) {
        vscode.commands.executeCommand('workbench.action.reloadWindow');
        return;
      }
      postState(res && res.ok ? `已切换到「${p.name}」，重载窗口后生效` : '');
      return;
    }

    case 'randomPreset':
      await actions.cmdRandomPreset({ silent: true });
      postState('已随机切换预设');
      return;

    case 'selectImages':
      await actions.cmdSelectImages({ silent: true });
      postState();
      return;

    case 'selectFolder':
      await actions.cmdSelectFolder({ silent: true });
      postState();
      return;

    case 'clearFolder':
      await config.updateSetting('imageFolder', '');
      postState('已解绑图库文件夹');
      return;

    case 'randomImage':
      await actions.cmdRotateFromFolder({ silent: true });
      postState();
      return;

    case 'useImage': {
      const entry = msg.entry;
      if (!entry) return;
      const resolved = presets.resolveImageEntry(entry, extensionPath);
      if (!resolved || !fs.existsSync(resolved)) {
        postState('图片文件不存在，请刷新图库');
        return;
      }
      const cfg = config.getConfig();
      const next = [entry, ...(cfg.images || []).filter((x) => x !== entry)];
      await config.updateSettings({ enabled: true, images: next });
      const res = actions.applyFlow('壁纸已切换', { silent: true });
      postState(res && res.ok ? '已设为当前壁纸，重载窗口生效' : '');
      return;
    }

    case 'removeImage': {
      const entry = msg.entry;
      const cfg = config.getConfig();
      const wasFirst = cfg.images[0] === entry;
      const next = (cfg.images || []).filter((x) => x !== entry);
      await config.updateSetting('images', next);
      if (wasFirst) {
        actions.applyFlow('已移除当前壁纸', { silent: true });
      }
      postState('已从列表移除');
      return;
    }

    case 'saveSmartSettings': {
      const p = msg.payload || {};
      await config.updateSettings({
        autoPresetByTime: !!p.autoPresetByTime,
        timePresets: p.timePresets || {
          morning: 'forest',
          day: 'sakura',
          evening: 'room',
          night: 'starry',
        },
        autoPresetByTheme: !!p.autoPresetByTheme,
        lightPreset: p.lightPreset || 'sakura',
        darkPreset: p.darkPreset || 'starry',
        rotateOnStartup: !!p.rotateOnStartup,
      });
      if (p.autoPresetByTime) {
        await actions.syncPresetByTime(false, true);
      } else if (p.autoPresetByTheme) {
        await actions.syncPresetByTheme(false, true);
      }
      postState('智能换肤设置已保存');
    }
  }
}

function openCenterPanel(deps) {
  if (!vscode) throw new Error('vscode API is not available');
  activeDeps = deps;
  setBootSignature(vscode.env.appRoot);

  if (activePanel) {
    activePanel.reveal(vscode.ViewColumn.One);
    postState();
    return activePanel;
  }

  const cfg = deps.config.getConfig();
  const panel = vscode.window.createWebviewPanel(
    'bgSkin.center',
    'bg-skin 壁纸中心',
    vscode.ViewColumn.One,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: collectLocalRoots(deps.extensionPath, cfg),
    }
  );
  activePanel = panel;
  panel.webview.html = buildCenterHtml(panel.webview, makeNonce());

  panel.webview.onDidReceiveMessage(
    (msg) => {
      messageQueue = messageQueue
        .then(() => handleWebviewMessage(msg, activeDeps))
        .catch((err) => {
          deps.log('壁纸中心消息处理失败:', err && err.stack);
        });
    },
    null,
    deps.subscriptions
  );

  panel.onDidDispose(
    () => {
      activePanel = null;
    },
    null,
    deps.subscriptions
  );

  return panel;
}

module.exports = {
  openCenterPanel,
  refreshCenterPanel,
  setBootSignature,
  renderShellHtml,
  buildCenterHtml,
};
