/* ============================================================================
 * dsh-agenda — Host 半侧
 * ----------------------------------------------------------------------------
 * 三件事：
 *   1. 日程与待办：Google Calendar / Google Tasks（OAuth 走本机回环），
 *      没连 Google 时就退回插件自己的本地待办。
 *   2. 会话提醒：订阅 DSH 的 agent/turn-stopping、approval/request、
 *      user-questions/request、agent/error，推送到微信（复用 wechat-clawbot
 *      的 /plugins/clawbot/mcp/notify）和 Windows 系统通知。
 *   3. 待办提醒：每分钟扫一遍到点的待办。
 *
 * 数据落在 $DSH_HOME/agenda/state.json（0600）。OAuth 的 client id /
 * client secret / refresh token 走 DSH 凭据库，不写进这个文件。
 *
 * 本文件只用 Node 自带模块和全局 fetch，不 import 任何 Harness 包。
 * ========================================================================== */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import https from 'node:https'
import tls from 'node:tls'
import crypto from 'node:crypto'
import { spawn, execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const NS = 'dsh-agenda'
const ROUTE_BASE = '/dsh-agenda'

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const DATA_DIR = path.join(DSH_HOME, 'agenda')
const STATE_FILE = path.join(DATA_DIR, 'state.json')
const CLAWBOT_TOKEN = path.join(DSH_HOME, 'clawbot', 'mcp-token')
const TOAST_PS1 = fileURLToPath(new URL('./toast.ps1', import.meta.url))

const CRED = {
  clientId: 'AGENDA_GOOGLE_CLIENT_ID',
  clientSecret: 'AGENDA_GOOGLE_CLIENT_SECRET',
  refresh: 'AGENDA_GOOGLE_REFRESH_TOKEN',
}

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/userinfo.email',
]

const CONFIG_DEFAULTS = {
  proxyUrl: 'http://127.0.0.1:7890',
  ignoreSessions: ['wechat-main'],
  maxPerMinute: 6,
  pollMs: 60000,
}

function defaultSettings() {
  return {
    channels: { wechat: false, system: true, webhook: false, ntfy: true, bark: false, wecom: false, feishu: false },
    webhookUrl: '',
    ntfyUrl: '',
    ntfyClickUrl: '',
    barkUrl: '',
    wecomUrl: '',
    feishuUrl: '',
    events: { done: true, decision: true, error: true },
    quietHours: { enabled: true, start: '23:00', end: '07:30' },
    reminders: true,
    leadMinutes: 15,
    reminderHour: 9,
    proxyUrl: '',
    googleCalendarIds: ['primary'],
    googleTaskListId: '@default',
    googleEmail: '',
    notifySubagents: false,
    ignoreSessions: [],
  }
}

function defaultState() {
  return {
    version: 1,
    settings: defaultSettings(),
    localTodos: [],
    notified: {},
    migrations: {},
    log: [],
  }
}

/* ── 状态文件 ────────────────────────────────────────────────────────────── */

let state = defaultState()
let saveTimer = null

function deepMerge(base, patch) {
  if (patch === null || patch === undefined) return base
  if (Array.isArray(patch)) return patch.slice()
  if (typeof patch !== 'object') return patch
  const out = Array.isArray(base) ? [] : { ...(base || {}) }
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && base && typeof base[key] === 'object' && !Array.isArray(base[key])) {
      out[key] = deepMerge(base[key], value)
    } else {
      out[key] = value
    }
  }
  return out
}

function loadState() {
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8')
    const parsed = JSON.parse(raw)
    state = deepMerge(defaultState(), parsed)
  } catch (error) {
    if (error.code !== 'ENOENT') {
      // 坏文件不覆盖：留给人看，内存里先用默认值。
      try { ctxLoggerWarn(`state.json 读取失败：${error.message}`) } catch { /* noop */ }
    }
    state = defaultState()
  }
}

function saveStateNow() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    const tmp = STATE_FILE + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 })
    fs.renameSync(tmp, STATE_FILE)
  } catch (error) {
    try { ctxLoggerWarn(`state.json 写入失败：${error.message}`) } catch { /* noop */ }
  }
}

function queueSave() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    saveStateNow()
  }, 300)
}

let ctxLoggerWarn = () => {}
let ctxLoggerInfo = () => {}
let pluginCtx = null

/* ── HTTP 传输（支持本机 HTTP 代理） ─────────────────────────────────────── */

function normalizeProxy(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return ''
  return /^https?:\/\//i.test(text) ? text : 'http://' + text
}

function currentProxy() {
  const fromState = normalizeProxy(state.settings.proxyUrl)
  if (fromState) return fromState
  return normalizeProxy(config.proxyUrl)
}

function decodeChunked(buf) {
  const parts = []
  let offset = 0
  while (offset < buf.length) {
    const lineEnd = buf.indexOf('\r\n', offset)
    if (lineEnd < 0) break
    const size = parseInt(buf.slice(offset, lineEnd).toString('latin1').trim(), 16)
    if (!Number.isFinite(size) || size <= 0) break
    const start = lineEnd + 2
    parts.push(buf.slice(start, start + size))
    offset = start + size + 2
  }
  return Buffer.concat(parts)
}

