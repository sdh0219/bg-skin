'use strict';

const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const patcher = require('./src/patcher');
const persist = require('./src/persist');
const effects = require('./src/effects');
const presets = require('./src/presets');
const config = require('./src/config');
const centerPanel = require('./src/centerPanel');
const pet = require('./src/pet');
const petView = require('./src/petView');

// 壁纸相关设置键：只改桌宠设置时不应触发打补丁
const WALLPAPER_KEYS = [
  'enabled', 'images', 'imageFolder', 'rotateOnStartup', 'opacity', 'overlayOpacity',
  'autoPresetByTheme', 'lightPreset', 'darkPreset', 'autoPresetByTime', 'timePresets',
  'blur', 'position', 'mode', 'effect',
].map((k) => `bgSkin.${k}`);

let outputChannel = null;
let extensionId = null;
let extensionPath = null;
let extensionSubscriptions = null;
let petController = null;

function log(...args) {
  if (!outputChannel) return;
  const text = args
    .map((a) => (typeof a === 'string' ? a : JSON.stringify(a)))
    .join(' ');
  outputChannel.appendLine(`[${new Date().toLocaleTimeString()}] ${text}`);
}

/** 当前 VS Code 是否亮色主题。 */
function isLightTheme() {
  try {
    const k = vscode.window.activeColorTheme.kind;
    return (
      k === vscode.ColorThemeKind.Light ||
      k === vscode.ColorThemeKind.HighContrastLight
    );
  } catch (_) {
    return false;
  }
}

/** 把预设写入设置（使用 preset:<id> 虚拟路径，避免扩展升级路径失效）。opts.enable=true 时同步启用背景。 */
async function writePresetSettings(p, opts) {
  const baseDir = extensionPath || __dirname;
  const img = presets.presetImagePath(p.file, baseDir);
  if (!fs.existsSync(img)) {
    log(`预设图片缺失: ${img}`);
    return false;
  }
  const updates = {
    images: [presets.toPresetToken(p.id)],
    opacity: p.opacity,
    blur: p.blur,
    position: p.position,
    mode: p.mode,
    effect: effects.normalizeEffect(p.effect || 'none'),
  };
  if (opts && opts.enable) updates.enabled = true;
  await config.updateSettings(updates);
  return true;
}

/**
 * 按当前亮/暗主题自动套预设。
 * quiet=true 时仅在「当前图与目标不一致」时写入并 apply。
 * silent=true（默认）时不弹重载对话框，仅状态栏提示——自动路径不该打扰用户。
 */
async function syncPresetByTheme(quiet, silent = true) {
  const cfg = config.getConfig();
  if (!cfg.enabled || !cfg.autoPresetByTheme) return false;
  const presetId = isLightTheme() ? cfg.lightPreset : cfg.darkPreset;
  const p = presets.findPreset(presetId);
  if (!p) return false;
  const baseDir = extensionPath || __dirname;
  if (quiet && presets.isSamePresetEntry(cfg.images[0], p.id, baseDir)) {
    log(`主题预设已是 ${p.id}，跳过`);
    return false;
  }
  const ok = await writePresetSettings(p);
  if (!ok) return false;
  log(`主题联动 → ${p.name}（${isLightTheme() ? '亮色' : '暗色'}主题）`);
  applyFlow(`已按主题套用「${p.name}」`, { silent });
  return true;
}

/**
 * 按当前时段套预设。quiet=true 时仅在图不一致时写入。
 * 若同时开了主题联动，时段优先（用户显式选了按点换肤）。
 * silent=true（默认）时不弹重载对话框——定时器/启动路径不该打扰用户。
 */
