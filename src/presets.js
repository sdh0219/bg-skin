'use strict';
/**
 * 内置二次元预设元数据与虚拟路径解析（纯 Node，不依赖 vscode API）。
 *
 * 约定：预设以 `preset:<id>` 写入 bgSkin.images，避免把带扩展版本号的绝对路径
 * 持久化进用户 settings.json（扩展升级后旧版本目录会被清理）。
 * 同时兼容读取历史版本留下的旧绝对路径并自动映射到当前扩展目录。
 */

const fs = require('fs');
const path = require('path');

const PRESET_PREFIX = 'preset:';

const PRESETS = [
  {
    id: 'forest',
    name: '森林 · 水手服',
    file: 'forest.jpg',
    opacity: 0.2,
    blur: 0,
    position: 'cover',
    mode: 'behind',
    effect: 'sakura',
    desc: '阳光森林 + 飘落樱花，代码区透出氛围感',
  },
  {
    id: 'city',
    name: '赛博 · 雨夜',
    file: 'city.jpg',
    opacity: 0.22,
    blur: 2,
    position: 'cover',
    mode: 'behind',
    effect: 'rain',
    desc: '霓虹雨夜 + 细雨粒子 + 轻微毛玻璃',
  },
  {
    id: 'room',
    name: '暖光 · 书桌',
    file: 'room.jpg',
    opacity: 0.18,
    blur: 0,
    position: 'cover',
    mode: 'behind',
    effect: 'none',
    desc: '黄昏书桌，安静写代码',
  },
  {
    id: 'sakura',
    name: '樱花 · 神社',
    file: 'sakura.jpg',
    opacity: 0.2,
    blur: 0,
    position: 'cover',
    mode: 'behind',
    effect: 'sakura',
    desc: '落樱参道 + 樱花飘落，二次元浓度拉满',
  },
  {
    id: 'starry',
    name: '星空 · 天台',
    file: 'starry.jpg',
    opacity: 0.18,
    blur: 0,
    position: 'cover',
    mode: 'behind',
    effect: 'stars',
    desc: '银河天台 + 星光闪烁，夜猫子友好',
  },
  {
    id: 'nebula',
    name: '星云 · 极简',
    file: 'nebula.jpg',
    opacity: 0.16,
    blur: 0,
    position: 'cover',
    mode: 'behind',
    effect: 'stars',
    desc: '深空星云 + 疏星点点，不抢代码注意力',
  },
];

const BUCKET_LABEL = {
  morning: '早晨',
  day: '白天',
  evening: '傍晚',
  night: '深夜',
};

/** 时段：早 6-11 / 午 11-17 / 晚 17-21 / 夜 21-6 */
function hourBucket(hour) {
  if (hour >= 6 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 17) return 'day';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

function findPreset(id) {
  return PRESETS.find((p) => p.id === id) || null;
}

function findPresetByFile(filename) {
  if (!filename) return null;
  const lower = String(filename).toLowerCase();
  return PRESETS.find((p) => p.file.toLowerCase() === lower) || null;
}

function toPresetToken(id) {
  return `${PRESET_PREFIX}${id}`;
}

function parsePresetToken(entry) {
  if (typeof entry !== 'string' || !entry.startsWith(PRESET_PREFIX)) return null;
  const id = entry.slice(PRESET_PREFIX.length).trim();
  return findPreset(id);
}

function presetImagePath(file, baseDir) {
  return path.join(baseDir, 'presets', 'images', file);
}

/**
 * 将 bgSkin.images 中的条目解析为真实磁盘绝对路径：
 *  1. preset:<id> -> 当前扩展目录下的 presets/images/<file>
 *  2. 历史版本留下的失效绝对路径（.../presets/images/<file>）-> 自动自愈到当前扩展目录
 *  3. 其余本地路径原样返回
 */
function resolveImageEntry(entry, baseDir) {
  if (!entry) return '';
  const str = String(entry).trim();
  if (!str) return '';

  const byToken = parsePresetToken(str);
  if (byToken) {
    return baseDir ? presetImagePath(byToken.file, baseDir) : str;
  }

  if (baseDir && !fs.existsSync(str)) {
    const m = str.match(/presets[\\/]+images[\\/]+([^\\/]+)$/i);
    if (m) {
      const p = findPresetByFile(m[1]);
      if (p) return presetImagePath(p.file, baseDir);
    }
  }
  return str;
}

/** 判断条目是否指向指定预设（同时兼容 preset:<id> 与历史绝对路径）。 */
function isSamePresetEntry(entry, presetId, baseDir) {
  const p = findPreset(presetId);
  if (!p || !entry) return false;
  const token = parsePresetToken(entry);
  if (token) return token.id === p.id;
  if (!baseDir) return false;
  try {
    return path.resolve(String(entry)) === path.resolve(presetImagePath(p.file, baseDir));
  } catch (_) {
    return false;
  }
}

module.exports = {
  PRESETS,
  PRESET_PREFIX,
  BUCKET_LABEL,
  hourBucket,
  findPreset,
  findPresetByFile,
  toPresetToken,
  parsePresetToken,
  presetImagePath,
  resolveImageEntry,
  isSamePresetEntry,
};
