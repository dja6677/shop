// 我要購買＋兩步驟下單（獨立模組）
// 拿掉方式：刪掉本檔，以及 index.html 的 <script src="order.js">；購買區就整塊不顯示
// 流程：點顏色 → 複選尺碼（顯示剩幾件，售完不可選）→ − ＋ 調數量（最多到庫存數）
//       → ①複製內容（複製前再向後台確認一次庫存）→ ②私訊客服
(function () {
  'use strict';
  const S = window.Shop;
  const esc = S.esc;
  const DEFAULT_CONTACT = 'https://m.me/Profect.two';
  const box = document.getElementById('orderBox');

  let item = null;     // 目前的商品
  let color = '';      // 目前顯示尺碼的顏色
  let picks = {};      // { '顏色|尺碼': 數量 }

  // 外框只建一次（備註輸入框不會因重畫而清空）
  box.innerHTML =
    '<div class="order-title">我要購買</div>' +
    '<div class="spec-label">顏色</div>' +
    '<div class="chips" id="ordColors"></div>' +
    '<div id="ordSizes"></div>' +
    '<div id="ordList"></div>' +
    '<label class="order-note">備註（選填）<input id="ordNote" type="text" maxlength="50" placeholder="其他需求"></label>' +
    '<div class="order-step">' +
      '<h3><span>1</span>複製購買內容</h3>' +
      '<pre class="order-text" id="ordText"></pre>' +
      '<button class="order-btn order-copy" id="ordCopy" type="button">複製內容</button>' +
      '<div class="order-msg" id="ordMsg" role="status"></div>' +
    '</div>' +
    '<div class="order-step">' +
      '<h3><span>2</span>私訊給 FB 客服</h3>' +
      '<p>請將複製的內容私訊給 FB 客服，<b>傳送即完成下單</b>（客服確認庫存後回覆）。</p>' +
      '<a class="order-btn order-fb" id="ordFb" href="' + DEFAULT_CONTACT + '">私訊客服</a>' +
    '</div>';
  const $ = function (id) { return document.getElementById(id); };

  // ===== 資料小工具 =====

  function colors() {
    const list = item.variants.map(function (v) { return v.color; });
    return list.filter(function (x, i) { return list.indexOf(x) === i; });
  }
  function variant(c, s) {
    return item.variants.find(function (v) { return v.color === c && v.size === s; });
  }
  function colorStock(c) {
    return item.variants.filter(function (v) { return v.color === c; }).reduce(function (n, v) { return n + v.qty; }, 0);
  }
  // 已選清單，依商品規格順序
  function lines() {
    return item.variants
      .filter(function (v) { return picks[v.color + '|' + v.size]; })
      .map(function (v) { return { color: v.color, size: v.size, price: v.price, qty: v.qty, n: picks[v.color + '|' + v.size] }; });
  }

  // ===== 畫面 =====

  function open(p, canBuy) {
    item = p;
    picks = {};
    box.hidden = !canBuy;
    if (!canBuy) return;
    color = colors().find(function (c) { return colorStock(c) > 0; }) || colors()[0];
    $('ordNote').value = '';
    $('ordMsg').textContent = '';
    $('ordFb').href = S.contact() || DEFAULT_CONTACT;
    draw();
  }

  function draw() {
    const cs = colors();
    $('ordColors').innerHTML = cs.map(function (c) {
      const n = lines().filter(function (l) { return l.color === c; }).length;
      const sold = colorStock(c) <= 0;
      return '<button type="button" class="chip' + (c === color ? ' on' : '') + '" data-color="' + esc(c) + '"' + (sold ? ' disabled' : '') + '>' +
        '<span class="sz">' + esc(c) + '</span>' + (sold ? '<small>售完</small>' : '') +
        (n ? '<span class="badge">' + n + '</span>' : '') + '</button>';
    }).join('');

    const vs = item.variants.filter(function (v) { return v.color === color; });
    $('ordSizes').innerHTML = '<div class="spec-label">' + esc(color) + ' 的尺碼（可複選）</div><div class="chips">' +
      vs.map(function (v) {
        const k = v.color + '|' + v.size;
        return '<button type="button" class="chip' + (picks[k] ? ' on' : '') + '" data-size="' + esc(v.size) + '"' + (v.qty < 1 ? ' disabled' : '') + '>' +
          '<span class="sz">' + esc(v.size) + '</span><small>' + (v.qty < 1 ? '售完' : '剩 ' + v.qty) + '</small></button>';
      }).join('') + '</div>';

    const ls = lines();
    $('ordList').innerHTML = ls.length
      ? '<div class="spec-label">已選</div>' + ls.map(function (l) {
          const k = esc(l.color + '|' + l.size);
          return '<div class="pick-row"><div>' + esc(l.color) + ' ' + esc(l.size) + '</div>' +
            '<div class="step"><button type="button" data-dec="' + k + '" aria-label="減少">−</button><span>' + l.n + '</span>' +
            '<button type="button" data-inc="' + k + '" aria-label="增加"' + (l.n >= l.qty ? ' disabled' : '') + '>＋</button></div>' +
            '<div class="pick-sub">$' + l.price * l.n + '</div></div>';
        }).join('') +
        '<div class="pick-total">合計 ' + total(ls).n + ' 件　$' + total(ls).sum + '</div>'
      : '<p class="pick-hint">請點選尺碼</p>';

    $('ordText').textContent = text();
  }

  function total(ls) {
    return ls.reduce(function (t, l) { t.n += l.n; t.sum += l.n * l.price; return t; }, { n: 0, sum: 0 });
  }

  // 購買內容
  function text() {
    const ls = lines();
    if (!ls.length) return '（請先選顏色與尺碼）';
    const t = total(ls);
    const note = $('ordNote').value.trim();
    return ['【購買】貨號 ' + item.id + '　' + item.name]
      .concat(ls.map(function (l) { return l.color + ' ' + l.size + ' ×' + l.n + '　$' + l.price * l.n; }))
      .concat(['合計 ' + t.n + ' 件 $' + t.sum])
      .concat(note ? ['備註：' + note] : [])
      .concat(['實際庫存以客服確認為準', S.itemUrl(item.id)])
      .join('\n');
  }

  // ===== 複製（先確認庫存）=====

  // 用最新資料檢查已選數量；有問題回傳要給客人看的訊息，沒問題回傳 ''
  function verify(res) {
    if (!res || !res.ok) throw new Error('讀取失敗');
    if (res.maintenance && res.maintenance.on) return '賣場維護中，請稍後再試';
    if (!res.found || !res.product.listed) return '此商品已下架';
    const fresh = res.product;
    const short = lines().filter(function (l) {
      const v = fresh.variants.find(function (x) { return x.color === l.color && x.size === l.size; });
      return !v || v.qty < l.n;
    }).map(function (l) {
      const v = fresh.variants.find(function (x) { return x.color === l.color && x.size === l.size; });
      const q = v ? v.qty : 0;
      return l.color + ' ' + l.size + (q ? ' 只剩 ' + q + ' 件' : ' 剛售完');
    });
    return short.length ? '庫存剛有變動：' + short.join('、') + '。已幫您調整，請確認後再按「複製內容」' : '';
  }

  // 套用最新庫存：超過的數量調降，售完的移除
  function applyFresh(fresh) {
    item = fresh;
    S.updateProduct(fresh);
    Object.keys(picks).forEach(function (k) {
      const parts = k.split('|');
      const v = variant(parts[0], parts[1]);
      const q = v ? v.qty : 0;
      if (q < 1) delete picks[k];
      else if (picks[k] > q) picks[k] = q;
    });
    if (colorStock(color) <= 0) color = colors().find(function (c) { return colorStock(c) > 0; }) || color;
    draw();
  }

  function legacyCopy(t) {
    const ta = document.createElement('textarea');
    ta.value = t;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    return ok;
  }

  async function copy() {
    const msg = $('ordMsg'), btn = $('ordCopy');
    if (!lines().length) { msg.textContent = '請先選尺碼'; return; }
    btn.disabled = true;
    msg.textContent = '確認庫存中…';

    // 確認庫存；通過才產生文字，不通過丟出 { stock: 訊息 }
    const check = S.api({ action: 'item', id: item.id }).then(function (res) {
      const problem = verify(res);
      if (problem) { const e = new Error(problem); e.stock = true; e.res = res; throw e; }
      applyFresh(res.product);
      return text();
    });

    let copied = false;
    try {
      // iPhone 需要在按下的當下就開始複製：把「確認庫存」包進 ClipboardItem，確認完才寫入
      if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/plain': check.then(function (t) { return new Blob([t], { type: 'text/plain' }); })
        })]);
      } else {
        await navigator.clipboard.writeText(await check);
      }
      copied = true;
    } catch (e) {
      // 先分辨是庫存或網路問題，還是單純複製被擋
      try {
        await check;
      } catch (e2) {
        btn.disabled = false;
        if (e2.stock) {
          if (e2.res && e2.res.found && e2.res.product) applyFresh(e2.res.product);
          msg.textContent = e2.message;
        } else {
          msg.textContent = '確認庫存失敗，請檢查網路後再試一次';
        }
        return;
      }
      try { await navigator.clipboard.writeText(text()); copied = true; } catch (e3) { copied = legacyCopy(text()); }
    }
    btn.disabled = false;
    if (copied) document.dispatchEvent(new CustomEvent('shop:copy'));   // 瀏覽統計（stat.js）用，沒有那個模組也不影響
    msg.textContent = copied ? '已複製 ✓ 請按下方「私訊客服」' : '無法自動複製：請長按上方內容，全選後複製';
  }

  // ===== 事件 =====

  box.addEventListener('click', function (e) {
    const b = e.target.closest('button');
    if (!b || !item) return;
    if (b.id === 'ordCopy') return copy();
    if (b.dataset.color !== undefined) color = b.dataset.color;
    else if (b.dataset.size !== undefined) {
      const k = color + '|' + b.dataset.size;
      if (picks[k]) delete picks[k]; else picks[k] = 1;
    } else if (b.dataset.inc) {
      const parts = b.dataset.inc.split('|');
      const v = variant(parts[0], parts[1]);
      if (v && picks[b.dataset.inc] < v.qty) picks[b.dataset.inc]++;
    } else if (b.dataset.dec) {
      if (picks[b.dataset.dec] > 1) picks[b.dataset.dec]--; else delete picks[b.dataset.dec];
    } else return;
    $('ordMsg').textContent = '';
    draw();
  });
  $('ordNote').addEventListener('input', function () { $('ordText').textContent = text(); });

  window.Order = { open: open };
})();
