// 무료 크레딧 보유현황 + 추천 특가 (대시보드 맨 윗줄)
// - 잔액: makelong · makeshort 가 작업하면서 남긴 기록에서 가장 최근 값을 읽습니다. (Flow · Leonardo 는 잔액 API 가 없음)
//   일레븐랩스는 ELEVENLABS_API_KEY 가 있으면 실제 잔액을 조회합니다.
// - 특가: deal-picks.json(직접 고른 것) → 기한이 지나면 freesearch 목록에서 자동으로 고릅니다.
import { readFile, readdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const picksPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'deal-picks.json')
// 화면에서 직접 확인한 잔액 {"leonardo": {"value": 150, "at": "..."}} — PC마다 따로 (GitHub 제외)
const checksPath = path.join(path.dirname(picksPath), '..', 'credit-checks.json')
const FREESEARCH_URL = (process.env.FREESEARCH_URL ?? 'http://127.0.0.1:8880').replace(/\/$/, '')
const CACHE_MS = 60 * 1000

function projectDir(name, override) {
  const places = [override, path.join(homedir(), name), path.join(homedir(), 'github', name)].filter(Boolean)
  return places.find((dir) => existsSync(dir)) ?? null
}

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch { return null }
}

async function list(dir) {
  try { return await readdir(dir) } catch { return [] }
}

const toNumber = (text) => Number(text.replaceAll(',', ''))

// "잔액 140→90" · "남은 크레딧 9,128 → 8,921" · "남은 크레딧 110" 에서 마지막 값
export function balanceIn(text) {
  const found = [...String(text).matchAll(/(?:남은 크레딧|잔액)\s*(?:약\s*)?([\d,]*\d)(?:\s*(?:→|->)\s*([\d,]*\d))?/g)].at(-1)
  return found ? toNumber(found[2] ?? found[1]) : null
}

function latest(records) {
  return records.filter((r) => Number.isFinite(r.value) && r.at).sort((a, b) => new Date(b.at) - new Date(a.at))[0] ?? null
}

const lastBalance = (texts) => texts.map(balanceIn).filter((value) => value !== null).at(-1) ?? null

async function readRecords() {
  const makelong = projectDir('makelong', process.env.MAKELONG_DIR)
  const makeshort = projectDir('makeshort', process.env.MAKESHORT_DIR)
  const flow = []
  const eleven = []
  const leonardo = []
  const dreamina = []

  if (makelong) {
    const names = (await list(path.join(makelong, 'jobs'))).filter((name) => name.endsWith('.json'))
    for (const job of await Promise.all(names.map((name) => readJson(path.join(makelong, 'jobs', name))))) {
      if (!/flow|mv|image/.test(job?.kind ?? '')) continue
      flow.push({ value: lastBalance(job.log ?? []), at: job.updated, from: 'makelong' })
    }
  }

  if (makeshort) {
    const raw = await readJson(path.join(makeshort, 'data', 'jobs.json'))
    const jobs = Array.isArray(raw) ? raw : Object.values(raw?.jobs ?? raw ?? {})
    const finished = new Map(jobs.filter((job) => job?.slug).map((job) => [job.slug, job.updated]))
    for (const job of jobs) {
      const logs = (job?.log ?? []).filter((line) => typeof line === 'string')
      eleven.push({ value: lastBalance(logs.filter((line) => line.includes('일레븐랩스'))), at: job?.updated, from: 'makeshort' })
      flow.push({ value: lastBalance(logs.filter((line) => /flow/i.test(line))), at: job?.updated, from: 'makeshort' })
    }
    for (const slug of await list(path.join(makeshort, 'shorts'))) {
      const file = path.join(makeshort, 'shorts', slug, 'short.json')
      const short = await readJson(file)
      if (!Array.isArray(short?.notes)) continue
      // "생성 전" 잔액만 적힌 메모는 지금 잔액이 아닙니다.
      const notes = short.notes.filter((note) => /일레븐랩스/.test(note) && !/생성 전 남은/.test(note))
      eleven.push({ value: lastBalance(notes), at: finished.get(slug) ?? (await stat(file)).mtime.toISOString(), from: 'makeshort' })
    }
    for (const kind of ['topic', 'shop']) {
      for (const id of await list(path.join(makeshort, kind))) {
        const file = path.join(makeshort, kind, id, 'plan.json')
        const spent = (await readJson(file))?.spent
        if (!spent) continue
        const at = (await stat(file)).mtime.toISOString()
        if (spent.engine === 'flow') flow.push({ value: spent.credits_left_after ?? NaN, at, from: 'makeshort' })
        if (spent.engine === 'leonardo') {
          leonardo.push({
            value: spent.tokens_left_after ?? 0,
            login: spent.tokens_left_after == null && (spent.login_needed === true || /로그인 필요/.test(spent.note ?? '')),
            known: spent.tokens_left_after != null,
            at,
            from: 'makeshort',
          })
        }
      }
    }
  }
  const checks = (await readJson(checksPath)) ?? {}
  for (const [id, records] of Object.entries({ flow, eleven, leonardo, dreamina })) {
    if (checks[id]) records.push({ ...checks[id], known: true, from: '직접 확인' })
  }

  // 잔액을 읽은 기록이 있으면 "로그인 필요" 기록보다 먼저 씁니다.
  const leonardoKnown = latest(leonardo.filter((record) => record.known))
  return { flow: latest(flow), eleven: latest(eleven), leonardo: leonardoKnown ?? latest(leonardo), dreamina: latest(dreamina), found: Boolean(makelong || makeshort) }
}

