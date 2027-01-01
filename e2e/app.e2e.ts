/**
 * 浏览器端到端测试：覆盖单元测试发现不了的前端问题
 *（例如回答完成后 👍/👎 被覆盖、管理页脚本初始化顺序错误导致整页失效）。
 */
import path from 'node:path'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { ADMIN_PASSWORD } from '../playwright.config'

/** 每个页面都收集脚本错误，测试结束时断言为空 */
function trackErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  return errors
}

async function apiLogin(request: APIRequestContext, username: string, password: string) {
  const res = await request.post('/api/auth/login', { data: { username, password } })
  expect(res.ok()).toBeTruthy()
  return res.json() as Promise<{ token: string; user: { id: number; username: string; role: string } }>
}

/** 直接写入登录态，跳过表单（登录表单本身由单独的用例覆盖） */
async function signIn(page: Page, session: { token: string; user: unknown }) {
  await page.goto('/login.html')
  await page.evaluate(s => {
    localStorage.setItem('kb_token', s.token)
    localStorage.setItem('kb_user', JSON.stringify(s.user))
  }, session)
}

let adminToken = ''
let kbId = 0
const auth = () => ({ Authorization: `Bearer ${adminToken}` })

test.beforeAll(async ({ request }) => {
  adminToken = (await apiLogin(request, 'admin', ADMIN_PASSWORD)).token
  const kb = await request.post('/api/kbs', { headers: auth(), data: { name: '人事制度' } })
  kbId = (await kb.json()).id
  await request.post(`/api/kbs/${kbId}/docs/text`, { headers: auth(), data: { title: '请假制度', content: '年假为每年 10 天。' } })
})

test('logs in through the form and lands on the workspace', async ({ page }) => {
  const errors = trackErrors(page)
  await page.goto('/login.html')
  await page.fill('#username', 'admin')
  await page.fill('#password', ADMIN_PASSWORD)
  await page.click('#login-btn')
  await expect(page).toHaveURL(/\/(index\.html)?$/)
  await expect(page.locator('.kb-item', { hasText: '人事制度' })).toBeVisible()
  expect(errors).toEqual([])
})

test('answers a question and records a thumbs-down reason', async ({ page, request }) => {
  const errors = trackErrors(page)
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/')
  await page.fill('#question-input', '年假有几天？')
  await page.keyboard.press('Enter')

  const answer = page.locator('.msg-assistant').last()
  await expect(answer).toContainText('年假为每年 10 天')
  // 回答完成后 👍/👎 与复制按钮都必须可见（曾被"N 轮检索"文字覆盖掉）
  const thumbs = answer.locator('.msg-feedback-btn:not(.hidden)')
  await expect(thumbs).toHaveCount(2)
  await expect(answer.locator('.msg-copy-btn:not(.hidden)')).toBeVisible()

  await thumbs.nth(1).click()
  const panel = answer.locator('.feedback-reason-panel')
  await expect(panel).toBeVisible()
  await expect(panel.locator('[data-action=submit]')).toBeDisabled()
  await panel.locator('.feedback-reason-chip[data-reason=outdated]').click()
  await panel.locator('.feedback-reason-comment').fill('已改为 15 天')
  await panel.locator('[data-action=submit]').click()
  await expect(answer.locator('.feedback-reason-thanks')).toBeVisible()

  const negative = await (await request.get('/api/admin/feedback/negative', { headers: auth() })).json()
  expect(negative.items[0]).toMatchObject({ reason: 'outdated', comment: '已改为 15 天', question: '年假有几天？' })
  expect(errors).toEqual([])
})

test('opens the cited line when a source with a Chinese file name is clicked', async ({ page, request }) => {
  const errors = trackErrors(page)
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/')
  await page.locator('.kb-item', { hasText: '人事制度' }).click()
  await page.fill('#question-input', '年假有几天？请给出处')
  await page.keyboard.press('Enter')

  // 正文里的出处变成编号，回答下方列出来源卡片
  const answer = page.locator('.msg-assistant').last()
  await expect(answer.locator('.response-text .cite-num').first()).toHaveText('1')
  const ref = answer.locator('.cite-card')
  await expect(ref).toHaveCount(1)
  await expect(ref).toContainText('请假制度.md')
  await expect(ref).toContainText('第 1 行')
  // 回答由 marked 渲染（而不是加载失败后的简易降级渲染）
  expect(await page.evaluate(() => typeof (window as unknown as { marked?: { parse?: unknown } }).marked?.parse)).toBe('function')
  await ref.click()
  await expect(page.locator('#src-modal')).toBeVisible()
  await expect(page.locator('#src-modal-sub')).toHaveText('已定位到被引用的第 1 行')
  await expect(page.locator('#src-modal-content .src-line-highlight')).toHaveText('年假为每年 10 天。')
  await expect(ref).toHaveClass(/is-active/)
  expect(errors).toEqual([])
})

