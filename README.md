# 抖阵 · DouyinMatrix Studio

> 本地优先（Local-First）的抖音多账号矩阵总控平台：独立浏览器空间隔离 · 后台无窗扫码登录 · 实时数据看板 · 拖拽发布与抖音原生定时 · 历史评论区监控 · 爆款逐字稿提取 · 标准 **MCP Server** 托管。

![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![shadcn/ui](https://img.shields.io/badge/shadcn%2Fui-Base_UI-18181B?style=flat-square)
![Playwright](https://img.shields.io/badge/Playwright-Isolated_Spaces-2EAD33?style=flat-square)
![MCP](https://img.shields.io/badge/MCP-Streamable_HTTP_%26_stdio-10B981?style=flat-square)

---

## 界面预览

### 矩阵工作台（深色碳黑 / 极简素白双主题）
> 一账号一卡片，内置 SVG 迷你趋势线、弹簧数字滚动、按隔离引擎区分的顶部色条与鼠标微光效；支持卡片网格 / 紧凑列表切换与局域网共享访问。

![矩阵工作台 · 深色碳黑](docs/screenshots/dashboard-dark.png)

![矩阵工作台 · 极简素白](docs/screenshots/dashboard-light.png)

### 评论区监控（多作品历史评论 + 表情包图片 + 真实接口校验回复）
> 自动遍历历史有评论的作品，聚合展示头像、正文、评论表情包/图片与所属作品标题，支持展开快速回复（强校验抖音评论写入接口返回码）。

![评论区监控](docs/screenshots/comments-inbox.png)

### 爆款视频逐字稿提取（按账号隔离官方 CLI）
> 粘贴手机抖音复制的完整分享文案、`v.douyin.com` 短链或 19 位数字视频 ID，自动解析短链并通过抖音官方 `douyin-open-cli` 提取完整口播逐字稿。

![爆款视频逐字稿](docs/screenshots/transcript.png)

### MCP 托管控制台 & 官方 CLI 一键扫码授权
> 开放 Streamable HTTP 与 stdio 双协议 MCP Server；每个账号自动生成独立 Scoped URL 防止 AI Agent 发错号；支持网页端一键自动安装 `douyin-open-cli` 并弹窗扫码授权。

![MCP 托管控制台](docs/screenshots/mcp-console.png)

---

## 核心特性

- **多账号独立空间隔离**：
  - 内置 `Playwright` 独立持久化目录（`data/profiles/<account_id>/`），Cookie、LocalStorage 与缓存物理隔离，零串号；
  - 兼容本机 `Ego` 浏览器复用，以及 **AdsPower**、**BitBrowser（比特浏览器）** 与 **自定义 CDP** 第三方指纹浏览器接管；
  - 单账号互斥锁（Per-Account Lock）避免并发冲突，后台任务不抢占已打开的前台窗口。
- **后台无窗扫码登录**：
  - 新建 Playwright 独立空间时全程后台静默获取纯高清二维码，不弹浏览器窗口；
  - 手机抖音 App 扫码确认后自动同步真实网名、头像、抖音号、粉丝数与作品数，永久保留登录态。
- **矩阵数据看板 & 可调自动同步**：
  - 本机 SQLite 每日快照存储，支持 7D / 30D 流量与净增粉丝趋势图；
  - 支持左下角一键切换后台静默自动同步周期（每 1 / 3 / 5 / 10 / 30 分钟或关闭）。
- **拖拽发布 · 存草稿箱 · 抖音原生定时发布**：
  - 支持视频与多图拖拽上传，自由选择 **后台静默执行** 或 **前台窗口可视**；
  - 支持 **存草稿模式**（填完表单自动点击抖音「暂存离开/存草稿」并关闭空间）与草稿一键转正式发布；
  - 支持 **抖音原生定时发布**（直接勾选抖音发布页「定时发布」并填入 2 小时至 14 天内的时间提交给抖音官方，电脑关机也会准时发）。
- **评论区监控 & 账号回收站**：
  - 自动遍历历史有评论的作品拉取一级评论、子回复与表情包图片；
  - 账号删除采用软删除机制，移入 **回收站** 后可随时一键恢复或永久清理。
- **标准 MCP Server + 按账号隔离官方 CLI**：
  - 支持 **Antigravity、Claude、Cursor、OpenClaw** 等任意 MCP 客户端直接连接；
  - 支持按账号独立隔离 `DOUYIN_OPEN_CLI_AUTH_DIR`，每张账号卡片均可单独扫码绑定官方 CLI。

---

## 系统架构

```mermaid
flowchart LR
    subgraph Clients["客户端与 AI Agent"]
        Web["Web 控制台 (React 19 + shadcn Base UI + Motion)\n本机 & 局域网 :5178"]
        Agent["外部 AI Agent\nAntigravity / Claude / Cursor"]
    end

    subgraph Server["本地核心服务 (Node.js + Hono + SQLite :3788)"]
        API["REST API & SSE 实时推送"]
        MCP["MCP Server\n(Streamable HTTP + stdio)"]
        CLI["官方 CLI 桥接\n(douyin-open-cli 按账号隔离)"]
        Lock["单账号互斥锁 & 定时调度器"]
        DB[("SQLite (node:sqlite)\n账号 / 快照 / 评论 / 发布队列 / 审计")]
    end

    subgraph Spaces["账号独立空间引擎"]
        PW["Playwright 持久化目录\ndata/profiles/<id>/"]
        FP["第三方指纹浏览器\nAdsPower / BitBrowser / CDP / Ego"]
    end

    Web <-->|"HTTP + SSE"| API
    Agent <-->|"MCP + Scoped Token"| MCP
    API --> Lock
    MCP --> Lock
    API --> CLI
    MCP --> CLI
    Lock --> PW
    Lock --> FP
    API --> DB
    MCP --> DB
```

---

## 快速启动与局域网共享

> 环境要求：Node.js >= 22（推荐 24/26，使用原生 `node:sqlite`）、pnpm、本机已安装 Google Chrome。

```bash
# 1. 安装依赖
pnpm install

# 2. 编译全部包
pnpm build

# 3. 启动前后端（已默认绑定 0.0.0.0，支持局域网共享）
pnpm dev
```

启动后访问地址：
- **本机 Web 控制台**：`http://localhost:5178`
- **局域网共享地址**：`http://<你的本机局域网IP>:5178`（例如 `http://192.168.9.101:5178`）
- **MCP Streamable HTTP**：`http://127.0.0.1:3788/mcp`（局域网同样可通过 `:3788/mcp` 或 `:5178/mcp` 访问）

---

## MCP 接入配置

### 1. Streamable HTTP（推荐）

全局接入（管理所有矩阵账号）：
```json
{
  "mcpServers": {
    "douyin-matrix": {
      "url": "http://127.0.0.1:3788/mcp"
    }
  }
}
```

单账号防发错号隔离接入（在「MCP 托管」页复制对应账号的专属 URL）：
```json
{
  "mcpServers": {
    "douyin-matrix-single": {
      "url": "http://127.0.0.1:3788/mcp?sessionToken=dy_sess_xxxxxxxxxxxx"
    }
  }
}
```

### 2. 已开放 MCP 工具列表

| 工具名 | 说明 |
| :--- | :--- |
| `list_accounts` | 列出矩阵账号及数据快照、隔离引擎与状态 |
| `get_overview_metrics` | 获取总粉丝、播放、作品数及 7D / 30D 趋势 |
| `sync_account_data` | 后台静默同步指定账号最新网名、头像、数据与未读评论 |
| `open_account_space` | 唤起指定账号的前台独立浏览器窗口 |
| `publish_work` | 发布视频/图文（支持存草稿、抖音原生定时发布，默认后台静默） |
| `publish_draft` | 将已保存草稿一键转为正式发布 |
| `list_publish_tasks` | 查询发布队列、草稿箱与执行状态 |
| `list_interactions` / `sync_interactions` / `reply_interaction` | 拉取与回复作品评论 |
| `cli_ensure_installed` / `cli_auth_login_begin` / `cli_auth_login_complete` | 自动安装并扫码授权官方 `douyin-open-cli`（支持按账号隔离） |
| `cli_video_text` / `cli_video_list` | 提取任意抖音视频口播逐字稿 / 查询作品列表 |

---

## 安全与隐私说明

- 所有账号浏览器 Cookie（`data/profiles/`）、本地 SQLite 数据库（`data/douyin.db`）、上传素材（`data/uploads/`）及审计截图（`data/screenshots/`）均仅保存在你本机 `data/` 目录，并已在 `.gitignore` 中严格排除，**不会上传到 GitHub**。
- 本项目仅供个人效率提升与合法合规内容创作管理，请遵守抖音平台相关规范与合理操作频率。
