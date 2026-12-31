/** 第 18 章实验三：慢在哪里、内存漏在哪里，都不要猜。运行：node learn/labs/18c-profile.mjs */
import { Session } from 'node:inspector/promises'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { check, ms, say, think, title } from './lib.mjs'

// ═══ 一个"有点慢"的列表页。先别往下看，猜猜慢在哪个函数 ═══
const docs = Array.from({ length: 4000 }, (_, i) => ({ id: i, name: `制度 ${(i * 7919) % 4000} 号　第Ⅲ版.md`, text: '员工每年有带薪年假。'.repeat(30) }))
function countWords(d) { let n = 0; for (const c of d.text) if (c !== '。') n++; return n }
function normalize(name) { return name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').replace(/[^\p{L}\p{N} ]/gu, '') }
function buildRows(list) { return list.map(d => ({ ...d, words: countWords(d) })) }
function sortRows(rows) { return rows.sort((a, b) => normalize(a.name) < normalize(b.name) ? -1 : 1) }
const renderPage = () => sortRows(buildRows([...docs])).slice(0, 20).map(r => `<li>${r.name}</li>`).join('')

title('一、性能分析：让程序自己说慢在哪')
const session = new Session(); session.connect()
await session.post('Profiler.enable'); await session.post('Profiler.setSamplingInterval', { interval: 200 }); await session.post('Profiler.start')
for (let i = 0; i < 5; i++) renderPage()
const { profile } = await session.post('Profiler.stop')
// 分析器每 0.2 毫秒看一眼"现在正在执行哪个函数"。看到次数最多的，就是最费时间的
const nodes = new Map(profile.nodes.map(n => [n.id, n])), parent = new Map(profile.nodes.flatMap(n => (n.children ?? []).map(c => [c, n.id])))
const names = ['countWords', 'normalize', 'buildRows', 'sortRows'], hits = Object.fromEntries(names.map(n => [n, 0])); let all = 0
for (const id of profile.samples) { let at = id; while (at && !names.includes(nodes.get(at).callFrame.functionName)) at = parent.get(at); if (at) { hits[nodes.get(at).callFrame.functionName]++; all++ } }
for (const n of names) say(`${n.padEnd(11)}${'█'.repeat(Math.round(hits[n] / all * 40))} ${(hits[n] / all * 100).toFixed(0)}%`)
check(hits.normalize > hits.countWords && hits.normalize / all > 0.5, 'countWords 看起来干的活最多，真正慢的却是排序时调用的 normalize')

let calls = 0; [...docs].sort((a, b) => { calls += 2; return a.name < b.name ? -1 : 1 })
say(`4000 份文档，排序时 normalize 被调用了 ${calls} 次`)
const time = fn => { const t = performance.now(); const out = fn(); return [performance.now() - t, out] }
const [before, old] = time(() => sortRows(buildRows([...docs])))
const [after, fresh] = time(() => buildRows([...docs]).map(r => ({ r, key: normalize(r.name) })).sort((a, b) => a.key < b.key ? -1 : 1).map(x => x.r))
say(`先算好再排序：${ms(before)} → ${ms(after)}`)
check(after < before / 2 && old.every((r, i) => r.id === fresh[i].id), '只改一行，结果一样。每份文档只算一次，而不是每次比较都算')

title('二、内存泄漏：越跑越大，最后崩掉')
setFlagsFromString('--expose_gc'); const gc = runInNewContext('gc')
const used = () => { gc(); return process.memoryUsage().heapUsed / 1024 / 1024 }  // 先清一次垃圾，剩下的才是真的占着的
/** 登录限速：记下每个 IP 失败了几次。sweep 决定过期的要不要清掉。这个项目以前真的忘了清 */
function traffic(sweep) {
  const attempts = new Map(), start = used(), sizes = []
  for (let minute = 1; minute <= 5; minute++) {
    for (let i = 0; i < 20_000; i++) attempts.set(`10.${minute}.${i >> 8}.${i & 255}:user${i}`, { count: 1, resetAt: minute + 1 })
    if (sweep) for (const [key, v] of attempts) if (v.resetAt <= minute) attempts.delete(key)
    sizes.push(used() - start)
  }
  return attempts.size && sizes
}
const leak = traffic(false), swept = traffic(true), line = list => list.map(v => v.toFixed(1).padStart(5)).join(' ')
say(`不清理：${line(leak)}  MB（每分钟结束时）`); say(`会清理：${line(swept)}  MB`)
check(leak[4] > leak[0] * 3 && swept[4] < swept[0] * 3, '看的不是"占了多少"，而是"会不会停"。一直涨、从不回落，就是泄漏')
think('Map 里的东西明明再也用不到了，垃圾回收为什么不收走它们？')
session.disconnect()
