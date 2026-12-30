/** 第 12 章实验二：别猜，量一量哪种检索更好。运行：npx tsx learn/labs/12b-retrieval-eval.mjs */
import fs from 'node:fs'
import { chunkDocument } from '../../src/documentChunker.ts'
import { check, say, think, title } from './lib.mjs'

const dir = new URL('../../eval/docs/', import.meta.url)
const docs = fs.readdirSync(dir).map(name => ({ name, text: fs.readFileSync(new URL(encodeURIComponent(name), dir), 'utf-8') }))
const { cases } = JSON.parse(fs.readFileSync(new URL('../../eval/cases.json', import.meta.url), 'utf-8'))
// 每道题都知道答案在哪份文档、含有哪些字，所以"搜到的这一块对不对"可以由程序判断。答案跨两份文档的题不适合这样判，去掉
const exam = cases.filter(c => c.kind === 'answer' && c.sources.length === 1)

// ── 两种切块、一个 BM25、一个融合 ──
const byHeading = docs.flatMap(d => chunkDocument(d.text).map(c => ({ doc: d.name, text: c.content })))
const bySize = size => docs.flatMap(d => Array.from({ length: Math.ceil(d.text.length / size) }, (_, i) => ({ doc: d.name, text: d.text.slice(i * size, (i + 1) * size) })))
const grams = n => s => s.toLowerCase().split(/[^\p{L}\p{N}%]+/u).flatMap(run => Array.from({ length: Math.max(0, run.length - n + 1) }, (_, i) => run.slice(i, i + n)))
const ranking = scores => scores.map((s, i) => [i, s]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).map(x => x[0])

function bm25(chunks, tokenize, k1 = 1.2, b = 0.75) {
  const tokens = chunks.map(c => tokenize(c.text)), avg = tokens.reduce((s, t) => s + t.length, 0) / tokens.length
  const df = new Map(); for (const t of tokens) for (const w of new Set(t)) df.set(w, (df.get(w) ?? 0) + 1)
  return query => ranking(tokens.map(t => [...new Set(tokenize(query))].reduce((sum, w) => {
    const f = t.filter(x => x === w).length
    return f ? sum + Math.log(1 + (tokens.length - df.get(w) + 0.5) / (df.get(w) + 0.5)) * f * (k1 + 1) / (f + k1 * (1 - b + b * t.length / avg)) : sum
  }, 0)))
}
/** RRF：只看名次，不看分数。每张榜单给第 r 名加 1/(60+r) 分 */
const rrf = (...lists) => { const s = []; for (const l of lists) l.forEach((id, r) => { s[id] = (s[id] ?? 0) + 1 / (60 + r + 1) }); return ranking(Array.from(s, x => x ?? 0)) }

// ── 三个指标 ──
function measure(name, chunks, search, questions = exam) {
  const ranks = questions.map(q => search(q).findIndex(i => q.sources.includes(chunks[i].doc) && q.expect.every(any => any.some(w => chunks[i].text.includes(w)))))
  const hit = k => ranks.filter(r => r >= 0 && r < k).length
  const result = { hit1: hit(1), hit3: hit(3), mrr: ranks.reduce((s, r) => s + (r < 0 ? 0 : 1 / (r + 1)), 0) / ranks.length, missed: questions.filter((_, i) => ranks[i] !== 0).map(q => q.question) }
  say(`${name.padEnd(8, '　')} 第一条就对 ${String(result.hit1).padStart(2)}/${questions.length}   前三条里有 ${String(result.hit3).padStart(2)}/${questions.length}   MRR ${result.mrr.toFixed(2)}`)
  return result
}
const q = c => c.question

title('一、怎么切词：三个字一组，还是两个字一组')
const three = bm25(byHeading, grams(3)), two = bm25(byHeading, grams(2))
const r3 = measure('三字一组', byHeading, c => three(q(c)))
const r2 = measure('两字一组', byHeading, c => two(q(c)))
say(`三字一组搜不到的，例如：${r3.missed.slice(0, 2).join('　')}`)
check(r2.hit1 > r3.hit1 + 5, '中文里两个字的词最多，这就是项目要给三字索引加上"逐字兜底"的原因')

