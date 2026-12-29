# 第 18 章　测试

> **学完你能**：写出真的能抓到 bug 的测试，知道每一层测什么，测试那些依赖大模型的代码。
> **实验**：`node learn/labs/18-mutation-test.mjs`

## 为什么要写测试

不是为了证明代码没问题，而是为了**以后敢改**。项目把 2,596 行的 `server.ts` 拆成了十几个文件，拆完行为一点没变。敢这么做，靠的是测试一个字没改，却全部通过。

没有测试的代码会慢慢没人敢动，最后只能重写。

## 一个测试长什么样

```ts
it('别人的知识库读不到', async () => {
  // 准备
  const kb = await 张三建一个知识库()
  // 行动
  const res = await request(app).get(`/api/kbs/${kb.id}/docs`).set('Authorization', 李四的令牌)
  // 断言
  expect(res.status).toBe(403)
})
```

测试框架（Vitest）没有魔法，实验里用十来行就写了一个迷你版：运行函数，抛了错就是失败。

## 三层，各测各的

| 层 | 例子 | 速度 | 抓什么 |
|---|---|---|---|
| **单元测试** | `test/citationCheck.test.ts`：给一段文字，看核对结果 | 毫秒 | 逻辑、边界情况 |
| **接口测试** | `test/server.test.ts`：用 supertest 真的发请求，配临时数据库 | 几十毫秒 | 权限、状态码、各部分能不能配合 |
| **浏览器测试** | `e2e/app.e2e.ts`：Playwright 打开真的浏览器点 | 秒 | 按钮能不能点、脚本有没有报错 |

越往下越慢、越容易因为无关原因失败，所以数量越少。但只有最后一层能发现"页面打开是白的"。

让代码好测的秘诀是写**纯函数**：同样的输入总是得到同样的输出，不碰数据库和网络。`checkCitations`、`chunkDocument`、`buildTrustedHistory`、`groupKnowledgeGaps` 都是。数据从外面传进来，测试就只需要一行准备。

## 你的测试真的有用吗？

实验故意在代码里种下三个 bug，然后跑三组测试：

- 只测"正常情况"的那组，**只抓到一个**。
- 加上几个例子，抓到两个。
- 认真测边界的，三个全抓到。

三组测试在没有 bug 时全是绿色，看起来一模一样。这个方法叫**变异测试**。平时不用工具也能做：

> **写完测试，故意把代码改坏一处，看测试会不会变红。不变红，这个测试就没有用。**

边界情况的清单：空的、只有一个的、刚好等于上限的、超过一个的、重复的、没有权限的、中文和表情符号的。

## 怎么测试用了大模型的代码

大模型每次回答都不一样，而且要花钱。分成两件事：

1. **测程序逻辑：换成假模型。** `e2e/mock-llm.mjs` 是一个只有几十行的假服务，问题里含"补贴"就回答"未找到"，含"出处"就带上引用。于是流式、出处、待补知识都能稳定地测。
2. **测回答质量：用评测集和真模型。** 见第 15 章。它不放进每次提交都跑的检查里。

**不要混在一起。** 把真模型放进普通测试，会得到时绿时红的结果。大家很快就学会"再跑一遍就好"，测试也就失去了意义。

## 练习

1. 运行 `npm run test`。然后在 `src/toolScope.ts` 里把 `isWithinDirs` 改成永远返回 `true`，再跑一遍。哪些测试变红了？看完用 `git checkout src/` 还原。
2. 重现第 10 章的行号 bug：在 `src/db.ts` 的 `searchDocContent()` 里去掉 `chunk_line` 的加 1，跑 `npx vitest run test/server.test.ts`。哪个测试变红了？读一读它，说说为什么要准备两份文档。看完还原。
3. "测试覆盖率 100%"说明什么？

<details><summary>答案</summary>

1. `test/toolScope.test.ts` 里的越界测试会失败。这就是手工版的变异测试，也证明了安全边界真的有人看守。
2. "检索结果的行号从 1 开始"会失败，MCP 的测试也会。一份文档的关键词在第 1 行，检查边界；另一份在第 5 行，防止有人用"0 就当作 1"蒙混过关。它还用假模型记下收到的内容，断言里面是 `:1]` 而不是 `:0]`。修 bug 时要**先看到测试失败再修复**，否则你不知道它有没有测到点子上。
3. 只说明每一行都被执行过，不说明结果被检查过。实验里第一组测试的覆盖率也可以很高。
</details>

## 深入学习

- [Write tests. Not too many. Mostly integration.](https://kentcdodds.com/blog/write-tests)（英文，Kent C. Dodds）：短文，讲该把力气花在哪。
- [The Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html)（英文，Martin Fowler 网站）
- [Playwright Best Practices](https://playwright.dev/docs/best-practices)（英文，官方）
- [Vitest Guide](https://vitest.dev/guide/)（英文，官方，网站可以切换中文）

## 过关标准

- [ ] 能说出三层测试各抓什么问题
- [ ] 写过一个"先红后绿"的测试
- [ ] 能解释为什么不在普通测试里调用真模型

下一章：[部署、备份与运维](19-ship.md)
