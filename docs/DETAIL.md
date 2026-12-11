# 日程与通知（dsh-agenda）

一个左侧栏面板，做三件事：

1. **看日程**：把 Google 日历（可多选日历）和 Google Tasks 拉成「接下来 7 天」。
2. **管待办**：连上 Google 后待办直接读写 Google Tasks；没连时先存在本机。
3. **收提醒**：DSH 会话**完成**、**需要你批准/回答**、**报错**时，推到已启用的通道。
   默认是 ntfy 和 Windows 系统通知；微信默认关着。

## 一、Google 接入（一次性，约 5 分钟）

插件用的是 Google 的「桌面应用」OAuth 客户端，授权在本机回环地址完成，不需要公网回调。

1. 打开 <https://console.cloud.google.com/>，新建或选择一个项目。
2. **API 和服务 → 库**，分别启用：
   - Google Calendar API
   - Google Tasks API
3. **API 和服务 → OAuth 同意屏幕**：选「外部」，填应用名和你的邮箱，测试用户里加上你自己的 Gmail。
4. **API 和服务 → 凭据 → 创建凭据 → OAuth 客户端 ID → 桌面应用**。
   把 **Client ID** 和 **Client Secret** 复制到面板的「Google 接入」里。
5. 点 **保存并授权**，浏览器会跳到 Google；勾选全部权限（日历事件、日历列表、任务、邮箱）。
   授权完成后页面会显示「✅ 授权完成」，面板会自动变成「Google 已连接」。

授权范围：

```
calendar.events                     读写日程
calendar.calendarlist.readonly      读取日历列表
tasks                               Google Tasks 读写
userinfo.email                      只用来显示是哪个账号
```

> Google 在中国大陆通常需要代理。面板「网络代理」默认跟着
> `cordis.patch.yml` 的 `proxyUrl`（本机 FlClash 一般是 `http://127.0.0.1:7890`）。
> 代理连不上时会自动退回直连一次。

## 二、微信推送

插件不自己登微信，它复用已装好的 **wechat-clawbot**：

1. 微信侧已经 `clawbot login` 扫码登录过（`~/.dsh/clawbot/accounts` 里有账号）。
2. `wechat-clawbot` 的配置里 `mcpBridge` 保持默认 `true`（会生成 `~/.dsh/clawbot/mcp-token`）。
3. 面板里勾上「微信（ClawBot）」，点「测试推送」，手机微信应该收到一条
   「🔔 DSH 日程测试」。

发消息走的是本机回环接口 `POST /plugins/clawbot/mcp/notify`，带 `mcp-token`。

> ⚠️ **微信平台限制**：机主超过约一天没在微信里跟 bot 说话时，bot 不能主动起对话，
> clawbot 会把这条存成一句摘要，等你下次说话后补发。这个静默期是平台规则，插件层抹不平。
>
> **2026-12-08 定案：微信推送默认关闭**。主通道用 ntfy（实时、无静默期），
> 本机 Toast 保留；企业微信/飞书要用可以随时在面板里开。微信只在“人在微信边上、
> 想顺手回一句”时手动打开。

## 三、更稳的实时推送（可选）

