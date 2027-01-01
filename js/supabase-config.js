/*
 * Cielthea 연결 설정
 * ---------------------------------------------------------------------------
 * 1) Supabase 프로젝트를 만들고(FREE 플랜, $0) supabase/schema.sql 을 SQL Editor에서 실행합니다.
 * 2) Project Settings > API 에서 Project URL 과 anon(Publishable) key 를 복사합니다.
 * 3) 아래 url 과 anonKey 에 붙여넣고 저장하면, 앱이 자동으로
 *    체험(데모) 모드 → 실제 서버(멀티 유저) 모드로 바뀝니다.
 *
 * 비워 두면 체험(데모) 모드: 이 브라우저의 localStorage에만 저장됩니다.
 *
 * anon key 는 공개되어도 안전한 키입니다. 실제 보안은 supabase/schema.sql 의
 * RLS(Row Level Security) 정책과 Storage 정책이 맡습니다.
 * (service_role 키는 절대 여기 넣지 마세요.)
 */
window.CIELTHEA_SUPABASE_CONFIG = {
  url: '',
  anonKey: '',

  /* 멤버십 요금 (원). DB 기본값도 같습니다
   *   signup_fee_amount = 200000, membership_amount = 100000, membership_plan = 'signup200k_monthly100k'
   * 처음 가입할 때 가입비 200,000원(1회) + 첫 달 갱신비 100,000원 = 합계 300,000원,
   * 그다음부터는 30일마다 월 갱신비 100,000원입니다. */
  signupFee: 200000,
  membershipFee: 100000,

  /* 실제 멤버십 결제 링크 (선택). 비워 두면 결제 버튼은 "연동 슬롯 준비됨" 안내만 보여 줍니다.
   *   krCard:     토스페이먼츠 / 포트원(PortOne) 정기결제 · 빌링 결제 링크 (한국 원화 카드, 가입비 200,000원 + 월 100,000원)
   *   globalCard: PayPal Subscriptions · Gumroad Membership 결제 링크 (해외 카드, USD 150 signup + USD 80 / mo 참고)
   */
  paymentLinks: {
    krCard: '',
    globalCard: ''
  }
};
