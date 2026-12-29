/** 第 8 章实验：一个 40 行的"语言模型"，和一个 20 行的分词器。运行：node learn/labs/08-next-token.mjs */
import fs from 'node:fs'
import { check, say, think, title } from './lib.mjs'

const dir = new URL('../../eval/docs/', import.meta.url)
const text = fs.readdirSync(dir).map(f => fs.readFileSync(new URL(f, dir), 'utf-8')).join('\n')

// ── 训练：数一数每两个字后面都跟过什么字 ──
const ORDER = 2
const table = new Map()
for (let i = ORDER; i < text.length; i++) {
  const ctx = text.slice(i - ORDER, i)
  const next = table.get(ctx) ?? new Map()
  next.set(text[i], (next.get(text[i]) ?? 0) + 1)
  table.set(ctx, next)
}

/** 给出下一个字的概率分布。温度越低越倾向最可能的那个，越高越随机 */
function predict(ctx, temperature = 1) {
  const next = table.get(ctx.slice(-ORDER))
  if (!next) return []
  if (temperature === 0) return [[[...next].reduce((a, b) => (b[1] > a[1] ? b : a))[0], 1]]      // 温度 0：只留最可能的那个
  const w = [...next].map(([ch, n]) => [ch, Math.exp(Math.log(n) / temperature)])
  const sum = w.reduce((s, [, v]) => s + v, 0)
  return w.map(([ch, v]) => [ch, v / sum]).sort((a, b) => b[1] - a[1])
}

let seed = 7
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647      // 固定种子，每次跑结果一样
function generate(start, length, temperature) {
  let out = start
  while (out.length < start.length + length) {
    const dist = predict(out, temperature)
    if (!dist.length) break
    let r = random()
    out += (dist.find(([, p]) => (r -= p) <= 0) ?? dist[0])[0]
  }
  return out.replace(/\n+/g, ' ')
}

title('一、模型只做一件事：猜下一个字')
for (const ctx of ['住宿', '每年', '知识']) {
  const top = predict(ctx).slice(0, 4).map(([c, p]) => `${JSON.stringify(c)} ${(p * 100).toFixed(0)}%`)
  say(`看到「${ctx}」→ ${top.join('   ') || '从没见过，答不出来'}`)
}
check(Math.abs(predict('住宿').reduce((s, [, p]) => s + p, 0) - 1) < 1e-9, '输出是一个概率分布，加起来等于 1')

title('二、把猜出来的字接上去，再猜下一个：这就是"生成"')
say('温度 0  ：', generate('员工', 40, 0))
say('温度 1  ：', generate('员工', 40, 1))
say('温度 1  ：', generate('员工', 40, 1))
say('温度 3  ：', generate('员工', 40, 3))
check(generate('员工', 40, 0) === generate('员工', 40, 0), '温度为 0 时总选最可能的字，结果固定')

title('三、幻觉从哪来')
seed = 7
const made = [...new Set(Array.from({ length: 400 }, () => generate('每晚', 14, 1.3)))].filter(s => /\d{2,} ?元/.test(s))
const fake = made.find(s => !text.replace(/\n+/g, ' ').includes(s))
say(`模型写出来的：${fake}`)
check(Boolean(fake), '字与字之间都很顺，但原文里没有这句话')
think('真正的大模型参数多得多，但目标函数同样是"接得顺"，不是"说得对"。所以第 10 章要给它资料，第 15 章要核对。')

title('四、分词器：把常一起出现的字合成一个 token')
let tokens = [...text.replace(/\s/g, '')]
const start = tokens.length
const merges = []
for (let step = 0; step < 60; step++) {
  const pairs = new Map()
  for (let i = 1; i < tokens.length; i++) { const k = tokens[i - 1] + tokens[i]; pairs.set(k, (pairs.get(k) ?? 0) + 1) }
  const [best, n] = [...pairs].reduce((a, b) => (b[1] > a[1] ? b : a))
  if (n < 3) break
  merges.push(best)
  const out = []
  for (let i = 0; i < tokens.length; i++) {
    if (i + 1 < tokens.length && tokens[i] + tokens[i + 1] === best) { out.push(best); i++ } else out.push(tokens[i])
  }
  tokens = out
}
say('最先合并出来的：', merges.slice(0, 24).join(' '))
say(`${start} 个字 → ${tokens.length} 个 token`)
check(tokens.length < start, '计费和上下文长度都按 token 算，不按字算')
