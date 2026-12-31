/**
 * 结业项目的骨架。复制一份再动手，别改这个文件：
 *
 *   cp learn/capstone/starter.mjs learn/capstone/mine.mjs
 *   node learn/capstone/check.mjs mine.mjs        每写完一步就跑，它会告诉你停在哪一步
 *   node learn/capstone/mine.mjs                  七步都过了，启动它，在浏览器里用
 *
 * 函数名、参数和返回值是和验收脚本的约定，不要改。里面怎么写，随你。
 */
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'
import Database from 'better-sqlite3'
import express from 'express'
import jwt from 'jsonwebtoken'
import { fakeModel, realModel } from './server.mjs'      // 两个模型是现成的，不用写。其余的别偷看

const todo = n => { throw new Error(`第 ${n} 步还没写`) }

// ── 第 1 步：数据库（第 4、11 章）──────────────────────────────
/**
 * 打开数据库、建表、放入用户，返回 db。users 形如 { 小明: '密码' }
 * 需要三张表：
 *   users(id, name, hash, tv)     tv 从 0 开始，第 2 步用
 *   docs(id, user_id, name, text)
 *   一张 FTS5 表，存每一段的文字，以及它属于哪个用户、哪份文档、从第几行开始
 * 想一想：外键默认是开的吗？密码能直接存吗？同一个人能有两份同名文档吗？
 */
export function setup(file, users) { todo(1) }

// ── 第 2 步：登录（第 5 章）────────────────────────────────────
/**
 * 返回两个函数：
 *   login(name, password)      对了返回令牌，错了返回 null
 *   require(req, res, next)    Express 中间件。令牌有效就设好 req.user 再放行，否则返回 401
 * 想一想：令牌还没过期，但用户刚改了密码（tv 加了 1），怎么让它立刻失效？
 */
export function auth(db, secret) { todo(2) }

// ── 第 3 步：分块入库（第 10 章）───────────────────────────────
/** 把文字切成 [{ line, content }]。遇到标题就切；一段超过 max 个字也切。line 从 1 开始，是这一段第一行在原文里的行号 */
export function chunk(text, max = 800) { todo(3) }
/**
 * 存一份文档和它的所有分块，返回 { id, chunks: 段数 }。同名就覆盖
 * 想一想：存到一半出错了，怎么保证不会只剩半份？覆盖时，旧的分块谁来删？
 */
export function saveDoc(db, userId, name, text) { todo(3) }

// ── 第 4 步：检索（第 11 章）───────────────────────────────────
/**
 * 返回最相关的几段：[{ name, line, content }]，最好的排最前。query 里多个关键词用空格分隔
 * 想一想：两个字的词怎么办？query 里有引号、括号、星号会怎样？怎样保证只查这个用户的？
 */
export function search(db, userId, query, limit = 5) { todo(4) }

// ── 第 5 步：智能体循环（第 13、14 章）─────────────────────────
/**
 * 异步生成器，一边跑一边产出：
 *   { type: 'tool', name: 'search', query }     模型要搜索
 *   { type: 'text', text }                      模型写出的几个字
 * model(messages, tools, signal) 也是异步生成器，每次给一小片 { content?, tool_calls? }，格式和第 13 章一样
 * 想一想：工具参数是一片一片来的，什么时候才能解析？工具出错了要停下吗？模型一直要搜索怎么办？
 */
export async function* agent({ db, userId, question, model, signal, maxTurns = 6 }) { todo(5) }

// ── 第 6 步：核对数字（第 15 章）───────────────────────────────
/**
 * 检查回答里的每个数字，返回 [{ text: '600', status }]，status 是三种之一：
 *   '已核对'　'原文里没找到'　'没有出处'
 * 出处的写法是 `文件名:行号`。每句话里的数字，和这句话自己标的出处比
 * 想一想：原文里有 1600，回答写 600，算不算找到？行号里的数字要不要核对？
 */
export function verify(db, userId, answer) { todo(6) }

// ── 第 7 步：接口和流式输出（第 3、9 章）───────────────────────
/**
 * 返回一个 Express 应用：
 *   GET  /                 发送同目录的 index.html（现成的）
 *   POST /api/login        { name, password } → { token }，错了 401
 *   GET  /api/docs         → [{ id, name, size }]
 *   POST /api/docs         { name, text } → 201；内容不对 400
 *   POST /api/ask          { question } → SSE，每条是 data: {JSON}\n\n
 *                          把 agent 产出的原样发出去，最后发 { type: 'done', facts: verify 的结果 }
 * 除了首页和登录，都要先过第 2 步的 require
 * 想一想：用户中途关掉页面，模型还在烧钱吗？出错时，能不能把内部的报错发给用户？
 */
export function createApp({ db, secret, model }) { todo(7) }

export { fakeModel }

// ── 启动（现成的，不用改）──────────────────────────────────────
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let model = fakeModel
  if (process.argv.includes('--real')) {
    const { config } = await import('dotenv')
    config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true })
    if (!process.env.LLM_BASE_URL || !process.env.LLM_MODEL) { console.error('请先在 .env 里填好 LLM_BASE_URL 和 LLM_MODEL'); process.exit(1) }
    model = realModel(process.env)
  }
  // 学习用：数据放在内存里，密码每次随机。真要给人用，换成文件路径和固定的强密钥
  const password = randomBytes(6).toString('base64url')
  const db = setup(':memory:', { me: password })
  const { readFileSync, readdirSync } = await import('node:fs')
  const samples = new URL('../../eval/docs/', import.meta.url)
  for (const f of readdirSync(samples)) saveDoc(db, 1, f, readFileSync(new URL(f, samples), 'utf-8'))
  const server = http.createServer(createApp({ db, secret: randomBytes(32).toString('hex'), model }))
  server.listen(Number(process.env.PORT || 8021), '127.0.0.1', () => console.log(`打开 http://127.0.0.1:${server.address().port}   用户名 me   密码 ${password}\n已放入 5 份示例制度，试试问：住宿标准 一线城市`))
}
