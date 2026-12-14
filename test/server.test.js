// 접속 보안 검사: 웹 터미널은 이 PC에서 명령을 실행하므로, 토큰·Host·Origin 검사가 빠지면 이 테스트가 실패해야 한다.
// 실제 설정과 섞이지 않게 임시 폴더와 빈 포트로 서버를 따로 띄운다.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { request } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import WebSocket from 'ws'

const APP = join(dirname(fileURLToPath(import.meta.url)), '..')
let dir
let server
let port
let token

const freePort = () =>
  new Promise(resolve => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port: p } = s.address()
      s.close(() => resolve(p))
    })
  })

/** 헤더를 마음대로 정해 요청한다 (fetch 는 Host 를 바꿀 수 없음) */
const call = ({ method = 'GET', path = '/api/projects', headers = {}, body } = {}) =>
  new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { host: `127.0.0.1:${port}`, ...headers } }, res => {
      res.resume()
      res.on('end', () => resolve(res.statusCode))
    })
    req.on('error', reject)
    req.end(method === 'GET' ? undefined : (body ?? '{}'))
  })

/** WebSocket 연결 결과: 'open' 또는 거절된 HTTP 상태 코드 */
const connect = headers =>
  new Promise(resolve => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers })
    ws.on('open', () => {
      ws.close()
      resolve('open')
    })
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode))
    ws.on('error', () => resolve('error'))
  })

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cr-server-'))
  // 게임 두 개: 목록 API 가 실제로 여러 게임을 돌며 요약하게 한다
  for (const name of ['a', 'b']) {
    mkdirSync(join(dir, 'games', name), { recursive: true })
    copyFileSync(join(APP, 'test', 'fixtures', 'TODO.md'), join(dir, 'games', name, 'TODO.md'))
  }
  // a 는 커밋 하나가 있는 Git 저장소, b 는 저장소가 아님
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: join(dir, 'games', 'a'), stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  git('add', '-A')
  git('commit', '-q', '-m', 'first')
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ roots: [join(dir, 'games')] }))
  port = await freePort()
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: APP,
    env: { ...process.env, CONTROL_ROOM_DATA_DIR: dir, CLAUDE_CONFIG_DIR: join(dir, 'claude'), PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  // 서버가 주소를 찍으면 준비된 것
  await new Promise((resolve, reject) => {
    server.stdout.on('data', d => String(d).includes('열기:') && resolve())
    server.on('exit', code => reject(new Error(`서버가 시작하지 못함 (${code})`)))
  })
  token = readFileSync(join(dir, 'token'), 'utf8').trim()
})

after(() => {
  server?.kill()
  return rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
})

const cookie = () => `cr_token=${token}`
const origin = () => `http://127.0.0.1:${port}`
const listGames = async () => (await fetch(`${origin()}/api/projects`, { headers: { cookie: cookie() } })).json()

// 맨 앞에 둔다: 다른 테스트가 Git 을 먼저 읽으면 "처음 읽기" 상황을 확인할 수 없다
test('Git 상태는 기다리지 않고 뒤에서 읽고, 다 읽으면 화면에 바뀜을 알린다', async () => {
  const first = await listGames()
  const a = first.find(p => p.path.endsWith('a'))
  assert.equal(a.git, undefined, '첫 요청은 git 을 기다리지 않는다 (아직 못 읽음)')

  // Git 을 다 읽은 뒤에 화면이 붙는 경우: 서버가 이 게임을 처음 볼 때 이미 값이 채워져 있어도 알려야 한다
  await new Promise(r => setTimeout(r, 1500))
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie: cookie(), origin: origin() } })
  try {
    const ids = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('6초 안에 바뀜 알림이 오지 않음')), 6000)
      ws.on('message', m => {
        const msg = JSON.parse(String(m))
        if (msg.t === 'changed') {
          clearTimeout(timer)
          resolve(msg.ids)
        }
      })
    })
    assert.ok(ids.includes(a.id), '저장소인 게임의 바뀜 알림')
  } finally {
    ws.close()
  }

  const now = await listGames()
  assert.equal(now.find(p => p.id === a.id).git.branch, 'main')
  assert.equal(now.find(p => p.path.endsWith('b')).git, null, '저장소가 아니면 null')
})

test('토큰 쿠키가 없거나 틀리면 401', async () => {
  assert.equal(await call(), 401)
  assert.equal(await call({ headers: { cookie: 'cr_token=00ff' } }), 401)
  assert.equal(await call({ headers: { cookie: cookie() } }), 200)
})

test('다른 이름(Host)으로 들어오면 421: DNS rebinding 막기', async () => {
  assert.equal(await call({ headers: { cookie: cookie(), host: `evil.example:${port}` } }), 421)
})

test('다른 사이트(Origin)에서 보낸 쓰기 요청은 403', async () => {
  const post = { method: 'POST', path: '/api/terminals', headers: { cookie: cookie(), 'content-type': 'application/json' } }
  assert.equal(await call({ ...post, headers: { ...post.headers, origin: 'http://evil.example' } }), 403)
  assert.equal(await call({ ...post, headers: { ...post.headers } }), 403) // Origin 없음
  // 같은 사이트면 검사를 통과한다 (게임 id 가 없어 404)
  assert.equal(await call({ ...post, headers: { ...post.headers, origin: origin() } }), 404)
})

test('WebSocket(터미널 입출력)은 토큰과 같은 사이트 Origin 이 모두 있어야 열린다', async () => {
  assert.equal(await connect({ cookie: cookie(), origin: 'http://evil.example' }), 401)
  assert.equal(await connect({ origin: origin() }), 401)
  assert.equal(await connect({ cookie: cookie(), origin: origin() }), 'open')
})

test('역할 표: 잘못된 값은 400, 바꾸면 목록에 보이고 역할 표는 git 에서 빠진다', async () => {
  const a = (await listGames()).find(p => p.path.endsWith('a'))
  assert.deepEqual(a.roles, { art: 'codex', dev: 'claude', qa: 'claude' }, '파일이 없으면 기본값')
  const put = body => call({ method: 'PUT', path: `/api/projects/${a.id}/roles`, headers: { cookie: cookie(), origin: origin(), 'content-type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal(await put({ role: 'dev', engine: 'gemini' }), 400)
  assert.equal(await put({ role: 'boss', engine: 'codex' }), 400)
  assert.equal(await put({ role: 'dev', engine: 'codex' }), 200)
  assert.equal((await listGames()).find(p => p.id === a.id).roles.dev, 'codex')
  assert.match(readFileSync(join(dir, 'games', 'a', '.dev-team', '.gitignore'), 'utf8'), /roles\.json/)
})
