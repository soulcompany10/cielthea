/*
 * Cielthea — app.js
 * UI + 상태 관리. 백엔드는 js/supabase-client.js (체험 모드 localStorage ↔ Supabase 서버 모드 자동 전환)
 */
(function () {
  'use strict';

  var SEED = window.CIELTHEA_SEED || {};
  var CFG = window.CIELTHEA_SUPABASE_CONFIG || {};
  var SIGNUP_FEE = (typeof CFG.signupFee === 'number' && CFG.signupFee > 0) ? CFG.signupFee : 400000;
  var MEMBERSHIP_FEE = (typeof CFG.membershipFee === 'number' && CFG.membershipFee > 0) ? CFG.membershipFee : 100000;
  var FEE_TEXT = MEMBERSHIP_FEE.toLocaleString('ko-KR');
  var SIGNUP_FEE_TEXT = SIGNUP_FEE.toLocaleString('ko-KR');
  var FIRST_FEE = SIGNUP_FEE + MEMBERSHIP_FEE;
  var FIRST_FEE_TEXT = FIRST_FEE.toLocaleString('ko-KR');
  var USD_REF = 100;
  var USD_SIGNUP_REF = 400;
  var USD_FIRST_REF = USD_SIGNUP_REF + USD_REF;
  var HOME_LOGO_URL = 'assets/avatar-cielthea.webp';
  /* 국내 계좌이체 가입 신청 접수 메일 (계좌번호는 메일 회신으로만 안내 · 화면에 미노출) */
  var TRANSFER_EMAIL = 'jasshein@gmail.com';
  var TRANSFER_MAILTO = 'mailto:jasshein@gmail.com'
    + '?subject=' + encodeURIComponent('[Cielthea] 계좌이체 가입 신청')
    + '&body=' + encodeURIComponent('가입 아이디(@): \n입금자명: ');
  var backend = window.CieltheaBackend.create();

  var state = {
    view: 'home',
    session: null,
    me: null,
    posts: [],
    postId: null,
    hashtag: null,
    menuOpenId: null,
    popLikeId: null,
    profile: null,
    profileVirtual: false,
    profileCounts: { posts: 0, followers: 0, following: 0 },
    profilePosts: [],
    profileTab: 'posts',
    guestbook: [],
    avatarDraft: null,
    _profileKey: '',
    myBookmarks: {},
    myFollowing: {},
    explore: { query: '', brand: 'All', category: 'All' },
    admin: { tab: 'queue', reports: null, profiles: null, loading: false, error: null },
    adminBadge: 0,
    authMode: 'signin',
    authError: '',
    authInfo: '',
    draft: null,
    createBusy: false,
    payPlan: 'signup400k_monthly100k',
    confirmResolver: null,
    embedTimer: null
  };

  /* ------------------------------------------------------------------ utils */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }

  function initialOf(name) {
    var s = String(name || '').trim();
    if (!s) return '?';
    return /^[A-Za-z]/.test(s) ? s.slice(0, 2).toUpperCase() : s.charAt(0);
  }

  function fmtTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 0) diff = 0;
    if (diff < 60) return '방금';
    if (diff < 3600) return Math.floor(diff / 60) + '분 전';
    if (diff < 86400) return Math.floor(diff / 3600) + '시간 전';
    if (diff < 86400 * 7) return Math.floor(diff / 86400) + '일 전';
    return d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate() + '.';
  }

  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '-';
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function isMeAdmin() {
    return !!(state.me && state.me.role === 'admin' && !state.me.isBanned);
  }

  /* 공개 화면의 '공식' 배지·금색 아바타는 공식 계정(@cielthea)에만 붙입니다.
   * 운영자 개인 계정(role 이 admin 이어도 handle 이 cielthea 가 아닌 계정)은
   * 남에게 일반 개인 계정처럼 보이도록 프로필·피드·댓글·방명록에서 공식 표시를 하지 않습니다.
   * (본인만 보는 사이드바 '관리자' 메뉴와 #/admin 관리자 화면은 그대로 유지) */
  var OFFICIAL_HANDLE = 'cielthea';

  function isPublicOfficial(p) {
    return !!(p && p.role === 'admin' && String(p.handle || '').toLowerCase() === OFFICIAL_HANDLE);
  }

  function isActiveMember(me) {
    if (!me || me.isBanned || me.membershipStatus === 'banned') return false;
    if (me.role === 'admin') return true;
    if (me.membershipStatus !== 'active') return false;
    if (!me.subscriptionExpiresAt) return true;
    var t = new Date(me.subscriptionExpiresAt).getTime();
    return !isNaN(t) && t > Date.now();
  }

  function membershipExpired(me) {
    if (!me || me.role === 'admin' || me.isBanned) return false;
    if (me.membershipStatus !== 'active' || !me.subscriptionExpiresAt) return false;
    var t = new Date(me.subscriptionExpiresAt).getTime();
    return !isNaN(t) && t <= Date.now();
  }

  function isBannedMe() {
    return !!(state.me && (state.me.isBanned || state.me.membershipStatus === 'banned'));
  }

  function anyVideo(post) {
    return (post.media || []).some(function (m) { return m.type === 'video' || m.type === 'embed'; });
  }

  function mediaAspect(m) {
    if (!m) return '1 / 1';
    if (m.type === 'embed') return '16 / 9';
    if (m.width && m.height) {
      var r = m.width / m.height;
      if (r < 0.8) r = 0.8;
      if (r > 1.91) r = 1.91;
      // 정사각형은 정확히 1 / 1
      return Math.abs(r - 1) < 0.01 ? '1 / 1' : r.toFixed(3) + ' / 1';
    }
    return m.type === 'video' ? '4 / 5' : '1 / 1';
  }

  function findPost(id) {
    return state.posts.find(function (p) { return p.id === id; }) || null;
  }

  function mergePosts(list) {
    (list || []).forEach(function (p) {
      var i = state.posts.findIndex(function (x) { return x.id === p.id; });
      if (i === -1) state.posts.push(p); else state.posts[i] = p;
    });
    state.posts.sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
  }

  function toast(msg, kind) {
    var root = document.getElementById('toast-root');
    if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast' + (kind === 'ok' ? ' ok' : kind === 'err' ? ' err' : '');
    el.setAttribute('role', 'status');
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 2800);
  }

  function handleError(e) {
    console.error(e);
    var msg = (e && e.message) ? e.message : '문제가 생겼어요. 다시 시도해 주세요.';
    toast(msg, 'err');
  }

  /* ------------------------------------------------------------------ icons */

  var ICON = {
    heart: '<svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.6S4.6 16.1 2.6 11.4C1 8 3.1 4.5 6.5 4.5c2 0 3.8 1.1 4.8 2.8l.7 1.2.7-1.2c1-1.7 2.8-2.8 4.8-2.8 3.4 0 5.5 3.5 3.9 6.9-2 4.7-9.4 9.2-9.4 9.2z"/></svg>',
    heartFilled: '<svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.6S4.6 16.1 2.6 11.4C1 8 3.1 4.5 6.5 4.5c2 0 3.8 1.1 4.8 2.8l.7 1.2.7-1.2c1-1.7 2.8-2.8 4.8-2.8 3.4 0 5.5 3.5 3.9 6.9-2 4.7-9.4 9.2-9.4 9.2z"/></svg>',
    heartBig: '<svg viewBox="0 0 24 24" width="90" height="90" fill="currentColor" aria-hidden="true"><path d="M12 20.6S4.6 16.1 2.6 11.4C1 8 3.1 4.5 6.5 4.5c2 0 3.8 1.1 4.8 2.8l.7 1.2.7-1.2c1-1.7 2.8-2.8 4.8-2.8 3.4 0 5.5 3.5 3.9 6.9-2 4.7-9.4 9.2-9.4 9.2z"/></svg>',
    comment: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.6a8.5 8.5 0 0 1-9.1 8.4 9.2 9.2 0 0 1-3.8-.8L3 21l1.8-4.6A8.4 8.4 0 0 1 12 3a8.6 8.6 0 0 1 9 8.6z"/></svg>',
    bookmark: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.2L5 21V4.5a1 1 0 0 1 1-1z"/></svg>',
    bookmarkFilled: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.2L5 21V4.5a1 1 0 0 1 1-1z"/></svg>',
    share: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v13"/></svg>',
    more: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    home: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.5L12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/></svg>',
    user: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c1.3-3.7 4.2-5.5 7.5-5.5s6.2 1.8 7.5 5.5"/></svg>',
    shield: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7.5 3v5.5c0 4.5-3 8-7.5 9.5-4.5-1.5-7.5-5-7.5-9.5V6z"/><path d="M8.8 12l2.2 2.2 4.2-4.4"/></svg>',
    grid: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>',
    link: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
    flag: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4"/><path d="M5 5h12l-2.5 4 2.5 4H5"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7l1 13h9l1-13"/></svg>',
    bag: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 8h13l1 12h-15z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    book: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4.5h11a2 2 0 0 1 2 2V20H7a2 2 0 0 1-2-2z"/><path d="M5 17.5h13"/><path d="M9 8.5h5M9 12h4"/></svg>'
  };

  /* ------------------------------------------------------------------ avatars & text */

  var DECO_CHAR = { flower: '🌸', ribbon: '🎀', crown: '👑', star: '⭐', heart: '🤍', clover: '🍀', moon: '🌙', sparkle: '✨' };
  var AVATAR_FRAMES = ['none', 'gold', 'rose', 'lavender', 'mint', 'peach', 'violet'];
  var AVATAR_BGS = ['none', 'cream', 'blush', 'lavender', 'mint', 'blue', 'gold'];
  var AVATAR_DECO_LIST = ['flower', 'ribbon', 'crown', 'star', 'heart', 'clover', 'moon', 'sparkle'];
  var MOOD_PRESETS = ['✨ 설렘', '🌷 작업 중', '☕ 커피 타임', '🌸 꽃 보는 날', '📚 수업 중', '🎨 새 작품 구상', '🍊 산책', '🌙 늦은 밤 작업'];

  function avatarStyleOf(p) {
    var s = (p && p.avatarStyle && typeof p.avatarStyle === 'object') ? p.avatarStyle : {};
    var deco = [];
    if (Array.isArray(s.deco)) {
      s.deco.forEach(function (d) { if (DECO_CHAR[d] && deco.indexOf(d) === -1 && deco.length < 3) deco.push(d); });
    }
    return {
      frame: AVATAR_FRAMES.indexOf(s.frame) !== -1 ? s.frame : 'none',
      bg: AVATAR_BGS.indexOf(s.bg) !== -1 ? s.bg : 'none',
      deco: deco
    };
  }

  function decoSizeFor(extra) {
    if (!extra) return 15;
    if (extra.indexOf('xxl') !== -1) return 30;
    if (extra.indexOf('xl') !== -1) return 24;
    if (extra.indexOf('sm') !== -1) return 10;
    return 15;
  }

  function avatarInner(p) {
    if (p && p.avatarUrl) return '<img src="' + esc(p.avatarUrl) + '" alt="" loading="lazy">';
    return esc(initialOf(p ? (p.displayName || p.handle) : '?'));
  }

  function avatarWrapOpen(p, extra) {
    var st = avatarStyleOf(p);
    return { st: st, cls: 'avatar-wrap' + (st.frame !== 'none' ? ' frame-' + st.frame : ''), extra: extra || '' };
  }

  function avatarDecoHtml(st, extra) {
    var size = decoSizeFor(extra);
    return st.deco.map(function (d) {
      return '<span class="av-deco deco-' + d + '" aria-hidden="true" style="font-size:' + size + 'px">' + DECO_CHAR[d] + '</span>';
    }).join('');
  }

  function avatarBodyClass(p, st, extra) {
    return 'avatar ' + (isPublicOfficial(p) ? 'gold' : 'violet') + (st.bg !== 'none' ? ' bg-' + st.bg : '') + (extra ? ' ' + extra : '');
  }

  function avatarHtml(p, extra) {
    var w = avatarWrapOpen(p, extra);
    return '<span class="' + w.cls + '"><span class="' + avatarBodyClass(p, w.st, extra) + '">' + avatarInner(p) + '</span>' + avatarDecoHtml(w.st, extra) + '</span>';
  }

  function avatarBtn(p, extra, attrs) {
    var w = avatarWrapOpen(p, extra);
    return '<span class="' + w.cls + '"><button type="button" class="' + avatarBodyClass(p, w.st, extra) + '" ' + (attrs || '') + '>' + avatarInner(p) + '</button>' + avatarDecoHtml(w.st, extra) + '</span>';
  }

  function renderTextWithTags(text) {
    var s = String(text || '');
    var re = /(^|[\s(])(#[\p{L}\p{N}_]+)/gu;
    var out = '', last = 0, m;
    while ((m = re.exec(s)) !== null) {
      out += esc(s.slice(last, m.index)) + esc(m[1]);
      var tag = m[2].slice(1);
      out += '<button type="button" class="hashtag" data-action="tag" data-tag="' + esc(tag) + '">#' + esc(tag) + '</button>';
      last = m.index + m[0].length;
    }
    out += esc(s.slice(last));
    return out;
  }

  /* ------------------------------------------------------------------ modals */

  function openModal(html, opts) {
    opts = opts || {};
    var root = document.getElementById('modal-root');
    root.innerHTML = '<div class="modal-backdrop" data-action="backdrop"><div class="modal' + (opts.wide ? ' modal-wide' : '') + '" role="dialog" aria-modal="true" tabindex="-1">' + html + '</div></div>';
    document.body.classList.add('modal-open');
    var modal = root.querySelector('.modal');
    if (modal) modal.focus({ preventScroll: true });
    if (typeof opts.onMount === 'function') opts.onMount(modal);
  }

  function closeModal() {
    var root = document.getElementById('modal-root');
    if (root) root.innerHTML = '';
    document.body.classList.remove('modal-open');
    if (state.confirmResolver) {
      var r = state.confirmResolver;
      state.confirmResolver = null;
      r({ ok: false, value: '' });
    }
  }

  function confirmDialog(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      state.confirmResolver = resolve;
      var inputHtml = opts.input
        ? '<label class="field"><span>' + esc(opts.input.label || '') + '</span><input type="text" id="confirm-input" maxlength="300" value="' + esc(opts.input.value || '') + '" placeholder="' + esc(opts.input.placeholder || '') + '"></label>'
        : '';
      openModal(
        '<div class="modal-head"><h2>' + esc(opts.title || '확인') + '</h2><button type="button" class="modal-close" data-action="confirm-no" aria-label="닫기">' + ICON.close + '</button></div>' +
        '<form id="confirm-form" novalidate><div class="modal-body"><p>' + esc(opts.message || '') + '</p>' + inputHtml + '</div>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-action="confirm-no">' + esc(opts.cancelText || '취소') + '</button>' +
        '<button type="submit" class="btn ' + (opts.danger ? 'danger-solid' : 'primary') + '">' + esc(opts.confirmText || '확인') + '</button></div></form>'
      );
      if (opts.input) {
        var el = document.getElementById('confirm-input');
        if (el) el.focus();
      }
    });
  }

  /* ------------------------------------------------------------------ mood / avatar modal */

  function closeIfBannedForEdit() {
    if (!state.me) { openAuth('signin'); return true; }
    if (isBannedMe()) { toast('이용 규정 위반으로 이용이 정지된 계정이에요.', 'err'); return true; }
    return false;
  }

  function openMoodModal() {
    if (closeIfBannedForEdit()) return;
    if (state.profile && state.profile.id !== state.me.id) return;
    var cur = state.me.moodText || '';
    var presets = MOOD_PRESETS.map(function (m) {
      return '<button type="button" class="deco-chip' + (cur === m ? ' is-on' : '') + '" data-action="mood-preset" data-value="' + esc(m) + '">' + esc(m) + '</button>';
    }).join('');
    openModal(
      '<div class="modal-head"><h2>오늘의 기분</h2><button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">' + ICON.close + '</button></div>' +
      '<form id="mood-form"><div class="form-body">' +
      '<p class="text-muted" style="font-size:12.5px;margin:0">프로필에 한 줄 배지로 보여요. 마음에 드는 걸 누르면 바로 저장돼요.</p>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">' + presets + '</div>' +
      '<label class="field"><span>직접 쓰기 (40자까지)</span><input type="text" name="mood" maxlength="40" value="' + esc(cur) + '" placeholder="예: 🌷 오늘은 작업 중"></label>' +
      '</div><div class="modal-actions"><button type="button" class="btn ghost" data-action="mood-clear">기분 지우기</button><button type="button" class="btn ghost" data-action="close-modal">취소</button><button type="submit" class="btn primary">저장</button></div></form>'
    );
  }

  async function saveMood(text) {
    try {
      var updated = await backend.updateProfile({ moodText: String(text || '').trim().slice(0, 40) });
      if (updated) state.me = updated;
      await syncSession();
      if (state.profile && state.me && state.profile.id === state.me.id) state.profile = state.me;
      closeModal();
      toast(text ? '오늘의 기분을 저장했어요.' : '기분을 지웠어요.', 'ok');
      render();
    } catch (err) { handleError(err); }
  }

  function openAvatarModal(keepDraft) {
    if (closeIfBannedForEdit()) return;
    if (!keepDraft || !state.avatarDraft) {
      var st = avatarStyleOf(state.me);
      state.avatarDraft = { frame: st.frame, bg: st.bg, deco: st.deco.slice(), avatarUrl: state.me.avatarUrl || '' };
    }
    openModal(avatarModalHtml(), { onMount: bindAvatarModal });
  }

  function avatarModalHtml() {
    var d = state.avatarDraft;
    var preview = Object.assign({}, state.me, { avatarUrl: d.avatarUrl, avatarStyle: { frame: d.frame, bg: d.bg, deco: d.deco } });
    var bgs = AVATAR_BGS.map(function (b) {
      return '<button type="button" class="swatch ' + (b === 'none' ? 'none ' : 'bg-swatch bg-' + b + ' ') + (d.bg === b ? 'is-on' : '') + '" data-action="avatar-bg" data-value="' + b + '" aria-label="배경 ' + b + '">' + (b === 'none' ? '없음' : '') + '</button>';
    }).join('');
    var frames = AVATAR_FRAMES.map(function (f) {
      return '<button type="button" class="swatch ' + (f === 'none' ? 'none ' : 'f-swatch f-' + f + ' ') + (d.frame === f ? 'is-on' : '') + '" data-action="avatar-frame" data-value="' + f + '" aria-label="프레임 ' + f + '">' + (f === 'none' ? '없음' : '') + '</button>';
    }).join('');
    var decos = AVATAR_DECO_LIST.map(function (k) {
      return '<button type="button" class="deco-chip' + (d.deco.indexOf(k) !== -1 ? ' is-on' : '') + '" data-action="avatar-deco" data-value="' + k + '">' + DECO_CHAR[k] + '</button>';
    }).join('');
    return (
      '<div class="modal-head"><h2>아바타 꾸미기</h2><button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">' + ICON.close + '</button></div>' +
      '<div class="modal-body" style="padding-bottom:4px">' +
      '<div class="avatar-preview">' + avatarHtml(preview, 'xxl') + '</div>' +
      '<div class="form-body" style="padding:0">' +
      '<div class="field"><span>사진 아바타</span>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn ghost small" data-action="avatar-photo">사진 올리기</button>' +
      (d.avatarUrl ? '<button type="button" class="btn ghost small" data-action="avatar-photo-remove">사진 빼기</button>' : '') + '</div>' +
      '<small>사진은 정사각형으로 잘라요. 사진 아바타는 멤버십 회원(또는 관리자)만 올릴 수 있고, 프레임 · 배경 · 악세사리는 누구나 바꿀 수 있어요.</small>' +
      '<input type="file" id="avatar-file" accept="image/*" hidden>' +
      '</div>' +
      '<div class="field"><span>배경</span><div class="swatch-row">' + bgs + '</div></div>' +
      '<div class="field"><span>프레임</span><div class="swatch-row">' + frames + '</div></div>' +
      '<div class="field"><span>악세사리 (최대 3개)</span><div class="swatch-row" style="gap:6px">' + decos + '</div></div>' +
      '</div></div>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" data-action="close-modal">취소</button><button type="button" class="btn primary" data-action="avatar-save">저장</button></div>'
    );
  }

  function bindAvatarModal(modal) {
    var input = modal.querySelector('#avatar-file');
    if (!input) return;
    input.addEventListener('change', async function () {
      var f = input.files && input.files[0];
      input.value = '';
      if (!f) return;
      if (!gate()) return;
      if (!/^image\//.test(f.type)) { toast('사진 파일만 올릴 수 있어요.', 'err'); return; }
      try {
        toast('사진을 줄이는 중...');
        var out = await compressImage(f);
        var url = backend.mode === 'server'
          ? await backend.uploadMedia(out.blob, { kind: 'avatar', ext: extFromBlob(out.blob) })
          : await blobToDataURL(out.blob);
        if (state.avatarDraft) state.avatarDraft.avatarUrl = url;
        openAvatarModal(true);
        toast('사진을 넣었어요. 저장을 눌러야 프로필에 적용돼요.', 'ok');
      } catch (err) { handleError(err); }
    });
  }

  function pickAvatarPhoto() {
    if (!gate()) return;
    var el = document.getElementById('avatar-file');
    if (el) el.click();
  }

  async function saveAvatar() {
    var d = state.avatarDraft;
    if (!d || !state.me) return;
    try {
      var updated = await backend.updateProfile({ avatarStyle: { frame: d.frame, bg: d.bg, deco: d.deco }, avatarUrl: d.avatarUrl });
      if (updated) state.me = updated;
      await syncSession();
      if (state.profile && state.me && state.profile.id === state.me.id) state.profile = state.me;
      state.avatarDraft = null;
      closeModal();
      toast('아바타를 저장했어요.', 'ok');
      render();
    } catch (err) { handleError(err); }
  }

  /* ------------------------------------------------------------------ guestbook */

  async function submitGuestbook(form) {
    var input = form.querySelector('input[name="body"]');
    var body = input ? input.value.trim() : '';
    if (!body) return;
    if (!gate()) return;
    try {
      var g = await backend.addGuestbook(form.getAttribute('data-owner'), body);
      if (g) {
        state.guestbook = [g].concat(state.guestbook || []);
        toast('방명록을 남겼어요.', 'ok');
        render();
      }
    } catch (err) { handleError(err); }
  }

  async function deleteGuestbookFlow(id) {
    if (!gate()) return;
    var res = await confirmDialog({ title: '방명록 삭제', message: '이 방명록 한 줄을 지울까요?', confirmText: '삭제', danger: true });
    if (!res.ok) return;
    try {
      await backend.deleteGuestbook(id);
      state.guestbook = (state.guestbook || []).filter(function (g) { return g.id !== id; });
      toast('방명록을 지웠어요.', 'ok');
      render();
    } catch (err) { handleError(err); }
  }

  /* ------------------------------------------------------------------ terms / privacy */

  function openTerms() {
    openModal(
      '<div class="modal-head"><h2>이용 규정</h2><button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">' + ICON.close + '</button></div>' +
      '<div class="modal-body">' +
      '<p><b>Cielthea는 엄격하게 운영합니다.</b> 아래 규정에 맞지 않으면 경고 없이 게시물이 삭제되고 회원은 <b>즉시 영구 정지(강제 탈퇴)</b>될 수 있어요.</p>' +
      '<h3>1. 즉시 영구 정지 · 탈퇴되는 행위</h3>' +
      '<ul>' +
      '<li><b>스팸 · 도배</b> : 같은 글이나 링크, 댓글을 반복해서 올리는 행위</li>' +
      '<li><b>사기 · 허위 정보</b> : 실제로 팔지 않는 상품, 가짜 후기, 사람을 속이는 결제 링크</li>' +
      '<li><b>혐오 · 괴롭힘</b> : 특정인이나 집단을 향한 욕설, 위협, 사적 괴롭힘, 스토킹</li>' +
      '<li><b>불법 콘텐츠</b> : 불법 거래, 성 착취물, 폭력·자해 조장 등 법령을 어기는 내용</li>' +
      '<li><b>저작권 침해 · 타인 사진 도용</b> : 권리가 없거나 남의 사진·영상·그림·글을 가져다 올리는 행위</li>' +
      '<li><b>홍보 어뷰징</b> : 작품과 상관없는 외부 사이트, 도박, 대출, 성인 사이트 홍보</li>' +
      '<li><b>개인정보 침해</b> : 다른 사람의 이름·얼굴·주소·연락처를 동의 없이 올리는 행위</li>' +
      '<li><b>계정 도용 · 우회 가입</b> : 남의 계정 사용, 정지 뒤 새 계정으로 다시 들어오는 행위</li>' +
      '</ul>' +
      '<h3>2. 회원의 의무</h3>' +
      '<ul>' +
      '<li>보기는 누구나 무료이고, 글 · 사진 · 영상 작성과 댓글 · 좋아요 · 저장 · 팔로우는 <b>멤버십(가입비 ' + SIGNUP_FEE_TEXT + '원 1회 + 월 갱신비 ' + FEE_TEXT + '원)을 결제한 회원</b>(또는 관리자)만 할 수 있어요.</li>' +
      '<li>올리는 사진과 영상은 <b>본인이 직접 만든 작품</b>이어야 해요.</li>' +
      '<li>연결 버튼에는 실제로 열 수 있는 주소만 연결해요.</li>' +
      '</ul>' +
      '<h3>3. 운영자가 하는 일</h3>' +
      '<ul>' +
      '<li>신고가 들어오면 운영자가 확인한 뒤 게시물 · 댓글을 삭제하거나 회원을 즉시 정지할 수 있어요.</li>' +
      '<li>정지된 회원은 글 · 사진 · 영상 · 댓글 · 좋아요 · 저장 · 업로드가 모두 막히고, 게시물은 운영자가 삭제해요.</li>' +
      '<li>정지 · 탈퇴에 이의가 있으면 운영자에게 알려 주세요.</li>' +
      '</ul>' +
      '<h3>4. 멤버십 (가입비 + 월 갱신비)</h3>' +
      '<ul>' +
      '<li><b>가입비 ' + SIGNUP_FEE_TEXT + '원(1회) + 월 갱신비 ' + FEE_TEXT + '원</b> 멤버십이에요. 처음 시작할 때 가입비 ' + SIGNUP_FEE_TEXT + '원과 첫 달 갱신비 ' + FEE_TEXT + '원(합계 ' + FIRST_FEE_TEXT + '원)을 결제하고, 그다음부터는 결제일 기준 한 달(30일)마다 ' + FEE_TEXT + '원이 자동 결제돼요. 다음 결제일 전까지 언제든 해지할 수 있어요.</li>' +
      '<li>가입비는 처음 시작할 때 한 번만 내요.</li>' +
      '<li>해외 카드 결제 시 참고 표기는 <b>USD ' + USD_SIGNUP_REF + ' signup + USD ' + USD_REF + ' / month</b> (첫 결제 합계 USD ' + USD_FIRST_REF + ' · KRW ' + SIGNUP_FEE_TEXT + ' signup + KRW ' + FEE_TEXT + ' / month)예요.</li>' +
      '<li>멤버십이 끝나면(또는 해지하면) 기간이 끝나는 날부터 글 · 댓글 · 좋아요 · 업로드가 막혀요. 이미 올린 글은 그대로 남아 보기를 계속할 수 있어요.</li>' +
      '<li><b>정기결제(자동 갱신)</b> : 월 갱신비는 등록한 결제수단으로 결제일마다 자동 결제돼요. 국내 카드는 토스페이먼츠 / 포트원(PortOne) 빌링(정기결제), 해외 카드는 PayPal Subscriptions · Gumroad Membership을 이용해요. 결제 금액이 바뀌면 바뀐 금액이 적용되는 결제일 7일 전까지 알려 드려요.</li>' +
      '<li><b>해지 방법</b> : 다음 결제일 전까지 운영자에게 해지 요청을 하거나, 결제 수단(PayPal · Gumroad 구독 관리, 카드사 자동결제 설정)에서 정기결제를 취소하면 돼요. 해지하면 다음 결제일부터 결제가 멈추고 이미 결제한 기간이 끝나는 날까지는 그대로 이용할 수 있어요.</li>' +
      '<li><b>환불 기준</b> : 멤버십 기능(글 · 댓글 작성 등)을 한 번도 이용하지 않았으면 결제일부터 7일 이내에 전액 환불해요. 이용을 시작한 뒤에는 해지 요청일까지 이용한 기간에 해당하는 금액을 빼고 남은 기간만큼 환불해요. 가입비는 서비스 이용을 시작한 뒤에는 환불되지 않아요(운영자 귀책 사유는 예외). 중복 결제 · 결제 오류는 전액 환불해요. 자세한 내용은 <a href="refund.html" target="_blank" rel="noopener">환불 및 정기구독 해지 정책</a>에서 확인해요.</li>' +
      '</ul>' +
      '<p class="text-muted" style="font-size:12px">최종 수정: 2027년 1월 1일</p>' +
      '</div>' +
      '<div class="modal-actions"><button type="button" class="btn primary" data-action="close-modal">확인했어요</button></div>'
    );
  }

  function openPrivacy() {
    openModal(
      '<div class="modal-head"><h2>개인정보 처리방침</h2><button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">' + ICON.close + '</button></div>' +
      '<div class="modal-body">' +
      '<ul>' +
      '<li><b>수집 항목</b> : 이메일, 이름, 아이디(@), 프로필 사진(선택), 소개글(선택), 게시물 · 댓글 · 좋아요 · 저장 · 팔로우 기록, 결제 참조번호와 결제 수단 이름</li>' +
      '<li><b>수집 목적</b> : 회원 구분, 로그인 유지, 게시물 · 댓글 표시, 멤버십 결제 확인, 신고 처리</li>' +
      '<li><b>보관 장소</b> : 서버 모드에서는 Supabase 데이터베이스 · 스토리지에, 체험(데모) 모드에서는 이 브라우저 저장소(localStorage)에만 저장해요.</li>' +
      '<li><b>결제 정보</b> : 카드 번호는 이 앱에 저장하지 않아요. 카드 결제는 결제 대행사(국내 토스페이먼츠 / 포트원(PortOne), 해외 PayPal / Gumroad) 페이지에서 처리하고, 이 앱에는 결제 참조번호만 남겨요. 빌링키 · 구독 ID 같은 민감한 결제 정보는 공개 프로필이 아니라 비공개 결제 테이블에만 저장해요.</li>' +
      '<li><b>제3자 제공</b> : 하지 않아요. 다만 게시물과 댓글은 누구나 볼 수 있도록 공개돼요.</li>' +
      '<li><b>쿠키 · 광고</b> : 추적 쿠키와 광고를 쓰지 않아요. 로그인 유지에 필요한 값만 브라우저에 저장해요.</li>' +
      '<li><b>이용자 권리</b> : 프로필 수정, 게시물 삭제, 댓글 삭제를 직접 할 수 있고, 회원 탈퇴와 데이터 삭제는 운영자에게 요청할 수 있어요.</li>' +
      '<li><b>문의</b> : Cielthea 운영자</li>' +
      '</ul>' +
      '<p class="text-muted" style="font-size:12px">최종 수정: 2027년 1월 1일</p>' +
      '</div>' +
      '<div class="modal-actions"><button type="button" class="btn primary" data-action="close-modal">확인했어요</button></div>'
    );
  }

  /* ------------------------------------------------------------------ auth modal */

  function modeNoteHtml() {
    if (backend.mode === 'server') {
      return '<div class="mode-note is-server"><b>서버 모드 (Supabase 연결됨)</b>모든 회원이 같은 서버에 저장돼요. 가입하면 이메일 확인 안내가 나올 수 있어요.</div>';
    }
    return '<div class="mode-note"><b>지금은 체험(데모) 모드예요</b>이 브라우저에만 저장돼요. 서버 연결(SUPABASE_URL · SUPABASE_ANON_KEY)을 넣으면 모든 회원이 함께 쓰는 서버 모드로 바뀌어요. 아래 데모 계정으로도 눌러 볼 수 있어요.</div>';
  }

  function authModalHtml() {
    var isSignup = state.authMode === 'signup';
    var body;
    if (isSignup) {
      body =
        '<div class="form-body">' +
        '<label class="field"><span>이름 (닉네임)</span><input type="text" name="displayName" maxlength="50" placeholder="예: 미라" autocomplete="nickname" required></label>' +
        '<label class="field"><span>아이디(@)</span><input type="text" name="handle" maxlength="20" placeholder="영문 소문자 3~20자, 예: mira.art" autocomplete="username" autocapitalize="off" required></label>' +
        '<label class="field"><span>이메일</span><input type="email" name="email" placeholder="you@example.com" autocomplete="email" required></label>' +
        '<label class="field"><span>비밀번호</span><input type="password" name="password" minlength="6" placeholder="6자 이상" autocomplete="new-password" required></label>' +
        '<div class="check-row"><input type="checkbox" id="auth-agree" name="agree"><label for="auth-agree">이용 규정에 동의해요. 스팸 · 사기 · 혐오 · 저작권 침해 같은 행위는 즉시 영구 정지(강제 탈퇴)된다는 점을 확인했어요. <button type="button" data-action="open-terms">이용 규정 보기</button></label></div>' +
        '<p class="text-muted" style="font-size:12px;margin:0">가입하면 다음 단계로 멤버십 결제 안내(가입비 ' + SIGNUP_FEE_TEXT + '원 1회 + 월 갱신비 ' + FEE_TEXT + '원)가 나와요. 멤버십을 시작하면 글과 댓글을 쓸 수 있어요.</p>' +
        '</div>' +
        '<div class="modal-actions"><button type="submit" class="btn primary block" id="auth-submit-btn">가입하고 계속하기</button></div>';
    } else {
      body =
        '<div class="form-body">' +
        '<label class="field"><span>이메일</span><input type="email" name="email" placeholder="you@example.com" autocomplete="email" required></label>' +
        '<label class="field"><span>비밀번호</span><input type="password" name="password" placeholder="비밀번호" autocomplete="current-password" required></label>' +
        '</div>' +
        '<div class="modal-actions"><button type="submit" class="btn primary block" id="auth-submit-btn">로그인</button></div>';
    }
    return (
      '<div class="modal-head"><h2>' + (isSignup ? '회원가입' : '로그인') + '</h2><button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">' + ICON.close + '</button></div>' +
      '<div class="auth-tabs">' +
      '<button type="button" class="auth-tab ' + (!isSignup ? 'is-on' : '') + '" data-action="auth-tab" data-mode="signin">로그인</button>' +
      '<button type="button" class="auth-tab ' + (isSignup ? 'is-on' : '') + '" data-action="auth-tab" data-mode="signup">회원가입</button>' +
      '</div>' +
      modeNoteHtml() +
      '<div class="form-error" id="auth-error" style="margin-top:10px' + (state.authError ? '' : ';display:none') + '">' + esc(state.authError) + '</div>' +
      '<div class="form-ok" id="auth-info" style="margin-top:10px' + (state.authInfo ? '' : ';display:none') + '">' + esc(state.authInfo) + '</div>' +
      '<form id="auth-form" novalidate>' + body + '</form>' +
      (backend.mode === 'local' && !isSignup
        ? '<div class="demo-quick" style="padding-top:8px"><button type="button" class="btn ghost small" data-action="demo-signin" data-role="admin">공식 Cielthea(관리자) 데모로 체험</button><button type="button" class="btn ghost small" data-action="demo-signin" data-role="member">회원 데모로 체험</button></div>'
        : '') +
      '<div style="height:14px"></div>'
    );
  }

  function openAuth(mode) {
    state.authMode = mode === 'signup' ? 'signup' : 'signin';
    state.authError = '';
    state.authInfo = '';
    openModal(authModalHtml());
  }

  function rerenderAuthModal() {
    var modal = $('#modal-root .modal');
    if (!modal) return;
    modal.innerHTML = authModalHtml();
  }

  function showAuthError(msg) {
    state.authError = msg || '';
    state.authInfo = '';
    var e = document.getElementById('auth-error');
    if (e) { e.textContent = state.authError; e.style.display = state.authError ? 'block' : 'none'; }
    var i = document.getElementById('auth-info');
    if (i) { i.textContent = ''; i.style.display = 'none'; }
    var b = document.getElementById('auth-submit-btn');
    if (b) { b.disabled = false; b.textContent = state.authMode === 'signup' ? '가입하고 계속하기' : '로그인'; }
  }

  function readAuthForm() {
    var f = document.getElementById('auth-form');
    if (!f) return null;
    var o = { displayName: '', handle: '', email: '', password: '', agree: false };
    var inputs = f.querySelectorAll('input');
    Array.prototype.forEach.call(inputs, function (i) {
      if (i.type === 'checkbox') o.agree = i.checked; else if (i.name) o[i.name] = i.value;
    });
    return o;
  }

  async function submitAuth(e) {
    e.preventDefault();
    var v = readAuthForm();
    var btn = document.getElementById('auth-submit-btn');
    state.authError = '';
    state.authInfo = '';
    if (!v.email || !v.password) { showAuthError('이메일과 비밀번호를 적어 주세요.'); return; }
    if (state.authMode === 'signup') {
      if (!v.displayName.trim()) { showAuthError('이름(닉네임)을 적어 주세요.'); return; }
      if (!v.handle.trim()) { showAuthError('아이디(@)를 적어 주세요.'); return; }
      if (!v.agree) { showAuthError('이용 규정에 동의해 주세요.'); return; }
    }
    if (btn) { btn.disabled = true; btn.textContent = state.authMode === 'signup' ? '가입하는 중...' : '로그인하는 중...'; }
    try {
      if (state.authMode === 'signup') {
        var res = await backend.signUp({ email: v.email, password: v.password, displayName: v.displayName, handle: v.handle });
        if (res.needsEmailConfirm) {
          state.authInfo = '가입 확인 메일을 보냈어요. 메일함에서 확인 링크를 누른 뒤 로그인해 주세요. (로그인하면 가입비 ' + SIGNUP_FEE_TEXT + '원 + 월 갱신비 ' + FEE_TEXT + '원 멤버십 결제 안내가 나와요.)';
          state.authMode = 'signin';
          rerenderAuthModal();
          return;
        }
        await syncSession();
        closeModal();
        toast('가입을 환영해요! 이제 멤버십을 시작하면 돼요.', 'ok');
        render();
        openPayModal();
      } else {
        await backend.signIn(v.email, v.password);
        await syncSession();
        if (!state.me) {
          showAuthError('프로필을 불러오지 못했어요. supabase/schema.sql 을 실행했는지 확인해 주세요.');
          return;
        }
        closeModal();
        toast('어서 오세요, ' + state.me.displayName + ' 님!', 'ok');
        await reloadFeed();
        render();
        if (isBannedMe()) { /* 정지 화면 렌더 */ }
        else if (!isActiveMember(state.me)) openPayModal();
      }
    } catch (err) {
      showAuthError((err && err.message) ? err.message : '처리하지 못했어요.');
    }
  }

  async function demoSignIn(role) {
    var acc = role === 'admin'
      ? { email: (SEED.adminAccount && SEED.adminAccount.email) || 'brand@cielthea.demo', password: (SEED.adminAccount && SEED.adminAccount.password) || 'cielthea-demo' }
      : { email: (SEED.members && SEED.members[0] && SEED.members[0].email) || 'mira@demo.cielthea', password: (SEED.members && SEED.members[0] && SEED.members[0].password) || 'demo1234' };
    try {
      await backend.signIn(acc.email, acc.password);
      await syncSession();
      closeModal();
      toast('데모 계정으로 로그인했어요.', 'ok');
      await reloadFeed();
      await refreshAdminBadge();
      render();
    } catch (err) { handleError(err); }
  }

  /* ------------------------------------------------------------------ pay modal */

  function payModalHtml() {
    var me = state.me;
    var links = backend.paymentLinks || {};
    var isLocal = backend.mode === 'local';
    var alreadyClaimed = me && me.membershipStatus === 'pending' && me.paymentRef;
    var activeNow = isActiveMember(me);
    var signupDone = !!(me && (me.signupFeePaidAt || me.membershipPaidAt || me.role === 'admin'));
    var firstPay = !signupDone;
    var krSlot, glSlot;
    if (links.krCard) {
      krSlot = '<a class="btn ghost small" href="' + esc(links.krCard) + '" target="_blank" rel="noopener">결제 페이지 열기</a>';
    } else {
      krSlot = '<span class="status-chip pending">국내 PG 심사 중</span>';
    }
    if (links.globalCard) {
      glSlot = '<a class="btn gold small" href="' + esc(links.globalCard) + '" target="_blank" rel="noopener" aria-label="PayPal 구독 결제 페이지 열기">PayPal로 결제하기</a>';
    } else {
      glSlot = '<span class="status-chip pending">연동 슬롯 준비됨</span>';
    }

    var demoBox = '';
    if (isLocal) {
      demoBox =
        '<div class="mode-note" style="margin-top:12px"><b>체험(데모) 모드 · 실제 돈은 나가지 않아요</b>' +
        '아래 버튼은 카드 결제를 흉내 내는 테스트 버튼이에요. 누르면 ' + (firstPay ? '가입비 ' + SIGNUP_FEE_TEXT + '원(1회)과 첫 달 갱신비 ' + FEE_TEXT + '원이 반영돼' : '월 갱신비 ' + FEE_TEXT + '원이 반영돼') + ' 30일짜리 멤버십이 시작되고 글 · 댓글 · 좋아요를 쓸 수 있어요.' +
        '<div style="margin-top:8px"><button type="button" class="btn gold small block" data-action="demo-pay">' + (firstPay ? '가입비 + 첫 달 결제 시뮬레이션 완료(테스트) · ' + FIRST_FEE_TEXT + '원' : '월 갱신 결제 시뮬레이션 완료(테스트) · ' + FEE_TEXT + '원') + '</button></div></div>';
    } else {
      var providerOptions = '';
      ['토스페이먼츠 빌링키', '포트원 정기결제', 'PayPal 구독', 'Gumroad 멤버십', '직접 입금'].forEach(function (p) {
        providerOptions += '<option value="' + esc(p) + '">' + esc(p) + '</option>';
      });
      demoBox =
        (alreadyClaimed
          ? '<div class="form-ok" style="margin:12px 0 0">결제 확인 요청을 이미 보냈어요. 참조번호: <b>' + esc(me.paymentRef) + '</b> (' + esc(me.paymentProvider || '') + ') 운영자가 확인하면 멤버십이 시작돼요.</div>'
          : '') +
        '<form id="pay-claim-form" class="form-body" style="padding-top:12px">' +
        '<label class="field"><span>결제 수단</span><select name="provider">' + providerOptions + '</select></label>' +
        '<label class="field"><span>결제 참조번호 (영수증 · 구독번호)</span><input type="text" name="ref" maxlength="120" placeholder="예: TOSS-20261227-0001" autocomplete="off"></label>' +
        '<button type="submit" class="btn primary block">결제 확인 요청 보내기</button>' +
        '<small class="text-muted" style="font-size:11.5px;line-height:1.55">' + (firstPay ? '가입비 ' + SIGNUP_FEE_TEXT + '원 + 첫 달 갱신비 ' + FEE_TEXT + '원(합계 ' + FIRST_FEE_TEXT + '원)' : '월 갱신비 ' + FEE_TEXT + '원') + '을 결제한 뒤 영수증에 적힌 참조번호를 적어 주세요. 운영자가 확인하면 30일 멤버십이 시작되고, 다음 결제일 전까지 언제든 해지할 수 있어요.</small>' +
        '</form>';
    }

    return (
      '<div class="modal-head"><h2>멤버십 가입 · 월 갱신</h2><button type="button" class="modal-close" data-action="close-modal" aria-label="나중에 하기">' + ICON.close + '</button></div>' +
      '<div class="pay-price"><div class="amount">' + FEE_TEXT + '<small>원 / 월</small></div><div class="usd">가입비 ' + SIGNUP_FEE_TEXT + '원 (1회) 별도 · 해외 카드 결제 시 참고 표기 · USD ' + USD_SIGNUP_REF + ' signup + USD ' + USD_REF + ' / month · 첫 결제 합계 USD ' + USD_FIRST_REF + '</div></div>' +
      '<div class="pay-plans" style="grid-template-columns:1fr">' +
      '<div class="pay-plan"><b>가입비 · ' + SIGNUP_FEE_TEXT + '원 (1회)</b><span>처음 시작할 때 한 번만 결제 · 첫 결제 합계 ' + FIRST_FEE_TEXT + '원 (가입비 + 첫 달 갱신비)</span></div>' +
      '<div class="pay-plan is-on"><b>월 갱신비 · 매월 ' + FEE_TEXT + '원</b><span>결제일 기준 30일마다 자동 갱신 · 다음 결제일 전까지 언제든 해지 · 글 · 사진 · 영상 · 댓글 · 좋아요 · 저장 이용</span></div>' +
      '</div>' +
      (activeNow ? '<div class="form-ok" style="margin:12px 18px 0">지금 멤버십이 살아 있어요' + (me.subscriptionExpiresAt ? ' (다음 결제일 ' + esc(fmtDate(me.subscriptionExpiresAt).slice(0, 10)) + ')' : '') + '. 갱신 결제하면 남은 기간 뒤로 30일이 더 붙어요.</div>' : '') +
      (!activeNow && !firstPay ? '<div class="form-ok" style="margin:12px 18px 0">가입비 ' + SIGNUP_FEE_TEXT + '원은 이미 납부했어요. 이번 결제는 월 갱신비 ' + FEE_TEXT + '원이에요.</div>' : '') +
      (!activeNow && firstPay ? '<div class="form-ok" style="margin:12px 18px 0">첫 결제 금액은 가입비 ' + SIGNUP_FEE_TEXT + '원 + 첫 달 갱신비 ' + FEE_TEXT + '원 = <b>' + FIRST_FEE_TEXT + '원</b>이에요.</div>' : '') +
      '<div class="pay-methods">' +
      '<div class="pay-method is-main"><span class="pm-logo gl">PP</span><div class="pm-main"><b>PayPal 해외 결제 <span class="pm-main-tag">1순위</span></b><span>PayPal Subscriptions · USD ' + USD_SIGNUP_REF + ' signup + USD ' + USD_REF + ' / month · 첫 결제 합계 USD ' + USD_FIRST_REF + ' · 해외 Visa / Mastercard</span></div>' + glSlot + '</div>' +
      '<div class="pay-method"><span class="pm-logo kr">KR</span><div class="pm-main"><b>한국 카드 정기결제</b><span>토스페이먼츠 / 포트원(PortOne) 정기결제 · 빌링 (신용 · 체크카드) · 가입비 ' + SIGNUP_FEE_TEXT + '원 + 월 ' + FEE_TEXT + '원</span></div>' + krSlot + '</div>' +
      '<div class="pay-transfer">' +
      '<b class="pay-transfer-head">계좌이체로 먼저 가입하기</b>' +
      '<p>카드 정기결제는 국내 PG 심사 준비 중이에요. 지금 바로 가입을 원하시면 <b>계좌이체</b>로 신청할 수 있어요.</p>' +
      '<a class="btn primary small block pay-transfer-btn" href="' + esc(TRANSFER_MAILTO) + '">' + TRANSFER_EMAIL + '으로 신청 메일 보내기</a>' +
      '<ul>' +
      '<li><b>' + TRANSFER_EMAIL + '</b> 으로 가입하실 <b>@아이디</b>와 <b>입금자명</b>을 보내 주세요.</li>' +
      '<li>확인되는 대로 <b>입금 계좌</b>와 결제 안내를 메일로 회신해 드려요.</li>' +
      '<li>첫 결제 <b>' + FIRST_FEE_TEXT + '원</b>(가입비 ' + SIGNUP_FEE_TEXT + '원 + 첫 달 ' + FEE_TEXT + '원) · 이후 매월 ' + FEE_TEXT + '원</li>' +
      '<li>입금이 확인되면 멤버십이 바로 활성화돼요.</li>' +
      '</ul>' +
      '<small class="pay-transfer-biz">사업자등록번호 677-07-01579 · 솔컴퍼니</small>' +
      '</div>' +
      '</div>' +
      '<p class="pay-slot-note">카드 결제 링크가 연결되면 위 버튼으로 결제 페이지가 열려요. 국내 가입은 위 계좌이체 신청으로도 바로 시작할 수 있어요. 카드 정보는 결제 대행사에서만 처리하고 이 앱에는 저장하지 않아요. <button type="button" class="link-btn" data-action="open-terms">이용 규정</button> · <button type="button" class="link-btn" data-action="open-privacy">개인정보 처리방침</button> · <a class="link-btn" href="refund.html" target="_blank" rel="noopener">환불 및 정기구독 해지 정책</a></p>' +
      demoBox +
      '<div style="height:16px"></div>'
    );
  }

  function openPayModal() {
    if (!state.me) { openAuth('signin'); return; }
    openModal(payModalHtml());
  }

  async function demoPay() {
    try {
      await backend.simulateDemoPayment('데모 카드 멤버십 결제(시뮬레이션)');
      await syncSession();
      closeModal();
      toast('멤버십 결제 완료(테스트)! 이제 글과 댓글을 쓸 수 있어요.', 'ok');
      render();
    } catch (err) { handleError(err); }
  }

  async function submitClaim(e) {
    e.preventDefault();
    var f = e.target;
    var providerEl = f.querySelector('[name="provider"]');
    var refEl = f.querySelector('[name="ref"]');
    var provider = providerEl ? providerEl.value : '';
    var ref = refEl ? refEl.value.trim() : '';
    if (!ref) { toast('결제 참조번호를 적어 주세요.', 'err'); return; }
    try {
      await backend.claimPayment(provider, ref);
      await syncSession();
      closeModal();
      toast('결제 확인 요청을 보냈어요. 운영자가 확인하면 바로 멤버십이 시작돼요.', 'ok');
      render();
    } catch (err) { handleError(err); }
  }

  /* ------------------------------------------------------------------ create modal */

  function parseYouTube(url) {
    var s = String(url || '').trim();
    if (!s) return null;
    var m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    if (!m) return null;
    var id = m[1];
    return {
      videoId: id,
      embedUrl: 'https://www.youtube.com/embed/' + id,
      watchUrl: 'https://www.youtube.com/watch?v=' + id,
      poster: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'
    };
  }

  function openCreateModal() {
    if (!state.me) { toast('로그인 후 글을 쓸 수 있어요.'); openAuth('signin'); return; }
    if (!isActiveMember(state.me)) { toast('멤버십(가입비 ' + SIGNUP_FEE_TEXT + '원 + 월 갱신비 ' + FEE_TEXT + '원)을 시작하면 글을 쓸 수 있어요.'); openPayModal(); return; }
    state.draft = { images: [], video: null, embed: null, processing: 0 };
    state.createBusy = false;
    var catHtml = (SEED.categories || ['Notice', 'Space', 'Object', 'Salon', 'Night']).map(function (c) {
      return '<label class="check-row" style="display:inline-flex;align-items:center;gap:5px;border:1px solid var(--line-2);padding:5px 10px;border-radius:999px;font-size:12.5px"><input type="checkbox" name="pcat" value="' + esc(c) + '" style="width:15px;height:15px;margin:0">' + esc(c) + '</label>';
    }).join(' ');
    var brandHtml = (SEED.brands || ['Cielthea']).map(function (b) {
      return '<option value="' + esc(b) + '">' + esc(b) + '</option>';
    }).join('');

    var html =
      '<div class="modal-head"><h2>새 게시물</h2><button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">' + ICON.close + '</button></div>' +
      '<form id="create-form" novalidate>' +
      '<div class="dropzone" id="dropzone" tabindex="0" role="button" aria-label="사진 또는 영상 고르기">' +
      '<div class="dz-icon">＋</div><p>사진을 끌어다 놓거나 눌러서 고르세요</p>' +
      '<small>사진 최대 5장 (자동 리사이즈 · WebP 압축) · 영상은 MP4 한 개 (' + (backend.mode === 'server' ? '최대 48MB' : '체험 모드 3.5MB 이하') + ') · YouTube · Shorts 링크도 돼요</small>' +
      '<input type="file" id="file-input" accept="image/*,video/mp4,video/webm,video/quicktime" multiple hidden>' +
      '</div>' +
      '<div id="draft-media" class="draft-media"></div>' +
      '<div id="draft-status" class="draft-status"></div>' +
      '<div class="form-body">' +
      '<label class="field"><span>제목 (선택)</span><input type="text" id="p-title" maxlength="120" placeholder="예: 프렌치 살롱 골드 테이블과 촛대"></label>' +
      '<label class="field"><span>설명</span><textarea id="p-caption" maxlength="2000" placeholder="어떤 작품인지 편하게 적어 주세요. 해시태그는 아래 칸에 따로 적어도 돼요."></textarea></label>' +
      '<label class="field"><span>해시태그 (띄어쓰기로 구분)</span><input type="text" id="p-tags" placeholder="Cielthea Night WindowLight"></label>' +
      '<div class="field"><span>카테고리</span><div style="display:flex;gap:6px;flex-wrap:wrap">' + catHtml + '</div></div>' +
      '<label class="field"><span>브랜드</span><select id="p-brand">' + brandHtml + '</select></label>' +
      '<div class="field-row">' +
      '<label class="field"><span>연결 버튼 이름 (선택)</span><input type="text" id="p-cta-label" maxlength="40" placeholder="예: 예약하기"></label>' +
      '<label class="field"><span>연결할 주소 (https://, 선택)</span><input type="url" id="p-cta-url" placeholder="https://..." maxlength="500"></label>' +
      '</div>' +
      '<label class="field"><span>영상 링크 (YouTube · Shorts, 선택)</span><input type="url" id="p-embed" placeholder="https://www.youtube.com/shorts/..." maxlength="500"><small>링크를 넣으면 자동으로 영상이 들어가요. 로컬 MP4 영상을 넣으면 그 영상이 먼저 쓰여요.</small></label>' +
      '</div>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" data-action="close-modal">취소</button><button type="submit" class="btn primary" id="p-submit">게시하기</button></div>' +
      '</form>';
    openModal(html, { wide: true, onMount: bindCreateModal });
  }

  function bindCreateModal(modal) {
    var dz = modal.querySelector('#dropzone');
    var input = modal.querySelector('#file-input');
    if (dz && input) {
      dz.addEventListener('click', function (e) { if (e.target !== input) input.click(); });
      dz.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
      input.addEventListener('change', function () { if (input.files && input.files.length) handleFiles(Array.prototype.slice.call(input.files)); input.value = ''; });
      ['dragenter', 'dragover'].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('is-over'); }); });
      ['dragleave', 'drop'].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('is-over'); }); });
      dz.addEventListener('drop', function (e) {
        var files = e.dataTransfer && e.dataTransfer.files ? Array.prototype.slice.call(e.dataTransfer.files) : [];
        if (files.length) handleFiles(files);
      });
    }
    var embed = modal.querySelector('#p-embed');
    if (embed) {
      embed.addEventListener('input', function () {
        clearTimeout(state.embedTimer);
        state.embedTimer = setTimeout(function () {
          var parsed = parseYouTube(embed.value);
          if (parsed) {
            state.draft.embed = parsed;
            if (state.draft.video) { state.draft.video = null; }
          } else if (!embed.value.trim()) {
            state.draft.embed = null;
          }
          renderDraftMedia();
        }, 250);
      });
    }
    renderDraftMedia();
  }

  function loadImageSource(file) {
    return new Promise(function (resolve, reject) {
      if (typeof createImageBitmap === 'function') {
        createImageBitmap(file).then(resolve).catch(function () { fallback(); });
      } else { fallback(); }
      function fallback() {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('이미지를 읽지 못했어요.')); };
        img.src = url;
      }
    });
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise(function (resolve) {
      try {
        canvas.toBlob(function (b) { resolve(b); }, type, quality);
      } catch (e) { resolve(null); }
    });
  }

  async function compressImage(file) {
    var maxSide = 1080;
    var src = await loadImageSource(file);
    var sw = src.width, sh = src.height;
    if (!sw || !sh) throw new Error('이미지 크기를 읽지 못했어요.');
    var scale = Math.min(1, maxSide / Math.max(sw, sh));
    var w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
    var canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, w, h);
    if (src.close) { try { src.close(); } catch (e) { /* ignore */ } }
    var blob = await canvasToBlob(canvas, 'image/webp', 0.82);
    if (!blob || blob.type !== 'image/webp') blob = await canvasToBlob(canvas, 'image/jpeg', 0.85);
    if (!blob) throw new Error('사진을 압축하지 못했어요.');
    return { blob: blob, width: w, height: h };
  }

  function blobToDataURL(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(new Error('파일을 읽지 못했어요.')); };
      r.readAsDataURL(blob);
    });
  }

  async function handleFiles(files) {
    var d = state.draft;
    if (!d) return;
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (/^image\//.test(f.type)) {
        if (d.images.length >= 5) { toast('사진은 최대 5장까지 넣을 수 있어요.', 'err'); continue; }
        d.processing++;
        renderDraftMedia();
        try {
          var out = await compressImage(f);
          d.images.push({ blob: out.blob, url: URL.createObjectURL(out.blob), width: out.width, height: out.height, name: f.name, size: out.blob.size });
        } catch (err) {
          toast(err.message || '사진을 처리하지 못했어요.', 'err');
        }
        d.processing--;
      } else if (/^video\//.test(f.type)) {
        var limitMb = backend.mode === 'server' ? 48 : 3.5;
        if (f.size > limitMb * 1024 * 1024) {
          toast('영상은 ' + limitMb + 'MB 이하만 올릴 수 있어요. (' + (f.size / 1024 / 1024).toFixed(1) + 'MB)', 'err');
          continue;
        }
        if (d.video) { try { URL.revokeObjectURL(d.video.url); } catch (e) { /* ignore */ } }
        d.video = { blob: f, url: URL.createObjectURL(f), name: f.name, size: f.size, type: f.type };
        d.embed = null;
        var emb = document.getElementById('p-embed');
        if (emb) emb.value = '';
      } else {
        toast('사진이나 영상(MP4)만 넣을 수 있어요.', 'err');
      }
    }
    renderDraftMedia();
  }

  function humanSize(b) {
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return Math.round(b / 1024) + ' KB';
    return (b / 1024 / 1024).toFixed(1) + ' MB';
  }

  function renderDraftMedia() {
    var wrap = document.getElementById('draft-media');
    var st = document.getElementById('draft-status');
    if (!wrap || !st) return;
    var d = state.draft || { images: [], video: null, embed: null, processing: 0 };
    var parts = [];
    d.images.forEach(function (im, idx) {
      parts.push('<div class="draft-item"><img src="' + esc(im.url) + '" alt=""><span class="draft-kind">사진</span><button type="button" class="draft-x" data-action="draft-remove" data-kind="image" data-i="' + idx + '" aria-label="사진 빼기">×</button><span class="draft-name">' + im.width + '×' + im.height + ' · ' + humanSize(im.size) + '</span></div>');
    });
    if (d.video) {
      parts.push('<div class="draft-item"><video src="' + esc(d.video.url) + '" muted playsinline preload="metadata"></video><span class="draft-kind">영상</span><button type="button" class="draft-x" data-action="draft-remove" data-kind="video" aria-label="영상 빼기">×</button><span class="draft-name">' + esc(d.video.name) + ' · ' + humanSize(d.video.size) + '</span></div>');
    }
    if (d.embed) {
      parts.push('<div class="draft-item"><img src="' + esc(d.embed.poster) + '" alt=""><span class="draft-kind">YouTube</span><button type="button" class="draft-x" data-action="draft-remove" data-kind="embed" aria-label="영상 링크 빼기">×</button><span class="draft-name">영상 링크</span></div>');
    }
    wrap.innerHTML = parts.join('');
    if (d.processing > 0) {
      st.className = 'draft-status';
      st.textContent = '사진을 줄이고 있어요...';
    } else {
      var total = d.images.reduce(function (s, x) { return s + x.size; }, 0) + (d.video ? d.video.size : 0);
      st.className = 'draft-status';
      st.textContent = parts.length ? ('사진 ' + d.images.length + '장' + (d.video ? ' · 영상 1개' : '') + (d.embed ? ' · 영상 링크 1개' : '') + ' · 합계 ' + humanSize(total)) : '';
    }
  }

  function removeDraftItem(kind, idx) {
    var d = state.draft;
    if (!d) return;
    if (kind === 'image') {
      var im = d.images[idx];
      if (im) { try { URL.revokeObjectURL(im.url); } catch (e) { /* ignore */ } d.images.splice(idx, 1); }
    } else if (kind === 'video') {
      if (d.video) { try { URL.revokeObjectURL(d.video.url); } catch (e) { /* ignore */ } d.video = null; }
    } else if (kind === 'embed') {
      d.embed = null;
      var emb = document.getElementById('p-embed');
      if (emb) emb.value = '';
    }
    renderDraftMedia();
  }

  function detectShop(url) {
    try { return String(new URL(url).hostname || '').replace(/^www[.]/, ''); } catch (e) { return ''; }
  }

  function extFromBlob(blob) {
    if (blob.type === 'image/webp') return 'webp';
    if (blob.type === 'image/png') return 'png';
    if (blob.type === 'image/jpeg') return 'jpg';
    if (blob.type === 'video/mp4') return 'mp4';
    if (blob.type === 'video/webm') return 'webm';
    if (blob.type === 'video/quicktime') return 'mov';
    return 'bin';
  }

  function setCreateStatus(text, isErr) {
    var el = document.getElementById('draft-status');
    if (!el) return;
    el.className = 'draft-status' + (isErr ? ' err' : '');
    el.textContent = text;
  }

  async function submitCreate(e) {
    e.preventDefault();
    if (state.createBusy) return;
    if (!gate()) return;
    var d = state.draft;
    if (!d) return;
    if (d.processing > 0) { toast('사진을 줄이는 중이에요. 잠시만 기다려 주세요.'); return; }
    var title = (document.getElementById('p-title').value || '').trim();
    var caption = (document.getElementById('p-caption').value || '').trim();
    var tags = (document.getElementById('p-tags').value || '').trim();
    var brand = document.getElementById('p-brand').value || 'Cielthea';
    var ctaLabel = (document.getElementById('p-cta-label').value || '').trim();
    var ctaUrl = (document.getElementById('p-cta-url').value || '').trim();
    var embedRaw = (document.getElementById('p-embed').value || '').trim();
    var cats = $$('#create-form input[name="pcat"]:checked').map(function (i) { return i.value; });

    if (embedRaw && !d.embed) {
      var parsed = parseYouTube(embedRaw);
      if (!parsed) { toast('영상 링크를 알아보지 못했어요. YouTube · Shorts 주소를 확인해 주세요.', 'err'); return; }
      d.embed = parsed;
    }
    if (!d.images.length && !d.video && !d.embed) { toast('사진이나 영상을 하나 이상 넣어 주세요.', 'err'); return; }
    if (!title && !caption) { toast('제목이나 설명을 적어 주세요.', 'err'); return; }
    if (ctaUrl && !/^https?:\/\//i.test(ctaUrl)) { toast('연결할 주소는 https:// 로 시작해야 해요.', 'err'); return; }

    var btn = document.getElementById('p-submit');
    state.createBusy = true;
    if (btn) { btn.disabled = true; btn.textContent = '올리는 중...'; }

    try {
      var media = [];
      for (var i = 0; i < d.images.length; i++) {
        var im = d.images[i];
        setCreateStatus('사진 ' + (i + 1) + '/' + d.images.length + ' 올리는 중...');
        var url = backend.mode === 'server'
          ? await backend.uploadMedia(im.blob, { kind: 'image', ext: extFromBlob(im.blob) })
          : await blobToDataURL(im.blob);
        media.push({ type: 'image', url: url, width: im.width, height: im.height });
      }
      if (d.video) {
        setCreateStatus('영상 올리는 중...');
        var vurl = backend.mode === 'server'
          ? await backend.uploadMedia(d.video.blob, { kind: 'video', ext: extFromBlob(d.video.blob) })
          : await blobToDataURL(d.video.blob);
        media.push({ type: 'video', url: vurl, poster: '', width: 0, height: 0 });
      } else if (d.embed) {
        media.push({ type: 'embed', provider: 'youtube', url: d.embed.embedUrl, watchUrl: d.embed.watchUrl, poster: d.embed.poster, width: 16, height: 9 });
      }

      var cta = { label: '', url: '', shop: '' };
      if (ctaUrl) {
        var shop = detectShop(ctaUrl);
        cta = { label: ctaLabel || '연결하기', url: ctaUrl, shop: shop };
      }

      setCreateStatus('게시하는 중...');
      var post = await backend.createPost({
        title: title, caption: caption, hashtags: tags.split(/\s+/),
        categories: cats, brand: brand, media: media, cta: cta
      });
      if (post) mergePosts([post]);
      cleanupDraft();
      closeModal();
      toast('게시했어요!', 'ok');
      if (state.view === 'home') { render(); window.scrollTo(0, 0); }
      else go('#/home');
    } catch (err) {
      handleError(err);
      setCreateStatus('', true);
      if (btn) { btn.disabled = false; btn.textContent = '게시하기'; }
      state.createBusy = false;
    }
  }

  function cleanupDraft() {
    var d = state.draft;
    if (!d) return;
    d.images.forEach(function (im) { try { URL.revokeObjectURL(im.url); } catch (e) { /* ignore */ } });
    if (d.video) { try { URL.revokeObjectURL(d.video.url); } catch (e) { /* ignore */ } }
    state.draft = null;
    state.createBusy = false;
  }

  /* ------------------------------------------------------------------ profile / edit / backup */

  function openEditProfile() {
    if (!state.me) { openAuth('signin'); return; }
    var me = state.me;
    var backup = backend.mode === 'local'
      ? '<div class="modal-body" style="border-top:1px solid var(--line);padding-top:14px"><h3>체험 모드 백업</h3><p class="text-muted" style="font-size:12.5px">이 브라우저에 저장된 게시물 · 댓글 · 회원 데이터를 JSON 파일로 내보내거나 다시 불러올 수 있어요.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn ghost small" data-action="export-backup">백업 내보내기</button><button type="button" class="btn ghost small" data-action="import-backup">백업 가져오기</button><input type="file" id="import-file" accept="application/json,.json" hidden></div></div>'
      : '<p class="text-muted" style="font-size:12px;padding:0 18px 14px;margin:0">서버 모드에서는 데이터가 Supabase에 저장돼요. 백업은 Supabase 대시보드에서 해요.</p>';
    openModal(
      '<div class="modal-head"><h2>프로필 수정</h2><button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">' + ICON.close + '</button></div>' +
      '<form id="edit-profile-form" novalidate><div class="form-body">' +
      '<label class="field"><span>이름 (닉네임)</span><input type="text" name="displayName" maxlength="50" value="' + esc(me.displayName) + '" required></label>' +
      '<label class="field"><span>아이디(@)</span><input type="text" name="handle" maxlength="20" value="' + esc(me.handle) + '" required></label>' +
      '<label class="field"><span>소개</span><textarea name="bio" maxlength="300" placeholder="나를 한두 줄로 소개해 주세요.">' + esc(me.bio || '') + '</textarea></label>' +
      '<label class="field"><span>링크 (선택)</span><input type="url" name="linkUrl" maxlength="200" value="' + esc(me.linkUrl || '') + '" placeholder="https://..."></label>' +
      '</div><div class="modal-actions"><button type="button" class="btn ghost" data-action="close-modal">취소</button><button type="submit" class="btn primary">저장</button></div></form>' +
      backup
    );
  }

  async function submitEditProfile(e) {
    e.preventDefault();
    var f = e.target;
    try {
      var vals = {};
      ['displayName', 'handle', 'bio', 'linkUrl'].forEach(function (k) { var el = f.querySelector('[name="' + k + '"]'); vals[k] = el ? el.value : ''; });
      var updated = await backend.updateProfile(vals);
      if (updated && backend.mode === 'local') state.me = updated; else await syncSession();
      closeModal();
      toast('프로필을 저장했어요.', 'ok');
      if (state.view === 'profile') await loadProfileView(null, true); else render();
    } catch (err) { handleError(err); }
  }

  async function exportBackup() {
    try {
      var data = await backend.exportData();
      var blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      var d = new Date();
      a.href = url;
      a.download = 'cielthea-backup-' + d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2) + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      toast('백업 파일을 내려받았어요.', 'ok');
    } catch (err) { handleError(err); }
  }

  function pickImportFile() {
    var el = document.getElementById('import-file');
    if (!el) return;
    el.onchange = function () {
      var f = el.files && el.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = async function () {
        try {
          var parsed = JSON.parse(reader.result);
          var res = await confirmDialog({ title: '백업 가져오기', message: '지금 이 브라우저에 저장된 데이터를 백업 파일 내용으로 바꿀까요? 되돌릴 수 없어요.', confirmText: '바꾸기', danger: true });
          if (!res.ok) return;
          await backend.importData(parsed);
          await syncSession();
          await reloadFeed();
          await refreshAdminBadge();
          go('#/home');
          toast('백업을 불러왔어요.', 'ok');
        } catch (err) { handleError(err); }
      };
      reader.readAsText(f);
    };
    el.click();
  }

  /* ------------------------------------------------------------------ likes / bookmarks / comments / follow */

  function gate() {
    if (!state.me) { toast('로그인이 필요해요.'); openAuth('signin'); return false; }
    if (isBannedMe()) { toast('이용 규정 위반으로 이용이 정지된 계정이에요.', 'err'); return false; }
    if (!isActiveMember(state.me)) { toast('멤버십(가입비 ' + SIGNUP_FEE_TEXT + '원 + 월 갱신비 ' + FEE_TEXT + '원)을 시작하면 이용할 수 있어요.'); openPayModal(); return false; }
    return true;
  }

  async function toggleLike(id, forceLike) {
    var post = findPost(id);
    if (!post) return;
    var mine = !!state.me && post.likes.indexOf(state.me.id) !== -1;
    var next = forceLike ? true : !mine;
    if (next === mine) return;
    if (!gate()) return;
    if (next) post.likes.push(state.me.id); else post.likes = post.likes.filter(function (u) { return u !== state.me.id; });
    state.popLikeId = next ? id : null;
    patchPostDom(id);
    state.popLikeId = null;
    try { await backend.setLike(id, next); }
    catch (err) {
      if (next) post.likes = post.likes.filter(function (u) { return u !== state.me.id; }); else post.likes.push(state.me.id);
      patchPostDom(id);
      handleError(err);
    }
  }

  async function toggleBookmark(id) {
    var post = findPost(id);
    if (!post) return;
    var saved = has(state.myBookmarks, id);
    if (!gate()) return;
    var next = !saved;
    if (next) state.myBookmarks[id] = true; else delete state.myBookmarks[id];
    patchPostDom(id);
    try {
      await backend.setBookmark(id, next);
      toast(next ? '저장했어요. 프로필의 저장함에서 다시 볼 수 있어요.' : '저장을 취소했어요.');
    } catch (err) {
      if (next) delete state.myBookmarks[id]; else state.myBookmarks[id] = true;
      patchPostDom(id);
      handleError(err);
    }
  }

  async function submitComment(postId, input) {
    var body = (input.value || '').trim();
    if (!body) return;
    if (!gate()) return;
    var post = findPost(postId);
    if (!post) return;
    try {
      var c = await backend.addComment(postId, body);
      if (c) {
        post.comments = post.comments || [];
        post.comments.push(c);
        post.comments.sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); });
        input.value = '';
        patchPostDom(postId);
      }
    } catch (err) { handleError(err); }
  }

  async function deleteComment(commentId, postId) {
    var post = findPost(postId);
    if (!post) return;
    if (!gate()) return;
    var res = await confirmDialog({ title: '댓글 삭제', message: '이 댓글을 지울까요?', confirmText: '삭제', danger: true });
    if (!res.ok) return;
    try {
      await backend.deleteComment(commentId);
      post.comments = (post.comments || []).filter(function (c) { return c.id !== commentId; });
      patchPostDom(postId);
      toast('댓글을 지웠어요.');
    } catch (err) { handleError(err); }
  }

  async function toggleFollow(targetId) {
    if (!state.me) { toast('로그인이 필요해요.'); openAuth('signin'); return; }
    if (!gate()) return;
    var following = has(state.myFollowing, targetId);
    var next = !following;
    try {
      await backend.setFollow(targetId, next);
      if (next) state.myFollowing[targetId] = true; else delete state.myFollowing[targetId];
      if (state.profile && state.profile.id === targetId) {
        state.profileCounts = await backend.getCounts(targetId).catch(function () { return state.profileCounts; });
      }
      toast(next ? '팔로우했어요.' : '팔로우를 취소했어요.');
      render();
    } catch (err) { handleError(err); }
  }

  async function sharePost(id) {
    var url = location.origin + location.pathname + (location.pathname === '/' ? '' : '/') + '#/post/' + id;
    if (location.protocol === 'file:') url = location.href.split('#')[0] + '#/post/' + id;
    var copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(url); copied = true; }
    } catch (e) { copied = false; }
    if (!copied) {
      try {
        var ta = document.createElement('textarea');
        ta.value = url; ta.style.position = 'fixed'; ta.style.left = '-9999px';
        document.body.appendChild(ta); ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch (e2) { copied = false; }
    }
    if (copied) toast('게시물 링크를 복사했어요.', 'ok');
    else { state.menuOpenId = null; openModal('<div class="modal-head"><h2>게시물 링크</h2><button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">' + ICON.close + '</button></div><div class="modal-body"><p>아래 주소를 복사해서 보내세요.</p><label class="field"><input type="text" id="share-url" readonly value="' + esc(url) + '"></label></div><div class="modal-actions"><button type="button" class="btn primary" data-action="close-modal">확인</button></div>', { onMount: function (m) { var i = m.querySelector('#share-url'); if (i) { i.focus(); i.select(); } } }); }
  }

  /* ------------------------------------------------------------------ report modal */

  var REPORT_REASONS = ['스팸 · 홍보 도배', '사기 · 허위 정보', '혐오 · 괴롭힘', '불법 콘텐츠', '저작권 침해 · 타인 사진 도용', '개인정보 침해', '기타'];

  function openReportModal(type, id) {
    if (!state.me) { toast('신고하려면 로그인이 필요해요.'); openAuth('signin'); return; }
    if (!gate()) return;
    var label = type === 'post' ? '게시물' : type === 'comment' ? '댓글' : type === 'user' ? '회원' : '내용';
    var radios = REPORT_REASONS.map(function (r, i) {
      return '<label class="check-row" style="align-items:center"><input type="radio" name="reason" value="' + esc(r) + '" ' + (i === 0 ? 'checked' : '') + '><span>' + esc(r) + '</span></label>';
    }).join('');
    openModal(
      '<div class="modal-head"><h2>' + label + ' 신고</h2><button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">' + ICON.close + '</button></div>' +
      '<form id="report-form" novalidate>' +
      '<div class="form-body"><p class="text-muted" style="font-size:12.5px;margin:0">허위 신고는 이용 규정에 따라 제재를 받을 수 있어요. 운영자가 확인한 뒤 규정에 맞게 처리해요.</p>' +
      '<div class="field"><span>신고 사유</span><div style="display:flex;flex-direction:column;gap:6px">' + radios + '</div></div>' +
      '<label class="field"><span>자세한 설명 (선택)</span><textarea name="details" maxlength="1000" placeholder="어떤 점이 규정에 어긋나는지 적어 주세요."></textarea></label>' +
      '</div><div class="modal-actions"><button type="button" class="btn ghost" data-action="close-modal">취소</button><button type="submit" class="btn primary">신고 보내기</button></div></form>',
      { onMount: function (m) { m.setAttribute('data-report-type', type); m.setAttribute('data-report-id', id); } }
    );
  }

  async function submitReport(e) {
    e.preventDefault();
    var f = e.target;
    var modal = f.closest('.modal');
    var type = modal.getAttribute('data-report-type');
    var id = modal.getAttribute('data-report-id');
    var checked = f.querySelector('input[name="reason"]:checked');
    var reason = checked ? checked.value : REPORT_REASONS[0];
    var dEl = f.querySelector('[name="details"]');
    var details = dEl ? dEl.value : '';
    try {
      await backend.createReport({ targetType: type, targetId: id, reason: reason, details: details });
      closeModal();
      toast('신고가 접수됐어요. 운영자가 확인하면 규정에 따라 처리해요.', 'ok');
    } catch (err) { handleError(err); }
  }

  /* ------------------------------------------------------------------ post actions */

  async function deletePostFlow(id) {
    var post = findPost(id);
    var res = await confirmDialog({ title: '게시물 삭제', message: '이 게시물을 지울까요? 지운 게시물은 되돌릴 수 없어요.', confirmText: '삭제', danger: true });
    if (!res.ok) return;
    try {
      await backend.deletePost(id);
      state.posts = state.posts.filter(function (p) { return p.id !== id; });
      if (state.profilePosts) state.profilePosts = state.profilePosts.filter(function (p) { return p.id !== id; });
      if (state.postId === id) state.postId = null;
      toast('게시물을 지웠어요.', 'ok');
      render();
    } catch (err) { handleError(err); }
  }

  function patchPostDom(id) {
    var post = findPost(id);
    if (!post) return;
    var nodes = $$('[data-card="' + id + '"]');
    nodes.forEach(function (el) {
      var tmp = document.createElement('div');
      tmp.innerHTML = renderCard(post);
      var fresh = tmp.firstElementChild;
      if (fresh) el.parentNode.replaceChild(fresh, el);
    });
  }

  /* ------------------------------------------------------------------ rendering: card */

  function renderSlide(m, post) {
    if (m.type === 'embed') {
      return '<div class="media-slide"><div class="embed-wrap"><iframe src="' + esc(m.url) + '" title="' + esc(post.title || '영상') + '" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div><span class="media-badge">▶ 영상</span></div>';
    }
    if (m.type === 'video') {
      return '<div class="media-slide"><video src="' + esc(m.url) + '"' + (m.poster ? ' poster="' + esc(m.poster) + '"' : '') + ' controls playsinline preload="metadata"></video><span class="media-badge">▶ 영상</span></div>';
    }
    return '<div class="media-slide"><img src="' + esc(m.url) + '" alt="' + esc(post.title || post.caption || 'Cielthea 작품') + '"' + (m.width ? ' width="' + m.width + '"' : '') + (m.height ? ' height="' + m.height + '"' : '') + ' loading="lazy" decoding="async" draggable="false"></div>';
  }

  function renderCard(post) {
    var me = state.me;
    var admin = isMeAdmin();
    var a = post.author || { handle: 'unknown', displayName: '알 수 없음', role: 'user' };
    var liked = !!me && (post.likes || []).indexOf(me.id) !== -1;
    var saved = has(state.myBookmarks, post.id);
    var isOwner = !!me && me.id === post.userId;
    var canDelete = isOwner || admin;
    var canModerate = isOwner || admin;
    var media = post.media || [];
    var comments = (post.comments || []).slice().sort(function (x, y) { return String(x.createdAt).localeCompare(String(y.createdAt)); });
    var multi = media.length > 1;
    var ar = mediaAspect(media[0]);
    var pop = state.popLikeId === post.id && liked;

    var slides = media.map(function (m) { return renderSlide(m, post); }).join('');
    var dots = multi ? '<div class="media-dots">' + media.map(function (_, i) { return '<span class="' + (i === 0 ? 'on' : '') + '"></span>'; }).join('') + '</div>' : '';
    var nav = multi ? '<button type="button" class="media-nav prev" data-action="slide" data-dir="-1" aria-label="이전 사진">‹</button><button type="button" class="media-nav next" data-action="slide" data-dir="1" aria-label="다음 사진">›</button>' : '';

    var commentsHtml = comments.length
      ? comments.map(function (c) {
        var ca = c.author || {};
        var canDel = !!me && (c.userId === me.id || canModerate);
        return '<div class="comment">' + avatarHtml(ca, 'sm') + '<div class="c-body"><b>@' + esc(ca.handle || '') + '</b>' + renderTextWithTags(c.body) +
          '<span class="c-meta">' + esc(fmtTime(c.createdAt)) + '</span>' +
          (canDel ? ' <button type="button" class="c-del" data-action="delete-comment" data-id="' + esc(c.id) + '" data-post="' + esc(post.id) + '">삭제</button>' : '') +
          '</div></div>';
      }).join('')
      : '<p class="comments-empty">아직 댓글이 없어요. 첫 댓글을 남겨 보세요.</p>';

    var commentArea;
    if (!me) commentArea = '<p class="comment-login-hint"><button type="button" data-action="open-auth">로그인</button>하면 댓글을 남길 수 있어요.</p>';
    else if (isBannedMe()) commentArea = '';
    else if (!isActiveMember(me)) commentArea = '<p class="comment-login-hint">멤버십(가입비 ' + SIGNUP_FEE_TEXT + '원 + 월 갱신비 ' + FEE_TEXT + '원)을 시작하면 댓글을 남길 수 있어요. <button type="button" data-action="open-pay">멤버십 시작하기</button></p>';
    else commentArea = '<form class="comment-form" data-post="' + esc(post.id) + '"><input type="text" name="body" maxlength="1000" placeholder="댓글 달기..." autocomplete="off" aria-label="댓글 입력"><button type="submit" disabled>게시</button></form>';

    var capTitle = post.title ? '<span class="cap-title">' + esc(post.title) + '</span>' : '';
    var capText = post.caption ? '<span class="cap-text">' + renderTextWithTags(post.caption) + '</span>' : '';
    var tagBtns = (post.hashtags || []).map(function (t) {
      return '<button type="button" class="hashtag" data-action="tag" data-tag="' + esc(t) + '">#' + esc(t) + '</button>';
    }).join(' ');

    var ctaHtml = '';
    if (post.cta && post.cta.url) {
      ctaHtml = '<div class="cta-row"><a class="cta-btn" href="' + esc(post.cta.url) + '" target="_blank" rel="noopener nofollow">' + ICON.bag +
        '<span>' + esc(post.cta.label || '연결하기') + '</span>' +
        (post.cta.shop ? '<span class="shop">' + esc(post.cta.shop) + '</span>' : '') + '<span aria-hidden="true">↗</span></a></div>';
    }

    var menuOpen = state.menuOpenId === post.id;
    var menu = menuOpen
      ? '<div class="menu-pop">' +
        '<button type="button" data-action="open-post" data-id="' + esc(post.id) + '">' + ICON.link + ' 게시물 링크</button>' +
        (me ? '<button type="button" data-action="report-post" data-id="' + esc(post.id) + '">' + ICON.flag + ' 신고하기</button>' : '') +
        (canDelete ? '<button type="button" class="danger" data-action="delete-post" data-id="' + esc(post.id) + '">' + ICON.trash + ' ' + (admin && !isOwner ? '관리자 삭제' : '삭제하기') + '</button>' : '') +
        '</div>'
      : '';

    return (
      '<article class="card" data-card="' + esc(post.id) + '" id="post-' + esc(post.id) + '">' +
      '<header class="card-head">' +
      avatarBtn(a, '', 'data-action="open-profile" data-handle="' + esc(a.handle || '') + '" aria-label="' + esc(a.displayName || a.handle || '') + ' 프로필 보기"') +
      '<div class="who">' +
      '<div class="who-top"><span class="name">' + esc(a.displayName || a.handle) + '</span>' +
      (isPublicOfficial(a) ? '<span class="role-tag">공식</span>' : '') +
      (post.brand && post.brand !== 'Cielthea' ? '<span class="brand-tag">' + esc(post.brand) + '</span>' : '') +
      '</div>' +
      '<div class="sub">@' + esc(a.handle) + ' · ' + esc(post.brand || 'Cielthea') + ' · ' + esc(fmtTime(post.createdAt)) + '</div>' +
      '</div>' +
      '<div class="spacer"></div>' +
      '<div class="head-actions">' +
      '<button type="button" class="icon-btn" data-action="toggle-menu" data-id="' + esc(post.id) + '" aria-label="게시물 메뉴" aria-expanded="' + (menuOpen ? 'true' : 'false') + '">' + ICON.more + '</button>' +
      menu +
      '</div>' +
      '</header>' +
      '<div class="media" style="--ar:' + ar + '">' +
      '<div class="media-track">' + slides + '</div>' +
      nav + dots +
      '<span class="heart-float" aria-hidden="true">' + ICON.heartBig + '</span>' +
      '</div>' +
      '<div class="card-actions">' +
      '<button type="button" class="action-btn like ' + (liked ? 'is-liked' : '') + '" data-action="like" data-id="' + esc(post.id) + '" aria-label="좋아요" aria-pressed="' + (liked ? 'true' : 'false') + '">' +
      '<span class="' + (pop ? 'heart-pop' : '') + '" style="display:inline-flex">' + (liked ? ICON.heartFilled : ICON.heart) + '</span><span class="cnt">' + (post.likes || []).length + '</span></button>' +
      '<button type="button" class="action-btn" data-action="focus-comment" data-id="' + esc(post.id) + '" aria-label="댓글">' + ICON.comment + '<span class="cnt">' + comments.length + '</span></button>' +
      '<button type="button" class="action-btn bookmark ' + (saved ? 'is-saved' : '') + '" data-action="bookmark" data-id="' + esc(post.id) + '" aria-label="저장" aria-pressed="' + (saved ? 'true' : 'false') + '">' + (saved ? ICON.bookmarkFilled : ICON.bookmark) + '</button>' +
      '<span style="flex:1"></span>' +
      '<button type="button" class="action-btn" data-action="share" data-id="' + esc(post.id) + '" aria-label="공유">' + ICON.share + '</button>' +
      '</div>' +
      '<div class="card-body">' +
      '<div class="likes-line">좋아요 ' + (post.likes || []).length + '개</div>' +
      ((post.title || post.caption || tagBtns) ? '<p class="caption">' + capTitle + (capText ? capText + ' ' : '') + tagBtns + '</p>' : '') +
      ctaHtml +
      '<div class="comments-box">' + commentsHtml + commentArea + '</div>' +
      '</div>' +
      '</article>'
    );
  }

  /* ------------------------------------------------------------------ rendering: home */

  function pendingNoticeHtml() {
    if (!state.me || isBannedMe() || isActiveMember(state.me)) return '';
    if (membershipExpired(state.me)) {
      return '<div class="notice"><span><b>멤버십 기간이 끝났어요.</b> 월 갱신비 ' + FEE_TEXT + '원을 결제하면 오늘부터 30일이 이어져요. 그때까지는 읽기만 할 수 있어요.</span><button type="button" class="btn gold small" data-action="open-pay">멤버십 다시 시작</button></div>';
    }
    return '<div class="notice"><span><b>멤버십을 시작해 주세요.</b> 가입비 ' + SIGNUP_FEE_TEXT + '원(1회) + 월 갱신비 ' + FEE_TEXT + '원 멤버십을 시작하면 글 · 사진 · 영상 작성과 댓글 · 좋아요 · 저장을 쓸 수 있어요. 보기는 계속 무료예요.</span><button type="button" class="btn gold small" data-action="open-pay">멤버십 시작하기</button></div>';
  }

  function homeHeroHtml() {
    return '<section class="home-hero" aria-labelledby="home-hero-name">' +
      '<div class="home-hero-mark">' +
        '<img src="' + esc(HOME_LOGO_URL) + '" alt="Cielthea 시엘테아 로고, 금빛 아치 문과 별" width="512" height="512" decoding="async" fetchpriority="high">' +
      '</div>' +
      '<div class="home-hero-copy">' +
        '<p class="home-hero-kicker">프라이빗 비주얼 살롱</p>' +
        '<h1 class="home-hero-name" id="home-hero-name">Ciel<b>thea</b></h1>' +
        '<p class="home-hero-line">새 작품과 작업 과정을 사진으로 가장 먼저</p>' +
      '</div>' +
    '</section>';
  }

  function renderHome() {
    var list = state.posts.slice();
    if (state.hashtag) {
      var t = state.hashtag.toLowerCase();
      list = list.filter(function (p) {
        return (p.hashtags || []).some(function (h) { return String(h).toLowerCase() === t; }) ||
          String(p.caption || '').toLowerCase().indexOf('#' + t) !== -1;
      });
    }
    var html = homeHeroHtml() +
      '<div class="view-head"><div><h2 class="page-title">피드</h2><p class="page-sub">새 작품을 가장 먼저</p></div>' +
      '<button type="button" class="btn ghost small" data-action="refresh">새로고침</button></div>' +
      pendingNoticeHtml();
    if (state.hashtag) {
      html += '<div class="filter-bar"><span>#' + esc(state.hashtag) + ' 게시물만 보는 중</span><button type="button" data-action="clear-tag">필터 해제</button></div>';
    }
    if (!list.length) {
      html += state.hashtag
        ? '<div class="empty"><h3>#' + esc(state.hashtag) + ' 게시물이 아직 없어요</h3><p>다른 해시태그를 눌러 보거나 필터를 풀어 보세요.</p><button type="button" class="btn ghost small" data-action="clear-tag">필터 해제</button></div>'
        : '<div class="empty"><h3>아직 게시물이 없어요</h3><p>첫 작품을 올려 보세요. 사진과 영상으로 작품을 보여 주고 연결 링크를 달 수 있어요.</p>' + (isActiveMember(state.me) ? '<button type="button" class="btn primary small" data-action="open-create">첫 게시물 만들기</button>' : '') + '</div>';
    } else {
      html += '<div class="feed">' + list.map(renderCard).join('') + '</div>';
    }
    return html;
  }

  /* ------------------------------------------------------------------ rendering: explore */

  function exploreFiltered() {
    var q = state.explore.query.trim().toLowerCase();
    var brand = state.explore.brand;
    var cat = state.explore.category;
    return state.posts.filter(function (p) {
      if (brand && brand !== 'All' && (p.brand || 'Cielthea') !== brand) return false;
      if (cat && cat !== 'All') {
        if (cat === 'Video') { if (!anyVideo(p)) return false; }
        else {
          var inCats = (p.categories || []).some(function (c) { return String(c).toLowerCase() === cat.toLowerCase(); });
          var inTags = (p.hashtags || []).some(function (h) { return String(h).toLowerCase() === cat.toLowerCase(); });
          if (!inCats && !inTags) return false;
        }
      }
      if (q) {
        var a = p.author || {};
        var hay = [p.title, p.caption, (p.hashtags || []).join(' '), p.brand, a.displayName, a.handle].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function renderTile(post) {
    var m = (post.media || [])[0];
    var thumb = '';
    if (m) {
      if (m.type === 'image') thumb = '<img src="' + esc(m.url) + '" alt="' + esc(post.title || 'Cielthea 작품') + '" loading="lazy" decoding="async"' + (m.width ? ' width="' + m.width + '"' : '') + '>';
      else if (m.type === 'embed') thumb = '<img src="' + esc(m.poster || '') + '" alt="" loading="lazy">';
      else if (m.poster) thumb = '<img src="' + esc(m.poster) + '" alt="" loading="lazy">';
      else thumb = '<video src="' + esc(m.url) + '" muted playsinline preload="metadata"></video>';
    }
    return '<button type="button" class="tile" data-action="open-post" data-id="' + esc(post.id) + '" aria-label="' + esc(post.title || '게시물 열기') + '">' +
      thumb +
      (anyVideo(post) ? '<span class="tile-badge">▶ 영상</span>' : '') +
      '<span class="tile-brand">' + esc(post.brand || 'Cielthea') + '</span>' +
      '<span class="tile-overlay">' + esc(post.title || '') + '</span>' +
      '</button>';
  }

  function renderExploreGrid() {
    var list = exploreFiltered();
    if (!list.length) return '<div class="empty"><h3>찾는 작품이 없어요</h3><p>검색어나 필터를 바꿔 보세요.</p><button type="button" class="btn ghost small" data-action="explore-reset">필터 초기화</button></div>';
    return '<div class="grid">' + list.map(renderTile).join('') + '</div>';
  }

  function renderExplore() {
    var brands = ['All'].concat(SEED.brands || ['Cielthea']);
    var cats = ['All'].concat(SEED.categories || ['Notice', 'Space', 'Object', 'Salon', 'Night']);
    var brandChips = brands.map(function (b) {
      return '<button type="button" class="chip ' + (state.explore.brand === b ? 'is-on' : '') + '" data-action="explore-brand" data-value="' + esc(b) + '">' + esc(b) + '</button>';
    }).join('');
    var catChips = cats.map(function (c) {
      return '<button type="button" class="chip ' + (state.explore.category === c ? 'is-on violet' : '') + '" data-action="explore-cat" data-value="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
    var count = exploreFiltered().length;
    return '<div class="explore-top">' +
      '<div><h1 class="page-title">탐색</h1><p class="page-sub">작품 · 브랜드 · 해시태그로 찾아보세요</p></div>' +
      '<div class="search-box">' + ICON.search + '<input id="explore-search" type="search" placeholder="제목, 캡션, 해시태그, 브랜드 검색" value="' + esc(state.explore.query) + '" autocomplete="off" aria-label="검색"></div>' +
      '<p class="chip-group-label">브랜드</p><div class="chip-row">' + brandChips + '</div>' +
      '<p class="chip-group-label">카테고리</p><div class="chip-row">' + catChips + '</div>' +
      '</div>' + pendingNoticeHtml() +
      '<div class="view-head" style="padding-top:0"><span class="text-muted" style="font-size:12.5px">게시물 ' + count + '개</span></div>' +
      '<div id="explore-grid">' + renderExploreGrid() + '</div>';
  }

  /* ------------------------------------------------------------------ rendering: profile */

  function profilePostsForTab(tab) {
    if (tab === 'saved') {
      return state.posts.filter(function (p) { return has(state.myBookmarks, p.id); });
    }
    var list = state.profilePosts.slice();
    if (tab === 'reels') list = list.filter(anyVideo);
    return list;
  }

  function renderProfile() {
    var p = state.profile;
    if (!p) {
      return '<div class="empty"><h3>프로필을 찾을 수 없어요</h3><p>아이디(@)를 확인해 주세요. <a href="#/home" style="color:var(--violet);font-weight:600">홈으로</a></p></div>';
    }
    var me = state.me;
    var isMe = !!me && me.id === p.id;
    var admin = isMeAdmin();
    var counts = state.profileCounts || { posts: 0, followers: 0, following: 0 };
    var following = has(state.myFollowing, p.id);
    var showFollow = !isMe && !state.profileVirtual;

    var notices = '';
    if (!me && !state.profileVirtual && state.viewHandle == null) {
      notices += '<div class="notice violet"><span>지금은 공식 Cielthea 프로필이에요. <b>로그인</b>하면 내 프로필로 바뀌어요.</span><button type="button" class="btn primary small" data-action="open-auth">로그인</button></div>';
    }
    if (isMe) notices += pendingNoticeHtml();

    var tabs = [
      { key: 'posts', label: '게시물', icon: ICON.grid },
      { key: 'reels', label: '릴스', icon: ICON.play }
    ];
    if (isMe) tabs.push({ key: 'saved', label: '저장함', icon: ICON.bookmark });
    tabs.push({ key: 'guestbook', label: '방명록', icon: ICON.book });
    var tab = state.profileTab;
    if (!tabs.some(function (t) { return t.key === tab; })) tab = 'posts';

    var list = profilePostsForTab(tab);
    var gridHtml;
    if (tab === 'guestbook') {
      gridHtml = renderGuestbookSection(p, isMe);
    } else if (!list.length) {
      var msg = tab === 'saved' ? ['저장한 게시물이 없어요', '마음에 드는 게시물의 북마크 아이콘을 누르면 여기에 모여요.']
        : tab === 'reels' ? ['올린 릴스가 없어요', '영상이나 YouTube 링크가 들어간 게시물이 여기에 모여요.']
          : ['아직 게시물이 없어요', isMe ? '첫 작품을 올려 보세요.' : '이 회원의 게시물이 아직 없어요.'];
      gridHtml = '<div class="empty"><h3>' + msg[0] + '</h3><p>' + msg[1] + '</p>' + (isMe && tab === 'posts' ? '<button type="button" class="btn primary small" data-action="open-create">첫 게시물 만들기</button>' : '') + '</div>';
    } else {
      gridHtml = '<div class="grid">' + list.map(renderTile).join('') + '</div>';
    }

    var buttons = '';
    if (isMe) {
      buttons = '<button type="button" class="btn ghost small" data-action="open-avatar">아바타 꾸미기</button>' +
        '<button type="button" class="btn ghost small" data-action="edit-profile">프로필 수정</button>' +
        '<button type="button" class="btn ghost small" data-action="logout">로그아웃</button>';
    } else if (showFollow) {
      buttons = '<button type="button" class="btn ' + (following ? 'ghost' : 'primary') + ' small" data-action="follow" data-id="' + esc(p.id) + '">' + (following ? '팔로잉' : '팔로우') + '</button>';
    }

    var moodRow = '';
    if (isMe) {
      moodRow = p.moodText
        ? '<button type="button" class="mood-badge" data-action="edit-mood" title="눌러서 오늘의 기분 바꾸기">' + esc(p.moodText) + '<small>오늘의 기분 · 바꾸기</small></button>'
        : '<button type="button" class="mood-badge empty" data-action="edit-mood">＋ 오늘의 기분 남기기</button>';
    } else if (p.moodText) {
      moodRow = '<span class="mood-badge">' + esc(p.moodText) + '<small>오늘의 기분</small></span>';
    }

    var chips = '';
    if (isPublicOfficial(p)) chips += '<span class="mini-chip gold">공식 Cielthea</span>';
    if (isMe && me.role === 'admin' && isPublicOfficial(me)) chips += '<span class="mini-chip ok">관리자 평생 무료 프리패스</span>';
    else if (isMe && isActiveMember(me)) chips += '<span class="mini-chip ok">멤버십 활동 중</span>';
    else if (isMe) chips += '<span class="mini-chip danger">' + (membershipExpired(me) ? '멤버십 기간 만료' : '멤버십 시작 전') + '</span>';
    if (isMe && me.role !== 'admin') {
      chips += '<span class="mini-chip">가입비 ' + Number(p.signupFeeAmount || SIGNUP_FEE).toLocaleString('ko-KR') + '원(1회) · 월 갱신비 ' + Number(p.membershipAmount || MEMBERSHIP_FEE).toLocaleString('ko-KR') + '원</span>';
      if (p.signupFeePaidAt || p.membershipPaidAt) chips += '<span class="mini-chip">가입비 납부 완료</span>';
    }
    if (isMe && me.role !== 'admin' && p.subscriptionExpiresAt) chips += '<span class="mini-chip">' + (isActiveMember(me) ? '다음 결제일 ' : '만료일 ') + esc(fmtDate(p.subscriptionExpiresAt).slice(0, 10)) + '</span>';
    if (admin && !isMe) chips += '<span class="mini-chip">관리자 화면</span>';

    return notices +
      '<header class="profile-head">' +
      avatarHtml(p, 'xl') +
      '<div class="profile-info">' +
      '<div class="profile-top"><h1 class="profile-handle">@' + esc(p.handle) + '</h1>' + buttons + '</div>' +
      '<div class="profile-name">' + esc(p.displayName) + '</div>' +
      '<ul class="stats"><li><b>' + counts.posts + '</b>게시물</li><li><b>' + counts.followers + '</b>팔로워</li><li><b>' + counts.following + '</b>팔로잉</li></ul>' +
      (moodRow ? '<div class="mood-row">' + moodRow + '</div>' : '') +
      (p.bio ? '<p class="profile-bio">' + esc(p.bio) + '</p>' : '') +
      (p.linkUrl ? '<a class="profile-link" href="' + esc(p.linkUrl) + '" target="_blank" rel="noopener">' + esc(String(p.linkUrl).replace(/^https?:\/\//, '')) + '</a>' : '') +
      (chips ? '<div class="profile-chips">' + chips + '</div>' : '') +
      '</div>' +
      '</header>' +
      '<div class="tabs">' + tabs.map(function (t) {
        var extra = t.key === 'guestbook' ? ' (' + (state.guestbook || []).length + ')' : '';
        return '<button type="button" class="tab ' + (tab === t.key ? 'is-on' : '') + '" data-action="profile-tab" data-tab="' + t.key + '">' + (t.key === 'reels' ? ICON.play : t.key === 'saved' ? ICON.bookmark : t.key === 'guestbook' ? ICON.book : ICON.grid) + ' ' + t.label + extra + '</button>';
      }).join('') + '</div>' +
      gridHtml;
  }

  function renderGuestbookSection(p, isMe) {
    var me = state.me;
    var list = (state.guestbook || []).slice();
    var composer = '';
    if (!me) {
      composer = '<div class="gb-form"><span class="text-muted" style="font-size:13px">방명록을 남기려면 <button type="button" class="link-btn" data-action="open-auth">로그인</button>해 주세요. 보기는 누구나 무료예요.</span></div>';
    } else if (!isActiveMember(me)) {
      composer = '<div class="gb-form"><span class="text-muted" style="font-size:13px">멤버십(가입비 ' + SIGNUP_FEE_TEXT + '원 + 월 갱신비 ' + FEE_TEXT + '원)을 시작하면 방명록을 남길 수 있어요. <button type="button" class="link-btn" data-action="open-pay">멤버십 시작하기</button></span></div>';
    } else {
      composer = '<form class="gb-form" id="guestbook-form" data-owner="' + esc(p.id) + '"><input type="text" name="body" maxlength="300" placeholder="' + (isMe ? '내 방명록에 남은 한 줄을 확인해요. 남겨 주세요...' : '@' + esc(p.handle) + ' 님께 한 줄 남겨 주세요...') + '" autocomplete="off" aria-label="방명록 입력"><button type="submit" class="btn primary small">남기기</button></form>';
    }
    var notes = list.length ? list.map(function (g) {
      var a = g.author || {};
      var canDel = !!me && (g.authorId === me.id || g.ownerId === me.id || isMeAdmin());
      return '<div class="gb-note">' + avatarHtml(a, 'sm') +
        '<div class="gb-main"><div class="gb-top"><b>@' + esc(a.handle || '') + '</b><span class="gb-time">' + esc(fmtTime(g.createdAt)) + '</span>' +
        (canDel ? '<button type="button" class="c-del" data-action="guestbook-delete" data-id="' + esc(g.id) + '" style="margin-left:auto">삭제</button>' : '') + '</div>' +
        '<div class="gb-body">' + renderTextWithTags(g.body) + '</div></div></div>';
    }).join('') : '<div class="empty" style="margin:0"><h3>아직 방명록이 비어 있어요</h3><p>첫 한 줄을 남겨 보세요.</p></div>';
    return '<div class="guestbook">' + composer + notes + '</div>';
  }

  /* ------------------------------------------------------------------ rendering: admin */

  function adminStatusLabel(s) {
    return s === 'active' ? '활동 중' : s === 'banned' ? '정지됨' : '결제 대기';
  }

  function adminQueueHtml() {
    var reports = state.admin.reports || [];
    if (!reports.length) return '<div class="admin-empty">접수된 신고가 없어요.</div>';
    var typeLabel = { post: '게시물', comment: '댓글', user: '회원' };
    return reports.map(function (r) {
      var st = r.status;
      var stLabel = st === 'open' ? '접수됨' : st === 'resolved' ? '처리 완료' : '기각';
      return '<div class="admin-row">' +
        '<div class="row-main">' +
        '<div class="row-title"><span class="status-chip ' + esc(st) + '">' + stLabel + '</span> ' + esc(r.reason) + ' <span class="text-muted">· ' + (typeLabel[r.targetType] || r.targetType) + '</span></div>' +
        '<div class="row-sub">' + esc(r.targetPreview || '') + '<br>신고자 @' + esc(r.reporter ? r.reporter.handle : '알수없음') + ' · ' + esc(fmtDate(r.createdAt)) + (r.details ? '<br>“' + esc(r.details) + '”' : '') + '</div>' +
        '</div>' +
        '<div class="row-actions">' +
        (st === 'open' ? '<button type="button" class="btn primary small" data-action="admin-report-resolve" data-id="' + esc(r.id) + '">처리 완료</button><button type="button" class="btn ghost small" data-action="admin-report-dismiss" data-id="' + esc(r.id) + '">기각</button>' : '') +
        (r.targetType === 'post' ? '<button type="button" class="btn danger small" data-action="admin-delete-post" data-id="' + esc(r.targetId) + '">게시물 삭제</button>' : '') +
        (r.targetType === 'user' ? '<button type="button" class="btn danger small" data-action="admin-ban" data-id="' + esc(r.targetId) + '">회원 정지</button>' : '') +
        (r.targetType === 'post' ? '<button type="button" class="btn ghost small" data-action="open-post" data-id="' + esc(r.targetId) + '">열어 보기</button>' : '') +
        '</div></div>';
    }).join('');
  }

  function adminMembersHtml() {
    var list = (state.admin.profiles || []).slice();
    var order = { pending: 0, banned: 1, active: 2 };
    list.sort(function (a, b) {
      var oa = order[a.membershipStatus] != null ? order[a.membershipStatus] : 3;
      var ob = order[b.membershipStatus] != null ? order[b.membershipStatus] : 3;
      if (oa !== ob) return oa - ob;
      if (a.membershipStatus === 'pending' && b.membershipStatus === 'pending') {
        var pa = a.paymentRef ? 0 : 1, pb = b.paymentRef ? 0 : 1;
        if (pa !== pb) return pa - pb;
      }
      return String(b.createdAt).localeCompare(String(a.createdAt));
    });
    if (!list.length) return '<div class="admin-empty">회원이 없어요.</div>';
    return list.map(function (p) {
      var isSelf = state.me && state.me.id === p.id;
      var isAdminRow = p.role === 'admin';
      var isExpired = p.membershipStatus === 'active' && p.subscriptionExpiresAt && new Date(p.subscriptionExpiresAt).getTime() <= Date.now();
      var actions = '';
      var signupDoneRow = !!(p.signupFeePaidAt || p.membershipPaidAt);
      if (isExpired) actions += '<button type="button" class="btn primary small" data-action="admin-approve" data-id="' + esc(p.id) + '">월 갱신 · 승인</button>';
      if (p.membershipStatus === 'pending') actions += '<button type="button" class="btn primary small" data-action="admin-approve" data-id="' + esc(p.id) + '">' + (signupDoneRow ? '월 갱신 결제 확인 · 승인' : '가입비 · 첫 달 결제 확인 · 승인') + '</button>';
      if (p.membershipStatus === 'active' && !isAdminRow) actions += '<button type="button" class="btn ghost small" data-action="admin-revoke" data-id="' + esc(p.id) + '">활성 해제</button>';
      if (!isAdminRow && !isSelf) {
        actions += p.isBanned
          ? '<button type="button" class="btn ghost small" data-action="admin-unban" data-id="' + esc(p.id) + '">정지 해제</button>'
          : '<button type="button" class="btn danger small" data-action="admin-ban" data-id="' + esc(p.id) + '">즉시 정지(강제 탈퇴)</button>';
      }
      return '<div class="admin-row">' + avatarHtml(p, '') +
        '<div class="row-main">' +
        '<div class="row-title">' + esc(p.displayName) + ' <span class="text-muted">@' + esc(p.handle) + '</span> ' +
        '<span class="status-chip ' + esc(p.membershipStatus) + '">' + adminStatusLabel(p.membershipStatus) + '</span>' +
        (isExpired ? ' <span class="status-chip banned">기간 만료</span>' : '') +
        (isAdminRow ? ' <span class="role-tag">admin</span>' : '') +
        (p.isBanned ? ' <span class="status-chip banned">정지</span>' : '') +
        '</div>' +
        '<div class="row-sub">' +
        (p.email ? '이메일: ' + esc(p.email) + ' · ' : '') +
        '가입 ' + esc(fmtDate(p.createdAt)) + ' · 가입비 ' + Number(p.signupFeeAmount || SIGNUP_FEE).toLocaleString('ko-KR') + '원 ' + (signupDoneRow || isAdminRow ? '납부 완료' : '미납') + ' · 월 갱신비 ' + Number(p.membershipAmount || MEMBERSHIP_FEE).toLocaleString('ko-KR') + '원' +
        (p.membershipPaidAt ? ' · 승인 ' + esc(fmtDate(p.membershipPaidAt)) : '') +
        (p.subscriptionExpiresAt ? ' · ' + (p.subscriptionExpiresAt && new Date(p.subscriptionExpiresAt).getTime() > Date.now() ? '다음 결제일 ' : '만료 ') + esc(fmtDate(p.subscriptionExpiresAt).slice(0, 10)) : '') +
        (p.paymentProvider ? ' · ' + esc(p.paymentProvider) : '') +
        (p.paymentRef ? ' (' + esc(p.paymentRef) + ')' : '') +
        (p.isBanned && p.banReason ? '<br>정지 사유: ' + esc(p.banReason) + ' · ' + esc(fmtDate(p.bannedAt)) : '') +
        '</div></div>' +
        '<div class="row-actions">' + actions + '</div></div>';
    }).join('');
  }

  function adminPostsHtml() {
    var list = state.posts.slice();
    if (!list.length) return '<div class="admin-empty">게시물이 없어요.</div>';
    return list.map(function (p) {
      var a = p.author || {};
      return '<div class="admin-row">' +
        '<div class="row-main"><div class="row-title">' + esc(p.title || '(제목 없음)') + '</div>' +
        '<div class="row-sub">@' + esc(a.handle || '') + ' · ' + esc(fmtDate(p.createdAt)) + ' · 좋아요 ' + (p.likes || []).length + ' · 댓글 ' + (p.comments || []).length + ' · 사진/영상 ' + (p.media || []).length + '개 · ' + esc(p.brand || 'Cielthea') + '</div></div>' +
        '<div class="row-actions"><button type="button" class="btn ghost small" data-action="open-post" data-id="' + esc(p.id) + '">열기</button>' +
        '<button type="button" class="btn danger small" data-action="admin-delete-post" data-id="' + esc(p.id) + '">삭제</button></div></div>';
    }).join('');
  }

  function adminSeedHtml() {
    var isLocal = backend.mode === 'local';
    var html = '<div class="panel-head"><h2>공식 시드 게시물</h2><span class="hint">' + (SEED.posts ? SEED.posts.length : 0) + '개 (사진 7)</span></div>';
    if (isLocal) {
      html += '<div class="admin-row"><div class="row-main"><div class="row-title">체험(데모) 모드</div>' +
        '<div class="row-sub">공식 Cielthea 시드 게시물이 이미 들어 있어요. 이 브라우저의 체험 데이터를 처음 상태로 되돌리거나, JSON 백업을 내보내고 가져올 수 있어요.</div></div>' +
        '<div class="row-actions"><button type="button" class="btn ghost small" data-action="export-backup">백업 내보내기</button><button type="button" class="btn ghost small" data-action="import-backup">백업 가져오기</button><input type="file" id="import-file" accept="application/json,.json" hidden>' +
        '<button type="button" class="btn danger small" data-action="admin-reset-demo">체험 데이터 초기화</button></div></div>';
    } else {
      html += '<div class="admin-row"><div class="row-main"><div class="row-title">서버에 시드 게시물 올리기</div>' +
        '<div class="row-sub">공식 Cielthea 시드 게시물 7개를 이 Supabase 프로젝트에 게시물로 만듭니다. 이미 같은 제목이 있으면 건너뛰어요. 사진은 사이트의 assets/posts/ 파일을 그대로 써요.</div></div>' +
        '<div class="row-actions"><button type="button" class="btn primary small" data-action="admin-seed"' + (isActiveMember(state.me) ? '' : ' disabled') + '>시드 게시물 서버에 올리기</button></div></div>' +
        '<div class="admin-row"><div class="row-main"><div class="row-title">서버 백업</div><div class="row-sub">서버 모드 데이터는 Supabase 대시보드(Database · Storage · Table Editor)에서 내려받거나 백업해요.</div></div></div>';
    }
    return html;
  }

  function renderAdmin() {
    if (!isMeAdmin()) {
      return '<div class="empty"><h3>관리자 전용 화면이에요</h3><p>관리자 계정으로 로그인해야 열려요. (SQL Editor에서 profiles.role = admin 으로 지정)</p></div>';
    }
    var tab = state.admin.tab;
    var tabs = [['queue', '신고함'], ['members', '회원 · 구독'], ['posts', '게시물'], ['seed', '시드 · 백업']];
    var tabsHtml = tabs.map(function (t) {
      return '<button type="button" class="chip ' + (tab === t[0] ? 'is-on violet' : '') + '" data-action="admin-tab" data-tab="' + t[0] + '">' + t[1] + '</button>';
    }).join('');
    var body;
    if (state.admin.loading && !state.admin.profiles && !state.admin.reports) {
      body = '<div class="admin-panel"><div class="admin-empty">불러오는 중...</div></div>';
    } else if (state.admin.error) {
      body = '<div class="admin-panel"><div class="admin-empty">' + esc(state.admin.error) + '</div></div>';
    } else if (tab === 'queue') {
      var openCount = (state.admin.reports || []).filter(function (r) { return r.status === 'open'; }).length;
      body = '<div class="admin-panel"><div class="panel-head"><h2>신고함</h2><span class="hint">접수 ' + openCount + '건 · 전체 ' + (state.admin.reports || []).length + '건</span><button type="button" class="btn ghost small" data-action="admin-refresh">새로고침</button></div>' + adminQueueHtml() + '</div>';
    } else if (tab === 'members') {
      var pendCount = (state.admin.profiles || []).filter(function (p) { return p.membershipStatus === 'pending'; }).length;
      body = '<div class="admin-panel"><div class="panel-head"><h2>회원 · 멤버십 결제</h2><span class="hint">멤버십 시작 전 ' + pendCount + '명 · 전체 ' + (state.admin.profiles || []).length + '명</span><button type="button" class="btn ghost small" data-action="admin-refresh">새로고침</button></div>' + adminMembersHtml() + '</div>';
    } else if (tab === 'posts') {
      body = '<div class="admin-panel"><div class="panel-head"><h2>게시물 관리</h2><span class="hint">' + state.posts.length + '개</span><button type="button" class="btn ghost small" data-action="admin-refresh">새로고침</button></div>' + adminPostsHtml() + '</div>';
    } else {
      body = '<div class="admin-panel">' + adminSeedHtml() + '</div>';
    }
    return '<div class="view-head"><div><h1 class="page-title">관리자</h1><p class="page-sub">신고 처리 · 멤버십 결제 승인 · 회원 정지 · 게시물 삭제</p></div></div>' +
      '<div class="admin-tabs">' + tabsHtml + '</div>' + body;
  }

  function renderBanned() {
    return '<div class="block-screen"><h1>이용이 정지되었어요</h1>' +
      '<p>이용 규정 위반으로 이 계정의 이용이 정지되었어요. 글 · 사진 · 영상 · 댓글 · 좋아요 · 업로드가 모두 막혀요.</p>' +
      (state.me.banReason ? '<div class="reason">사유: ' + esc(state.me.banReason) + '</div>' : '') +
      '<p class="text-muted" style="font-size:12.5px">이의가 있으면 운영자에게 알려 주세요.</p>' +
      '<button type="button" class="btn primary" data-action="logout" style="margin-top:10px">로그아웃</button></div>';
  }

  /* ------------------------------------------------------------------ post overlay */

  function renderPostOverlay() {
    var post = findPost(state.postId);
    var overlay = document.getElementById('post-overlay');
    if (!post) { if (overlay) overlay.remove(); return; }
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'post-overlay';
      overlay.className = 'post-overlay';
      overlay.innerHTML = '<div class="post-overlay-inner"><button type="button" class="post-overlay-close" data-action="close-post" aria-label="닫기">' + ICON.close + '</button><div id="post-overlay-card"></div></div>';
      document.body.appendChild(overlay);
      document.body.classList.add('modal-open');
    }
    document.getElementById('post-overlay-card').innerHTML = renderCard(post);
  }

  function removeOverlay() {
    var overlay = document.getElementById('post-overlay');
    if (overlay) { overlay.remove(); document.body.classList.remove('modal-open'); }
  }

  /* ------------------------------------------------------------------ chrome */

  function renderChrome() {
    var admin = isMeAdmin();
    var isServer = backend.mode === 'server';
    var pill = document.getElementById('mode-pill');
    if (pill) {
      pill.textContent = isServer ? '서버 모드 · Supabase 연결됨' : '체험(데모) 모드';
      pill.className = 'mode-pill' + (isServer ? ' is-server' : '');
    }
    var side = document.getElementById('side-nav');
    if (side) {
      var items = [
        { key: 'home', label: '홈', href: '#/home', icon: ICON.home },
        { key: 'explore', label: '탐색', href: '#/explore', icon: ICON.search },
        { key: 'create', label: '만들기', action: 'open-create', icon: ICON.plus },
        { key: 'profile', label: state.me ? '내 프로필' : '프로필', href: '#/profile', icon: ICON.user }
      ];
      if (admin) items.push({ key: 'admin', label: '관리자', href: '#/admin', icon: ICON.shield, badge: state.adminBadge });
      side.innerHTML = items.map(function (it) {
        var active = (it.key === state.view && it.key !== 'create');
        var inner = it.icon + '<span>' + it.label + '</span>' + (it.badge ? '<span class="badge-count">' + it.badge + '</span>' : '');
        if (it.action) return '<button type="button" class="side-item" data-action="' + it.action + '">' + inner + '</button>';
        return '<a class="side-item' + (active ? ' is-active' : '') + '" href="' + it.href + '"' + (active ? ' aria-current="page"' : '') + '>' + inner + '</a>';
      }).join('');
    }
    var tabbar = document.getElementById('tabbar');
    if (tabbar) {
      var tabs = [
        { key: 'home', label: '홈', href: '#/home', icon: ICON.home },
        { key: 'explore', label: '탐색', href: '#/explore', icon: ICON.search },
        { key: 'create', label: '만들기', action: 'open-create', icon: ICON.plus, create: true },
        { key: 'profile', label: '프로필', href: '#/profile', icon: ICON.user }
      ];
      if (admin) tabs.splice(3, 0, { key: 'admin', label: '관리자', href: '#/admin', icon: ICON.shield });
      tabbar.innerHTML = tabs.map(function (t) {
        var active = t.key === state.view && !t.create;
        var cls = 'tab-item' + (t.create ? ' is-create' : '') + (active ? ' is-active' : '');
        var inner = t.create ? '<span class="tab-plus">' + ICON.plus + '</span><span>' + t.label + '</span>' : t.icon + '<span>' + t.label + '</span><span class="tab-dot"></span>';
        if (t.action) return '<button type="button" class="' + cls + '" data-action="' + t.action + '">' + inner + '</button>';
        return '<a class="' + cls + '" href="' + t.href + '">' + inner + '</a>';
      }).join('');
    }
    var av = document.getElementById('topbar-avatar');
    if (av) {
      av.innerHTML = state.me ? avatarHtml(state.me, 'sm') : ICON.user;
      av.setAttribute('aria-label', state.me ? '내 프로필' : '로그인');
      av.setAttribute('data-action', state.me ? 'open-me' : 'open-auth');
    }
  }

  /* ------------------------------------------------------------------ router / data */

  function parseRoute() {
    var raw = String(location.hash || '').replace(/^#\/?/, '');
    var parts = raw.split('/').filter(Boolean).map(function (s) { try { return decodeURIComponent(s); } catch (e) { return s; } });
    if (!parts.length || parts[0] === 'home') return { name: 'home' };
    if (parts[0] === 'explore') return { name: 'explore' };
    if (parts[0] === 'profile') return { name: 'profile', handle: null, tab: parts[1] || null };
    if (parts[0] === 'u' && parts[1]) return { name: 'profile', handle: parts[1], tab: null };
    if (parts[0] === 'admin') return { name: 'admin' };
    if (parts[0] === 'post' && parts[1]) return { name: 'post', id: parts[1] };
    return { name: 'home' };
  }

  function go(hash) {
    if (location.hash === hash || (hash === '#/home' && !location.hash)) onRoute();
    else location.hash = hash;
  }

  async function syncSession() {
    try { state.session = await backend.getSession(); } catch (e) { state.session = null; }
    if (!state.session) {
      state.me = null; state.myBookmarks = {}; state.myFollowing = {};
      return;
    }
    try { state.me = await backend.getProfile(state.session.user.id); } catch (e) { console.error(e); state.me = null; }
    try {
      var bm = await backend.listBookmarkIds();
      state.myBookmarks = {};
      (bm || []).forEach(function (id) { state.myBookmarks[id] = true; });
    } catch (e) { state.myBookmarks = {}; }
    try {
      var fl = await backend.listFollowingIds();
      state.myFollowing = {};
      (fl || []).forEach(function (id) { state.myFollowing[id] = true; });
    } catch (e) { state.myFollowing = {}; }
  }

  async function reloadFeed() {
    try {
      var list = await backend.listPosts({ limit: 60 });
      state.posts = list || [];
    } catch (e) {
      console.error(e);
      toast((e && e.message) || '피드를 불러오지 못했어요.', 'err');
      state.posts = [];
    }
  }

  async function refreshAdminBadge() {
    if (!isMeAdmin()) { state.adminBadge = 0; return; }
    try {
      var res = await Promise.all([backend.adminListReports(), backend.adminListProfiles()]);
      var reports = res[0] || [], profiles = res[1] || [];
      state.admin.reports = reports;
      state.admin.profiles = profiles;
      state.admin.error = null;
      state.adminBadge = reports.filter(function (r) { return r.status === 'open'; }).length + profiles.filter(function (p) { return p.membershipStatus === 'pending'; }).length;
    } catch (e) {
      console.error(e);
      state.adminBadge = 0;
    }
  }

  async function loadAdmin() {
    if (!isMeAdmin()) return;
    state.admin.loading = true; state.admin.error = null;
    try {
      var res = await Promise.all([backend.adminListReports(), backend.adminListProfiles()]);
      state.admin.reports = res[0] || [];
      state.admin.profiles = res[1] || [];
      state.adminBadge = state.admin.reports.filter(function (r) { return r.status === 'open'; }).length + state.admin.profiles.filter(function (p) { return p.membershipStatus === 'pending'; }).length;
    } catch (e) {
      state.admin.error = (e && e.message) || '관리자 데이터를 불러오지 못했어요.';
    }
    state.admin.loading = false;
  }

  async function ensureSavedPosts() {
    var missing = Object.keys(state.myBookmarks).filter(function (id) { return !findPost(id); });
    if (!missing.length) return;
    try {
      var list = await backend.listPosts({ ids: missing, limit: 60 });
      mergePosts(list);
    } catch (e) { /* ignore */ }
  }

  async function loadProfileView(handle, forceTabKeep) {
    var key = handle ? ('u:' + handle.toLowerCase()) : (state.me ? ('me:' + state.me.id) : 'official');
    if (key !== state._profileKey) { state.profileTab = 'posts'; state._profileKey = key; }
    state.viewHandle = handle;
    var profile = null;
    state.profileVirtual = false;
    try {
      if (!handle) {
        if (state.me) profile = await backend.getProfile(state.me.id);
        if (state.me && profile) { try { state.me = profile; } catch (e) { /* ignore */ } }
        if (!profile) {
          profile = await backend.getProfileByHandle((SEED.officialProfile && SEED.officialProfile.handle) || 'cielthea');
          if (!profile) { state.profileVirtual = true; profile = Object.assign({ bio: '', linkUrl: '', avatarUrl: '', role: 'admin', membershipStatus: 'active', signupFeeAmount: SIGNUP_FEE, membershipAmount: MEMBERSHIP_FEE, membershipPlan: 'signup400k_monthly100k', signupFeePaidAt: null, subscriptionExpiresAt: null, createdAt: new Date().toISOString() }, SEED.officialProfile || { id: 'u-cielthea', handle: 'cielthea', displayName: 'Cielthea' }); }
        }
      } else {
        profile = await backend.getProfileByHandle(handle);
      }
    } catch (e) { console.error(e); }
    state.profile = profile;
    state.profileCounts = { posts: 0, followers: 0, following: 0 };
    state.profilePosts = [];
    state.guestbook = [];
    if (profile && !state.profileVirtual) {
      try {
        var res = await Promise.all([
          backend.getCounts(profile.id).catch(function () { return { posts: 0, followers: 0, following: 0 }; }),
          backend.listPosts({ userId: profile.id, limit: 60 }).catch(function () { return []; }),
          backend.listGuestbook(profile.id).catch(function () { return []; })
        ]);
        state.profileCounts = res[0] || state.profileCounts;
        state.profilePosts = res[1] || [];
        state.guestbook = res[2] || [];
        mergePosts(state.profilePosts);
      } catch (e) { console.error(e); }
    } else if (profile && state.profileVirtual) {
      // 서버에 공식 프로필이 아직 없을 때: 정적 시드 게시물을 보여 줌 (체험 전용 표시)
      if (!state.posts.length) {
        state.profilePosts = (SEED.posts || []).map(function (p) { return Object.assign({}, p, { userId: profile.id, author: { id: profile.id, handle: profile.handle, displayName: profile.displayName, avatarUrl: profile.avatarUrl, role: 'admin' }, likes: [], comments: [] }); });
        state.profileCounts = { posts: state.profilePosts.length, followers: 0, following: 0 };
      }
    }
    if (state.profileTab === 'saved') {
      if (state.me) await ensureSavedPosts(); else state.profileTab = 'posts';
    }
    if (forceTabKeep !== true && handle) { /* keep */ }
    render();
  }

  async function ensurePost(id) {
    var p = findPost(id);
    if (p) return p;
    try {
      p = await backend.getPost(id);
    } catch (e) { p = null; }
    if (p) mergePosts([p]);
    return p;
  }

  async function onRoute() {
    var r = parseRoute();
    if (r.name === 'post') {
      state.view = 'home';
      state.postId = r.id;
      state.menuOpenId = null;
      var post = await ensurePost(r.id);
      if (!post) {
        state.postId = null;
        toast('게시물을 찾을 수 없어요.', 'err');
        if (location.hash !== '#/home') { location.hash = '#/home'; return; }
      }
      if (isBannedMe()) { render(); return; }
      render();
      return;
    }
    removeOverlay();
    document.body.classList.remove('modal-open');
    state.postId = null;
    state.menuOpenId = null;
    state.view = r.name;
    if (r.name === 'profile') {
      if (r.tab && (r.tab === 'saved' || r.tab === 'reels' || r.tab === 'posts')) state.profileTab = r.tab;
      await loadProfileView(r.handle || null);
      window.scrollTo(0, 0);
      return;
    }
    if (r.name === 'admin') {
      render();
      await loadAdmin();
      window.scrollTo(0, 0);
      render();
      return;
    }
    render();
    window.scrollTo(0, 0);
  }

  function render() {
    var viewEl = document.getElementById('view');
    if (!viewEl) return;
    if (isBannedMe()) {
      viewEl.className = 'view';
      viewEl.innerHTML = renderBanned();
      removeOverlay();
      renderChrome();
      return;
    }
    var html = '';
    if (state.view === 'home') { viewEl.className = 'view is-feed'; html = renderHome(); }
    else if (state.view === 'explore') { viewEl.className = 'view'; html = renderExplore(); }
    else if (state.view === 'profile') { viewEl.className = 'view'; html = renderProfile(); }
    else if (state.view === 'admin') { viewEl.className = 'view is-admin'; html = renderAdmin(); }
    else { viewEl.className = 'view is-feed'; html = renderHome(); }
    viewEl.innerHTML = html;
    if (state.postId) renderPostOverlay(); else removeOverlay();
    renderChrome();
  }

  /* ------------------------------------------------------------------ admin actions */

  async function adminAction(fn, okMsg) {
    try {
      await fn();
      await Promise.all([loadAdmin(), reloadFeed()]);
      await refreshAdminBadge();
      render();
      if (okMsg) toast(okMsg, 'ok');
    } catch (err) { handleError(err); }
  }

  async function adminApproveFlow(userId) {
    var p = (state.admin.profiles || []).find(function (x) { return x.id === userId; });
    var signupDone = !!(p && (p.signupFeePaidAt || p.membershipPaidAt));
    var who = p ? p.displayName + ' (@' + p.handle + ') 님의 ' : '';
    var res = await confirmDialog({
      title: signupDone ? '월 갱신 결제 확인 · 승인' : '가입비 · 첫 달 결제 확인 · 승인',
      message: signupDone
        ? who + '월 갱신비 ' + FEE_TEXT + '원 결제를 확인했나요? 승인하면 30일이 이어지고 바로 글 · 댓글 · 좋아요를 쓸 수 있게 돼요. (남은 기간이 있으면 그 뒤에 30일이 붙어요)'
        : who + '첫 결제(가입비 ' + SIGNUP_FEE_TEXT + '원 + 첫 달 갱신비 ' + FEE_TEXT + '원 = ' + FIRST_FEE_TEXT + '원)를 확인했나요? 승인하면 가입비 납부가 기록되고 30일 멤버십이 시작돼요.',
      confirmText: '승인'
    });
    if (!res.ok) return;
    adminAction(function () { return backend.adminApprovePayment(userId); }, signupDone ? '월 갱신 결제를 승인했어요.' : '가입비 · 첫 달 결제를 승인했어요.');
  }

  async function adminRevokeFlow(userId) {
    var res = await confirmDialog({ title: '멤버십 활성 해제', message: '이 회원의 멤버십을 해제할까요? 해제하면 글 · 댓글 · 좋아요가 막혀요. (가입비 납부 기록은 남아서, 다시 승인할 때는 월 갱신비만 확인하면 돼요.)', confirmText: '활성 해제', danger: true });
    if (!res.ok) return;
    adminAction(function () { return backend.adminRevokeMembership(userId); }, '활성 상태를 해제했어요.');
  }

  async function adminBanFlow(userId) {
    var p = (state.admin.profiles || []).find(function (x) { return x.id === userId; });
    var res = await confirmDialog({
      title: '회원 즉시 정지 (강제 탈퇴)',
      message: (p ? p.displayName + ' (@' + p.handle + ') 님을 ' : '이 회원을 ') + '즉시 정지할까요? 이용 규정에 맞지 않는 행위가 확인되면 그 자리에서 정지해요. 정지된 회원은 글 · 댓글 · 좋아요 · 업로드가 모두 막혀요.',
      confirmText: '즉시 정지',
      danger: true,
      input: { label: '정지 사유 (회원에게 보여요)', placeholder: '예: 타인 사진 도용 · 스팸 도배', value: '' }
    });
    if (!res.ok) return;
    adminAction(function () { return backend.adminSetBan(userId, true, res.value || '이용 규정 위반'); }, '회원을 즉시 정지했어요.');
  }

  async function adminUnbanFlow(userId) {
    var res = await confirmDialog({ title: '정지 해제', message: '이 회원의 정지를 풀어 줄까요?', confirmText: '정지 해제' });
    if (!res.ok) return;
    adminAction(function () { return backend.adminSetBan(userId, false, ''); }, '정지를 해제했어요.');
  }

  async function adminDeletePostFlow(id) {
    var res = await confirmDialog({ title: '게시물 삭제 (관리자)', message: '이 게시물을 규정에 따라 삭제할까요? 댓글과 좋아요도 함께 지워지고 되돌릴 수 없어요.', confirmText: '삭제', danger: true });
    if (!res.ok) return;
    adminAction(async function () {
      await backend.deletePost(id);
      state.posts = state.posts.filter(function (p) { return p.id !== id; });
      if (state.postId === id) { state.postId = null; }
    }, '게시물을 삭제했어요.');
  }

  async function adminReportStatus(id, status) {
    adminAction(function () { return backend.adminUpdateReport(id, status); }, status === 'resolved' ? '처리 완료로 표시했어요.' : '신고를 기각했어요.');
  }

  async function adminSeedServer(btn) {
    var titles = {};
    state.posts.forEach(function (p) { titles[p.title] = true; });
    var todo = (SEED.posts || []).filter(function (p) { return !titles[p.title]; });
    if (!todo.length) { toast('시드 게시물이 이미 다 올라가 있어요.'); return; }
    if (btn) { btn.disabled = true; btn.textContent = '올리는 중...'; }
    var n = 0;
    try {
      for (var i = 0; i < todo.length; i++) {
        var s = todo[i];
        await backend.createPost({ title: s.title, caption: s.caption, hashtags: s.hashtags, categories: s.categories, brand: s.brand, media: s.media, cta: s.cta });
        n++;
        if (btn) btn.textContent = '올리는 중... (' + n + '/' + todo.length + ')';
      }
      await Promise.all([loadAdmin(), reloadFeed()]);
      render();
      toast(n + '개 시드 게시물을 서버에 올렸어요.', 'ok');
    } catch (err) {
      handleError(err);
      if (btn) { btn.disabled = false; btn.textContent = '시드 게시물 서버에 올리기'; }
    }
  }

  async function adminResetDemo() {
    var res = await confirmDialog({ title: '체험 데이터 초기화', message: '이 브라우저의 체험 데이터를 처음 상태로 되돌릴까요? 직접 올린 게시물과 가입 계정이 모두 사라져요.', confirmText: '초기화', danger: true });
    if (!res.ok) return;
    try {
      await backend.resetDemo();
      await syncSession();
      await reloadFeed();
      await refreshAdminBadge();
      toast('체험 데이터를 처음 상태로 되돌렸어요.', 'ok');
      go('#/home');
      render();
    } catch (err) { handleError(err); }
  }

  async function logoutFlow() {
    var res = await confirmDialog({ title: '로그아웃', message: '로그아웃할까요?', confirmText: '로그아웃' });
    if (!res.ok) return;
    try {
      await backend.signOut();
      await syncSession();
      state.profile = null; state._profileKey = '';
      toast('로그아웃했어요.');
      go('#/home');
      if (location.hash === '#/home' || !location.hash) onRoute(); else render();
    } catch (err) { handleError(err); }
  }

  /* ------------------------------------------------------------------ events */

  function onClick(e) {
    var t = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!t) { if (state.menuOpenId) { state.menuOpenId = null; render(); } return; }
    var action = t.getAttribute('data-action');

    // 같은 메뉴 버튼 밖을 누르면 열린 메뉴를 닫음
    if (state.menuOpenId && action !== 'toggle-menu' && !t.closest('.menu-pop')) {
      state.menuOpenId = null;
    }

    switch (action) {
      case 'backdrop':
        if (e.target.classList.contains('modal-backdrop')) closeModal();
        return;
      case 'close-modal': closeModal(); return;
      case 'confirm-no': closeModal(); return;
      case 'open-terms': openTerms(); return;
      case 'open-privacy': openPrivacy(); return;
      case 'open-auth': openAuth('signin'); return;
      case 'open-pay': openPayModal(); return;
      case 'go-explore': go('#/explore'); return;
      case 'open-create': openCreateModal(); return;
      case 'open-me': go('#/profile'); return;
      case 'open-profile': {
        var h = t.getAttribute('data-handle');
        if (h) go('#/u/' + encodeURIComponent(h)); else go('#/profile');
        return;
      }
      case 'tag': {
        var tag = t.getAttribute('data-tag') || '';
        state.hashtag = tag || null;
        state.menuOpenId = null;
        if (state.view !== 'home') { go('#/home'); setTimeout(function () { render(); window.scrollTo(0, 0); }, 0); }
        else { render(); window.scrollTo(0, 0); }
        return;
      }
      case 'clear-tag': state.hashtag = null; render(); return;
      case 'refresh': (async function () { await reloadFeed(); render(); toast('새로고침했어요.'); })(); return;
      case 'like': toggleLike(t.getAttribute('data-id'), false); return;
      case 'bookmark': toggleBookmark(t.getAttribute('data-id')); return;
      case 'share': sharePost(t.getAttribute('data-id')); return;
      case 'focus-comment': {
        var card = t.closest('[data-card]');
        var inp = card ? card.querySelector('.comment-form input') : null;
        if (inp) { inp.focus(); inp.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
        else if (!state.me) openAuth('signin');
        else if (state.me && !isActiveMember(state.me)) openPayModal();
        return;
      }
      case 'toggle-menu': {
        var id = t.getAttribute('data-id');
        state.menuOpenId = state.menuOpenId === id ? null : id;
        patchPostDom(id);
        return;
      }
      case 'open-post': {
        var pid = t.getAttribute('data-id');
        state.menuOpenId = null;
        if (state.postId === pid) { renderPostOverlay(); return; }
        go('#/post/' + encodeURIComponent(pid));
        return;
      }
      case 'close-post': {
        if (history.length > 1) history.back(); else go('#/home');
        return;
      }
      case 'delete-post': state.menuOpenId = null; deletePostFlow(t.getAttribute('data-id')); return;
      case 'report-post': state.menuOpenId = null; openReportModal('post', t.getAttribute('data-id')); return;
      case 'delete-comment': deleteComment(t.getAttribute('data-id'), t.getAttribute('data-post')); return;
      case 'slide': {
        var mediaEl = t.closest('.media');
        var track = mediaEl ? mediaEl.querySelector('.media-track') : null;
        if (!track) return;
        var dir = parseInt(t.getAttribute('data-dir'), 10) || 1;
        track.scrollBy({ left: dir * track.clientWidth, behavior: 'smooth' });
        return;
      }
      case 'follow': toggleFollow(t.getAttribute('data-id')); return;
      case 'edit-profile': openEditProfile(); return;
      case 'edit-mood': openMoodModal(); return;
      case 'mood-preset': saveMood(t.getAttribute('data-value')); return;
      case 'mood-clear': saveMood(''); return;
      case 'open-avatar': openAvatarModal(); return;
      case 'avatar-bg': if (state.avatarDraft) { state.avatarDraft.bg = t.getAttribute('data-value'); openAvatarModal(true); } return;
      case 'avatar-frame': if (state.avatarDraft) { state.avatarDraft.frame = t.getAttribute('data-value'); openAvatarModal(true); } return;
      case 'avatar-deco': {
        if (!state.avatarDraft) return;
        var dk = t.getAttribute('data-value');
        var arr = state.avatarDraft.deco;
        var ix = arr.indexOf(dk);
        if (ix !== -1) arr.splice(ix, 1);
        else if (arr.length >= 3) { toast('악세사리는 최대 3개까지 달 수 있어요.'); return; }
        else arr.push(dk);
        openAvatarModal(true);
        return;
      }
      case 'avatar-photo': pickAvatarPhoto(); return;
      case 'avatar-photo-remove': if (state.avatarDraft) { state.avatarDraft.avatarUrl = ''; openAvatarModal(true); } return;
      case 'avatar-save': saveAvatar(); return;
      case 'guestbook-delete': deleteGuestbookFlow(t.getAttribute('data-id')); return;
      case 'logout': logoutFlow(); return;
      case 'profile-tab': {
        var tab = t.getAttribute('data-tab');
        state.profileTab = tab;
        (async function () {
          if (tab === 'saved') await ensureSavedPosts();
          render();
        })();
        return;
      }
      case 'explore-brand': state.explore.brand = t.getAttribute('data-value'); render(); return;
      case 'explore-cat': state.explore.category = t.getAttribute('data-value'); render(); return;
      case 'explore-reset': state.explore = { query: '', brand: 'All', category: 'All' }; render(); return;
      case 'auth-tab': state.authError = ''; state.authInfo = ''; state.authMode = t.getAttribute('data-mode') === 'signup' ? 'signup' : 'signin'; rerenderAuthModal(); return;
      case 'demo-signin': demoSignIn(t.getAttribute('data-role')); return;
      case 'pay-plan': openPayModal(); return;
      case 'demo-pay': demoPay(); return;
      case 'draft-remove': removeDraftItem(t.getAttribute('data-kind'), parseInt(t.getAttribute('data-i'), 10)); return;
      case 'export-backup': exportBackup(); return;
      case 'import-backup': pickImportFile(); return;
      case 'admin-tab': state.admin.tab = t.getAttribute('data-tab'); render(); return;
      case 'admin-refresh': (async function () { await loadAdmin(); await reloadFeed(); render(); })(); return;
      case 'admin-approve': adminApproveFlow(t.getAttribute('data-id')); return;
      case 'admin-revoke': adminRevokeFlow(t.getAttribute('data-id')); return;
      case 'admin-ban': adminBanFlow(t.getAttribute('data-id')); return;
      case 'admin-unban': adminUnbanFlow(t.getAttribute('data-id')); return;
      case 'admin-delete-post': adminDeletePostFlow(t.getAttribute('data-id')); return;
      case 'admin-report-resolve': adminReportStatus(t.getAttribute('data-id'), 'resolved'); return;
      case 'admin-report-dismiss': adminReportStatus(t.getAttribute('data-id'), 'dismissed'); return;
      case 'admin-seed': adminSeedServer(t); return;
      case 'admin-reset-demo': adminResetDemo(); return;
      default: return;
    }
  }

  function onSubmit(e) {
    var form = e.target;
    if (!form) return;
    if (form.classList && form.classList.contains('comment-form')) {
      e.preventDefault();
      var cinput = form.querySelector('input[name="body"]');
      submitComment(form.getAttribute('data-post'), cinput);
      return;
    }
    if (!form.id) return;
    if (form.id === 'auth-form') { submitAuth(e); return; }
    if (form.id === 'create-form') { submitCreate(e); return; }
    if (form.id === 'edit-profile-form') { submitEditProfile(e); return; }
    if (form.id === 'report-form') { submitReport(e); return; }
    if (form.id === 'pay-claim-form') { submitClaim(e); return; }
    if (form.id === 'mood-form') { e.preventDefault(); var mEl = form.querySelector('[name="mood"]'); saveMood(mEl ? mEl.value : ''); return; }
    if (form.id === 'guestbook-form') { e.preventDefault(); submitGuestbook(form); return; }
    if (form.id === 'confirm-form') {
      e.preventDefault();
      var resolver = state.confirmResolver;
      if (!resolver) { closeModal(); return; }
      state.confirmResolver = null;
      var inp = document.getElementById('confirm-input');
      var val = inp ? inp.value : '';
      closeModal();
      resolver({ ok: true, value: val });
      return;
    }
  }

  var searchTimer = null;

  function onInput(e) {
    var t = e.target;
    if (!t || !t.id && !t.name) return;
    if (t.id === 'explore-search') {
      state.explore.query = t.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        var g = document.getElementById('explore-grid');
        if (g) g.innerHTML = renderExploreGrid();
      }, 120);
      return;
    }
    if (t.name === 'body' && t.closest && t.closest('.comment-form')) {
      var btn = t.closest('.comment-form').querySelector('button[type="submit"]');
      if (btn) btn.disabled = !t.value.trim();
    }
  }

  function bindEvents() {
    document.addEventListener('click', onClick);
    document.addEventListener('submit', onSubmit);
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (document.getElementById('modal-root').innerHTML) { closeModal(); return; }
        if (state.postId) { if (history.length > 1) history.back(); else go('#/home'); return; }
        if (state.menuOpenId) { var id = state.menuOpenId; state.menuOpenId = null; patchPostDom(id); }
      }
    });
    // 캐러셀 점 표시 (scroll 은 버블링하지 않아서 capture 로 잡음)
    document.addEventListener('scroll', function (e) {
      var track = e.target;
      if (!track || !track.classList || !track.classList.contains('media-track')) return;
      var w = track.clientWidth || 1;
      var idx = Math.round(track.scrollLeft / w);
      var media = track.closest('.media');
      var dots = media ? media.querySelectorAll('.media-dots span') : [];
      Array.prototype.forEach.call(dots, function (d, i) { d.classList.toggle('on', i === idx); });
    }, true);
    // 사진 두 번 누르면 좋아요
    document.addEventListener('dblclick', function (e) {
      var tgt = e.target;
      if (!tgt || tgt.tagName !== 'IMG') return;
      var card = tgt.closest('[data-card]');
      if (!card) return;
      var id = card.getAttribute('data-card');
      var post = findPost(id);
      if (!post || !state.me) return;
      if ((post.likes || []).indexOf(state.me.id) === -1) {
        var fl = card.querySelector('.heart-float');
        if (fl) { fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go'); setTimeout(function () { fl.classList.remove('go'); }, 820); }
        toggleLike(id, true);
      }
    });
    window.addEventListener('hashchange', function () { onRoute(); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && state.session) { /* 추후 동기화 자리 */ } });
    if (backend.onAuthChange) {
      backend.onAuthChange(function (ev) {
        if (ev === 'SIGNED_OUT') { /* logoutFlow 가 직접 처리 */ }
      });
    }
  }

  /* ------------------------------------------------------------------ boot */

  async function boot() {
    bindEvents();
    try { await backend.init(); } catch (e) { console.error(e); toast('저장 공간을 준비하지 못했어요.', 'err'); }
    await syncSession();
    await reloadFeed();
    await refreshAdminBadge();
    await onRoute();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
