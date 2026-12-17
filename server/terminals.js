// 웹 터미널: 서버에서 가상 터미널(node-pty)로 claude 나 셸을 띄우고, 입출력을 WebSocket 으로 주고받는다.
// 브라우저를 새로 고쳐도 터미널은 계속 돌고, 다시 붙으면 최근 출력을 다시 보내 준다.
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'

import pty from 'node-pty'

import { resolveClaude, resolveCodex } from './config.js'
import './pty-quiet.js'

/** 다시 붙을 때 보내 줄 최근 출력 크기 */
const REPLAY_CHARS = 400_000

/** 다시 붙을 때 보낼 최근 출력. 앞을 버린 적이 있으면 색 코드 중간에서 시작하지 않게 첫 줄바꿈 뒤부터 */
function replayText(item) {
  const text = item.chunks.join('')
  if (!item.trimmed) return text
  const nl = text.indexOf('\n')
  return nl >= 0 ? text.slice(nl + 1) : text
}

export class Terminals {
  /** @param {{ getConfig: () => any, onChange: () => void }} deps */
  constructor({ getConfig, onChange }) {
    this.getConfig = getConfig
    this.onChange = onChange
    /** @type {Map<string, any>} */
    this.items = new Map()
    /** 터미널 id → 출력을 받을 함수들 */
    this.listeners = new Map()
  }

  command(mode, resumeId, prompt) {
    const config = this.getConfig()
    const first = typeof prompt === 'string' && prompt.trim() !== '' ? [prompt.trim()] : []
    if (mode === 'shell') return { file: config.shell, args: [], label: config.shell.replace(/\.exe$/i, '') }
    if (['codex', 'codex-continue', 'codex-pick', 'codex-resume'].includes(mode)) {
      const codex = resolveCodex()
      if (!codex) throw new Error('codex 명령을 찾을 수 없습니다. npm install -g @openai/codex 로 설치하세요')
      const args = mode === 'codex' ? first : ['resume']
      if (mode === 'codex-continue') args.push('--last')
      if (mode === 'codex-resume') {
        if (typeof resumeId !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(resumeId)) throw new Error('Codex 세션 ID 형식이 올바르지 않습니다')
        args.push(resumeId)
      }
      const label = { 'codex-resume': 'codex (세션 재개)', codex: 'codex', 'codex-continue': 'codex (이어서)', 'codex-pick': 'codex (세션 선택)' }[mode]
      // npm 으로 깐 codex 는 Windows 에서 .cmd 라 cmd.exe 로 띄운다
      return /\.cmd$/i.test(codex)
        ? { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/c', codex, ...args], label }
        : { file: codex, args, label }
    }
    const args = []
    if (config.usePluginDir && config.pluginDir && existsSync(config.pluginDir)) args.push('--plugin-dir', config.pluginDir)
    if (mode === 'continue') args.push('--continue')
    if (mode === 'pick') args.push('--resume')
    if (mode === 'resume') {
      if (!/^[A-Za-z0-9-]+$/.test(resumeId ?? '')) throw new Error('세션 id 형식이 올바르지 않습니다')
      args.push('--resume', resumeId)
    }
    if (mode === 'claude') args.push(...first)
    const label = { claude: 'claude', continue: 'claude (이어서)', resume: 'claude (세션 재개)', pick: 'claude (세션 선택)' }[mode] ?? 'claude'
    return { file: resolveClaude(config), args, label }
  }

  create({ cwd, projectId, projectName, mode = 'claude', resumeId, prompt, cols = 120, rows = 30 }) {
    if (!existsSync(cwd)) throw new Error(`폴더가 없습니다: ${cwd}`)
    const { file, args, label } = this.command(mode, resumeId, prompt)

    // 대시보드를 Claude Code 안에서 띄웠을 때 물려받는 표시를 지워, 터미널의 claude 가 새 세션으로 시작하게 한다.
    const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' }
    delete env.CLAUDECODE
    delete env.CLAUDE_CODE_ENTRYPOINT

    const proc = pty.spawn(file, args, { name: 'xterm-256color', cols, rows, cwd, env, useConpty: true })
    const id = randomUUID()
    const item = {
      id,
      projectId,
      projectName,
      cwd,
      mode,
      title: `${projectName} · ${label}`,
      command: [file, ...args].join(' '),
      createdAt: Date.now(),
      exited: false,
      exitCode: null,
      // 최근 출력: 조각을 쌓아 두고 넘치면 앞에서 버린다 (조각마다 긴 문자열을 새로 만들지 않게)
      chunks: [],
      size: 0,
      trimmed: false,
      proc,
    }
    this.items.set(id, item)

    proc.onData(data => {
      item.chunks.push(data)
      item.size += data.length
      while (item.size > REPLAY_CHARS && item.chunks.length > 1) {
        item.size -= item.chunks.shift().length
        item.trimmed = true
      }
      for (const fn of this.listeners.get(id) ?? []) fn({ t: 'out', id, data })
    })
    proc.onExit(({ exitCode }) => {
      item.exited = true
      item.exitCode = exitCode
      for (const fn of this.listeners.get(id) ?? []) fn({ t: 'exit', id, code: exitCode })
      this.onChange()
    })
    this.onChange()
    return this.public(item)
  }

  public(item) {
    const { proc, chunks, size, trimmed, ...rest } = item
    return rest
  }

  list() {
    return [...this.items.values()].map(i => this.public(i))
  }

  /** 출력 구독. 붙자마자 최근 출력을 한 번 보낸다. 해제 함수를 돌려준다 */
  attach(id, send) {
    const item = this.items.get(id)
    if (!item) return null
    send({ t: 'replay', id, data: replayText(item), exited: item.exited, code: item.exitCode })
    if (!this.listeners.has(id)) this.listeners.set(id, new Set())
    this.listeners.get(id).add(send)
    return () => this.listeners.get(id)?.delete(send)
  }

  input(id, data) {
    const item = this.items.get(id)
    if (item && !item.exited && typeof data === 'string') item.proc.write(data)
  }

  resize(id, cols, rows) {
    const item = this.items.get(id)
    const ok = n => Number.isInteger(n) && n > 1 && n < 1000
    if (item && !item.exited && ok(cols) && ok(rows)) {
      try {
        item.proc.resize(cols, rows)
      } catch {
        // 막 끝난 프로세스
      }
    }
  }

  /** 탭 순서 바꾸기. 주어진 id 순서대로 앞에 두고, 빠진 터미널은 원래 순서대로 뒤에 둔다 */
  reorder(ids) {
    const wanted = (Array.isArray(ids) ? ids : []).filter(id => this.items.has(id))
    const rest = [...this.items.keys()].filter(id => !wanted.includes(id))
    this.items = new Map([...new Set([...wanted, ...rest])].map(id => [id, this.items.get(id)]))
    this.onChange()
  }

  /** 닫기: 돌고 있으면 끝내고 목록에서 뺀다 */
  close(id) {
    const item = this.items.get(id)
    if (!item) return false
    if (!item.exited) {
      try {
        item.proc.kill()
      } catch {
        // 이미 끝남
      }
    }
    this.items.delete(id)
    this.listeners.delete(id)
    this.onChange()
    return true
  }

  closeAll() {
    for (const id of [...this.items.keys()]) this.close(id)
  }
}
