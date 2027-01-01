import { describe, expect, it } from 'vitest'
import { questionKeywords } from '../src/questionTerms.js'

describe('questionKeywords', () => {
  it('去掉问法用词和标点，长片段拆成二字词', () => {
    expect(questionKeywords('年假补贴怎么算？')).toEqual(['年假补贴', '年假', '假补', '补贴'])
    expect(questionKeywords('请问出差住宿标准是多少？')).toEqual(['出差住宿', '出差', '差住', '住宿'])
  })

  it('短片段原样保留，"有没有"不会被拆成"有"', () => {
    expect(questionKeywords('公司有没有班车？')).toEqual(['班车'])
  })

  it('英文和数字也能当关键词，最多 24 个', () => {
    expect(questionKeywords('VPN 怎么连？')).toEqual(['vpn'])
    expect(questionKeywords('How many days of leave')).toEqual(['how', 'many', 'days', 'of', 'leave'])
    expect(questionKeywords('iPhone手机丢了')).toEqual(['iphone', '手机丢'])
    expect(questionKeywords('一二三四五六七八九十甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未').length).toBeLessThanOrEqual(24)
  })

  it('只剩问法用词时没有关键词', () => {
    expect(questionKeywords('怎么办？')).toEqual([])
  })
})