test('a source cited before the document list finished loading can still be opened', async ({ page, request }) => {
  const errors = trackErrors(page)
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  // 故意让文档列表晚 1.5 秒返回：回答出来时出处还对不上文档，点击时应该再查一次
  await page.route(/\/api\/kbs\/\d+\/docs(\?|$)/, async route => {
    await new Promise(resolve => setTimeout(resolve, 1500))
    await route.continue()
  })
  await page.goto('/')
  await page.locator('.kb-item', { hasText: '人事制度' }).click()
  await page.fill('#question-input', '年假多少天？要出处')
  await page.keyboard.press('Enter')
  const card = page.locator('.msg-assistant').last().locator('.cite-card')
  await expect(card).toHaveCount(1)
  await page.waitForResponse(/\/api\/kbs\/\d+\/docs(\?|$)/)
  // 列表一到，卡片就补上了更新时间
  await expect(card).toContainText('更新')
  await card.click()
  await expect(page.locator('#src-modal')).toBeVisible()
  await expect(page.locator('#src-modal-content .src-line-highlight')).toHaveText('年假为每年 10 天。')
  expect(errors).toEqual([])
})

test('checks each number in the answer against the cited source', async ({ page, request }) => {
  const errors = trackErrors(page)
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/')
  await page.locator('.kb-item', { hasText: '人事制度' }).click()

  // 数字和原文一致：绿色下划线，小结说明已核对，点数字在右侧打开原文那一行
  await page.fill('#question-input', '年假一共有几天？请给出处')
  await page.keyboard.press('Enter')
  const good = page.locator('.msg-assistant').last()
  await expect(good.locator('.fact-verified')).toHaveText('10')
  await expect(good.locator('.cite-verify')).toContainText('已在原文中逐一核对')
  await good.locator('.fact-verified').click()
  await expect(page.locator('#src-modal')).toBeVisible()
  await expect(page.locator('#src-modal-content .src-line-highlight')).toHaveText('年假为每年 10 天。')
  await page.keyboard.press('Escape')

  // 数字和原文对不上（原文是 10 天，回答说 15 天）：黄色标出，小结提醒核实
  await page.fill('#question-input', '年假有几天？帮我核验')
  await page.keyboard.press('Enter')
  const bad = page.locator('.msg-assistant').last()
  await expect(bad.locator('.fact-mismatch')).toHaveText('15')
  await expect(bad.locator('.fact-mismatch')).toHaveAttribute('title', /没找到「15」/)
  await expect(bad.locator('.cite-verify')).toContainText('没找到')

  // 出处漏写反引号（真实模型常见）：照样能识别、能核对
  await page.fill('#question-input', '年假有几天？漏写')
  await page.keyboard.press('Enter')
  const loose = page.locator('.msg-assistant').last()
  await expect(loose.locator('.fact-verified')).toHaveText('10')
  await expect(loose.locator('.cite-card')).toContainText('请假制度.md')

  // 引用了不存在的文件：醒目提醒
  await page.fill('#question-input', '年终奖何时发？编造')
  await page.keyboard.press('Enter')
  await expect(page.locator('.msg-assistant').last().locator('.cite-verify-warn')).toContainText('「testimonial.md」在这个知识库里不存在')

  // 重新打开这段对话，历史回答同样会核验（按问题找对话：别的用例也问过年假，不能靠排在第一个）
  await page.reload()
  await page.locator('.conv-item', { hasText: '年假一共有几天' }).click()
  await expect(page.locator('.msg-assistant .fact-verified').first()).toHaveText('10')
  await expect(page.locator('.msg-assistant .fact-mismatch').first()).toHaveText('15')
  expect(errors).toEqual([])
})

