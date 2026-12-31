# 第 4 章　SQLite 数据库

> **学完你能**：设计表，写出常用的查询，看懂查询为什么慢，知道什么时候必须用事务，安全地升级线上的表结构。
> **实验**：`node learn/labs/04-sqlite.mjs`、`node learn/labs/04b-queries.mjs`

## 问题：为什么不直接存成文件

把用户存进 `users.json` 当然可以，直到：两个人同时注册，后写的覆盖了先写的；写到一半断电，文件只剩半截；十万条记录，每次都要全部读出来找一个人。数据库就是把这些问题一次解决掉的软件。

SQLite 特别在于：它**不是一个服务，只是一个库加一个文件**。不用安装、不用管理员、备份就是一份文件。代价是只适合单台服务器。对"一家公司内部用"来说，这笔交换非常划算。

## 六件必会的事

### 1. 占位符，永远不要拼字符串

```ts
db.prepare('SELECT * FROM users WHERE username = ?').get(username)
```

如果写成 `` `… WHERE username = '${username}'` ``，有人输入 `' OR '1'='1`，条件就永远成立了。这叫 SQL 注入。用 `?`，输入永远只是数据，不会变成命令。

### 2. 索引：书后面的目录

没有索引，数据库只能一行一行翻。实验里 20 万行查 20 次，从一百多毫秒降到不到 1 毫秒。用 `EXPLAIN QUERY PLAN` 看它打算怎么查：

- `SCAN`：全表扫描，数据一多就慢
- `SEARCH … USING INDEX`：走索引

索引不是免费的，每次写入都要多更新一份目录，所以只给经常查的列建。项目里 `idx_msg_conv_seq ON messages(conversation_id, seq)` 是一个好例子：先按对话找，再按顺序排，一个索引把两件事都办了。

### 3. 事务：要么全成，要么全不成

保存一份文档要写文档表，还要写几十个分块。写到一半失败，就会留下搜得到却打不开的"幽灵"。包进事务里，失败时全部撤销：

```ts
db.transaction(() => { insertDoc(); insertChunks() })()     // 注意最后还有一对括号，才是执行
```

事务还有一个好处：**快**。一万次写入放进一个事务，只需要向磁盘确认一次。

### 4. 外键和级联

`REFERENCES knowledge_bases(id) ON DELETE CASCADE` 的意思是：文档必须属于一个真实存在的知识库；知识库删了，文档自动跟着删。

SQLite 出于历史原因**默认不检查外键**，所以 `src/db.ts` 一打开数据库就执行 `PRAGMA foreign_keys = ON`。忘了这一行，上面的约束就只是装饰。

### 5. WAL：读写互不等待

默认模式下，有人在写，读的人可能要等。`PRAGMA journal_mode = WAL` 之后，新数据先写进旁边的 `-wal` 文件，读的人继续看旧的完整版本，两边互不打扰。代价见[第 19 章](19-ship.md)：直接复制主文件来备份，会悄悄丢数据。

### 6. 幂等迁移：升级时不出事

线上的数据库已经有数据，你想加一列。项目的做法是每次启动都把建表和加列执行一遍，已经存在就跳过：

```ts
try { db.exec('ALTER TABLE documents ADD COLUMN summary TEXT') } catch { /* 列已存在 */ }
```

"做一遍和做十遍结果一样"叫**幂等**。于是新安装和从任何旧版本升级，走的是同一段代码。这种写法的缺点是 `catch` 会把别的错误也吞掉；更大的项目会用一张表记录"已经执行到第几号迁移"。

## 写查询：会这几样，就能看懂项目里绝大多数 SQL

