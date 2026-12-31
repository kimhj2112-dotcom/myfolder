import { useEffect, useState } from 'react'
import './FreeCredits.css'

// 맨 윗줄 — 무료 크레딧 보유현황(makelong · makeshort 기록)과 추천 특가(freesearch).
// 개발 서버가 /api/free-credits 로 모아 줍니다 (scripts/free-credits.mjs).
const refreshInterval = 5 * 60 * 1000

async function fetchCredits() {
  try {
    const response = await fetch('/api/free-credits')
    if (!response.ok) throw new Error()
    return await response.json()
  } catch {
    return { status: 'error' }
  }
}

function formatRecorded(value) {
  const date = new Date(value)
  const time = date.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })
  return date.toDateString() === new Date().toDateString() ? `오늘 ${time}` : `${date.getMonth() + 1}/${date.getDate()} ${time}`
}

function daysLeft(until) {
  const now = new Date()
  const [year, month, day] = until.split('-').map(Number)
  return Math.round((new Date(year, month - 1, day) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000)
}

function Credit({ item }) {
  const known = item.value !== null
  return (
    <a className={`credit ${known ? '' : 'unknown'}`} href={item.url} target="_blank" rel="noreferrer">
      <span className="credit-name">{item.name} <small>{item.use}</small></span>
      <strong>
        {known ? item.value.toLocaleString('ko-KR') : item.state || '기록 없음'}
        {known && <small> {item.limit ? `/ ${item.limit.toLocaleString('ko-KR')} ` : ''}{item.unit}</small>}
      </strong>
      <span className="credit-note">{item.rule}{known && item.at ? ` · ${formatRecorded(item.at)} 기준` : ''}</span>
    </a>
  )
}

function Deal({ deal }) {
  const left = deal.until ? daysLeft(deal.until) : null
  const body = (
    <>
      <span className="deal-top">
        <em>{deal.slot === 'sale' ? '최고 특가' : '무료 추천'}</em>
        {left !== null && <span className="deal-left">{left === 0 ? '오늘 마감' : `${left}일 남음`}</span>}
        {deal.auto && <span className="deal-left">자동 선정</span>}
      </span>
      <strong>{deal.tool} · {deal.title}</strong>
      <span className="deal-benefit">{deal.benefit}</span>
      <span className="credit-note">{deal.reason} {deal.caution && `(${deal.caution})`}</span>
    </>
  )
  return deal.url
    ? <a className={`deal ${deal.slot}`} href={deal.url} target="_blank" rel="noreferrer">{body}</a>
    : <div className={`deal ${deal.slot}`}>{body}</div>
}

export default function FreeCredits() {
  const [data, setData] = useState(null)

  useEffect(() => {
    let alive = true
    const load = () => fetchCredits().then((next) => {
      // 잠깐 끊기면 전에 받은 값을 그대로 둡니다.
      if (alive) setData((current) => (next.status === 'ok' || !current ? next : current))
    })
    load()
    const timer = setInterval(load, refreshInterval)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  return (
    <section className="free-credits" aria-label="무료 크레딧 보유현황과 추천 특가">
      {!data && <p className="credit-note">무료 크레딧을 확인하는 중이에요.</p>}
      {data?.status === 'error' && <p className="credit-note">무료 크레딧을 불러오지 못했어요.</p>}
      {data?.status === 'ok' && (
        <>
          <div className="credit-group">
            <h2>내 무료 크레딧</h2>
            <div className="credit-list">
              {data.credits.items.map((item) => <Credit key={item.id} item={item} />)}
            </div>
          </div>
          <div className="credit-group">
            <h2>추천 특가</h2>
            <div className="deal-list">
              {data.deals.items.map((deal) => <Deal key={deal.slot} deal={deal} />)}
              {data.deals.items.length === 0 && (
                <p className="credit-note">{data.deals.offline ? 'freesearch가 꺼져 있어요. 켜면 특가를 골라 드려요.' : '지금 고를 만한 특가가 없어요.'}</p>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  )
}
