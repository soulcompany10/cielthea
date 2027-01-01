/*
 * Cielthea — Backend adapter
 * ===========================================================================
 * 두 가지 백엔드를 같은 API로 감쌉니다.
 *   1) LocalBackend     : 체험(데모) 모드. 브라우저 localStorage 에만 저장.
 *   2) SupabaseBackend  : 서버 모드. Supabase Auth + PostgREST + Storage 를
 *                         fetch 로 직접 호출 (외부 CDN 의존성 0).
 *
 * js/supabase-config.js 에 url 과 anonKey 가 들어 있으면 자동으로 서버 모드,
 * 비어 있으면 체험 모드로 시작합니다.
 *
 * 공통 API (전부 Promise)
 *   init() · getSession() · signUp() · signIn() · signOut() · onAuthChange(cb)
 *   getProfile(id) · getProfileByHandle(handle) · listProfiles() · updateProfile(patch)
 *   claimPayment(provider, ref, plan) · simulateDemoPayment(provider, plan)
 *   listPosts({limit, ids, userId}) · getPost(id) · createPost(input) · deletePost(id)
 *   setLike(postId, liked) · addComment(postId, body) · deleteComment(id)
 *   setBookmark(postId, saved) · listBookmarkIds()
 *   setFollow(targetId, follow) · listFollowingIds() · getCounts(userId)
 *   createReport({targetType, targetId, reason, details}) · adminListReports() · adminUpdateReport(id, status)
 *   adminListProfiles() · adminSetBan(userId, banned, reason)
 *   adminApprovePayment(userId) · adminRevokeMembership(userId)
 *   uploadMedia(blob, {kind, ext}) · exportData() · importData(json) · resetDemo()
 */
