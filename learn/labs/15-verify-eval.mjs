/** 第 15 章实验：用普通代码检查大模型。运行：npx tsx learn/labs/15-verify-eval.mjs */
import fs from 'node:fs'
import { compareWithBaseline, scoreCase, summarize } from '../../scripts/evalLib.mjs'
import { checkCitations } from '../../src/citationCheck.ts'
import { check, say, title } from './lib.mjs'

const dir = new URL('../../eval/docs/', import.meta.url)
const readDoc = name => { try { return { name, lines: fs.readFileSync(new URL(encodeURIComponent(name), dir), 'utf-8').split('\n') } } catch { return null } }

title('一、逐个数字核对原文（调用项目真正的 checkCitations）')
const answers = {
  '答对了': '一线城市住宿每晚上限 600 元，见 `出差管理.md:16`。',
  '编了一个数': '一线城市住宿每晚上限 800 元，见 `出差管理.md:16`。',
  '没给出处': '一线城市住宿每晚上限 600 元。',
  '出处是假的': '一线城市住宿每晚上限 600 元，见 `差旅细则.md:3`。',
}
const status = {}
for (const [name, answer] of Object.entries(answers)) {
  const f = checkCitations(answer, readDoc).facts[0]
  status[name] = f.status
  say(`${name.padEnd(6, '　')} ${f.text} → ${f.status}${f.found ? `（在第 ${f.found.line} 行找到）` : ''}`)
}
check(Object.values(status).join() === 'verified,mismatch,unsupported,unknown', '四种情况分得清清楚楚，没有再调用一次模型')

title('二、它抓不到什么')
const wrong = checkCitations('其他城市住宿每晚上限 600 元，见 `出差管理.md:16`。', readDoc).facts[0]
say(`把"一线城市"说成"其他城市"：600 → ${wrong.status}`)
check(wrong.status === 'verified', '数字确实在原文里，张冠李戴它看不出来。知道工具的边界，和会用它一样重要')

title('三、评测：改了提示词，是变好还是变差？')
const cases = [
  { id: '住宿', kind: 'answer', expect: [['600']], sources: ['出差管理.md'] },
  { id: '班车', kind: 'refuse' },
  { id: '年假', kind: 'answer', expect: [['5 天', '五天']], sources: ['请假制度.md'] },
]
const run = replies => cases.map((c, i) => ({ id: c.id, kind: c.kind, ...scoreCase(c, replies[i]) }))
const v1 = run(['600 元，见 出差管理.md:16', '公司有班车，早上 8 点发车。', '每年 5 天，见 请假制度.md:5'])
const v2 = run(['600 元，见 出差管理.md:16', '知识库中未找到相关内容。', '年假看工龄。'])
for (const [name, r] of [['旧提示词', v1], ['新提示词', v2]]) say(`${name}：${summarize(r).passed}/${r.length}   ${r.filter(x => !x.pass).map(x => `${x.id}（${x.problems[0]}）`).join('；')}`)
const diff = compareWithBaseline(v2, v1)
say(`修好了：${diff.fixed.join()}    退步了：${diff.regressions.join()}`)
check(summarize(v1).passed === summarize(v2).passed && diff.regressions[0] === '年假', '总分一样，其实一题变好、一题变坏。只看总分会漏掉退步')
