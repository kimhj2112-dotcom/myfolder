import './BugFixes.css'

// 각 프로젝트의 fix 커밋 중 사용에 큰 영향을 준 것만 골라 적었다 (bug_calendar.py 기록 기준).
const bugFixes = [
  {
    project: 'whatareaidoing',
    date: '2026-12-22',
    title: '작업 스케줄러에서 저장소 동기화가 안 되던 문제',
    detail: '작업 스케줄러가 pythonw로 실행하면 입력(stdin)이 없어 git이 시작되지 못하고 기록도 남기지 못한 채 꺼졌다. git에 빈 입력을 주고, 멈춘 경우 오류를 로그에 남기도록 고쳤다.',
  },
  {
    project: 'writebetter',
    date: '2026-12-05',
    title: 'md 파일 첨부 · 읽기가 안 되던 문제',
    detail: '윈도우에서 같은 포트에 서버가 두 번 떠서 파일 기능이 없는 예전 서버가 요청을 받았다. 서버가 겹쳐 뜨지 않게 막고, 메모장(CP949) · UTF-16 파일을 UTF-8로 바꿔 읽는다.',
  },
  {
    project: 'makemusic',
    date: '2026-12-19',
    title: 'AI 편집이 404로 실패하던 문제',
    detail: '켜져 있던 서버가 옛 버전이라 /api/aiedit가 없었다. 화면이 서버 버전을 확인해 옛 서버면 다시 실행하라고 알려 준다.',
  },
  {
    project: 'moneylink',
    date: '2026-12-02',
    title: '폰에서 로그인이 막히던 문제',
    detail: '앱 안 브라우저 · 개인정보 보호 모드에서 로그인 유지가 안 됐다. 출처 정보를 명시해 보내고 저장 방식을 차례로 시도하며, 알 수 없는 오류는 오류 코드와 함께 보여 준다.',
  },
  {
    project: 'makeshort',
    date: '2026-12-01',
    title: '일레븐랩스 목소리 402 오류로 멈추던 문제',
    detail: '무료 계정은 라이브러리 목소리를 API로 쓸 수 없어 402가 났다. 후보 목소리 → 기본 목소리 순으로 자동으로 넘어가게 했다.',
  },
  {
    project: 'settingcom',
    date: '2026-12-27',
    title: '서버를 다시 켜면 오류가 나던 문제',
    detail: '이미 서버가 켜져 있으면 포트 충돌 오류 대신 켜져 있는 그 화면을 연다.',
  },
  {
    project: 'stock',
    date: '2026-10-01',
    title: '지수 시세를 불러오지 못하던 문제',
    detail: '종목 기호가 인코딩된 채로 들어가 Yahoo 차트 주소가 잘못 만들어졌다. 기호를 정리한 뒤 주소를 만들고, 여러 종목 요청도 바르게 받는다.',
  },
  {
    project: 'kwangju-get-job',
    date: '2026-09-26',
    title: '로그인 때 JSON 해석 오류',
    detail: '서버가 HTML 오류 페이지를 돌려주면 화면이 JSON으로 읽으려다 실패했다. 응답 형식을 확인하고 알아볼 수 있는 오류 메시지를 보여 준다.',
  },
  {
    project: 'myfolder',
    date: '2026-10-04',
    title: 'Google 연결 확인 오류',
    detail: '파일(file://)로 열면 출처가 없어 Google 로그인이 실패했다. 연결 전에 실행 환경을 확인하고 localhost 주소로 열라고 안내한다.',
  },
]

export default function BugFixes() {
  return (
    <section className="panel bugfix-panel" id="bugfixes" aria-labelledby="bugfix-title">
      <div className="section-heading">
        <div>
          <h2 id="bugfix-title">프로젝트 주요 오류 수정</h2>
          <p>각 프로젝트에서 고친 중요한 오류 {bugFixes.length}건</p>
        </div>
      </div>

      <ul className="bugfix-list">
        {bugFixes.map((fix) => (
          <li className="bugfix-item" key={`${fix.project}-${fix.date}`}>
            <div className="bugfix-meta">
              <span className="bugfix-project">{fix.project}</span>
              <time dateTime={fix.date}>{fix.date.replaceAll('-', '.')}</time>
            </div>
            <strong className="bugfix-title">{fix.title}</strong>
            <p className="bugfix-detail">{fix.detail}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
