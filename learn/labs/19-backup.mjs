/** 第 19 章实验：直接复制数据库文件，备份会少数据。运行：node learn/labs/19-backup.mjs */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { check, say, title } from './lib.mjs'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-backup-'))
const live = path.join(dir, 'live.db')
const db = new Database(live)
db.pragma('journal_mode = WAL')
db.exec('CREATE TABLE docs(name TEXT)')
db.pragma('wal_checkpoint(TRUNCATE)')
const ins = db.prepare('INSERT INTO docs VALUES (?)')
for (let i = 0; i < 100; i++) ins.run(`文档 ${i}`)

title('服务正在运行，刚存了 100 份文档')
for (const f of fs.readdirSync(dir)) say(`${f.padEnd(14)} ${fs.statSync(path.join(dir, f)).size} 字节`)

title('两种备份')
const count = f => { const d = new Database(f, { readonly: true }); try { return d.prepare('SELECT COUNT(*) AS n FROM docs').get().n } finally { d.close() } }
const copied = path.join(dir, 'copied.db'), proper = path.join(dir, 'proper.db')
fs.copyFileSync(live, copied)
await db.backup(proper)
say(`直接复制 live.db　→ 备份里有 ${count(copied)} 份`)
say(`db.backup()　　　 → 备份里有 ${count(proper)} 份`)
check(count(copied) === 0 && count(proper) === 100, '新数据还在 -wal 文件里，只复制主文件会悄悄丢掉它们，而且不报错')

title('写到一半断电怎么办：先写临时名字，写完再改名')
const target = path.join(dir, 'backup-1')
fs.mkdirSync(`${target}.partial`)
fs.copyFileSync(proper, path.join(`${target}.partial`, 'kb.db'))
const visibleBefore = fs.existsSync(target)
fs.renameSync(`${target}.partial`, target)
check(!visibleBefore && fs.existsSync(path.join(target, 'kb.db')), '改名是一瞬间的事：要么看到完整的备份，要么看不到')
db.close()
fs.rmSync(dir, { recursive: true })
