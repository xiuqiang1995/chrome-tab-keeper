# Tab Keeper

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-green.svg)](manifest.json)

**Tab Keeper** 是一款零构建、纯原生、本地优先的 Chrome Manifest V3 垂直标签管理扩展。融合 Arc 风格的左侧可缩抽屉体验与 Chrome 原生 Side Panel，在不打断网页排版的前提下提供 Favorites 高频大图标宫格、Pinned 休眠与原址复位、Today 一键清空撤销、以及 `Cmd+K` 快捷命令条。

## 核心特性

- **双模融合架构（Route C）**
  - **常规网页**：以封闭 Shadow DOM（`mode: "closed"`）挂载左侧 **Overlay 零重排浮层**，完全隔绝宿主网页样式且不挤压页面内容。
  - **受保护页面**：在 `chrome://`、`chrome-extension://`、Chrome Web Store 等浏览器限制脚本注入的页面，自动回退至 **Chrome 原生 Side Panel**。
  - **实时状态同步**：后台 Service Worker 通过长连接 Port Hub 在抽屉与原生侧栏之间实时同步状态，`chrome.storage.local` 始终锁定 `TRUSTED_CONTEXTS`，绝不向网页上下文降级存储权限。
- **顶区 Favorites 高频大图标宫格**
  - 4 列、44px 圆角方格、零文字噪音、常驻吸顶不随下方列表滚动。
  - 底部状态指示点清晰区分「已打开 / 当前活跃 / 休眠」，点击秒切或秒唤醒；48px 窄轨顶部同步展示。
  - 支持右键菜单、跨区拖入与宫格内拖拽排序，自动持久化并双模同步。
- **Pinned 休眠不删 + 一键 `↺` 复位原固定 URL**
  - 点击 Pinned 固定页关闭 `×`（或关闭浏览器标签）时，仅关闭底层 Chrome 标签释放内存，条目变灰进入「休眠（Sleeping）」态并保留在原位或原文件夹中，单击秒唤醒恢复。
  - 自动记录每个固定标签的原始固定地址（`pinnedUrl`）；当在固定页内跳转子路径后，悬停出现紫色 `↺` 按钮，一键复位回到原固定 URL。
  - 保留真正的「取消固定 / 移出 Pinned」菜单项，支持多级嵌套文件夹分类、拖拽混排与原位解散；Favorites 与 Pinned 标签同步归入可折叠的 Chrome 原生「固定」标签组，保持顶部标签栏清爽。
- **Today 一键 Clear + 5 秒可撤销 Toast**
  - Today 顶部提供一键 `Clear` 扫帚按钮，清理当前窗口的非固定/非 Favorites 临时标签页。
  - 清空后底部平滑弹出 5 秒倒计时可撤销 Toast，5 秒内一键完整恢复全部被清空标签页与原始顺序。
  - 同时保留可选的定时闲置自动归档（**默认关闭**，1–720 小时可配，保存先于关闭，保护当前/固定/发声/加载/无痕页面）。
- **Demo 级左缘手感 + `Cmd+K` 快捷命令条**
  - **4px 视觉条 + 14px 不可见左缘热区（默认）**：采用被动指针监测，好碰零漏触且**绝不阻挡网页左侧正常点击**，内置 **120ms 防误触 Hover Peek** 与 GPU 合成位移/透明度丝滑过渡动画。
  - **48px 图标窄轨（可一键切换）**：常驻极简图标栏，顶部直接点击 Favorites 或悬停 Peek 展开。
  - **`Cmd+K` / `Ctrl+K` 快捷命令条**：支持实时模糊搜索全部打开标签、休眠 Pinned、Favorites、文件夹与高频命令（切形态、Clear Today、新建文件夹、固定当前页等），全键盘 `↑/↓/Enter/Esc` 操控。
- **本地 JSON 备份与无损升级**
  - 支持一键导出 / 导入 JSON 备份（含 Favorites、文件夹、原固定 URL、自定义名称、归档与设置）。
  - 从 `1.2.0 / 1.3.0 / 1.4.0 / 1.4.1 / 1.4.2` 原位升级至 `1.4.3` 自动完成无损数据迁移。

## 架构概览

```text
┌────────────────────────────────────────────────────────────────────┐
│                     Chrome Service Worker (MV3)                    │
│  background.js  ──▶  router.js (Port Hub & Route C 智能路由)        │
│                          │                                         │
│                          ▼                                         │
│       engine.js + core.js (Favorites / 休眠复位 / 撤销清空 / 迁移)   │
│                          │                                         │
│                          ▼                                         │
│         chrome.storage.local (严格 TRUSTED_CONTEXTS)               │
└───────────────┬────────────────────────────────┬───────────────────┘
                │ Port: tab-keeper-ui (实时广播)  │
                ▼                                ▼
┌──────────────────────────────────┐  ┌──────────────────────────────┐
│  常规网页 (http:// / https://)    │  │  受保护页 (chrome:// 等)      │
│  content.js                      │  │  sidepanel.html / .js        │
│  └─ Closed Shadow DOM Overlay    │  │  └─ Chrome 原生 Side Panel   │
│     ├─ 14px热区 / 4px视觉条 Peek │  │     └─ 自动回退提示条        │
│     ├─ 48px 图标窄轨              │  │                              │
│     ├─ Cmd+K 居中命令条           │  │     └─ Cmd+K 命令条          │
│     └─ 共享 ui/panel-view.js     │  │     └─ 共享 ui/panel-view.js │
└──────────────────────────────────┘  └──────────────────────────────┘
```

