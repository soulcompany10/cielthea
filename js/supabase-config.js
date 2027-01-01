/*
 * Cielthea 연결 설정
 * ---------------------------------------------------------------------------
 * 1) Supabase 프로젝트를 만들고(FREE 플랜, $0) supabase/schema.sql 을 SQL Editor에서 실행합니다.
 * 2) Project Settings > API 에서 Project URL 과 anon(Publishable) key 를 복사합니다.
 * 3) 아래 url 과 anonKey 에 붙여넣고 저장하면, 앱이 자동으로
 *    체험(데모) 모드 → 실제 서버(멀티 유저) 모드로 바뀝니다.
 *
 * 2027-01-01 연결 완료: 프로젝트 cielthea (KyoyukNote 조직 · Free 플랜 · Northeast Asia (Seoul) ap-northeast-2)
 *   Project ref: wxwunfqtfzaituolbuvy · schema.sql 적용 완료(테이블 10 · RLS 10 · 정책 32 · 함수 8 · media 버킷)
 *   비밀 키(secret · service_role)는 절대 여기 넣지 않습니다. 금고에만 보관합니다.
 *
 * 비워 두면 체험(데모) 모드: 이 브라우저의 localStorage에만 저장됩니다.
 *
 * anon key 는 공개되어도 안전한 키입니다. 실제 보안은 supabase/schema.sql 의
 * RLS(Row Level Security) 정책과 Storage 정책이 맡습니다.
 * (service_role 키는 절대 여기 넣지 마세요.)
 */
window.CIELTHEA_SUPABASE_CONFIG = {
  url: 'https://wxwunfqtfzaituolbuvy.supabase.co',
  anonKey: 'sb_publishable_OgUS1SGdsDOYogeV9EoWzg_zoWU9swL',

  /* 멤버십 요금 (원). DB 기본값도 같습니다
   *   signup_fee_amount = 200000, membership_amount = 100000, membership_plan = 'signup200k_monthly100k'
   * 처음 가입할 때 가입비 200,000원(1회) + 첫 달 갱신비 100,000원 = 합계 300,000원,
   * 그다음부터는 30일마다 월 갱신비 100,000원입니다. */
  signupFee: 200000,
  membershipFee: 100000,

  /* 실제 멤버십 결제 링크 (선택). 비워 두면 결제 버튼은 "연동 슬롯 준비됨" 안내만 보여 줍니다.
   *   krCard:     토스페이먼츠 / 포트원(PortOne) 정기결제 · 빌링 결제 링크 (한국 원화 카드, 가입비 200,000원 + 월 100,000원)
   *   globalCard: PayPal Subscriptions 결제 링크 (해외 카드, USD 200 signup + USD 100 / mo · 첫 결제 합계 USD 300)
   *   2027-01-01 저녁: PayPal 'Cielthea Membership' 새 요금제(가입비 $200.00 + 월 $100.00 · 첫 결제 $300.00) 활성화 링크 연결.
   *   Plan ID: P-2JA06348TN2900155NM3ZLEI (해외 1순위 메인 · 결제 모달의 [PayPal로 결제하기] 버튼)
   */
  paymentLinks: {
    krCard: '',
    globalCard: 'https://www.paypal.com/webapps/billing/plans/subscribe?plan_id=P-2JA06348TN2900155NM3ZLEI'   // PayPal Subscriptions · 가입비 $200 + 월 $100 · 첫 결제 $300 (Plan P-2JA06348TN2900155NM3ZLEI)
  }
};
