/** 第 5 章实验二：先攻破一个接口，再把它修好。运行：node learn/labs/05b-attack-api.mjs */
import { randomBytes } from 'node:crypto'
import express from 'express'
import { check, say, think, title } from './lib.mjs'

/** 同一个小系统，safe 为 true 时补上三处检查。每一处都只有一行 */
async function start(safe) {
  const users = new Map([[1, { id: 1, name: '小明', role: 'user', password: 'a' }], [2, { id: 2, name: '小红', role: 'user', password: 'b' }]])
  const salaries = new Map([[101, { id: 101, owner: 1, text: '小明 月薪 12000' }], [102, { id: 102, owner: 2, text: '小红 月薪 15000' }]])
  const sessions = new Map()
  const app = express()
  app.use(express.json(), express.urlencoded({ extended: false }))
  app.post('/login', (req, res) => {
    const user = [...users.values()].find(u => u.name === req.body.name && u.password === req.body.password)
    if (!user) return res.status(401).json({ error: '用户名或密码错误' })
    const sid = randomBytes(16).toString('hex'); sessions.set(sid, user.id)
    res.setHeader('Set-Cookie', `sid=${sid}; HttpOnly; Path=/${safe ? '; SameSite=Lax' : '; SameSite=None; Secure'}`)   // 修复三
    res.json({ ok: true })
  })
  const requireAuth = (req, res, next) => { req.user = users.get(sessions.get(/sid=(\w+)/.exec(req.headers.cookie ?? '')?.[1])); req.user ? next() : res.status(401).json({ error: '未登录' }) }
  app.get('/salary/:id', requireAuth, (req, res) => {
    const doc = salaries.get(Number(req.params.id))
    if (safe && doc?.owner !== req.user.id) return res.status(403).json({ error: '无权限' })                              // 修复一
    res.json(doc)
  })
  app.patch('/me', requireAuth, (req, res) => {
    Object.assign(req.user, safe ? { name: String(req.body.name) } : req.body)                                           // 修复二
    res.json({ name: req.user.name, role: req.user.role })
  })
  app.post('/me/password', requireAuth, (req, res) => { req.user.password = req.body.password; res.json({ ok: true }) })
  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)) })
  return { base: `http://127.0.0.1:${server.address().port}`, users, close: () => server.close() }
}

/** 模拟浏览器对 Cookie 的规则：自动带上。只有 SameSite=Lax 的 Cookie，不会跟着别的网站发出的 POST 走 */
function browser(base) {
  let cookie = '', lax = false
  return async (method, path, body, { fromEvilSite = false, form = false } = {}) => {
    const headers = { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' }
    if (cookie && !(fromEvilSite && lax)) headers.cookie = cookie
    const res = await fetch(base + path, { method, headers, body: body && (form ? new URLSearchParams(body) : JSON.stringify(body)) })
    const set = res.headers.get('set-cookie')
    if (set) { cookie = set.split(';')[0]; lax = /SameSite=Lax/.test(set) }
    return { status: res.status, body: await res.json() }
  }
}

const result = {}
for (const safe of [false, true]) {
  const api = await start(safe), ming = browser(api.base)
  await ming('POST', '/login', { name: '小明', password: 'a' })
  title(safe ? '补上三行检查之后' : '有漏洞的版本：每个接口都要求登录，看起来挺安全')

  const own = await ming('GET', '/salary/101'), others = await ming('GET', '/salary/102')
  say(`攻击一　把地址里的 101 改成 102　　　　→ ${others.status} ${JSON.stringify(others.body)}`)
  const me = await ming('PATCH', '/me', { name: '小明', role: 'admin' })
  say(`攻击二　改昵称时多塞一个 role　　　　　→ ${JSON.stringify(me.body)}`)
  // 小明登录着这个系统，同时打开了一个恶意网页。网页里有一个自动提交的表单
  const evil = await ming('POST', '/me/password', { password: 'hacked' }, { fromEvilSite: true, form: true })
  say(`攻击三　恶意网页替小明提交"改密码"　　　→ ${evil.status}，小明的密码现在是 ${api.users.get(1).password}`)
  result[safe] = { own: own.status, idor: others.status, role: me.body.role, password: api.users.get(1).password }
  api.close()
}
title('结论')
check(result[false].idor === 200 && result[true].idor === 403 && result[true].own === 200, '一、越权访问：查了"登录没有"，还要查"这一份是不是他的"')
check(result[false].role === 'admin' && result[true].role === 'user', '二、批量赋值：不要把请求内容整个写进数据，只取你允许改的字段')
check(result[false].password === 'hacked' && result[true].password === 'a', '三、跨站请求伪造：Cookie 会被浏览器自动带上，所以要限制别的网站发来的请求')
think('这个项目把令牌放在 Authorization 请求头里，不用 Cookie。为什么它天生不怕攻击三？代价又是什么？')
