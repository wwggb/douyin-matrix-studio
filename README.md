# 抖阵 DouyinMatrix

本地优先（Local-First）的抖音多账号矩阵总控平台，支持独立浏览器空间隔离、后台无窗扫码登录、全矩阵数据看板、拖拽发布/草稿箱/定时排期、账号回收站与标准 **MCP Server**（供 AI Agent 直接托管运营）。

## 核心特性

- **多账号独立空间隔离**：支持内置 `Playwright` 独立持久化目录、本机 `Ego` 浏览器复用，以及 `AdsPower`、`BitBrowser`、自定义 `CDP` 第三方指纹浏览器接管。
- **后台无窗扫码登录**：新建 Playwright 独立空间时后台静默获取高清二维码，扫码确认后自动同步真实网名、头像、抖音号与指标，持久化保留登录态。
- **数据看板与自动同步**：本机 SQLite 每日快照（7D / 30D 趋势图），支持自定义后台静默自动同步周期（每 3/5/10/30 分钟或关闭）。
- **拖拽发布 / 存草稿 / 定时排期**：支持视频与图文拖拽上传、后台静默或前台可视自由切换、存草稿模式与草稿一键转正式发布、到期自动定时发布调度器。
- **标准 MCP Server**：同时提供 Streamable HTTP（`http://127.0.0.1:3788/mcp`）与 stdio（`pnpm mcp:stdio`）双模式，每账号自动生成独立 Scoped Token 防跨号误操作，默认全部后台静默执行。

## 快速启动

```bash
pnpm install
pnpm build
pnpm dev
```

- Web 控制台：`http://localhost:5178`
- 后端 API & SSE：`http://127.0.0.1:3788`
- MCP Endpoint：`http://127.0.0.1:3788/mcp`
