/**
 * 结业项目的自动验收，一步一步来，停在第一个没做对的地方。
 *
 *   node learn/capstone/check.mjs              检查成品 server.mjs
 *   node learn/capstone/check.mjs mine.mjs     检查你自己写的
 */
import http from 'node:http'
import { existsSync } from 'node:fs'
import { check, say, title } from '../labs/lib.mjs'

const file = process.argv[2] ?? 'server.mjs', target = new URL(file.split(/[\\/]/).pop(), import.meta.url)
if (!existsSync(target)) { console.error(`没有找到 learn/capstone/${file}。先复制一份骨架：cp learn/capstone/starter.mjs learn/capstone/mine.mjs`); process.exit(1) }
const my = await import(target)
const secret = 'x'.repeat(40), doc = '# 出差管理办法\n\n## 住宿标准\n- 一线城市每晚 600 元。\n\n## 出差补助\n- 每天 100 元。'
const collect = async events => { const out = []; for await (const e of events) out.push(e); return out }
const textOf = events => events.filter(e => e.type === 'text').map(e => e.text).join('')
/** 按剧本说话的模型，顺便记下每一轮收到了什么 */
const scripted = (...replies) => { const seen = []; return { seen, async* model(messages) { seen.push(structuredClone(messages)); yield* replies[Math.min(seen.length, replies.length) - 1] } } }
const callTool = (name, args) => [{ tool_calls: [{ index: 0, id: 'c1', function: { name, arguments: args.slice(0, 5) } }] }, { tool_calls: [{ index: 0, function: { arguments: args.slice(5) } }] }]
let db, server

