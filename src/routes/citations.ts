/**
 * 引用核验：前端在回答显示完之后调用，核对回答里的数字和原话是否出现在它引用的原文里。
 * 核验逻辑在 citationCheck.ts（纯文字比对，不调用大模型）；这里负责权限，以及按出处里的文件名找到文档、读出文字。
 */

import * as fs from 'node:fs'
import * as path from 'node:path'
import type { Express } from 'express'
import { requireAuth } from '../auth.js'
import type { AuthRequest } from '../auth.js'
import { canUserAccessKb, getKbById, listDocs } from '../db.js'
import { docTextFile, docNameIndex, findCitedDoc } from '../documentStore.js'
import { TEXT_PREVIEWABLE_EXTS, UPLOAD_EXTS } from '../fileTypes.js'
import { checkCitations, citedNames } from '../citationCheck.js'
import { normalizeCitations } from '../citationFormat.js'

/** 回答最长多少字（问答回答通常几百到几千字，留足余量） */
const MAX_ANSWER_CHARS = 20_000
/** 单份文档超过这个大小就不读来核对，避免一次请求读进几十 MB */
const MAX_DOC_BYTES = 5 * 1024 * 1024
/** 一条回答最多核对多少份不同的文档 */
const MAX_DOCS = 20

export function registerCitationRoutes(app: Express): void {
  app.post('/api/kbs/:id/citations/check', requireAuth, (req: AuthRequest, res) => {
    const kbId = Number(req.params.id)
    if (!canUserAccessKb(req.user!.userId, kbId) && req.user!.role !== 'admin') {
      res.status(403).json({ error: '无权限' }); return
    }
    if (!getKbById(kbId)) { res.status(404).json({ error: '知识库不存在' }); return }
    const { text } = req.body as { text?: unknown }
    if (typeof text !== 'string' || !text.trim()) { res.status(400).json({ error: '回答内容不能为空' }); return }
    if (text.length > MAX_ANSWER_CHARS) { res.status(400).json({ error: '回答太长，无法核对' }); return }

    const docs = listDocs(kbId)
    const index = docNameIndex(docs)
    let opened = 0
    // 早先保存的回答没有统一过出处格式，这里再处理一次
    const answer = normalizeCitations(text, docs.map(d => d.original_name))
    const report = checkCitations(answer, name => {
      const doc = findCitedDoc(index, name)
      if (!doc || opened >= MAX_DOCS) return null
      // 只读这个知识库自己的文档：路径由服务端按文档记录拼出，出处里的文件名只用来查表，不参与拼路径
      const { readPath, displayExt } = docTextFile(kbId, doc)
      if (!TEXT_PREVIEWABLE_EXTS.has(displayExt)) return null
      try {
        if (!fs.existsSync(readPath) || fs.statSync(readPath).size > MAX_DOC_BYTES) return null
        opened++
        return { id: doc.id, name: doc.original_name, lines: fs.readFileSync(readPath, 'utf-8').split('\n') }
      } catch {
        return null
      }
    })
    // 引用了知识库里没有的文件：多半是模型编的。只看文档类的扩展名，避免把 example.com:8080 之类当成文件
    const missing = citedNames(answer)
      .filter(name => UPLOAD_EXTS.has(path.extname(name).toLowerCase()) && !findCitedDoc(index, name))
      .map(name => name.split(/[/\\]/).pop() ?? name)
    res.json({ ...report, missing: [...new Set(missing)].slice(0, 5) })
  })
}
