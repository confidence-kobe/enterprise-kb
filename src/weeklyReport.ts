/**
 * 知识库周报：给知识库所有者看的一页"这周发生了什么、要照看什么"。
 *
 * 这里只负责把数据组装成周报（纯函数，方便测试）；数据由路由（routes/weekly.ts）从数据库取。
 *   - 本周和上周对比：提问数、答上率、满意度
 *   - 本周被问到但没答上的问题（待补知识里待处理的、最近一次提问在本周的）
 *   - 本周补上的问题（本周标为已补上的）
 *   - 需要照看的文档：半年没更新，而且近 90 天没有被任何回答引用过
 *   - 一句话总结，放在最前面
 */

import type { KbActivity } from './db.js'
import type { KnowledgeGapWithStatus } from './knowledgeGaps.js'

const DAY = 86400
export const WEEK = 7 * DAY
/** 多久没更新算"半年没更新" */
export const STALE_DOC_AGE = 180 * DAY
/** 看多久内的回答来判断文档"有没有人引用" */
export const CITED_WINDOW = 90 * DAY
const LIST_LIMIT = 5

export interface WeeklyDoc {
  id: number
  original_name: string
  content_updated_at: number | null
  uploaded_at: number
}

export interface WeeklyInput {
  kb: { id: number; name: string }
  /** 生成时间（秒）；本周 = [now - 7 天, now)，上周 = 再往前 7 天 */
  now: number
  thisWeek: KbActivity
  lastWeek: KbActivity
  /** 这个知识库的待补知识（已贴好处理状态） */
  gaps: KnowledgeGapWithStatus[]
  docs: WeeklyDoc[]
  /** 近 90 天被回答引用过的文档编号 */
  citedDocIds: Set<number>
}

export interface KbWeeklyReport {
  kb_id: number
  kb_name: string
  headline: string
  questions: { this: number; last: number }
  /** 答上率（0–100）；没有网页问答时为 null */
  answer_rate: { this: number | null; last: number | null }
  /** 满意度（0–100）；没有评价时为 null */
  satisfaction: { this: number | null; last: number | null }
  new_gaps: { question: string; count: number; last_at: number }[]
  new_gaps_total: number
  resolved: { question: string; resolved_at: number }[]
  resolved_total: number
  stale_docs: { doc_id: number; name: string; updated_at: number }[]
  stale_docs_total: number
}

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : null)

export function buildWeeklyReport(input: WeeklyInput): KbWeeklyReport {
  const weekStart = input.now - WEEK
  const { thisWeek, lastWeek } = input

  const newGaps = input.gaps
    .filter(g => g.status === 'open' && g.last_at >= weekStart)
    .sort((a, b) => b.count - a.count || b.last_at - a.last_at)
  const resolved = input.gaps
    .filter(g => g.status === 'resolved' && (g.status_at ?? 0) >= weekStart)
    .sort((a, b) => (b.status_at ?? 0) - (a.status_at ?? 0))
  const staleDocs = input.docs
    .map(d => ({ doc_id: d.id, name: d.original_name, updated_at: d.content_updated_at ?? d.uploaded_at }))
    .filter(d => d.updated_at < input.now - STALE_DOC_AGE && !input.citedDocIds.has(d.doc_id))
    .sort((a, b) => a.updated_at - b.updated_at)

  const answerRate = pct(thisWeek.answers - thisWeek.notFound, thisWeek.answers)
  const parts: string[] = []
  if (thisWeek.questions) {
    parts.push(`本周 ${thisWeek.questions} 个提问${answerRate != null ? `，答上 ${answerRate}%` : ''}`)
  } else {
    parts.push('本周没有人提问')
  }
  if (newGaps.length) parts.push(`新冒出 ${newGaps.length} 个没答上的问题`)
  if (resolved.length) parts.push(`补上了 ${resolved.length} 个`)
  if (staleDocs.length) parts.push(`有 ${staleDocs.length} 份文档半年没更新也没人引用`)

  return {
    kb_id: input.kb.id,
    kb_name: input.kb.name,
    headline: parts.join('；') + '。',
    questions: { this: thisWeek.questions, last: lastWeek.questions },
    answer_rate: { this: answerRate, last: pct(lastWeek.answers - lastWeek.notFound, lastWeek.answers) },
    satisfaction: {
      this: pct(thisWeek.positive, thisWeek.positive + thisWeek.negative),
      last: pct(lastWeek.positive, lastWeek.positive + lastWeek.negative),
    },
    new_gaps: newGaps.slice(0, LIST_LIMIT).map(g => ({ question: g.question, count: g.count, last_at: g.last_at })),
    new_gaps_total: newGaps.length,
    resolved: resolved.slice(0, LIST_LIMIT).map(g => ({ question: g.question, resolved_at: g.status_at! })),
    resolved_total: resolved.length,
    stale_docs: staleDocs.slice(0, LIST_LIMIT),
    stale_docs_total: staleDocs.length,
  }
}
