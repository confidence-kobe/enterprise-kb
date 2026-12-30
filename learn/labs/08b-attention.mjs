/** 第 8 章实验二：从零训练一个带注意力的小模型，不用任何库。运行：node learn/labs/08b-attention.mjs */
import { check, ms, say, think, timed, title } from './lib.mjs'

// 题目：给 4 条资料"某人住在某城市"，问其中一个人住哪。每道题的搭配都是随机的，所以背答案没有用，只能现查。
const NAMES = [...'赵钱孙李周吴郑王冯陈褚卫']
const CITIES = ['北京', '上海', '广州', '深圳', '成都', '杭州', '武汉', '西安']
const FACTS = 4, DIM = 16, STEPS = 6000
const RATE = 0.05      // 学习率：每次挪多大一步

let seed = 42
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647      // 固定种子，每次跑结果一样
const pick = n => Math.floor(random() * n)
const table = rows => Array.from({ length: rows }, () => Float64Array.from({ length: DIM }, () => (random() - 0.5) * 0.6))
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)
const softmax = z => { const m = Math.max(...z), e = z.map(x => Math.exp(x - m)), s = e.reduce((a, b) => a + b); return e.map(x => x / s) }

function makeQuestion() {
  const names = []
  while (names.length < FACTS) { const n = pick(NAMES.length); if (!names.includes(n)) names.push(n) }
  const cities = names.map(() => pick(CITIES.length)), at = pick(FACTS)
  return { names, cities, ask: names[at], answer: cities[at] }
}

/** 模型的全部"知识"就是这四张数字表，一开始全是随机数 */
const newModel = () => ({
  query: table(NAMES.length),    // 我在找什么
  key: table(NAMES.length),      // 这条资料是关于谁的
  value: table(CITIES.length),   // 这条资料说了什么
  out: table(CITIES.length),     // 把找到的内容翻译成答案
})

/** 前向计算：从题目算出每个城市的概率。useAttention 为 false 时对每条资料一视同仁 */
function forward(m, { names, cities, ask }, useAttention = true) {
  const weights = softmax(names.map(n => (useAttention ? dot(m.query[ask], m.key[n]) : 0)))   // 每条资料该看几分
  const found = new Float64Array(DIM)
  weights.forEach((w, i) => { for (let d = 0; d < DIM; d++) found[d] += w * m.value[cities[i]][d] })   // 按分数把内容汇总
  return { weights, found, probs: softmax(m.out.map(o => dot(o, found))) }
}
const lossOf = (m, q, att) => -Math.log(forward(m, q, att).probs[q.answer])      // 给正确答案的概率越低，损失越大

/** 反向传播：算出每个参数"往哪边挪一点，损失会变小"。从答案一步步往回推，每一行都是链式法则 */
function gradients(m, q, useAttention = true) {
  const { weights, found, probs } = forward(m, q, useAttention)
  const g = Object.fromEntries(Object.entries(m).map(([k, t]) => [k, t.map(() => new Float64Array(DIM))]))
  const dFound = new Float64Array(DIM)
  probs.forEach((p, c) => {
    const err = p - (c === q.answer ? 1 : 0)                                     // 猜的概率减去标准答案
    for (let d = 0; d < DIM; d++) { g.out[c][d] += err * found[d]; dFound[d] += err * m.out[c][d] }
  })
  const base = dot(dFound, found)
  q.names.forEach((n, i) => {
    const value = m.value[q.cities[i]], dScore = weights[i] * (dot(dFound, value) - base)
    for (let d = 0; d < DIM; d++) {
      g.value[q.cities[i]][d] += weights[i] * dFound[d]
      if (useAttention) { g.query[q.ask][d] += dScore * m.key[n][d]; g.key[n][d] += dScore * m.query[q.ask][d] }
    }
  })
  return g
}

