# Changelog

## 1.1.0 (2026-12-19)

第二代首个对外正式版：VS Code 编辑器背景插件（壁纸中心 + 6 套无水印高清预设 + 可选小蓝鲸桌宠）：

- **定位与开关**：明确聚焦 VS Code 编辑器背景插件，内置可选小蓝鲸桌宠默认关闭（`bgSkin.pet.enabled: false`），新增 `bgSkin.petToggle` 命令及壁纸中心顶栏「🐳 开启桌宠 / 关闭桌宠」按钮，关闭态下全部事件监听静默跳过
- **对外门面与工程化**：正式 `publisher: sdh0219`、新增 `256×256` 原创小蓝鲸图标 `media/icon.png`、README 首屏预览图（`docs/preview-center.png` / `docs/preview-pet.png`）、GitHub Actions CI（`.github/workflows/ci.yml`）；拆分 `src/centerTemplate.js` 精简 `src/centerPanel.js`
- 资源管理器侧边栏新增桌宠视图（官方 Webview 视图 API，不改核心文件、不注入脚本）
- 原创矢量小蓝鲸（渐变、高光、眼睛眼皮动画、摆尾、开心时喷水），另附橘猫 / 灰猫 / 柴犬像素造型
- 情绪联动：保存文件→开心；报错出现→担心、报错清零→庆祝；任务成功/失败；久不操作→睡着；深夜提醒休息
- 番茄钟（25 专注 + 5 休息）与今日保存次数/专注分钟统计；点击宠物互动
- 新增命令：`bgSkin.petShow` / `bgSkin.petPomodoro` / `bgSkin.petChoose`；设置：`bgSkin.pet.enabled / type / name / reminders`
- 只修改桌宠设置时不再触发壁纸补丁同步；沙箱测试扩至 32 项
- 全部 6 套内置壁纸焕新为 1920×1080 CC0 / NASA Public Domain 高清无水印摄影（彻底移除旧图水印，来源与许可清单见 `presets/SOURCES.md`）
- 细节修复：壁纸中心 Webview 消息处理串行排队（防连点配置竞态）、顶部增加「🐳 开启/关闭桌宠」动态开关、关闭背景态点一键应用预设自动重新启用、检测旧发布者版本 `bg-skin-dev.bg-skin` 冲突并引导卸载；桌宠保存空文本不再误清已有气泡、初始化时读取工作区存量报错避免误报、视图销毁时释放监听器、窄侧栏防横向滚动并补齐「切换形象」按钮；快捷菜单补齐 `bgSkin.petChoose`
- 流畅度优化：`blur=0` 省略全屏 `filter: blur(0px)` 空滤镜、动效层增加 `contain: strict` / `will-change` GPU 合成隔离、拖动滑块不重置预览动效粒子、超大本地图库按 120 张分页下发、桌宠 SVG 未变化不重建节点（不打断呼吸/摆尾动画）、空闲时跳过每秒无效 DOM 写入、打字热路径缓存桌宠配置零额外 `getConfiguration` 调用

## 1.0.0 (2026-12-18)

第二代产品发布：可视化壁纸中心 + 动态皮肤 + 全面架构升级：

- **可视化壁纸中心**：新增 Webview 面板（`bgSkin.openCenter`），提供实时编辑器预览舞台（含明暗预览底色、实时 CSS 动效）、精选二次元预设馆卡片、我的本地图库缩略图网格与智能换肤可视化配置；状态栏入口升级为「壁纸中心」
- **动态皮肤修复与增强**：
  - 修复 `stars`（星空闪烁）缺少 DOM 容器导致不渲染的 Bug，改用 `body::before` 实现真正的零 DOM 粒子闪烁
  - 为 `sakura` / `rain` 粒子增加独立交错相位延迟，优化 `rain` 为 10° 微斜快速下落（0.9~1.7s）
  - 增加 `prefers-reduced-motion` 无障碍支持；切换回 `none` 时同步清理空行
- **稳定性与工程修复**：
  - 新增 `src/presets.js`、`src/config.js`、`src/centerPanel.js` 模块拆分
  - 预设改用 `preset:<id>` 虚拟标识存储（兼容自动修复老版本失效绝对路径），升级扩展后预设壁纸不再丢失
  - 修复 `overlay` 模式下菜单调透明度误改 `opacity` 的问题，并放开 `overlay` 模式 `0.01` 透明度下限
  - 修复 `log()` 多参数丢失、启动同步时序冲突、`rotateOnStartup` 未避让主题联动等问题
  - 新增 `onDidChangeConfiguration` 监听，直接修改 `settings.json` 后自动防抖同步补丁
  - `src/discover.js` 与错误提示支持 Windows / macOS / Linux 及 Insiders / VSCodium / Cursor
  - 沙箱测试扩至 29 项（含壁纸中心 HTML/CSP、跨平台发现、预设虚拟路径自愈、动效相位与 `0.01` 透明度验证）

