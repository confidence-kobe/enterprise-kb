# 第 7 章　后台队列与工作线程

> **学完你能**：判断什么该放到后台，写一个可靠的内存队列，把重计算搬出主线程，并说清重启时会丢什么。
> **实验**：`node learn/labs/07-worker-queue.mjs`　**演示**：[演示台](interactive/index.html)的"事件循环"

## 问题：上传一份 2000 页的 PDF

第 1 章说过：计算占线程。解析这份 PDF 要好几秒，直接在请求里做，会有两个后果：上传的人盯着转圈，**其他所有人也一起卡住**。

所以要分成两件事解决：

1. **排队**：先收下文件，马上回复"正在处理"。解决"上传的人在等"。
2. **换线程**：在另一条线程里解析。解决"其他人被卡住"。

只做第一件不够。放进队列的任务如果仍在主线程跑，网站照样卡。这是初学者最常见的误解。

## 队列：不到 20 行

`src/indexQueue.ts` 的核心就这么一点：

```ts
export function enqueueDocIndex(job) {
  docIndexQueue.push(job)
  void drainDocIndexQueue()          // 故意不等它
}

async function drainDocIndexQueue() {
  if (docIndexWorkerRunning) return  // 已经有人在处理了，我不用再开一个
  docIndexWorkerRunning = true
  try {
    while (docIndexQueue.length) await processDocIndexJob(docIndexQueue.shift()!)
  } finally {
    docIndexWorkerRunning = false    // 无论成功失败都要放开，否则队列永远停摆
  }
}
```

三个值得学的点：

- **一次只处理一份，是故意的。** 同时解析十份大文件会吃光内存，拖慢正在提问的人。
- **`finally` 是关键。** 少了它，一次意外就会让队列从此不再工作，而且没有任何报错。
- **单个任务的失败不能影响下一个。** `processDocIndexJob` 自己接住所有错误，把原因写进数据库，用户在文档列表里能看到。

OCR 另开了一条队列。识别一份长扫描件要几分钟，不能让后面的普通文档陪着等。**快的和慢的分开排队**，和超市的快速结账通道是一个道理。

## 工作线程

`src/runInWorker.ts` 用 Node 的 `worker_threads` 开一条新线程。线程之间**不共享变量**，只能互相寄信（`postMessage`），所以要传的东西必须能被复制。

这个文件最值得读的是它处理的四种结局：

| 结局 | 怎么处理 |
|---|---|
| 正常完成 | 收到 `{ result }` |
| 任务报错 | 收到 `{ error }`，转成异常 |
| 超时 | `worker.terminate()` 强行终止，哪怕它在死循环 |
| 内存用尽或崩溃 | `resourceLimits` 限制上限，只死这条线程，网站还在 |

以及 `settled` 这个小开关：超时和完成可能几乎同时发生，它保证**只有第一个结局算数**。

> **凡是不受你控制的工作，都要问三句：最多允许多久？最多用多少内存？它死了我怎么知道？**

## 重启时会丢什么

队列在内存里，服务一重启就没了。项目的补救是：文档的状态存在数据库里，启动时 `reindexExistingDocs()` 把所有没完成的重新排队。

这个思路很重要：**队列可以丢，真相不能丢。** 只要能从数据库推算出"还有哪些没做"，内存队列就是安全的。

什么时候该换成 Redis 或专门的消息队列？当你需要多台服务器一起干活，或者任务无法从数据库推算出来的时候。在那之前，加上它只会多一个要维护、会出故障的东西。

## 练习

1. 实验里把工作线程的超时改成很短（比如 50 毫秒），观察主线程收到了什么。
2. 如果删掉 `if (docIndexWorkerRunning) return`，连续上传十份文档会怎样？
3. 生成向量用的是 `void generateAndStoreEmbeddings(...)`，没有放进工作线程。为什么可以？

<details><summary>答案</summary>

1. 收到超时错误，而那条线程已经被终止，不会继续占用 CPU。
2. 每次上传都会启动一个循环，十个循环同时从队列取任务，变成十份一起解析，"一次一份"的保护就没了。
3. 因为它主要是在**等**远端的向量接口，等待不占线程。这正是第 1 章那句话的应用。
</details>

## 深入学习

- [Worker threads](https://nodejs.org/api/worker_threads.html)（英文，Node 官方）
- [Don't Block the Event Loop](https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop)（英文）：如果第 1 章没读，现在读，体会完全不同。

## 过关标准

- [ ] 能解释"放进队列"和"放进工作线程"分别解决什么
- [ ] 能不看代码写出上面那个队列
- [ ] 能说出服务重启后，正在排队的文档会怎样

**第一部分结束。** 你已经掌握了一个后端系统的骨架。接下来是这个项目的核心：[大模型到底是什么](08-llm.md)。