title('二、怎么切块：同一个检索，只换切法')
const chunkers = { '按标题': byHeading, '每 80 字': bySize(80), '每 400 字': bySize(400) }
const byChunker = Object.fromEntries(Object.entries(chunkers).map(([name, chunks]) => { const s = bm25(chunks, grams(2)); return [name, measure(name, chunks, c => s(q(c)))] }))
check(byChunker['按标题'].hit1 >= byChunker['每 400 字'].hit1 && byChunker['每 400 字'].hit1 > byChunker['每 80 字'].hit1, '切得太碎最伤，表头和数字被切到了两块里')

title('三、两种检索融合，一定更好吗？')
const fused = measure('三字 + 两字', byHeading, c => rrf(three(q(c)), two(q(c))))
check(fused.hit1 === r2.hit1, '没有提升。三字能找到的，两字都能找到，盲区没有互补')
think('融合有用的前提是"它们错在不同的地方"，不是"多一个总比少一个好"。')

title('四、换成平时说话的方式问')
// 第二列是把口语改写成制度用语。真实系统里由大模型来写，这里手工写好，保证人人都能跑、结果固定
const casual = [
  ['生小孩能歇多久', '产假 天数', '158', '请假制度.md'],
  ['笔记本被偷了怎么办', '设备丢失 报告', '2 小时内报告', '信息安全规范.md'],
  ['酒店费用有封顶吗', '住宿标准 每晚上限', '600 元', '出差管理.md'],
  ['打的的钱给报吗', '打车 报销 事由', '打车须', '出差管理.md'],
  ['家里有急事不来上班扣钱吗', '事假 无薪', '事假无薪', '请假制度.md'],
  ['刚来的前几个月拿多少薪水', '试用期 工资', '90%', '新员工入职指南.md'],
  ['感冒发烧在家休息要交什么材料', '病假 证明', '病假证明', '请假制度.md'],
  ['老婆生孩子我能休几天', '陪产假 天数', '陪产假 15 天', '请假制度.md'],
  ['拿到手的钱什么时候打到卡里', '报销 打款 工资卡', '5 个工作日内打款', '报销制度.md'],
  ['五险一金里的房子那个交多少', '公积金 缴存比例', '12%', '新员工入职指南.md'],
].map(([question, rewrite, word, source]) => ({ question, rewrite, expect: [[word]], sources: [source] }))
const plain = measure('直接搜原话', byHeading, c => two(q(c)), casual)
const better = measure('先改写再搜', byHeading, c => two(c.rewrite), casual)
const both = measure('两份榜单融合', byHeading, c => rrf(two(q(c)), two(c.rewrite)), casual)
say(`原话搜不到的，例如：${plain.missed.slice(0, 3).join('　')}`)
check(plain.hit1 <= 6 && better.hit1 >= 9, '关键词检索的软肋不是排序，是"用户说的词和制度写的词不一样"')
think('在这个项目里，改写由智能体完成：搜什么词由大模型决定，第一次没搜到还能换个词。')

title('五、重排值不值得做？先看天花板')
const one = bm25(byHeading, grams(1))
const loose = measure('口语，按单字搜', byHeading, c => one(q(c)), casual)
say(`按两字搜：前三条里有 ${plain.hit3} 题，第一条就对 ${plain.hit1} 题，重排最多多救 ${plain.hit3 - plain.hit1} 题`)
say(`按单字搜：前三条里有 ${loose.hit3} 题，第一条就对 ${loose.hit1} 题，重排最多多救 ${loose.hit3 - loose.hit1} 题`)
check(plain.hit3 === plain.hit1 && loose.hit3 > loose.hit1, '重排只能调整已经搜到的顺序。先放宽条件多找一些，再请重排来挑，才有它发挥的余地')
