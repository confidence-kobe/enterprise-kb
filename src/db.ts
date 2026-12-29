/**
 * 数据库层：SQLite（better-sqlite3），不用 ORM，全部是手写 SQL 和预编译语句。
 * 所有表的读写都集中在这个文件，其他模块不直接写 SQL。
 *
 * better-sqlite3 是同步 API：每个函数直接返回结果，不需要 await。SQLite 查询通常在微秒到毫秒级，
 * 同步调用反而更简单；耗时长的操作（大文档建索引）用 indexDocContentInBatches 分批执行。
 *
 * 文件结构（按分节标题）：
 *   类型定义 / 初始化（建表与迁移）
 *   用户、知识库、审计日志、文档、历史版本、接口密钥、对话
 *   FTS5 全文检索（分块写入、混合检索打分）
 *   向量存储与检索（可选）
 *   系统配置、反馈统计、知识缺口
 */

import Database from 'better-sqlite3'
import * as fs from 'node:fs'
import * as path from 'node:path'
import bcrypt from 'bcryptjs'
import { chunkDocument, type DocumentChunk } from './documentChunker.js'

// ── 类型定义 ──────────────────────────────────────────

export interface User {
  id: number
  username: string
  password_hash: string
  role: 'admin' | 'user'
  created_at: number
  /** 每次改密、改角色时递增，使已签发的 Token 立即失效 */
  token_version: number
}

export interface KnowledgeBase {
  id: number
  name: string
  description: string | null
  storage_path: string
  owner_id: number
  is_public: number   // 0 | 1
  sync_source_path: string | null
  sync_last_at: number | null
  sync_last_result: string | null
  system_prompt: string | null
  created_at: number
}

export type DocumentSourceType = 'upload' | 'text' | 'sync'

export interface Document {
  id: number
  kb_id: number
  filename: string
  original_name: string
  size: number
  uploaded_at: number
  source_type: DocumentSourceType
  source_path: string | null
  source_mtime: number | null
  source_size: number | null
  index_version: number
  index_status: 'pending' | 'processing' | 'ready' | 'error'
  index_error: string | null
  indexed_at: number | null
  summary: string | null
  ocr_pages: number | null
  /** 内容最后一次变化的时间（新建、编辑文本、恢复版本、同步更新）；用来判断历史回答的依据是否已更新 */
  content_updated_at: number | null
  chunk_count?: number
  vec_count?: number
}

export interface Conversation {
  id: number
  kb_id: number
  user_id: number
  title: string
  is_pinned: number   // 0 | 1
  created_at: number
  updated_at: number
}

export interface MessageRow {
  id: number
  conversation_id: number
  role: string
  content: string | null
  tool_calls: string | null
  tool_call_id: string | null
  seq: number
  created_at: number
}

export interface AuditEvent {
  id: number
  user_id: number | null
  username: string | null
  action: string
  entity_type: string
  entity_id: number | null
  kb_id: number | null
  detail: string | null
  ip: string | null
  created_at: number
  /** 知识库当前名称；知识库已删除时为 null */
  kb_name?: string | null
}

// ── 初始化 ────────────────────────────────────────────

let db: Database.Database

/**
 * 打开数据库并完成全部建表和迁移，服务启动时调用一次。
 * 每一步都是幂等的（CREATE TABLE IF NOT EXISTS、加列时忽略"列已存在"），
 * 所以新安装和从任意旧版本升级走的是同一段代码。新增表或列时照这个写法追加在后面即可。
 */
