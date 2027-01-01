/*
 * 복사해서 js/supabase-config.js 로 저장한 뒤 값을 채우세요.
 *   cp js/supabase-config.example.js js/supabase-config.js
 *
 * 실제 값이 들어오기 전까지는 파일 안의 자리표시자(YOUR_...) 때문에
 * 앱이 자동으로 체험(데모) 모드로 동작합니다.
 */
window.CIELTHEA_SUPABASE_CONFIG = {
  url: 'https://YOUR-PROJECT-REF.supabase.co',
  anonKey: 'YOUR_SUPABASE_ANON_PUBLISHABLE_KEY',

  signupFee: 100000,     // 가입비 (1회 · 원)
  membershipFee: 50000,  // 월 갱신비 (30일마다 · 원)

  paymentLinks: {
    krCard: '',      // 예: 토스페이먼츠 / 포트원(PortOne) 정기결제 · 빌링 링크 (가입비 100,000원 + 월 50,000원)
    globalCard: ''   // 예: PayPal Subscriptions · Gumroad Membership 링크 (KRW 100,000 + 50,000 / mo · USD 72 signup + USD 36 / mo)
  }
};
