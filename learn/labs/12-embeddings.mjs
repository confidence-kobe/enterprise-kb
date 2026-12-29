/** 第 12 章实验：不用任何模型，从零造出"意思相近"的向量。运行：node learn/labs/12-embeddings.mjs */
import { check, say, title } from './lib.mjs'

// 语料里"酒店"和"宾馆"从不同时出现，但它们身边的词很像
const corpus = `
出差 入住 酒店 每晚 房费 报销
出差 入住 宾馆 每晚 房费 报销
预订 酒店 房间 押金 退房
预订 宾馆 房间 押金 退房
酒店 早餐 前台 退房
宾馆 早餐 前台 退房
员工 年假 天数 工龄 审批
员工 病假 天数 医院 证明
员工 事假 天数 主管 审批
年假 顺延 次年 工龄
病假 工资 医院 证明
电脑 密码 更换 安全
邮箱 密码 更换 安全
电脑 病毒 安全 上报
`.trim().split('\n').map(l => l.split(' '))
const vocab = [...new Set(corpus.flat())]

// ── 一个词的向量 = 它和每个词同时出现的次数（再用 PMI 压低"到处都出现"的词）──
const co = new Map(vocab.map(w => [w, new Map()]))
const freq = new Map(); let total = 0
for (const s of corpus) for (const a of s) for (const b of s) if (a !== b) {
  co.get(a).set(b, (co.get(a).get(b) ?? 0) + 1)
  freq.set(a, (freq.get(a) ?? 0) + 1); total++
}
const vec = new Map(vocab.map(w => [w, Float32Array.from(vocab, c => {
  const n = co.get(w).get(c) ?? 0
  return n ? Math.max(0, Math.log((n * total) / (freq.get(w) * freq.get(c)))) : 0
})]))

const cosine = (a, b) => {
  let dot = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2 }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-8)          // 和项目 db.ts 里的一样
}
const near = w => vocab.filter(x => x !== w).map(x => [x, cosine(vec.get(w), vec.get(x))]).sort((a, b) => b[1] - a[1])

title('一、看一个词身边都有谁，就知道它什么意思')
for (const w of ['酒店', '年假']) say(`和「${w}」最像的：${near(w).slice(0, 3).map(([x, s]) => `${x} ${s.toFixed(2)}`).join('   ')}`)
check(near('酒店')[0][0] === '宾馆', '两个词从没在同一句里出现过，照样被认出是近义词')

title('二、一句话的向量，和语义检索')
const embed = s => { const v = new Float32Array(vocab.length); for (const w of vocab) if (s.includes(w)) vec.get(w).forEach((x, i) => { v[i] += x }); return v }
const docs = ['宾馆 每晚 房费 上限 600 元', '年假 天数 按 工龄 计算', '密码 每 90 天 更换 一次']
const query = '酒店 退房'
say(`问题：「${query}」，和第一份文档没有一个相同的词`)
const ranked = docs.map(d => [d, cosine(embed(query), embed(d))]).sort((a, b) => b[1] - a[1])
ranked.forEach(([d, s]) => say(`${s.toFixed(3)}  ${d}`))
check(!query.split(' ').some(w => docs[0].includes(w)) && ranked[0][0] === docs[0], '关键词检索命中 0 条，向量检索找到了')

title('三、它的短板')
const [a, b] = ['年假 天数 10', '年假 天数 15'].map(embed)
say(`「年假 10 天」和「年假 15 天」的相似度：${cosine(a, b).toFixed(3)}`)
check(cosine(a, b) > 0.99, '我们的词表里没有 10 和 15，它完全看不见差别')
say('正式的向量模型看得见数字，但也不敏感。所以要和关键词检索混合，数字还要另外核对。')
