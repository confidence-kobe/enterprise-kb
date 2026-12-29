# 第 3 章　HTTP 与 Express

> **学完你能**：看懂任何一条接口，自己加一条接口，知道什么该返回 400、401、403 还是 404。
> **实验**：`node learn/labs/03-mini-express.mjs`（用不到 60 行写一个迷你 Express）

## 问题：浏览器和服务器怎么说话

HTTP 就是一问一答的纯文本格式。浏览器发出：

```http
POST /api/kbs/3/ask HTTP/1.1
Authorization: Bearer eyJhbGci…
Content-Type: application/json

{"question":"年假有几天？"}
```

四样东西：**动作**（POST）、**地址**、**请求头**（附加说明）、**正文**。服务器回一个**状态码**、响应头和正文。

| 状态码 | 意思 | 项目里的例子 |
|---|---|---|
| 200 / 201 / 202 | 成功 / 已创建 / 已收下 | MCP 收到不需要回复的通知，返回 202 |
| 400 | 你发的内容不对 | "问题不能为空" |
| 401 | 我不知道你是谁 | Token 过期 |
| 403 | 我知道你是谁，但你不能做这件事 | 不是知识库成员 |
| 404 | 没有这个东西 | 知识库不存在 |
| 413 / 429 | 太大了 / 太频繁了 | 文件超过 50 MB；一分钟问了 20 次以上 |
| 500 | 我自己出错了 | 任何没料到的异常 |

记住一条就够：**4 开头是对方的问题，5 开头是我们的问题。**

## 原理：中间件是一条流水线

Express 的核心想法非常简单：请求依次经过一串函数，每个函数要么**结束响应**，要么调用 `next()` **交给下一个**。

```ts
app.post('/api/kbs/:id/ask', requireAuth, qaRateLimit, async (req, res) => { … })
//                           ① 查登录     ② 查次数     ③ 真正干活
```

`requireAuth` 发现没登录，直接回 401，不调用 `next()`，后面两个就根本不会执行。权限检查因此可以写一次，用在七十多条接口上。

跑一遍实验，它用普通的 `node:http` 写出了同样的机制。看懂那几十行，Express 对你就没有秘密了。

## 这个项目怎么组织

`src/server.ts` 只有两百多行，只做"装配"，从上到下就是请求经过的顺序：

1. 安全响应头（`X-Frame-Options: DENY` 等），放最前面，任何响应都带着
2. 跨域规则（CORS）
3. 解析 JSON，限制 4 MB
4. 静态文件（`public/`）
5. `registerAuthRoutes(app)`、`registerQaRoutes(app)`……十几组接口，每组一个文件
6. **最后**是错误处理函数，接住前面所有没处理的异常

第 6 步有四个参数 `(err, req, res, next)`，Express 就靠参数个数认出它。它把细节写进服务器日志，只回给用户一句"服务器内部错误"。**把报错原文发给用户，等于告诉攻击者你的目录结构和库版本。**

### CORS 是什么

浏览器有一条保护规则：`evil.com` 的网页可以向你的网站发请求，但默认**读不到回应**。CORS 响应头是服务器说"这个来源可以读"。项目在生产环境默认谁都不放行，除非设置 `CORS_ORIGIN`。注意，它只约束浏览器，拦不住命令行工具，所以不能代替登录检查。

## 动手：加一条接口

目标：`GET /api/kbs/:id/doc-count` 返回文档数量。先自己写，再对照：

<details><summary>参考写法</summary>

在 `src/routes/docs.ts` 的 `registerDocRoutes` 里加上：

```ts
app.get('/api/kbs/:id/doc-count', requireAuth, (req: AuthRequest, res) => {
  const kbId = Number(req.params.id)
  if (!canUserAccessKb(req.user!.userId, kbId) && req.user!.role !== 'admin') {
    res.status(403).json({ error: '无权限' }); return
  }
  res.json({ count: countDocs(kbId) })
})
```

三个要点：接了 `requireAuth`；检查了**这个用户**能不能看**这个知识库**，只查登录是不够的；`return` 不能漏，否则会回应两次。

学完用 `git checkout src/` 还原。
</details>

## 练习

1. 如果把错误处理函数挪到所有路由前面，会怎样？
2. 为什么登录失败时，项目统一说"用户名或密码错误"，而不是分别说明？

<details><summary>答案</summary>

1. 它接不到后面路由的错误。Express 只会往后找错误处理函数。
2. 分开说等于告诉对方"这个用户名存在"，他就可以专心猜密码了。第 5 章还会讲到，连**响应快慢**都可能泄露这一点。
</details>

## 深入学习

- [MDN：HTTP](https://developer.mozilla.org/zh-CN/docs/Web/HTTP)（中文，Mozilla 维护）：最权威的参考，先读"概述"和"状态码"。
- [Using middleware](https://expressjs.com/en/guide/using-middleware.html)（英文，Express 官方）
- [High Performance Browser Networking](https://hpbn.co/)（英文，Ilya Grigorik，全书免费）：想知道一次请求在网络上到底经历了什么，读这本。
- [Full Stack open](https://fullstackopen.com/zh/)（中文，赫尔辛基大学，免费）：想系统练一遍前后端，跟这门课。

## 过关标准

- [ ] 能说清 401 和 403 的区别
- [ ] 能解释 `next()` 的作用，以及不调用会怎样
- [ ] 自己加的接口能用，而且没登录时返回 401

下一章：[SQLite](04-sqlite.md)
