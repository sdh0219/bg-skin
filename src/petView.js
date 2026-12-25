'use strict';
/**
 * 桌宠视图（侧边栏 Webview）+ 事件联动。
 *
 * 联动：保存文件→开心；报错出现→担心、清零→庆祝；任务成功/失败；
 * 久不操作→睡着；深夜→提醒休息；番茄钟 25+5；点击宠物→互动。
 * 只使用 VS Code 官方 API，不触碰核心文件。
 */

const crypto = require('crypto');
const vscode = require('vscode');
const pet = require('./pet');

const VIEW_ID = 'bgSkin.pet';
const STATS_KEY = 'bgSkin.petStats';
const IDLE_SLEEP_MS = 5 * 60 * 1000;
const CHAT_EVERY_MS = 25 * 60 * 1000;
const NIGHT_EVERY_MS = 40 * 60 * 1000;
const FOCUS_MS = 25 * 60 * 1000;
const REST_MS = 5 * 60 * 1000;

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function getPetConfig() {
  const c = vscode.workspace.getConfiguration('bgSkin.pet');
  return {
    enabled: c.get('enabled', false),
    type: pet.normalizePetType(c.get('type', 'blueWhale')),
    name: String(c.get('name', '小蓝') || '小蓝').slice(0, 12),
    reminders: c.get('reminders', true),
  };
}

