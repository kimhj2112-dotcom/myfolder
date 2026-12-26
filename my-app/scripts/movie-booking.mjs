// 영화 예매 — 광주 지역 CGV · 메가박스
// - 메가박스: 공개 상영시간표 JSON 으로 남은 좌석을 바로 조회합니다.
// - CGV: 서버에서 직접 조회하면 403 으로 막혀서, 로그인된 브라우저 에이전트가 조회합니다.
// - 예매: 리눅스는 Claude in Chrome(claude --chrome), 윈도우는 ego 브라우저(ego-browser 스킬)로 진행합니다.
//   결제는 절대 하지 않고 결제 화면 직전에 멈춰 사용자에게 넘깁니다.
import { spawn } from 'node:child_process'

const isWindows = process.platform === 'win32'

// 브라우저 방식: 윈도우 → ego, 그 외 → Claude in Chrome. MOVIE_BROWSER=ego|chrome 로 바꿀 수 있습니다.
export const bookingBrowser = process.env.MOVIE_BROWSER ?? (isWindows ? 'ego' : 'chrome')

export const chains = {
  cgv: {
    name: 'CGV',
    home: 'https://www.cgv.co.kr/',
    login: 'https://www.cgv.co.kr/user/login/',
    // 서버 조회가 막혀 있어 지점 코드 대신 이름으로 에이전트가 찾습니다.
    theaters: ['광주금남로', '광주상무', '광주용봉', '광주첨단', '광주충장로', '광주터미널', '광주하남', '광주매곡'],
  },
  megabox: {
    name: '메가박스',
    home: 'https://www.megabox.co.kr/',
    login: 'https://www.megabox.co.kr/main?login=Y',
    theaters: [
      { id: '5021', name: '광주상무' },
      { id: '5061', name: '광주하남' },
      { id: '5064', name: '첨단' },
      { id: '0010', name: '전대(광주)' },
    ],
  },
}

export function theaterList() {
  return {
    browser: bookingBrowser,
    browserLabel: bookingBrowser === 'ego' ? 'ego 브라우저' : 'Claude in Chrome',
    chains: Object.fromEntries(Object.entries(chains).map(([id, chain]) => [id, {
      name: chain.name,
      login: chain.login,
      theaters: chain.theaters.map((item) => (typeof item === 'string' ? { id: item, name: item } : item)),
    }])),
  }
}

const compactDate = (date) => String(date).replaceAll('-', '')
const decodeHtml = (value) => String(value ?? '')
  .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
  .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
  .replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"')
  .trim()
const validDate = (date) => /^\d{4}-?\d{2}-?\d{2}$/.test(String(date ?? ''))

