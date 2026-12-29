/** 结业项目的自动验收。把 server.mjs 换成你自己写的版本，也能用它来检查。运行：node learn/capstone/check.mjs */
import http from 'node:http'
import { check, title } from '../labs/lib.mjs'
import { chunk, createApp, fakeModel, setup, verify } from './server.mjs'

const db = setup(':memory:', { 小明: 'pass-1', 小红: 'pass-2' })
const server = http.createServer(createApp({ db, secret: 'x'.repeat(40), model: fakeModel }))
await new Promise(r => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`
const call = (path, { token, body } = {}) => fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) })
const login = async (name, password) => (await (await call('/api/login', { body: { name, password } })).json()).token
const ask = async (token, question) => (await (await call('/api/ask', { token, body: { question } })).text()).split('\n\n').filter(p => p.startsWith('data: ')).map(p => JSON.parse(p.slice(6)))
const textOf = events => events.filter(e => e.type === 'text').map(e => e.text).join('')
try {
  title('登录')
  check((await call('/api/docs')).status === 401, '没登录不能看资料')
  check((await login('小明', '错的')) === undefined, '密码错误拿不到令牌')
  const ming = await login('小明', 'pass-1'), hong = await login('小红', 'pass-2')
  check(ming && hong, '密码正确可以登录')
  title('存资料')
  const doc = '# 出差管理办法\n\n## 住宿标准\n- 一线城市每晚 600 元。\n\n## 出差补助\n- 每天 100 元。'
  check(chunk(doc).length === 3 && chunk(doc)[1].line === 3, '按标题切成 3 段，行号正确')
  check((await call('/api/docs', { token: ming, body: { name: '出差.md', text: doc } })).status === 201, '存入成功')
  check((await call('/api/docs', { token: ming, body: { name: '', text: '' } })).status === 400, '空内容被拒绝')
  await call('/api/docs', { token: ming, body: { name: '出差.md', text: doc } })
  check((await (await call('/api/docs', { token: ming })).json()).length === 1, '同名文件是覆盖，不会重复')
  title('提问')
  const events = await ask(ming, '住宿标准 一线城市')
  check(events[0].type === 'tool' && textOf(events).includes('600') && textOf(events).includes('`出差.md:4`'), `先检索，再回答，出处指到第 4 行：${textOf(events)}`)
  check(events.at(-1).facts.some(f => f.text === '600' && f.status === '已核对'), '600 和原文对上了')
  check(textOf(await ask(ming, '住宿')).includes('600'), '两个字的词也搜得到')
  check(textOf(await ask(ming, '班车')).includes('未找到相关内容'), '没有资料就承认，不编')
  check(verify(db, 1, '每晚 800 元，见 `出差.md:4`。')[0].status === '原文里没找到', '编出来的数字被标出来')
  title('越权')
  check(textOf(await ask(hong, '住宿标准 一线城市')).includes('未找到'), '小红查不到小明的资料')
  db.prepare('UPDATE users SET tv = tv + 1 WHERE id = 1').run()
  check((await call('/api/docs', { token: ming })).status === 401, '改密码后旧令牌立即失效')
  console.log('\n全部通过。')
} finally { server.close(); db.close() }
