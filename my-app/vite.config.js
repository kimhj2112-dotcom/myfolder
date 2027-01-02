import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { syncCalendar } from './scripts/sync-calendar.mjs'
import { connectNaverBlog, fetchNaverBlog } from './scripts/naver-blog.mjs'
import { shoppingStatus, searchShopping } from './scripts/shopping.mjs'
import { deployQueue } from './scripts/deploy-queue.mjs'
import { freeCredits } from './scripts/free-credits.mjs'
import { theaterList, megaboxShowtimes, startCgvSeatsJob, startBookingJob, getJob } from './scripts/movie-booking.mjs'

const AUTO_SYNC_MS = 15 * 60 * 1000

function sendJson(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > 20000) reject(new Error('요청이 너무 큽니다.'))
    })
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}) } catch { reject(new Error('JSON 형식이 아닙니다.')) }
    })
    req.on('error', reject)
  })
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

      // 영화 예매 (광주 CGV · 메가박스)
      server.middlewares.use('/api/movies', async (req, res) => {
        const url = new URL(req.url, 'http://localhost')
        try {
          if (req.method === 'GET' && url.pathname === '/theaters') return sendJson(res, 200, theaterList())
          if (req.method === 'GET' && url.pathname === '/showtimes') {
            const params = Object.fromEntries(url.searchParams)
            if (params.chain === 'megabox') return sendJson(res, 200, await megaboxShowtimes(params))
            if (params.chain === 'cgv') return sendJson(res, 202, { job: startCgvSeatsJob(params) })
            return sendJson(res, 400, { error: '영화관을 골라 주세요.' })
          }
          if (req.method === 'POST' && url.pathname === '/book') return sendJson(res, 202, { job: startBookingJob(await readJson(req)) })
          const jobMatch = url.pathname.match(/^\/jobs\/([\w-]+)$/)
          if (req.method === 'GET' && jobMatch) {
            const job = getJob(jobMatch[1])
            return job ? sendJson(res, 200, { job }) : sendJson(res, 404, { error: '작업을 찾지 못했어요.' })
          }
          sendJson(res, 404, { error: '없는 주소입니다.' })
        } catch (error) {
          sendJson(res, error.status ?? 400, { error: error.message })
        }
      })

      // 쇼핑몰 연결 (쿠팡 · 네이버쇼핑 · G마켓 · 옥션 · 11번가 · 당근)
      server.middlewares.use('/api/shopping', async (req, res) => {
        const url = new URL(req.url, 'http://localhost')
        try {
          if (req.method !== 'GET') return sendJson(res, 405, { error: 'GET만 지원합니다.' })
          if (url.pathname === '/status') return sendJson(res, 200, await shoppingStatus())
          if (url.pathname === '/search') return sendJson(res, 200, await searchShopping(Object.fromEntries(url.searchParams)))
          sendJson(res, 404, { error: '없는 주소입니다.' })
        } catch (error) {
          sendJson(res, 400, { error: error.message })
        }
      })

      // 배포할 콘텐츠 (allaboutdeploy 에서 아직 게시하지 않은 것) — 처음 열 때 기다리지 않게 미리 받아 둡니다.
      deployQueue()
      server.middlewares.use('/api/deploy-queue', async (req, res) => {
        if (req.method !== 'GET') return sendJson(res, 405, { error: 'GET만 지원합니다.' })
        const force = new URL(req.url, 'http://localhost').searchParams.has('refresh')
        sendJson(res, 200, await deployQueue({ force }))
      })

      // 무료 크레딧 보유현황 · 추천 특가 (맨 윗줄)
      server.middlewares.use('/api/free-credits', async (req, res) => {
        if (req.method !== 'GET') return sendJson(res, 405, { error: 'GET만 지원합니다.' })
        try {
          sendJson(res, 200, await freeCredits())
        } catch (error) {
          sendJson(res, 500, { status: 'error', error: error.message })
        }
      })

      server.middlewares.use('/api/naver-blog', async (req, res) => {
        if (req.method === 'POST') {
          // JSON 만 받아서 다른 사이트의 폼이 설정을 바꾸지 못하게 합니다.
          if (!req.headers['content-type']?.startsWith('application/json')) return sendJson(res, 415, { error: 'JSON만 지원합니다.' })
          try {
            return sendJson(res, 200, await connectNaverBlog((await readJson(req)).blog))
          } catch (error) {
            return sendJson(res, 400, { error: error.message })
          }
        }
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
