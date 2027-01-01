/**
 * 问答页（index.html）的全部前端逻辑。原生 JS，没有框架和构建步骤，浏览器直接加载。
 *
 * 主要流程：
 *   loadKbs → selectKb      加载知识库列表，选中一个后加载它的文档和对话
 *   sendQuestion → readSSE  发问题，边接收边渲染流式回答和工具调用
 *   renderMd                渲染 Markdown，并把 `文件名:行号` 变成可点击的出处
 *   openSrcPreview          点击出处后打开原文，定位到被引用的行
 *   verifyAnswer            回答显示完后，把数字和原话拿去和引用的原文比对，对上标绿、对不上标黄
 *   showNotFoundHelp        答不上来时：告诉用户问题已记下，并列出最接近的资料，不让对话停在死路
 *   loadConversations …     左侧对话历史：分组、搜索、置顶、重命名、批量删除
 *
 * 登录信息存在 localStorage（kb_token、kb_user），每个请求通过 auth() 带上 Token。
 * 修改这个文件后，记得把 index.html 里 chat.js?v= 的版本号加一，否则浏览器可能继续用缓存的旧文件。
 */

/* ── 认证检查 ──────────────────────────────────────── */
const token = localStorage.getItem('kb_token')
const user  = JSON.parse(localStorage.getItem('kb_user') || 'null')
if (!token || !user) { location.href = '/login.html' }

/* ── 主题初始化 ─────────────────────────────────────── */
;(function initTheme() {
  const saved = localStorage.getItem('kb_theme')
  if (saved === 'dark') document.documentElement.setAttribute('data-theme', 'dark')
})()

/* ── 会话过期检测 ────────────────────────────────────── */
;(function initSessionWatch() {
  if (!token) return
  try {
    const payload = JSON.parse(atob(token.split('.')[1]))
    const exp = payload.exp   // Unix 时间戳（秒）
    if (!exp) return
    const now = () => Math.floor(Date.now() / 1000)
    const WARN_BEFORE = 5 * 60   // 5 分钟

    function check() {
      const remaining = exp - now()
      if (remaining <= 0) {
        localStorage.removeItem('kb_token')
        localStorage.removeItem('kb_user')
        location.href = '/login.html'
        return
      }
      if (remaining <= WARN_BEFORE) {
        const mins = Math.ceil(remaining / 60)
        const sessionToast = document.getElementById('session-toast')
        const sessionMsg   = document.getElementById('session-toast-msg')
        if (sessionToast) {
          sessionToast.classList.remove('hidden')
          sessionMsg.textContent = `会话将在 ${mins} 分钟后过期`
        }
      }
    }

    check()
    setInterval(check, 60_000)

    document.getElementById('session-relogin-btn')?.addEventListener('click', () => {
      localStorage.removeItem('kb_token')
      localStorage.removeItem('kb_user')
      location.href = '/login.html'
    })
  } catch { /* Token 解析失败，忽略 */ }
})()

/* ── 状态 ─────────────────────────────────────────── */
let currentKb             = null
let history               = []
let isLoading             = false
let abortController       = null
let lastQuestion          = ''
let currentConversationId = null
const ALL_KBS_VIRTUAL     = { id: 'all', name: '全部知识库', is_public: 0, doc_count: 0 }
let conversations         = []
let llmOnline             = true
let convOffset            = 0
let convHasMore           = false
let convLoading           = false
const CONV_PAGE_SIZE      = 20

let convBulkMode          = false
const selectedConvIds     = new Set()
const LAST_KB_KEY         = 'kb_last_selected_id'

// 文件名 → 文档，用于 source-ref 点击预览。AI 引用时可能用原始文件名，
// 也可能用工具读到的存储文件名（如 1729_ab3.txt），两种都要能对上
const kbDocMap = new Map()  // 文件名（小写）→ { id, name }

function indexKbDocs(docs) {
  kbDocMap.clear()
  try { return fillDocMap(docs) } finally { upgradeCitationCards() }
}

function fillDocMap(docs) {
  for (const d of docs) {
    // updated：文档内容最后修改时间（秒），出处卡片上显示"N 天前更新"
    const entry = { id: d.id, name: d.original_name, updated: d.content_updated_at ?? d.uploaded_at ?? null }
    kbDocMap.set(d.original_name.toLowerCase(), entry)
    if (d.filename) {
      kbDocMap.set(d.filename.toLowerCase(), entry)
      kbDocMap.set(d.filename.replace(/\.[^.]+$/, '.txt').toLowerCase(), entry)
    }
  }
}

/** 引用格式 `文件名:行号` 或 `文件名:起-止`；文件名可以是中文或带路径 */
const SOURCE_REF_RE = /^(.+\.[\w]+):(\d+)(?:[-–]\d+)?$/

/* ── DOM 元素 ──────────────────────────────────────────── */
const messagesEl   = document.getElementById('messages')
const welcomeEl    = document.getElementById('welcome')
const welcomeRecentDocs = document.getElementById('welcome-recent-docs')
const welcomeEmpty = document.getElementById('welcome-empty')
const llmOfflineBanner = document.getElementById('llm-offline-banner')
const welcomeTitle = document.getElementById('welcome-title')
const welcomeSub   = document.getElementById('welcome-sub')
const inputEl      = document.getElementById('question-input')
const sendBtn      = document.getElementById('send-btn')
const clearBtn     = document.getElementById('clear-btn')
const statsBtn     = document.getElementById('stats-btn')
const exportBtn    = document.getElementById('export-btn')
const statsModal   = document.getElementById('stats-modal')
const statsClose   = document.getElementById('stats-close')
const statsContent = document.getElementById('stats-content')
const thinkingEl   = document.getElementById('thinking-indicator')
const sidebarEl    = document.getElementById('sidebar')
const sidebarOverlay = document.getElementById('sidebar-overlay')
const sidebarToggleBtn = document.getElementById('sidebar-toggle')
const kbSearchEl   = document.getElementById('kb-search')
const historyCount = document.getElementById('history-count')
const topbarKb     = document.getElementById('topbar-kb')
const topbarModel  = document.getElementById('topbar-model')
const sidebarKbs   = document.getElementById('sidebar-kbs')
const convSection    = document.getElementById('conv-section')
const sidebarConvs   = document.getElementById('sidebar-convs')
const convSearchEl   = document.getElementById('conv-search')
const convSearchWrap = document.getElementById('conv-search-wrap')
const toastEl      = document.getElementById('toast')
const userNameEl   = document.getElementById('user-name')
const userBadgeEl  = document.getElementById('user-role-badge')
const themeToggleBtn      = document.getElementById('theme-toggle-btn')
const shortcutsModal      = document.getElementById('shortcuts-modal')
const pwdModal            = document.getElementById('pwd-modal')
const globalSearchBtn     = document.getElementById('global-search-btn')
const globalSearchPanel   = document.getElementById('global-search-panel')
const globalSearchInput   = document.getElementById('global-search-input')
const globalSearchClose   = document.getElementById('global-search-close')
const globalSearchResults = document.getElementById('global-search-results')
const bulkConvBtn         = document.getElementById('bulk-conv-btn')
const convBulkBar         = document.getElementById('conv-bulk-bar')
const convBulkDeleteBtn   = document.getElementById('conv-bulk-delete-btn')
const convBulkCancelBtn   = document.getElementById('conv-bulk-cancel-btn')

/* ── 初始化 ───────────────────────────────────────── */
userNameEl.textContent = user?.username ?? ''
userBadgeEl.textContent = user?.role === 'admin' ? '管理员' : '用户'
userBadgeEl.className = `badge badge-${user?.role ?? 'user'}`

fetch('/api/config', { headers: auth() })
  .then(r => r.json())
  .then(d => {
    topbarModel.textContent = d.model
    if (!d.llmOnline && !d.ollamaOnline) {
      llmOnline = false
      topbarModel.title = '模型服务连接失败，请检查模型配置'
      topbarModel.style.color = 'var(--red)'
      llmOfflineBanner.innerHTML = `${ICONS.alert}<span>暂时连不上问答模型，现在提问不会有回答。请稍后再试；一直这样请联系管理员检查模型配置。</span>`
      llmOfflineBanner.classList.remove('hidden')
      if (currentKb) {
        sendBtn.disabled = true
        sendBtn.title = '模型服务连接失败，无法发送'
      }
    } else if (d.provider) {
      topbarModel.title = `模型供应商：${d.provider}`
    }
    if (d.embeddingEnabled && d.embeddingModel) {
      topbarModel.title += `\n向量搜索：${d.embeddingModel}`
      const dot = document.createElement('span')
      dot.className = 'embedding-dot'
      dot.title = `语义向量搜索已启用（${d.embeddingModel}）`
      topbarModel.after(dot)
    }
  })

loadKbs()
clearAutofilledSidebarSearches()

function auth() {
  return { Authorization: `Bearer ${token}` }
}

function clearAutofilledSidebarSearches() {
  const clearIfAutofilled = input => {
    if (!input || !input.value || input.dataset.userEdited === 'true') return
    input.value = ''
    input.dispatchEvent(new Event('input'))
  }

  ;[kbSearchEl, convSearchEl].forEach(input => {
    input?.addEventListener('input', e => {
      if (e.isTrusted) input.dataset.userEdited = 'true'
    })
  })

  requestAnimationFrame(() => {
    clearIfAutofilled(kbSearchEl)
    clearIfAutofilled(convSearchEl)
  })
  setTimeout(() => {
    clearIfAutofilled(kbSearchEl)
    clearIfAutofilled(convSearchEl)
  }, 500)
}

