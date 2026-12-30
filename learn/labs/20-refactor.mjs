/** 第 20 章实验：没有测试的老代码，怎样放心地重构。运行：node learn/labs/20-refactor.mjs */
import { check, say, think, title } from './lib.mjs'

// ═══ 祖传代码：没人敢动，也没有文档 ═══
function approverOld(amount, type, isManager, hasInvoice) {
  var r = ''
  if (hasInvoice == false) { if (amount > 100) { return '退回' } else { r = '部门负责人' } }
  if (type == '招待') { if (amount >= 1000) { r = '总经理' } else { r = '部门负责人' } if (isManager) { r = '总经理' } }
  else {
    if (amount < 1000) { r = '部门负责人' }
    else { if (amount <= 5000) { r = '财务经理' } else { r = '总经理' } }
    if (isManager && r == '部门负责人') { r = '财务经理' }
  }
  return r
}

// ═══ 你重写的版本：漂亮多了 ═══
function approverNew(amount, type, isManager, hasInvoice) {
  if (!hasInvoice && amount >= 100) return '退回'
  if (type === '招待') return isManager || amount >= 1000 ? '总经理' : '部门负责人'
  if (amount > 5000) return '总经理'
  return amount > 1000 || isManager ? '财务经理' : '部门负责人'
}

title('一、手工试几个，都对')
const byHand = [[500, '差旅', false, true], [3000, '差旅', false, true], [8000, '差旅', false, true], [2000, '招待', false, true], [500, '差旅', true, true], [300, '差旅', false, false]]
byHand.forEach(a => say(`${JSON.stringify(a).padEnd(26)} 旧：${approverOld(...a)}　新：${approverNew(...a)}`))
check(byHand.every(a => approverOld(...a) === approverNew(...a)), '六个例子全部一致。很多人到这里就提交了')

title('二、让程序替你试：新旧两版，喂同样的几千组输入')
/** 不用知道"正确答案"是什么，旧代码的行为就是标准。金额专挑边界附近的 */
const amounts = [0, 100, 1000, 5000].flatMap(n => [n - 1, n - 0.01, n, n + 0.01, n + 1]).concat(Array.from({ length: 300 }, (_, i) => i * 37))
const cases = amounts.flatMap(a => ['差旅', '招待', '办公', ''].flatMap(t => [true, false].flatMap(m => [true, false].map(i => [a, t, m, i]))))
const compare = fresh => cases.filter(c => approverOld(...c) !== fresh(...c))
const diff = compare(approverNew)
say(`试了 ${cases.length} 组，有 ${diff.length} 组不一样：`)
const boundaries = [...new Set(diff.map(c => c[0]))]
for (const b of boundaries) { const c = diff.find(x => x[0] === b); say(`${JSON.stringify(c)}　旧：${approverOld(...c)}　新：${approverNew(...c)}`) }
check(boundaries.join() === '100,1000', '两处都错在边界：正好 100 元、正好 1000 元。一个等号的差别')

title('三、改好，再比一遍')
const approverFixed = (amount, type, isManager, hasInvoice) => {
  if (!hasInvoice && amount > 100) return '退回'
  if (type === '招待') return isManager || amount >= 1000 ? '总经理' : '部门负责人'
  if (amount > 5000) return '总经理'
  return amount >= 1000 || isManager ? '财务经理' : '部门负责人'
}
check(compare(approverFixed).length === 0, `${cases.length} 组全部一致，现在可以放心删掉旧代码了`)

title('四、重构时发现了旧代码的 bug，怎么办')
say(`金额填成 -500：旧代码说「${approverOld(-500, '差旅', false, true)}」。显然应该拒绝，但是……`)
check(approverFixed(-500, '差旅', false, true) === approverOld(-500, '差旅', false, true), '这次先原样保留，记下来，下一次提交单独修。混在一起，出了问题就分不清是谁造成的')
think('如果旧代码会读数据库、发邮件，没法喂几千组输入，你会先做什么？')
