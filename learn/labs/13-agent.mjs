/**
 * 第 13 章实验：一个完整的智能体，核心循环不到 30 行。
 * 运行：node learn/labs/13-agent.mjs            用按规则应答的假模型，不需要密钥
 *       node learn/labs/13-agent.mjs --real     用 .env 里配置的真实模型（会产生费用）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { check, say, title } from './lib.mjs'

const root = fileURLToPath(new URL('../../eval/docs', import.meta.url))

// ── 工具 = 给模型看的说明书 + 真正干活的函数 ──
const tools = {
  search: {
    description: '在制度文件里查找关键词，返回文件名、行号和那一行的内容',
    parameters: { type: 'object', properties: { keyword: { type: 'string', description: '一个关键词，例如 住宿' } }, required: ['keyword'] },
    run: ({ keyword }) => fs.readdirSync(root).flatMap(f => fs.readFileSync(path.join(root, f), 'utf-8').split('\n')
      .flatMap((l, i) => (l.includes(keyword) ? [`${f}:${i + 1}  ${l}`] : []))).slice(0, 6).join('\n') || '没有找到',
  },
  read: {
    description: '按行读取一份文件',
    parameters: { type: 'object', properties: { file: { type: 'string' } }, required: ['file'] },
    run: ({ file }) => {
      const p = path.resolve(root, file)
      if (path.dirname(p) !== root) throw new Error('只能读取制度目录里的文件')
      if (!fs.existsSync(p)) throw new Error(`没有「${file}」这份文件，可用的有：${fs.readdirSync(root).join('、')}`)
      return fs.readFileSync(p, 'utf-8').split('\n').map((l, i) => `${i + 1}\t${l}`).join('\n')
    },
  },
}

// ── 智能体循环 ──
async function agent(question, model, maxTurns = 8) {
  const messages = [
    { role: 'system', content: '你是制度问答助手。先用工具查资料再回答，标注 `文件名:行号`；查不到就说"未找到相关内容"，不要猜。' },
    { role: 'user', content: question },
  ]
  for (let turn = 1; turn <= maxTurns; turn++) {
    say(`第 ${turn} 轮：把 ${messages.length} 条消息（${JSON.stringify(messages).length} 字符）全部发给模型`)
    const reply = await model(messages)
    messages.push(reply)
    if (!reply.tool_calls?.length) return { answer: reply.content, messages }          // 不要工具了，说明答完了
    for (const call of reply.tool_calls) {
      let output
      try {
        const tool = tools[call.function.name]
        if (!tool) throw new Error(`没有 ${call.function.name} 这个工具`)
        output = String(tool.run(JSON.parse(call.function.arguments)))
      } catch (err) {
        output = `工具出错：${err.message}`                                             // 错误也交给模型，让它换个办法
      }
      say(`    模型要用 ${call.function.name}(${call.function.arguments})  →  ${output.split('\n')[0].slice(0, 60)}`)
      messages.push({ role: 'tool', tool_call_id: call.id, content: output })
    }
  }
  return { answer: '超过轮数上限', messages }
}

// ── 假模型：按规则应答，第二步故意写错文件名，看循环怎么自己恢复 ──
const call = (name, args) => ({ role: 'assistant', content: null, tool_calls: [{ id: `c${Math.random()}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] })
async function fakeModel(messages) {
  const last = messages.at(-1)
  if (last.role === 'user') return call('search', { keyword: '一线城市' })
  if (last.content.startsWith('工具出错')) return call('read', { file: '出差管理.md' })
  if (messages.filter(m => m.role === 'tool').length === 1) return call('read', { file: '出差制度.md' })
  const hit = last.content.split('\n').find(l => l.includes('600'))
  return { role: 'assistant', content: `一线城市住宿每晚上限 600 元，见 \`出差管理.md:${hit.split('\t')[0]}\`。` }
}

async function realModel(messages) {
  const { LLM_BASE_URL, LLM_API_KEY = 'ollama', LLM_MODEL } = process.env
  const res = await fetch(`${LLM_BASE_URL.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${LLM_API_KEY}` },
    body: JSON.stringify({ model: LLM_MODEL, messages, tools: Object.entries(tools).map(([name, { description, parameters }]) => ({ type: 'function', function: { name, description, parameters } })) }),
  })
  if (!res.ok) throw new Error(`模型服务返回 ${res.status}：${(await res.text()).slice(0, 200)}`)
  return (await res.json()).choices[0].message
}

const real = process.argv.includes('--real')
if (real) {
  const { config } = await import('dotenv')
  config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true })
  if (!process.env.LLM_BASE_URL || !process.env.LLM_MODEL) { console.error('请先在 .env 里填好 LLM_BASE_URL 和 LLM_MODEL'); process.exit(1) }
}
title(real ? '真实模型' : '假模型（按规则应答）')
const { answer, messages } = await agent('去上海出差，住宿一晚能报多少？', real ? realModel : fakeModel)
say(`回答：${answer}`)
if (!real) {
  title('结论')
  check(messages.some(m => m.content?.startsWith?.('工具出错')) && answer.includes('600'), '第一次写错文件名，看到错误后自己改对了')
  check(messages.filter(m => m.role === 'assistant').length === 4, '模型一共被调用 4 次，每次都带上之前的全部消息')
}
