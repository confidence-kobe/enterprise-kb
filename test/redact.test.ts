import { describe, expect, it } from 'vitest'
import { STORAGE_PATH } from '../src/config.js'
import { redactServerPaths } from '../src/redact.js'

describe('redactServerPaths', () => {
  it('去掉存储根目录，保留 kb_N/文件名；深层对象和数组都处理，不改动原对象', () => {
    const input = { type: 'tool_call', input: { file_path: `${STORAGE_PATH}/kb_3/a.md`, list: [`见 ${STORAGE_PATH}/kb_3/b.md`] }, n: 1, ok: true, none: null }
    const out = redactServerPaths(input)
    expect(out).toEqual({ type: 'tool_call', input: { file_path: 'kb_3/a.md', list: ['见 kb_3/b.md'] }, n: 1, ok: true, none: null })
    expect(input.input.file_path).toBe(`${STORAGE_PATH}/kb_3/a.md`)
  })

  it('没有路径的内容原样返回', () => {
    expect(redactServerPaths('年假为每年 10 天。')).toBe('年假为每年 10 天。')
    expect(redactServerPaths(42)).toBe(42)
  })
})