function parseHttpResponse(buf) {
  const idx = buf.indexOf('\r\n\r\n')
  if (idx < 0) throw new Error('代理返回了无法解析的响应')
  const head = buf.slice(0, idx).toString('latin1').split('\r\n')
  const status = Number((head[0] || '').split(' ')[1] || 0)
  const headers = {}
  for (const line of head.slice(1)) {
    const i = line.indexOf(':')
    if (i > 0) headers[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim()
  }
  let body = buf.slice(idx + 4)
  const encoding = String(headers['transfer-encoding'] || '').toLowerCase()
  if (encoding.includes('chunked')) body = decodeChunked(body)
  else if (headers['content-length'] !== undefined) body = body.slice(0, Number(headers['content-length']))
  return { status, headers, body }
}

function requestDirect(target, { method, headers, body, timeout }) {
  return new Promise((resolve, reject) => {
    const url = new URL(target)
    const request = https.request({
      host: url.hostname,
      port: url.port ? Number(url.port) : 443,
      path: url.pathname + url.search,
      method,
      headers: { ...headers, Host: url.host, Connection: 'close' },
      servername: url.hostname,
      timeout,
    }, (response) => {
      const chunks = []
      response.on('data', (chunk) => chunks.push(chunk))
      response.on('end', () => resolve({ status: response.statusCode || 0, headers: response.headers, body: Buffer.concat(chunks) }))
      response.on('error', reject)
    })
    request.on('timeout', () => request.destroy(new Error('请求超时')))
    request.on('error', (error) => reject(error))
    if (body !== undefined) request.write(body)
    request.end()
  })
}

function requestViaProxy(proxy, target, { method, headers, body, timeout }) {
  return new Promise((resolve, reject) => {
    const p = new URL(proxy)
    const url = new URL(target)
    const host = url.hostname
    const port = url.port ? Number(url.port) : 443
    const connect = http.request({
      host: p.hostname,
      port: p.port ? Number(p.port) : 80,
      method: 'CONNECT',
      path: `${host}:${port}`,
      headers: { Host: `${host}:${port}` },
      timeout,
    })
    connect.on('connect', (response, socket) => {
      if (response.statusCode !== 200) {
        socket.destroy()
        reject(new Error(`代理 CONNECT 失败：HTTP ${response.statusCode}`))
        return
      }
      const secure = tls.connect({ socket, servername: host }, () => {
        const payload = body === undefined ? null : (Buffer.isBuffer(body) ? body : Buffer.from(body))
        const lines = [`${method} ${url.pathname + url.search} HTTP/1.1`]
        const all = { ...headers, Host: url.host, Connection: 'close' }
        for (const [key, value] of Object.entries(all)) lines.push(`${key}: ${value}`)
        if (payload) lines.push(`Content-Length: ${payload.length}`)
        secure.write(lines.join('\r\n') + '\r\n\r\n')
        if (payload) secure.write(payload)
        const chunks = []
        secure.on('data', (chunk) => chunks.push(chunk))
        secure.on('end', () => {
          try {
            resolve(parseHttpResponse(Buffer.concat(chunks)))
          } catch (error) {
            reject(error)
          }
        })
        secure.on('error', reject)
      })
      secure.on('error', reject)
    })
    connect.on('timeout', () => connect.destroy(new Error('代理连接超时')))
    connect.on('error', reject)
    connect.end()
  })
}

async function request(target, options = {}) {
  const opts = { method: 'GET', headers: {}, body: undefined, timeout: 30000, ...options }
  const proxy = currentProxy()
  if (proxy) {
    try {
      return await requestViaProxy(proxy, target, opts)
    } catch (error) {
      const code = String(error && error.code || '')
      const retryable = code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'ENOTFOUND'
      if (!retryable) throw error
      // 代理没开：直接再试一次，别把面板吓成「Google 连不上」。
    }
  }
  return requestDirect(target, opts)
}

async function jsonRequest(target, { method = 'GET', headers = {}, body, timeout = 30000 } = {}) {
  const response = await request(target, {
    method,
    headers: { Accept: 'application/json', ...headers },
    body,
    timeout,
  })
  const text = response.body.toString('utf8')
  let data
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    data = null
  }
  if (response.status < 200 || response.status >= 300) {
    const detail = data && (data.error_description || (data.error && (data.error.message || data.error.status)))
    throw new Error(`HTTP ${response.status}${detail ? '：' + detail : (text ? '：' + text.slice(0, 200) : '')}`)
  }
  if (data === null) throw new Error('响应不是合法 JSON')
  return data
}

/* ── 凭据 ────────────────────────────────────────────────────────────────── */

function credentials() {
  try {
    const service = typeof pluginCtx?.get === 'function' ? pluginCtx.get('credentials') : undefined
    return service && typeof service.resolve === 'function' ? service : undefined
  } catch {
    return undefined
  }
}

async function readCredential(ref) {
  const service = credentials()
  if (service) {
    try {
      const hit = await service.resolve(ref)
      if (hit && typeof hit.value === 'string' && hit.value.length > 0) return hit.value
    } catch { /* 读失败按未配置处理 */ }
  }
  const ambient = process.env[ref]
  if (typeof ambient === 'string' && ambient.trim().length > 0) return ambient.trim()
  return ''
}

async function writeCredential(ref, value) {
  const service = credentials()
  if (!service || typeof service.set !== 'function') throw new Error('这个 profile 没有可写的凭据服务')
  await service.set(ref, value)
}

async function deleteCredential(ref) {
  const service = credentials()
  if (!service || typeof service.unset !== 'function') return
  try { await service.unset(ref) } catch { /* 已经不存在 */ }
}

/* ── Google OAuth ────────────────────────────────────────────────────────── */

let accessCache = { token: '', expiresAt: 0 }
let pendingOAuth = null

async function googleClient() {
  const clientId = await readCredential(CRED.clientId)
  const clientSecret = await readCredential(CRED.clientSecret)
  if (!clientId || !clientSecret) throw new Error('还没有配置 Google OAuth 客户端（Client ID / Client Secret）')
  return { clientId, clientSecret }
}

async function googleConnected() {
  return (await readCredential(CRED.refresh)).length > 0
}

async function googleAccessToken(force = false) {
  if (!force && accessCache.token && Date.now() < accessCache.expiresAt - 60000) return accessCache.token
  const refresh = await readCredential(CRED.refresh)
  if (!refresh) throw new Error('Google 还没授权')
  const { clientId, clientSecret } = await googleClient()
  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refresh,
    grant_type: 'refresh_token',
  })
  const data = await jsonRequest('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  })
  accessCache = {
    token: String(data.access_token || ''),
    expiresAt: Date.now() + Math.max(60, Number(data.expires_in || 3600) - 60) * 1000,
  }
  if (!accessCache.token) throw new Error('Google 没有返回 access_token')
  return accessCache.token
}

async function googleApi(url, options = {}) {
  const token = await googleAccessToken()
  return jsonRequest(url, {
    ...options,
    headers: { Authorization: 'Bearer ' + token, ...(options.headers || {}) },
  })
}

function googleMailboxScopesHint() {
  return SCOPES.join(' ')
}

async function exchangeCode(code, redirectUri) {
  const { clientId, clientSecret } = await googleClient()
  const form = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  })
  const data = await jsonRequest('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  })
  if (!data.refresh_token) throw new Error('Google 没有返回 refresh_token；请重试并在授权页勾选全部权限')
  await writeCredential(CRED.refresh, String(data.refresh_token))
  accessCache = {
    token: String(data.access_token || ''),
    expiresAt: Date.now() + Math.max(60, Number(data.expires_in || 3600) - 60) * 1000,
  }
  try {
    const info = await jsonRequest('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: 'Bearer ' + accessCache.token },
    })
    if (info && typeof info.email === 'string') {
      state.settings.googleEmail = info.email
      queueSave()
    }
  } catch { /* 拿不到邮箱不影响授权 */ }
}

function oauthHtml(res, title, detail) {
  const html = `<!doctype html><html lang="zh"><meta charset="utf-8"><title>${title}</title>
<style>body{font:15px/1.7 system-ui,-apple-system,"Segoe UI",sans-serif;max-width:520px;margin:80px auto;padding:0 24px;color:#222}h1{font-size:20px;font-weight:600}code{background:#f2f2f2;border-radius:6px;padding:2px 6px}</style>
<h1>${title}</h1><p>${detail}</p>`
  res.statusCode = 200
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end(html)
}

function closePendingOAuth() {
  if (!pendingOAuth) return
  try { pendingOAuth.server.close() } catch { /* noop */ }
  if (pendingOAuth.timer) clearTimeout(pendingOAuth.timer)
  pendingOAuth = null
}