// ── 메가박스: 서버에서 바로 조회 ─────────────────────────────
export async function megaboxShowtimes({ theater, date }) {
  if (!chains.megabox.theaters.some((item) => item.id === theater)) throw new Error('알 수 없는 메가박스 지점입니다.')
  if (!validDate(date)) throw new Error('날짜 형식이 올바르지 않습니다.')
  const playDe = compactDate(date)
  const response = await fetch('https://www.megabox.co.kr/on/oh/ohc/Brch/schedulePage.do', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
    body: JSON.stringify({ masterType: 'brch', detailType: 'spcl', theabKindCd: '', brchNo: theater, firstAt: 'N', brchNo1: theater, crtDe: playDe, playDe }),
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error(`메가박스 응답 오류 (${response.status})`)
  const data = await response.json()
  const list = data?.megaMap?.movieFormList ?? []
  return {
    chain: 'megabox',
    theater,
    date: playDe,
    source: 'server',
    showtimes: list
      .filter((item) => item.playDe === playDe)
      .map((item) => ({
        id: item.playSchdlNo,
        movie: decodeHtml(item.movieNm),
        start: item.playStartTime,
        end: item.playEndTime,
        screen: decodeHtml(item.theabExpoNm),
        restSeats: Number(item.restSeatCnt),
        totalSeats: Number(item.totSeatCnt),
        rating: item.admisClassCdNm ?? '',
      }))
      .sort((a, b) => a.movie.localeCompare(b.movie, 'ko') || a.start.localeCompare(b.start)),
  }
}

// ── 브라우저 에이전트 작업 (CGV 조회 · 예매) ─────────────────
const jobs = new Map()
let runningJob = null
const JOB_TIMEOUT_MS = 8 * 60 * 1000

const resultRule = `
마지막 줄에는 반드시 아래 형식의 한 줄 JSON 만 출력하세요 (앞에 RESULT_JSON: 을 붙입니다).
RESULT_JSON: {"status": "...", "message": "사용자에게 보여 줄 한국어 한두 문장", ...}
status 값:
- "login_required": 영화관 사이트에 로그인되어 있지 않음 (로그인 화면을 열어 두고 멈춥니다)
- "ok": 요청한 일을 마침
- "error": 그 밖의 문제`

const safetyRule = `
지켜야 할 것:
- 비밀번호·인증번호를 입력하거나 로그인 정보를 찾아 넣지 마세요. 로그인이 안 되어 있으면 로그인 화면만 열어 두고 status "login_required" 로 끝냅니다.
- 결제 버튼을 누르지 마세요. 쿠폰·포인트·결제수단도 고르지 마세요. 결제 직전 화면에서 멈추고 탭을 열어 둡니다.
- 팝업 광고는 닫아도 되지만, 확인 대화상자(alert/confirm)가 뜨는 버튼은 피하세요.
- 새 탭에서 작업하고, 사용자가 쓰던 탭은 건드리지 마세요.`

function browserIntro() {
  return bookingBrowser === 'ego'
    ? 'ego 브라우저(ego-browser 스킬 · ego-browser CLI)를 사용해 사용자의 로그인 상태가 있는 프로필에서 작업하세요. 작업 Space 는 끝난 뒤에도 닫지 마세요 (사용자가 이어서 결제합니다).'
    : 'Claude in Chrome(mcp__claude-in-chrome__* 도구)으로 사용자의 크롬에서 새 탭을 열어 작업하세요. 작업한 탭은 닫지 마세요 (사용자가 이어서 결제합니다).'
}

function seatsPrompt({ theater, date }) {
  return `${browserIntro()}

할 일: CGV ${theater} 지점의 ${date} 상영시간표와 회차별 남은 좌석 수를 조회합니다.
1. ${chains.cgv.home} 를 엽니다. 로그인 상태(로그인/로그아웃 버튼, 내 정보)를 먼저 확인합니다.
   로그인되어 있지 않으면 ${chains.cgv.login} 를 열어 두고 status "login_required" 로 끝냅니다.
2. 극장 > ${theater} 지점의 상영시간표(또는 예매 화면)에서 ${date} 를 고르고, 모든 영화·회차의 시작/끝 시각, 상영관, 남은 좌석/전체 좌석을 읽습니다.
3. 조회만 하고 예매는 하지 않습니다.
${safetyRule}
${resultRule}
"ok" 일 때는 "showtimes": [{"movie": "", "start": "HH:MM", "end": "HH:MM", "screen": "", "restSeats": 0, "totalSeats": 0}] 를 넣으세요.`
}

function bookPrompt({ chain, theater, date, showtime, seats }) {
  const chainInfo = chains[chain]
  const theaterName = chain === 'megabox' ? (chainInfo.theaters.find((item) => item.id === theater)?.name ?? theater) : theater
  return `${browserIntro()}

할 일: ${chainInfo.name} ${theaterName} 지점에서 영화를 예매 직전까지 진행합니다.
- 날짜: ${date}
- 영화: ${showtime.movie}
- 회차: ${showtime.start}${showtime.end ? `~${showtime.end}` : ''} ${showtime.screen ?? ''}${showtime.id ? ` (상영번호 ${showtime.id})` : ''}
- 인원: 일반 ${seats}명

1. ${chainInfo.home} 를 엽니다. 로그인 상태를 먼저 확인합니다.
   로그인되어 있지 않으면 ${chainInfo.login} 를 열어 두고 status "login_required" 로 끝냅니다.
2. 예매 화면에서 위 지점·날짜·영화·회차를 고릅니다. 회차가 매진이거나 없으면 status "error" 로 알립니다.
3. 인원 ${seats}명을 고르고, 화면 가운데에 가까운 붙어 있는 좌석 ${seats}개를 고릅니다.
4. 결제 화면으로 넘어가기 직전(또는 결제 화면이 열린 직후)에서 멈춥니다. 결제는 사용자가 직접 합니다.
${safetyRule}
${resultRule}
"ok" 일 때는 "seats": ["고른 좌석 번호"], "message": "좌석을 잡아 두었어요. 열린 탭에서 결제를 마쳐 주세요." 처럼 알려 주세요.`
}

function claudeArgs(prompt) {
  const tools = bookingBrowser === 'ego'
    ? ['Bash(ego-browser:*)', 'Skill', 'Read']
    : ['mcp__claude-in-chrome__*']
  const args = ['-p', '--output-format', 'json', '--allowedTools', tools.join(',')]
  if (bookingBrowser === 'chrome') args.unshift('--chrome')
  // 프롬프트는 -- 뒤에 둡니다. ego 는 스킬로 불러옵니다.
  args.push('--', bookingBrowser === 'ego' ? `/ego-browser ${prompt}` : prompt)
  return args
}

function parseAgentOutput(stdout) {
  let text = stdout
  try {
    text = JSON.parse(stdout).result ?? stdout
  } catch { /* 일반 텍스트 */ }
  const line = String(text).split('\n').reverse().find((item) => item.includes('RESULT_JSON:'))
  if (!line) return { status: 'error', message: '브라우저 작업 결과를 읽지 못했어요.', raw: String(text).slice(-800) }
  try {
    return JSON.parse(line.slice(line.indexOf('RESULT_JSON:') + 'RESULT_JSON:'.length).trim())
  } catch {
    return { status: 'error', message: '브라우저 작업 결과 형식이 올바르지 않아요.', raw: line.slice(0, 800) }
  }
}

function startJob(kind, request, prompt) {
  if (runningJob && jobs.get(runningJob)?.state === 'running') {
    const error = new Error('다른 브라우저 작업이 진행 중이에요. 끝난 뒤 다시 시도해 주세요.')
    error.status = 409
    throw error
  }
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const job = { id, kind, request, state: 'running', startedAt: new Date().toISOString(), browser: bookingBrowser }
  jobs.set(id, job)
  runningJob = id

  const child = spawn('claude', claudeArgs(prompt), { shell: isWindows, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (chunk) => { stdout += chunk })
  child.stderr.on('data', (chunk) => { stderr += chunk })
  const timer = setTimeout(() => child.kill(), JOB_TIMEOUT_MS)
  const finish = (result) => {
    clearTimeout(timer)
    if (job.state !== 'running') return
    Object.assign(job, { state: 'done', finishedAt: new Date().toISOString(), result })
  }
  child.on('error', (error) => finish({ status: 'error', message: `claude 를 실행하지 못했어요: ${error.message}` }))
  child.on('close', (code) => {
    if (code !== 0 && !stdout) return finish({ status: 'error', message: `브라우저 작업이 실패했어요 (코드 ${code}). ${stderr.slice(-300)}` })
    finish(parseAgentOutput(stdout))
  })

  // 오래된 작업 기록 정리 (메모리에만 보관)
  for (const [key, value] of jobs) if (jobs.size > 30 && key !== id && value.state === 'done') jobs.delete(key)
  return job
}

export function startCgvSeatsJob({ theater, date }) {
  if (!chains.cgv.theaters.includes(theater)) throw new Error('알 수 없는 CGV 지점입니다.')
  if (!validDate(date)) throw new Error('날짜 형식이 올바르지 않습니다.')
  return startJob('seats', { chain: 'cgv', theater, date }, seatsPrompt({ theater, date }))
}

export function startBookingJob({ chain, theater, date, showtime, seats = 2 }) {
  if (!chains[chain]) throw new Error('알 수 없는 영화관입니다.')
  if (!validDate(date)) throw new Error('날짜 형식이 올바르지 않습니다.')
  if (!showtime?.movie || !/^\d{1,2}:\d{2}$/.test(showtime.start ?? '')) throw new Error('회차 정보가 올바르지 않습니다.')
  const count = Math.min(8, Math.max(1, Number(seats) || 1))
  const safe = {
    id: String(showtime.id ?? '').slice(0, 30),
    movie: String(showtime.movie).slice(0, 80),
    start: showtime.start,
    end: String(showtime.end ?? '').slice(0, 5),
    screen: String(showtime.screen ?? '').slice(0, 60),
  }
  return startJob('book', { chain, theater, date, showtime: safe, seats: count }, bookPrompt({ chain, theater, date, showtime: safe, seats: count }))
}

export function getJob(id) {
  return jobs.get(id) ?? null
}
