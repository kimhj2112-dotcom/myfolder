// 쇼핑몰 연결 — 한 번 검색해서 여러 쇼핑몰을 엽니다.
// - 쿠팡 · G마켓 · 옥션 · 11번가 · 네이버쇼핑 · 당근: 서버에서 직접 읽으면 403/405 로 막혀서(2026-12-27 확인)
//   검색 결과 페이지를 새 탭으로 엽니다. 가입 · 키가 필요 없습니다.
// - 네이버 쇼핑 가격 목록: 네이버 개발자센터 검색 API(무료, 하루 25,000회)를 씁니다.
//   키는 shopping.config.json 의 {"naverClientId": "...", "naverClientSecret": "..."} 에 적습니다. (GitHub 제외)
//   환경 변수 NAVER_CLIENT_ID · NAVER_CLIENT_SECRET 도 읽습니다.
import dns from 'node:dns'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const configPath = path.join(appDir, 'shopping.config.json')
const CACHE_MS = 5 * 60 * 1000
const MAX_ITEMS = 10

// 이 PC 에서는 IPv6 연결이 가끔 멈춰서 IPv4 를 먼저 씁니다.
dns.setDefaultResultOrder('ipv4first')

export const malls = [
  { id: 'naver', name: '네이버쇼핑', search: 'https://search.shopping.naver.com/ns/search?query=' },
  { id: 'coupang', name: '쿠팡', search: 'https://www.coupang.com/np/search?q=' },
  { id: 'gmarket', name: 'G마켓', search: 'https://www.gmarket.co.kr/n/search?keyword=' },
  { id: 'auction', name: '옥션', search: 'https://www.auction.co.kr/n/search?keyword=' },
  { id: '11st', name: '11번가', search: 'https://search.11st.co.kr/pc/total-search?kwd=' },
  { id: 'daangn', name: '당근', search: 'https://www.daangn.com/kr/search/buy-sell/?q=' },
]

async function readNaverKeys() {
  let config = {}
  try {
    config = JSON.parse(await readFile(configPath, 'utf8'))
  } catch {
    // 설정 파일이 없으면 환경 변수만 봅니다.
  }
  const id = String(config.naverClientId ?? process.env.NAVER_CLIENT_ID ?? '').trim()
  const secret = String(config.naverClientSecret ?? process.env.NAVER_CLIENT_SECRET ?? '').trim()
  return id && secret ? { id, secret } : null
}

const stripTags = (text) => String(text ?? '')
  .replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
  .trim()

const cache = new Map()

export async function shoppingStatus() {
  return { malls, naver: (await readNaverKeys()) ? 'ready' : 'needs-key' }
}

export async function searchShopping({ query, sort = 'sim' }) {
  const q = String(query ?? '').trim()
  if (!q) throw new Error('검색어를 적어 주세요.')
  if (q.length > 100) throw new Error('검색어가 너무 깁니다.')
  const order = ['sim', 'asc', 'dsc', 'date'].includes(sort) ? sort : 'sim'
  const links = malls.map((mall) => ({ ...mall, url: mall.search + encodeURIComponent(q) }))

  const keys = await readNaverKeys()
  if (!keys) return { query: q, links, naver: { status: 'needs-key', items: [] } }

  const cacheKey = `${order}:${q}`
  const hit = cache.get(cacheKey)
  if (hit && Date.now() - hit.at < CACHE_MS) return { query: q, links, naver: hit.naver }

  const url = `https://openapi.naver.com/v1/search/shop.json?query=${encodeURIComponent(q)}&display=${MAX_ITEMS}&sort=${order}`
  const response = await fetch(url, {
    headers: { 'X-Naver-Client-Id': keys.id, 'X-Naver-Client-Secret': keys.secret },
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    const reason = response.status === 401 ? '네이버 API 키가 맞지 않아요.' : `네이버 응답 ${response.status}`
    return { query: q, links, naver: { status: 'error', error: reason, detail: detail.slice(0, 200), items: [] } }
  }
  const data = await response.json()
  const naver = {
    status: 'ready',
    total: data.total ?? 0,
    items: (data.items ?? []).map((item) => ({
      id: item.productId,
      title: stripTags(item.title),
      price: Number(item.lprice) || 0,
      mall: item.mallName || '네이버',
      brand: item.brand || item.maker || '',
      link: item.link,
      image: item.image,
    })),
  }
  cache.set(cacheKey, { at: Date.now(), naver })
  return { query: q, links, naver }
}
