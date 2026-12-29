/** 第 6 章实验：把文件读取关进笼子。运行：node learn/labs/06-path-safety.mjs */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { check, say, title } from './lib.mjs'

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'learn-path-')))
for (const d of ['kb_1', 'kb_10']) fs.mkdirSync(path.join(root, d))
fs.writeFileSync(path.join(root, 'kb_1/制度.md'), '年假 10 天')
fs.writeFileSync(path.join(root, 'kb_10/工资.md'), '机密工资表')
// Windows 上创建软链接需要管理员权限或开发者模式，建不了就跳过这一种攻击
let hasLink = true
try { fs.symlinkSync(path.join(root, 'kb_10/工资.md'), path.join(root, 'kb_1/参考.md')) } catch { hasLink = false }
const home = path.join(root, 'kb_1')

const guards = {
  '不检查': () => true,
  '检查有没有 ..': p => !p.includes('..'),
  '检查开头是不是 kb_1': p => path.resolve(home, p).startsWith(home),
  '还原真实路径再比（项目的做法）': p => {
    const real = fs.realpathSync(path.resolve(home, p))      // 连软链接一起还原
    const rel = path.relative(fs.realpathSync(home), real)
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
  },
}
const attacks = {
  '正常读取': '制度.md',
  '往上跳一级': '../kb_10/工资.md',
  '直接写绝对路径': path.join(root, 'kb_10/工资.md'),
  ...(hasLink ? { '借道软链接': '参考.md' } : {}),
}

title('四种检查，对上四种读法')
const leaks = {}
for (const [gName, guard] of Object.entries(guards)) {
  const line = Object.entries(attacks).map(([aName, p]) => {
    const ok = guard(p)
    const leaked = ok && fs.readFileSync(path.resolve(home, p), 'utf-8').includes('机密')
    if (leaked) (leaks[gName] ??= []).push(aName)
    return `${aName}:${leaked ? '泄露!' : ok ? '放行' : '拦下'}`
  })
  say(`${gName}\n      ${line.join('   ')}`)
}
title('结论')
check(leaks['检查有没有 ..']?.includes('直接写绝对路径'), '只防 .. 没用：绝对路径里没有 ..')
check(leaks['检查开头是不是 kb_1']?.includes('往上跳一级'), 'kb_10 也以 kb_1 开头，前缀比较会放错人')
if (hasLink) check(leaks['检查开头是不是 kb_1']?.includes('借道软链接'), '软链接的名字在笼子里，内容在笼子外')
check(!leaks['还原真实路径再比（项目的做法）'], '还原真实路径，再算相对位置，全部正确')
fs.rmSync(root, { recursive: true })
