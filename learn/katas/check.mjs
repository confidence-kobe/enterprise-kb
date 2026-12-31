/**
 * 编程练习的自动判分。
 *
 *   node learn/katas/check.mjs             看全部进度，和第一个没过的错在哪
 *   node learn/katas/check.mjs 7           只看第 7 题
 *   node learn/katas/check.mjs --answers   检查参考答案
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual, inspect } from 'node:util'
import Database from 'better-sqlite3'
import { bad, good, say, sleep, title } from '../labs/lib.mjs'

const args = process.argv.slice(2), only = Number(args.find(a => /^\d+$/.test(a)))
const file = args.includes('--answers') ? 'answers.mjs' : args.find(a => a.endsWith('.mjs')) ?? 'mine.mjs'
if (!existsSync(new URL(file, import.meta.url))) {
  console.log(`还没有 learn/katas/${file}。先复制一份，再打开它开始写：\n\n  cp learn/katas/katas.mjs learn/katas/mine.mjs\n`)
  process.exit(1)
}
if (only && (only < 1 || only > 14)) { console.log('只有第 1 到第 14 题。'); process.exit(1) }
const my = await import(new URL(file, import.meta.url))

class Wrong extends Error {}
const show = v => { const s = inspect(v, { depth: 6, breakLength: 100 }); return s.length > 300 ? s.slice(0, 300) + '…' : s }
/** 得到的和想要的不一样，就把两个都打印出来 */
const same = (got, want, what) => { if (!isDeepStrictEqual(got, want)) throw new Wrong(`${what}\n想要：${show(want)}\n得到：${show(got)}`) }
const ok = (cond, what) => { if (!cond) throw new Wrong(what) }
const throws = (fn, what) => { let out; try { out = fn() } catch (err) { if (err.message === '还没写') throw err; if (!(err instanceof TypeError || err instanceof ReferenceError)) return; throw new Wrong(`${what}\n这个错误是程序自己崩了，不是你检查出来的：${err.message}`) } throw new Wrong(`${what}\n没有抛出错误，返回了：${show(out)}`) }

