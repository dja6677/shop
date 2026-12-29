// 賣場前台：讀資料出口、下拉組合篩選、卡片、詳情、?item= 連結
// 「我要購買」在 order.js（獨立模組），透過 window.Shop 取用共用工具
'use strict';

// GAS 唯讀資料出口（正式部署 /exec；部署新版本時網址不變）
const API_URL = 'https://script.google.com/macros/s/AKfycbyX0rnQJLo3z6S1Di0suEQhWszspkb9aEWbJ47yfb_cvP5MUKo74dl2ERbhWQ_BxZJS/exec';
// 賣場正式網址：購買內容裡的商品連結一律用這個（本機測試產生的連結也正確）
const SITE_URL = 'https://dja6677.github.io/shop/';
const BATCH = 12;   // 卡片分批畫，避免縮圖多時卡住

const state = {
  products: [],        // 上架中的商品（含售完）
  categories: [],
  contact: '',
  listLoaded: false,
  filtered: [],
  rendered: 0,
  savedScroll: 0,
  current: null,       // 詳情頁目前的商品
  imgToken: 0,         // 換商品或離開詳情時丟棄舊的大圖請求
  viaLink: false       // 直接打開 ?item= 連結（客服從購買內容點進來）
};
const imgCache = {};

const $ = function (id) { return document.getElementById(id); };

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function api(params) {
  return fetch(API_URL + '?' + new URLSearchParams(params))
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(function () { t.style.display = 'none'; }, 3000);
}

function itemUrl(id) {
  return SITE_URL + '?item=' + encodeURIComponent(id);
}

// 只顯示一個畫面
function show(view) {
  ['loadingView', 'errorView', 'maintView', 'listView', 'detailView'].forEach(function (v) {
    $(v).hidden = v !== view;
  });
}

function showMaint(m) {
  $('maintEta').textContent = m && m.eta ? '預計恢復時間：' + m.eta : '';
  show('maintView');
}

// ===== 小工具 =====

