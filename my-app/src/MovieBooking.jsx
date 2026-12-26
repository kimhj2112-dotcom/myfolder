import { useEffect, useRef, useState } from 'react'
import './MovieBooking.css'

// 영화 예매 — 캘린더에서 고른 날짜로 광주 CGV · 메가박스의 남은 좌석을 찾고 예매합니다.
// 리눅스: Claude in Chrome / 윈도우: ego 브라우저 (서버가 OS 를 보고 정합니다)
const apiBase = '/api/movies'
const pollInterval = 3000

const pad = (value) => String(value).padStart(2, '0')
const toKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

function loadPrefs() {
  try {
    return { chain: 'cgv', theaters: {}, seats: 2, ...JSON.parse(localStorage.getItem('pado-movie-prefs') ?? '{}') }
  } catch {
    return { chain: 'cgv', theaters: {}, seats: 2 }
  }
}

export function BrowserIcon({ browser }) {
  const common = { width: 16, height: 16, viewBox: '0 0 24 24', 'aria-hidden': true }
  if (browser === 'ego') {
    return (
      <svg {...common} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="12" cy="12" r="9.5" />
        <path d="M8 12h8a4 4 0 1 0-1.2 2.9" />
      </svg>
    )
  }
  return (
    <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9.5" />
      <circle cx="12" cy="12" r="3.6" />
      <path d="M12 8.4h8.6M8.9 13.8 4.6 6.3M15.1 13.8l-4.3 7.6" />
    </svg>
  )
}

function FilmIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" />
    </svg>
  )
}

function seatTone(rest, total) {
  if (!rest) return 'soldout'
  if (total && rest / total < 0.2) return 'few'
  return 'many'
}

