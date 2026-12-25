'use strict';
/**
 * bg-skin 沙箱测试：在 test/.sandbox 里搭一个假的 appRoot（结构仿照本机 VS Code 1.119.1），
 * 全流程验证补丁引擎。绝不接触真实 VS Code 安装。
 *
 * 运行：node test/run-sandbox.js
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');

const patcher = require('../src/patcher');
const presets = require('../src/presets');
const discover = require('../src/discover');
const centerPanel = require('../src/centerPanel');
const pet = require('../src/pet');

const SANDBOX = path.join(__dirname, '.sandbox');
const APP_ROOT = path.join(SANDBOX, 'resources', 'app');
const CSS_PATH = path.join(APP_ROOT, 'out', 'vs', 'workbench', 'workbench.desktop.main.css');
const HTML_PATH = path.join(
  APP_ROOT,
  'out',
  'vs',
  'code',
  'electron-browser',
  'workbench',
  'workbench.html'
);

const ORIGINAL_CSS = [
  '/*!-----------------------------------------------------------',
  ' * Copyright (c) Microsoft Corporation. All rights reserved.',
  ' *-----------------------------------------------------------*/',
  '.monaco-workbench { color: var(--vscode-foreground); }',
  '.part.editor > .content { background-color: var(--vscode-editor-background); }',
  '',
].join('\n');

// 与真实 VS Code 1.119 的 workbench.html 相同结构（多行 CSP）
const ORIGINAL_HTML = `<!-- Copyright (C) Microsoft Corporation. All rights reserved. -->
<!DOCTYPE html>
<html>
	<head>
		<meta charset="utf-8" />
		<meta
			http-equiv="Content-Security-Policy"
			content="
				default-src
					'none'
				;
				img-src
					'self'
					data:
					blob:
					vscode-remote-resource:
					https:
				;
				style-src
					'self'
					'unsafe-inline'
				;
		"/>
		<!-- Workbench CSS -->
		<link rel="stylesheet" href="../../../workbench/workbench.desktop.main.css">
	</head>
	<body aria-label="">
	</body>
	<script src="./workbench.js" type="module"></script>
</html>
`;

function sha256hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function checksumOf(buf) {
  return crypto.createHash('sha256').update(buf).digest('base64').replace(/=+$/, '');
}

function read(file) {
  return fs.readFileSync(file);
}

function makeSandbox() {
  fs.rmSync(SANDBOX, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(CSS_PATH), { recursive: true });
  fs.mkdirSync(path.dirname(HTML_PATH), { recursive: true });
  fs.writeFileSync(CSS_PATH, ORIGINAL_CSS);
  fs.writeFileSync(HTML_PATH, ORIGINAL_HTML);
  fs.writeFileSync(path.join(APP_ROOT, 'package.json'), JSON.stringify({ version: '1.119.1' }));
  // 一张真实存在的"壁纸"（沙箱内，中文+空格路径）
  const imgPath = path.join(SANDBOX, 'img', '壁纸 一号.png');
  fs.mkdirSync(path.dirname(imgPath), { recursive: true });
  fs.writeFileSync(imgPath, 'fake-png-bytes');

  const product = {
    nameShort: 'Code',
    version: '1.119.1',
    checksums: {}, // 下面按真实算法填，模拟原厂状态
  };
  product.checksums['vs/workbench/workbench.desktop.main.css'] = checksumOf(read(CSS_PATH));
  product.checksums['vs/code/electron-browser/workbench/workbench.html'] = checksumOf(
    read(HTML_PATH)
  );
  fs.writeFileSync(
    path.join(APP_ROOT, 'product.json'),
    `${JSON.stringify(product, null, '\t')}\n`
  );

  const originalState = {
    css: sha256hex(read(CSS_PATH)),
    html: sha256hex(read(HTML_PATH)),
    checksums: JSON.parse(read(path.join(APP_ROOT, 'product.json'))).checksums,
  };
  return originalState;
}

const IMG_PATH = path.join(SANDBOX, 'img', '壁纸 一号.png').replace(/\\/g, '/');
const CFG1 = { imagePath: IMG_PATH, opacity: 0.18, position: 'cover', blur: 0 };
const CFG2 = { imagePath: IMG_PATH, opacity: 0.3, position: 'cover', blur: 4 };
const CFG_MISSING = { imagePath: 'D:/不存在的图.png', opacity: 0.18, position: 'cover', blur: 0 };
const CFG_SAKURA = { ...CFG1, effect: 'sakura' };
const CFG_STARS = { ...CFG1, effect: 'stars' };
const CFG_RAIN_O = { ...CFG1, effect: 'rain', mode: 'overlay' };