/* ── 加载知识库列表 ────────────────────────────────── */
async function loadKbs() {
  try {
    const res = await fetch('/api/kbs', { headers: auth() })
    if (res.status === 401) { location.href = '/login.html'; return }
    const kbs = await res.json()

    sidebarKbs.innerHTML = ''
    if (!kbs.length) {
      sidebarKbs.innerHTML = '<div class="no-kb-hint">暂无知识库<br><a href="/manage.html">去管理页创建</a></div>'
      welcomeTitle.textContent = '还没有可用的知识库'
      welcomeSub.textContent = user?.role === 'admin'
        ? '先在管理控制台创建一个知识库并上传文档，就可以在这里提问了。'
        : '你还没有被加入任何知识库，请联系管理员开通。'
      if (user?.role === 'admin') showWelcomeEmpty('', { href: '/manage.html', label: '去创建知识库' })
      return
    }

    // 全部知识库虚拟选项
    if (kbs.length > 1) {
      const allBtn = document.createElement('button')
      allBtn.className = 'kb-item kb-item-all'
      allBtn.dataset.id = 'all'
      allBtn.innerHTML = `
        <span class="kb-item-icon"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" width="14" height="14"><circle cx="8" cy="8" r="6.5"/><line x1="8" y1="1.5" x2="8" y2="14.5"/><path d="M1.5 8h13"/><path d="M2.5 4.5C4 6 6 7 8 7s4-1 5.5-2.5M2.5 11.5C4 10 6 9 8 9s4 1 5.5 2.5"/></svg></span>
        <span class="kb-item-name">全部知识库</span>
      `
      allBtn.addEventListener('click', () => selectKb(ALL_KBS_VIRTUAL))
      sidebarKbs.appendChild(allBtn)
    }

    for (const kb of kbs) {
      const btn = document.createElement('button')
      btn.className = 'kb-item'
      btn.dataset.id = kb.id
      btn.innerHTML = `
        <span class="kb-item-icon"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" width="14" height="14"><path d="M1.5 3.5A1 1 0 0 1 2.5 2.5h3.086a1 1 0 0 1 .707.293L7.5 4h6a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V3.5z"/></svg></span>
        <span class="kb-item-name">${escHtml(kb.name)}</span>
        ${kb.is_public ? '<span class="kb-item-pub">公开</span>' : ''}
      `
      btn.addEventListener('click', () => selectKb(kb))
      sidebarKbs.appendChild(btn)
    }

    const lastKbId = Number(localStorage.getItem(LAST_KB_KEY) || '')
    const preferredKb = kbs.find(kb => kb.id === lastKbId) || kbs[0]
    if (preferredKb && !currentKb) {
      kbSearchEl.value = ''
      selectKb(preferredKb)
    }

  } catch (e) {
    sidebarKbs.innerHTML = `<div class="no-kb-hint" style="color:var(--red)">加载失败</div>`
    welcomeTitle.textContent = '知识库加载失败'
    welcomeSub.textContent = '请检查网络后刷新页面重试。'
  }
}

/**
 * 首页「可以这样问」：从这个知识库文档的小标题生成的真实问题（/api/kbs/:id/suggestions，不调用大模型），
 * 例如文档里有"住宿标准"，就建议问"住宿标准是多少？"。每天换一批。
 * 请求失败或知识库里没有可用的标题时，退回到几句通用问法。
 */
async function renderWelcomeChips(kb) {
  const hintsEl  = document.getElementById('welcome-hints')
  const chipsEl  = document.getElementById('welcome-chips')
  if (!hintsEl || !chipsEl) return
  chipsEl.innerHTML = ''
  hintsEl.style.display = 'none'
  if (!(kb.doc_count > 0)) return

  let suggestions = []
  try {
    const res = await fetch(`/api/kbs/${kb.id}/suggestions`, { headers: auth() })
    if (res.ok) suggestions = (await res.json()).items ?? []
  } catch { /* 用下面的通用问法 */ }
  if (currentKb?.id !== kb.id) return   // 加载期间已经切到别的知识库
  if (!suggestions.length) {
    suggestions = [`总结「${kb.name}」的要点`, '有哪些需要特别注意的规定？', '有没有具体的操作步骤？']
  }

  chipsEl.innerHTML = ''
  suggestions.forEach(text => {
    const chip = document.createElement('button')
    chip.className = 'welcome-chip'
    chip.textContent = text
    chip.addEventListener('click', () => {
      inputEl.value = text
      inputEl.dispatchEvent(new Event('input'))
      inputEl.focus()
    })
    chipsEl.appendChild(chip)
  })
  hintsEl.style.display = ''
}

/**
 * 「最近补充了这些问题的答案」：管理员或所有者把某个没找到答案的问题标为已补上之后，大家在首页能看到。
 * 点一下就把问题填进输入框，想问的人不用重新打字。接口只返回问题原文，不带是谁问的。
 */
async function loadRecentAnswers(kb) {
  const box = document.getElementById('welcome-answered')
  const chipsEl = document.getElementById('welcome-answered-chips')
  if (!box || !chipsEl) return
  box.classList.add('hidden')
  chipsEl.innerHTML = ''
  try {
    const res = await fetch(`/api/kbs/${kb.id}/recent-answers`, { headers: auth() })
    if (!res.ok) return
    const { items } = await res.json()
    if (currentKb?.id !== kb.id || !items?.length) return  // 加载期间已经切到别的知识库
    for (const item of items) {
      const chip = document.createElement('button')
      chip.className = 'welcome-chip'
      chip.textContent = item.question
      chip.title = '点击把这个问题填进输入框'
      chip.addEventListener('click', () => {
        inputEl.value = item.question
        inputEl.dispatchEvent(new Event('input'))
        inputEl.focus()
      })
      chipsEl.appendChild(chip)
    }
    box.classList.remove('hidden')
  } catch { /* 这只是个提示，加载失败不影响提问 */ }
}

/** 切换到某个知识库（或"全部知识库"）：重置当前对话，加载文档列表和对话历史 */
async function selectKb(kb) {
  currentKb = kb
  localStorage.setItem(LAST_KB_KEY, String(kb.id))
  currentConversationId = null
  history = []
  messagesEl.innerHTML = ''
  updateHistoryCount()
  closeSidebar()

  // 更新侧边栏高亮
  document.querySelectorAll('.kb-item').forEach(el => {
    el.classList.toggle('active', el.dataset.id == kb.id)
  })

  const isAll = kb.id === 'all'

  topbarKb.textContent = kb.name
  welcomeTitle.textContent = kb.name
  sendBtn.disabled = !llmOnline
  sendBtn.title = llmOnline ? '发送' : '模型服务连接失败，无法发送'
  statsBtn.disabled = isAll
  exportBtn.disabled = history.length === 0
  inputEl.placeholder = isAll ? '在全部知识库中提问…' : `在「${kb.name}」中提问…`
  welcomeEl.classList.remove('hidden')
  welcomeRecentDocs.innerHTML = ''
  welcomeEmpty.classList.add('hidden')
  document.getElementById('welcome-answered')?.classList.add('hidden')

  if (isAll) {
    welcomeSub.textContent = '同时在你能访问的所有知识库里查找，回答会注明来自哪份文档。跨库提问不保存为对话记录。'
    document.getElementById('welcome-hints').style.display = 'none'
    convSection.classList.add('hidden')
    convSearchWrap.classList.add('hidden')
    sidebarConvs.classList.add('hidden')
    document.getElementById('new-conv-btn')?.classList.add('hidden')
    kbDocMap.clear()
    return
  }

  const docCount = kb.doc_count ?? 0
  const desc = kb.description?.trim()
  welcomeSub.textContent = docCount
    ? `${desc ? desc.replace(/[。.]$/, '') + '。' : ''}${docCount} 份文档可供检索，回答会标出依据的原文段落。`
    : (desc || '')
  if (!docCount) {
    showWelcomeEmpty(`「${kb.name}」还没有文档，上传后就能在这里提问。`,
      kb.can_write ? { href: `/manage.html?tab=docs&kb=${kb.id}`, label: '上传文档' } : null,
      kb.can_write ? '' : '请联系知识库管理员上传文档。')
  }
  renderWelcomeChips(kb)
  loadRecentAnswers(kb)
  loadWelcomeDocs(kb.id, docCount)

  // 加载文档名→ID 映射，供 source-ref 点击使用
  kbDocMap.clear()
  fetch(`/api/kbs/${kb.id}/docs`, { headers: auth() })
    .then(r => r.json())
    .then(docs => indexKbDocs(docs))
    .catch(() => {})

  // 显示对话历史区块并加载
  convSection.classList.remove('hidden')
  convSearchWrap.classList.remove('hidden')
  sidebarConvs.classList.remove('hidden')
  document.getElementById('new-conv-btn').classList.remove('hidden')
  convSearchEl.value = ''
  await loadConversations(kb.id)
}

/** 首页的空状态：一句说明，加一个操作按钮（有权限时）或一句补充说明 */
function showWelcomeEmpty(text, action, note = '') {
  welcomeEmpty.innerHTML = `
    ${text ? `<p class="welcome-empty-text">${escHtml(text)}</p>` : ''}
    ${action ? `<a class="btn btn-primary" href="${escHtml(action.href)}">${escHtml(action.label)}</a>` : ''}
    ${note ? `<p class="welcome-empty-text">${escHtml(note)}</p>` : ''}`
  welcomeEmpty.classList.remove('hidden')
}

/** 首页列出知识库里的文档名，点击直接预览；文档多时只列前几份 */
async function loadWelcomeDocs(kbId, total) {
  if (!total) return
  const SHOW = 6
  try {
    const res = await fetch(`/api/kbs/${kbId}/docs?limit=${SHOW}&offset=0`, { headers: auth() })
    if (!res.ok) return
    const data = await res.json()
    if (currentKb?.id !== kbId) return   // 加载期间已切换到别的知识库
    const docs = Array.isArray(data) ? data : data.items
    welcomeRecentDocs.innerHTML = ''
    docs.slice(0, SHOW).forEach(doc => {
      const item = document.createElement('button')
      item.className = 'welcome-doc'
      item.type = 'button'
      item.title = `预览 ${doc.original_name}`
      item.innerHTML = `${ICONS.file}<span>${escHtml(doc.original_name)}</span>`
      item.addEventListener('click', () => openSrcPreview(doc.id, doc.original_name, 0))
      welcomeRecentDocs.appendChild(item)
    })
    if (total > SHOW) {
      welcomeRecentDocs.insertAdjacentHTML('beforeend', `<span class="welcome-doc-more">等 ${total} 份</span>`)
    }
  } catch { /* 文档列表只是辅助信息，加载失败不打扰用户 */ }
}

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function startNewConversation() {
  currentConversationId = null
  history = []
  messagesEl.innerHTML = ''
  welcomeEl.classList.remove('hidden')
  updateConvHighlight()
  updateHistoryCount()
  inputEl.focus()
}

async function openStats() {
  if (!currentKb) return
  statsModal.classList.remove('hidden')
  statsContent.innerHTML = '<div class="health-empty">加载中…</div>'
  try {
    const res = await fetch(`/api/kbs/${currentKb.id}/stats`, { headers: auth() })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || '加载失败')
    statsContent.innerHTML = renderKbHealth(data)
  } catch (err) {
    statsContent.innerHTML = `<div class="health-empty health-error">加载失败：${escHtml(err.message)}</div>`
  }
}

function fmtBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

