// 收藏（獨立模組，2026-12-26）：卡片與詳情大圖右上角的愛心、上方「♥ 收藏」分頁
// 只存貨號在客人自己的瀏覽器（localStorage），不用登入；拿掉 index.html 的 <script src="fav.js"> 就整塊消失
// FB／Messenger／IG／LINE 內建瀏覽器關掉後常會清掉 → 收藏頁提醒改用 Chrome 或 Safari
'use strict';

(function () {
  const KEY = 'shop_favs';
  const $ = function (id) { return document.getElementById(id); };
  const inApp = /FBAN|FBAV|FB_IAB|FBIOS|Messenger|Instagram|Line\//i.test(navigator.userAgent);

  let ids = [];          // 收藏的貨號，最新收藏在前
  let canSave = true;    // 存不進瀏覽器時，只在這次瀏覽期間有效
  let gone = 0;          // 收藏了、但目前不在上架清單（下架或已移除）的件數
  let live = null;       // 目前上架清單的貨號 { id: true }；還沒讀到清單時是 null

  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (Array.isArray(raw)) ids = raw.filter(function (x) { return typeof x === 'string'; });
  } catch (e) { /* 讀不到就當沒有收藏 */ }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(ids)); canSave = true; }
    catch (e) { canSave = false; }
  }

  function has(id) { return ids.indexOf(id) !== -1; }

  function toggle(id) {
    if (has(id)) ids = ids.filter(function (x) { return x !== id; });
    else ids.unshift(id);
    save();
    const on = has(id);
    document.querySelectorAll('.fav-btn[data-fav="' + CSS.escape(id) + '"]').forEach(function (b) {
      b.classList.toggle('on', on);
      b.textContent = on ? '♥' : '♡';
      b.setAttribute('aria-label', on ? '取消收藏' : '收藏');
    });
    drawTab();
    window.Shop.toast(on ? '已加入收藏' : '已取消收藏');
    // 在收藏分頁取消收藏：重畫列表，這件就不見
    if (window.Shop.tab() === 'fav') window.Shop.refresh();
  }

  function heartHtml(id, tag) {
    const on = has(id);
    const e = window.Shop.esc;
    // 卡片本身是 <button>，裡面不能再放 button，所以卡片用 span
    return '<' + tag + ' class="fav-btn' + (on ? ' on' : '') + '" data-fav="' + e(id) + '"' +
      (tag === 'button' ? ' type="button"' : ' role="button"') +
      ' aria-label="' + (on ? '取消收藏' : '收藏') + '">' + (on ? '♥' : '♡') + '</' + tag + '>';
  }

  // 上方分頁加第四格「♥ 收藏 N」
  const tabs = $('findTabs');
  const tabBtn = document.createElement('button');
  tabBtn.type = 'button';
  tabBtn.dataset.tab = 'fav';
  tabs.appendChild(tabBtn);
  tabs.classList.add('four');

  function drawTab() {
    // 按鈕是直排（圖示在上），文字和件數包成同一塊才會在同一行
    // 數字只算前台看得到的（下架、已移除的不算）
    const n = live ? ids.filter(function (id) { return live[id]; }).length : ids.length;
    tabBtn.innerHTML = '<span class="ico fav-ico">♥</span><span>收藏' + (n ? ' <span class="fav-n">' + n + '</span>' : '') + '</span>';
    if (typeof fitTabs === 'function') fitTabs();
  }
  drawTab();

  // 4 格塞不下時（Messenger、手機字體放大）一起縮字，直到每格都放得下
  function fitTabs() {
    const btns = tabs.querySelectorAll('button');
    let fs = 1;
    tabs.style.setProperty('--fs', fs);
    const over = function () {
      for (let i = 0; i < btns.length; i++) if (btns[i].scrollWidth > btns[i].clientWidth + 1) return true;
      return false;
    };
    while (fs > 0.6 && over()) { fs -= 0.05; tabs.style.setProperty('--fs', fs.toFixed(2)); }
  }
  fitTabs();
  // 一開始列表還沒顯示（寬度 0），所以用 ResizeObserver：顯示出來、轉向時再算一次
  if (window.ResizeObserver) new ResizeObserver(function () { fitTabs(); }).observe(tabs);
  else window.addEventListener('resize', fitTabs);

  // 收藏分頁上方的提醒（下架件數、內建瀏覽器）
  const note = document.createElement('div');
  note.className = 'fav-note';
  note.id = 'favNote';
  note.hidden = true;
  document.querySelector('#listView .filter-bar').appendChild(note);

  // 詳情大圖右上角的愛心
  const dHeart = document.createElement('div');
  document.querySelector('#detailView .gallery').appendChild(dHeart);

  // 卡片上的愛心：先攔下，不要打開商品
  $('productGrid').addEventListener('click', function (e) {
    const b = e.target.closest('.fav-btn');
    if (!b) return;
    e.stopPropagation();
    e.preventDefault();
    toggle(b.dataset.fav);
  }, true);
  dHeart.addEventListener('click', function (e) {
    const b = e.target.closest('.fav-btn');
    if (b) toggle(b.dataset.fav);
  });

  window.Fav = {
    heart: function (id) { return heartHtml(id, 'span'); },
    detail: function (p) { dHeart.innerHTML = heartHtml(p.id, 'button'); },
    // 挑出收藏且還在上架清單的商品，照收藏先後（最新在前）
    pick: function (products) {
      const map = {};
      products.forEach(function (p) { map[p.id] = p; });
      const list = ids.map(function (id) { return map[id]; }).filter(Boolean);
      gone = ids.length - list.length;
      return list;
    },
    // 列表每次重畫都會呼叫：更新上架清單、分頁數字、收藏頁上方提醒
    draw: function (onFav, products) {
      if (products && products.length) {
        live = {};
        products.forEach(function (p) { live[p.id] = true; });
        gone = ids.filter(function (id) { return !live[id]; }).length;
        drawTab();
      }
      const msgs = [];
      if (onFav && gone > 0) msgs.push('有 ' + gone + ' 件收藏的商品已下架或移除，暫時看不到 <button type="button" class="fav-clean" id="favClean">移除</button>');
      if (onFav && (inApp || !canSave)) msgs.push('⚠️ 這個瀏覽器關掉後收藏可能會不見，想長期保存請用 Chrome 或 Safari 開啟');
      note.innerHTML = msgs.join('<br>');
      note.hidden = !msgs.length;
      const b = $('favClean');
      if (b) b.onclick = function () {
        // 只移除目前看不到的；重新上架的商品客人要再收藏一次
        ids = ids.filter(function (id) { return live && live[id]; });
        save();
        window.Shop.toast('已移除看不到的收藏');
        window.Shop.refresh();
      };
    },
    // 收藏頁沒有商品可顯示時的文字
    emptyText: function () {
      return gone > 0 ? '收藏的商品目前都看不到<br>（已下架或移除）' : '還沒有收藏<br>點商品圖右上角的 ♡ 就能收藏';
    }
  };
})();
