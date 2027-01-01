/**
 * LLMExecutor — OpenAI 兼容接口的工具调用循环（流式输出）
 * 连接本地或远程模型，执行知识库检索工具。
 */

import OpenAI from 'openai'
import { fetch as undiciFetch } from 'undici'
import { scopeForKbPath } from './toolScope.js'
import { questionKeywords } from './questionTerms.js'
import type { ToolScope } from './toolScope.js'
import type { LLMTool, QAEvent } from './tools.js'

type Message = OpenAI.Chat.ChatCompletionMessageParam

export interface RunResult {
  response: string
  turns: number
  messages: Message[]
}

export class ReasoningStreamFilter {
  private buffer = ''
  private inThink = false

  push(chunk: string): string {
    this.buffer += chunk
    let visible = ''

    while (this.buffer) {
      if (this.inThink) {
        const close = this.buffer.indexOf('</think>')
        if (close === -1) {
          this.buffer = this.buffer.slice(-7)
          break
        }
        this.buffer = this.buffer.slice(close + 8)
        this.inThink = false
        continue
      }

      const open = this.buffer.indexOf('<think>')
      if (open !== -1) {
        visible += this.buffer.slice(0, open)
        this.buffer = this.buffer.slice(open + 7)
        this.inThink = true
        continue
      }

      const partialLength = this.partialOpeningTagLength()
      const emitLength = this.buffer.length - partialLength
      visible += this.buffer.slice(0, emitLength)
      this.buffer = this.buffer.slice(emitLength)
      break
    }

    return visible
  }

  flush(): string {
    const visible = this.inThink ? '' : this.buffer
    this.buffer = ''
    return visible
  }

  private partialOpeningTagLength(): number {
    const tag = '<think>'
    const max = Math.min(tag.length - 1, this.buffer.length)
    for (let length = max; length > 0; length--) {
      if (this.buffer.endsWith(tag.slice(0, length))) return length
    }
    return 0
  }
}

/**
 * 合并流式返回的工具名。不同服务商的行为不一样：有的把名字拆成几段依次发送，
 * 有的每个分片都重复发完整的名字。这里同时兼容两种，避免拼出 "SearchDocsSearchDocs"。
 */
export function mergeStreamedToolName(current: string, incoming: string): string {
  if (!current) return incoming
  if (!incoming || incoming === current || current.endsWith(incoming)) return current
  if (incoming.startsWith(current)) return incoming
  return current + incoming
}

export class LLMExecutor {
  private client: OpenAI

  constructor(private config: {
    baseUrl: string
    apiKey: string
    model: string
    kbPath: string
    /** 工具访问范围；缺省为仅 kbPath 这一个知识库 */
    scope?: ToolScope
    systemPrompt?: string
    maxTurns?: number
    /** 开始前先用问题原文搜一次，把结果交给模型。见 run() 里的说明 */
    searchFirst?: boolean
    onEvent?: (e: QAEvent) => void
  }) {
    this.client = new OpenAI({
      baseURL: config.baseUrl.replace(/\/$/, ''),
      apiKey: config.apiKey,
      // 使用 undici 的 fetch，使 HTTPS_PROXY / NO_PROXY（undici 全局 dispatcher）同样作用于问答请求。
      // 不能用 globalThis.fetch：Node 内置 undici 与 npm undici 版本不同，组合使用会报 invalid content-length header
      fetch: undiciFetch as unknown as NonNullable<ConstructorParameters<typeof OpenAI>[0]>['fetch'],
    })
  }