没学过 SQL 的话，先花两小时做完 [SQLBolt](https://sqlbolt.com)，再看第二个实验。那里的每一条都是新手会踩、而且**不会报错**的坑：

| 写法 | 做什么 | 坑 |
|---|---|---|
| `JOIN` | 把两张表按编号拼起来 | 只留下两边都有的。没有文档的知识库会从结果里消失 |
| `LEFT JOIN` | 左边的一个都不能少，右边没有就填空 | 数个数要写 `COUNT(docs.id)`。写 `COUNT(*)`，空库会数成 1 |
| `GROUP BY` | 先分堆，再对每堆求个数、总和 | 选出来的列，要么是分堆的依据，要么是算出来的 |
| `IS NULL` | 找没填的 | `NULL` 不等于任何东西。`folder <> '人事'` 不包含没填文件夹的 |
| `COALESCE(a, b)` | `a` 没填就用 `b` | 项目里 `COALESCE(updated_at, created_at)` 就是"没改过就算创建时间" |

**N+1 查询**也很常见：先查出 100 份文档，再在循环里为每一份查一次知识库名字，一共 101 次。写成 `JOIN` 只要一次。SQLite 就在进程里，查一次只要几微秒，它的官方文档甚至说"很多小查询没关系"；可数据库一旦在网络另一头，每次多花 1 毫秒，页面就肉眼可见地慢。

## 两个人同时点了按钮

```js
const n = read(id)                 // 读到 0
await checkPermission()            // 让出线程，别人插进来，也读到 0
write(id, n + 1)                   // 两个人都写 1，少了一个
```

实验里十个人同时点赞，结果只有 1。Node 只有一条线程，也会这样，因为 `await` 那一刻就让出去了。这类 bug 最难查：自己测永远正常，人一多才偶尔出错。三个办法，优先用前面的：

1. **让数据库自己算**：`UPDATE votes SET n = n + 1`，一步完成，没有空隙。
2. **让约束来守规矩**：不要"先查有没有，再插入"，而是给列加上唯一约束，再用 `INSERT … ON CONFLICT DO UPDATE`。项目的待补知识、点赞点踩都是这么写的。
3. **把读和写放进同一个事务**，中间不要有 `await`。

> **看到"先读，再判断，再写"，就问一句：这中间别人能不能插进来？**

## 项目里的表

| 表 | 放什么 | 值得注意 |
|---|---|---|
| `users` `api_keys` | 账号和密钥 | 只存哈希，不存原文 |
| `knowledge_bases` `kb_access` | 知识库和成员 | `kb_access` 用两列一起做主键，天然防止重复加入 |
| `documents` `doc_versions` | 文档信息和历史版本 | 文件原文在磁盘上，数据库只存信息 |
| `doc_fts` `doc_chunks` `doc_chunk_vectors` | 全文索引、分块映射、向量 | 第 11、12 章 |
| `conversations` `messages` | 对话 | `seq` 保证工具调用和结果的顺序不乱 |
| `gap_events` `gap_status` `gap_checks` | 答不上来的问题 | 主键里用 0 代替 `NULL`，因为 SQL 里两个 `NULL` 不算相等 |
| `audit_events` | 谁在什么时候做了什么 | 只增不改 |

## 练习

**先动手写**：[编程练习](katas/katas.mjs)第 3 题，一条 SQL 列出看得见的知识库。写完运行 `node learn/katas/check.mjs 3`。

1. 实验里把 `db.pragma('foreign_keys = ON')` 删掉再跑，哪几个结论会失败？
2. 有人说"我给每一列都建上索引，查询就都快了"。哪里不对？
3. 第二个实验的第六部分，把 `await sleep(5)` 移到读取**之前**，还会少吗？为什么？
4. 写一条查询：每个知识库里最大的那份文档有多大，空库也要列出来，显示 0。

<details><summary>答案</summary>

1. 注意看 better-sqlite3 的行为：它默认就替你打开了外键，所以删掉这一行实验仍然通过。改成 `foreign_keys = OFF`，实验会在事务那一步停下来报错：第二条不合法的数据被收下了，没有触发撤销。后面的级联也会跟着失效。**项目里仍然显式写出来，是为了不依赖库的默认值。**
2. 每次写入都要更新所有索引，写入变慢、文件变大；而且一次查询通常只用得上一个索引。先看哪些查询慢，再针对它建。
3. 不会，结果是 10。读和写挨在一起，中间没有 `await`，别人就插不进来。但这很脆弱：以后有人在中间加一行 `await`，bug 就回来了，所以还是写成 `n = n + 1` 更稳。
4. `SELECT kbs.name, COALESCE(MAX(docs.size), 0) FROM kbs LEFT JOIN docs ON docs.kb_id = kbs.id GROUP BY kbs.id`
</details>

## 深入学习

- [SQLBolt](https://sqlbolt.com)（英文，免费）：在网页里边学边写，零基础从这里开始。
- [SQL queries don't start with SELECT](https://jvns.ca/blog/2019/10/03/sql-queries-don-t-start-with-select/)（英文，Julia Evans）：一张图讲清查询的执行顺序，很多困惑会一下子解开。
- [Many Small Queries Are Efficient In SQLite](https://www.sqlite.org/np1queryprob.html)（英文，SQLite 官方）
- [Use The Index, Luke](https://use-the-index-luke.com/)（英文，Markus Winand，全书免费）：讲索引最好的资料，没有之一。
- [Query Planning](https://www.sqlite.org/queryplanner.html) 和 [Write-Ahead Logging](https://www.sqlite.org/wal.html)（英文，SQLite 官方）：官方文档写得像教科书，图很清楚。

## 过关标准

- [ ] 能用 `EXPLAIN QUERY PLAN` 判断一个查询走没走索引
- [ ] 能举一个"不用事务就会出错"的例子
- [ ] 能说出 `JOIN` 和 `LEFT JOIN` 的区别
- [ ] 看到"先读再写"的代码，能指出两个人同时操作会怎样
- [ ] 能解释什么叫幂等，以及为什么升级脚本需要它

下一章：[登录与权限](05-auth.md)