export function initDb(dbPath: string): void {
  const dir = path.dirname(dbPath)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })

  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      username      TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL DEFAULT 'user',
      created_at    INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE TABLE IF NOT EXISTS knowledge_bases (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      name         TEXT NOT NULL,
      description  TEXT,
      storage_path TEXT NOT NULL,
      owner_id     INTEGER NOT NULL REFERENCES users(id),
      is_public    INTEGER NOT NULL DEFAULT 0,
      created_at   INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE TABLE IF NOT EXISTS kb_access (
      kb_id   INTEGER REFERENCES knowledge_bases(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (kb_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS documents (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      kb_id         INTEGER NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
      filename      TEXT NOT NULL,
      original_name TEXT NOT NULL,
      size          INTEGER DEFAULT 0,
      uploaded_at   INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      kb_id      INTEGER NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title      TEXT NOT NULL DEFAULT '新对话',
      created_at INTEGER DEFAULT (strftime('%s','now')),
      updated_at INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      role            TEXT NOT NULL,
      content         TEXT,
      tool_calls      TEXT,
      tool_call_id    TEXT,
      seq             INTEGER NOT NULL,
      created_at      INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE INDEX IF NOT EXISTS idx_conv_user_kb
      ON conversations(user_id, kb_id, updated_at DESC);

    CREATE INDEX IF NOT EXISTS idx_msg_conv_seq
      ON messages(conversation_id, seq);

    CREATE TABLE IF NOT EXISTS audit_events (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER,
      username    TEXT,
      action      TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id   INTEGER,
      kb_id       INTEGER,
      detail      TEXT,
      ip          TEXT,
      created_at  INTEGER DEFAULT (strftime('%s','now'))
    );

    CREATE INDEX IF NOT EXISTS idx_audit_created
      ON audit_events(created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_audit_kb
      ON audit_events(kb_id, created_at DESC);
  `)

  // 幂等迁移：添加 is_pinned 列（已存在则忽略）
  try {
    db.exec(`ALTER TABLE conversations ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0`)
  } catch { /* 列已存在 */ }

  // 系统配置表（键值对，用于持久化运行时设置）
  db.exec(`
    CREATE TABLE IF NOT EXISTS system_config (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)

  // FTS5 全文检索索引（幂等）
  try {
    db.exec(`ALTER TABLE documents ADD COLUMN index_version INTEGER NOT NULL DEFAULT 0`)
  } catch { /* 列已存在 */ }
  try {
    db.exec(`ALTER TABLE documents ADD COLUMN index_status TEXT NOT NULL DEFAULT 'ready'`)
  } catch { /* 列已存在 */ }
  try {
    db.exec(`ALTER TABLE documents ADD COLUMN index_error TEXT`)
  } catch { /* 列已存在 */ }
  try {
    db.exec(`ALTER TABLE documents ADD COLUMN indexed_at INTEGER`)
  } catch { /* 列已存在 */ }
  try {
    db.exec(`ALTER TABLE knowledge_bases ADD COLUMN sync_source_path TEXT`)
  } catch { /* 列已存在 */ }
  try {
    db.exec(`ALTER TABLE knowledge_bases ADD COLUMN sync_last_at INTEGER`)
  } catch { /* 列已存在 */ }
  try {
    db.exec(`ALTER TABLE knowledge_bases ADD COLUMN sync_last_result TEXT`)
  } catch { /* 列已存在 */ }
  try {
    db.exec(`ALTER TABLE documents ADD COLUMN source_type TEXT NOT NULL DEFAULT 'upload'`)
  } catch { /* 列已存在 */ }
  try {
    db.exec(`ALTER TABLE documents ADD COLUMN source_path TEXT`)
  } catch { /* 列已存在 */ }
  try {
    db.exec(`ALTER TABLE documents ADD COLUMN source_mtime INTEGER`)
  } catch { /* 列已存在 */ }
  try {
    db.exec(`ALTER TABLE documents ADD COLUMN source_size INTEGER`)
  } catch { /* 列已存在 */ }
  try {
    db.exec(`ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0`)
  } catch { /* 列已存在 */ }
  try {
    db.exec(`ALTER TABLE knowledge_bases ADD COLUMN system_prompt TEXT`)
  } catch { /* 列已存在 */ }
  try {
    db.exec(`ALTER TABLE documents ADD COLUMN summary TEXT`)
  } catch { /* 列已存在 */ }
  try {
    // 通过 OCR 识别出文字的页数（图片记为 1）；NULL 表示没有用到 OCR
    db.exec(`ALTER TABLE documents ADD COLUMN ocr_pages INTEGER`)
  } catch { /* 列已存在 */ }

  // Migration: 文档内容最后修改时间。旧文档取"上传时间"和"最后一次保存历史版本"中较晚的那个
  try {
    db.exec(`ALTER TABLE documents ADD COLUMN content_updated_at INTEGER`)
  } catch { /* 列已存在 */ }

  db.exec(`
    CREATE TABLE IF NOT EXISTS response_feedback (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      user_id     INTEGER NOT NULL,
      rating      INTEGER NOT NULL CHECK(rating IN (1, -1)),
      created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `)
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_feedback_conv_user
    ON response_feedback(conversation_id, user_id)
  `)
  // Migration: 差评原因与当时问答快照
  for (const col of ['reason TEXT', 'comment TEXT', 'question TEXT', 'answer TEXT', 'updated_at INTEGER']) {
    try { db.exec(`ALTER TABLE response_feedback ADD COLUMN ${col}`) } catch { /* 列已存在 */ }
  }

  // 文本文档的历史版本：内容存在数据库里（不放进知识库目录，避免被检索和 AI 工具读到）
  db.exec(`
    CREATE TABLE IF NOT EXISTS doc_versions (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      doc_id     INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      title      TEXT    NOT NULL,
      content    TEXT    NOT NULL,
      size       INTEGER NOT NULL,
      user_id    INTEGER,
      username   TEXT,
      note       TEXT,
      created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );
    CREATE INDEX IF NOT EXISTS idx_doc_versions_doc ON doc_versions(doc_id, id);
  `)

  // 回填文档内容最后修改时间（只处理还没有值的旧文档）：上传时间和最后一次保存历史版本，取较晚的
  db.exec(`
    UPDATE documents
    SET content_updated_at = MAX(
      COALESCE(uploaded_at, 0),
      COALESCE((SELECT MAX(created_at) FROM doc_versions v WHERE v.doc_id = documents.id), 0)
    )
    WHERE content_updated_at IS NULL
  `)

  // 不在对话记录里的"没找到"：MCP 提问和检索、网页跨库提问。kb_id 为空表示跨全部知识库
  db.exec(`
    CREATE TABLE IF NOT EXISTS gap_events (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      kb_id      INTEGER REFERENCES knowledge_bases(id) ON DELETE CASCADE,
      user_id    INTEGER,
      question   TEXT    NOT NULL,
      source     TEXT    NOT NULL,
      channel    TEXT    NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );
    CREATE INDEX IF NOT EXISTS idx_gap_events_time ON gap_events(created_at);
  `)

  // 知识缺口的处理状态。没有记录 = 待处理。kb_id 为 0 表示跨全部知识库的缺口（不能用 NULL：主键里的 NULL 不算重复）。
  // fingerprint 是问题归并用的指纹（见 knowledgeGaps.ts），同一个问题换个标点再问，仍算同一条。
  db.exec(`
    CREATE TABLE IF NOT EXISTS gap_status (
      kb_id       INTEGER NOT NULL,
      fingerprint TEXT    NOT NULL,
      status      TEXT    NOT NULL CHECK(status IN ('resolved', 'dismissed')),
      user_id     INTEGER,
      username    TEXT,
      updated_at  INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      PRIMARY KEY (kb_id, fingerprint)
    )
  `)

  // 已补上的缺口是否显示在聊天页的「最近补充」里（默认显示，所有者可以关掉）
  try { db.exec('ALTER TABLE gap_status ADD COLUMN announce INTEGER NOT NULL DEFAULT 1') } catch { /* 列已存在 */ }

  // 「重新验证」的结果：把缺口的问题重新问一遍，记下现在能不能答上。每个缺口只留最近一次。
  db.exec(`
    CREATE TABLE IF NOT EXISTS gap_checks (
      kb_id       INTEGER NOT NULL,
      fingerprint TEXT    NOT NULL,
      answerable  INTEGER NOT NULL,
      answer      TEXT    NOT NULL,
      user_id     INTEGER,
      username    TEXT,
      checked_at  INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      PRIMARY KEY (kb_id, fingerprint)
    )
  `)

  // 对外接口密钥：只存 SHA-256 哈希，明文只在创建时返回一次
  db.exec(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name         TEXT    NOT NULL,
      prefix       TEXT    NOT NULL,
      key_hash     TEXT    NOT NULL UNIQUE,
      created_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      expires_at   INTEGER,
      last_used_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);
  `)

  // 迁移：分词器从 unicode61 换成 trigram，以支持中日韩文字（trigram 处理 3 字及以上的中文词；
  // 2 字词仍由原有的 LIKE 子串匹配兜底）
  try {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE name='doc_fts'").get() as { sql: string } | undefined
    if (row && !row.sql.includes('trigram')) {
      db.exec('DROP TABLE IF EXISTS doc_fts; DROP TABLE IF EXISTS doc_chunks')
      console.log('[DB] FTS5 tokenizer 已升级为 trigram，后台将重建全文索引')
    }
  } catch { /* 忽略：首次运行时表可能还不存在 */ }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_docs_source
      ON documents(kb_id, source_type, source_path);

    CREATE VIRTUAL TABLE IF NOT EXISTS doc_fts USING fts5(
      content,
      original_name UNINDEXED,
      file_path     UNINDEXED,
      kb_id         UNINDEXED,
      doc_id        UNINDEXED,
      chunk_line    UNINDEXED,
      tokenize      = 'trigram'
    );

    -- doc_fts 的附加列不能建索引；按文档/知识库查找分块走这张表（id 与 doc_fts.rowid 一致）
    CREATE TABLE IF NOT EXISTS doc_chunks (
      id         INTEGER PRIMARY KEY,
      doc_id     INTEGER NOT NULL,
      kb_id      INTEGER NOT NULL,
      chunk_line INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_doc_chunks_doc ON doc_chunks(doc_id);
    CREATE INDEX IF NOT EXISTS idx_doc_chunks_kb  ON doc_chunks(kb_id);

    CREATE TABLE IF NOT EXISTS doc_chunk_vectors (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      doc_id        INTEGER NOT NULL,
      kb_id         INTEGER NOT NULL,
      chunk_line    INTEGER NOT NULL,
      original_name TEXT    NOT NULL,
      file_path     TEXT    NOT NULL,
      embedding     BLOB    NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_chunk_vectors_kb  ON doc_chunk_vectors(kb_id);
    CREATE INDEX IF NOT EXISTS idx_chunk_vectors_doc ON doc_chunk_vectors(doc_id);
  `)

  migrateDocChunks()
}

/** 旧库升级：为已有全文索引补建 doc_chunks，并清理已删除文档（如删除知识库后）遗留的索引 */
function migrateDocChunks(): void {
  const chunks = (db.prepare('SELECT COUNT(*) AS n FROM doc_chunks').get() as { n: number }).n
  const fts = (db.prepare('SELECT COUNT(*) AS n FROM doc_fts').get() as { n: number }).n
  if (chunks === fts) return
  const orphans = db.transaction(() => {
    db.exec('DELETE FROM doc_chunks')
    const removed = db.prepare('DELETE FROM doc_fts WHERE CAST(doc_id AS INTEGER) NOT IN (SELECT id FROM documents)').run().changes
    db.exec(`
      INSERT INTO doc_chunks(id, doc_id, kb_id, chunk_line)
        SELECT rowid, doc_id, kb_id, chunk_line FROM doc_fts;
      DELETE FROM doc_chunk_vectors WHERE doc_id NOT IN (SELECT id FROM documents);
    `)
    return removed
  })()
  console.log(`[DB] 已为 ${fts - orphans} 个全文索引分块建立文档映射${orphans ? `，清理 ${orphans} 个已删除文档的残留分块` : ''}`)
}

/** 确保 admin 账户存在（首次启动时创建） */
export function closeDb(): void {
  db.close()
}

/**
 * 首次启动时创建管理员账号。账号已存在时什么都不做，所以之后修改 ADMIN_PASSWORD
 * 不会改变已有管理员的密码，要在界面里改。
 */
export function ensureAdmin(username: string, password: string): void {
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username)
  if (!exists) {
    const hash = bcrypt.hashSync(password, 10)
    db.prepare(`
      INSERT INTO users (username, password_hash, role)
      VALUES (?, ?, 'admin')
    `).run(username, hash)
    console.log(`[DB] 管理员账户已创建：${username}`)
  }
}

// ── 用户操作 ──────────────────────────────────────────

export function getUserByUsername(username: string): User | undefined {
  return db.prepare('SELECT * FROM users WHERE username = ?').get(username) as User | undefined
}

export function getUserById(id: number): User | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as User | undefined
}

export function listUsers(): Omit<User, 'password_hash' | 'token_version'>[] {
  return db.prepare('SELECT id, username, role, created_at FROM users ORDER BY created_at').all() as Omit<User, 'password_hash' | 'token_version'>[]
}

export function createUser(username: string, password: string, role: 'admin' | 'user' = 'user'): User {
  const hash = bcrypt.hashSync(password, 10)
  const result = db.prepare(`
    INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)
  `).run(username, hash, role)
  return getUserById(result.lastInsertRowid as number)!
}

/**
 * 删除用户。知识库必须有主人（数据库外键），所以先把他名下的知识库转给 transferKbsTo
 * （通常是执行删除的管理员），再删人；新主人原来的成员记录随之去掉。返回转移的知识库数。
 */
export function deleteUser(id: number, transferKbsTo: number): number {
  return db.transaction(() => {
    const kbIds = (db.prepare('SELECT id FROM knowledge_bases WHERE owner_id = ?').all(id) as { id: number }[]).map(r => r.id)
    const removeAccess = db.prepare('DELETE FROM kb_access WHERE kb_id = ? AND user_id = ?')
    for (const kbId of kbIds) removeAccess.run(kbId, transferKbsTo)
    db.prepare('UPDATE knowledge_bases SET owner_id = ? WHERE owner_id = ?').run(transferKbsTo, id)
    db.prepare('DELETE FROM users WHERE id = ?').run(id)
    return kbIds.length
  })()
}

// ── 知识库操作 ────────────────────────────────────────

/** 列出用户可访问的知识库（公开 + 自己创建 + 被授权） */
export function listKbsForUser(userId: number): KnowledgeBase[] {
  return db.prepare(`
    SELECT DISTINCT kb.*
    FROM knowledge_bases kb
    LEFT JOIN kb_access ka ON ka.kb_id = kb.id
    WHERE kb.is_public = 1
       OR kb.owner_id = ?
       OR ka.user_id = ?
    ORDER BY kb.created_at DESC
  `).all(userId, userId) as KnowledgeBase[]
}

export interface KbActivity {
  /** 提问次数（审计日志 qa.ask：网页、接口、MCP 都算） */
  questions: number
  /** 网页问答的最终回答条数（不含中间带工具调用的消息） */
  answers: number
  /** 其中回答"未找到相关内容"的条数 */
  notFound: number
  positive: number
  negative: number
}

/** 一个知识库在 [from, to) 时间段内的问答情况，周报用 */
export function getKbActivity(kbId: number, from: number, to: number): KbActivity {
  const asks = db.prepare(`
    SELECT COUNT(*) AS n FROM audit_events
    WHERE action = 'qa.ask' AND kb_id = ? AND created_at >= ? AND created_at < ?
  `).get(kbId, from, to) as { n: number }
  const answers = db.prepare(`
    SELECT COUNT(*) AS total, SUM(CASE WHEN m.content LIKE ? THEN 1 ELSE 0 END) AS not_found
    FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE c.kb_id = ? AND m.role = 'assistant' AND m.tool_calls IS NULL
      AND m.content IS NOT NULL AND m.content != '' AND m.created_at >= ? AND m.created_at < ?
  `).get(`%${NOT_FOUND_MARKER}%`, kbId, from, to) as { total: number; not_found: number | null }
  const feedback = db.prepare(`
    SELECT
      SUM(CASE WHEN f.rating =  1 THEN 1 ELSE 0 END) AS positive,
      SUM(CASE WHEN f.rating = -1 THEN 1 ELSE 0 END) AS negative
    FROM response_feedback f JOIN conversations c ON c.id = f.conversation_id
    WHERE c.kb_id = ? AND COALESCE(f.updated_at, f.created_at) >= ? AND COALESCE(f.updated_at, f.created_at) < ?
  `).get(kbId, from, to) as { positive: number | null; negative: number | null }
  return {
    questions: asks.n,
    answers: answers.total,
    notFound: answers.not_found ?? 0,
    positive: feedback.positive ?? 0,
    negative: feedback.negative ?? 0,
  }
}

/** 一个知识库 since 之后的网页问答最终回答原文，用来统计哪些文档被引用过 */
export function listAnswerContents(kbId: number, since: number): string[] {
  return (db.prepare(`
    SELECT m.content FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE c.kb_id = ? AND m.role = 'assistant' AND m.content IS NOT NULL AND m.created_at >= ?
  `).all(kbId, since) as Array<{ content: string }>).map(r => r.content)
}

export function getAllKbs(): KnowledgeBase[] {
  return db.prepare('SELECT * FROM knowledge_bases ORDER BY created_at DESC').all() as KnowledgeBase[]
}

export function getKbById(id: number): KnowledgeBase | undefined {
  return db.prepare('SELECT * FROM knowledge_bases WHERE id = ?').get(id) as KnowledgeBase | undefined
}

export function createKb(data: {
  name: string
  description?: string
  storagePath: string
  ownerId: number
}): KnowledgeBase {
  const result = db.prepare(`
    INSERT INTO knowledge_bases (name, description, storage_path, owner_id)
    VALUES (?, ?, ?, ?)
  `).run(data.name, data.description ?? null, data.storagePath, data.ownerId)
  return getKbById(result.lastInsertRowid as number)!
}

export function updateKbStoragePath(id: number, storagePath: string): void {
  db.prepare('UPDATE knowledge_bases SET storage_path = ? WHERE id = ?').run(storagePath, id)
}

export function updateKbMeta(id: number, name: string, description: string | null): void {
  db.prepare('UPDATE knowledge_bases SET name = ?, description = ? WHERE id = ?').run(name, description, id)
}

export function updateKbPublic(id: number, isPublic: boolean): void {
  db.prepare('UPDATE knowledge_bases SET is_public = ? WHERE id = ?').run(isPublic ? 1 : 0, id)
}

export function updateKbSyncSource(id: number, syncSourcePath: string | null): void {
  db.prepare('UPDATE knowledge_bases SET sync_source_path = ? WHERE id = ?').run(syncSourcePath, id)
}

export function updateKbSyncResult(id: number, result: string): void {
  db.prepare(`
    UPDATE knowledge_bases
    SET sync_last_at = strftime('%s','now'),
        sync_last_result = ?
    WHERE id = ?
  `).run(result.slice(0, 1000), id)
}

export function updateKbSystemPrompt(id: number, systemPrompt: string | null): void {
  db.prepare('UPDATE knowledge_bases SET system_prompt = ? WHERE id = ?').run(systemPrompt ?? null, id)
}

export function deleteKb(id: number): void {
  db.transaction(() => {
    // 全文索引与向量不受外键级联约束，需手动清理
    db.prepare('DELETE FROM doc_fts WHERE rowid IN (SELECT id FROM doc_chunks WHERE kb_id = ?)').run(id)
    db.prepare('DELETE FROM doc_chunks WHERE kb_id = ?').run(id)
    db.prepare('DELETE FROM doc_chunk_vectors WHERE kb_id = ?').run(id)
    db.prepare('DELETE FROM gap_status WHERE kb_id = ?').run(id)
    db.prepare('DELETE FROM gap_checks WHERE kb_id = ?').run(id)
    db.prepare('DELETE FROM knowledge_bases WHERE id = ?').run(id)
  })()
}

/**
 * 能否读取知识库（查看、检索、问答）：公开的、自己创建的、或者被加为成员的。
 * 管理员不在这里判断，由路由另外放行，所以调用处常见 `canUserAccessKb(...) || role === 'admin'`。
 */
export function canUserAccessKb(userId: number, kbId: number): boolean {
  const kb = getKbById(kbId)
  if (!kb) return false
  if (kb.is_public === 1 || kb.owner_id === userId) return true
  const access = db.prepare('SELECT 1 FROM kb_access WHERE kb_id = ? AND user_id = ?').get(kbId, userId)
  return !!access
}

/** 能否向知识库写入文档：所有者或成员（公开只代表可读，不代表可写；管理员在路由层放行） */
export function canUserWriteKb(userId: number, kbId: number): boolean {
  const kb = getKbById(kbId)
  if (!kb) return false
  if (kb.owner_id === userId) return true
  return !!db.prepare('SELECT 1 FROM kb_access WHERE kb_id = ? AND user_id = ?').get(kbId, userId)
}

export function grantKbAccess(kbId: number, userId: number): void {
  db.prepare('INSERT OR IGNORE INTO kb_access (kb_id, user_id) VALUES (?, ?)').run(kbId, userId)
}

export function revokeKbAccess(kbId: number, userId: number): void {
  db.prepare('DELETE FROM kb_access WHERE kb_id = ? AND user_id = ?').run(kbId, userId)
}

export function listKbMembers(kbId: number): Omit<User, 'password_hash'>[] {
  return db.prepare(`
    SELECT u.id, u.username, u.role, u.created_at
    FROM users u
    INNER JOIN kb_access ka ON ka.user_id = u.id
    WHERE ka.kb_id = ?
    ORDER BY u.username
  `).all(kbId) as Omit<User, 'password_hash'>[]
}

/** 改密后旧 Token 全部失效 */
export function updateUserPassword(id: number, newHash: string): void {
  db.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(newHash, id)
}

// ── 审计日志 ──────────────────────────────────────────

export function createAuditEvent(data: {
  userId?: number | null
  username?: string | null
  action: string
  entityType: string
  entityId?: number | null
  kbId?: number | null
  detail?: unknown
  ip?: string | null
}): void {
  const detail = data.detail === undefined
    ? null
    : typeof data.detail === 'string'
      ? data.detail
      : JSON.stringify(data.detail)
  db.prepare(`
    INSERT INTO audit_events (
      user_id, username, action, entity_type, entity_id, kb_id, detail, ip
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.userId ?? null,
    data.username ?? null,
    data.action,
    data.entityType,
    data.entityId ?? null,
    data.kbId ?? null,
    detail ? detail.slice(0, 4000) : null,
    data.ip ?? null,
  )
}

export function listAuditEvents(data: {
  limit?: number
  offset?: number
  action?: string
  username?: string
  kbId?: number
} = {}): { items: AuditEvent[]; total: number } {
  const where: string[] = []
  const params: Array<string | number> = []
  if (data.action) {
    // 完整的操作代码（如 qa.ask）精确匹配，避免把 qa.ask_global 也查出来；其余按关键字模糊匹配
    if (/^[a-z_]+\.[a-z_]+$/.test(data.action)) {
      where.push('e.action = ?')
      params.push(data.action)
    } else {
      where.push('e.action LIKE ?')
      params.push(`%${data.action}%`)
    }
  }
  if (data.username) {
    where.push('e.username LIKE ?')
    params.push(`%${data.username}%`)
  }
  if (data.kbId != null) {
    where.push('e.kb_id = ?')
    params.push(data.kbId)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const limit = data.limit ?? 50
  const offset = data.offset ?? 0
  const items = db.prepare(`
    SELECT e.*, kb.name AS kb_name FROM audit_events e
    LEFT JOIN knowledge_bases kb ON kb.id = e.kb_id
    ${whereSql}
    ORDER BY e.created_at DESC, e.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset) as AuditEvent[]
  const totalRow = db.prepare(`
    SELECT COUNT(*) AS cnt FROM audit_events e
    ${whereSql}
  `).get(...params) as { cnt: number }
  return { items, total: totalRow.cnt }
}

// ── 文档操作 ──────────────────────────────────────────

export function listDocs(kbId: number, limit?: number, offset?: number): Document[] {
  if (limit != null) {
    return db.prepare('SELECT * FROM documents WHERE kb_id = ? ORDER BY uploaded_at DESC LIMIT ? OFFSET ?')
      .all(kbId, limit, offset ?? 0) as Document[]
  }
  return db.prepare('SELECT * FROM documents WHERE kb_id = ? ORDER BY uploaded_at DESC').all(kbId) as Document[]
}

export function listDocsWithCounts(kbId: number, limit: number, offset: number): Document[] {
  const docs = db.prepare(
    'SELECT * FROM documents WHERE kb_id = ? ORDER BY uploaded_at DESC LIMIT ? OFFSET ?',
  ).all(kbId, limit, offset) as Document[]
  const ftsCount = db.prepare('SELECT COUNT(*) as n FROM doc_chunks WHERE doc_id = ?')
  const vecCount = db.prepare('SELECT COUNT(*) as n FROM doc_chunk_vectors WHERE doc_id = ?')
  for (const doc of docs) {
    doc.chunk_count = (ftsCount.get(doc.id) as { n: number }).n
    doc.vec_count   = (vecCount.get(doc.id) as { n: number }).n
  }
  return docs
}

export function countDocs(kbId: number): number {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM documents WHERE kb_id = ?').get(kbId) as { cnt: number }
  return row.cnt
}

export function getDocById(id: number): Document | undefined {
  return db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as Document | undefined
}

export function listDocsBySourceType(kbId: number, sourceType: DocumentSourceType): Document[] {
  return db.prepare(`
    SELECT * FROM documents
    WHERE kb_id = ? AND source_type = ?
    ORDER BY uploaded_at DESC
  `).all(kbId, sourceType) as Document[]
}

export function createDoc(data: {
  kbId: number
  filename: string
  originalName: string
  size: number
  indexStatus?: Document['index_status']
  sourceType?: DocumentSourceType
  sourcePath?: string | null
  sourceMtime?: number | null
  sourceSize?: number | null
}): Document {
  const result = db.prepare(`
    INSERT INTO documents (
      kb_id, filename, original_name, size, index_status,
      source_type, source_path, source_mtime, source_size, content_updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%s','now'))
  `).run(
    data.kbId,
    data.filename,
    data.originalName,
    data.size,
    data.indexStatus ?? 'pending',
    data.sourceType ?? 'upload',
    data.sourcePath ?? null,
    data.sourceMtime ?? null,
    data.sourceSize ?? null,
  )
  return getDocById(result.lastInsertRowid as number)!
}

export function updateDocFromSync(data: {
  id: number
  filename: string
  originalName: string
  size: number
  sourcePath: string
  sourceMtime: number
  sourceSize: number
}): void {
  db.prepare(`
    UPDATE documents
    SET filename = ?,
        original_name = ?,
        size = ?,
        uploaded_at = strftime('%s','now'),
        content_updated_at = strftime('%s','now'),
        source_type = 'sync',
        source_path = ?,
        source_mtime = ?,
        source_size = ?,
        index_version = 0,
        index_status = 'pending',
        index_error = NULL,
        indexed_at = NULL
    WHERE id = ?
  `).run(
    data.filename,
    data.originalName,
    data.size,
    data.sourcePath,
    data.sourceMtime,
    data.sourceSize,
    data.id,
  )
}

export function updateDocMeta(id: number, originalName: string, size: number): void {
  db.prepare('UPDATE documents SET original_name = ?, size = ? WHERE id = ?').run(originalName, size, id)
}

/** 文档内容变了（编辑文本、恢复历史版本）：记下时间，历史回答据此判断依据是否已更新 */
export function touchDocContent(id: number): void {
  db.prepare(`UPDATE documents SET content_updated_at = strftime('%s','now') WHERE id = ?`).run(id)
}

export function updateDocSummary(id: number, summary: string): void {
  db.prepare('UPDATE documents SET summary = ? WHERE id = ?').run(summary.slice(0, 300), id)
}

export const FEEDBACK_REASONS = ['incorrect', 'incomplete', 'not_found', 'off_topic', 'outdated', 'other'] as const
export type FeedbackReason = typeof FEEDBACK_REASONS[number]

export interface FeedbackDetail {
  reason?: FeedbackReason | null
  comment?: string | null
}

/** 取对话中最后一轮用户提问与助手回答（用于差评快照） */
function getLastExchange(conversationId: number): { question: string | null; answer: string | null } {
  const q = db.prepare(`
    SELECT content FROM messages
    WHERE conversation_id = ? AND role = 'user' AND content IS NOT NULL
    ORDER BY seq DESC LIMIT 1
  `).get(conversationId) as { content: string } | undefined
  const a = db.prepare(`
    SELECT content FROM messages
    WHERE conversation_id = ? AND role = 'assistant' AND content IS NOT NULL AND content != ''
    ORDER BY seq DESC LIMIT 1
  `).get(conversationId) as { content: string } | undefined
  return { question: q?.content.slice(0, 500) ?? null, answer: a?.content.slice(0, 1000) ?? null }
}

export function upsertFeedback(conversationId: number, userId: number, rating: 1 | -1, detail: FeedbackDetail = {}): void {
  // 好评清空差评原因；差评保存原因、补充说明与当时的问答快照
  const reason  = rating === -1 ? detail.reason ?? null : null
  const comment = rating === -1 ? detail.comment?.trim().slice(0, 500) || null : null
  const { question, answer } = rating === -1 ? getLastExchange(conversationId) : { question: null, answer: null }
  db.prepare(`
    INSERT INTO response_feedback(conversation_id, user_id, rating, reason, comment, question, answer, updated_at)
    VALUES(?,?,?,?,?,?,?, strftime('%s','now'))
    ON CONFLICT(conversation_id, user_id) DO UPDATE SET
      rating = excluded.rating, reason = excluded.reason, comment = excluded.comment,
      question = excluded.question, answer = excluded.answer, updated_at = excluded.updated_at
  `).run(conversationId, userId, rating, reason, comment, question, answer)
}

export function getFeedbackStats(kbId: number): { positive: number; negative: number } {
  const row = db.prepare(`
    SELECT
      SUM(CASE WHEN f.rating = 1 THEN 1 ELSE 0 END) as positive,
      SUM(CASE WHEN f.rating = -1 THEN 1 ELSE 0 END) as negative
    FROM response_feedback f
    JOIN conversations c ON c.id = f.conversation_id
    WHERE c.kb_id = ?
  `).get(kbId) as { positive: number | null; negative: number | null }
  return { positive: row.positive ?? 0, negative: row.negative ?? 0 }
}

export interface KbHealth {
  docs: {
    total: number
    ready: number
    /** 待解析 + 解析中 */
    processing: number
    error: number
    ocr: number
    totalBytes: number
    lastUploadedAt: number | null
    byType: Array<{ ext: string; count: number; bytes: number }>
  }
  qa: {
    /** since 之后的提问次数（网页、接口、MCP） */
    questions: number
    activeUsers: number
    positive: number
    negative: number
  }
}

/** 知识库概况：文档状态与类型分布，以及 since 之后的问答情况 */
export function getKbHealth(kbId: number, since: number): KbHealth {
  const docRows = db.prepare(`
    SELECT original_name, size, index_status, ocr_pages, uploaded_at FROM documents WHERE kb_id = ?
  `).all(kbId) as Array<{ original_name: string; size: number; index_status: Document['index_status']; ocr_pages: number | null; uploaded_at: number }>

  const types = new Map<string, { ext: string; count: number; bytes: number }>()
  const docs: KbHealth['docs'] = {
    total: docRows.length, ready: 0, processing: 0, error: 0, ocr: 0, totalBytes: 0, lastUploadedAt: null, byType: [],
  }
  for (const d of docRows) {
    if (d.index_status === 'ready') docs.ready++
    else if (d.index_status === 'error') docs.error++
    else docs.processing++
    if (d.ocr_pages) docs.ocr++
    docs.totalBytes += d.size
    if (docs.lastUploadedAt == null || d.uploaded_at > docs.lastUploadedAt) docs.lastUploadedAt = d.uploaded_at
    const ext = path.extname(d.original_name).toLowerCase() || '（无扩展名）'
    const t = types.get(ext) ?? { ext, count: 0, bytes: 0 }
    t.count++
    t.bytes += d.size
    types.set(ext, t)
  }
  docs.byType = [...types.values()].sort((a, b) => b.count - a.count || b.bytes - a.bytes)

  // 提问次数以审计日志为准：网页、接口、MCP 的提问都会记一笔
  const asks = db.prepare(`
    SELECT COUNT(*) AS questions, COUNT(DISTINCT user_id) AS active_users
    FROM audit_events WHERE action = 'qa.ask' AND kb_id = ? AND created_at >= ?
  `).get(kbId, since) as { questions: number; active_users: number }
  const feedback = db.prepare(`
    SELECT
      SUM(CASE WHEN f.rating =  1 THEN 1 ELSE 0 END) AS positive,
      SUM(CASE WHEN f.rating = -1 THEN 1 ELSE 0 END) AS negative
    FROM response_feedback f
    JOIN conversations c ON c.id = f.conversation_id
    WHERE c.kb_id = ? AND COALESCE(f.updated_at, f.created_at) >= ?
  `).get(kbId, since) as { positive: number | null; negative: number | null }

  return {
    docs,
    qa: { questions: asks.questions, activeUsers: asks.active_users, positive: feedback.positive ?? 0, negative: feedback.negative ?? 0 },
  }
}

export interface UserActivity {
  /** 最近一次有记录的操作（登录、提问、上传等，含 API 密钥） */
  last_active_at: number | null
  /** since 之后的提问次数 */
  questions: number
}

/** 每个用户的活跃情况，按审计日志统计 */
export function listUserActivity(since: number): Map<number, UserActivity> {
  const rows = db.prepare(`
    SELECT user_id,
      MAX(created_at) AS last_active_at,
      SUM(CASE WHEN action IN ('qa.ask', 'qa.ask_global') AND created_at >= ? THEN 1 ELSE 0 END) AS questions
    FROM audit_events
    WHERE user_id IS NOT NULL AND action != 'auth.login_failed'
    GROUP BY user_id
  `).all(since) as Array<{ user_id: number } & UserActivity>
  return new Map(rows.map(r => [r.user_id, { last_active_at: r.last_active_at, questions: r.questions ?? 0 }]))
}

export function updateDocIndexStatus(
  id: number,
  status: Document['index_status'],
  error: string | null = null,
): void {
  db.prepare(`
    UPDATE documents
    SET index_status = ?,
        index_error = ?,
        indexed_at = CASE WHEN ? = 'ready' THEN strftime('%s','now') ELSE indexed_at END
    WHERE id = ?
  `).run(status, error, status, id)
}

export function updateDocOcrPages(id: number, ocrPages: number | null): void {
  db.prepare('UPDATE documents SET ocr_pages = ? WHERE id = ?').run(ocrPages, id)
}

export function deleteDoc(id: number): void {
  db.prepare('DELETE FROM documents WHERE id = ?').run(id)
}

// ── 文本文档历史版本 ─────────────────────────────────

/** 每篇文档最多保留的历史版本数，超出时删除最旧的 */
export const MAX_DOC_VERSIONS = 50

export interface DocVersion {
  id: number
  doc_id: number
  title: string
  size: number
  username: string | null
  /** 'restore:<版本号>' 表示由旧版本恢复而来；'baseline' 表示启用版本记录前的原始内容 */
  note: string | null
  created_at: number
}

export interface DocVersionWithContent extends DocVersion {
  content: string
}

export function addDocVersion(data: {
  docId: number
  title: string
  content: string
  userId?: number | null
  username?: string | null
  note?: string | null
  createdAt?: number
}): DocVersion {
  const id = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO doc_versions (doc_id, title, content, size, user_id, username, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, strftime('%s','now')))
    `).run(
      data.docId, data.title, data.content, Buffer.byteLength(data.content, 'utf-8'),
      data.userId ?? null, data.username ?? null, data.note ?? null, data.createdAt ?? null,
    )
    db.prepare(`
      DELETE FROM doc_versions WHERE doc_id = ? AND id NOT IN (
        SELECT id FROM doc_versions WHERE doc_id = ? ORDER BY id DESC LIMIT ?
      )
    `).run(data.docId, data.docId, MAX_DOC_VERSIONS)
    return result.lastInsertRowid as number
  })()
  return getDocVersion(data.docId, id)!
}

/** 版本列表（新的在前，不含正文） */
export function listDocVersions(docId: number): DocVersion[] {
  return db.prepare(`
    SELECT id, doc_id, title, size, username, note, created_at
    FROM doc_versions WHERE doc_id = ? ORDER BY id DESC
  `).all(docId) as DocVersion[]
}

export function getDocVersion(docId: number, versionId: number): DocVersionWithContent | undefined {
  return db.prepare(`
    SELECT id, doc_id, title, content, size, username, note, created_at
    FROM doc_versions WHERE doc_id = ? AND id = ?
  `).get(docId, versionId) as DocVersionWithContent | undefined
}

export function countDocVersions(docId: number): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM doc_versions WHERE doc_id = ?').get(docId) as { n: number }).n
}

// ── 接口密钥 ──────────────────────────────────────────

/** 每个用户最多保留的接口密钥数 */
export const MAX_API_KEYS_PER_USER = 20

export interface ApiKey {
  id: number
  user_id: number
  username: string
  name: string
  /** 密钥开头几位，用于在列表里辨认，不能用来登录 */
  prefix: string
  created_at: number
  expires_at: number | null
  last_used_at: number | null
}

const API_KEY_COLUMNS = `
  k.id, k.user_id, u.username, k.name, k.prefix, k.created_at, k.expires_at, k.last_used_at
`

export function createApiKey(data: {
  userId: number
  name: string
  prefix: string
  keyHash: string
  expiresAt?: number | null
}): ApiKey {
  const result = db.prepare(`
    INSERT INTO api_keys (user_id, name, prefix, key_hash, expires_at) VALUES (?, ?, ?, ?, ?)
  `).run(data.userId, data.name, data.prefix, data.keyHash, data.expiresAt ?? null)
  return getApiKeyById(result.lastInsertRowid as number)!
}

export function getApiKeyById(id: number): ApiKey | undefined {
  return db.prepare(`
    SELECT ${API_KEY_COLUMNS} FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.id = ?
  `).get(id) as ApiKey | undefined
}

export function getApiKeyByHash(keyHash: string): ApiKey | undefined {
  return db.prepare(`
    SELECT ${API_KEY_COLUMNS} FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.key_hash = ?
  `).get(keyHash) as ApiKey | undefined
}

/** 不传 userId 时列出全部用户的密钥（管理员视图） */
export function listApiKeys(userId?: number): ApiKey[] {
  return db.prepare(`
    SELECT ${API_KEY_COLUMNS} FROM api_keys k JOIN users u ON u.id = k.user_id
    WHERE ? IS NULL OR k.user_id = ?
    ORDER BY k.id DESC
  `).all(userId ?? null, userId ?? null) as ApiKey[]
}

export function countApiKeys(userId: number): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ?').get(userId) as { n: number }).n
}

export function deleteApiKey(id: number): void {
  db.prepare('DELETE FROM api_keys WHERE id = ?').run(id)
}

/** 记录最近使用时间；一分钟内重复调用不再写库 */
export function touchApiKey(id: number): void {
  db.prepare(`
    UPDATE api_keys SET last_used_at = strftime('%s','now')
    WHERE id = ? AND (last_used_at IS NULL OR last_used_at < strftime('%s','now') - 60)
  `).run(id)
}

// ── 对话操作 ──────────────────────────────────────────

export function listConversations(
  userId: number, kbId: number, limit = 9999, offset = 0
): Conversation[] {
  return db.prepare(`
    SELECT * FROM conversations
    WHERE user_id = ? AND kb_id = ?
    ORDER BY is_pinned DESC, updated_at DESC
    LIMIT ? OFFSET ?
  `).all(userId, kbId, limit, offset) as Conversation[]
}

export function countConversations(userId: number, kbId: number): number {
  const row = db.prepare(`
    SELECT COUNT(*) as cnt FROM conversations WHERE user_id = ? AND kb_id = ?
  `).get(userId, kbId) as { cnt: number }
  return row.cnt
}

export function createConversation(userId: number, kbId: number, title = '新对话'): Conversation {
  const result = db.prepare(`
    INSERT INTO conversations (user_id, kb_id, title) VALUES (?, ?, ?)
  `).run(userId, kbId, title)
  return db.prepare('SELECT * FROM conversations WHERE id = ?').get(result.lastInsertRowid as number) as Conversation
}

export function updateConversationTitle(id: number, title: string): void {
  db.prepare('UPDATE conversations SET title = ? WHERE id = ?').run(title, id)
}

export function touchConversation(id: number): void {
  db.prepare(`UPDATE conversations SET updated_at = strftime('%s','now') WHERE id = ?`).run(id)
}

export function deleteConversation(id: number): void {
  db.prepare('DELETE FROM conversations WHERE id = ?').run(id)
}

export function getConversationById(id: number): Conversation | undefined {
  return db.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as Conversation | undefined
}

export function listMessages(conversationId: number): MessageRow[] {
  return db.prepare(`
    SELECT * FROM messages WHERE conversation_id = ? ORDER BY seq
  `).all(conversationId) as MessageRow[]
}

export function insertMessages(
  conversationId: number,
  msgs: Array<{ role: string; content: string | null; tool_calls: string | null; tool_call_id: string | null; seq: number }>
): void {
  const stmt = db.prepare(`
    INSERT INTO messages (conversation_id, role, content, tool_calls, tool_call_id, seq)
    VALUES (?, ?, ?, ?, ?, ?)
  `)
  const insertAll = db.transaction(() => {
    for (const m of msgs) {
      stmt.run(conversationId, m.role, m.content, m.tool_calls, m.tool_call_id, m.seq)
    }
  })
  insertAll()
}

export function countMessages(conversationId: number): number {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM messages WHERE conversation_id = ?').get(conversationId) as { cnt: number }
  return row.cnt
}

/** 角色变更后旧 Token 全部失效 */
export function updateUserRole(id: number, role: 'admin' | 'user'): void {
  db.prepare('UPDATE users SET role = ?, token_version = token_version + 1 WHERE id = ?').run(role, id)
}

export function pinConversation(id: number, pinned: boolean): void {
  db.prepare('UPDATE conversations SET is_pinned = ? WHERE id = ?').run(pinned ? 1 : 0, id)
}

export interface KbStats {
  doc_count: number
  conv_count: number
  last_active: number | null
}

export function getKbStats(kbId: number): KbStats {
  return db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM documents     WHERE kb_id = ?) AS doc_count,
      (SELECT COUNT(*) FROM conversations WHERE kb_id = ?) AS conv_count,
      (SELECT MAX(updated_at) FROM conversations WHERE kb_id = ?) AS last_active
  `).get(kbId, kbId, kbId) as KbStats
}

// ── FTS5 文档全文检索 ──────────────────────────────────

export const DOC_INDEX_VERSION = 4

/** 按 rowid 删除文档的全文索引分块（doc_fts 的 doc_id 列无索引，直接按列删除需全表扫描） */
function deleteDocChunks(docId: number): void {
  db.prepare('DELETE FROM doc_fts WHERE rowid IN (SELECT id FROM doc_chunks WHERE doc_id = ?)').run(docId)
  db.prepare('DELETE FROM doc_chunks WHERE doc_id = ?').run(docId)
}

/**
 * 写入分块：doc_chunks 和 doc_fts 共用同一个 rowid。doc_fts 是 FTS5 虚拟表，按 doc_id 列删除要全表扫描；
 * 有了 doc_chunks 这张普通表，删除或重建某份文档的索引时可以按文档快速找到它的所有 rowid。
 */
function insertDocChunks(
  docId: number,
  kbId: number,
  originalName: string,
  filePath: string,
  chunks: DocumentChunk[],
): void {
  const insChunk = db.prepare('INSERT INTO doc_chunks(doc_id, kb_id, chunk_line) VALUES (?,?,?)')
  const insFts = db.prepare(
    'INSERT INTO doc_fts(rowid, content, original_name, file_path, kb_id, doc_id, chunk_line) VALUES (?,?,?,?,?,?,?)',
  )
  for (const chunk of chunks) {
    const { lastInsertRowid } = insChunk.run(docId, kbId, chunk.startLine)
    insFts.run(lastInsertRowid, chunk.content, originalName, filePath, kbId, docId, chunk.startLine)
  }
}

function markDocIndexed(docId: number): void {
  db.prepare(`
    UPDATE documents
    SET index_version = ?,
        index_status = 'ready',
        index_error = NULL,
        indexed_at = strftime('%s','now')
    WHERE id = ?
  `).run(DOC_INDEX_VERSION, docId)
}

/** 一次性事务写入全部分块（适合手动编辑等较小的文本） */
export function indexDocContent(
  docId: number,
  kbId: number,
  originalName: string,
  filePath: string,
  text: string,
): void {
  const chunks = chunkDocument(text)
  db.transaction(() => {
    deleteDocChunks(docId)
    insertDocChunks(docId, kbId, originalName, filePath, chunks)
    markDocIndexed(docId)
  })()
}

/**
 * 分批写入分块，批次之间让出事件循环，避免大文件（几十 MB）索引时整个服务卡住数秒。
 * 写入过程中文档处于 processing 状态，已写入的分块可能先被检索到。
 */
export async function indexDocContentInBatches(
  docId: number,
  kbId: number,
  originalName: string,
  filePath: string,
  text: string,
  batchSize = 500,
): Promise<void> {
  const chunks = chunkDocument(text)
  if (chunks.length <= batchSize) {
    indexDocContent(docId, kbId, originalName, filePath, text)
    return
  }
  db.transaction(() => {
    deleteDocChunks(docId)
    db.prepare("UPDATE documents SET index_status = 'processing' WHERE id = ?").run(docId)
  })()
  const statusOf = db.prepare('SELECT index_status FROM documents WHERE id = ?')
  for (let i = 0; i < chunks.length; i += batchSize) {
    await new Promise(resolve => setImmediate(resolve))
    // 等待期间文档可能被删除（清理已写入的分块），或被手动编辑重新索引（以编辑结果为准）
    const stillIndexing = db.transaction(() => {
      const row = statusOf.get(docId) as { index_status: string } | undefined
      if (!row) { deleteDocChunks(docId); return false }
      if (row.index_status !== 'processing') return false
      insertDocChunks(docId, kbId, originalName, filePath, chunks.slice(i, i + batchSize))
      return true
    })()
    if (!stillIndexing) return
  }
  markDocIndexed(docId)
}

export interface DocSearchResult {
  doc_id:        number
  original_name: string
  file_path:     string
  snippet:       string
  /** 分块在原文里的起始行号，从 1 开始，可以直接显示或写进出处 */
  chunk_line:    number
}

interface SearchCandidate {
  doc_id: number
  original_name: string
  file_path: string
  content: string
  chunk_line: number
  fts_rank?: number
  sources: Set<'strict' | 'relaxed' | 'substring'>
}

// 检索分两步：先从几个来源收集候选分块（严格 AND、宽松 OR、子串匹配、可选的向量），
// 再用 scoreCandidate 统一打分排序。详细说明见 TECHNICAL.md 的"混合检索算法"。

/** 把查询拆成词：去掉 FTS5 语法里有特殊含义的字符，避免用户输入被当成查询语法 */
function queryTerms(query: string): string[] {
  return query
    .replace(/["\*\^\(\)\\<>]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

/** 生成 FTS5 MATCH 表达式：每个词加双引号当作短语，词之间用 AND 或 OR 连接 */
function ftsQuery(terms: string[], operator: 'AND' | 'OR'): string {
  return terms.map(term => `"${term.replace(/"/g, '""')}"`).join(` ${operator} `)
}