  async run(
    question: string,
    tools: LLMTool[],
    history: Message[] = [],
    signal?: AbortSignal,
  ): Promise<RunResult> {
    const { model, kbPath, systemPrompt, maxTurns = 25, onEvent } = this.config
    const scope = this.config.scope ?? scopeForKbPath(kbPath)

    const messages: Message[] = [
      ...(systemPrompt ? [{ role: 'system', content: systemPrompt } as Message] : []),
      ...history,
      { role: 'user', content: question },
    ]

    const toolDefs: OpenAI.Chat.ChatCompletionTool[] = tools.map(t => ({
      type: 'function',
      function: t.definition,
    }))

    // 先搜再问。较小的模型常常不搜索就说"没找到"，或者把工具调用写成乱码，甚至编一个出处。
    // 第一次搜索由程序来做，模型一开始就看得到资料；觉得不够，它仍然可以换关键词再搜。
    const firstSearch = this.config.searchFirst ? tools.find(t => t.definition.name === 'SearchDocs') : undefined
    if (firstSearch && !signal?.aborted) {
      // 中文问句没有空格，整句去搜几乎什么都找不到，要先取关键词
      const input = { query: questionKeywords(question).join(' ') || question }
      onEvent?.({ type: 'tool_call', name: 'SearchDocs', input })
      let output: string
      let isError = false
      try { output = await firstSearch.execute(input, scope) }
      catch (err) { output = `工具执行错误：${(err as Error).message}`; isError = true }
      onEvent?.({ type: 'tool_result', name: 'SearchDocs', output, isError })
      const id = `first_search_${messages.length}`
      messages.push(
        { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'SearchDocs', arguments: JSON.stringify(input) } }] },
        { role: 'tool', tool_call_id: id, content: output },
      )
    }

    let turns = 0
    let responseText = ''

    while (turns < maxTurns) {
      if (signal?.aborted) break

      turns++

      // ── 流式调用 ──────────────────────────────────────
      let stream: AsyncIterable<OpenAI.Chat.ChatCompletionChunk>
      try {
        stream = await this.client.chat.completions.create(
          {
            model,
            messages,
            tools:       toolDefs.length > 0 ? toolDefs : undefined,
            tool_choice: toolDefs.length > 0 ? 'auto'  : undefined,
            stream: true,
          },
          { signal }
        )
      } catch (err) {
        if (signal?.aborted) break
        const msg = `模型调用失败：${(err as Error).message}`
        onEvent?.({ type: 'error', message: msg })
        throw new Error(msg)
      }

      // ── 累积流式 chunks ───────────────────────────────
      let assistantContent = ''
      let finishReason: string | null = null
      const toolCallAcc: Map<number, { id: string; name: string; arguments: string }> = new Map()
      const reasoningFilter = new ReasoningStreamFilter()

      for await (const chunk of stream) {
        if (signal?.aborted) break

        const choice = chunk.choices[0]
        if (!choice) continue

        finishReason = choice.finish_reason ?? finishReason

        const delta = choice.delta

        // 文本增量 → 实时推送
        if (delta.content) {
          assistantContent += delta.content
          const visible = reasoningFilter.push(delta.content)
          if (visible && (responseText || visible.trim())) {
            responseText += visible
            onEvent?.({ type: 'text', text: visible })
          }
        }

        // 工具调用增量 → 按 index 累积
        if (delta.tool_calls) {
          for (const tc of delta.tool_calls) {
            if (!toolCallAcc.has(tc.index)) {
              toolCallAcc.set(tc.index, { id: tc.id ?? '', name: tc.function?.name ?? '', arguments: '' })
            }
            const entry = toolCallAcc.get(tc.index)!
            if (tc.id)              entry.id   = tc.id
            if (tc.function?.name) entry.name = mergeStreamedToolName(entry.name, tc.function.name)
            if (tc.function?.arguments) entry.arguments += tc.function.arguments
          }
        }
      }

      if (signal?.aborted) break

      const remainingVisible = reasoningFilter.flush()
      if (remainingVisible && (responseText || remainingVisible.trim())) {
        responseText += remainingVisible
        onEvent?.({ type: 'text', text: remainingVisible })
      }

      // ── 构建 assistant message ────────────────────────
      const toolCallsFinal = toolCallAcc.size > 0
        ? Array.from(toolCallAcc.values()).map((tc, i) => ({
            id:       tc.id || `call_${i}`,
            type:     'function' as const,
            function: { name: tc.name, arguments: tc.arguments },
          }))
        : undefined

      const assistantMsg: Message = {
        role:       'assistant',
        content:    assistantContent || null,
        ...(toolCallsFinal ? { tool_calls: toolCallsFinal } : {}),
      } as Message
      messages.push(assistantMsg)

      // ── 结束条件 ──────────────────────────────────────
      if (finishReason === 'stop' || !toolCallsFinal?.length) break

      // ── 执行工具调用 ──────────────────────────────────
      const toolResults: Message[] = []

      for (const toolCall of toolCallsFinal) {
        if (signal?.aborted) break

        const toolName = toolCall.function.name
        const tool = tools.find(t => t.definition.name === toolName)

        let params: Record<string, unknown> = {}
        try {
          params = JSON.parse(toolCall.function.arguments)
        } catch {
          // 忽略
        }

        onEvent?.({ type: 'tool_call', name: toolName, input: params })

        let output: string
        let isError = false

        if (!tool) {
          output  = `工具 "${toolName}" 不存在`
          isError = true
        } else {
          try {
            output = await tool.execute(params, scope)
          } catch (err) {
            output  = `工具执行错误：${(err as Error).message}`
            isError = true
          }
        }

        onEvent?.({ type: 'tool_result', name: toolName, output, isError })

        toolResults.push({
          role:         'tool',
          tool_call_id: toolCall.id,
          content:      output,
        })
      }

      if (signal?.aborted) break
      messages.push(...toolResults)
    }

    // 去掉 system message，只返回对话历史（user/assistant/tool）
    const historyOut = messages.filter(m => m.role !== 'system')

    return { response: responseText, turns, messages: historyOut }
  }
}
