/** 第 9 章实验二：模型接口出错时，怎么重试才不会帮倒忙。运行：node learn/labs/09b-retry.mjs */
import http from 'node:http'
import { check, say, sleep, think, title } from './lib.mjs'

// 一个会出各种错的假模型接口：按剧本一个一个地回应
let script = [], calls = 0
const server = http.createServer(async (req, res) => {
  calls++
  const step = script.shift() ?? 200
  if (step === 'hang') return                                                   // 收下请求，再也没有回音
  if (step === 'cut') { res.writeHead(200); res.write('年假有 5'); await sleep(20); res.destroy(); return }   // 说到一半断了
  res.writeHead(step, step === 429 ? { 'retry-after': '0.2' } : {}); res.end(step === 200 ? '年假有 5 天。' : '出错了')
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const url = `http://127.0.0.1:${server.address().port}`

/** 只有"等一下可能就好了"的错才重试。400、401 是我们自己的问题，再试一万次也一样 */
const worthRetry = status => status === 408 || status === 429 || status >= 500
async function ask({ tries = 3, timeoutMs = 300, onText } = {}) {
  for (let i = 1; ; i++) {
    let started = false, wait = 50 * 2 ** (i - 1) * (0.5 + Math.random() / 2)     // 每次加倍，再加一点随机
    try {
      const res = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(timeoutMs) })
      if (!res.ok) {
        if (!worthRetry(res.status)) throw Object.assign(new Error(`${res.status}，不重试`), { final: true })
        const after = Number(res.headers.get('retry-after')); if (after) wait = after * 1000   // 对方说了等多久，就听对方的
        throw new Error(`${res.status}`)
      }
      let text = ''; const dec = new TextDecoder()
      for await (const chunk of res.body) { started = true; const t = dec.decode(chunk, { stream: true }); text += t; onText?.(t) }
      return text
    } catch (err) {
      if (err.final || started || i >= tries) throw err                          // 已经显示了一半，就不能从头再来
      say(`　第 ${i} 次失败（${err.name === 'TimeoutError' ? `${timeoutMs} 毫秒没回音` : err.message}），等 ${wait.toFixed(0)} 毫秒再试`)
      await sleep(wait)
    }
  }
}
const run = async (steps, opts) => { script = [...steps]; calls = 0; try { return { text: await ask(opts), calls } } catch (err) { return { error: err.message, calls } } }

title('一、暂时的故障：重试就好')
const temporary = await run([500, 429]); say(`→ ${temporary.text}（一共请求 ${temporary.calls} 次，用户没有察觉）`)
check(temporary.text && temporary.calls === 3, '429 自带"过多久再来"，要听它的')

title('二、我们自己的错：重试没有意义')
const mistake = await run([401, 200]); say(`→ ${mistake.error}`)
check(mistake.calls === 1, '密钥错了，试多少次都是错的。立刻报错，才能立刻发现')

title('三、没有回音：最难受的一种')
const hang = await run(['hang', 200]); say(`→ ${hang.text}`)
check(hang.calls === 2, '没设超时的话，这个请求会一直挂着，用户一直转圈')

title('四、说到一半断了：不能直接重试')
let screen = ''
const cut = await run(['cut', 200], { onText: t => { screen += t } })
say(`用户屏幕上已经有了「${screen}」。如果从头再来，会变成「${screen}年假有 5 天。」`)
check(cut.calls === 1 && cut.error, '保留已经显示的，说明"回答中断了"，让用户决定要不要重新提问')
server.close(); server.closeAllConnections()

title('五、一千个客户端同时重试，会给刚恢复的服务加多少负担')
let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
/**
 * 模拟：服务每 0.1 秒有 100 份力气，答好一个请求花 1 份。拒绝一个也不是白来的，要花 0.09 份（收下、检查、回一句 429）。
 * 所以一下子来太多人，力气全花在说"不"上，真正能答的没几个
 */
function crowd(delay) {
  const arrive = new Map([[0, Array(1000).fill(1)]]); let done = 0, sent = 0, slot = 0
  for (; done < 1000 && slot < 6000; slot++) {
    const now = arrive.get(slot) ?? [], served = Math.min(now.length, Math.max(0, Math.floor(100 - now.length * 0.09)))
    sent += now.length; done += served
    for (const attempt of now.slice(served)) { const at = slot + Math.max(1, Math.round(delay(attempt))); if (!arrive.has(at)) arrive.set(at, []); arrive.get(at).push(attempt + 1) }
    arrive.delete(slot)
  }
  return { done, sent, seconds: slot / 10 }
}
const plans = { '固定等 0.1 秒': () => 1, '每次加倍': n => Math.min(80, 2 ** (n - 1)), '加倍，再加随机': n => random() * Math.min(80, 2 ** n) }
const [fixed, doubled, jittered] = Object.entries(plans).map(([name, f]) => { const r = crowd(f); say(`${name.padEnd(8, '　')} 发出 ${String(r.sent).padStart(5)} 个请求，${r.seconds} 秒后 ${r.done} 人成功`); return r })
check(jittered.sent < fixed.sent / 3 && jittered.seconds < doubled.seconds / 5, '只加倍不随机，大家还是约好了同一刻来。加上随机，人群才真的散开')
think('一次提问要调用模型 5 轮，每轮有 1% 的概率失败。不重试的话，用户看到报错的概率是多少？')