function startOAuth() {
  closePendingOAuth()
  return new Promise(async (resolve, reject) => {
    let client
    try {
      client = await googleClient()
    } catch (error) {
      reject(error)
      return
    }
    const oauthState = crypto.randomBytes(16).toString('hex')
    const server = http.createServer()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      const redirectUri = `http://127.0.0.1:${port}/oauth2callback`
      const authUrl = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
        client_id: client.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: googleMailboxScopesHint(),
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'true',
        state: oauthState,
      }).toString()

      const timer = setTimeout(() => {
        closePendingOAuth()
      }, 5 * 60 * 1000)
      if (timer.unref) timer.unref()

      pendingOAuth = { server, state: oauthState, redirectUri, timer }

      server.on('request', async (req, res) => {
        const url = new URL(req.url || '/', 'http://127.0.0.1:' + port)
        if (url.pathname !== '/oauth2callback') {
          res.statusCode = 404
          res.end('not found')
          return
        }
        const error = url.searchParams.get('error')
        const code = url.searchParams.get('code')
        const gotState = url.searchParams.get('state')
        if (error) {
          oauthHtml(res, '授权未完成', `Google 返回：<code>${escapeHtml(error)}</code>`)
          closePendingOAuth()
          return
        }
        if (!code || gotState !== oauthState) {
          oauthHtml(res, '授权参数不对', '回调里缺少 code，或 state 不匹配。请回面板重新发起授权。')
          closePendingOAuth()
          return
        }
        try {
          await exchangeCode(code, redirectUri)
          oauthHtml(res, '✅ 授权完成', '已保存 Google 授权。可以关闭这个页面，回到 DSH 的「日程」面板。')
          ctxLoggerInfo('[dsh-agenda] Google OAuth 完成')
        } catch (error_) {
          oauthHtml(res, '授权失败', escapeHtml(error_.message || String(error_)))
          ctxLoggerWarn('[dsh-agenda] Google OAuth 失败：' + (error_ && error_.message ? error_.message : String(error_)))
        } finally {
          closePendingOAuth()
        }
      })

      resolve({ authUrl, redirectUri, port })
    })
  })
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
}

/* ── Google 数据 ─────────────────────────────────────────────────────────── */

const cache = {
  calendars: { at: 0, value: null },
  events: new Map(),
  tasks: new Map(),
}

async function googleCalendars() {
  if (cache.calendars.value && Date.now() - cache.calendars.at < 10 * 60 * 1000) return cache.calendars.value
  const data = await googleApi('https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=100')
  const items = Array.isArray(data.items) ? data.items : []
  const calendars = items.map((item) => ({
    id: String(item.id || ''),
    summary: String(item.summaryOverride || item.summary || item.id || ''),
    primary: item.primary === true,
    color: item.backgroundColor || '',
    accessRole: item.accessRole || '',
  }))
  cache.calendars = { at: Date.now(), value: calendars }
  return calendars
}

