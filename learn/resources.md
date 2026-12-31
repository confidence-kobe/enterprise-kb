# 资源总表

选择标准：作者是一手实践者或官方，长期维护，免费可读。编写时逐个打开核对过标题；打不开的单独注明了。**[中]** 表示有质量可靠的中文版。

## 如果只看十样

按这个顺序：

1. [Deep Dive into LLMs like ChatGPT](https://www.youtube.com/watch?v=7xTGNNLPyMI)，Andrej Karpathy。视频，3.5 小时
2. [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)，Anthropic
3. [Your AI Product Needs Evals](https://hamel.dev/blog/posts/evals/)，Hamel Husain
4. [The lethal trifecta](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/)，Simon Willison
5. [Contextual Retrieval](https://www.anthropic.com/engineering/contextual-retrieval)，Anthropic
6. [现代 JavaScript 教程](https://zh.javascript.info/) **[中]**
7. [Use The Index, Luke](https://use-the-index-luke.com/)，Markus Winand
8. [The Copenhagen Book](https://thecopenhagenbook.com/)，认证
9. [PortSwigger Web Security Academy：Path traversal](https://portswigger.net/web-security/file-path-traversal)，带靶场
10. [The Twelve-Factor App](https://12factor.net/zh_cn/) **[中]**

## 大模型原理

- [Large Language Models explained briefly](https://www.youtube.com/watch?v=LPZh9BOjkQs)、[Transformers](https://www.youtube.com/watch?v=wjZofJX0v4M)、[Attention](https://www.youtube.com/watch?v=eMlx5fFNoYc)，3Blue1Brown，[完整系列](https://www.3blue1brown.com/topics/neural-networks)
- [Intro to Large Language Models](https://www.youtube.com/watch?v=zjkBMFhNj_g)，Karpathy，1 小时。没时间看 3.5 小时那个，就看这个
- [Let's build GPT](https://www.youtube.com/watch?v=kCc8FmEb1nY)、[Let's build the GPT Tokenizer](https://www.youtube.com/watch?v=zduSFxRajkE)、[Zero to Hero](https://karpathy.ai/zero-to-hero.html)、[nanochat](https://github.com/karpathy/nanochat)，Karpathy
- [The Illustrated Transformer](https://jalammar.github.io/illustrated-transformer/)、[The Illustrated Word2vec](https://jalammar.github.io/illustrated-word2vec/)，Jay Alammar
- 可以动手玩：[Transformer Explainer](https://poloclub.github.io/transformer-explainer/)、[LLM Visualization](https://bbycroft.net/llm)、[Tiktokenizer](https://tiktokenizer.vercel.app)、[Embedding Projector](https://projector.tensorflow.org)

## 做 AI 应用

- [Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)、[Writing tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents)、[Demystifying evals](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)，Anthropic
- [Agents](https://huyenchip.com/2025/01/07/agents.html)，Chip Huyen；[LLM Powered Autonomous Agents](https://lilianweng.github.io/posts/2023-06-23-agent/)，Lilian Weng
- [Applied LLMs](https://applied-llms.org)；[Patterns for LLM systems](https://eugeneyan.com/writing/llm-patterns/)，Eugene Yan；[Evals FAQ](https://hamel.dev/blog/posts/evals-faq/)、[Using LLM-as-a-Judge](https://hamel.dev/blog/posts/llm-judge/)，Hamel Husain；[评测里的统计学](https://www.anthropic.com/research/statistical-approach-to-model-evals)，Anthropic
- [Embeddings](https://simonwillison.net/2023/Oct/23/embeddings/)、[Prompt injection 系列](https://simonwillison.net/series/prompt-injection/)，Simon Willison
- [Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)，Amazon；[Retry strategies, visualized](https://encore.dev/blog/retries)，动画
- 选模型、管格式、省钱（第 22 章）：[A Visual Guide to Quantization](https://newsletter.maartengrootendorst.com/p/a-visual-guide-to-quantization)，Maarten Grootendorst；[Structured Outputs](https://openai.com/index/introducing-structured-outputs-in-the-api/)，OpenAI；[Building A Generative AI Platform](https://huyenchip.com/2024/07/25/genai-platform.html)，Chip Huyen；[How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)，Anthropic，讲清了多智能体什么时候才值得
- [Function calling](https://platform.openai.com/docs/guides/function-calling)、[OpenAI Cookbook](https://cookbook.openai.com)
- [Chunking strategies](https://www.pinecone.io/learn/chunking-strategies/)、[NLP for semantic search](https://www.pinecone.io/learn/series/nlp/)、[检索指标](https://www.pinecone.io/learn/offline-evaluation/)、[重排](https://www.pinecone.io/learn/series/rag/rerankers/)，Pinecone；[RRF 论文](https://cormack.uwaterloo.ca/cormacksigir09-rrf.pdf)；[MTEB 排行榜](https://huggingface.co/spaces/mteb/leaderboard)
- [Practical BM25](https://www.elastic.co/blog/practical-bm25-part-2-the-bm25-algorithm-and-its-variables)，Elastic；[Introduction to Information Retrieval](https://nlp.stanford.edu/IR-book/)，斯坦福（编写时网站暂时打不开）
- [MCP 入门](https://modelcontextprotocol.io/docs/getting-started/intro)、[自己写一个服务](https://modelcontextprotocol.io/docs/develop/build-server)、[规范](https://modelcontextprotocol.io/specification/2025-11-25)、[JSON-RPC](https://www.jsonrpc.org/specification)

## JavaScript、Node、TypeScript

- [Node.js 官方入门](https://nodejs.org/en/learn/getting-started/introduction-to-nodejs)、[Don't Block the Event Loop](https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop)、[Worker threads](https://nodejs.org/api/worker_threads.html)
- [What the heck is the event loop anyway?](https://www.youtube.com/watch?v=8aGhZQkoFbQ)，Philip Roberts；[In The Loop](https://www.youtube.com/watch?v=cCOL7MC4Pl0)，Jake Archibald；[Tasks, microtasks](https://jakearchibald.com/2015/tasks-microtasks-queues-and-schedules/)
- [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)、[Beginner's TypeScript](https://www.totaltypescript.com/tutorials/beginners-typescript)、[Zod](https://zod.dev)

## Web、数据库、安全

- [MDN：HTTP](https://developer.mozilla.org/zh-CN/docs/Web/HTTP) **[中]**；[High Performance Browser Networking](https://hpbn.co/)；[Express middleware](https://expressjs.com/en/guide/using-middleware.html)
- 学写 SQL：[SQLBolt](https://sqlbolt.com)，在网页里练；[SQL queries don't start with SELECT](https://jvns.ca/blog/2019/10/03/sql-queries-don-t-start-with-select/)，Julia Evans
- SQLite 官方：[Query Planning](https://www.sqlite.org/queryplanner.html)、[WAL](https://www.sqlite.org/wal.html)、[FTS5](https://www.sqlite.org/fts5.html)、[Backup](https://www.sqlite.org/backup.html)
- OWASP：[Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)、[Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)、[Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)、[File Upload](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)、[LLM Top 10](https://genai.owasp.org/llm-top-10/)
- [JWT 介绍](https://jwt.io/introduction)；PortSwigger 靶场：[XSS](https://portswigger.net/web-security/cross-site-scripting)、[IDOR](https://portswigger.net/web-security/access-control/idor)、[CSRF](https://portswigger.net/web-security/csrf)

## 前端

- [Learn CSS](https://web.dev/learn/css)、[Learn JavaScript](https://web.dev/learn/javascript)、[Learn Accessibility](https://web.dev/learn/accessibility)，Google
- MDN：[SSE](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)、[Readable streams](https://developer.mozilla.org/en-US/docs/Web/API/Streams_API/Using_readable_streams)、[CSS 变量](https://developer.mozilla.org/en-US/docs/Web/CSS/Using_CSS_custom_properties)
- [内容安全策略（CSP）](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Guides/CSP) **[中]**，MDN；[CSP Evaluator](https://csp-evaluator.withgoogle.com)，Google
- [React 哲学](https://zh-hans.react.dev/learn/thinking-in-react) **[中]**；[Build your own React](https://pomb.us/build-your-own-react/)，Rodrigo Pombo
- [Full Stack open](https://fullstackopen.com/zh/)，赫尔辛基大学 **[中]**

## 测试、部署、工程

- [Write tests](https://kentcdodds.com/blog/write-tests)、[Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html)、[Vitest](https://vitest.dev/guide/)、[Playwright](https://playwright.dev/docs/best-practices)
- 调试：[A debugging manifesto](https://jvns.ca/blog/2022/12/08/a-debugging-manifesto/)，Julia Evans；[The Debugging Book](https://www.debuggingbook.org/)，Andreas Zeller；[git bisect](https://git-scm.com/docs/git-bisect)
- [Docker 入门](https://docs.docker.com/get-started/)、[最佳实践](https://docs.docker.com/build/building/best-practices/)、[多阶段构建](https://docs.docker.com/build/building/multi-stage/)；[Caddy 反向代理](https://caddyserver.com/docs/quick-starts/reverse-proxy)；[Express behind proxies](https://expressjs.com/en/guide/behind-proxies.html)；[GitHub Actions](https://docs.github.com/en/actions/get-started/quickstart)；[Google SRE](https://sre.google/books/)
- 性能和内存：[Profiling](https://nodejs.org/en/learn/getting-started/profiling)、[Heap Snapshot](https://nodejs.org/en/learn/diagnostics/memory/using-heap-snapshot)，Node 官方
- [Learn Git Branching](https://learngitbranching.js.org/) **[中]**，在网页里动手练 Git，图形化；[Pro Git](https://git-scm.com/book/zh/v2) **[中]**；[Refactoring](https://refactoring.com)；[Google 代码评审指南](https://google.github.io/eng-practices/)；[Keep a Changelog](https://keepachangelog.com/en/1.1.0/)；[Semantic Versioning](https://semver.org)
- [MIT：计算机教育中缺失的一课](https://missing.csail.mit.edu/) **[中]**（[社区译本](https://missing-semester-cn.github.io/)）

## 怎么学得牢

- [How To Remember Anything Forever-ish](https://ncase.me/remember/)，Nicky Case：能玩的漫画，讲间隔重复

## 值得长期关注的人

- [Simon Willison](https://simonwillison.net/)：每天跟踪 AI 应用的真实进展，冷静、可信
- [Julia Evans](https://jvns.ca)：把底层知识讲得有趣
- [Dan Luu](https://danluu.com)：用数据讨论工程问题
- [Lilian Weng](https://lilianweng.github.io/)：AI 研究综述

## 怎么判断一篇技术文章值不值得读

1. 作者自己做过吗？有没有代码、数据，或者讲过失败的经历？
2. 有没有日期？AI 领域超过一年的，原理可以看，具体接口要核对。
3. 说了缺点吗？只讲好处的，多半是广告。
4. 能找到它的来源吗？能找到，就去读原文。
