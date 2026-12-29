/** 第 11 章实验：手写 BM25，和 SQLite 的结果对到小数点后六位。运行：node learn/labs/11-search.mjs */
import Database from 'better-sqlite3'
import { check, say, title } from './lib.mjs'

const docs = [
  '住宿标准：一线城市每晚不超过600元，其他城市每晚不超过450元。',
  '出差期间的餐费补贴为每天100元。',
  '一线城市包括北京、上海、广州、深圳，出差前须提交申请。',
  '年假天数按工龄计算，可以顺延到次年三月。',
  '报销单须在出差结束后三十天内提交，逾期不予受理。',
]
const db = new Database(':memory:')
db.exec("CREATE VIRTUAL TABLE f USING fts5(content, tokenize='trigram'); CREATE VIRTUAL TABLE v USING fts5vocab(f, 'row')")
docs.forEach(d => db.prepare('INSERT INTO f VALUES (?)').run(d))
const match = q => { try { return db.prepare('SELECT rowid AS id, bm25(f) AS s FROM f WHERE f MATCH ? ORDER BY s').all(q) } catch { return [] } }
const like = q => db.prepare('SELECT rowid AS id FROM f WHERE content LIKE ?').all(`%${q}%`).map(r => r.id)

title('一、索引里存的不是词，是每三个字一组')
say(db.prepare("SELECT term FROM v WHERE term LIKE '%住宿%' OR term LIKE '%宿标%'").all().map(r => r.term).join('   '))

title('二、两个字的词，这种索引查不到')
for (const q of ['住宿标准', '住宿', '年假']) say(`「${q}」 三字索引命中 ${match(`"${q}"`).length} 条，逐字扫描命中 ${like(q).length} 条`)
check(match('"住宿"').length === 0 && like('住宿').length === 1, '所以项目每次都要再用 LIKE 兜一遍')

title('三、三轮都查，再合并')
const q = ['一线城市', '住宿标准']
const rounds = {
  '严格（全部词）': match(q.map(t => `"${t}"`).join(' AND ')).map(r => r.id),
  '宽松（任一词）': match(q.map(t => `"${t}"`).join(' OR ')).map(r => r.id),
  '逐字扫描　　　': [...new Set(q.flatMap(like))],
}
for (const [k, ids] of Object.entries(rounds)) say(`${k} → 第 ${ids.join('、')} 条`)
const weight = { 0: 80, 1: 35, 2: 20 }
const score = {}
Object.values(rounds).forEach((ids, i) => ids.forEach(id => { score[id] = (score[id] ?? 0) + weight[i] }))
for (const id of Object.keys(score)) for (const t of q) if (docs[id - 1].includes(t)) score[id] += 12
say('合并得分：', Object.entries(score).map(([id, s]) => `第 ${id} 条 ${s} 分`).join('，'))
check(score[1] > score[3], '两个词都有的那条排在最前')

title('四、BM25 到底怎么算：自己写一遍')
function bm25(term, k1 = 1.2, b = 0.75) {
  const grams = s => Array.from({ length: Math.max(0, [...s].length - 2) }, (_, i) => [...s].slice(i, i + 3).join(''))
  const len = docs.map(d => grams(d).length)
  const avg = len.reduce((x, y) => x + y) / docs.length
  const tf = docs.map(d => d.split(term).length - 1)
  const df = tf.filter(Boolean).length
  const idf = Math.max(Math.log((docs.length - df + 0.5) / (df + 0.5)), 1e-6)            // 越少见的词越值钱
  return tf.map((f, i) => idf * f * (k1 + 1) / (f + k1 * (1 - b + b * len[i] / avg)))    // 重复有加成但会封顶；长文档打折
}
const mine = bm25('一线城市')
const theirs = Object.fromEntries(match('"一线城市"').map(r => [r.id, -r.s]))             // SQLite 返回负数：越小越相关
for (const id of [1, 3]) say(`第 ${id} 条：手写 ${mine[id - 1].toFixed(6)}    SQLite ${theirs[id].toFixed(6)}`)
check([1, 3].every(id => Math.abs(mine[id - 1] - theirs[id]) < 1e-6), '完全一致，BM25 没有魔法')
