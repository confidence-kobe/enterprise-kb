# 第 9 章　调用模型与流式输出

> **学完你能**：直接用 HTTP 调用大模型，写出好用的提示词，实现"一个字一个字往外蹦"，处理中途停止。
> **实验**：`node learn/labs/09-streaming.mjs`　**演示**：[演示台](interactive/index.html)的"流式输出"

## 调用大模型，就是发一个 HTTP 请求

```http
POST {LLM_BASE_URL}/chat/completions
Authorization: Bearer {密钥}

{
  "model": "…",
  "stream": true,
  "messages": [
    { "role": "system",    "content": "你是知识库助手，必须标注来源……" },
    { "role": "user",      "content": "年假有几天？" },
    { "role": "assistant", "content": "5 天，见 `请假.md:3`" },
    { "role": "user",      "content": "可以顺延吗？" }
  ]
}
```

四种角色：`system` 是开发者定的规矩，`user` 是用户，`assistant` 是模型说过的话，`tool` 是工具的结果（第 13 章）。**每次都要把全部对话发过去，因为模型没有记忆。**

这套格式由 OpenAI 提出，后来成了事实标准。所以项目只要改 `LLM_BASE_URL`，就能换成别家的模型，或者自己机器上用 Ollama 跑的模型。

## 提示词：写给一个聪明但不了解情况的新同事

`src/prompt.ts` 值得逐行读。它做对了这几件事：

| 做法 | 例子 |
|---|---|
| 说清身份和目标 | "你是『某某』的专属问答助手，在以下目录中精确检索" |
| 给出**工作流程** | 先 SearchDocs，再 Read，最后才用 Grep |
| 给出**具体格式和例子** | "格式：`文件名:行号`，例如：根据 `员工手册.md:45`…" |
| 告诉它**做不到时怎么办** | "明确说明『知识库中未找到相关内容』，不要猜测" |
| 设定预算 | "通常最多进行 3 轮检索" |

第四条最重要。不给退路，模型就会硬编一个答案。而且这句固定的话还有第二个用途：程序看到它，就知道这个问题没答上来，自动记进"待补知识"（第 15 章）。**让模型输出一个程序能识别的信号**，是非常实用的技巧。

但要记住：

> **提示词是请求，不是保证。** 凡是绝对不能出错的，比如权限，必须写在代码里。

## 流式输出：为什么要一个字一个字蹦

完整回答可能要 20 秒。让人对着空白等 20 秒，和 1 秒后就开始看到字，体验天差地别，虽然总时间一样。

用的技术叫 **SSE**（Server-Sent Events），简单得惊人：响应不结束，每有一点新内容就写一行，用空行隔开。

```
data: {"type":"text","text":"年假"}

data: {"type":"text","text":"为 5 天"}

: keepalive
```

`src/routes/qa.ts` 里有三个只有上过线才会知道的细节：

- **`X-Accel-Buffering: no`**：告诉 Nginx 别攒着。没有它，用户会看到"等 20 秒，然后全部一起出来"。
- **每 15 秒发一行 `: keepalive`**：冒号开头是注释，浏览器会忽略。没有它，模型思考久了，中间的代理会以为连接死了，把它切断。
- **`res.on('close', …)`**：用户关掉网页，立刻通知模型停止。没有它，没人看的回答还在继续花钱。

浏览器自带的 `EventSource` 只能发 GET，不能带登录信息，所以前端用 `fetch` 自己读流（`chat.js` 的 `readSSE()`）。

## 最容易写错的地方：网络不管你的边界

你以为每次收到的都是一条完整消息。实际上可能是半条，也可能是两条半，甚至**一个汉字被切成两半**。汉字在 UTF-8 里占三个字节，网络可以从中间切开。

实验故意把数据切成 37 字节一块，天真的写法当场出现乱码和解析失败。正确的写法只有两条：

1. 用同一个 `TextDecoder`，加上 `{ stream: true }`，它会把半个字留到下次。
2. 先攒进缓冲区，**凑齐一个空行再处理**，剩下的留着。

```js
buffer += decoder.decode(chunk, { stream: true })
const parts = buffer.split('\n\n')
buffer = parts.pop()               // 最后一段可能不完整，留到下次
```

同样的道理在 `src/executor.ts` 里又出现了两次：

- **工具参数是分段来的**：`{"que`、`ry":"年`、`假"}`。必须全部收完才能 `JSON.parse`。
- **`<think>` 标签可能被切开**：有些模型会把思考过程也输出来，`ReasoningStreamFilter` 负责藏起来。如果这一块以 `<thi` 结尾，它不能急着显示，得等下一块来了再判断。

## 练习

1. 演示台里拖到第 5 块附近，看"缓冲区里还凑不齐的部分"。如果直接解析它，会发生什么？
2. 在 `src/executor.ts` 找到 `mergeStreamedToolName`。它在防什么？
3. 流式输出中途出错了，HTTP 状态码还能改成 500 吗？项目是怎么做的？

<details><summary>答案</summary>

1. `JSON.parse` 抛错。很多人的第一反应是 `try/catch` 吞掉，那就会丢字。
2. 有些服务商把工具名拆成几段发，有些每一段都重复发完整名字。简单相加会得到 `SearchDocsSearchDocs`。这就是"都说兼容 OpenAI"的真实样子。
3. 不能，状态码在第一个字之前就发出去了。项目发一条 `{ type: 'error', message }` 事件，由前端显示。
</details>

## 深入学习

- [Using server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)（英文，MDN）
- [Using readable streams](https://developer.mozilla.org/en-US/docs/Web/API/Streams_API/Using_readable_streams)（英文，MDN）
- [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)（英文，Anthropic）：从"怎么写提示词"到"怎么安排模型看到的一切"。
- [OpenAI Cookbook](https://cookbook.openai.com)（英文）：大量可以直接运行的例子。

## 过关标准

- [ ] 能不用任何库，写出一次流式调用
- [ ] 能解释缓冲区为什么必不可少
- [ ] 能说出三个上线才会遇到的流式问题

下一章：[RAG 与分块](10-rag.md)
