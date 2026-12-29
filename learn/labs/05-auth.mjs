/** 第 5 章实验：亲手造一个 JWT，再亲手攻击它。运行：node learn/labs/05-auth.mjs */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { check, ms, say, think, timed, title } from './lib.mjs'

const SECRET = randomBytes(32).toString('hex')
const b64 = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url')
const hmac = (data, secret) => createHmac('sha256', secret).update(data).digest('base64url')

function sign(payload, secret) {
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}`
  return `${head}.${hmac(head, secret)}`
}
function verify(token, secret) {
  const [h, p, s] = token.split('.')
  const want = Buffer.from(hmac(`${h}.${p}`, secret)), got = Buffer.from(s ?? '')
  if (want.length !== got.length || !timingSafeEqual(want, got)) throw new Error('签名不对')
  const payload = JSON.parse(Buffer.from(p, 'base64url'))
  if (payload.exp && payload.exp < Date.now() / 1000) throw new Error('已过期')
  return payload
}

title('一、JWT 是三段文字，中间那段谁都能读')
const token = sign({ userId: 7, role: 'user', tv: 0, exp: Math.floor(Date.now() / 1000) + 3600 }, SECRET)
say(token)
say('不用密钥就能看到内容：', Buffer.from(token.split('.')[1], 'base64url').toString())
check(jwt.verify(token, SECRET).userId === 7, '自己写的 JWT，正式的 jsonwebtoken 库也认')

title('二、把自己改成管理员，行不行？')
const [h, p, s] = token.split('.')
const forged = [h, b64({ ...JSON.parse(Buffer.from(p, 'base64url')), role: 'admin' }), s].join('.')
let refused = ''
try { verify(forged, SECRET) } catch (e) { refused = e.message }
check(refused === '签名不对', '内容能读、能改，但改了之后签名对不上')

title('三、改密码以后，旧令牌怎么作废？')
const user = { id: 7, token_version: 0 }
const login = t => verify(t, SECRET).tv === user.token_version
const beforeChange = login(token)
user.token_version++                                    // 改密码时版本号加一
check(beforeChange && !login(token), '签名仍然有效，但版本号对不上，立即失效')

title('四、密码要用慢的哈希，密钥要用快的')
const hash = await bcrypt.hash('Admin@123', 10)
const slow = await timed(() => bcrypt.compare('Admin@123', hash))
const fast = await timed(() => createHash('sha256').update('ekb_xxx').digest('hex'))
say(`bcrypt 比对一次 ${ms(slow.ms)}，SHA-256 算一次 ${ms(fast.ms)}`)
check(slow.ms > fast.ms * 20, 'bcrypt 故意慢，让偷到数据库的人猜不动密码')
say('同一个密码哈希两次：', (await bcrypt.hash('a', 10)).slice(0, 29), '≠', (await bcrypt.hash('a', 10)).slice(0, 29), '（随机盐不同）')

title('五、用时间差试探用户名')
const naive = async name => name === 'admin' ? bcrypt.compare('猜的密码', hash) : false
const a = (await timed(() => naive('admin'))).ms, b = (await timed(() => naive('nobody'))).ms
const dummy = await bcrypt.hash('随便', 10)
const c = (await timed(() => bcrypt.compare('猜的密码', dummy))).ms
say(`存在的用户 ${ms(a)}，不存在的用户 ${ms(b)}：一秒钟就分得出来`)
say(`不存在时也拿假哈希比一次：${ms(c)}，分不出来了`)
check(a > b * 20 && c > a / 5, '项目里的 DUMMY_HASH 就是干这个的')
think('接口密钥为什么可以用 SHA-256？提示：它是 192 位随机数，不是人想出来的。')
