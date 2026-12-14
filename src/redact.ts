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