function activatePet(context, log, onConfigChange) {
  const say = typeof log === 'function' ? log : () => {};
  const notifyConfigChange = typeof onConfigChange === 'function' ? onConfigChange : () => {};
  let cachedCfg = getPetConfig();
  let view = null;
  let sleeping = false;
  let mood = 'idle';
  let bubble = '';
  let moodTimer = null;
  let bubbleTimer = null;
  let pomoTimer = null;
  let focusTimer = null;
  let pomo = null;
  // ---------------------------------------------------------- 报错联动
  function countErrors() {
    try {
      let n = 0;
      for (const [, diags] of vscode.languages.getDiagnostics()) {
        for (const d of diags) if (d.severity === vscode.DiagnosticSeverity.Error) n++;
      }
      return n;
    } catch (_) {
      return 0;
    }
  }

  let errorCount = countErrors();
  let lastErrAt = 0;
  let lastActivity = Date.now();
  let lastChatAt = Date.now();
  let lastNightAt = 0;
  let diagTimer = null;

  function loadStats() {
    const s = context.globalState.get(STATS_KEY);
    if (s && s.date === todayKey()) return s;
    return { date: todayKey(), saves: 0, focusMin: 0 };
  }
  function saveStats(s) {
    context.globalState.update(STATS_KEY, s);
  }

  function push() {
    if (!view) return;
    const cfg = cachedCfg;
    const s = loadStats();
    view.webview.postMessage({
      type: 'state',
      payload: {
        name: cfg.name,
        mood,
        bubble,
        svg: pet.buildPetSvg(cfg.type, mood),
        pomo,
        stats: { saves: s.saves, focusMin: s.focusMin },
      },
    });
  }

  function baseMood() {
    return sleeping ? 'sleep' : 'idle';
  }

  /** 设置情绪与气泡；仅传入非空 text 时覆盖气泡，避免保存等高频事件误清当前提示。 */
  function react(nextMood, text, ttl) {
    clearTimeout(moodTimer);
    mood = nextMood;
    if (text) {
      clearTimeout(bubbleTimer);
      bubble = text;
      bubbleTimer = setTimeout(() => {
        bubble = '';
        push();
      }, 9000);
    }
    push();
    moodTimer = setTimeout(() => {
      mood = baseMood();
      push();
    }, ttl || 2500);
  }

  function line(kind) {
    return pet.pickLine(kind, cachedCfg.type);
  }

  function wake() {
    lastActivity = Date.now();
    if (sleeping) {
      sleeping = false;
      react('happy', line('welcome'), 3000);
    }
  }

  // ---------------------------------------------------------- 番茄钟
  function stopPomodoro(silent) {
    clearTimeout(pomoTimer);
    pomoTimer = null;
    pomo = null;
    if (!silent) react('idle', '番茄钟已结束', 2000);
    else push();
  }

  function startPhase(phase) {
    const total = phase === 'focus' ? FOCUS_MS : REST_MS;
    pomo = { phase, endsAt: Date.now() + total, totalMs: total };
    clearTimeout(pomoTimer);
    pomoTimer = setTimeout(onPhaseEnd, total);
    push();
  }

  function onPhaseEnd() {
    if (!pomo) return;
    if (pomo.phase === 'focus') {
      const s = loadStats();
      s.focusMin += Math.round(FOCUS_MS / 60000);
      saveStats(s);
      vscode.window.showInformationMessage('bg-skin 桌宠：专注 25 分钟完成！休息 5 分钟吧 🍅');
      startPhase('rest');
      react('happy', line('focusEnd'), 4000);
    } else {
      vscode.window.showInformationMessage('bg-skin 桌宠：休息结束，要开始下一个番茄吗？');
      stopPomodoro(true);
      react('happy', line('restEnd'), 4000);
    }
  }

  function togglePomodoro() {
    if (!cachedCfg.enabled) return;
    if (pomo) {
      stopPomodoro(false);
      return;
    }
    startPhase('focus');
    react('happy', line('focusStart'), 3000);
  }

  async function setEnabled(next) {
    const enabled = !!next;
    await vscode.workspace
      .getConfiguration('bgSkin.pet')
      .update('enabled', enabled, vscode.ConfigurationTarget.Global);
    cachedCfg = getPetConfig();
    cachedCfg.enabled = enabled;
    clearTimeout(focusTimer);
    if (enabled) {
      lastActivity = Date.now();
      sleeping = false;
      mood = 'idle';
      say('桌宠已开启');
      focusTimer = setTimeout(() => {
        vscode.commands.executeCommand('bgSkin.pet.focus');
      }, 150);
    } else {
      stopPomodoro(true);
      say('桌宠已关闭');
    }
    notifyConfigChange();
    return enabled;
  }

  async function toggleEnabled() {
    return setEnabled(!cachedCfg.enabled);
  }

  async function showPet() {
    if (!cachedCfg.enabled) {
      await setEnabled(true);
      return true;
    }
    vscode.commands.executeCommand('bgSkin.pet.focus');
    return true;
  }

  function evaluateDiagnostics() {
    const n = countErrors();
    const prev = errorCount;
    errorCount = n;
    if (n > prev && Date.now() - lastErrAt > 20000) {
      lastErrAt = Date.now();
      react('worried', line('error'), 3500);
    } else if (prev > 0 && n === 0) {
      react('happy', line('clear'), 4000);
    }
  }

  // ---------------------------------------------------------- 视图
  const provider = {
    resolveWebviewView(webviewView) {
      view = webviewView;
      webviewView.webview.options = { enableScripts: true };
      const nonce = crypto.randomBytes(16).toString('hex');
      webviewView.webview.html = pet.renderPetHtml(webviewView.webview.cspSource, nonce);
      const viewDisposables = [];
      viewDisposables.push(
        webviewView.webview.onDidReceiveMessage((msg) => {
          if (!msg) return;
          if (msg.type === 'ready') push();
          else if (msg.type === 'pet') {
            wake();
            react('happy', line('pet'), 2500);
          } else if (msg.type === 'pomodoro') togglePomodoro();
          else if (msg.type === 'choosePet') vscode.commands.executeCommand('bgSkin.petChoose');
        }),
        webviewView.onDidChangeVisibility(() => {
          if (webviewView.visible) push();
        })
      );
      webviewView.onDidDispose(() => {
        while (viewDisposables.length) {
          const d = viewDisposables.pop();
          if (d && typeof d.dispose === 'function') d.dispose();
        }
        view = null;
      });
    },
  };

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(VIEW_ID, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  // ---------------------------------------------------------- 事件
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument(() => {
      if (!cachedCfg.enabled) return;
      wake();
      const s = loadStats();
      s.saves += 1;
      saveStats(s);
      react('happy', Math.random() < 0.34 ? line('saved') : '', 2200);
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (!cachedCfg.enabled) return;
      if (e.contentChanges.length) wake();
    }),
    vscode.window.onDidChangeActiveTextEditor(() => {
      if (!cachedCfg.enabled) return;
      wake();
    }),
    vscode.languages.onDidChangeDiagnostics(() => {
      if (!cachedCfg.enabled) return;
      clearTimeout(diagTimer);
      diagTimer = setTimeout(evaluateDiagnostics, 1500);
    }),
    vscode.tasks.onDidEndTaskProcess((e) => {
      if (!cachedCfg.enabled) return;
      if (e.exitCode === 0) react('happy', line('buildOk'), 3500);
      else if (typeof e.exitCode === 'number') react('worried', line('buildFail'), 3500);
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('bgSkin.pet')) return;
      cachedCfg = getPetConfig();
      if (!cachedCfg.enabled) stopPomodoro(true);
      else push();
      notifyConfigChange();
    }),
    { dispose: () => [moodTimer, bubbleTimer, pomoTimer, diagTimer, focusTimer].forEach(clearTimeout) }
  );

  // 每 30 秒：久不操作睡觉、深夜与闲聊提醒
  const ticker = setInterval(() => {
    const cfg = cachedCfg;
    if (!cfg.enabled) return;
    const now = Date.now();
    if (!sleeping && now - lastActivity > IDLE_SLEEP_MS && !pomo) {
      sleeping = true;
      react('sleep', line('sleepy'), 1000);
      return;
    }
    if (sleeping || !cfg.reminders) return;
    const night = pet.nightLine(new Date().getHours());
    if (night && now - lastNightAt > NIGHT_EVERY_MS) {
      lastNightAt = now;
      react('worried', night, 4000);
    } else if (now - lastChatAt > CHAT_EVERY_MS) {
      lastChatAt = now;
      react('idle', line('chat'), 3000);
    }
  }, 30000);
  context.subscriptions.push({ dispose: () => clearInterval(ticker) });

  say('桌宠已就绪');

  return {
    togglePomodoro,
    setEnabled,
    toggleEnabled,
    showPet,
    refresh: push,
  };
}

module.exports = { activatePet, getPetConfig, VIEW_ID };