test('an unanswered question is not a dead end: it is recorded and the nearest documents are listed', async ({ page, request }) => {
  const errors = trackErrors(page)
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/')
  await page.locator('.kb-item', { hasText: '人事制度' }).click()

  // 测试用的模拟模型遇到"补贴"会回答"未找到相关内容"；"年假"能在《请假制度》里检索到
  await page.fill('#question-input', '年假补贴怎么算？')
  await page.keyboard.press('Enter')
  const help = page.locator('.msg-assistant').last().locator('.notfound-help')
  await expect(help).toContainText('这个问题已经记下')
  await expect(help).toContainText('最近补充')
  const doc = help.locator('.notfound-doc').first()
  await expect(doc).toContainText('请假制度.md')
  await expect(doc.locator('mark')).toContainText('年假')
  await doc.click()
  await expect(page.locator('#src-modal')).toBeVisible()
  await expect(page.locator('#src-modal-content')).toContainText('年假为每年 10 天')
  expect(errors).toEqual([])
})

test('suggested questions on the home page come from real document headings', async ({ page, request }) => {
  const errors = trackErrors(page)
  const kb = await (await request.post('/api/kbs', { headers: auth(), data: { name: '差旅制度' } })).json()
  await request.post(`/api/kbs/${kb.id}/docs/text`, { headers: auth(), data: { title: '出差管理', content: '# 出差管理办法\n\n## 住宿标准\n\n一线城市每晚 600 元。' } })
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/')
  await page.locator('.kb-item', { hasText: '差旅制度' }).click()
  const chip = page.locator('#welcome-chips .welcome-chip', { hasText: '住宿标准是多少？' })
  await expect(chip).toBeVisible()
  await chip.click()
  await expect(page.locator('#question-input')).toHaveValue('住宿标准是多少？')
  expect(errors).toEqual([])
})

test('an old conversation warns when its cited documents were updated afterwards', async ({ page, request }) => {
  const errors = trackErrors(page)
  const kb = await (await request.post('/api/kbs', { headers: auth(), data: { name: '新鲜度测试' } })).json()
  const doc = await (await request.post(`/api/kbs/${kb.id}/docs/text`, { headers: auth(), data: { title: '请假制度', content: '年假为每年 10 天。' } })).json()
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/')
  await page.locator('.kb-item', { hasText: '新鲜度测试' }).click()
  await page.fill('#question-input', '年假几天？请给出处')
  await page.keyboard.press('Enter')
  // 出处卡片显示文档更新时间
  await expect(page.locator('.msg-assistant').last().locator('.cite-card')).toContainText('今天更新')

  // 回答之后修改文档内容（时间精度是秒，先等一秒）
  await page.waitForTimeout(1100)
  await request.patch(`/api/kbs/${kb.id}/docs/${doc.id}/text`, { headers: auth(), data: { title: '请假制度', content: '年假为每年 15 天。' } })

  await page.reload()
  await page.locator('.kb-item', { hasText: '新鲜度测试' }).click()
  await page.locator('.conv-item', { hasText: '年假几天' }).click()
  const banner = page.locator('.stale-banner')
  await expect(banner).toContainText('这段对话的依据已更新')
  await banner.locator('.stale-doc', { hasText: '请假制度.md' }).click()
  await expect(page.locator('#src-modal-content')).toContainText('年假为每年 15 天')
  expect(errors).toEqual([])
})

test('shows a knowledge base overview instead of a text dump', async ({ page, request }) => {
  const errors = trackErrors(page)
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/')
  await page.locator('.kb-item', { hasText: '人事制度' }).click()
  await page.click('#stats-btn')
  const panel = page.locator('#stats-content')
  await expect(panel.locator('.health-card')).toHaveCount(4)
  await expect(panel.locator('.health-card').nth(1)).toContainText('近 30 天提问')
  await expect(panel.locator('.health-type')).toContainText('MD')
  await expect(panel.locator('.health-link')).toHaveAttribute('href', `/manage.html?tab=docs&kb=${kbId}`)
  expect(errors).toEqual([])
})

test('admin feedback tab shows stats, reasons and knowledge gaps', async ({ page, request }) => {
  const errors = trackErrors(page)
  const session = await apiLogin(request, 'admin', ADMIN_PASSWORD)
  await signIn(page, session)

  // 产生一条"未找到相关内容"的回答
  await page.goto('/')
  await page.fill('#question-input', '出差补贴标准是多少？')
  await page.keyboard.press('Enter')
  await expect(page.locator('.msg-assistant').last()).toContainText('未找到相关内容')

  // 管理员打开管理台，首页是「待处理」：能看到没找到答案的问题和最近的差评，导航上有数字
  await page.goto('/manage.html')
  await expect(page.locator('#tab-inbox')).toBeVisible()
  await expect(page.locator('#inbox-content')).toContainText('出差补贴标准是多少')
  await expect(page.locator('#inbox-content')).toContainText('已改为 15 天')
  await expect(page.locator('#inbox-count')).toBeVisible()

  await page.click('[data-tab=feedback]')
  await expect(page.locator('#feedback-stats')).toContainText('回答满意度')
  await expect(page.locator('#feedback-reason-bars')).toContainText('信息过时')
  await expect(page.locator('.feedback-item').first()).toContainText('已改为 15 天')
  expect(errors).toEqual([])
})

