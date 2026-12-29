/** 第 16 章实验：扮演 AI 客户端，和项目的 MCP 服务对话。运行：npx tsx learn/labs/16-mcp.mjs */
import { createKnowledgeBaseTools, handleMcpMessage } from '../../src/mcp.ts'
import { check, say, title } from './lib.mjs'

// 假的知识库：真实项目里，这几个函数按当前用户的权限去查数据库（见 src/routes/mcp.ts）
const text = '# 请假制度\n年假按工龄计算。\n满 1 年不满 10 年的，每年 5 天。'
const kb = {
  listKbs: () => [{ id: 1, name: '制度库', description: null, docCount: 1 }],
  canRead: id => id === 1,
  search: async (ids, q) => (text.includes(q) ? [{ kb_id: 1, doc_id: 9, original_name: '请假制度.md', chunk_line: 0, snippet: `>>>${q}<<<按工龄计算`, file_path: '' }] : []),
  readDoc: () => ({ name: '请假制度.md', text }),
  ask: async () => '每年 5 天',
}
const info = { name: 'lab', title: '实验', version: '1.0.0', instructions: '先检索再回答' }
let id = 0
async function rpc(method, params, notify = false) {
  const msg = { jsonrpc: '2.0', ...(notify ? {} : { id: ++id }), method, ...(params ? { params } : {}) }
  say('→', JSON.stringify(msg))
  const res = await handleMcpMessage(msg, info, createKnowledgeBaseTools(kb))
  const s = JSON.stringify(res)
  say('←', s.length > 170 ? `${s.slice(0, 170)}…` : s)
  return res
}

title('一、握手：对一下版本，说清楚我能做什么')
const init = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'lab', version: '1' } })
check(init.result.capabilities.tools !== undefined, '服务端声明：我提供工具')
check(await rpc('notifications/initialized', undefined, true) === null, '没有 id 的消息叫通知，不需要回复')

title('二、问它有哪些工具')
const list = await rpc('tools/list')
say(list.result.tools.map(t => t.name).join('、'))
check(list.result.tools.every(t => t.inputSchema.type === 'object'), '每个工具都带参数说明，AI 客户端读了就会用')

title('三、调用工具')
await rpc('tools/call', { name: 'search_documents', arguments: { query: '年假' } })
const read = await rpc('tools/call', { name: 'read_document', arguments: { kb_id: 1, doc_id: 9, start_line: 3 } })
check(read.result.content[0].text.includes('每年 5 天'), '拿到带行号的原文')

title('四、两种错误，走两条路')
const denied = await rpc('tools/call', { name: 'read_document', arguments: { kb_id: 2, doc_id: 1 } })
const unknown = await rpc('tools/launch_missile')
check(denied.result.isError === true, '工具自己的错误放在 result 里（isError），模型看得到，可以换个办法')
check(unknown.error.code === -32601, '协议层面的错误放在 error 里，是客户端程序写错了')
