import { describe, expect, it } from 'vitest'
import { checkCitations, citedNames, normalizeForMatch } from '../src/citationCheck.js'
import type { DocReader } from '../src/citationCheck.js'

const docs: Record<string, string> = {
  '出差管理.md': [
    '# 出差管理办法',                       // 1
    '',                                       // 2
    '## 住宿标准',                            // 3
    '| 城市类型 | 每晚上限 |',               // 4
    '|---|---|',                              // 5
    '| 一线城市（北上广深） | 600 元 |',     // 6
    '| 省会城市 | 450 元 |',                 // 7
    '- 超出标准的部分由个人承担。',         // 8
    '',                                       // 9
    '## 出差补助',                            // 10
    '- 出差补助每天 100 元，当天往返的减半。', // 11
  ].join('\n'),
  '报销制度.md': [
    '# 费用报销制度',                         // 1
    '- 费用发生后 30 个自然日内必须提交报销。', // 2
    '- 单笔 1,000 元以上需财务经理审批。',   // 3
    '- 公积金缴存比例为 12%。',               // 4
  ].join('\n'),
}
const reader: DocReader = name => {
  const key = Object.keys(docs).find(k => k.toLowerCase() === name.split(/[/\\]/).pop()!.toLowerCase())
  return key ? { name: key, lines: docs[key].split('\n') } : null
}
const check = (answer: string) => checkCitations(answer, reader)

describe('引用核验', () => {
  it('数字出现在引用的那一行：核对通过，并告诉前端实际在哪一行', () => {
    const r = check('去上海出差，住宿每晚上限 600 元（`出差管理.md:6`）。')
    expect(r.facts).toEqual([{ text: '600', kind: 'number', status: 'verified', found: { name: '出差管理.md', line: 6 } }])
    expect(r.summary).toMatchObject({ verified: 1, mismatch: 0 })
  })

  it('数字在原文里不存在：标为对不上，并说明引用的是哪份文档', () => {
    const r = check('去上海出差，住宿每晚上限 800 元（`出差管理.md:6`）。')
    expect(r.facts).toEqual([{ text: '800', kind: 'number', status: 'mismatch', cited: ['出差管理.md'] }])
  })

  it('找 60 不能命中 600，找 12 不能命中 12.5', () => {
    expect(check('上限 60 元 `出差管理.md:6`').facts[0].status).toBe('mismatch')
    expect(check('比例 12.5% `报销制度.md:4`').facts[0].status).toBe('mismatch')
    expect(check('比例 12% `报销制度.md:4`').facts[0].status).toBe('verified')
  })

  it('行号有几行偏差也算对得上；在整份文档别处找到时给出实际行号', () => {
    expect(check('补助每天 100 元 `出差管理.md:9`').facts[0]).toMatchObject({ status: 'verified', found: { line: 11 } })
    expect(check('省会城市 450 元 `出差管理.md:1`').facts[0]).toMatchObject({ status: 'verified', found: { line: 7 } })
  })

  it('出处写在段落末尾或单独一段时，同样能核对', () => {
    const r = check('住宿上限：\n- 一线城市 600 元\n- 省会城市 450 元\n\n来源：`出差管理.md:6`、`出差管理.md:7`')
    expect(r.facts.map(f => [f.text, f.status])).toEqual([['600', 'verified'], ['450', 'verified']])
  })

  it('句号后面单独跟着的出处，归给前一句', () => {
    const r = check('报销要在 30 个自然日内提交。（`报销制度.md:2`）超过 1000 元需要财务经理审批。（`报销制度.md:3`）')
    expect(r.facts.map(f => [f.text, f.status, f.found?.line])).toEqual([['30', 'verified', 2], ['1000', 'verified', 3]])
  })

  it('整条回答没有任何出处时，具体信息标为未标注依据', () => {
    const r = check('一线城市住宿上限是 600 元。')
    expect(r.facts).toEqual([{ text: '600', kind: 'number', status: 'unsupported' }])
  })

  it('引用了不存在的文档：无法核对，不冤枉回答', () => {
    expect(check('上限 600 元 `不存在.md:3`').facts[0].status).toBe('unknown')
  })

  it('引号里的原话也核对', () => {
    expect(check('制度原文是「超出标准的部分由个人承担」`出差管理.md:8`').facts[0])
      .toMatchObject({ kind: 'quote', status: 'verified' })
    expect(check('制度原文是「超出部分公司全额报销」`出差管理.md:8`').facts[0])
      .toMatchObject({ kind: 'quote', status: 'mismatch' })
  })

  it('序号、行号、列表编号、链接和代码里的数字不核对', () => {
    const r = check([
      '1. 见第 3 节和第 45 行的说明 `出差管理.md:3`',
      '2. 详情见 [制度 2026](https://example.com/doc/600)',
      '3. 命令是 `npm run 123`',
      '```',
      'price = 999',
      '```',
    ].join('\n'))
    expect(r.facts.map(f => f.text)).toEqual(['2026'])
  })

  it('"未找到相关内容"的回答不核对', () => {
    expect(check('抱歉，知识库中未找到相关内容，可能是 2026 年的新规定。').facts).toEqual([])
  })

  it('没有具体信息的概括句不打标记', () => {
    expect(check('总的来说，出差要先申请再出行 `出差管理.md:1`。').facts).toEqual([])
  })

  it('加粗、千分位、全角数字都能比对', () => {
    expect(check('超过 **1,000** 元需审批 `报销制度.md:3`').facts[0]).toMatchObject({ text: '1,000', status: 'verified' })
    expect(normalizeForMatch('１２％ 与 1,000 元')).toBe('12%与1000元')
  })

  it('一句里的出处对不上时，会去整条回答引用的其他文档里找', () => {
    const r = check('补助每天 100 元 `报销制度.md:2`。另见 `出差管理.md:11`')
    expect(r.facts[0]).toMatchObject({ status: 'verified', found: { name: '出差管理.md', line: 11 } })
  })
})

describe('citedNames', () => {
  it('列出回答引用过的文件名，去重、按出现顺序，代码块里的不算', () => {
    expect(citedNames('见 `出差管理.md:6` 和 `报销制度.md:2`，另见 `出差管理.md:11`。\n```\n`假的.md:1`\n```'))
      .toEqual(['出差管理.md', '报销制度.md'])
    expect(citedNames('没有出处的回答')).toEqual([])
  })
})
