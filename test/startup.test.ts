import { spawn } from 'node:child_process'
import * as fs from 'node:fs'
import net, { type AddressInfo } from 'node:net'
import * as os from 'node:os'
import * as path from 'node:path'
import { expect, it } from 'vitest'

it('端口被占用时报错退出，不会误报"已启动"', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-startup-'))
  const occupied = net.createServer()
  await new Promise<void>(r => occupied.listen(0, r))
  const port = (occupied.address() as AddressInfo).port
  try {
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: String(port),
        STORAGE_PATH: path.join(dir, 'storage'),
        DB_PATH: path.join(dir, 'test.db'),
        BACKUP_INTERVAL_HOURS: '0',
      },
    })
    let output = ''
    child.stdout.on('data', c => { output += c })
    child.stderr.on('data', c => { output += c })
    const code = await new Promise(r => child.on('close', r))
    expect(output).toContain(`端口 ${port} 已被占用`)
    expect(output).not.toContain('已启动')
    expect(code).toBe(1)
  } finally {
    occupied.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}, 30_000)
