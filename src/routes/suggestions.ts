/**
 * 聊天首页「可以这样问」：从知识库文档的小标题生成示例问题（规则见 suggestions.ts，不调用大模型）。
 */

import * as fs from 'node:fs'
import type { Express } from 'express'
import { requireAuth } from '../auth.js'
import type { AuthRequest } from '../auth.js'
import { canUserAccessKb, getKbById, listDocs } from '../db.js'
import { docTextFile } from '../documentStore.js'
import { TEXT_PREVIEWABLE_EXTS } from '../fileTypes.js'
import { suggestQuestions } from '../suggestions.js'
import type { SuggestionSource } from '../suggestions.js'

/** 最多看最近的多少份文档 */
const MAX_DOCS = 20
/** 每份文档只读开头这么多字节：小标题一般在前面，不必把大文件整个读进来 */
const HEAD_BYTES = 200 * 1024

/** 读文件开头一段；读不到时返回 null */
function readHead(file: string): string | null {
  let fd: number | null = null
  try {
    fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(HEAD_BYTES)
    const n = fs.readSync(fd, buf, 0, HEAD_BYTES, 0)
    // 截断处可能切在一个汉字中间，丢掉最后不完整的一行
    const text = buf.subarray(0, n).toString('utf-8')
    return n === HEAD_BYTES ? text.slice(0, text.lastIndexOf('\n')) : text
  } catch {
    return null
  } finally {
    if (fd != null) fs.closeSync(fd)
  }
}

/** 当天日期（服务器时区），作为轮换种子：同一天看到的示例问题不变，第二天换一批 */
function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

export function registerSuggestionRoutes(app: Express): void {
  app.get('/api/kbs/:id/suggestions', requireAuth, (req: AuthRequest, res) => {
    const kbId = Number(req.params.id)
    if (!canUserAccessKb(req.user!.userId, kbId) && req.user!.role !== 'admin') {
      res.status(403).json({ error: '无权限' }); return
    }
    if (!getKbById(kbId)) { res.status(404).json({ error: '知识库不存在' }); return }

    // listDocs 按上传时间从新到旧；只用已经解析好的文档
    const sources: SuggestionSource[] = []
    for (const doc of listDocs(kbId)) {
      if (sources.length >= MAX_DOCS) break
      if (doc.index_status !== 'ready') continue
      const { readPath, displayExt } = docTextFile(kbId, doc)
      if (!TEXT_PREVIEWABLE_EXTS.has(displayExt)) continue
      const text = readHead(readPath)
      if (text != null) sources.push({ name: doc.original_name, text })
    }
    res.json({ items: suggestQuestions(sources, today()) })
  })
}
