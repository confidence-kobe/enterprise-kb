# 覆盖清单

项目用到的每一样技术、每一个源文件，在哪一章讲。`node learn/check.mjs` 会核对这张表没有遗漏。

## 依赖

| 依赖 | 做什么 | 章 |
|---|---|---|
| `express` | Web 框架 | 3 |
| `cors` | 跨域规则 | 3 |
| `better-sqlite3` | 数据库 | 4、11、19 |
| `bcryptjs` | 密码哈希 | 5 |
| `jsonwebtoken` | 登录令牌 | 5 |
| `multer` | 接收上传 | 6 |
| `mammoth` | 读 Word | 6 |
| `exceljs` | 读 Excel | 6 |
| `officeparser` | 读 PowerPoint | 6 |
| `pdf-parse` | 读 PDF | 6 |
| `tesseract.js` | 文字识别 | 6 |
| `@tesseract.js-data/chi_sim` | 中文识别数据，随包安装，不用联网 | 6 |
| `@tesseract.js-data/eng` | 英文识别数据 | 6 |
| `openai` | 调用兼容接口的模型 | 9、13 |
| `claude-tools-kit` | 本地包，提供 Read、Glob、Grep 工具 | 13 |
| `undici` | 发请求，支持公司代理 | 19 |
| `marked` | Markdown 转 HTML | 17 |
| `dompurify` | 净化 HTML | 14、17 |
| `@fontsource-variable/inter` | 字体，由自己的服务器提供 | 17 |
| `dotenv` | 读取 `.env` | 19 |
| `typescript` | 类型检查和编译 | 2 |
| `tsx` | 开发时直接运行 TypeScript | 2 |
| `vitest` | 单元和接口测试 | 18 |
| `supertest` | 在测试里发请求 | 18 |
| `@playwright/test` | 浏览器测试 | 18 |

`@types/` 开头的包只提供类型说明，见第 2 章。

## 源文件

建议的精读顺序：**`citationCheck.ts` → `toolScope.ts` → `executor.ts` → `documentChunker.ts` → `auth.ts` → `indexQueue.ts` → `db.ts` 的检索部分**。

| 文件 | 职责 | 章 |
|---|---|---|
| `src/server.ts` | 装配和启动 | 3 |
| `src/shutdown.ts` | 平稳停机 | 19 |
| `src/config.ts` `src/env.ts` | 读配置，解析环境变量 | 1、19 |
| `src/nodeVersion.ts` | 启动时检查 Node 版本 | 19 |
| `src/db.ts` | 表结构、查询、检索 | 4、11、12 |
| `src/auth.ts` `src/access.ts` `src/rateLimit.ts` | 认证、授权和审计、限速 | 5 |
| `src/upload.ts` `src/fileTypes.ts` `src/documentStore.ts` | 接收、限制和存放文件 | 6 |
| `src/documentText.ts` `src/pdfText.ts` `src/ocr.ts` | 取出文字 | 6 |
| `src/folderSync.ts` | 文件夹同步 | 6 |
| `src/indexQueue.ts` | 索引队列和 OCR 队列 | 7 |
| `src/runInWorker.ts` `src/extractInWorker.ts` `src/extractWorker.ts` | 工作线程 | 7 |
| `src/prompt.ts` | 系统提示词 | 9 |
| `src/documentChunker.ts` | 分块 | 10 |
| `src/embedding.ts` | 生成向量 | 12 |
| `src/executor.ts` `src/kbExecutor.ts` | 智能体循环，以及按知识库组装它 | 9、13 |
| `src/tools.ts` `src/toolAdapter.ts` | 工具定义，接入工具包 | 13 |
| `src/toolScope.ts` `src/redact.ts` | 限制访问范围，隐藏服务器路径 | 6、14 |
| `src/conversationHistory.ts` `src/messageCodec.ts` | 裁剪历史，消息存取的格式转换 | 14 |
| `src/citationCheck.ts` `src/citationFormat.ts` | 核对引用，统一出处的写法 | 15 |
| `src/knowledgeGaps.ts` | 待补知识 | 15 |
| `src/questionTerms.ts` `src/suggestions.ts` | 从问题取关键词、从标题生成示例问题，见下 | 11 |
| `src/weeklyReport.ts` | 周报，见下 | 18 |
| `src/mcp.ts` | MCP 协议 | 16 |
| `src/backup.ts` `src/backupScheduler.ts` `src/backupWorker.ts` `src/backup-cli.ts` | 备份与恢复 | 19 |
| `src/proxy.ts` | 出站代理 | 19 |

**不调用模型也能显得聪明：** `questionTerms.ts`、`suggestions.ts` 和 `weeklyReport.ts` 都只用规则。`suggestions.ts` 看到标题"住宿标准"，就生成"住宿标准是多少？"；看到"报销流程"，就生成"报销流程是怎样的？"。没有费用、没有延迟、不会出错，还能写测试。**先想想规则够不够用，再考虑模型。**

### 接口文件

| 文件 | 接口 | 章 |
|---|---|---|
| `src/routes/auth.ts` `src/routes/apiKeys.ts` `src/routes/admin.ts` | 登录、密钥、用户管理 | 5 |
| `src/routes/kbs.ts` `src/routes/docs.ts` | 知识库、文档、历史版本 | 3、6 |
| `src/routes/search.ts` `src/routes/suggestions.ts` | 搜索、示例问题 | 11 |
| `src/routes/qa.ts` | 提问 | 9、13 |
| `src/routes/conversations.ts` | 对话 | 14 |
| `src/routes/citations.ts` `src/routes/gaps.ts` | 核对、待补知识 | 15 |
| `src/routes/mcp.ts` | MCP | 16 |
| `src/routes/weekly.ts` `src/routes/stats.ts` | 周报、统计 | 18 |
| `src/routes/config.ts` `src/routes/backups.ts` | 模型设置、备份 | 19 |

### 其他目录

| 位置 | 内容 | 章 |
|---|---|---|
| `public/` | 聊天页和管理台 | 17 |
| `packages/claude-tools-kit/` | 通用工具包 | 2、13 |
| `test/` `e2e/` | 测试 | 18 |
| `eval/` `scripts/eval-qa.mjs` | 回答质量评测 | 15 |
| `scripts/bench-search.mjs` | 检索性能测量 | 11 |
| `scripts/upgrade-check.mjs` | 用旧版本的数据验证升级 | 4 |
| `scripts/codex-smoke.mjs` `scripts/full-smoke.mjs` | 冒烟检查：对着运行中的服务走一遍关键流程 | 18 |
| `Dockerfile` `docker-compose.yml` `.github/` | 部署和自动检查 | 19 |

## 项目没有用到，但你迟早会遇到的

课程只讲项目里真实存在的技术。下面这些没有涉及，按需要再学：

| 技术 | 什么时候需要 |
|---|---|
| React、Vue | 界面状态复杂，或者多人一起写前端 |
| PostgreSQL、Redis | 多台服务器，或者数据量很大 |
| 向量数据库、重排模型 | 几十万块以上，或者检索质量遇到瓶颈 |
| 微调 | 提示词和 RAG 都试过，风格或格式仍不达标 |
| 多智能体协作 | 单个智能体确实装不下的任务，先看第 13 章的提醒 |
| Python 机器学习生态 | 想训练或研究模型本身 |
