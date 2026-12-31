/** 编程练习的参考答案。先自己写，再来比。写法不同没关系，能过检查、自己讲得清楚就是对的 */
import path from 'node:path'

// 1. 开 limit 个"工人"，各自不停地领下一个号。比"分批"快：不用等一批里最慢的那个
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i) } }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

// 2. 先当陌生人，一样一样确认。返回新对象，多余的字段自然就丢掉了
export function parseAsk(body) {
  if (typeof body !== 'object' || body === null) throw new Error('请求内容格式不对')
  const { question, conversationId = null } = body
  if (typeof question !== 'string') throw new Error('问题必须是文字')
  const text = question.trim()
  if (!text || text.length > 2000) throw new Error('问题要在 1 到 2000 个字之间')
  if (conversationId !== null && !(Number.isInteger(conversationId) && conversationId > 0)) throw new Error('对话编号不对')
  return { question: text, conversationId }
}

// 3. 用 EXISTS 判断是不是成员，不会像 JOIN members 那样把文档数翻倍
export function visibleKbsSql() {
  return `SELECT k.id, k.name, COUNT(d.id) AS docs
    FROM kbs k LEFT JOIN docs d ON d.kb_id = k.id
    WHERE k.owner_id = @me OR k.is_public = 1 OR EXISTS (SELECT 1 FROM members m WHERE m.kb_id = k.id AND m.user_id = @me)
    GROUP BY k.id ORDER BY k.id`
}

// 4. 每个 key 记次数和到期时间。每次都扫一遍很直白；key 很多时，改成隔一段时间扫一次
export function rateLimiter(max, windowMs) {
  const seen = new Map()
  const allow = (key, now) => {
    for (const [k, v] of seen) if (v.until <= now) seen.delete(k)
    const v = seen.get(key) ?? { count: 0, until: now + windowMs }
    seen.set(key, v)
    return ++v.count <= max
  }
  allow.size = () => seen.size
  return allow
}

// 5. 算出结果再判断，而不是去猜哪些写法危险。relative 能避开 kb_1 和 kb_10 的陷阱
export function safeJoin(root, userPath) {
  const full = path.resolve(root, userPath), rel = path.relative(root, full)
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) throw new Error('不能访问这个位置')
  return full
}

// 6. 先判断值不值得，再判断还有没有机会
export async function retry(fn, { times = 3, base = 500, sleep }) {
  for (let n = 1; ; n++) {
    try { return await fn() } catch (err) {
      const worth = err.status === undefined || err.status === 429 || err.status >= 500
      if (!worth || n >= times) throw err
      await sleep(Math.random() * base * 2 ** (n - 1))
    }
  }
}

// 7. 两个"留尾巴"：解码器留住半个汉字，buffer 留住半条消息
export function sseParser(onData) {
  const decoder = new TextDecoder()
  let buffer = ''
  return bytes => {
    buffer += decoder.decode(bytes, { stream: true })
    const parts = buffer.split('\n\n')
    buffer = parts.pop()
    for (const part of parts) for (const line of part.split('\n')) {
      const data = line.startsWith('data:') ? line.slice(5).trim() : ''
      if (data && data !== '[DONE]') onData(JSON.parse(data))
    }
  }
}

// 8. 每组三个字都要命中才算候选。候选还要确认，因为三个字分别出现不等于连在一起
export function trigramIndex(docs) {
  const grams = text => Array.from({ length: Math.max(0, text.length - 2) }, (_, i) => text.slice(i, i + 3))
  const index = new Map(), byId = new Map(docs.map(d => [d.id, d.text]))
  for (const d of docs) for (const g of grams(d.text)) { if (!index.has(g)) index.set(g, new Set()); index.get(g).add(d.id) }
  const search = word => {
    let ids = [...byId.keys()]
    for (const g of grams(word)) ids = ids.filter(id => index.get(g)?.has(id))
    search.scanned = ids.length
    return ids.filter(id => byId.get(id).includes(word)).sort((a, b) => a - b)
  }
  search.scanned = 0
  return search
}

// 9. 点积除以两个长度。长度是 0 时单独处理
export function nearest(query, items, k) {
  const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0), size = v => Math.sqrt(dot(v, v))
  return items
    .map(({ id, vector }) => ({ id, score: dot(query, vector) / (size(query) * size(vector)) || 0 }))
    .sort((a, b) => b.score - a.score).slice(0, k)
}

// 10. 每个工具自己接住错误，Promise.all 就永远不会失败，而且结果自动保持原来的顺序
export async function runTools(calls, tools) {
  return Promise.all(calls.map(async ({ id, name, args }) => {
    let content
    try {
      if (!Object.hasOwn(tools, name)) throw new Error(`没有 ${name} 这个工具，可用的有：${Object.keys(tools).join('、')}`)
      const out = await tools[name](JSON.parse(args))
      content = typeof out === 'string' ? out : JSON.stringify(out) ?? ''
    } catch (err) { content = `错误：${err.message}` }
    return { role: 'tool', tool_call_id: id, content }
  }))
}

// 11. 先切成一轮一轮，再按轮丢。这样调用和结果永远成对
export function trimHistory(messages, maxChars) {
  const [system, ...rest] = messages, turns = []
  for (const m of rest) { if (m.role === 'user' || !turns.length) turns.push([]); turns.at(-1).push(m) }
  const size = () => [system, ...turns.flat()].reduce((sum, m) => sum + (m.content?.length ?? 0), 0)
  while (turns.length > 1 && size() > maxChars) turns.shift()
  return [system, ...turns.flat()]
}

// 12. 两边用同一个办法去掉空白，再比
export function fakeQuotes(answer, source) {
  const squeeze = s => s.replace(/\s+/g, ''), text = squeeze(source)
  return [...answer.matchAll(/「([^」]+)」/g)].map(m => m[1]).filter(q => !text.includes(squeeze(q)))
}

// 13. 协议错误给程序看，用 error；工具出错给模型看，用 result 加 isError
export async function handleRpc({ id, method, params }, tools) {
  if (id === undefined) return null
  const reply = body => ({ jsonrpc: '2.0', id, ...body })
  if (method === 'tools/list') return reply({ result: { tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description })) } })
  if (method !== 'tools/call') return reply({ error: { code: -32601, message: `没有 ${method} 这个方法` } })
  if (!Object.hasOwn(tools, params?.name)) return reply({ error: { code: -32602, message: `没有 ${params?.name} 这个工具` } })
  try { return reply({ result: { content: [{ type: 'text', text: String(await tools[params.name].run(params.arguments ?? {})) }] } }) }
  catch (err) { return reply({ result: { content: [{ type: 'text', text: err.message }], isError: true } }) }
}

// 14. "安全的"是一种身份，用一个类来标记。React 和 Vue 的模板也是这个思路
class Safe { constructor(text) { this.text = text } toString() { return this.text } }
export function html(strings, ...values) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
  const show = v => Array.isArray(v) ? v.map(show).join('') : v instanceof Safe ? v.text : String(v).replace(/[&<>"']/g, c => map[c])
  return new Safe(strings.reduce((out, s, i) => out + show(values[i - 1]) + s))
}
