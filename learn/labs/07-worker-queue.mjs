/** 第 7 章实验：重活交给工作线程，再排好队。运行：node learn/labs/07-worker-queue.mjs */
import { Worker } from 'node:worker_threads'
import { check, ms, say, sleep, title } from './lib.mjs'

const heavy = `
  function heavy(n) { let x = 0; for (let i = 0; i < n; i++) x = (x + Math.sqrt(i)) % 1e6; return x }
`
const N = 150_000_000
// eslint-disable-next-line no-new-func
const heavyHere = new Function(`${heavy}; return heavy`)()

/** 量一量：任务进行期间，主线程最长卡住了多久 */
async function longestFreeze(task) {
  let last = performance.now(), worst = 0
  const t = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last - 5); last = now }, 5)
  await sleep(20)
  const start = performance.now()
  await task()
  const cost = performance.now() - start
  await sleep(20)
  clearInterval(t)
  return { worst, cost }
}

/** 项目 src/runInWorker.ts 的精简版：超时就终止线程，结果只认第一个 */
function runInWorker(code, timeoutMs = 60_000) {
  return new Promise((resolve, reject) => {
    const w = new Worker(`const { parentPort } = require('node:worker_threads'); ${code}`, { eval: true })
    let settled = false
    const finish = fn => { if (settled) return; settled = true; clearTimeout(timer); w.terminate(); fn() }
    const timer = setTimeout(() => finish(() => reject(new Error('超时，线程已终止'))), timeoutMs)
    w.once('message', v => finish(() => resolve(v)))
    w.once('error', e => finish(() => reject(e)))
    w.once('exit', c => finish(() => reject(new Error(`线程意外退出 ${c}`))))
  })
}

title('一、同一件重活，在主线程做 与 在工作线程做')
const main = await longestFreeze(async () => heavyHere(N))
const worker = await longestFreeze(() => runInWorker(`${heavy}; parentPort.postMessage(heavy(${N}))`))
say(`主线程做：耗时 ${ms(main.cost)}，期间网站卡死 ${ms(main.worst)}`)
say(`工作线程：耗时 ${ms(worker.cost)}，期间网站卡住 ${ms(worker.worst)}`)
check(main.worst > worker.worst * 3, '活没有变快，但别人不用陪着等')

title('二、死循环的文件也拖不垮服务')
let why = ''
try { await runInWorker('while (true) {}', 200) } catch (e) { why = e.message }
check(why.includes('超时'), `解析器陷入死循环 → ${why}`)

title('三、队列：一次只做一份，失败不影响后面')
const queue = [], done = []
let running = false, atOnce = 0, peak = 0
async function drain() {
  if (running) return                 // 已经有人在处理了，不要再开第二个循环
  running = true
  try {
    while (queue.length) {
      const job = queue.shift()
      peak = Math.max(peak, ++atOnce)
      try { await job.run(); done.push(`${job.name}=完成`) } catch { done.push(`${job.name}=失败`) }
      atOnce--
    }
  } finally { running = false }
}
for (const name of ['手册.pdf', '损坏.pdf', '制度.docx']) {
  queue.push({ name, run: async () => { await sleep(10); if (name === '损坏.pdf') throw new Error('打不开') } })
  void drain()                        // 不等它：上传接口可以马上返回
}
say(`上传接口已经返回，此时完成了 ${done.length} 份`)
await sleep(100)
say(done.join('   '))
check(peak === 1 && done.length === 3 && done[1].endsWith('失败'), '同一时刻只处理一份，坏文件被单独标记')
