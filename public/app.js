// control_room 대시보드 화면. 서버 API 로 데이터를 받고, WebSocket 으로 변경 알림과 터미널 입출력을 주고받는다.
// 파일과 세션 기록에서 온 글자는 모두 textContent 로만 넣는다 (HTML 로 해석하지 않음).

const $ = sel => document.querySelector(sel)

/** 요소 만들기: h('div', { class: 'x', onclick }, '글자', 자식요소, [자식들]) */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v)
    else if (k === 'dataset') Object.assign(el.dataset, v)
    else if (v === true) el.setAttribute(k, '')
    else el.setAttribute(k, String(v))
  }
  for (const c of children.flat(Infinity)) {
    if (c === undefined || c === null || c === false) continue
    el.append(c instanceof Node ? c : document.createTextNode(String(c)))
  }
  return el
}

// 선 아이콘 (24×24, stroke). 고정 문자열이라 innerHTML 로 넣어도 안전하다
const ICONS = {
  settings:
    '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  resume: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  minus: '<path d="M5 12h14"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  commit: '<circle cx="12" cy="12" r="3"/><line x1="3" x2="9" y1="12" y2="12"/><line x1="15" x2="21" y1="12" y2="12"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  next: '<circle cx="12" cy="12" r="10"/><path d="M8 12h8"/><path d="m12 16 4-4-4-4"/>',
  bell: '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
  bellOff:
    '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M17 17H4a1 1 0 0 1-.74-1.673C4.59 13.956 6 12.499 6 8a6 6 0 0 1 .258-1.742"/><path d="m2 2 20 20"/><path d="M8.668 3.01A6 6 0 0 1 18 8c0 2.687.77 4.653 1.707 6.05"/>',
  edit: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
  arrowUp: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  arrowDown: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  branch: '<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
  ask: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  cycle: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
}

/** 아이콘 요소. 뜻은 감싼 요소의 title/aria-label 로 전한다 */
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('class', 'icon')
  svg.setAttribute('aria-hidden', 'true')
  svg.innerHTML = ICONS[name] ?? ''
  return svg
}

/** 아이콘만 있는 버튼. title 이 툴팁이자 읽기 이름 */
const iconBtn = (name, title, onclick, cls = 'ghost') => h('button', { class: `btn small icon-btn ${cls}`, type: 'button', title, 'aria-label': title, onclick }, icon(name))

const STATUS_TEXT = { done: '완료', doing: '진행 중', todo: '대기', skipped: '건너뜀', running: '진행 중', waiting: '대기', failed: '실패', stale: '응답 없음' }
const REQ_STATUS = { open: '접수', accepted: '수락', in_progress: '처리 중', done: '완료', rejected: '반려' }
const TEAM_NAME = { design: '기획 팀', tech: '개발 팀', content: '콘텐츠 팀', qa: 'QA 팀', user: '사용자' }
const TEAM_SHORT = { design: '기획', tech: '개발', content: '콘텐츠', qa: 'QA', user: '사용자' }
const route = r => `${TEAM_SHORT[r.from] ?? r.from} → ${TEAM_SHORT[r.to] ?? r.to}`
const ROLE_LABEL = {
  'design-lead': '기획 팀장',
  'system-designer': '시스템 기획',
  'level-designer': '레벨 디자이너',
  'balance-designer': '밸런스 기획',
  'tech-lead': '개발 팀장',
  'client-programmer': '클라이언트',
  'server-programmer': '서버',
  'tools-engineer': '툴/빌드',
  'engine-engineer': '엔진/최적화',
  'content-lead': '콘텐츠 팀장',
  'scenario-writer': '시나리오 작가',
  'art-director': '아트 디렉터',
  modeler: '3D 모델러',
  'model-manager': '3D 모델 관리',
  'sound-designer': '사운드 기획',
  'qa-lead': 'QA 팀장',
  tester: '테스터',
  'code-reviewer': '코드 리뷰어',
  'fable-modeler': 'Fable 3D 모델러',
}
/** 역할 표 (gamestudio 플러그인의 .dev-team/roles.json) */
const ROLE_KEYS = ['art', 'dev', 'qa']
const ROLE_UI = { art: '그림', dev: '개발', qa: 'QA' }
const ROLE_TITLE = { art: '그림·그래픽·디자인', dev: '개발 (코드·테스트)', qa: 'QA (검증·리뷰·검증 문제 기록)' }
const ENGINE_LABEL = { claude: 'Claude', codex: 'Codex' }
/** 터미널이 어느 쪽 세션인지: Claude / Codex / 셸(null) */
const engineOf = t => (t.mode.startsWith('codex') ? 'codex' : t.mode === 'shell' ? null : 'claude')
/** 상대 세션에 보내는 "handoff 확인" 메시지 */
const HANDOFF_ASK = {
  codex: 'handoff 확인: .dev-team/handoff 에서 받는 쪽이 codex 이고 상태가 대기인 일을 처리해줘',
  claude: 'handoff 확인: Codex 가 넘긴 일과 끝낸 일을 확인하고 이어서 처리해줘',
}
/** Codex 터미널의 빠른 명령 */
const QUICK_CODEX = [{ text: HANDOFF_ASK.codex, enter: true, icon: 'inbox', label: 'handoff 확인', title: 'Codex 에게 온 일(.dev-team/handoff) 확인' }]

const QUICK = [
  { text: '/dev-team-status', enter: true, icon: 'users', label: '현황', title: '조직 현황' },
  { text: '/dev-team ', enter: false, icon: 'send', label: '맡기기', title: '조직에 작업 맡기기 (뒤에 작업 내용 입력)' },
  { text: '/gamestudio:dev-cycle ', enter: false, icon: 'cycle', label: '사이클', title: '코드 작업 사이클 (뒤에 작업 내용 입력)' },
  { text: '/gamestudio:next', enter: true, icon: 'next', label: '다음 단계', title: '진행 단계 확인·다음 단계' },
  { text: '/gamestudio:commit-release', enter: true, icon: 'commit', label: '커밋', title: '버전·CHANGELOG 확인 후 커밋' },
]

const state = {
  projects: [],
  /** 첫 목록을 받기 전에는 "게임 없음" 대신 불러오는 중으로 보인다 */
  loaded: false,
  selectedId: localGet('selected'),
  detail: null,
  /** 마지막으로 그린 상세 데이터. 같으면 다시 그리지 않는다 */
  detailJson: null,
  /** 작업 탭에서 사용자가 펴고 접은 단계 ("게임id:단계" → 펼침 여부). 다시 그려도 유지 */
  stageOpen: new Map(),
  /** 글자를 끌어 선택하는 동안 미뤄 둔 다시 그리기 */
  renderPending: false,
  /** 주소의 #탭이름 이 있으면 그 탭부터 (북마크용) */
  tab: location.hash.slice(1) || localGet('tab') || 'overview',
  reqFilter: 'open',
  terminals: [],
  activeTerm: null,
  config: null,
}

function localGet(k) {
  try {
    return localStorage.getItem(`cr.${k}`)
  } catch {
    return null
  }
}
function localSet(k, v) {
  try {
    localStorage.setItem(`cr.${k}`, v)
  } catch {
    // 저장 못 해도 동작에는 문제없음
  }
}

// ───────────── 서버 통신 ─────────────

