/** 第 6 章实验二：不用解析库，亲手拆开 Word 和 PDF，再认一张照片。运行：npx tsx learn/labs/06b-parse-files.mjs */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'
import { extractDocumentText } from '../../src/documentText.ts'
import { cleanOcrText, isScannedPageText, ocrDocument } from '../../src/ocr.ts'
import { check, ms, say, think, timed, title } from './lib.mjs'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-parse-'))
const fixture = name => fileURLToPath(new URL(`../../test/fixtures/${name}`, import.meta.url))

// ── zip：文件一个接一个地排着，最后有一张目录 ──
function unzip(buf) {
  const files = {}, end = buf.lastIndexOf(Buffer.from('PK\x05\x06'))            // 从末尾找"目录在哪"
  let at = buf.readUInt32LE(end + 16)
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), nameLen = buf.readUInt16LE(at + 28), start = buf.readUInt32LE(at + 42)
    const name = buf.toString('utf-8', at + 46, at + 46 + nameLen)
    const data = start + 30 + buf.readUInt16LE(start + 26) + buf.readUInt16LE(start + 28)
    const raw = buf.subarray(data, data + size)
    files[name] = method === 8 ? zlib.inflateRawSync(raw) : raw                 // 8 表示压缩过
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32)
  }
  return files
}
const unescapeXml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')

title('一、Office 文件其实是一个 zip')
const pptx = unzip(fs.readFileSync(fixture('zh-slides.pptx')))
say(`zh-slides.pptx 里有 ${Object.keys(pptx).length} 个文件，例如：${Object.keys(pptx).filter(n => /slides\/slide|\[Content/.test(n)).slice(0, 3).join('  ')}`)
const slide = pptx['ppt/slides/slide1.xml'].toString('utf-8')
say(`第一页的原始内容：${slide.slice(slide.indexOf('<a:t>') - 40, slide.indexOf('<a:t>') + 40)}`)
const mine = Object.keys(pptx).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort()
  .map(n => [...pptx[n].toString('utf-8').matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => unescapeXml(m[1])).join(' ')).join('\n')
say(`亲手取出的文字：${mine.replace(/\n/g, ' ／ ').slice(0, 70)}`)
const official = await extractDocumentText(fixture('zh-slides.pptx'), '.pptx')
const squash = s => s.replace(/\s/g, '')
check(squash(mine).length > 10 && squash(official).includes(squash(mine.split('\n')[0]).slice(0, 10)), '和项目用的解析库取出了同样的文字。所谓"解析"，就是找到标签，拿走里面的字')

title('二、PDF 记的是"在哪个坐标画什么字"')
/** 手写一个最小的 PDF：一张三行两列的表，按"先左列、后右列"的顺序画，很多真实的 PDF 就是这样 */
function makePdf(items) {
  const draw = items.map(([x, y, s]) => `BT /F1 12 Tf ${x} ${y} Td (${s}) Tj ET`).join('\n')
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${draw.length}>>stream\n${draw}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
  let out = '%PDF-1.4\n'; const at = []
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = out.length
  return `${out}xref\n0 6\n0000000000 65535 f \n${at.map(a => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`
}
const cells = [[40, 160, 'City'], [40, 130, 'Shanghai'], [40, 100, 'Chengdu'], [220, 160, 'Limit'], [220, 130, '600'], [220, 100, '450']]
const pdf = path.join(dir, 'table.pdf')
fs.writeFileSync(pdf, makePdf(cells))
const source = fs.readFileSync(pdf, 'latin1')
say(`文件里写的是：${source.match(/BT.*Shanghai.*ET/)[0]}`)
const pieces = [...source.matchAll(/([\d.]+) ([\d.]+) Td \(([^)]*)\) Tj/g)].map(m => ({ x: +m[1], y: +m[2], s: m[3] }))
const naive = pieces.map(p => p.s).join(' ')
say(`按出现的先后读：${naive}`)
const rows = Object.values(Object.groupBy(pieces, p => -p.y)).map(r => r.sort((a, b) => a.x - b.x).map(p => p.s).join(' '))
say(`按坐标重新排列：${rows.join(' ／ ')}`)
say(`项目用的解析库：${(await extractDocumentText(pdf, '.pdf')).trim().replace(/\s*\n\s*/g, ' ／ ')}`)
check(naive.includes('Shanghai Chengdu') && rows.includes('Shanghai 600'), '直接读，城市和金额就对不上了。表格关系没有存在文件里，只能从坐标猜')

title('三、扫描件：一个字都没有，只有像素')
const scanned = fixture('zh-scanned.png')
check(isScannedPageText('') && isScannedPageText(' 1 ') && !isScannedPageText('一线城市住宿每晚上限 600 元，超出部分由个人承担。'), '取出的文字太少，就判断为扫描页，送去识别')
say(`识别引擎常给出这样的结果：住 宿 标 准 为 每 晚 450 元  →  清理后：${cleanOcrText('住 宿 标 准 为 每 晚 450 元')}`)
const { value: [text], ms: cost } = await timed(() => ocrDocument(scanned, 'image'))
say(`真的认一张照片，用了 ${ms(cost)}：${text.replace(/\n+/g, ' ／ ').slice(0, 80)}`)
check(text.includes('住宿标准'), '照片变成了可以搜索的文字，全程在本机完成')
think('只是一张图就要这么久，一份 100 页的扫描件呢？所以 OCR 必须放到后台排队（第 7 章）。')
fs.rmSync(dir, { recursive: true })
