import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')

let root
let summarize

before(async () => {
  root = mkdtempSync(join(tmpdir(), 'cr-projects-'))
  // 실제 세션 기록을 읽지 않도록 Claude 기록 위치를 빈 임시 폴더로 바꾼 뒤 모듈을 불러온다
  process.env.CLAUDE_CONFIG_DIR = join(root, 'claude')
  ;({ summarize } = await import('../server/projects.js'))
})

// 요약이 뒤에서 git 을 부르므로 Windows 에서는 그 git 이 끝날 때까지 폴더가 잠겨 있다. 비동기로 잠깐씩 다시 지운다 (동기로 기다리면 git 이 끝나지 못함)
after(() => rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }))

test('목록 요약: 현재 단계는 번호순, 결정 대기는 체크되지 않은 것만 센다', () => {
  const game = join(root, 'game')
  mkdirSync(game)
  copyFileSync(join(FIXTURES, 'TODO.md'), join(game, 'TODO.md'))

  const s = summarize({ id: 'g', path: game })

  assert.equal(s.current, '6. 개발')
  assert.deepEqual(
    s.pipeline.map(p => p.step),
    [1, 2, 3, 4, 5, 6, 7, 8],
  )
  assert.equal(s.decisions, 1)
  assert.ok(s.lastActivity > 0)
})

test('게임 목록 순서: 정한 순서가 먼저, 나머지는 찾은 순서대로 뒤에', async () => {
  const { sortByOrder } = await import('../server/projects.js')
  const g = name => ({ id: name, path: join(root, name) })
  const found = [g('a'), g('b'), g('c'), g('d')]

  const sorted = sortByOrder(found, [join(root, 'c'), join(root, 'a'), join(root, 'gone')])

  assert.deepEqual(
    sorted.map(p => p.id),
    ['c', 'a', 'b', 'd'],
  )
})
