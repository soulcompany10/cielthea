/*
 * Cielthea — 공식 시드 데이터
 * 모든 사진·영상은 RoraNote가 직접 만든 자산(assets/posts/)만 사용합니다.
 * (외부 스톡 사진 0건, 타사 이미지 0건)
 */
(function (global) {
  'use strict';

  var OFFICIAL_PROFILE = {
    id: 'u-cielthea',
    handle: 'cielthea',
    displayName: 'Cielthea',
    bio: 'Cielthea는 새 작품과 작업 과정을 사진과 영상으로 가장 먼저 올리는 비주얼 피드예요.',
    linkUrl: 'https://www.etsy.com/shop/RoraNote',
    avatarUrl: 'assets/avatar-roranote.webp',
    role: 'admin',
    moodText: '✨ 새 작품 올리는 날',
    avatarStyle: { frame: 'gold', bg: 'none', deco: ['sparkle'] }
  };

  var POSTS = [
    {
      id: 'seed-reel-naj01',
      title: '고양이와 모란 자개 메달, 가까이에서 천천히',
      caption: '고양이와 모란 자개 달력을 짧은 영상으로 담았어요. 화면이 천천히 다가가니 자개 조각이 빛을 따라 조금씩 달라 보여요.',
      hashtags: ['Najeon', 'Verjaardagskalender', 'Reels', 'RoraNote'],
      categories: ['Verjaardagskalender', 'Najeon', 'Video'],
      brand: 'RoraNote',
      media: [
        { type: 'video', url: 'assets/posts/reel-naj01.mp4', poster: 'assets/posts/reel-naj01-poster.webp', width: 720, height: 900 }
      ],
      cta: { label: 'Etsy에서 보기', url: 'https://www.etsy.com/listing/4643232269', shop: 'Etsy' },
      createdAt: '2026-12-27T08:40:00+09:00'
    },
    {
      id: 'seed-naj08',
      title: '여우와 은하수 자개 달력',
      caption: '주황빛 여우가 은하수 아래에 앉아 있는 자개 달력이에요. 짙은 파랑 위로 자개 조각이 별처럼 반짝여요. 아이 방이나 서재에 걸어 두기 좋답니다.',
      hashtags: ['Verjaardagskalender', 'Najeon', 'Fox', 'RoraNote'],
      categories: ['Verjaardagskalender', 'Najeon'],
      brand: 'RoraNote',
      media: [
        { type: 'image', url: 'assets/posts/naj08.webp', width: 1000, height: 1000 }
      ],
      cta: { label: 'Etsy에서 보기', url: 'https://www.etsy.com/listing/4643226338', shop: 'Etsy' },
      createdAt: '2026-12-26T22:15:00+09:00'
    },
    {
      id: 'seed-naj01',
      title: '고양이와 모란 자개 달력, 나전 메달',
      caption: '고양이 한 마리가 모란 옆에 앉아 있는 자개 메달이에요. 자개 조각 하나하나가 빛에 따라 색이 달라져서 가만히 들여다보게 돼요. 자개 라인에서 반응이 좋았던 그림이에요.',
      hashtags: ['Verjaardagskalender', 'Najeon', 'Cat', 'Peony', 'RoraNote'],
      categories: ['Verjaardagskalender', 'Najeon'],
      brand: 'RoraNote',
      media: [
        { type: 'image', url: 'assets/posts/naj01.webp', width: 1000, height: 1000 }
      ],
      cta: { label: 'Etsy에서 보기', url: 'https://www.etsy.com/listing/4643232269', shop: 'Etsy' },
      createdAt: '2026-12-26T18:05:00+09:00'
    },
    {
      id: 'seed-cnj01',
      title: '성모와 아기 예수 자개 달력, 성스러운 에디션',
      caption: '성모가 아기 예수를 안고 있는 모습을 자개 메달 안에 담았어요. 파랑과 금빛이 어우러져서 조용히 빛이 들어오는 자리에 잘 어울려요. 신앙을 담은 선물로 찾으시는 분들이 많아요.',
      hashtags: ['Verjaardagskalender', 'Najeon', 'Sacred', 'Madonna', 'RoraNote'],
      categories: ['Verjaardagskalender', 'Najeon'],
      brand: 'RoraNote',
      media: [
        { type: 'image', url: 'assets/posts/cnj01.webp', width: 1000, height: 1000 }
      ],
      cta: { label: 'Etsy에서 보기', url: 'https://www.etsy.com/listing/4643228844', shop: 'Etsy' },
      createdAt: '2026-12-26T14:20:00+09:00'
    },
    {
      id: 'seed-bot05',
      title: '양배추 장미 생일 달력, 고전적인 장미 그림',
      caption: '겹겹이 핀 장미 한 송이를 수채화 느낌으로 담았어요. 분홍빛이 은은해서 어떤 벽에 걸어도 부담스럽지 않아요. 선물로 주면 받는 분이 꽤 좋아하시더라고요.',
      hashtags: ['Verjaardagskalender', 'Botanical', 'Rose', 'RoraNote'],
      categories: ['Verjaardagskalender', 'Botanical'],
      brand: 'RoraNote',
      media: [
        { type: 'image', url: 'assets/posts/bot05.webp', width: 1000, height: 1000 }
      ],
      cta: { label: 'Etsy에서 보기', url: 'https://www.etsy.com/listing/4643202867', shop: 'Etsy' },
      createdAt: '2026-12-26T11:10:00+09:00'
    },
    {
      id: 'seed-bot04',
      title: '몬스테라 잎 생일 달력, 초록이 싱그러운 표지',
      caption: '싱그러운 몬스테라 잎을 가운데에 크게 넣은 생일 달력이에요. 화장실 문 옆이나 현관에 걸어 두기 좋은 사이즈예요. 이름 적을 칸이 날짜마다 넉넉하게 있어서 손글씨가 커도 괜찮아요.',
      hashtags: ['Verjaardagskalender', 'Botanical', 'Monstera', 'RoraNote'],
      categories: ['Verjaardagskalender', 'Botanical'],
      brand: 'RoraNote',
      media: [
        { type: 'image', url: 'assets/posts/bot04.webp', width: 1000, height: 1000 }
      ],
      cta: { label: 'Etsy에서 보기', url: 'https://www.etsy.com/listing/4643201593', shop: 'Etsy' },
      createdAt: '2026-12-25T21:30:00+09:00'
    },
    {
      id: 'seed-bot01',
      title: '유칼립투스 가지 생일 달력, 네덜란드어판',
      caption: '초록 유칼립투스 가지를 표지에 올린 생일 달력이에요. 한 번 이름을 적어 두면 해마다 그대로 쓰는 영구 달력이라 오래오래 걸어 둘 수 있어요. 1월부터 12월까지 매달 그림이 바뀌고, A4와 A3 두 크기 PDF로 바로 받으실 수 있답니다.',
      hashtags: ['Verjaardagskalender', 'Botanical', 'Eucalyptus', 'RoraNote'],
      categories: ['Verjaardagskalender', 'Botanical'],
      brand: 'RoraNote',
      media: [
        { type: 'image', url: 'assets/posts/bot01.webp', width: 1000, height: 1000 }
      ],
      cta: { label: 'Etsy에서 보기', url: 'https://www.etsy.com/listing/4643197555', shop: 'Etsy' },
      createdAt: '2026-12-25T16:00:00+09:00'
    }
  ];

  /* 체험(데모) 모드에서만 쓰는 예시 회원 계정입니다. 서버 모드에서는 쓰이지 않습니다. */
  var DEMO_MEMBERS = [
    { id: 'u-demo-mira', handle: 'demo_mira', displayName: '체험 회원 미라', email: 'mira@demo.cielthea', password: 'demo1234' },
    { id: 'u-demo-jun', handle: 'demo_jun', displayName: '체험 회원 준', email: 'jun@demo.cielthea', password: 'demo1234' }
  ];

  /* 데모 시드 댓글 */
  var DEMO_COMMENTS = [
    { id: 'c-demo-1', postId: 'seed-bot04', userId: 'u-demo-mira', body: '1월 그림이 너무 예뻐요. 인쇄해서 바로 벽에 걸었어요.', createdAt: '2026-12-26T09:12:00+09:00' },
    { id: 'c-demo-2', postId: 'seed-naj01', userId: 'u-demo-jun', body: '고양이 표정이 귀여워요.', createdAt: '2026-12-26T20:40:00+09:00' },
    { id: 'c-demo-3', postId: 'seed-cnj01', userId: 'u-demo-mira', body: '색이 정말 깊어요.', createdAt: '2026-12-26T16:02:00+09:00' }
  ];

  /* 데모 시드 좋아요 (userIds) */
  var DEMO_LIKES = [
    { postId: 'seed-reel-naj01', userId: 'u-demo-mira' },
    { postId: 'seed-reel-naj01', userId: 'u-demo-jun' },
    { postId: 'seed-naj08', userId: 'u-demo-mira' },
    { postId: 'seed-naj01', userId: 'u-demo-mira' },
    { postId: 'seed-naj01', userId: 'u-demo-jun' },
    { postId: 'seed-cnj01', userId: 'u-demo-mira' },
    { postId: 'seed-bot04', userId: 'u-demo-mira' },
    { postId: 'seed-bot04', userId: 'u-demo-jun' },
    { postId: 'seed-bot01', userId: 'u-demo-jun' }
  ];

  var CATEGORIES = ['Verjaardagskalender', 'Botanical', 'Najeon', 'Luxury Cards'];
  var BRANDS = ['RoraNote', 'RoraHouse', 'HanbitKorean', 'NoorNote'];
  var SHOPS = ['Etsy', 'BOOTH', 'Gumroad', 'Payhip'];

  var SEED = {
    officialProfile: OFFICIAL_PROFILE,
    adminAccount: { email: 'brand@cielthea.demo', password: 'cielthea-demo' },
    members: DEMO_MEMBERS,
    posts: POSTS,
    comments: DEMO_COMMENTS,
    likes: DEMO_LIKES,
    categories: CATEGORIES,
    brands: BRANDS,
    shops: SHOPS
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = SEED;
  global.RORA_SEED = SEED;
})(typeof window !== 'undefined' ? window : globalThis);
