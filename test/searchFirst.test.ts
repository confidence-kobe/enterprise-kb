import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { LLMExecutor } from '../src/executor.js'
import type { LLMTool, QAEvent } from '../src/tools.js'

/* eslint-disable @typescript-eslint/no-explicit-any */
let server: http.Server | undefined
afterEach(() => { server?.close(); server = undefined })

/** 记下收到的请求，固定回答一句话的假模型 */
async function fakeModel() {
  const requests: any[] = []
  server = http.createServer((req, res) => {
    let body = ''
    req.on('data', c => { body += c })
    req.on('end', () => {
      requests.push(JSON.parse(body))
      const chunk = (delta: object, finish: string | null) =>
        `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(chunk({ content: '5 天。' }, null) + chunk({}, 'stop') + 'data: [DONE]\n\n')
    })
  })
  await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve))
  return { requests, baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
}

const searchTool = (execute: LLMTool['execute']): LLMTool => ({
  definition: { name: 'SearchDocs', description: '搜索', parameters: { type: 'object', properties: {} } },
  execute,
})

describe('先搜再问', () => {
  it('模型第一次被调用时，就已经看得到用关键词搜到的资料', async () => {
    const { requests, baseUrl } = await fakeModel()
    const queries: unknown[] = []
    const events: QAEvent[] = []
    const executor = new LLMExecutor({ baseUrl, apiKey: 'k', model: 'm', kbPath: '/tmp', searchFirst: true, onEvent: e => events.push(e) })
    const result = await executor.run('年假没休完，最晚可以顺延到什么时候？', [searchTool(async p => { queries.push(p.query); return '找到了资料' })])

    expect(requests).toHaveLength(1)
    const [user, call, tool] = requests[0].messages
    expect(user).toEqual({ role: 'user', content: '年假没休完，最晚可以顺延到什么时候？' })
    expect(call.tool_calls[0].function.name).toBe('SearchDocs')
    expect(tool).toEqual({ role: 'tool', tool_call_id: call.tool_calls[0].id, content: '找到了资料' })
    // 整句去搜什么都找不到，必须是拆开的关键词
    expect(queries).toHaveLength(1)
    expect(String(queries[0]).split(' ')).toEqual(expect.arrayContaining(['年假', '顺延到']))
    expect(events.map(e => e.type)).toEqual(['tool_call', 'tool_result', 'text'])
    expect(result).toMatchObject({ response: '5 天。', turns: 1 })
    expect(result.messages.map(m => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant'])
  })

  it('搜索出错时告诉模型，提问照常进行', async () => {
    const { requests, baseUrl } = await fakeModel()
    const executor = new LLMExecutor({ baseUrl, apiKey: 'k', model: 'm', kbPath: '/tmp', searchFirst: true })
    const result = await executor.run('年假', [searchTool(async () => { throw new Error('索引损坏') })])
    expect(requests[0].messages[2].content).toContain('索引损坏')
    expect(result.response).toBe('5 天。')
  })

  it('没有打开这个选项时，和以前一样由模型自己决定', async () => {
    const { requests, baseUrl } = await fakeModel()
    await new LLMExecutor({ baseUrl, apiKey: 'k', model: 'm', kbPath: '/tmp' }).run('年假', [searchTool(async () => '资料')])
    expect(requests[0].messages).toHaveLength(1)
  })
})
