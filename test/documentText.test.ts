import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { extractDocumentText } from '../src/documentText.js'
import { extractDocumentTextInWorker } from '../src/extractInWorker.js'

const fixture = (name: string) => path.join(__dirname, 'fixtures', name)

describe('extractDocumentText: PowerPoint', () => {
  // officeparser 8 起不再提供 parseOfficeAsync，旧写法会让所有 PPT 都解析失败；这条测试防止再次出现
  it('extracts slide text, table cells and speaker notes in Chinese', async () => {
    const text = await extractDocumentText(fixture('zh-slides.pptx'), '.pptx')
    expect(text).toContain('员工手册')
    expect(text).toContain('第一章 考勤制度：每天 9:00 上班。')
    expect(text).toContain('差旅住宿标准')
    expect(text).toMatch(/北京\s*\|\s*每晚 600 元/)
    expect(text).toContain('备注：超标部分自理。')
  })

  it('works in the background worker used for uploads', async () => {
    const text = await extractDocumentTextInWorker(fixture('zh-slides.pptx'), '.pptx')
    expect(text).toContain('差旅住宿标准')
  })
})

describe('extractDocumentText: Excel', () => {
  // 读 .xlsx 靠 exceljs → unzipper。unzipper 是用 package.json 的 overrides 强制升级的（修 Zip Slip 漏洞），
  // 这条测试保证升级后 Excel 仍能正常解析
  it('reads every sheet and cell, including Chinese', async () => {
    const os = await import('node:os')
    const fs = await import('node:fs')
    const ExcelJS = (await import('exceljs')).default
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xlsx-'))
    const file = path.join(dir, '报销标准.xlsx')
    const wb = new ExcelJS.Workbook()
    const sheet = wb.addWorksheet('住宿标准')
    sheet.addRow(['城市', '每晚上限'])
    sheet.addRow(['上海', '600 元'])
    wb.addWorksheet('补助').addRow(['出差补助', '每天 100 元'])
    await wb.xlsx.writeFile(file)
    try {
      const text = await extractDocumentText(file, '.xlsx')
      expect(text).toContain('[工作表: 住宿标准]')
      expect(text).toMatch(/上海\s+600 元/)
      expect(text).toContain('[工作表: 补助]')
      expect(text).toMatch(/出差补助\s+每天 100 元/)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