async function googleEvents(calendarIds, timeMin, timeMax) {
  const key = calendarIds.slice().sort().join('|') + '|' + timeMin.toISOString() + '|' + timeMax.toISOString()
  const hit = cache.events.get(key)
  if (hit && Date.now() - hit.at < 60 * 1000) return hit.value
  const out = []
  for (const calendarId of calendarIds) {
    const params = new URLSearchParams({
      timeMin: timeMin.toISOString(),
      timeMax: timeMax.toISOString(),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '250',
    })
    const data = await googleApi(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`)
    for (const item of (Array.isArray(data.items) ? data.items : [])) {
      if (item.status === 'cancelled') continue
      out.push({
        id: String(item.id || ''),
        calendarId,
        summary: String(item.summary || '(无标题)'),
        start: (item.start && (item.start.dateTime || item.start.date)) || '',
        end: (item.end && (item.end.dateTime || item.end.date)) || '',
        allDay: !!(item.start && item.start.date && !item.start.dateTime),
        location: String(item.location || ''),
        description: String(item.description || ''),
        htmlLink: String(item.htmlLink || ''),
      })
    }
  }
  out.sort((a, b) => String(a.start).localeCompare(String(b.start)))
  cache.events.set(key, { at: Date.now(), value: out })
  return out
}

async function googleTaskLists() {
  const data = await googleApi('https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=100')
  const items = Array.isArray(data.items) ? data.items : []
  return items.map((item) => ({ id: String(item.id || ''), title: String(item.title || '(未命名清单)') }))
}

async function googleTasks(listId) {
  const hit = cache.tasks.get(listId)
  if (hit && Date.now() - hit.at < 120 * 1000) return hit.value
  const params = new URLSearchParams({ showCompleted: 'true', showHidden: 'false', maxResults: '100' })
  const data = await googleApi(`https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(listId)}/tasks?${params.toString()}`)
  const items = Array.isArray(data.items) ? data.items : []
  const tasks = items.map((item) => ({
    id: String(item.id || ''),
    title: String(item.title || '(无标题)'),
    notes: String(item.notes || ''),
    due: String(item.due || ''),
    status: String(item.status || 'needsAction'),
    completed: String(item.completed || ''),
    updated: String(item.updated || ''),
  }))
  cache.tasks.set(listId, { at: Date.now(), value: tasks })
  return tasks
}

function invalidateCaches() {
  cache.calendars = { at: 0, value: null }
  cache.events.clear()
  cache.tasks.clear()
}

/* ── 通知通道 ────────────────────────────────────────────────────────────── */

let sendTimes = []
let cardSlot = 0

function rateLimited() {
  const now = Date.now()
  sendTimes = sendTimes.filter((at) => now - at < 60 * 1000)
  if (sendTimes.length >= Math.max(1, Number(config.maxPerMinute) || 6)) return true
  sendTimes.push(now)
  return false
}

function inQuietHours() {
  const quiet = state.settings.quietHours || {}
  if (quiet.enabled !== true) return false
  const now = new Date()
  const minutes = now.getHours() * 60 + now.getMinutes()
  const start = parseHhMm(quiet.start, 23 * 60)
  const end = parseHhMm(quiet.end, 7 * 60 + 30)
  if (start === end) return false
  return start < end ? (minutes >= start && minutes < end) : (minutes >= start || minutes < end)
}

function parseHhMm(text, fallback) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(text || ''))
  if (!match) return fallback
  const hours = Math.min(23, Math.max(0, Number(match[1])))
  const minutes = Math.min(59, Math.max(0, Number(match[2])))
  return hours * 60 + minutes
}

async function wechatAvailable() {
  try {
    if (!fs.existsSync(CLAWBOT_TOKEN)) return { available: false, reason: '没有找到 ~/.dsh/clawbot/mcp-token，先扫码登录微信' }
    const token = fs.readFileSync(CLAWBOT_TOKEN, 'utf8').trim()
    if (!token) return { available: false, reason: 'mcp-token 是空的' }
    return { available: true, token }
  } catch (error) {
    return { available: false, reason: error.message || String(error) }
  }
}

async function sendWechat(title, body) {
  const info = await wechatAvailable()
  if (!info.available) return { ok: false, channel: 'wechat', message: info.reason }
  try {
    const origin = webServer && typeof webServer.getOrigin === 'function' ? webServer.getOrigin() : ''
    if (!origin) return { ok: false, channel: 'wechat', message: '取不到本机 Web 地址' }
    const text = `${title}\n${body}`.trim().slice(0, 1200)
    const response = await fetch(origin + '/plugins/clawbot/mcp/notify', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + info.token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text, source: 'Claude' }),
    })
    const data = await response.json().catch(() => null)
    if (response.ok && data && data.ok) return { ok: true, channel: 'wechat', message: data.deferred ? '微信此刻不能主动发，已存入摘要' : '已发送到微信' }
    const message = (data && data.message) || `HTTP ${response.status}`
    if (/mcpBridge|not enabled|403/i.test(message)) {
      return { ok: false, channel: 'wechat', message: message + '（在 wechat-clawbot 设置里确认「MCP 桥」是开着的）' }
    }
    return { ok: false, channel: 'wechat', message }
  } catch (error) {
    return { ok: false, channel: 'wechat', message: error.message || String(error) }
  }
}

function powershellEncoded(script) {
  return Buffer.from(script, 'utf16le').toString('base64')
}

async function sendSystem(title, body) {
  if (process.platform !== 'win32') return { ok: false, channel: 'system', message: '系统通知只在 Windows 上实现' }
  try {
    await new Promise((resolve, reject) => {
      execFile('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', TOAST_PS1,
      ], {
        timeout: 25000,
        windowsHide: true,
        env: {
          ...process.env,
          DSH_AGENDA_TITLE: String(title).slice(0, 200),
          DSH_AGENDA_BODY: String(body).slice(0, 800),
        },
      }, (error, stdout, stderr) => {
        if (error) {
          reject(new Error((stderr && String(stderr).trim()) || error.message))
          return
        }
        resolve(stdout)
      })
    })
    return { ok: true, channel: 'system', message: '已发送到 Windows 通知中心（DSH 日程）' }
  } catch (error) {
    const card = sendSystemCard(title, body)
    return { ...card, message: `Toast 不可用，已退回桌面卡片：${error.message}` }
  }
}

function sendSystemCard(title, body) {
  if (process.platform !== 'win32') return { ok: false, channel: 'system', message: '系统通知只在 Windows 上实现' }
  // 兜底：AUMID 注册失败/Toast 被拒时，用 WPF 角落卡片。
  const slot = cardSlot % 3
  cardSlot = (cardSlot + 1) % 100000
  const script = [
    'Add-Type -AssemblyName PresentationFramework',
    'Add-Type -AssemblyName PresentationCore',
    'Add-Type -AssemblyName WindowsBase',
    '$title = $env:DSH_AGENDA_TITLE',
    '$body = $env:DSH_AGENDA_BODY',
    '$slot = 0',
    '[void][int]::TryParse($env:DSH_AGENDA_SLOT, [ref]$slot)',
    "if (-not $title) { $title = 'DSH' }",
    '$w = New-Object System.Windows.Window',
    '$w.Width = 380',
    "$w.SizeToContent = 'Height'",
    '$w.Topmost = $true',
    '$w.ShowInTaskbar = $false',
    '$w.ShowActivated = $false',
    "$w.WindowStyle = 'None'",
    '$w.AllowsTransparency = $true',
    "$w.Background = 'Transparent'",
    "$w.ResizeMode = 'NoResize'",
    '$border = New-Object System.Windows.Controls.Border',
    '$border.CornerRadius = 10',
    "$border.Background = '#F21F1F1F'",
    "$border.BorderBrush = '#55FFFFFF'",
    '$border.BorderThickness = 1',
    '$border.Padding = 16',
    '$border.Margin = 10',
    '$sp = New-Object System.Windows.Controls.StackPanel',
    '$t1 = New-Object System.Windows.Controls.TextBlock',
    '$t1.Text = $title',
    "$t1.Foreground = 'White'",
    '$t1.FontSize = 15',
    "$t1.FontWeight = 'SemiBold'",
    "$t1.TextWrapping = 'Wrap'",
    '$t2 = New-Object System.Windows.Controls.TextBlock',
    '$t2.Text = $body',
    "$t2.Foreground = '#CCCCCC'",
    '$t2.FontSize = 12',
    "$t2.Margin = '0,6,0,0'",
    "$t2.TextWrapping = 'Wrap'",
    '[void]$sp.Children.Add($t1)',
    '[void]$sp.Children.Add($t2)',
    '$border.Child = $sp',
    '$w.Content = $border',
    '$w.Add_MouseDown({ $w.Close() })',
    '$w.Add_Loaded({',
    '  $area = [System.Windows.SystemParameters]::WorkArea',
    '  $w.Left = $area.Right - $w.ActualWidth - 24',
    '  $w.Top = $area.Bottom - $w.ActualHeight - 24 - ($slot * 132)',
    '  $timer = New-Object System.Windows.Threading.DispatcherTimer',
    '  $timer.Interval = [TimeSpan]::FromSeconds(8)',
    '  $timer.Add_Tick({ $timer.Stop(); $w.Close() })',
    '  $timer.Start()',
    '})',
    '$w.ShowDialog() | Out-Null',
  ].join('\n')
  try {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', powershellEncoded(script)], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        DSH_AGENDA_TITLE: String(title).slice(0, 120),
        DSH_AGENDA_BODY: String(body).slice(0, 300),
        DSH_AGENDA_SLOT: String(slot),
      },
    })
    child.unref()
    return { ok: true, channel: 'system', message: '已弹出桌面卡片（8 秒后消失，点一下可关）' }
  } catch (error) {
    return { ok: false, channel: 'system', message: error.message || String(error) }
  }
}

async function sendWebhook(title, body, extra) {
  const url = String(state.settings.webhookUrl || '').trim()
  if (!url) return { ok: false, channel: 'webhook', message: '还没有填 Webhook 地址' }
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, text: title + '\n' + body, body, ...extra, at: new Date().toISOString() }),
    })
    return { ok: response.ok, channel: 'webhook', message: response.ok ? '已发送' : `HTTP ${response.status}` }
  } catch (error) {
    return { ok: false, channel: 'webhook', message: error.message || String(error) }
  }
}

const NTFY_TAGS = { error: 'warning', decision: 'question', done: 'white_check_mark', reminder: 'alarm_clock', test: 'bell', system: 'bell' }

function ntfyHeaders(kind, urgent) {
  const priority = kind === 'error' ? 5 : kind === 'decision' ? 4 : (urgent ? 4 : 3)
  return { priority, tags: NTFY_TAGS[kind] || 'bell' }
}

function rfc2047(value) {
  const text = String(value || '').replace(/[\r\n]+/g, ' ').trim()
  if (!text) return ''
  if (/^[\x20-\x7E]*$/.test(text)) return text.slice(0, 200)
  return '=?UTF-8?B?' + Buffer.from(text, 'utf8').toString('base64') + '?='
}

function ntfyTarget() {
  return String(state.settings.ntfyUrl || config.ntfyUrl || '').trim()
}

async function sendNtfy(title, body, meta = {}) {
  const url = ntfyTarget()
  if (!url) return { ok: false, channel: 'ntfy', message: '还没有填 ntfy topic 地址' }
  try {
    const { priority, tags } = ntfyHeaders(meta.kind, meta.urgent === true)
    const headers = {
      'Content-Type': 'text/plain; charset=utf-8',
      Priority: String(priority),
      Tags: tags,
      Title: rfc2047(title),
    }
    const click = String(state.settings.ntfyClickUrl || '').trim()
    if (click) headers.Click = click
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: String(body || title || '').slice(0, 2000),
    })
    const text = await response.text().catch(() => '')
    return { ok: response.ok, channel: 'ntfy', message: response.ok ? '已发送' : `HTTP ${response.status}${text ? '：' + text.slice(0, 120) : ''}` }
  } catch (error) {
    return { ok: false, channel: 'ntfy', message: error.message || String(error) }
  }
}

async function sendBark(title, body) {
  const base = String(state.settings.barkUrl || '').trim().replace(/\/+$/, '')
  if (!base) return { ok: false, channel: 'bark', message: '还没有填 Bark 地址' }
  try {
    const url = base + '/' + encodeURIComponent(title) + '/' + encodeURIComponent(body)
    const response = await fetch(url, { headers: { Accept: 'application/json' } })
    const data = await response.json().catch(() => null)
    const ok = response.ok && (!data || data.code === 200)
    return { ok, channel: 'bark', message: ok ? '已发送' : `HTTP ${response.status}${data && data.message ? '：' + data.message : ''}` }
  } catch (error) {
    return { ok: false, channel: 'bark', message: error.message || String(error) }
  }
}

async function sendWecom(title, body) {
  const url = String(state.settings.wecomUrl || '').trim()
  if (!url) return { ok: false, channel: 'wecom', message: '还没有填企业微信群机器人 webhook' }
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msgtype: 'text', text: { content: `${title}\n${body}` } }),
    })
    const data = await response.json().catch(() => null)
    const ok = response.ok && (!data || data.errcode === 0)
    return { ok, channel: 'wecom', message: ok ? '已发送' : `HTTP ${response.status}${data && data.errmsg ? '：' + data.errmsg : ''}` }
  } catch (error) {
    return { ok: false, channel: 'wecom', message: error.message || String(error) }
  }
}

async function sendFeishu(title, body) {
  const url = String(state.settings.feishuUrl || '').trim()
  if (!url) return { ok: false, channel: 'feishu', message: '还没有填飞书机器人 webhook' }
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msg_type: 'text', content: { text: `${title}\n${body}` } }),
    })
    const data = await response.json().catch(() => null)
    const ok = response.ok && (!data || data.code === 0 || data.StatusCode === 0)
    return { ok, channel: 'feishu', message: ok ? '已发送' : `HTTP ${response.status}${data && (data.msg || data.StatusMessage) ? '：' + (data.msg || data.StatusMessage) : ''}` }
  } catch (error) {
    return { ok: false, channel: 'feishu', message: error.message || String(error) }
  }
}

function appendLog(entry) {
  state.log.push(entry)
  if (state.log.length > 100) state.log = state.log.slice(-100)
  queueSave()
}

async function dispatch({ kind, title, body, urgent = false, extra = {} }) {
  const settings = state.settings
  if (kind !== 'test' && kind !== 'reminder') {
    if (!settings.events || settings.events[kind] !== true) return []
  }
  const quiet = inQuietHours()
  if (quiet && !urgent && kind !== 'test') {
    appendLog({ at: Date.now(), kind, title, body, skipped: 'quiet-hours', channels: [] })
    return []
  }
  if (kind !== 'test' && rateLimited()) {
    appendLog({ at: Date.now(), kind, title, body, skipped: 'rate-limit', channels: [] })
    return []
  }
  const picked = (name) => {
    if (kind === 'test' && extra && extra.channel) return extra.channel === name
    return settings.channels && settings.channels[name] === true
  }
  const results = []
  if (picked('wechat')) {
    const result = await sendWechat(title, body)
    results.push(result)
    if (!result.ok && kind !== 'test') ctxLoggerWarn(`[${NS}] 微信推送失败：${result.message}`)
  }
  if (picked('system')) results.push(await sendSystem(title, body))
  if (picked('webhook')) results.push(await sendWebhook(title, body, extra))
  if (picked('ntfy') && ntfyTarget()) results.push(await sendNtfy(title, body, { kind, urgent }))
  if (picked('bark')) results.push(await sendBark(title, body))
  if (picked('wecom')) results.push(await sendWecom(title, body))
  if (picked('feishu')) results.push(await sendFeishu(title, body))
  appendLog({ at: Date.now(), kind, title, body, channels: results })
  return results
}

/* ── 会话事件 ────────────────────────────────────────────────────────────── */

let sessionTitleService

function sessionLabel(agent) {
  try {
    const session = agent && agent.session
    if (sessionTitleService && typeof sessionTitleService.get === 'function') {
      const snapshot = sessionTitleService.get(session)
      if (snapshot && typeof snapshot.title === 'string' && snapshot.title.length > 0) return snapshot.title
    }
    const header = session && session.header
    if (header && typeof header.cwd === 'string' && header.cwd.length > 0) return path.basename(header.cwd)
    return String(session && session.id || '').slice(0, 8)
  } catch {
    return ''
  }
}

function isScheduleTurn(agent) {
  try {
    const events = agent && agent.session && typeof agent.session.snapshotEvents === 'function'
      ? agent.session.snapshotEvents()
      : []
    for (let i = events.length - 1, n = 0; i >= 0 && n < 80; i--, n++) {
      const event = events[i]
      if (!event) continue
      if (event.type === 'user/message') {
        return JSON.stringify(event).includes('[SCHEDULE REMINDER BATCH]')
      }
      if (event.type === 'agent/inbox/spliced') {
        const inserted = event.data && event.data.inserted
        if (Array.isArray(inserted)) {
          if (inserted.some((item) => item && item.source && item.source.kind === 'schedule')) return true
          if (inserted.length > 0) return false
        }
      }
    }
  } catch { /* 取不到就按普通回合处理 */ }
  return false
}
function ignored(agent) {
  const session = agent && agent.session
  const id = String(session && session.id || '')
  const extra = Array.isArray(state.settings.ignoreSessions) ? state.settings.ignoreSessions : []
  const patterns = [...(Array.isArray(config.ignoreSessions) ? config.ignoreSessions : []), ...extra]
  if (patterns.includes(id)) return true
  if (state.settings.notifySubagents !== true) {
    const header = session && session.header
    if (header && (header.parentSessionId || header.parent)) return true
  }
  return false
}

const doneCooldown = new Map()

function cooldown(key, ms) {
  const now = Date.now()
  const at = doneCooldown.get(key) || 0
  if (now - at < ms) return false
  doneCooldown.set(key, now)
  if (doneCooldown.size > 200) {
    for (const [k, v] of doneCooldown) if (now - v > 10 * 60 * 1000) doneCooldown.delete(k)
  }
  return true
}

function errorText(error) {
  if (!error) return '未知错误'
  if (typeof error === 'string') return error
  if (typeof error.message === 'string' && error.message) return error.message
  try { return JSON.stringify(error) } catch { return String(error) }
}

function registerSessionListeners() {
  const disposers = []

  const safe = (name, listener) => {
    try {
      disposers.push(pluginCtx.on(name, listener))
    } catch (error) {
      ctxLoggerWarn(`[${NS}] 订阅 ${name} 失败：${errorText(error)}`)
    }
  }

  safe('agent/turn-stopping', (payload) => {
    const agent = payload && payload.agent
    if (!agent || ignored(agent)) return
    if (isScheduleTurn(agent)) return
    const id = String((agent.session && agent.session.id) || agent.id || '')
    if (!cooldown('done:' + id, 60 * 1000)) return
    const label = sessionLabel(agent)
    void dispatch({
      kind: 'done',
      title: `✅ 会话完成${label ? '：' + label : ''}`,
      body: `${new Date().toLocaleString('zh-CN', { hour12: false })}\n${label || id}`,
    })
  })

  safe('agent/error', (payload) => {
    const agent = payload && payload.agent
    if (!agent || ignored(agent)) return
    const label = sessionLabel(agent)
    void dispatch({
      kind: 'error',
      urgent: true,
      title: `❌ 会话出错${label ? '：' + label : ''}`,
      body: errorText(payload.error).slice(0, 600),
    })
  })

  safe('approval/request', (req, next) => {
    try {
      const agent = req && req.agent
      if (agent && !ignored(agent)) {
        const label = sessionLabel(agent)
        const reason = (req.displayReason && (req.displayReason.zh || req.displayReason.en)) || req.reason || ''
        void dispatch({
          kind: 'decision',
          urgent: true,
          title: `🙋 等你批准${label ? '：' + label : ''}`,
          body: `${req.toolName || '工具'}${reason ? '\n' + String(reason).slice(0, 300) : ''}`,
        })
      }
    } catch { /* 通知失败不影响审批本身 */ }
    return next()
  })

  safe('user-questions/request', (request, next) => {
    try {
      const agent = request && request.agent
      if (agent && !ignored(agent)) {
        const label = sessionLabel(agent)
        const first = request.questions && request.questions[0]
        const question = (first && (first.question || first.header)) || '有一个问题需要你回答'
        void dispatch({
          kind: 'decision',
          urgent: true,
          title: `🙋 等你决定${label ? '：' + label : ''}`,
          body: String(question).slice(0, 400),
        })
      }
    } catch { /* noop */ }
    return next()
  })

  return disposers
}

/* ── 定时提醒 ────────────────────────────────────────────────────────────── */

let reminderTimer = null

function formatClock(date) {
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
}

function localDateKey(date) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function alreadyNotified(key) {
  return state.notified[key] === true
}

function markNotified(key) {
  state.notified[key] = true
  queueSave()
  const keys = Object.keys(state.notified)
  if (keys.length > 500) {
    for (const old of keys.slice(0, keys.length - 500)) delete state.notified[old]
  }
}

async function reminderTick() {
  if (state.settings.reminders !== true) return
  const leadMs = Math.max(0, Number(state.settings.leadMinutes) || 0) * 60 * 1000
  const now = Date.now()

  for (const todo of state.localTodos) {
    if (!todo || todo.done === true || !todo.due) continue
    const due = Date.parse(todo.due)
    if (!Number.isFinite(due)) continue
    const key = 'todo:' + todo.id + ':' + todo.due
    if (alreadyNotified(key)) continue
    if (now >= due - leadMs && now <= due + 12 * 60 * 60 * 1000) {
      markNotified(key)
      await dispatch({
        kind: 'reminder',
        urgent: now >= due,
        title: `⏰ 待办：${todo.title}`,
        body: `时间：${new Date(due).toLocaleString('zh-CN', { hour12: false })}${todo.notes ? '\n' + String(todo.notes).slice(0, 200) : ''}`,
      })
    }
  }

  if (await googleConnected().catch(() => false)) {
    try {
      const tasks = await googleTasks(state.settings.googleTaskListId || '@default')
      const hour = Math.min(23, Math.max(0, Number(state.settings.reminderHour) || 9))
      const today = localDateKey(new Date())
      for (const task of tasks) {
        if (task.status === 'completed' || !task.due) continue
        const dueDay = String(task.due).slice(0, 10)
        if (dueDay !== today) continue
        if (new Date().getHours() < hour) continue
        const key = 'gtask:' + task.id + ':' + dueDay
        if (alreadyNotified(key)) continue
        markNotified(key)
        await dispatch({
          kind: 'reminder',
          title: `⏰ 今天到期：${task.title}`,
          body: task.notes ? String(task.notes).slice(0, 200) : '来自 Google Tasks',
        })
      }
    } catch { /* Google 掉线时静默，面板会显示状态 */ }
  }
}

/* ── 视图 ────────────────────────────────────────────────────────────────── */

function publicSettings() {
  return JSON.parse(JSON.stringify(state.settings))
}

async function googleStatus() {
  const connected = await googleConnected()
  const clientId = await readCredential(CRED.clientId)
  const clientSecret = await readCredential(CRED.clientSecret)
  return {
    configured: clientId.length > 0 && clientSecret.length > 0,
    connected,
    email: state.settings.googleEmail || '',
    pending: pendingOAuth !== null,
    proxy: currentProxy(),
  }
}

async function buildAgenda(days) {
  const span = Math.min(31, Math.max(1, Number(days) || 7))
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const end = new Date(start.getTime() + span * 24 * 60 * 60 * 1000)
  const google = await googleStatus()
  let calendars = []
  let events = []
  let tasks = []
  let googleError = ''
  if (google.connected) {
    try {
      calendars = await googleCalendars()
      const ids = Array.isArray(state.settings.googleCalendarIds) && state.settings.googleCalendarIds.length > 0
        ? state.settings.googleCalendarIds
        : ['primary']
      events = await googleEvents(ids, start, end)
      tasks = await googleTasks(state.settings.googleTaskListId || '@default')
      google.email = state.settings.googleEmail || ''
    } catch (error) {
      googleError = errorText(error)
    }
  }
  return {
    now: now.toISOString(),
    days: span,
    google: { ...google, error: googleError },
    calendars,
    events,
    tasks,
    localTodos: state.localTodos,
    settings: publicSettings(),
    log: state.log.slice(-20),
    wechat: await wechatChannelStatus(),
  }
}

async function wechatChannelStatus() {
  const info = await wechatAvailable()
  if (!info.available) return { available: false, reason: info.reason }
  try {
    const origin = webServer && typeof webServer.getOrigin === 'function' ? webServer.getOrigin() : ''
    if (origin) {
      const response = await fetch(origin + '/plugins/clawbot/mcp/status')
      const data = await response.json().catch(() => null)
      if (data && data.enabled === false) return { available: false, reason: '微信 MCP 桥是关着的' }
    }
  } catch { /* 状态查不到就当可用，真发时再看错误 */ }
  return { available: true }
}

/* ── HTTP 路由 ───────────────────────────────────────────────────────────── */

let webServer = null
let config = { ...CONFIG_DEFAULTS }

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(body)
}

function readBody(req, limit = 2 << 20) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function readJson(req) {
  const text = await readBody(req)
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('请求体不是合法 JSON')
  }
}

function methodOf(req) {
  return String(req.method || 'GET').toUpperCase()
}

function newId() {
  return crypto.randomBytes(8).toString('hex')
}

function registerRoutes() {
  const routes = []
  const guard = (handler) => async (req, res) => {
    try {
      const connection = typeof pluginCtx?.get === 'function' ? pluginCtx.get('connection') : undefined
      const rejection = connection && typeof connection.requestRejection === 'function'
        ? connection.requestRejection(req)
        : undefined
      if (rejection !== undefined && rejection !== null && rejection !== false) {
        res.statusCode = typeof rejection === 'number' ? rejection : 403
        res.end()
        return
      }
    } catch { /* 校验器坏了不挡自己 */ }
    try {
      await handler(req, res)
    } catch (error) {
      sendJson(res, 500, { ok: false, message: errorText(error) })
    }
  }

  const register = (method, path, handler) => {
    routes.push(webServer.register({
      kind: 'exact',
      path: ROUTE_BASE + path,
      handler: guard(async (req, res) => {
        if (methodOf(req) !== method) {
          sendJson(res, 405, { ok: false, message: 'method not allowed' })
          return
        }
        await handler(req, res)
      }),
    }))
  }

  register('GET', '/state', async (req, res) => {
    sendJson(res, 200, {
      ok: true,
      google: await googleStatus(),
      settings: publicSettings(),
      wechat: await wechatChannelStatus(),
      defaultSettings: defaultSettings(),
      platform: process.platform,
      statePath: STATE_FILE,
    })
  })

  register('GET', '/agenda', async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    sendJson(res, 200, { ok: true, ...(await buildAgenda(url.searchParams.get('days'))) })
  })

  register('POST', '/settings', async (req, res) => {
    const body = await readJson(req)
    if (!body || typeof body.settings !== 'object' || body.settings === null) {
      sendJson(res, 400, { ok: false, message: 'settings 必须是对象' })
      return
    }
    state.settings = deepMerge(state.settings, body.settings)
    if (state.settings.quietHours) {
      state.settings.quietHours.start = String(state.settings.quietHours.start || '23:00')
      state.settings.quietHours.end = String(state.settings.quietHours.end || '07:30')
    }
    state.settings.leadMinutes = Math.min(1440, Math.max(0, Number(state.settings.leadMinutes) || 0))
    invalidateCaches()
    queueSave()
    sendJson(res, 200, { ok: true, settings: publicSettings() })
  })

  register('POST', '/refresh', async (req, res) => {
    invalidateCaches()
    sendJson(res, 200, { ok: true })
  })

  register('POST', '/notify/test', async (req, res) => {
    const body = await readJson(req)
    const channel = typeof body.channel === 'string' ? body.channel : ''
    const results = await dispatch({
      kind: 'test',
      title: '🔔 DSH 日程测试',
      body: `这是一条测试通知（${new Date().toLocaleString('zh-CN', { hour12: false })}）。收到说明通道是通的。`,
      extra: { channel },
    })
    sendJson(res, 200, { ok: true, results })
  })

  /* 本地待办（没连 Google 时用） */
  register('POST', '/todos/add', async (req, res) => {
    const body = await readJson(req)
    const title = String(body.title || '').trim()
    if (!title) {
      sendJson(res, 400, { ok: false, message: '标题不能为空' })
      return
    }
    const todo = {
      id: newId(),
      title: title.slice(0, 200),
      notes: String(body.notes || '').slice(0, 2000),
      due: body.due ? String(body.due) : '',
      done: false,
      createdAt: Date.now(),
    }
    state.localTodos.push(todo)
    queueSave()
    sendJson(res, 200, { ok: true, todo })
  })

  register('PATCH', '/todos/update', async (req, res) => {
    const body = await readJson(req)
    const todo = state.localTodos.find((item) => item.id === body.id)
    if (!todo) {
      sendJson(res, 404, { ok: false, message: '没有这个待办' })
      return
    }
    if (typeof body.title === 'string' && body.title.trim()) todo.title = body.title.trim().slice(0, 200)
    if (typeof body.notes === 'string') todo.notes = body.notes.slice(0, 2000)
    if (typeof body.due === 'string') todo.due = body.due
    if (typeof body.done === 'boolean') todo.done = body.done
    queueSave()
    sendJson(res, 200, { ok: true, todo })
  })

  register('DELETE', '/todos/remove', async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const id = url.searchParams.get('id') || ''
    const before = state.localTodos.length
    state.localTodos = state.localTodos.filter((item) => item.id !== id)
    queueSave()
    sendJson(res, 200, { ok: state.localTodos.length !== before })
  })

  /* Google Tasks */
  register('POST', '/tasks/add', async (req, res) => {
    const body = await readJson(req)
    const title = String(body.title || '').trim()
    if (!title) {
      sendJson(res, 400, { ok: false, message: '标题不能为空' })
      return
    }
    if (!(await googleConnected())) {
      sendJson(res, 200, { ok: false, code: 'not-connected', message: 'Google 还没授权' })
      return
    }
    const payload = { title: title.slice(0, 200) }
    if (body.notes) payload.notes = String(body.notes).slice(0, 2000)
    if (body.due) payload.due = String(body.due)
    const task = await googleApi(`https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(state.settings.googleTaskListId || '@default')}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    invalidateCaches()
    sendJson(res, 200, { ok: true, task })
  })

  register('PATCH', '/tasks/update', async (req, res) => {
    const body = await readJson(req)
    const id = String(body.id || '')
    if (!id) {
      sendJson(res, 400, { ok: false, message: '缺少 id' })
      return
    }
    const payload = {}
    if (typeof body.title === 'string' && body.title.trim()) payload.title = body.title.trim().slice(0, 200)
    if (typeof body.notes === 'string') payload.notes = body.notes.slice(0, 2000)
    if (typeof body.due === 'string') payload.due = body.due
    if (typeof body.completed === 'boolean') payload.status = body.completed ? 'completed' : 'needsAction'
    const task = await googleApi(`https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(state.settings.googleTaskListId || '@default')}/tasks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    invalidateCaches()
    sendJson(res, 200, { ok: true, task })
  })

  register('DELETE', '/tasks/remove', async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const id = url.searchParams.get('id') || ''
    if (!id) {
      sendJson(res, 400, { ok: false, message: '缺少 id' })
      return
    }
    await googleApi(`https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(state.settings.googleTaskListId || '@default')}/tasks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
    invalidateCaches()
    sendJson(res, 200, { ok: true })
  })

  register('POST', '/events', async (req, res) => {
    const body = await readJson(req)
    if (!(await googleConnected())) {
      sendJson(res, 200, { ok: false, code: 'not-connected', message: 'Google 还没授权' })
      return
    }
    const summary = String(body.summary || '').trim()
    if (!summary) {
      sendJson(res, 400, { ok: false, message: '标题不能为空' })
      return
    }
    const start = String(body.start || '')
    const end = String(body.end || start)
    if (!start) {
      sendJson(res, 400, { ok: false, message: '缺少开始时间' })
      return
    }
    const calendarId = String(body.calendarId || 'primary')
    const payload = {
      summary: summary.slice(0, 200),
      start: { dateTime: start },
      end: { dateTime: end },
    }
    if (body.description) payload.description = String(body.description).slice(0, 4000)
    if (body.location) payload.location = String(body.location).slice(0, 300)
    const event = await googleApi(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    invalidateCaches()
    sendJson(res, 200, { ok: true, event: { id: event.id, htmlLink: event.htmlLink } })
  })

  register('POST', '/google/start', async (req, res) => {
    try {
      const started = await startOAuth()
      sendJson(res, 200, { ok: true, authUrl: started.authUrl, redirectUri: started.redirectUri })
    } catch (error) {
      sendJson(res, 200, { ok: false, code: 'no-client', message: errorText(error) })
    }
  })

  register('POST', '/google/disconnect', async (req, res) => {
    await deleteCredential(CRED.refresh)
    accessCache = { token: '', expiresAt: 0 }
    state.settings.googleEmail = ''
    invalidateCaches()
    queueSave()
    sendJson(res, 200, { ok: true })
  })

  register('POST', '/google/lists', async (req, res) => {
    if (!(await googleConnected())) {
      sendJson(res, 200, { ok: false, code: 'not-connected', message: 'Google 还没授权' })
      return
    }
    try {
      const calendars = await googleCalendars()
      const lists = await googleTaskLists()
      sendJson(res, 200, { ok: true, calendars, taskLists: lists })
    } catch (error) {
      sendJson(res, 200, { ok: false, message: errorText(error) })
    }
  })

  return routes
}

