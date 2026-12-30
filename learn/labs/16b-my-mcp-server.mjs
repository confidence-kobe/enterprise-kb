/**
 * 第 16 章实验二：自己写一个 MCP 服务，一个依赖都不用。
 * 运行：node learn/labs/16b-my-mcp-server.mjs            扮演 AI 软件，启动下面的服务并和它对话
 *       node learn/labs/16b-my-mcp-server.mjs --serve    只启动服务，给真正的 AI 软件连接
 */
import { spawn } from 'node:child_process'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import { check, say, think, title } from './lib.mjs'

// ═══ 服务端：从标准输入读一行 JSON，往标准输出写一行 JSON，就这么简单 ═══
const notes = new Map([['周会', '每周一上午 10 点，三楼会议室'], ['打印机', '密码写在机器背面的标签上']])
const tools = [
  { name: 'search_notes', description: '按关键词搜索我的笔记。不知道笔记标题时先用它。', inputSchema: { type: 'object', properties: { query: { type: 'string', description: '关键词，例如：会议' } }, required: ['query'] }, annotations: { readOnlyHint: true } },
  { name: 'add_note', description: '新增一条笔记。标题已存在时会失败，不会覆盖。', inputSchema: { type: 'object', properties: { title: { type: 'string' }, text: { type: 'string' } }, required: ['title', 'text'] }, annotations: { readOnlyHint: false } },
]
const run = {
  search_notes({ query }) {
    if (typeof query !== 'string' || !query.trim()) throw new Error('query 必须是非空文字')
    const hits = [...notes].filter(([t, x]) => (t + x).includes(query))
    return hits.length ? hits.map(([t, x]) => `${t}：${x}`).join('\n') : `没有找到包含「${query}」的笔记，换个更短的词试试`
  },
  add_note({ title: name, text }) {
    if (typeof name !== 'string' || typeof text !== 'string') throw new Error('title 和 text 都必须是文字')
    if (notes.has(name)) throw new Error(`已经有一条叫「${name}」的笔记，请换个标题`)
    notes.set(name, text); return `已保存「${name}」`
  },
}
function handle({ id, method, params }) {
  if (id === undefined) return null                                             // 没有编号的是通知，不能回复
  const ok = result => ({ jsonrpc: '2.0', id, result }), fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } })
  if (method === 'initialize') return ok({ protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'my-notes', version: '1.0.0' } })
  if (method === 'ping') return ok({})
  if (method === 'tools/list') return ok({ tools })
  if (method !== 'tools/call') return fail(-32601, `没有这个方法：${method}`)       // 写给开发者看的错误
  if (!Object.hasOwn(run, params?.name)) return fail(-32602, `没有这个工具：${params?.name}`)
  try { return ok({ content: [{ type: 'text', text: run[params.name](params.arguments ?? {}) }], isError: false }) }
  catch (err) { return ok({ content: [{ type: 'text', text: err.message }], isError: true }) }   // 写给模型看的错误，它会换个办法
}
function serve() {
  console.error('my-notes 已启动')                                              // 日志只能走 stderr：stdout 上多一个字，协议就坏了
  readline.createInterface({ input: process.stdin }).on('line', line => {
    if (!line.trim()) return
    let reply
    try { reply = handle(JSON.parse(line)) } catch { reply = { jsonrpc: '2.0', id: null, error: { code: -32700, message: '不是合法的 JSON' } } }
    if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`)
  })
}

// ═══ 客户端：Claude、Cursor 这类软件做的就是下面这些事 ═══
async function demo() {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--serve'], { stdio: ['pipe', 'pipe', 'pipe'] })
  const waiting = new Map(), stdout = []; let nextId = 1
  readline.createInterface({ input: child.stdout }).on('line', line => { stdout.push(line); const m = JSON.parse(line); waiting.get(m.id)?.(m); waiting.delete(m.id) })
  const send = msg => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`)
  const ask = (method, params) => new Promise(resolve => { const id = nextId++; waiting.set(id, resolve); send({ id, method, params }) })
  const call = async (name, args) => (await ask('tools/call', { name, arguments: args })).result

  title('一、握手')
  const hello = await ask('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'demo', version: '1' } })
  send({ method: 'notifications/initialized' })
  say(`对方是 ${hello.result.serverInfo.name}，会的本事：${Object.keys(hello.result.capabilities)}`)

  title('二、问它有哪些工具')
  const { result: { tools: found } } = await ask('tools/list')
  found.forEach(t => say(`${t.name}：${t.description}`))
  check(found.length === 2, '软件会把这份清单原样交给大模型，由大模型决定用哪个。说明写得好不好，直接决定它会不会用')

  title('三、调用')
  say('search_notes 会议 →', (await call('search_notes', { query: '会议' })).content[0].text)
  say('add_note →', (await call('add_note', { title: '午餐', text: '食堂在二楼' })).content[0].text)
  check((await call('search_notes', { query: '二楼' })).content[0].text.includes('食堂'), '刚写进去的马上能搜到：服务是一直活着的进程，记得住东西')

  title('四、两种错误')
  const toolError = await call('add_note', { title: '周会', text: '改到周二' }), protocolError = await ask('tools/fly')
  say('工具出错：', JSON.stringify(toolError)); say('协议出错：', JSON.stringify(protocolError.error))
  check(toolError.isError && protocolError.error.code === -32601, '前者模型看得见，可以换个标题再试；后者是给写程序的人看的')
  check(stdout.length === 7, '发出 8 条消息，收到 7 条回复：通知不需要回复')
  think('为什么 add_note 遇到重名要报错，而不是直接覆盖？想想模型要是记错了标题会怎样。')
  child.stdin.end()                                                             // 关掉输入，服务自己就退出了
}
if (process.argv.includes('--serve')) serve(); else await demo()