async function api(path, opts = {}) {
  const res = await fetch(`/api/${path}`, {
    ...opts,
    headers: opts.body ? { 'content-type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`)
  return data
}

function toast(text, isError = false) {
  const el = h('div', { class: `toast${isError ? ' error' : ''}`, role: 'status' }, text)
  document.body.append(el)
  setTimeout(() => el.remove(), isError ? 6000 : 2500)
}

const rel = ms => {
  if (!ms) return ''
  const s = Math.round((Date.now() - ms) / 1000)
  if (s < 60) return '방금'
  if (s < 3600) return `${Math.floor(s / 60)}분 전`
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`
  return `${Math.floor(s / 86400)}일 전`
}
const dot = s => h('span', { class: 'dot', dataset: { s }, title: STATUS_TEXT[s] ?? s, 'aria-label': STATUS_TEXT[s] ?? s })

// ───────────── 진행 알림 ─────────────
// 다른 창에서 일하는 동안에도 흐름을 놓치지 않게: 탭 제목에 진행 중 에이전트 수, 켜 두면 데스크톱 알림.

/** 진행 중 수가 0이 된 뒤 이만큼 계속 0이어야 "끝남"으로 본다 (팀장→팀원 사이 잠깐 0이 되는 것을 거름) */
const DONE_CONFIRM_MS = 20000
const APP_TITLE = 'Control Room'
/** 게임 id → 직전 요약 { running, p0, decisions }. 첫 목록은 기준만 잡고 알리지 않는다 */
let lastSeen = null
const doneTimers = new Map()

const canNotify = () => 'Notification' in window
const notifyOn = () => canNotify() && Notification.permission === 'granted' && localGet('notify') === '1'

function notify(projectId, kind, title, body) {
  if (!notifyOn()) return
  try {
    // 같은 게임·같은 종류는 tag 로 덮어써서, 대시보드 탭을 여러 개 열어도 한 번만 보이게 한다
    const n = new Notification(title, { body, tag: `${projectId}:${kind}`, icon: '/icon.svg' })
    n.onclick = () => {
      window.focus()
      select(projectId)
      n.close()
    }
  } catch {
    // 알림을 만들 수 없는 환경이면 조용히 넘어간다
  }
}

function watchProjects(list) {
  const total = list.reduce((n, p) => n + (p.runningAgents ?? 0), 0)
  document.title = total ? `(${total}) ${APP_TITLE}` : APP_TITLE

  const next = new Map(list.map(p => [p.id, { running: p.runningAgents ?? 0, p0: p.p0 ?? 0, decisions: p.decisions ?? 0 }]))
  if (lastSeen) {
    for (const p of list) {
      const now = next.get(p.id)
      const before = lastSeen.get(p.id)
      if (!before) continue
      if (now.running > 0) {
        clearTimeout(doneTimers.get(p.id))
        doneTimers.delete(p.id)
      } else if (before.running > 0 && !doneTimers.has(p.id)) {
        doneTimers.set(
          p.id,
          setTimeout(() => {
            doneTimers.delete(p.id)
            const cur = state.projects.find(x => x.id === p.id)
            if (cur && !cur.runningAgents) notify(p.id, 'done', cur.name, '에이전트 작업이 모두 끝났습니다')
          }, DONE_CONFIRM_MS),
        )
      }
      if (now.p0 > before.p0) notify(p.id, 'p0', p.name, `P0 요청이 ${now.p0 - before.p0}건 늘었습니다 (현재 단계를 막는 문제)`)
      if (now.decisions > before.decisions) notify(p.id, 'decision', p.name, `내가 정해야 할 결정이 ${now.decisions - before.decisions}개 늘었습니다`)
    }
  }
  lastSeen = next
}

function renderNotifyButton() {
  const btn = $('#notify-toggle')
  btn.hidden = !canNotify()
  if (!canNotify()) return
  const on = notifyOn()
  btn.replaceChildren(icon(on ? 'bell' : 'bellOff'))
  btn.title = on ? '데스크톱 알림 켜짐 (눌러서 끄기)' : '데스크톱 알림 꺼짐 (눌러서 켜기): 작업 끝남·P0 요청·결정 대기'
  btn.setAttribute('aria-label', btn.title)
  btn.setAttribute('aria-pressed', String(on))
}

async function toggleNotify() {
  if (notifyOn()) {
    localSet('notify', '')
  } else {
    const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission
    if (perm !== 'granted') {
      toast('브라우저에서 이 페이지의 알림이 막혀 있습니다. 주소창의 사이트 설정에서 허용하세요.', true)
      return renderNotifyButton()
    }
    localSet('notify', '1')
    toast('알림을 켰습니다')
  }
  renderNotifyButton()
}

// ───────────── 데이터 불러오기 ─────────────

let loadingList = false
async function loadProjects() {
  if (loadingList) return
  loadingList = true
  try {
    state.projects = await api('projects')
    state.loaded = true
    watchProjects(state.projects)
    if (!state.projects.some(p => p.id === state.selectedId)) state.selectedId = state.projects[0]?.id ?? null
    renderList()
    renderNewTermButton()
    renderTermTabs()
    if (state.selectedId) await loadDetail()
    else renderDetail()
  } catch (e) {
    toast(e.message, true)
  } finally {
    loadingList = false
  }
}

async function loadDetail() {
  const id = state.selectedId
  if (!id) return
  try {
    const d = await api(`projects/${id}`)
    if (state.selectedId !== id) return
    // Claude 가 일하는 동안 기록이 몇 초마다 바뀐다. 내용이 같으면 그대로 두고, 다르면 선택·펼침을 해치지 않게 다시 그린다
    const json = JSON.stringify(d)
    if (state.detail && json === state.detailJson) return
    state.detailJson = json
    state.detail = d
    refreshDetail()
  } catch (e) {
    toast(e.message, true)
  }
}

/** 상세 안에서 글자를 선택하고 있으면 선택이 풀릴 때까지 다시 그리기를 미룬다 */
function selectingInDetail() {
  const sel = window.getSelection()
  return Boolean(sel && !sel.isCollapsed && sel.rangeCount && $('#detail').contains(sel.getRangeAt(0).commonAncestorContainer))
}
function refreshDetail() {
  if (selectingInDetail()) {
    state.renderPending = true
    return
  }
  state.renderPending = false
  renderDetail()
}
document.addEventListener('selectionchange', () => {
  if (state.renderPending && !selectingInDetail()) refreshDetail()
})

/**
 * 게임을 고른다. 그 게임의 터미널이 열려 있으면 터미널도 그쪽으로 바꾸고, 없으면 지금 터미널을 그대로 둔다.
 * keepTerminal: 터미널 탭을 눌러서 게임을 따라 바꿀 때 (터미널은 이미 골라져 있음)
 */
function select(id, { keepTerminal = false } = {}) {
  state.selectedId = id
  localSet('selected', id)
  state.detail = null
  state.detailJson = null
  renderList()
  renderDetail()
  renderNewTermButton()
  loadDetail()
  if (!keepTerminal) {
    const t = terminalFor(id)
    if (t && t.id !== state.activeTerm) showTerminal(t.id)
    else renderTermTabs()
  }
}

// ───────────── Git 상태 ─────────────

/** 커밋·push 상태 배지들. 다 깨끗하면 아무것도 돌려주지 않는다 */
function gitBadges(g) {
  if (!g) return []
  return [
    g.changedFiles > 0 && h('span', { class: 'badge git', title: `커밋 안 된 파일 ${g.changedFiles}개` }, icon('edit'), g.changedFiles),
    g.ahead > 0 && h('span', { class: 'badge git', title: `push 안 된 커밋 ${g.ahead}개` }, icon('arrowUp'), g.ahead),
    g.behind > 0 && h('span', { class: 'badge git', title: `원격에서 받을 커밋 ${g.behind}개 (마지막 원격 확인 기준)` }, icon('arrowDown'), g.behind),
    !g.upstream && g.lastCommit && h('span', { class: 'badge git', title: `원격 브랜치가 없습니다 (${g.branch} 를 push 한 적 없음)` }, icon('branch'), '원격 없음'),
  ].filter(Boolean)
}

async function fetchRemote(btn) {
  btn.disabled = true
  try {
    await api(`projects/${state.selectedId}/fetch`, { method: 'POST' })
    toast('원격을 확인했습니다')
    loadDetail()
  } catch (e) {
    toast(e.message, true)
  } finally {
    btn.disabled = false
  }
}

function gitCard(g, id) {
  if (!g) return h('div', { class: 'card' }, h('h3', {}, h('span', { class: 'h3-main' }, icon('branch'), 'Git')), h('p', { class: 'empty' }, g === null ? 'Git 저장소가 아닙니다' : 'Git 상태를 읽는 중…'))
  const clean = !g.changedFiles && !g.ahead && !g.behind && g.upstream
  const parts = [g.staged && `스테이징 ${g.staged}`, g.unstaged && `수정 ${g.unstaged}`, g.untracked && `새 파일 ${g.untracked}`, g.conflicts && `충돌 ${g.conflicts}`].filter(Boolean)
  const row = (iconName, label, value, note) => h('div', { class: 'git-row' }, icon(iconName), h('span', { class: 'git-label' }, label), h('strong', {}, value), note && h('span', { class: 'faint' }, note))
  return h(
    'div',
    { class: `card git-card${g.changedFiles || g.ahead ? ' attention' : ''}` },
    h(
      'h3',
      {},
      h('span', { class: 'h3-main' }, icon('branch'), g.upstream ? `${g.branch} → ${g.upstream}` : `${g.branch} (원격 없음)`),
      h(
        'span',
        { class: 'h3-main' },
        h('span', { class: 'faint', title: g.fetchedAt ? new Date(g.fetchedAt).toLocaleString() : '' }, g.fetchedAt ? `원격 확인 ${rel(g.fetchedAt)}` : '원격 확인 안 함'),
        g.upstream && h('button', { class: 'btn small ghost icon-btn', type: 'button', title: '원격 확인 (git fetch): 받을 커밋 수를 새로 셉니다', 'aria-label': '원격 확인', onclick: ev => fetchRemote(ev.currentTarget) }, icon('cycle')),
      ),
    ),
    clean
      ? h('p', { class: 'git-clean' }, icon('check'), '모두 커밋하고 push했습니다')
      : [
          row('edit', '커밋 안 된 파일', String(g.changedFiles), parts.join(' · ')),
          g.upstream && row('arrowUp', 'push 안 된 커밋', String(g.ahead)),
          g.upstream && g.behind > 0 && row('arrowDown', '받을 커밋', String(g.behind), '마지막 원격 확인 기준'),
        ],
    g.lastCommit && h('div', { class: 'git-last', title: new Date(g.lastCommit.at).toLocaleString() }, h('code', {}, g.lastCommit.hash), h('span', { class: 'git-subject' }, g.lastCommit.subject), h('span', { class: 'faint' }, rel(g.lastCommit.at))),
    g.files?.length > 0 &&
      h(
        'details',
        // 펼침 상태는 작업 탭의 단계처럼 다시 그려도 유지한다
        { class: 'git-files', open: state.stageOpen.get(`${id}:git-files`) ?? false, ontoggle: ev => state.stageOpen.set(`${id}:git-files`, ev.currentTarget.open) },
        h('summary', {}, `변경 파일 ${g.changedFiles > g.files.length ? `${g.files.length} / ${g.changedFiles}` : g.files.length}`),
        h('ul', {}, g.files.map(f => h('li', {}, h('code', { class: 'git-code' }, f.code), h('span', {}, f.path)))),
      ),
  )
}

// ───────────── 게임 목록 ─────────────

// 순서 바꾸기: 카드를 끌어 놓거나, 카드에 초점을 두고 Alt+↑/↓
let dragId = null
let listPending = false

/** 새 순서를 화면에 먼저 반영하고 설정에 저장한다 (다른 탭·다음 실행에도 유지) */
async function saveOrder(ids) {
  const byId = new Map(state.projects.map(p => [p.id, p]))
  state.projects = ids.map(id => byId.get(id)).filter(Boolean)
  renderList()
  try {
    await api('config', { method: 'PUT', body: { order: state.projects.map(p => p.path) } })
  } catch (e) {
    toast(e.message, true)
    loadProjects()
  }
}

function moveGame(id, delta) {
  const ids = state.projects.map(p => p.id)
  const i = ids.indexOf(id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= ids.length) return
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  saveOrder(ids)
}

function dropGame(movedId, targetId, after) {
  if (!movedId || movedId === targetId) return
  const ids = state.projects.map(p => p.id).filter(id => id !== movedId)
  ids.splice(ids.indexOf(targetId) + (after ? 1 : 0), 0, movedId)
  saveOrder(ids)
}

/** 끌어 놓을 위치 표시: 카드의 위쪽 절반이면 앞, 아래쪽 절반이면 뒤 */
const dropAfter = (ev, li) => ev.clientY > li.getBoundingClientRect().top + li.offsetHeight / 2

function clearDropMarks() {
  for (const el of document.querySelectorAll('#game-list li')) el.classList.remove('drop-before', 'drop-after', 'dragging')
}

function renderList() {
  // 끄는 도중에 목록을 다시 그리면 끌던 요소가 사라지므로 놓은 뒤에 그린다
  if (dragId) {
    listPending = true
    return
  }
  const list = $('#game-list')
  // 다시 그려도 키보드 초점이 있던 카드에 초점을 돌려준다 (Alt+↑/↓ 를 이어서 누를 수 있게)
  const focusedId = document.activeElement?.closest?.('#game-list li')?.dataset.id
  list.replaceChildren(
    ...state.projects.map(p =>
      h(
        'li',
        {
          draggable: 'true',
          dataset: { id: p.id },
          ondragstart: ev => {
            dragId = p.id
            ev.dataTransfer.effectAllowed = 'move'
            ev.dataTransfer.setData('text/plain', p.name)
            ev.currentTarget.classList.add('dragging')
          },
          ondragover: ev => {
            if (!dragId || dragId === p.id) return
            ev.preventDefault()
            ev.dataTransfer.dropEffect = 'move'
            const after = dropAfter(ev, ev.currentTarget)
            ev.currentTarget.classList.toggle('drop-after', after)
            ev.currentTarget.classList.toggle('drop-before', !after)
          },
          ondragleave: ev => ev.currentTarget.classList.remove('drop-before', 'drop-after'),
          ondrop: ev => {
            ev.preventDefault()
            const after = dropAfter(ev, ev.currentTarget)
            const moved = dragId
            // 끌기를 먼저 끝내야 saveOrder 가 목록을 바로 다시 그린다
            dragId = null
            listPending = false
            clearDropMarks()
            dropGame(moved, p.id, after)
          },
          ondragend: () => {
            dragId = null
            clearDropMarks()
            if (listPending) {
              listPending = false
              renderList()
            }
          },
        },
        h(
          'button',
          {
            // 왼쪽 띠: 내가 정할 것이 있으면 호박색, 에이전트가 일하는 중이면 청록
            class: `game${needsMe(p) ? ' needs-me' : p.runningAgents > 0 ? ' working' : ''}`,
            type: 'button',
            'aria-current': String(p.id === state.selectedId),
            title: '끌어서 순서 바꾸기 (Alt+↑/↓)',
            onclick: () => select(p.id),
            onkeydown: ev => {
              if (!ev.altKey || (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown')) return
              ev.preventDefault()
              moveGame(p.id, ev.key === 'ArrowUp' ? -1 : 1)
            },
          },
          h(
            'div',
            { class: 'game-top' },
            h('span', { class: 'game-name' }, p.name),
            h('span', { class: 'faint game-when', title: [p.version && `v${p.version}`, p.lastActivity && `마지막 활동 ${new Date(p.lastActivity).toLocaleString()}`].filter(Boolean).join('\n') }, rel(p.lastActivity) || (p.version && `v${p.version}`)),
          ),
          h('div', { class: 'game-sub', title: p.hasTodo ? `현재 단계: ${p.current}` : '' }, p.error ?? (p.hasTodo ? p.current : 'TODO.md 없음')),
          !p.error && h('div', { class: 'mini-steps', 'aria-label': `개발 흐름 ${p.pipelineDone}/${p.pipeline.length} 단계 완료` }, p.pipeline.map(s => h('span', { dataset: { s: s.status }, title: `${s.step ?? ''}. ${s.label} — ${STATUS_TEXT[s.status]}` }))),
          gameBadges(p),
        ),
      ),
    ),
  )
  if (focusedId) list.querySelector(`li[data-id="${focusedId}"] .game`)?.focus()
  $('#game-count').textContent = state.projects.length ? `${state.projects.length}개` : ''
  renderSummary()
}

/** 사용자가 직접 할 일이 있는 게임: 결정 대기나 P0 요청 */
const needsMe = p => p.decisions > 0 || p.p0 > 0

/** 목록 카드 아래 한 줄: 왼쪽은 상황(내 차례·일하는 중·요청·규칙), 오른쪽은 Git */
function gameBadges(p) {
  if (p.error) return null
  const left = [
    p.decisions > 0 && h('span', { class: 'badge ask', title: `내가 정해야 할 결정 대기 ${p.decisions}개` }, icon('ask'), p.decisions),
    p.p0 > 0 && h('span', { class: 'badge danger', title: `P0 요청 ${p.p0}건 (현재 단계를 막는 문제)` }, icon('alert'), p.p0),
    p.runningAgents > 0 && h('span', { class: 'badge live', title: `진행 중 에이전트 ${p.runningAgents}명` }, icon('bot'), p.runningAgents),
    !p.runningAgents && p.activeSessions > 0 && h('span', { class: 'badge live', title: '최근 2분 안에 Claude 세션이 움직임' }, icon('terminal')),
    p.openRequests > 0 && h('span', { class: 'badge', title: `열린 타 팀 요청 ${p.openRequests}건` }, icon('inbox'), p.openRequests),
    p.issues?.critical > 0 && h('span', { class: 'badge', title: `반드시 지킬 재발 방지 규칙 ${p.issues.critical}개` }, icon('shield'), p.issues.critical),
    p.handoff?.toClaude > 0 && h('span', { class: 'badge codex', title: `Codex 가 Claude 에게 넘긴 일 ${p.handoff.toClaude}건 (대기·진행)` }, icon('send'), p.handoff.toClaude),
    codexRoles(p).length > 0 && h('span', { class: 'badge codex', title: `지금 Codex 가 맡은 역할: ${codexRoles(p).map(k => ROLE_TITLE[k]).join(', ')}` }, `Codex ${codexRoles(p).map(k => ROLE_UI[k]).join('·')}`),
  ].filter(Boolean)
  const right = gitBadges(p.git)
  if (!left.length && !right.length) return null
  return h('div', { class: 'game-badges' }, left, right.length > 0 && h('span', { class: 'badges git-group' }, right))
}

/** 기본(그림만 Codex)에서 벗어나 Codex 가 맡은 개발·QA 역할 */
const codexRoles = p => ['dev', 'qa'].filter(k => p.roles?.[k] === 'codex')

/** 다음 게임으로: 지금 게임이 목록에 있으면 그다음, 없으면 첫 번째 */
function cycleTo(list, tab) {
  if (!list.length) return
  const i = list.findIndex(p => p.id === state.selectedId)
  const next = list[(i + 1) % list.length]
  if (tab && state.tab !== tab) {
    state.tab = tab
    localSet('tab', tab)
    history.replaceState(null, '', `#${tab}`)
  }
  if (next.id !== state.selectedId) select(next.id)
  else renderDetail()
}

/** 상단 막대: 모든 게임을 합친 "내 차례"와 "일하는 중". 누르면 해당 게임을 차례로 연다 */
function renderSummary() {
  const el = $('#summary')
  if (!state.loaded || !state.projects.length) return el.replaceChildren()
  const mine = state.projects.filter(needsMe)
  const turn = mine.reduce((n, p) => n + p.decisions + p.p0, 0)
  const working = state.projects.filter(p => p.runningAgents > 0)
  const agents = working.reduce((n, p) => n + p.runningAgents, 0)
  const names = (list, f) => list.map(p => `${p.name}: ${f(p)}`).join('\n')
  // replaceChildren 은 false 도 글자로 넣으므로 h() 로 감싸 거른다
  el.replaceChildren(
    ...h('span', {},
    turn > 0 &&
      h(
        'button',
        { class: 'sum turn', type: 'button', title: `${names(mine, p => [p.decisions && `결정 ${p.decisions}`, p.p0 && `P0 ${p.p0}`].filter(Boolean).join(', '))}\n눌러서 다음 게임 보기`, onclick: () => cycleTo(mine, 'overview') },
        icon('ask'),
        '내 차례',
        h('strong', {}, turn),
      ),
    agents > 0 &&
      h(
        'button',
        { class: 'sum live', type: 'button', title: `${names(working, p => `에이전트 ${p.runningAgents}명`)}\n눌러서 다음 게임 보기`, onclick: () => cycleTo(working, 'sessions') },
        h('span', { class: 'pulse', 'aria-hidden': 'true' }),
        '일하는 중',
        h('strong', {}, `${agents}명`),
      ),
    !turn && !agents && h('span', { class: 'sum quiet' }, icon('check'), '기다리는 일 없음'),
    ).childNodes,
  )
}

// ───────────── 상세 ─────────────

const TABS = [
  ['overview', '개요'],
  ['work', '작업'],
  ['teams', '팀·요청'],
  ['issues', '검증 기록'],
  ['sessions', '세션·에이전트'],
]

function sessionLauncher(engine) {
  const claude = engine === 'claude'
  const name = ENGINE_LABEL[engine]
  const last = claude ? 'continue' : 'codex-continue'
  const menuId = 'session-options-' + engine
  const toggle = h('button', { class: 'btn small session-options', type: 'button', title: name + ' 세션 옵션',
    'aria-label': name + ' 세션 옵션', 'aria-controls': menuId, 'aria-expanded': 'false' }, icon('down'))
  const choice = (label, mode) => h('button', { type: 'button', onclick: () => {
    close()
    newTerminal(mode)
  } }, label)
  const menu = h('div', { class: 'menu-pop session-menu', id: menuId, hidden: true },
    choice('새 세션 시작', engine), choice('다른 세션 선택', claude ? 'pick' : 'codex-pick'))
  function close() {
    menu.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
  }
  toggle.addEventListener('click', () => {
    menu.hidden = !menu.hidden
    toggle.setAttribute('aria-expanded', String(!menu.hidden))
    if (!menu.hidden) menu.firstElementChild.focus()
  })
  return h('div', { class: 'session-launch menu', role: 'group', 'aria-label': name + ' 세션',
    onfocusout: e => { if (!e.currentTarget.contains(e.relatedTarget)) close() },
    onkeydown: e => {
      if (menu.hidden) return
      if (e.key === 'Escape') { close(); toggle.focus() }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const next = e.key === 'ArrowDown' ? e.target.nextElementSibling : e.target.previousElementSibling
        const fallback = e.key === 'ArrowDown' ? menu.firstElementChild : menu.lastElementChild
        const target = menu.contains(next) && next ? next : fallback
        target.focus()
      }
    } },
    h('button', { class: 'btn small', type: 'button', title: name + ' 마지막 세션 이어서', onclick: () => newTerminal(last) }, icon(claude ? 'play' : 'terminal'), name),
    toggle, menu,
  )
}

function renderDetail() {
  const root = $('#detail')
  if (!state.loaded) {
    root.replaceChildren(h('p', { class: 'muted' }, '불러오는 중…'))
    return
  }
  if (!state.projects.length) {
    root.replaceChildren(
      h(
        'div',
        { class: 'welcome' },
        h('h1', {}, '아직 등록된 게임이 없습니다'),
        h('p', {}, '설정에서 게임들이 모여 있는 상위 폴더나 게임 폴더를 추가하세요. TODO.md 나 .dev-team 이 있는 폴더를 게임으로 찾습니다.'),
        h('button', { class: 'btn primary', type: 'button', onclick: openSettings }, '게임 폴더 추가'),
      ),
    )
    return
  }
  const d = state.detail
  if (!d) {
    root.replaceChildren(h('p', { class: 'muted' }, '불러오는 중…'))
    return
  }
  if (d.error) {
    root.replaceChildren(h('div', { class: 'welcome' }, h('h1', {}, d.name), h('p', {}, `${d.error}: ${d.path}`)))
    return
  }
  const counts = {
    work: d.tasks.total ? `${d.tasks.done}/${d.tasks.total}` : '',
    teams: d.openRequests || '',
    issues: d.issues.length || '',
    sessions: d.runningAgents || d.activeSessions || '',
  }
  const body = { overview, work, teams, issues, sessions }[state.tab]?.(d) ?? overview(d)
  const scroll = root.scrollTop
  root.replaceChildren(
    h(
      'div',
      { class: 'detail-head' },
      h(
        'div',
        { style: 'min-width:0' },
        h(
          'div',
          { class: 'title-row' },
          h('h1', {}, d.name),
          d.version && h('span', { class: 'ver' }, `v${d.version}`),
          d.todo?.deploy && /^https?:\/\//.test(d.todo.deploy.split(' ')[0]) && h('a', { class: 'btn small ghost', href: d.todo.deploy.split(' ')[0], target: '_blank', rel: 'noreferrer', title: d.todo.deploy.split(' ')[0] }, icon('external'), '배포'),
          iconBtn('folder', `${d.path} (눌러서 경로 복사)`, () => navigator.clipboard?.writeText(d.path).then(() => toast('경로를 복사했습니다'), () => {})),
        ),
        d.todo?.stack && h('div', { class: 'stack', title: d.todo.stack }, d.todo.stack),
      ),
      h(
        'div',
        { class: 'head-actions' },
        sessionLauncher('claude'),
        sessionLauncher('codex'),
      ),
      d.roles && roleSwitch(d),
    ),
    stageRoute(d),
    h(
      'div',
      { class: 'tabs', role: 'tablist' },
      TABS.map(([key, label]) =>
        h(
          'button',
          {
            class: 'tab',
            role: 'tab',
            type: 'button',
            'aria-selected': String(state.tab === key),
            onclick: () => {
              state.tab = key
              localSet('tab', key)
              history.replaceState(null, '', `#${key}`)
              renderDetail()
              $('#detail').scrollTop = 0
            },
          },
          label,
          counts[key] !== '' && h('span', { class: 'count' }, counts[key]),
        ),
      ),
    ),
    body,
  )
  root.scrollTop = scroll
}

const listOrEmpty = (items, empty = '없음') => (items.length ? h('ul', {}, items.map(t => h('li', {}, t))) : h('p', { class: 'empty' }, empty))

/**
 * 기록 글 한 줄을 읽기 쉽게: `코드` 는 코드 글꼴로, 맨 앞 "2026-12-02:" 같은 날짜는 흐린 글자로 뗀다.
 * 글자는 모두 텍스트 노드로만 넣는다.
 */
function richText(text) {
  const s = String(text ?? '')
  const m = /^(\d{4}-\d{2}-\d{2})[:\s]\s*/.exec(s)
  const body = m ? s.slice(m[0].length) : s
  const parts = body.split(/`([^`]+)`/).map((p, i) => (i % 2 ? h('code', {}, p) : p))
  return [m && h('span', { class: 'when' }, m[1]), ...parts]
}

/** 펼침 상태는 작업 탭의 단계처럼 다시 그려도 유지한다 */
const opened = key => state.stageOpen.get(key) ?? false
function toggleOpen(key) {
  state.stageOpen.set(key, !opened(key))
  renderDetail()
}

/**
 * 긴 기록 목록: 처음엔 앞의 몇 개만, 한 항목은 두 줄까지만 보인다.
 * "더 보기"를 누르면 모두 펼치고 잘린 글도 끝까지 보인다.
 */
function moreList(items, key, { limit = 3, empty = '없음' } = {}) {
  if (!items.length) return h('p', { class: 'empty' }, empty)
  const open = opened(key)
  const shown = open ? items : items.slice(0, limit)
  const hidden = items.length - limit
  return [
    h('ul', { class: `rec-list${open ? '' : ' clamped'}` }, shown.map(t => h('li', { title: open ? false : String(t) }, h('span', { class: 'rec-text' }, richText(t))))),
    (hidden > 0 || open || items.some(t => String(t).length > 90)) &&
      h('button', { class: 'more', type: 'button', 'aria-expanded': String(open), onclick: () => toggleOpen(key) }, icon(open ? 'up' : 'down'), open ? '접기' : hidden > 0 ? `${hidden}개 더 보기` : '전체 보기'),
  ]
}

/**
 * 진행 노선: 8단계를 정거장으로 잇는다. 지나온 구간은 실선, 남은 구간은 점선, 지금 단계는 크게.
 * 개발 단계(6)에 있으면 작업 목록 진행도를 함께 보여 준다.
 */
function stageRoute(d) {
  const cur = d.pipeline.find(s => s.status === 'doing') ?? d.pipeline.find(s => s.status === 'todo')
  const showTasks = cur && cur.step === 6 && d.tasks.total > 0
  return h(
    'ol',
    { class: 'route', 'aria-label': `개발 흐름: ${d.pipeline.length}단계 중 ${d.pipelineDone}단계 완료` },
    d.pipeline.map(s => {
      const isCur = s === cur
      return h(
        'li',
        {
          class: `station${isCur ? ' current' : ''}`,
          dataset: { s: s.status },
          'aria-current': isCur ? 'step' : false,
          title: [`${s.step ? `${s.step}단계 ` : ''}${s.label}: ${STATUS_TEXT[s.status]}`, s.note].filter(Boolean).join('\n'),
        },
        h('span', { class: 'mark' }, s.status === 'done' ? icon('check') : s.status === 'skipped' ? icon('minus') : (s.step ?? '')),
        h('span', { class: 'station-label' }, s.label),
        isCur && h('span', { class: 'station-note' }, s.status === 'doing' ? (showTasks ? `작업 ${d.tasks.done}/${d.tasks.total}` : '진행 중') : '다음 차례'),
      )
    }),
  )
}

/** 개요 맨 위: 사용자가 직접 정하거나 풀어야 할 것 (결정 대기, P0 요청) */
function turnBand(d, reqP0) {
  const pending = (d.todo?.pending ?? []).filter(p => p.status !== 'done')
  if (!pending.length && !reqP0.length) return null
  return h(
    'section',
    { class: 'turn-band', 'aria-label': '내 차례' },
    h('h2', {}, '내 차례', h('span', { class: 'turn-count' }, pending.length + reqP0.length)),
    h(
      'ul',
      {},
      pending.map(p => h('li', {}, h('span', { class: 'turn-kind', title: '결정 대기: TODO.md 에서 체크하면 사라집니다' }, icon('ask'), '결정'), h('span', {}, p.text))),
      reqP0.map(r => h('li', { class: 'p0' }, h('span', { class: 'turn-kind', title: '현재 단계를 막는 P0 요청' }, icon('alert'), 'P0'), h('span', {}, r.title, h('span', { class: 'faint' }, ` ${r.id}, ${route(r)}`)))),
    ),
  )
}

/** 지금 일하는 에이전트 한 줄 요약. 누르면 세션·에이전트 탭 */
function liveBand(d) {
  const running = d.live
    .filter(l => l.active)
    .flatMap(l => Object.entries(l.roles ?? {}).filter(([, s]) => s.status === 'running').map(([r, s]) => ({ name: l.labels?.[r] ?? ROLE_LABEL[r] ?? r, task: s.task })))
  if (!running.length && !d.runningAgents) return null
  const task = d.live.find(l => l.active && l.task)?.task
  return h(
    'button',
    {
      class: 'live-band',
      type: 'button',
      title: '눌러서 세션·에이전트 보기',
      onclick: () => {
        state.tab = 'sessions'
        localSet('tab', 'sessions')
        history.replaceState(null, '', '#sessions')
        renderDetail()
      },
    },
    h('span', { class: 'pulse', 'aria-hidden': 'true' }),
    h('strong', {}, `일하는 중 ${d.runningAgents || running.length}명`),
    task && h('span', { class: 'live-task' }, task),
    h('span', { class: 'live-who' }, running.map(r => (r.task ? `${r.name}: ${r.task}` : r.name)).join(', ')),
  )
}

/** 역할 담당 스위치: 그림 / 개발 / QA 를 Claude 와 Codex 중 누가 맡는지 (.dev-team/roles.json) */
function roleSwitch(d) {
  return h(
    'div',
    { class: 'roles', role: 'group', 'aria-label': '역할 담당 (Claude 또는 Codex)' },
    ROLE_KEYS.map(k =>
      h(
        'div',
        { class: 'role-switch', title: `${ROLE_TITLE[k]}: 지금 ${ENGINE_LABEL[d.roles[k]]} 담당` },
        h('span', { class: 'role-name' }, ROLE_UI[k]),
        ['claude', 'codex'].map(en =>
          h('button', { type: 'button', class: 'seg', dataset: { engine: en }, 'aria-pressed': String(d.roles[k] === en), onclick: () => switchRole(k, en) }, ENGINE_LABEL[en]),
        ),
      ),
    ),
  )
}

async function switchRole(role, engine) {
  if (state.detail?.roles?.[role] === engine) return
  try {
    await api(`projects/${state.selectedId}/roles`, { method: 'PUT', body: { role, engine } })
    toast(`${ROLE_TITLE[role]}: 이제 ${ENGINE_LABEL[engine]} 담당`)
    loadDetail()
  } catch (e) {
    toast(e.message, true)
  }
}

/** Codex 와 주고받는 일 (.dev-team/handoff/): 끝나지 않은 것 전부와 최근 끝난 것 3개 */
function handoffCard(d) {
  const list = d.handoffs ?? []
  const open = list.filter(x => x.status !== '완료')
  const done = list.filter(x => x.status === '완료').slice(-3).reverse()
  const waiting = to => list.some(x => x.to === to && x.status === '대기')
  return h(
    'div',
    { class: 'card handoff-card' },
    h('h3', {}, h('span', { class: 'h3-main' }, icon('send'), 'Codex와 주고받는 일'), open.length > 0 && h('span', { class: 'faint' }, `진행 중 ${open.length}`)),
    list.length
      ? h(
          'ul',
          { class: 'handoff-list' },
          [...open, ...done].map(x =>
            h(
              'li',
              { dataset: { s: x.status }, title: [`.dev-team/handoff/${x.id}.md`, x.files && `바꿔도 되는 파일: ${x.files}`].filter(Boolean).join('\n') },
              h('span', { class: 'ho-dir' }, `${ENGINE_LABEL[x.from] ?? x.from} → ${ENGINE_LABEL[x.to] ?? x.to}`),
              h('span', { class: 'ho-title' }, x.title, x.item && h('span', { class: 'ho-item', title: x.folder }, ` ${x.item} · ${x.branch}`)),
              h('span', { class: 'ho-status' }, x.status || '?'),
            ),
          ),
        )
      : h('p', { class: 'empty' }, 'Codex 담당 역할의 일은 Claude 가 handoff 로 넘기고, Codex 도 Claude 에게 넘길 수 있습니다.'),
    (waiting('codex') || waiting('claude')) &&
      h(
        'div',
        { class: 'ho-actions' },
        waiting('codex') && h('button', { class: 'btn small', type: 'button', title: '이 게임의 Codex 터미널에 "handoff 확인"을 보냅니다. 없으면 새로 엽니다', onclick: () => sendHandoff('codex') }, icon('send'), 'Codex에 전달'),
        waiting('claude') && h('button', { class: 'btn small', type: 'button', title: '이 게임의 Claude 터미널에 "handoff 확인"을 보냅니다. 없으면 새로 엽니다', onclick: () => sendHandoff('claude') }, icon('send'), 'Claude에 전달'),
      ),
  )
}

/** 상대 세션 깨우기: 이 게임의 실행 중인 터미널이 있으면 입력하고, 없으면 그 메시지를 첫 메시지로 새로 연다 */
function sendHandoff(engine) {
  const t = state.terminals.filter(x => x.projectId === state.selectedId && !x.exited && engineOf(x) === engine).at(-1)
  if (!t) return newTerminal(engine, undefined, HANDOFF_ASK[engine])
  showTerminal(t.id)
  wsSend({ t: 'in', id: t.id, data: `${HANDOFF_ASK[engine]}\r` })
}

function overview(d) {
  const t = d.todo
  const reqP0 = d.requests.filter(r => r.priority === 'P0' && ['open', 'accepted', 'in_progress'].includes(r.status))
  return h(
    'div',
    { class: 'overview' },
    !d.hasTodo && h('p', { class: 'hint-line' }, icon('next'), 'TODO.md 가 없습니다. 터미널에서 /gamestudio:next 로 시작하면 진행 단계가 기록됩니다.'),
    turnBand(d, reqP0),
    liveBand(d),
    h(
      'div',
      { class: 'grid-2' },
      h('div', { class: 'card' }, h('h3', {}, '현재 상태', t?.stateDate && h('span', { class: 'faint' }, t.stateDate)), moreList(t?.state ?? [], `${d.id}:state`, { limit: 4 })),
      h('div', { class: 'card' }, h('h3', {}, '다음 할 일'), moreList(t?.next ?? [], `${d.id}:next`, { limit: 4 })),
      handoffCard(d),
      gitCard(d.git, d.id),
      h('div', { class: 'card' }, h('h3', {}, '최근 결정 기록'), moreList((t?.decisions ?? []).slice(-5).reverse(), `${d.id}:decisions`)),
    ),
  )
}

/** 상대가 따로 브랜치에서 만드는 중인 항목이면 표시 (작업 항목 병렬 개발) */
function itemOwner(d, id) {
  const x = id && d.handoffs?.find(h => h.item === id && h.status !== '완료')
  return x && h('span', { class: 'badge codex item-owner', title: `${x.id}: ${x.folder} 에서 작업 (${x.status})` }, `${ENGINE_LABEL[x.to] ?? x.to} · ${x.branch} · ${x.status}`)
}

function work(d) {
  const t = d.todo
  if (!t) return h('p', { class: 'empty' }, 'TODO.md 가 없습니다. /gamestudio:roadmap 으로 단계 계획을 만들면 여기에 표시됩니다.')
  const firstOpen = t.stages.findIndex(s => s.status !== 'done')
  return h(
    'div',
    {},
    t.completed.length > 0 &&
      h(
        'div',
        { class: 'card', style: 'margin-bottom:14px' },
        h('h3', {}, '완료된 단계'),
        h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, '단계'), h('th', {}, '내용'), h('th', {}, '버전·커밋'))), h('tbody', {}, t.completed.map(r => h('tr', {}, r.slice(0, 3).map(c => h('td', {}, c))))))),
      ),
    t.stages.length === 0 && h('p', { class: 'empty' }, '작업 목록에 단계가 없습니다.'),
    t.stages.map((s, i) => {
      const done = s.items.filter(x => x.status === 'done' || x.status === 'skipped').length
      const key = `${d.id}:${s.key}`
      return h(
        'details',
        {
          class: 'stage',
          open: state.stageOpen.get(key) ?? (i === firstOpen || s.status === 'doing'),
          ontoggle: ev => state.stageOpen.set(key, ev.currentTarget.open),
        },
        h(
          'summary',
          {},
          h('span', { class: 'stage-key' }, `${s.key}단계`),
          h('span', { class: 'stage-name' }, dot(s.status), h('span', { class: 'stage-title' }, s.title)),
          h('span', { class: 'stage-prog' }, s.items.length ? `${done}/${s.items.length}` : ''),
        ),
        h(
          'div',
          { class: 'stage-body' },
          h(
            'dl',
            { class: 'meta' },
            [
              ['목적(왜)', s.purpose],
              ['완료 조건', s.done],
              ['범위 밖', s.outOfScope],
              ['위험', s.risk],
            ]
              .filter(([, v]) => v)
              .map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]),
          ),
          s.items.length
            ? h(
                'ul',
                { class: 'items' },
                s.items.map(it => h('li', {}, dot(it.status), h('span', { class: 'iid' }, it.id), h('span', {}, it.text, itemOwner(d, it.id), it.why && h('span', { class: 'why' }, `왜: ${it.why}`)))),
              )
            : h('p', { class: 'empty' }, '항목 없음'),
        ),
      )
    }),
    h('div', { class: 'grid-2', style: 'margin-top:14px' }, h('div', { class: 'card' }, h('h3', {}, '코드가 정한 해석'), moreList(t.interpretations, `${d.id}:interp`, { limit: 5 })), h('div', { class: 'card' }, h('h3', {}, '결정 기록'), moreList([...t.decisions].reverse(), `${d.id}:alldecisions`, { limit: 5 }))),
  )
}

function teams(d) {
  const isOpen = r => ['open', 'accepted', 'in_progress'].includes(r.status)
  const reqs = state.reqFilter === 'open' ? d.requests.filter(isOpen) : d.requests
  const setFilter = f => () => {
    state.reqFilter = f
    renderDetail()
  }
  return h(
    'div',
    {},
    h(
      'div',
      { class: 'card', style: 'margin-bottom:14px' },
      h(
        'h3',
        {},
        '타 팀 요청',
        h(
          'span',
          { class: 'filter' },
          h('button', { class: 'btn small ghost', type: 'button', 'aria-pressed': String(state.reqFilter === 'open'), onclick: setFilter('open') }, `열린 요청 ${d.requests.filter(isOpen).length}`),
          h('button', { class: 'btn small ghost', type: 'button', 'aria-pressed': String(state.reqFilter === 'all'), onclick: setFilter('all') }, `전체 ${d.requests.length}`),
        ),
      ),
      reqs.length
        ? h(
            'div',
            { class: 'table-wrap' },
            h(
              'table',
              {},
              h('thead', {}, h('tr', {}, ['ID', '순위', '방향', '유형', '제목', '상태', '접수'].map(c => h('th', {}, c)))),
              h(
                'tbody',
                {},
                reqs.map(r =>
                  h(
                    'tr',
                    { class: isOpen(r) ? '' : 'closed', title: r.priorityReason ? `우선순위 근거: ${r.priorityReason}` : '' },
                    h('td', {}, r.id),
                    h('td', {}, h('span', { class: 'prio', dataset: { p: r.priority } }, r.priority)),
                    h('td', { class: 'nowrap' }, route(r)),
                    h('td', { class: 'nowrap' }, r.kind === 'feedback' ? '피드백' : '요구'),
                    h('td', {}, r.title),
                    h('td', {}, REQ_STATUS[r.status] ?? r.status),
                    h('td', {}, r.createdAt),
                  ),
                ),
              ),
            ),
          )
        : h('p', { class: 'empty' }, '요청이 없습니다'),
    ),
    h(
      'div',
      { class: 'grid-2' },
      d.teams.map(t =>
        h(
          'div',
          { class: 'card' },
          h('h3', {}, t.label, t.todo.length > 0 && h('span', { class: 'faint' }, `할 일 ${t.todo.length}`)),
          t.goal && h('p', { class: 'team-goal', title: t.goal }, richText(t.goal)),
          teamTodo(t, d.id),
          h('h4', { class: 'sub-head' }, '최근 업무 기록'),
          t.worklog.length
            ? h(
                'ul',
                { class: 'log-list' },
                t.worklog.map((w, i) => {
                  const key = `${d.id}:log:${t.key}:${i}:${w.title}`
                  return h(
                    'li',
                    {},
                    h(
                      'details',
                      { open: opened(key), ontoggle: ev => state.stageOpen.set(key, ev.currentTarget.open) },
                      h('summary', {}, h('span', { class: 'log-title' }, w.title), h('span', { class: 'when' }, w.date)),
                      w.lines.length > 0 && h('ul', { class: 'rec-list' }, w.lines.map(l => h('li', {}, richText(l)))),
                    ),
                  )
                }),
              )
            : h('p', { class: 'empty' }, '기록 없음'),
        ),
      ),
    ),
  )
}

/** 팀 할 일: 우선순위 표시와 한 줄 제목. 4개 넘으면 더 보기 */
function teamTodo(t, id) {
  if (!t.todo.length) return h('p', { class: 'empty' }, '할 일 없음')
  const key = `${id}:todo:${t.key}`
  const open = opened(key)
  const shown = open ? t.todo : t.todo.slice(0, 4)
  return [
    h(
      'ul',
      { class: 'todo-list' },
      shown.map(x => h('li', { title: [x.item, x.status].filter(Boolean).join('\n') }, h('span', { class: 'prio', dataset: { p: x.priority } }, x.priority), h('span', { class: 'todo-text' }, richText(x.item)), x.status && h('span', { class: 'todo-status' }, x.status))),
    ),
    t.todo.length > 4 && h('button', { class: 'more', type: 'button', 'aria-expanded': String(open), onclick: () => toggleOpen(key) }, icon(open ? 'up' : 'down'), open ? '접기' : `${t.todo.length - 4}개 더 보기`),
  ]
}

function issues(d) {
  if (!d.issues.length) return h('p', { class: 'empty' }, '검증 문제 기록이 없습니다. dev-cycle 의 QA 단계에서 문제가 나오면 docs/verification-issues.md 에 쌓입니다.')
  const LEVEL = { critical: '반드시 지킬 규칙', warning: '주의', note: '기록' }
  return h(
    'div',
    {},
    d.issues.map(i =>
      h(
        'details',
        { class: 'issue', dataset: { l: i.level }, open: opened(`${d.id}:issue:${i.id}`), ontoggle: ev => state.stageOpen.set(`${d.id}:issue:${i.id}`, ev.currentTarget.open) },
        h(
          'summary',
          {},
          h('span', { class: 'issue-title' }, h('span', { class: 'issue-id', title: LEVEL[i.level] }, i.id), h('span', { class: 'issue-name' }, i.title), h('span', { class: 'issue-count', title: `${i.count}번 나옴` }, `${i.count}회`)),
          i.rule && h('span', { class: 'issue-rule', title: '예방 규칙' }, icon('shield'), h('span', {}, richText(i.rule))),
        ),
        h(
          'dl',
          { class: 'issue-meta' },
          [
            ['원인', i.cause],
            ['확인', i.check],
            ['발생', i.occurred],
          ]
            .filter(([, v]) => v)
            .map(([k, v]) => [h('dt', {}, k), h('dd', {}, richText(v))]),
        ),
      ),
    ),
  )
}

function orgTree(live) {
  const label = r => live.labels?.[r] ?? ROLE_LABEL[r] ?? r
  const role = r => {
    const st = live.roles?.[r] ?? { status: 'waiting', runs: 0 }
    return h(
      'div',
      { class: `role${st.status === 'waiting' ? ' idle' : ''}` },
      dot(st.status),
      h('span', {}, label(r)),
      st.status !== 'waiting' && h('span', { class: 'faint' }, STATUS_TEXT[st.status] + (st.runs > 1 ? ` · ${st.runs}회차` : '') + (st.detail ? ` · ${st.detail}` : '')),
      st.status === 'running' && st.task && h('span', { class: 'task' }, `— ${st.task}`),
    )
  }
  return h(
    'div',
    { class: 'org' },
    h('div', { class: 'role' }, dot(live.active && Object.values(live.roles ?? {}).some(s => s.status === 'running') ? 'running' : 'waiting'), h('strong', {}, '총괄 디렉터 (메인 세션)')),
    (live.teams ?? []).map(t => {
      const busy = [t.lead, ...t.members].some(r => (live.roles?.[r]?.status ?? 'waiting') !== 'waiting')
      return h('div', { class: 'org-team' }, role(t.lead), busy ? h('div', { class: 'org-team' }, t.members.map(role)) : h('div', { class: 'faint', style: 'font-size:12px;margin-left:18px' }, `팀원 ${t.members.length}명`))
    }),
    (live.extra ?? []).filter(r => live.roles?.[r]).map(r => h('div', { style: 'margin-top:6px' }, role(r))),
  )
}

function sessions(d) {
  const activeLive = d.live.filter(l => l.active)
  const pastLive = d.live.filter(l => !l.active && l.task)
  return h(
    'div',
    {},
    h(
      'div',
      { class: 'grid-2', style: 'margin-bottom:14px' },
      activeLive.length
        ? activeLive.map(l => h('div', { class: 'card' }, h('h3', {}, '조직 현황 · 진행 중', h('span', { class: 'faint' }, rel(l.updatedAt))), l.task && h('p', { style: 'margin:0 0 8px' }, `작업: ${l.task}`), orgTree(l)))
        : h('div', { class: 'card' }, h('h3', {}, '조직 현황'), h('p', { class: 'empty', title: '터미널에서 /dev-team <작업> 으로 맡기면 팀장·팀원 진행 상황이 여기에 보입니다' }, '진행 중인 조직 작업이 없습니다')),
      pastLive.length > 0 && h('div', { class: 'card' }, h('h3', {}, '최근 조직 작업'), listOrEmpty(pastLive.slice(0, 5).map(l => `${l.task} · ${rel(l.updatedAt)}${l.ended ? ' · 세션 종료' : ''}`))),
    ),
    h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Claude · Codex 세션', h('span', { class: 'faint' }, `최근 ${d.sessions.length}개`)),
      d.sessions.length
        ? d.sessions.map(s =>
            h(
              'div',
              { class: 'session' },
              h(
                'div',
                { class: 'session-top' },
                h(
                  'div',
                  { style: 'min-width:0' },
                  h('div', { class: 'session-title', title: s.title }, s.title),
                  h('div', { class: 'session-meta' }, h('span', { class: s.engine === 'codex' ? 'badge codex' : 'badge' }, ENGINE_LABEL[s.engine] ?? 'Claude'), h('span', { title: `세션 ${s.id}` }, rel(s.updatedAt)), s.agents.length > 0 && h('span', { title: `서브에이전트 ${s.agents.length}개` }, icon('bot'), s.agents.length)),
                ),
                h('div', { class: 'head-actions' }, s.active && h('span', { class: 'badge live', title: '최근 2분 안에 움직임' }, '활동 중'), iconBtn('terminal', '이 세션을 터미널에서 재개', () => newTerminal(s.engine === 'codex' ? 'codex-resume' : 'resume', s.id), '')),
              ),
              s.agents.length > 0 &&
                h(
                  'ul',
                  { class: 'agents' },
                  s.agents.slice(0, 12).map(a =>
                    h('li', {}, dot(a.status), h('span', {}, ROLE_LABEL[a.role] ?? a.type), h('span', { class: 'muted' }, a.description), h('span', { class: 'faint' }, `${a.model} · ${rel(a.updatedAt)}`)),
                  ),
                ),
            ),
          )
        : h('p', { class: 'empty' }, '이 폴더에서 실행한 Claude 또는 Codex 세션이 없습니다.'),
    ),
  )
}

// ───────────── 터미널 ─────────────

const views = new Map() // 터미널 id → { term, fit, el, attached }
const TERM_THEME = {
  background: '#101318',
  foreground: '#dfe2e8',
  cursor: '#f0a63a',
  cursorAccent: '#101318',
  selectionBackground: '#f0a63a40',
  black: '#1b1f26',
  brightBlack: '#6f7786',
}

function ensureView(item) {
  if (views.has(item.id)) return views.get(item.id)
  const el = h('div', { class: 'term-view', hidden: true })
  $('#term-host').append(el)
  const term = new window.Terminal({
    fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--mono') || 'Consolas, monospace',
    fontSize: 13,
    cursorBlink: true,
    scrollback: 5000,
    allowProposedApi: true,
    theme: TERM_THEME,
  })
  const fit = new window.FitAddon.FitAddon()
  term.loadAddon(fit)
  term.loadAddon(new window.WebLinksAddon.WebLinksAddon())
  term.open(el)
  // 글자를 선택한 채 Ctrl+C 는 복사 (선택이 없으면 그대로 중단 신호를 보냄)
  term.attachCustomKeyEventHandler(ev => {
    if (ev.type === 'keydown' && ev.ctrlKey && (ev.key === 'c' || ev.key === 'C') && term.hasSelection()) {
      navigator.clipboard?.writeText(term.getSelection()).catch(() => {})
      term.clearSelection()
      return false
    }
    return true
  })
  term.onData(data => wsSend({ t: 'in', id: item.id, data }))
  term.onResize(({ cols, rows }) => wsSend({ t: 'resize', id: item.id, cols, rows }))
  const view = { term, fit, el, attached: false }
  views.set(item.id, view)
  return view
}

function attachView(id) {
  const v = views.get(id)
  if (v && !v.attached && ws?.readyState === WebSocket.OPEN) {
    v.attached = true
    wsSend({ t: 'attach', id })
  }
}

function fitActive() {
  const v = views.get(state.activeTerm)
  if (!v || $('#term-panel').classList.contains('collapsed')) return
  try {
    v.fit.fit()
    wsSend({ t: 'resize', id: state.activeTerm, cols: v.term.cols, rows: v.term.rows })
  } catch {
    // 숨겨져 있어 크기를 잴 수 없음
  }
}

/** 게임 id → 그 게임에서 마지막으로 본 터미널 id */
const lastTermOf = new Map()

/** 게임에 해당하는 터미널: 마지막으로 본 것 → 실행 중인 것 중 최근 → 아무거나 최근 */
function terminalFor(projectId) {
  const mine = state.terminals.filter(t => t.projectId === projectId)
  return mine.find(t => t.id === lastTermOf.get(projectId)) ?? mine.filter(t => !t.exited).at(-1) ?? mine.at(-1) ?? null
}

/** 터미널 탭을 눌렀을 때: 터미널을 바꾸고, 다른 게임의 터미널이면 게임도 따라 바꾼다 */
function pickTerminal(t) {
  showTerminal(t.id)
  if (t.projectId !== state.selectedId && state.projects.some(p => p.id === t.projectId)) select(t.projectId, { keepTerminal: true })
}

function showTerminal(id, { focus = true } = {}) {
  state.activeTerm = id
  const item = state.terminals.find(t => t.id === id)
  if (item) lastTermOf.set(item.projectId, id)
  for (const [tid, v] of views) v.el.hidden = tid !== id
  renderTermTabs()
  if (id) {
    attachView(id)
    requestAnimationFrame(() => {
      fitActive()
      if (focus) views.get(id)?.term.focus()
    })
  }
}

// 터미널 탭 순서 바꾸기: 탭을 끌어 놓거나, 탭에 초점을 두고 Alt+←/→. 순서는 서버가 기억한다 (서버를 끄면 터미널과 함께 사라짐)
let termDragId = null

async function saveTermOrder(ids) {
  const byId = new Map(state.terminals.map(t => [t.id, t]))
  state.terminals = ids.map(id => byId.get(id)).filter(Boolean)
  renderTermTabs()
  try {
    await api('terminals/order', { method: 'PUT', body: { ids } })
  } catch (e) {
    toast(e.message, true)
  }
}

function moveTerm(id, delta) {
  const ids = state.terminals.map(t => t.id)
  const i = ids.indexOf(id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= ids.length) return
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  saveTermOrder(ids)
}

/** 탭의 왼쪽 절반이면 앞, 오른쪽 절반이면 뒤 */
const termDropAfter = (ev, el) => ev.clientX > el.getBoundingClientRect().left + el.offsetWidth / 2

function renderTermTabs() {
  const tabs = $('#term-tabs')
  const focusedId = document.activeElement?.closest?.('.term-tab')?.dataset.id
  const clearMarks = () => tabs.querySelectorAll('.term-tab').forEach(el => el.classList.remove('drop-before', 'drop-after', 'dragging'))
  tabs.replaceChildren(
    ...state.terminals.map(t =>
      h(
        'div',
        {
          // 지금 보고 있는 게임이 아닌 터미널은 흐리게 보인다
          class: `term-tab${t.exited ? ' exited' : ''}${t.projectId !== state.selectedId ? ' other-game' : ''}`,
          role: 'tab',
          tabindex: '0',
          draggable: 'true',
          dataset: { id: t.id },
          'aria-selected': String(t.id === state.activeTerm),
          title: `${t.command}
끌어서 순서 바꾸기 (Alt+←/→)`,
          onclick: () => pickTerminal(t),
          onkeydown: ev => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault()
              pickTerminal(t)
            } else if (ev.altKey && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
              ev.preventDefault()
              moveTerm(t.id, ev.key === 'ArrowLeft' ? -1 : 1)
            }
          },
          ondragstart: ev => {
            termDragId = t.id
            ev.dataTransfer.effectAllowed = 'move'
            ev.dataTransfer.setData('text/plain', t.title)
            ev.currentTarget.classList.add('dragging')
          },
          ondragover: ev => {
            if (!termDragId || termDragId === t.id) return
            ev.preventDefault()
            const after = termDropAfter(ev, ev.currentTarget)
            ev.currentTarget.classList.toggle('drop-after', after)
            ev.currentTarget.classList.toggle('drop-before', !after)
          },
          ondragleave: ev => ev.currentTarget.classList.remove('drop-before', 'drop-after'),
          ondrop: ev => {
            ev.preventDefault()
            const moved = termDragId
            termDragId = null
            clearMarks()
            if (!moved || moved === t.id) return
            const ids = state.terminals.map(x => x.id).filter(id => id !== moved)
            ids.splice(ids.indexOf(t.id) + (termDropAfter(ev, ev.currentTarget) ? 1 : 0), 0, moved)
            saveTermOrder(ids)
          },
          ondragend: () => {
            termDragId = null
            clearMarks()
          },
        },
        h('span', { class: 'state', 'aria-label': t.exited ? '종료됨' : '실행 중' }),
        h('span', { class: 'label' }, t.title),
        h(
          'button',
          {
            class: 'close',
            type: 'button',
            title: t.exited ? '닫기' : '종료하고 닫기',
            'aria-label': '터미널 닫기',
            onclick: ev => {
              ev.stopPropagation()
              closeTerminal(t)
            },
          },
          '×',
        ),
      ),
    ),
  )
  if (focusedId) tabs.querySelector(`.term-tab[data-id="${focusedId}"]`)?.focus()
  renderQuick()
  // 열린 터미널이 없으면 탭 줄만 남기고 아래 칸을 줄여 상세 화면에 자리를 준다
  const empty = !state.terminals.length
  $('#term-panel').classList.toggle('empty', empty)
  if (empty) tabs.append(h('span', { class: 'term-hint', title: '브라우저를 새로 고쳐도 터미널은 계속 실행됩니다' }, icon('terminal'), state.selectedId ? '터미널 없음: 위의 Claude 버튼이나 오른쪽 + 로 엽니다' : '게임을 먼저 등록하세요'))
  requestAnimationFrame(fitActive)
}

/** 빠른 명령을 받을 수 있는 터미널: 지금 보고 있는, 실행 중인 Claude 또는 Codex 터미널 */
const quickTarget = () => {
  const t = state.terminals.find(x => x.id === state.activeTerm)
  return t && !t.exited && t.mode !== 'shell' ? t : null
}

function renderQuick() {
  const target = quickTarget()
  const commands = target && engineOf(target) === 'codex' ? QUICK_CODEX : QUICK
  $('#quick').replaceChildren(
    h('span', { class: 'label', title: '빠른 명령: 지금 보는 Claude 또는 Codex 터미널에 입력합니다' }, icon('zap')),
    ...commands.map(q =>
      h(
        'button',
        {
          class: 'btn small ghost',
          type: 'button',
          title: `${q.title}\n${q.text.trim()}${target ? '' : '\n실행 중인 Claude 또는 Codex 터미널을 열면 쓸 수 있습니다'}`,
          'aria-label': q.title,
          disabled: !target,
          onclick: () => {
            const t = quickTarget()
            if (!t) return
            wsSend({ t: 'in', id: t.id, data: q.text + (q.enter ? '\r' : '') })
            views.get(t.id)?.term.focus()
          },
        },
        icon(q.icon),
        h('span', { class: 'q-label' }, q.label),
      ),
    ),
  )
}

function renderNewTermButton() {
  $('#new-term').disabled = !state.selectedId
}

async function newTerminal(mode, resumeId, prompt) {
  if (!state.selectedId) return
  $('#new-term-menu').hidden = true
  setCollapsed(false)
  try {
    const item = await api('terminals', { method: 'POST', body: { projectId: state.selectedId, mode, resumeId, prompt, cols: 120, rows: 30 } })
    upsertTerminal(item)
    showTerminal(item.id)
  } catch (e) {
    toast(e.message, true)
  }
}

async function closeTerminal(t) {
  if (!t.exited && !confirm(`"${t.title}" 터미널을 종료할까요? 실행 중인 작업도 함께 끝납니다.`)) return
  try {
    await api(`terminals/${t.id}`, { method: 'DELETE' })
  } catch (e) {
    toast(e.message, true)
  }
}

function upsertTerminal(item) {
  const i = state.terminals.findIndex(t => t.id === item.id)
  if (i >= 0) state.terminals[i] = item
  else state.terminals.push(item)
  ensureView(item)
}

/** 서버의 터미널 목록과 맞춘다 (다른 탭에서 열고 닫은 것 포함) */
function syncTerminals(items) {
  const ids = new Set(items.map(i => i.id))
  for (const [id, v] of views) {
    if (!ids.has(id)) {
      v.term.dispose()
      v.el.remove()
      views.delete(id)
    }
  }
  state.terminals = items
  for (const item of items) ensureView(item)
  // 보던 터미널이 닫혔으면 지금 게임의 터미널을 먼저, 없으면 가장 최근 터미널을 보여 준다
  const before = state.activeTerm
  if (!ids.has(state.activeTerm)) state.activeTerm = (terminalFor(state.selectedId) ?? items.at(-1))?.id ?? null
  // 순서만 바뀐 경우처럼 보던 터미널이 그대로면 초점을 뺏지 않는다
  showTerminal(state.activeTerm, { focus: state.activeTerm !== before })
}

function setCollapsed(c) {
  $('#term-panel').classList.toggle('collapsed', c)
  const toggle = $('#term-toggle')
  toggle.replaceChildren(icon(c ? 'up' : 'down'))
  toggle.title = c ? '터미널 펴기' : '터미널 접기'
  toggle.setAttribute('aria-label', toggle.title)
  localSet('termCollapsed', c ? '1' : '')
  if (!c) requestAnimationFrame(fitActive)
}

// 터미널 높이 조절
function setupSplitter() {
  const panel = $('#term-panel')
  const saved = Number(localGet('termHeight'))
  if (saved > 80) panel.style.setProperty('--term-h', `${saved}px`)
  const splitter = $('#splitter')
  splitter.addEventListener('pointerdown', ev => {
    splitter.setPointerCapture(ev.pointerId)
    splitter.classList.add('dragging')
    const move = e => {
      const height = Math.min(window.innerHeight - 160, Math.max(120, window.innerHeight - e.clientY))
      panel.style.setProperty('--term-h', `${height}px`)
      localSet('termHeight', String(Math.round(height)))
      if (panel.classList.contains('collapsed')) setCollapsed(false)
    }
    const up = () => {
      splitter.classList.remove('dragging')
      splitter.removeEventListener('pointermove', move)
      fitActive()
    }
    splitter.addEventListener('pointermove', move)
    splitter.addEventListener('pointerup', up, { once: true })
  })
  new ResizeObserver(() => fitActive()).observe($('#term-host'))
}

// ───────────── WebSocket ─────────────

let ws = null
let retry = 0
const wsSend = msg => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg))

let changeTimer = null
function connect() {
  const conn = $('#conn')
  ws = new WebSocket(`ws://${location.host}/ws`)
  ws.addEventListener('open', () => {
    retry = 0
    // 연결되어 있을 때는 초록 점만 보이고, 문제가 있을 때만 글자를 띄운다
    conn.dataset.state = 'open'
    conn.textContent = ''
    conn.title = '서버에 연결됨'
    for (const v of views.values()) v.attached = false
    for (const v of views.values()) v.term.reset()
    if (state.activeTerm) attachView(state.activeTerm)
    loadProjects()
  })
  ws.addEventListener('message', ev => {
    let msg
    try {
      msg = JSON.parse(ev.data)
    } catch {
      return
    }
    if (msg.t === 'out') views.get(msg.id)?.term.write(msg.data)
    else if (msg.t === 'replay') {
      const v = views.get(msg.id)
      if (v) {
        v.term.reset()
        v.term.write(msg.data)
        if (msg.exited) v.term.write(`\r\n\x1b[90m[프로세스 종료: ${msg.code}]\x1b[0m\r\n`)
      }
    } else if (msg.t === 'exit') {
      views.get(msg.id)?.term.write(`\r\n\x1b[90m[프로세스 종료: ${msg.code ?? '?'}]\x1b[0m\r\n`)
    } else if (msg.t === 'terminals') syncTerminals(msg.items)
    else if (msg.t === 'projects') loadProjects()
    else if (msg.t === 'changed') {
      // 활동 중에는 기록이 자주 바뀌므로 묶어서 한 번만 다시 불러온다
      clearTimeout(changeTimer)
      changeTimer = setTimeout(async () => {
        try {
          state.projects = await api('projects')
          watchProjects(state.projects)
          renderList()
        } catch {
          // 다음 알림 때 다시
        }
        if (msg.ids.includes(state.selectedId)) loadDetail()
      }, 400)
    }
  })
  ws.addEventListener('close', () => {
    conn.dataset.state = 'closed'
    conn.textContent = '연결 끊김 · 다시 연결 중'
    conn.title = ''
    setTimeout(connect, Math.min(10000, 500 * 2 ** retry++))
  })
}