const katas = [
  ['限量并发', '第 1、7 章', async () => {
    let now = 0, most = 0
    const slow = async n => { most = Math.max(most, ++now); await sleep(n === 1 ? 40 : 5); now--; return n * 10 }
    same(await my.mapLimit([1, 2, 3, 4, 5, 6], 2, slow), [10, 20, 30, 40, 50, 60], '结果的顺序要和输入一致，哪怕第一个最慢')
    ok(most === 2, `限制是 2，同时进行的最多却有 ${most} 个`)
    same(await my.mapLimit([], 3, slow), [], '空数组')
    let started = 0
    const first = my.mapLimit([1, 2, 3, 4, 5], 2, async n => { started++; await sleep(n === 1 ? 300 : 5) }); await sleep(150)
    ok(started === 5, `第一个还没做完时，另一个空位应该接着做后面的，现在只开始了 ${started} 个。是不是分批等的？`); await first
    let error; await my.mapLimit([1], 1, async () => { throw new Error('坏了') }).catch(e => { error = e.message }); same(error, '坏了', 'fn 出错时，错误要传出来')
  }],
  ['检查外来数据', '第 2 章', () => {
    same(my.parseAsk({ question: '  年假几天？ ', role: 'admin' }), { question: '年假几天？', conversationId: null }, '去掉空白，不带出多余的字段')
    same(my.parseAsk({ question: '嗯', conversationId: 7 }), { question: '嗯', conversationId: 7 }, '带上对话编号')
    for (const b of [null, undefined, '文字', 42, {}, { question: 42 }, { question: ['数组'] }, { question: '   ' }, { question: '长'.repeat(2001) }]) throws(() => my.parseAsk(b), `应该拒绝 ${show(b).slice(0, 40)}`)
    for (const id of ['7', 0, -1, 1.5, NaN, {}]) throws(() => my.parseAsk({ question: '好', conversationId: id }), `对话编号应该拒绝 ${show(id)}`)
  }],
  ['看得见的知识库', '第 4、5 章', () => {
    const db = new Database(':memory:')
    db.exec(`CREATE TABLE kbs(id INTEGER PRIMARY KEY, name TEXT, owner_id INTEGER, is_public INTEGER); CREATE TABLE members(kb_id INTEGER, user_id INTEGER); CREATE TABLE docs(id INTEGER PRIMARY KEY, kb_id INTEGER);
      INSERT INTO kbs VALUES (1,'我的',1,0),(2,'加入的',2,0),(3,'公开的',2,1),(4,'别人的',2,0),(5,'空的',1,0); INSERT INTO members VALUES (2,1),(2,3),(2,4),(3,3),(3,4); INSERT INTO docs(kb_id) VALUES (1),(1),(2),(2),(2),(3),(4)`)
    const run = me => db.prepare(my.visibleKbsSql()).all({ me })
    same(run(1), [{ id: 1, name: '我的', docs: 2 }, { id: 2, name: '加入的', docs: 3 }, { id: 3, name: '公开的', docs: 1 }, { id: 5, name: '空的', docs: 0 }], '1 号用户看到的（注意文档数不能翻倍）')
    same(run(9), [{ id: 3, name: '公开的', docs: 1 }], '陌生人只看得到公开的'); db.close()
  }],
  ['限速', '第 5 章', () => {
    const allow = my.rateLimiter(2, 1000)
    same([allow('a', 0), allow('a', 10), allow('a', 20), allow('b', 20)], [true, true, false, true], '同一个人第三次被拦，别人不受影响')
    same(allow('a', 999), false, '还差 1 毫秒，仍然拦着'); same(allow('a', 1001), true, '过了时间，重新开始')
    const many = my.rateLimiter(5, 1000); for (let i = 0; i < 500; i++) many(`ip${i}`, 0); many('最后', 5000)
    ok(many.size() === 1, `500 个早就过期了，应该只剩 1 个，现在记着 ${many.size()} 个`)
  }],
  ['安全拼路径', '第 6 章', () => {
    const root = path.resolve('/data/kb_1'), allow = (p, want, what) => { let got; try { got = my.safeJoin(root, p) } catch (err) { if (err.message === '还没写') throw err; throw new Wrong(`${what}：${p}\n却抛出了错误：${err.message}`) } same(got, want, what) }
    allow('制度/请假.md', path.join(root, '制度', '请假.md'), '正常的路径')
    allow('制度/../请假.md', path.join(root, '请假.md'), '绕了一圈还在里面，应该放行')
    allow('..说明.md', path.join(root, '..说明.md'), '文件名恰好以两个点开头，应该放行')
    for (const p of ['../kb_2/工资.md', '..', 'a/../../x', path.resolve('/etc/passwd'), '../kb_10/工资.md']) throws(() => my.safeJoin(root, p), `应该拦住 ${p}`)
  }],
  ['聪明地重试', '第 9 章', async () => {
    const run = async (codes, opts) => { let calls = 0; const waits = []; const out = await my.retry(async () => { const c = codes[calls++]; if (c === 'ok') return '成功'; throw Object.assign(new Error(`第 ${calls} 次`), c && { status: c }) }, { sleep: async n => { waits.push(n) }, base: 100, ...opts }).catch(e => { if (e.message === '还没写') throw e; return e.message }); return { out, calls, waits } }
    const a = await run([503, undefined, 'ok']); same([a.out, a.calls], ['成功', 3], '两次临时故障后成功')
    const b = await run([401, 'ok']); same([b.out, b.calls, b.waits.length], ['第 1 次', 1, 0], '401 立刻抛出，不等也不重试')
    const c = await run([429, 429, 429, 'ok']); same([c.out, c.calls, c.waits.length], ['第 3 次', 3, 2], '用完 3 次，抛出最后一次的错误，而且最后不用白等一次')
    const d = await Promise.all(Array.from({ length: 200 }, () => run([500, 500, 500], {}))), first = d.map(x => x.waits[0]), second = d.map(x => x.waits[1])
    ok(Math.max(...first) <= 100 && Math.max(...second) <= 200 && Math.max(...second) > 100, `第一次最多等 100，第二次最多等 200，你的最大值是 ${Math.max(...first).toFixed(0)} 和 ${Math.max(...second).toFixed(0)}`)
    ok(new Set(first).size > 100 && Math.min(...first) < 30, '等待时间要在 0 到上限之间随机，不然大家会同时涌来')
  }],
  ['解析流式回答', '第 9 章', () => {
    const text = 'data: {"t":"年假"}\n\n: 保活\n\ndata: {"t":"10 天\\n\\n"}\n\ndata: [DONE]\n\n', bytes = new TextEncoder().encode(text), want = [{ t: '年假' }, { t: '10 天\n\n' }]
    for (const size of [bytes.length, 7, 2, 1]) { const got = [], feed = my.sseParser(d => got.push(d)); for (let i = 0; i < bytes.length; i += size) feed(bytes.slice(i, i + size)); same(got, want, `每块 ${size} 个字节`) }
    const got = [], feed = my.sseParser(d => got.push(d)); feed(new TextEncoder().encode('data: {"t":1}\n\ndata: {"t"')); same(got, [{ t: 1 }], '凑齐一条就马上交出来，剩下的先留着')
  }],
  ['三字索引', '第 11 章', () => {
    const docs = Array.from({ length: 300 }, (_, i) => ({ id: i + 1, text: `第${i + 1}号通知，内容是日常安排。` })); docs[41].text = '一线城市住宿标准是每晚600元。'; docs[7].text = '住宿标牌，宿标准备，但不是那个词。'
    const search = my.trigramIndex(docs)
    same(search('住宿标准'), [42], '8 号里两组三个字都有，却没有连在一起，不能算'); ok(search.scanned > 0 && search.scanned <= 2, `只该翻看候选的 1 到 2 篇，你翻看了 ${search.scanned} 篇`)
    same(search('住宿'), [8, 42], '两个字也要找得到'); same(search('班车时刻'), [], '没有就是空的'); same(search('日常安排').length, 298, '很多结果')
  }],
  ['找意思最近的', '第 12 章', () => {
    const items = [{ id: '远', vector: [0, 1] }, { id: '近', vector: [10, 1] }, { id: '反', vector: [-1, 0] }, { id: '空', vector: [0, 0] }], got = my.nearest([1, 0], items, 4)
    same(got.map(g => g.id).slice(0, 1), ['近'], '看方向，不看长短'); same(got.at(-1).id, '反', '方向相反的排最后')
    ok(got.every(g => Number.isFinite(g.score)), `分数里有 NaN：${show(got)}`); ok(Math.abs(got[0].score - 0.995) < 0.001, `相似度应该约为 0.995，得到 ${got[0].score}`)
    same(my.nearest([1, 0], items, 2).length, 2, '只要 2 个'); same(items.map(i => i.id), ['远', '近', '反', '空'], '不要打乱传进来的数组')
  }],
  ['执行工具', '第 13、22 章', async () => {
    let now = 0, most = 0
    const wait = async (n, v) => { most = Math.max(most, ++now); await sleep(n); now--; return v }
    const got = await my.runTools([{ id: 'a', name: 'slow', args: '{"q":"年假"}' }, { id: 'b', name: 'boom', args: '{}' }, { id: 'c', name: 'nothing', args: '{}' }, { id: 'd', name: 'slow', args: '{"q":' }, { id: 'e', name: 'list', args: '{}' }, { id: 'f', name: 'toString', args: '{}' }], { slow: a => wait(30, `查到${a.q}`), boom: () => { throw new Error('断网了') }, list: () => wait(1, ['甲', '乙']) })
    same(got.map(g => [g.role, g.tool_call_id]), ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ['tool', id]), '一个不少，顺序不变')
    same([got[0].content, got[4].content], ['查到年假', '["甲","乙"]'], '结果变成文字')
    for (const i of [1, 2, 3, 5]) ok(typeof got[i].content === 'string' && got[i].content.startsWith('错误：'), `第 ${i + 1} 个应该是"错误："开头，得到 ${show(got[i].content)}`)
    ok(got[1].content.includes('断网了'), '要说清是什么错误'); ok(most === 2, '要同时执行，不要排队')
  }],
  ['裁剪对话', '第 14 章', () => {
    const m = (role, n, extra) => ({ role, content: '字'.repeat(n), ...extra }), sys = m('system', 10), call = { role: 'assistant', content: null, tool_calls: [{ id: 'x' }] }
    const all = [sys, m('user', 5), call, m('tool', 50, { tool_call_id: 'x' }), m('assistant', 5), m('user', 5), m('assistant', 5), m('user', 5)], copy = structuredClone(all)
    same(my.trimHistory(all, 1000), all, '没超就原样返回')
    same(my.trimHistory(all, 60), [sys, ...all.slice(5)], '丢掉第一轮，要连同它的工具调用和结果一起丢')
    same(my.trimHistory(all, 1), [sys, all[7]], '再紧也要保留 system 和最后一轮'); same(all, copy, '不要改动传进来的数组')
  }],
  ['核对引文', '第 15 章', () => {
    const source = '第三条 员工每年享有\n10 天带薪年假，\n  不得累积到下一年。'
    same(my.fakeQuotes('制度写着「员工每年享有10天带薪年假」，还有「可以折算成工资」。', source), ['可以折算成工资'], '找出编造的那一句')
    same(my.fakeQuotes('「带薪年假，不得累积」', source), [], '跨行的引用也是真的'); same(my.fakeQuotes('没有引用。', source), [], '没有引用')
  }],
  ['最小的 MCP 服务', '第 16 章', async () => {
    const tools = { search: { description: '搜索', run: async a => `找到 ${a.q}` }, broken: { description: '坏的', run: () => { throw new Error('索引损坏') } } }, rpc = (method, params, id = 1) => my.handleRpc({ jsonrpc: '2.0', ...(id !== null && { id }), method, params }, tools)
    same(await rpc('tools/list'), { jsonrpc: '2.0', id: 1, result: { tools: [{ name: 'search', description: '搜索' }, { name: 'broken', description: '坏的' }] } }, '列出工具')
    same(await rpc('tools/call', { name: 'search', arguments: { q: '年假' } }, 0), { jsonrpc: '2.0', id: 0, result: { content: [{ type: 'text', text: '找到 年假' }] } }, '调用工具。编号是 0 也要回复')
    same((await rpc('tools/call', { name: 'broken' })).result, { content: [{ type: 'text', text: '索引损坏' }], isError: true }, '工具出错，要让模型看到')
    same([(await rpc('tools/call', { name: 'nope' })).error?.code, (await rpc('删库')).error?.code], [-32602, -32601], '没有这个工具、没有这个方法'); same(await rpc('notifications/initialized', undefined, null), null, '通知不回复')
  }],
  ['自动转义的模板', '第 17 章', () => {
    const { html } = my, evil = `<img src=x onerror="alert('1')">&`
    same(String(html`<li title="${evil}">${evil}</li>`), '<li title="&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;">&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;</li>', '五种符号都要转义')
    same(String(html`<ul>${['<甲>', '乙'].map(n => html`<li>${n}</li>`)}</ul>`), '<ul><li>&lt;甲&gt;</li><li>乙</li></ul>', '一层套一层，里面的不再转义')
    same(String(html`${['<b>', 1]}`), '&lt;b&gt;1', '数组里的普通文字仍然要转义'); same(String(html`没有变量`), '没有变量', '没有变量')
    ok(!String(html`${{ toString: () => '<b>' }}`).includes('<b>'), '别人随便做一个对象，不能冒充安全的')
  }],
]

let done = 0, shown = false
title('编程练习')
for (const [i, [name, chapter, run]] of katas.entries()) {
  if (only && only !== i + 1) continue
  const label = `${String(i + 1).padStart(2)}. ${name}`
  let timer
  try {
    await Promise.race([run(), new Promise((_, no) => { timer = setTimeout(() => no(new Wrong('5 秒还没做完，是不是有个 Promise 一直没有结果？')), 5000) })])
    good(label); done++
  } catch (err) {
    if (err.message === '还没写') { say(`□ ${label}　（${chapter}）`); continue }
    bad(label)
    if (!shown || only) { shown = true; const text = err instanceof Wrong ? err.message : `程序出错：${err.stack.split('\n').slice(0, 3).join('\n')}`; text.split('\n').forEach(l => say(`     ${l}`)); say(`     回看${chapter}`) }
  } finally { clearTimeout(timer) }
}
const total = only ? 1 : katas.length
console.log(done === total ? '\n全部通过。' : `\n做完 ${done}/${total}。`)
process.exitCode = done === total ? 0 : 1
