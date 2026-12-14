import { describe, expect, it } from 'vitest'
import { buildWeeklyReport, WEEK } from '../src/weeklyReport.js'
import type { WeeklyInput } from '../src/weeklyReport.js'
import type { KnowledgeGapWithStatus } from '../src/knowledgeGaps.js'

const NOW = 2_000_000_000
const DAY = 86400
const activity = (o: Partial<WeeklyInput['thisWeek']> = {}) => ({ questions: 0, answers: 0, notFound: 0, positive: 0, negative: 0, ...o })
const gap = (question: string, o: Partial<KnowledgeGapWithStatus> = {}): KnowledgeGapWithStatus => ({
  kb_id: 1, kb_name: 'KB', question, count: 1, last_at: NOW - DAY,
  sources: { ai_not_found: 1, feedback_not_found: 0, search_empty: 0 },
  check: null, status: 'open', reopened: false, announce: true, status_at: null, status_by: null, ...o,
})
const base = (o: Partial<WeeklyInput> = {}): WeeklyInput => ({
  kb: { id: 1, name: '人事制度' }, now: NOW,
  thisWeek: activity(), lastWeek: activity(), gaps: [], docs: [], citedDocIds: new Set(), ...o,
})

describe('知识库周报', () => {
  it('本周与上周对比：提问数、答上率、满意度', () => {
    const r = buildWeeklyReport(base({
      thisWeek: activity({ questions: 23, answers: 20, notFound: 3, positive: 9, negative: 1 }),
      lastWeek: activity({ questions: 10, answers: 10, notFound: 5 }),
    }))
    expect(r.questions).toEqual({ this: 23, last: 10 })
    expect(r.answer_rate).toEqual({ this: 85, last: 50 })
    expect(r.satisfaction).toEqual({ this: 90, last: null })   // 上周没有评价
  })

  it('本周被问到但没答上的：只算待处理、最近一次提问在本周的，按次数排', () => {
    const r = buildWeeklyReport(base({
      gaps: [
        gap('上周的老问题', { last_at: NOW - WEEK - DAY }),
        gap('问得少', { count: 1 }),
        gap('问得多', { count: 5 }),
        gap('已补上', { status: 'resolved', status_at: NOW - 2 * DAY }),
        gap('不需要补', { status: 'dismissed', status_at: NOW - DAY }),
      ],
    }))
    expect(r.new_gaps.map(g => g.question)).toEqual(['问得多', '问得少'])
    expect(r.new_gaps_total).toBe(2)
    expect(r.resolved).toEqual([{ question: '已补上', resolved_at: NOW - 2 * DAY }])
  })

  it('需要照看的文档：半年没更新，而且近期没被引用；最久没更新的排前面', () => {
    const old = NOW - 200 * DAY
    const r = buildWeeklyReport(base({
      docs: [
        { id: 1, original_name: '老但常被引用.md', content_updated_at: old, uploaded_at: old },
        { id: 2, original_name: '老且没人引用.md', content_updated_at: old, uploaded_at: old },
        { id: 3, original_name: '更老.md', content_updated_at: null, uploaded_at: old - 100 * DAY },
        { id: 4, original_name: '新文档.md', content_updated_at: NOW - DAY, uploaded_at: NOW - DAY },
      ],
      citedDocIds: new Set([1]),
    }))
    expect(r.stale_docs.map(d => d.name)).toEqual(['更老.md', '老且没人引用.md'])
  })

  it('一句话总结：有什么说什么，没人提问也说清楚', () => {
    const busy = buildWeeklyReport(base({
      thisWeek: activity({ questions: 23, answers: 20, notFound: 3 }),
      gaps: [gap('a'), gap('b'), gap('c'), gap('d', { status: 'resolved', status_at: NOW - DAY })],
      docs: [{ id: 9, original_name: 'x.md', content_updated_at: NOW - 400 * DAY, uploaded_at: NOW - 400 * DAY }],
    }))
    expect(busy.headline).toBe('本周 23 个提问，答上 85%；新冒出 3 个没答上的问题；补上了 1 个；有 1 份文档半年没更新也没人引用。')
    expect(buildWeeklyReport(base()).headline).toBe('本周没有人提问。')
  })

  it('列表最多 5 条，总数照实给', () => {
    const r = buildWeeklyReport(base({ gaps: Array.from({ length: 8 }, (_, i) => gap(`问题${i}`)) }))
    expect(r.new_gaps).toHaveLength(5)
    expect(r.new_gaps_total).toBe(8)
  })
})
