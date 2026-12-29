/** 实验共用的打印和计时小工具 */
import { performance } from 'node:perf_hooks'

const color = process.stdout.isTTY && !process.env.NO_COLOR
const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s)

export const title = s => console.log(`\n${paint('1;34', `■ ${s}`)}`)
export const say = (...a) => console.log('  ', ...a)
export const good = s => console.log('  ', paint('32', `✓ ${s}`))
export const bad = s => console.log('  ', paint('31', `✗ ${s}`))
export const think = s => console.log('  ', paint('33', `想一想：${s}`))

/** 实验里的结论都用它检查：不成立就报错退出，保证教程写的和实际跑出来的一致 */
export function check(ok, what) {
  if (!ok) { bad(what); process.exitCode = 1; throw new Error(`实验结论不成立：${what}`) }
  good(what)
}

export async function timed(fn) {
  const t = performance.now()
  const value = await fn()
  return { value, ms: performance.now() - t }
}
export const ms = n => `${n.toFixed(n < 10 ? 2 : 0)} 毫秒`
export const sleep = n => new Promise(r => setTimeout(r, n))