/* ── 插件 ────────────────────────────────────────────────────────────────── */

function textOutput() {
  return {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
    render: (_args, value) => [{ type: 'text', text: String(value && value.text ? value.text : '') }],
  }
}

async function agendaListText(days) {
  const now = new Date()
  const end = new Date(now.getTime() + days * 24 * 60 * 60 * 1000)
  const lines = []
  if (await googleConnected().catch(() => false)) {
    try {
      const ids = Array.isArray(state.settings.googleCalendarIds) && state.settings.googleCalendarIds.length > 0
        ? state.settings.googleCalendarIds
        : ['primary']
      const events = await googleEvents(ids, now, end)
      for (const event of events.slice(0, 30)) {
        lines.push(`[event] ${event.allDay ? event.start.slice(0, 10) + ' all-day' : event.start}  ${event.summary}`)
      }
      const tasks = await googleTasks(state.settings.googleTaskListId || '@default')
      for (const task of tasks.filter((item) => item.status !== 'completed').slice(0, 20)) {
        lines.push(`[google-task] ${String(task.due || '').slice(0, 10)}  ${task.title}`)
      }
    } catch (error) {
      lines.push('[google-error] ' + (error.message || String(error)))
    }
  }
  for (const todo of state.localTodos.filter((item) => !item.done).slice(0, 20)) {
    lines.push(`[todo] ${todo.due || ''}  ${todo.title}`)
  }
  if (lines.length === 0) return 'nothing scheduled'
  return lines.join('\n').slice(0, 4000)
}