// 尺碼比較：數字由小到大，非數字排後面
function sizeCompare(a, b) {
  const na = Number(a), nb = Number(b);
  const ia = a !== '' && isFinite(na), ib = b !== '' && isFinite(nb);
  if (ia && ib) return na - nb;
  if (ia) return -1;
  if (ib) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function uniq(list) {
  return list.filter(function (x, i) { return list.indexOf(x) === i; });
}

// 有庫存的尺碼（由小到大）
function stockSizes(p) {
  return uniq(p.variants.filter(function (v) { return v.qty > 0; }).map(function (v) { return v.size; })).sort(sizeCompare);
}

// 尺碼範圍：全是數字顯示「110-140」，否則用頓號列出
function sizeRange(sizes) {
  if (!sizes.length) return '';
  const allNum = sizes.every(function (s) { return isFinite(Number(s)); });
  if (!allNum) return sizes.join('、');
  return sizes.length === 1 ? sizes[0] : sizes[0] + '-' + sizes[sizes.length - 1];
}

function priceText(p) {
  if (!p.minPrice) return '';
  return '$' + p.minPrice + (p.samePrice ? '' : '起');
}

function catText(p) {
  return p.subName && p.subName !== '其他' ? p.subName : (p.mainName || '');
}

// 沒圖時的色塊：依貨號固定一個顏色
function placeholder(p, cls) {
  let h = 0;
  String(p.id).split('').forEach(function (ch) { h = (h * 31 + ch.charCodeAt(0)) % 360; });
  return '<span class="ph ' + (cls || '') + '" style="background:hsl(' + h + ' 30% 62%)">' + esc(catText(p) || '商品') + '</span>';
}

// ===== 列表 =====

function loadList() {
  show('loadingView');
  return api({ action: 'products' })
    .then(function (data) {
      if (data.maintenance && data.maintenance.on) return showMaint(data.maintenance);
      if (!data.ok) throw new Error(data.error || '讀取失敗');
      state.products = data.products || [];
      state.categories = data.categories || [];
      state.contact = data.contact || '';
      state.sizeNote = data.sizeNote || '';
      state.sizePreview = !!data.sizePreview;
      state.listLoaded = true;
      document.dispatchEvent(new CustomEvent('shop:data', { detail: data }));   // 給獨立模組（quiz.js）用，沒有模組也不影響
      buildFilters();
      applyFilter();
      show('listView');
    })
    .catch(function (err) {
      console.error(err);
      show('errorView');
    });
}

// ===== 找商品：全部｜按尺碼找｜按分類找（2026-12-26）=====
// 條件 state.f：size 一個尺碼；genders、ages（年齡段，只在按分類找）、mains、subs 可複選（空＝全部）
// 次類別只限制它自己的主類別：勾了「下著＞長褲」，下著只出長褲，其他勾選的主類別不受影響

const EMPTY_F = function () { return { size: '', genders: [], ages: [], mains: [], subs: [] }; };
state.tab = 'all';
state.f = EMPTY_F();
const AGES = ['小中童', '中大童', '大童'];
let sheet = null;   // 勾選視窗：{ mode: 'size'｜'cat', d: 草稿條件 }

function catName(code) {
  const c = state.categories.find(function (x) { return x.code === code; });
  return c ? c.name : code;
}

// 按尺碼找只看童裝：主類別「其他」（鞋、配件、帽子…）不列入（2026-12-26）
// 系統參數「按尺碼通知」有字時，只列已貼標（數量已盤點）的商品（2026-12-29）
function isClothes(p) { return p.mainName !== '其他' && (!state.sizeNote || p.labeled); }

function match(p, f) {
  if (f.size && !isClothes(p)) return false;
  if (f.size && !p.variants.some(function (v) { return v.size === f.size && v.qty > 0; })) return false;
  if (f.genders.length && f.genders.indexOf(p.gender) === -1 && p.gender !== '中性') return false;
  if (f.ages && f.ages.length && f.ages.indexOf(p.age) === -1) return false;
  if (f.mains.length && f.mains.indexOf(p.main) === -1) return false;
  const mySubs = f.subs.filter(function (s) { return subParent(s) === p.main; });
  if (mySubs.length && mySubs.indexOf(p.sub) === -1) return false;
  return true;
}
function subParent(code) {
  const c = state.categories.find(function (x) { return x.code === code; });
  return c ? c.parent : '';
}
function countOf(f) { return state.products.filter(function (p) { return match(p, f); }).length; }

// 尺碼按鈕：只列童裝（主類別不是「其他」）有庫存的尺碼，不分組，數字由小到大
function clothesSizes() {
  return uniq([].concat.apply([], state.products.filter(isClothes).map(stockSizes))).sort(sizeCompare);
}

function buildFilters() {
  drawSizePad();
  drawFind();
}

function drawSizePad() {
  // 系統參數「按尺碼預告」打勾：只顯示功能簡介（盤點中，暫不開放）
  if (state.sizePreview) {
    $('sizePad').innerHTML = '<div class="size-intro">' +
      '<div class="si-title">📏 按尺碼找<span class="si-tag">開發中</span></div>' +
      '<p>例如要找 <b>150、男童、上衣</b>：</p>' +
      '<p>選「150」→ 勾「男」「上衣」→ 全站符合的款式一次列出，不用一件一件點進去看有沒有這個尺碼。</p>' +
      '<p class="si-soon">目前正在盤點庫存，近期完工，敬請關注！</p>' +
      '<div class="si-btns"><button type="button" class="btn-main" data-go="cat">🗂 先用「按分類找」</button>' +
      '<button type="button" class="btn-sub" data-go="all">看全部商品</button></div></div>';
    return;
  }
  const f0 = EMPTY_F();
  const sizes = clothesSizes();
  if (!sizes.length) {   // 例如盤點初期還沒有已貼標的商品
    $('sizePad').innerHTML = (state.sizeNote ? '<div class="size-note">' + esc(state.sizeNote) + '</div>' : '') +
      '<div class="size-tip">目前沒有可依尺碼查詢的商品</div>';
    return;
  }
  $('sizePad').innerHTML = (state.sizeNote ? '<div class="size-note">' + esc(state.sizeNote) + '</div>' : '') +
    '<div class="size-tip">點尺碼，只看這個尺碼還有貨的童裝</div><div class="size-btns">' +
    sizes.map(function (s) {
      f0.size = s;
      return '<button type="button" data-size="' + esc(s) + '"' + (state.f.size === s ? ' class="on"' : '') + '>' +
        esc(s) + '<small>' + countOf(f0) + ' 款</small></button>';
    }).join('') + '</div>';
}

// 上方分頁、條件列、尺碼按鈕的顯示
function drawFind() {
  // 分類視窗開著時，上方先亮「按分類找」；按取消就回原分頁
  const showTab = (sheet && sheet.mode === 'cat') ? 'cat' : state.tab;
  document.querySelectorAll('#findTabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === showTab); });
  document.querySelector('#findTabs [data-tab="size"]').classList.toggle('soon', !!state.sizePreview);
  $('sizePad').hidden = state.tab !== 'size';
  $('sizePad').querySelectorAll('[data-size]').forEach(function (b) { b.classList.toggle('on', b.dataset.size === state.f.size); });
  const t = condText(state.f);
  $('condBar').hidden = !t;
  $('condText').textContent = t;
  if (window.Fav) window.Fav.draw(state.tab === 'fav', state.products);
}

function condText(f) {
  const parts = [];
  if (f.size) parts.push(f.size);
  if (f.genders.length) parts.push(f.genders.join('、'));
  if (f.ages && f.ages.length) parts.push(f.ages.join('、'));
  const cats = [];
  f.mains.forEach(function (m) {
    const subs = f.subs.filter(function (s) { return subParent(s) === m; });
    cats.push(subs.length ? subs.map(catName).join('、') : catName(m));
  });
  if (cats.length) parts.push(cats.join('、'));
  return parts.join('｜');
}

function applyFilter() {
  const f = state.f;
  // 收藏分頁：由 fav.js 挑出收藏的商品（最新收藏在前）
  const preview = state.tab === 'size' && state.sizePreview;   // 預告中：按尺碼分頁不列商品
  const list = preview ? [] : (state.tab === 'fav' && window.Fav) ? window.Fav.pick(state.products)
    : state.products.filter(function (p) {
      // 按尺碼分頁還沒選尺碼、又有「按尺碼通知」時：只列已貼標、有貨的童裝（不列全部）
      if (state.tab === 'size' && !f.size && state.sizeNote) return isClothes(p) && p.stock > 0;
      return match(p, f);
    });
  // 全部售完的排最後，其餘維持原順序（貨號由新到舊）
  state.filtered = list.filter(function (p) { return p.stock > 0; })
    .concat(list.filter(function (p) { return p.stock <= 0; }));
  $('countText').textContent = preview ? '' : '共 ' + state.filtered.length + ' 款';
  drawFind();
  state.rendered = 0;
  renderBatch();
}

function hasCond() {
  const f = state.f;
  return !!(f.size || f.genders.length || (f.ages && f.ages.length) || f.mains.length || f.subs.length);
}

function setTab(tab) {
  if (tab === 'all') {
    state.tab = 'all';
    state.f = EMPTY_F();
    applyFilter();
    return;
  }
  if (tab === 'size') {
    // 從分類切過來：清掉分類條件，等客人點尺碼
    if (state.tab !== 'size') { state.tab = 'size'; state.f = EMPTY_F(); applyFilter(); }
    window.scrollTo(0, 0);
    return;
  }
  if (tab === 'fav') {
    state.tab = 'fav';
    state.f = EMPTY_F();
    applyFilter();
    window.scrollTo(0, 0);
    return;
  }
  openSheet('cat');
}

function clearFilter() { setTab('all'); }

// ===== 勾選視窗 =====

function openSheet(mode, size) {
  const base = (mode === state.tab) ? state.f : EMPTY_F();
  const d = JSON.parse(JSON.stringify(base));
  if (mode === 'size') { d.size = size || d.size; d.subs = []; d.ages = []; }
  else d.size = '';
  sheet = { mode: mode, d: d };
  drawSheet();
  $('sheetMask').hidden = false;
  document.body.style.overflow = 'hidden';
  drawFind();
}

function closeSheet() {
  sheet = null;
  $('sheetMask').hidden = true;
  document.body.style.overflow = '';
  drawFind();
}

function chip(attr, value, text, on, disabled) {
  return '<button type="button" ' + attr + '="' + esc(value) + '"' + (on ? ' class="on"' : '') + (disabled ? ' disabled' : '') + '>' + esc(text) + '</button>';
}

function drawSheet() {
  const d = sheet.d, isSize = sheet.mode === 'size';
  // 只列有商品的類別；按尺碼找時只看這個尺碼有貨的
  const pool = state.products.filter(function (p) { return match(p, { size: d.size, genders: [], ages: [], mains: [], subs: [] }); });
  const mains = state.categories.filter(function (c) {
    return c.level === '主' && pool.some(function (p) { return p.main === c.code; });
  });
  const n = countOf(d);
  let h = '';
  h += '<div class="sheet-lbl">性別 <small>（不選＝全部；中性商品都會出現）</small></div><div class="chips">' +
    ['男', '女'].map(function (g) { return chip('data-g', g, g, d.genders.indexOf(g) !== -1); }).join('') + '</div>';
  if (!isSize) {
    // 年齡段：只列有商品的（2026-12-28）
    const ages = AGES.filter(function (a) { return pool.some(function (p) { return p.age === a; }); });
    if (ages.length) h += '<div class="sheet-lbl">年齡段 <small>（可複選，不選＝全部）</small></div><div class="chips">' +
      ages.map(function (a) { return chip('data-a', a, a, d.ages.indexOf(a) !== -1); }).join('') + '</div>';
  }
  h += '<div class="sheet-lbl">類別 <small>（可複選，不選＝全部）</small></div><div class="chips">' +
    mains.map(function (c) { return chip('data-m', c.code, c.name, d.mains.indexOf(c.code) !== -1); }).join('') + '</div>';
  if (!isSize) {
    d.mains.forEach(function (m) {
      const subs = state.categories.filter(function (c) {
        return c.level === '次' && c.parent === m && pool.some(function (p) { return p.sub === c.code; });
      });
      if (!subs.length) return;
      h += '<div class="sheet-lbl">' + esc(catName(m)) + ' 的次類別 <small>（不選＝全部）</small></div><div class="chips">' +
        subs.map(function (c) { return chip('data-s', c.code, c.name, d.subs.indexOf(c.code) !== -1); }).join('') + '</div>';
    });
  }
  $('sheetTitle').textContent = isSize ? d.size + ' 有 ' + countOf({ size: d.size, genders: [], ages: [], mains: [], subs: [] }) + ' 款，要再縮小範圍嗎？' : '按分類找';
  $('sheetBody').innerHTML = h;
  const go = $('sheetGo');
  go.disabled = n === 0;
  go.textContent = n === 0 ? '沒有符合的商品，請少勾一些' : isSize ? '看 ' + d.size + ' 的商品（' + n + ' 款）' : '搜尋（' + n + ' 款）';
}

function toggle(list, v) {
  const i = list.indexOf(v);
  if (i === -1) list.push(v); else list.splice(i, 1);
}

$('sheetBody').addEventListener('click', function (e) {
  const b = e.target.closest('button');
  if (!b || !sheet) return;
  const d = sheet.d;
  if (b.dataset.g) toggle(d.genders, b.dataset.g);
  else if (b.dataset.a) toggle(d.ages, b.dataset.a);
  else if (b.dataset.m) {
    toggle(d.mains, b.dataset.m);
    // 取消主類別時，一併取消它底下的次類別
    d.subs = d.subs.filter(function (s) { return d.mains.indexOf(subParent(s)) !== -1; });
  } else if (b.dataset.s) toggle(d.subs, b.dataset.s);
  else return;
  drawSheet();
});
$('sheetGo').onclick = function () {
  if (!sheet) return;
  state.tab = sheet.mode;
  state.f = sheet.d;
  closeSheet();
  applyFilter();
  window.scrollTo(0, 0);
};
$('sheetClose').onclick = closeSheet;
$('sheetMask').addEventListener('click', function (e) { if (e.target === $('sheetMask')) closeSheet(); });

$('findTabs').addEventListener('click', function (e) {
  const b = e.target.closest('[data-tab]');
  if (b) setTab(b.dataset.tab);
});
$('sizePad').addEventListener('click', function (e) {
  const g = e.target.closest('[data-go]');
  if (g) { setTab(g.dataset.go); return; }
  const b = e.target.closest('[data-size]');
  if (b) openSheet('size', b.dataset.size);
});
$('condEdit').onclick = function () { openSheet(state.tab === 'size' ? 'size' : 'cat'); };

function renderBatch() {
  const grid = $('productGrid');
  if (state.rendered === 0) {
    grid.innerHTML = '';
    if (!state.filtered.length) {
      if (state.tab === 'size' && state.sizePreview) return;   // 簡介已在上方
      if (state.tab === 'fav') {
        grid.innerHTML = '<div class="empty">' + (window.Fav.emptyText ? window.Fav.emptyText() : '還沒有收藏<br>點商品圖右上角的 ♡ 就能收藏') + '</div>';
        return;
      }
      const any = hasCond();
      grid.innerHTML = '<div class="empty">' + (any
        ? '找不到符合的商品，試試放寬條件<br><button type="button" class="btn-main" id="emptyClear">清除條件</button>'
        : '目前沒有商品，請稍後再來') + '</div>';
      const b = $('emptyClear');
      if (b) b.onclick = clearFilter;
      return;
    }
  }
  const end = Math.min(state.rendered + BATCH, state.filtered.length);
  const frag = document.createDocumentFragment();
  for (let i = state.rendered; i < end; i++) frag.appendChild(makeCard(state.filtered[i]));
  grid.appendChild(frag);
  state.rendered = end;
  if (state.rendered < state.filtered.length) setTimeout(renderBatch, 30);
}

function makeCard(p) {
  const size = state.f.size;
  const sold = p.stock <= 0;
  const left = size ? p.variants.filter(function (v) { return v.size === size; })
    .reduce(function (s, v) { return s + v.qty; }, 0) : 0;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'card' + (sold ? ' soldout' : '');
  b.dataset.id = p.id;
  b.innerHTML =
    '<span class="card-img">' +
      (p.thumb ? '<img src="' + p.thumb + '" alt="' + esc(p.name) + '" loading="lazy">' : placeholder(p)) +
      (sold ? '<span class="tag-soldout">已售完</span>' : '') +
      (window.Fav ? window.Fav.heart(p.id) : '') +
    '</span>' +
    '<span class="card-info">' +
      '<span class="card-name">' + esc(p.name || p.id) + '</span>' +
      '<span class="card-id">' + esc(p.id) + '</span>' +
      '<span class="card-meta">' + esc([p.gender, p.age, catText(p)].filter(Boolean).join('・')) + '</span>' +
      '<span class="card-size">' + (sold ? '已售完' : '尺碼 ' + esc(sizeRange(stockSizes(p)))) + '</span>' +
      (size && left > 0 ? '<span class="card-left">' + esc(size) + ' 剩 ' + left + ' 件</span>' : '') +
      // 價格列右側「選購」：整張卡片本來就能點，這顆只是讓客人知道點這裡買；售完不顯示
      '<span class="card-buyrow"><span class="card-price">' + esc(priceText(p)) + '</span>' +
        (sold ? '' : '<span class="card-buy">選購</span>') + '</span>' +
    '</span>';
  return b;
}

// ===== 詳情 =====

// 從列表點開：網址改成 ?item=貨號（重新整理會停在這件），手機返回鍵回到列表
function openFromList(p) {
  state.savedScroll = window.scrollY;
  history.pushState({ v: 'detail' }, '', '?item=' + encodeURIComponent(p.id));
  openDetail(p, false);
}

// viaLink：直接打開 ?item= 連結（客服點購買內容裡的連結）→ 不顯示購買區，改列各尺碼庫存供核對
function openDetail(p, viaLink) {
  state.current = p;
  state.viaLink = !!viaLink;
  $('backBtn').textContent = viaLink ? '← 看全部商品' : '← 返回';
  $('dBody').hidden = false;
  $('dMissing').hidden = true;
  $('dHeadId').textContent = p.id;
  $('dName').textContent = p.name || p.id;
  $('dPrice').textContent = priceText(p);
  $('dId').textContent = p.id;
  $('dGender').textContent = p.gender;
  $('dAge').textContent = p.age || '';
  $('dAgeRow').hidden = !p.age;
  $('dCat').textContent = [p.mainName, p.subName].filter(Boolean).join(' / ');
  $('dDesc').textContent = p.desc;

  const canBuy = !viaLink && p.listed && p.stock > 0;
  const status = !p.listed ? '此商品已下架' : p.stock <= 0 ? '此商品已售完' : '';
  $('dStatus').textContent = status;
  $('dStatus').hidden = !status;
  drawStockList(p, !canBuy);

  drawImages(p);
  if (window.Fav) window.Fav.detail(p);
  show('detailView');
  window.scrollTo(0, 0);

  const box = $('orderBox');
  if (window.Order) window.Order.open(p, canBuy);
  else box.hidden = true;
}

// 不能購買時（下架、售完）列出各尺碼庫存，方便客服核對
function drawStockList(p, visible) {
  const el = $('dStock');
  el.hidden = !visible || !p.variants.length;
  if (el.hidden) return;
  const colors = uniq(p.variants.map(function (v) { return v.color; }));
  el.innerHTML = colors.map(function (c) {
    return '<div><b>' + esc(c) + '</b>' + p.variants.filter(function (v) { return v.color === c; })
      .map(function (v) { return esc(v.size) + (v.qty > 0 ? ' 剩' + v.qty : ' 售完'); }).join('、') + '</div>';
  }).join('');
}

// ===== 圖片：左右滑動＋分批載入 =====
// 第 1 張先放縮圖、同時讀主圖；主圖讀完再依序讀副圖（一次一張，不搶網路）
// 客人先滑到哪一張，下一個就優先讀那一張；讀過的存在 imgCache，同次瀏覽不再讀

let gal = { ids: [], cur: 0, busy: false, failed: {}, token: 0 };

function drawImages(p) {
  const ids = [p.img].concat(p.imgs || []).filter(Boolean);
  const n = Math.max(ids.length, 1);
  const slides = $('dSlides');
  slides.innerHTML = (ids.length ? ids : ['']).map(function (id, i) {
    const ph = i === 0 ? placeholder(p, 'big') : '<span class="ph big blank"></span>';
    return '<div class="slide"><img alt="' + esc(p.name) + ' 圖' + (i + 1) + '" hidden>' + ph +
      '<div class="img-badge" hidden>' + (i === 0 ? '主圖' : '圖 ' + (i + 1) + ' ') + '載入中…</div></div>';
  }).join('');
  slides.scrollLeft = 0;
  document.querySelector('.gallery').classList.toggle('multi', n > 1);
  $('dDots').innerHTML = n > 1 ? ids.map(function (id, i) {
    return '<button type="button" data-i="' + i + '" aria-label="第 ' + (i + 1) + ' 張"></button>';
  }).join('') : '';
  $('dCount').hidden = n < 2;

  gal = { ids: ids, cur: 0, busy: false, failed: {}, token: ++state.imgToken };
  ids.forEach(function (id, i) {
    if (imgCache[id]) setSlide(i, imgCache[id], false);
    else if (i === 0 && p.thumb) setSlide(0, p.thumb, true);
    else setSlide(i, '', true);
  });
  if (!ids.length) setSlide(0, p.thumb || '', false);
  markCurrent();
  pump();
}

// 某一張的畫面：src 有值就顯示圖片；loading＝是否顯示「載入中」
function setSlide(i, src, loading) {
  const sl = $('dSlides').children[i];
  if (!sl) return;
  const img = sl.querySelector('img'), ph = sl.querySelector('.ph');
  if (src) img.src = src;
  img.hidden = !src;
  ph.hidden = !!src;
  sl.querySelector('.img-badge').hidden = !loading;
}

// 讀下一張：優先目前這張，其次依順序
function pump() {
  if (gal.busy || gal.token !== state.imgToken) return;
  const need = function (i) { return gal.ids[i] && !imgCache[gal.ids[i]] && (gal.failed[i] || 0) < 2; };   // 失敗自動再試一次
  let i = need(gal.cur) ? gal.cur : gal.ids.findIndex(function (id, k) { return need(k); });
  if (i < 0) return;
  const id = gal.ids[i], token = gal.token;
  gal.busy = true;
  api({ action: 'image', id: id })
    .then(function (res) {
      if (token !== state.imgToken) return;
      if (res && res.img) { imgCache[id] = res.img; setSlide(i, res.img, false); }
      else throw new Error('no image');
    })
    .catch(function () {
      if (token !== state.imgToken) return;
      gal.failed[i] = (gal.failed[i] || 0) + 1;
      const sl = $('dSlides').children[i];
      if (sl && gal.failed[i] >= 2) sl.querySelector('.img-badge').hidden = true;   // 兩次都讀不到：主圖保留縮圖，副圖留空
    })
    .then(function () {
      if (token !== state.imgToken) return;
      gal.busy = false;
      pump();
    });
}

function markCurrent() {
  const n = $('dSlides').children.length;
  $('dDots').querySelectorAll('button').forEach(function (b, i) { b.classList.toggle('on', i === gal.cur); });
  $('dCount').textContent = (gal.cur + 1) + ' / ' + n;
  $('dPrev').disabled = gal.cur <= 0;
  $('dNext').disabled = gal.cur >= n - 1;
}

function goSlide(i) {
  const slides = $('dSlides');
  slides.scrollTo({ left: i * slides.clientWidth, behavior: 'smooth' });
}

$('dSlides').addEventListener('scroll', function () {
  const slides = $('dSlides');
  const i = Math.round(slides.scrollLeft / (slides.clientWidth || 1));
  if (i === gal.cur) return;
  gal.cur = i;
  markCurrent();
  pump();
}, { passive: true });
$('dDots').onclick = function (e) {
  const b = e.target.closest('button');
  if (b) goSlide(Number(b.dataset.i));
};
$('dPrev').onclick = function () { goSlide(gal.cur - 1); };
$('dNext').onclick = function () { goSlide(gal.cur + 1); };

// 回到列表
function goList() {
  state.current = null;
  state.imgToken++;
  if (!state.listLoaded) return loadList();
  show('listView');
  window.scrollTo(0, state.savedScroll);
}

function backToList() {
  if (history.state && history.state.v === 'detail') {
    history.back();   // popstate 會回到列表
  } else {
    history.replaceState(null, '', location.pathname);
    goList();
  }
}

// ===== ?item= 連結 =====

function openFromLink(id) {
  show('loadingView');
  api({ action: 'item', id: id })
    .then(function (data) {
      if (data.maintenance && data.maintenance.on) return showMaint(data.maintenance);
      if (!data.ok) throw new Error(data.error || '讀取失敗');
      if (data.contact) state.contact = data.contact;
      if (!data.found) return showMissing('找不到商品 ' + id + '，可能已移除');
      openDetail(data.product, true);
    })
    .catch(function (err) {
      console.error(err);
      show('errorView');
    });
}

function showMissing(text) {
  $('dHeadId').textContent = '';
  $('dBody').hidden = true;
  $('dMissing').hidden = false;
  $('dMissingText').textContent = text;
  show('detailView');
}

// order.js 確認庫存後，用最新資料更新列表裡的那件商品
function updateProduct(p) {
  const i = state.products.findIndex(function (x) { return x.id === p.id; });
  if (i !== -1) state.products[i] = p;
  const j = state.filtered.findIndex(function (x) { return x.id === p.id; });
  if (j !== -1) state.filtered[j] = p;
  const old = $('productGrid').querySelector('.card[data-id="' + CSS.escape(p.id) + '"]');
  if (old) old.replaceWith(makeCard(p));
  if (state.current && state.current.id === p.id) state.current = p;
}

// 給 order.js 用的共用工具
window.Shop = {
  api: api,
  esc: esc,
  toast: toast,
  itemUrl: itemUrl,
  sizeCompare: sizeCompare,
  contact: function () { return state.contact; },
  updateProduct: updateProduct,
  tab: function () { return state.tab; },
  // 收藏分頁取消收藏後重畫列表（保留捲動位置）
  refresh: function () { const y = window.scrollY; applyFilter(); window.scrollTo(0, y); }
};

// ===== 事件與啟動 =====

$('clearBtn').onclick = clearFilter;
$('retryBtn').onclick = start;
$('backBtn').onclick = backToList;
$('dMissingBtn').onclick = backToList;
$('productGrid').onclick = function (e) {
  const card = e.target.closest('.card');
  if (!card) return;
  const p = state.products.find(function (x) { return x.id === card.dataset.id; });
  if (p) openFromList(p);
};

window.addEventListener('popstate', function () {
  const id = new URLSearchParams(location.search).get('item');
  if (!id) return goList();
  const p = state.products.find(function (x) { return x.id === id; });
  if (p) openDetail(p, false); else openFromLink(id);
});

function start() {
  const id = new URLSearchParams(location.search).get('item');
  if (id) openFromLink(id.trim());
  else loadList();
}

start();
