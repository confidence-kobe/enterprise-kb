/** 第 22 章实验一：怎样让模型的输出一定是合法的 JSON。运行：node learn/labs/22-structured-output.mjs */
import { check, say, think, title } from './lib.mjs'

let seed = 11; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
const pick = list => list[Math.floor(random() * list.length)]

// ═══ 一个只会"看前三个字，猜下一个字"的小模型，读过 300 份 JSON（第 8 章的做法） ═══
const files = ['请假.md', '报销.md', '出差.md'], END = '\n'
/** 资料里的规矩：没找到（found 是 false）时，天数一定写 0 */
const sample = () => { const found = random() < 0.5; return `{"found":${found},"days":${found ? pick([3, 5, 10, 15]) : 0},"source":"${pick(files)}"}` }
const table = new Map()
for (let i = 0; i < 300; i++) {
  const text = '   ' + sample() + END
  for (let j = 3; j < text.length; j++) { const key = text.slice(j - 3, j); if (!table.has(key)) table.set(key, new Map()); const next = table.get(key); next.set(text[j], (next.get(text[j]) ?? 0) + 1) }
}
const alphabet = [...new Set([...table.values()].flatMap(m => [...m.keys()]))]

/** 每个候选字的分数。noise 模拟真实模型的情况：任何字都有一点点可能冒出来 */
const scores = (text, noise) => { const seen = table.get(('   ' + text).slice(-3)); const total = seen ? [...seen.values()].reduce((a, b) => a + b) : 1; return alphabet.map(c => [c, (seen?.get(c) ?? 0) / total + noise]) }
function generate(allowed = null, noise = 0.0004) {
  let text = ''
  while (text.length < 80) {
    const legal = allowed?.(text)
    const options = scores(text, noise).filter(([c]) => !legal || legal.has(c))   // ← 约束解码的全部秘密，就是这个 filter
    let r = random() * options.reduce((sum, [, p]) => sum + p, 0)
    const [next] = options.find(([, p]) => (r -= p) <= 0) ?? options.at(-1)
    if (next === END) break
    text += next
  }
  return text
}
const valid = text => { try { const o = JSON.parse(text); return typeof o.found === 'boolean' && Number.isInteger(o.days) && files.includes(o.source) } catch { return false } }
const rate = list => list.filter(valid).length / list.length * 100

title('一、只靠"请输出 JSON"')
const free = Array.from({ length: 500 }, () => generate())
free.filter(t => !valid(t)).slice(0, 3).forEach(t => say(`坏的：${t}`))
say(`500 次里，合格的有 ${rate(free).toFixed(0)}%`)
check(rate(free) < 95, '每个字出错的机会都很小，但一份 JSON 有四十多个字，只要错一个就全废')

title('二、出错了就重来')
const retried = Array.from({ length: 500 }, () => { for (let i = 1; ; i++) { const t = generate(); if (valid(t) || i === 3) return { t, i } } })
say(`最多试 3 次：合格 ${rate(retried.map(r => r.t)).toFixed(0)}%，平均每份要调用 ${(retried.reduce((s, r) => s + r.i, 0) / 500).toFixed(2)} 次模型`)
check(rate(retried.map(r => r.t)) > rate(free), '有用，但多花时间和钱，而且仍然没有保证')

title('三、约束解码：不合规的字，根本不让它选')
// 规则允许的全部写法。真正的实现会把 JSON Schema 编译成状态机，道理一样：现在这个位置，下一个字能是什么？
const every = ['true', 'false'].flatMap(f => Array.from({ length: 100 }, (_, d) => d).flatMap(d => files.map(s => `{"found":${f},"days":${d},"source":"${s}"}${END}`)))
const memo = new Map()
const legalNext = text => { if (!memo.has(text)) memo.set(text, new Set(every.filter(e => e.startsWith(text)).map(e => e[text.length]))); return memo.get(text) }
const strict = Array.from({ length: 500 }, () => generate(legalNext))
strict.slice(0, 3).forEach(t => say(t))
check(rate(strict) === 100, '500 次全部合格。不是模型变聪明了，是错的路被堵死了')

title('四、格式对，不等于内容对')
const absurd = strict.filter(t => { const o = JSON.parse(t); return !o.found && o.days > 0 })
say(`${absurd[0]}　← 说没找到，却写出了天数`)
say(`这样自相矛盾的有 ${absurd.length} 份。小模型只记得最近三个字，写到天数时早忘了前面写过什么`)
check(absurd.length > 50, '约束只管格式。内容对不对，还得靠第 15 章的核对和评测')
think('如果把字段顺序改成先写 reason 再写 found，为什么回答往往会更准？')
