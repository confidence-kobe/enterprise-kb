/**
 * 第 2 章实验：让编译器替你想全所有情况。
 * 运行：npx tsx learn/labs/02-types.ts
 * 类型检查：npx tsc --noEmit --ignoreConfig --strict --skipLibCheck --target es2022 --module nodenext learn/labs/02-types.ts
 */

// 和项目 src/tools.ts 里的 QAEvent 同一种写法：用 type 字段区分几种不同的形状
type QAEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; name: string; input: unknown }
  | { type: 'error'; message: string }
// 练习：取消下一行的注释，再跑一次类型检查，看编译器指出哪里漏处理了
// | { type: 'done'; turns: number }

function describe(e: QAEvent): string {
  switch (e.type) {
    case 'text': return `文字：${e.text}`              // 在这个分支里，编译器知道 e 一定有 text
    case 'tool_call': return `调用工具：${e.name}`
    case 'error': return `出错：${e.message}`
    default: {
      const missed: never = e                           // 前面漏了一种，这里就编译不过
      return missed
    }
  }
}

console.log(describe({ type: 'tool_call', name: 'SearchDocs', input: { query: '年假' } }))

// unknown 和 any 的区别：外面来的数据先当 unknown，检查过才能用
function readQuestion(body: unknown): string {
  if (typeof body === 'object' && body !== null && 'question' in body && typeof body.question === 'string') {
    return body.question.trim()
  }
  throw new Error('question 必须是文字')
}

console.log(readQuestion({ question: ' 年假有几天？ ' }))
try { readQuestion({ question: 42 }) } catch (err) { console.log('拦住了：', (err as Error).message) }

// 类型只活在编译期：运行时它不存在，拦不住真实的坏数据
const lie = JSON.parse('{"question": 42}') as { question: string }
console.log('编译器以为是 string，实际是', typeof lie.question)
