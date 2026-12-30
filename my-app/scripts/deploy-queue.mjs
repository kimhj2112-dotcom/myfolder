// 배포할 콘텐츠 — allaboutdeploy(배포 작업실)가 모은 콘텐츠 중 아직 한 곳에도 게시되지 않은 것.
// allaboutdeploy 의 /api/items 는 각 작업실을 다 읽느라 10~20초 걸려서 결과를 잠시 저장해 둡니다.
const DEPLOY_URL = (process.env.ALLABOUTDEPLOY_URL ?? 'http://127.0.0.1:8780').replace(/\/$/, '')
const CACHE_MS = 5 * 60 * 1000
const TIMEOUT_MS = 90 * 1000

const PLATFORM_LABEL = {
  youtube: '유튜브',
  tiktok: '틱톡',
  instagram: '인스타그램',
  facebook: '페이스북',
  threads: '스레드',
  naver_blog: '네이버 블로그',
  blogger: '구글 블로그',
  tistory: '티스토리',
  soundcloud: '사운드클라우드',
  gmail: '메일',
}

const STATUS_LABEL = {
  queued: '대기 중',
  starting: '시작',
  running: '올리는 중',
  ready: '게시 직전 멈춤',
  login_needed: '로그인 필요',
  failed: '실패',
  check: '확인 필요',
  manual: '직접 진행',
  cancelled: '취소',
}

let cache = null // { at, payload }
let pending = null

async function load() {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const response = await fetch(`${DEPLOY_URL}/api/items`, { signal: controller.signal })
    if (!response.ok) throw new Error(`배포 작업실 응답 ${response.status}`)
    const data = await response.json()
    const kinds = data.kinds ?? {}
    const items = (data.items ?? []).map((item) => {
      const tries = (item.deploys ?? []).filter((d) => d.platform !== 'thumbnail')
      return {
        id: item.id,
        title: item.title,
        kind: item.kind,
        kindLabel: kinds[item.kind] ?? item.kind,
        date: item.date ?? '',
        thumb: item.thumb ?? '',
        published: tries.filter((d) => d.status === 'published').map((d) => PLATFORM_LABEL[d.platform] ?? d.platform),
        tries: tries
          .filter((d) => d.status !== 'published')
          .map((d) => ({ platform: PLATFORM_LABEL[d.platform] ?? d.platform, status: d.status, label: STATUS_LABEL[d.status] ?? d.status })),
      }
    })
    const todo = items.filter((item) => item.published.length === 0)
    const counts = {}
    for (const item of todo) counts[item.kind] = (counts[item.kind] ?? 0) + 1
    return {
      status: 'ok',
      port: Number(new URL(DEPLOY_URL).port || 80),
      syncedAt: new Date().toISOString(),
      total: items.length,
      kinds,
      counts,
      items: todo,
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function deployQueue({ force = false } = {}) {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.payload
  pending ??= load()
    .then((payload) => {
      cache = { at: Date.now(), payload }
      return payload
    })
    .catch((error) => {
      const slow = error.name === 'AbortError'
      const offline = error.cause?.code === 'ECONNREFUSED' || /fetch failed/.test(error.message)
      // 전에 받은 목록이 있으면 그것을 계속 보여 줍니다.
      if (cache) return { ...cache.payload, stale: true }
      return { status: offline ? 'offline' : 'error', error: slow ? '배포 작업실 응답이 너무 늦어요. 잠시 뒤 다시 불러와 주세요.' : error.message, port: Number(new URL(DEPLOY_URL).port || 80), items: [], counts: {}, kinds: {}, total: 0 }
    })
    .finally(() => {
      pending = null
    })
  return pending
}
