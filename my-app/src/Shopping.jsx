import { useEffect, useState } from 'react'
import './Shopping.css'

// 쇼핑몰 연결 — 한 번 검색해서 쿠팡 · 네이버쇼핑 · G마켓 · 옥션 · 11번가 · 당근을 엽니다.
// 네이버 쇼핑 가격 목록은 shopping.config.json 에 네이버 검색 API 키가 있을 때만 보입니다.
const apiBase = '/api/shopping'
const sorts = [
  { id: 'sim', label: '정확도' },
  { id: 'asc', label: '낮은 가격' },
  { id: 'dsc', label: '높은 가격' },
]

const won = (value) => `${Number(value).toLocaleString('ko-KR')}원`

function BagIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 8h14l-1 12H6L5 8Z" />
      <path d="M9 10V6a3 3 0 0 1 6 0v4" />
    </svg>
  )
}

export default function Shopping() {
  const [query, setQuery] = useState(() => localStorage.getItem('pado-shopping-query') ?? '')
  const [sort, setSort] = useState('sim')
  const [status, setStatus] = useState(null)
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    fetch(`${apiBase}/status`)
      .then((response) => response.json())
      .then(setStatus)
      .catch(() => setStatus({ malls: [], naver: 'offline' }))
  }, [])

  async function search(event, nextSort = sort) {
    event?.preventDefault()
    const q = query.trim()
    if (!q) return
    localStorage.setItem('pado-shopping-query', q)
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`${apiBase}/search?query=${encodeURIComponent(q)}&sort=${nextSort}`)
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? '검색하지 못했어요.')
      setResult(data)
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }

  function changeSort(id) {
    setSort(id)
    if (result) search(null, id)
  }

  const naver = result?.naver
  const links = result?.links ?? (status?.malls ?? []).map((mall) => ({ ...mall, url: '' }))

  return (
    <section className="panel shopping-panel" id="shopping">
      <div className="section-heading">
        <div>
          <h2><BagIcon /> 쇼핑몰 연결</h2>
          <p>한 번 검색해서 여러 쇼핑몰을 열어요</p>
        </div>
        <span className={`shop-badge ${status?.naver === 'ready' ? 'on' : ''}`}>
          {status?.naver === 'ready' ? '네이버 가격 비교 켜짐' : '가격 비교는 네이버 키가 필요해요'}
        </span>
      </div>

      <form className="shop-search" onSubmit={search}>
        <input
          type="search"
          value={query}
          maxLength={100}
          placeholder="찾을 물건 (예: 에어팟 프로 2)"
          onChange={(event) => setQuery(event.target.value)}
        />
        <button type="submit" disabled={loading || !query.trim()}>{loading ? '찾는 중…' : '검색'}</button>
      </form>

      <div className="shop-links">
        {links.map((mall) => (
          mall.url
            ? <a key={mall.id} className={`shop-link ${mall.id}`} href={mall.url} target="_blank" rel="noreferrer">{mall.name} ↗</a>
            : <span key={mall.id} className={`shop-link ${mall.id} idle`}>{mall.name}</span>
        ))}
      </div>

      {error && <p className="shop-note error">{error}</p>}

      {naver?.status === 'ready' && (
        <>
          <div className="shop-sort">
            {sorts.map((item) => (
              <button type="button" key={item.id} className={sort === item.id ? 'active' : ''} onClick={() => changeSort(item.id)}>{item.label}</button>
            ))}
            <span>네이버 쇼핑 {naver.total.toLocaleString('ko-KR')}건 중 {naver.items.length}개</span>
          </div>
          <ul className="shop-results">
            {naver.items.map((item) => (
              <li key={item.id}>
                <a href={item.link} target="_blank" rel="noreferrer">
                  {item.image && <img src={item.image} alt="" loading="lazy" />}
                  <span className="shop-title">{item.title}</span>
                  <strong>{won(item.price)}</strong>
                  <em>{item.mall}</em>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
      {naver?.status === 'error' && <p className="shop-note error">{naver.error}</p>}
      {naver?.status === 'needs-key' && (
        <p className="shop-note">
          쇼핑몰 버튼을 누르면 그 쇼핑몰의 검색 결과가 새 탭으로 열려요. 여기서 가격을 바로 비교하려면
          네이버 개발자센터의 검색 API 키를 <code>my-app/shopping.config.json</code>에 넣어 주세요.
        </p>
      )}
    </section>
  )
}
