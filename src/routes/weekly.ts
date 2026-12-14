/**
 * 知识库周报接口：管理员看全部知识库，其他人只看自己是所有者的知识库。
 * 组装规则在 weeklyReport.ts；这里负责权限和取数。
 */

import type { Express } from 'express'
import { requireAuth } from '../auth.js'
import type { AuthRequest } from '../auth.js'
import {
  getAllKbs, getKbActivity, listAnswerContents, listDocs, listKbsForUser,
  listKnowledgeGapRows, listGapStatuses, listGapChecks,
} from '../db.js'
import type { KnowledgeBase } from '../db.js'
import { applyGapStatuses, groupKnowledgeGaps } from '../knowledgeGaps.js'
import { citedNames } from '../citationCheck.js'
import { docNameIndex, findCitedDoc } from '../documentStore.js'
import { buildWeeklyReport, CITED_WINDOW, WEEK } from '../weeklyReport.js'

export function registerWeeklyRoutes(app: Express): void {
  app.get('/api/weekly-report', requireAuth, (req: AuthRequest, res) => {
    const user = req.user!
    const scope: KnowledgeBase[] = user.role === 'admin'
      ? getAllKbs()
      : listKbsForUser(user.userId).filter(kb => kb.owner_id === user.userId)
    const kbId = Number(req.query.kbId) || undefined
    if (kbId && !scope.some(kb => kb.id === kbId)) {
      res.status(403).json({ error: '只有知识库所有者或管理员可以查看周报' }); return
    }

    const now = Math.floor(Date.now() / 1000)
    const statuses = listGapStatuses()
    const checks = listGapChecks()
    const reports = scope.filter(kb => !kbId || kb.id === kbId).map(kb => {
      const docs = listDocs(kb.id)
      const index = docNameIndex(docs)
      const cited = new Set<number>()
      for (const answer of listAnswerContents(kb.id, now - CITED_WINDOW)) {
        for (const name of citedNames(answer)) {
          const doc = findCitedDoc(index, name)
          if (doc) cited.add(doc.id)
        }
      }
      const gaps = applyGapStatuses(groupKnowledgeGaps(listKnowledgeGapRows(now - 90 * 86400, kb.id), Infinity), statuses, checks)
        .filter(g => g.kb_id === kb.id)
      return buildWeeklyReport({
        kb: { id: kb.id, name: kb.name },
        now,
        thisWeek: getKbActivity(kb.id, now - WEEK, now + 1),
        lastWeek: getKbActivity(kb.id, now - 2 * WEEK, now - WEEK),
        gaps,
        docs,
        citedDocIds: cited,
      })
    })
    // 提问多的排前面；都没人问时按名称
    reports.sort((a, b) => b.questions.this - a.questions.this || a.kb_name.localeCompare(b.kb_name, 'zh-CN'))
    res.json({ generated_at: now, from: now - WEEK, to: now, items: reports })
  })
}