(function (global) {
  'use strict';

  var LS_DB = 'cielthea_db_v1';
  var LS_SESSION = 'cielthea_session_v1';
  var SEED_VERSION = 'cielthea-q-2027-01-01d';
  var STORAGE_BUCKET = 'media';
  var DEFAULT_SIGNUP_FEE = 100000;
  var DEFAULT_FEE = 50000;
  var DEFAULT_PLAN = 'signup100k_monthly50k';
  var SUB_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;

  var POST_SELECT = [
    'id', 'user_id', 'title', 'caption', 'hashtags', 'categories', 'brand', 'media', 'cta', 'created_at',
    'author:profiles!posts_user_id_fkey(id,handle,display_name,avatar_url,role,is_banned)',
    'likes(user_id)',
    'comments(id,user_id,body,created_at,author:profiles!comments_user_id_fkey(id,handle,display_name,avatar_url))'
  ].join(',');

  /* ------------------------------------------------------------------ utils */

  function appError(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }

  function uid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      try { return global.crypto.randomUUID(); } catch (e) { /* fallthrough */ }
    }
    var s = '';
    for (var i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
    return s.slice(0, 8) + '-' + s.slice(8, 12) + '-4' + s.slice(13, 16) + '-a' + s.slice(17, 20) + '-' + s.slice(20, 32);
  }

  function nowIso() { return new Date().toISOString(); }

  function clone(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }

  function normEmail(v) { return String(v == null ? '' : v).trim().toLowerCase(); }

  function normHandle(v) {
    return String(v == null ? '' : v).trim().toLowerCase().replace(/^@+/, '');
  }

  function isValidHandle(h) { return /^[a-z0-9._]{3,20}$/.test(h); }
  function isValidEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }

  function hashText(text) {
    var s = 'cielthea:' + text;
    if (global.crypto && global.crypto.subtle && typeof global.TextEncoder !== 'undefined') {
      return global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      });
    }
    var h1 = 0x811c9dc5, h2 = 0x01000193;
    for (var i = 0; i < s.length; i++) {
      h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619);
      h2 = Math.imul(h2 + s.charCodeAt(i), 2246822519);
    }
    return Promise.resolve((h1 >>> 0).toString(16) + (h2 >>> 0).toString(16));
  }

  function getLS() {
    try { return global.localStorage || null; } catch (e) { return null; }
  }

  function normalizeTags(tags) {
    var out = [];
    var list = Array.isArray(tags) ? tags : String(tags || '').split(/[\s,]+/);
    list.forEach(function (t) {
      var v = String(t || '').trim().replace(/^#+/, '').replace(/[^\p{L}\p{N}_.-]/gu, '').slice(0, 40);
      if (v && out.indexOf(v) === -1) out.push(v);
    });
    return out.slice(0, 15);
  }

  function normalizeMedia(media) {
    if (!Array.isArray(media)) return [];
    var out = [];
    media.forEach(function (m) {
      if (!m || typeof m !== 'object') return;
      if (m.type === 'embed') {
        if (typeof m.url !== 'string' || !/^https:\/\//.test(m.url)) return;
        out.push({ type: 'embed', provider: m.provider || 'youtube', url: m.url, watchUrl: m.watchUrl || m.url, poster: m.poster || '', width: m.width || 16, height: m.height || 9 });
      } else if (m.type === 'video') {
        if (typeof m.url !== 'string' || !m.url) return;
        out.push({ type: 'video', url: m.url, poster: m.poster || '', width: m.width || 0, height: m.height || 0 });
      } else {
        if (typeof m.url !== 'string' || !m.url) return;
        out.push({ type: 'image', url: m.url, width: m.width || 0, height: m.height || 0 });
      }
    });
    return out.slice(0, 6);
  }

  function normalizeCta(cta) {
    var c = cta && typeof cta === 'object' ? cta : {};
    var url = typeof c.url === 'string' ? c.url.trim() : '';
    if (url && !/^https?:\/\//i.test(url)) url = '';
    return {
      label: String(c.label || '').trim().slice(0, 40) || (url ? '연결하기' : ''),
      url: url.slice(0, 500),
      shop: String(c.shop || '').trim().slice(0, 20)
    };
  }

  var AVATAR_FRAMES = ['none', 'gold', 'rose', 'lavender', 'mint', 'peach', 'violet'];
  var AVATAR_BGS = ['none', 'cream', 'blush', 'lavender', 'mint', 'blue', 'gold'];
  var AVATAR_DECOS = ['flower', 'ribbon', 'crown', 'star', 'heart', 'clover', 'moon', 'sparkle'];

  function normalizeAvatarStyle(v) {
    var s = (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
    var deco = [];
    if (Array.isArray(s.deco)) {
      s.deco.forEach(function (d) { if (AVATAR_DECOS.indexOf(d) !== -1 && deco.indexOf(d) === -1 && deco.length < 3) deco.push(d); });
    }
    return {
      frame: AVATAR_FRAMES.indexOf(s.frame) !== -1 ? s.frame : 'none',
      bg: AVATAR_BGS.indexOf(s.bg) !== -1 ? s.bg : 'none',
      deco: deco
    };
  }

  function toAuthor(row) {
    if (!row) return null;
    return {
      id: row.id,
      handle: row.handle,
      displayName: row.display_name != null ? row.display_name : (row.displayName || ''),
      avatarUrl: row.avatar_url != null ? row.avatar_url : (row.avatarUrl || ''),
      avatarStyle: normalizeAvatarStyle(row.avatar_style != null ? row.avatar_style : row.avatarStyle),
      role: row.role || 'user',
      isBanned: !!row.is_banned
    };
  }

  function toProfile(row) {
    if (!row) return null;
    return {
      id: row.id,
      handle: row.handle,
      displayName: row.display_name != null ? row.display_name : (row.displayName || ''),
      bio: row.bio || '',
      linkUrl: row.link_url != null ? row.link_url : (row.linkUrl || ''),
      avatarUrl: row.avatar_url != null ? row.avatar_url : (row.avatarUrl || ''),
      role: row.role || 'user',
      isBanned: !!row.is_banned,
      banReason: row.ban_reason || '',
      bannedAt: row.banned_at || null,
      membershipStatus: row.membership_status || 'pending',
      membershipPaidAt: row.membership_paid_at || null,
      membershipAmount: row.membership_amount == null ? DEFAULT_FEE : row.membership_amount,
      signupFeeAmount: row.signup_fee_amount == null ? DEFAULT_SIGNUP_FEE : row.signup_fee_amount,
      membershipPlan: row.membership_plan || DEFAULT_PLAN,
      signupFeePaidAt: row.signup_fee_paid_at || null,
      subscriptionExpiresAt: row.subscription_expires_at || null,
      paymentProvider: row.payment_provider || '',
      paymentRef: row.payment_ref || '',
      moodText: row.mood_text != null ? (row.mood_text || '') : (row.moodText || ''),
      avatarStyle: normalizeAvatarStyle(row.avatar_style != null ? row.avatar_style : row.avatarStyle),
      createdAt: row.created_at || row.createdAt || nowIso()
    };
  }

  /* 월 구독 멤버십이 살아 있는지 (관리자는 프리패스) */
  function isMembershipActive(profile) {
    if (!profile || profile.isBanned || profile.membershipStatus === 'banned') return false;
    if (profile.role === 'admin') return true;
    if (profile.membershipStatus !== 'active') return false;
    if (!profile.subscriptionExpiresAt) return true;
    var t = new Date(profile.subscriptionExpiresAt).getTime();
    return !isNaN(t) && t > Date.now();
  }

  function extendExpiry(current, nowMs) {
    var base = nowMs;
    if (current) {
      var t = new Date(current).getTime();
      if (!isNaN(t) && t > base) base = t;
    }
    return new Date(base + SUB_PERIOD_MS).toISOString();
  }

  function toPost(row) {
    var comments = Array.isArray(row.comments) ? row.comments.slice() : [];
    comments.sort(function (a, b) { return String(a.createdAt || a.created_at).localeCompare(String(b.createdAt || b.created_at)); });
    return {
      id: row.id,
      userId: row.user_id || row.userId,
      title: row.title || '',
      caption: row.caption || '',
      hashtags: Array.isArray(row.hashtags) ? row.hashtags : [],
      categories: Array.isArray(row.categories) ? row.categories : [],
      brand: row.brand || 'Cielthea',
      media: Array.isArray(row.media) ? row.media : [],
      cta: row.cta || {},
      createdAt: row.created_at || row.createdAt || nowIso(),
      author: row.author ? toAuthor(row.author) : toAuthor(row.profile || null),
      likes: (row.likes || []).map(function (l) { return l.user_id || l.userId; }),
      comments: comments.map(function (c) {
        return {
          id: c.id,
          userId: c.user_id || c.userId,
          body: c.body,
          createdAt: c.createdAt || c.created_at,
          author: c.author ? toAuthor(c.author) : toAuthor(c.profile || null)
        };
      })
    };
  }

  function parseRangeTotal(res) {
    var cr = res && res.headers ? res.headers.get('content-range') : '';
    if (!cr) return 0;
    var m = /\/(\d+)\s*$/.exec(cr);
    return m ? parseInt(m[1], 10) : 0;
  }

  function translateServerError(status, msg) {
    var head = '';
    if (status === 400) head = '입력한 내용을 다시 확인해 주세요.';
    else if (status === 401) head = '로그인이 필요하거나 로그인이 풀렸어요.';
    else if (status === 403) head = '권한이 없어요. 이용 규정이나 멤버십 상태를 확인해 주세요.';
    else if (status === 404) head = '찾을 수 없어요.';
    else if (status === 409) head = '이미 있는 값이에요.';
    else if (status === 422) head = '입력 형식이 맞지 않아요.';
    else if (status === 429) head = '요청이 너무 잦아요. 잠시 뒤에 다시 해 주세요.';
    else if (status >= 500) head = '서버에 잠깐 문제가 생겼어요. 잠시 뒤에 다시 시도해 주세요.';
    else head = '요청을 처리하지 못했어요.';
    return msg ? head + ' (' + String(msg).slice(0, 160) + ')' : head;
  }

  function readStoredSession() {
    var ls = getLS();
    if (!ls) return null;
    try {
      var raw = ls.getItem(LS_SESSION);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s || !s.access_token || !s.user) return null;
      return s;
    } catch (e) { return null; }
  }

  function writeStoredSession(s) {
    var ls = getLS();
    if (!ls) return;
    try {
      if (s) ls.setItem(LS_SESSION, JSON.stringify(s));
      else ls.removeItem(LS_SESSION);
    } catch (e) { /* ignore quota */ }
  }

  /* ============================================================= LocalBackend */

  function LocalBackend() {
    this.mode = 'local';
    this.label = '체험(데모) 모드';
    this.db = null;
    this._listeners = [];
    this.signupFee = DEFAULT_SIGNUP_FEE;
    this.membershipFee = DEFAULT_FEE;
  }

  LocalBackend.prototype.init = async function () {
    var ls = getLS();
    var parsed = null;
    if (ls) {
      try { parsed = JSON.parse(ls.getItem(LS_DB) || 'null'); } catch (e) { parsed = null; }
    }
    if (parsed && parsed.version === 1 && parsed.seedVersion === SEED_VERSION && Array.isArray(parsed.profiles)) {
      this.db = parsed;
      this._migrate();
    } else {
      this.db = await this._buildSeed();
      this._save();
    }
    return this;
  };

  LocalBackend.prototype._migrate = function () {
    var db = this.db;
    db.seedVersion = SEED_VERSION;
    ['profiles', 'posts', 'likes', 'comments', 'bookmarks', 'follows', 'reports', 'guestbook', 'auth'].forEach(function (k) {
      if (!Array.isArray(db[k])) db[k] = [];
    });
    db.profiles.forEach(function (p) {
      if (!p.role) p.role = 'user';
      if (p.isBanned == null) p.isBanned = false;
      if (!p.membershipStatus) p.membershipStatus = 'active';
      if (p.membershipAmount == null) p.membershipAmount = DEFAULT_FEE;
      if (p.signupFeeAmount == null) p.signupFeeAmount = DEFAULT_SIGNUP_FEE;
      if (p.signupFeePaidAt === undefined) p.signupFeePaidAt = p.membershipPaidAt || null;
      if (!p.membershipPlan || p.membershipPlan === 'once' || p.membershipPlan !== DEFAULT_PLAN) p.membershipPlan = DEFAULT_PLAN;
      if (p.subscriptionExpiresAt == null) p.subscriptionExpiresAt = null;
      if (p.paymentProvider == null) p.paymentProvider = '';
      if (p.paymentRef == null) p.paymentRef = '';
      if (p.moodText == null) p.moodText = '';
      p.avatarStyle = normalizeAvatarStyle(p.avatarStyle);
    });
  };

  LocalBackend.prototype._buildSeed = async function () {
    var seed = global.CIELTHEA_SEED || {};
    var official = clone(seed.officialProfile || {
      id: 'u-cielthea', handle: 'cielthea', displayName: 'Cielthea', bio: '', linkUrl: '', avatarUrl: '', role: 'admin'
    });
    var adminAcc = seed.adminAccount || { email: 'brand@cielthea.demo', password: 'cielthea-demo' };
    var created = '2026-12-20T10:00:00+09:00';
    var profiles = [Object.assign({
      bio: '', linkUrl: '', avatarUrl: '', role: 'user', isBanned: false, banReason: '', bannedAt: null,
      membershipStatus: 'active', membershipPaidAt: '2026-12-20T10:05:00+09:00', membershipAmount: DEFAULT_FEE, signupFeeAmount: DEFAULT_SIGNUP_FEE, signupFeePaidAt: null,
      membershipPlan: DEFAULT_PLAN, subscriptionExpiresAt: null, paymentProvider: '시드(공식 계정)', paymentRef: 'SEED-OFFICIAL',
      moodText: '✨ 새 작품 올리는 날', avatarStyle: normalizeAvatarStyle({ frame: 'gold', bg: 'none', deco: ['sparkle'] }), createdAt: created
    }, official)];
    profiles[0].role = 'admin';
    profiles[0].membershipStatus = 'active';
    profiles[0].avatarStyle = normalizeAvatarStyle(profiles[0].avatarStyle);
    profiles[0].moodText = profiles[0].moodText || '';
    var auth = [{ id: official.id, email: normEmail(adminAcc.email), passwordHash: await hashText(adminAcc.password), createdAt: created }];

    var members = seed.members || [];
    for (var i = 0; i < members.length; i++) {
      var m = members[i];
      profiles.push({
        id: m.id, handle: m.handle, displayName: m.displayName, bio: '체험(데모) 모드 예시 회원이에요.',
        linkUrl: '', avatarUrl: '', role: 'user', isBanned: false, banReason: '', bannedAt: null,
        membershipStatus: 'active', membershipPaidAt: '2026-12-21T09:00:00+09:00', membershipAmount: DEFAULT_FEE, signupFeeAmount: DEFAULT_SIGNUP_FEE, signupFeePaidAt: '2026-12-21T09:00:00+09:00',
        membershipPlan: DEFAULT_PLAN, subscriptionExpiresAt: '2027-01-20T09:00:00+09:00', paymentProvider: '시드(데모 회원)', paymentRef: 'SEED-DEMO', createdAt: '2026-12-21T09:00:00+09:00',
        moodText: i === 0 ? '🌷 작업 중' : '☕ 커피 타임',
        avatarStyle: normalizeAvatarStyle(i === 0 ? { frame: 'rose', bg: 'blush', deco: ['flower'] } : { frame: 'lavender', bg: 'mint', deco: ['ribbon', 'star'] })
      });
      auth.push({ id: m.id, email: normEmail(m.email), passwordHash: await hashText(m.password), createdAt: '2026-12-21T09:00:00+09:00' });
    }

    var posts = (seed.posts || []).map(function (p) {
      return {
        id: p.id, userId: official.id, title: p.title, caption: p.caption,
        hashtags: normalizeTags(p.hashtags), categories: p.categories || [], brand: p.brand || 'Cielthea',
        media: normalizeMedia(p.media), cta: normalizeCta(p.cta), createdAt: p.createdAt
      };
    });
    var likes = (seed.likes || []).map(function (l) { return { postId: l.postId, userId: l.userId, createdAt: '2026-12-26T10:00:00+09:00' }; });
    var comments = (seed.comments || []).map(function (c) { return clone(c); });
    var follows = [
      { followerId: 'u-demo-mira', followingId: official.id, createdAt: '2026-12-21T09:10:00+09:00' },
      { followerId: 'u-demo-jun', followingId: official.id, createdAt: '2026-12-21T09:20:00+09:00' },
      { followerId: official.id, followingId: 'u-demo-mira', createdAt: '2026-12-22T10:00:00+09:00' }
    ];

    var guestbook = [
      { id: 'g-demo-1', ownerId: official.id, authorId: 'u-demo-mira', body: '첫 게시물 멋져요! 응원할게요.', createdAt: '2026-12-22T10:00:00+09:00' },
      { id: 'g-demo-2', ownerId: official.id, authorId: 'u-demo-jun', body: '새 작품 기다릴게요.', createdAt: '2026-12-24T18:30:00+09:00' }
    ];

    return {
      version: 1, seedVersion: SEED_VERSION, seededAt: nowIso(),
      profiles: profiles, auth: auth, posts: posts, likes: likes, comments: comments,
      bookmarks: [], follows: follows, reports: [], guestbook: guestbook, session: null
    };
  };

  LocalBackend.prototype._save = function () {
    var ls = getLS();
    if (!ls) throw appError('NO_STORAGE', '이 브라우저에서는 저장 공간을 쓸 수 없어요.');
    try {
      ls.setItem(LS_DB, JSON.stringify(this.db));
    } catch (e) {
      throw appError('QUOTA', '브라우저 저장 공간이 가득 찼어요. 사진·영상을 줄이거나 백업 후 오래된 게시물을 지워 주세요.');
    }
  };

  LocalBackend.prototype._emit = function (event) {
    var self = this;
    this._listeners.forEach(function (cb) { try { cb(event, self.getSessionSync()); } catch (e) { /* ignore */ } });
  };

  LocalBackend.prototype._profile = function (id) {
    return this.db.profiles.find(function (p) { return p.id === id; }) || null;
  };

  LocalBackend.prototype._me = function () {
    return this.db.session ? this._profile(this.db.session) : null;
  };

  LocalBackend.prototype._requireLogin = function () {
    var me = this._me();
    if (!me) throw appError('AUTH_REQUIRED', '먼저 로그인해 주세요.');
    if (me.isBanned) throw appError('BANNED', '이용 규정 위반으로 이용이 정지된 계정이에요.');
    return me;
  };

  LocalBackend.prototype._requireActive = function () {
    var me = this._requireLogin();
    if (!isMembershipActive(me)) {
      if (me.membershipStatus === 'active' && me.subscriptionExpiresAt) {
        throw appError('MEMBERSHIP_REQUIRED', '멤버십 기간이 끝났어요. 월 갱신비 ' + (this.membershipFee || DEFAULT_FEE).toLocaleString('ko-KR') + '원을 결제하면 이어서 쓸 수 있어요.');
      }
      throw appError('MEMBERSHIP_REQUIRED', '멤버십(가입비 ' + (this.signupFee || DEFAULT_SIGNUP_FEE).toLocaleString('ko-KR') + '원 1회 + 월 갱신비 ' + (this.membershipFee || DEFAULT_FEE).toLocaleString('ko-KR') + '원)을 시작해야 글과 댓글을 쓸 수 있어요.');
    }
    return me;
  };

  LocalBackend.prototype._requireAdmin = function () {
    var me = this._requireLogin();
    if (me.role !== 'admin') throw appError('FORBIDDEN', '관리자만 쓸 수 있는 기능이에요.');
    return me;
  };

  LocalBackend.prototype.getSessionSync = function () {
    var me = this._me();
    if (!me) return null;
    var acc = this.db.auth.find(function (a) { return a.id === me.id; });
    return { user: { id: me.id, email: acc ? acc.email : '' } };
  };

  LocalBackend.prototype.getSession = async function () { return this.getSessionSync(); };

  LocalBackend.prototype.onAuthChange = function (cb) {
    this._listeners.push(cb);
    var self = this;
    return function () { self._listeners = self._listeners.filter(function (f) { return f !== cb; }); };
  };

  LocalBackend.prototype.signUp = async function (input) {
    var email = normEmail(input.email);
    var password = String(input.password || '');
    var displayName = String(input.displayName || '').trim();
    var handle = normHandle(input.handle);
    if (!isValidEmail(email)) throw appError('BAD_EMAIL', '이메일 형식을 확인해 주세요.');
    if (password.length < 6) throw appError('BAD_PASSWORD', '비밀번호는 6자 이상이어야 해요.');
    if (!displayName || displayName.length > 50) throw appError('BAD_NAME', '이름은 1~50자로 적어 주세요.');
    if (!isValidHandle(handle)) throw appError('BAD_HANDLE', '아이디(@)는 영문 소문자·숫자·점(.)·밑줄(_)로 3~20자여야 해요.');
    if (this.db.auth.some(function (a) { return a.email === email; })) throw appError('EMAIL_TAKEN', '이미 가입된 이메일이에요. 로그인해 주세요.');
    if (this.db.profiles.some(function (p) { return p.handle === handle; })) throw appError('HANDLE_TAKEN', '이미 쓰고 있는 아이디(@)예요. 다른 걸로 정해 주세요.');
    var id = uid();
    var hash = await hashText(password);
    var now = nowIso();
    this.db.auth.push({ id: id, email: email, passwordHash: hash, createdAt: now });
    this.db.profiles.push({
      id: id, handle: handle, displayName: displayName, bio: '', linkUrl: '', avatarUrl: '',
      role: 'user', isBanned: false, banReason: '', bannedAt: null,
      membershipStatus: 'pending', membershipPaidAt: null, membershipAmount: this.membershipFee || DEFAULT_FEE,
      signupFeeAmount: this.signupFee || DEFAULT_SIGNUP_FEE, signupFeePaidAt: null,
      membershipPlan: DEFAULT_PLAN, subscriptionExpiresAt: null, paymentProvider: '', paymentRef: '', createdAt: now
    });
    this.db.session = id;
    this._save();
    this._emit('SIGNED_IN');
    return { user: { id: id, email: email }, needsEmailConfirm: false };
  };

  LocalBackend.prototype.signIn = async function (email, password) {
    email = normEmail(email);
    var acc = this.db.auth.find(function (a) { return a.email === email; });
    if (!acc) throw appError('BAD_CREDENTIALS', '이메일 또는 비밀번호가 맞지 않아요.');
    var hash = await hashText(String(password || ''));
    if (hash !== acc.passwordHash) throw appError('BAD_CREDENTIALS', '이메일 또는 비밀번호가 맞지 않아요.');
    this.db.session = acc.id;
    this._save();
    this._emit('SIGNED_IN');
    return { user: { id: acc.id, email: acc.email } };
  };

  LocalBackend.prototype.signOut = async function () {
    this.db.session = null;
    this._save();
    this._emit('SIGNED_OUT');
  };

  LocalBackend.prototype.getProfile = async function (id) {
    var p = this._profile(id);
    return p ? clone(p) : null;
  };

  LocalBackend.prototype.getProfileByHandle = async function (handle) {
    var h = normHandle(handle);
    var p = this.db.profiles.find(function (x) { return x.handle === h; });
    return p ? clone(p) : null;
  };

  LocalBackend.prototype.listProfiles = async function (opts) {
    var limit = (opts && opts.limit) || 200;
    return this.db.profiles.slice().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); }).slice(0, limit).map(clone);
  };

  LocalBackend.prototype.updateProfile = async function (patch) {
    var me = this._me();
    if (!me) throw appError('AUTH_REQUIRED', '먼저 로그인해 주세요.');
    if (me.isBanned) throw appError('BANNED', '이용 규정 위반으로 이용이 정지된 계정이에요.');
    if ('displayName' in patch) {
      var dn = String(patch.displayName || '').trim();
      if (!dn || dn.length > 50) throw appError('BAD_NAME', '이름은 1~50자로 적어 주세요.');
      me.displayName = dn;
    }
    if ('handle' in patch) {
      var h = normHandle(patch.handle);
      if (!isValidHandle(h)) throw appError('BAD_HANDLE', '아이디(@)는 영문 소문자·숫자·점(.)·밑줄(_)로 3~20자여야 해요.');
      if (this.db.profiles.some(function (p) { return p.handle === h && p.id !== me.id; })) throw appError('HANDLE_TAKEN', '이미 쓰고 있는 아이디(@)예요.');
      me.handle = h;
    }
    if ('bio' in patch) me.bio = String(patch.bio || '').trim().slice(0, 300);
    if ('linkUrl' in patch) {
      var lu = String(patch.linkUrl || '').trim();
      if (lu && !/^https?:\/\//i.test(lu)) throw appError('BAD_LINK', '링크는 http:// 또는 https:// 로 시작해야 해요.');
      me.linkUrl = lu.slice(0, 200);
    }
    if ('avatarUrl' in patch) me.avatarUrl = String(patch.avatarUrl || '').slice(0, 500);
    if ('moodText' in patch) me.moodText = String(patch.moodText || '').trim().slice(0, 40);
    if ('avatarStyle' in patch) me.avatarStyle = normalizeAvatarStyle(patch.avatarStyle);
    if ('paymentProvider' in patch || 'paymentRef' in patch || 'membershipPlan' in patch) {
      if (me.membershipStatus === 'pending') {
        if ('paymentProvider' in patch) me.paymentProvider = String(patch.paymentProvider || '').slice(0, 40);
        if ('paymentRef' in patch) me.paymentRef = String(patch.paymentRef || '').slice(0, 120);
      }
    }
    this._save();
    return clone(me);
  };

  LocalBackend.prototype.claimPayment = async function (provider, ref) {
    var me = this._me();
    if (!me) throw appError('AUTH_REQUIRED', '먼저 로그인해 주세요.');
    if (me.membershipStatus === 'pending' || !isMembershipActive(me)) {
      me.paymentProvider = String(provider || '').slice(0, 40);
      me.paymentRef = String(ref || '').trim().slice(0, 120);
      me.membershipPlan = DEFAULT_PLAN;
      this._save();
    }
    return clone(me);
  };

  /* 체험 모드 전용: 멤버십 결제를 흉내 내어 30일짜리 활동 회원으로 바꿉니다. 실제 돈은 나가지 않습니다.
     첫 결제면 가입비(100,000원) 납부도 함께 기록하고, 그다음부터는 월 갱신(50,000원)만 이어집니다. */
  LocalBackend.prototype.simulateDemoPayment = async function (provider) {
    var me = this._me();
    if (!me) throw appError('AUTH_REQUIRED', '먼저 로그인해 주세요.');
    var now = Date.now();
    me.membershipStatus = 'active';
    me.membershipPaidAt = nowIso();
    me.membershipAmount = this.membershipFee || DEFAULT_FEE;
    me.signupFeeAmount = this.signupFee || DEFAULT_SIGNUP_FEE;
    if (!me.signupFeePaidAt) me.signupFeePaidAt = me.membershipPaidAt;
    me.membershipPlan = DEFAULT_PLAN;
    me.subscriptionExpiresAt = extendExpiry(me.subscriptionExpiresAt, now);
    me.paymentProvider = String(provider || '데모 카드 멤버십 결제(시뮬레이션)');
    me.paymentRef = 'TEST-' + uid().slice(0, 8).toUpperCase();
    this._save();
    return clone(me);
  };

  LocalBackend.prototype._authorOf = function (userId) {
    var p = this._profile(userId);
    return p ? { id: p.id, handle: p.handle, displayName: p.displayName, avatarUrl: p.avatarUrl, avatarStyle: normalizeAvatarStyle(p.avatarStyle), role: p.role, isBanned: !!p.isBanned } : { id: userId, handle: 'unknown', displayName: '알 수 없음', avatarUrl: '', avatarStyle: normalizeAvatarStyle({}), role: 'user', isBanned: false };
  };

  LocalBackend.prototype._postModel = function (p) {
    var self = this;
    return Object.assign({}, clone(p), {
      author: this._authorOf(p.userId),
      likes: this.db.likes.filter(function (l) { return l.postId === p.id; }).map(function (l) { return l.userId; }),
      comments: this.db.comments.filter(function (c) { return c.postId === p.id; })
        .sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); })
        .map(function (c) { return Object.assign({}, c, { author: self._authorOf(c.userId) }); })
    });
  };

  LocalBackend.prototype.listPosts = async function (opts) {
    opts = opts || {};
    var limit = opts.limit || 50;
    var list = this.db.posts.slice();
    if (opts.ids) list = list.filter(function (p) { return opts.ids.indexOf(p.id) !== -1; });
    if (opts.userId) list = list.filter(function (p) { return p.userId === opts.userId; });
    list.sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    var self = this;
    return list.slice(0, limit).map(function (p) { return self._postModel(p); });
  };

  LocalBackend.prototype.getPost = async function (id) {
    var p = this.db.posts.find(function (x) { return x.id === id; });
    return p ? this._postModel(p) : null;
  };

  LocalBackend.prototype.createPost = async function (input) {
    var me = this._requireActive();
    var media = normalizeMedia(input.media);
    var caption = String(input.caption || '').trim().slice(0, 2000);
    var title = String(input.title || '').trim().slice(0, 120);
    if (!media.length) throw appError('NO_MEDIA', '사진이나 영상을 하나 이상 넣어 주세요.');
    if (!title && !caption) throw appError('NO_TEXT', '제목이나 설명을 적어 주세요.');
    var post = {
      id: uid(), userId: me.id, title: title, caption: caption,
      hashtags: normalizeTags(input.hashtags), categories: Array.isArray(input.categories) ? input.categories.slice(0, 8) : [],
      brand: input.brand || 'Cielthea', media: media, cta: normalizeCta(input.cta), createdAt: nowIso()
    };
    this.db.posts.unshift(post);
    this._save();
    return this._postModel(post);
  };

  LocalBackend.prototype.deletePost = async function (id) {
    var me = this._requireLogin();
    var post = this.db.posts.find(function (p) { return p.id === id; });
    if (!post) throw appError('NOT_FOUND', '이미 지워진 게시물이에요.');
    if (post.userId !== me.id && me.role !== 'admin') throw appError('FORBIDDEN', '내 게시물만 지울 수 있어요.');
    if (post.userId === me.id && me.role !== 'admin' && me.isBanned) throw appError('BANNED', '이용 규정 위반으로 이용이 정지된 계정이에요.');
    this.db.posts = this.db.posts.filter(function (p) { return p.id !== id; });
    this.db.likes = this.db.likes.filter(function (l) { return l.postId !== id; });
    this.db.comments = this.db.comments.filter(function (c) { return c.postId !== id; });
    this.db.bookmarks = this.db.bookmarks.filter(function (b) { return b.postId !== id; });
    this._save();
  };

  LocalBackend.prototype.setLike = async function (postId, liked) {
    var me = this._requireActive();
    var exists = this.db.posts.some(function (p) { return p.id === postId; });
    if (!exists) throw appError('NOT_FOUND', '게시물을 찾을 수 없어요.');
    this.db.likes = this.db.likes.filter(function (l) { return !(l.postId === postId && l.userId === me.id); });
    if (liked) this.db.likes.push({ postId: postId, userId: me.id, createdAt: nowIso() });
    this._save();
    return { liked: !!liked };
  };

  LocalBackend.prototype.addComment = async function (postId, body) {
    var me = this._requireActive();
    var text = String(body || '').trim();
    if (!text) throw appError('EMPTY_COMMENT', '댓글 내용을 적어 주세요.');
    if (text.length > 1000) throw appError('TOO_LONG', '댓글은 1,000자까지 쓸 수 있어요.');
    if (!this.db.posts.some(function (p) { return p.id === postId; })) throw appError('NOT_FOUND', '게시물을 찾을 수 없어요.');
    var c = { id: uid(), postId: postId, userId: me.id, body: text, createdAt: nowIso() };
    this.db.comments.push(c);
    this._save();
    return Object.assign({}, c, { author: this._authorOf(me.id) });
  };

  LocalBackend.prototype.deleteComment = async function (id) {
    var me = this._requireLogin();
    var c = this.db.comments.find(function (x) { return x.id === id; });
    if (!c) throw appError('NOT_FOUND', '이미 지워진 댓글이에요.');
    var post = this.db.posts.find(function (p) { return p.id === c.postId; });
    var can = c.userId === me.id || me.role === 'admin' || (post && post.userId === me.id);
    if (!can) throw appError('FORBIDDEN', '이 댓글을 지울 권한이 없어요.');
    this.db.comments = this.db.comments.filter(function (x) { return x.id !== id; });
    this._save();
  };

  LocalBackend.prototype.setBookmark = async function (postId, saved) {
    var me = this._requireActive();
    this.db.bookmarks = this.db.bookmarks.filter(function (b) { return !(b.postId === postId && b.userId === me.id); });
    if (saved) this.db.bookmarks.push({ postId: postId, userId: me.id, createdAt: nowIso() });
    this._save();
    return { saved: !!saved };
  };

  LocalBackend.prototype.listBookmarkIds = async function () {
    var me = this._me();
    if (!me) return [];
    return this.db.bookmarks.filter(function (b) { return b.userId === me.id; }).map(function (b) { return b.postId; });
  };

  LocalBackend.prototype.setFollow = async function (targetId, follow) {
    var me = this._requireActive();
    if (targetId === me.id) throw appError('SELF_FOLLOW', '나 자신은 팔로우할 수 없어요.');
    if (!this._profile(targetId)) throw appError('NOT_FOUND', '회원을 찾을 수 없어요.');
    this.db.follows = this.db.follows.filter(function (f) { return !(f.followerId === me.id && f.followingId === targetId); });
    if (follow) this.db.follows.push({ followerId: me.id, followingId: targetId, createdAt: nowIso() });
    this._save();
    return { following: !!follow };
  };

  LocalBackend.prototype.listFollowingIds = async function () {
    var me = this._me();
    if (!me) return [];
    return this.db.follows.filter(function (f) { return f.followerId === me.id; }).map(function (f) { return f.followingId; });
  };

  LocalBackend.prototype.getCounts = async function (userId) {
    return {
      posts: this.db.posts.filter(function (p) { return p.userId === userId; }).length,
      followers: this.db.follows.filter(function (f) { return f.followingId === userId; }).length,
      following: this.db.follows.filter(function (f) { return f.followerId === userId; }).length
    };
  };

  LocalBackend.prototype._guestbookModel = function (g) {
    return Object.assign({}, clone(g), { author: this._authorOf(g.authorId) });
  };

  LocalBackend.prototype.listGuestbook = async function (ownerId) {
    var self = this;
    return this.db.guestbook.filter(function (g) { return g.ownerId === ownerId; })
      .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); })
      .map(function (g) { return self._guestbookModel(g); });
  };

  LocalBackend.prototype.addGuestbook = async function (ownerId, body) {
    var me = this._requireActive();
    var text = String(body || '').trim();
    if (!text) throw appError('EMPTY_GUESTBOOK', '방명록에 남길 말을 적어 주세요.');
    if (text.length > 300) throw appError('TOO_LONG', '방명록은 300자까지 쓸 수 있어요.');
    if (!this._profile(ownerId)) throw appError('NOT_FOUND', '프로필을 찾을 수 없어요.');
    var g = { id: uid(), ownerId: ownerId, authorId: me.id, body: text, createdAt: nowIso() };
    this.db.guestbook.unshift(g);
    this._save();
    return this._guestbookModel(g);
  };

  LocalBackend.prototype.deleteGuestbook = async function (id) {
    var me = this._requireLogin();
    if (me.isBanned) throw appError('BANNED', '이용 규정 위반으로 이용이 정지된 계정이에요.');
    var g = this.db.guestbook.find(function (x) { return x.id === id; });
    if (!g) throw appError('NOT_FOUND', '이미 지워진 방명록이에요.');
    var can = g.authorId === me.id || g.ownerId === me.id || me.role === 'admin';
    if (!can) throw appError('FORBIDDEN', '이 방명록을 지울 권한이 없어요.');
    this.db.guestbook = this.db.guestbook.filter(function (x) { return x.id !== id; });
    this._save();
  };

  LocalBackend.prototype.createReport = async function (input) {
    var me = this._requireActive();
    var types = ['post', 'comment', 'user'];
    if (types.indexOf(input.targetType) === -1) throw appError('BAD_REPORT', '신고 대상이 올바르지 않아요.');
    var reason = String(input.reason || '').trim();
    if (!reason) throw appError('BAD_REPORT', '신고 사유를 골라 주세요.');
    var r = {
      id: uid(), reporterId: me.id, targetType: input.targetType, targetId: input.targetId,
      reason: reason.slice(0, 80), details: String(input.details || '').trim().slice(0, 1000),
      status: 'open', createdAt: nowIso(), resolvedAt: null
    };
    this.db.reports.unshift(r);
    this._save();
    return clone(r);
  };

  LocalBackend.prototype._reportModel = function (r) {
    var reporter = this._profile(r.reporterId);
    var preview = '';
    if (r.targetType === 'post') {
      var p = this.db.posts.find(function (x) { return x.id === r.targetId; });
      preview = p ? '게시물: ' + (p.title || p.caption.slice(0, 30)) : '삭제된 게시물';
    } else if (r.targetType === 'user') {
      var u = this._profile(r.targetId);
      preview = u ? '회원: ' + u.displayName + ' (@' + u.handle + ')' : '삭제된 회원';
    } else {
      var c = this.db.comments.find(function (x) { return x.id === r.targetId; });
      preview = c ? '댓글: ' + c.body.slice(0, 40) : '삭제된 댓글';
    }
    return Object.assign({}, clone(r), {
      reporter: reporter ? { id: reporter.id, handle: reporter.handle, displayName: reporter.displayName, avatarUrl: reporter.avatarUrl } : null,
      targetPreview: preview
    });
  };

  LocalBackend.prototype.adminListReports = async function () {
    this._requireAdmin();
    var self = this;
    return this.db.reports.slice().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); }).map(function (r) { return self._reportModel(r); });
  };

  LocalBackend.prototype.adminUpdateReport = async function (id, status) {
    this._requireAdmin();
    if (['open', 'resolved', 'dismissed'].indexOf(status) === -1) throw appError('BAD_STATUS', '상태 값이 올바르지 않아요.');
    var r = this.db.reports.find(function (x) { return x.id === id; });
    if (!r) throw appError('NOT_FOUND', '신고를 찾을 수 없어요.');
    r.status = status;
    r.resolvedAt = status === 'open' ? null : nowIso();
    this._save();
    return clone(r);
  };

  LocalBackend.prototype.adminListProfiles = async function () {
    this._requireAdmin();
    var self = this;
    return this.db.profiles.slice().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); }).map(function (p) {
      var acc = self.db.auth.find(function (a) { return a.id === p.id; });
      return Object.assign(clone(p), { email: acc ? acc.email : '' });
    });
  };

  LocalBackend.prototype.adminSetBan = async function (userId, banned, reason) {
    var me = this._requireAdmin();
    if (userId === me.id) throw appError('SELF_BAN', '본인 계정은 정지할 수 없어요.');
    var p = this._profile(userId);
    if (!p) throw appError('NOT_FOUND', '회원을 찾을 수 없어요.');
    p.isBanned = !!banned;
    if (banned) {
      p.banReason = String(reason || '').trim().slice(0, 300) || '이용 규정 위반';
      p.bannedAt = nowIso();
      p.membershipStatus = 'banned';
    } else {
      p.banReason = '';
      p.bannedAt = null;
      p.membershipStatus = p.membershipPaidAt ? 'active' : 'pending';
    }
    this._save();
    return clone(p);
  };

  LocalBackend.prototype.adminApprovePayment = async function (userId) {
    this._requireAdmin();
    var p = this._profile(userId);
    if (!p) throw appError('NOT_FOUND', '회원을 찾을 수 없어요.');
    var now = Date.now();
    p.membershipStatus = 'active';
    p.membershipPaidAt = nowIso();
    p.membershipAmount = this.membershipFee || DEFAULT_FEE;
    p.signupFeeAmount = this.signupFee || DEFAULT_SIGNUP_FEE;
    if (!p.signupFeePaidAt) p.signupFeePaidAt = p.membershipPaidAt;
    p.membershipPlan = DEFAULT_PLAN;
    p.subscriptionExpiresAt = extendExpiry(p.subscriptionExpiresAt, now);
    p.isBanned = false;
    p.bannedAt = null;
    p.banReason = '';
    if (!p.paymentProvider) p.paymentProvider = '관리자 확인';
    this._save();
    return clone(p);
  };

  LocalBackend.prototype.adminRevokeMembership = async function (userId) {
    this._requireAdmin();
    var p = this._profile(userId);
    if (!p) throw appError('NOT_FOUND', '회원을 찾을 수 없어요.');
    if (p.role === 'admin') throw appError('PROTECTED', '관리자 계정의 멤버십은 해제할 수 없어요.');
    p.membershipStatus = p.isBanned ? 'banned' : 'pending';
    p.membershipPaidAt = null;
    p.subscriptionExpiresAt = null;
    /* 가입비 납부 기록(signupFeePaidAt)은 남겨 둡니다. 다시 승인할 때는 월 갱신비만 확인하면 됩니다. */
    this._save();
    return clone(p);
  };

  LocalBackend.prototype.uploadMedia = function (blob, meta) {
    var self = this;
    meta = meta || {};
    if (meta.kind === 'video' && blob.size > 3.5 * 1024 * 1024) {
      return Promise.reject(appError('VIDEO_TOO_LARGE', '체험 모드에서는 3.5MB 이하의 짧은 영상만 저장할 수 있어요. 서버 모드에서는 최대 48MB까지 올릴 수 있어요.'));
    }
    return new Promise(function (resolve, reject) {
      var reader = new global.FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(appError('READ_FAIL', '파일을 읽지 못했어요.')); };
      reader.readAsDataURL(blob);
    });
  };

  LocalBackend.prototype.exportData = async function () {
    return { app: 'Cielthea', kind: 'demo-backup', version: 1, exportedAt: nowIso(), db: clone(this.db) };
  };

  LocalBackend.prototype.importData = async function (payload) {
    var obj = typeof payload === 'string' ? JSON.parse(payload) : payload;
    var db = obj && obj.db ? obj.db : obj;
    if (!db || db.version !== 1 || !Array.isArray(db.profiles) || !Array.isArray(db.posts)) {
      throw appError('BAD_BACKUP', '이 백업 파일은 Cielthea 백업 형식이 아니에요.');
    }
    this.db = db;
    this._migrate();
    this._save();
    this._emit('SIGNED_IN');
    return true;
  };

  LocalBackend.prototype.resetDemo = async function () {
    this.db = await this._buildSeed();
    this._save();
    this._emit('SIGNED_OUT');
  };

  LocalBackend.prototype.setMembershipFee = function (fee) {
    if (typeof fee === 'number' && fee > 0) this.membershipFee = fee;
  };
  LocalBackend.prototype.setSignupFee = function (fee) {
    if (typeof fee === 'number' && fee > 0) this.signupFee = fee;
  };

  /* ========================================================== SupabaseBackend */

  function SupabaseBackend(cfg) {
    this.mode = 'server';
    this.label = '서버 모드 (Supabase)';
    this.url = String(cfg.url).replace(/\/+$/, '');
    this.key = String(cfg.key);
    this.session = null;
    this._listeners = [];
    this.signupFee = DEFAULT_SIGNUP_FEE;
    this.membershipFee = DEFAULT_FEE;
  }

  SupabaseBackend.prototype.init = async function () {
    this.session = readStoredSession();
    if (this.session && this.session.expires_at && (Date.now() / 1000) > (this.session.expires_at - 30)) {
      var ok = await this.refreshSession();
      if (!ok) { this.session = null; writeStoredSession(null); }
    }
    return this;
  };

  SupabaseBackend.prototype._applySession = function (data) {
    var expiresAt = data.expires_at || (Math.floor(Date.now() / 1000) + (data.expires_in || 3600));
    this.session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: expiresAt,
      user: { id: data.user.id, email: data.user.email || '' }
    };
    writeStoredSession(this.session);
  };

  SupabaseBackend.prototype._emit = function (event) {
    var self = this;
    this._listeners.forEach(function (cb) { try { cb(event, self.getSessionSync()); } catch (e) { /* ignore */ } });
  };

  SupabaseBackend.prototype.getSessionSync = function () {
    return this.session ? { user: { id: this.session.user.id, email: this.session.user.email } } : null;
  };

  SupabaseBackend.prototype.getSession = async function () { return this.getSessionSync(); };

  SupabaseBackend.prototype.onAuthChange = function (cb) {
    this._listeners.push(cb);
    var self = this;
    return function () { self._listeners = self._listeners.filter(function (f) { return f !== cb; }); };
  };

  SupabaseBackend.prototype.refreshSession = async function () {
    if (!this.session || !this.session.refresh_token) return false;
    try {
      var res = await global.fetch(this.url + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        headers: { apikey: this.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: this.session.refresh_token })
      });
      if (!res.ok) return false;
      var data = await res.json();
      if (!data || !data.access_token) return false;
      this._applySession(data);
      return true;
    } catch (e) { return false; }
  };

  SupabaseBackend.prototype._fetch = async function (path, opts) {
    opts = opts || {};
    var method = opts.method || 'GET';
    var headers = Object.assign({ apikey: this.key }, opts.headers || {});
    if (opts.auth !== false) headers.Authorization = 'Bearer ' + ((this.session && this.session.access_token) || this.key);
    var body = opts.body;
    var isBlob = typeof Blob !== 'undefined' && body instanceof Blob;
    var isRaw = typeof body === 'string' || isBlob || (typeof ArrayBuffer !== 'undefined' && body instanceof ArrayBuffer);
    if (body !== undefined && !isRaw) headers['Content-Type'] = 'application/json';
    if (opts.prefer) headers.Prefer = opts.prefer;
    var res;
    try {
      res = await global.fetch(this.url + path, {
        method: method,
        headers: headers,
        body: body === undefined ? undefined : (isRaw ? body : JSON.stringify(body))
      });
    } catch (e) {
      throw appError('NETWORK', '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
    }
    if (res.status === 401 && opts.retry !== false && opts.auth !== false && this.session && this.session.refresh_token && path.indexOf('/auth/v1/token') !== 0) {
      var ok = await this.refreshSession();
      if (ok) return this._fetch(path, Object.assign({}, opts, { retry: false }));
    }
    if (!res.ok) {
      var msg = '';
      try {
        var text = await res.text();
        try {
          var j = JSON.parse(text);
          msg = j.message || j.error_description || j.msg || j.error || j.hint || text;
        } catch (e2) { msg = text; }
      } catch (e3) { /* ignore */ }
      var err = appError('SERVER_' + res.status, translateServerError(res.status, msg));
      err.status = res.status;
      err.detail = msg;
      throw err;
    }
    if (opts.raw) return res;
    if (res.status === 204) return null;
    var out = await res.text();
    if (!out) return null;
    try { return JSON.parse(out); } catch (e4) { return null; }
  };

  SupabaseBackend.prototype.signUp = async function (input) {
    var email = normEmail(input.email);
    var password = String(input.password || '');
    var displayName = String(input.displayName || '').trim();
    var handle = normHandle(input.handle);
    if (!isValidEmail(email)) throw appError('BAD_EMAIL', '이메일 형식을 확인해 주세요.');
    if (password.length < 6) throw appError('BAD_PASSWORD', '비밀번호는 6자 이상이어야 해요.');
    if (!displayName || displayName.length > 50) throw appError('BAD_NAME', '이름은 1~50자로 적어 주세요.');
    if (!isValidHandle(handle)) throw appError('BAD_HANDLE', '아이디(@)는 영문 소문자·숫자·점(.)·밑줄(_)로 3~20자여야 해요.');
    var data;
    try {
      data = await this._fetch('/auth/v1/signup', {
        method: 'POST', auth: false,
        body: { email: email, password: password, data: { display_name: displayName, handle: handle } }
      });
    } catch (e) {
      if (e.detail && /already|registered|exists/i.test(e.detail)) throw appError('EMAIL_TAKEN', '이미 가입된 이메일이에요. 로그인해 주세요.');
      throw e;
    }
    if (data && data.access_token && data.user) {
      this._applySession(data);
      this._emit('SIGNED_IN');
      return { user: { id: data.user.id, email: data.user.email || email }, needsEmailConfirm: false };
    }
    var u = data && (data.user || data);
    if (u && Array.isArray(u.identities) && u.identities.length === 0) {
      throw appError('EMAIL_TAKEN', '이미 가입된 이메일이에요. 로그인해 주세요.');
    }
    return { user: u ? { id: u.id, email: u.email || email } : null, needsEmailConfirm: true };
  };

  SupabaseBackend.prototype.signIn = async function (email, password) {
    var data;
    try {
      data = await this._fetch('/auth/v1/token?grant_type=password', {
        method: 'POST', auth: false,
        body: { email: normEmail(email), password: String(password || '') }
      });
    } catch (e) {
      if (e.status === 400 || e.status === 401) throw appError('BAD_CREDENTIALS', '이메일 또는 비밀번호가 맞지 않아요.');
      throw e;
    }
    if (!data || !data.access_token) throw appError('BAD_CREDENTIALS', '이메일 또는 비밀번호가 맞지 않아요.');
    this._applySession(data);
    this._emit('SIGNED_IN');
    return { user: { id: data.user.id, email: data.user.email || '' } };
  };

  SupabaseBackend.prototype.signOut = async function () {
    try { if (this.session) await this._fetch('/auth/v1/logout', { method: 'POST', retry: false }); } catch (e) { /* ignore */ }
    this.session = null;
    writeStoredSession(null);
    this._emit('SIGNED_OUT');
  };

  SupabaseBackend.prototype.getProfile = async function (id) {
    var rows = await this._fetch('/rest/v1/profiles?select=*&id=eq.' + encodeURIComponent(id) + '&limit=1');
    return rows && rows[0] ? toProfile(rows[0]) : null;
  };

  SupabaseBackend.prototype.getProfileByHandle = async function (handle) {
    var rows = await this._fetch('/rest/v1/profiles?select=*&handle=eq.' + encodeURIComponent(normHandle(handle)) + '&limit=1');
    return rows && rows[0] ? toProfile(rows[0]) : null;
  };

  SupabaseBackend.prototype.listProfiles = async function (opts) {
    var limit = (opts && opts.limit) || 200;
    var rows = await this._fetch('/rest/v1/profiles?select=*&order=created_at.desc&limit=' + limit);
    return (rows || []).map(toProfile);
  };

  SupabaseBackend.prototype.updateProfile = async function (patch) {
    if (!this.session) throw appError('AUTH_REQUIRED', '먼저 로그인해 주세요.');
    var body = {};
    if ('displayName' in patch) body.display_name = String(patch.displayName || '').trim();
    if ('handle' in patch) body.handle = normHandle(patch.handle);
    if ('bio' in patch) body.bio = String(patch.bio || '').trim().slice(0, 300);
    if ('linkUrl' in patch) body.link_url = String(patch.linkUrl || '').trim();
    if ('avatarUrl' in patch) body.avatar_url = String(patch.avatarUrl || '');
    if ('moodText' in patch) body.mood_text = String(patch.moodText || '').trim().slice(0, 40);
    if ('avatarStyle' in patch) body.avatar_style = normalizeAvatarStyle(patch.avatarStyle);
    if ('paymentProvider' in patch) body.payment_provider = String(patch.paymentProvider || '').slice(0, 40);
    if ('paymentRef' in patch) body.payment_ref = String(patch.paymentRef || '').slice(0, 120);
    if ('membershipPlan' in patch) body.membership_plan = DEFAULT_PLAN;
    var rows = await this._fetch('/rest/v1/profiles?id=eq.' + encodeURIComponent(this.session.user.id), {
      method: 'PATCH', prefer: 'return=representation', body: body
    });
    return rows && rows[0] ? toProfile(rows[0]) : null;
  };

  SupabaseBackend.prototype.claimPayment = async function (provider, ref) {
    return this.updateProfile({ paymentProvider: provider, paymentRef: ref, membershipPlan: DEFAULT_PLAN });
  };

  SupabaseBackend.prototype.simulateDemoPayment = async function () {
    throw appError('NOT_DEMO', '서버 모드에서는 결제 시뮬레이션을 쓸 수 없어요. 실제 결제 후 운영자가 확인해 승인합니다.');
  };

  SupabaseBackend.prototype.listPosts = async function (opts) {
    opts = opts || {};
    var q = '/rest/v1/posts?select=' + POST_SELECT + '&order=created_at.desc&comments.order=created_at.asc&limit=' + (opts.limit || 40);
    if (opts.ids && opts.ids.length) {
      var clean = opts.ids.filter(function (id) { return /^[0-9a-f-]{8,40}$/i.test(String(id)); });
      if (!clean.length) return [];
      q += '&id=in.(' + clean.map(encodeURIComponent).join(',') + ')';
    }
    if (opts.userId) q += '&user_id=eq.' + encodeURIComponent(opts.userId);
    var rows = await this._fetch(q);
    return (rows || []).map(toPost);
  };

  SupabaseBackend.prototype.getPost = async function (id) {
    var q = '/rest/v1/posts?select=' + POST_SELECT + '&comments.order=created_at.asc&id=eq.' + encodeURIComponent(id) + '&limit=1';
    var rows = await this._fetch(q);
    return rows && rows[0] ? toPost(rows[0]) : null;
  };

  SupabaseBackend.prototype.createPost = async function (input) {
    if (!this.session) throw appError('AUTH_REQUIRED', '먼저 로그인해 주세요.');
    var media = normalizeMedia(input.media);
    if (!media.length) throw appError('NO_MEDIA', '사진이나 영상을 하나 이상 넣어 주세요.');
    var body = {
      user_id: this.session.user.id,
      title: String(input.title || '').trim().slice(0, 120),
      caption: String(input.caption || '').trim().slice(0, 2000),
      hashtags: normalizeTags(input.hashtags),
      categories: Array.isArray(input.categories) ? input.categories.slice(0, 8) : [],
      brand: input.brand || 'Cielthea',
      media: media,
      cta: normalizeCta(input.cta)
    };
    var rows = await this._fetch('/rest/v1/posts?select=' + POST_SELECT, {
      method: 'POST', prefer: 'return=representation', body: body
    });
    if (rows && rows[0]) return toPost(rows[0]);
    return null;
  };

  SupabaseBackend.prototype.deletePost = async function (id) {
    await this._fetch('/rest/v1/posts?id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
  };

  SupabaseBackend.prototype.setLike = async function (postId, liked) {
    if (!this.session) throw appError('AUTH_REQUIRED', '먼저 로그인해 주세요.');
    if (liked) {
      await this._fetch('/rest/v1/likes?on_conflict=post_id,user_id', {
        method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
        body: { post_id: postId, user_id: this.session.user.id }
      });
    } else {
      await this._fetch('/rest/v1/likes?post_id=eq.' + encodeURIComponent(postId) + '&user_id=eq.' + encodeURIComponent(this.session.user.id), { method: 'DELETE' });
    }
    return { liked: !!liked };
  };

  SupabaseBackend.prototype.addComment = async function (postId, body) {
    if (!this.session) throw appError('AUTH_REQUIRED', '먼저 로그인해 주세요.');
    var text = String(body || '').trim();
    if (!text) throw appError('EMPTY_COMMENT', '댓글 내용을 적어 주세요.');
    if (text.length > 1000) throw appError('TOO_LONG', '댓글은 1,000자까지 쓸 수 있어요.');
    var rows = await this._fetch('/rest/v1/comments?select=*,author:profiles!comments_user_id_fkey(id,handle,display_name,avatar_url)', {
      method: 'POST', prefer: 'return=representation',
      body: { post_id: postId, user_id: this.session.user.id, body: text }
    });
    var c = rows && rows[0];
    if (!c) return null;
    return { id: c.id, postId: c.post_id, userId: c.user_id, body: c.body, createdAt: c.created_at, author: toAuthor(c.author) };
  };

  SupabaseBackend.prototype.deleteComment = async function (id) {
    await this._fetch('/rest/v1/comments?id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
  };

  SupabaseBackend.prototype.setBookmark = async function (postId, saved) {
    if (!this.session) throw appError('AUTH_REQUIRED', '먼저 로그인해 주세요.');
    if (saved) {
      await this._fetch('/rest/v1/bookmarks?on_conflict=post_id,user_id', {
        method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
        body: { post_id: postId, user_id: this.session.user.id }
      });
    } else {
      await this._fetch('/rest/v1/bookmarks?post_id=eq.' + encodeURIComponent(postId) + '&user_id=eq.' + encodeURIComponent(this.session.user.id), { method: 'DELETE' });
    }
    return { saved: !!saved };
  };

  SupabaseBackend.prototype.listBookmarkIds = async function () {
    if (!this.session) return [];
    var rows = await this._fetch('/rest/v1/bookmarks?select=post_id&user_id=eq.' + encodeURIComponent(this.session.user.id) + '&limit=200');
    return (rows || []).map(function (r) { return r.post_id; });
  };

  SupabaseBackend.prototype.setFollow = async function (targetId, follow) {
    if (!this.session) throw appError('AUTH_REQUIRED', '먼저 로그인해 주세요.');
    if (follow) {
      await this._fetch('/rest/v1/follows?on_conflict=follower_id,following_id', {
        method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
        body: { follower_id: this.session.user.id, following_id: targetId }
      });
    } else {
      await this._fetch('/rest/v1/follows?follower_id=eq.' + encodeURIComponent(this.session.user.id) + '&following_id=eq.' + encodeURIComponent(targetId), { method: 'DELETE' });
    }
    return { following: !!follow };
  };

  SupabaseBackend.prototype.listFollowingIds = async function () {
    if (!this.session) return [];
    var rows = await this._fetch('/rest/v1/follows?select=following_id&follower_id=eq.' + encodeURIComponent(this.session.user.id) + '&limit=500');
    return (rows || []).map(function (r) { return r.following_id; });
  };

  SupabaseBackend.prototype._count = async function (path) {
    try {
      var res = await this._fetch(path, { raw: true, prefer: 'count=exact' });
      var total = parseRangeTotal(res);
      if (res && res.body && typeof res.body.cancel === 'function') { try { await res.body.cancel(); } catch (e) { /* ignore */ } }
      return total;
    } catch (e) { return 0; }
  };

  SupabaseBackend.prototype.getCounts = async function (userId) {
    var id = encodeURIComponent(userId);
    var counts = await Promise.all([
      this._count('/rest/v1/posts?select=id&user_id=eq.' + id + '&limit=1'),
      this._count('/rest/v1/follows?select=follower_id&following_id=eq.' + id + '&limit=1'),
      this._count('/rest/v1/follows?select=follower_id&follower_id=eq.' + id + '&limit=1')
    ]);
    return { posts: counts[0], followers: counts[1], following: counts[2] };
  };

  SupabaseBackend.prototype.listGuestbook = async function (ownerId) {
    var rows = await this._fetch('/rest/v1/guestbook?select=*,author:profiles!guestbook_author_id_fkey(id,handle,display_name,avatar_url,avatar_style,role)&owner_id=eq.' + encodeURIComponent(ownerId) + '&order=created_at.desc&limit=100');
    return (rows || []).map(function (g) { return { id: g.id, ownerId: g.owner_id, authorId: g.author_id, body: g.body, createdAt: g.created_at, author: toAuthor(g.author) }; });
  };

  SupabaseBackend.prototype.addGuestbook = async function (ownerId, body) {
    if (!this.session) throw appError('AUTH_REQUIRED', '먼저 로그인해 주세요.');
    var text = String(body || '').trim();
    if (!text) throw appError('EMPTY_GUESTBOOK', '방명록에 남길 말을 적어 주세요.');
    if (text.length > 300) throw appError('TOO_LONG', '방명록은 300자까지 쓸 수 있어요.');
    var rows = await this._fetch('/rest/v1/guestbook?select=*,author:profiles!guestbook_author_id_fkey(id,handle,display_name,avatar_url,avatar_style,role)', {
      method: 'POST', prefer: 'return=representation',
      body: { owner_id: ownerId, author_id: this.session.user.id, body: text }
    });
    var g = rows && rows[0];
    if (!g) return null;
    return { id: g.id, ownerId: g.owner_id, authorId: g.author_id, body: g.body, createdAt: g.created_at, author: toAuthor(g.author) };
  };

  SupabaseBackend.prototype.deleteGuestbook = async function (id) {
    await this._fetch('/rest/v1/guestbook?id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
  };

  SupabaseBackend.prototype.createReport = async function (input) {
    if (!this.session) throw appError('AUTH_REQUIRED', '먼저 로그인해 주세요.');
    var types = ['post', 'comment', 'user'];
    if (types.indexOf(input.targetType) === -1) throw appError('BAD_REPORT', '신고 대상이 올바르지 않아요.');
    if (!String(input.reason || '').trim()) throw appError('BAD_REPORT', '신고 사유를 골라 주세요.');
    var rows = await this._fetch('/rest/v1/reports', {
      method: 'POST', prefer: 'return=representation',
      body: {
        reporter_id: this.session.user.id, target_type: input.targetType, target_id: input.targetId,
        reason: String(input.reason).trim().slice(0, 80), details: String(input.details || '').trim().slice(0, 1000)
      }
    });
    return rows && rows[0] ? rows[0] : null;
  };

  SupabaseBackend.prototype.adminListReports = async function () {
    var rows = await this._fetch('/rest/v1/reports?select=*,reporter:profiles!reports_reporter_id_fkey(id,handle,display_name,avatar_url)&order=created_at.desc&limit=100');
    var reports = (rows || []).map(function (r) {
      return {
        id: r.id, reporterId: r.reporter_id, targetType: r.target_type, targetId: r.target_id,
        reason: r.reason, details: r.details || '', status: r.status, createdAt: r.created_at, resolvedAt: r.resolved_at,
        reporter: r.reporter ? toAuthor(r.reporter) : null, targetPreview: ''
      };
    });
    var postIds = [], userIds = [];
    reports.forEach(function (r) {
      if (r.targetType === 'post' && postIds.indexOf(r.targetId) === -1) postIds.push(r.targetId);
      if (r.targetType === 'user' && userIds.indexOf(r.targetId) === -1) userIds.push(r.targetId);
    });
    var postMap = {}, userMap = {};
    if (postIds.length) {
      var posts = await this._fetch('/rest/v1/posts?select=id,title&id=in.(' + postIds.map(encodeURIComponent).join(',') + ')');
      (posts || []).forEach(function (p) { postMap[p.id] = p.title; });
    }
    if (userIds.length) {
      var profs = await this._fetch('/rest/v1/profiles?select=id,display_name,handle&id=in.(' + userIds.map(encodeURIComponent).join(',') + ')');
      (profs || []).forEach(function (p) { userMap[p.id] = p; });
    }
    reports.forEach(function (r) {
      if (r.targetType === 'post') r.targetPreview = '게시물: ' + (postMap[r.targetId] || '삭제된 게시물');
      else if (r.targetType === 'user') r.targetPreview = userMap[r.targetId] ? ('회원: ' + userMap[r.targetId].display_name + ' (@' + userMap[r.targetId].handle + ')') : '삭제된 회원';
      else r.targetPreview = '댓글';
    });
    return reports;
  };

  SupabaseBackend.prototype.adminUpdateReport = async function (id, status) {
    var body = { status: status };
    if (status !== 'open') body.resolved_at = nowIso();
    await this._fetch('/rest/v1/reports?id=eq.' + encodeURIComponent(id), { method: 'PATCH', prefer: 'return=minimal', body: body });
  };

  SupabaseBackend.prototype.adminListProfiles = async function () {
    var rows = await this._fetch('/rest/v1/profiles?select=*&order=created_at.desc&limit=500');
    return (rows || []).map(toProfile);
  };

  SupabaseBackend.prototype.adminSetBan = async function (userId, banned, reason) {
    var body = banned
      ? { is_banned: true, ban_reason: String(reason || '').trim().slice(0, 300) || '이용 규정 위반', banned_at: nowIso(), membership_status: 'banned' }
      : { is_banned: false, ban_reason: null, banned_at: null };
    var rows = await this._fetch('/rest/v1/profiles?id=eq.' + encodeURIComponent(userId), { method: 'PATCH', prefer: 'return=representation', body: body });
    var prof = rows && rows[0] ? toProfile(rows[0]) : null;
    if (!banned && prof && prof.membershipStatus === 'banned') {
      var next = prof.membershipPaidAt ? 'active' : 'pending';
      var rows2 = await this._fetch('/rest/v1/profiles?id=eq.' + encodeURIComponent(userId), { method: 'PATCH', prefer: 'return=representation', body: { membership_status: next } });
      prof = rows2 && rows2[0] ? toProfile(rows2[0]) : prof;
    }
    return prof;
  };

  /* 결제 확인 후 승인: 멤버십 30일 연장 (남은 기간이 있으면 그 뒤에 붙입니다)
     첫 승인이면 가입비 납부(signup_fee_paid_at)도 함께 기록합니다. */
  SupabaseBackend.prototype.adminApprovePayment = async function (userId) {
    var cur = null;
    try { cur = await this.getProfile(userId); } catch (e) { cur = null; }
    var now = nowIso();
    var expires = extendExpiry(cur ? cur.subscriptionExpiresAt : null, Date.now());
    var signupPaidAt = (cur && (cur.signupFeePaidAt || cur.membershipPaidAt)) || now;
    var body = {
      membership_status: 'active', membership_paid_at: now,
      signup_fee_amount: this.signupFee || DEFAULT_SIGNUP_FEE, signup_fee_paid_at: signupPaidAt,
      membership_amount: this.membershipFee || DEFAULT_FEE, membership_plan: DEFAULT_PLAN,
      subscription_expires_at: expires,
      is_banned: false, ban_reason: null, banned_at: null
    };
    var rows = await this._fetch('/rest/v1/profiles?id=eq.' + encodeURIComponent(userId), { method: 'PATCH', prefer: 'return=representation', body: body });
    return rows && rows[0] ? toProfile(rows[0]) : null;
  };

  SupabaseBackend.prototype.adminRevokeMembership = async function (userId) {
    var rows = await this._fetch('/rest/v1/profiles?id=eq.' + encodeURIComponent(userId), { method: 'PATCH', prefer: 'return=representation', body: { membership_status: 'pending', membership_paid_at: null, subscription_expires_at: null } });
    return rows && rows[0] ? toProfile(rows[0]) : null;
  };

  SupabaseBackend.prototype.uploadMedia = async function (blob, meta) {
    if (!this.session) throw appError('AUTH_REQUIRED', '먼저 로그인해 주세요.');
    meta = meta || {};
    var userId = this.session.user.id;
    var kind = meta.kind === 'video' ? 'video' : 'image';
    var ext = meta.ext || (blob.type === 'video/mp4' ? 'mp4' : blob.type === 'video/webm' ? 'webm' : blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg');
    var path = userId + '/' + kind + '/' + uid() + '.' + ext;
    var res;
    try {
      res = await global.fetch(this.url + '/storage/v1/object/' + STORAGE_BUCKET + '/' + path, {
        method: 'POST',
        headers: {
          apikey: this.key,
          Authorization: 'Bearer ' + this.session.access_token,
          'Content-Type': blob.type || 'application/octet-stream',
          'cache-control': '31536000',
          'x-upsert': 'false'
        },
        body: blob
      });
    } catch (e) {
      throw appError('NETWORK', '사진·영상을 올리지 못했어요. 인터넷 연결을 확인해 주세요.');
    }
    if (!res.ok) {
      var msg = '';
      try { msg = await res.text(); } catch (e2) { /* ignore */ }
      var err = appError('UPLOAD_FAILED', translateServerError(res.status, msg));
      err.status = res.status; err.detail = msg;
      throw err;
    }
    return this.url + '/storage/v1/object/public/' + STORAGE_BUCKET + '/' + path;
  };

  SupabaseBackend.prototype.exportData = async function () {
    throw appError('SERVER_MODE', '서버 모드에서는 데이터가 Supabase에 저장돼요. 백업은 Supabase 대시보드에서 하세요.');
  };
  SupabaseBackend.prototype.importData = async function () {
    throw appError('SERVER_MODE', '서버 모드에서는 가져오기를 쓸 수 없어요.');
  };
  SupabaseBackend.prototype.resetDemo = async function () {
    throw appError('SERVER_MODE', '서버 모드에서는 초기화를 쓸 수 없어요.');
  };
  SupabaseBackend.prototype.setMembershipFee = function (fee) {
    if (typeof fee === 'number' && fee > 0) this.membershipFee = fee;
  };
  SupabaseBackend.prototype.setSignupFee = function (fee) {
    if (typeof fee === 'number' && fee > 0) this.signupFee = fee;
  };

  /* ================================================================ factory */

  function resolveConfig(explicit) {
    var raw = explicit || {};
    var cfg = raw.cfg || global.CIELTHEA_SUPABASE_CONFIG || {};
    var url = String(raw.url || cfg.url || '').trim().replace(/\/+$/, '');
    var key = String(raw.anonKey || cfg.anonKey || '').trim();
    var okUrl = /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url);
    var okKey = key.length >= 20 && !/your|example|placeholder|paste/i.test(key);
    return { enabled: okUrl && okKey, url: url, key: key, paymentLinks: cfg.paymentLinks || {}, membershipFee: cfg.membershipFee, signupFee: cfg.signupFee };
  }

  var CieltheaBackend = {
    create: function (explicit) {
      var resolved = resolveConfig(explicit);
      var backend;
      if (resolved.enabled) backend = new SupabaseBackend(resolved);
      else backend = new LocalBackend();
      backend.paymentLinks = resolved.paymentLinks || {};
      if (typeof resolved.membershipFee === 'number' && resolved.membershipFee > 0) backend.membershipFee = resolved.membershipFee;
      if (typeof resolved.signupFee === 'number' && resolved.signupFee > 0) backend.signupFee = resolved.signupFee;
      backend.config = resolved;
      return backend;
    },
    LocalBackend: LocalBackend,
    SupabaseBackend: SupabaseBackend,
    resolveConfig: resolveConfig,
    normalizeTags: normalizeTags,
    normalizeHandle: normHandle,
    isValidHandle: isValidHandle,
    toProfile: toProfile,
    toPost: toPost,
    normalizeAvatarStyle: normalizeAvatarStyle,
    isMembershipActive: isMembershipActive,
    DEFAULT_SIGNUP_FEE: DEFAULT_SIGNUP_FEE,
    DEFAULT_FEE: DEFAULT_FEE,
    DEFAULT_PLAN: DEFAULT_PLAN
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CieltheaBackend;
  global.CieltheaBackend = CieltheaBackend;
})(typeof window !== 'undefined' ? window : globalThis);