function train(m, steps, useAttention = true, onStep = () => {}) {
  for (let step = 1; step <= steps; step++) {
    const q = makeQuestion(), g = gradients(m, q, useAttention)
    for (const k in m) m[k].forEach((row, r) => { for (let d = 0; d < DIM; d++) row[d] -= RATE * g[k][r][d] })
    onStep(step)
  }
}
function exam(m, useAttention = true, n = 2000) {
  let right = 0, loss = 0
  for (let i = 0; i < n; i++) {
    const q = makeQuestion(), { probs } = forward(m, q, useAttention)
    if (probs.indexOf(Math.max(...probs)) === q.answer) right++
    loss -= Math.log(probs[q.answer]) / n
  }
  return { right: right / n, loss }
}
const percent = x => `${(x * 100).toFixed(0)}%`
const show = (m, q) => {
  const { weights, probs } = forward(m, q), best = probs.indexOf(Math.max(...probs))
  q.names.forEach((n, i) => say(`  ${NAMES[n]}住在${CITIES[q.cities[i]]}  ${'█'.repeat(Math.round(weights[i] * 30)).padEnd(30, '·')} ${percent(weights[i])}`))
  say(`  问：${NAMES[q.ask]}住哪？ 答：${CITIES[best]}（把握 ${percent(probs[best])}）`)
  return { best, sure: probs[best], weights }
}

title('一、先确认"往哪边挪"算对了')
const model = newModel(), sample = makeQuestion(), g = gradients(model, sample)
let worst = 0
for (const k in model) model[k].forEach((row, r) => row.forEach((x, d) => {
  const h = 1e-5
  row[d] = x + h; const up = lossOf(model, sample)
  row[d] = x - h; const down = lossOf(model, sample)
  row[d] = x
  worst = Math.max(worst, Math.abs((up - down) / (2 * h) - g[k][r][d]))      // 真的挪一点点，看损失变了多少
}))
const size = Object.values(model).flat().length * DIM
check(worst < 1e-6, `${size} 个参数逐个挪动验证，和反向传播算出来的一致`)

title('二、训练：出题、猜、挪一点点，重复几千次')
const before = structuredClone(model)
const start = exam(model)
say(`训练 0     次 答对 ${percent(start.right)}   损失 ${start.loss.toFixed(2)}`)
const { ms: cost } = await timed(() => train(model, STEPS, true, step => {
  if ([250, 500, 1000, 2000, STEPS].includes(step)) { const e = exam(model); say(`训练 ${String(step).padEnd(5)} 次 答对 ${percent(e.right)}   损失 ${e.loss.toFixed(2)}`) }
}))
const end = exam(model)
say(`用时 ${ms(cost)}`)
check(start.right < 0.35 && end.right > 0.97, '从乱猜变成几乎全对，而代码里没有一行写着"怎么找"')

title('三、注意力学会了什么：同一道题，训练前后看哪里')
const q = { names: [0, 3, 7, 9], cities: [4, 1, 6, 0], ask: 7, answer: 6 }
say('训练前：'); show(before, q)
say('训练后：'); const after = show(model, q)
check(after.best === q.answer && after.weights[2] > 0.9, '几乎全部注意力都落在该看的那条资料上')
const moved = { ...q, cities: [4, 1, 2, 0], answer: 2 }
say('把资料改成他搬家了：'); check(show(model, moved).best === moved.answer, '资料变了答案就跟着变，不用重新训练')
think('这就是 RAG 能成立的原因：模型不必记住你们公司的制度，只要会从给它的资料里找。')

title('四、去掉注意力会怎样')
const plain = newModel()
train(plain, STEPS, false)
const noAttention = exam(plain, false)
say(`对四条资料一视同仁：答对 ${percent(noAttention.right)}`)
check(noAttention.right < 0.5, '同样的训练次数，只能在四个城市里猜')

title('五、问一个资料里没有的人')
const missing = { ...q, ask: 5 }
const ghost = show(model, missing)
check(ghost.best >= 0 && ghost.sure > 0.3, '它照样给出一个城市，因为训练里从来没有"不知道"这个选项')
let confident = 0
for (let i = 0; i < 1000; i++) {
  const t = makeQuestion(); let other = pick(NAMES.length); while (t.names.includes(other)) other = pick(NAMES.length)
  if (Math.max(...forward(model, { ...t, ask: other }).probs) > 0.8) confident++
}
say(`1000 道没有答案的题，有 ${confident} 道的把握超过 80%`)
think('怎么让它学会说"不知道"？在练习 4 里动手试试。')
