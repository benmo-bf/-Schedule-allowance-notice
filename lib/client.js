/* ============================================================================
 * dsh-agenda — 浏览器半侧
 * ----------------------------------------------------------------------------
 * 手写 ModuleLoader bundle，零依赖、无构建。
 *
 *   sidebar.panellist → 左侧栏的日历入口（id `agenda`）
 *   main             → 同一个 id 的面板页面
 *
 * 面板数据全部来自 Host 的 /dsh-agenda/* 路由：
 *   日程 / 待办 / Google 授权 / 推送设置 / 通知记录。
 * 样式只用 --dsw-alias-* 主题变量，不 import 任何 Harness Client 包。
 * ========================================================================== */

window.__ModuleLoader__.load({
  id: 'dsh-agenda',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    const NS = 'dsh-agenda'
    const PANEL_ID = 'agenda'
    const ROUTE_BASE = '/dsh-agenda'

    /* ── 文案 ─────────────────────────────────────────────────────────────── */

    const zh = {
      panel: '日程与通知',
      title: '日程与通知',
      subtitle: 'Google 日历 / 任务汇总，加上「会话完成、需要决策、报错」的推送。',
      loading: '读取中…',
      retry: '重试',
      refresh: '刷新',
      chipGoogleOn: 'Google 已连接',
      chipGoogleOff: 'Google 未连接',
      chipWechatOn: '微信可用',
      chipWechatOff: '微信不可用',
      chipSystem: '系统通知',
      agendaTitle: '接下来 7 天',
      agendaEmpty: '这 7 天没有日程。',
      today: '今天',
      tomorrow: '明天',
      allDay: '全天',
      due: '到期',
      tasksTitle: '待办',
      tasksHintGoogle: '来自 Google Tasks「{list}」，勾选会同步回 Google。',
      tasksHintLocal: '还没连 Google，待办先存在本机；连上以后改成 Google Tasks。',
      taskEmpty: '还没有待办。',
      taskAdd: '添加',
      taskTitlePlaceholder: '要做什么…',
      taskDue: '截止',
      delete: '删除',
      eventTitle: '加个日程',
      eventHint: '写进 Google 日历主日历，手机上会同步。',
      eventSummary: '标题',
      eventSummaryPlaceholder: '例如：组会 / 交材料',
      eventStart: '开始',
      eventEnd: '结束',
      eventAdd: '加到日历',
      eventSaved: '已加到 Google 日历。',
      googleTitle: 'Google 接入',
      googleHint: '需要一个 Google Cloud 的 OAuth「桌面应用」客户端。填 Client ID / Secret 后点授权，浏览器会跳转 Google 登录。',
      googleStep1: '① 在 Google Cloud Console 启用 Google Calendar API 和 Google Tasks API；',
      googleStep2: '② 「凭据 → 创建凭据 → OAuth 客户端 ID → 桌面应用」，把 Client ID 和 Secret 填到下面；',
      googleStep3: '③ 点「保存并授权」，在弹出页勾选全部权限。',
      googleClientId: 'Client ID',
      googleClientSecret: 'Client Secret',
      googleSave: '保存并授权',
      googleAuthorize: '开始授权',
      googleDisconnect: '断开 Google',
      googleConnectedAs: '已连接：{email}',
      googleCalendars: '显示的日历',
      googleTaskList: '待办清单',
      googleListsLoad: '读取日历/清单…',
      googleListsFail: '读取失败：{message}',
      googleAuthorizing: '等待浏览器授权…（最多 5 分钟）',
      googleNoClient: '先填 Client ID 和 Client Secret。',
      googleSecretSaved: '已保存，正在打开授权页…',
      googleOpenManual: '浏览器没弹出？点这里打开授权页。',
      googleProxy: '代理',
      notifyTitle: '推送设置',
      notifyHint: '会话完成 / 需要决策 / 报错时，走下面勾选的通道。',
      channelWechat: '微信（ClawBot）',
      shortWechat: '微信',
      shortSystem: '系统通知',
      shortWebhook: 'Webhook',
      shortNtfy: 'ntfy',
      shortBark: 'Bark',
      shortWecom: '企业微信',
      shortFeishu: '飞书',
      channelSystem: '系统通知（本机）',
      systemHint: '进 Windows 通知中心，显示为「DSH 日程」；Toast 不可用时自动退回桌面卡片。',
      channelWebhook: 'Webhook',
      webhookUrl: 'Webhook 地址',
      webhookPlaceholder: 'https://…（POST JSON）',
      channelNtfy: 'ntfy（安卓/iPhone/桌面）',
      ntfyUrl: 'ntfy topic 地址',
      ntfyPlaceholder: 'https://ntfy.sh/你的topic',
      ntfyHint: '微信在机主长时间没说话时会拒发（只能存摘要），ntfy 没有这个限制。',
      ntfyClickLabel: '点击打开地址（可选）',
      ntfyClickPlaceholder: 'https://…（手机能访问的 DSH 地址）',
      ntfyClickHint: '留空则通知不可点击；要能点开得填 Tailscale/LAN 地址。',
      channelBark: 'Bark（iPhone）',
      barkUrl: 'Bark 地址',
      barkPlaceholder: 'https://api.day.app/你的key',
      channelWecom: '企业微信群机器人',
      wecomUrl: '群机器人 Webhook',
      wecomPlaceholder: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…',
      wecomHint: '企业微信走厂商推送，没有个人微信的静默期限制；单个机器人 20 条/分钟。',
      channelFeishu: '飞书群机器人',
      feishuUrl: '飞书 Webhook',
      feishuPlaceholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/…',
      eventDone: '任务完成',
      eventDecision: '需要决策',
      eventError: '报错',
      quietTitle: '免打扰时段',
      quietHint: '这段时间内不推普通提醒；「需要决策」和「报错」照推。',
      quietStart: '开始',
      quietEnd: '结束',
      leadTitle: '待办提前提醒',
      leadHint: '提前多少分钟推「待办到点」；0 = 到点才提醒。',
      leadUnit: '分钟',
      proxyTitle: '网络代理',
      proxyHint: '访问 Google 用。留空 = 用插件配置；本机 FlClash 一般是 127.0.0.1:7890。',
      proxyPlaceholder: 'http://127.0.0.1:7890',
      test: '测试推送',
      testing: '发送中…',
      testResult: '测试结果',
      testNoChannel: '没有启用的通道，先勾一个再试。',
      logTitle: '最近通知',
      logEmpty: '还没有发过通知。',
      logQuiet: '（免打扰，已跳过）',
      logRate: '（触发限流，已跳过）',
      save: '保存',
      saved: '已保存',
      saveFail: '保存失败',
      wechatOffReason: '微信不可用：{reason}',
      googleError: 'Google 出错：{message}',
      loadError: '读取失败：{message}',
      footer: 'OAuth 凭据走 DSH 凭据库；待办与设置存在 {path}。',
      needTitle: '先填标题。',
      needTime: '结束时间必须晚于开始时间。',
      minutes: '分钟',
      days: '{n} 天',
    }

    const en = {
      panel: 'Agenda & notifications',
      title: 'Agenda & notifications',
      subtitle: 'Google Calendar and Tasks, plus push alerts when a session finishes, needs a decision, or fails.',
      loading: 'Loading…',
      retry: 'Retry',
      refresh: 'Refresh',
      chipGoogleOn: 'Google connected',
      chipGoogleOff: 'Google not connected',
      chipWechatOn: 'WeChat ready',
      chipWechatOff: 'WeChat unavailable',
      chipSystem: 'System toast',
      agendaTitle: 'Next 7 days',
      agendaEmpty: 'Nothing scheduled in the next 7 days.',
      today: 'Today',
      tomorrow: 'Tomorrow',
      allDay: 'All day',
      due: 'Due',
      tasksTitle: 'To-dos',
      tasksHintGoogle: 'From Google Tasks list “{list}”; ticking a box writes back to Google.',
      tasksHintLocal: 'Google is not connected, so to-dos stay on this machine.',
      taskEmpty: 'No to-dos yet.',
      taskAdd: 'Add',
      taskTitlePlaceholder: 'What needs doing…',
      taskDue: 'Due',
      delete: 'Delete',
      eventTitle: 'New event',
      eventHint: 'Creates an event on your primary Google calendar.',
      eventSummary: 'Title',
      eventSummaryPlaceholder: 'e.g. lab meeting / submit form',
      eventStart: 'Start',
      eventEnd: 'End',
      eventAdd: 'Add to calendar',
      eventSaved: 'Added to Google Calendar.',
      googleTitle: 'Google',
      googleHint: 'Needs an OAuth “Desktop app” client from Google Cloud. Save the client id and secret, then authorize in the browser.',
      googleStep1: '① Enable Google Calendar API and Google Tasks API in Google Cloud Console;',
      googleStep2: '② Credentials → Create credentials → OAuth client ID → Desktop app, then paste both values below;',
      googleStep3: '③ Click “Save and authorize” and grant every scope.',
      googleClientId: 'Client ID',
      googleClientSecret: 'Client secret',
      googleSave: 'Save and authorize',
      googleAuthorize: 'Authorize',
      googleDisconnect: 'Disconnect Google',
      googleConnectedAs: 'Connected: {email}',
      googleCalendars: 'Calendars',
      googleTaskList: 'Task list',
      googleListsLoad: 'Reading calendars and lists…',
      googleListsFail: 'Could not read: {message}',
      googleAuthorizing: 'Waiting for the browser… (up to 5 minutes)',
      googleNoClient: 'Fill in the client id and secret first.',
      googleSecretSaved: 'Saved. Opening the consent page…',
      googleOpenManual: 'No popup? Open the consent page here.',
      googleProxy: 'Proxy',
      notifyTitle: 'Delivery',
      notifyHint: 'Pick the channels used for session finish, decision, and error alerts.',
      channelWechat: 'WeChat (ClawBot)',
      shortWechat: 'WeChat',
      shortSystem: 'System',
      shortWebhook: 'Webhook',
      shortNtfy: 'ntfy',
      shortBark: 'Bark',
      shortWecom: 'WeCom',
      shortFeishu: 'Feishu',
      channelSystem: 'System toast (this PC)',
      systemHint: 'Lands in the Windows notification center as “DSH 日程”; falls back to a desktop card if Toast is unavailable.',
      channelWebhook: 'Webhook',
      webhookUrl: 'Webhook URL',
      webhookPlaceholder: 'https://… (POST JSON)',
      channelNtfy: 'ntfy (Android/iOS/desktop)',
      ntfyUrl: 'ntfy topic URL',
      ntfyPlaceholder: 'https://ntfy.sh/your-topic',
      ntfyHint: 'WeChat refuses proactive messages after a long silence; ntfy does not.',
      ntfyClickLabel: 'Click-through URL (optional)',
      ntfyClickPlaceholder: 'https://… (a DSH address reachable from the phone)',
      ntfyClickHint: 'Empty means the notification is not clickable; use a Tailscale/LAN address.',
      channelBark: 'Bark (iPhone)',
      barkUrl: 'Bark URL',
      barkPlaceholder: 'https://api.day.app/your-key',
      channelWecom: 'WeCom group bot',
      wecomUrl: 'Group bot webhook',
      wecomPlaceholder: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…',
      wecomHint: 'WeCom uses vendor push, so it has no silent window like personal WeChat. 20 messages/minute per bot.',
      channelFeishu: 'Feishu group bot',
      feishuUrl: 'Feishu webhook',
      feishuPlaceholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/…',
      eventDone: 'Session finished',
      eventDecision: 'Decision needed',
      eventError: 'Error',
      quietTitle: 'Quiet hours',
      quietHint: 'Plain reminders pause here; decision and error alerts still go out.',
      quietStart: 'From',
      quietEnd: 'To',
      leadTitle: 'Reminder lead',
      leadHint: 'Minutes before a to-do is due; 0 = at the due time.',
      leadUnit: 'min',
      proxyTitle: 'Network proxy',
      proxyHint: 'Used for Google. Empty = plugin config; FlClash usually listens on 127.0.0.1:7890.',
      proxyPlaceholder: 'http://127.0.0.1:7890',
      test: 'Send test',
      testing: 'Sending…',
      testResult: 'Test result',
      testNoChannel: 'No channel is enabled yet; tick one first.',
      logTitle: 'Recent notifications',
      logEmpty: 'Nothing sent yet.',
      logQuiet: '(quiet hours, skipped)',
      logRate: '(rate limited, skipped)',
      save: 'Save',
      saved: 'Saved',
      saveFail: 'Could not save',
      wechatOffReason: 'WeChat unavailable: {reason}',
      googleError: 'Google error: {message}',
      loadError: 'Could not load: {message}',
      footer: 'OAuth credentials live in the DSH credential store; to-dos and settings live in {path}.',
      needTitle: 'Enter a title.',
      needTime: 'The end must be after the start.',
      minutes: 'min',
      days: '{n} days',
    }

    /* ── 样式 ─────────────────────────────────────────────────────────────── */

    const CSS = [
      '.__ag_page{display:flex;flex-direction:column;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-size:14px;line-height:1.6}',
      '.__ag_scroll{flex:1;min-height:0;overflow:auto;scrollbar-gutter:stable}',
      '.__ag_content{max-width:960px;margin:0 auto;padding:28px clamp(24px,4vw,48px) 48px}',
      '.__ag_heading{margin:0 0 4px;font-size:20px;line-height:28px;font-weight:500}',
      '.__ag_subtitle{margin:0 0 18px;color:var(--dsw-alias-label-secondary);font-size:13px}',
      '.__ag_chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:18px}',
      '.__ag_chip{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:999px;padding:2px 10px;font-size:11px;color:var(--dsw-alias-label-secondary)}',
      '.__ag_chipOk{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}',
      '.__ag_chipWarn{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}',
      '.__ag_group{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:14px 16px;margin-bottom:16px;background:var(--dsw-alias-bg-layer-1)}',
      '.__ag_groupHead{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:10px}',
      '.__ag_groupTitle{margin:0;font-size:13px;font-weight:600}',
      '.__ag_groupHint{margin:0;font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.__ag_day{margin:10px 0 0}',
      '.__ag_dayHead{display:flex;align-items:baseline;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary);margin-bottom:4px}',
      '.__ag_dayName{font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.__ag_row{display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:8px}',
      '.__ag_row:hover{background:var(--dsw-alias-bg-layer-2)}',
      '.__ag_time{flex:none;width:52px;font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}',
      '.__ag_rowMain{flex:1;min-width:0}',
      '.__ag_rowTitle{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.__ag_rowMeta{font-size:11px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.__ag_check{width:15px;height:15px;flex:none;accent-color:var(--dsw-alias-brand-primary);cursor:pointer}',
      '.__ag_done .__ag_rowTitle{text-decoration:line-through;color:var(--dsw-alias-label-secondary)}',
      '.__ag_dot{width:7px;height:7px;border-radius:50%;flex:none;background:var(--dsw-alias-brand-primary)}',
      '.__ag_empty{margin:6px 0 0;font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.__ag_form{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px}',
      '.__ag_input{font:inherit;font-size:13px;color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);border-radius:8px;padding:5px 9px;min-width:0;outline:none}',
      '.__ag_input:focus{border-color:var(--dsw-alias-brand-primary)}',
      '.__ag_inputGrow{flex:1;min-width:140px}',
      '.__ag_inputDate{flex:none;width:190px;color-scheme:light dark}',
      '.__ag_inputTime{flex:none;width:120px;color-scheme:light dark}',
      '.__ag_btn{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:8px;padding:4px 12px;font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}',
      '.__ag_btn:hover:not(:disabled){border-color:var(--dsw-alias-brand-primary)}',
      '.__ag_btn:disabled{opacity:.5;cursor:default}',
      '.__ag_btnPrimary{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);font-weight:600}',
      '.__ag_btnDanger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}',
      '.__ag_btnIcon{border:none;background:none;color:var(--dsw-alias-label-secondary);padding:2px 6px;font-size:14px;line-height:1;cursor:pointer;border-radius:6px}',
      '.__ag_btnIcon:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-error-primary)}',
      '.__ag_field{display:flex;align-items:center;gap:10px;padding:6px 0;font-size:12px}',
      '.__ag_fieldLabel{flex:none;width:118px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.__ag_fieldBody{flex:1;min-width:0;display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.__ag_steps{margin:8px 0 0;padding-left:18px;font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.__ag_steps li{margin:2px 0}',
      '.__ag_switch{display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;user-select:none}',
      '.__ag_track{width:32px;height:18px;border-radius:999px;background:var(--dsw-alias-border-l2);position:relative;transition:background .15s;flex:none}',
      '.__ag_trackOn{background:var(--dsw-alias-brand-primary)}',
      '.__ag_knob{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-bg-base);transition:transform .15s}',
      '.__ag_knobOn{transform:translateX(14px)}',
      '.__ag_calList{display:flex;flex-direction:column;gap:4px;margin-top:6px}',
      '.__ag_calItem{display:flex;align-items:center;gap:8px;font-size:12px}',
      '.__ag_note{margin:8px 0 0;font-size:12px;color:var(--dsw-alias-state-error-primary);word-break:break-word}',
      '.__ag_okText{color:var(--dsw-alias-state-success-primary)}',
      '.__ag_warnText{color:var(--dsw-alias-state-warn-primary)}',
      '.__ag_logRow{display:flex;gap:10px;font-size:11px;padding:4px 0;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}',
      '.__ag_logTime{flex:none;width:110px;font-variant-numeric:tabular-nums}',
      '.__ag_logBody{flex:1;min-width:0;word-break:break-word}',
      '.__ag_logCh{flex:none;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.__ag_footer{margin:4px 0 0;font-size:11px;color:var(--dsw-alias-label-secondary);word-break:break-all}',
      '.__ag_icon{display:block}',
    ].join('')

    function installStyles() {
      if (typeof document === 'undefined') return () => {}
      const tag = document.createElement('style')
      tag.dataset.plugin = 'dsh-agenda'
      tag.dataset.pluginCss = 'dsh-agenda/main.css'
      tag.textContent = CSS
      document.head.appendChild(tag)
      return () => { tag.remove() }
    }

    /* ── 图标 ─────────────────────────────────────────────────────────────── */

    function AgendaIcon(props) {
      const size = props && props.size ? props.size : 16
      const active = props && props.active === true
      const color = active ? 'var(--dsw-alias-brand-primary)' : 'currentColor'
      return h('svg', {
        className: '__ag_icon',
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        'aria-hidden': true,
        style: { color },
      },
        h('rect', { x: 2.2, y: 3.2, width: 11.6, height: 10.4, rx: 2, fill: 'none', stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', { d: 'M2.4 6.2h11.2', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }),
        h('path', { d: 'M5 1.9v2.4M11 1.9v2.4', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }),
        h('circle', { cx: 8, cy: 10, r: 1.5, fill: 'currentColor' }),
      )
    }

    /* ── 数据访问 ─────────────────────────────────────────────────────────── */

    async function getJson(path) {
      const response = await fetch(ROUTE_BASE + path, { headers: { Accept: 'application/json' } })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      return response.json()
    }

    async function sendJson(path, method, payload) {
      const response = await fetch(ROUTE_BASE + path, {
        method,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      })
      let body
      try {
        body = await response.json()
      } catch {
        body = undefined
      }
      if (!response.ok) throw new Error((body && body.message) || ('HTTP ' + response.status))
      return body || {}
    }

    const postJson = (path, payload) => sendJson(path, 'POST', payload)
    const patchJson = (path, payload) => sendJson(path, 'PATCH', payload)

    /* ── 小工具 ───────────────────────────────────────────────────────────── */

    function pad(n) { return String(n).padStart(2, '0') }

    function localKey(date) {
      return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
    }

    function parseLocal(value) {
      if (!value) return null
      const date = new Date(value)
      return Number.isNaN(date.getTime()) ? null : date
    }

    function formatTime(value) {
      const date = parseLocal(value)
      if (!date) return ''
      return pad(date.getHours()) + ':' + pad(date.getMinutes())
    }

    function formatDateTime(value) {
      const date = parseLocal(value)
      if (!date) return ''
      return (date.getMonth() + 1) + '月' + date.getDate() + '日 ' + formatTime(date)
    }

    function dayLabel(date, t) {
      const today = new Date()
      const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
      const target = new Date(date.getFullYear(), date.getMonth(), date.getDate())
      const diff = Math.round((target.getTime() - start.getTime()) / 86400000)
      if (diff === 0) return t('today')
      if (diff === 1) return t('tomorrow')
      const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
      return weekdays[date.getDay()] + ' ' + (date.getMonth() + 1) + '-' + date.getDate()
    }

    function toLocalInput(date) {
      return localKey(date) + 'T' + pad(date.getHours()) + ':' + pad(date.getMinutes())
    }

    function fromLocalInput(value) {
      const date = parseLocal(value)
      return date ? date.toISOString() : ''
    }

    function toDateInput(iso) {
      if (!iso) return ''
      return String(iso).slice(0, 10)
    }

    function dueToGoogleDate(value) {
      if (!value) return ''
      return new Date(value + 'T00:00:00Z').toISOString()
    }

    function taskDueKey(due) {
      if (!due) return ''
      const text = String(due)
      if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
      return text.slice(0, 10)
    }

    function channelSummary(entry) {
      const channels = Array.isArray(entry.channels) ? entry.channels : []
      if (entry.skipped === 'quiet-hours') return null
      if (entry.skipped === 'rate-limit') return null
      return channels.map((item) => (item.ok ? '✓' : '✗') + ' ' + item.channel).join('  ')
    }

    /* ── 基础控件 ─────────────────────────────────────────────────────────── */

    function Section(props) {
      return h('section', { className: '__ag_group' }, props.children)
    }

    function Switch(props) {
      const { checked, onChange, label, disabled } = props
      return h('label', { className: '__ag_switch' },
        h('span', { className: '__ag_track' + (checked ? ' __ag_trackOn' : '') },
          h('span', { className: '__ag_knob' + (checked ? ' __ag_knobOn' : '') })),
        label ? h('span', null, label) : null,
        h('input', {
          type: 'checkbox',
          checked,
          disabled,
          style: { position: 'absolute', opacity: 0, width: 0, height: 0 },
          onChange: (event) => onChange(event.target.checked),
        }))
    }

    function Field(props) {
      return h('div', { className: '__ag_field' },
        h('span', { className: '__ag_fieldLabel' }, props.label),
        h('span', { className: '__ag_fieldBody' }, props.children))
    }

    /* ── 日程列表 ─────────────────────────────────────────────────────────── */

    function buildDays(data) {
      const today = new Date()
      const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
      const groups = []
      for (let i = 0; i < 7; i += 1) {
        const date = new Date(start.getTime() + i * 86400000)
        groups.push({ key: localKey(date), date, items: [] })
      }
      const byKey = new Map(groups.map((group) => [group.key, group]))

      for (const event of (Array.isArray(data.events) ? data.events : [])) {
        let key = ''
        if (event.allDay) key = String(event.start || '').slice(0, 10)
        else {
          const date = parseLocal(event.start)
          if (date) key = localKey(date)
        }
        const group = byKey.get(key)
        if (!group) continue
        group.items.push({ id: 'e:' + event.id, type: 'event', event })
      }

      for (const task of (Array.isArray(data.tasks) ? data.tasks : [])) {
        if (task.status === 'completed') continue
        const key = taskDueKey(task.due)
        const group = byKey.get(key)
        if (!group) continue
        group.items.push({ id: 'g:' + task.id, type: 'task', task })
      }

      for (const todo of (Array.isArray(data.localTodos) ? data.localTodos : [])) {
        if (todo.done) continue
        const date = parseLocal(todo.due)
        if (!date) continue
        const group = byKey.get(localKey(date))
        if (!group) continue
        group.items.push({ id: 'l:' + todo.id, type: 'todo', todo })
      }

      for (const group of groups) {
        group.items.sort((a, b) => {
          const at = a.type === 'event' ? String(a.event.start) : (a.type === 'task' ? String(a.task.due) : String(a.todo.due))
          const bt = b.type === 'event' ? String(b.event.start) : (b.type === 'task' ? String(b.task.due) : String(b.todo.due))
          return at.localeCompare(bt)
        })
      }
      return groups
    }

    function AgendaList(props) {
      const { data, t } = props
      const groups = useMemo(() => buildDays(data), [data])
      const shown = groups.filter((group) => group.items.length > 0)
      if (shown.length === 0) return h('p', { className: '__ag_empty' }, t('agendaEmpty'))

      return h('div', null, shown.map((group) => h('div', { className: '__ag_day', key: group.key },
        h('div', { className: '__ag_dayHead' },
          h('span', { className: '__ag_dayName' }, dayLabel(group.date, t)),
          h('span', null, localKey(group.date))),
        group.items.map((item) => {
          if (item.type === 'event') {
            const event = item.event
            return h('div', { className: '__ag_row', key: item.id },
              h('span', { className: '__ag_time' }, event.allDay ? t('allDay') : formatTime(event.start)),
              h('span', { className: '__ag_dot', style: { background: event.calendarColor || 'var(--dsw-alias-brand-primary)' } }),
              h('span', { className: '__ag_rowMain' },
                h('div', { className: '__ag_rowTitle' }, event.summary),
                event.location ? h('div', { className: '__ag_rowMeta' }, event.location) : null))
          }
          if (item.type === 'task') {
            return h('div', { className: '__ag_row', key: item.id },
              h('span', { className: '__ag_time' }, t('due')),
              h('span', { className: '__ag_rowMain' },
                h('div', { className: '__ag_rowTitle' }, item.task.title),
                item.task.notes ? h('div', { className: '__ag_rowMeta' }, item.task.notes) : null))
          }
          return h('div', { className: '__ag_row', key: item.id },
            h('span', { className: '__ag_time' }, formatTime(item.todo.due)),
            h('span', { className: '__ag_rowMain' },
              h('div', { className: '__ag_rowTitle' }, item.todo.title)))
        }))))
    }

    /* ── 待办 ─────────────────────────────────────────────────────────────── */

    function TodoSection(props) {
      const { data, t, ctx, reload } = props
      const googleTasks = Array.isArray(data.tasks) ? data.tasks : []
      const connected = data.google && data.google.connected === true
      const listName = (data.settings && data.settings.googleTaskListId) || '@default'
      const tasks = connected ? googleTasks : (Array.isArray(data.localTodos) ? data.localTodos : [])
      const [title, setTitle] = useState('')
      const [due, setDue] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')

      const add = useCallback(() => {
        const text = title.trim()
        if (!text) {
          setError(t('needTitle'))
          return
        }
        setBusy(true)
        setError('')
        const request = connected
          ? postJson('/tasks/add', { title: text, due: due ? dueToGoogleDate(due) : '' })
          : postJson('/todos/add', { title: text, due: due ? fromLocalInput(due + 'T09:00') : '' })
        request
          .then((payload) => {
            setBusy(false)
            if (payload && payload.ok === false) {
              setError(payload.message || t('saveFail'))
              return
            }
            setTitle('')
            setDue('')
            reload()
          })
          .catch((err) => {
            setBusy(false)
            setError(String((err && err.message) || err))
          })
      }, [title, due, connected, reload, t])

      const toggle = useCallback((task) => {
        if (connected) {
          patchJson('/tasks/update', { id: task.id, completed: task.status !== 'completed' })
            .then(reload)
            .catch((err) => setError(String((err && err.message) || err)))
        } else {
          patchJson('/todos/update', { id: task.id, done: !task.done })
            .then(reload)
            .catch((err) => setError(String((err && err.message) || err)))
        }
      }, [connected, reload])

      const remove = useCallback((task) => {
        const path = connected ? '/tasks/remove?id=' + encodeURIComponent(task.id) : '/todos/remove?id=' + encodeURIComponent(task.id)
        sendJson(path, 'DELETE')
          .then(reload)
          .catch((err) => setError(String((err && err.message) || err)))
      }, [connected, reload])

      return h(Section, null,
        h('div', { className: '__ag_groupHead' },
          h('h3', { className: '__ag_groupTitle' }, t('tasksTitle')),
          h('span', { className: '__ag_groupHint' }, connected
            ? t('tasksHintGoogle').replace('{list}', listName)
            : t('tasksHintLocal'))),
        tasks.length === 0
          ? h('p', { className: '__ag_empty' }, t('taskEmpty'))
          : tasks.map((task) => {
            const done = connected ? task.status === 'completed' : task.done === true
            return h('div', { className: '__ag_row' + (done ? ' __ag_done' : ''), key: task.id },
              h('input', {
                className: '__ag_check',
                type: 'checkbox',
                checked: done,
                onChange: () => toggle(task),
              }),
              h('span', { className: '__ag_rowMain' },
                h('div', { className: '__ag_rowTitle' }, task.title),
                connected && task.due
                  ? h('div', { className: '__ag_rowMeta' }, t('due') + ' ' + taskDueKey(task.due))
                  : (!connected && task.due ? h('div', { className: '__ag_rowMeta' }, formatDateTime(task.due)) : null)),
              h('button', {
                className: '__ag_btnIcon',
                type: 'button',
                title: t('delete'),
                onClick: () => remove(task),
              }, '×'))
          }),
        h('div', { className: '__ag_form' },
          h('input', {
            className: '__ag_input __ag_inputGrow',
            type: 'text',
            placeholder: t('taskTitlePlaceholder'),
            value: title,
            onChange: (event) => setTitle(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Enter' && !event.nativeEvent?.isComposing) {
                event.preventDefault()
                add()
              }
            },
          }),
          h('input', {
            className: '__ag_input __ag_inputTime',
            type: 'date',
            title: t('taskDue'),
            value: due,
            onChange: (event) => setDue(event.target.value),
          }),
          h('button', {
            className: '__ag_btn __ag_btnPrimary',
            type: 'button',
            disabled: busy,
            onClick: add,
          }, busy ? '…' : t('taskAdd'))),
        error ? h('p', { className: '__ag_note' }, error) : null)
    }

    /* ── 加日程 ───────────────────────────────────────────────────────────── */

    function EventForm(props) {
      const { data, t, reload } = props
      const startDefault = new Date(Date.now() + 3600000)
      startDefault.setMinutes(0, 0, 0)
      const endDefault = new Date(startDefault.getTime() + 3600000)
      const [summary, setSummary] = useState('')
      const [start, setStart] = useState(toLocalInput(startDefault))
      const [end, setEnd] = useState(toLocalInput(endDefault))
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState(null)

      if (!(data.google && data.google.connected === true)) return null

      const submit = () => {
        const title = summary.trim()
        if (!title) {
          setMessage({ tone: 'err', text: t('needTitle') })
          return
        }
        const startIso = fromLocalInput(start)
        const endIso = fromLocalInput(end)
        if (!startIso || !endIso || new Date(endIso) <= new Date(startIso)) {
          setMessage({ tone: 'err', text: t('needTime') })
          return
        }
        setBusy(true)
        setMessage(null)
        postJson('/events', { summary: title, start: startIso, end: endIso })
          .then((payload) => {
            setBusy(false)
            if (payload && payload.ok === false) {
              setMessage({ tone: 'err', text: payload.message || t('saveFail') })
              return
            }
            setSummary('')
            setMessage({ tone: 'ok', text: t('eventSaved') })
            reload()
          })
          .catch((error) => {
            setBusy(false)
            setMessage({ tone: 'err', text: String((error && error.message) || error) })
          })
      }

      return h(Section, null,
        h('div', { className: '__ag_groupHead' },
          h('h3', { className: '__ag_groupTitle' }, t('eventTitle')),
          h('span', { className: '__ag_groupHint' }, t('eventHint'))),
        h('div', { className: '__ag_form' },
          h('input', {
            className: '__ag_input __ag_inputGrow',
            type: 'text',
            placeholder: t('eventSummaryPlaceholder'),
            value: summary,
            onChange: (event) => setSummary(event.target.value),
          }),
          h('input', {
            className: '__ag_input __ag_inputDate',
            type: 'datetime-local',
            title: t('eventStart'),
            value: start,
            onChange: (event) => setStart(event.target.value),
          }),
          h('input', {
            className: '__ag_input __ag_inputDate',
            type: 'datetime-local',
            title: t('eventEnd'),
            value: end,
            onChange: (event) => setEnd(event.target.value),
          }),
          h('button', {
            className: '__ag_btn __ag_btnPrimary',
            type: 'button',
            disabled: busy,
            onClick: submit,
          }, busy ? '…' : t('eventAdd'))),
        message ? h('p', {
          className: '__ag_note' + (message.tone === 'ok' ? ' __ag_okText' : ''),
        }, message.text) : null)
    }

    /* ── Google 授权 ──────────────────────────────────────────────────────── */

    function GoogleSection(props) {
      const { state, t, ctx, reload } = props
      const google = (state && state.google) || {}
      const [clientId, setClientId] = useState('')
      const [clientSecret, setClientSecret] = useState('')
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState(null)
      const [lists, setLists] = useState(null)
      const [authUrl, setAuthUrl] = useState('')
      const [waiting, setWaiting] = useState(false)

      const settings = (state && state.settings) || {}
      const selectedCalendars = Array.isArray(settings.googleCalendarIds) ? settings.googleCalendarIds : ['primary']

      useEffect(() => {
        if (google.connected !== true) {
          setLists(null)
          return
        }
        let alive = true
        postJson('/google/lists', {})
          .then((payload) => {
            if (!alive) return
            if (payload && payload.ok) setLists({ calendars: payload.calendars || [], taskLists: payload.taskLists || [] })
            else setLists({ error: payload.message || t('saveFail') })
          })
          .catch((error) => {
            if (alive) setLists({ error: String((error && error.message) || error) })
          })
        return () => { alive = false }
      }, [google.connected, t])

      const saveSettings = useCallback((patch) => {
        postJson('/settings', { settings: patch })
          .then(() => reload())
          .catch((error) => setMessage({ tone: 'err', text: String((error && error.message) || error) }))
      }, [reload])

      const putCredentials = useCallback(async () => {
        const idValue = clientId.trim()
        const secretValue = clientSecret.trim()
        if (!idValue || !secretValue) {
          setMessage({ tone: 'err', text: t('googleNoClient') })
          return
        }
        setBusy(true)
        setMessage(null)
        try {
          const first = await ctx.remote.credentials.set('AGENDA_GOOGLE_CLIENT_ID', idValue)
          if (first && first.ok === false) throw new Error((first.error && first.error.message) || t('saveFail'))
          const second = await ctx.remote.credentials.set('AGENDA_GOOGLE_CLIENT_SECRET', secretValue)
          if (second && second.ok === false) throw new Error((second.error && second.error.message) || t('saveFail'))
          setClientId('')
          setClientSecret('')
          setMessage({ tone: 'ok', text: t('googleSecretSaved') })
          await startAuth()
        } catch (error) {
          setMessage({ tone: 'err', text: String((error && error.message) || error) })
        } finally {
          setBusy(false)
        }
      }, [clientId, clientSecret, ctx, t])

      const startAuth = useCallback(async () => {
        setBusy(true)
        setMessage(null)
        try {
          const payload = await postJson('/google/start', {})
          if (!payload.ok) throw new Error(payload.message || t('saveFail'))
          setAuthUrl(payload.authUrl)
          setWaiting(true)
          window.open(payload.authUrl, '_blank')
        } catch (error) {
          setMessage({ tone: 'err', text: String((error && error.message) || error) })
        } finally {
          setBusy(false)
        }
      }, [t])

      // 授权页在浏览器里完成，回来后靠轮询把面板刷新成「已连接」。
      useEffect(() => {
        if (!waiting) return
        let alive = true
        let count = 0
        const timer = setInterval(() => {
          if (!alive) return
          count += 1
          getJson('/state')
            .then((payload) => {
              if (!alive) return
              if (payload.google && payload.google.connected) {
                setWaiting(false)
                setMessage({ tone: 'ok', text: t('saved') })
                reload()
              } else if (count > 75) {
                setWaiting(false)
              }
            })
            .catch(() => {})
        }, 4000)
        return () => { alive = false; clearInterval(timer) }
      }, [waiting, reload, t])

      const disconnect = useCallback(() => {
        setBusy(true)
        postJson('/google/disconnect', {})
          .then(() => {
            setBusy(false)
            setWaiting(false)
            setAuthUrl('')
            setMessage({ tone: 'ok', text: t('saved') })
            reload()
          })
          .catch((error) => {
            setBusy(false)
            setMessage({ tone: 'err', text: String((error && error.message) || error) })
          })
      }, [reload, t])

      const toggleCalendar = useCallback((id) => {
        const next = selectedCalendars.includes(id)
          ? selectedCalendars.filter((item) => item !== id)
          : selectedCalendars.concat(id)
        saveSettings({ googleCalendarIds: next.length > 0 ? next : ['primary'] })
      }, [selectedCalendars, saveSettings])

      const children = [
        h('div', { className: '__ag_groupHead', key: 'head' },
          h('h3', { className: '__ag_groupTitle' }, t('googleTitle')),
          h('span', { className: '__ag_groupHint' }, google.connected
            ? t('googleConnectedAs').replace('{email}', google.email || 'Google')
            : t('googleHint'))),
      ]

      if (google.connected !== true) {
        children.push(h('ol', { className: '__ag_steps', key: 'steps' },
          h('li', null, t('googleStep1')),
          h('li', null, t('googleStep2')),
          h('li', null, t('googleStep3'))))
        if (google.configured === true) {
          children.push(h('div', { className: '__ag_form', key: 'auth' },
            h('button', {
              className: '__ag_btn __ag_btnPrimary',
              type: 'button',
              disabled: busy || waiting,
              onClick: startAuth,
            }, waiting ? t('googleAuthorizing') : t('googleAuthorize'))))
        } else {
          children.push(h('div', { className: '__ag_form', key: 'cred' },
            h('input', {
              className: '__ag_input __ag_inputGrow',
              type: 'text',
              placeholder: t('googleClientId'),
              value: clientId,
              spellCheck: false,
              onChange: (event) => setClientId(event.target.value),
            }),
            h('input', {
              className: '__ag_input __ag_inputGrow',
              type: 'password',
              placeholder: t('googleClientSecret'),
              value: clientSecret,
              autoComplete: 'off',
              onChange: (event) => setClientSecret(event.target.value),
            }),
            h('button', {
              className: '__ag_btn __ag_btnPrimary',
              type: 'button',
              disabled: busy || waiting,
              onClick: putCredentials,
            }, busy ? '…' : t('googleSave'))))
        }
        if (waiting) {
          children.push(h('p', { className: '__ag_groupHint', key: 'wait' }, t('googleAuthorizing')))
          if (authUrl) {
            children.push(h('p', { className: '__ag_groupHint', key: 'manual' },
              h('a', { href: authUrl, target: '_blank', rel: 'noreferrer', className: '__ag_okText' }, t('googleOpenManual'))))
          }
        }
      } else {
        if (lists === null) {
          children.push(h('p', { className: '__ag_groupHint', key: 'load' }, t('googleListsLoad')))
        } else if (lists.error) {
          children.push(h('p', { className: '__ag_note', key: 'lerr' }, t('googleListsFail').replace('{message}', lists.error)))
        } else {
          if (Array.isArray(lists.calendars) && lists.calendars.length > 0) {
            const calendarRows = lists.calendars.slice(0, 12).map((calendar) => h('label', {
              className: '__ag_calItem',
              key: calendar.id,
            },
            h('input', {
              type: 'checkbox',
              className: '__ag_check',
              checked: selectedCalendars.includes(calendar.id),
              onChange: () => toggleCalendar(calendar.id),
            }),
            h('span', null, calendar.summary + (calendar.primary ? ' ★' : ''))))
            children.push(h('div', { className: '__ag_field', key: 'cals' },
              h('span', { className: '__ag_fieldLabel' }, t('googleCalendars')),
              h('span', { className: '__ag_fieldBody' },
                h('span', { className: '__ag_calList' }, calendarRows))))
          }
          if (Array.isArray(lists.taskLists) && lists.taskLists.length > 0) {
            children.push(h('div', { className: '__ag_field', key: 'lists' },
              h('span', { className: '__ag_fieldLabel' }, t('googleTaskList')),
              h('span', { className: '__ag_fieldBody' },
                h('select', {
                  className: '__ag_input',
                  value: settings.googleTaskListId || '@default',
                  onChange: (event) => saveSettings({ googleTaskListId: event.target.value }),
                }, lists.taskLists.map((list) => h('option', { key: list.id, value: list.id }, list.title))))))
          }
          children.push(h('div', { className: '__ag_form', key: 'disconnect' },
            h('button', {
              className: '__ag_btn __ag_btnDanger',
              type: 'button',
              disabled: busy,
              onClick: disconnect,
            }, t('googleDisconnect'))))
        }
      }

      if (message) {
        children.push(h('p', {
          className: '__ag_note' + (message.tone === 'ok' ? ' __ag_okText' : ''),
          key: 'msg',
        }, message.text))
      }

      return h(Section, null, children)
    }

    /* ── 推送设置 ─────────────────────────────────────────────────────────── */

    function NotifySection(props) {
      const { state, t, reload } = props
      const settings = (state && state.settings) || {}
      const channels = settings.channels || {}
      const events = settings.events || {}
      const quiet = settings.quietHours || {}
      const [proxy, setProxy] = useState(settings.proxyUrl || '')
      const [webhook, setWebhook] = useState(settings.webhookUrl || '')
      const [ntfy, setNtfy] = useState(settings.ntfyUrl || '')
      const [ntfyClick, setNtfyClick] = useState(settings.ntfyClickUrl || '')
      const [bark, setBark] = useState(settings.barkUrl || '')
      const [wecom, setWecom] = useState(settings.wecomUrl || '')
      const [feishu, setFeishu] = useState(settings.feishuUrl || '')
      const [test, setTest] = useState(null)
      const [testing, setTesting] = useState(false)
      const wechat = (state && state.wechat) || {}

      useEffect(() => {
        setProxy(settings.proxyUrl || '')
        setWebhook(settings.webhookUrl || '')
        setNtfy(settings.ntfyUrl || '')
        setNtfyClick(settings.ntfyClickUrl || '')
        setBark(settings.barkUrl || '')
        setWecom(settings.wecomUrl || '')
        setFeishu(settings.feishuUrl || '')
      }, [settings.proxyUrl, settings.webhookUrl, settings.ntfyUrl, settings.ntfyClickUrl, settings.barkUrl, settings.wecomUrl, settings.feishuUrl])

      const save = useCallback((patch) => {
        postJson('/settings', { settings: patch }).then(() => reload()).catch(() => {})
      }, [reload])

      const runTest = useCallback(() => {
        setTesting(true)
        setTest(null)
        postJson('/notify/test', {})
          .then((payload) => {
            setTesting(false)
            setTest(payload.results || [])
            reload()
          })
          .catch((error) => {
            setTesting(false)
            setTest([{ ok: false, channel: 'test', message: String((error && error.message) || error) }])
          })
      }, [reload])

      return h(Section, null,
        h('div', { className: '__ag_groupHead' },
          h('h3', { className: '__ag_groupTitle' }, t('notifyTitle')),
          h('span', { className: '__ag_groupHint' }, t('notifyHint'))),

        h(Field, { label: t('shortWechat') },
          h(Switch, {
            checked: channels.wechat === true,
            onChange: (value) => save({ channels: { wechat: value } }),
            label: wechat.available ? t('chipWechatOn') : t('chipWechatOff'),
          })),
        wechat.available === false
          ? h('p', { className: '__ag_note' }, t('wechatOffReason').replace('{reason}', wechat.reason || ''))
          : null,

        h(Field, { label: t('shortSystem') },
          h(Switch, {
            checked: channels.system === true,
            onChange: (value) => save({ channels: { system: value } }),
          })),
        h('p', { className: '__ag_groupHint', style: { margin: '0 0 4px 128px' } }, t('systemHint')),

        h(Field, { label: t('shortWebhook') },
          h(Switch, {
            checked: channels.webhook === true,
            onChange: (value) => save({ channels: { webhook: value } }),
          })),
        channels.webhook
          ? h('div', { className: '__ag_form' },
            h('input', {
              className: '__ag_input __ag_inputGrow',
              type: 'text',
              placeholder: t('webhookPlaceholder'),
              value: webhook,
              spellCheck: false,
              onChange: (event) => setWebhook(event.target.value),
            }),
            h('button', {
              className: '__ag_btn',
              type: 'button',
              onClick: () => save({ webhookUrl: webhook.trim() }),
            }, t('save')))
          : null,

        h(Field, { label: t('shortNtfy') },
          h(Switch, {
            checked: channels.ntfy === true,
            onChange: (value) => save({ channels: { ntfy: value } }),
          })),
        channels.ntfy
          ? h('div', { className: '__ag_form' },
            h('input', {
              className: '__ag_input __ag_inputGrow',
              type: 'text',
              placeholder: t('ntfyPlaceholder'),
              value: ntfy,
              spellCheck: false,
              onChange: (event) => setNtfy(event.target.value),
            }),
            h('button', {
              className: '__ag_btn',
              type: 'button',
              onClick: () => save({ ntfyUrl: ntfy.trim() }),
            }, t('save')),
            h('span', { className: '__ag_groupHint' }, t('ntfyHint')))
          : null,
        channels.ntfy
          ? h('div', { className: '__ag_form' },
            h('input', {
              className: '__ag_input __ag_inputGrow',
              type: 'text',
              placeholder: t('ntfyClickPlaceholder'),
              value: ntfyClick,
              spellCheck: false,
              title: t('ntfyClickHint'),
              onChange: (event) => setNtfyClick(event.target.value),
            }),
            h('button', {
              className: '__ag_btn',
              type: 'button',
              onClick: () => save({ ntfyClickUrl: ntfyClick.trim() }),
            }, t('save')),
            h('span', { className: '__ag_groupHint' }, t('ntfyClickHint')))
          : null,

        h(Field, { label: t('shortBark') },
          h(Switch, {
            checked: channels.bark === true,
            onChange: (value) => save({ channels: { bark: value } }),
          })),
        channels.bark
          ? h('div', { className: '__ag_form' },
            h('input', {
              className: '__ag_input __ag_inputGrow',
              type: 'text',
              placeholder: t('barkPlaceholder'),
              value: bark,
              spellCheck: false,
              onChange: (event) => setBark(event.target.value),
            }),
            h('button', {
              className: '__ag_btn',
              type: 'button',
              onClick: () => save({ barkUrl: bark.trim() }),
            }, t('save')))
          : null,

        h(Field, { label: t('shortWecom') },
          h(Switch, {
            checked: channels.wecom === true,
            onChange: (value) => save({ channels: { wecom: value } }),
          })),
        channels.wecom
          ? h('div', { className: '__ag_form' },
            h('input', {
              className: '__ag_input __ag_inputGrow',
              type: 'text',
              placeholder: t('wecomPlaceholder'),
              value: wecom,
              spellCheck: false,
              onChange: (event) => setWecom(event.target.value),
            }),
            h('button', {
              className: '__ag_btn',
              type: 'button',
              onClick: () => save({ wecomUrl: wecom.trim() }),
            }, t('save')),
            h('span', { className: '__ag_groupHint' }, t('wecomHint')))
          : null,

        h(Field, { label: t('shortFeishu') },
          h(Switch, {
            checked: channels.feishu === true,
            onChange: (value) => save({ channels: { feishu: value } }),
          })),
        channels.feishu
          ? h('div', { className: '__ag_form' },
            h('input', {
              className: '__ag_input __ag_inputGrow',
              type: 'text',
              placeholder: t('feishuPlaceholder'),
              value: feishu,
              spellCheck: false,
              onChange: (event) => setFeishu(event.target.value),
            }),
            h('button', {
              className: '__ag_btn',
              type: 'button',
              onClick: () => save({ feishuUrl: feishu.trim() }),
            }, t('save')))
          : null,

        h(Field, { label: t('eventDone') },
          h(Switch, {
            checked: events.done === true,
            onChange: (value) => save({ events: { done: value } }),
          })),
        h(Field, { label: t('eventDecision') },
          h(Switch, {
            checked: events.decision === true,
            onChange: (value) => save({ events: { decision: value } }),
          })),
        h(Field, { label: t('eventError') },
          h(Switch, {
            checked: events.error === true,
            onChange: (value) => save({ events: { error: value } }),
          })),

        h(Field, { label: t('quietTitle') },
          h(Switch, {
            checked: quiet.enabled === true,
            onChange: (value) => save({ quietHours: { enabled: value } }),
          })),
        h('p', { className: '__ag_groupHint', style: { margin: '0 0 4px 128px' } }, t('quietHint')),
        quiet.enabled
          ? h('div', { className: '__ag_form', style: { paddingLeft: 106 } },
            h('input', {
              className: '__ag_input __ag_inputTime',
              type: 'time',
              value: quiet.start || '23:00',
              onChange: (event) => save({ quietHours: { start: event.target.value } }),
            }),
            h('span', { className: '__ag_groupHint' }, '→'),
            h('input', {
              className: '__ag_input __ag_inputTime',
              type: 'time',
              value: quiet.end || '07:30',
              onChange: (event) => save({ quietHours: { end: event.target.value } }),
            }))
          : null,

        h(Field, { label: t('leadTitle') },
          h('input', {
            className: '__ag_input __ag_inputTime',
            type: 'number',
            min: 0,
            max: 1440,
            step: 5,
            value: Number(settings.leadMinutes) || 0,
            title: t('leadHint'),
            onChange: (event) => save({ leadMinutes: Math.max(0, Number(event.target.value) || 0) }),
          }),
          h('span', { className: '__ag_groupHint' }, t('leadUnit'))),

        h(Field, { label: t('proxyTitle') },
          h('input', {
            className: '__ag_input __ag_inputGrow',
            type: 'text',
            placeholder: t('proxyPlaceholder'),
            value: proxy,
            spellCheck: false,
            title: t('proxyHint'),
            onChange: (event) => setProxy(event.target.value),
          }),
          h('button', {
            className: '__ag_btn',
            type: 'button',
            onClick: () => save({ proxyUrl: proxy.trim() }),
          }, t('save'))),

        h('div', { className: '__ag_form' },
          h('button', {
            className: '__ag_btn __ag_btnPrimary',
            type: 'button',
            disabled: testing,
            onClick: runTest,
          }, testing ? t('testing') : t('test'))),

        test
          ? h('div', { className: '__ag_form', style: { flexDirection: 'column', alignItems: 'stretch' } },
            test.length === 0
              ? h('div', { className: '__ag_groupHint', key: 'none' }, t('testNoChannel'))
              : null,
            test.map((result, index) => h('div', {
              key: result.channel + index,
              className: '__ag_groupHint ' + (result.ok ? '__ag_okText' : '__ag_note'),
            }, (result.ok ? '✓ ' : '✗ ') + result.channel + '：' + (result.message || ''))))
          : null)
    }

    /* ── 通知记录 ─────────────────────────────────────────────────────────── */

    function LogSection(props) {
      const { log, t } = props
      const rows = Array.isArray(log) ? log.slice().reverse().slice(0, 12) : []
      return h(Section, null,
        h('div', { className: '__ag_groupHead' },
          h('h3', { className: '__ag_groupTitle' }, t('logTitle')),
          h('span', { className: '__ag_groupHint' }, rows.length === 0 ? t('logEmpty') : '')),
        rows.map((entry, index) => {
          const summary = channelSummary(entry)
          return h('div', { className: '__ag_logRow', key: (entry.at || 0) + ':' + index },
            h('span', { className: '__ag_logTime' }, new Date(entry.at).toLocaleString('zh-CN', { hour12: false })),
            h('span', { className: '__ag_logBody' }, entry.title || entry.kind),
            h('span', { className: '__ag_logCh' }, entry.skipped === 'quiet-hours' ? t('logQuiet') : entry.skipped === 'rate-limit' ? t('logRate') : (summary || '')))
        }))
    }

    /* ── 页面 ─────────────────────────────────────────────────────────────── */

    function AgendaPage(props) {
      const { t, ctx } = props
      const [state, setState] = useState({ phase: 'loading', data: null, error: null })
      const [agenda, setAgenda] = useState({ phase: 'loading', data: null, error: null })
      const alive = useRef(true)

      useEffect(() => {
        alive.current = true
        return () => { alive.current = false }
      }, [])

      const load = useCallback(() => {
        Promise.all([getJson('/state'), getJson('/agenda?days=7')])
          .then(([statePayload, agendaPayload]) => {
            if (!alive.current) return
            setState({ phase: 'ready', data: statePayload, error: null })
            setAgenda({ phase: 'ready', data: agendaPayload, error: null })
          })
          .catch((error) => {
            if (!alive.current) return
            setState({ phase: 'error', data: null, error: String((error && error.message) || error) })
            setAgenda({ phase: 'error', data: null, error: String((error && error.message) || error) })
          })
      }, [])

      useEffect(() => { load() }, [load])

      useEffect(() => {
        const timer = setInterval(load, 60000)
        return () => clearInterval(timer)
      }, [load])

      const reload = useCallback(() => { load() }, [load])

      const data = agenda.data
      const stateData = state.data
      const google = (stateData && stateData.google) || (data && data.google) || {}
      const wechat = (stateData && stateData.wechat) || (data && data.wechat) || {}
      const settings = (stateData && stateData.settings) || (data && data.settings) || {}

      if (state.phase === 'loading' && agenda.phase === 'loading') {
        return h('div', { className: '__ag_page' }, h('div', { className: '__ag_content' },
          h('h1', { className: '__ag_heading' }, t('title')),
          h('p', { className: '__ag_groupHint' }, t('loading'))))
      }

      if (state.phase === 'error') {
        return h('div', { className: '__ag_page' }, h('div', { className: '__ag_content' },
          h('h1', { className: '__ag_heading' }, t('title')),
          h('p', { className: '__ag_note' }, t('loadError').replace('{message}', state.error || '')),
          h('div', { className: '__ag_form' },
            h('button', { className: '__ag_btn', type: 'button', onClick: reload }, t('retry')))))
      }

      const body = []
      body.push(h('h1', { className: '__ag_heading', key: 'title' }, t('title')))
      body.push(h('p', { className: '__ag_subtitle', key: 'sub' }, t('subtitle')))

      body.push(h('div', { className: '__ag_chips', key: 'chips' },
        h('span', { className: '__ag_chip ' + (google.connected ? '__ag_chipOk' : '__ag_chipWarn') },
          google.connected ? t('chipGoogleOn') + (google.email ? ' · ' + google.email : '') : t('chipGoogleOff')),
        h('span', { className: '__ag_chip ' + (wechat.available ? '__ag_chipOk' : '__ag_chipWarn') },
          wechat.available ? t('chipWechatOn') : t('chipWechatOff')),
        h('span', { className: '__ag_chip' }, t('chipSystem'))))

      if (data && data.google && data.google.error) {
        body.push(h('p', { className: '__ag_note', key: 'gerr' }, t('googleError').replace('{message}', data.google.error)))
      }

      body.push(h(Section, { key: 'agenda' },
        h('div', { className: '__ag_groupHead' },
          h('h3', { className: '__ag_groupTitle' }, t('agendaTitle')),
          h('button', { className: '__ag_btn', type: 'button', onClick: reload }, t('refresh'))),
        data ? h(AgendaList, { data, t }) : h('p', { className: '__ag_empty' }, t('loading'))))

      if (data) {
        body.push(h(TodoSection, { key: 'todos', data, t, ctx, reload }))
        body.push(h(EventForm, { key: 'event', data, t, reload }))
      }

      body.push(h(GoogleSection, { key: 'google', state: stateData || { google, settings }, t, ctx, reload }))
      body.push(h(NotifySection, { key: 'notify', state: stateData || { settings, wechat }, t, reload }))
      if (data) body.push(h(LogSection, { key: 'log', log: data.log, t }))

      body.push(h('p', { className: '__ag_footer', key: 'footer' },
        t('footer').replace('{path}', (stateData && stateData.statePath) || '~/.dsh/agenda/state.json')))

      return h('div', { className: '__ag_page' },
        h('div', { className: '__ag_scroll' },
          h('div', { className: '__ag_content' }, body)))
    }

    /* ── 插件 ─────────────────────────────────────────────────────────────── */

    const inject = ['slots', 'locale', 'remote', 'remote.credentials']

    function apply(ctx) {
      ctx.effect(installStyles, 'agenda: styles')
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'agenda: dictionaries')
      const t = ctx.locale.bind(NS)

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 15,
        locale: NS,
        label: () => t('panel'),
      }, AgendaIcon))

      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
      }, (props) => h(AgendaPage, { t: props.t, ctx })))
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})








