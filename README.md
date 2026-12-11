# 日程与通知（dsh-agenda）

左侧栏的「日程」面板：把 Google 日历 / Google Tasks、本地待办，以及 DSH 会话的
「完成 / 需要决策 / 报错」三件事收在一个地方。默认推到 ntfy 和 Windows 通知中心；
微信、企业微信、飞书、Bark、Webhook 在面板里按需打开。ntfy 地址不写死，要在面板填写。

- 入口：左侧栏 `日程`（`sidebar.panellist` id `agenda`，order 15）
- Host 路由：`/dsh-agenda/{state,agenda,settings,refresh,todos/*,tasks/*,events,notify/test,google/*}`
- 数据：`$DSH_HOME/agenda/state.json`（0600）；OAuth 凭据在 DSH 凭据库
- 依赖：无。只用 Node 自带模块；Web 半侧是手写 ModuleLoader bundle

安装：**Plugins → Add plugin → 选择本仓库目录**（含 `package.json` 的这一层）。

Google 与微信的接入步骤见 `docs/DETAIL.md`。