function registerAgendaTools(ctx, disposers) {
  let tools
  try { tools = ctx.tools } catch { tools = undefined }
  if (!tools || typeof tools.register !== 'function') return

  const statusTool = {
    name: 'agenda_status',
    description: 'Report the DSH agenda plugin state: whether Google is connected, open local todo count, and which notification channels are enabled. Read-only.',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: textOutput(),
    async execute() {
      const connected = await googleConnected().catch(() => false)
      const channels = state.settings.channels || {}
      const open = state.localTodos.filter((item) => !item.done).length
      const lines = [
        'google=' + (connected ? 'connected' : 'not-connected'),
        'google_email=' + (state.settings.googleEmail || ''),
        'open_local_todos=' + open,
        'channels=' + Object.keys(channels).filter((key) => channels[key] === true).join(','),
        'ntfy_url=' + (state.settings.ntfyUrl || ''),
      ]
      return { text: lines.join('\n') }
    },
  }

  const listTool = {
    name: 'agenda_list',
    description: 'List upcoming calendar events, Google Tasks, and local to-dos in the next N days. Read-only; output is bounded.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        days: { type: 'integer', minimum: 1, maximum: 30, description: 'How many days ahead to include. Default 3.' },
      },
      required: [],
    },
    output: textOutput(),
    async execute(args) {
      const days = Number(args && args.days)
      return { text: await agendaListText(Number.isFinite(days) && days >= 1 ? Math.min(30, Math.floor(days)) : 3) }
    },
  }

  const addTool = {
    name: 'agenda_add_todo',
    description: 'Add a local to-do to the DSH agenda panel. It appears in the sidebar panel and in reminder scans. Returns the new id.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: 'string', description: 'What needs doing.' },
        due: { type: 'string', description: 'Optional due time: ISO 8601 or YYYY-MM-DD.' },
        notes: { type: 'string', description: 'Optional notes.' },
      },
      required: ['title'],
    },
    output: textOutput(),
    async execute(args) {
      const title = String((args && args.title) || '').trim()
      if (!title) return { text: 'error: title is required' }
      let due = String((args && args.due) || '').trim()
      if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) {
        const parsed = Date.parse(due)
        due = Number.isFinite(parsed) ? new Date(parsed).toISOString() : ''
      }
      const todo = {
        id: crypto.randomBytes(8).toString('hex'),
        title: title.slice(0, 200),
        notes: String((args && args.notes) || '').slice(0, 2000),
        due,
        done: false,
        createdAt: Date.now(),
      }
      state.localTodos.push(todo)
      queueSave()
      return { text: `added todo ${todo.id}: ${todo.title}${due ? ' (due ' + due + ')' : ''}` }
    },
  }

  disposers.push(tools.register(statusTool))
  disposers.push(tools.register(listTool))
  disposers.push(tools.register(addTool))
}