/** 截取命中位置附近的片段（前 120 字、后 240 字），命中的词用 >>>…<<< 标出 */
function makeSnippet(content: string, query: string, terms: string[]): string {
  const normalized = content.toLocaleLowerCase()
  const match = [query, ...terms]
    .map(value => value.toLocaleLowerCase())
    .filter(Boolean)
    .map(value => ({ value, index: normalized.indexOf(value) }))
    .filter(item => item.index >= 0)
    .sort((a, b) => a.index - b.index || b.value.length - a.value.length)[0]

  if (!match) return content.slice(0, 360)
  const start = Math.max(0, match.index - 120)
  const end = Math.min(content.length, match.index + match.value.length + 240)
  return `${start > 0 ? '…' : ''}${content.slice(start, match.index)}>>>${content.slice(match.index, match.index + match.value.length)}<<<${content.slice(match.index + match.value.length, end)}${end < content.length ? '…' : ''}`
}

/**
 * 给候选分块打分。权重是经验值：文件名命中比正文命中重要得多（找"请假制度"时，
 * 文件名就叫这个的文档最可能是答案）；整句命中比单个词命中重要；BM25 排名只做小幅加成。
 */
function scoreCandidate(candidate: SearchCandidate, query: string, terms: string[]): number {
  const name = candidate.original_name.toLocaleLowerCase()
  const content = candidate.content.toLocaleLowerCase()
  const phrase = query.toLocaleLowerCase()
  let score = 0

  if (candidate.sources.has('strict')) score += 80
  if (candidate.sources.has('relaxed')) score += 35
  if (candidate.sources.has('substring')) score += 20
  if (name === phrase) score += 240
  else if (name.includes(phrase)) score += 160
  if (content.includes(phrase)) score += 120

  for (const term of terms.map(value => value.toLocaleLowerCase())) {
    if (name.includes(term)) score += 45
    if (content.includes(term)) score += 12
  }

  if (candidate.fts_rank != null) score += Math.max(0, 15 - Math.abs(candidate.fts_rank))
  return score
}

