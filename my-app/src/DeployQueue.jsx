import { useEffect, useState } from 'react'
import './DeployQueue.css'

// 배포할 콘텐츠 — allaboutdeploy(배포 작업실)에서 아직 한 곳에도 게시하지 않은 음악 · 영상 · 글.
// 개발 서버가 /api/deploy-queue 로 받아 옵니다 (scripts/deploy-queue.mjs).
const apiUrl = '/api/deploy-queue'
const refreshInterval = 10 * 60 * 1000
const collapsedCount = 5
const kindOrder = ['short', 'longform', 'blog', 'music', 'text']

const svgProps = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }

// 배포 아이콘 — 로켓
export function RocketIcon() {
  return (
    <svg {...svgProps}>
      <path d="M12 15.5 8.5 12C10 7.5 13.5 4 20 4c0 6.5-3.5 10-8 11.5Z" />
      <circle cx="15" cy="9" r="1.6" />
      <path d="M8.5 12H5l2.5-3.5h4" />
      <path d="M12 15.5V19l3.5-2.5v-4" />
      <path d="M6.5 16.5c-1.5.5-2.2 1.8-2.5 3.5 1.7-.3 3-1 3.5-2.5" />
    </svg>
  )
}

function RefreshIcon() {
  return (
    <svg {...svgProps} width={14} height={14}>
      <path d="M20 11a8 8 0 0 0-14.6-4.5L4 8" />
      <path d="M4 4v4h4" />
      <path d="M4 13a8 8 0 0 0 14.6 4.5L20 16" />
      <path d="M20 20v-4h-4" />
    </svg>
  )
}

// 콘텐츠 종류별 아이콘
export function KindIcon({ kind }) {
  switch (kind) {
    case 'music':
      return (
        <svg {...svgProps}>
          <path d="M9 18V5l11-2v13" />
          <circle cx="6.5" cy="18" r="2.5" />
          <circle cx="17.5" cy="16" r="2.5" />
        </svg>
      )
    case 'longform':
      return (
        <svg {...svgProps}>
          <rect x="2.5" y="5" width="19" height="14" rx="3" />
          <path d="m10 9.5 5 2.5-5 2.5Z" fill="currentColor" />
        </svg>
      )
    case 'short':
      return (
        <svg {...svgProps}>
          <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
          <path d="m10.5 9.5 4 2.5-4 2.5Z" fill="currentColor" />
        </svg>
      )
    case 'blog':
      return (
        <svg {...svgProps}>
          <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" />
          <path d="m13.5 6.5 4 4" />
        </svg>
      )
    default:
      return (
        <svg {...svgProps}>
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
          <path d="M14 3v5h5M9 13h6M9 17h4" />
        </svg>
      )
  }
}

export default function DeployQueue() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [kind, setKind] = useState('all')
  const [expanded, setExpanded] = useState(false)

  async function load(force = false) {
    setLoading(true)
    try {
      const response = await fetch(`${apiUrl}${force ? '?refresh' : ''}`)
      setData(await response.json())
    } catch {
      setData({ status: 'error', error: '대시보드 서버에 연결하지 못했어요.', items: [], counts: {}, kinds: {} })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    const timer = setInterval(() => load(), refreshInterval)
    return () => clearInterval(timer)
  }, [])

  const siteUrl = `${window.location.protocol}//${window.location.hostname}:${data?.port ?? 8780}`
  const items = data?.items ?? []
  const filtered = kind === 'all' ? items : items.filter((item) => item.kind === kind)
  const visible = expanded ? filtered : filtered.slice(0, collapsedCount)
  const kinds = kindOrder.filter((id) => data?.counts?.[id])

  return (
    <div className="deploy-queue" aria-labelledby="deploy-queue-title">
      <div className="deploy-head">
        <h3 id="deploy-queue-title">
          <RocketIcon /> 배포할 콘텐츠
          {data?.status === 'ok' && <span className="deploy-count">{items.length}</span>}
        </h3>
        <div className="deploy-actions">
          <button type="button" className="deploy-refresh" aria-label="다시 불러오기" disabled={loading} onClick={() => load(true)}>
            <RefreshIcon />
          </button>
          <a className="deploy-open" href={siteUrl} target="_blank" rel="noreferrer">배포 작업실 열기</a>
        </div>
      </div>

      {kinds.length > 1 && (
        <div className="deploy-filters" role="group" aria-label="콘텐츠 종류">
          <button type="button" className={kind === 'all' ? 'active' : ''} aria-pressed={kind === 'all'} onClick={() => setKind('all')}>전체 {items.length}</button>
          {kinds.map((id) => (
            <button type="button" key={id} className={`kind-${id} ${kind === id ? 'active' : ''}`} aria-pressed={kind === id} onClick={() => setKind(id)}>
              <KindIcon kind={id} /> {data.kinds[id] ?? id} {data.counts[id]}
            </button>
          ))}
        </div>
      )}

      {!data && loading && <p className="deploy-empty">배포 작업실에서 콘텐츠를 모으는 중이에요. (10~20초)</p>}
      {data?.status === 'offline' && (
        <p className="deploy-empty">배포 작업실(allaboutdeploy)이 꺼져 있어요. 켜면 여기에 올릴 콘텐츠가 보여요.</p>
      )}
      {data?.status === 'error' && <p className="deploy-empty">목록을 불러오지 못했어요: {data.error}</p>}
      {data?.status === 'ok' && items.length === 0 && <p className="deploy-empty">모두 배포했어요. 올릴 콘텐츠가 없어요.</p>}

      {visible.length > 0 && (
        <ul className="deploy-list">
          {visible.map((item) => (
            <li className="deploy-item" key={item.id}>
              <span className={`deploy-thumb kind-${item.kind}`}>
                {item.thumb ? <img src={`${siteUrl}${item.thumb}`} alt="" loading="lazy" onError={(event) => { event.currentTarget.style.display = 'none' }} /> : null}
                <KindIcon kind={item.kind} />
              </span>
              <div className="deploy-copy">
                <strong title={item.title}>{item.title}</strong>
                <span className="deploy-meta">
                  <em className={`kind-${item.kind}`}>{item.kindLabel}</em>
                  {item.date && <time dateTime={item.date}>{item.date.replaceAll('-', '.')}</time>}
                </span>
                {item.tries.length > 0 && (
                  <span className="deploy-tries">
                    {item.tries.map((t) => (
                      <span key={t.platform} className={`deploy-try ${t.status}`}>{t.platform} · {t.label}</span>
                    ))}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {filtered.length > collapsedCount && (
        <button type="button" className="deploy-more" onClick={() => setExpanded((value) => !value)}>
          {expanded ? '접기' : `${filtered.length - collapsedCount}개 더 보기`}
        </button>
      )}
      {data?.stale && <p className="deploy-empty">배포 작업실에 연결되지 않아 전에 받은 목록을 보여 주고 있어요.</p>}
    </div>
  )
}
