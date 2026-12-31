/**
 * 第 20 章实验二：你来审一份 AI 写的代码。
 *
 *   node learn/labs/20b-review.mjs             先看它自带的测试，然后自己去找问题
 *   node learn/labs/20b-review.mjs --reveal    找完了再揭晓，每个问题都真的攻击一次
 *   node learn/labs/20b-review.mjs --fixed     改好 share-links.mjs 之后，用它验收
 */
import Database from 'better-sqlite3'
import { check, say, think, title } from './lib.mjs'
import { createShare, initShares, openShare, revokeShare } from './review/share-links.mjs'

/** 每次都从干净的数据开始：小明有一份工资表，小红有一份普通文档 */
function fresh() {
  const db = new Database(':memory:')
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE docs(id INTEGER PRIMARY KEY, user_id INTEGER, name TEXT, text TEXT);
    INSERT INTO users VALUES (1, '小明'), (2, '小红'); INSERT INTO docs VALUES (1, 1, '工资表.md', '小明 30000 元'), (2, 2, '菜谱.md', '番茄炒蛋')`)
  initShares(db)
  return { db, ming: { id: 1 }, hong: { id: 2 } }
}

title('合并请求：新增文档分享链接')
say('说明：用户可以为自己的文档生成链接，支持有效期、次数上限和撤销。已做 HTML 转义，测试全部通过。')
{
  const { db, ming } = fresh(), { token } = createShare(db, ming, { docId: 1, maxViews: 2 })
  check((await openShare(db, token)).html.includes('30000'), '能打开分享的文档')
  await openShare(db, token)
  check((await openShare(db, token)).status === 410, '超过次数就打不开')
  check(revokeShare(db, ming, token).ok && (await openShare(db, token)).status === 404, '撤销后打不开')
  db.prepare('INSERT INTO docs VALUES (3, 1, ?, ?)').run('测试.md', '<script>alert(1)</script>')
  check(!(await openShare(db, createShare(db, ming, { docId: 3 }).token)).html.includes('<script>'), '内容里的脚本被转义')
}

if (!process.argv.includes('--reveal') && !process.argv.includes('--fixed')) {
  title('你批准合并吗？')
  say('打开 learn/labs/review/share-links.mjs，不到 70 行，里面有 6 个真问题。')
  say('给自己 20 分钟，每个写一句：谁，做什么，会得到什么。然后运行：')
  say('node learn/labs/20b-review.mjs --reveal')
  process.exit(0)
}

/** 六次攻击。得手就返回一句战报，没得手返回 false */
const attacks = [
  ['小红分享了小明的工资表', 'createShare 只查了文档在不在，没查是不是她的（第 5 章）', async () => {
    const { db, hong } = fresh(), { token } = createShare(db, hong, { docId: 1 })
    return (await openShare(db, token)).html.includes('30000') && '小红拿到了：小明 30000 元'
  }],
  ['没人给我链接，我自己算出来了', '看起来像乱码，其实只是编号换了个写法。应该用 randomBytes', async () => {
    const { db, ming } = fresh(); createShare(db, ming, { docId: 1 })
    const guess = Buffer.from('share:1').toString('base64url')
    return (await openShare(db, guess)).status === 200 && `猜中：${guess}`
  }],
  ['昨天就该过期的链接，今天还能打开', '日期文字和数字比较，结果永远是 false。没有报错，只是这道检查等于不存在', async () => {
    const { db, ming } = fresh(), { token, expiresAt } = createShare(db, ming, { docId: 1, hours: -24 })
    return (await openShare(db, token)).status === 200 && `"${String(expiresAt).slice(0, 10)}…" < ${Date.now()} 的结果是 ${expiresAt < Date.now()}`
  }],
  ['限 1 次的链接，十个人同时点', '检查和加 1 之间隔着一个 await，大家一起挤了进来（第 4 章）', async () => {
    const { db, ming } = fresh(), { token } = createShare(db, ming, { docId: 1, maxViews: 1 })
    const all = await Promise.all(Array.from({ length: 10 }, () => openShare(db, token, { audit: () => new Promise(r => setTimeout(r, 5)) }))), n = all.filter(r => r.status === 200).length
    return n > 1 && `${n} 个人都打开了`
  }],
  ['把脚本藏进文件名', '内容转义了，标题忘了。说明里那句"已做转义"让人放松了警惕（第 17 章）', async () => {
    const { db, ming } = fresh(); db.prepare('UPDATE docs SET name = ? WHERE id = 1').run('<img src=x onerror=alert(1)>')
    return (await openShare(db, createShare(db, ming, { docId: 1 }).token)).html.includes('<img') && '<img src=x onerror=…> 原样进了网页'
  }],
  ['显示"链接已撤销"，其实没有', '一行都没删掉，也报告成功。应该检查返回的 changes', async () => {
    const { db, ming, hong } = fresh(), { token } = createShare(db, ming, { docId: 1 }), r = revokeShare(db, hong, token)
    return r.ok && (await openShare(db, token)).status === 200 && `返回"${r.message}"，链接照样能打开`
  }],
]
const fixed = process.argv.includes('--fixed')
title(fixed ? '你修好了吗？再攻击一遍' : '揭晓')
let left = 0
for (const [name, why, attack] of attacks) {
  const hit = await attack().catch(() => false)          // 直接报错拒绝，也算挡住了
  if (hit) left++
  if (fixed) say(`${hit ? '✗ 还能攻击' : '✓ 挡住了　'}　${name}`)
  else { say(''); say(`${name}　→　${hit}`); say(`　　${why}`) }
}
if (fixed && left) { say(`还剩 ${left} 个，继续`); process.exitCode = 1 }
else if (fixed) check(true, '六个都修好了，而且原来的功能没有坏')
else {
  check(left === 6, '六个都是真的。自带的四条测试，一个也没有发现')
  think('哪几个走一遍正常流程就能发现？哪几个只有"故意使坏"才会现身？')
}
