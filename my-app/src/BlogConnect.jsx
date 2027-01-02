import { useState } from 'react'
import './BlogConnect.css'

// 이 PC 에 블로그 설정(blog.config.json)이 없을 때 — 주소나 ID 를 넣으면 바로 연결합니다.
export default function BlogConnect({ onConnected }) {
  const [blog, setBlog] = useState('')
  const [error, setError] = useState('')
  const [isConnecting, setIsConnecting] = useState(false)

  async function connect(event) {
    event.preventDefault()
    setError('')
    setIsConnecting(true)
    try {
      const response = await fetch('/api/naver-blog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blog }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      onConnected(data)
    } catch (failure) {
      setError(failure.message || '연결하지 못했어요. 다시 시도해 주세요.')
      setIsConnecting(false)
    }
  }

  return (
    <form className="blog-connect" onSubmit={connect}>
      <label htmlFor="blog-id">네이버 블로그 주소나 ID를 넣으면 최근 글이 보여요. 이 PC에서 한 번만 하면 돼요.</label>
      <div>
        <input id="blog-id" value={blog} onChange={(event) => setBlog(event.target.value)} placeholder="blog.naver.com/내아이디" maxLength={200} autoCapitalize="none" autoComplete="off" spellCheck={false} required />
        <button type="submit" className="connect-button" disabled={isConnecting}>{isConnecting ? '연결 중…' : '연결'}</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  )
}
