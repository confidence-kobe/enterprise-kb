/** 第 9 章实验：把被切碎的流式数据拼回来。运行：node learn/labs/09-streaming.mjs */
import http from 'node:http'
import { check, say, sleep, title } from './lib.mjs'

// ── 一个假的大模型服务：格式和 OpenAI 兼容接口一样，但故意从任意字节处切开 ──
const sse = delta => `data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\n`
const wire = Buffer.from([
  sse({ role: 'assistant', content: '我先' }), sse({ content: '查一下。' }),
  sse({ tool_calls: [{ index: 0, id: 'call_1', function: { name: 'SearchDocs', arguments: '' } }] }),
  sse({ tool_calls: [{ index: 0, function: { arguments: '{"query":' } }] }),
  sse({ tool_calls: [{ index: 0, function: { arguments: '"年假 天数"' } }] }),
  sse({ tool_calls: [{ index: 0, function: { arguments: '}' } }] }),
  ': keepalive\n\n', 'data: [DONE]\n\n',
].join(''))
const server = http.createServer(async (req, res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' })
  for (let i = 0; i < wire.length; i += 37) { res.write(wire.subarray(i, i + 37)); await sleep(2) }
  res.end()
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const url = `http://127.0.0.1:${server.address().port}`

title('一、天真的写法：来一块解析一块')
let broken = 0, garbled = false, pieces = 0
for await (const bytes of (await fetch(url)).body) {
  pieces++
  const text = Buffer.from(bytes).toString('utf-8')
  if (text.includes('\uFFFD')) garbled = true
  try { JSON.parse(text.replace(/^data: /, '')) } catch { broken++ }
}
say(`收到 ${pieces} 块，${broken} 块解析失败，${garbled ? '还出现了乱码 �（一个汉字的 3 个字节被切在两块里）' : ''}`)
check(broken === pieces && garbled, '网络只保证字节的顺序，不保证每一块刚好是一条消息')

title('二、正确的写法：先攒着，凑齐一条再处理（和 public/chat.js 的 readSSE 一样）')
const decoder = new TextDecoder()
let buf = '', content = ''
const calls = new Map()
for await (const bytes of (await fetch(url)).body) {
  buf += decoder.decode(bytes, { stream: true })        // stream: true 会把半个汉字留到下一块
  const parts = buf.split('\n\n')
  buf = parts.pop()                                     // 最后一段可能不完整，留着
  for (const part of parts) {
    if (!part.startsWith('data: ') || part === 'data: [DONE]') continue      // 冒号开头的是保活注释
    const delta = JSON.parse(part.slice(6)).choices[0].delta
    content += delta.content ?? ''
    for (const tc of delta.tool_calls ?? []) {          // 工具调用也是一段一段来的，按 index 归位
      const c = calls.get(tc.index) ?? { id: '', name: '', args: '' }
      c.id ||= tc.id ?? ''
      c.name += tc.function?.name ?? ''
      c.args += tc.function?.arguments ?? ''
      calls.set(tc.index, c)
      say(`参数拼到这里：${c.args || '（空）'}`)
    }
  }
}
const call = calls.get(0)
say(`文字：${content}    工具：${call.name}(${call.args})`)
check(content === '我先查一下。' && JSON.parse(call.args).query === '年假 天数', '文字和工具参数都完整拼回来了')

title('三、用户关掉页面，服务端要停手')
let sent = 0, stopped = false
const long = http.createServer(async (req, res) => {
  const abort = new AbortController()
  res.on('close', () => abort.abort())
  while (!abort.signal.aborted && sent < 1000) { res.write('data: 1\n\n'); sent++; await sleep(5) }
  stopped = true
})
await new Promise(r => long.listen(0, '127.0.0.1', r))
const client = new AbortController()
const r = await fetch(`http://127.0.0.1:${long.address().port}`, { signal: client.signal })
await r.body.getReader().read()
await sleep(30); client.abort(); await sleep(60)
check(stopped && sent < 1000, `发了 ${sent} 段就停了，不再继续花模型的钱`)
server.close(); long.close()