/** 知识库概况：文档情况、近期问答和待补知识 */
function renderKbHealth(data) {
  const { docs, qa, gaps, canManage } = data.health
  const rated = qa.positive + qa.negative
  const satisfaction = rated ? `${Math.round((qa.positive / rated) * 100)}%` : '—'
  const card = (label, value, sub, tone = '') => `
    <div class="health-card ${tone}">
      <div class="health-card-label">${label}</div>
      <div class="health-card-value">${value}</div>
      <div class="health-card-sub">${sub}</div>
    </div>`

  const status = [
    `<span class="health-chip">已索引 ${docs.ready}</span>`,
    docs.processing ? `<span class="health-chip health-chip-busy">解析中 ${docs.processing}</span>` : '',
    docs.error ? `<span class="health-chip health-chip-error">解析失败 ${docs.error}</span>` : '',
    docs.ocr ? `<span class="health-chip">OCR 识别 ${docs.ocr}</span>` : '',
    data.embeddingEnabled ? `<span class="health-chip">已向量化 ${data.vectoredDocs}</span>` : '',
  ].join('')

  const maxCount = Math.max(1, ...docs.byType.map(t => t.count))
  const types = docs.byType.length
    ? docs.byType.slice(0, 8).map(t => `
        <div class="health-type">
          <span class="health-type-ext">${escHtml(t.ext.replace(/^\./, '').toUpperCase())}</span>
          <span class="health-type-bar"><span style="width:${Math.max(4, Math.round((t.count / maxCount) * 100))}%"></span></span>
          <span class="health-type-num">${t.count} 份 · ${fmtBytes(t.bytes)}</span>
        </div>`).join('')
    : '<div class="health-empty">还没有文档</div>'

  return `
    <div class="health-cards">
      ${card('文档', docs.total, docs.lastUploadedAt ? `最近更新 ${new Date(docs.lastUploadedAt * 1000).toLocaleDateString('zh-CN')}` : '还没有上传')}
      ${card(`近 ${data.days} 天提问`, qa.questions, qa.activeUsers ? `${qa.activeUsers} 人在用` : '还没有人提问')}
      ${card('回答满意度', satisfaction, rated ? `${qa.positive} 个有帮助，${qa.negative} 个没帮助` : '暂无评价')}
      ${card('待补知识', gaps, gaps ? '没找到答案的问题' : '暂未发现', gaps ? 'health-card-warn' : '')}
    </div>
    <div class="health-section">
      <div class="health-section-title">文档状态 <span>${fmtBytes(docs.totalBytes)}</span></div>
      <div class="health-chips">${status}</div>
    </div>
    <div class="health-section">
      <div class="health-section-title">文件类型</div>
      ${types}
    </div>
    ${canManage ? `<a class="health-link" href="/manage.html?tab=docs&kb=${currentKb.id}">管理文档 →</a>` : ''}`
}

/* ── 发送问题 ──────────────────────────────────────── */
async function sendQuestion(question, { skipUserMsg = false } = {}) {
  question = question || inputEl.value.trim()
  if (!question || isLoading || !currentKb) return

  lastQuestion = question
  setLoading(true)
  if (!skipUserMsg) {
    inputEl.value = ''
    resizeTextarea()
    welcomeEl.classList.add('hidden')
    appendUserMessage(question)
  }
  const { row, toolsLog, responseText, cursorEl, copyBtn, thumbUp, thumbDown } = appendAssistantSkeleton()

  abortController = new AbortController()

  try {
    const isAllKbs = currentKb.id === 'all'
    const askUrl = isAllKbs ? '/api/ask' : `/api/kbs/${currentKb.id}/ask`
    const askBody = isAllKbs
      ? { question }
      : { question, conversationId: currentConversationId }
    const res = await fetch(askUrl, {
      method: 'POST',
      headers: { ...auth(), 'Content-Type': 'application/json' },
      body: JSON.stringify(askBody),
      signal: abortController.signal,
    })

    if (res.status === 401) { location.href = '/login.html'; return }
    if (!res.ok) {
      const e = await res.json().catch(() => ({}))
      throw new Error(e.error ?? `HTTP ${res.status}`)
    }

    await readSSE(res, { toolsLog, responseText, cursorEl, row, copyBtn, thumbUp, thumbDown, question })
  } catch (err) {
    cursorEl.remove()
    if (err.name === 'AbortError') {
      const raw = responseText.dataset.raw ?? ''
      if (raw) {
        renderMd(responseText, raw, false)
        responseText.insertAdjacentHTML('beforeend', '<p style="color:var(--muted);font-size:12px;margin-top:8px">（已停止）</p>')
      } else {
        responseText.innerHTML = '<span style="color:var(--muted)">（已停止）</span>'
      }
    } else {
      responseText.innerHTML = `<span class="msg-error">${ICONS.alert}${escHtml(err.message)}</span>`
      appendRetryBtn(row, question)
    }
    setLoading(false)
  }
}

function appendRetryBtn(row, question) {
  const btn = document.createElement('button')
  btn.className = 'msg-retry-btn'
  btn.innerHTML = `${ICONS.retry}重试`
  btn.addEventListener('click', () => {
    row.remove()
    sendQuestion(question, { skipUserMsg: true })
  })
  row.querySelector('.msg-ai-body')?.appendChild(btn)
}

/**
 * 读取服务端推送的 SSE 流。每个事件是一行 `data: {...}`，按 type 处理：
 *   text         追加回答文字，边收边渲染
 *   tool_call    插入一个工具调用块（如"检索文档：请假"）
 *   tool_result  在对应的工具调用块里填上结果预览
 *   done         回答结束：最终渲染、记下对话 ID、显示复制和 👍/👎 按钮
 *   error        显示错误和"重试"按钮
 * 事件之间以空行（\n\n）分隔；网络分片可能把一个事件切成两半，所以用 buf 攒到完整的事件再解析。
 */
async function readSSE(response, { toolsLog, responseText, cursorEl, row, copyBtn, thumbUp, thumbDown, question }) {
  const reader  = response.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let lastToolBody = null
  let lastToolStatus = null

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })

    const parts = buf.split('\n\n')
    buf = parts.pop() ?? ''

    for (const part of parts) {
      const line = part.trim()
      if (!line.startsWith('data: ')) continue
      let ev
      try { ev = JSON.parse(line.slice(6)) } catch { continue }

      switch (ev.type) {
        case 'tool_call': {
          const { el, body, statusSpan } = addToolCall(toolsLog, ev.name, ev.input)
          lastToolBody = body
          lastToolStatus = statusSpan
          scrollBottom()
          break
        }
        case 'tool_result': {
          if (lastToolBody) {
            const preview = ev.output?.split('\n').slice(0, 5).join('\n') ?? ''
            lastToolBody.textContent = preview || '（空结果）'
            lastToolBody.className = `tool-call-body ${ev.isError ? 'tool-err' : 'tool-ok'}`
          }
          if (lastToolStatus) {
            lastToolStatus.textContent = ev.isError ? '失败' : '完成'
            lastToolStatus.className = `tool-call-status ${ev.isError ? 'tool-status-err' : 'tool-status-ok'}`
          }
          break
        }
        case 'text': {
          const raw = (responseText.dataset.raw ?? '') + ev.text
          responseText.dataset.raw = raw
          renderMd(responseText, raw, true)
          scrollBottom()
          break
        }
        case 'done': {
          cursorEl.remove()
          if (typeof ev.answer === 'string' && ev.answer) responseText.dataset.raw = ev.answer   // 服务端统一过出处格式的版本
          renderMd(responseText, responseText.dataset.raw ?? '', false, { usedTools: !!toolsLog.querySelector('.tool-call') })
          verifyAnswer(responseText, responseText.dataset.raw ?? '')
          showNotFoundHelp(responseText, question)
          if (Array.isArray(ev.messages)) history = [...history, ...ev.messages]
          updateHistoryCount()
          row.querySelector('.msg-meta-info').textContent = ev.context?.truncated
            ? `检索 ${ev.turns} 轮，已带上最近的对话`
            : `检索 ${ev.turns} 轮`
          if (copyBtn) copyBtn.classList.remove('hidden')
          setLoading(false)
          scrollBottom()
          if (ev.conversationId) {
            row.dataset.conversationId = ev.conversationId
            if (thumbUp) thumbUp.classList.remove('hidden')
            if (thumbDown) thumbDown.classList.remove('hidden')
            const isNew = currentConversationId === null
            currentConversationId = ev.conversationId
            if (isNew && currentKb?.id !== 'all') await loadConversations(currentKb.id)
            updateConvHighlight()
          }
          break
        }
        case 'error': {
          cursorEl.remove()
          responseText.innerHTML = `<span class="msg-error">${ICONS.alert}${escHtml(ev.message ?? '未知错误')}</span>`
          appendRetryBtn(row, question)
          setLoading(false)
          break
        }
      }
    }
  }
}

/* ── DOM 工具 ──────────────────────────────────────── */

function appendUserMessage(text) {
  const row = document.createElement('div')
  row.className = 'msg-user'
  row.innerHTML = `<div class="msg-user-bubble">${escHtml(text).replace(/\n/g, '<br>')}</div>`
  messagesEl.appendChild(row)
  scrollBottom()
}

function appendAssistantSkeleton() {
  const row = document.createElement('div')
  row.className = 'msg-assistant'

  // 内容卡片
  const content = document.createElement('div')
  content.className = 'msg-ai-content'

  const toolsLog = document.createElement('div')
  toolsLog.className = 'tools-log'

  const responseText = document.createElement('div')
  responseText.className = 'response-text'
  responseText.dataset.raw = ''

  const cursorEl = document.createElement('span')
  cursorEl.className = 'cursor'
  responseText.appendChild(cursorEl)

  const meta = document.createElement('div')
  meta.className = 'msg-meta'

  const copyBtn = document.createElement('button')
  copyBtn.className = 'msg-copy-btn hidden'
  copyBtn.title = '复制回答'
  copyBtn.setAttribute('aria-label', '复制回答')
  copyBtn.innerHTML = ICONS.copy
  copyBtn.addEventListener('click', () => {
    const text = responseText.dataset.raw ?? ''
    navigator.clipboard.writeText(text).then(() => {
      copyBtn.innerHTML = ICONS.check
      setTimeout(() => { copyBtn.innerHTML = ICONS.copy }, 1500)
    })
  })
  const thumbUp = document.createElement('button')
  thumbUp.className = 'msg-feedback-btn hidden'
  thumbUp.title = '有帮助'
  thumbUp.setAttribute('aria-label', '有帮助')
  thumbUp.innerHTML = ICONS.thumbUp

  const thumbDown = document.createElement('button')
  thumbDown.className = 'msg-feedback-btn hidden'
  thumbDown.title = '没帮助'
  thumbDown.setAttribute('aria-label', '没帮助')
  thumbDown.innerHTML = ICONS.thumbDown

  function submitFeedback(rating, detail = {}) {
    const convId = row.dataset.conversationId
    if (!convId) return Promise.resolve(false)
    thumbUp.classList.toggle('active', rating === 1)
    thumbDown.classList.toggle('active', rating === -1)
    return fetch(`/api/conversations/${convId}/feedback`, {
      method: 'POST',
      headers: { ...auth(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating, ...detail }),
    }).then(r => r.ok).catch(() => false)
  }

  const reasonPanel = createFeedbackReasonPanel(detail => submitFeedback(-1, detail))
  thumbUp.addEventListener('click', () => {
    reasonPanel.close()
    submitFeedback(1)
  })
  thumbDown.addEventListener('click', () => {
    // 先记下差评，原因为可选补充
    submitFeedback(-1)
    reasonPanel.open()
  })

  // 检索轮次等文字单独放一个元素，避免覆盖复制和反馈按钮
  const metaInfo = document.createElement('span')
  metaInfo.className = 'msg-meta-info'

  meta.append(metaInfo, copyBtn, thumbUp, thumbDown)

  content.append(toolsLog, responseText, meta, reasonPanel.el)
  row.append(content)
  messagesEl.appendChild(row)
  scrollBottom()

  return { row, toolsLog, responseText, cursorEl, copyBtn, thumbUp, thumbDown }
}

