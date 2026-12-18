'use strict';
/**
 * 在本机磁盘上发现 VS Code（及 Insiders / VSCodium / Cursor 等兼容布局）的 appRoot。
 * 纯 Node，无 vscode API —— 卸载钩子和 CLI 工具共用。
 *
 * 覆盖两类布局：
 *  - 经典：<base>/resources/app（macOS 下为 <base>/Resources/app）
 *  - 哈希目录（新安装器，如 <base>\<hash>\resources\app）：向下探一层
 *
 * 自定义安装路径不在此扫描范围内，依赖扩展运行期写入的 ~/.bg-skin.json（persist）。
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

/** 返回指定平台下待扫描的基础目录列表（不访问磁盘，便于跨平台单元测试）。 */
function candidateBasesFor(platform, env, homeDir) {
  const e = env || process.env;
  const home = homeDir || os.homedir();

  if (platform === 'darwin') {
    const apps = [
      'Visual Studio Code.app',
      'Visual Studio Code - Insiders.app',
      'VSCodium.app',
      'Cursor.app',
    ];
    const roots = ['/Applications', home && path.join(home, 'Applications')].filter(Boolean);
    const list = [];
    for (const root of roots) {
      for (const app of apps) list.push(path.join(root, app, 'Contents'));
    }
    return list;
  }

  if (platform === 'linux') {
    return [
      '/usr/share/code',
      '/usr/share/code-insiders',
      '/usr/share/codium',
      '/opt/visual-studio-code',
      '/opt/vscodium',
      '/snap/code/current/usr/share/code',
    ];
  }

  // win32 默认分支
  const winLocal = e.LOCALAPPDATA && path.join(e.LOCALAPPDATA, 'Programs');
  const winPf = e.ProgramFiles;
  const winPf86 = e['ProgramFiles(x86)'];
  return [
    winLocal && path.join(winLocal, 'Microsoft VS Code'),
    winLocal && path.join(winLocal, 'Microsoft VS Code Insiders'),
    winLocal && path.join(winLocal, 'VSCodium'),
    winLocal && path.join(winLocal, 'Cursor'),
    winPf && path.join(winPf, 'Microsoft VS Code'),
    winPf && path.join(winPf, 'Microsoft VS Code Insiders'),
    winPf && path.join(winPf, 'VSCodium'),
    winPf86 && path.join(winPf86, 'Microsoft VS Code'),
    'C:\\Program Files\\Microsoft VS Code',
    'C:\\Program Files (x86)\\Microsoft VS Code',
  ].filter(Boolean);
}

function findDirectAppRoot(base) {
  for (const resName of ['resources', 'Resources']) {
    const candidate = path.join(base, resName, 'app');
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function* discoverAppRoots() {
  const bases = candidateBasesFor(process.platform, process.env, os.homedir());
  const seen = new Set();

  for (const base of bases) {
    const key = path.resolve(base).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const direct = findDirectAppRoot(base);
    if (direct) {
      yield direct;
      continue;
    }
    let entries;
    try {
      entries = fs.readdirSync(base, { withFileTypes: true });
    } catch (_) {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const nested = findDirectAppRoot(path.join(base, entry.name));
      if (nested) yield nested;
    }
  }
}

module.exports = { discoverAppRoots, candidateBasesFor };