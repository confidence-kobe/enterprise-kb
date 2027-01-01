/**
 * 第 15 章实验三：重放第一次接上真实模型时发生的事。运行：npx tsx learn/labs/15c-real-model.mjs
 * recordings/ 里是 qwen2.5:7b 当时的原话，一个字没改（只把电脑上的路径换成了 /srv/kb）。不需要模型，也不联网。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { scoreCase } from '../../scripts/evalLib.mjs'
import { check, say, think, title } from './lib.mjs'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-lab-'))
process.env.STORAGE_PATH = '/srv/kb'
const load = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf-8'))
const before = load('./recordings/qwen2.5-7b-before.json'), after = load('./recordings/qwen2.5-7b-after.json')
const { cases } = load('../../eval/cases.json')
const db = await import('../../src/db.ts')
const { questionKeywords } = await import('../../src/questionTerms.ts')
const { normalizeCitations } = await import('../../src/citationFormat.ts')
const { checkCitations, citedNames } = await import('../../src/citationCheck.ts')
const { PathStreamRedactor } = await import('../../src/redact.ts')

const grade = answers => cases.map(c => ({ ...c, answer: answers[c.id], pass: scoreCase(c, answers[c.id]).pass }))
const old = grade(before), now = grade(after), passed = list => list.filter(x => x.pass).length

title('一、第一次考试')
say(`27 道题，答对 ${passed(old)} 道。答错的是这样的：`)
const broken = old.filter(x => /"?name"?.{0,4}SearchDocs|earchDocs \{/.test(x.answer))
const invented = old.filter(x => /[a-z]+\.md:\d+/.test(x.answer))
say(`  工具调用写成了乱码，直接显示给用户：${broken.length} 道，例如 ${JSON.stringify(broken[0].answer.slice(0, 60))}`)
say(`  没搜索就编答案，还编了出处：　　　　${invented.length} 道，例如 ${JSON.stringify(invented.at(-1).answer.slice(0, 50))}`)
check(broken.length >= 5 && invented.length === 2, '大多数错误有同一个起因：第一次搜索没有真正发生')

title('二、那就由程序先搜一次，可是拿什么去搜？')
db.initDb(path.join(root, 'kb.db'))
const user = db.createUser('lab', 'Lab@12345678', 'admin'), kb = db.createKb({ name: '实验', storagePath: root, ownerId: user.id })
const docsDir = new URL('../../eval/docs/', import.meta.url), docs = {}
for (const name of fs.readdirSync(docsDir)) {
  docs[name] = fs.readFileSync(new URL(encodeURIComponent(name), docsDir), 'utf-8')
  const doc = db.createDoc({ kbId: kb.id, filename: name, originalName: name, size: docs[name].length })
  db.indexDocContent(doc.id, kb.id, name, `/srv/kb/kb_1/${name}`, docs[name])
}
const answerable = cases.filter(c => c.kind === 'answer'), bare = s => s.replace(/>>>|<<<|\s/g, '')
const found = toQuery => answerable.filter(c => {
  const text = bare(db.searchDocContent(kb.id, toQuery(c.question), 8).map(r => r.snippet).join(''))
  return c.expect.every(any => any.some(w => text.includes(bare(w))))
}).length
const whole = found(q => q), words = found(q => questionKeywords(q).join(' '))
say(`问题原文：${answerable[1].question}`)
say(`取关键词：${questionKeywords(answerable[1].question).join(' ')}`)
say(`整句去搜，结果里有答案的：${whole}/${answerable.length}　　先取关键词：${words}/${answerable.length}`)
check(whole <= 2 && words === answerable.length, '中文问句没有空格，整句会被当成一个长短语。真正救回这些题的，是这一步')

title('三、出处写得不规范，核对功能就成了摆设')
const names = Object.keys(docs), readDoc = n => (docs[n] ? { name: n, lines: docs[n].split('\n') } : null)
const good = old.filter(x => x.kind === 'answer' && x.pass)
const usable = list => list.filter(a => citedNames(a).some(n => docs[n])).length
const raw = usable(good.map(x => x.answer)), fixed = usable(good.map(x => normalizeCitations(x.answer, names)))
const sample = good.find(x => !citedNames(x.answer).length && citedNames(normalizeCitations(x.answer, names)).length).answer
say(`模型写的：${sample.trim().split('\n').at(-1).slice(-34)}　　约定的：\`请假制度.md:3\``)
say(`答对的 ${good.length} 道里，出处能被识别的：${raw} 道　　由程序统一格式之后：${fixed} 道`)
check(fixed >= raw * 3, '提示词里写了格式要求，模型只有少数时候照做。能用程序补上的，就别只靠叮嘱')
const fake = invented.at(-1).answer
say(`编造的出处：${citedNames(normalizeCitations(fake, names)).join('、')}　核对结果：${[...new Set(checkCitations(fake, readDoc).facts.map(f => f.status))].join('、')}`)
check(citedNames(fake).every(n => !docs[n]), '知识库里根本没有这份文件。原来的界面对 unknown 一声不吭，现在会明确报警')

title('四、一段一段地过滤，什么也拦不住')
const secret = '详见 /srv/kb/kb_1/a.md', pieces = secret.match(/.{1,3}/gs)
const naive = pieces.map(p => p.replaceAll('/srv/kb/', '')).join('')
const stream = new PathStreamRedactor(), careful = pieces.map(p => stream.push(p)).join('') + stream.flush()
say(`模型每次吐几个字：${pieces.join(' | ')}`)
say(`每一段单独过滤：${naive}　　留住尾巴再判断：${careful}`)
check(naive === secret && careful === '详见 kb_1/a.md', '和第 9 章解析流式回答是同一个道理：边界会切在任何地方')

title('五、改完再考一次')
const better = now.filter((x, i) => x.pass && !old[i].pass), worse = now.filter((x, i) => !x.pass && old[i].pass)
say(`答对 ${passed(old)} → ${passed(now)}（共 27 道）　变好 ${better.length} 道，变坏 ${worse.length} 道`)
for (const x of now.filter(x => !x.pass)) say(`  还错的：${x.question} → ${JSON.stringify(x.answer.slice(0, 60))}`)
check(passed(now) >= passed(old) + 5, '同一个模型，同样的题。变的只是它周围的程序')
think('还错的那几题，是模型错了，还是评分规则太死？去 recordings/ 里读完整的回答再判断。')

db.closeDb()
fs.rmSync(root, { recursive: true, force: true })