function run() {
  const pristine = makeSandbox();
  const productPath = path.join(APP_ROOT, 'product.json');
  const log = () => {};

  // ---------- 1. URL 编码 ----------
  {
    const url = patcher.pathToFileUrl('D:\\图库\\我 的 相册\\壁纸 一号.png');
    assert.ok(url.startsWith('file:///D:/'), `URL 前缀错误: ${url}`);
    assert.ok(!url.includes(' '), `空格未编码: ${url}`);
    assert.ok(!/[^\x00-\x7f]/.test(url), `非 ASCII 未编码: ${url}`);
    assert.ok(url.includes('%20') && url.includes('%E5%9B%BE'), `编码结果异常: ${url}`);
    const quoted = patcher.pathToFileUrl("C:/it's a #test?.jpg");
    assert.ok(!quoted.includes("'") && !quoted.includes('#') && !quoted.includes('?'), `特殊字符未处理: ${quoted}`);
    console.log('ok  1 - pathToFileUrl 编码');
  }

  // ---------- 2. 指纹 ----------
  {
    assert.strictEqual(patcher.fingerprintOf(CFG1), patcher.fingerprintOf({ ...CFG1 }));
    assert.notStrictEqual(patcher.fingerprintOf(CFG1), patcher.fingerprintOf(CFG2));
    console.log('ok  2 - fingerprintOf 稳定且区分配置');
  }

  // ---------- 3. 首次打补丁 ----------
  {
    const r = patcher.applyPatch(APP_ROOT, CFG1, log);
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.deepStrictEqual(r.changed.sort(), [CSS_PATH, HTML_PATH].sort(), '应有且仅有两个文件被改');
    assert.strictEqual(r.warnings.length, 0, `不应有警告: ${r.warnings}`);

    const css = read(CSS_PATH).toString();
    assert.ok(css.includes(patcher.CSS_START) && css.includes(patcher.CSS_END), 'css 缺少补丁标记');
    assert.strictEqual(css.split(patcher.CSS_START).length - 1, 1, 'css 补丁块应只有一份');
    assert.ok(css.includes(`url("file:///${encodeURI(IMG_PATH).replace(/'/g, '%27')}`) ||
      css.includes(`url("file:///${encodeURI(IMG_PATH)}`), `css 应包含图片地址: ${css.match(/url\("([^"]+)"\)/)?.[1]}`);
    assert.ok(!/[^\\]\s/.test((css.match(/url\("([^"]+)"\)/) || ['', ''])[1]), 'URL 中不应有未编码空格');
    assert.ok(css.includes('opacity: 0.180'), 'css 应包含透明度');
    assert.ok(css.includes('z-index: -2'), '壁纸层应在内容之下（动效层之上）');

    const html = read(HTML_PATH).toString();
    assert.ok(html.includes('img-src file:'), 'CSP 应放行 file:');
    assert.ok(html.includes(patcher.CSP_START), 'CSP 应带独立标记');
    assert.ok(html.includes("'self'"), 'CSP 原有指令应保留');
    assert.strictEqual(html.split('img-src file:').length - 1, 1, 'file: 只插入一次');

    // 备份存在且与原版一致
    const cssBackup = read(CSS_PATH + patcher.BACKUP_SUFFIX);
    assert.strictEqual(sha256hex(cssBackup), pristine.css, 'css 备份应是原版');
    const htmlBackup = read(HTML_PATH + patcher.BACKUP_SUFFIX);
    assert.strictEqual(sha256hex(htmlBackup), pristine.html, 'html 备份应是原版');

    // product.json 已备份（原厂状态）
    const productBackupPath = productPath + patcher.BACKUP_SUFFIX;
    assert.ok(fs.existsSync(productBackupPath), '首次改写前应备份 product.json');
    assert.deepStrictEqual(
      JSON.parse(read(productBackupPath)).checksums,
      pristine.checksums,
      'product.json 备份应是原厂校验和'
    );

    // meta 记录了原厂 checksum
    const cssMeta = JSON.parse(read(CSS_PATH + patcher.META_SUFFIX));
    assert.strictEqual(
      cssMeta.originalChecksum,
      pristine.checksums['vs/workbench/workbench.desktop.main.css'],
      'meta 应记录原厂 checksum'
    );

    // 校验和已重写且算法正确
    const sums = JSON.parse(read(productPath)).checksums;
    assert.strictEqual(sums['vs/workbench/workbench.desktop.main.css'], checksumOf(read(CSS_PATH)));
    assert.strictEqual(
      sums['vs/code/electron-browser/workbench/workbench.html'],
      checksumOf(read(HTML_PATH))
    );
    assert.ok(!sums['vs/workbench/workbench.desktop.main.css'].includes('='), '校验和不应含 = 尾');
    console.log('ok  3 - 首次打补丁（注入+CSP+备份+product备份+meta原厂值+校验和）');
  }

  // ---------- 4. 幂等：同配置重复打补丁 ----------
  {
    const before = sha256hex(read(CSS_PATH));
    const r = patcher.applyPatch(APP_ROOT, CFG1, log);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.changed.length, 0, '重复打补丁不应改文件');
    assert.strictEqual(sha256hex(read(CSS_PATH)), before, '文件字节不变');
    console.log('ok  4 - 幂等（同配置零写入）');
  }

  // ---------- 5. 配置变化 → 原地替换补丁块 ----------
  {
    const r = patcher.applyPatch(APP_ROOT, CFG2, log);
    assert.strictEqual(r.ok, true);
    assert.deepStrictEqual(r.changed, [CSS_PATH], '只应改 css');
    const css = read(CSS_PATH).toString();
    assert.strictEqual(css.split(patcher.CSS_START).length - 1, 1, '替换后仍只有一份补丁块');
    assert.ok(css.includes('opacity: 0.300') && css.includes('blur(4px)'), '新配置应生效');
    assert.ok(patcher.readState(APP_ROOT).fingerprint === patcher.fingerprintOf(CFG2), '指纹应更新');
    const sums = JSON.parse(read(productPath)).checksums;
    assert.strictEqual(sums['vs/workbench/workbench.desktop.main.css'], checksumOf(read(CSS_PATH)));
    console.log('ok  5 - 配置变化原地替换 + 校验和跟随');
  }

  // ---------- 6. 还原（有备份）----------
  {
    const r = patcher.restore(APP_ROOT, log);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.restoredFrom.length, 2, '两个文件都应从备份还原');
    assert.strictEqual(sha256hex(read(CSS_PATH)), pristine.css, 'css 应还原为原版字节');
    assert.strictEqual(sha256hex(read(HTML_PATH)), pristine.html, 'html 应还原为原版字节');
    const sums = JSON.parse(read(productPath)).checksums;
    assert.deepStrictEqual(sums, pristine.checksums, '校验和应回到原厂值');
    assert.strictEqual(patcher.readState(APP_ROOT).patched, false, '还原后应为未打补丁状态');
    assert.ok(!read(HTML_PATH).toString().includes(patcher.CSP_START), '还原后不应残留 CSP 标记');
    console.log('ok  6 - 还原（有备份，字节级一致 + 校验和回原厂）');
  }

  // ---------- 7. 重复还原 → 无害空操作 ----------
  {
    const r = patcher.restore(APP_ROOT, log);
    assert.strictEqual(r.restoredFrom.length, 0);
    assert.strictEqual(r.strippedIn.length, 0);
    console.log('ok  7 - 重复还原为空操作');
  }

  // ---------- 8. 备份丢失 → 按标记剥离还原 ----------
  {
    patcher.applyPatch(APP_ROOT, CFG1, log);
    fs.rmSync(CSS_PATH + patcher.BACKUP_SUFFIX);
    fs.rmSync(HTML_PATH + patcher.BACKUP_SUFFIX);
    fs.rmSync(CSS_PATH + patcher.META_SUFFIX);
    fs.rmSync(HTML_PATH + patcher.META_SUFFIX);
    const r = patcher.restore(APP_ROOT, log);
    assert.strictEqual(r.strippedIn.length, 2, '应走剥离路径');
    const css = read(CSS_PATH).toString();
    const html = read(HTML_PATH).toString();
    assert.ok(!css.includes('bg-skin') && !html.includes('bg-skin'), '剥离后不应残留任何 bg-skin 痕迹');
    assert.ok(!html.includes('img-src file:'), '剥离应移除 CSP 签名');
    assert.ok(!html.includes(patcher.CSP_START), '剥离应移除 CSP 标记');
    assert.strictEqual(sha256hex(read(CSS_PATH)), pristine.css, '剥离还原后 css 应与原版一致');
    assert.strictEqual(sha256hex(read(HTML_PATH)), pristine.html, '剥离还原后 html 应与原版一致');
    // 关键回归：无 meta 时也必须把校验和回原厂（走 product.json 备份）
    const sums = JSON.parse(read(productPath)).checksums;
    assert.deepStrictEqual(sums, pristine.checksums, '剥离还原后校验和必须回原厂（防"安装已损坏"）');
    console.log('ok  8 - 备份丢失时按标记剥离还原 + 校验和回原厂');
  }

  // ---------- 9. VS Code 升级模拟：原文件被上游覆盖 → 备份自动刷新 ----------
  {
    patcher.applyPatch(APP_ROOT, CFG1, log);
    // 模拟升级：新版本原版文件（内容不同于旧原版）
    const upgradedCss = ORIGINAL_CSS + '\n/* upstream 1.120 content */\n.new-version-rule {}\n';
    const upgradedHtml = ORIGINAL_HTML.replace("'self'", "'self'\n\t\t\t\t\thttps://new-upstream.example");
    fs.writeFileSync(CSS_PATH, upgradedCss);
    fs.writeFileSync(HTML_PATH, upgradedHtml);
    // 升级后校验和应仍与 product.json 一致（模拟官方升级行为）
    const product = JSON.parse(read(productPath));
    product.checksums['vs/workbench/workbench.desktop.main.css'] = checksumOf(read(CSS_PATH));
    product.checksums['vs/code/electron-browser/workbench/workbench.html'] = checksumOf(read(HTML_PATH));
    fs.writeFileSync(productPath, `${JSON.stringify(product, null, '\t')}\n`);

    // 此时 readState 应报告未打补丁（标记丢失）
    const state = patcher.readState(APP_ROOT);
    assert.strictEqual(state.patched, false, '升级后标记应丢失');

    // 重新打补丁：应以新原版刷新备份
    patcher.applyPatch(APP_ROOT, CFG1, log);
    const backupCss = read(CSS_PATH + patcher.BACKUP_SUFFIX).toString();
    assert.strictEqual(backupCss, upgradedCss, '备份应刷新为新版原版（而非旧版残留）');

    // 升级场景的完整还原
    patcher.restore(APP_ROOT, log);
    assert.strictEqual(read(CSS_PATH).toString(), upgradedCss, '还原应得到新版原版');
    const sums = JSON.parse(read(productPath)).checksums;
    assert.deepStrictEqual(sums, product.checksums, '校验和应与新版原厂一致');
    console.log('ok  9 - 升级模拟：标记丢失检测 + 备份刷新 + 版本匹配还原');
  }

  // ---------- 10. 图片不存在 → 有警告；无目标文件 → 明确报错而非静默 ----------
  {
    const rw = patcher.applyPatch(APP_ROOT, CFG_MISSING, log);
    assert.strictEqual(rw.ok, true);
    assert.ok(rw.warnings.some((w) => w.includes('不存在的图')), `应警告图片不存在: ${rw.warnings}`);
    patcher.restore(APP_ROOT, log); // 清场后再测无目标

    fs.rmSync(SANDBOX, { recursive: true, force: true });
    fs.mkdirSync(SANDBOX, { recursive: true });
    const r = patcher.applyPatch(APP_ROOT, CFG1, log);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, 'no-target');
    console.log('ok 10 - 图片缺失有警告 / 无目标文件时明确失败');
  }

  // ---------- 11. 旧版校验和算法（sha1 世代）→ 自动探测并沿用 ----------
  {
    makeSandbox();
    const sha1nopad = (b) => crypto.createHash('sha1').update(b).digest('base64').replace(/=+$/, '');
    const product = JSON.parse(read(productPath));
    product.checksums['vs/workbench/workbench.desktop.main.css'] = sha1nopad(read(CSS_PATH));
    product.checksums['vs/code/electron-browser/workbench/workbench.html'] = sha1nopad(read(HTML_PATH));
    fs.writeFileSync(productPath, `${JSON.stringify(product, null, '\t')}\n`);

    const r = patcher.applyPatch(APP_ROOT, CFG1, log);
    assert.strictEqual(r.ok, true);
    const sums = JSON.parse(read(productPath)).checksums;
    // 关键：写入的必须是 sha1 算法的结果，而不是默认 sha256
    assert.strictEqual(sums['vs/workbench/workbench.desktop.main.css'], sha1nopad(read(CSS_PATH)),
      '应沿用探测到的 sha1-b64-nopad 算法');
    assert.notStrictEqual(sums['vs/workbench/workbench.desktop.main.css'], checksumOf(read(CSS_PATH)),
      '不应错误地使用 sha256');
    patcher.restore(APP_ROOT, log);
    console.log('ok 11 - 校验和算法自动探测（sha1 世代兼容）');
  }

  // ---------- 12. 无法识别的算法 → 跳过重写 + 用户可见警告，绝不写错 ----------
  {
    makeSandbox();
    const product = JSON.parse(read(productPath));
    for (const k of Object.keys(product.checksums)) product.checksums[k] = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    fs.writeFileSync(productPath, `${JSON.stringify(product, null, '\t')}\n`);

    const r = patcher.applyPatch(APP_ROOT, CFG1, log);
    assert.strictEqual(r.ok, true, '打补丁本身仍应成功');
    assert.ok(r.warnings.some((w) => w.includes('校验和')), `应产生校验和警告: ${r.warnings}`);
    const sums = JSON.parse(read(productPath)).checksums;
    for (const k of Object.keys(sums)) {
      assert.strictEqual(sums[k], 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '不应猜格式乱写');
    }
    patcher.restore(APP_ROOT, log);
    console.log('ok 12 - 未知算法时跳过重写并警告（绝无"损坏"风险）');
  }

  // ---------- 13. 核心文件改名 → 目录扫描兜底 ----------
  {
    makeSandbox();
    const wbDir = path.dirname(CSS_PATH);
    const renamed = path.join(wbDir, 'workbench.future-version.css');
    fs.renameSync(CSS_PATH, renamed);

    const targets = patcher.resolveTargets(APP_ROOT);
    assert.ok(targets.css && targets.css.endsWith('workbench.future-version.css'),
      `应扫描到改名后的主样式包: ${targets.css}`);

    const r = patcher.applyPatch(APP_ROOT, CFG1, log);
    assert.strictEqual(r.ok, true);
    assert.ok(read(renamed).toString().includes(patcher.CSS_START), '补丁应注入到扫描到的文件');
    patcher.restore(APP_ROOT, log);
    console.log('ok 13 - 文件名漂移时目录扫描兜底');
  }

  // ---------- 14. overlay 覆盖层模式：不依赖内部类名 ----------
  {
    makeSandbox();
    const cfgO = { ...CFG1, mode: 'overlay' };
    const block = patcher.buildCssBlock(cfgO);
    assert.ok(block.includes('z-index: 99998'), 'overlay 应置顶显示');
    assert.ok(!block.includes('monaco'), 'overlay 不得依赖任何 monaco 内部类名');
    assert.ok(!block.includes('background-color: transparent'), 'overlay 不应改动容器配色');
    assert.notStrictEqual(
      patcher.fingerprintOf(cfgO),
      patcher.fingerprintOf(CFG1),
      'mode 应参与指纹'
    );
    // 默认 behind 模式行为不变
    assert.ok(patcher.buildCssBlock(CFG1).includes('z-index: -2'), 'behind 壁纸应保持在内容之下');
    // 端到端：overlay 打补丁 + 还原
    const r = patcher.applyPatch(APP_ROOT, cfgO, log);
    assert.strictEqual(r.ok, true);
    assert.ok(read(CSS_PATH).toString().includes('z-index: 99998'));
    patcher.restore(APP_ROOT, log);
    console.log('ok 14 - overlay 保底模式');
  }

  // ---------- 15. 安装位置持久化（卸载钩子的自定义路径保险） ----------
  {
    process.env.BG_SKIN_MARKER = path.join(__dirname, '.marker-test.json');
    const persist = require('../src/persist');
    assert.ok(persist.saveLastAppRoot('D:/custom/path/vscode/resources/app'));
    assert.strictEqual(persist.readLastAppRoot(), 'D:/custom/path/vscode/resources/app');
    assert.strictEqual(persist.readLastAppRoot(), 'D:/custom/path/vscode/resources/app');
    assert.ok(persist.looksLikeAppRoot(APP_ROOT), '合法 appRoot 应被识别');
    assert.ok(!persist.looksLikeAppRoot('D:/no/such/dir'), '非法路径应被拒绝');
    assert.ok(!persist.looksLikeAppRoot(null));
    fs.rmSync(process.env.BG_SKIN_MARKER, { force: true });
    delete process.env.BG_SKIN_MARKER;
    console.log('ok 15 - 安装位置持久化');
  }

  // ---------- 16. 上游自带 img-src file: → 不插入、还原不误删 ----------
  {
    makeSandbox();
    const upstreamWithFile = ORIGINAL_HTML.replace(
      /img-src\s*\n\s*'self'/,
      "img-src\n\t\t\t\t\t'self'\n\t\t\t\t\tfile:"
    );
    fs.writeFileSync(HTML_PATH, upstreamWithFile);
    // 同步校验和（模拟上游原厂）
    const product = JSON.parse(read(productPath));
    product.checksums['vs/code/electron-browser/workbench/workbench.html'] = checksumOf(
      read(HTML_PATH)
    );
    fs.writeFileSync(productPath, `${JSON.stringify(product, null, '\t')}\n`);

    const htmlBefore = read(HTML_PATH).toString();
    assert.ok(!patcher.isPatched(htmlBefore), '仅上游 file: 不应判为已打补丁');

    patcher.applyPatch(APP_ROOT, CFG1, log);
    const htmlPatched = read(HTML_PATH).toString();
    assert.ok(htmlPatched.includes('file:'), '上游 file: 应保留');
    assert.ok(!htmlPatched.includes(patcher.CSP_START), '上游已有 file: 时不应再插 CSP 标记');

    patcher.restore(APP_ROOT, log);
    const htmlAfter = read(HTML_PATH).toString();
    assert.ok(/file:/.test(htmlAfter.match(/img-src([^;]*);/)?.[1] || ''), '还原后上游 file: 必须还在');
    assert.strictEqual(htmlAfter, upstreamWithFile, 'html 应字节级回到上游原版');
    console.log('ok 16 - 上游 file: 不误伤');
  }

  // ---------- 17. 剥离还原且 meta/product 备份全丢 → 不乱写校验和 ----------
  {
    makeSandbox();
    patcher.applyPatch(APP_ROOT, CFG1, log);
    // 模拟极端救援场景：备份、meta、product 备份全部被删
    fs.rmSync(CSS_PATH + patcher.BACKUP_SUFFIX);
    fs.rmSync(HTML_PATH + patcher.BACKUP_SUFFIX);
    fs.rmSync(CSS_PATH + patcher.META_SUFFIX);
    fs.rmSync(HTML_PATH + patcher.META_SUFFIX);
    fs.rmSync(productPath + patcher.BACKUP_SUFFIX);
    const sumsBefore = JSON.parse(read(productPath)).checksums;

    patcher.restore(APP_ROOT, log);
    // 文件应剥离干净
    assert.ok(!read(CSS_PATH).toString().includes('bg-skin'));
    // 没有可信来源时，绝不能猜格式乱写（宁可保持存量，交给 fix-checksums）
    const sumsAfter = JSON.parse(read(productPath)).checksums;
    // 走到 updateChecksums 末选：algoFromMeta 也无 meta → skipped，存量不变
    assert.deepStrictEqual(sumsAfter, sumsBefore, '无任何来源时不得猜测校验和');
    console.log('ok 17 - 极端丢失时不猜测校验和');
  }

  // ---------- 18. meta 原厂 checksum 优先于算法反推 ----------
  {
    makeSandbox();
    patcher.applyPatch(APP_ROOT, CFG1, log);
    // 故意污染 product.json 校验和到"未知算法"，同时保留 meta 原厂值
    const product = JSON.parse(read(productPath));
    for (const k of Object.keys(product.checksums)) product.checksums[k] = 'ZZZZ-not-a-real-checksum';
    fs.writeFileSync(productPath, `${JSON.stringify(product, null, '\t')}\n`);

    const r = patcher.restore(APP_ROOT, log);
    assert.strictEqual(r.restoredFrom.length, 2);
    const sums = JSON.parse(read(productPath)).checksums;
    assert.deepStrictEqual(sums, pristine.checksums, '应优先用 meta.originalChecksum 写回原厂值');
    console.log('ok 18 - meta 原厂 checksum 优先写回');
  }

  // ---------- 19. 动效：指纹包含 effect ----------
  {
    assert.strictEqual(patcher.fingerprintOf(CFG1), patcher.fingerprintOf({ ...CFG1, effect: 'none' }));
    assert.notStrictEqual(patcher.fingerprintOf(CFG1), patcher.fingerprintOf(CFG_SAKURA));
    assert.notStrictEqual(patcher.fingerprintOf(CFG_SAKURA), patcher.fingerprintOf(CFG_STARS));
    console.log('ok 19 - fingerprintOf 包含 effect');
  }

  // ---------- 20. 动效：sakura 注入 FX 粒子 HTML + CSS ----------
  {
    makeSandbox();
    const r = patcher.applyPatch(APP_ROOT, CFG_SAKURA, log);
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    const html = read(HTML_PATH).toString();
    assert.ok(html.includes(patcher.FX_START) && html.includes(patcher.FX_END), 'html 应含 FX 标记');
    assert.ok(html.includes('bg-skin-fx--sakura'), 'html 应含 sakura 粒子容器');
    assert.strictEqual((html.match(/<i style=/g) || []).length, 18, 'sakura 应有 18 片花瓣');
    const css = read(CSS_PATH).toString();
    assert.ok(css.includes('bg-skin-sakura-fall'), 'css 应含樱花下落关键帧');
    assert.ok(css.includes('bg-skin-fx--sakura i'), 'css 应含花瓣选择器');
    assert.ok(css.includes('z-index: -1'), 'behind 动效层应在壁纸之上内容之下');
    assert.ok(css.includes('z-index: -2'), 'behind 壁纸层应在动效之下');
    console.log('ok 20 - sakura 动效注入（18 粒子 + CSS）');
  }

  // ---------- 21. 动效：stars 纯 CSS（body::before 零 DOM 粒子） ----------
  {
    patcher.restore(APP_ROOT, log);
    const r = patcher.applyPatch(APP_ROOT, CFG_STARS, log);
    assert.strictEqual(r.ok, true);
    const html = read(HTML_PATH).toString();
    assert.ok(!html.includes(patcher.FX_START), 'stars 不需要 FX HTML 块');
    assert.ok(!html.includes('<i style='), 'stars 不应有粒子 DOM');
    const css = read(CSS_PATH).toString();
    assert.ok(css.includes('body::before'), 'stars 应作用于 body::before 以确保真实渲染');
    assert.ok(css.includes('content: ""'), 'body::before 必须有 content 属性');
    assert.ok(css.includes('bg-skin-twinkle'), 'css 应含闪烁关键帧');
    assert.ok(css.includes('radial-gradient'), 'stars 应用径向渐变星点');
    console.log('ok 21 - stars 纯 CSS 星空（body::before 零 DOM 粒子）');
  }

  // ---------- 22. 动效：切换 effect 原地替换；none 时移除 FX ----------
  {
    patcher.restore(APP_ROOT, log);
    patcher.applyPatch(APP_ROOT, CFG_SAKURA, log);
    // 切到 rain：FX 块应被替换而非叠加
    const r = patcher.applyPatch(APP_ROOT, { ...CFG1, effect: 'rain' }, log);
    assert.strictEqual(r.ok, true);
    let html = read(HTML_PATH).toString();
    assert.strictEqual(html.split(patcher.FX_START).length - 1, 1, 'FX 块应只有一份');
    assert.ok(html.includes('bg-skin-fx--rain'), '应替换为 rain');
    assert.ok(!html.includes('bg-skin-fx--sakura'), '不应残留 sakura');
    // 切到 none：FX 块应被移除
    patcher.applyPatch(APP_ROOT, CFG1, log);
    html = read(HTML_PATH).toString();
    assert.ok(!html.includes(patcher.FX_START), 'effect=none 时应移除 FX 块');
    assert.ok(!html.includes('bg-skin-fx'), 'effect=none 时不应残留 fx 类名');
    const css = read(CSS_PATH).toString();
    assert.ok(!css.includes('bg-skin-sakura-fall'), 'effect=none 时 css 不应残留动效关键帧');
    console.log('ok 22 - effect 切换原地替换 / none 时清干净');
  }

  // ---------- 23. 动效：overlay 模式粒子层置顶 + 还原字节级一致 ----------
  {
    makeSandbox();
    const r = patcher.applyPatch(APP_ROOT, CFG_RAIN_O, log);
    assert.strictEqual(r.ok, true);
    const css = read(CSS_PATH).toString();
    assert.ok(css.includes('z-index: 99999'), 'overlay 动效层应置顶');
    assert.ok(css.includes('z-index: 99998'), 'overlay 壁纸层应低于动效');
    const html = read(HTML_PATH).toString();
    assert.ok(html.includes('bg-skin-fx--rain'), 'overlay rain 也应有粒子');
    patcher.restore(APP_ROOT, log);
    assert.strictEqual(read(HTML_PATH).toString(), ORIGINAL_HTML, '还原后 html 应字节级一致（FX 已剥离）');
    assert.ok(!read(CSS_PATH).toString().includes('bg-skin-fx'), '还原后 css 不应残留动效');
    console.log('ok 23 - overlay 动效置顶 + 还原干净');
  }

  // ---------- 24. overlay 模式支持 0.01 透明度下限 ----------
  {
    const overlayMinCss = patcher.buildInnerCss({ ...CFG1, mode: 'overlay', opacity: 0.01 });
    assert.ok(overlayMinCss.includes('opacity: 0.010'), 'overlay 模式应允许 0.01 透明度');
    const behindClampedCss = patcher.buildInnerCss({ ...CFG1, mode: 'behind', opacity: 0.005 });
    assert.ok(behindClampedCss.includes('opacity: 0.020'), 'behind 模式应钳制到 0.02');
    console.log('ok 24 - overlay 0.01 透明度下限校验');
  }

  // ---------- 25. 动效细节：交错相位 / 细雨斜落短周期 / reduced-motion ----------
  {
    makeSandbox();
    patcher.applyPatch(APP_ROOT, { ...CFG1, effect: 'rain' }, log);
    const html = read(HTML_PATH).toString();
    const delays = [...html.matchAll(/--delay:([^;"]+)/g)].map((m) => m[1]);
    assert.strictEqual(delays.length, 24, 'rain 应有 24 个独立延迟');
    assert.ok(new Set(delays).size > 10, '粒子应具备交错负相位延迟');
    const durations = [...html.matchAll(/--d:([0-9.]+)s/g)].map((m) => Number(m[1]));
    assert.ok(durations.every((d) => d > 0 && d < 3), `rain 周期应小于 3 秒: ${durations[0]}`);

    const css = read(CSS_PATH).toString();
    assert.ok(css.includes('rotate(10deg)'), 'rain 应包含微斜下落角度');
    assert.ok(css.includes('prefers-reduced-motion: reduce'), '应包含减弱动画无障碍媒体查询');
    assert.ok(css.includes('contain: strict'), '动效容器应声明 contain: strict 隔离合成层');
    assert.ok(css.includes('will-change: transform'), '粒子应声明 will-change: transform');
    assert.ok(!css.includes('filter: blur('), 'blur=0 时不应输出空滤镜 filter: blur(0px)');
    const blurCss = patcher.buildInnerCss({ ...CFG1, blur: 4 });
    assert.ok(blurCss.includes('filter: blur(4px)'), 'blur>0 时应输出对应 blur 滤镜');
    const starsCss = patcher.buildInnerCss(CFG_STARS);
    assert.ok(starsCss.includes('will-change: opacity'), 'stars 应声明 will-change: opacity');
    patcher.restore(APP_ROOT, log);
    console.log('ok 25 - 动效交错相位、细雨速度、GPU 合成提示与 blur(0) 省略');
  }

  // ---------- 26. sakura -> none 切换不留多余空行 ----------
  {
    makeSandbox();
    patcher.applyPatch(APP_ROOT, CFG1, log);
    const htmlBeforeFx = read(HTML_PATH).toString();
    patcher.applyPatch(APP_ROOT, CFG_SAKURA, log);
    patcher.applyPatch(APP_ROOT, CFG1, log);
    const htmlAfterNone = read(HTML_PATH).toString();
    assert.strictEqual(htmlAfterNone, htmlBeforeFx, '切回 none 后 html 应不残留空行');
    patcher.restore(APP_ROOT, log);
    console.log('ok 26 - sakura -> none 切换无空行残留');
  }

  // ---------- 27. src/presets.js：虚拟标识、旧版本自愈、时段边界 ----------
  {
    const extDir = path.join(__dirname, '..');
    const token = presets.toPresetToken('sakura');
    assert.strictEqual(token, 'preset:sakura');
    const resolved = presets.resolveImageEntry(token, extDir);
    assert.strictEqual(resolved, path.join(extDir, 'presets', 'images', 'sakura.jpg'));
    assert.ok(fs.existsSync(resolved), '内置 sakura 壁纸应真实存在');

    const legacyPath = 'C:\\Users\\old\\.vscode\\extensions\\bg-skin-0.5.0\\presets\\images\\starry.jpg';
    const healed = presets.resolveImageEntry(legacyPath, extDir);
    assert.strictEqual(healed, path.join(extDir, 'presets', 'images', 'starry.jpg'));
    assert.ok(presets.isSamePresetEntry('preset:starry', 'starry', extDir));
    assert.ok(presets.isSamePresetEntry(healed, 'starry', extDir));

    assert.strictEqual(presets.hourBucket(6), 'morning');
    assert.strictEqual(presets.hourBucket(11), 'day');
    assert.strictEqual(presets.hourBucket(17), 'evening');
    assert.strictEqual(presets.hourBucket(21), 'night');
    assert.strictEqual(presets.hourBucket(3), 'night');

    // 校验全部 6 张内置壁纸均为合法 1920×1080 JPEG（解析 SOF0/SOF2 帧头）
    function jpegSize(buf) {
      assert.ok(buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8, '必须以 JPEG SOI 魔数开头');
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const marker = buf[i + 1];
        if (marker === 0xd9 || marker === 0xda) break;
        const len = buf.readUInt16BE(i + 2);
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
      return null;
    }
    assert.strictEqual(presets.PRESETS.length, 6, '应内置 6 套精选预设');
    for (const p of presets.PRESETS) {
      const fp = presets.presetImagePath(p.file, extDir);
      assert.ok(fs.existsSync(fp), `预设壁纸缺失: ${p.file}`);
      const dim = jpegSize(fs.readFileSync(fp));
      assert.ok(dim && dim.w === 1920 && dim.h === 1080, `${p.file} 尺寸应为 1920x1080，实际: ${JSON.stringify(dim)}`);
    }
    assert.ok(fs.existsSync(path.join(extDir, 'presets', 'SOURCES.md')), '应包含壁纸来源许可清单 SOURCES.md');
    console.log('ok 27 - presets 虚拟路径、升级自愈、时段边界与 1920x1080 JPEG 校验');
  }

  // ---------- 28. src/discover.js：跨平台候选路径 ----------
  {
    const win = discover.candidateBasesFor('win32', {
      LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local',
      ProgramFiles: 'C:\\Program Files',
    });
    assert.ok(win.some((p) => p.includes('Microsoft VS Code')));
    assert.ok(win.some((p) => p.includes('Cursor')));

    const mac = discover.candidateBasesFor('darwin', {}, '/Users/u');
    assert.ok(mac.some((p) => p.includes('Visual Studio Code.app')));
    assert.ok(mac.some((p) => p.includes('VSCodium.app')));

    const linux = discover.candidateBasesFor('linux', {}, '/home/u');
    assert.ok(linux.includes('/usr/share/code'));
    assert.ok(linux.includes('/usr/share/codium'));
    console.log('ok 28 - discover 跨平台与多编辑器扫描路径');
  }

  // ---------- 29. src/centerPanel.js：壁纸中心 HTML/CSP 冒烟 ----------
  {
    const html = centerPanel.renderShellHtml('vscode-webview://unit-test', 'testnonce123');
    assert.ok(html.includes("default-src 'none'"), 'Webview 必须带严格 CSP');
    assert.ok(html.includes("script-src 'nonce-testnonce123'"), 'CSP 必须包含 script nonce');
    assert.ok(html.includes('vscode-webview://unit-test'), 'CSP img-src 应包含 cspSource');
    assert.ok(!/\sonclick\s*=|\sonchange\s*=/i.test(html), '不得使用内联事件属性');
    assert.ok(html.includes('.preview-fx--stars') && html.includes('.preview-fx--sakura'), '应包含预览动效样式');
    console.log('ok 29 - centerPanel 壁纸中心 HTML 与 CSP 校验');
  }

  // ---------- 30. 桌宠：像素图、小蓝鲸 SVG、全情绪、安全性 ----------
  {
    for (const [shape, rows] of Object.entries(pet.SPRITES)) {
      assert.ok(rows.every((r) => r.length === 16), `${shape} 像素行必须全部 16 列`);
    }
    assert.strictEqual(pet.normalizePetType('nope'), 'blueWhale', '默认形象应是小蓝鲸');
    for (const typeId of Object.keys(pet.PET_TYPES)) {
      for (const mood of pet.MOODS) {
        const svg = pet.buildPetSvg(typeId, mood);
        assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), `${typeId}/${mood} 应为完整 svg`);
        assert.ok(!/<script|onload=|onclick=|href=/i.test(svg), `${typeId}/${mood} 不得含脚本或外链`);
        assert.ok(svg.includes(`mood-${mood}`), '应带情绪 class');
      }
    }
    const happy = pet.buildPetSvg('blueWhale', 'happy');
    const sleep = pet.buildPetSvg('blueWhale', 'sleep');
    assert.notStrictEqual(happy, sleep, '不同情绪应产生不同图像');
    assert.ok(happy.includes('class="spout"') && happy.includes('whale-tail'), '小蓝鲸应有喷水与摆尾结构');
    console.log('ok 30 - 桌宠 SVG（小蓝鲸 + 像素猫狗，全情绪，无脚本）');
  }

  // ---------- 31. 桌宠：台词、深夜提醒、注入 rng 可复现 ----------
  {
    assert.strictEqual(pet.pickLine('saved', 'blueWhale', () => 0), pet.LINES.saved[0].replace(/\{s\}/g, '噗'));
    assert.ok(!/\{s\}/.test(pet.pickLine('pet', 'shiba', () => 0.99)), '台词占位符必须被替换');
    assert.ok(pet.pickLine('error', 'grayCat', () => 0.5).length > 0);
    assert.strictEqual(pet.pickLine('no-such-kind', 'shiba'), '');
    assert.ok(pet.nightLine(2).includes('2'), '凌晨应带小时数提醒');
    assert.ok(pet.nightLine(23), '23 点应预警');
    assert.strictEqual(pet.nightLine(14), null, '白天不提醒');
    console.log('ok 31 - 桌宠台词 / 深夜提醒');
  }

  // ---------- 32. 桌宠页面：CSP / nonce / 无内联事件 ----------
  {
    const html = pet.renderPetHtml('vscode-webview://x', 'nonce-abc');
    assert.ok(html.includes("default-src 'none'") && html.includes("script-src 'nonce-nonce-abc'"));
    assert.ok(!/\sonclick\s*=|\sonchange\s*=/i.test(html), '不得使用内联事件');
    assert.ok(html.includes('prefers-reduced-motion'), '应支持减弱动画');
    assert.ok(html.includes('overflow-x: hidden'), '窄侧栏应防止横向滚动条');
    assert.ok(html.includes('box-sizing: border-box'), '应声明 border-box');
    assert.ok(html.includes('#0e639c'), '主按钮应有 fallback 色');
    assert.ok(html.includes('id="btnSwitch"'), '应提供切换形象按钮');
    assert.ok(html.includes('lastSvg'), '桌宠 SVG 应缓存防重复解析打断动画');
    assert.ok(html.includes('wasPomoActive'), '桌宠空闲时应跳过每秒无效 DOM 写入');
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    assert.strictEqual(pkg.publisher, 'sdh0219', 'publisher 应为正式名 sdh0219');
    assert.strictEqual(pkg.icon, 'media/icon.png', 'package.json 应声明图标');
    const iconBuf = fs.readFileSync(path.join(__dirname, '..', 'media', 'icon.png'));
    assert.ok(iconBuf[0] === 0x89 && iconBuf[1] === 0x50 && iconBuf[2] === 0x4e && iconBuf[3] === 0x47, 'media/icon.png 应为合法 PNG');
    assert.ok(pkg.contributes.commands.some((c) => c.command === 'bgSkin.petToggle'), '应声明 bgSkin.petToggle 命令');
    assert.strictEqual(pkg.contributes.configuration.properties['bgSkin.pet.enabled'].default, false, '桌宠默认应关闭');
    assert.ok(pkg.contributes.views.explorer.some((v) => v.id === 'bgSkin.pet'), 'package.json 应声明桌宠视图');
    assert.ok(pkg.contributes.configuration.properties['bgSkin.pet.type'].enum.includes('blueWhale'));
    assert.ok(!('bgSkin.pet.enabled' in (pkg.contributes.configuration.properties['bgSkin.timePresets'].properties)), 'timePresets 不应混入桌宠配置');
    const centerTpl = require('../src/centerTemplate');
    const centerHtml = centerTpl.renderShellHtml('vscode-webview://t', 'n');
    assert.strictEqual(centerPanel.renderShellHtml('vscode-webview://t', 'n'), centerHtml);
    assert.ok(centerHtml.includes('id="btnTogglePet"'), '壁纸中心顶栏应含桌宠开关按钮');
    assert.ok(centerHtml.includes('lastRenderedEffect'), '壁纸中心拖动滑块不得重置动效 DOM');
    assert.ok(centerHtml.includes('loadMoreGallery'), '大图库应支持按页按需加载');
    console.log('ok 32 - 桌宠页面 CSP、图标、默认关闭、开关与性能护栏校验');
  }

  // 清理
  fs.rmSync(SANDBOX, { recursive: true, force: true });
  console.log('\n全部沙箱测试通过 ✔');
}

let failed = false;
try {
  run();
} catch (err) {
  failed = true;
  console.error('\n测试失败:');
  console.error(err && err.stack);
}
process.exit(failed ? 1 : 0);