async function syncPresetByTime(quiet, silent = true) {
  const cfg = config.getConfig();
  if (!cfg.enabled || !cfg.autoPresetByTime) return false;
  const bucket = presets.hourBucket(new Date().getHours());
  const presetId = String((cfg.timePresets && cfg.timePresets[bucket]) || 'starry');
  const p = presets.findPreset(presetId);
  if (!p) return false;
  const baseDir = extensionPath || __dirname;
  if (quiet && presets.isSamePresetEntry(cfg.images[0], p.id, baseDir)) {
    log(`时段预设已是 ${p.id}，跳过`);
    return false;
  }
  const ok = await writePresetSettings(p);
  if (!ok) return false;
  log(`时段联动 → ${p.name}（${presets.BUCKET_LABEL[bucket]}）`);
  applyFlow(`已按时段套用「${p.name}」`, { silent });
  return true;
}

/** 同步前检查第一张背景图是否仍存在；不存在则警告并返回 false。 */
function ensureImageUsable(cfg) {
  if (!cfg.images.length) return true;
  const img = config.resolveCurrentImage(cfg, extensionPath || __dirname);
  if (!img || !fs.existsSync(img)) {
    log(`背景图不存在: ${img || cfg.images[0]}`);
    showOutputButton(
      `背景图不存在或已被移动：${img || cfg.images[0]}。请重新执行「选择背景图」。`,
      'warning'
    );
    return false;
  }
  return true;
}

/**
 * 按当前配置同步核心文件：启用且有图 → 打补丁；否则若仍有残留补丁 → 还原。
 */
function syncPatch() {
  const cfg = config.getConfig();
  const appRoot = vscode.env.appRoot;
  const opacity = config.effectiveOpacity(cfg);
  const imagePath = config.resolveCurrentImage(cfg, extensionPath || __dirname);
  if (cfg.enabled && imagePath) {
    return patcher.applyPatch(
      appRoot,
      {
        imagePath,
        opacity,
        position: cfg.position,
        blur: cfg.blur,
        mode: cfg.mode,
        effect: cfg.effect,
      },
      log
    );
  }
  const state = patcher.readState(appRoot);
  if (state.patched) return patcher.restore(appRoot, log);
  return { ok: true, changed: [], restoredFrom: [], strippedIn: [] };
}

function offerReload(prefix) {
  vscode.window
    .showInformationMessage(`${prefix}需要重新加载窗口后生效。`, '重新加载窗口', '稍后')
    .then((pick) => {
      if (pick === '重新加载窗口') {
        vscode.commands.executeCommand('workbench.action.reloadWindow');
      }
    });
}

function showOutputButton(message, level) {
  const fn = level === 'error' ? vscode.window.showErrorMessage : vscode.window.showWarningMessage;
  fn(`bg-skin：${message}`, '查看输出').then((pick) => {
    if (pick === '查看输出' && outputChannel) outputChannel.show();
  });
}

/**
 * 应用并提示重载。what：动作描述，如 "背景图已更新"。
 * opts.silent=true 时不弹重载对话框，改为 5 秒状态栏提示（自动换肤/壁纸中心用）。
 */
function applyFlow(what, opts) {
  const silent = !!(opts && opts.silent);
  let result;
  const cfg = config.getConfig();
  if (cfg.enabled && cfg.images.length > 0 && !ensureImageUsable(cfg)) {
    return { ok: false, changed: [] };
  }
  try {
    result = syncPatch();
  } catch (err) {
    log(`apply 失败: ${err && err.stack}`);
    showOutputButton(`打补丁失败：${config.describeFsError(err)}`, 'error');
    return { ok: false, changed: [] };
  }
  if (!result.ok) {
    showOutputButton(
      result.reason === 'no-target'
        ? '未找到可注入的 workbench 文件，可能是不支持的 VS Code 版本或安装布局'
        : '打补丁失败',
      'error'
    );
    return { ok: false, changed: [] };
  }
  // 记住本次成功操作过的 appRoot，供卸载钩子还原自定义安装路径
  persist.saveLastAppRoot(vscode.env.appRoot);
  if (result.warnings && result.warnings.length) {
    showOutputButton(result.warnings[0], 'warning');
  }
  if (result.changed && result.changed.length > 0) {
    if (silent) {
      log(`${what}（静默应用，重载窗口后可见）`);
      vscode.window.setStatusBarMessage(`$(paintcan) ${what} · 重载后生效`, 5000);
    } else {
      offerReload(`${what}，`);
    }
  } else {
    log(`${what}: 文件无变化，无需重载`);
  }
  centerPanel.refreshCenterPanel();
  return { ok: true, changed: result.changed || [] };
}