test('knowledge gaps tab: mark as resolved, review, and reopen', async ({ page, request }) => {
  const errors = trackErrors(page)
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/manage.html')

  await page.click('[data-tab=gaps]')
  const row = page.locator('#gap-list .gap-row', { hasText: '出差补贴标准是多少' })
  await expect(row).toBeVisible()
  await expect(page.locator('#gaps-count')).toBeVisible()

  // 标记已补上：从「待处理」里消失，出现在「已补上」里，注明是谁处理的
  await row.getByRole('button', { name: '已补上' }).click()
  await expect(row).toHaveCount(0)
  await page.selectOption('#gap-status', 'resolved')
  const resolved = page.locator('#gap-list .gap-row', { hasText: '出差补贴标准是多少' })
  await expect(resolved).toContainText('已补上（admin')

  // 重新打开：回到待处理
  await resolved.getByRole('button', { name: '重新打开' }).click()
  await expect(resolved).toHaveCount(0)
  await page.selectOption('#gap-status', 'open')
  await expect(page.locator('#gap-list .gap-row', { hasText: '出差补贴标准是多少' })).toBeVisible()
  expect(errors).toEqual([])
})

test('knowledge gaps tab: re-verify a question against the knowledge base', async ({ page, request }) => {
  const errors = trackErrors(page)
  // 造一条缺口：问一个问题，再对回答点「没找到相关资料」
  const asked = await request.post(`/api/kbs/${kbId}/ask`, { headers: auth(), data: { question: '病假怎么请？' } })
  const done = (await asked.text()).split('\n\n').filter(p => p.startsWith('data: ')).map(p => JSON.parse(p.slice(6)))
    .find(event => event.type === 'done')
  await request.post(`/api/conversations/${done.conversationId}/feedback`, { headers: auth(), data: { rating: -1, reason: 'not_found' } })

  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/manage.html')
  await page.click('[data-tab=gaps]')

  // 模型现在能回答（测试用的模拟模型只有问到「补贴」才会说没找到）
  const answerable = page.locator('#gap-list .gap-row', { hasText: '病假怎么请' })
  await answerable.getByRole('button', { name: '重新验证' }).click()
  await expect(answerable).toContainText('验证：能答上了')
  await answerable.getByText('查看验证时的回答').click()
  await expect(answerable.locator('.gap-check-answer')).toContainText('年假为每年 10 天')

  // 仍然答不上的：标出「仍答不上」，缺口还在待处理里
  const stillGap = page.locator('#gap-list .gap-row', { hasText: '出差补贴标准是多少' })
  await stillGap.getByRole('button', { name: '重新验证' }).click()
  await expect(stillGap).toContainText('验证：仍答不上')
  await expect(stillGap.getByRole('button', { name: '已补上' })).toBeVisible()
  expect(errors).toEqual([])
})

