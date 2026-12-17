import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('Codex 세션은 같은 게임의 부모와 하위 에이전트를 묶고 다른 게임을 제외한다', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'control-room-codex-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  process.env.CODEX_HOME = dir
  process.env.CLAUDE_CONFIG_DIR = join(dir, 'claude')
  const { listSessions, claudeProjectDir } = await import('../server/sessions.js')
  const project = join(dir, 'game')
  const records = join(dir, 'sessions', '2026', '12', '14')
  mkdirSync(records, { recursive: true })
  mkdirSync(claudeProjectDir(project), { recursive: true })
  writeFileSync(join(claudeProjectDir(project), 'claude.jsonl'), '{}')
  function save(id, cwd, parent) {
    const rows = [
      { type: 'session_meta', payload: { id, cwd, parent_thread_id: parent, agent_role: 'worker' } },
      { type: 'event_msg', payload: { type: 'user_message', message: '검증 요청' } },
      { type: 'event_msg', payload: { type: 'task_complete' } },
    ]
    writeFileSync(join(records, id + '.jsonl'), rows.map(row => JSON.stringify(row)).join('\n'))
  }
  save('main', project)
  save('child', project, 'main')
  save('other', project + '-other')
  const sessions = listSessions(project)
  assert.equal(sessions.length, 2)
  const codex = sessions.find(s => s.engine === 'codex')
  assert.equal(codex.id, 'main')
  assert.equal(codex.title, '검증 요청')
  assert.equal(codex.agents.length, 1)
  assert.equal(codex.agents[0].status, 'done')
})
