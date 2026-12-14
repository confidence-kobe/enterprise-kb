/**
 * 引用核验：回答里的具体信息（数字、引号里的原话）是不是真的出现在它引用的原文里。
 *
 * 大模型回答时会写 `文件名:行号` 作为出处，但这个出处是模型自己写的，可能引错行、张冠李戴。
 * 这里不再调用模型，只做文字比对：
 *   1. 把回答拆成句子，取出每句里的"具体信息"：数字（600、12%、3.5）和「」“”里的原话
 *   2. 找到这句话对应的出处：先看本句，再看本段，最后看整条回答
 *   3. 去出处那几行附近（前后 WINDOW 行）找这条信息；附近没有就在整份文档里找；
 *      还没有就在回答引用过的其他文档里找
 *   4. 找到算"核对通过"（并告诉前端实际在哪一行），找不到算"对不上"，整条回答一个出处都没有算"未标注依据"
 *
 * 局限（写在这里，界面上也这么说）：
 *   - 只核对数字和引号里的原话。"总的来说……"这种概括句没有具体信息，不打标记。
 *   - 汉字数字（"五天"）不核对，只核对阿拉伯数字。
 *   - 核对通过只说明"这个数字在原文里"，不保证模型对它的解读正确。
 */

/** 和前端 chat.js 的 SOURCE_REF_RE 保持一致：`文件名:行号` 或 `文件名:起-止` */
const SOURCE_REF_RE = /^(.+\.[\w]+):(\d+)(?:[-–](\d+))?$/

/** 出处附近多少行内找到都算对得上（模型标的行号常有几行偏差） */
const WINDOW = 5

export type FactStatus = 'verified' | 'mismatch' | 'unsupported' | 'unknown'

export interface CitationRef {
  name: string
  line: number
  endLine: number
}

export interface FactResult {
  /** 在回答里出现的原样文字，例如 "600"、"12%"、"总经理审批"；前端按顺序在页面上找到并标记 */
  text: string
  kind: 'number' | 'quote'
  status: FactStatus
  /** 核对通过时：在哪份文档的哪一行找到的（id 是文档编号，前端点击时用它打开原文） */
  found?: { id?: number; name: string; line: number }
  /** 对不上时：这句话引用的是哪些文档（给用户看"在哪里没找到"） */
  cited?: string[]
}

export interface CitationReport {
  facts: FactResult[]
  summary: Record<FactStatus, number>
}

/** 读文档：按出处里的文件名找到文档并返回按行切好的内容；找不到或不能读时返回 null */
export type DocReader = (name: string) => { id?: number; name: string; lines: string[] } | null

/** 比对用的统一格式：全角数字转半角、去掉空白和数字里的千分位逗号 */
export function normalizeForMatch(text: string): string {
  return text
    .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[％]/g, '%')
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
    .replace(/\s+/g, '')
}

interface Sentence {
  text: string
  refs: CitationRef[]
  group: number
}

/** 拆句子：按段落（空行分隔）分组，组内按行、按句末标点切开；出处只跟所在的句子走 */
function splitSentences(answer: string): Sentence[] {
  const body = answer
    .replace(/```[\s\S]*?```/g, '\n\n')                // 代码块里的内容不核对
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')           // Markdown 链接只留文字
    .replace(/https?:\/\/\S+/g, '')                    // 网址里的数字不是"具体信息"
  const sentences: Sentence[] = []
  body.split(/\n\s*\n/).forEach((para, group) => {
    for (const rawLine of para.split('\n')) {
      // 列表、标题、引用的前缀（"1. "、"- "、"## "、"> "）不算内容
      const line = rawLine.replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.、)]\s+)/, '')
      if (!line.trim()) continue
      const parts = line.split(/(?<=[。！？；!?;])/)
      for (const part of parts) {
        const refs: CitationRef[] = []
        const text = part.replace(/`([^`\n]+)`/g, (_m, code: string) => {
          const m = code.trim().match(SOURCE_REF_RE)
          if (m && !code.includes('://')) {
            const lineNo = Number(m[2])
            refs.push({ name: m[1], line: lineNo, endLine: m[3] ? Number(m[3]) : lineNo })
          }
          return ' '                                     // 行内代码（包括出处本身）都不当作内容
        })
        // 只有出处、没有内容的片段（例如句号后面跟着的"（`a.md:3`）"），出处归给前一句
        if (!/[\p{L}\p{N}]/u.test(text.replace(/[（）()]/g, ''))) {
          const prev = sentences.at(-1)
          if (prev && prev.group === group) prev.refs.push(...refs)
          else if (refs.length) sentences.push({ text: '', refs, group })
          continue
        }
        sentences.push({ text, refs, group })
      }
    }
  })
  return sentences
}

/** 取出一句话里的具体信息，按在句中出现的先后排好 */
function extractFacts(sentence: string): { text: string; kind: 'number' | 'quote' }[] {
  const facts: { text: string; kind: 'number' | 'quote'; at: number }[] = []
  // 「第 3 节」「第 45 行」这类序号不是需要核对的信息
  const cleaned = sentence
    .replace(/\*\*|__/g, '')
    .replace(/第\s*\d+\s*[章节条款项点步行页部篇]/g, m => ' '.repeat(m.length))
  for (const m of cleaned.matchAll(/(?<![\w.\-])\d+(?:[,，]\d{3})*(?:\.\d+)?\s*[%％]?/g)) {
    const text = m[0].trim()
    if (text) facts.push({ text, kind: 'number', at: m.index ?? 0 })
  }
  for (const m of cleaned.matchAll(/[「“]([^」”\n]{2,40})[」”]/g)) {
    facts.push({ text: m[1], kind: 'quote', at: (m.index ?? 0) + 1 })
  }
  return facts.sort((a, b) => a.at - b.at).map(({ text, kind }) => ({ text, kind }))
}

/** 在一行里找这条信息：数字要整段匹配（找 60 不能命中 600），原话去掉空白后包含即可 */
function lineHasFact(line: string, fact: { text: string; kind: 'number' | 'quote' }): boolean {
  const hay = normalizeForMatch(line)
  const needle = normalizeForMatch(fact.text)
  if (!needle) return false
  if (fact.kind === 'quote') return hay.includes(needle)
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![\\d.])${escaped}(?![\\d]|\\.\\d)`).test(hay)
}

