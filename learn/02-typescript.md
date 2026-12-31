# 第 2 章　TypeScript

> **学完你能**：读懂项目里的类型标注，用类型把"漏处理一种情况"变成编译错误，并且知道类型保护不了什么。
> **实验**：`npx tsx learn/labs/02-types.ts`、`npx tsx learn/labs/02b-mini-zod.ts`

## 问题：改了一处，怎么知道哪里会坏

JavaScript 允许你写 `user.nmae`，运行到那一行才发现是 `undefined`。项目有一万五千多行，没人记得住每个对象长什么样。TypeScript 让你把"它长什么样"写下来，编译器替你检查所有用到它的地方。

**类型是写给编译器看的说明书，编译完就消失了。** 运行的仍然是普通的 JavaScript。

## 四样东西，够你读懂整个项目

**1. 描述形状：`interface`**

```ts
export interface DocumentChunk {
  content: string
  startLine: number
  endLine: number
  heading: string | null      // 要么是文字，要么是空，用之前必须先判断
}
```

**2. 几选一：联合类型。** 这是项目里最值得学的一招，来自 `src/tools.ts`：

```ts
export type QAEvent =
  | { type: 'text';        text: string }
  | { type: 'tool_call';   name: string; input: unknown }
  | { type: 'tool_result'; name: string; output: string; isError: boolean }
  | { type: 'error';       message: string }
```

写了 `if (e.type === 'text')` 之后，编译器就知道里面一定有 `e.text`，一定没有 `e.name`。这叫**收窄**。

**3. 先当陌生人：`unknown`。** 外面来的数据（请求内容、模型给的工具参数）先标成 `unknown`，检查过才能用。`any` 则是"别管我"，等于关掉检查。

**4. 泛型：把类型当参数。** `src/runInWorker.ts` 的 `runInWorker<T>(…): Promise<T>` 意思是：你告诉我任务会产出什么类型，我就保证还给你什么类型。同一个函数既能跑"解析文档"（返回文字），也能跑"备份"（返回清单）。

## 编译器的严格程度

看 `tsconfig.json`：

- `"strict": true`：不许忽略 `null`，不许偷偷出现 `any`。
- `"noUnusedLocals": true`：声明了没用到的变量直接报错，免得越积越多。

开发时 `npm run dev` 用 `tsx` 直接运行 `.ts`，它**只去掉类型，不做检查**。真正的检查在 `npm run build`。所以"能跑"不等于"类型没问题"。

## 类型保护不了什么

```ts
const body = req.body as { question: string }     // 这只是你对编译器的承诺
```

`as` 不会检查任何东西。用户发来 `{"question": 42}`，编译器照样以为是文字，然后 `question.trim()` 在运行时炸掉。

> **编译器管自己人，运行时检查管外人。**

项目里两种都有：`src/routes/qa.ts` 对 `question` 用了 `as`，再加 `question?.trim()` 判空；`src/mcp.ts` 的 `requireText()` 则认真检查了类型和长度，因为它的调用者是任意的 AI 客户端。`packages/claude-tools-kit` 里的工具用的是第三种办法：`zod` 库，见下一节。

## 一份规则，三样东西

同一个"搜索参数"，你其实要写三遍：给编译器看的类型、给运行时用的检查、给大模型看的参数说明（第 13 章）。改了一处忘了另外两处，没有任何人会提醒你。

`zod` 的想法是只写一份规则，另外两样自动得到：

```ts
const SearchParams = z.object({
  query: z.string().min(1).describe('检索关键词'),
  limit: z.number().int().max(20).optional(),
})

type SearchParams = z.infer<typeof SearchParams>     // ① 类型：{ query: string; limit?: number }
SearchParams.parse(req.body)                         // ② 检查：不合格就抛错，说清哪个字段
z.toJSONSchema(SearchParams)                         // ③ 给大模型的说明
```

它看起来像魔法，第二个实验用二十多行写了一个迷你版，结果和真的 zod 一致。每条规则只是一个带两样东西的对象：`parse` 函数和 `json` 说明。最巧妙的是取类型那一行：

```ts
type Infer<S> = S extends Schema<infer T> ? T : never
```

读作："如果 `S` 是某种 `Schema<T>`，就把那个 `T` 拿出来给我。" 这是 TypeScript 里最像编程的部分，平时写业务几乎用不到，但看懂它，就能看懂很多库的类型定义。

## 练习

**先动手写**：[编程练习](katas/katas.mjs)第 2 题，检查外来数据。写完运行 `node learn/katas/check.mjs 2`。

1. 打开 `learn/labs/02-types.ts`，取消 `done` 那一行的注释，再运行文件开头写的类型检查命令。错误出现在哪一行？为什么是那里？
2. 项目里的 `question` 如果收到数字 42，会发生什么？
3. 在第二个实验里，把 `p.query.trim()` 改成 `p.qurey.trim()`，直接运行会怎样？跑类型检查（把第 1 题的命令换成这个文件名，再加上 `--allowJs`）又会怎样？
4. 给迷你 zod 加一条规则 `oneOf(['差旅', '招待'])`，只允许这几个值。

<details><summary>答案</summary>

1. 出现在 `const missed: never = e`。`never` 表示"不可能走到这里"，而新加的 `done` 会走到这里，两者矛盾，于是报错。以后每加一种事件，编译器都会把所有漏处理的地方指给你看。
2. `42?.trim` 不存在，调用时抛出 TypeError，被 Express 的错误处理接住，用户看到"服务器内部错误"（500）。不会造成破坏，但更好的回答是 400"问题必须是文字"。这是一个可以改进的地方。
3. 直接运行会报 `Cannot read properties of undefined`，因为 `tsx` 只去掉类型，不检查。类型检查则在运行之前就指出那一行，还问你："Did you mean 'query'?"
4. `json` 是 `{ enum: 值 }`，`parse` 里用 `includes` 判断。想让类型精确到 `'差旅' | '招待'`，而不是笼统的 `string`，要写成 `const oneOf = <const T extends string>(values: readonly T[]): Schema<T> => …`。
</details>

## 深入学习

- [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)（英文，官方）：读完 "The Basics" 到 "Narrowing" 就能看懂九成代码。
- [Conditional Types](https://www.typescriptlang.org/docs/handbook/2/conditional-types.html)（英文，官方）：`infer` 的完整讲解，看完实验再读。
- [Zod](https://zod.dev)（英文，官方）
- [Beginner's TypeScript](https://www.totaltypescript.com/tutorials/beginners-typescript)（英文，Matt Pocock，免费）：边做题边学，手感最好。

## 过关标准

- [ ] 能看懂 `src/tools.ts` 里的 `LLMTool` 接口
- [ ] 能解释 `unknown` 和 `any` 的区别
- [ ] 能说出为什么有了 TypeScript 还要检查用户输入
- [ ] 能解释 zod 怎样用一份规则同时得到类型、检查和说明

下一章：[HTTP 与 Express](03-http.md)
