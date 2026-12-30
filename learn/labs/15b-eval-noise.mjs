/** 第 15 章实验二：分数涨了 3%，是进步还是运气？运行：node learn/labs/15b-eval-noise.mjs */
import { check, say, think, title } from './lib.mjs'

let seed = 42                                                                   // 固定的随机数，保证每个人看到同样的结果
const random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
const pct = x => `${Math.round(x * 100)}%`
const exam = (ability, n) => { let right = 0; for (let i = 0; i < n; i++) if (random() < ability) right++; return right / n }
const range95 = xs => { const s = [...xs].sort((a, b) => a - b); return [s[Math.floor(s.length * 0.025)], s[Math.ceil(s.length * 0.975) - 1]] }

title('一、同一个系统，什么都没改，考十次')
say(`真实水平 82%，每次 50 道题：${Array.from({ length: 10 }, () => pct(exam(0.82, 50))).join('  ')}`)
const luck = Array.from({ length: 5000 }, () => exam(0.82, 50) - exam(0.82, 50))
const fooled = luck.filter(d => d >= 0.0299).length / luck.length
say(`让它和自己比 5000 回，"涨了 3% 以上"出现了 ${pct(fooled)}`)
check(fooled > 0.25, '一个字没改，也有三成机会看起来"进步了"')

title('二、要多少道题，才分得清 82% 和 85%')
let enough = 0
for (const n of [50, 200, 1000, 3000]) {
  const seen = Array.from({ length: 1000 }, () => exam(0.85, n) > exam(0.82, n) + 1.645 * Math.sqrt(2 * 0.835 * 0.165 / n)).filter(Boolean).length / 1000
  const [low, high] = range95(Array.from({ length: 1000 }, () => exam(0.82, n)))
  say(`${String(n).padStart(4)} 道题：82% 的系统会考出 ${pct(low)}–${pct(high)}；真进步了 3%，有 ${pct(seen)} 的机会被确认`)
  if (seen >= 0.8 && !enough) enough = n
}
check(enough >= 1000, '3% 的进步需要成千道题才能看清。题少的时候，只能相信大的变化')

title('三、更聪明的办法：逐题比，只看变了的题')
/** 如果两个版本其实一样好，每道变了的题"变好"和"变坏"各一半机会。算出碰巧这么偏的概率 */
const choose = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r }
const byLuck = (better, worse) => { const n = better + worse; let p = 0; for (let k = 0; k <= Math.min(better, worse); k++) p += choose(n, k) / 2 ** n; return Math.min(1, 2 * p) }
for (const [better, worse] of [[5, 3], [9, 1], [2, 0]]) say(`变好 ${better} 题、变坏 ${worse} 题：碰巧这么偏的概率 ${pct(byLuck(better, worse))}`)
check(byLuck(5, 3) > 0.5 && byLuck(9, 1) < 0.05, '前两种情况题数差不多，结论完全不同：5 比 3 什么也说明不了，9 比 1 才值得相信')

title('四、用大模型当评委？先考考评委')
// 100 份回答，人工逐份看过：90 份合格，10 份不合格。两位"评委"各打一遍分
const human = Array.from({ length: 100 }, (_, i) => i < 90)
const judges = { '老好人（全给过）': human.map(() => true), '认真的评委': human.map((ok, i) => ok ? i % 9 !== 0 : i % 5 !== 0 ? false : true) }
const report = Object.entries(judges).map(([name, votes]) => {
  const agree = votes.filter((v, i) => v === human[i]).length / 100
  const caught = votes.filter((v, i) => !v && !human[i]).length / 10, kept = votes.filter((v, i) => v && human[i]).length / 90
  say(`${name}：和人一致 ${pct(agree)}   合格的放行 ${pct(kept)}   不合格的抓到 ${pct(caught)}`)
  return { agree, caught }
})
check(report[0].agree > report[1].agree && report[0].caught === 0, '一致率更高的那位，一份坏答案都没抓到。要分开看"放行率"和"抓到率"')
think('坏答案本来就少的时候，"准确率 90%"可能毫无意义。这个道理对任何检测都成立。')