export const inject = ['webServer', 'tools']

export function apply(ctx, rawConfig) {
  pluginCtx = ctx
  config = { ...CONFIG_DEFAULTS, ...(rawConfig && typeof rawConfig === 'object' ? rawConfig : {}) }
  if (!Array.isArray(config.ignoreSessions)) config.ignoreSessions = [...CONFIG_DEFAULTS.ignoreSessions]
  try {
    ctxLoggerWarn = (message) => ctx.logger?.warn?.(message)
    ctxLoggerInfo = (message) => ctx.logger?.info?.(message)
  } catch { /* 日志缺失不影响功能 */ }

  webServer = (() => {
    try {
      const viaGet = typeof ctx.get === 'function' ? ctx.get('webServer') : undefined
      if (viaGet) return viaGet
    } catch { /* 取不到当没有 */ }
    try { return ctx.webServer } catch { return undefined }
  })()

  try {
    sessionTitleService = typeof ctx.get === 'function' ? ctx.get('sessionTitle') : undefined
  } catch {
    sessionTitleService = undefined
  }

  loadState()
  // 一次性迁移：默认打开 ntfy 开关。地址留空，由面板填写，不写死 topic。
  if (!state.migrations || typeof state.migrations !== 'object') state.migrations = {}
  if (state.migrations.ntfyOn !== true) {
    state.settings.channels.ntfy = true
    state.migrations.ntfyOn = true
  }
  saveStateNow()

  const disposers = []

  if (webServer && typeof webServer.register === 'function') {
    for (const dispose of registerRoutes()) disposers.push(dispose)
  } else {
    ctxLoggerWarn(`[${NS}] 没有可用的 webServer，面板会读不到数据。`)
  }

  for (const dispose of registerSessionListeners()) disposers.push(dispose)

  registerAgendaTools(ctx, disposers)

  const pollMs = Math.max(15000, Number(config.pollMs) || 60000)
  reminderTimer = setInterval(() => {
    void reminderTick().catch((error) => ctxLoggerWarn(`[${NS}] 提醒扫描失败：${errorText(error)}`))
  }, pollMs)
  if (reminderTimer.unref) reminderTimer.unref()
  setTimeout(() => {
    void reminderTick().catch(() => {})
  }, 5000).unref?.()

  return ctx.effect(() => () => {
    for (const dispose of disposers) {
      try { dispose() } catch { /* noop */ }
    }
    if (reminderTimer) clearInterval(reminderTimer)
    reminderTimer = null
    closePendingOAuth()
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = null
    saveStateNow()
  })
}

export const __test = { sendSystem, sendNtfy, ntfyHeaders, isScheduleTurn }











