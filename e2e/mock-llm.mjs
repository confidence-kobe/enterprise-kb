/**
 * 端到端测试用的 OpenAI 兼容模型（流式）。
 * 问题里含"补贴"时回答"未找到相关内容"，用于知识空白测试；含"出处"时回答带引用；
 * 含"编造"时引用一份不存在的文件；含"漏写"时出处没加反引号（真实模型常这样）；
 * 含"核验"时回答带引用但数字是错的（原文是 10 天），用于引用核验测试；其他问题给出固定回答。
 */
import http from 'node:http'

const port = Number(process.env.MOCK_LLM_PORT || 9919)
const chunk = (delta, finish = null) =>
  `data: ${JSON.stringify({ id: 'mock', object: 'chat.completion.chunk', created: 0, model: 'mock', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`

http.createServer((req, res) => {
  let body = ''
  req.on('data', c => { body += c })
  req.on('end', () => {
    if (req.url.includes('/models')) {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ id: 'mock', data: [{ id: 'mock' }] }))
      return
    }
    const messages = JSON.parse(body || '{}').messages ?? []
    const question = String(messages.findLast(m => m.role === 'user')?.content ?? '')   // 最后一条可能是工具结果
    const answer = question.includes('补贴') ? '抱歉，知识库中未找到相关内容。'
      : question.includes('核验') ? '年假为每年 15 天，见 `请假制度.md:1`。'
      : question.includes('编造') ? '年终奖在年底发放，来源：testimonial.md:286'
      : question.includes('漏写') ? '年假为每年 10 天，来源：请假制度.md:1'
      : question.includes('出处') ? '年假为每年 10 天，见 `请假制度.md:1`。'
      : '年假为每年 10 天。'
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(chunk({ content: answer }))
    res.write(chunk({}, 'stop'))
    res.end('data: [DONE]\n\n')
  })
}).listen(port, '127.0.0.1', () => console.log(`[mock-llm] http://127.0.0.1:${port}`))
