/** 第 4 章实验二：会写查询，和两个人同时点按钮时会出的错。运行：node learn/labs/04b-queries.mjs */
import Database from 'better-sqlite3'
import { check, say, sleep, think, title } from './lib.mjs'

const db = new Database(':memory:')
db.exec(`
  CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT);
  CREATE TABLE kbs(id INTEGER PRIMARY KEY, name TEXT, owner_id INTEGER REFERENCES users(id));
  CREATE TABLE docs(id INTEGER PRIMARY KEY, kb_id INTEGER REFERENCES kbs(id), name TEXT, size INTEGER, folder TEXT);
  INSERT INTO users VALUES (1,'小明'),(2,'小红');
  INSERT INTO kbs VALUES (1,'制度库',1),(2,'技术库',2),(3,'刚建的空库',2);
  INSERT INTO docs VALUES (1,1,'请假.md',30,'人事'),(2,1,'报销.md',50,'财务'),(3,2,'部署.md',90,NULL),(4,2,'接口.md',10,NULL),(5,2,'排错.md',40,NULL);
`)
const show = rows => rows.forEach(r => say(Object.entries(r).map(([k, v]) => `${k}=${v ?? '空'}`).join('   ')))

title('一、JOIN：把两张表按编号拼起来')
const joined = db.prepare('SELECT docs.name AS 文档, kbs.name AS 知识库 FROM docs JOIN kbs ON kbs.id = docs.kb_id ORDER BY docs.id').all()
show(joined)
check(joined.length === 5, '文档表里只存 kb_id，名字在另一张表。知识库改名时，只要改一处')

title('二、GROUP BY：先分堆，再对每一堆算数')
const inner = db.prepare('SELECT kbs.name AS 知识库, COUNT(*) AS 份数, SUM(size) AS 总大小 FROM kbs JOIN docs ON docs.kb_id = kbs.id GROUP BY kbs.id').all()
show(inner)
check(!inner.some(r => r.知识库 === '刚建的空库'), '空库不见了：JOIN 只留下两边都有的')

title('三、LEFT JOIN：左边的一个都不能少')
const left = count => db.prepare(`SELECT kbs.name AS 知识库, ${count} AS 份数 FROM kbs LEFT JOIN docs ON docs.kb_id = kbs.id GROUP BY kbs.id`).all().at(-1).份数
say(`空库的份数：写 COUNT(*) 得到 ${left('COUNT(*)')}，写 COUNT(docs.id) 得到 ${left('COUNT(docs.id)')}`)
check(left('COUNT(*)') === 1 && left('COUNT(docs.id)') === 0, 'LEFT JOIN 给空库补了一行空值，COUNT(*) 把这行也数了进去')

title('四、NULL 不等于任何东西，包括它自己')
const n = where => db.prepare(`SELECT COUNT(*) AS n FROM docs WHERE ${where}`).get().n
say(`一共 5 份。folder = '人事' 有 ${n("folder = '人事'")} 份，folder <> '人事' 有 ${n("folder <> '人事'")} 份，folder = NULL 有 ${n('folder = NULL')} 份`)
check(n("folder = '人事'") + n("folder <> '人事'") === 2 && n('folder IS NULL') === 3, '"是人事"加"不是人事"，居然不等于全部。没填的要用 IS NULL 单独找')

title('五、N+1：循环里查数据库')
let queries = 0
const q = (sql, ...args) => { queries++; return db.prepare(sql).all(...args) }
for (const d of q('SELECT * FROM docs')) q('SELECT name FROM kbs WHERE id = ?', d.kb_id)
const loop = queries; queries = 0
q('SELECT docs.name, kbs.name FROM docs JOIN kbs ON kbs.id = docs.kb_id')
say(`5 份文档：循环查 ${loop} 次，JOIN 查 ${queries} 次。1000 份文档就是 1001 次对 1 次`)
say('SQLite 就在进程里，查一次只要几微秒，还能忍。换成网络另一头的数据库，每次 1 毫秒，就是整整 1 秒')
check(loop === 6 && queries === 1, '先查一次列表，再为每一行查一次，所以叫 N+1')

title('六、两个人同时点赞，少了一个')
db.exec('CREATE TABLE votes(id INTEGER PRIMARY KEY, n INTEGER); INSERT INTO votes VALUES (1, 0), (2, 0)')
const read = id => db.prepare('SELECT n FROM votes WHERE id = ?').get(id).n
/** 先读，中间等了一下别的（查权限、调接口），再把加好的数写回去 */
const careless = async () => { const n = read(1); await sleep(5); db.prepare('UPDATE votes SET n = ? WHERE id = 1').run(n + 1) }
const atomic = async () => { await sleep(5); db.prepare('UPDATE votes SET n = n + 1 WHERE id = 2').run() }
await Promise.all(Array.from({ length: 10 }, careless)); await Promise.all(Array.from({ length: 10 }, atomic))
say(`10 个人同时点：先读再写得到 ${read(1)}，让数据库自己加得到 ${read(2)}`)
check(read(1) === 1 && read(2) === 10, 'Node 只有一条线程也会这样：await 让出的那一刻，别人就插进来了')

title('七、先查有没有，再插入？也不行')
db.exec('CREATE TABLE loose(name TEXT); CREATE TABLE strict(name TEXT PRIMARY KEY, times INTEGER DEFAULT 1)')
const checkThenInsert = async name => { const seen = db.prepare('SELECT 1 FROM loose WHERE name = ?').get(name); await sleep(5); if (!seen) db.prepare('INSERT INTO loose VALUES (?)').run(name) }
const upsert = async name => { await sleep(5); db.prepare('INSERT INTO strict(name) VALUES (?) ON CONFLICT(name) DO UPDATE SET times = times + 1').run(name) }
await Promise.all([1, 2, 3].map(() => checkThenInsert('小明'))); await Promise.all([1, 2, 3].map(() => upsert('小明')))
const total = t => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n
say(`同一个名字同时注册 3 次：先查再插存了 ${total('loose')} 份，靠主键约束存了 ${total('strict')} 份`)
check(total('loose') === 3 && total('strict') === 1, '规则要交给数据库的约束来守，代码里的检查总有空子')
think('better-sqlite3 是同步的。如果读和写之间没有 await，第六个实验还会出错吗？')