// ---------------------------------------------------------------- 命令实现

async function cmdOpenCenter() {
  centerPanel.openCenterPanel({
    extensionPath: extensionPath || __dirname,
    subscriptions: extensionSubscriptions,
    config,
    log,
    getPetEnabled: () => petView.getPetConfig().enabled,
    actions: {
      applyFlow,
      writePresetSettings,
      syncPresetByTime,
      syncPresetByTheme,
      cmdRandomPreset,
      cmdSelectImages,
      cmdSelectFolder,
      cmdRotateFromFolder,
      cmdRestore,
      togglePet: () => (petController ? petController.toggleEnabled() : false),
    },
  });
}

async function cmdPetToggle() {
  if (!petController) return;
  const enabled = await petController.toggleEnabled();
  vscode.window.setStatusBarMessage(
    enabled ? '$(heart) 已开启小蓝鲸桌宠（见左侧资源管理器）' : '$(circle-slash) 已关闭桌宠',
    4000
  );
  centerPanel.refreshCenterPanel();
}

async function cmdPetChoose() {
  const current = petView.getPetConfig().type;
  const items = Object.values(pet.PET_TYPES).map((t) => ({
    label: t.name,
    description: t.id === current ? '（当前）' : '',
    value: t.id,
  }));
  const pick = await vscode.window.showQuickPick(items, { title: 'bg-skin：选择桌宠形象' });
  if (!pick) return;
  await vscode.workspace
    .getConfiguration('bgSkin.pet')
    .update('type', pick.value, vscode.ConfigurationTarget.Global);
}

async function cmdApplyPreset() {
  const items = presets.PRESETS.map((p) => ({
    label: `$(sparkle) ${p.name}`,
    description: `${p.opacity} · ${p.blur ? `blur ${p.blur}` : '清晰'} · ${effects.effectDisplayName(p.effect)}`,
    detail: p.desc,
    preset: p,
  }));
  const pick = await vscode.window.showQuickPick(items, {
    title: 'bg-skin：选择精选预设壁纸（1920×1080 无水印 + 动效 + 推荐参数）',
    placeHolder: '选中后自动改图/动效并写入设置，重载窗口生效',
    matchOnDescription: true,
    matchOnDetail: true,
  });
  if (!pick) return;
  const p = pick.preset;
  const ok = await writePresetSettings(p, { enable: true });
  if (!ok) {
    showOutputButton(`预设图片缺失：${p.file}`, 'error');
    return;
  }
  log(`应用预设 ${p.id}: ${presets.toPresetToken(p.id)} + 动效 ${p.effect || 'none'}`);
  applyFlow(`已应用预设「${p.name}」`);
}

/** 从内置预设里随机换一套。 */
async function cmdRandomPreset(opts) {
  const cfg = config.getConfig();
  const baseDir = extensionPath || __dirname;
  const pool = presets.PRESETS.filter((p) => !presets.isSamePresetEntry(cfg.images[0], p.id, baseDir));
  const list = pool.length ? pool : presets.PRESETS;
  const p = list[Math.floor(Math.random() * list.length)];
  const ok = await writePresetSettings(p, { enable: true });
  if (!ok) {
    showOutputButton(`预设图片缺失：${p.file}`, 'error');
    return;
  }
  log(`随机预设: ${p.id}`);
  applyFlow(`随机换上「${p.name}」`, opts);
}

