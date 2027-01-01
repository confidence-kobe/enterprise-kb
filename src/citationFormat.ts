/**
 * 把回答里写得不规范的出处改成统一格式 `文件名:行号`。
 *
 * 点击出处看原文、核对数字、依据是否过时，都靠这个格式识别出处。系统提示词要求模型这么写，但真实模型常常写成
 * 来源：请假制度.md:17、【报销制度.md】:12、《入职指南.md:13》、【报销制度.md】文件第 19 行，少了反引号，这些功能就都不生效。
 * 实测 qwen2.5:7b 答对的题里，写对格式的不到五分之一。所以回答完成后、保存之前，由程序统一一次。
 */

import { UPLOAD_EXTS } from './fileTypes.js'

const EXT = [...UPLOAD_EXTS].map(e => e.slice(1)).sort((a, b) => b.length - a.length).join('|')
/** 名字后面的行号：":17"、"：17-20"、"第 19 行"、"文件第19行" */
const LINE = String.raw`(?:\s*[:：]\s*(?:第\s*)?|\s*(?:文件|文档)?的?\s*第\s*(?=\d+\s*(?:[-–至到]\s*\d+\s*)?行))(\d+)(?:\s*[-–至到]\s*(\d+))?(?!\d|\.\d)(?:\s*行起?)?`
/** 文件名里不会出现、可以当作边界的字符 */
const STOP = String.raw`\s\x60【】《》「」“”"'，。；、：:（）()\[\]|*<>\u0000`
/** 名字最长 120 字，并且只从边界处开始找，避免很长的文字让正则反复回头 */
const BRACKETED = new RegExp(String.raw`[【《]\s*([^【】《》\n\x60]{1,120}?\.(?:${EXT}))\s*(?:[】》]${LINE}|${LINE}\s*[】》])`, 'gi')
const BARE = new RegExp(String.raw`(?<![^${STOP}])([^${STOP}]{1,120}\.(?:${EXT}))${LINE}`, 'gi')
const LEAD = /^(?:请)?(?:根据|依据|参考|参见|详见|来源于|来源|来自|出自|引自|见)+/

const ref = (name: string, from: string, to?: string) => `\`${name}:${from}${to ? `-${to}` : ''}\``

/** knownNames 是知识库里的文件名。文件名里有空格，或者前面直接连着别的字时，靠它找准名字从哪里开始 */
export function normalizeCitations(answer: string, knownNames: string[] = []): string {
  const names = [...new Set(knownNames)].filter(n => answer.includes(n)).sort((a, b) => b.length - a.length)
  const known = names.length
    ? new RegExp(`(${names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})${LINE}`, 'g')
    : null
  // 代码块、行内代码、网址保持原样，只处理它们之间的文字
  return answer.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`|https?:\/\/[^\s）)】》]+)/).map((part, i) => {
    if (i % 2) return part
    const kept: string[] = []
    const keep = (text: string) => `\u0000${kept.push(text) - 1}\u0000`
    let out = part.replace(BRACKETED, (_m, name: string, a1?: string, a2?: string, b1?: string, b2?: string) =>
      keep(ref(name, (a1 ?? b1)!, a2 ?? b2)))
    if (known) out = out.replace(known, (_m, name: string, a: string, b?: string) => keep(ref(name, a, b)))
    out = out.replace(BARE, (_m, name: string, a: string, b?: string) => {
      const lead = name.match(LEAD)?.[0] ?? ''
      return lead + keep(ref(name.slice(lead.length), a, b))
    })
    return out.replace(/\u0000(\d+)\u0000/g, (_m, n: string) => kept[Number(n)])
  }).join('')
}