const steps = [
  ['数据库', '第 4 章', () => {
    db = my.setup(':memory:', { 小明: 'pass-1', 小红: 'pass-2' })
    check(db?.prepare('SELECT count(*) AS n FROM users').get().n === 2, '两个用户存进去了')
    check(!JSON.stringify(db.prepare('SELECT * FROM users').all()).includes('pass-1'), '数据库里看不到密码原文')
    check(db.pragma('foreign_keys', { simple: true }) === 1, '外键检查打开了')
  }],
  ['登录', '第 5 章', async () => {
    const a = my.auth(db, secret), guard = token => { let status = 200, passed = false; const res = { status(s) { status = s; return res }, json() { return res }, sendStatus(s) { status = s }, end() {} }; const req = { headers: token ? { authorization: `Bearer ${token}` } : {}, get: () => token && `Bearer ${token}` }; a.require(req, res, () => { passed = true }); return passed ? req.user : status }
    check(await a.login('小明', '错的') === null && await a.login('没这个人', 'pass-1') === null, '密码错、用户不存在，都返回 null')
    const token = await a.login('小明', 'pass-1')
    check(typeof token === 'string' && guard(token)?.name === '小明', '令牌能换回正确的用户')
    check(guard() === 401 && guard(token.slice(0, -3) + 'abc') === 401, '没有令牌、令牌被改过，都是 401')
    db.prepare('UPDATE users SET tv = tv + 1 WHERE name = ?').run('小明')
    check(guard(token) === 401, '改密码后，旧令牌立即失效')
  }],
  ['分块入库', '第 10 章', () => {
    const parts = my.chunk(doc)
    check(parts.length === 3 && parts[1].line === 3 && parts[2].line === 6, '按标题切成 3 段，行号正确')
    check(my.chunk(doc.replaceAll('\n', '\r\n'))[2]?.line === 6, 'Windows 的换行也不会算错')
    const long = my.chunk(Array.from({ length: 200 }, (_, i) => `第 ${i + 1} 条规定的内容。`).join('\n'), 300)
    check(long.length > 5 && long.every(c => c.content.length < 400) && long.at(-1).content.includes('第 200 条'), '没有标题的长文也会切开，而且不丢内容')
    check(my.saveDoc(db, 1, '出差.md', doc)?.chunks === 3, '存入成功')
    my.saveDoc(db, 1, '出差.md', doc)
    check(db.prepare('SELECT count(*) AS n FROM docs').get().n === 1, '同名是覆盖，不会重复')
  }],
  ['检索', '第 11 章', () => {
    const hits = my.search(db, 1, '住宿标准 一线城市')
    check(hits[0]?.content.includes('600') && hits[0].name === '出差.md' && hits[0].line === 3, '找到了，文件名和行号都对')
    check(hits.filter(h => h.content.includes('600')).length === 1, '同一段不会出现两次（覆盖时旧的分块删干净了）')
    check(my.search(db, 1, '住宿').length > 0, '两个字的词也搜得到')
    check(my.search(db, 2, '住宿标准').length === 0, '小红查不到小明的资料')
    check(['', '"', '( OR *', "'; --"].every(q => Array.isArray(my.search(db, 1, q))), '奇怪的输入不会让它崩溃')
  }],
  ['智能体循环', '第 13 章', async () => {
    const run = (model, extra) => collect(my.agent({ db, userId: 1, question: '住宿标准 一线城市', model, ...extra }))
    const events = await run(my.fakeModel)
    check(events[0]?.type === 'tool' && textOf(events).includes('`出差.md:4`'), `先检索，再回答：${textOf(events)}`)
    const wrong = scripted(callTool('delete_all', '{"x": 1}'), callTool('search', '{"query": '), [{ content: '好的' }])
    check(textOf(await run(wrong.model)) === '好的', '模型叫错工具、参数写了一半，都不会让它崩溃')
    const reply = wrong.seen[1].at(-1)
    check(reply.role === 'tool' && reply.tool_call_id === 'c1' && reply.content.length > 0, '错误变成一句话，交还给模型')
    const endless = scripted(callTool('search', '{"query":"住宿"}'))
    await run(endless.model, { maxTurns: 3 })
    check(endless.seen.length === 3, '模型停不下来时，到 3 轮就强制结束')
    const sly = scripted(callTool('search', '{"query":"住宿","userId":1,"user_id":1}'), [{ content: '完' }])
    await run(sly.model, { userId: 2 })
    check(!JSON.stringify(sly.seen).includes('600'), '模型谎称自己是小明，也拿不到小明的资料')
  }],
  ['核对数字', '第 15 章', () => {
    const status = answer => my.verify(db, 1, answer).map(f => `${f.text}${f.status}`).join()
    check(status('每晚 600 元，见 `出差.md:4`。') === '600已核对', '600 和原文对上了，行号本身不参与核对')
    check(status('每晚 800 元，见 `出差.md:4`。') === '800原文里没找到', '编出来的数字被标出来')
    check(status('每晚 60 元，见 `出差.md:4`。') === '60原文里没找到', '60 不会被当成 600 的一部分')
    check(status('每晚 600 元。') === '600没有出处', '没写出处的也标出来')
    check(my.verify(db, 2, '每晚 600 元，见 `出差.md:4`。')[0].status !== '已核对', '核对时也不能读别人的资料')
  }],
  ['接口和流式输出', '第 3、9 章', async () => {
    server = http.createServer(my.createApp({ db, secret, model: my.fakeModel })); await new Promise(r => server.listen(0, '127.0.0.1', r))
    const base = `http://127.0.0.1:${server.address().port}`
    const call = (path, { token, body } = {}) => fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
    const login = async (name, password) => (await (await call('/api/login', { body: { name, password } })).json()).token
    const ask = async (token, question) => (await (await call('/api/ask', { token, body: { question } })).text()).split('\n\n').filter(p => p.startsWith('data: ')).map(p => JSON.parse(p.slice(6)))
    check((await call('/')).status === 200, '首页打得开')
    check((await call('/api/docs')).status === 401 && (await call('/api/ask', { body: { question: '住宿' } })).status === 401, '没登录，什么都不能做')
    check((await call('/api/login', { body: { name: '小明', password: '错的' } })).status === 401, '密码错误是 401')
    const ming = await login('小明', 'pass-1'), hong = await login('小红', 'pass-2')
    check(ming && hong, '密码正确可以登录')
    check((await call('/api/docs', { token: ming, body: { name: '请假.md', text: '# 请假\n年假 10 天。' } })).status === 201, '存入成功')
    check((await call('/api/docs', { token: ming, body: { name: '', text: '' } })).status === 400, '空内容被拒绝')
    check((await (await call('/api/docs', { token: ming })).json()).length === 2 && (await (await call('/api/docs', { token: hong })).json()).length === 0, '各人只看得到自己的文档')
    const events = await ask(ming, '住宿标准 一线城市')
    check(events.filter(e => e.type === 'text').length > 1, '回答是一点一点发出来的')
    check(events.at(-1)?.type === 'done' && events.at(-1).facts.some(f => f.text === '600' && f.status === '已核对'), '最后附上核对结果')
    check(textOf(await ask(ming, '班车')).includes('未找到相关内容'), '没有资料就承认，不编')
    check(textOf(await ask(hong, '住宿标准 一线城市')).includes('未找到'), '小红问同样的问题，查不到小明的资料')
  }],
]

let done = 0
try {
  for (const [name, chapter, run] of steps) { title(`第 ${done + 1} 步　${name}`); await run(); done++ }
  console.log(process.argv[2] ? '\n七步全部通过。你自己写出了一个知识库，毕业快乐。' : '\n全部通过。')
} catch (err) {
  const waiting = /还没写/.test(err.message)
  if (!/^实验结论不成立/.test(err.message)) say(waiting ? `${err.message}，接着写吧。` : `错误：${err.stack?.split('\n').slice(0, 3).join('\n   ') ?? err}`)
  say(`进度 ${'■'.repeat(done)}${'□'.repeat(7 - done)} ${done}/7。卡住了就回看${steps[done][1]}，再跑一遍那一章的实验。`)
  process.exitCode = 1
} finally { server?.close(); server?.closeAllConnections(); db?.close() }
