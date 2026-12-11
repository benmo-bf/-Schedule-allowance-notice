# 日程与通知（dsh-agenda）安装说明

左侧栏「日程与通知」面板 + 会话完成/待决策/报错推送 + 三个 agent 工具。

## 安装到某个 DSH profile

**方式 A：目录安装（推荐）**

1. 克隆本仓库，或直接使用已经放在本机的插件目录。
2. 打开 DSH → **插件 / Plugins → 添加插件（Add plugin）→ 选择本地目录**，选含 `package.json` 的这一层。
3. 装好后在 **插件** 里确认行状态是启用，再刷新页面。

**方式 B：命令行**

```bash
# 在 DSH 所在机器上，用插件管理器安装解压后的目录
# 目录里必须有 package.json、cordis.patch.yml、lib/
```

## 给 agent 用

插件在 Host 根上下文注册了三个工具，**profile 里所有 agent / preset 都能直接调用**：

| 工具 | 作用 |
|---|---|
| `agenda_status` | Google 是否已连接、本地待办数、已启用通道 |
| `agenda_list` | 未来 N 天的日历事件 / Google Tasks / 本地待办（只读，自动截断） |
| `agenda_add_todo` | 往面板里加一条本地待办（标题、可选 due） |

不需要改 agent preset；只要这个 bundle 装在这个 profile 里就生效。若某个 preset 用 `tools.restrict` 禁用了这些名字，需要在该 preset 里放行。

## 首次配置

- **ntfy**：面板填入 `https://ntfy.sh/<你的topic>` 并勾选；手机装 ntfy App 订阅同一 topic。
- **Windows 通知**：首次发送会在开始菜单建 `DSH 日程.lnk` 并注册 AUMID `DSH.Agenda`。
- **Google**：在 Google Cloud 建「桌面应用」OAuth 客户端，填 Client ID/Secret，点保存并授权。
- **微信/企业微信/飞书/Bark/Webhook**：面板里按需开启。

## 数据与清理

- 状态：`$DSH_HOME/agenda/state.json`（默认 `~/.dsh/agenda/state.json`）
- 凭据：`AGENDA_GOOGLE_CLIENT_ID` / `..._SECRET` / `..._REFRESH_TOKEN`
- 卸载时可删：开始菜单的 `DSH 日程` 快捷方式、
  `HKCU\Software\Classes\AppUserModelId\DSH.Agenda`、以及上面两个路径。

## 限制

- Windows Toast 走 AUMID 注册；未注册或系统通知关闭时退回桌面卡片。
- Google API 需要能访问 googleapis；插件有自己的代理配置（默认 `127.0.0.1:7890`）。
- 定时提醒由 DSH 进程驱动，DSH 退出后不工作。
