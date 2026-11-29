// 금액 입력 칸: 숫자만 남기고, 화면에는 1,000처럼 쉼표를 넣어 보여 준다
export const onlyDigits = (value) => String(value ?? '').replace(/[^0-9]/g, '')
export const withCommas = (value) => {
  const digits = onlyDigits(value)
  return digits === '' ? '' : Number(digits).toLocaleString('ko-KR')
}

// 입금 알림 문자(또는 명세서 사진에서 복사한 글)를 금액 칸에 통째로 붙였을 때 받은 금액만 찾는다.
// 숫자 · 쉼표 · "원"만 있는 보통 입력이면 null(그대로 둔다). 찾지 못하면 { amount: null }.
// 문자 내용은 저장하지 않는다. 날짜(11/10)가 있으면 어디서 온 금액인지 보여 주려고 같이 돌려준다
const AMOUNT = '([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)'
const KEYWORDS = ['입금', '실지급액', '차인지급액', '실수령액', '지급액']
export function parseDepositText(text) {
  const t = String(text ?? '')
  if (!/[^0-9,\s원₩]/.test(t)) return null
  const date = t.match(/(?:^|[^0-9])(1[0-2]|0?[1-9])[/.](3[01]|[12][0-9]|0?[1-9])(?![0-9])/)
  const when = date ? `${Number(date[1])}/${Number(date[2])}` : null
  for (const k of KEYWORDS) {
    // "입금 1,537,680원" · "입금: 1,537,680" 또는 "1,537,680원 입금"
    const after = t.match(new RegExp(String.raw`${k}\s*[:：]?\s*₩?\s*${AMOUNT}`))
    const before = t.match(new RegExp(String.raw`${AMOUNT}\s*원\s*${k}`))
    const m = after || before
    if (m) return { amount: m[1].replace(/,/g, ''), when }
  }
  return { amount: null, when }
}