test('chat home shows recently answered questions and fills the input on click', async ({ page, request }) => {
  const errors = trackErrors(page)
  // 造一条缺口并标为已补上
  const question = '加班怎么调休？'
  const asked = await request.post(`/api/kbs/${kbId}/ask`, { headers: auth(), data: { question } })
  const done = (await asked.text()).split('\n\n').filter(p => p.startsWith('data: ')).map(p => JSON.parse(p.slice(6)))
    .find(event => event.type === 'done')
  await request.post(`/api/conversations/${done.conversationId}/feedback`, { headers: auth(), data: { rating: -1, reason: 'not_found' } })

  const session = await apiLogin(request, 'admin', ADMIN_PASSWORD)
  await signIn(page, session)
  await page.goto('/manage.html')
  await page.click('[data-tab=gaps]')
  const row = page.locator('#gap-list .gap-row', { hasText: '加班怎么调休' })
  await row.getByRole('button', { name: '已补上' }).click()
  await expect(row).toHaveCount(0)

  // 聊天首页能看到，点一下填进输入框
  await page.evaluate(id => localStorage.setItem('kb_last_selected_id', String(id)), kbId)
  await page.goto('/')
  const answered = page.locator('#welcome-answered')
  await expect(answered).toBeVisible()
  await expect(answered).toContainText('最近补充了这些问题的答案')
  await answered.getByRole('button', { name: question }).click()
  await expect(page.locator('#question-input')).toHaveValue(question)

  // 在已补上里点「不公开」，聊天首页就不再显示
  await page.goto('/manage.html')
  await page.click('[data-tab=gaps]')
  await page.selectOption('#gap-status', 'resolved')
  const resolved = page.locator('#gap-list .gap-row', { hasText: '加班怎么调休' })
  await expect(resolved).toContainText('显示在聊天页')
  await resolved.getByRole('button', { name: '不公开' }).click()
  await expect(resolved).toContainText('不在聊天页显示')
  await page.goto('/')
  await expect(page.locator('#welcome-title')).not.toHaveText('正在加载知识库…')
  await expect(page.locator('#welcome-answered')).toBeHidden()
  expect(errors).toEqual([])
})

test('knowledge base owners see the gaps tab for their own knowledge bases only', async ({ page, request }) => {
  const errors = trackErrors(page)
  await request.post('/api/admin/users', { headers: auth(), data: { username: 'gap_owner', password: 'Owner@12345', role: 'user' } })
  await request.post('/api/admin/users', { headers: auth(), data: { username: 'gap_nobody', password: 'Nobody@12345', role: 'user' } })

  // 所有者问一个答不上来的问题；管理员库里的缺口（出差补贴）他不该看到
  const owner = await apiLogin(request, 'gap_owner', 'Owner@12345')
  const ownerAuth = { Authorization: `Bearer ${owner.token}` }
  const ownKb = (await (await request.post('/api/kbs', { headers: ownerAuth, data: { name: '所有者的库' } })).json()).id
  await signIn(page, owner)
  await page.goto('/')
  await page.fill('#question-input', '团建补贴有多少？')
  await page.keyboard.press('Enter')
  await expect(page.locator('.msg-assistant').last()).toContainText('未找到相关内容')

  await page.goto('/manage.html')
  await expect(page.locator('#gaps-tab')).toBeVisible()
  await expect(page.locator('#inbox-tab')).toBeHidden()
  await page.click('[data-tab=gaps]')
  await expect(page.locator('#gap-list')).toContainText('团建补贴有多少')
  await expect(page.locator('#gap-list')).not.toContainText('出差补贴标准是多少')

  // 没有知识库的人看不到这个标签
  await signIn(page, await apiLogin(request, 'gap_nobody', 'Nobody@12345'))
  await page.goto('/manage.html')
  await expect(page.locator('#gaps-tab')).toBeHidden()
  expect(errors).toEqual([])
})

test('knowledge base owners get a weekly report of their own knowledge bases', async ({ page, request }) => {
  const errors = trackErrors(page)
  await request.post('/api/admin/users', { headers: auth(), data: { username: 'weekly_owner', password: 'Owner@12345', role: 'user' } })
  await request.post('/api/admin/users', { headers: auth(), data: { username: 'weekly_nobody', password: 'Nobody@12345', role: 'user' } })
  const owner = await apiLogin(request, 'weekly_owner', 'Owner@12345')
  const ownerAuth = { Authorization: `Bearer ${owner.token}` }
  await request.post('/api/kbs', { headers: ownerAuth, data: { name: '周报测试库' } })

  // 所有者问一个答不上来的问题（模拟模型遇到"补贴"会回答未找到）
  await signIn(page, owner)
  await page.goto('/')
  await page.fill('#question-input', '交通补贴怎么报？')
  await page.keyboard.press('Enter')
  await expect(page.locator('.msg-assistant').last()).toContainText('未找到相关内容')

  await page.goto('/manage.html')
  await expect(page.locator('#weekly-tab')).toBeVisible()
  await page.click('[data-tab=weekly]')
  const card = page.locator('.weekly-card', { hasText: '周报测试库' })
  await expect(card.locator('.weekly-headline')).toContainText('本周 1 个提问')
  await expect(card.locator('.weekly-headline')).toContainText('新冒出 1 个没答上的问题')
  await expect(card).toContainText('交通补贴怎么报？')
  // 只看得到自己的知识库
  await expect(page.locator('.weekly-card')).toHaveCount(1)
  await card.getByRole('button', { name: '去补充' }).click()
  await expect(page.locator('#tab-gaps')).toBeVisible()

  // 没有知识库的人没有这个标签
  await signIn(page, await apiLogin(request, 'weekly_nobody', 'Nobody@12345'))
  await page.goto('/manage.html')
  await expect(page.locator('#weekly-tab')).toBeHidden()
  expect(errors).toEqual([])
})

