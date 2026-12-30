/** 第 22 章实验二：把模型压小，会变笨多少。先训练一个小网络，再一位一位地砍。运行：node learn/labs/22b-quantize.mjs */
import { check, say, think, title } from './lib.mjs'

let seed = 3; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
/** 任务：平面上两条缠在一起的螺旋线，判断一个点属于哪一条 */
const spiral = n => Array.from({ length: n }, (_, i) => { const c = i % 2, t = random(), a = t * 7 + c * Math.PI, r = 0.15 + t; return { x: [r * Math.cos(a) + (random() - .5) * .06, r * Math.sin(a) + (random() - .5) * .06], y: c } })
const train = spiral(600), test = spiral(1000)

// ═══ 三层的小网络，和第 8 章一样手写训练 ═══
const sizes = [2, 32, 32, 1]
const layers = sizes.slice(1).map((out, i) => ({ w: Array.from({ length: out }, () => Float64Array.from({ length: sizes[i] }, () => (random() - .5) * 2 * Math.sqrt(3 / sizes[i]))), b: new Float64Array(out) }))
const forward = (net, x) => { const acts = [x]; net.forEach((l, k) => { const input = acts[k]; acts.push(l.w.map((row, i) => { let s = l.b[i]; for (let j = 0; j < row.length; j++) s += row[j] * input[j]; return k === net.length - 1 ? s : Math.tanh(s) })) }); return acts }
for (let epoch = 0; epoch < 260; epoch++) {
  const lr = 0.05 * (1 - epoch / 300)
  for (let n = 0; n < train.length; n++) {
    const { x, y } = train[Math.floor(random() * train.length)], acts = forward(layers, x)
    let grad = [1 / (1 + Math.exp(-acts.at(-1)[0])) - y]                          // 猜的和答案差多少
    for (let k = layers.length - 1; k >= 0; k--) {
      const l = layers[k], input = acts[k], back = new Float64Array(input.length)
      for (let i = 0; i < l.w.length; i++) { for (let j = 0; j < input.length; j++) { back[j] += grad[i] * l.w[i][j]; l.w[i][j] -= lr * grad[i] * input[j] } l.b[i] -= lr * grad[i] }
      grad = k ? back.map((g, j) => g * (1 - input[j] ** 2)) : back
    }
  }
}
const accuracy = net => test.filter(({ x, y }) => (forward(net, x).at(-1)[0] > 0) === (y === 1)).length / test.length * 100

/** 量化：每一行找出最大的数，把整行缩放到几个整数格子里，只存格子的编号 */
const quantize = (net, bits) => net.map(l => ({ b: l.b, w: l.w.map(row => { const top = 2 ** (bits - 1) - 1, scale = Math.max(...row.map(Math.abs)) / top; return row.map(v => Math.round(v / scale) * scale) }) }))

title('一、量化在做什么')
const row = layers[1].w[0].slice(0, 5), show = r => [...r].map(v => v.toFixed(3).padStart(7)).join(' ')
say(`原来的　：${show(row)}`); for (const bits of [8, 4, 2]) say(`${bits} 位以后：${show(quantize(layers, bits)[1].w[0].slice(0, 5))}`)
say('8 位有 255 个格子，几乎看不出差别；2 位只剩 -1、0、1 三个格子')

title('二、砍到几位才会变笨')
const full = accuracy(layers), result = {}
say(`不压缩　正确率 ${full.toFixed(1)}%`)
for (const bits of [8, 6, 4, 3, 2]) { result[bits] = accuracy(quantize(layers, bits)); say(`${bits} 位　　正确率 ${result[bits].toFixed(1)}%　体积是 16 位的 ${(bits / 16 * 100).toFixed(0)}%`) }
check(full > 97, '小网络学会了')
check(full - result[8] < 1, '8 位几乎不掉')
check(full - result[2] > 10, '2 位就不行了。中间有一个悬崖，在哪里要靠测，不能靠猜')

title('三、你的电脑跑得动多大的模型')
const gb = (billions, bits) => (billions * bits / 8).toFixed(1).padStart(6)
say('参数量　　16 位　　8 位　　4 位（单位 GB，只算参数本身）')
for (const b of [7, 14, 32, 70]) say(`${String(b).padStart(3)}B　　${gb(b, 16)}　${gb(b, 8)}　${gb(b, 4)}`)
check(7 * 16 / 8 === 14 && 7 * 4 / 8 === 3.5, '参数量（十亿）× 位数 ÷ 8 = GB。实际还要再留出对话内容占的空间')
think('第 15 章的评测集，在"选 4 位还是 8 位"这件事上能帮你什么？')
