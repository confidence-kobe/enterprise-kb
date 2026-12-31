# 第 17 章　前端

> **学完你能**：不用框架写出一个聊天界面，安全地显示模型的回答，让页面在手机、深色模式和键盘操作下都好用。
> **实验**：`node learn/labs/17-frontend.mjs`，然后打开它打印的地址，用完按 Ctrl+C 结束　**演示**：[演示台](interactive/index.html)的"状态与界面"

## 三样东西，各管一件事

- **HTML**：有什么（结构）
- **CSS**：长什么样（外观）
- **JavaScript**：会动（行为）

项目没有用 React 或 Vue，也没有构建步骤，改完刷新就生效。对几个页面的内部工具，这样足够简单。代价是文件一大就难管理，`chat.js` 已经有约 1,900 行。

## 框架到底在解决什么

一份文档被删掉，界面上要改几处？列表少一行、份数减一、删光了要显示"还没有文档"、删除按钮要变灰。四个地方，每个操作都得记得全部改到。三个操作乘四个地方，漏一处，界面就会说谎。

打开演示台的"状态与界面"，左边就是这样写的，随便点几下就会出现"共 2 份文档"而列表里只有一份。这些错误都不会报错，只会让用户困惑。

右边换了一种写法：

```js
let docs = [...]                    // 唯一的真相
function render() { … }             // 照着 docs 把界面整个画一遍
function remove() { docs.pop(); render() }     // 操作只改数据，然后重画
```

> **界面 = 函数（数据）。** 这就是 React 和 Vue 的核心。它们在此之上做的，是只更新变了的部分：整个重画会丢掉输入框里打了一半的字和光标位置，数据一多还会卡。

所以，不用框架也能用这个思路。写原生代码时，尽量让"改数据"和"画界面"分开，把某一块的画法收进一个函数。等你发现到处都在手动同步，就是该上框架的时候了。

## 聊天界面的四件事

**1. 边收边画。** `readSSE()` 按第 9 章的办法拼出一条条事件，`text` 事件来了就把文字接上去，重新渲染。

**2. 能停下来。** 停止按钮调用 `AbortController.abort()`，连接断开，服务端收到 `close`，再通知模型停止。实验里点停止，看终端的输出，就能看到这条链路真的走通了。

**3. 把出处变成可以点的东西。** `decorateCitations()` 找到 `` `出差管理.md:16` `` 这样的文字，变成编号和来源卡片，点击就打开原文并高亮那一行。

**4. 标出核对结果。** 绿色下划线表示已核对，黄色表示原文里没找到。

## 最重要的安全问题：XSS

模型的回答是 Markdown，要转成 HTML 才好看。如果直接写进页面：

```js
el.innerHTML = marked.parse(回答)       // 危险
```

而某份文档里藏着 `<img src=x onerror="把登录令牌发走">`，被模型原样引用了呢？这段脚本就会以**当前用户的身份**在页面里运行。这叫 XSS（跨站脚本）。

`renderMd()` 的做法是先净化，只保留允许的标签：

```js
el.innerHTML = DOMPurify.sanitize(marked.parse(raw), { ALLOWED_TAGS: ['p', 'strong', 'code', …] })
```

实验页面把两种写法放在一起，能亲眼看到左边的脚本真的执行了。

> **记住一条规则：** 显示文字用 `textContent`，它永远安全。非要用 `innerHTML` 时，先净化。

又是白名单，不是黑名单。你已经第三次见到它了（API 密钥、上传类型、HTML 标签）。

### 第二道防线：CSP

净化是人写的，人会漏。万一漏了，还可以让**浏览器**拒绝运行来路不明的脚本。服务器发一个响应头：

```
Content-Security-Policy: default-src 'self'
```

意思是"这个页面只运行从我自己的地址下载的脚本"。`<script src="/chat.js">` 照常工作，`onerror="…"` 和直接写在页面里的 `<script>` 一律不执行。用真的浏览器试过：同一段攻击代码，不加这个头，脚本运行了；加上之后，没有运行。

**这个项目没有加**，`HANDOFF.md` 的已知局限里写着。原因是直接加上，它自己的三个页面也会被拦：`index.html` 开头有防闪屏的内联脚本，好些地方还写了内联样式。要先把内联脚本搬进单独的文件。

很多网站为了省事，写成 `script-src 'self' 'unsafe-inline'`。页面确实不报错了，但注入的脚本也跟着放行，等于没加。

## 设计变量：一处改，处处变

`style.css` 的开头定义了所有颜色：

