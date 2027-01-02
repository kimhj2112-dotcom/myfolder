// 네이버 블로그 RSS(https://rss.blog.naver.com/<블로그ID>.xml)를 받아 최근 글 목록으로 바꿉니다.
// 블로그 ID 는 blog.config.json 의 {"naverBlogId": "..."} 에 적습니다. (GitHub 제외)
import dns from 'node:dns'
import { readFile, writeFile } from 'node:fs/promises'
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

// "myblog" · "blog.naver.com/myblog" · "https://m.blog.naver.com/myblog/2231..." 에서 ID 만 꺼냅니다.
export function parseBlogId(input) {
  const text = String(input ?? '').trim()
  const id = text.match(/blog\.naver\.com\/(?:[\w.]+\?(?:.*&)?blogId=)?([\w-]+)/i)?.[1] ?? text
  return /^[\w-]{3,40}$/.test(id) ? id : ''
}

// 대시보드에서 입력한 블로그를 연결합니다. 글 목록을 실제로 받아 본 뒤에만 저장합니다.
export async function connectNaverBlog(input) {
  const id = parseBlogId(input)
  if (!id) throw new Error('블로그 ID 나 주소를 다시 확인해 주세요. (예: blog.naver.com/내아이디)')
  const payload = await loadBlog(id)
  await writeFile(configPath, `${JSON.stringify({ naverBlogId: id }, null, 2)}\n`)
  return payload
}

export async function fetchNaverBlog({ force = false } = {}) {
  const id = await readBlogId()
  if (!id) return { status: 'missing', posts: [] }
  if (!force && cache.payload && cache.id === id && Date.now() - cache.at < CACHE_MS) return cache.payload
  return loadBlog(id)
}

async function loadBlog(id) {
  const response = await fetch(`https://rss.blog.naver.com/${encodeURIComponent(id)}.xml`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (pado-dashboard)' },
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) throw new Error(`네이버 블로그 RSS 요청 실패 (HTTP ${response.status})`)
  const xml = await response.text()
  // 없는 블로그도 200 으로 오지만 제목이 비어 있습니다.
  const blogTitle = tag(xml.split('<item>')[0], 'title')
  if (!blogTitle) throw new Error('블로그를 찾지 못했어요. ID 를 확인해 주세요.')
  const posts = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
    .map((match) => { try { return toPost(match[1]) } catch { return null } })
    .filter(Boolean)
    .slice(0, MAX_POSTS)

  const payload = {
    status: 'ready',
    blogUrl: `https://blog.naver.com/${id}`,
    blogTitle,
    fetchedAt: new Date().toISOString(),
    posts,
  }
  cache = { at: Date.now(), id, payload }
  return payload
}
