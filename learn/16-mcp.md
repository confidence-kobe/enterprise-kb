# 第 16 章　MCP：让别的 AI 用你的知识库

> **学完你能**：说清 MCP 解决什么问题，看懂一次完整的通信，自己写一个最小的 MCP 服务。
> **实验**：`npx tsx learn/labs/16-mcp.mjs`、`node learn/labs/16b-my-mcp-server.mjs`

## 问题：每个 AI 都要重新接一遍

你想在 Claude 里查公司制度，也想在写代码的 Cursor 里查。如果每个软件都有自己的插件格式，十个软件乘以十个数据源，就要写一百个适配。

MCP（Model Context Protocol）是一个公开的统一标准：数据源实现一次，所有支持 MCP 的 AI 软件都能用。人们常把它比作 AI 的 USB 接口。

和第 13 章的关系：那时是**你的程序**在跑智能体循环，工具是自己的函数；现在循环在**别人的软件**里跑，你只提供工具。

## 一次完整的通信

底层是 **JSON-RPC 2.0**，一种很老很简单的格式：说出方法名和参数，带一个编号，回复时带上同样的编号。

```json
→ { "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-11-25" } }
← { "jsonrpc": "2.0", "id": 1, "result": { "protocolVersion": "2025-11-25", "capabilities": { "tools": {} } } }

→ { "jsonrpc": "2.0", "method": "notifications/initialized" }          没有 id，是通知，不用回复

→ { "jsonrpc": "2.0", "id": 2, "method": "tools/list" }
← 四件工具的名字、说明和参数格式

→ { "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": { "name": "search_documents", "arguments": { "query": "年假" } } }
← { "jsonrpc": "2.0", "id": 3, "result": { "content": [{ "type": "text", "text": "…" }], "isError": false } }
```

项目没有用官方 SDK，自己实现了工具这一部分，`handleMcpMessage()` 的核心就是一个 `switch`。读完它，协议就没有秘密了。

## 三个值得学的设计

**1. 两种错误，去向不同。**

| 情况 | 返回 | 给谁看 |
|---|---|---|
| 方法不存在、格式错误 | JSON-RPC `error`（如 -32601） | 软件的开发者 |
| 文档不存在、没有权限 | 正常结果，但 `isError: true` | **模型**，它可以换个办法再试 |

分错了，模型就看不到错误原因，也就没机会自己纠正。

**2. 权限完全复用。** MCP 请求带着 API 密钥（数据库里只存它的哈希，和密码一个道理，所以创建时只显示一次），走同一个 `requireAuth`，身份就是密钥主人的身份，他能看什么，AI 就能看什么。`handleMcpMessage` 本身不懂权限，它只使用传进来的一组操作（`KnowledgeBaseAccess`），由 `src/routes/mcp.ts` 按当前用户实现。

这叫**依赖注入**：核心逻辑不关心数据从哪来。好处立刻能看到，实验和测试不用启动服务器、不用数据库，传几个假函数进去就能跑。

**3. 检查 Origin。** 恶意网页可以让你的浏览器去访问你内网里的服务。`isAllowedMcpOrigin()` 拒绝来自陌生网站的请求；命令行和桌面软件不带 `Origin`，不受影响。

## 自己写一个

第二个实验是一个完整的 MCP 服务：让 AI 搜索和新增你的笔记。服务部分大约四十行，没有任何依赖。

它和项目用的是同一个协议，但走另一条路。MCP 规定了两种传输方式：

| | 标准输入输出（stdio） | HTTP |
|---|---|---|
| 怎么跑 | AI 软件把你的程序当**子进程**启动，一行一条 JSON | 服务一直开着，软件通过网络连接 |
| 适合 | 自己电脑上的工具：笔记、文件、本地数据库 | 给很多人用，要登录。项目用这种 |
| 权限 | 程序以你的身份运行，**你能动的它都能动** | 由服务端按密钥判断 |

读代码时留意三个地方：

1. **日志写到 `console.error`，不能用 `console.log`。** 标准输出是说协议的通道，多打印一个字，对方就读不懂了。这是新手写 stdio 服务最常见的错误。
2. **工具说明是写给模型看的。** "不知道笔记标题时先用它"这种话，告诉模型**什么时候**该用，比"搜索笔记"有用得多。
3. **报错要说清下一步。** "请换个标题"能让模型自己纠正，"操作失败"只会让它放弃或乱试。

