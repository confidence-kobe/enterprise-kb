/**
 * 管理控制台 · 周报：每个知识库一张卡片，告诉所有者这周发生了什么、要照看什么。
 *   一句话总结 → 本周对比上周（提问、答上率、满意度、补上的问题）
 *   → 本周没答上的问题 → 本周补上的问题 → 需要照看的文档（半年没更新、近 90 天没人引用）
 * 管理员看全部知识库，其他人只看自己是所有者的（后端按身份过滤，这里不用区分）。
 * 数据来自 /api/weekly-report，组装规则在服务端 src/weeklyReport.ts。
 */

/** 和管理员、知识库所有者才看得到「待补知识」的规则一样 */
function updateWeeklyTabVisibility() {
  const tab = document.getElementById('weekly-tab')
  if (!tab) return
  tab.style.display = isAdmin || allKbs.some(kb => kb.owner_id === user.id) ? '' : 'none'
}

/** 本周和上周比：↑3、↓12%；上周没有数据时不显示 */
function weeklyDelta(now, last, unit = '') {
  if (now == null || last == null || now === last) return ''
  const diff = now - last
  return `<span class="weekly-delta ${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '↑' : '↓'}${Math.abs(diff)}${unit}</span>`
}

function weeklyStat(label, value, delta, sub) {
  return `<div class="weekly-stat">
    <div class="weekly-stat-value">${value}${delta}</div>
    <div class="weekly-stat-label">${label}</div>
    ${sub ? `<div class="weekly-stat-sub">${sub}</div>` : ''}
  </div>`
}

function weeklySection(title, total, rows, empty, action = '') {
  return `<div class="weekly-section">
    <div class="weekly-section-head"><span>${title}${total ? `<span class="weekly-section-count">${total}</span>` : ''}</span>${total ? action : ''}</div>
    ${total ? `<ul class="weekly-list">${rows}</ul>` : `<div class="weekly-empty">${empty}</div>`}
    ${total > 5 ? `<div class="weekly-more">还有 ${total - 5} 条</div>` : ''}
  </div>`
}

function renderWeeklyCard(r) {
  // 两周都没人问、也没有待处理的事：只占一行，把空间留给有事的知识库
  const quiet = !r.questions.this && !r.questions.last && !r.new_gaps_total && !r.resolved_total && !r.stale_docs_total
  if (quiet) {
    return `<section class="card weekly-card weekly-card-quiet">
      <h2 class="weekly-kb">${escHtml(r.kb_name)}</h2>
      <span class="weekly-quiet-text">本周没有人提问，也没有需要处理的事。</span>
    </section>`
  }
  const rate = v => (v == null ? '—' : `${v}%`)
  const stats = [
    weeklyStat('提问', r.questions.this, weeklyDelta(r.questions.this, r.questions.last), `上周 ${r.questions.last}`),
    weeklyStat('答上率', rate(r.answer_rate.this), weeklyDelta(r.answer_rate.this, r.answer_rate.last, '%'),
      r.answer_rate.last != null ? `上周 ${r.answer_rate.last}%` : '网页问答'),
    weeklyStat('满意度', rate(r.satisfaction.this), weeklyDelta(r.satisfaction.this, r.satisfaction.last, '%'),
      r.satisfaction.last != null ? `上周 ${r.satisfaction.last}%` : '👍 / 👎 评价'),
    weeklyStat('补上的问题', r.resolved_total, '', '本周标为已补上'),
  ].join('')

  const gapRows = r.new_gaps.map(g => `<li><span class="weekly-item-text">${escHtml(g.question)}</span><span class="weekly-item-meta">问了 ${g.count} 次</span></li>`).join('')
  const resolvedRows = r.resolved.map(g => `<li><span class="weekly-item-text">${escHtml(g.question)}</span><span class="weekly-item-meta">${fmtTime(g.resolved_at)}</span></li>`).join('')
  const docRows = r.stale_docs.map(d => `<li><span class="weekly-item-text">${escHtml(d.name)}</span><span class="weekly-item-meta">最后更新 ${fmtTime(d.updated_at)}</span></li>`).join('')

  return `<section class="card weekly-card">
    <div class="weekly-card-head">
      <h2 class="weekly-kb">${escHtml(r.kb_name)}</h2>
    </div>
    <p class="weekly-headline">${escHtml(r.headline)}</p>
    <div class="weekly-stats">${stats}</div>
    ${weeklySection('本周没答上的问题', r.new_gaps_total, gapRows, '本周没有新冒出来的问题。',
      '<button class="btn btn-secondary btn-sm" data-weekly-action="gaps">去补充</button>')}
    ${weeklySection('本周补上的问题', r.resolved_total, resolvedRows, '本周还没有标为已补上的问题。')}
    ${weeklySection('需要照看的文档', r.stale_docs_total, docRows, '没有半年没更新、又没人引用的文档。',
      `<button class="btn btn-secondary btn-sm" data-weekly-action="docs" data-kb-id="${r.kb_id}">查看文档</button>`)}
  </section>`
}

async function loadWeeklyReport() {
  const listEl = document.getElementById('weekly-list')
  const rangeEl = document.getElementById('weekly-range')
  if (!listEl) return
  listEl.innerHTML = '<div class="feedback-empty">加载中…</div>'
  try {
    const res = await fetch('/api/weekly-report', { headers: auth() })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || '加载失败')
    if (rangeEl) rangeEl.textContent = `${fmtTime(data.from)} – ${fmtTime(data.to)}`
    if (!data.items.length) {
      listEl.innerHTML = '<div class="feedback-empty">你还没有自己负责的知识库。创建知识库后，这里每周会汇总它的问答情况。</div>'
      return
    }
    listEl.innerHTML = data.items.map(renderWeeklyCard).join('')
  } catch (e) {
    listEl.innerHTML = `<div class="feedback-empty" style="color:var(--red)">加载失败：${escHtml(e.message)}</div>`
  }
}

function initWeeklyTab() {
  document.getElementById('weekly-list')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-weekly-action]')
    if (!btn) return
    if (btn.dataset.weeklyAction === 'gaps') document.querySelector('.tab-btn[data-tab="gaps"]')?.click()
    if (btn.dataset.weeklyAction === 'docs') openDocsTab(Number(btn.dataset.kbId))
  })
  document.getElementById('weekly-refresh-btn')?.addEventListener('click', () => loadWeeklyReport())
}
