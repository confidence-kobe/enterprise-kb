import { describe, expect, it } from 'vitest'
import { cleanHeading, headingsOf, suggestQuestions, toQuestion } from '../src/suggestions.js'

const travel = [
  '# 出差管理办法',
  '## 一、总则',
  '## 二、申请与审批流程',
  '## 三、住宿标准',
  '### 3.1 一线城市：',
  '## 出差补助',
  '## 附录',
].join('\n')
const leave = [
  '第一章 总则',
  '第二条 年假',
  '第三条 病假期限',
  '正文第一段，不是标题。',
].join('\n')

describe('示例问题', () => {
  it('取二到四级标题和条款标题，去掉编号，跳过总则、附录、一级标题', () => {
    expect(headingsOf(travel)).toEqual(['申请与审批流程', '住宿标准', '一线城市', '出差补助'])
    expect(headingsOf(leave)).toEqual(['年假', '病假期限'])
  })

  it('不适合当问题的标题返回 null', () => {
    expect(cleanHeading('目录')).toBeNull()
    expect(cleanHeading('A')).toBeNull()
    expect(cleanHeading('API')).toBeNull()                       // 没有中文
    expect(cleanHeading('员工请假，需要提前申请')).toBeNull()       // 一句话
    expect(cleanHeading('这是一个特别特别特别长的标题超过十四个字')).toBeNull()
    expect(cleanHeading('（二）报销材料')).toBe('报销材料')
  })

  it('按标题结尾选问法', () => {
    expect(toQuestion('申请与审批流程')).toBe('申请与审批流程是怎样的？')
    expect(toQuestion('住宿标准')).toBe('住宿标准是多少？')
    expect(toQuestion('病假期限')).toBe('病假期限是多久？')
    expect(toQuestion('报销材料')).toBe('报销材料有哪些？')
    expect(toQuestion('年假')).toBe('关于年假，有哪些规定？')
  })

  it('尽量每份文档取一个；同一天结果不变，换一天会变', () => {
    const docs = [{ name: '出差管理.md', text: travel }, { name: '请假制度.md', text: leave }]
    const a = suggestQuestions(docs, '2026-12-11')
    expect(a).toHaveLength(3)
    expect(suggestQuestions(docs, '2026-12-11')).toEqual(a)
    // 前两个分别来自两份文档
    const fromTravel = (q: string) => headingsOf(travel).some(h => q.includes(h))
    expect(a.slice(0, 2).filter(fromTravel)).toHaveLength(1)
    const days = new Set(['01', '02', '03', '04', '05', '06', '07'].map(d => suggestQuestions(docs, `2026-12-${d}`).join('|')))
    expect(days.size).toBeGreaterThan(1)
  })

  it('标题不够时用文档名补，没有文档时为空', () => {
    expect(suggestQuestions([{ name: '员工手册.pdf', text: '没有标题的正文' }], 'x')).toEqual(['《员工手册》的要点是什么？'])
    expect(suggestQuestions([], 'x')).toEqual([])
  })
})