const FEEDBACK_REASON_OPTIONS = [
  ['incorrect',  '答案不正确'],
  ['incomplete', '回答不完整'],
  ['not_found',  '没找到相关资料'],
  ['off_topic',  '答非所问'],
  ['outdated',   '信息过时'],
  ['other',      '其他'],
]

/** 差评原因面板：选择一个原因并可补充说明，提交后显示致谢 */
function createFeedbackReasonPanel(onSubmit) {
  const el = document.createElement('div')
  el.className = 'feedback-reason-panel hidden'
  el.innerHTML = `
    <div class="feedback-reason-title">哪里不满意？<span>选填，帮助管理员改进知识库</span></div>
    <div class="feedback-reason-chips" role="radiogroup" aria-label="差评原因">
      ${FEEDBACK_REASON_OPTIONS.map(([value, label]) =>
        `<button type="button" class="feedback-reason-chip" role="radio" aria-checked="false" data-reason="${value}">${label}</button>`).join('')}
    </div>
    <textarea class="feedback-reason-comment" maxlength="500" rows="2" placeholder="补充说明（可选），例如正确答案或应参考的文档"></textarea>
    <div class="feedback-reason-actions">
      <span class="feedback-reason-error hidden">提交失败，请重试</span>
      <button type="button" class="btn btn-secondary btn-sm" data-action="skip">跳过</button>
      <button type="button" class="btn btn-primary btn-sm" data-action="submit" disabled>提交</button>
    </div>
  `
  const chips = [...el.querySelectorAll('.feedback-reason-chip')]
  const commentEl = el.querySelector('.feedback-reason-comment')
  const submitBtn = el.querySelector('[data-action="submit"]')
  const errorEl = el.querySelector('.feedback-reason-error')
  let selected = null

  const updateSubmit = () => { submitBtn.disabled = !selected && !commentEl.value.trim() }
  chips.forEach(chip => chip.addEventListener('click', () => {
    selected = selected === chip.dataset.reason ? null : chip.dataset.reason
    chips.forEach(c => {
      const on = c.dataset.reason === selected
      c.classList.toggle('active', on)
      c.setAttribute('aria-checked', String(on))
    })
    updateSubmit()
  }))
  commentEl.addEventListener('input', updateSubmit)

  const close = () => el.classList.add('hidden')
  el.querySelector('[data-action="skip"]').addEventListener('click', close)
  submitBtn.addEventListener('click', async () => {
    submitBtn.disabled = true
    errorEl.classList.add('hidden')
    const ok = await onSubmit({ reason: selected ?? undefined, comment: commentEl.value.trim() || undefined })
    if (ok) {
      el.innerHTML = '<div class="feedback-reason-thanks">感谢反馈，管理员会据此改进知识库。</div>'
      setTimeout(close, 2500)
    } else {
      errorEl.classList.remove('hidden')
      updateSubmit()
    }
  })

  return {
    el,
    open() { if (el.querySelector('.feedback-reason-chips')) el.classList.remove('hidden') },
    close,
  }
}

function addToolCall(container, name, input) {
  const el = document.createElement('details')
  el.className = 'tool-call'

  const summary = document.createElement('summary')
  const statusSpan = document.createElement('span')
  statusSpan.className = 'tool-call-status tool-status-wait'
  statusSpan.textContent = '执行中'
  summary.innerHTML = `<span class="tool-toggle">${ICONS.chevron}</span><span class="tool-call-label">${escHtml(name)} ${summarizeInput(name, input)}</span>`
  summary.appendChild(statusSpan)

  const body = document.createElement('div')
  body.className = 'tool-call-body tool-wait'
  body.textContent = '执行中…'

  el.append(summary, body)
  container.appendChild(el)
  return { el, body, statusSpan }
}

function shortenPath(p) {
  const parts = String(p).replace(/\\/g, '/').split('/')
  return parts.length > 3 ? '…/' + parts.slice(-2).join('/') : p
}

function summarizeInput(name, input) {
  if (!input) return ''
  if (name === 'Grep') return `<span class="tool-ok">"${escHtml(String(input.pattern ?? ''))}"</span>`
  if (name === 'Glob') return `<span class="tool-ok">"${escHtml(String(input.pattern ?? ''))}"</span>`
  if (name === 'Read') return `<span class="tool-path">${escHtml(shortenPath(String(input.file_path ?? '')))}</span>`
  if (name === 'KBStats') return input.dir ? `<span class="tool-path">${escHtml(String(input.dir))}</span>` : ''
  return `<code>${escHtml(JSON.stringify(input).slice(0, 80))}</code>`
}

/* ── Markdown 渲染（marked.js + DOMPurify，脚本没加载时有降级方案） ── */
let _markedReady = false
function ensureMarked() {
  if (_markedReady || typeof marked === 'undefined') return
  marked.setOptions({ breaks: true, gfm: true })
  _markedReady = true
}

/**
 * 把大模型的 Markdown 回答渲染成 HTML。大模型的输出不可信（可能被文档内容诱导输出脚本），
 * 所以必须经过 DOMPurify 净化，只保留白名单里的标签和属性。
 * 渲染完再找出形如 `文件名:行号` 的行内代码，变成可点击的出处。
 * streaming 为 true 时保留末尾的闪烁光标。
 */
function renderMd(el, raw, streaming, { usedTools = false } = {}) {
  const cursor = el.querySelector('.cursor')
  ensureMarked()

  let html
  if (typeof marked !== 'undefined' && typeof DOMPurify !== 'undefined') {
    // 主路径：marked 解析 + DOMPurify 净化
    html = DOMPurify.sanitize(marked.parse(raw), {
      ALLOWED_TAGS: [
        'p','br','strong','em','code','pre','blockquote',
        'h1','h2','h3','h4','h5','h6',
        'ul','ol','li','table','thead','tbody','tr','th','td',
        'a','span','details','summary','hr',
      ],
      ALLOWED_ATTR: ['href', 'class', 'target', 'rel'],
      ALLOW_DATA_ATTR: false,
    })
  } else {
    // 降级路径（marked 或 DOMPurify 没加载）：先整体转义再用正则替换，保证不会注入 HTML
    html = escHtml(raw)
      .replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) =>
        `<pre><code class="lang-${lang}">${code.trim()}</code></pre>`)
      .replace(/`([^`\n]+)`/g, (_, c) =>
        !c.includes('://') && SOURCE_REF_RE.test(c)
          ? `<span class="source-ref">${c}</span>`
          : `<code>${c}</code>`)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/^#{1,3} (.+)$/gm, (_, t) => `<p><strong>${t}</strong></p>`)
      .replace(/^[-*] (.+)$/gm, '• $1')
      .replace(/^\d+\. (.+)$/gm, '• $1')
      .split(/\n{2,}/).map(p => p.trim() ? `<p>${p.replace(/\n/g, '<br>')}</p>` : '').join('')
  }

  el.innerHTML = html
  if (streaming && cursor) el.appendChild(cursor)

  decorateCitations(el, { streaming, usedTools })
}

/** 文档更新时间的说法：今天更新 / 昨天更新 / 3 天前更新 / 2026-11-02 更新 */
function fmtUpdated(ts) {
  const d = new Date(ts * 1000)
  const startOfDay = t => { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime() }
  const days = Math.round((startOfDay(Date.now()) - startOfDay(d.getTime())) / 86400000)
  if (days <= 0) return '今天更新'
  if (days === 1) return '昨天更新'
  if (days < 30) return `${days} 天前更新`
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} 更新`
}

/**
 * 文档列表晚于回答到达（刚切换知识库就提问）时，已经画出来的出处卡片对不上文档：
 * 列表一到，就把这些卡片补全（去掉"无法预览"、补上更新时间）。点击时还会再查一次，见 decorateCitations。
 */
function upgradeCitationCards() {
  document.querySelectorAll('.cite-card[data-ref]').forEach(card => {
    const doc = lookupCitedDoc(card.dataset.ref)
    if (!doc) return
    card.classList.remove('is-missing')
    card.title = '在右侧查看原文'
    if (doc.updated && !card.querySelector('.cite-card-updated')) {
      card.insertAdjacentHTML('beforeend', `<span class="cite-card-updated">${escHtml(fmtUpdated(doc.updated))}</span>`)
    }
  })
}

/** 出处里的文件名 → 文档；可能写原始文件名、存储文件名，或带路径 */
function lookupCitedDoc(ref) {
  const basename = ref.split(/[/\\]/).pop() ?? ref
  return kbDocMap.get(ref.toLowerCase()) ?? kbDocMap.get(basename.toLowerCase())
}

/**
 * 把回答里形如 `文件名:行号` 的出处换成编号 ①②，并在回答下方列出来源卡片。
 * 同一处出处（同一文件同一行）重复出现时共用一个编号。点编号或卡片都会在右侧打开原文。
 * 回答结束后如果一个出处都没有，而且确实检索过文档，就提示用户自己核对，
 * 免得没有依据的回答看起来和有依据的一样可信。
 */
