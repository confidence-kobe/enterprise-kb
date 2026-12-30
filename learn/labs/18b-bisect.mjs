/** 第 18 章实验二：64 次提交里藏着一个 bug，让 git 自己找出来。运行：node learn/labs/18b-bisect.mjs（需要装好 git） */
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { check, say, think, title } from './lib.mjs'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-bisect-'))              // 全程在临时文件夹里，不碰你的项目
const git = (...args) => execFileSync('git', ['-c', 'user.name=learner', '-c', 'user.email=learner@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const write = (name, text) => fs.writeFileSync(path.join(dir, name), text)

title('一、有人报告：第一页少了一条')
const code = (first, note) => `// 第 ${note} 次修改\nexport const pageOf = (items, page, size) => items.slice((page - 1) * size${first}, page * size)\n`
write('package.json', '{"type":"module"}'); git('init', '-q')
const BAD = 41
for (let i = 1; i <= 64; i++) { write('page.js', code(i >= BAD ? ' + 1' : '', i)); git('add', '.'); git('commit', '-q', '-m', i === BAD ? '顺手整理分页代码' : `日常修改 ${i}`) }
say(`历史里有 ${git('rev-list', '--count', 'HEAD')} 次提交。第 1 次肯定是好的，现在是坏的，中间谁干的？`)

title('二、先把它变成一条命令：好就返回 0，坏就返回 1')
// 能重现，才能修。重现得越小越好：不用启动服务器，不用登录，三个数字就够了
write('repro.mjs', "import { pageOf } from './page.js'\nprocess.exit(pageOf(['甲', '乙', '丙'], 1, 2).join() === '甲,乙' ? 0 : 1)\n")
const broken = () => spawnSync(process.execPath, ['repro.mjs'], { cwd: dir }).status === 1
const now = broken(); say(`现在的版本：${now ? '坏的，重现成功' : '好的'}`)
check(now, '三行代码稳定重现。这一步往往最费时间，也最值得花时间')

title('三、折半查找：git bisect')
git('bisect', 'start', 'HEAD', git('rev-list', '--max-parents=0', 'HEAD'))
const log = git('bisect', 'run', 'node', 'repro.mjs')
const tried = git('bisect', 'log').split('\n').filter(l => /^git bisect (good|bad)/.test(l)).length
const culprit = git('log', '-1', '--format=%s', 'refs/bisect/bad')
say(`试了 ${tried} 个版本，找到了：「${culprit}」`)
say(git('show', '--format=', '--unified=0', 'refs/bisect/bad').split('\n').filter(l => /^[-+]export/.test(l)).join('\n   '))
check(culprit === '顺手整理分页代码' && log.includes('is the first bad commit') && tried <= 7, '64 次提交，6 次左右就定位。1000 次提交也只要 10 次')
git('bisect', 'reset')

title('四、修好它，并留下一道防线')
write('page.js', code('', 65))
check(!broken(), '同一条命令，修之前是坏的，修之后是好的。把它放进测试，这个 bug 就再也回不来了')
think('提交说明写着"顺手整理"，结果改了行为。如果每次提交只做一件事，找到它的那一刻就等于找到了原因。')
fs.rmSync(dir, { recursive: true, force: true })