async function elevenLive() {
  const key = process.env.ELEVENLABS_API_KEY?.trim()
  if (!key) return null
  try {
    const response = await fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': key }, signal: AbortSignal.timeout(8000) })
    if (!response.ok) return null
    const data = await response.json()
    return { value: data.character_limit - data.character_count, limit: data.character_limit, at: new Date().toISOString(), from: '실시간' }
  } catch {
    return null
  }
}

async function credits() {
  const [records, live] = await Promise.all([readRecords(), elevenLive()])
  const eleven = live ?? records.eleven
  const leo = records.leonardo
  return {
    found: records.found,
    items: [
      { id: 'flow', name: '구글 Flow', use: '영상', unit: '크레딧', value: records.flow?.value ?? null, rule: '매일 무료 50', at: records.flow?.at, from: records.flow?.from, url: 'https://labs.google/fx/tools/flow' },
      { id: 'eleven', name: '일레븐랩스', use: '목소리', unit: '크레딧', value: eleven?.value ?? null, limit: eleven?.limit ?? 10000, rule: '매달 무료 10,000', at: eleven?.at, from: eleven?.from, url: 'https://elevenlabs.io/app/subscription' },
      { id: 'leonardo', name: 'Leonardo AI', use: '이미지', unit: '토큰', value: leo?.known ? leo.value : null, limit: 150, rule: '매일 무료 150', state: leo?.login ? '로그인 필요' : '', at: leo?.at, from: leo?.from, url: 'https://app.leonardo.ai/' },
      { id: 'dreamina', name: 'Dreamina', use: '영상', unit: '크레딧', value: records.dreamina?.value ?? null, rule: '매일 무료 크레딧', at: records.dreamina?.at, from: records.dreamina?.from, url: 'https://dreamina.capcut.com/ai-tool/home' },
      { id: 'muse', name: 'Muse Video 2', use: '영상', unit: '크레딧', value: null, rule: '무료 분량 확인 안 됨', state: '확인 필요', url: 'https://muse.ai/' },
    ],
  }
}

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())
const isDay = (text) => /^\d{4}-\d{2}-\d{2}$/.test(text ?? '')
const OWNED = /flow|veo|leonardo|eleven|muse|dreamina/i
// 신청 · 추천 코드 · 구독이 필요한 것은 "그냥 받는 무료"가 아닙니다.
const NOT_FREE = /추천|구독|신청|파트너|affiliate|partner|creator|elite|캐시백|cashback/i

export function autoPick(slot, deals, day) {
  const scored = []
  for (const deal of deals) {
    if (deal.status === 'ended' || deal.status === 'upcoming' || deal.hidden) continue
    const text = `${deal.title} ${deal.benefit ?? ''} ${deal.how ?? ''}`
    let score = (deal.sources?.length ?? 0) * 3 + (deal.url ? 5 : 0)
    if (slot === 'sale') {
      if (deal.kind !== 'discount' || !isDay(deal.end_date) || deal.end_date < day) continue
      score += Math.max(0, ...[...text.matchAll(/(\d{1,2})%/g)].map((m) => Number(m[1])))
    } else {
      if (!['free', 'credit'].includes(deal.kind) || OWNED.test(deal.tool) || NOT_FREE.test(text)) continue
      if (/매일|일일|하루/.test(text)) score += 30
    }
    scored.push({ score, deal })
  }
  const best = scored.sort((a, b) => b.score - a.score)[0]?.deal
  if (!best) return null
  return {
    slot,
    auto: true,
    tool: best.tool,
    title: best.title,
    benefit: best.benefit ?? '',
    until: isDay(best.end_date) ? best.end_date : '',
    url: /^https?:\/\//.test(best.url ?? '') ? best.url : '',
    reason: 'freesearch 목록에서 자동으로 고른 것이에요.',
    caution: '공식 페이지에서 조건을 확인해 주세요',
  }
}

async function deals() {
  const day = today()
  const picks = (await readJson(picksPath)) ?? []
  const chosen = ['sale', 'free'].map((slot) => picks.find((pick) => pick.slot === slot && pick.until >= day) ?? null)
  // 직접 고른 것의 until 은 무료 쪽에서는 "다시 확인할 날"이라 마감일로 보여 주지 않습니다.
  const result = chosen.map((pick) => (pick?.slot === 'free' ? { ...pick, until: '' } : pick))
  let offline = false
  if (result.includes(null)) {
    try {
      const response = await fetch(`${FREESEARCH_URL}/api/deals`, { signal: AbortSignal.timeout(5000) })
      if (!response.ok) throw new Error(String(response.status))
      const all = (await response.json()).deals ?? []
      ;['sale', 'free'].forEach((slot, index) => { result[index] ??= autoPick(slot, all, day) })
    } catch {
      offline = true
    }
  }
  return { offline, items: result.filter(Boolean) }
}

let cache = null

export async function freeCredits({ force = false } = {}) {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.payload
  const [credit, deal] = await Promise.all([credits(), deals()])
  const payload = { status: 'ok', credits: credit, deals: deal }
  cache = { at: Date.now(), payload }
  return payload
}