function decorateCitations(el, { streaming, usedTools }) {
  const sources = []           // [{ key, name, line, doc }]
  const indexByKey = new Map()

  el.querySelectorAll('code, .source-ref').forEach(c => {
    if (c.closest('pre')) return
    const text = (c.textContent ?? '').trim()
    const m = text.includes('://') ? null : text.match(SOURCE_REF_RE)
    if (!m) return
    const basename = m[1].split(/[/\\]/).pop() ?? m[1]
    const doc = lookupCitedDoc(m[1])
    const name = doc?.name ?? basename
    const line = Number(m[2])
    const key = `${doc?.id ?? name}:${line}`
    if (!indexByKey.has(key)) {
      indexByKey.set(key, sources.length)
      sources.push({ key, name, line, doc, ref: m[1] })
    }
    const n = indexByKey.get(key) + 1
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'cite-num'
    btn.dataset.cite = String(n)
    btn.textContent = String(n)
    btn.title = `${name} 第 ${line} 行`
    btn.setAttribute('aria-label', `出处 ${n}：${name} 第 ${line} 行`)
    c.replaceWith(btn)
  })

  if (sources.length) {
    const list = document.createElement('div')
    list.className = 'cite-sources'
    sources.forEach((src, i) => {
      const card = document.createElement('button')
      card.type = 'button'
      card.className = 'cite-card' + (src.doc ? '' : ' is-missing')
      card.dataset.cite = String(i + 1)
      card.dataset.ref = src.ref   // 文档列表晚到时，upgradeCitationCards 靠它补全卡片
      const updated = src.doc?.updated ? `<span class="cite-card-updated">${escHtml(fmtUpdated(src.doc.updated))}</span>` : ''
      card.innerHTML = `<span class="cite-num">${i + 1}</span><span class="cite-card-name">${escHtml(src.name)}</span><span class="cite-card-loc">第 ${src.line} 行</span>${updated}`
      card.title = src.doc ? '在右侧查看原文' : '这份文档暂时无法预览'
      list.appendChild(card)
    })
    el.appendChild(list)
  } else if (!streaming && usedTools) {
    const raw = el.dataset.raw ?? ''
    // 「没找到」类的回答本身就说明了没有依据，不再重复提示
    if (raw.trim() && !/未找到|没有找到|找不到/.test(raw)) {
      el.insertAdjacentHTML('beforeend',
        `<div class="cite-missing">${ICONS.info}<span>这条回答没有标注具体出处，请展开上方的检索步骤，对照找到的原文核实。</span></div>`)
    }
  }

  // 点击编号或卡片：高亮这一条出处，并在右侧打开原文
  el.querySelectorAll('[data-cite]').forEach(node => node.addEventListener('click', () => {
    const src = sources[Number(node.dataset.cite) - 1]
    if (!src) return
    // 渲染时文档列表可能还没加载完（刚切换知识库就提问），点击时再查一次
    if (!src.doc) {
      src.doc = lookupCitedDoc(src.ref)
      if (src.doc) el.querySelectorAll(`.cite-card[data-cite="${node.dataset.cite}"]`).forEach(c => { c.classList.remove('is-missing'); c.title = '在右侧查看原文' })
    }
    if (!src.doc) { showToast(`「${src.name}」暂时无法预览`, 'error'); return }
    document.querySelectorAll('.cite-num.is-active, .cite-card.is-active').forEach(x => x.classList.remove('is-active'))
    el.querySelectorAll(`[data-cite="${node.dataset.cite}"]`).forEach(x => x.classList.add('is-active'))
    openSrcPreview(src.doc.id, src.doc.name, src.line)
  }))
}

/**
 * 引用核验：回答显示完之后，让服务端把回答里的数字和「」里的原话，拿去和它引用的原文逐一比对
 * （/api/kbs/:id/citations/check，纯文字比对，不调用大模型）。然后在正文里标出来：
 *   绿色下划线 = 已在原文中找到，点一下在右侧打开那一行
 *   黄色底色   = 在引用的原文里没找到，提醒用户核实
 *   灰色虚线   = 整条回答没写出处，无法核对
 * 回答末尾再加一行小结。跨知识库提问没有单一知识库，不核验。核验失败时静默跳过，不影响阅读回答。
 */
async function verifyAnswer(el, raw) {
  if (!currentKb || currentKb.id === 'all' || !raw?.trim()) return
  let report
  try {
    const res = await fetch(`/api/kbs/${currentKb.id}/citations/check`, {
      method: 'POST',
      headers: { ...auth(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: raw }),
    })
    if (!res.ok) return
    report = await res.json()
  } catch { return }
  if (!el.isConnected || !report) return
  renderMissingSources(el, report.missing)
  if (!report.facts?.length) return
  markFacts(el, report.facts)
  renderVerifySummary(el, report.summary)
}

/** 按顺序在正文里找到每条信息并包上标记。出处编号、代码、来源卡片里的文字不参与匹配 */
function markFacts(el, facts) {
  const skip = 'code, pre, button, a, .cite-sources, .cite-missing, .cite-verify, .fact'
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: n => (n.parentElement?.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  })
  const nodes = []
  while (walker.nextNode()) nodes.push(walker.currentNode)

  let nodeIdx = 0
  let offset = 0
  for (const fact of facts) {
    if (fact.status === 'unknown') continue
    const esc = fact.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = fact.kind === 'number' ? new RegExp(`(?<![\\d.])${esc}(?![\\d]|\\.\\d)`) : new RegExp(esc)
    for (let i = nodeIdx; i < nodes.length; i++) {
      const text = nodes[i].nodeValue.slice(i === nodeIdx ? offset : 0)
      const m = text.match(re)
      if (!m) continue
      const start = (i === nodeIdx ? offset : 0) + m.index
      const target = nodes[i].splitText(start)
      const rest = target.splitText(m[0].length)
      const span = document.createElement('span')
      span.className = `fact fact-${fact.status}`
      span.textContent = target.nodeValue
      span.title = factTitle(fact)
      if (fact.status === 'verified' && fact.found?.id) {
        span.tabIndex = 0
        span.setAttribute('role', 'button')
        const open = () => openSrcPreview(fact.found.id, fact.found.name, fact.found.line)
        span.addEventListener('click', open)
        span.addEventListener('keydown', e => { if (e.key === 'Enter') open() })
      }
      target.replaceWith(span)
      nodes[i] = rest          // 后面的信息从这个节点剩下的部分接着找
      nodeIdx = i
      offset = 0
      break
    }
  }
}

/** 回答引用了知识库里没有的文件：多半是 AI 编的，必须醒目地告诉用户 */
function renderMissingSources(el, missing) {
  if (!missing?.length) return
  const names = missing.map(n => `「${n}」`).join('、')
  el.insertAdjacentHTML('beforeend',
    `<div class="cite-verify cite-verify-warn">${ICONS.info}<span>${escHtml(`回答引用的${names}在这个知识库里不存在，可能是 AI 编造的，也可能已被删除或改名。请不要直接采信。`)}</span></div>`)
}

function factTitle(fact) {
  if (fact.status === 'verified') return `已在原文中核对：${fact.found.name} 第 ${fact.found.line} 行（点击查看）`
  if (fact.status === 'mismatch') return `在引用的原文（${(fact.cited ?? []).join('、')}）里没找到「${fact.text}」，请核实`
  return `这条回答没有标注出处，「${fact.text}」无法核对`
}

function renderVerifySummary(el, summary) {
  const { verified = 0, mismatch = 0, unsupported = 0 } = summary ?? {}
  let tone = 'ok'
  let text = ''
  if (mismatch) {
    tone = 'warn'
    text = `有 ${mismatch} 处数字或原话在引用的原文里没找到（黄色标出），请点开原文核实。`
      + (verified ? `其余 ${verified} 处已核对。` : '')
  } else if (verified) {
    text = `回答中的 ${verified} 处数字和原话已在原文中逐一核对，点击绿色下划线可查看原文。`
      + (unsupported ? `另有 ${unsupported} 处没有标注出处。` : '')
  } else if (unsupported && !el.querySelector('.cite-missing')) {
    tone = 'none'
    text = `这条回答没有标注出处，其中 ${unsupported} 处数字无法核对。`
  }
  if (!text) return
  el.insertAdjacentHTML('beforeend',
    `<div class="cite-verify cite-verify-${tone}">${tone === 'ok' ? ICONS.check : ICONS.info}<span>${escHtml(text)}</span></div>`)
}

/**
 * 答不上来时不让对话停在死路上：
 *   1. 回答里有"未找到相关内容"（系统提示词要求模型这么说），说明这个问题已经计入「待补知识」，
 *      明确告诉用户"已经记下"，以及补上后在哪里能看到
 *   2. 用这个问题在知识库里做一次全文检索，列出最接近的几份资料，点开直接看原文
 * 只是换了说法（"没有找到"等）的回答不一定计入待补知识，所以只列资料，不说"已记下"。
 */
const NOT_FOUND_MARKER = '未找到相关内容'
const NOT_FOUND_RE = /未找到相关内容|没有找到|找不到/

async function showNotFoundHelp(el, question) {
  const raw = el.dataset.raw ?? ''
  if (!question?.trim() || !currentKb || !NOT_FOUND_RE.test(raw)) return
  const isAll = currentKb.id === 'all'
  const box = document.createElement('div')
  box.className = 'notfound-help'
  if (raw.includes(NOT_FOUND_MARKER)) {
    box.innerHTML = `<div class="notfound-title">${ICONS.inbox}<span>这个问题已经记下</span></div>
      <div class="notfound-text">${isAll
        ? '管理员会在管理台的「待补知识」里看到它。'
        : `「${escHtml(currentKb.name)}」的负责人补上答案后，它会出现在这个知识库首页的「最近补充」里。`}</div>`
  }
  el.appendChild(box)
  if (isAll) { if (!box.childElementCount) box.remove(); return }

  let results = []
  try {
    const res = await fetch(`/api/kbs/${currentKb.id}/search/docs?mode=question&q=${encodeURIComponent(question.slice(0, 200))}&limit=8`, { headers: auth() })
    if (res.ok) results = await res.json()
  } catch { /* 检索失败就不列，不影响阅读回答 */ }
  const seen = new Set()
  const nearest = (Array.isArray(results) ? results : []).filter(r => !seen.has(r.doc_id) && seen.add(r.doc_id)).slice(0, 3)
  if (!el.isConnected) return
  if (!nearest.length) { if (!box.childElementCount) box.remove(); return }

  const sub = document.createElement('div')
  sub.className = 'notfound-sub'
  sub.textContent = '最接近的资料，也许有你要的线索：'
  box.appendChild(sub)
  for (const r of nearest) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'notfound-doc'
    // 片段是文档原文：先转义，再把 >>> <<< 高亮标记换成 <mark>，文档里的 HTML 只会显示成文字
    const plain = (r.snippet ?? '').replace(/(^|\s)#{1,6}\s+/g, '$1').replace(/\*\*/g, '')   // 去掉 Markdown 标题和加粗符号
    const snippet = escHtml(plain).replace(/&gt;&gt;&gt;/g, '<mark>').replace(/&lt;&lt;&lt;/g, '</mark>')
    btn.innerHTML = `<span class="notfound-doc-name">${ICONS.file}<span>${escHtml(r.original_name)}</span><span class="notfound-doc-loc">第 ${Number(r.chunk_line) || 1} 行</span></span>
      <span class="notfound-doc-snippet">${snippet}</span>`
    btn.addEventListener('click', () => openSrcPreview(r.doc_id, r.original_name, Number(r.chunk_line) || 1))
    box.appendChild(btn)
  }
}

/* ── 辅助 ─────────────────────────────────────────── */

const SEND_ICON = ICONS.arrowUp
const STOP_ICON = ICONS.stop

function setLoading(val) {
  isLoading = val
  inputEl.disabled = val
  thinkingEl.classList.toggle('hidden', !val)
  if (val) {
    sendBtn.disabled = false
    sendBtn.classList.add('stop-mode')
    sendBtn.title = '停止生成'
    sendBtn.setAttribute('aria-label', '停止生成')
    sendBtn.innerHTML = STOP_ICON
  } else {
    sendBtn.classList.remove('stop-mode')
    sendBtn.disabled = !currentKb || !llmOnline
    sendBtn.title = (currentKb && !llmOnline) ? '模型服务连接失败，无法发送' : '发送'
    sendBtn.setAttribute('aria-label', '发送')
    sendBtn.innerHTML = SEND_ICON
  }
}