/** 开关「按亮/暗主题自动换预设」。 */
async function cmdToggleThemePreset() {
  const cfg = config.getConfig();
  const next = !cfg.autoPresetByTheme;
  await config.updateSetting('autoPresetByTheme', next);
  log(next ? '已开启主题联动' : '已关闭主题联动');
  if (next) {
    await syncPresetByTheme(false, false);
    vscode.window.showInformationMessage(
      `bg-skin：已开启主题联动（亮→${cfg.lightPreset}，暗→${cfg.darkPreset}）。切主题后自动换肤。`
    );
  } else {
    vscode.window.showInformationMessage('bg-skin：已关闭主题联动。');
  }
  centerPanel.refreshCenterPanel();
}

/** 开关「按时段自动换预设」。 */
async function cmdToggleTimePreset() {
  const cfg = config.getConfig();
  const next = !cfg.autoPresetByTime;
  await config.updateSetting('autoPresetByTime', next);
  log(next ? '已开启时段联动' : '已关闭时段联动');
  if (next) {
    await syncPresetByTime(false, false);
    const bucket = presets.hourBucket(new Date().getHours());
    const tp = config.getConfig().timePresets || {};
    vscode.window.showInformationMessage(
      `bg-skin：已开启时段联动。当前「${presets.BUCKET_LABEL[bucket]}」→ ${tp[bucket] || 'starry'}。` +
        `早晨 forest / 白天 sakura / 傍晚 room / 深夜 starry（可在设置 timePresets 修改）。`
    );
  } else {
    vscode.window.showInformationMessage('bg-skin：已关闭时段联动。');
  }
  centerPanel.refreshCenterPanel();
}

async function cmdSelectFolder(opts) {
  const uris = await vscode.window.showOpenDialog({
    canSelectMany: false,
    canSelectFolders: true,
    canSelectFiles: false,
    openLabel: '设为图库',
    title: 'bg-skin：选择背景图文件夹',
  });
  if (!uris || !uris.length) return;
  const folder = uris[0].fsPath;
  const list = config.listImagesInFolder(folder, log);
  if (!list.length) {
    vscode.window.showWarningMessage(`bg-skin：文件夹里没有可用图片：${folder}`);
    return;
  }
  await config.updateSettings({ imageFolder: folder, images: list });
  log(`图库已设置: ${folder}（${list.length} 张）`);
  applyFlow(`图库已加载（${list.length} 张）`, opts);
}

/** 从图库文件夹重新扫描并随机换一张；未设文件夹则在 images 里轮换。 */
async function cmdRotateFromFolder(opts) {
  const cfg = config.getConfig();
  let pool = cfg.images;
  if (cfg.imageFolder) {
    pool = config.listImagesInFolder(cfg.imageFolder, log);
    if (!pool.length) {
      vscode.window.showWarningMessage(`bg-skin：图库文件夹没有可用图片：${cfg.imageFolder}`);
      return;
    }
    await config.updateSetting('images', pool);
    log(`图库已刷新: ${pool.length} 张`);
  }
  if (pool.length < 2 && !cfg.imageFolder) {
    vscode.window.showInformationMessage(
      'bg-skin：先「选择图库文件夹」或「选择背景图（可多选）」。'
    );
    return;
  }
  const current = pool[0];
  const candidates = pool.length > 1 ? pool.filter((p) => p !== current) : pool;
  const picked = candidates[Math.floor(Math.random() * candidates.length)];
  const next = [picked, ...pool.filter((p) => p !== picked)];
  await config.updateSetting('images', next);
  log(`随机切换: ${picked}`);
  applyFlow('已随机切换背景图', opts);
}

