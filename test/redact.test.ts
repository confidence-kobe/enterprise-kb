import { describe, expect, it } from 'vitest'
import { STORAGE_PATH } from '../src/config.js'
import { redactingSender, redactServerPaths } from '../src/redact.js'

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

describe('流式回答里的路径', () => {
  const stream = (text: string, size: number) => {
    const events: { type: string; text?: string }[] = []
    const send = redactingSender(e => events.push(e as { type: string }))
    for (let i = 0; i < text.length; i += size) send({ type: 'text', text: text.slice(i, i + size) })
    send({ type: 'done' })
    expect(events.at(-1)).toEqual({ type: 'done' })
    return events.filter(e => e.type === 'text').map(e => e.text).join('')
  }

  it.each([1, 2, 3, 7, 1000])('每次只来 %i 个字，也不会漏出存储目录', size => {
    expect(stream(`来源：${STORAGE_PATH}/kb_1/a.md，和 ${STORAGE_PATH}/kb_1/b.md:3。目录 ${STORAGE_PATH}`, size))
      .toBe('来源：kb_1/a.md，和 kb_1/b.md:3。目录 ')
  })

  it.each([1, 3, 1000])('普通文字一个不少（每次 %i 个字）', size => {
    const text = '年假 5/10 天 / 见 /usr/share 和 https://example.com/a/'
    expect(stream(text, size)).toBe(text)
  })
})