test('shows text document history with a diff and restores an old version', async ({ page, request }) => {
  const errors = trackErrors(page)
  const kb = await (await request.post('/api/kbs', { headers: auth(), data: { name: '版本测试' } })).json()
  const doc = await (await request.post(`/api/kbs/${kb.id}/docs/text`, { headers: auth(), data: { title: '报销制度', content: '第一条 报销需在 30 天内提交。\n第二条 需附发票。' } })).json()
  await request.patch(`/api/kbs/${kb.id}/docs/${doc.id}/text`, { headers: auth(), data: { title: '报销制度', content: '第一条 报销需在 15 天内提交。\n第二条 需附发票。\n第三条 超期不予受理。' } })

  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/manage.html')
  await page.click('[data-tab=docs]')
  await page.selectOption('#doc-kb-select', String(kb.id))
  await page.click(`[data-history-id="${doc.id}"]`)

  const modal = page.locator('#history-modal')
  await expect(modal.locator('.history-item')).toHaveCount(2)
  await expect(modal.locator('.history-item').first()).toContainText('当前')
  await expect(modal.locator('.diff-add')).toContainText(['第一条 报销需在 15 天内提交。', '第三条 超期不予受理。'])
  await expect(modal.locator('.diff-del')).toContainText('第一条 报销需在 30 天内提交。')
  await expect(modal.locator('#history-restore-btn')).toBeHidden()

  await modal.locator('.history-item').nth(1).click()
  page.once('dialog', dialog => dialog.accept())
  await modal.locator('#history-restore-btn').click()
  await expect(page.locator('#toast')).toContainText('已恢复到版本 1')
  await expect(modal.locator('.history-item')).toHaveCount(3)
  await expect(modal.locator('.history-item').first()).toContainText('恢复自版本 1')

  const preview = await (await request.get(`/api/kbs/${kb.id}/docs/${doc.id}/preview`, { headers: auth() })).json()
  expect(preview.content).toBe('第一条 报销需在 30 天内提交。\n第二条 需附发票。')
  expect(errors).toEqual([])
})

