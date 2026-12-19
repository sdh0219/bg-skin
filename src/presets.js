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
    name: '雾林 · 松涛晨曦',
    file: 'forest.jpg',
    opacity: 0.16,
    blur: 0,
    position: 'cover',
    mode: 'behind',
    effect: 'none',
    desc: '北欧风晨雾松林，低对比耐看护眼（CC0 无水印摄影）',
  },
  {
    id: 'city',
    name: '俯瞰 · 午夜街灯',
    file: 'city.jpg',
    opacity: 0.2,
    blur: 1,
    position: 'cover',
    mode: 'behind',
    effect: 'rain',
    desc: '航拍午夜十字路口灯火 + 细雨动效，暗色主题氛围拉满',
  },
  {
    id: 'room',
    name: '晴窗 · 书桌一隅',
    file: 'room.jpg',
    opacity: 0.16,
    blur: 0,
    position: 'cover',
    mode: 'behind',
    effect: 'none',
    desc: '窗边笔记本、台灯与绿植，大学生/极简办公桌面首选',
  },
  {
    id: 'sakura',
    name: '樱雨 · 上野春光',
    file: 'sakura.jpg',
    opacity: 0.18,
    blur: 0,
    position: 'cover',
    mode: 'behind',
    effect: 'sakura',
    desc: '左侧暗绿虚化留白保代码清晰，右侧粉樱盛放 + 飘落花瓣',
  },
  {
    id: 'starry',
    name: '星河 · 金色松林',
    file: 'starry.jpg',
    opacity: 0.2,
    blur: 0,
    position: 'cover',
    mode: 'behind',
    effect: 'stars',
    desc: '胶片感暖金银河与松林剪影 + 星空闪烁，夜猫子专属',
  },
  {
    id: 'nebula',
    name: '星云 · 宇宙悬崖',
    file: 'nebula.jpg',
    opacity: 0.18,
    blur: 0,
    position: 'cover',
    mode: 'behind',
    effect: 'stars',
    desc: 'NASA 韦伯望远镜船底座星云公开领域原图 + 疏星闪烁',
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
