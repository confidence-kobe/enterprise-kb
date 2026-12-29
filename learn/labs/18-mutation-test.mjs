/** 第 18 章实验：测试的测试。故意把代码改坏，看你的测试抓不抓得到。运行：node learn/labs/18-mutation-test.mjs */
import path from 'node:path'
import { check, say, title } from './lib.mjs'

// ── 被测的代码：一个对的版本，和三个"改坏了"的版本 ──
const versions = {
  '正确版本': (p, dir) => { const r = path.relative(dir, path.resolve(dir, p)); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)) },
  '改坏 A：永远放行': () => true,
  '改坏 B：只比开头': (p, dir) => path.resolve(dir, p).startsWith(dir),
  '改坏 C：永远拒绝': () => false,
}
// ── 20 行以内的测试框架：收集用例，逐个执行，抛错就算失败 ──
const expect = got => ({ toBe: want => { if (got !== want) throw new Error(`期望 ${want}，实际 ${got}`) } })
const suites = {
  '只测正常情况': fn => [() => expect(fn('a.md', '/kb_1')).toBe(true)],
  '再测越界': fn => [() => expect(fn('a.md', '/kb_1')).toBe(true), () => expect(fn('../x.md', '/kb_1')).toBe(false)],
  '再测容易混淆的邻居': fn => [() => expect(fn('a.md', '/kb_1')).toBe(true), () => expect(fn('../x.md', '/kb_1')).toBe(false), () => expect(fn('../kb_10/x.md', '/kb_1')).toBe(false)],
}
const passes = tests => tests.every(t => { try { t(); return true } catch { return false } })

title('三套测试，对上三个改坏的版本')
const caught = {}
for (const [name, suite] of Object.entries(suites)) {
  const missed = Object.entries(versions).filter(([v, fn]) => v !== '正确版本' && passes(suite(fn))).map(([v]) => v)
  caught[name] = 3 - missed.length
  say(`${name}：抓到 ${3 - missed.length}/3${missed.length ? `   漏掉 → ${missed.join('；')}` : ''}`)
}
title('结论')
check(Object.values(suites).every(s => passes(s(versions['正确版本']))), '三套测试在正确代码上全是绿的，光看绿色分不出好坏')
check(caught['只测正常情况'] === 1 && caught['再测越界'] === 2 && caught['再测容易混淆的邻居'] === 3, '好测试的标准：代码坏了它一定会红')
