/**
 * 聊天首页「可以这样问」的示例问题：从知识库文档的小标题里生成，而不是写死几句空话。
 *
 * 文档里有"## 住宿标准"，就建议问"住宿标准是多少？"；有"第三条 年假"，就建议问"关于年假，有哪些规定？"。
 * 不调用大模型，规则简单可预期：
 *   1. 取 Markdown 的二到四级标题，以及"第 X 章/节/条 标题"这样的条款标题（一级标题通常是文档名，不取）
 *   2. 去掉编号前缀（一、 1. 1.1 （一））和结尾标点，跳过"总则、附则、目录"这类不值得问的标题
 *   3. 按标题结尾套一个问法：流程/步骤 → 是怎样的？标准/额度/比例 → 是多少？期限/时间 → 是多久？其余 → 有哪些规定？
 *   4. 尽量从不同文档各取一个；按日期轮换，每天看到的不一样
 * 标题不够时，用文档名补："《报销制度》的要点是什么？"
 */

export interface SuggestionSource {
  /** 文档名（含扩展名） */
  name: string
  text: string
}

/** 不值得作为问题的通用标题 */
const GENERIC = new Set([
  '概述', '总则', '附则', '附录', '目录', '前言', '引言', '说明', '背景', '目的', '范围', '适用范围',
  '定义', '术语', '其他', '其它', '附件', '参考', '参考资料', '修订记录', '版本记录', '变更记录', '联系方式',
])

const MIN_LEN = 2
const MAX_LEN = 14

/** 去掉编号和标点，返回干净的标题；不适合当问题时返回 null */
export function cleanHeading(raw: string): string | null {
  let h = raw.trim()
    .replace(/^#+\s*/, '')
    .replace(/^第[一二三四五六七八九十百零\d]+[章节条款部分篇]\s*/, '')
    .replace(/^[（(][一二三四五六七八九十\d]+[）)]\s*/, '')
    .replace(/^[一二三四五六七八九十]+[、.．]\s*/, '')
    .replace(/^\d+(?:\.\d+)*[、.．)]?\s+/, '')
    .replace(/^\d+[、.．]/, '')
    .replace(/[\s:：。，,；;！!？?]+$/, '')
    .replace(/[*_`]/g, '')
    .trim()
  if (!h || GENERIC.has(h)) return null
  const len = [...h].length
  if (len < MIN_LEN || len > MAX_LEN) return null
  // 标题本身就是一句话（带逗号、句号）或纯数字、纯英文缩写，不适合套问法
  if (/[，,。；;]/.test(h) || !/[一-龥]/.test(h)) return null
  return h
}

/** 从一份文档里取候选标题，按出现顺序 */
export function headingsOf(text: string): string[] {
  const out: string[] = []
  for (const line of text.split('\n').slice(0, 5000)) {
    const md = line.match(/^#{2,4}\s+(.+)$/)
    const clause = line.match(/^\s*(第[一二三四五六七八九十百零\d]+[章节条]\s*.{2,16})\s*$/)
    const raw = md?.[1] ?? clause?.[1]
    if (!raw) continue
    const h = cleanHeading(raw)
    if (h && !out.includes(h)) out.push(h)
  }
  return out
}

/** 按标题结尾选一个自然的问法 */
export function toQuestion(heading: string): string {
  if (/(流程|步骤|程序|办法|方式|方法|规则)$/.test(heading)) return `${heading}是怎样的？`
  if (/(标准|额度|上限|下限|比例|金额|费用|补助|补贴|工资|薪资)$/.test(heading)) return `${heading}是多少？`
  if (/(期限|时限|时间|周期|有效期)$/.test(heading)) return `${heading}是多久？`
  if (/(条件|要求|资格|材料)$/.test(heading)) return `${heading}有哪些？`
  return `关于${heading}，有哪些规定？`
}

/** 简单稳定的字符串哈希，用来按日期轮换 */
function hash(s: string): number {
  let h = 0
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return h
}

/**
 * 生成最多 limit 个示例问题。seed 一般传当天日期（如 "2026-12-11"），同一天结果不变，第二天换一批。
 * 尽量每份文档只取一个，文档不够时再从同一份文档取第二个。
 */
export function suggestQuestions(docs: SuggestionSource[], seed: string, limit = 3): string[] {
  const perDoc = docs
    .map(d => ({ name: d.name, headings: headingsOf(d.text) }))
    .filter(d => d.headings.length)
  const picked: string[] = []
  const offset = hash(seed)
  // 每轮从每份文档各取一个，直到取够
  for (let round = 0; picked.length < limit && round < 3; round++) {
    const order = perDoc.map((_, i) => perDoc[(i + offset) % perDoc.length])
    for (const d of order) {
      if (picked.length >= limit) break
      const h = d.headings[(offset + round) % d.headings.length]
      const q = toQuestion(h)
      if (!picked.includes(q)) picked.push(q)
    }
    if (!perDoc.length) break
  }
  // 标题不够，用文档名补
  for (const d of docs) {
    if (picked.length >= limit) break
    const title = d.name.replace(/\.[^.]+$/, '').trim()
    if (!title) continue
    const q = `《${title}》的要点是什么？`
    if (!picked.includes(q)) picked.push(q)
  }
  return picked.slice(0, limit)
}
