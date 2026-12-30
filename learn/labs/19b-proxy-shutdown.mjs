/** 第 19 章实验二：反向代理后面会发生的三件怪事，以及怎样平稳地重启。运行：node learn/labs/19b-proxy-shutdown.mjs */
import http from 'node:http'
import express from 'express'
import { check, ms, say, sleep, think, title } from './lib.mjs'

const listen = target => new Promise(r => { const s = target.listen(0, '127.0.0.1', () => r(s)) })
const at = s => `http://127.0.0.1:${s.address().port}`

/** 一个最小的反向代理。Nginx、Caddy 做的就是这件事，只是多了 HTTPS、压缩和缓存 */
const makeProxy = (target, { buffer = false } = {}) => http.createServer((req, res) => {
  const from = req.headers['x-demo-client'] ?? req.socket.remoteAddress            // 演示用：假装请求来自不同的电脑
  const xff = [req.headers['x-forwarded-for'], from].filter(Boolean).join(', ')      // 把"谁找的我"加在最后面
  const up = http.request(target + req.url, { method: req.method, headers: { ...req.headers, 'x-forwarded-for': xff } }, async back => {
    if (!buffer) { res.writeHead(back.statusCode, back.headers); back.pipe(res); return }
    const all = []; for await (const c of back) all.push(c)                          // 攒齐了再一起给
    res.writeHead(back.statusCode); res.end(Buffer.concat(all))
  })
  req.pipe(up)
})
const makeApp = trust => {
  const app = express(); if (trust) app.set('trust proxy', 1)
  app.get('/ip', (req, res) => res.json(req.ip))
  app.get('/stream', async (req, res) => { for (const w of ['年假', '有', '5 天']) { res.write(w); await sleep(60) } res.end() })
  return app
}
const ip = async (base, headers) => (await (await fetch(`${base}/ip`, { headers })).json()).replace('::ffff:', '')

title('一、所有人的 IP 都变成了同一个')
const plain = await listen(makeApp(false)), trusting = await listen(makeApp(true))
const p1 = await listen(makeProxy(at(plain))), p2 = await listen(makeProxy(at(trusting)))
const seen = async s => [await ip(at(s), { 'x-demo-client': '10.0.0.8' }), await ip(at(s), { 'x-demo-client': '10.0.0.9' })]
const [without, with_] = [await seen(p1), await seen(p2)]
say(`两台电脑访问，程序看到的地址：${without.join('、')}`)
say(`打开 trust proxy 之后　　　　：${with_.join('、')}`)
check(new Set(without).size === 1 && new Set(with_).size === 2, '不打开，按 IP 限速会把全公司算成一个人')

title('二、可是，也不能随便打开')
const forged = { 'x-forwarded-for': '8.8.8.8' }
const direct = await ip(at(trusting), forged), viaProxy = await ip(at(p2), { ...forged, 'x-demo-client': '10.0.0.9' })
say(`没有代理，直接访问，自称是 8.8.8.8 → 程序相信了：${direct}`)
say(`经过代理，自称是 8.8.8.8　　　　　 → 程序看到的：${viaProxy}`)
check(direct === '8.8.8.8' && viaProxy === '10.0.0.9', '只相信最后一个地址，因为那是自己的代理写上去的。前面的谁都能编')

title('三、流式输出不流了')
const firstByte = async s => { const t = performance.now(); const r = (await fetch(`${at(s)}/stream`)).body.getReader(); await r.read(); const n = performance.now() - t; await r.cancel(); return n }
const buffering = await listen(makeProxy(at(plain), { buffer: true }))
const [quick, slow] = [await firstByte(p1), await firstByte(buffering)]
say(`代理边收边转：${ms(quick)} 看到第一个字    代理攒齐再转：${ms(slow)}`)
check(slow > 150 && quick < slow / 2, '程序没变，代理的一个设置就能毁掉打字机效果。项目发 X-Accel-Buffering: no 就是告诉 Nginx 别攒')

title('四、重启时，正在回答的那个人怎么办')
async function restart(graceful) {
  const s = await listen(makeApp(false)), base = at(s)
  const answer = fetch(`${base}/stream`).then(r => r.text()).catch(() => '（连接被切断）')
  await sleep(70)                                                                  // 回答到一半，要更新版本了
  const closed = new Promise(r => s.close(r))                                      // 不再接新的请求，等手上的做完
  if (!graceful) s.closeAllConnections()                                           // 相当于直接结束进程
  const refused = await fetch(`${base}/ip`).then(() => false, () => true)
  const text = await answer; s.closeIdleConnections(); await closed
  return { text, refused }
}
const [hard, soft] = [await restart(false), await restart(true)]
say(`直接结束：用户看到「${hard.text}」`); say(`先收尾　：用户看到「${soft.text}」`)
check(hard.text !== '年假有5 天' && soft.text === '年假有5 天' && soft.refused, '先停止接新客，等手上的做完，再关门')
think('要是有个回答要讲 10 分钟呢？所以收尾也要有时限，比如最多等 30 秒。')
for (const s of [plain, trusting, p1, p2, buffering]) { s.close(); s.closeAllConnections() }