```css
:root                    { --surface: #ffffff; --text: #18181b; --accent: #2f4fd8; }
[data-theme="dark"]      { --surface: …;       --text: …;       --accent: …; }
.card                    { background: var(--surface); color: var(--text); }
```

深色模式只需要重新定义变量，不用改任何组件。这个文件还有一条写在开头的规矩：**荧光笔黄只用于出处**。一种颜色只表达一个意思，用户不用学就会懂。

一个小细节：`index.html` 的最前面有一小段脚本，在画面出现**之前**就设好主题。放到后面，深色模式的用户每次打开都会先闪一下白屏。

## 好用的底线

| 检查 | 怎么查 |
|---|---|
| 手机能用 | 浏览器开发者工具切到 390 像素宽，不应该有横向滚动 |
| 只用键盘能操作 | 不碰鼠标，用 Tab 和回车走一遍，焦点看得见 |
| 读屏软件能念 | 只有图标的按钮要加 `aria-label`；用真的 `<button>`，不要拿 `<div>` 冒充 |
| 看得清 | 文字和背景的对比度至少 4.5:1 |
| 等待有反馈 | 每个超过一秒的操作，都告诉用户正在做什么 |
| 出错说人话 | 说清发生了什么、接下来怎么办，不要只写"错误" |

## 练习

**先动手写**：[编程练习](katas/katas.mjs)第 14 题，自动转义的模板。写完运行 `node learn/katas/check.mjs 14`。

1. 在实验页面的输入框里，自己构造一段能在左边执行、在右边被拦下的内容。
2. HTML 里写的是 `chat.js?v=33`。这个 `?v=33` 是干什么的？忘记加一会怎样？
3. 演示台左边三个按钮各漏了一处。用浏览器打开 `learn/interactive/index.html` 的源码，搜"状态与界面"，把它们补上。补完之后，如果再加一个"重命名"按钮，你要改几处？右边呢？
4. 不改动任何功能，怎样先看看加上严格的 CSP 会拦住哪些东西？
5. 为什么 `/vendor/marked.min.js` 由自己的服务器提供，而不用公共 CDN？

<details><summary>答案</summary>

1. 例如 `<img src=x onerror="document.title='被执行了'">`。`<script>` 反而不行，因为通过 `innerHTML` 插入的 `<script>` 不会运行，这也是为什么只过滤 `<script>` 远远不够。
2. 浏览器会缓存脚本。地址变了，才会去下载新的。忘记加一，用户看到的还是旧界面，而你自己（清过缓存）却发现不了。
3. 上传时加 `L.empty.hidden = true`，删除时加 `L.count.textContent = say(docs.length)`，清空时加 `L.del.disabled = true`。重命名在左边要自己找到对应的那一行去改；右边只改数据，`render` 一个字都不用动。
4. 把响应头的名字换成 `Content-Security-Policy-Report-Only`，浏览器只在控制台里报告，不真的拦。在 `src/server.ts` 设置其他安全响应头的地方加一行，打开各个页面看控制台，就得到了一份待办清单。看完用 `git checkout src/` 还原。
5. 公司内网可能上不了外网；CDN 出问题或被篡改，你的页面也跟着出事；还会把用户的访问信息告诉第三方。
</details>

## 深入学习

- [Learn CSS](https://web.dev/learn/css) 和 [Learn Accessibility](https://web.dev/learn/accessibility)（英文，Google）：系统、现代、免费。
- [现代 JavaScript 教程：文档](https://zh.javascript.info/document)（中文）：操作页面元素的完整讲解。
- [内容安全策略（CSP）](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Guides/CSP)（中文，MDN）；写好之后用 Google 的 [CSP Evaluator](https://csp-evaluator.withgoogle.com) 检查有没有漏洞。
- [React 哲学](https://zh-hans.react.dev/learn/thinking-in-react)（中文，官方）：哪怕不打算用 React，也值得读，讲的是怎样拆分界面和状态。
- [Build your own React](https://pomb.us/build-your-own-react/)（英文，交互网页）：一步步写出一个迷你 React，看懂"只更新变了的部分"是怎么做到的。
- [PortSwigger：Cross-site scripting](https://portswigger.net/web-security/cross-site-scripting)（英文，免费）：带靶场，亲手攻击一次。
- [Using CSS custom properties](https://developer.mozilla.org/en-US/docs/Web/CSS/Using_CSS_custom_properties)（英文，MDN）

## 过关标准

- [ ] 能解释 `innerHTML` 和 `textContent` 的区别
- [ ] 能解释"界面 = 函数（数据）"，以及不这么做会漏什么
- [ ] 能给一个页面加上深色模式
- [ ] 能只用键盘走完一次提问

下一章：[测试与调试](18-testing.md)