function findInDoc(lines: string[], fact: { text: string; kind: 'number' | 'quote' }, near?: CitationRef): number | null {
  if (near) {
    // 先在出处附近找，从最近的行往外扩
    const from = Math.max(1, near.line - WINDOW)
    const to = Math.min(lines.length, near.endLine + WINDOW)
    const order: number[] = []
    for (let n = near.line; n <= near.endLine && n <= lines.length; n++) order.push(n)
    for (let d = 1; near.line - d >= from || near.endLine + d <= to; d++) {
      if (near.line - d >= from) order.push(near.line - d)
      if (near.endLine + d <= to) order.push(near.endLine + d)
    }
    for (const n of order) if (lineHasFact(lines[n - 1], fact)) return n
  }
  for (let i = 0; i < lines.length; i++) if (lineHasFact(lines[i], fact)) return i + 1
  return null
}

/** 回答里引用过的文件名（去重，按出现顺序）。用于判断历史回答的依据后来有没有更新 */
export function citedNames(answer: string): string[] {
  const names: string[] = []
  for (const s of splitSentences(answer)) for (const r of s.refs) if (!names.includes(r.name)) names.push(r.name)
  return names
}

/** 核验一条回答。readDoc 由调用方提供（路由里按知识库读文件），所以这里不依赖数据库和磁盘 */
export function checkCitations(answer: string, readDoc: DocReader): CitationReport {
  const sentences = splitSentences(answer)
  const allRefs = sentences.flatMap(s => s.refs)
  const cache = new Map<string, ReturnType<DocReader>>()
  const read = (name: string) => {
    if (!cache.has(name)) cache.set(name, readDoc(name))
    return cache.get(name) ?? null
  }

  const facts: FactResult[] = []
  for (const s of sentences) {
    if (!s.text || /未找到|没有找到|找不到/.test(s.text)) continue
    const extracted = extractFacts(s.text)
    if (!extracted.length) continue

    // 出处从近到远：本句 → 本段 → 整条回答
    const groupRefs = sentences.filter(x => x.group === s.group).flatMap(x => x.refs)
    const candidates = s.refs.length ? s.refs : groupRefs.length ? groupRefs : allRefs

    for (const fact of extracted) {
      if (!candidates.length) { facts.push({ ...fact, status: 'unsupported' }); continue }
      const readable = candidates.filter(r => read(r.name))
      if (!readable.length) { facts.push({ ...fact, status: 'unknown' }); continue }

      let found: FactResult['found']
      // 先在本句引用的文档里找（出处附近优先），再在整条回答引用过的其他文档里找
      const others = allRefs.filter(r => !readable.includes(r) && read(r.name))
      for (const ref of [...readable, ...others]) {
        const doc = read(ref.name)!
        const line = findInDoc(doc.lines, fact, ref)
        if (line != null) { found = doc.id != null ? { id: doc.id, name: doc.name, line } : { name: doc.name, line }; break }
      }
      facts.push(found
        ? { ...fact, status: 'verified', found }
        : { ...fact, status: 'mismatch', cited: [...new Set(readable.map(r => read(r.name)!.name))] })
    }
  }

  const summary: Record<FactStatus, number> = { verified: 0, mismatch: 0, unsupported: 0, unknown: 0 }
  for (const f of facts) summary[f.status]++
  return { facts, summary }
}
