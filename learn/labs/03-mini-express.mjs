/** 第 3 章实验：用 60 行写一个迷你 Express，看清中间件是什么。运行：node learn/labs/03-mini-express.mjs */
import http from 'node:http'
import { check, say, title } from './lib.mjs'

/** 中间件就是一条流水线：每个函数要么结束响应，要么调用 next() 交给下一个 */
function createApp() {
  const layers = []
  const add = (method, path, fns) => fns.forEach(fn => layers.push({ method, path, fn }))
  const app = {
    use: (...fns) => add(null, null, fns),
    get: (path, ...fns) => add('GET', path, fns),
    post: (path, ...fns) => add('POST', path, fns),
    listen: () => new Promise(resolve => {
      const server = http.createServer((req, res) => {
        res.status = code => { res.statusCode = code; return res }
        res.json = data => { res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(data)) }
        let i = 0
        const next = async err => {
          const layer = layers[i++]
          if (err) { res.status(500).json({ error: '服务器内部错误' }); return }
          if (!layer) { res.status(404).json({ error: '没有这个接口' }); return }
          const hit = (!layer.method || layer.method === req.method) && matchPath(layer.path, req)
          if (!hit) return next()
          try { await layer.fn(req, res, next) } catch (e) { next(e) }   // Express 5 也会接住异步错误
        }
        next()
      })
      server.listen(0, '127.0.0.1', () => resolve(server))
    }),
  }
  return app
}

/** '/kbs/:id' 能匹配 '/kbs/7'，并把 7 放进 req.params.id */
function matchPath(pattern, req) {
  if (!pattern) return true
  const names = []
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, n) => { names.push(n); return '([^/]+)' })}$`)
  const m = new URL(req.url, 'http://x').pathname.match(re)
  if (m) req.params = Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])]))
  return Boolean(m)
}

const app = createApp()
app.use((req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); next() })
const requireAuth = (req, res, next) =>
  req.headers.authorization === 'Bearer token-1' ? next() : res.status(401).json({ error: '未登录' })
app.get('/healthz', (req, res) => res.json({ status: 'ok' }))
app.get('/kbs/:id', requireAuth, (req, res) => res.json({ id: Number(req.params.id) }))
app.get('/boom', async () => { throw new Error('数据库断了') })

const server = await app.listen()
const base = `http://127.0.0.1:${server.address().port}`
const hit = async (path, headers) => { const r = await fetch(base + path, { headers }); return { status: r.status, body: await r.json(), headers: r.headers } }

title('一、同一个请求，被流水线上不同的人拦下')
for (const [name, path, headers] of [
  ['健康检查', '/healthz'], ['没带令牌', '/kbs/7'], ['带了令牌', '/kbs/7', { authorization: 'Bearer token-1' }],
  ['地址写错', '/nope'], ['处理函数抛错', '/boom'],
]) {
  const r = await hit(path, headers)
  say(`${name.padEnd(8, '　')} ${path.padEnd(10)} → ${r.status}  ${JSON.stringify(r.body)}`)
}
title('二、检查结论')
check((await hit('/kbs/7')).status === 401, '没登录时，requireAuth 直接结束响应，后面的函数不会执行')
check((await hit('/kbs/7', { authorization: 'Bearer token-1' })).body.id === 7, '登录后请求走到终点')
check((await hit('/boom')).body.error === '服务器内部错误', '出错时给用户通用提示，细节只留在服务器日志')
check((await hit('/nope')).headers.get('x-content-type-options') === 'nosniff', '安全响应头加在最前面，连 404 也带着')
server.close()
