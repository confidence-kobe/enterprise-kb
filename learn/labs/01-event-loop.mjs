/** 第 1 章实验：事件循环。运行：node learn/labs/01-event-loop.mjs */
import { check, ms, say, sleep, think, timed, title } from './lib.mjs'

title('一、先猜输出顺序，再看结果')
const order = []
await new Promise(done => {
  setTimeout(() => { order.push('定时器'); done() }, 0)
  Promise.resolve().then(() => order.push('微任务（Promise）'))
  order.push('同步代码')
})
say(order.join('  →  '))
check(order.join() === '同步代码,微任务（Promise）,定时器', '先跑完同步代码，再清空微任务，最后才轮到定时器')

title('二、三件各要 100 毫秒的事：排队等，还是一起等')
const serial = await timed(async () => { for (let i = 0; i < 3; i++) await sleep(100) })
const parallel = await timed(() => Promise.all([sleep(100), sleep(100), sleep(100)]))
say(`逐个 await：${ms(serial.ms)}      Promise.all：${ms(parallel.ms)}`)
check(serial.ms > 280 && parallel.ms < 200, '互不依赖的等待要一起发起')

title('三、一段死算会让所有人停下来')
let ticks = 0
const timer = setInterval(() => ticks++, 10)      // 假装这是别的用户在发请求
await sleep(200)
const idle = ticks
ticks = 0
const until = Date.now() + 200
while (Date.now() < until) { /* 占着主线程死算 200 毫秒 */ }
const blocked = ticks
clearInterval(timer)
say(`等待 200 毫秒期间，别人被服务了 ${idle} 次；死算 200 毫秒期间，${blocked} 次`)
check(blocked === 0 && idle > 5, '等待不占线程，计算占线程')
think('解析一份大 PDF 属于等待还是计算？答案在第 7 章。')