## 0.5.1 (2026-09-15)

自动换肤不再打扰：

- 时段/主题自动换肤改为静默应用：不再弹「需要重新加载窗口」对话框，改为状态栏 5 秒提示
- 手动开关主题/时段联动时仍保留重载提示（用户主动操作给明确反馈）
- 启动同步、主题切换监听、定时器路径均走静默分支

## 0.5.0 (2026-09-15)

按时段自动换肤：

- 新增 `bgSkin.autoPresetByTime` + `bgSkin.timePresets`（早晨/白天/傍晚/深夜）
- 默认：早晨 forest、白天 sakura、傍晚 room、深夜 starry
- 新增命令 `bgSkin.toggleTimePreset`；每 5 分钟检查一次时段边界
- 自动换肤优先级：时段联动 > 主题联动；时段开启时启动轮换不覆盖预设

## 0.4.0 (2026-09-15)

主题联动与随机预设：

- 新增 `bgSkin.autoPresetByTheme`：切换 VS Code 亮/暗主题时自动换预设皮肤
- 新增 `bgSkin.lightPreset` / `bgSkin.darkPreset`（默认 sakura / starry）
- 新增命令 `bgSkin.randomPreset`「随机换一套预设」
- 新增命令 `bgSkin.toggleThemePreset`「按亮/暗主题自动换肤」
- 监听 `onDidChangeActiveColorTheme`，启动时也会按当前主题对齐

## 0.3.0 (2026-09-15)

二次元预设皮肤：

- 内置 6 套原创动漫壁纸（森林/赛博/书桌/樱花/星空/星云），随扩展安装
- 新增命令 `bgSkin.applyPreset`「预设皮肤（二次元）」：一键套用图片 + 透明度/模糊/位置/模式
- 状态栏菜单首项加入预设入口
- 壁纸为 JPEG 压缩，整包体积仍约数十 KB 级别安装包 + 预设图

## 0.2.2 (2026-09-15)

图库与 overlay 体验：

- 新增 `bgSkin.imageFolder`：指定图库文件夹后，「随机切换」自动扫描文件夹
- 新增 `bgSkin.rotateOnStartup`：每次启动从图库随机换一张（换图后需重载窗口）
- 新增命令 `bgSkin.selectFolder`「选择图库文件夹」
- 新增 `bgSkin.overlayOpacity`：overlay 覆盖层独立透明度（默认 0.08），不再与 behind 共用 opacity
- 启动指纹按模式取对应透明度，避免 behind/overlay 切换后误判无需重载

## 0.2.1 (2026-09-15)

稳定性加固 + 可用性：

- meta 记录 `originalChecksum`（备份时机 product.json 原厂值）；还原时优先写回，不再依赖已污染的存量哈希反推算法
- 首次改写及 VS Code 升级时备份 `product.json`；剥离还原且 meta 缺失时从该备份整份恢复校验和
- CSP 改用独立标记 `<!-- bg-skin-csp-start -->`：上游自带 `img-src file:` 时不插入、还原不误删；`isPatched` 不再把上游 `file:` 当成我方痕迹
- 卸载钩子：校验 persist 路径、清理 `~/.bg-skin.json` 与 product.json 残留备份
- `discover.js` 移除开发机硬编码路径，改用 `ProgramFiles` 环境变量并去重
- 识别 EPERM/EACCES：系统级安装时提示以管理员运行一次 VS Code，不再只显示笼统失败
- 启动同步/应用前检查背景图是否仍存在，缺失时明确提示重新选图
- 沙箱测试扩至 18 项（新增：剥离还原校验和回原厂、上游 file: 不误伤、极端丢失不猜测、meta 原厂值优先）

## 0.2.0 (2026-09-14)

- 版本兼容加固：校验和算法自动探测（sha256/sha1 世代）+ 元数据记忆兜底，识别不了则跳过重写并提示（绝不写错格式触发"安装损坏"）
- 注入目标目录扫描兜底（核心文件改名/布局漂移时仍可注入）
- 新增 overlay 覆盖层背景模式：不依赖 VS Code 内部类名，behind 模式因 DOM 变更失效时的保底（命令 + `bgSkin.mode` 设置）
- 卸载钩子可靠化：运行期持久化 appRoot 到 `~/.bg-skin.json`，自定义安装路径的用户卸载后也能自动还原
- 新增命令 `bgSkin.mode`；README 增加版本兼容策略与手动救援章节
- 沙箱测试扩至 15 项

## 0.1.0 (2026-09-13)

- 首个 MVP：选图（可多选）/ 透明度 / 模糊 / 位置 / 状态栏菜单
- 工程化：校验和重写、升级自动重打补丁、卸载还原、版本探测与失败提示
