/**
 * 发给浏览器前去掉服务器上的真实目录。
 *
 * 大模型的工具调用会带上文档在服务器上的完整路径（例如 /app/storage/kb_3/1729_ab3.md），
 * 检索结果和知识库信息里也有。这些路径对用户没有用，暴露出去却会泄露服务器的目录结构。
 * 这里把存储根目录前缀去掉，只留下 kb_3/1729_ab3.md 这样的相对路径。
 * 只影响发给浏览器的内容；服务端内部（工具执行、数据库）照常使用完整路径。
 */

import { STORAGE_PATH } from './config.js'

/** 存储根目录的几种写法：原样、正斜杠（Windows 路径在 JSON 里常被写成正斜杠） */
const PREFIXES = [...new Set([STORAGE_PATH, STORAGE_PATH.replace(/\\/g, '/')])]
  .flatMap(p => [p.endsWith('/') || p.endsWith('\\') ? p : p + (p.includes('\\') ? '\\' : '/'), p])

function redactString(s: string): string {
  let out = s
  for (const p of PREFIXES) if (out.includes(p)) out = out.split(p).join('')
  return out
}

/** 递归处理字符串、数组和普通对象，返回新值，不改动传入的对象 */
export function redactServerPaths<T>(value: T): T {
  if (typeof value === 'string') return redactString(value) as T
  if (Array.isArray(value)) return value.map(v => redactServerPaths(v)) as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = redactServerPaths(v)
    return out as T
  }
  return value
}

/** 带分隔符的完整写法。流式输出里要等它凑齐了才能判断 */
const FULL_PREFIXES = PREFIXES.filter(p => p.endsWith('/') || p.endsWith('\\'))

/**
 * 流式回答专用。模型一次只吐几个字，一条路径会被切成很多段，逐段处理时哪一段都不像路径，就会原样漏给浏览器。
 * 所以结尾像是路径开头的那几个字先扣下，等后面的字到了再判断。
 */
export class PathStreamRedactor {
  private buffer = ''

  push(chunk: string): string {
    this.buffer += chunk
    for (const p of FULL_PREFIXES) this.buffer = this.buffer.split(p).join('')
    let hold = 0
    for (const p of FULL_PREFIXES) {
      for (let n = Math.min(p.length - 1, this.buffer.length); n > hold; n--) {
        if (this.buffer.endsWith(p.slice(0, n))) hold = n
      }
    }
    const visible = this.buffer.slice(0, this.buffer.length - hold)
    this.buffer = this.buffer.slice(this.buffer.length - hold)
    return redactString(visible)
  }

  flush(): string {
    const rest = redactString(this.buffer)
    this.buffer = ''
    return rest
  }
}

/** 包装问答事件的发送函数：去掉服务器路径，流式文字经过 PathStreamRedactor，其他事件发送前先把扣下的文字补发 */
export function redactingSender(write: (event: object) => void): (event: object) => void {
  const stream = new PathStreamRedactor()
  return event => {
    const { type, text } = event as { type?: string; text?: string }
    if (type === 'text' && typeof text === 'string') {
      const visible = stream.push(text)
      if (visible) write({ ...event, text: visible })
      return
    }
    const rest = stream.flush()
    if (rest) write({ type: 'text', text: rest })
    write(redactServerPaths(event))
  }
}