## 安装与原位升级

无需 Node 构建或打包工具，仓库根目录（或 Release 解压目录）可直接加载：

### 全新安装
1. 克隆仓库或下载 Release 压缩包并解压：
   ```bash
   git clone https://github.com/xqql-ai/chrome-tab-keeper.git
   ```
2. 在 Chrome（121 及以上版本）地址栏打开 `chrome://extensions`。
3. 开启右上角 **「开发者模式」**。
4. 点击 **「加载已解压的扩展程序」**，选择包含 `manifest.json` 的目录。
5. 点击工具栏扩展图标，鼠标轻触屏幕左缘（14px 热区），或按 `Option+S`（Windows/Linux 为 `Alt+S`）呼出左侧抽屉；按 `Cmd+K`（Windows/Linux 为 `Ctrl+K`）打开快捷命令条。

### 从旧版本原位升级
1. 覆盖原解压目录文件（或拉取最新代码）。
2. 打开 `chrome://extensions`，在原有 **「Tab Keeper」** 卡片上点击 **「重新加载」**（无需移除旧扩展）。
3. 核对版本号为 **1.4.3**，刷新已打开的普通网页即可生效；原有固定标签、文件夹、自定义名称、归档和设置均自动无损迁移保留。

> 注意：在扩展管理页点击「移除」会清空 Chrome 为该扩展保存的本地数据；如需重装或迁移设备，请先在「设置 → 本地备份与恢复」中导出 JSON 备份。

## 快捷键说明

| 快捷键 | 作用范围 | 功能 |
| --- | --- | --- |
| `Cmd+K` / `Ctrl+K` | 常规网页 / 抽屉 / 侧栏 | 打开快捷命令条（模糊搜索标签、休眠 Pinned、Favorites、文件夹与命令） |
| `Option+S` / `Alt+S` | 全局 / 常规网页 | 展开 / 收起左侧抽屉（受保护页打开原生侧栏） |
| `Cmd+Shift+Y` / `Ctrl+Shift+Y` | 全局 | 固定 / 取消固定当前标签 |
| `/` | 抽屉 / 侧栏内 | 聚焦顶栏过滤框（搜索标签、文件夹与归档） |
| `Cmd+D` / `Ctrl+D` 或 `P` | 抽屉 / 侧栏内 | 固定 / 取消固定当前选中标签 |
| `F2` / `Enter` / 双击 | 抽屉 / 侧栏内 | 行内重命名标签或文件夹 |
| `Esc` | 抽屉 / 侧栏内 | 关闭命令条 / 取消编辑 / 关闭菜单 / 清空搜索或收起抽屉 |

可在 `chrome://extensions/shortcuts` 中自定义全局快捷键。

## 权限与隐私说明

本扩展坚持 **最小权限** 与 **完全本地运行** 原则（无云端账号、无埋点统计、无第三方远程请求）：

| 权限 | 用途说明 |
| --- | --- |
| `tabs` | 读取与管理各窗口标签列表、固定与休眠唤醒、复位原 URL、清空与撤销恢复 |
| `tabGroups` | 将 Favorites 与 Pinned 标签归入可折叠的 Chrome 原生「固定」标签组，减少顶部标签栏占用 |
| `storage` | 将 Favorites、文件夹、休眠固定页、自定义别名、归档记录与抽屉偏好保存在本机 `chrome.storage.local`（严格限制 `TRUSTED_CONTEXTS`） |
| `alarms` | 定时检查闲置网页（仅在用户显式确认开启自动清理后生效） |
| `sidePanel` | 在 `chrome://` 等受保护页面自动回退展示原生侧栏 |
| `content_scripts`（`http://*/*`, `https://*/*`） | 仅在常规网页挂载封闭 Shadow DOM 左侧抽屉与 `Cmd+K` 命令条，排除 Chrome Web Store，不读取或上传任何网页正文内容 |

## 本地开发与测试

需要 Node.js 20+（零第三方运行依赖）：

```bash
# 运行全部单元测试（Favorites、休眠与原址复位、清空撤销、模糊搜索、迁移、Route C 路由与 Port 同步）
npm test

# 打包发布版 ZIP 与精简 dist/ 目录
npm run package
```

## License

[MIT](LICENSE)