test('document search shows HTML inside a document as text instead of running it', async ({ page, request }) => {
  const errors = trackErrors(page)
  const kb = await (await request.post('/api/kbs', { headers: auth(), data: { name: '搜索转义' } })).json()
  await request.post(`/api/kbs/${kb.id}/docs/text`, { headers: auth(), data: { title: '出差规定', content: '出差补贴 <img src=x onerror="window.__xss=1"> 每天 100 元。' } })

  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/manage.html')
  await page.click('[data-tab=docs]')
  await page.selectOption('#doc-kb-select', String(kb.id))
  await page.fill('#doc-search', '出差补贴')

  const snippet = page.locator('.doc-search-result .doc-snippet')
  await expect(snippet).toContainText('<img src=x onerror="window.__xss=1">')
  await expect(snippet.locator('mark')).toHaveText('出差补贴')
  await expect(snippet.locator('img')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined()
  expect(errors).toEqual([])
})

test('uploads a photo of a paper document and finds it through OCR', async ({ page, request }) => {
  const errors = trackErrors(page)
  const kb = await (await request.post('/api/kbs', { headers: auth(), data: { name: '扫描件测试' } })).json()
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/manage.html')
  await page.click('[data-tab=docs]')
  await page.selectOption('#doc-kb-select', String(kb.id))
  await page.setInputFiles('#file-input', path.resolve('test/fixtures/zh-scanned.png'))

  const row = page.locator('.doc-row', { hasText: 'zh-scanned.png' })
  await expect(row.locator('.doc-status')).toHaveText('已索引', { timeout: 60_000 })
  await expect(row.locator('.doc-source-ocr')).toHaveAttribute('title', /这张图片的文字由 OCR 识别/)
  await row.locator('[data-preview-id]').click()
  await expect(page.locator('#preview-content')).toContainText('住宿标准为每晚四百五十元')

  const hits = await (await request.get(`/api/kbs/${kb.id}/search/docs?q=${encodeURIComponent('报销申请')}`, { headers: auth() })).json()
  expect(hits[0]).toMatchObject({ original_name: 'zh-scanned.png' })
  expect(errors).toEqual([])
})

test('tells which files were skipped when uploading', async ({ page, request }) => {
  const errors = trackErrors(page)
  const kb = await (await request.post('/api/kbs', { headers: auth(), data: { name: '上传提示测试' } })).json()
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/manage.html')
  await page.click('[data-tab=docs]')
  await page.selectOption('#doc-kb-select', String(kb.id))
  // 拖放或在文件对话框里选"所有文件"时，不支持的格式也会进来
  await page.setInputFiles('#file-input', [
    { name: '会议纪要.txt', mimeType: 'text/plain', buffer: Buffer.from('周会纪要') },
    { name: '资料包.zip', mimeType: 'application/zip', buffer: Buffer.from('PK') },
  ])
  await expect(page.locator('#toast')).toContainText('已上传 1 个文件，正在后台解析；跳过 1 个：资料包.zip（不支持的格式）')
  await expect(page.locator('.doc-row')).toHaveCount(1)
  expect(errors).toEqual([])
})

test('audit log shows readable actions and knowledge base names', async ({ page, request }) => {
  const errors = trackErrors(page)
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/manage.html')
  await page.click('[data-tab=audit]')
  await page.selectOption('#audit-action-filter', 'qa.ask')
  // 其他用例也会提问，最新一行不一定是「人事制度」，按知识库名找
  const row = page.locator('#audit-list tr', { hasText: '人事制度' }).first()
  await expect(row).toContainText('知识库问答')
  await expect(row).toContainText('问题：')
  await expect(page.locator('#audit-list')).not.toContainText('qa.ask')
  expect(errors).toEqual([])
})

test('public knowledge base is read-only for non-members', async ({ page, request }) => {
  const errors = trackErrors(page)
  await request.patch(`/api/kbs/${kbId}/public`, { headers: auth(), data: { is_public: true } })
  await request.post('/api/admin/users', { headers: auth(), data: { username: 'viewer', password: 'Viewer@12345', role: 'user' } })
  await signIn(page, await apiLogin(request, 'viewer', 'Viewer@12345'))

  await page.goto('/manage.html')
  await page.click('[data-tab=docs]')
  await page.selectOption('#doc-kb-select', String(kbId))
  await expect(page.locator('#doc-readonly-notice')).toBeVisible()
  await expect(page.locator('#upload-zone')).toBeHidden()
  await expect(page.locator('#new-text-doc-btn')).toBeHidden()
  await expect(page.locator('[data-preview-id]').first()).toBeVisible()
  await expect(page.locator('[data-doc-id]')).toHaveCount(0)
  await expect(page.locator('[data-edit-id]')).toHaveCount(0)
  // 只读用户可以查看历史版本，但不能恢复
  await page.locator('[data-history-id]').first().click()
  await expect(page.locator('#history-modal .history-item').first()).toBeVisible()
  await expect(page.locator('#history-restore-btn')).toBeHidden()
  expect(errors).toEqual([])
})

test('admin can back up from the settings tab', async ({ page, request }) => {
  const errors = trackErrors(page)
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/manage.html')
  await page.click('[data-tab=settings]')

  const card = page.locator('#backup-card')
  await expect(card.locator('#backup-schedule')).toContainText('自动备份未开启')
  await card.locator('#backup-now-btn').click()
  await expect(card.locator('#backup-last')).toContainText('上次手动备份成功')
  await expect(card.locator('.backup-row').first()).toContainText(/\d+ 个知识库 · \d+ 份文档/)
  await expect(card.locator('#backup-now-btn')).toBeEnabled()

  const status = await (await request.get('/api/admin/backups', { headers: auth() })).json()
  expect(status.backups.length).toBeGreaterThan(0)
  expect(errors).toEqual([])
})

test('creates an API key and uses it from an MCP client', async ({ page, request }) => {
  const errors = trackErrors(page)
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/manage.html')
  await page.click('[data-tab=api]')

  const card = page.locator('#api-key-card')
  await expect(card.locator('#api-key-list')).toContainText('还没有密钥')
  await expect(page.locator('#mcp-snippet')).toContainText('<你的 API 密钥>')
  await page.fill('#api-key-name', 'Claude Code')
  await page.click('#api-key-create-btn')

  const keyEl = card.locator('#api-key-new-value')
  await expect(keyEl).toHaveText(/^ekb_/)
  const key = (await keyEl.textContent())!
  await expect(card.locator('.api-key-row')).toHaveCount(1)
  await expect(card.locator('.api-key-row')).toContainText('Claude Code')
  await expect(card.locator('.api-key-row')).toContainText('从未使用')
  // 接入示例自动填入刚创建的密钥
  await expect(page.locator('#mcp-snippet')).toContainText(`claude mcp add --transport http enterprise-kb ${new URL(page.url()).origin}/mcp`)
  await expect(page.locator('#mcp-snippet')).toContainText(key)
  await page.click('[data-snippet=json]')
  expect(JSON.parse((await page.locator('#mcp-snippet').textContent())!).mcpServers['enterprise-kb'].headers.Authorization).toBe(`Bearer ${key}`)
  await expect(page.locator('#admin-api-key-card .api-key-row')).toContainText('admin')

  // 像 MCP 客户端一样调用：列出知识库、检索、向知识库提问
  const rpc = async (method: string, params: unknown) => {
    const res = await request.post('/mcp', {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json, text/event-stream' },
      data: { jsonrpc: '2.0', id: 1, method, params },
    })
    expect(res.ok()).toBeTruthy()
    return (await res.json()).result
  }
  const call = async (name: string, args: Record<string, unknown>) => (await rpc('tools/call', { name, arguments: args })).content[0].text as string
  expect((await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } })).serverInfo.name).toBe('enterprise-kb')
  expect(await call('list_knowledge_bases', {})).toContain(`kb_id=${kbId}  人事制度`)
  expect(await call('search_documents', { query: '年假', kb_id: kbId })).toContain('请假制度')
  expect(await call('ask_knowledge_base', { kb_id: kbId, question: '年假有几天？' })).toBe('年假为每年 10 天。')

  // MCP 和网页跨库提问"没找到"时也计入知识空白
  expect(await call('ask_knowledge_base', { kb_id: kbId, question: '团建补贴怎么申请？' })).toContain('未找到相关内容')
  const globalAsk = await request.post('/api/ask', { headers: auth(), data: { question: '餐饮补贴是多少？' } })
  expect(await globalAsk.text()).toContain('"type":"done"')
  const gaps = (await (await request.get('/api/admin/gaps', { headers: auth() })).json()).items as Array<{ question: string; kb_name: string | null }>
  expect(gaps).toEqual(expect.arrayContaining([
    expect.objectContaining({ question: '团建补贴怎么申请？', kb_name: '人事制度' }),
    expect.objectContaining({ question: '餐饮补贴是多少？', kb_name: null }),
  ]))

  // 撤销后立即失效
  await page.click('[data-tab=kbs]')
  await page.click('[data-tab=api]')
  await expect(card.locator('.api-key-row')).not.toContainText('从未使用')
  page.once('dialog', dialog => dialog.accept())
  await card.locator('[data-revoke-key]').click()
  await expect(page.locator('#toast')).toContainText('密钥已撤销')
  await expect(card.locator('.api-key-row')).toHaveCount(0)
  const denied = await request.post('/mcp', { headers: { Authorization: `Bearer ${key}` }, data: { jsonrpc: '2.0', id: 1, method: 'ping' } })
  expect(denied.status()).toBe(401)
  expect(errors).toEqual([])
})

test('user list shows recent activity and question counts', async ({ page, request }) => {
  const errors = trackErrors(page)
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  await page.goto('/manage.html')
  await page.click('[data-tab=users]')
  const adminRow = page.locator('#user-list tr', { hasText: 'admin' }).first()
  await expect(adminRow).toContainText('今天')
  await expect(page.locator('#tab-users thead')).toContainText('近 30 天提问')
  expect(Number(await adminRow.locator('.user-num').textContent())).toBeGreaterThan(0)
  expect(errors).toEqual([])
})

test('admin console fits a phone screen', async ({ page, request }) => {
  const errors = trackErrors(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, await apiLogin(request, 'admin', ADMIN_PASSWORD))
  for (const tab of ['inbox', 'kbs', 'docs', 'users', 'feedback', 'api', 'settings']) {
    await page.goto('/manage.html')
    await page.click(`[data-tab=${tab}]`)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, `horizontal overflow on ${tab} tab`).toBeLessThanOrEqual(0)
  }
  expect(errors).toEqual([])
})
