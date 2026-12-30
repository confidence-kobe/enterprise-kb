import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { drain, exitGracefullyOnSignal } from '../src/shutdown.js'

const agent = new http.Agent({ keepAlive: true })
let server: http.Server
afterEach(() => {
  agent.destroy()
  server.closeAllConnections()
  vi.restoreAllMocks()
})

/** 一个分两段输出的服务：先说"年假有"，过 delayMs 再说"五天" */
async function start(delayMs: number): Promise<number> {
  server = http.createServer((_req, res) => {
    res.write('年假有')
    setTimeout(() => res.end('五天'), delayMs)
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  return (server.address() as AddressInfo).port
}

/** 发请求。started 在收到第一段时完成，text 是最后收到的全部内容，连接被切断时为 null */
function ask(port: number) {
  let markStarted = () => {}
  const started = new Promise<void>(r => { markStarted = r })
  const text = new Promise<string | null>(resolve => {
    http.get({ port, host: '127.0.0.1', agent }, res => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', c => { body += c; markStarted() })
      res.on('end', () => resolve(body))
      res.on('error', () => resolve(null))
    }).on('error', () => resolve(null))
  })
  return { started, text }
}

describe('平稳停机', () => {
  it('等进行中的回答说完，期间不接受新请求，做完马上结束', async () => {
    const port = await start(300)
    const answer = ask(port)
    await answer.started
    const begin = Date.now()
    const done = drain(server, 10_000)
    expect(await ask(port).text).toBeNull()
    expect(await answer.text).toBe('年假有五天')
    expect(await done).toBe(true)
    // 客户端留着的空闲连接不能拖住停机（Node 默认要 5 秒才关）
    expect(Date.now() - begin).toBeLessThan(3000)
  })

  it('到时限还没说完就切断，不会一直等下去', async () => {
    const port = await start(5000)
    const answer = ask(port)
    await answer.started
    expect(await drain(server, 200)).toBe(false)
    expect(await answer.text).toBeNull()
  })

  it('同一次 Ctrl+C 送达两遍不会切断回答，过一会儿再按才立即退出', async () => {
    const port = await start(300)
    const handlers: (() => void)[] = []
    vi.spyOn(process, 'on').mockImplementation(((_name: string, fn: () => void) => { handlers.push(fn); return process }) as never)
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    const cleanup = vi.fn()
    exitGracefullyOnSignal(server, cleanup)
    vi.mocked(process.on).mockRestore()

    const answer = ask(port)
    await answer.started
    handlers[0]()
    handlers[0]()
    expect(exit).not.toHaveBeenCalled()

    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 1500)
    handlers[0]()
    expect(exit).toHaveBeenCalledExactlyOnceWith(1)
    clock.mockRestore()

    // 测试里 exit 是假的，所以回答仍会说完，随后正常收尾
    expect(await answer.text).toBe('年假有五天')
    await vi.waitFor(() => expect(exit).toHaveBeenLastCalledWith(0))
    expect(cleanup).toHaveBeenCalledOnce()
  })
})
