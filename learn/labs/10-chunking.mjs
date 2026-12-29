/** 第 10 章实验：同一份制度，两种切法。运行：npx tsx learn/labs/10-chunking.mjs */
import fs from 'node:fs'
import { chunkDocument } from '../../src/documentChunker.ts'
import { check, say, title } from './lib.mjs'

const text = fs.readFileSync(new URL('../../eval/docs/出差管理.md', import.meta.url), 'utf-8')
const show = s => s.replace(/\n+/g, ' ⏎ ').slice(0, 66)

title('一、按固定字数硬切')
const fixed = []
for (let i = 0; i < text.length; i += 80) fixed.push(text.slice(i, i + 80))
fixed.slice(0, 4).forEach((c, i) => say(`${i + 1}. ${show(c)}`))

title('二、按标题切（项目的 chunkDocument）')
const chunks = chunkDocument(text)
chunks.forEach(c => say(`第 ${String(c.startLine + 1).padStart(2)}–${String(c.endLine + 1).padEnd(2)} 行 〔${c.heading}〕 ${show(c.content)}`))

title('三、哪一种能单独看懂？')
const hit = c => c.includes('600')
const fixedHit = fixed.find(hit), chunkHit = chunks.find(c => hit(c.content))
say('硬切：', show(fixedHit)); say('按标题：', show(chunkHit.content))
check(chunkHit.heading.includes('住宿') && !fixedHit.includes('## '), '带着标题的分块自己就说清了"600"是住宿标准')
const line = text.split('\n').findIndex(hit) + 1
check(chunkHit.startLine + 1 <= line && line <= chunkHit.endLine + 1, `记住了行号，所以回答能指到第 ${line} 行`)

title('四、一节太长时：切开，并重叠两行')
const long = `# 总则\n${Array.from({ length: 60 }, (_, i) => `第 ${i + 1} 款规定：这是一条用来凑长度的说明文字，编号 ${i + 1}。`).join('\n')}`
const parts = chunkDocument(long, 600)
say(parts.map(p => `${p.startLine + 1}–${p.endLine + 1}`).join('   '))
check(parts.length > 2 && parts[1].startLine <= parts[0].endLine, '相邻两块有重叠，跨边界的一句话不会丢')
check(parts.every(p => p.content.includes('总则')), '每一块都补上了所属标题')
