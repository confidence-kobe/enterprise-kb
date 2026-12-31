# 第 0 章　开始之前

> **学完你能**：把项目跑起来，知道每个目录是干什么的，说清一次提问经过了哪些地方。

## 你需要装好的东西

| 工具 | 用途 | 检查命令 |
|---|---|---|
| [Node.js](https://nodejs.org/) 22.19 以上 | 运行 JavaScript | `node -v` |
| [VS Code](https://code.visualstudio.com/) 或你习惯的编辑器 | 读写代码 | |
| [Git](https://git-scm.com/)，没用过的先玩一小时 [Learn Git Branching](https://learngitbranching.js.org/) | 保存每一次修改 | `git --version` |

在项目根目录打开终端，运行：

```bash
npm ci
node learn/labs/01-event-loop.mjs
```

`npm ci` 结束时可能会提示有漏洞（vulnerabilities），因为几乎每周都有新的公布。在自己电脑上学习不受影响，但**不要**运行它建议的 `npm audit fix --force`：它会强行换掉大版本，甚至把别的包降级，程序可能就跑不起来了。真要上线时该怎么处理，第 20 章会讲。

看到几个绿色的 ✓，环境就好了。**这套课程的实验都不需要模型密钥，也不会碰你的真实数据。**

## 如果你还没写过代码

这套课程讲的是"怎样造出这样一个系统"，不从变量和循环讲起。先学完下面这些，再回来读第 1 章：

1. [现代 JavaScript 教程](https://zh.javascript.info/)（中文，和英文原版同步维护）第一部分，一直读到"Promise，async/await"。这是公认最好的 JavaScript 教程之一，免费。
2. [MIT：计算机教育中缺失的一课](https://missing.csail.mit.edu/)（英文，[社区中文版](https://missing-semester-cn.github.io/)）的命令行和 Git 两讲。

判断标准：下面这段代码，你能说出每一行在做什么，就可以开始了。

```js
async function countLines(names) {
  const texts = await Promise.all(names.map(n => readFile(n, 'utf-8')))
  return texts.reduce((sum, t) => sum + t.split('\n').length, 0)
}
```

## 先看地图

```
浏览器  public/           聊天页 chat.js，管理台 manage/
   │  HTTP（第 3 章）、流式回答（第 9 章）
   ▼
服务端  src/server.ts      只负责把各部分装起来
   ├─ src/auth.ts access.ts rateLimit.ts        你是谁、能做什么（第 5 章）
   ├─ src/routes/*.ts                            每一组接口一个文件（第 3 章）
   ├─ 文档入库：upload → indexQueue → 工作线程 → documentChunker → 索引
   │            （第 6 章）  （第 7 章）             （第 10 章）   （第 11、12 章）
   ├─ 回答问题：prompt → executor ⇄ tools        （第 9、13、14 章）
   ├─ 检查回答：citationCheck                    （第 15 章）
   └─ 对外开放：mcp.ts                           （第 16 章）
   ▼
数据    data/*.db（SQLite，第 4 章）   storage/kb_编号/（文件原文）
```

## 跟着一个问题走一遍

有人问："去上海出差，住宿一晚能报多少？"

1. 浏览器把问题发到 `POST /api/kbs/3/ask`。
2. 服务端确认他登录了、有权看 3 号知识库、这一分钟没问太多次。
3. 服务端把"系统提示词 + 历史对话 + 问题 + 可用工具清单"发给大模型。
4. 大模型回复："我想用 SearchDocs 搜『住宿标准 一线城市』"。它自己不能搜，**是我们的代码去搜**，再把结果发回给它。
5. 大模型看到结果，写出回答："600 元，见 `出差管理.md:16`"。每写几个字，就推一次给浏览器。
6. 浏览器把出处变成可以点击的卡片，再请服务端拿着 600 去原文第 16 行附近核对。

后面二十章，就是把这六步一个一个拆开。

**现在看两部短片**（用浏览器打开，需要联网）：[项目拆解](animations/overview/index.html)、[底层原理](animations/principles/index.html)。看不懂没关系，学完再看一遍，你会发现每一帧都认识。

## 怎么学最有效

每一章都按同一个节奏来：

1. **先跑实验，再读正文。** 看到输出、猜一猜为什么，再去读解释，记得最牢。
2. **改坏它。** 把实验里的一个数字或条件改掉，先说出你预计会怎样，再运行。
3. **去读项目里的真代码。** 每章都写明了文件和函数名。用编辑器的"跳转到定义"顺着读。
4. **合上教程，讲给别人听。** 讲不下去的地方，就是还没懂的地方。
5. **做练习再看答案。** 答案折叠着，先写下自己的想法。

用 AI 辅助时，让它**提问和批改**，不要让它替你写。比如："我来解释事务，你指出哪里不准确，不要直接给我正确答案。"

## 过关标准

- [ ] `npm run dev` 能启动，浏览器打开 `http://localhost:8080` 看得到登录页。启动前先运行 `cp .env.example .env`，再打开 `.env`，把 `JWT_SECRET` 和 `ADMIN_PASSWORD` 换成自己的。没有模型密钥也能启动，只是提问会失败
- [ ] 不看上面，能在纸上画出六步的流程
- [ ] 知道"搜索"这个动作是谁执行的

下一章：[JavaScript、Node 与事件循环](01-node.md)
