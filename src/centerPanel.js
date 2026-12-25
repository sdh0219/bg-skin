'use strict';
/**
 * bg-skin 壁纸中心（Webview 面板）。
 *
 * 提供实时编辑器预览舞台、精选高清预设馆、我的图库缩略图网格、
 * 外观/动效微调与智能换肤可视化配置。
 * 纯 Node 构建 HTML 的函数不依赖 vscode，可在沙箱测试中直接校验。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const presets = require('./presets');
const effects = require('./effects');
const patcher = require('./patcher');
const { renderShellHtml } = require('./centerTemplate');

let vscode = null;
try {
  vscode = require('vscode');
} catch (_) {
  // 纯 Node 沙箱测试环境允许仅加载 HTML 渲染函数
}


const GALLERY_PAGE_SIZE = 120;

let activePanel = null;
let activeDeps = null;
let bootSignature = null;
let messageQueue = Promise.resolve();
let galleryCap = GALLERY_PAGE_SIZE;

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
  const fromFolder = !!cfg.imageFolder;
  const rawGallery = fromFolder
    ? config.listImagesInFolder(cfg.imageFolder, deps.log)
    : (cfg.images || []).filter((entry) => !presets.parsePresetToken(entry));

  const totalGalleryCount = rawGallery.length;
  const slicedGallery = rawGallery.slice(0, galleryCap);
  const gallery = [];
  for (const entry of slicedGallery) {
    const resolved = fromFolder ? entry : presets.resolveImageEntry(entry, extensionPath);
    if (!resolved || (!fromFolder && !fs.existsSync(resolved))) continue;
    const isCurrent = !!currentDisk && path.resolve(resolved) === path.resolve(currentDisk);
    gallery.push({
      entry,
      name: path.basename(resolved),
      thumbUri: webview.asWebviewUri(vscode.Uri.file(resolved)).toString(),
      isCurrent,
      removable: !fromFolder,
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
    petEnabled: typeof deps.getPetEnabled === 'function' ? !!deps.getPetEnabled() : false,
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
    totalGalleryCount,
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

    case 'loadMoreGallery':
      galleryCap += GALLERY_PAGE_SIZE;
      postState();
      return;

    case 'togglePet': {
      const next = actions.togglePet ? await actions.togglePet() : false;
      postState(next ? '已开启小蓝鲸桌宠（见左侧资源管理器）' : '已关闭桌宠');
      return;
    }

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
      const ok = await actions.writePresetSettings(p, { enable: true });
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
  galleryCap = GALLERY_PAGE_SIZE;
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
