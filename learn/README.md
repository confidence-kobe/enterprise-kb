# 从这个项目学会做 AI 应用

一套以本仓库为教材的完整课程。学完之后，你能独立做出一个带登录、检索、智能体和答案核对的 AI 应用，并且说得清每一部分为什么这样做。

**不需要**：模型密钥、真实数据、机器学习背景。
**需要**：会一点 JavaScript。没写过代码的话，先看[第 0 章](00-start.md)里的预备资料。

## 三分钟开始

```bash
npm ci                                 # 在项目根目录
node learn/labs/01-event-loop.mjs      # 第一个实验
```

然后用浏览器打开 [`learn/interactive/index.html`](interactive/index.html)，双击文件就行，不用联网。随便拨弄几下，再从第 0 章开始读。

## 六种材料

| 材料 | 是什么 | 怎么用 |
|---|---|---|
| **章节** | 23 篇，先讲问题，再讲原理和项目里的真代码 | 按顺序读 |
| **[实验](labs/)** | 37 个能直接运行的小程序，结论由程序自动核对 | 读之前先跑，读完再改坏它 |
| **[演示台](interactive/index.html)** | 14 个可以动手拨的演示 | 看不懂文字时来玩 |
| **[编程练习](katas/katas.mjs)** | 14 个 5 到 15 行的小函数，自己写，自动判分，附[参考答案](katas/answers.mjs) | 读完对应的章节就写，写不出来说明还没真懂 |
| **[复习题库](interactive/quiz.html)** | 86 道题，自动安排哪天该复习哪几题 | 每学完一章就去做，之后每天五分钟 |
| **动画短片** | [项目拆解](animations/overview/index.html)、[底层原理](animations/principles/index.html)，各约两分钟，需要联网 | 开头看一遍，学完再看一遍 |

## 路线图

### 第一部分　地基：一个后端系统的骨架

| 章 | 学什么 | 实验 | 约需 |
|---|---|---|---|
| [0 开始之前](00-start.md) | 准备环境，跟着一个问题走一遍 | | 1 小时 |
| [1 Node 与事件循环](01-node.md) | 为什么一条线程能服务很多人 | `01-event-loop.mjs` | 3 小时 |
| [2 TypeScript](02-typescript.md) | 让编译器替你找错，检查外来的数据 | `02-types.ts`、`02b-mini-zod.ts` | 4 小时 |
| [3 HTTP 与 Express](03-http.md) | 请求、状态码、中间件 | `03-mini-express.mjs` | 3 小时 |
| [4 SQLite](04-sqlite.md) | 索引、事务、迁移、写查询、并发 | `04-sqlite.mjs`、`04b-queries.mjs` | 6 小时 |
| [5 登录与权限](05-auth.md) | 哈希、JWT、授权，亲手攻破一个接口 | `05-auth.mjs`、`05b-attack-api.mjs` | 5 小时 |
| [6 文件与路径安全](06-files.md) | 上传、解析、OCR、路径穿越 | `06-path-safety.mjs`、`06b-parse-files.mjs` | 4 小时 |
| [7 队列与工作线程](07-workers.md) | 把重活挪走 | `07-worker-queue.mjs` | 3 小时 |

### 第二部分　AI：这个项目的核心

| 章 | 学什么 | 实验 | 约需 |
|---|---|---|---|
| [8 大模型到底是什么](08-llm.md) | 猜下一个字、注意力、训练、幻觉 | `08-next-token.mjs`、`08b-attention.mjs` | 10 小时，含视频 |
| [9 调用模型与流式输出](09-streaming.md) | 提示词、SSE、拼接、出错重试 | `09-streaming.mjs`、`09b-retry.mjs` | 4 小时 |
| [10 RAG 与分块](10-rag.md) | 开卷考试 | `10-chunking.mjs` | 3 小时 |
| [11 全文检索](11-search.md) | 倒排索引、中文、BM25 | `11-search.mjs` | 4 小时 |
| [12 向量检索](12-embeddings.md) | 用数字表示意思，量一量哪种检索更好 | `12-embeddings.mjs`、`12b-retrieval-eval.mjs` | 5 小时 |
| [13 工具调用与智能体](13-agent.md) | 一个循环 | `13-agent.mjs` | 4 小时 |
| [14 上下文与提示词注入](14-context.md) | 模型被骗了怎么办 | `14-context-injection.mjs` | 3 小时 |
| [15 核对与评测](15-verify-eval.md) | 你怎么知道它是对的，涨了 3% 是不是运气 | `15-verify-eval.mjs`、`15b-eval-noise.mjs`、`15c-real-model.mjs` | 6 小时 |
| [16 MCP](16-mcp.md) | 让别的 AI 用你的知识库，再自己写一个服务 | `16-mcp.mjs`、`16b-my-mcp-server.mjs` | 3 小时 |

