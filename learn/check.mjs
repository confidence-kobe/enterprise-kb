/**
 * 教程自检：实验能跑、站内链接有效、提到的文件和函数真实存在、覆盖清单没有遗漏、题库没有坏题。
 *   node learn/check.mjs            全部检查，一分钟以内
 *   node learn/check.mjs --links    另外检查外部链接，需要联网
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..')
const read = f => fs.readFileSync(f, 'utf-8')
let problems = 0
const report = (name, list, total) => { problems += list.length; console.log(`${list.length ? '✗' : '✓'} ${name}：${total} 项${list.length ? `，${list.length} 个问题` : ''}`); list.forEach(x => console.log('    ' + x)) }

// 一、实验。17 是一直运行的网页服务，只检查语法；用到 src/ 的要用 tsx
const failed = [], labs = fs.readdirSync(path.join(here, 'labs')).filter(f => /^\d/.test(f)).sort().map(f => `labs/${f}`)
for (const lab of [...labs, 'capstone/check.mjs', 'katas/check.mjs']) {
  const file = path.join(here, lab)
  const args = lab.startsWith('labs/17') ? ['--check', file] : lab.startsWith('katas') ? [file, '--answers'] : lab.includes('20b') ? [file, '--reveal'] : lab.endsWith('.ts') || read(file).includes('../../src/') ? ['--import', 'tsx', file] : [file]
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf-8', timeout: 120_000, env: { ...process.env, NO_COLOR: '1' } })
  if (r.status !== 0) failed.push(`${lab}\n${(r.stdout + r.stderr).trim().split('\n').slice(-6).join('\n')}`)
}
report('实验、编程练习和结业验收', failed, labs.length + 2)

// 二、站内链接
const pages = fs.readdirSync(here).filter(f => f.endsWith('.md')), dead = [], external = new Set(); let count = 0
for (const page of pages) for (const [, url] of read(path.join(here, page)).matchAll(/\]\(([^)\s]+)\)/g)) {
  if (/^https?:/.test(url)) { external.add(url); continue }
  count++
  if (!fs.existsSync(path.join(here, url.split('#')[0]))) dead.push(`${page} → ${url}`)
}
report('站内链接', dead, count)

// 三、提到的文件路径和函数名
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])
const code = ['src', 'public', 'test', 'e2e', 'scripts', 'learn/labs', 'learn/capstone'].flatMap(d => walk(path.join(root, d))).filter(f => /\.(ts|js|mjs|html)$/.test(f)).map(read).join('\n')
const missing = [], seen = new Set()
for (const page of pages) for (const [, text] of read(path.join(here, page)).replace(/```[\s\S]*?```/g, '').matchAll(/`([^`\n]+)`/g)) {
  const file = /^(?:src|public|test|e2e|scripts|packages|eval|learn|\.github)\/[\w./-]*$/.test(text) && text
  const fn = /^([A-Za-z_]\w+)\(\)$/.exec(text)?.[1]
  if (!file && !fn || seen.has(text)) continue
  seen.add(text)
  if (file ? !fs.existsSync(path.join(root, file)) : !new RegExp(`\\b${fn}\\b`).test(code)) missing.push(`${page} → ${text}`)
}
report('提到的文件和函数', missing, seen.size)

// 四、覆盖清单
const table = read(path.join(here, 'coverage.md')), pkg = JSON.parse(read(path.join(root, 'package.json')))
const need = [...Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter(d => !d.startsWith('@types/')),
  ...walk(path.join(root, 'src')).map(f => path.relative(root, f).replaceAll('\\', '/'))]
report('覆盖清单', need.filter(n => !table.includes('`' + n + '`')), need.length)

// 五、复习题库：每章四题，选项不重复，不能光看长短就猜出答案
const quiz = read(path.join(here, 'interactive/quiz.html'))
const { CH, Q } = new Function(`${quiz.match(/const CH = [\s\S]*?\n\]\n/)[0]}; return { CH, Q }`)()
const faulty = Object.entries(CH).filter(([n, [, file]]) => !pages.includes(`${file}.md`) || Q.filter(([ch]) => ch === +n).length < 4).map(([n]) => `第 ${n} 章缺题，或章节文件不存在`)
for (const [ch, q, right, wrong, why] of Q) if (!CH[ch] || wrong?.length !== 3 || new Set([right, ...wrong]).size !== 4 || !why) faulty.push(q)
const rank = [0, 0, 0, 0]
for (const [, , right, wrong] of Q) rank[wrong.filter(w => w.length > right.length).length]++
if (Math.max(...rank) > Q.length / 2) faulty.push(`正确答案的长度名次（最长到最短）是 ${rank.join('、')}，光看长短就能猜`)
report('复习题库', faulty, Q.length)

// 六、外部链接
if (process.argv.includes('--links')) {
  const bad = []
  await Promise.all([...external].map(async url => {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { 'user-agent': 'Mozilla/5.0' } }); if (!r.ok) bad.push(`${r.status} ${url}`) } catch (e) { bad.push(`${e.cause?.code ?? e.message} ${url}`) }
  }))
  report('外部链接', bad, external.size)
}
console.log(problems ? `\n共 ${problems} 个问题。` : '\n全部通过。')
process.exitCode = problems ? 1 : 0
