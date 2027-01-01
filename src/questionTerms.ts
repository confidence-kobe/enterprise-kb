/**
 * 从一句中文提问里取检索关键词。
 *
 * 文档搜索（searchDocContent）按空格切词；中文提问没有空格，"年假补贴怎么算？"会被当成一整个短语，
 * 什么都搜不到。这里不做分词，用一个简单可预期的办法：
 *   1. 去掉标点和"怎么、多少、请问、吗"这类问法用词，剩下的连续汉字/字母数字是候选片段
 *   2. 3 个字以内的片段原样保留；更长的片段除了整段，再拆成两两相邻的二字词
 *      （"年假补贴" → 年假补贴、年假、假补、补贴），用"或"去搜，命中越多排得越前。英文单词和数字不拆
 * 用在程序替用户搜索的地方：问答前的第一次检索、跨知识库提问，以及答不上来时找最接近的资料。
 * 用 eval/cases.json 里 22 道有答案的题实测：拿整句去搜，只有 1 题能在结果里看到答案；先取关键词，22 题都能。
 */

/** 问法用词：只表示"在问"，本身不是要找的内容。按长度从长到短排，避免"有没有"先被"有"拆散 */
const QUESTION_WORDS = [
  '可不可以', '能不能', '有没有', '是不是', '是否', '请问', '怎么样', '怎么办', '怎么', '怎样', '如何',
  '为什么', '什么时候', '什么', '多少', '多久', '哪些', '哪个', '哪里', '几个', '一下', '需要', '可以',
  '应该', '我们', '我的', '公司', '规定', '标准', '吗', '呢', '吧', '啊', '的', '了', '是', '有', '要', '能', '会', '我', '算', '请',
].sort((a, b) => b.length - a.length)

const MAX_TERMS = 24

export function questionKeywords(question: string): string[] {
  let text = question.toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, ' ')
  for (const w of QUESTION_WORDS) text = text.split(w).join(' ')
  const terms: string[] = []
  const add = (t: string) => { if (t.length >= 2 && !terms.includes(t)) terms.push(t) }
  for (const seg of text.match(/\p{Script=Han}+|[^\p{Script=Han}\s]+/gu) ?? []) {
    const chars = [...seg]
    if (chars.length <= 3 || !/\p{Script=Han}/u.test(seg)) { add(seg); continue }
    add(seg)
    for (let i = 0; i + 1 < chars.length; i++) add(chars[i] + chars[i + 1])
  }
  return terms.slice(0, MAX_TERMS)
}
