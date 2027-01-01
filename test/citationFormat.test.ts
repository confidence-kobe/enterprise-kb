import { describe, expect, it } from 'vitest'
import { normalizeCitations } from '../src/citationFormat.js'

describe('统一出处格式', () => {
  it.each([
    ['来源文件：请假制度.md:17', '来源文件：`请假制度.md:17`'],
    ['文件来源：【报销制度.md】:12', '文件来源：`报销制度.md:12`'],
    ['根据《新员工入职指南.md:13》，比例为 12%。', '根据`新员工入职指南.md:13`，比例为 12%。'],
    ['具体条款位于【报销制度.md】文件第19行起。', '具体条款位于`报销制度.md:19`。'],
    ['见请假制度.md：3-5', '见`请假制度.md:3-5`'],
    ['- 信息安全规范.md:8\n- 新员工入职指南.md:18', '- `信息安全规范.md:8`\n- `新员工入职指南.md:18`'],
  ])('%s', (input, want) => expect(normalizeCitations(input)).toBe(want))

  it('已经规范的、代码块、网址、没有行号的都不动', () => {
    for (const text of [
      '每晚 600 元 `出差管理.md:16`。', '```\nnode a.js:3\n```', 'https://kb.example.com/a.md:80 是地址',
      '根据《请假制度.md》，入职满 1 年有 5 天。', '服务地址是 kb.example.com:8080', '版本.md:1.5', '',
    ]) expect(normalizeCitations(text)).toBe(text)
  })

  it('文件名有空格，或前面直接连着别的字时，按知识库里的名字识别', () => {
    expect(normalizeCitations('详情在员工手册 2024 版.md:7', ['员工手册 2024 版.md'])).toBe('详情在`员工手册 2024 版.md:7`')
    expect(normalizeCitations('规定写在请假制度.md:3', ['请假制度.md', '制度.md'])).toBe('规定写在`请假制度.md:3`')
  })

  it('处理两遍和处理一遍结果相同', () => {
    const once = normalizeCitations('来源：请假制度.md:17，【报销制度.md】:12')
    expect(normalizeCitations(once)).toBe(once)
  })

  it('很长的文字也很快', () => {
    const started = performance.now()
    normalizeCitations('很长的没有标点的文字'.repeat(5000) + '.md ' + '【'.repeat(5000) + 'a.'.repeat(10000))
    expect(performance.now() - started).toBeLessThan(1000)
  })
})
