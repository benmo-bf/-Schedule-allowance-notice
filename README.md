# 日程与通知（dsh-agenda）

左侧栏的「日程」面板：把 Google 日历 / Google Tasks、本地待办，以及 DSH 会话的
「完成 / 需要决策 / 报错」三件事收在一个地方。默认推到 ntfy 和 Windows 通知中心；
微信、企业微信、飞书、Bark、Webhook 在面板里按需打开。ntfy 地址不写死，要在面板填写。

Google 连上之后，面板按勾选的日历显示接下来 7 天，待办勾选会写回 Google Tasks。

![日程与通知面板：7 天日程、待办和 Google 日历勾选](showcase/agenda-panel.png)

其他 agent 可以帮忙把手机配对到 DSH 的通知。把下面这段提示词交给它，它按步骤装 ntfy、订阅 topic，并让 DSH 往同一条地址发消息。手机收到测试，就算接到了 DSH 的通信。

```text
你在帮我把手机接到 DSH 的通知，不要改 DSH 源码。

1. 让我在手机安装 ntfy。
   Android 用 Google Play：https://play.google.com/store/apps/details?id=io.heckel.ntfy
   包名 io.heckel.ntfy。不用 Play 就用 F-Droid：https://f-droid.org/packages/io.heckel.ntfy/
   iPhone 在 App Store 搜 ntfy，或打开 https://apps.apple.com/app/ntfy/id1625396347
2. 打开 DSH 左侧栏「日程与通知」。找到 ntfy topic 地址。
   已经有地址就用现成的。没有就新开一个 https://ntfy.sh/ 后面接一段随机 topic，填进面板并保存，再勾上 ntfy。
   地址只放在面板和手机里，不要写进公开仓库、截图说明或聊天记录以外的文件。
3. 在面板点「测试推送」。topic 要等第一次发出才存在，所以先测再订阅。
4. 让我在手机 ntfy 里订阅同一个完整地址（https://ntfy.sh/topic 这一整串）。
   手机上要出现标题「DSH 日程测试」。没出现就查：地址是否一致、ntfy 是否勾上、5G 上是否把 WebSocket 关掉并改走 SSE 且 Instant delivery 仍开着。vivo 还要允许自启动和后台高耗电。
5. 另一台 agent 要发到同一部手机，不要另做通道。向这个 topic 发 POST：
   Content-Type: text/plain; charset=utf-8
   Priority：报错 5，需要决策 4，完成 3
   Tags：warning / question / white_check_mark
   中文标题放 Title 头，用 RFC 2047；正文放 body。
   标题里写上来源名，例如「Grok」或「DSH」。
做完用一句话告诉我：手机是否收到测试，topic 是否只存在于本机面板。
```

## ntfy

ntfy 是手机上的推送 App。DSH 往一个 topic 发一条消息，手机订阅同一个 topic 就能收到。它没有微信那种「隔一天不能主动发」的限制，所以这条当主通道。

安装：

- Android，Google Play：[ntfy](https://play.google.com/store/apps/details?id=io.heckel.ntfy)（包名 `io.heckel.ntfy`）
- 不想用 Play： [F-Droid](https://f-droid.org/packages/io.heckel.ntfy/)
- iPhone：App Store 搜 **ntfy**，或打开 [App Store 页面](https://apps.apple.com/app/ntfy/id1625396347)
- 说明与自建服务器：[ntfy.sh](https://ntfy.sh)

装好后在 App 里订阅 `https://ntfy.sh/你的topic`，把同一个地址填进面板的 ntfy 栏并勾上。topic 在第一次发出消息之后才存在，所以先在面板点一次测试，再在手机上订阅。公开服务器上，知道这个地址的人都能收、也能发，地址不要贴到公开页面。

优先级和标签跟面板一致：报错 5 / `warning`，需要决策 4 / `question`，完成 3 / `white_check_mark`。中文标题用 `Title` 头的 RFC 2047，正文放 body。5G 上如果 App 报 WebSocket 握手失败，关掉 WebSocket、改走 SSE，并保持 Instant delivery 开着。vivo 还要允许自启动和后台高耗电。

## 别的 agent 走同一条 ntfy

DSH 不提供给外部 agent 调用的通知接口。要借用这条路线，就向**同一个 topic 地址**发同样的 HTTP POST，手机不用再装第二个 App。

```http
POST https://ntfy.sh/你的topic
Content-Type: text/plain; charset=utf-8
Priority: 3
Tags: white_check_mark
Title: =?UTF-8?B?...?=

正文
```

本机的 Grok 就是这样做的：会话结束时由本机 hook 向同一 topic 发 POST，标题带来源名，免打扰和每分钟条数跟面板同一套。换一个 agent 时，换标题里的来源名即可，topic、优先级和标签不用改。

- 入口：左侧栏 `日程`（`sidebar.panellist` id `agenda`，order 15）
- Host 路由：`/dsh-agenda/{state,agenda,settings,refresh,todos/*,tasks/*,events,notify/test,google/*}`
- 数据：`$DSH_HOME/agenda/state.json`（0600）；OAuth 凭据在 DSH 凭据库
- 依赖：无。只用 Node 自带模块；Web 半侧是手写 ModuleLoader bundle

安装：**Plugins → Add plugin → 选择本仓库目录**（含 `package.json` 的这一层）。

Google 与微信的接入步骤见 `docs/DETAIL.md`。