### 第三部分　交付：让别人真的能用

| 章 | 学什么 | 实验 | 约需 |
|---|---|---|---|
| [17 前端](17-frontend.md) | 流式界面、状态、XSS 与 CSP、可用性 | `17-frontend.mjs` | 4 小时 |
| [18 测试与调试](18-testing.md) | 三层测试、假模型、怎样找到 bug、性能和内存 | `18-mutation-test.mjs`、`18b-bisect.mjs`、`18c-profile.mjs` | 5 小时 |
| [19 部署与运维](19-ship.md) | Docker、CI、反向代理、平稳停机、备份 | `19-backup.mjs`、`19b-proxy-shutdown.mjs` | 5 小时 |
| [20 工程实践](20-engineering.md) | Git 分支、审 AI 写的代码、重构、依赖、取舍 | `20b-review.mjs`、`20-refactor.mjs` | 5 小时 |
| [21 结业项目](21-capstone.md) | 照着骨架一步步写出一个知识库，每步自动验收 | [`capstone/`](capstone/) | 10–20 小时 |

### 第四部分　毕业之后（选读）

| 章 | 学什么 | 实验 | 约需 |
|---|---|---|---|
| [22 AI 工程进阶](22-ai-engineering.md) | 选模型和量化、结构化输出、追踪、费用 | `22-structured-output.mjs`、`22b-quantize.mjs`、`22c-trace.mjs` | 4 小时 |

总共大约 105 到 125 小时（含编程练习），每周 8 小时的话，三个多月。时间是估计，按自己的节奏来。

### 时间不够？

- **只想懂 AI（约 35 小时）**：0 → 8 → 9 → 10 → 13 → 14 → 15 → 22
- **只想最快做出东西（约 35 小时）**：0 → 3 → 4 → 9 → 10 → 13 → 21，卡住时再回头补
- **只有一个周末**：0、演示台、第 8 章的 Karpathy 视频、第 13 章和它的实验

### 怎样才算真的会

看得懂和写得出来是两回事。从第 1 章起，每学完一章就写一道[编程练习](katas/katas.mjs)：

```bash
cp learn/katas/katas.mjs learn/katas/mine.mjs   # 只需要一次，然后在 mine.mjs 里写
node learn/katas/check.mjs                      # 看进度和第一个没过的错在哪
node learn/katas/check.mjs 6                    # 只看第 6 题
```

**写的时候别让 AI 代劳**，也先别看[参考答案](katas/answers.mjs)。卡住二十分钟以上，再回看那一章。写完以后倒是值得让 AI 点评，再和参考答案比一比。

### 怎样才不会忘

读懂的感觉会骗人，过两周能想起来的往往不到一半。比再读一遍有用得多的是**合上书，逼自己想起来**，而且隔几天再想一次：

1. 每学完一章，打开[复习题库](interactive/quiz.html)，把"我学到了"调到那一章。
2. 之后每天打开一次，做完它安排的题。答错的当天再考，答对的隔 1、3、7、16、35 天再考。
3. 每周挑一章，不看资料，给别人（或者给自己录音）讲两分钟。讲不顺的地方，就是没真懂的地方。

这个方法叫间隔重复。[How To Remember Anything Forever-ish](https://ncase.me/remember/)（英文，Nicky Case）用一篇能玩的漫画讲清了它为什么有效。

## 怎么运行实验

在**项目根目录**运行。`.mjs` 用 `node`，用到项目 TypeScript 源码的用 `npx tsx`：

```bash
node learn/labs/11-search.mjs
npx tsx learn/labs/10-chunking.mjs      # 02、02b、06b、10、12b、14、15、15c、16 用 tsx
```

- Windows、macOS、Linux 都一样。Windows 上第 6 章的软链接实验可能因为权限自动跳过，不影响其他部分。
- 实验只使用临时文件，**不会动你的数据库和文档**。
- 输出里的耗时每台电脑都不同，看比例，不看绝对值。
- 想确认全部正常：`node learn/check.mjs`。

## 查东西

- [术语表](glossary.md)：遇到不认识的词，先来这里
- [资源总表](resources.md)：所有推荐资料，按优先级排好
- [覆盖清单](coverage.md)：项目的每个依赖和每个源文件，在哪一章讲

## 说明

- 推荐资料以英文为主，因为这个领域的一手资料几乎都是英文。标了"中文"的，都是官方或长期维护的译本。看英文吃力时，用浏览器翻译也远胜过读二手的转载。
- 实验默认用"假模型"，这样谁都能跑，而且结果稳定。第 13 章和结业项目支持 `--real`，会用 `.env` 里的真模型。**真模型的效果没有在编写时验证过**，因为当时没有可用的密钥。
- 章节里引用的函数名和文件名，由检查脚本核对过确实存在。代码以后改了，请以代码为准。
