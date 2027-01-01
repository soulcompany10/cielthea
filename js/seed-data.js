/*
 * Cielthea — 공식 시드 데이터
 * 모든 사진은 Cielthea가 직접 만든 자산(assets/posts/)만 사용합니다.
 * (외부 스톡 사진 0건, 타사 이미지 0건)
 */
(function (global) {
  'use strict';

  var OFFICIAL_PROFILE = {
    id: 'u-cielthea',
    handle: 'cielthea',
    displayName: 'Cielthea',
    bio: 'Cielthea는 새 작품과 작업 과정을 사진으로 가장 먼저 올리는 프라이빗 비주얼 살롱이에요.',
    linkUrl: '',
    avatarUrl: 'assets/avatar-cielthea.webp',
    role: 'admin',
    moodText: '✨ 새 작품 올리는 날',
    avatarStyle: { frame: 'gold', bg: 'none', deco: ['sparkle'] }
  };

  var POSTS = [
    {
      id: 'seed-door',
      title: 'Cielthea, 오늘 문을 열었어요',
      caption: '하늘과 여신, 두 단어를 붙여 지은 이름이에요. 닫혀 있던 아치 문을 천천히 열고, 앞으로 새 작품과 작업 과정을 이곳에 가장 먼저 올릴게요.',
      hashtags: ['Cielthea', '시엘테아', '첫인사'],
      categories: ['Notice'],
      brand: 'Cielthea',
      media: [
        { type: 'image', url: 'assets/posts/ciel01-door.webp', width: 1000, height: 1000 }
      ],
      cta: { label: '', url: '', shop: '' },
      createdAt: '2027-01-01T18:00:00+09:00'
    },
    {
      id: 'seed-dawn-sky',
      title: '새벽 하늘과 구름의 색 기록',
      caption: '밤이 끝나고 하늘이 가장 옅어지는 시간의 하늘이에요. 짙은 남색 위로 분홍빛과 샴페인 골드가 한 겹씩 번져요. 아침에 창을 열면 제일 먼저 보는 색이에요.',
      hashtags: ['Cielthea', 'Sky', '새벽하늘'],
      categories: ['Sky'],
      brand: 'Cielthea',
      media: [
        { type: 'image', url: 'assets/posts/ciel02-dawn-sky.webp', width: 1000, height: 1000 }
      ],
      cta: { label: '', url: '', shop: '' },
      createdAt: '2026-12-31T06:10:00+09:00'
    },
    {
      id: 'seed-salon-gold',
      title: '프렌치 살롱 골드 테이블과 촛대',
      caption: '아이보리 벽 패널 앞에 놓인 작은 골드 테이블이에요. 촛대 두 개와 얇은 잔이 나란히 놓여 있어요. 짙은 남색 커튼이 있어서 금빛이 더 따뜻해 보여요.',
      hashtags: ['Cielthea', 'Space', 'FrenchSalon'],
      categories: ['Space'],
      brand: 'Cielthea',
      media: [
        { type: 'image', url: 'assets/posts/ciel03-salon-gold.webp', width: 1000, height: 1000 }
      ],
      cta: { label: '', url: '', shop: '' },
      createdAt: '2026-12-30T19:40:00+09:00'
    },
    {
      id: 'seed-winter-roses',
      title: '겨울 정원의 흰 장미',
      caption: '서리가 내려앉은 흰 장미들이 한데 모여 피었어요. 잎마다 하얗게 앉은 서리와 아이보리빛 꽃잎이 겹겹이 빛을 받아요. 겨울 정원이라서 꽃빛이 더 조용해 보여요.',
      hashtags: ['Cielthea', 'Botanical', 'WhiteRoses'],
      categories: ['Botanical'],
      brand: 'Cielthea',
      media: [
        { type: 'image', url: 'assets/posts/ciel04-winter-roses.webp', width: 1000, height: 1000 }
      ],
      cta: { label: '', url: '', shop: '' },
      createdAt: '2026-12-29T11:20:00+09:00'
    },
    {
      id: 'seed-marble-perfume',
      title: '대리석 위 빈티지 유리 향수병과 빛',
      caption: '흰 대리석 위에 빈티지 유리 향수병을 올려 두었어요. 창으로 들어온 빛이 유리를 지나면서 대리석 위에 무지갯빛을 흩어 놓아요. 짙은 남색 벽과 하얀 대리석이 만나는 자리가 참 좋아요.',
      hashtags: ['Cielthea', 'Object', 'StillLife'],
      categories: ['Object'],
      brand: 'Cielthea',
      media: [
        { type: 'image', url: 'assets/posts/ciel05-marble-perfume.webp', width: 1000, height: 1000 }
      ],
      cta: { label: '', url: '', shop: '' },
      createdAt: '2026-12-28T16:30:00+09:00'
    },
    {
      id: 'seed-ivory-invitation',
      title: '리본으로 묶은 아이보리 초대장 상자',
      caption: '아이보리 린넨 상자에 샴페인 골드 리본을 묶었어요. 상자를 열면 빈 초대장이 가지런히 들어 있어요. 누구에게 어떤 문장을 적어 보낼지 생각하면 마음이 잔잔해져요.',
      hashtags: ['Cielthea', 'Salon', 'Invitation'],
      categories: ['Salon'],
      brand: 'Cielthea',
      media: [
        { type: 'image', url: 'assets/posts/ciel06-invitation-box.webp', width: 1000, height: 1000 }
      ],
      cta: { label: '', url: '', shop: '' },
      createdAt: '2026-12-27T15:10:00+09:00'
    },
    {
      id: 'seed-night-window',
      title: '별이 뜨는 밤의 창가 실루엣',
      caption: '아치 창 너머로 짙은 남색 밤하늘이 열려 있어요. 창가에 놓인 흰 장미와 촛불이 별빛과 나란히 앉아 있어요. 불을 낮추고 이 창을 오래 바라보는 밤이 좋아요.',
      hashtags: ['Cielthea', 'Sky', 'NightWindow'],
      categories: ['Sky'],
      brand: 'Cielthea',
      media: [
        { type: 'image', url: 'assets/posts/ciel07-night-window.webp', width: 1000, height: 1000 }
      ],
      cta: { label: '', url: '', shop: '' },
      createdAt: '2026-12-26T22:00:00+09:00'
    }
  ];

  /* 체험(데모) 모드에서만 쓰는 예시 회원 계정입니다. 서버 모드에서는 쓰이지 않습니다. */
  var DEMO_MEMBERS = [
    { id: 'u-demo-mira', handle: 'demo_mira', displayName: '체험 회원 미라', email: 'mira@demo.cielthea', password: 'demo1234' },
    { id: 'u-demo-jun', handle: 'demo_jun', displayName: '체험 회원 준', email: 'jun@demo.cielthea', password: 'demo1234' }
  ];

  /* 데모 시드 댓글 */
  var DEMO_COMMENTS = [
    { id: 'c-demo-1', postId: 'seed-winter-roses', userId: 'u-demo-mira', body: '서리 앉은 장미가 정말 고와요. 겨울에 이런 꽃을 볼 줄 몰랐어요.', createdAt: '2026-12-29T13:12:00+09:00' },
    { id: 'c-demo-2', postId: 'seed-dawn-sky', userId: 'u-demo-jun', body: '새벽 하늘 색이 그대로 담겨 있네요.', createdAt: '2026-12-31T08:40:00+09:00' },
    { id: 'c-demo-3', postId: 'seed-marble-perfume', userId: 'u-demo-mira', body: '대리석 위 무지갯빛이 예뻐요.', createdAt: '2026-12-28T18:02:00+09:00' }
  ];

  /* 데모 시드 좋아요 (userIds) */
  var DEMO_LIKES = [
    { postId: 'seed-door', userId: 'u-demo-mira' },
    { postId: 'seed-dawn-sky', userId: 'u-demo-mira' },
    { postId: 'seed-dawn-sky', userId: 'u-demo-jun' },
    { postId: 'seed-salon-gold', userId: 'u-demo-mira' },
    { postId: 'seed-winter-roses', userId: 'u-demo-mira' },
    { postId: 'seed-winter-roses', userId: 'u-demo-jun' },
    { postId: 'seed-marble-perfume', userId: 'u-demo-mira' },
    { postId: 'seed-marble-perfume', userId: 'u-demo-jun' },
    { postId: 'seed-ivory-invitation', userId: 'u-demo-jun' },
    { postId: 'seed-night-window', userId: 'u-demo-mira' },
    { postId: 'seed-night-window', userId: 'u-demo-jun' }
  ];

  var CATEGORIES = ['Notice', 'Sky', 'Space', 'Botanical', 'Object', 'Salon'];
  var BRANDS = ['Cielthea'];

  var SEED = {
    officialProfile: OFFICIAL_PROFILE,
    adminAccount: { email: 'brand@cielthea.demo', password: 'cielthea-demo' },
    members: DEMO_MEMBERS,
    posts: POSTS,
    comments: DEMO_COMMENTS,
    likes: DEMO_LIKES,
    categories: CATEGORIES,
    brands: BRANDS
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = SEED;
  global.CIELTHEA_SEED = SEED;
})(typeof window !== 'undefined' ? window : globalThis);
