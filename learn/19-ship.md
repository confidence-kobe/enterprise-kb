# 第 19 章　部署、备份与运维

> **学完你能**：看懂 Dockerfile，搭一条自动检查流水线，把服务放到域名和 HTTPS 后面，做出真的能恢复的备份。
> **实验**：`node learn/labs/19-backup.mjs`、`node learn/labs/19b-proxy-shutdown.mjs`

## Docker："在我电脑上是好的"

Docker 把程序和它需要的一切（系统、Node、依赖）打包成一个**镜像**，在哪里运行都一样。正在运行的镜像叫**容器**。

项目的 `Dockerfile` 分两段，叫**多阶段构建**：

```dockerfile
FROM node:22-bookworm-slim AS build       # 第一段：编译用的车间
COPY package.json package-lock.json ./    # 先只复制依赖清单
RUN npm ci --ignore-scripts               # 依赖没变时，这一层直接用缓存
COPY src ./src
RUN npm run build && …

FROM node:22-bookworm-slim AS runtime     # 第二段：只带走成品
COPY --from=build …/dist ./dist
USER node                                 # 不用最高权限运行
HEALTHCHECK CMD …/healthz                 # 定时自查
```

四个值得记住的点：

1. **复制的顺序决定缓存。** 不常变的放前面。先复制源码再装依赖，每改一行代码都要重新下载全部依赖。
2. **成品不带工具。** 编译器和测试库留在车间里，镜像更小，被攻击的机会也更少。
3. **不用 root 运行。** 万一程序被攻破，对方拿到的权限也有限。
4. **数据不放在容器里。** 容器随时会被替换，数据要放在**卷**（volume）里。

`--ignore-scripts` 那一行上面有一大段注释，记录了一次真实的故障：数据库依赖升级后，CI 里的镜像构建突然失败。**注释最该写的不是"做了什么"，而是"为什么非这样不可"。**

## 配置放在环境变量里

同一份代码，开发和生产环境用不同的数据库和密钥。所以代码里不写任何环境相关的值，全部从 `.env` 或环境变量读。`.env` 永远不提交到 Git，只提交 `.env.example`。

更进一步的做法叫**快速失败**：生产环境用了示例密钥或默认管理员密码，程序直接拒绝启动。启动时失败，好过上线三个月后被人发现。

## CI：每次改动，自动检查一遍

`.github/workflows/ci.yml` 有三个任务，每次提交都跑：

| 任务 | 检查什么 |
|---|---|
| check | 编译、测试、依赖有没有已知漏洞 |
| e2e | 浏览器测试 |
| docker | 真的构建镜像、启动、等健康检查通过，再确认**用默认密码会被拒绝启动** |

最后一项尤其值得学：它不光检查"能做什么"，还检查"**不能做什么**"。安全规则很容易在某次改动里悄悄失效，而且没有人会发现。

推送一个版本标签（如 `v1.5.0`）则会触发 `release.yml`，自动打包并发布，发布说明从 `CHANGELOG.md` 里提取。

## 备份：没恢复过的，不算备份

第 4 章讲过 WAL：新数据先写进旁边的 `-wal` 文件。所以**直接复制 `.db` 文件会丢数据**。实验里写入 100 条，直接复制得到 0 条，用官方的在线备份接口 `db.backup()` 得到 100 条。

可怕的是，直接复制时没有任何报错。你会以为每天都有备份，直到需要它的那一天。

`src/backup.ts` 的完整做法：

1. 用 `db.backup()` 取得一致的快照，服务不用停。
2. 先写到带 `.partial` 后缀的目录，**全部完成再改名**。改名是一瞬间的事，所以看到正式名字的备份，一定是完整的。
3. 运行 `integrity_check` 检查，写一份清单记下数量和大小。
4. 定期清理旧的，只留最近几份。
5. 恢复时，**现有数据先改名保留**，不直接删除。

> **先写临时文件，再改名。** 这个技巧到处都能用：下载文件、写配置、生成报表。

## 放到公网：反向代理和 HTTPS

不要让 Node 直接面对外网。通常的做法是前面放一个**反向代理**：用户连它，它再转给你的程序。它替你管 HTTPS 证书、压缩和多个网站共用一台服务器。

最省事的是 Caddy，配置文件只有三行，证书自动申请、自动续期：

```
kb.example.com {
    reverse_proxy localhost:8080
}
```

多了一层，就会出现三件怪事，第二个实验全都能看到：

**1. 所有人的 IP 都变成了代理的 IP。** 登录限速按 IP 计数，全公司就成了"一个人"。代理会把真实地址写进 `X-Forwarded-For`，程序要设置 `TRUST_PROXY` 才会去读。

**2. 但没有代理时绝不能打开。** 这个请求头谁都能写。实验里直接访问，自称是 `8.8.8.8`，程序就信了，限速形同虚设。所以还要保证**别人绕不过代理**：Docker 发布的端口默认对外开放，而且会绕过 Ubuntu 的 `ufw` 防火墙。用这个项目的 Compose 部署时，在 `.env` 里写 `PORT=127.0.0.1:8080`，端口就只对本机开放。