写好之后，接到真正的 AI 软件上。以 Claude Code 为例，在项目根目录运行（换成你电脑上的完整路径）：

```bash
claude mcp add my-notes -- node /完整路径/learn/labs/16b-my-mcp-server.mjs --serve
```

然后问它："我的笔记里，周会在哪开？"它会自己去调用你写的工具。用完用 `claude mcp remove my-notes` 删掉。

> 编写教程时，用官方 SDK 的客户端连接过这个服务，列出工具、调用和报错都正常；没有在真的聊天里试过。

真正的项目里，建议用官方 SDK，它会处理好版本协商、取消、进度通知这些细节。**自己写一遍是为了懂，用现成的是为了稳。**

## 关于协议版本

MCP 还在快速发展。项目支持到 2025-11-25 版，客户端请求不认识的版本时，会用自己支持的最新版回复，由对方决定要不要继续。在你读到这里时，已经有更新的版本。

> **先学协议要解决的问题，再学具体的字段。** 字段会变，"列出工具、调用工具、返回结果"这三件事不会变。

## 练习

**先动手写**：[编程练习](katas/katas.mjs)第 13 题，最小的 MCP 服务。写完运行 `node learn/katas/check.mjs 13`。

1. 用命令行和自己的服务对话。先在网页的"API 接入"里生成一个密钥，然后（把地址和密钥换成你的）：

   ```bash
   curl http://localhost:8080/mcp -H "Authorization: Bearer ekb_你的密钥" \
     -H "Content-Type: application/json" \
     -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
   ```

2. 在自己写的服务里，把启动时的 `console.error` 改成 `console.log`，再运行。报什么错？
3. 给它加一个 `delete_note` 工具。要改哪几处？`readOnlyHint` 该填什么？标题不存在时返回什么？
4. 别人给你一个 MCP 服务的地址，让你连到自己的 AI 上。有什么风险？用第 14 章的方法分析。
5. 为什么 `tools/list` 里每件工具都标了 `readOnlyHint: true`？它能当作安全保证吗？

<details><summary>答案</summary>

1. 会看到四件工具的说明，和模型看到的完全一样。Windows 的命令提示符引号规则不同，建议用 Git Bash 运行。
2. `"my-notes 已启动" is not valid JSON`。客户端把日志当成了协议消息。真实的软件里，你看到的往往只是一句"连接失败"，很难想到是一行日志惹的祸。
3. 两处：`tools` 清单里加说明，`run` 里加同名的函数。`readOnlyHint: false`。不存在时 `throw new Error('没有叫…的笔记，可以先用 search_notes 查标题')`，它会变成 `isError: true` 交给模型。`handle` 一个字都不用改，这就是把"协议"和"工具"分开的好处。
4. 它返回的内容会进入你的 AI 的上下文，属于"不可信的内容"；如果你的 AI 同时能读私密数据、又能向外发送，三要素就齐了。只连你信任的服务。
5. 告诉客户端这个工具不会改东西，可以少弹几次确认。它只是提示，对方可以撒谎，所以不能当保证。
</details>

## 深入学习

- [What is MCP?](https://modelcontextprotocol.io/docs/getting-started/intro)（英文，官方）：先看架构图，再看教程。
- [Build an MCP server](https://modelcontextprotocol.io/docs/develop/build-server)（英文，官方）：用官方 SDK 从头写一个，和自己写的对照着看。
- [Writing effective tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents)（英文，Anthropic）：工具的名字、说明和报错怎么写，模型才用得好。
- [规范 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25)（英文）：项目实现的版本，写得很清楚。
- [JSON-RPC 2.0](https://www.jsonrpc.org/specification)（英文）：只有几页，十分钟读完。

## 过关标准

- [ ] 能说出 MCP 和"自己写工具调用"的区别
- [ ] 能解释两种错误为什么要分开
- [ ] 用 curl 成功列出过自己的工具
- [ ] 自己写的服务里，多了一个自己加的工具

**第二部分结束。** 你已经理解了这个项目全部的 AI 技术。最后一部分讲怎样把它变成别人真的能用的东西：[前端](17-frontend.md)。
