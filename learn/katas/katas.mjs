/**
 * 编程练习：十四个小函数，每个 5 到 15 行。先复制一份，在自己那份里写，以后更新教程不会冲突：
 *
 *   cp learn/katas/katas.mjs learn/katas/mine.mjs
 *   node learn/katas/check.mjs        看进度，以及第一个没过的错在哪
 *   node learn/katas/check.mjs 7      只看第 7 题
 *
 * 做法：先只看说明写一遍，过不了再看报错，还过不了再回看那一章。写完和 answers.mjs 比一比。
 * 想重来：再复制一次就行。mine.mjs 不会被提交到 Git。
 */
const todo = () => { throw new Error('还没写') }

/**
 * 1. 限量并发（第 1、7 章）
 * 对每一项执行异步函数 fn，同时进行的不超过 limit 个。返回结果数组，顺序和 items 一致。
 * 用在哪：给 500 份文档生成向量，又不能一下子把对方的接口打垮。
 */
export async function mapLimit(items, limit, fn) { todo() }

/**
 * 2. 检查外来数据（第 2 章）
 * body 可能是任何东西。合格就返回 { question, conversationId }，不合格就抛出 Error，信息是给用户看的中文。
 *   question        必填，去掉首尾空白以后是 1 到 2000 个字
 *   conversationId  可以没有（返回 null），有的话必须是正整数
 * 多余的字段不要带出来。
 */
export function parseAsk(body) { todo() }

/**
 * 3. 看得见的知识库（第 4、5 章）
 * 返回一条 SQL，列出用户能看到的知识库，每行 { id, name, docs }，按 id 排序。参数用 @me 表示当前用户的编号。
 *   kbs(id, name, owner_id, is_public)　members(kb_id, user_id)　docs(id, kb_id)
 * 能看到：自己的、加入了的、公开的。没有文档的库 docs 是 0。
 */
export function visibleKbsSql() { todo() }

/**
 * 4. 限速（第 5 章）
 * 返回一个函数 allow(key, now)：同一个 key 在 windowMs 毫秒内最多通过 max 次，返回 true 或 false。
 * now 是当前时间（毫秒），由外面传进来，这样测试不用真的等。
 * 另外给它一个 allow.size()，返回现在记着多少个 key。过期的要清掉，不能只增不减（第 18 章）。
 */
export function rateLimiter(max, windowMs) { todo() }

/**
 * 5. 安全拼路径（第 6 章）
 * 把用户给的相对路径接到 root 后面，返回绝对路径。跑到 root 外面的，抛出错误。
 * 只需要处理路径文字，不用管软链接。
 */
export function safeJoin(root, userPath) { todo() }

/**
 * 6. 聪明地重试（第 9 章）
 * 执行 fn，失败了就等一会儿再试，最多一共 times 次。成功就返回结果，用完次数就抛出最后一次的错误。
 *   只有 err.status 是 429、500 以上，或者没有 status（网络断了）时才重试，其他的立刻抛出
 *   第 n 次失败以后，等待 0 到 base * 2 ** (n - 1) 毫秒之间的一个随机时间。等待用传进来的 sleep(毫秒)
 */
export async function retry(fn, { times = 3, base = 500, sleep }) { todo() }

/**
 * 7. 解析流式回答（第 9 章）
 * 返回一个函数 feed(bytes)。每次喂进一块 Uint8Array，凑齐一条就调用 onData(解析好的对象)。
 * 一条的格式是 data: {JSON}，后面跟一个空行。遇到 data: [DONE] 跳过，冒号开头的保活行也跳过。
 * 网络可能在任何地方切断，包括一个汉字的中间。
 */
export function sseParser(onData) { todo() }

/**
 * 8. 三字索引（第 11 章）
 * docs 是 [{ id, text }]。返回一个函数 search(word)，给出包含 word 的文档 id，从小到大。
 * 要求：先用三个字一组的倒排表找候选，再确认真的包含。word 不足三个字时，才逐篇查找。
 * 另外给它一个 search.scanned，表示上一次搜索真正翻看了几篇全文，用来证明索引有用。
 */
export function trigramIndex(docs) { todo() }

/**
 * 9. 找意思最近的（第 12 章）
 * items 是 [{ id, vector }]。用余弦相似度找出最接近 query 的 k 个，返回 [{ id, score }]，最像的在前。
 * 全是 0 的向量没有方向，相似度算 0，不能得到 NaN。
 */
export function nearest(query, items, k) { todo() }

/**
 * 10. 执行工具（第 13、22 章）
 * calls 是 [{ id, name, args }]，args 是 JSON 文字。tools 是 { 名字: 异步函数 }。
 * 所有工具同时执行，返回 [{ role: 'tool', tool_call_id, content }]，顺序和 calls 一致，content 必须是文字。
 * 工具不存在、参数不是合法 JSON、执行出错，都变成一句以"错误："开头的话，不能影响其他工具。
 */
export async function runTools(calls, tools) { todo() }

/**
 * 11. 裁剪对话（第 14 章）
 * messages 的第一条是 system，后面是一轮一轮的对话，每轮从 user 开始，中间可能有 assistant 和 tool。
 * 总字数（所有 content 的长度相加）超过 maxChars 时，从最早的一轮开始整轮丢掉。
 * system 和最后一轮永远保留，哪怕它们自己就超了。不要改动传进来的数组。
 */
export function trimHistory(messages, maxChars) { todo() }

/**
 * 12. 核对引文（第 15 章）
 * 找出回答里用「」引用、原文里却没有的话，返回它们组成的数组。
 * 原文可能在句子中间换行或者有空格，比较时忽略所有空白。
 */
export function fakeQuotes(answer, source) { todo() }

/**
 * 13. 最小的 MCP 服务（第 16 章）
 * 处理一条 JSON-RPC 消息，返回要回复的对象。tools 是 { 名字: { description, run } }。
 *   没有 id 的是通知，不回复，返回 null
 *   tools/list                          result 是 { tools: [{ name, description }] }
 *   tools/call，params { name, arguments }   result 是 { content: [{ type: 'text', text }] }
 *   工具执行出错                         仍然是 result，多一个 isError: true，text 是错误信息
 *   没有这个工具                         error，code 是 -32602
 *   没有这个方法                         error，code 是 -32601
 */
export async function handleRpc(message, tools) { todo() }

/**
 * 14. 自动转义的模板（第 17 章）
 * 这样用：html`<li>${name}</li>`，返回一个对象，对它 String() 得到网页文字。
 * 插进去的文字一律转义 & < > " '。但是插进去的如果本身就是 html`…` 的结果，就不再转义，这样才能一层套一层。
 * 插入数组时，每一项按上面的规则处理，再直接连起来。
 */
export function html(strings, ...values) { todo() }