/**
 * 在一个知识库里检索，返回最相关的 limit 个分块。SearchDocs 工具、网页搜索、MCP 检索都调用它。
 * 先多取一些候选（limit × 6，至少 30），合并去重后再统一打分，保证排序不受某一个来源的偏好左右。
 */
export function searchDocContent(
  kbId: number,
  query: string,
  limit = 8,
  queryEmbedding?: Float32Array,
): DocSearchResult[] {
  const terms = queryTerms(query)
  if (!terms.length) return []

  const candidateLimit = Math.max(limit * 6, 30)
  const candidates = new Map<string, SearchCandidate>()
  const addRows = (
    rows: Array<Omit<SearchCandidate, 'sources'>>,
    source: 'strict' | 'relaxed' | 'substring',
  ) => {
    for (const row of rows) {
      const key = `${row.doc_id}:${row.chunk_line}`
      const existing = candidates.get(key)
      if (existing) {
        existing.sources.add(source)
        if (row.fts_rank != null) existing.fts_rank = Math.min(existing.fts_rank ?? row.fts_rank, row.fts_rank)
      } else {
        candidates.set(key, { ...row, sources: new Set([source]) })
      }
    }
  }

  const runFts = (expression: string, source: 'strict' | 'relaxed') => {
    try {
      const rows = db.prepare(`
        SELECT doc_id, original_name, file_path, content, chunk_line, bm25(doc_fts) AS fts_rank
        FROM doc_fts
        WHERE kb_id = ? AND doc_fts MATCH ?
        ORDER BY bm25(doc_fts)
        LIMIT ?
      `).all(kbId, expression, candidateLimit) as Array<Omit<SearchCandidate, 'sources'>>
      addRows(rows, source)
    } catch { /* 改用子串匹配的候选结果 */ }
  }

  runFts(ftsQuery(terms, 'AND'), 'strict')
  if (terms.length > 1) runFts(ftsQuery(terms, 'OR'), 'relaxed')

  const conditions = terms.map(() => '(content LIKE ? OR original_name LIKE ?)').join(' OR ')
  // 3 字及以上的词可走 trigram 索引；含 2 字词时 LIKE 只能逐行扫描，先按知识库缩小范围
  const kbFilter = terms.some(term => [...term].length < 3)
    ? 'rowid IN (SELECT id FROM doc_chunks WHERE kb_id = ?)'
    : 'kb_id = ?'
  const substringRows = db.prepare(`
    SELECT doc_id, original_name, file_path, content, chunk_line
    FROM doc_fts
    WHERE ${kbFilter} AND (${conditions})
    LIMIT ?
  `).all(
    kbId,
    ...terms.flatMap(term => [`%${term}%`, `%${term}%`]),
    candidateLimit,
  ) as Array<Omit<SearchCandidate, 'sources'>>
  addRows(substringRows, 'substring')

  // 构建向量相似度查找表（如果提供了 queryEmbedding）
  const vectorScoreMap = new Map<string, number>()
  if (queryEmbedding) {
    const vectorResults = searchByVector(kbId, queryEmbedding, candidateLimit)
    for (const vr of vectorResults) {
      const key = `${vr.doc_id}:${vr.chunk_line}`
      vectorScoreMap.set(key, vr.similarity)
      // 向量命中但 FTS 未命中的 chunk — 加入候选池（需要读取内容）
      if (!candidates.has(key)) {
        try {
          const row = db.prepare(
            `SELECT content FROM doc_fts WHERE rowid IN (
               SELECT id FROM doc_chunks WHERE doc_id = ? AND chunk_line = ?) LIMIT 1`,
          ).get(vr.doc_id, vr.chunk_line) as { content: string } | undefined
          if (row) {
            candidates.set(key, {
              doc_id:        vr.doc_id,
              original_name: vr.original_name,
              file_path:     vr.file_path,
              content:       row.content,
              chunk_line:    vr.chunk_line,
              sources:       new Set(['relaxed']),
            })
          }
        } catch { /* 忽略 */ }
      }
    }
  }

  return Array.from(candidates.values())
    .sort((a, b) => {
      const keyA = `${a.doc_id}:${a.chunk_line}`
      const keyB = `${b.doc_id}:${b.chunk_line}`
      const ftsA = scoreCandidate(a, query, terms)
      const ftsB = scoreCandidate(b, query, terms)
      const vecA = (vectorScoreMap.get(keyA) ?? 0) * 100   // 向量相似度 0~1 映射到 0~100
      const vecB = (vectorScoreMap.get(keyB) ?? 0) * 100
      const hybridA = queryEmbedding ? ftsA * 0.5 + vecA * 0.5 : ftsA
      const hybridB = queryEmbedding ? ftsB * 0.5 + vecB * 0.5 : ftsB
      return hybridB - hybridA
        || (a.fts_rank ?? 999) - (b.fts_rank ?? 999)
        || a.chunk_line - b.chunk_line
    })
    .slice(0, limit)
    .map(candidate => ({
      doc_id: candidate.doc_id,
      original_name: candidate.original_name,
      file_path: candidate.file_path,
      snippet: makeSnippet(candidate.content, query, terms),
      chunk_line: candidate.chunk_line + 1,   // 库里从 0 开始存；只在这里换算一次，调用方不要再加
    }))
}