export default function MovieBooking({ selectedDate }) {
  const [config, setConfig] = useState(null)
  const [configError, setConfigError] = useState('')
  const [prefs, setPrefs] = useState(loadPrefs)
  // 조회 결과는 조회 조건(scope)과 함께 저장하고, 날짜 · 지점이 바뀌면 보이지 않게 합니다.
  const [lookupState, setLookupState] = useState({ state: 'idle' }) // idle | loading | waiting | done | error | login
  const [selectedState, setSelectedState] = useState(null)
  const [bookingState, setBookingState] = useState({ state: 'idle' })
  const pollRef = useRef({})

  const dateKey = toKey(selectedDate)
  const dateLabel = `${selectedDate.getMonth() + 1}월 ${selectedDate.getDate()}일`
  const chain = config?.chains[prefs.chain]
  const theaterId = prefs.theaters[prefs.chain] ?? chain?.theaters[0]?.id ?? ''
  const theaterName = chain?.theaters.find((item) => item.id === theaterId)?.name ?? ''
  const browserLabel = config?.browserLabel ?? '브라우저'
  const scope = `${prefs.chain}|${theaterId}|${dateKey}`
  const lookup = lookupState.scope === scope ? lookupState : { state: 'idle' }
  const booking = bookingState.scope === scope ? bookingState : { state: 'idle' }
  const selected = selectedState?.scope === scope ? selectedState.item : null
  const setLookup = (value) => setLookupState({ ...value, scope })
  const setBooking = (value) => setBookingState({ ...value, scope })
  const setSelected = (item) => setSelectedState(item ? { item, scope } : null)

  useEffect(() => {
    fetch(`${apiBase}/theaters`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('개발 서버(npm run dev)에서만 쓸 수 있어요.'))))
      .then(setConfig)
      .catch((error) => setConfigError(error.message))
  }, [])

  useEffect(() => localStorage.setItem('pado-movie-prefs', JSON.stringify(prefs)), [prefs])

  useEffect(() => () => Object.values(pollRef.current).forEach(clearTimeout), [])

  function pollJob(name, id, onDone) {
    clearTimeout(pollRef.current[name])
    pollRef.current[name] = setTimeout(async () => {
      try {
        const response = await fetch(`${apiBase}/jobs/${id}`, { cache: 'no-store' })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error)
        if (data.job.state === 'running') return pollJob(name, id, onDone)
        onDone(data.job.result ?? { status: 'error', message: '결과가 비어 있어요.' })
      } catch (error) {
        onDone({ status: 'error', message: error.message })
      }
    }, pollInterval)
  }

  async function searchSeats() {
    setSelected(null)
    setBooking({ state: 'idle' })
    setLookup({ state: 'loading' })
    try {
      const query = new URLSearchParams({ chain: prefs.chain, theater: theaterId, date: dateKey })
      const response = await fetch(`${apiBase}/showtimes?${query}`, { cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      if (data.job) {
        setLookup({ state: 'waiting' })
        pollJob('lookup', data.job.id, (result) => {
          if (result.status === 'login_required') return setLookup({ state: 'login', message: result.message })
          if (result.status !== 'ok') return setLookup({ state: 'error', message: result.message })
          setLookup({ state: 'done', showtimes: result.showtimes ?? [] })
        })
        return
      }
      setLookup({ state: 'done', showtimes: data.showtimes })
    } catch (error) {
      setLookup({ state: 'error', message: error.message })
    }
  }

  async function book() {
    if (!selected) return
    setBooking({ state: 'running' })
    try {
      const response = await fetch(`${apiBase}/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chain: prefs.chain, theater: theaterId, date: dateKey, showtime: selected, seats: prefs.seats }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      pollJob('book', data.job.id, (result) => {
        if (result.status === 'login_required') return setBooking({ state: 'login', message: result.message })
        if (result.status !== 'ok') return setBooking({ state: 'error', message: result.message })
        setBooking({ state: 'done', message: result.message, seats: result.seats })
      })
    } catch (error) {
      setBooking({ state: 'error', message: error.message })
    }
  }

  const grouped = (lookup.showtimes ?? []).reduce((groups, item) => {
    ;(groups[item.movie] ??= []).push(item)
    return groups
  }, {})

  const loginBox = (message) => (
    <div className="movie-alert login" role="alert">
      <strong>{chain?.name} 로그인이 필요해요.</strong>
      <span>{message || `${browserLabel}에서 ${chain?.name}에 로그인한 뒤 다시 눌러 주세요.`}</span>
      {config?.browser === 'ego'
        ? <span className="movie-hint">ego 브라우저에서 로그인해야 예매 작업이 로그인 상태를 씁니다.</span>
        : <a className="movie-link" href={chain?.login} target="_blank" rel="noreferrer">{chain?.name} 로그인 열기</a>}
    </div>
  )

  return (
    <div className="movie-booking" aria-label="영화 예매">
      <div className="movie-head">
        <h3><FilmIcon /> 영화 예매 <span>{dateLabel}</span></h3>
        {config && (
          <span className={`browser-badge ${config.browser}`} title={`${browserLabel}로 예매합니다`}>
            <BrowserIcon browser={config.browser} /> {browserLabel}
          </span>
        )}
      </div>

      {configError ? <p className="movie-empty">{configError}</p> : !config ? <p className="movie-empty">불러오는 중…</p> : (
        <>
          <div className="movie-controls">
            <div className="chain-toggle" role="group" aria-label="영화관">
              {Object.entries(config.chains).map(([id, item]) => (
                <button key={id} type="button" className={`chain-button ${id} ${prefs.chain === id ? 'active' : ''}`} aria-pressed={prefs.chain === id} onClick={() => setPrefs({ ...prefs, chain: id })}>
                  {item.name}
                </button>
              ))}
            </div>
            <select aria-label="지점" value={theaterId} onChange={(event) => setPrefs({ ...prefs, theaters: { ...prefs.theaters, [prefs.chain]: event.target.value } })}>
              {chain.theaters.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <select aria-label="인원" value={prefs.seats} onChange={(event) => setPrefs({ ...prefs, seats: Number(event.target.value) })}>
              {[1, 2, 3, 4, 5, 6].map((count) => <option key={count} value={count}>{count}명</option>)}
            </select>
            <button type="button" className="movie-search" disabled={lookup.state === 'loading' || lookup.state === 'waiting'} onClick={searchSeats}>
              남은 좌석 조회
            </button>
          </div>

          {lookup.state === 'loading' && <p className="movie-empty">상영시간표를 불러오는 중…</p>}
          {lookup.state === 'waiting' && (
            <p className="movie-empty busy"><BrowserIcon browser={config.browser} /> {browserLabel}로 {chain.name} {theaterName} 좌석을 조회하는 중이에요 (1~3분).</p>
          )}
          {lookup.state === 'login' && loginBox(lookup.message)}
          {lookup.state === 'error' && <div className="movie-alert" role="alert">{lookup.message}</div>}
          {lookup.state === 'done' && !lookup.showtimes.length && <p className="movie-empty">{dateLabel} {theaterName} 상영 일정이 없어요.</p>}

          {lookup.state === 'done' && lookup.showtimes.length > 0 && (
            <div className="movie-list">
              {Object.entries(grouped).map(([movie, items]) => (
                <div className="movie-row" key={movie}>
                  <strong className="movie-title">{movie}</strong>
                  <div className="showtimes">
                    {items.map((item) => {
                      const tone = seatTone(item.restSeats, item.totalSeats)
                      const isSelected = selected && selected.movie === item.movie && selected.start === item.start && selected.screen === item.screen
                      return (
                        <button
                          key={`${item.start}-${item.screen}-${item.id ?? ''}`}
                          type="button"
                          className={`showtime ${tone} ${isSelected ? 'selected' : ''}`}
                          disabled={tone === 'soldout' || item.restSeats < prefs.seats}
                          title={item.screen}
                          onClick={() => { setSelected(item); setBooking({ state: 'idle' }) }}
                        >
                          <b>{item.start}</b>
                          <em>{tone === 'soldout' ? '매진' : `${item.restSeats}${item.totalSeats ? `/${item.totalSeats}` : ''}석`}</em>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {selected && (
            <div className="movie-book">
              <span>
                <strong>{selected.movie}</strong> · {selected.start}{selected.end ? `~${selected.end}` : ''} · {selected.screen} · {prefs.seats}명
              </span>
              <button type="button" className={`book-button ${config.browser}`} disabled={booking.state === 'running'} onClick={book}>
                <BrowserIcon browser={config.browser} />
                {booking.state === 'running' ? '예매 진행 중…' : `${browserLabel}로 예매`}
              </button>
            </div>
          )}
          {booking.state === 'running' && <p className="movie-empty busy">{browserLabel}가 좌석을 고르는 중이에요. 결제 직전에서 멈춥니다.</p>}
          {booking.state === 'login' && loginBox(booking.message)}
          {booking.state === 'error' && <div className="movie-alert" role="alert">{booking.message}</div>}
          {booking.state === 'done' && (
            <div className="movie-alert ok" role="status">
              <strong>좌석을 잡아 두었어요{booking.seats?.length ? ` (${booking.seats.join(', ')})` : ''}.</strong>
              <span>{booking.message || `${browserLabel}에 열린 탭에서 결제를 마쳐 주세요.`}</span>
            </div>
          )}
          <p className="movie-note">결제는 자동으로 하지 않아요. 좌석 선택 후 결제 화면에서 멈추면 직접 결제해 주세요.</p>
        </>
      )}
    </div>
  )
}
