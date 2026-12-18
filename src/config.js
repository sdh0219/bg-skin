'use strict';
/**
 * 配置读写、路径解析、图库扫描与跨平台 FS 错误提示。
 */

const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const presets = require('./presets');
const effects = require('./effects');

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

// 扩展自身写配置期间顺延静默窗口，防止 onDidChangeConfiguration 重复触发 applyFlow
let ignoreConfigEventsUntil = 0;

function bumpIgnoreWindow(ms) {
  const target = Date.now() + (ms || 600);
  if (target > ignoreConfigEventsUntil) ignoreConfigEventsUntil = target;
}

function shouldIgnoreConfigChange() {
  return Date.now() < ignoreConfigEventsUntil;
}

function getConfig() {
  const c = vscode.workspace.getConfiguration('bgSkin');
  return {
    enabled: c.get('enabled', true),
    images: (c.get('images', []) || []).map(String),
    imageFolder: String(c.get('imageFolder', '') || ''),
    rotateOnStartup: !!c.get('rotateOnStartup', false),
    opacity: c.get('opacity', 0.18),
    overlayOpacity: c.get('overlayOpacity', 0.08),
    autoPresetByTheme: !!c.get('autoPresetByTheme', false),
    lightPreset: String(c.get('lightPreset', 'sakura') || 'sakura'),
    darkPreset: String(c.get('darkPreset', 'starry') || 'starry'),
    autoPresetByTime: !!c.get('autoPresetByTime', false),
    timePresets: c.get('timePresets', {
      morning: 'forest',
      day: 'sakura',
      evening: 'room',
      night: 'starry',
    }),
    blur: c.get('blur', 0),
    position: c.get('position', 'cover'),
    mode: c.get('mode', 'behind'),
    effect: effects.normalizeEffect(c.get('effect', 'none')),
  };
}

async function updateSetting(key, value) {
  bumpIgnoreWindow(600);
  try {
    await vscode.workspace.getConfiguration('bgSkin').update(key, value, vscode.ConfigurationTarget.Global);
  } finally {
    bumpIgnoreWindow(600);
  }
}

async function updateSettings(entries) {
  bumpIgnoreWindow(600);
  const cfg = vscode.workspace.getConfiguration('bgSkin');
  try {
    for (const [key, value] of Object.entries(entries)) {
      await cfg.update(key, value, vscode.ConfigurationTarget.Global);
    }
  } finally {
    bumpIgnoreWindow(600);
  }
}

/** overlay 模式用独立透明度；behind 用 opacity。 */
function effectiveOpacity(cfg) {
  return cfg.mode === 'overlay' ? cfg.overlayOpacity : cfg.opacity;
}

/** 将当前第一张背景配置解析为真实磁盘路径（兼容 preset:<id> 与历史目录自愈）。 */
function resolveCurrentImage(cfg, extensionPath) {
  if (!cfg.images || !cfg.images.length) return '';
  return presets.resolveImageEntry(cfg.images[0], extensionPath);
}

/** 列出文件夹内可用背景图（绝对路径，排序稳定）。 */
function listImagesInFolder(folder, log) {
  if (!folder || !fs.existsSync(folder)) return [];
  try {
    return fs
      .readdirSync(folder)
      .filter((n) => IMAGE_EXT.test(n))
      .map((n) => path.join(folder, n))
      .sort();
  } catch (err) {
    if (log) log(`读取图库失败: ${describeFsError(err)}`);
    return [];
  }
}

/** 把 EPERM/EACCES 等文件系统错误翻译成按平台区分的用户提示。 */
function describeFsError(err) {
  const code = err && err.code;
  if (code === 'EPERM' || code === 'EACCES') {
    if (process.platform === 'win32') {
      return (
        '没有权限写入 VS Code 安装目录。' +
        '若是系统级安装（Program Files），请「以管理员身份」运行一次 VS Code 后再试；' +
        '或改用用户级安装。'
      );
    }
    if (process.platform === 'darwin') {
      return (
        '没有权限写入 VS Code 应用包目录。' +
        '请检查 /Applications/Visual Studio Code.app 是否归属当前用户，必要时执行 sudo chown -R $(whoami) "/Applications/Visual Studio Code.app"。'
      );
    }
    return (
      '没有权限写入 VS Code 安装目录（如 /usr/share/code）。' +
      '请确保当前用户对安装目录拥有写权限（例如 sudo chown -R $USER /usr/share/code），或使用用户目录安装版。'
    );
  }
  if (code === 'ENOENT') {
    return `目标文件不存在：${err && err.message}`;
  }
  return (err && err.message) || String(err);
}

module.exports = {
  IMAGE_EXT,
  shouldIgnoreConfigChange,
  getConfig,
  updateSetting,
  updateSettings,
  effectiveOpacity,
  resolveCurrentImage,
  listImagesInFolder,
  describeFsError,
};
