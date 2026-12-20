// 네이버 블로그 RSS(https://rss.blog.naver.com/<블로그ID>.xml)를 받아 최근 글 목록으로 바꿉니다.
// 블로그 ID 는 blog.config.json 의 {"naverBlogId": "..."} 에 적습니다. (GitHub 제외)
import dns from 'node:dns'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const configPath = path.join(appDir, 'blog.config.json')
const CACHE_MS = 10 * 60 * 1000
const MAX_POSTS = 6

// 이 PC 에서는 IPv6 연결이 가끔 멈춰서 IPv4 를 먼저 씁니다.
dns.setDefaultResultOrder('ipv4first')

let cache = { at: 0, id: '', payload: null }

export async function readBlogId() {
  try {
    const config = JSON.parse(await readFile(configPath, 'utf8'))
    return String(config.naverBlogId ?? '').trim()
  } catch {
    return ''
  }
}

const decode = (text) => text
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')

function tag(block, name) {
  const match = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))
  return match ? decode(match[1]).trim() : ''
}

function toPost(block) {
  const title = tag(block, 'title')
  const link = tag(block, 'link').split('?')[0]
  if (!title || !/^https?:\/\//.test(link)) return null
  const text = tag(block, 'description').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  const minutes = Math.max(1, Math.round(text.length / 500))
  return {
    title,
    href: link,
    publishedAt: new Date(tag(block, 'pubDate')).toISOString(),
    category: tag(block, 'category') || '블로그',
    readMinutes: minutes,
    excerpt: text.slice(0, 90),
  }
}

export async function fetchNaverBlog({ force = false } = {}) {
  const id = await readBlogId()
  if (!id) return { status: 'missing', posts: [] }
  if (!force && cache.payload && cache.id === id && Date.now() - cache.at < CACHE_MS) return cache.payload

  const response = await fetch(`https://rss.blog.naver.com/${encodeURIComponent(id)}.xml`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (pado-dashboard)' },
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) throw new Error(`네이버 블로그 RSS 요청 실패 (HTTP ${response.status})`)
  const xml = await response.text()
  const posts = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
    .map((match) => { try { return toPost(match[1]) } catch { return null } })
    .filter(Boolean)
    .slice(0, MAX_POSTS)

  const payload = {
    status: 'ready',
    blogUrl: `https://blog.naver.com/${id}`,
    blogTitle: tag(xml.split('<item>')[0], 'title') || '네이버 블로그',
    fetchedAt: new Date().toISOString(),
    posts,
  }
  cache = { at: Date.now(), id, payload }
  return payload
}
