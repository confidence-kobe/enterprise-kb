# 第 5 章　登录与权限

> **学完你能**：说清"你是谁"和"你能做什么"的区别，正确地存密码，看懂 JWT，给任何一条接口配上权限检查。
> **实验**：`node learn/labs/05-auth.mjs`、`node learn/labs/05b-attack-api.mjs`　**演示**：[演示台](interactive/index.html)的"JWT"

## 两个问题，别混在一起

| | 问的是 | 失败时返回 | 项目里 |
|---|---|---|---|
| **认证** | 你是谁？ | 401 | `requireAuth()` |
| **授权** | 你能对**这个东西**做**这件事**吗？ | 403 | `canUserAccessKb()`、`canWriteKb()`、`canManageKb()` |

真实世界里最常见的漏洞不是密码被破解，而是**只做了认证，忘了授权**：登录的人把地址里的 `/api/kbs/3` 改成 `/api/kbs/4`，就看到了别人的资料。它在 OWASP 最近几版的风险榜上都排第一。

## 密码：故意算得慢

绝不能存密码原文，要存**哈希**：一种只能单向计算的指纹。但用哪种哈希，差别极大。

- **SHA-256** 很快。显卡每秒能试几十亿个，常见密码瞬间就被撞出来。
- **bcrypt** 故意慢。项目里算一次约几十毫秒，登录的人没感觉，想猜十亿次的人就要算几年。

bcrypt 还会自动加**盐**（一段随机数），所以两个人用同样的密码，存下来的哈希也不一样，攻击者没法预先算好一张大表来查。

`bcrypt.hash(plain, 10)` 里的 10 是成本，每加 1，时间翻一倍。

> 如果是全新项目，OWASP 现在优先推荐 Argon2id，bcrypt 是可以接受的老牌选择。

### 那 API 密钥为什么用 SHA-256？

因为密钥是程序生成的 192 位随机数，没有"常见密钥"可猜，慢没有意义。而它每个请求都要校验一次，用 bcrypt 会拖慢所有调用。

**同一个工具，在一处是错的，在另一处是对的，关键是想清楚它在防什么。**

## JWT：盖了章的通行证

登录成功后，服务器发给浏览器一个字符串，分三段：

```
eyJhbGciOiJIUzI1NiJ9 . eyJ1c2VySWQiOjcsInR2IjowfQ . Lr6rtJQ1B2RT…
      头部：用什么算法          内容：用户 7，版本 0            签名
```

前两段只是 Base64 编码，**谁都能解开看**。签名是用服务器的密钥，对前两段算出来的。改动内容的任何一个字，签名就对不上。

```
签名 = HMAC-SHA256(头部 + "." + 内容, 服务器密钥)
```

所以有三条推论：

1. 内容里不能放秘密。
2. 密钥泄露，等于任何人都能伪造任何身份。所以 `resolveJwtSecret()` 发现生产环境还在用示例密钥，会**直接拒绝启动**。
3. 服务器不用存任何东西就能验证，这是 JWT 的卖点。

### 卖点也是缺点：发出去就收不回来

员工离职了，账号删了，他手里的 Token 在过期之前依然有效。项目的解决办法是 `token_version`：

- 用户表里存一个版本号，签 Token 时写进去（`tv`）。
- 每个请求都查一次数据库，版本不一致就拒绝。
- 改密码、改角色时版本号加一，旧 Token 全部立即作废。

`requireAuth` 里还有一个容易忽略的细节：角色用的是**数据库里的当前值**，不是 Token 里写的值。

你可能会问：既然每次都要查库，那还要 JWT 干什么？问得好。对单台服务器的内部系统，"随机会话编号存数据库"完全可以胜任，甚至更简单。这是一个值得你自己权衡的设计。

## 令牌放在浏览器的哪里

| | `localStorage`，自己放进请求头 | 带 `HttpOnly` 的 Cookie |
|---|---|---|
| 谁来带上 | 你的 JavaScript | 浏览器自动带 |
| 页面被注入脚本（XSS，第 17 章） | 令牌会被直接读走 | 脚本读不到令牌，但仍能以你的身份发请求 |
| 别的网站冒充你发请求（CSRF） | 天生不怕，别人的网页没法替你加请求头 | 要防：设置 `SameSite`，或者检查 `Origin` |

项目用的是左边：令牌存在 `localStorage`，放进 `Authorization` 请求头。好处是简单，而且同一套接口也能给 API 密钥用；代价是一旦出现 XSS，令牌就没了，所以第 17 章的净化一步都不能省。新做一个只给浏览器用的网站，很多安全资料更推荐右边。

**没有哪一边绝对安全，要紧的是知道自己选的那边怕什么。**

