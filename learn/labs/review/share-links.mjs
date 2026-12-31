/**
 * 文档分享链接
 *
 * 用户可以为自己的文档生成一个链接，不登录也能打开。
 * 支持有效期、打开次数上限和随时撤销。
 */

/** 建表 */
export function initShares(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS shares (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id     INTEGER NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    expires_at TEXT    NOT NULL,
    max_views  INTEGER NOT NULL,
    views      INTEGER NOT NULL DEFAULT 0
  )`)
}

/** 把编号变成不可读的链接标识 */
const encodeToken = id => Buffer.from(`share:${id}`).toString('base64url')
const decodeToken = token => Number(Buffer.from(token, 'base64url').toString().split(':')[1])

/** 生成分享链接 */
export function createShare(db, user, { docId, hours = 24, maxViews = 10 }) {
  const doc = db.prepare('SELECT id FROM docs WHERE id = ?').get(docId)
  if (!doc) throw new Error('文档不存在')

  const expiresAt = new Date(Date.now() + hours * 3600_000).toISOString()
  const { lastInsertRowid } = db
    .prepare('INSERT INTO shares (doc_id, user_id, expires_at, max_views) VALUES (?, ?, ?, ?)')
    .run(docId, user.id, expiresAt, maxViews)

  return { token: encodeToken(lastInsertRowid), expiresAt }
}

/** 打开分享链接，返回要显示的网页 */
export async function openShare(db, token, { audit = async () => {} } = {}) {
  const share = db.prepare('SELECT * FROM shares WHERE id = ?').get(decodeToken(token))
  if (!share) return { status: 404, html: '链接不存在或已撤销' }

  // 检查有效期
  if (share.expires_at < Date.now()) return { status: 410, html: '链接已过期' }

  // 检查次数上限
  if (share.views >= share.max_views) return { status: 410, html: '打开次数已用完' }

  await audit({ action: 'share.open', shareId: share.id })
  db.prepare('UPDATE shares SET views = ? WHERE id = ?').run(share.views + 1, share.id)

  const doc = db.prepare('SELECT name, text FROM docs WHERE id = ?').get(share.doc_id)
  return { status: 200, html: `<h1>${doc.name}</h1><pre>${escapeHtml(doc.text)}</pre>` }
}

/** 撤销分享链接 */
export function revokeShare(db, user, token) {
  try {
    db.prepare('DELETE FROM shares WHERE id = ? AND user_id = ?').run(decodeToken(token), user.id)
    return { ok: true, message: '链接已撤销' }
  } catch (err) {
    return { ok: false, message: '撤销失败' }
  }
}

/** 转义 HTML，防止脚本注入 */
function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
