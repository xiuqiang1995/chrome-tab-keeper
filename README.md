# 独页 · Tab Keeper

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-green.svg)](manifest.json)

**独页 · Tab Keeper** 是一款零构建、纯原生、本地优先的 Chrome Manifest V3 垂直标签管理扩展。融合 Arc 风格的左侧可缩抽屉体验与 Chrome 原生 Side Panel，帮助你在不打断网页排版的前提下优雅管理高频固定标签与临时标签，并把长期闲置的网页安全保存在本地归档中。

## 核心特性

- **双模融合架构（Route C）**
  - **常规网页**：以封闭 Shadow DOM（`mode: "closed"`）挂载左侧 **Overlay 零重排浮层**，完全隔绝宿主网页样式且不挤压页面内容。
  - **受保护页面**：在 `chrome://`、`chrome-extension://`、Chrome Web Store 等浏览器限制脚本注入的页面，自动回退至 **Chrome 原生 Side Panel**。
  - **实时状态同步**：后台 Service Worker 通过长连接 Port Hub 在抽屉与原生侧栏之间实时同步状态，`chrome.storage.local` 始终锁定 `TRUSTED_CONTEXTS`，绝不向网页上下文降级存储权限。
- **双收起形态 + 120ms 防误触**
  - **4px 隐形左缘触发带（默认）**：指针贴近屏幕最左侧停留 **120ms** 自动呼出浮层（快速划过不误触），移开后柔和收起。
  - **48px 图标窄轨（可切换）**：常驻极简图标栏，直接点击图标切换标签或打开文件夹。
  - 支持 **一键固定展开 / 自动收起** 与全局快捷键 `Option+S`（macOS）/ `Alt+S`（Windows/Linux）。
- **Pinned 单层文件夹**
  - 支持新建文件夹、双击 / `F2` 行内改名、折叠/展开、按文件夹名与子标签搜索。
  - 支持文件夹与固定标签拖拽混排、将 Today 临时标签直接拖入文件夹自动固定。
  - 支持 **原位解散文件夹（保留标签）**：原地释放所有子标签为独立固定标签，零标签丢失。
- **Today 清理与本地归档**
  - 支持一键 `Clear` 批量归档 Today 未固定网页；可选开启定时闲置自动归档（**默认关闭**，1–720 小时可配，启用前需显式二次确认）。
  - **保存先于关闭**：所有归档记录先落盘本地存储再关闭标签；始终保护当前活跃、已固定、正在发声、加载中、无痕及内部页面。
  - 支持按日期浏览归档并一键恢复，保留自定义别名且避免重复打开。
- **本地 JSON 备份与无损升级**
  - 支持一键导出 / 导入 JSON 备份（含文件夹、自定义名称、归档与设置）。
  - 从 1.0 / 1.1 / 1.2 / 1.3 原位升级至 1.4.0 自动完成数据迁移，不丢任何固定标签、别名、归档与配置。

## 架构概览

```text
┌────────────────────────────────────────────────────────────────────┐
│                     Chrome Service Worker (MV3)                    │
│  background.js  ──▶  router.js (Port Hub & Route C 智能路由)        │
│                          │                                         │
│                          ▼                                         │
│                 engine.js + core.js (状态机 / 迁移 / 文件夹 / 归档)  │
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
│     ├─ 4px 隐形左缘 (120ms Peek)  │  │     └─ 自动回退提示条        │
│     ├─ 48px 图标窄轨              │  │                              │
│     └─ 共享 ui/panel-view.js     │  │     └─ 共享 ui/panel-view.js │
└──────────────────────────────────┘  └──────────────────────────────┘
```

## 安装与原位升级

无需 Node 构建或打包工具，仓库根目录（或 Release 解压目录）可直接加载：

### 全新安装
1. 克隆仓库或下载 Release 压缩包并解压：
   ```bash
   git clone https://github.com/xiuqiang1995/chrome-tab-keeper.git
   ```
2. 在 Chrome（121 及以上版本）地址栏打开 `chrome://extensions`。
3. 开启右上角 **「开发者模式」**。
4. 点击 **「加载已解压的扩展程序」**，选择包含 `manifest.json` 的目录。
5. 点击工具栏扩展图标，或在任意普通网页按 `Option+S`（Windows/Linux 为 `Alt+S`）呼出左侧抽屉。

### 从旧版本原位升级
1. 覆盖原解压目录文件（或拉取最新代码）。
2. 打开 `chrome://extensions`，在原有 **「独页 · Tab Keeper」** 卡片上点击 **「重新加载」**（无需移除旧扩展）。
3. 核对版本号为 **1.4.0**，刷新已打开的普通网页即可生效；原有固定标签、自定义名称、归档和设置均自动迁移保留。

> 注意：在扩展管理页点击「移除」会清空 Chrome 为该扩展保存的本地数据；如需重装或迁移设备，请先在「设置 → 本地备份与恢复」中导出 JSON 备份。

## 快捷键说明

| 快捷键 | 作用范围 | 功能 |
| --- | --- | --- |
| `Option+S` / `Alt+S` | 全局 / 常规网页 | 展开 / 收起左侧抽屉（受保护页打开原生侧栏） |
| `Cmd+Shift+Y` / `Ctrl+Shift+Y` | 全局 | 固定 / 取消固定当前标签 |
| `/` | 抽屉 / 侧栏内 | 聚焦搜索框（搜索标签、文件夹与归档） |
| `Cmd+D` / `Ctrl+D` 或 `P` | 抽屉 / 侧栏内 | 固定 / 取消固定当前选中标签 |
| `F2` / `Enter` / 双击 | 抽屉 / 侧栏内 | 行内重命名标签或文件夹 |
| `Esc` | 抽屉 / 侧栏内 | 取消编辑 / 关闭菜单 / 清空搜索或收起抽屉 |

可在 `chrome://extensions/shortcuts` 中自定义全局快捷键。

## 权限与隐私说明

本扩展坚持 **最小权限** 与 **完全本地运行** 原则（无云端账号、无埋点统计、无第三方远程请求）：

| 权限 | 用途说明 |
| --- | --- |
| `tabs` | 读取与管理各窗口标签列表、固定状态、排序及恢复归档网页 |
| `storage` | 将文件夹、自定义别名、归档记录与抽屉偏好保存在本机 `chrome.storage.local`（严格限制 `TRUSTED_CONTEXTS`） |
| `alarms` | 定时检查闲置网页（仅在用户显式确认开启自动清理后生效） |
| `sidePanel` | 在 `chrome://` 等受保护页面自动回退展示原生侧栏 |
| `content_scripts`（`http://*/*`, `https://*/*`） | 仅在常规网页挂载封闭 Shadow DOM 左侧抽屉，排除 Chrome Web Store，不读取或上传任何网页正文内容 |

## 本地开发与测试

需要 Node.js 20+（零第三方运行依赖）：

```bash
# 运行全部单元测试（迁移、文件夹、自动清理、导入导出、Route C 路由与 Port 同步）
npm test

# 打包发布版 ZIP 与精简 dist/ 目录
npm run package
```

## License

[MIT](LICENSE)
