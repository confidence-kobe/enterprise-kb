/** 第 22 章实验三：给智能体装上"行车记录仪"，看清时间和钱花在哪。运行：node learn/labs/22c-trace.mjs */
import { check, say, sleep, think, title } from './lib.mjs'

// ═══ 追踪：记下每一步的名字、开始、结束。专业工具（OpenTelemetry）存的也是这些 ═══
function tracer() {
  const spans = [], t0 = performance.now()
  return { spans, async span(name, fn) { const s = { name, start: performance.now() - t0 }; spans.push(s); try { return await fn(s) } catch (err) { s.error = err.message; throw err } finally { s.end = performance.now() - t0 } } }
}
const waterfall = spans => { const total = Math.max(...spans.map(s => s.end)); for (const s of spans) { const a = Math.round(s.start / total * 44), b = Math.max(1, Math.round((s.end - s.start) / total * 44)); say(`${pad(s.name, 16)}|${' '.repeat(a)}${(s.error ? '×' : '█').repeat(b)}${' '.repeat(Math.max(0, 44 - a - b))}| ${(s.end - s.start).toFixed(0).padStart(4)} 毫秒${s.error ? `　${s.error}` : ''}`) } return total }

/** 中文占两格，按显示宽度补齐 */
const pad = (s, width) => s + ' '.repeat(Math.max(0, width - [...s].reduce((n, c) => n + (c > '\u2e80' ? 2 : 1), 0)))

// ═══ 假模型和假工具：耗时是编的，结构和真的一样 ═══
const tools = { search_leave: 90, search_travel: 70, search_remote: 260 }
const script = [Object.keys(tools), null]                              // 第一轮一口气要查三样，第二轮直接回答
async function agent({ parallel, broken = false }) {
  const t = tracer(), messages = [{ role: 'user', content: '年假、差旅和远程办公分别怎么规定？' }]
  for (let turn = 0; turn < script.length; turn++) {
    const calls = await t.span(`模型第 ${turn + 1} 轮`, async () => { await sleep(turn ? 150 : 100); return script[turn] })
    if (!calls) break
    const run = name => t.span(`  ${name}`, async () => { await sleep(tools[name]); if (broken && name === 'search_travel') throw new Error('连接失败'); return `${name} 的结果` }).catch(err => `工具执行错误：${err.message}`)
    const results = []
    if (parallel) results.push(...await Promise.all(calls.map(run)))    // 一起出发，全部回来再继续
    else for (const name of calls) results.push(await run(name))        // 一个做完再做下一个
    messages.push(...results.map(content => ({ role: 'tool', content })))
  }
  return { spans: t.spans, messages }
}

title('一、先看见，再优化')
const slow = await agent({ parallel: false }), slowTotal = waterfall(slow.spans)
const worst = slow.spans.reduce((a, b) => b.end - b.start > a.end - a.start ? b : a)
check(worst.name.trim() === 'search_remote', '一眼看出最慢的是 search_remote。没有这张图，多数人会先去怪模型')

title('二、三个查询互不相关，为什么要排队')
const fast = await agent({ parallel: true }), fastTotal = waterfall(fast.spans)
say(`${slowTotal.toFixed(0)} 毫秒 → ${fastTotal.toFixed(0)} 毫秒`)
check(fastTotal < slowTotal * 0.85, '并行之后，三个工具的总耗时等于最慢的那一个')
check(JSON.stringify(slow.messages) === JSON.stringify(fast.messages), 'Promise.all 按原来的顺序交回结果，模型看到的内容一字不差')

title('三、一个失败，别连累其他')
const partial = await agent({ parallel: true, broken: true }); waterfall(partial.spans)
check(partial.messages.filter(m => m.role === 'tool').length === 3, '每个工具自己接住错误，变成一句话告诉模型。少了这一步，Promise.all 会整个失败')

title('四、钱花在哪：同一段开头，每一轮都要再付一次')
/** 价格是假设的，单位是"元/百万 token"。真实价格去服务商官网查，变得很快 */
const price = { input: 4, cached: 0.4, output: 16 }
const bill = ({ turns, system, result, answer, cache }) => {
  let context = system, cost = 0, sent = 0
  for (let i = 0; i < turns; i++) { const old = i && cache ? context - result : 0; cost += (old * price.cached + (context - old) * price.input + answer * price.output) / 1e6; sent += context; context += result }
  return { cost, sent }
}
const base = { turns: 5, system: 3000, result: 2000, answer: 200 }
const rows = { '现状：5 轮': base, '工具结果减半': { ...base, result: 1000 }, '并行，5 轮变 3 轮': { ...base, turns: 3, result: 4000 }, '开启提示词缓存': { ...base, cache: true }, '输出减半': { ...base, answer: 100 } }
const costs = Object.entries(rows).map(([name, o]) => { const b = bill(o); say(`${pad(name, 22)}发送 ${String(b.sent).padStart(5)} token　每千次提问 ${(b.cost * 1000).toFixed(0).padStart(3)} 元`); return b.cost })
check(Math.min(...costs) === costs[3] && costs[4] > costs[1], '对智能体来说，大头是反复发送的上下文，不是最后那几句回答')
think('缓存只对"一模一样的开头"有效。如果在系统提示词最前面写上当前时间，会怎样？')