export function removeDocFromIndex(docId: number): void {
  db.transaction(() => {
    deleteDocChunks(docId)
    db.prepare('DELETE FROM doc_chunk_vectors WHERE doc_id = ?').run(docId)
  })()
}

// ── 向量存储与检索 ─────────────────────────────────────

// 向量存成 BLOB，检索时把整个知识库的向量读出来、在 JS 里逐条计算余弦相似度。
// 没有用向量数据库，换来的是零额外依赖；代价是分块数很多时这里会变慢（见 GUIDE.md 的"已知局限"）。

/** 余弦相似度，1 表示方向完全相同；加 1e-8 防止零向量时除以 0 */
function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0, normA = 0, normB = 0
  const len = Math.min(a.length, b.length)
  for (let i = 0; i < len; i++) {
    dot   += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB) + 1e-8)
}

export function storeChunkVectors(
  docId: number,
  kbId: number,
  vectors: Array<{ chunkLine: number; embedding: Float32Array; originalName: string; filePath: string }>,
): void {
  db.transaction(() => {
    db.prepare('DELETE FROM doc_chunk_vectors WHERE doc_id = ?').run(docId)
    const ins = db.prepare(
      'INSERT INTO doc_chunk_vectors(doc_id, kb_id, chunk_line, original_name, file_path, embedding) VALUES (?,?,?,?,?,?)',
    )
    for (const v of vectors) {
      ins.run(docId, kbId, v.chunkLine, v.originalName, v.filePath, Buffer.from(v.embedding.buffer))
    }
  })()
}