## 亲手攻破一个接口

第二个实验是一个"每个接口都要求登录"的小系统，看起来挺安全，三下就攻破了：

| 攻击 | 怎么做 | 少了哪一行 |
|---|---|---|
| **越权访问**（IDOR） | 把 `/salary/101` 改成 `/salary/102` | 没查这一份是不是他的 |
| **批量赋值** | 改昵称时多塞一个 `"role": "admin"` | `Object.assign(user, req.body)` 照单全收 |
| **跨站请求伪造**（CSRF） | 恶意网页里藏一个自动提交的表单 | Cookie 没有限制 `SameSite` |

第二种特别隐蔽，因为代码看起来简洁又正常。项目里的写法是逐个取出需要的字段：

```ts
const { name, description, system_prompt } = req.body     // 多塞的一概不看
```

> **写完一个接口，换上攻击者的帽子问三句：编号换成别人的会怎样？多塞几个字段会怎样？不登录会怎样？**

## 三个细节，看出工程水平

**1. 响应快慢也会泄密。** 用户名不存在时如果直接返回，比"密码错误"快几十毫秒，攻击者用秒表就能试出谁有账号。`verifyLogin()` 在用户不存在时，也拿一个假哈希 `DUMMY_HASH` 认真算一遍。

**2. 限速。** `loginRateLimit` 按"IP + 用户名"计数，15 分钟最多 10 次。只按 IP，全公司共用一个出口时会互相连累；只按用户名，别人可以故意把你锁在外面。

**3. 白名单。** API 密钥能调用什么，`isApiKeyAllowed()` 列的是"**允许**哪些"，不是"禁止哪些"。以后有人新加了写接口却忘了这回事，默认就是安全的。**忘记的代价应该是"不能用"，而不是"出事故"。**

## 练习

**先动手写**：[编程练习](katas/katas.mjs)第 4 题，限速，而且不漏内存。写完运行 `node learn/katas/check.mjs 4`。

1. 在演示台里把角色改成 `admin`，再勾上"偷到了密钥"。为什么页面说改了也没用？那偷到密钥到底有多严重？
2. `qaRateLimit` 按用户限制每分钟 20 次。它主要防的是什么？
3. 一个知识库设成了"公开"。普通用户能往里面上传文档吗？去 `src/access.ts` 找答案。
4. 在第二个实验里，把修复三的 `SameSite=Lax` 改成 `SameSite=None`，攻击三会怎样？别的两处修复还有用吗？
5. 从 `src/routes/` 里挑一个带 `:id` 的接口，找出它在哪一行检查了"这个人能不能动这一份"。

<details><summary>答案</summary>

1. 因为角色以数据库为准。但攻击者可以把 `userId` 改成管理员的编号，再猜对版本号（通常是 0），就成了真正的管理员。所以仍然是最严重的事故，必须马上更换密钥。
2. 主要防费用失控。每次提问都要调用付费模型，一个泄露的密钥或写错的脚本，能在一夜之间刷出巨额账单。
3. 不能。看 `canWriteKb` 上方的注释："公开知识库对其他人只读"。读和写要分开授权。
4. 密码又被改掉了。三处修复各防各的，少一处就漏一处。现在的 Chrome 会把没写 `SameSite` 的 Cookie 当作 `Lax`，但不要依赖默认值，自己写清楚。
5. 例如 `src/routes/docs.ts` 里，大多数接口一开头就用 `canUserAccessKb()` 或 `canWriteKb()` 检查，不通过就返回 403。养成习惯：先找这一行，再看别的。
</details>

## 深入学习

- [The Copenhagen Book](https://thecopenhagenbook.com/)（英文，免费）：从零实现认证的最佳指南，短小精确。
- PortSwigger 的 [IDOR](https://portswigger.net/web-security/access-control/idor) 和 [CSRF](https://portswigger.net/web-security/csrf)（英文，免费）：带在线靶场，亲手攻一遍。
- [Mass Assignment](https://cheatsheetseries.owasp.org/cheatsheets/Mass_Assignment_Cheat_Sheet.html)（英文，OWASP）：批量赋值的各种防法。
- [OWASP：Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) 和 [Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)（英文）：行业公认的做法清单。
- [Introduction to JSON Web Tokens](https://jwt.io/introduction)（英文）

## 过关标准

- [ ] 能解释为什么密码用 bcrypt、API 密钥用 SHA-256
- [ ] 能说出 JWT 防什么、不防什么
- [ ] 能说出令牌放 `localStorage` 和放 Cookie 各怕什么
- [ ] 看到一条带编号的接口，第一反应是问"有没有检查这个人能不能看这个编号"

下一章：[文件、解析与路径安全](06-files.md)
