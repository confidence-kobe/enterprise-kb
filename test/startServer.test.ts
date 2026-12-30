import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net, { type AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

describe('startServer', () => {
  let testRoot: string
  let blocker: net.Server

  beforeEach(async () => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'enterprise-kb-start-'))
    // 先占住一个空闲端口，再让真实的服务进程去监听它
    blocker = net.createServer()
    await new Promise<void>((resolve, reject) => {
      blocker.once('error', reject)
      blocker.listen(0, resolve)
    })
  })

  afterEach(async () => {
    await new Promise(resolve => blocker.close(resolve))
    fs.rmSync(testRoot, { recursive: true, force: true })
  })

  it('exits with code 1 and a clear message when the port is already in use', () => {
    const { port } = blocker.address() as AddressInfo
    const tsxLoader = path.join(__dirname, '..', 'node_modules', 'tsx', 'dist', 'loader.mjs')
    const server = path.join(__dirname, '..', 'src', 'server.ts')
    const result = spawnSync(process.execPath, ['--import', tsxLoader, server], {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: String(port),
        DB_PATH: path.join(testRoot, 'kb.db'),
        STORAGE_PATH: path.join(testRoot, 'storage'),
        BACKUP_DIR: path.join(testRoot, 'backups'),
      },
      encoding: 'utf-8',
      timeout: 30_000,
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`端口 ${port} 已被占用`)
    expect(result.stderr).toContain('PORT')
    expect(result.stdout).not.toContain('已启动')
  }, 30_000)
})
