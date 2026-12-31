# 第 1 章　Node 与事件循环

> **学完你能**：判断一段代码会不会卡住整个网站，会用 `async/await`，知道模块是怎么互相引用的。
> **实验**：`node learn/labs/01-event-loop.mjs`　**演示**：[演示台](interactive/index.html)的"事件循环"

## 问题：一个人怎么同时招待一百个客人

想象一家只有一个服务员的餐厅。如果他点完单就站在厨房门口等菜，后面的客人全得干等。聪明的做法是：把单子递进厨房，立刻去招呼下一桌，菜好了厨房会喊他。

Node 就是这个服务员。你的 JavaScript 只在**一条主线程**上运行，但读文件、查网络这些"等待"都交给操作系统去做，做完再通知它回来处理。负责安排"接下来处理谁"的机制，叫**事件循环**。

由此得到整个 Node 世界最重要的一句话：

> **等待不占线程，计算占线程。**

一百个人同时在等大模型回答，没有问题。一个人触发了一段要算 6 秒的代码，另外九十九个人就全部卡住 6 秒。

## 原理：三种任务的先后

```js
setTimeout(() => console.log('定时器'), 0)
Promise.resolve().then(() => console.log('微任务'))
console.log('同步代码')
```

输出是：同步代码 → 微任务 → 定时器。规则是：

1. 当前这段同步代码先跑完，谁也不能插队。
2. 然后清空**微任务**队列（`await` 和 `.then` 后面的代码）。
3. 再从事件循环里取下一件事：定时器到点了、网络数据到了、新请求来了。

`await` 的意思是："把后面的代码存起来，等结果好了再继续，现在先去干别的。"它看起来像在等，其实是让出了线程。

## 这个项目里在哪

**让出线程的等待**到处都是，例如 `src/executor.ts` 里 `for await (const chunk of stream)`，一边等模型吐字，一边照常服务别人。

**不能让出的计算**被小心地搬走了。`src/auth.ts` 校验密码用的是异步版本，注释写得很清楚：

```ts
/** bcrypt 故意算得慢（约几十毫秒），同步版会在这段时间里卡住整个服务 */
export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash)
}
```

解析 PDF 这种更重的计算，搬到了另一条线程，见[第 7 章](07-workers.md)。项目真实量过：一份 2000 页的 PDF，在主线程解析会让网站停顿约 6.5 秒；搬走之后，最长停顿约 13 毫秒。

## 模块：代码怎么拆成很多文件

`package.json` 里的 `"type": "module"` 表示用现代的 ES 模块：

```ts
export function chunkDocument(text: string) { … }        // documentChunker.ts：交出去
import { chunkDocument } from './documentChunker.js'      // 别的文件：拿来用
```

两个初学者常见的疑问：

- **源文件明明是 `.ts`，为什么写 `.js`？** 因为编译后真正运行的是 `.js`，Node 按运行时的名字去找。
- **`import` 会执行那个文件吗？** 会，而且只执行一次。所以 `src/config.ts` 能做到"启动时读一次环境变量，全项目共用"。

## 容易踩的坑

| 写法 | 后果 | 改法 |
|---|---|---|
| 循环里逐个 `await` 互不相关的事 | 三件 100 毫秒的事花了 300 毫秒 | `Promise.all([...])` |
| 忘写 `await` | 数据还没好就用了，出的错也没人接住 | 确实不想等时，写 `void doIt()` 表明是故意的 |
| 在请求里用 `readFileSync` 读大文件 | 所有人陪着等 | 小文件无妨，大文件用异步或工作线程 |

项目里你会看到不少 `void drainDocIndexQueue()`，那就是"我知道它是异步的，故意不等"。

### 没人接住的错误，会让整个服务退出

`try { … } catch` 只能接住**等过**的错误。一个 Promise 失败了，既没有 `await`，也没有 `.catch()`，就叫 unhandled rejection，Node 默认会让整个进程崩溃。一个用户触发，所有人一起掉线。

- 在 Express 5 的路由里写 `async` 函数是安全的，它会接住失败，交给错误处理。Express 4 不会，看老教程时要小心。
- 故意不等的后台任务，要在**自己内部**接住所有错误，或者像启动时补建索引那样，在末尾写上 `.catch(…)`。


## 练习

**先动手写**：[编程练习](katas/katas.mjs)第 1 题，限量并发：一次最多同时做几件。写完运行 `node learn/katas/check.mjs 1`。

1. 实验第二部分，把 `Promise.all` 里的一个 `sleep(100)` 改成 `sleep(300)`。总耗时会是多少？
2. 在 `src/routes/qa.ts` 找到 `keepalive`。如果某段代码把主线程占住 60 秒，这个保活还有用吗？
3. 新建一个文件，写上 `setInterval(() => console.log('还活着'), 500); setTimeout(async () => { throw new Error('出错了') }, 1200)`，运行它。会看到几次"还活着"？

<details><summary>答案</summary>

1. 约 300 毫秒。一起等时，总时间等于最慢的那一件，不是加起来。
2. 没有用。保活靠 `setInterval`，主线程被占住时定时器也没机会执行，连接会被中间的代理当成超时切断。
3. 两次，然后整个程序退出。虽然定时器和那个出错的函数毫无关系。
</details>

## 深入学习

- [What the heck is the event loop anyway?](https://www.youtube.com/watch?v=8aGhZQkoFbQ)（英文视频，Philip Roberts）：讲事件循环最出名的一次演讲，动画非常直观，先看它。
- [Don't Block the Event Loop](https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop)（英文，Node 官方）：什么会卡住服务，怎么避免。
- [Tasks, microtasks, queues and schedules](https://jakearchibald.com/2015/tasks-microtasks-queues-and-schedules/)（英文，Jake Archibald）：微任务的细节，带可以单步执行的演示。
- [现代 JavaScript 教程：Promise，async/await](https://zh.javascript.info/async)（中文）

## 过关标准

- [ ] 能解释为什么 Node 只有一条主线程，却能同时服务很多人
- [ ] 看到一段代码，能判断它是"等待"还是"计算"
- [ ] 能说出 `await` 那一刻发生了什么

下一章：[TypeScript](02-typescript.md)
