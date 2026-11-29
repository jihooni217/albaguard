import { recordTags } from '../lib/compare'
import { baseText, calcMonth, paymentKey, tax33, wageText } from '../lib/pay'
import { KINDS, attachmentsFor } from '../lib/photos'
import { dateKey, fmtDate, fmtDateTime, fmtDuration, fmtRange, fmtTime, minutesBetween, monthKey } from '../lib/time'
import { Photo } from './Attachments.jsx'
import { VERIFY_URL, shortHash } from '../lib/stamp'
import { monthSpan } from '../lib/request'

const won = (n) => `${Math.round(n).toLocaleString()}원`
const shortDate = (key) => `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`
const monthLabel = (ym) => `${Number(ym.slice(0, 4))}년 ${Number(ym.slice(5, 7))}월`

// 증빙 묶음: 근무 기록·수정 이력·계산 근거·입금 내역·첨부 사진을 한 문서로 보여주고 PDF로 저장한다.
// target은 { workplaceId, ym } (한 달) 또는 { workplaceId, yms } (여러 달)
export default function Evidence({ data, target, onClose }) {
  const workplace = data.workplaces.find((w) => w.id === target.workplaceId)
  const yms = [...(target.yms ?? [target.ym])].sort()
  const now = new Date()
  const todayKey = dateKey(now)

  const months = yms.map((ym) => {
    const result = calcMonth(workplace, data.records, data.schedules, ym, todayKey)
    const payment = data.payments[paymentKey(workplace.id, ym)]
    const expected = payment?.taxed ? result.total - tax33(result.total) : result.total
    return { ym, result, payment, expected }
  })
  const totalMin = months.reduce((sum, m) => sum + m.result.baseMin, 0)
  const paid = months.filter((m) => m.payment)
  const expectedSum = paid.reduce((sum, m) => sum + m.expected, 0)
  const paidSum = paid.reduce((sum, m) => sum + m.payment.amount, 0)

  const records = data.records
    .filter((r) => r.workplaceId === workplace.id && yms.includes(monthKey(r.start)))
    .sort((a, b) => new Date(a.start) - new Date(b.start))

  // 직접 입력·수정·삭제를 일어난 순서대로 모은다
  const events = records
    .flatMap((r) => [
      ...(r.source === 'manual' ? [{ type: 'manual', at: r.createdAt, reason: r.addReason, record: r }] : []),
      ...r.history.map((h) => ({ ...h, record: r })),
    ])
    .sort((a, b) => new Date(a.at) - new Date(b.at))

  const tags = recordTags(workplace.id, data.schedules, data.records, todayKey)
  // 사장님과 합의해서 쉰 날
  const offDays = data.schedules
    .filter((s) => s.off && s.workplaceId === workplace.id && yms.includes(s.date.slice(0, 7)))
    .sort((a, b) => a.date.localeCompare(b.date))
  const photos = attachmentsFor(data, workplace.id, yms)
  // 정산 요청을 보낸 기록. 이 달들과 '여러 달 합계' 요청을 모두 본다
  const STAGE_NAMES = { 1: '정산 요청 메시지', 2: '내용증명 초안' }
  const sentLog = Object.entries(data.requests ?? {})
    .filter(([key]) => key.startsWith(`${workplace.id}|`) && (key.endsWith('|all') || yms.includes(key.split('|')[1])))
    .flatMap(([key, stages]) =>
      [1, 2]
        .filter((stage) => stages[stage]?.sentAt)
        .map((stage) => ({ at: stages[stage].sentAt, stage, period: key.endsWith('|all') ? '여러 달 합계' : monthLabel(key.split('|')[1]) })),
    )
    .sort((a, b) => new Date(a.at) - new Date(b.at))
  // 서버에 등록된 지문. 기록마다 출근 때, 퇴근 때, 고칠 때마다 한 줄씩
  const STAGE_LABEL = { clockIn: '출근 시각 기록', record: '기록 내용' }
  const stampRows = records
    .flatMap((r) => ((data.stamps ?? {})[r.id] ?? []).map((s) => ({ ...s, record: r })))
    .sort((a, b) => new Date(a.at) - new Date(b.at))
  const pendingCount = (data.pendingStamps ?? []).filter((p) => records.some((r) => r.id === p.recordId)).length
  const period = monthSpan([...yms].sort(), true).text
  const diffText = (expected, amount) =>
    expected - amount >= 0 ? `${won(expected - amount)} 부족` : `${won(amount - expected)} 초과`

  function savePdf() {
    // 인쇄 창에서 'PDF로 저장'을 고르면 파일 이름으로 쓰인다
    const title = document.title
    document.title = `알바가드_증빙_${workplace.name}_${yms[0]}${yms.length > 1 ? `~${yms.at(-1)}` : ''}`
    window.addEventListener('afterprint', () => (document.title = title), { once: true })
    window.print()
  }

  return (
    <div className="evidence-screen" role="dialog" aria-modal="true" aria-label="증빙 묶음">
      <div className="evidence-bar">
        <button className="btn small" onClick={onClose}>
          닫기
        </button>
        <button className="btn small primary" onClick={savePdf}>
          PDF로 저장
        </button>
      </div>
      <p className="evidence-hint">
        {/* 아이폰 인쇄 창에는 "PDF로 저장"이 없고, 위쪽 공유 버튼에서 "파일에 저장"을 고른다 */}
        {(/iPhone|iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)))
          ? '인쇄 창이 뜨면 위쪽 공유 버튼을 누르고 "파일에 저장"을 골라 주세요.'
          : '인쇄 창이 뜨면 프린터 대신 "PDF로 저장"을 골라 주세요.'}{' '}
        이 자료는 내 기록을 정리한 참고용이라, 통장 내역이나 사장님과
        나눈 메시지를 함께 내야 힘이 생겨요.
      </p>

      <article className="evidence-doc">
        <h1>근무·급여 증빙 자료</h1>
        <table>
          <tbody>
            <tr>
              <th>근무지</th>
              <td>{workplace.name}</td>
            </tr>
            <tr>
              <th>대상 기간</th>
              <td>{period}</td>
            </tr>
            <tr>
              <th>시급</th>
              <td>
                {wageText(workplace)} ({workplace.fivePlus ? '5인 이상' : '5인 미만'} 사업장)
              </td>
            </tr>
            <tr>
              <th>총 근무 시간</th>
              <td>
                {fmtDuration(totalMin)}
                {workplace.breakMin > 0 && ' (무급 휴게시간 제외)'}
              </td>
            </tr>
            <tr>
              <th>문서 작성</th>
              <td>
                {now.getFullYear()}년 {now.getMonth() + 1}월 {now.getDate()}일 {fmtTime(now.toISOString())} (알바가드 앱에서 출력)
              </td>
            </tr>
          </tbody>
        </table>

        <h2>1. 근무 기록</h2>
        {records.length === 0 ? (
          <p>이 기간의 근무 기록이 없습니다.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>날짜</th>
                <th>출근 ~ 퇴근</th>
                <th>근무 시간</th>
                <th>비고</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => {
                const edits = r.history.filter((h) => h.type === 'edit').length
                const notes = [
                  r.source === 'manual' ? '나중에 입력' : '버튼 기록',
                  tags[r.id],
                  edits > 0 && `수정 ${edits}회`,
                  r.deleted && '삭제됨(합계 제외)',
                ].filter(Boolean)
                return (
                  <tr key={r.id} className={r.deleted ? 'struck' : undefined}>
                    <td>{fmtDate(r.start)}</td>
                    <td>{fmtRange(r.start, r.end)}</td>
                    <td>{fmtDuration(minutesBetween(r.start, r.end))}</td>
                    <td>{notes.join(', ')}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}

        {offDays.length > 0 && (
          <p className="small">
            합의하여 쉰 날(결근 아님):{' '}
            {offDays.map((s) => `${fmtDate(s.date)} ${s.start}~${s.end} (${fmtDateTime(s.offAt)} 표시)`).join(', ')}
          </p>
        )}

        <h2>2. 수정 이력</h2>
        {events.length === 0 ? (
          <p>모든 기록이 출퇴근 버튼으로 남긴 그대로이며, 수정·삭제·직접 입력한 기록이 없습니다.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>일시</th>
                <th>대상 기록</th>
                <th>내용</th>
                <th>사유</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e, i) => (
                <tr key={i}>
                  <td>{fmtDateTime(e.at)}</td>
                  <td>{fmtDate(e.record.start)}</td>
                  <td>
                    {e.type === 'manual' && '직접 입력'}
                    {e.type === 'delete' &&
                      `삭제 (삭제 전 ${fmtDateTime(e.before.start)} ~ ${fmtDateTime(e.before.end)})`}
                    {e.type === 'edit' &&
                      `수정: ${fmtDateTime(e.before.start)} ~ ${fmtDateTime(e.before.end)} → ${fmtDateTime(
                        e.after.start,
                      )} ~ ${fmtDateTime(e.after.end)}`}
                  </td>
                  <td>{e.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <h2>3. 계산 근거</h2>
        {months.map(({ ym, result }) => (
          <table key={ym} className="calc-table">
            {yms.length > 1 && <caption>{monthLabel(ym)}</caption>}
            <tbody>
              <tr>
                <th>기본급</th>
                <td>{baseText(result)}</td>
                <td className="num">{won(result.basePay)}</td>
              </tr>
              <tr>
                <th>주휴수당</th>
                <td>
                  {result.weeks.filter((w) => w.eligible).length === 0
                    ? '대상 주 없음'
                    : result.weeks
                        .filter((w) => w.eligible)
                        .map((w) => (
                          <div key={w.startKey}>
                            {shortDate(w.startKey)}~{shortDate(w.endKey)} 주 {fmtDuration(w.basisMin)} ÷ 40시간 × 8시간
                            × 시급 = {won(w.pay)}
                          </div>
                        ))}
                </td>
                <td className="num">{won(result.holidayPay)}</td>
              </tr>
              <tr>
                <th>야간수당</th>
                <td>
                  {workplace.fivePlus
                    ? `22시~06시 ${fmtDuration(result.nightMin)} × 시급의 50%`
                    : '5인 미만 사업장은 해당 없음'}
                </td>
                <td className="num">{won(result.nightPay)}</td>
              </tr>
              <tr>
                <th>예상 급여</th>
                <td>기본급 + 주휴수당 + 야간수당</td>
                <td className="num strong">{won(result.total)}</td>
              </tr>
            </tbody>
          </table>
        ))}
        <p className="small">
          주휴수당은 주 15시간 이상 일한 주에 대해 계산했고, 한 주는 월~일, 일요일이 든 달에 포함했습니다. 연장근로 가산은
          반영하지 않았습니다.{' '}
          {workplace.breakMin > 0
            ? `무급 휴게시간(4시간마다 ${workplace.breakMin}분)은 근무 시간에서 제외했습니다.`
            : '휴게시간은 제외하지 않았습니다.'}
        </p>

        <h2>4. 입금 내역</h2>
        {paid.length === 0 ? (
          <p>실제 받은 금액이 아직 입력되지 않았습니다.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>달</th>
                <th>예상 급여</th>
                <th>
                  받은 금액
                  <br />
                  (본인 입력)
                </th>
                <th>차액</th>
              </tr>
            </thead>
            <tbody>
              {paid.map((m) => (
                <tr key={m.ym}>
                  <td>{monthLabel(m.ym)}</td>
                  <td className="num">
                    {won(m.expected)}
                    {m.payment.taxed && <div className="small">3.3% 공제 후</div>}
                  </td>
                  <td className="num">{won(m.payment.amount)}</td>
                  <td className="num strong wrap">{diffText(m.expected, m.payment.amount)}</td>
                </tr>
              ))}
              {paid.length > 1 && (
                <tr>
                  <th>합계</th>
                  <td className="num strong">{won(expectedSum)}</td>
                  <td className="num strong">{won(paidSum)}</td>
                  <td className="num strong wrap">{diffText(expectedSum, paidSum)}</td>
                </tr>
              )}
            </tbody>
          </table>
        )}
        <p className="small">입금 내역은 통장 거래 내역이나 급여명세서 사본을 함께 첨부하면 좋습니다.</p>

        <h2>5. 첨부 사진</h2>
        {photos.length === 0 ? (
          <p>첨부한 사진이 없습니다.</p>
        ) : (
          photos.map((a, i) => (
            <figure key={a.id} className="evidence-photo">
              <figcaption>
                [{i + 1}] {KINDS[a.kind]} · {fmtDate(a.date)} 자료 · {fmtDateTime(a.addedAt)} 첨부
                {a.note && ` · ${a.note}`}
              </figcaption>
              <Photo id={a.id} alt={KINDS[a.kind]} />
            </figure>
          ))
        )}

        <h2>6. 정산 요청 이력</h2>
        {sentLog.length === 0 ? (
          <p>앱에서 보낸 것으로 표시한 정산 요청이 아직 없습니다.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>보낸 시각 (본인 표시)</th>
                <th>내용</th>
                <th>대상 기간</th>
              </tr>
            </thead>
            <tbody>
              {sentLog.map((e, i) => (
                <tr key={i}>
                  <td>{fmtDateTime(e.at)}</td>
                  <td>{STAGE_NAMES[e.stage]}</td>
                  <td>{e.period}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="small">보낸 시각은 앱에서 "보냈어요"를 누른 시각입니다. 실제로 보낸 메시지 화면을 함께 첨부하면 좋습니다.</p>

        <h2>7. 기록 등록 확인</h2>
        {stampRows.length === 0 ? (
          <p>
            이 기간의 기록 중 서버에 등록된 확인 번호가 없습니다.
            {pendingCount > 0 && ` (${pendingCount}건은 아직 보내지 못했습니다. 인터넷에 연결되면 등록됩니다.)`}
          </p>
        ) : (
          <>
            <p className="small">
              기록을 남기거나 고칠 때마다 서버에 확인 번호와 등록 시각이 남았습니다.
              <br />
              <b>확인 번호</b>: 기록 내용으로 만든 번호입니다. 내용이 한 글자라도 바뀌면 번호가 달라집니다.
              <br />
              <b>등록 시각</b>: 서버가 찍은 시각입니다. 등록된 줄은 앱에서 고치거나 지울 수 없습니다.
              <br />
              <b>서버에 있는 것</b>: 확인 번호 · 등록 시각 · 기록 번호 · 무작위 기기 번호뿐입니다. 기록 내용은 서버에 없습니다.
              <br />
              같은 기록에 줄이 여러 개면 그만큼 고쳐진 것이고, 2번 항목과 맞춰 볼 수 있습니다.
            </p>
            <table>
              <thead>
                <tr>
                  <th>대상 기록</th>
                  <th>무엇을</th>
                  <th>서버 등록 시각</th>
                  <th>확인 번호</th>
                </tr>
              </thead>
              <tbody>
                {stampRows.map((s, i) => (
                  <tr key={i}>
                    <td>{fmtDate(s.record.start)}</td>
                    <td>{STAGE_LABEL[s.stage] ?? s.stage}</td>
                    <td>{fmtDateTime(s.at)}</td>
                    <td className="mono">{shortHash(s.hash)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">
              확인 방법: {VERIFY_URL} 에 확인 번호를 넣으면 서버에 등록된 시각이 나옵니다. 같은 페이지에서 앱의 백업 파일을 고르면
              기록 내용이 등록된 번호와 같은지도 볼 수 있습니다.
              {pendingCount > 0 && ` ${pendingCount}건은 아직 보내지 못해 빠져 있습니다.`}
            </p>
          </>
        )}

        <p className="small footer">
          이 문서는 알바가드 앱에 저장된 기록을 그대로 출력한 것입니다. 기록을 고치거나 지운 경우 그 전후 내용과 시점, 사유가
          2번 항목에 남아 있습니다.
        </p>
        <p className="small">
          본인이 직접 남긴 기록을 정리한 참고 자료이며, 이 문서만으로 법적 효력이나 증거 인정이 보장되지는 않습니다. 7번의
          등록 확인은 "그 내용이 그 시각에 있었고 그 뒤 바뀌지 않았다"는 것을 보여 줄 뿐입니다. 통장 거래 내역, 주고받은
          메시지 등 다른 자료와 함께 제출하시기 바랍니다. 법률 자문이 아닙니다.
        </p>
      </article>
    </div>
  )
}
