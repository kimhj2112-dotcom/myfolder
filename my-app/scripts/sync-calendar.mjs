// Google 캘린더(비공개 iCal 주소)의 일정을 받아 public/google-calendar.json 으로 저장합니다.
// 사용: npm run sync:calendar   (매일 07:00 Windows 작업 스케줄러가 실행)
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import ical from 'node-ical'

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const configPath = path.join(appDir, 'calendar.config.json')
const outputPath = path.join(appDir, 'public', 'google-calendar.json')

const MONTHS_BACK = 3
const MONTHS_AHEAD = 12
const MAX_DAYS_PER_EVENT = 60

const pad = (value) => String(value).padStart(2, '0')
const dateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const timeLabel = (date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`
const textOf = (value) => (typeof value === 'object' && value !== null ? value.val : value) ?? ''

async function readIcalUrl() {
  let config
  try {
    config = JSON.parse(await readFile(configPath, 'utf8'))
  } catch {
    throw new Error(`설정 파일이 없습니다: ${configPath}\n{"icalUrl": "Google 캘린더의 비공개 iCal 주소"} 형식으로 만들어 주세요.`)
  }
  const urls = [config.icalUrl, ...(config.icalUrls ?? [])].filter(Boolean)
  if (!urls.length) throw new Error('calendar.config.json 에 icalUrl 이 비어 있습니다.')
  return urls
}

function eventDays(instance) {
  const start = new Date(instance.start)
  const end = new Date(instance.end ?? instance.start)
  const days = [new Date(start.getFullYear(), start.getMonth(), start.getDate())]
  // 종일 일정의 끝은 다음날 0시(미포함), 시간 일정은 끝나는 시각이 속한 날까지 표시합니다.
  const last = new Date(end.getTime() - 1)
  while (days.length < MAX_DAYS_PER_EVENT) {
    const next = new Date(days.at(-1))
    next.setDate(next.getDate() + 1)
    if (next > last) break
    days.push(next)
  }
  return days
}

export async function syncCalendar({ log = console.log } = {}) {
  const urls = await readIcalUrl()
  const now = new Date()
  const from = new Date(now.getFullYear(), now.getMonth() - MONTHS_BACK, 1)
  const to = new Date(now.getFullYear(), now.getMonth() + MONTHS_AHEAD + 1, 0, 23, 59, 59)
  const events = {}
  let count = 0

  for (const [calendarIndex, url] of urls.entries()) {
    const data = await ical.async.fromURL(url)
    for (const item of Object.values(data)) {
      if (item.type !== 'VEVENT' || item.status === 'CANCELLED') continue
      const instances = ical.expandRecurringEvent(item, { from, to, expandOngoing: true })
      for (const instance of instances) {
        if (instance.event?.status === 'CANCELLED') continue
        const start = new Date(instance.start)
        const title = String(textOf(instance.summary)).trim() || '(제목 없음)'
        const location = String(textOf(instance.event?.location)).trim()
        eventDays(instance).forEach((day, dayIndex) => {
          const key = dateKey(day)
          const isContinuation = dayIndex > 0
          ;(events[key] ??= []).push({
            id: `${item.uid}-${start.toISOString()}-${dayIndex}`,
            time: instance.isFullDay || isContinuation ? '종일' : timeLabel(start),
            sortKey: instance.isFullDay || isContinuation ? '00:00' : timeLabel(start),
            title,
            detail: location || (instance.isFullDay ? '종일 일정' : `${timeLabel(start)} – ${timeLabel(new Date(instance.end))}`),
            accent: calendarIndex % 2 ? 'coral' : 'green',
          })
        })
        count += 1
      }
    }
  }

  for (const list of Object.values(events)) list.sort((a, b) => a.sortKey.localeCompare(b.sortKey))

  const payload = { syncedAt: now.toISOString(), range: { from: dateKey(from), to: dateKey(to) }, events }
  await mkdir(path.dirname(outputPath), { recursive: true })
  const tempPath = `${outputPath}.tmp`
  await writeFile(tempPath, JSON.stringify(payload))
  await rename(tempPath, outputPath)
  log(`[${now.toLocaleString('ko-KR')}] Google 캘린더 일정 ${count}건 동기화 완료 → ${outputPath}`)
  return payload
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  syncCalendar().catch((error) => {
    console.error(`[${new Date().toLocaleString('ko-KR')}] 동기화 실패:`, error.message)
    process.exitCode = 1
  })
}