async function cmdSelectImages(opts) {
  const uris = await vscode.window.showOpenDialog({
    canSelectMany: true,
    canSelectFolders: false,
    openLabel: '设为背景',
    title: 'bg-skin：选择背景图片（可多选）',
    filters: { 图片: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'] },
  });
  if (!uris || uris.length === 0) return;
  const images = uris.map((u) => u.fsPath);
  await config.updateSetting('images', images);
  log('背景图已设置:', images.join(' | '));
  applyFlow('背景图已更新', opts);
}

async function cmdRandom() {
  await cmdRotateFromFolder();
}

function askNumber(title, current, min, max, numberPresets, apply) {
  const items = numberPresets.map((v) => ({
    label: String(v),
    description: v === current ? '（当前）' : '',
    value: v,
  }));
  items.push({ label: '自定义…', description: '', value: null });
  vscode.window.showQuickPick(items, { title, placeHolder: '选择一个数值' }).then(async (pick) => {
    if (!pick) return;
    let value = pick.value;
    if (value === null) {
      const input = await vscode.window.showInputBox({
        title,
        prompt: `输入 ${min} ~ ${max} 之间的数值`,
        value: String(current),
        validateInput: (s) => {
          const n = Number(s);
          if (!Number.isFinite(n) || n < min || n > max) return `请输入 ${min} ~ ${max} 之间的数值`;
          return null;
        },
      });
      if (input === undefined) return;
      value = Number(input);
    }
    await apply(value);
  });
}

async function cmdOpacity() {
  const cfg = config.getConfig();
  const isOverlay = cfg.mode === 'overlay';
  const settingKey = isOverlay ? 'overlayOpacity' : 'opacity';
  const current = isOverlay ? cfg.overlayOpacity : cfg.opacity;
  const min = isOverlay ? 0.01 : 0.02;
  const max = isOverlay ? 0.5 : 1;
  const options = isOverlay
    ? [0.03, 0.05, 0.08, 0.12, 0.18, 0.25]
    : [0.1, 0.15, 0.18, 0.25, 0.4, 0.6];
  const title = isOverlay
    ? 'bg-skin：调整 overlay 覆盖层透明度（建议 0.05~0.15）'
    : 'bg-skin：调整背景不透明度（越大越明显）';

  askNumber(title, current, min, max, options, async (value) => {
    await config.updateSetting(settingKey, value);
    applyFlow('透明度已更新');
  });
}

async function cmdBlur() {
  const current = config.getConfig().blur;
  askNumber('bg-skin：调整背景模糊半径（px）', current, 0, 50, [0, 2, 4, 8, 16], async (value) => {
    await config.updateSetting('blur', value);
    applyFlow('模糊度已更新');
  });
}

const POSITION_ITEMS = [
  { label: 'cover（填满窗口，可能裁切）', value: 'cover' },
  { label: 'contain（完整显示，可能留边）', value: 'contain' },
  { label: 'center（原始尺寸居中）', value: 'center' },
];

async function cmdPosition() {
  const pick = await vscode.window.showQuickPick(POSITION_ITEMS, {
    title: 'bg-skin：调整背景位置/尺寸模式',
    placeHolder: '当前：' + config.getConfig().position,
  });
  if (!pick) return;
  await config.updateSetting('position', pick.value);
  applyFlow('背景位置已更新');
}

const MODE_ITEMS = [
  { label: 'behind（底层：图在编辑器内容下方透出，效果最佳）', value: 'behind' },
  { label: 'overlay（覆盖层：整窗低透明度水印，兼容性最强）', value: 'overlay' },
];

async function cmdMode() {
  const pick = await vscode.window.showQuickPick(MODE_ITEMS, {
    title: 'bg-skin：背景模式（若升级后底层模式看不到图，请切到 overlay）',
    placeHolder: '当前：' + config.getConfig().mode,
  });
  if (!pick) return;
  await config.updateSetting('mode', pick.value);
  applyFlow('背景模式已更新');
}

const EFFECT_ITEMS = [
  { label: '$(circle-slash) 无动效', value: 'none', description: '纯静态壁纸' },
  { label: '$(sparkle) 樱花飘落', value: 'sakura', description: '花瓣摇摆下落' },
  { label: '$(star) 星空闪烁', value: 'stars', description: '疏星明灭，纯 CSS 零粒子' },
  { label: '$(cloud-rain) 细雨蒙蒙', value: 'rain', description: '细雨丝斜落' },
];

async function cmdEffect() {
  const current = config.getConfig().effect;
  const items = EFFECT_ITEMS.map((e) => ({
    ...e,
    detail: e.value === current ? '（当前）' : '',
  }));
  const pick = await vscode.window.showQuickPick(items, {
    title: 'bg-skin：选择背景动效（纯 CSS，不注入脚本）',
    placeHolder: '当前：' + effects.effectDisplayName(current),
  });
  if (!pick) return;
  await config.updateSetting('effect', pick.value);
  applyFlow(`动效已切换为「${effects.effectDisplayName(pick.value)}」`);
}

async function cmdToggle() {
  const cfg = config.getConfig();
  const next = !cfg.enabled;
  await config.updateSetting('enabled', next);
  applyFlow(next ? '背景已开启' : '背景已关闭');
}

async function cmdRestore() {
  const pick = await vscode.window.showWarningMessage(
    'bg-skin：将还原被修改的 VS Code 核心文件并关闭背景，确认继续？',
    { modal: true },
    '还原'
  );
  if (pick !== '还原') return;
  await config.updateSetting('enabled', false);
  const result = patcher.restore(vscode.env.appRoot, log);
  log('restore:', result);
  centerPanel.refreshCenterPanel();
  if (result.restoredFrom.length || result.strippedIn.length) {
    offerReload('已还原原文件，');
  } else {
    vscode.window.showInformationMessage('bg-skin：未发现需要还原的补丁。');
  }
}

function cmdMenu() {
  const items = [
    { label: '$(window) 打开壁纸中心（实时预览 / 图库 / 预设）', cmd: 'bgSkin.openCenter' },
    { label: '$(heart) 开启 / 关闭桌宠（小蓝鲸）', cmd: 'bgSkin.petToggle' },
    { label: '$(symbol-color) 桌宠：切换形象', cmd: 'bgSkin.petChoose' },
    { label: '$(clock) 桌宠：开始 / 结束番茄钟', cmd: 'bgSkin.petPomodoro' },
    { label: '$(sparkle) 精选预设壁纸（高清无水印 16:9）', cmd: 'bgSkin.applyPreset' },
    { label: '$(dice) 随机换一套预设', cmd: 'bgSkin.randomPreset' },
    { label: '$(color-mode) 按亮/暗主题自动换肤', cmd: 'bgSkin.toggleThemePreset' },
    { label: '$(watch) 按时段自动换肤（早/午/晚/夜）', cmd: 'bgSkin.toggleTimePreset' },
    { label: '$(sparkle) 选择背景动效', cmd: 'bgSkin.effect' },
    { label: '$(folder-opened) 选择图库文件夹（随机轮换）', cmd: 'bgSkin.selectFolder' },
    { label: '$(device-camera) 选择背景图（可多选）', cmd: 'bgSkin.selectImages' },
    { label: '$(sync) 随机切换已选图片', cmd: 'bgSkin.random' },
    { label: '$(dash) 调整透明度', cmd: 'bgSkin.opacity' },
    { label: '$(eye-dimmed) 调整模糊', cmd: 'bgSkin.blur' },
    { label: '$(screen-full) 调整位置/尺寸', cmd: 'bgSkin.position' },
    { label: '$(layers) 切换背景模式（底层/覆盖层）', cmd: 'bgSkin.mode' },
    { label: '$(circle-slash) 开启 / 关闭背景', cmd: 'bgSkin.toggle' },
    { label: '$(discard) 恢复原状（还原核心文件）', cmd: 'bgSkin.restore' },
  ];
  vscode.window.showQuickPick(items, { title: 'bg-skin：背景设置' }).then((pick) => {
    if (pick) vscode.commands.executeCommand(pick.cmd);
  });
}

// ---------------------------------------------------------------- 生命周期

async function activate(context) {
  outputChannel = vscode.window.createOutputChannel('bg-skin');
  context.subscriptions.push(outputChannel);
  extensionId = context.extension.id;
  extensionPath = context.extensionPath;
  extensionSubscriptions = context.subscriptions;
  centerPanel.setBootSignature(vscode.env.appRoot);

  log('=== bg-skin activate ===');
  log(`VS Code ${vscode.version} | appRoot: ${vscode.env.appRoot}`);

  // 检测旧发布者版本（bg-skin-dev.bg-skin）：避免两代插件并存引起命令冲突
  const legacyId = 'bg-skin-dev.bg-skin';
  if (extensionId !== legacyId && vscode.extensions.getExtension(legacyId)) {
    log(`警告：检测到旧版扩展 ${legacyId} 仍在运行，可能与 ${extensionId} 冲突`);
    vscode.window
      .showWarningMessage(
        'bg-skin：检测到旧版扩展（bg-skin-dev.bg-skin）仍在运行，请先卸载旧版并重载窗口以避免命令冲突。',
        '打开扩展面板'
      )
      .then((pick) => {
        if (pick === '打开扩展面板') {
          vscode.commands.executeCommand('workbench.extensions.search', legacyId);
        }
      });
  }

  const registrations = [
    ['bgSkin.openCenter', cmdOpenCenter],
    ['bgSkin.petToggle', cmdPetToggle],
    ['bgSkin.petShow', () => petController && petController.showPet()],
    ['bgSkin.petPomodoro', () => petController && petController.togglePomodoro()],
    ['bgSkin.petChoose', cmdPetChoose],
    ['bgSkin.menu', cmdMenu],
    ['bgSkin.applyPreset', cmdApplyPreset],
    ['bgSkin.randomPreset', cmdRandomPreset],
    ['bgSkin.toggleThemePreset', cmdToggleThemePreset],
    ['bgSkin.toggleTimePreset', cmdToggleTimePreset],
    ['bgSkin.effect', cmdEffect],
    ['bgSkin.selectFolder', cmdSelectFolder],
    ['bgSkin.selectImages', cmdSelectImages],
    ['bgSkin.random', cmdRandom],
    ['bgSkin.opacity', cmdOpacity],
    ['bgSkin.blur', cmdBlur],
    ['bgSkin.position', cmdPosition],
    ['bgSkin.mode', cmdMode],
    ['bgSkin.toggle', cmdToggle],
    ['bgSkin.restore', cmdRestore],
  ];
  for (const [cmd, fn] of registrations) {
    try {
      context.subscriptions.push(vscode.commands.registerCommand(cmd, fn));
    } catch (err) {
      log(`注册命令失败 ${cmd}: ${err && err.message}`);
    }
  }

  try {
    petController = petView.activatePet(context, log, () => centerPanel.refreshCenterPanel());
  } catch (err) {
    log(`桌宠初始化失败: ${err && err.stack}`);
  }

  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  bar.text = '$(paintcan) 壁纸中心';
  bar.tooltip = 'bg-skin：打开壁纸中心';
  bar.command = 'bgSkin.openCenter';
  bar.show();
  context.subscriptions.push(bar);

  // 切换亮/暗主题时，若开启主题联动则静默换预设（图已一致则不动）
  context.subscriptions.push(
    vscode.window.onDidChangeActiveColorTheme(() => {
      syncPresetByTheme(true).catch((err) => {
        log(`主题联动失败: ${err && err.stack}`);
      });
    })
  );

  // 监听用户在 settings.json 或设置页直接修改 bgSkin.*
  let cfgDebounce = null;
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (config.shouldIgnoreConfigChange()) return;
      if (!WALLPAPER_KEYS.some((k) => e.affectsConfiguration(k))) return;
      clearTimeout(cfgDebounce);
      cfgDebounce = setTimeout(() => {
        log('检测到设置变更，同步补丁');
        applyFlow('设置已更新');
      }, 350);
    }),
    { dispose: () => clearTimeout(cfgDebounce) }
  );

  // 时段联动：每 5 分钟检查一次（跨 6/11/17/21 点时自动换）
  const timeTimer = setInterval(() => {
    syncPresetByTime(true).catch((err) => {
      log(`时段联动失败: ${err && err.stack}`);
    });
  }, 5 * 60 * 1000);
  context.subscriptions.push({ dispose: () => clearInterval(timeTimer) });

  // 启动同步：先完成自动换肤/启动轮换，再读取磁盘补丁状态与当前指纹对齐
  try {
    const targets = patcher.resolveTargets(vscode.env.appRoot);
    if (!targets.styleFile) {
      log(`未找到注入目标。appRoot=${vscode.env.appRoot}`);
      showOutputButton('未在你的 VS Code 中找到可注入的 workbench 文件，功能不可用', 'error');
      return;
    }

    const cfg = config.getConfig();
    if (cfg.enabled && cfg.autoPresetByTime) {
      await syncPresetByTime(true);
    } else if (cfg.enabled && cfg.autoPresetByTheme) {
      await syncPresetByTheme(true);
    }

    const cfg0 = config.getConfig();
    if (
      cfg0.enabled &&
      cfg0.imageFolder &&
      cfg0.rotateOnStartup &&
      !cfg0.autoPresetByTime &&
      !cfg0.autoPresetByTheme
    ) {
      const pool = config.listImagesInFolder(cfg0.imageFolder, log);
      if (pool.length > 0) {
        const current = cfg0.images[0];
        const candidates = pool.length > 1 ? pool.filter((p) => p !== current) : pool;
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        await config.updateSetting('images', [pick, ...pool.filter((p) => p !== pick)]);
        log(`启动轮换: ${pick}`);
      } else {
        log(`图库文件夹无图片: ${cfg0.imageFolder}`);
      }
    }

    const state = patcher.readState(vscode.env.appRoot);
    const cfg2 = config.getConfig();
    const resolvedImage = config.resolveCurrentImage(cfg2, extensionPath);
    const want = cfg2.enabled && !!resolvedImage;
    const fp = patcher.fingerprintOf({
      imagePath: resolvedImage,
      opacity: config.effectiveOpacity(cfg2),
      position: cfg2.position,
      blur: cfg2.blur,
      mode: cfg2.mode,
      effect: cfg2.effect,
    });
    log(
      `state: patched=${state.patched} fingerprint=${state.fingerprint} | want=${want} fingerprint=${fp}`
    );

    if (want && (!state.patched || state.fingerprint !== fp)) {
      log('启动同步：注入/更新背景补丁');
      applyFlow('背景已就绪');
    } else if (!want && state.patched) {
      log('启动同步：背景处于关闭状态但文件有残留补丁，执行还原');
      applyFlow('背景已关闭');
    } else {
      log('启动同步：无需变更');
    }
  } catch (err) {
    log(`启动同步失败: ${err && err.stack}`);
    showOutputButton(`启动同步失败：${config.describeFsError(err)}`, 'error');
  }
}

function deactivate() {
  // 卸载/停用时，VS Code 会先把本扩展从注册表移除再调用 deactivate；
  // 正常关窗时扩展仍能查到。借此区分，避免正常关窗误还原导致每次重启都要重载。
  try {
    if (extensionId && vscode.extensions.getExtension(extensionId) === undefined) {
      const result = patcher.restore(vscode.env.appRoot, (m) => console.log(`[bg-skin] ${m}`));
      console.log('[bg-skin] deactivate 清理:', JSON.stringify(result));
    }
  } catch (err) {
    console.error('[bg-skin] deactivate 清理失败:', err);
  }
}

module.exports = { activate, deactivate };
