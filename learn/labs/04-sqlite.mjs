/** 第 4 章实验：SQLite 的五件必会的事。运行：node learn/labs/04-sqlite.mjs */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { check, ms, say, timed, title } from './lib.mjs'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-sqlite-'))
const file = path.join(dir, 'demo.db')
const db = new Database(file)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')
db.exec(`
  CREATE TABLE kbs(id INTEGER PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE docs(id INTEGER PRIMARY KEY, kb_id INTEGER NOT NULL REFERENCES kbs(id) ON DELETE CASCADE, name TEXT NOT NULL);
`)

title('一、索引：从逐行翻书到查目录')
db.prepare('INSERT INTO kbs(id, name) VALUES (?, ?)').run(1, '制度库')
db.prepare('INSERT INTO kbs(id, name) VALUES (?, ?)').run(2, '技术库')
const ins = db.prepare('INSERT INTO docs(kb_id, name) VALUES (?, ?)')
db.transaction(() => { for (let i = 0; i < 200_000; i++) ins.run(i % 2 + 1, `文档-${i}.md`) })()
const q = db.prepare('SELECT id FROM docs WHERE name = ?')
const plan = () => db.prepare("EXPLAIN QUERY PLAN SELECT id FROM docs WHERE name = 'x'").get().detail
const before = await timed(() => { for (let i = 0; i < 20; i++) q.get('文档-199999.md') })
const planBefore = plan()
db.exec('CREATE INDEX idx_docs_name ON docs(name)')
const after = await timed(() => { for (let i = 0; i < 20; i++) q.get('文档-199999.md') })
say(`没有索引：${ms(before.ms)}    ${planBefore}`)
say(`有了索引：${ms(after.ms)}    ${plan()}`)
check(planBefore.startsWith('SCAN') && plan().startsWith('SEARCH') && after.ms < before.ms, 'SCAN 是全表扫描，SEARCH 是走索引')

title('二、事务：要么全成，要么全不成')
const count = () => db.prepare('SELECT COUNT(*) AS n FROM docs').get().n
const n = count()
try {
  db.transaction(() => { ins.run(1, '第一份.md'); ins.run(999, '知识库不存在.md') })()
} catch (err) { say(`第二条失败：${err.message}`) }
check(count() === n, '第一条也跟着撤销了，不会留下一半的数据')

title('三、外键级联：删掉知识库，文档自动跟着走')
db.prepare('DELETE FROM kbs WHERE id = 2').run()
check(db.prepare('SELECT COUNT(*) AS n FROM docs WHERE kb_id = 2').get().n === 0, 'ON DELETE CASCADE 替你清理干净')

title('四、SQL 注入：拼字符串 与 用占位符')
db.exec("CREATE TABLE users(name TEXT, secret TEXT); INSERT INTO users VALUES ('admin','管理员的秘密')")
const evil = "' OR '1'='1"
const leaked = db.prepare(`SELECT * FROM users WHERE name = '${evil}'`).all()
const safe = db.prepare('SELECT * FROM users WHERE name = ?').all(evil)
say(`拼字符串查到 ${leaked.length} 行，占位符查到 ${safe.length} 行`)
check(leaked.length === 1 && safe.length === 0, '占位符把输入当作数据，永远不会变成命令')

title('五、幂等迁移：同一段升级代码，跑几遍都安全')
const migrate = () => { try { db.exec('ALTER TABLE docs ADD COLUMN summary TEXT') } catch { /* 列已存在 */ } }
migrate(); migrate(); migrate()
check(db.prepare('PRAGMA table_info(docs)').all().filter(c => c.name === 'summary').length === 1, '跑三遍，只加了一列')

title('六、WAL：有人在写，别人照样能读')
const reader = new Database(file, { readonly: true })
db.exec("BEGIN IMMEDIATE; INSERT INTO kbs(id, name) VALUES (3, '还没提交')")
const seen = reader.prepare('SELECT COUNT(*) AS n FROM kbs').get().n
db.exec('COMMIT')
const later = reader.prepare('SELECT COUNT(*) AS n FROM kbs').get().n
say(`写到一半时读到 ${seen} 个知识库，提交后读到 ${later} 个`)
check(seen === 1 && later === 2, '读的人没有被卡住，也没有看到半成品')
reader.close(); db.close()
fs.rmSync(dir, { recursive: true })
