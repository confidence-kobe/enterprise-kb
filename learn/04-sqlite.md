# 第 4 章　SQLite 数据库

> **学完你能**：设计表，看懂查询为什么慢，知道什么时候必须用事务，安全地升级线上的表结构。
> **实验**：`node learn/labs/04-sqlite.mjs`（六个小实验，全部自动核对）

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

1. 实验里把 `db.pragma('foreign_keys = ON')` 删掉再跑，哪几个结论会失败？
2. 有人说"我给每一列都建上索引，查询就都快了"。哪里不对？

<details><summary>答案</summary>

1. 注意看 better-sqlite3 的行为：它默认就替你打开了外键，所以删掉这一行实验仍然通过。改成 `foreign_keys = OFF`，实验会在事务那一步停下来报错：第二条不合法的数据被收下了，没有触发撤销。后面的级联也会跟着失效。**项目里仍然显式写出来，是为了不依赖库的默认值。**
2. 每次写入都要更新所有索引，写入变慢、文件变大；而且一次查询通常只用得上一个索引。先看哪些查询慢，再针对它建。
</details>

## 深入学习

- [Use The Index, Luke](https://use-the-index-luke.com/)（英文，Markus Winand，全书免费）：讲索引最好的资料，没有之一。
- [Query Planning](https://www.sqlite.org/queryplanner.html) 和 [Write-Ahead Logging](https://www.sqlite.org/wal.html)（英文，SQLite 官方）：官方文档写得像教科书，图很清楚。

## 过关标准

- [ ] 能用 `EXPLAIN QUERY PLAN` 判断一个查询走没走索引
- [ ] 能举一个"不用事务就会出错"的例子
- [ ] 能解释什么叫幂等，以及为什么升级脚本需要它

下一章：[登录与权限](05-auth.md)
