import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const home = process.env.CODEX_HOME || join(homedir(), '.codex')
const root = join(home, 'sessions')
const cache = new Map()
let refreshed = -Infinity

function projectKey(path) {
  const absolute = resolve(path.replace(/^\\\\\?\\/, ''))
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute
}

// 대화 본문 전체를 읽지 않고 시작 정보와 마지막 작업 상태만 확인한다.
function readRows(fd, offset, length) {
  const buf = Buffer.alloc(length)
  const bytes = readSync(fd, buf, 0, length, offset)
  const rows = []
  for (const line of buf.toString('utf8', 0, bytes).split('\n')) {
    if (!line.startsWith('{')) continue
    try {
      rows.push(JSON.parse(line))
    } catch {
      // 기록 중이거나 읽기 범위의 경계에 걸린 줄은 다음 갱신에서 확인한다.
    }
  }
  return rows
}

function readRecord(path, st, previous) {
  const fd = openSync(path, 'r')
  try {
    const head = previous ? [] : readRows(fd, 0, Math.min(st.size, 262144))
    const meta = head.find(row => row.type === 'session_meta')?.payload
    const spawn = meta?.source?.subagent?.thread_spawn
    if (!previous && (!meta?.cwd || !meta.id || (meta.source?.subagent && !spawn))) return null
    const tail = readRows(fd, Math.max(0, st.size - 65536), Math.min(st.size, 65536))
    const event = tail.findLast(row => row.type === 'event_msg' && ['task_complete', 'task_started', 'turn_aborted'].includes(row.payload?.type))
    const first = head.find(row => row.type === 'event_msg' && row.payload?.type === 'user_message')
    const record = previous ?? {
      id: meta.id,
      project: projectKey(meta.cwd),
      parent: meta.parent_thread_id ?? spawn?.parent_thread_id,
      role: meta.agent_role || spawn?.agent_role || spawn?.agent_nickname || 'Codex',
      model: head.find(row => row.type === 'turn_context')?.payload?.model || '',
      title: String(first?.payload.message || '').replace(/\s+/g, ' ').slice(0, 140),
    }
    return { ...record, updatedAt: st.mtimeMs, done: event ? event.payload.type !== 'task_started' : previous?.done }
  } finally {
    closeSync(fd)
  }
}

// Node 20에서도 기록 파일만으로 목록을 만들고, SQLite를 지원하면 앱에서 바꾼 제목을 우선한다.
function loadTitles() {
  let db
  try {
    const sqlite = process.getBuiltinModule?.('node:sqlite')
    if (!sqlite) return
    db = new sqlite.DatabaseSync(join(home, 'state_5.sqlite'), { readOnly: true })
    const titles = db.prepare("SELECT id, substr(coalesce(nullif(name,''), title), 1, 140) AS title FROM threads WHERE archived=0").all()
    const byId = new Map(titles.map(row => [row.id, row.title]))
    for (const record of cache.values()) record.displayTitle = byId.get(record.id)
  } catch {
    // 앱 버전에 따라 인덱스 형식이 다를 수 있다.
  } finally {
    db?.close()
  }
}

function refresh() {
  if (Date.now() - refreshed < 1500) return
  refreshed = Date.now()
  let files
  try {
    files = readdirSync(root, { recursive: true }).filter(file => file.endsWith('.jsonl'))
  } catch {
    cache.clear()
    return
  }
  const current = new Set(files)
  for (const file of cache.keys()) if (!current.has(file)) cache.delete(file)
  for (const file of files) {
    try {
      const path = join(root, file)
      const st = statSync(path)
      const old = cache.get(file)
      if (old?.updatedAt === st.mtimeMs) continue
      const record = readRecord(path, st, old)
      if (record) cache.set(file, record)
    } catch {
      // 이동 중인 파일 하나가 다른 세션 조회를 막지 않게 한다.
    }
  }
  loadTitles()
}

export function codexSessions(projectPath, now, activeMs, staleMs) {
  refresh()
  const key = projectKey(projectPath)
  const records = [...cache.values()].filter(row => row.project === key).sort((a, b) => b.updatedAt - a.updatedAt)
  const byId = new Map(records.map(row => [row.id, row]))
  const sessions = new Map()
  for (const row of records) {
    if (row.parent) continue
    sessions.set(row.id, { engine: 'codex', id: row.id, title: row.displayTitle || row.title || '(제목 없음)', updatedAt: row.updatedAt, agents: [] })
  }
  for (const row of records) {
    if (!row.parent) continue
    let parent = byId.get(row.parent)
    const seen = new Set()
    while (parent?.parent && !seen.has(parent.id)) {
      seen.add(parent.id)
      parent = byId.get(parent.parent)
    }
    const session = sessions.get(parent?.id)
    if (!session) continue
    session.updatedAt = Math.max(session.updatedAt, row.updatedAt)
    session.agents.push({
      id: row.id, role: row.role, type: row.role, model: row.model,
      description: row.displayTitle || row.title, updatedAt: row.updatedAt,
      status: row.done ? 'done' : now - row.updatedAt < staleMs ? 'running' : 'stale',
    })
  }
  return [...sessions.values()].map(s => ({ ...s, active: now - s.updatedAt < activeMs || s.agents.some(a => a.status === 'running') }))
}
