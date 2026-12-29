/** 第 17 章实验：打字机效果，和一次跨站脚本攻击。运行：node learn/labs/17-frontend.mjs，再用浏览器打开提示的地址 */
import http from 'node:http'
import fs from 'node:fs'
import { sleep } from './lib.mjs'

const vendor = {
  '/marked.js': '../../node_modules/marked/lib/marked.umd.js',
  '/purify.js': '../../node_modules/dompurify/dist/purify.min.js',
}
const page = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>第 17 章实验</title><script src="/marked.js"></script><script src="/purify.js"></script>
<style>
  :root { --ink: #14161f; --line: #d5d7dd; --blue: #2f4fd8; }
  body { font: 16px/1.7 system-ui, sans-serif; color: var(--ink); max-width: 900px; margin: 24px auto; padding: 0 16px }
  textarea, .out { width: 100%; box-sizing: border-box; border: 1px solid var(--line); border-radius: 8px; padding: 12px; font: inherit }
  textarea { font-family: ui-monospace, monospace; min-height: 110px } button { font: inherit; padding: 8px 16px; border: 0; border-radius: 8px; background: var(--blue); color: #fff; cursor: pointer } button:disabled { opacity: .45; cursor: default }
  .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px } .out { min-height: 80px } h2 { margin-top: 32px }
  .hacked { background: #ffe3e0; border-color: #c0392b }
</style>
<h1>第 17 章实验</h1>
<h2>一、边收边显示</h2>
<button id="ask">提问</button> <button id="stop" disabled>停止</button>
<p class="out" id="answer" aria-live="polite"></p>
<h2>二、同一段"模型回答"，两种插入方式</h2>
<p>文字里藏了一段脚本。左边直接写进网页，右边先净化。改改下面的内容再试。</p>
<textarea id="src">**年假** 每年 5 天。
&lt;img src=x onerror="this.closest('.out').classList.add('hacked'); this.replaceWith('脚本执行了：可以偷走你的登录令牌')"&gt;</textarea>
<p><button id="render">插入网页</button></p>
<div class="cols"><div><h3>直接 innerHTML</h3><div class="out" id="raw"></div></div><div><h3>DOMPurify 净化后</h3><div class="out" id="safe"></div></div></div>
<script>
const $ = id => document.getElementById(id)
let ctrl
$('ask').onclick = async () => {
  ctrl = new AbortController(); $('ask').disabled = true; $('stop').disabled = false; $('answer').textContent = ''
  try {
    const reader = (await fetch('/stream', { signal: ctrl.signal })).body.getReader()
    const dec = new TextDecoder(); let buf = ''
    for (;;) {
      const { done, value } = await reader.read(); if (done) break
      buf += dec.decode(value, { stream: true })
      const parts = buf.split('\\n\\n'); buf = parts.pop()
      for (const p of parts) if (p.startsWith('data: ')) $('answer').textContent += JSON.parse(p.slice(6)).text   // textContent 永远不会执行脚本
    }
  } catch (e) { if (e.name === 'AbortError') $('answer').textContent += '（已停止）'; else throw e }
  $('ask').disabled = false; $('stop').disabled = true
}
$('stop').onclick = () => ctrl.abort()
$('render').onclick = () => {
  const html = marked.parse($('src').value)
  $('raw').className = 'out'; $('raw').innerHTML = html
  $('safe').innerHTML = DOMPurify.sanitize(html)
}
</script></html>`

const server = http.createServer(async (req, res) => {
  if (vendor[req.url]) { res.setHeader('content-type', 'text/javascript'); res.end(fs.readFileSync(new URL(vendor[req.url], import.meta.url))); return }
  if (req.url === '/stream') {
    let open = true
    res.on('close', () => { open = false })
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' })
    for (const ch of '一线城市住宿每晚上限 600 元，超出部分由个人承担，经总经理事先批准的除外。') {
      if (!open) { console.log('浏览器断开，服务端停止发送'); return }
      res.write(`data: ${JSON.stringify({ text: ch })}\n\n`); await sleep(60)
    }
    res.end(); return
  }
  res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(page)
})
server.listen(Number(process.env.PORT || 8017), '127.0.0.1', () => console.log(`打开 http://127.0.0.1:${server.address().port}   按 Ctrl+C 结束`))