interface VectorRow {
  doc_id: number
  original_name: string
  file_path: string
  chunk_line: number
  embedding: Buffer
}

export interface VectorSearchResult {
  doc_id: number
  original_name: string
  file_path: string
  chunk_line: number
  similarity: number
}

/** 按向量相似度检索一个知识库，返回最相似的 limit 个分块 */
export function searchByVector(
  kbId: number,
  queryEmbedding: Float32Array,
  limit = 8,
): VectorSearchResult[] {
  const rows = db.prepare(
    'SELECT doc_id, original_name, file_path, chunk_line, embedding FROM doc_chunk_vectors WHERE kb_id = ?',
  ).all(kbId) as VectorRow[]

  if (!rows.length) return []

  return rows
    .map(row => {
      const emb = new Float32Array(row.embedding.buffer, row.embedding.byteOffset, row.embedding.byteLength / 4)
      return {
        doc_id: row.doc_id,
        original_name: row.original_name,
        file_path: row.file_path,
        chunk_line: row.chunk_line,
        similarity: cosineSimilarity(queryEmbedding, emb),
      }
    })
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit)
}

export function hasVectors(kbId: number): boolean {
  return !!db.prepare('SELECT 1 FROM doc_chunk_vectors WHERE kb_id = ? LIMIT 1').get(kbId)
}