- **ntfy**：手机装 ntfy App。Android 从 [Google Play](https://play.google.com/store/apps/details?id=io.heckel.ntfy) 安装（包名 `io.heckel.ntfy`），也可以用 [F-Droid](https://f-droid.org/packages/io.heckel.ntfy/)；iPhone 在 App Store 搜 ntfy，或打开 [这个页面](https://apps.apple.com/app/ntfy/id1625396347)。订阅一个 topic（公开 `https://ntfy.sh/你的topic`，或自建服务器），
  把 topic 地址填进面板，勾上「ntfy」。没有微信那种「不能主动发起」的限制。别的 agent 要借用这条通知，就向同一个 topic 发同样格式的 POST，见 README 的「别的 agent 走同一条 ntfy」。
  - **优先级**：报错 = 5（max，横幅+响铃）、需要决策 = 4（high）、任务完成 = 3（default）、
    待办到期 = 4（已过期）或 3。
  - **标签**：`warning` / `question` / `white_check_mark` / `alarm_clock` / `bell`，App 里会显示对应图标。
  - **点击打开**：面板里的「点击打开地址」填一个**手机能访问**的 DSH 地址（Tailscale/LAN），
    留空则通知不可点击；`127.0.0.1` 在手机上打不开，别填。
  - **标题/正文分开**：插件用 `Title` 头（中文走 RFC 2047），手机上和桌面 Toast 一样是标题加粗、正文另起。
  - **首次订阅 404**：ntfy 的 topic 要到第一次 publish 才创建；先让插件发一条测试再订阅。
  - **5G 上 WebSocket 被掐**（`Expected 101 ... was 200`）：App 设置里关 WebSocket（走 SSE），
    但 **Instant delivery 必须开着**，否则只会在打开 App 时同步（表现为“不手动刷新就不显示”）。
  - **vivo 保活**：自启动允许、后台高耗电允许、电池不受限制、最近任务锁定，四样都做。
- **Bark**：iPhone 装 Bark，复制 `https://api.day.app/你的key` 填进来。
- **企业微信群机器人**：建一个群（可以只有自己）→ 群设置 → 群机器人 → 添加 → 复制 webhook，
  填进面板。走厂商推送，没有静默期；**单个机器人 20 条/分钟**（插件自己限到 6 条/分钟）。
- **飞书群机器人**：群设置 → 群机器人 → 自定义机器人 → 复制 webhook。
- **Webhook**：任意收 JSON 的地址，POST 体：`{ title, text, body, at }`。

这几条都默认关闭，填了地址再勾。

## 三·一、vivo S30 + vivo WATCH 2 的配法

这条组合是「Android 手机 + 蓝牙同步手表」，**手表端不需要单独做链路**：

1. **手机收**：主用 **企业微信**（厂商推送，最稳），备用 **ntfy**。
   - 企业微信：手机装企业微信 → 建一个只有自己的群 → 群机器人 → 复制 webhook → 面板勾选并粘贴。
   - ntfy：装 ntfy（Android），订阅 topic；在 vivo 设置 → 应用 → ntfy → 允许自启动 / 后台高耗电。
2. **手表收**：`vivo 健康` App → 设备 → 选择已配对的 WATCH 2 → 通知 →
   打开「手表接收通知」总开关 → 勾选 **企业微信 / ntfy / 微信**。
   保持手机与手表**蓝牙连接**（vivo WATCH 2 的通知同步和微信手表版都依赖蓝牙）。
3. **想脱离手机**：开通 **eSIM 一号双终端**，手表能独立收电话/短信；但 App 通知仍然走手机蓝牙，
   所以「App 推送到手表」这一跳不能省掉手机。
4. **微信手表版**只能收微信消息、需蓝牙；个人微信的静默期问题依旧，不建议当 P0 通道。

推荐顺序：企业微信（主）→ ntfy（备）→ 微信 ClawBot（人在微信边上时）→ 短信（P0 兜底，未实现）。


## 四、系统通知

Windows 上用 **真 Toast**：进通知中心，显示为「DSH 日程」。

首次发送时会自动做一次注册（只做一次）：

- 在 `%APPDATA%\Microsoft\Windows\Start Menu\Programs\` 建 `DSH 日程.lnk`（目标 powershell.exe），
  用 `IPropertyStore` 写入 `System.AppUserModel.ID = DSH.Agenda`；
- 写 `HKCU\Software\Classes\AppUserModelId\DSH.Agenda` 的 `DisplayName = DSH 日程`；
- 之后用 `ToastNotificationManager.CreateToastNotifier('DSH.Agenda')` 发送。

**Toast 失败时自动退回 WPF 角落卡片**（右下角、8 秒消失、点一下关），不会静默。
卸载时想清理干净，删掉那个 `.lnk` 和 `HKCU\Software\Classes\AppUserModelId\DSH.Agenda` 即可。

## 五、触发规则

| 事件 | 来源 | 默认 | 说明 |
|---|---|---|---|
| ✅ 会话完成 | `agent/turn-stopping` | 开 | 同一会话 60 秒内只推一次 |
| 🙋 等你批准 | `approval/request` | 开 | 审批链不受影响：先发通知，再 `next()` |
| 🙋 等你决定 | `user-questions/request` | 开 | 带上第一个问题 |
| ❌ 会话出错 | `agent/error` | 开 | 免打扰时段也推 |
| ⏰ 待办到点 | 每分钟扫描 | 开 | 本地待办按 `due`，Google Tasks 按到期日的 9:00 |

- **免打扰时段**默认 23:00–07:30：普通提醒跳过，`需要决策` 和 `报错` 照推。
- **限流**默认每分钟 6 条，超过丢弃（防止一个坏循环刷爆手机）。
- 微信 bot 自己的会话 `wechat-main` 默认不推，避免自问自答的循环。
- 子代理会话默认不推（`settings.notifySubagents`）。

## 六、数据与凭据

- `$DSH_HOME/agenda/state.json`：设置、本地待办、通知记录、已推过的 key。权限 0600。
- 凭据库（不是明文配置）：
  - `AGENDA_GOOGLE_CLIENT_ID`
  - `AGENDA_GOOGLE_CLIENT_SECRET`
  - `AGENDA_GOOGLE_REFRESH_TOKEN`
- `cordis.patch.yml` 只放 `proxyUrl` / `ignoreSessions` / `maxPerMinute` / `pollMs`。

## 七、已知限制

- **Google Tasks 的 `due` 只有日期**（Google 的定义是当天 00:00 UTC），面板按日历日期显示；
  具体钟点靠本地面板记的提醒只在**本地待办**上有效（Google Tasks 到期提醒固定在 9:00）。
- **完成状态以面板操作为准**：在 Google 网页/手机上勾掉的任务，面板下拉刷新后会同步；
  面板里勾掉会写回 Google。
- **提醒依赖 DSH 在运行**：插件没有独立守护进程，DSH 退出就不扫了。
- **系统通知**走 Toast（通知中心），首次会往开始菜单写一个「DSH 日程」快捷方式并注册
  `HKCU\Software\Classes\AppUserModelId\DSH.Agenda`；卸载时需手动清理这两处。
  通知不开提示音、不进勿扰，除非系统通知总开关关着。
- Google OAuth 客户端由你自己创建；插件不内置任何共享的 client secret。