function updateHistoryCount() {
  const turns = Math.floor(history.length / 2)
  historyCount.textContent = turns > 0 ? `${turns} 轮对话` : ''
  if (exportBtn) exportBtn.disabled = !currentKb || history.length === 0
}

function scrollBottom() { messagesEl.scrollTop = messagesEl.scrollHeight }

function resizeTextarea() {
  inputEl.style.height = 'auto'
  inputEl.style.height = Math.min(inputEl.scrollHeight, 160) + 'px'
}

function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
}

function showToast(msg, type = '') {
  toastEl.textContent = msg
  toastEl.className = type
  toastEl.classList.remove('hidden')
  clearTimeout(toastEl._timer)
  toastEl._timer = setTimeout(() => toastEl.classList.add('hidden'), 3000)
}

function exportConversation() {
  if (!currentKb || !history.length) return

  const conv    = conversations.find(c => c.id === currentConversationId)
  const title   = conv?.title ?? '未命名对话'
  const kbName  = currentKb.name
  const now     = new Date()
  const pad     = n => String(n).padStart(2, '0')
  const dateStr = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`
  const timeStr = `${dateStr} ${pad(now.getHours())}:${pad(now.getMinutes())}`

  const lines = [
    `# ${title}`, '',
    `> 知识库：${kbName}  `,
    `> 导出时间：${timeStr}`, '',
    '---', '',
  ]

  let i = 0
  while (i < history.length) {
    const msg = history[i]

    if (msg.role === 'user' && msg.content) {
      lines.push('## User', '', String(msg.content), '', '---', '')
      i++; continue
    }

    if (msg.role === 'assistant') {
      const toolCalls = []
      let assistantContent = null
      let j = i
      while (j < history.length) {
        const m = history[j]
        if (m.role === 'assistant') {
          if (m.tool_calls) {
            for (const tc of m.tool_calls) {
              const name  = tc.function?.name ?? tc.name ?? '工具'
              const input = tc.function?.arguments ?? tc.input ?? ''
              toolCalls.push({ name, input, output: null, id: tc.id })
            }
          }
          if (m.content) { assistantContent = m.content; j++; break }
          j++
        } else if (m.role === 'tool') {
          const match = toolCalls.slice().reverse().find(t => t.id === m.tool_call_id)
                     ?? toolCalls.slice().reverse().find(t => t.output === null)
          if (match) match.output = m.content ?? ''
          j++
        } else { break }
      }
      lines.push('## Assistant', '')
      if (toolCalls.length > 0) {
        lines.push('<details>', `<summary>工具调用（共 ${toolCalls.length} 次）</summary>`, '')
        for (const tc of toolCalls) {
          let inputStr = ''
          try { inputStr = typeof tc.input === 'string' ? tc.input : JSON.stringify(tc.input) } catch { inputStr = String(tc.input) }
          lines.push(`**${tc.name}**`)
          lines.push(`- 输入：\`${inputStr.slice(0, 300)}\``)
          if (tc.output !== null) {
            const preview = String(tc.output).split('\n').slice(0, 5).join('\n')
            lines.push(`- 结果：${preview.slice(0, 400)}`)
          }
          lines.push('')
        }
        lines.push('</details>', '')
      }
      if (assistantContent) lines.push(assistantContent)
      lines.push('', '---', '')
      i = j; continue
    }

    i++
  }

  const md   = lines.join('\n')
  const blob = new Blob([md], { type: 'text/markdown; charset=utf-8' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href     = url
  a.download = `${title.replace(/[/\\?%*:|"<>]/g, '_')}_${dateStr}.md`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
  showToast('对话已导出为 Markdown', 'success')
}

/* ── 对话历史 ──────────────────────────────────────── */

async function loadConversations(kbId, reset = true) {
  if (reset) { conversations = []; convOffset = 0; convHasMore = false }
  if (convLoading) return
  convLoading = true
  try {
    const res = await fetch(
      `/api/kbs/${kbId}/conversations?limit=${CONV_PAGE_SIZE}&offset=${convOffset}`,
      { headers: auth() }
    )
    if (res.status === 401) { location.href = '/login.html'; return }
    const data = await res.json()
    conversations = reset ? data.items : [...conversations, ...data.items]
    convHasMore   = data.hasMore
    convOffset    = data.nextOffset
    renderConversations()
  } catch {
    if (reset) sidebarConvs.innerHTML = '<div class="no-kb-hint" style="color:var(--red)">加载失败</div>'
  } finally {
    convLoading = false
  }
}

function convDateGroup(ts) {
  const d = new Date(typeof ts === 'number' && ts < 1e12 ? ts * 1000 : ts)
  const now = new Date()
  const diffDays = Math.floor((now - d) / 86400000)
  if (diffDays < 1) return '今天'
  if (diffDays < 2) return '昨天'
  if (diffDays < 7) return '最近 7 天'
  if (diffDays < 30) return '最近 30 天'
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`
}

function renderConversations() {
  sidebarConvs.innerHTML = ''
  if (!conversations.length) {
    sidebarConvs.innerHTML = `
      <div class="no-kb-hint" style="font-size:12px;text-align:center;padding:16px 8px;color:var(--sb-muted)">
        暂无对话记录<br>
        <span style="font-size:11px;opacity:.6">点击上方按钮开始第一个对话</span>
      </div>`
    return
  }

  // 分组：收藏 + 按日期
  const pinned = conversations.filter(c => c.is_pinned)
  const unpinned = conversations.filter(c => !c.is_pinned)

  let lastGroup = null
  const renderGroup = (label) => {
    const el = document.createElement('div')
    el.className = 'conv-date-group'
    el.textContent = label
    sidebarConvs.appendChild(el)
  }

  if (pinned.length) {
    renderGroup('收藏')
    pinned.forEach(conv => appendConvItem(conv))
  }

  for (const conv of unpinned) {
    const group = convDateGroup(conv.updated_at ?? conv.created_at)
    if (group !== lastGroup) { renderGroup(group); lastGroup = group }
    appendConvItem(conv)
  }

  if (convHasMore) {
    const loadMoreBtn = document.createElement('button')
    loadMoreBtn.className = 'conv-load-more'
    loadMoreBtn.textContent = '加载更多…'
    loadMoreBtn.addEventListener('click', () => {
      if (!currentKb || convLoading) return
      loadConversations(currentKb.id, false)
    })
    sidebarConvs.appendChild(loadMoreBtn)
  }
  updateConvHighlight()
}

function appendConvItem(conv) {
  const btn = document.createElement('button')
  btn.className = 'conv-item'
  btn.dataset.id = conv.id
  const isPinned = Boolean(conv.is_pinned)
  const isChecked = selectedConvIds.has(conv.id)
  btn.innerHTML = `
    <input type="checkbox" class="conv-item-cb ${convBulkMode ? 'visible' : ''}"
           data-id="${conv.id}" ${isChecked ? 'checked' : ''} title="选择">
    ${isPinned ? `<span class="conv-item-icon" title="已收藏">${ICONS.star}</span>` : ''}
    <span class="conv-item-title">${escHtml(conv.title)}</span>
    <button class="conv-item-pin ${isPinned ? 'pinned' : ''}" data-id="${conv.id}"
            title="${isPinned ? '取消收藏' : '收藏对话'}" aria-label="${isPinned ? '取消收藏' : '收藏对话'}">${ICONS.star}</button>
    <button class="conv-item-del" data-id="${conv.id}" title="删除对话" aria-label="删除对话">${ICONS.x}</button>
  `
    btn.addEventListener('click', e => {
      if (e.target.closest('.conv-item-del') || e.target.closest('.conv-item-pin')) return
      if (convBulkMode) {
        const cb = btn.querySelector('.conv-item-cb')
        cb.checked = !cb.checked
        if (cb.checked) selectedConvIds.add(conv.id)
        else selectedConvIds.delete(conv.id)
        updateConvBulkBar()
        return
      }
      loadConversation(conv)
    })
    btn.querySelector('.conv-item-cb').addEventListener('click', e => {
      e.stopPropagation()
      if (e.target.checked) selectedConvIds.add(conv.id)
      else selectedConvIds.delete(conv.id)
      updateConvBulkBar()
    })
    btn.querySelector('.conv-item-pin').addEventListener('click', async e => {
      e.stopPropagation()
      const newPinned = !Boolean(conv.is_pinned)
      try {
        const res = await fetch(`/api/conversations/${conv.id}/pin`, {
          method: 'PATCH',
          headers: { ...auth(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ pinned: newPinned }),
        })
        if (res.ok) {
          conv.is_pinned = newPinned ? 1 : 0
          const idx = conversations.findIndex(c => c.id === conv.id)
          if (idx !== -1) conversations[idx].is_pinned = conv.is_pinned
          conversations.sort((a, b) => (b.is_pinned - a.is_pinned) || (b.updated_at - a.updated_at))
          renderConversations()
          showToast(newPinned ? '对话已收藏' : '已取消收藏', 'success')
        } else {
          showToast('操作失败', 'error')
        }
      } catch {
        showToast('操作失败', 'error')
      }
    })
    btn.querySelector('.conv-item-del').addEventListener('click', e => {
      e.stopPropagation()
      deleteConversationLocal(conv.id)
    })
    btn.querySelector('.conv-item-title').addEventListener('dblclick', e => {
      e.stopPropagation()
      startEditConvTitle(btn, conv)
    })
  sidebarConvs.appendChild(btn)
}

function updateConvHighlight() {
  document.querySelectorAll('.conv-item').forEach(el => {
    el.classList.toggle('active', Number(el.dataset.id) === currentConversationId)
  })
}

async function loadConversation(conv) {
  try {
    const res = await fetch(`/api/conversations/${conv.id}/messages`, { headers: auth() })
    if (res.status === 401) { location.href = '/login.html'; return }
    const msgs = await res.json()
    history = msgs
    currentConversationId = conv.id
    messagesEl.innerHTML = ''
    welcomeEl.classList.add('hidden')
    rebuildChatUI(msgs)
    showStaleNotice(conv.id)
    updateHistoryCount()
    updateConvHighlight()
    closeSidebar()
  } catch (e) {
    showToast('加载对话失败：' + e.message, 'error')
  }
}

/**
 * 依据新鲜度：这段对话引用过的文档，如果在回答之后被修改过（编辑、恢复版本、同步更新），
 * 在对话顶部提示"依据已更新，回答可能已过时"，并列出这些文档，点开看最新内容。
 * 判断在服务端做（/api/conversations/:id/freshness），这里只负责显示；请求失败时静默跳过。
 */
async function showStaleNotice(convId) {
  let stale = []
  try {
    const res = await fetch(`/api/conversations/${convId}/freshness`, { headers: auth() })
    if (res.ok) stale = (await res.json()).stale ?? []
  } catch { return }
  if (!stale.length || currentConversationId !== convId) return
  const box = document.createElement('div')
  box.className = 'stale-banner'
  box.setAttribute('role', 'status')
  box.innerHTML = `${ICONS.alert}<div class="stale-body">
      <div class="stale-title">这段对话的依据已更新</div>
      <div class="stale-text">下面的资料在回答之后被修改过，回答可能已经过时，建议重新提问：</div>
      <div class="stale-docs"></div>
    </div>`
  const list = box.querySelector('.stale-docs')
  for (const d of stale) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'stale-doc'
    btn.innerHTML = `${ICONS.file}<span>${escHtml(d.name)}</span><span class="stale-doc-time">${escHtml(fmtUpdated(d.updated_at))}</span>`
    btn.addEventListener('click', () => openSrcPreview(d.doc_id, d.name, 0))
    list.appendChild(btn)
  }
  messagesEl.prepend(box)
}

/** 打开历史对话时，用保存的消息重新画出聊天记录（只画用户问题和最终回答，工具调用过程不重放） */
function rebuildChatUI(msgs) {
  let usedTools = false   // 这个问题的回答过程中是否检索过文档
  let question = ''       // 这条回答对应的问题（答不上来时用它找最接近的资料）
  for (let i = 0; i < msgs.length; i++) {
    const msg = msgs[i]
    if (msg.role === 'user' && msg.content) {
      appendUserMessage(msg.content)
      question = msg.content
      usedTools = false
    } else if (msg.role === 'assistant') {
      if (msg.tool_calls?.length) usedTools = true
      if (msg.content) {
        const { responseText, cursorEl, copyBtn } = appendAssistantSkeleton()
        cursorEl.remove()
        responseText.dataset.raw = msg.content
        renderMd(responseText, msg.content, false, { usedTools })
        verifyAnswer(responseText, msg.content)
        showNotFoundHelp(responseText, question)
        if (copyBtn) copyBtn.classList.remove('hidden')
      }
      // 只有 tool_calls 的消息不单独显示，需要时在后面的 tool_result 里展示
    }
    // role=tool：跳过
  }
  scrollBottom()
}

async function deleteConversationLocal(id) {
  if (!confirm('删除这条对话记录？')) return
  try {
    const res = await fetch(`/api/conversations/${id}`, { method: 'DELETE', headers: auth() })
    if (!res.ok) { showToast('删除失败', 'error'); return }
    if (currentConversationId === id) {
      currentConversationId = null
      history = []
      messagesEl.innerHTML = ''
      welcomeEl.classList.remove('hidden')
      exportBtn.disabled = true
      updateHistoryCount()
    }
    await loadConversations(currentKb.id, true)
  } catch (e) {
    showToast('删除失败：' + e.message, 'error')
  }
}

/* ── 批量删除对话 ─────────────────────────────────── */

function updateConvBulkBar() {
  const count = selectedConvIds.size
  document.getElementById('conv-selected-count').textContent = `已选 ${count} 条`
  convBulkDeleteBtn.disabled = count === 0
}

function enterBulkMode() {
  convBulkMode = true
  selectedConvIds.clear()
  convBulkBar.classList.remove('hidden')
  renderConversations()
  updateConvBulkBar()
}

function exitBulkMode() {
  convBulkMode = false
  selectedConvIds.clear()
  convBulkBar.classList.add('hidden')
  renderConversations()
}

/* ── 全局搜索 ─────────────────────────────────────── */

function openGlobalSearch() {
  globalSearchPanel.classList.remove('hidden')
  globalSearchInput.value = ''
  globalSearchResults.innerHTML = '<div class="no-kb-hint" style="font-size:12px;text-align:center;padding:16px 8px">输入关键词搜索…</div>'
  globalSearchInput.focus()
}

function closeGlobalSearch() {
  globalSearchPanel.classList.add('hidden')
}

let _gsTimer = null
function debounceSearch(q) {
  clearTimeout(_gsTimer)
  if (!q.trim()) {
    globalSearchResults.innerHTML = '<div class="no-kb-hint" style="font-size:12px;text-align:center;padding:16px 8px">输入关键词搜索…</div>'
    return
  }
  globalSearchResults.innerHTML = '<div class="no-kb-hint" style="font-size:12px;text-align:center;padding:16px 8px">搜索中…</div>'
  _gsTimer = setTimeout(() => performGlobalSearch(q.trim()), 300)
}

async function performGlobalSearch(q) {
  try {
    const res = await fetch(`/api/search/conversations?q=${encodeURIComponent(q)}&limit=20`, { headers: auth() })
    if (res.status === 401) { location.href = '/login.html'; return }
    const data = await res.json()
    renderSearchResults(data.items ?? [], q)
  } catch (e) {
    globalSearchResults.innerHTML = `<div class="no-kb-hint" style="color:var(--red);font-size:12px;text-align:center;padding:16px 8px">搜索失败</div>`
  }
}

function renderSearchResults(items, q) {
  if (!items.length) {
    globalSearchResults.innerHTML = '<div class="no-kb-hint" style="font-size:12px;text-align:center;padding:16px 8px">未找到相关对话</div>'
    return
  }
  globalSearchResults.innerHTML = ''

  function highlight(text, q) {
    if (!text || !q) return escHtml(text ?? '')
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return escHtml(text).replace(new RegExp(escaped, 'gi'), m => `<mark>${m}</mark>`)
  }

  for (const item of items) {
    const div = document.createElement('div')
    div.className = 'global-search-result-item'
    const snippet = (item.snippet ?? '').slice(0, 120).replace(/\n/g, ' ')
    div.innerHTML = `
      <div class="gs-result-kb">${escHtml(item.kb_name)}</div>
      <div class="gs-result-title">${highlight(item.conv_title, q)}</div>
      <div class="gs-result-snippet">${highlight(snippet, q)}</div>
    `
    div.addEventListener('click', async () => {
      closeGlobalSearch()
      // 必要时切换知识库
      const kbId = item.kb_id
      if (!currentKb || currentKb.id !== kbId) {
        // 在侧边栏找到对应知识库并选中
        const kbBtn = document.querySelector(`.kb-item[data-id="${kbId}"]`)
        if (kbBtn) {
          const res2 = await fetch('/api/kbs', { headers: auth() })
          const kbs = await res2.json()
          const kb = kbs.find(k => k.id === kbId)
          if (kb) await selectKb(kb)
        }
      }
      // 加载对话
      const convRes = await fetch(`/api/conversations/${item.conv_id}/messages`, { headers: auth() })
      if (!convRes.ok) { showToast('加载对话失败', 'error'); return }
      const msgs = await convRes.json()
      history = msgs
      currentConversationId = item.conv_id
      messagesEl.innerHTML = ''
      welcomeEl.classList.add('hidden')
      rebuildChatUI(msgs)
      updateHistoryCount()
      // 高亮当前对话
      const convIdx = conversations.findIndex(c => c.id === item.conv_id)
      if (convIdx === -1 && currentKb?.id === kbId) {
        await loadConversations(kbId)
      }
      updateConvHighlight()
      closeSidebar()
    })
    globalSearchResults.appendChild(div)
  }
}

function startEditConvTitle(btn, conv) {
  const titleEl  = btn.querySelector('.conv-item-title')
  const original = conv.title

  const input = document.createElement('input')
  input.className = 'conv-title-input'
  input.value = original
  input.maxLength = 60
  titleEl.replaceWith(input)
  input.focus()
  input.select()
  input.addEventListener('click', e => e.stopPropagation())

  let committed = false

  function restoreSpan(text) {
    const span = document.createElement('span')
    span.className = 'conv-item-title'
    span.textContent = text
    span.addEventListener('dblclick', e => { e.stopPropagation(); startEditConvTitle(btn, conv) })
    input.replaceWith(span)
  }

  async function save() {
    if (committed) return
    committed = true
    input.removeEventListener('blur', save)
    const newTitle = input.value.trim()
    if (newTitle && newTitle !== original) {
      try {
        const res = await fetch(`/api/conversations/${conv.id}`, {
          method: 'PATCH',
          headers: { ...auth(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: newTitle }),
        })
        if (res.ok) {
          conv.title = newTitle
          const idx = conversations.findIndex(c => c.id === conv.id)
          if (idx !== -1) conversations[idx].title = newTitle
          showToast('标题已保存', 'success')
          restoreSpan(newTitle)
        } else {
          showToast('保存失败', 'error')
          restoreSpan(original)
        }
      } catch {
        showToast('网络错误', 'error')
        restoreSpan(original)
      }
    } else {
      restoreSpan(conv.title)
    }
  }

  function cancel() {
    if (committed) return
    committed = true
    input.removeEventListener('blur', save)
    restoreSpan(original)
  }

  input.addEventListener('keydown', e => {
    if (e.key === 'Enter')  { e.preventDefault(); save() }
    if (e.key === 'Escape') { e.preventDefault(); cancel() }
  })
  input.addEventListener('blur', save)
}

/* ── 事件绑定 ──────────────────────────────────────── */

sendBtn.addEventListener('click', () => {
  if (isLoading) { abortController?.abort(); return }
  if (!currentKb) { showToast('请先从左侧选择一个知识库', 'error'); return }
  sendQuestion()
})

inputEl.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault()
    sendQuestion()
  }
})

inputEl.addEventListener('input', resizeTextarea)

// 也支持 Ctrl+Enter 发送（照顾习惯这个快捷键的用户）
inputEl.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendQuestion() }
}, true)

clearBtn.addEventListener('click', () => {
  if (!confirm('新开一轮对话？（历史记录不会删除）')) return
  currentConversationId = null
  history = []
  messagesEl.innerHTML = ''
  welcomeEl.classList.remove('hidden')
  updateHistoryCount()
  updateConvHighlight()
})

document.getElementById('logout-btn').addEventListener('click', () => {
  localStorage.removeItem('kb_token')
  localStorage.removeItem('kb_user')
  location.href = '/login.html'
})

exportBtn.addEventListener('click', () => {
  if (!currentKb || !history.length) return
  exportConversation()
})

/* ── 统计弹层 ──────────────────────────────────────── */
statsBtn.addEventListener('click', openStats)

statsClose.addEventListener('click', () => statsModal.classList.add('hidden'))
statsModal.addEventListener('click', e => { if (e.target === statsModal) statsModal.classList.add('hidden') })

/* ── 移动端侧边栏切换 ── */
function openSidebar()  { sidebarEl.classList.add('open'); sidebarOverlay.classList.add('visible') }
function closeSidebar() { sidebarEl.classList.remove('open'); sidebarOverlay.classList.remove('visible') }
sidebarToggleBtn.addEventListener('click', () =>
  sidebarEl.classList.contains('open') ? closeSidebar() : openSidebar()
)
sidebarOverlay.addEventListener('click', closeSidebar)

document.getElementById('new-conv-btn').addEventListener('click', () => {
  if (!currentKb) return
  currentConversationId = null
  history = []
  messagesEl.innerHTML = ''
  welcomeEl.classList.remove('hidden')
  updateConvHighlight()
  updateHistoryCount()
})

/* ── 知识库搜索过滤 ── */
kbSearchEl.addEventListener('input', () => {
  const q = kbSearchEl.value.trim().toLowerCase()
  let anyVisible = false
  document.querySelectorAll('.kb-item').forEach(el => {
    const name = el.querySelector('.kb-item-name')?.textContent?.toLowerCase() ?? ''
    const show = !q || name.includes(q)
    el.style.display = show ? '' : 'none'
    if (show) anyVisible = true
  })
  let noHint = document.getElementById('kb-no-results')
  if (!anyVisible && q) {
    if (!noHint) {
      noHint = document.createElement('div')
      noHint.id = 'kb-no-results'
      noHint.className = 'no-kb-hint'
      noHint.innerHTML = `未找到匹配的知识库&nbsp;<button onclick="document.getElementById('kb-search').value='';document.getElementById('kb-search').dispatchEvent(new Event('input'))" style="font-size:11px;color:var(--accent);background:none;border:none;cursor:pointer;padding:0">清除</button>`
      sidebarKbs.appendChild(noHint)
    }
    noHint.style.display = ''
  } else if (noHint) {
    noHint.style.display = 'none'
  }
})

/* ── 对话搜索过滤 ── */
convSearchEl.addEventListener('input', () => {
  const q = convSearchEl.value.trim().toLowerCase()
  document.querySelectorAll('.conv-item').forEach(el => {
    const title = el.querySelector('.conv-item-title')?.textContent?.toLowerCase() ?? ''
    el.style.display = (!q || title.includes(q)) ? '' : 'none'
  })
})

/* ── 全局搜索事件 ── */
globalSearchBtn.addEventListener('click', openGlobalSearch)
globalSearchClose.addEventListener('click', closeGlobalSearch)
globalSearchInput.addEventListener('input', e => debounceSearch(e.target.value))
globalSearchInput.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeGlobalSearch()
  if (e.key === 'Enter') { clearTimeout(_gsTimer); performGlobalSearch(globalSearchInput.value.trim()) }
})

/* ── 批量管理对话事件 ── */
bulkConvBtn.addEventListener('click', () => {
  if (convBulkMode) exitBulkMode()
  else enterBulkMode()
})
convBulkCancelBtn.addEventListener('click', exitBulkMode)
convBulkDeleteBtn.addEventListener('click', async () => {
  if (!selectedConvIds.size) return
  if (!confirm(`删除选中的 ${selectedConvIds.size} 条对话？`)) return
  try {
    const res = await fetch('/api/conversations/batch', {
      method: 'DELETE',
      headers: { ...auth(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [...selectedConvIds] }),
    })
    if (!res.ok) { showToast('批量删除失败', 'error'); return }
    const deletedIds = new Set(selectedConvIds)
    if (deletedIds.has(currentConversationId)) {
      currentConversationId = null
      history = []
      messagesEl.innerHTML = ''
      welcomeEl.classList.remove('hidden')
      exportBtn.disabled = true
      updateHistoryCount()
    }
    exitBulkMode()
    await loadConversations(currentKb.id, true)
    showToast(`已删除 ${deletedIds.size} 条对话`, 'success')
  } catch (e) {
    showToast('批量删除失败：' + e.message, 'error')
  }
})

/* ── 深色模式切换 ──────────────────────────────────── */
function applyTheme(dark) {
  if (dark) {
    document.documentElement.setAttribute('data-theme', 'dark')
    themeToggleBtn.innerHTML = ICONS.sun
    themeToggleBtn.title = '切换为浅色模式'
    localStorage.setItem('kb_theme', 'dark')
  } else {
    document.documentElement.removeAttribute('data-theme')
    themeToggleBtn.innerHTML = ICONS.moon
    themeToggleBtn.title = '切换为深色模式'
    localStorage.setItem('kb_theme', 'light')
  }
}
// 按已保存的设置或系统偏好显示初始图标
;(() => {
  const saved = localStorage.getItem('kb_theme')
  const isDark = saved === 'dark' || (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches)
  applyTheme(isDark)
})()
themeToggleBtn.addEventListener('click', () => {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark'
  applyTheme(!isDark)
})

/* ── 快捷键帮助弹层 ────────────────────────────────── */
document.getElementById('shortcuts-close').addEventListener('click', () => shortcutsModal.classList.add('hidden'))
shortcutsModal.addEventListener('click', e => { if (e.target === shortcutsModal) shortcutsModal.classList.add('hidden') })

/* ── 修改密码弹层（chat 页） ───────────────────────── */
function openPwdModal() {
  ['chat-pwd-current','chat-pwd-new','chat-pwd-confirm'].forEach(id => { document.getElementById(id).value = '' })
  pwdModal.classList.remove('hidden')
  document.getElementById('chat-pwd-current').focus()
}
function closePwdModal() { pwdModal.classList.add('hidden') }

document.getElementById('change-pwd-btn').addEventListener('click', openPwdModal)
document.getElementById('pwd-modal-close').addEventListener('click', closePwdModal)
document.getElementById('pwd-modal-cancel').addEventListener('click', closePwdModal)
pwdModal.addEventListener('click', e => { if (e.target === pwdModal) closePwdModal() })
document.getElementById('pwd-modal-confirm').addEventListener('click', async () => {
  const current  = document.getElementById('chat-pwd-current').value
  const next     = document.getElementById('chat-pwd-new').value
  const confirm  = document.getElementById('chat-pwd-confirm').value
  if (!current || !next) { showToast('请填写当前密码和新密码', 'error'); return }
  if (next.length < 6)   { showToast('新密码至少 6 位', 'error'); return }
  if (next !== confirm)  { showToast('两次输入的密码不一致', 'error'); return }
  try {
    const res = await fetch('/api/me/password', {
      method: 'PATCH',
      headers: { ...auth(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: current, newPassword: next }),
    })
    const data = await res.json()
    if (!res.ok) { showToast(data.error ?? '修改失败', 'error'); return }
    closePwdModal()
    showToast('密码已修改，请重新登录', 'success')
    setTimeout(() => {
      localStorage.removeItem('kb_token')
      localStorage.removeItem('kb_user')
      location.href = '/login.html'
    }, 1800)
  } catch (e) {
    showToast('网络错误：' + e.message, 'error')
  }
})

/* ── 全局键盘快捷键 ─────────────────────────────────── */
document.addEventListener('keydown', e => {
  const tag = document.activeElement?.tagName
  const inInput = ['INPUT','TEXTAREA','SELECT'].includes(tag)

  // Esc：关闭打开的弹窗或面板
  if (e.key === 'Escape') {
    if (!shortcutsModal.classList.contains('hidden'))    { shortcutsModal.classList.add('hidden'); return }
    if (!pwdModal.classList.contains('hidden'))          { closePwdModal(); return }
    if (!globalSearchPanel.classList.contains('hidden')) { closeGlobalSearch(); return }
    if (!statsModal.classList.contains('hidden'))        { statsModal.classList.add('hidden'); return }
    return
  }

  if (inInput) return  // 正在输入时不拦截按键

  // ? → 快捷键帮助
  if (e.key === '?' && !e.ctrlKey && !e.metaKey) {
    shortcutsModal.classList.remove('hidden')
    e.preventDefault()
    return
  }
  // Ctrl+K → 全局搜索
  if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
    openGlobalSearch()
    e.preventDefault()
    return
  }
  // / → 聚焦知识库搜索框
  if (e.key === '/') {
    kbSearchEl.focus()
    kbSearchEl.select()
    e.preventDefault()
    return
  }
  // N → 新建对话
  if (e.key === 'n' || e.key === 'N') {
    if (!currentKb) return
    currentConversationId = null
    history = []
    messagesEl.innerHTML = ''
    welcomeEl.classList.remove('hidden')
      updateConvHighlight()
    updateHistoryCount()
    inputEl.focus()
    e.preventDefault()
    return
  }
})

/* ── 来源文件预览 ────────────────────────────────────── */

const srcModal    = document.getElementById('src-modal')
const srcTitle    = document.getElementById('src-modal-title')
const srcContent  = document.getElementById('src-modal-content')
const srcSub      = document.getElementById('src-modal-sub')

/** 关闭原文面板时，同时取消回答里引用编号的高亮 */
function closeSrcPreview() {
  srcModal.classList.add('hidden')
  document.querySelectorAll('.cite-num.is-active, .cite-card.is-active').forEach(x => x.classList.remove('is-active'))
}

document.getElementById('src-modal-close').addEventListener('click', closeSrcPreview)
srcModal.addEventListener('click', e => { if (e.target === srcModal) closeSrcPreview() })

/**
 * 打开出处预览：向服务端要被引用行附近的内容（?line=N），而不是整篇文档，
 * 长文档也能直接定位；被引用的行高亮并滚动到可见位置。
 */
async function openSrcPreview(docId, label, targetLine) {
  srcTitle.textContent = label
  srcSub.textContent = targetLine > 0 ? `已定位到被引用的第 ${targetLine} 行` : ''
  srcContent.textContent = '加载中…'
  srcModal.classList.remove('hidden')

  try {
    const res = await fetch(`/api/kbs/${currentKb.id}/docs/${docId}/preview?line=${targetLine}`, { headers: auth() })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      srcContent.textContent = data.error ? `无法预览：${data.error}` : '加载失败'
      return
    }
    const data = await res.json()

    // 长文档只返回目标行附近的内容，startLine 是返回内容第一行的行号
    const startLine = data.startLine ?? 1
    const lines = data.content.split('\n')
    const frag  = document.createDocumentFragment()
    let target = null
    if (startLine > 1) frag.appendChild(Object.assign(document.createElement('span'), { className: 'src-gap', textContent: `…… 前 ${startLine - 1} 行未显示\n` }))
    lines.forEach((ln, i) => {
      const span = document.createElement('span')
      const isTarget = i + startLine === targetLine
      // 高亮行是块级元素，自带换行，不再加 \n，否则下面会多出一个空行
      span.textContent = isTarget ? ln : ln + '\n'
      if (isTarget) { span.className = 'src-line-highlight'; target = span }
      frag.appendChild(span)
    })
    if (data.truncated && data.truncatedHint) frag.appendChild(Object.assign(document.createElement('span'), { className: 'src-gap', textContent: `\n…… ${data.truncatedHint}` }))
    srcContent.textContent = ''
    srcContent.appendChild(frag)

    // 滚动到目标行，让它出现在中间
    if (target) {
      const offset = target.getBoundingClientRect().top - srcContent.getBoundingClientRect().top + srcContent.scrollTop
      srcContent.scrollTop = Math.max(0, offset - srcContent.clientHeight / 2)
    } else {
      srcContent.scrollTop = 0
    }
  } catch (e) {
    srcContent.textContent = `错误：${e.message}`
  }
}

/* ── 页面可见时刷新顶栏模型名（管理页切换模型后返回即更新） ── */
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible') {
    try {
      const res = await fetch('/api/config/models', { headers: auth() })
      if (res.ok) {
        const data = await res.json()
        if (data.current) topbarModel.textContent = data.current
      }
    } catch {}
  }
})
