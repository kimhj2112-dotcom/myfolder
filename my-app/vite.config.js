import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { syncCalendar } from './scripts/sync-calendar.mjs'
import { fetchNaverBlog } from './scripts/naver-blog.mjs'

const AUTO_SYNC_MS = 15 * 60 * 1000

function sendJson(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

// 대시보드가 호출하는 엔드포인트 (개발 서버 전용)
function dashboardApi() {
  return {
    name: 'dashboard-api',
    configureServer(server) {
      // 서버가 켜져 있는 동안 Google 캘린더를 자동으로 동기화합니다. (버튼 없이도 새 일정이 바로 보이게)
      const autoSync = () => syncCalendar({ log: () => {} })
        .then((payload) => server.config.logger.info(`[캘린더] 자동 동기화 ${new Date(payload.syncedAt).toLocaleTimeString('ko-KR')}`))
        .catch((error) => server.config.logger.warn(`[캘린더] 자동 동기화 실패: ${error.message}`))
      autoSync()
      const timer = setInterval(autoSync, AUTO_SYNC_MS)
      server.httpServer?.once('close', () => clearInterval(timer))

      server.middlewares.use('/api/sync-calendar', async (req, res) => {
        if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST만 지원합니다.' })
        try {
          const payload = await syncCalendar()
          sendJson(res, 200, { syncedAt: payload.syncedAt })
        } catch (error) {
          sendJson(res, 500, { error: error.message })
        }
      })

      server.middlewares.use('/api/naver-blog', async (req, res) => {
        try {
          const force = new URL(req.url, 'http://localhost').searchParams.has('refresh')
          sendJson(res, 200, await fetchNaverBlog({ force }))
        } catch (error) {
          sendJson(res, 502, { status: 'error', error: error.message, posts: [] })
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), dashboardApi()],
  // 5173은 다른 프로젝트가 쓰고 있어서 고정 포트를 사용합니다. (방화벽 규칙도 이 포트 기준)
  server: { host: true, port: 5174, strictPort: true },
})