**3. 打字机效果没了。** 有些代理会攒齐了再转发。项目发的 `X-Accel-Buffering: no` 就是告诉 Nginx 别攒。

> 上面的 Caddy 配置照官方文档写成，编写教程时没有在真的服务器上跑过。端口写法用 `docker compose config` 核对过。

## 更新版本时，正在用的人怎么办

重启服务的那一刻，有人的回答正说到一半。粗暴的做法是直接结束进程，他看到的就是半句话。正确的顺序叫**平稳停机**：

1. 收到停止信号（`SIGTERM`）。
2. 不再接受新的请求（`server.close()`）。
3. 等手上的做完，但要有时限，比如 30 秒。
4. 退出。

**这个项目没有做这一步。** 而且在容器里还有一个很少人知道的细节：Linux 对编号为 1 的进程有特殊规则，程序自己不处理 `SIGTERM`，信号就会被忽略。`docker stop` 于是白等 10 秒，然后强行杀掉。数据不会坏，因为 SQLite 不怕突然中断，没建完的索引启动时会重做，丢的只是正在说的那几句话。对内部工具可以接受，但你应该知道它在那里。练习 4 就是把它补上。

## 上线后要看什么

- `/healthz`：程序活着吗？
- `/readyz`：能不能好好干活？这里会顺带告诉你大模型连不连得上。两个要分开：模型断了，程序本身没坏，重启它没有用。
- 日志：出错时能不能知道是谁、什么时候、做了什么。`audit_events` 表记录重要操作。
- 磁盘空间：备份和上传都会吃掉它。
- 模型费用：设好服务商那边的上限。

公司网络需要走代理才能访问外网时，`src/proxy.ts` 让所有对外请求都遵守 `HTTPS_PROXY`。

## 练习

1. 在本机运行 `docker build -t enterprise-kb:local .` 两次，比较时间。改一行 `src/` 里的代码再来一次，哪些步骤用了缓存？
2. 真的做一次恢复演练：`npm run backup`，删掉一份文档，再按 `DEPLOYMENT.md` 恢复。记下用了多久。
3. 备份默认和数据放在同一个卷里。这能防住什么，防不住什么？
4. **给项目加上平稳停机。** 在 `src/server.ts` 的 `startServer()` 里动手，先自己写，再看答案。怎么验证它真的有用？

<details><summary>答案</summary>

1. 装依赖那一步会显示 CACHED，从 `COPY src` 开始重新执行。
2. 你量出来的时间，就是出事时公司要停摆的时间。提前知道它，比什么都重要。
3. 能防误删和升级失败，防不住硬盘损坏、服务器丢失和勒索软件。重要数据遵循 3-2-1：三份副本，两种介质，一份放在别处。
4. 把 `app.listen` 的返回值存下来，再处理信号：

   ```ts
   const server = app.listen(PORT)
   for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => {
     console.log('正在收尾，不再接受新请求')
     server.close(() => process.exit(0))
     setTimeout(() => process.exit(1), 30_000).unref()
   })
   server.on('listening', async () => { /* 原来写在 listen 回调里的内容 */ })
   ```

   验证：用一个慢慢吐字的假模型，提问，说到一半时执行 `kill 进程号`。编写教程时在项目副本上试过，原版停在"年假有五"，改完以后完整收到"年假有五天的说明。"。用 Docker 部署的话，还要在 Compose 里加 `stop_grace_period: 35s`，否则 10 秒一到照样被杀。Windows 没有这套信号，这个练习请在 macOS、Linux 或 WSL 里做。
</details>

## 深入学习

- [Docker：Get started](https://docs.docker.com/get-started/) 和 [Building best practices](https://docs.docker.com/build/building/best-practices/)（英文，官方）
- [Express behind proxies](https://expressjs.com/en/guide/behind-proxies.html)（英文，官方）：`trust proxy` 每种写法的含义。
- [Health Checks and Graceful Shutdown](https://expressjs.com/en/advanced/healthcheck-graceful-shutdown.html)（英文，Express 官方）
- [Caddy：Reverse proxy quick-start](https://caddyserver.com/docs/quick-starts/reverse-proxy)（英文，官方）
- [Docker：Packet filtering and firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/)（英文，官方）：为什么发布的端口会绕过防火墙。
- [The Twelve-Factor App](https://12factor.net/zh_cn/)（中文）：怎样写出好部署的程序，篇幅很短，影响极大。
- [GitHub Actions quickstart](https://docs.github.com/en/actions/get-started/quickstart)（英文，官方，网站可以切换中文）
- [Google SRE Books](https://sre.google/books/)（英文，全书免费）：Google 怎样保持系统稳定运行。先读"Monitoring Distributed Systems"一章。

## 过关标准

- [ ] 能解释为什么 Dockerfile 先复制 `package.json` 再复制源码
- [ ] 完整做过一次备份和恢复
- [ ] 能解释什么时候该开 `TRUST_PROXY`，什么时候绝不能开
- [ ] 能说出平稳停机的四步
- [ ] 能说出健康检查为什么要有两个

下一章：[工程实践](20-engineering.md)
