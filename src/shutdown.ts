/**
 * 平稳停机：收到停止信号后不再接新请求，等进行中的请求（主要是正在输出的回答）做完再退出。
 *
 * 只等请求，不等后台任务：没建完的索引下次启动会重做，备份全部写完才改名，中断都不会留下坏数据。
 */

import type { Server } from 'node:http'

/** 最多等多久。docker-compose.yml 的 stop_grace_period 要比它长，否则没等完就被强行结束 */
export const SHUTDOWN_TIMEOUT_MS = 30_000

/** 停止接受新连接，等进行中的请求做完。到时限还没完就切断，返回 false */
export function drain(server: Server, timeoutMs: number): Promise<boolean> {
  return new Promise(resolve => {
    let finished = true
    // 浏览器会留着空闲连接备用，请求做完后要主动关掉，不然要多等几秒
    const sweep = setInterval(() => server.closeIdleConnections(), 200)
    const deadline = setTimeout(() => { finished = false; server.closeAllConnections() }, timeoutMs)
    server.close(() => {
      clearInterval(sweep)
      clearTimeout(deadline)
      resolve(finished)
    })
  })
}

/** 处理 SIGTERM（docker stop、systemd）和 SIGINT（Ctrl+C）。cleanup 在退出前执行 */
export function exitGracefullyOnSignal(server: Server, cleanup: () => void): void {
  let startedAt = 0
  const onSignal = async () => {
    if (startedAt) {
      // 等不及，又停了一次：立即退出。但开发时用的 tsx 若 30 毫秒内没等到程序应答，
      // 会把同一次 Ctrl+C 再转发一遍，所以 1 秒内的重复不算
      if (Date.now() - startedAt > 1000) process.exit(1)
      return
    }
    startedAt = Date.now()
    console.log(`[shutdown] 正在停止：不再接受新请求，最多等 ${SHUTDOWN_TIMEOUT_MS / 1000} 秒让进行中的请求做完`)
    const finished = await drain(server, SHUTDOWN_TIMEOUT_MS)
    cleanup()
    console.log(finished ? '[shutdown] 已停止' : '[shutdown] 等待超时，已中断还没做完的请求')
    process.exit(finished ? 0 : 1)
  }
  process.on('SIGTERM', onSignal)
  process.on('SIGINT', onSignal)
}
