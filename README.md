# bg-skin — VS Code 编辑器背景插件

主打**稳定与可还原**的 VS Code 编辑器背景扩展插件：内置可视化「壁纸中心」、6 套 1920×1080 CC0 / NASA 无水印高清摄影预设、本地图库管理与纯 CSS 动效（樱花/星空/细雨）；另内置**可选小蓝鲸桌宠**（**默认关闭**，支持命令面板或壁纸中心顶栏一键开启/关闭，不改核心文件）。

> **English** | A rock-solid VS Code editor background plugin with a visual Wallpaper Center, 6 watermark-free 1080p presets, CSS-only dynamic effects (sakura / stars / rain), automatic checksum fixing, upgrade re-patching, and clean uninstall restoration. Also includes an optional toggleable blue whale sidebar pet (off by default).

<p align="center">
  <img src="docs/preview-center.png" alt="bg-skin 壁纸中心预览" width="760" />
</p>
<p align="center">
  <img src="docs/preview-pet.png" alt="可选小蓝鲸桌宠预览（默认关闭）" width="280" />
</p>

## 📥 安装

- **普通用户（免构建）**：到 [Releases](https://github.com/sdh0219/bg-skin/releases) 下载 `.vsix` 安装包，保姆级图文教程见 **[INSTALL.md](INSTALL.md)**。
- **开发者**：见下方"安装（开发阶段）"。

### 版本代际说明

| 代际 | 版本 / 分支 | 定位与核心特点 |
| --- | --- | --- |
| **第一代（经典轻量版）** | `v0.2.0` / `v0.5.1`（`release/v0.x`） | 轻量命令菜单路线：`v0.2.0`（23 KB 纯净无内置图）；`v0.5.1` 含 6 套内置预设、图库轮换与主题/时段静默换肤 |
| **第二代（壁纸中心版）** | `v1.1.0+`（`main`） | 第二代首个对外正式版：聚焦「VS Code 编辑器背景插件」，内置可视化壁纸中心、6 套 1080p 无水印预设、纯 CSS 动态皮肤与全平台加固；附可选小蓝鲸桌宠（默认关闭，一键开关） |

## 工作原理与安全设计

VS Code 没有官方的背景 API，本扩展采用社区通行方案：向安装目录的 workbench 样式文件注入一小段 CSS。为此它做了四件别人容易漏掉的工程事：

1. **校验和**：打补丁后自动重写 `product.json` 的 `checksums`（sha256），VS Code 不会再弹"安装似乎已损坏"。
2. **升级自愈**：VS Code 每次升级会覆盖补丁。扩展启动时检测注入标记丢失即自动重新注入。
3. **卸载还原**：首次改动前先备份原文件（`*.bg-skin-backup` + 元数据）。卸载时通过 `vscode:uninstall` 钩子自动还原；`deactivate` 里有兜底检测；也可随时手动执行 `bg-skin: 恢复原状`。
4. **版本兼容**：注入点按优先级探测（`workbench.desktop.main.css` → 旧版 `workbench.html`），找不到时明确报错，绝不静默失败。

所有操作都会记录到输出面板的 **bg-skin** 通道（含每个备份文件的绝对路径，出问题可手动救）。

## 命令（Ctrl+Shift+P）

点击右下角状态栏 **`壁纸中心`** 按钮可直接打开可视化面板，也可通过命令面板调用：

| 命令 | 说明 |
| --- | --- |
| `bg-skin: 打开壁纸中心` | 打开 Webview 可视化壁纸中心（实时预览 / 预设馆 / 本地图库 / 智能换肤） |
| `bg-skin: 开启 / 关闭桌宠` | 一键开启或关闭可选的小蓝鲸桌宠（默认关闭；开启后见左侧资源管理器） |
| `bg-skin: 显示桌宠` | 展开并聚焦侧边栏桌宠（若当前关闭会自动开启） |
| `bg-skin: 桌宠：开始 / 结束番茄钟` | 25 分钟专注 + 5 分钟休息，宠物陪你倒计时 |
| `bg-skin: 桌宠：切换形象` | 小蓝鲸 / 橘猫 / 灰猫 / 柴犬 |
| `bg-skin: 精选预设壁纸（高清无水印 16:9）` | 内置 6 套 CC0 / NASA Public Domain 高清无水印 1920×1080 摄影壁纸 + 推荐动效/参数，一键套用（来源见 `presets/SOURCES.md`） |
| `bg-skin: 随机换一套预设` | 从内置预设里随机换 |
| `bg-skin: 按亮/暗主题自动换肤` | 亮色→樱花，暗色→星空（可在设置里改） |
| `bg-skin: 按时段自动换肤（早/午/晚/夜）` | 早森林 / 午樱花 / 晚书桌 / 夜星空 |
| `bg-skin: 选择背景动效（樱花/星空/细雨）` | 纯 CSS 动效：樱花飘落 / 星空闪烁 / 细雨蒙蒙 |
| `bg-skin: 背景设置菜单` | 快捷命令菜单 |
| `bg-skin: 选择图库文件夹（随机轮换）` | 指定文件夹，后续随机从这里换图 |
| `bg-skin: 选择背景图（可多选）` | 文件选择器选图，当前显示第一张 |
| `bg-skin: 随机切换背景图` | 从图库/已选图片中随机轮换 |
| `bg-skin: 调整背景透明度` | 0.02~1，越大越明显，建议 0.1~0.25 |
| `bg-skin: 调整背景模糊` | 毛玻璃效果（px） |
| `bg-skin: 调整背景位置/尺寸` | cover / contain / center |
| `bg-skin: 切换背景模式（底层/覆盖层）` | 见下方"版本兼容策略" |
| `bg-skin: 开启 / 关闭背景` | 关闭即还原核心文件 |
| `bg-skin: 恢复原状` | 一键还原所有被修改的文件（卸载前建议先执行） |

## 设置（settings.json）

```jsonc
{
  "bgSkin.enabled": true,
  "bgSkin.images": ["preset:sakura"],       // 支持本地绝对路径或内置 preset:<id>
  "bgSkin.imageFolder": "D:/图库",          // 可选：图库文件夹，随机轮换从这里扫
  "bgSkin.rotateOnStartup": false,          // 可选：启动时自动换一张
  "bgSkin.opacity": 0.18,                   // behind 模式
  "bgSkin.overlayOpacity": 0.08,            // overlay 模式专用，建议更低
  "bgSkin.autoPresetByTheme": false,        // 可选：亮/暗主题自动换预设
  "bgSkin.lightPreset": "sakura",
  "bgSkin.darkPreset": "starry",
  "bgSkin.autoPresetByTime": false,         // 可选：按时段自动换（优先于主题）
  "bgSkin.timePresets": {                   // morning/day/evening/night
    "morning": "forest", "day": "sakura",
    "evening": "room", "night": "starry"
  },
  "bgSkin.blur": 0,
  "bgSkin.position": "cover",
  "bgSkin.mode": "behind",
  "bgSkin.effect": "none",                  // none | sakura | stars | rain（纯 CSS 动效）
  "bgSkin.pet.enabled": false,              // 侧边栏可选桌宠开关（默认关闭，一键开启/关闭）
  "bgSkin.pet.type": "blueWhale",           // blueWhale | orangeCat | grayCat | shiba
  "bgSkin.pet.name": "小蓝",
  "bgSkin.pet.reminders": true              // 深夜/喝水等主动提醒
}
```

改完设置需要**重载窗口**生效（扩展会弹提示按钮，一键重载）。

## 版本兼容策略（"VS Code 升级后还有效吗？"）

本扩展按纵深防御设计，任何一层失效都有下一层兜底：

1. **升级自愈**：VS Code 升级覆盖核心文件后，注入标记丢失，扩展下次启动自动重新打补丁。
2. **注入目标扫描**：优先认已知文件名（`workbench.desktop.main.css`），找不到就扫描目录取主样式包；老版本的 `workbench.html` 内联路径同样按优先级 + 目录扫描兜底。
3. **校验和算法自动探测**：新版本是 sha256、老版本是 sha1 世代，扩展在备份时机（文件必为原版）反推本机算法并记入元数据；还原时即使存量校验和已是自己重写过的值也能正确回归原厂。完全识别不了时跳过重写并提示用 `lehni.vscode-fix-checksums` 修复，**绝不猜格式乱写**。
4. **双模式保底**：
   - `behind`（默认）：图在编辑器内容下方透出，效果最佳，依赖 VS Code 内部 CSS 类名；
   - `overlay`：低透明度覆盖整窗的"水印"模式，**不依赖任何内部类名**——即使未来 VS Code 改了 DOM 结构导致 behind 看不到图，切到 overlay 依然有效。

边界说明：如果 VS Code 大改到连 CSS 都无法注入（如核心文件位置彻底重构），需要扩展发新版本跟进——这是一切同类扩展的共同边界。但下一条保证没有例外：

## "随时回到默认背景"的保证

任何情况下你都不会被锁死在壁纸状态，共五条退路：

1. 命令 `bg-skin: 开启 / 关闭背景`（或状态栏菜单里的"恢复原状"）；
2. 设置 `bgSkin.enabled: false`，下次启动自动还原；
3. 卸载扩展时 `vscode:uninstall` 钩子自动还原（含自定义安装路径，运行期已记录位置）；
4. `deactivate` 兜底检测；
5. **手动救援**（扩展彻底进不去时的终极手段）：所有备份与被改文件同目录、后缀 `.bg-skin-backup`，把备份复制/改名回原文件名即可回到原厂状态，再把 `product.json` 里对应键删掉或用 fix-checksums 修复。

每次改动核心文件的备份绝对路径都会打印到输出面板（Output → bg-skin），出问题可按图索骥。

## 安装（开发阶段）

```
npm i -g @vscode/vsce
vsce package          # 生成 bg-skin-1.1.0.vsix
code --install-extension bg-skin-1.1.0.vsix
```

调试：F5 启动 Extension Development Host（宿主与正式版共用同一份核心文件，补丁行为完全一致）。

## 开发

```
npm test                        # 沙箱测试：全流程验证补丁引擎，不碰真实 VS Code
node scripts/inspect-vscode.js  # 只读体检本机安装（版本/注入点/校验和格式/CSP）
node scripts/apply-dev.js status|apply|restore   # CLI 直接操作（开发与救援用）
```

技术要点（新版本 VS Code 实测，1.119.1）：

- 注入目标：`resources/app/out/vs/workbench/workbench.desktop.main.css`（尾部追加标记块）；CSP 放行需改 `out/vs/code/electron-browser/workbench/workbench.html` 的 `img-src` 增加 `file:`。
- 校验和：`product.json → checksums`，键为相对 `out/` 的 POSIX 路径；算法按版本自动探测（1.119 实测 sha256-base64-去尾`=`，旧版为 sha1 世代）。
- 背景层：`body::after`（behind 模式壁纸 `z-index: -2` 在内容之下并透明化容器；overlay 模式 `z-index: 99998` 置顶水印），标签页、标题栏、弹窗在 behind 模式下保留原配色保证可读性。
- 动效层：纯 CSS keyframes（零脚本注入）。`stars` 通过 `body::before` 径向渐变星点 + 透明度呼吸实现零 DOM 粒子；`sakura` / `rain` 在 `workbench.html` 注入少量 `pointer-events: none` 粒子元素（含相位交错与 `prefers-reduced-motion` 支持）。behind 模式动效 `z-index: -1`（壁纸之上、内容之下），overlay 模式 `99999`。

## Roadmap

- [x] MVP：选图（多选）/ 透明度 / 模糊 / 位置 / 状态栏 / 升级自愈 / 卸载还原
- [x] 图库文件夹轮换
- [x] overlay 独立透明度
- [x] 预设"皮肤"（6 套 1920×1080 CC0 / NASA 高清无水印摄影壁纸 + 参数一键应用）
- [x] 动态皮肤（纯 CSS 动效：樱花飘落 / 星空闪烁 / 细雨蒙蒙）
- [x] 可视化壁纸中心（Webview 实时编辑器预览 + 预设馆 + 本地图库网格 + 智能换肤面板）
- [x] 原创小蓝鲸桌宠（侧边栏情绪互动 + 番茄钟 25+5 + 今日统计 + 像素猫狗备选造型）
- [ ] 状态栏右键菜单
- [ ] 中英双语 README + 市场截图

## 已知限制

- 每次修改设置需重载窗口（核心文件注入方案的固有代价，同类扩展均如此）。
- 需要对 VS Code 安装目录的写权限；系统级安装（Program Files）可能需要管理员运行一次。
- 图片被移动/删除后背景会消失（扩展会警告），重新选择即可。

## License

MIT