export function getDocVectorCount(docId: number): number {
  return (db.prepare('SELECT COUNT(*) as n FROM doc_chunk_vectors WHERE doc_id = ?').get(docId) as { n: number }).n
}

export interface RelatedDoc {
  doc_id: number
  original_name: string
  similarity: number
}

/** 相关文档推荐：两份文档里最相似的一对分块代表它们的相关程度 */
export function getRelatedDocs(kbId: number, docId: number, limit = 5): RelatedDoc[] {
  // 取目标文档所有 chunk 向量
  const srcRows = db.prepare(
    'SELECT embedding FROM doc_chunk_vectors WHERE doc_id = ?',
  ).all(docId) as Array<{ embedding: Buffer }>
  if (!srcRows.length) return []

  const srcVecs = srcRows.map(r =>
    new Float32Array(r.embedding.buffer, r.embedding.byteOffset, r.embedding.byteLength / 4),
  )

  // 取同知识库其他文档所有 chunk 向量
  const otherRows = db.prepare(
    'SELECT doc_id, original_name, embedding FROM doc_chunk_vectors WHERE kb_id = ? AND doc_id != ?',
  ).all(kbId, docId) as Array<{ doc_id: number; original_name: string; embedding: Buffer }>
  if (!otherRows.length) return []

  // 计算每个 chunk 对的最大相似度，按 doc 聚合取最高分
  const docScores = new Map<number, { name: string; score: number }>()
  for (const row of otherRows) {
    const tgtVec = new Float32Array(row.embedding.buffer, row.embedding.byteOffset, row.embedding.byteLength / 4)
    // 对源文档所有 chunk 取最大相似度（最相关的块代表整体相关性）
    let maxSim = 0
    for (const src of srcVecs) {
      const sim = cosineSimilarity(src, tgtVec)
      if (sim > maxSim) maxSim = sim
    }
    const existing = docScores.get(row.doc_id)
    if (!existing || maxSim > existing.score) {
      docScores.set(row.doc_id, { name: row.original_name, score: maxSim })
    }
  }

  return Array.from(docScores.entries())
    .map(([id, { name, score }]) => ({ doc_id: id, original_name: name, similarity: score }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit)
}

/**
 * 文档的索引是否完好可用：状态是 ready、有分块，并且 index_version 等于当前的 DOC_INDEX_VERSION。
 * 改了分块或索引的方式时，把 DOC_INDEX_VERSION 加一，所有旧文档会在下次启动时自动重建索引。
 */
export function isDocIndexed(docId: number): boolean {
  const doc = getDocById(docId)
  return doc?.index_version === DOC_INDEX_VERSION
    && doc.index_status === 'ready'
    && !!db.prepare('SELECT 1 FROM doc_chunks WHERE doc_id = ? LIMIT 1').get(docId)
}

export interface ConvSearchResult {
  conv_id: number
  conv_title: string
  kb_id: number
  kb_name: string
  snippet: string
  updated_at: number
}

export function searchConversations(
  userId: number,
  query: string,
  limit = 20,
  offset = 0,
): { items: ConvSearchResult[]; total: number } {
  const like = `%${query}%`
  const items = db.prepare(`
    SELECT
      c.id          AS conv_id,
      c.title       AS conv_title,
      c.kb_id,
      kb.name       AS kb_name,
      m.content     AS snippet,
      c.updated_at
    FROM messages m
    JOIN conversations c  ON m.conversation_id = c.id
    JOIN knowledge_bases kb ON c.kb_id = kb.id
    WHERE m.role IN ('user', 'assistant')
      AND m.content IS NOT NULL
      AND m.content LIKE ?
      AND c.user_id = ?
    GROUP BY c.id
    ORDER BY c.updated_at DESC
    LIMIT ? OFFSET ?
  `).all(like, userId, limit, offset) as ConvSearchResult[]

  const row = db.prepare(`
    SELECT COUNT(DISTINCT c.id) AS cnt
    FROM messages m
    JOIN conversations c  ON m.conversation_id = c.id
    JOIN knowledge_bases kb ON c.kb_id = kb.id
    WHERE m.role IN ('user', 'assistant')
      AND m.content IS NOT NULL
      AND m.content LIKE ?
      AND c.user_id = ?
  `).get(like, userId) as { cnt: number }

  return { items, total: row.cnt }
}

// ── 系统配置 ──────────────────────────────────────────

export function getConfig(key: string): string | null {
  const row = db.prepare('SELECT value FROM system_config WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

export function setConfig(key: string, value: string): void {
  db.prepare(`
    INSERT INTO system_config (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value)
}

// ── 反馈统计（跨全部 KB）─────────────────────────────

export interface KbFeedbackStats {
  kb_id: number
  kb_name: string
  positive: number
  negative: number
}

export interface FeedbackReasonCount {
  reason: FeedbackReason | null
  count: number
}

/** 差评原因分布（reason 为 null 表示未填写原因） */
export function getNegativeFeedbackReasons(): FeedbackReasonCount[] {
  return db.prepare(`
    SELECT reason, COUNT(*) AS count
    FROM response_feedback
    WHERE rating = -1
    GROUP BY reason
    ORDER BY count DESC
  `).all() as FeedbackReasonCount[]
}

export interface NegativeFeedbackItem {
  id: number
  conversation_id: number
  kb_id: number
  kb_name: string
  username: string
  reason: FeedbackReason | null
  comment: string | null
  question: string | null
  answer: string | null
  created_at: number
}

export function listNegativeFeedback(
  opts: { limit: number; offset: number; reason?: FeedbackReason | 'none' },
): { items: NegativeFeedbackItem[]; total: number } {
  const where = ['f.rating = -1']
  const params: unknown[] = []
  if (opts.reason === 'none') where.push('f.reason IS NULL')
  else if (opts.reason) { where.push('f.reason = ?'); params.push(opts.reason) }
  const whereSql = where.join(' AND ')
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM response_feedback f WHERE ${whereSql}`).get(...params) as { n: number }).n
  const items = db.prepare(`
    SELECT f.id, f.conversation_id, c.kb_id, kb.name AS kb_name, u.username,
           f.reason, f.comment, f.question, f.answer,
           COALESCE(f.updated_at, f.created_at) AS created_at
    FROM response_feedback f
    JOIN conversations c    ON c.id = f.conversation_id
    JOIN knowledge_bases kb ON kb.id = c.kb_id
    LEFT JOIN users u       ON u.id = f.user_id
    WHERE ${whereSql}
    ORDER BY COALESCE(f.updated_at, f.created_at) DESC, f.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, opts.limit, opts.offset) as NegativeFeedbackItem[]
  return { items, total }
}

// ── 知识空白：AI 未能回答的问题 ─────────────────────────

/** 系统提示词要求模型在知识库无答案时说出这句话（见 prompt.ts） */
export const NOT_FOUND_MARKER = '未找到相关内容'

export type KnowledgeGapSource = 'ai_not_found' | 'feedback_not_found' | 'search_empty'

export interface KnowledgeGapRow {
  /** null 表示跨全部知识库的提问或检索 */
  kb_id: number | null
  kb_name: string | null
  question: string
  created_at: number
  source: KnowledgeGapSource
}

/** 记录对话之外的"没找到"（MCP 提问和检索、网页跨库提问），计入知识空白 */
export function recordGapEvent(data: {
  kbId: number | null
  userId?: number | null
  question: string
  source: 'ai_not_found' | 'search_empty'
  channel: 'mcp' | 'global'
}): void {
  db.prepare(`
    INSERT INTO gap_events (kb_id, user_id, question, source, channel) VALUES (?, ?, ?, ?, ?)
  `).run(data.kbId, data.userId ?? null, data.question.slice(0, 500), data.source, data.channel)
}

/**
 * 列出 since 之后的空白问题原始记录：
 * - AI 回答中出现"未找到相关内容"的问题
 * - 用户点 👎 并选择"没找到相关资料"的问题
 */
export function listKnowledgeGapRows(since: number, kbId?: number): KnowledgeGapRow[] {
  const kbFilter = kbId ? 'AND c.kb_id = ?' : ''
  const aiRows = db.prepare(`
    SELECT c.kb_id, kb.name AS kb_name, a.created_at,
      (SELECT u.content FROM messages u
        WHERE u.conversation_id = a.conversation_id AND u.role = 'user' AND u.seq < a.seq AND u.content IS NOT NULL
        ORDER BY u.seq DESC LIMIT 1) AS question
    FROM messages a
    JOIN conversations c    ON c.id = a.conversation_id
    JOIN knowledge_bases kb ON kb.id = c.kb_id
    WHERE a.role = 'assistant' AND a.content LIKE ? AND a.created_at >= ? ${kbFilter}
  `).all(`%${NOT_FOUND_MARKER}%`, since, ...(kbId ? [kbId] : [])) as Omit<KnowledgeGapRow, 'source'>[]

  const feedbackRows = db.prepare(`
    SELECT c.kb_id, kb.name AS kb_name, f.question, COALESCE(f.updated_at, f.created_at) AS created_at
    FROM response_feedback f
    JOIN conversations c    ON c.id = f.conversation_id
    JOIN knowledge_bases kb ON kb.id = c.kb_id
    WHERE f.rating = -1 AND f.reason = 'not_found' AND f.question IS NOT NULL
      AND COALESCE(f.updated_at, f.created_at) >= ? ${kbFilter}
  `).all(since, ...(kbId ? [kbId] : [])) as Omit<KnowledgeGapRow, 'source'>[]

  const eventRows = db.prepare(`
    SELECT g.kb_id, kb.name AS kb_name, g.question, g.created_at, g.source
    FROM gap_events g
    LEFT JOIN knowledge_bases kb ON kb.id = g.kb_id
    WHERE g.created_at >= ? ${kbId ? 'AND g.kb_id = ?' : ''}
  `).all(since, ...(kbId ? [kbId] : [])) as KnowledgeGapRow[]

  return [
    ...aiRows.filter(r => r.question).map(r => ({ ...r, source: 'ai_not_found' as const })),
    ...feedbackRows.map(r => ({ ...r, source: 'feedback_not_found' as const })),
    ...eventRows,
  ]
}

export type GapStatus = 'resolved' | 'dismissed'

export interface GapStatusRow {
  /** 0 表示跨全部知识库 */
  kb_id: number
  fingerprint: string
  status: GapStatus
  /** 1 = 已补上的缺口显示在聊天页的「最近补充」里 */
  announce: number
  username: string | null
  updated_at: number
}

export function listGapStatuses(): GapStatusRow[] {
  return db.prepare('SELECT kb_id, fingerprint, status, announce, username, updated_at FROM gap_status').all() as GapStatusRow[]
}

/** 标记缺口为已补上或不需要补；已有记录则覆盖，处理时间更新为现在 */
export function setGapStatus(data: {
  kbId: number | null
  fingerprint: string
  status: GapStatus
  /** 已补上时是否显示在聊天页的「最近补充」里，默认显示 */
  announce?: boolean
  userId: number
  username: string
}): void {
  db.prepare(`
    INSERT INTO gap_status (kb_id, fingerprint, status, announce, user_id, username, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, strftime('%s','now'))
    ON CONFLICT(kb_id, fingerprint) DO UPDATE SET
      status = excluded.status, announce = excluded.announce,
      user_id = excluded.user_id, username = excluded.username, updated_at = excluded.updated_at
  `).run(data.kbId ?? 0, data.fingerprint, data.status, data.announce === false ? 0 : 1, data.userId, data.username)
}

/** 重新打开：删掉处理记录，缺口回到待处理 */
export function clearGapStatus(kbId: number | null, fingerprint: string): void {
  db.prepare('DELETE FROM gap_status WHERE kb_id = ? AND fingerprint = ?').run(kbId ?? 0, fingerprint)
}

export interface GapCheckRow {
  kb_id: number
  fingerprint: string
  answerable: number
  answer: string
  username: string | null
  checked_at: number
}

export function listGapChecks(): GapCheckRow[] {
  return db.prepare('SELECT kb_id, fingerprint, answerable, answer, username, checked_at FROM gap_checks').all() as GapCheckRow[]
}

/** 保存最近一次验证结果；回答只留前 1000 个字，够看清模型答了什么 */
export function saveGapCheck(data: {
  kbId: number
  fingerprint: string
  answerable: boolean
  answer: string
  userId: number
  username: string
}): void {
  db.prepare(`
    INSERT INTO gap_checks (kb_id, fingerprint, answerable, answer, user_id, username, checked_at)
    VALUES (?, ?, ?, ?, ?, ?, strftime('%s','now'))
    ON CONFLICT(kb_id, fingerprint) DO UPDATE SET
      answerable = excluded.answerable, answer = excluded.answer,
      user_id = excluded.user_id, username = excluded.username, checked_at = excluded.checked_at
  `).run(data.kbId, data.fingerprint, data.answerable ? 1 : 0, data.answer.slice(0, 1000), data.userId, data.username)
}

export function getAllFeedbackStats(): KbFeedbackStats[] {
  return db.prepare(`
    SELECT
      kb.id   AS kb_id,
      kb.name AS kb_name,
      SUM(CASE WHEN f.rating =  1 THEN 1 ELSE 0 END) AS positive,
      SUM(CASE WHEN f.rating = -1 THEN 1 ELSE 0 END) AS negative
    FROM response_feedback f
    JOIN conversations c ON c.id = f.conversation_id
    JOIN knowledge_bases kb ON kb.id = c.kb_id
    GROUP BY kb.id
    ORDER BY (positive + negative) DESC
  `).all() as KbFeedbackStats[]
}