// ───────────── 설정 ─────────────

async function openSettings() {
  const dlg = $('#settings')
  const form = $('#settings-form')
  $('#settings-error').hidden = true
  try {
    state.config = await api('config')
  } catch (e) {
    return toast(e.message, true)
  }
  const c = state.config
  form.roots.value = c.roots.join('\n')
  form.projects.value = c.projects.join('\n')
  form.claudePath.value = c.claudePath
  form.claudePath.placeholder = c.claudeResolved
  form.pluginDir.value = c.pluginDir
  form.usePluginDir.checked = c.usePluginDir
  form.shell.value = c.shell
  dlg.showModal()
}

function setupSettings() {
  const dlg = $('#settings')
  const form = $('#settings-form')
  $('#open-settings').addEventListener('click', openSettings)
  $('#settings-cancel').addEventListener('click', () => dlg.close())
  form.addEventListener('submit', async ev => {
    ev.preventDefault()
    const lines = v => v.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    try {
      state.config = await api('config', {
        method: 'PUT',
        body: {
          roots: lines(form.roots.value),
          projects: lines(form.projects.value),
          claudePath: form.claudePath.value,
          pluginDir: form.pluginDir.value,
          usePluginDir: form.usePluginDir.checked,
          shell: form.shell.value,
        },
      })
      dlg.close()
      toast('저장했습니다')
      loadProjects()
    } catch (e) {
      const err = $('#settings-error')
      err.textContent = e.message
      err.hidden = false
    }
  })
}

// ───────────── 시작 ─────────────

function setupMenus() {
  const menu = $('#new-term-menu')
  $('#new-term').addEventListener('click', ev => {
    ev.stopPropagation()
    menu.hidden = !menu.hidden
  })
  menu.addEventListener('click', ev => {
    const mode = ev.target.closest('button')?.dataset.mode
    if (mode) newTerminal(mode)
  })
  document.addEventListener('click', () => (menu.hidden = true))
  $('#term-toggle').addEventListener('click', () => setCollapsed(!$('#term-panel').classList.contains('collapsed')))
}

$('#open-settings').replaceChildren(icon('settings'))
$('#notify-toggle').addEventListener('click', toggleNotify)
renderNotifyButton()
$('#new-term').replaceChildren(icon('plus'), icon('down'))
setupSettings()
setupMenus()
setupSplitter()
renderQuick()
renderNewTermButton()
renderTermTabs()
setCollapsed(localGet('termCollapsed') === '1')
renderDetail()
connect()
// 상대 시간("3분 전")이 낡지 않게 가끔 다시 그린다
setInterval(() => {
  renderList()
  if (state.detail && state.tab === 'sessions') refreshDetail()
}, 30000)
