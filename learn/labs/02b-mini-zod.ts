/**
 * 第 2 章实验二：写一个迷你 zod，一份规则同时得到三样东西。
 * 运行：npx tsx learn/labs/02b-mini-zod.ts
 */
import { z } from 'zod'
import { check, say, think, title } from './lib.mjs'

/** 一条规则：会检查数据（parse），会描述自己（json），还记得自己产出什么类型（T） */
interface Schema<T> { parse(value: unknown, path?: string): T; json: Record<string, unknown>; optional?: true }
/** 从规则里把类型"取出来"。infer 的意思是：你去看看 T 是什么，然后告诉我 */
type Infer<S> = S extends Schema<infer T> ? T : never

const fail = (path: string, want: string, got: unknown): never => { throw new Error(`${path || '参数'} 必须是${want}，收到的是 ${JSON.stringify(got) ?? '空'}`) }

const text = (description: string): Schema<string> => ({
  json: { type: 'string', description },
  parse: (v, path = '') => typeof v === 'string' && v.trim() ? v : fail(path, '非空文字', v),
})
const integer = (description: string, min: number, max: number): Schema<number> => ({
  json: { type: 'integer', minimum: min, maximum: max, description },
  parse: (v, path = '') => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : fail(path, ` ${min} 到 ${max} 的整数`, v),
})
const optional = <T>(s: Schema<T>): Schema<T | undefined> => ({ json: s.json, optional: true, parse: (v, path) => v === undefined ? undefined : s.parse(v, path) })
const object = <S extends Record<string, Schema<unknown>>>(shape: S): Schema<{ [K in keyof S]: Infer<S[K]> }> => ({
  json: {
    type: 'object',
    properties: Object.fromEntries(Object.entries(shape).map(([k, s]) => [k, s.json])),
    required: Object.keys(shape).filter(k => !shape[k].optional),
  },
  parse(v, path = '') {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return fail(path, '对象', v)
    // 只抄规则里写过的字段。多出来的一律丢掉，这一点在第 5 章会救你一命
    return Object.fromEntries(Object.entries(shape).map(([k, s]) => [k, s.parse((v as Record<string, unknown>)[k], path ? `${path}.${k}` : k)])) as { [K in keyof S]: Infer<S[K]> }
  },
})

// ═══ 规则只写这一遍 ═══
const SearchParams = object({ query: text('检索关键词'), limit: optional(integer('最多返回几条', 1, 20)) })

title('一、第一样：编译时的类型，不用再手写 interface')
type SearchParams = Infer<typeof SearchParams>                   // 把鼠标放上去：{ query: string; limit: number | undefined }
function search(p: SearchParams): string { return `搜「${p.query.trim()}」，最多 ${(p.limit ?? 5).toFixed(0)} 条` }
say(search(SearchParams.parse({ query: '年假' })))
say('编译器知道 query 有 trim()、limit 有 toFixed()。写成 p.qurey，编译就过不去')

title('二、第二样：运行时的检查，专治外面来的数据')
const bad = [{ query: 42 }, { query: '年假', limit: '5' }, { query: '年假', limit: 1000 }, null]
const messages = bad.map(input => { try { SearchParams.parse(input); return '放行了' } catch (err) { return (err as Error).message } })
bad.forEach((input, i) => say(`${JSON.stringify(input).padEnd(30)} → ${messages[i]}`))
check(messages.every(m => m.includes('必须是')), '四份坏数据全部拦下，而且说清了哪个字段、该是什么、收到了什么')
const extra = SearchParams.parse({ query: '年假', isAdmin: true })
check(!('isAdmin' in extra), '多塞进来的 isAdmin 被丢掉了')

title('三、第三样：给大模型看的参数说明')
say(JSON.stringify(SearchParams.json))
check(JSON.stringify(SearchParams.json.required) === '["query"]', '第 13 章里工具的 parameters 就是它，不用再手写一份')

title('四、和真正的 zod 比一比')
const Real = z.object({ query: z.string().trim().min(1).describe('检索关键词'), limit: z.number().int().min(1).max(20).optional().describe('最多返回几条') })
say(JSON.stringify(z.toJSONSchema(Real)))
check(bad.every(input => !Real.safeParse(input).success) && Real.safeParse({ query: '年假' }).success, '同样的数据，两边的判断完全一致')
think('如果类型、检查、说明分开写三份，改了一处忘了另外两处，谁会告诉你？')
