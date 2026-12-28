// 瀏覽統計（獨立模組，刪掉 index.html 那一行就不再回報）
// 背景回報給後台：瀏覽 view／複製 copy／私訊 msg；失敗不影響客人
//   瀏覽：同一支手機 30 分鐘內算 1 次；直接打開 ?item= 連結（客服點購買內容）不算
//   複製：order.js 複製成功時發出 shop:copy 事件
//   私訊：按下「私訊客服」按鈕（不代表已送出）
// 管理員模式：用 ?staff=1 開過一次，這個瀏覽器就記住，都不計數；按「結束」恢復
(function () {
  const STAFF_KEY = 'shop_staff';
  const VIEW_KEY = 'shop_last_view';
  const VIEW_GAP = 30 * 60 * 1000;
  const q = new URLSearchParams(location.search);

  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function del(k) { try { localStorage.removeItem(k); } catch (e) {} }

  // 管理員模式
  if (q.get('staff') === '1') set(STAFF_KEY, '1');
  if (q.get('staff') === '0') del(STAFF_KEY);
  let staff = get(STAFF_KEY) === '1' || q.get('staff') === '1';   // 存不住的瀏覽器，這次照樣不計
  if (staff) showStaffBar();

  function send(type) {
    if (staff || typeof API_URL === 'undefined') return;
    const body = JSON.stringify({ type: type });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(API_URL, body)) return;
    } catch (e) {}
    try { fetch(API_URL, { method: 'POST', mode: 'no-cors', body: body, keepalive: true }).catch(function () {}); } catch (e) {}
  }

  // 瀏覽
  if (!q.get('item')) {
    const last = Number(get(VIEW_KEY)) || 0;
    const now = Date.now();
    if (now - last > VIEW_GAP) {
      set(VIEW_KEY, String(now));
      send('view');
    }
  }

  // 複製（order.js 發出）
  document.addEventListener('shop:copy', function () { send('copy'); });

  // 私訊：按下按鈕
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('#ordFb')) send('msg');
  }, true);

  function showStaffBar() {
    const bar = document.createElement('div');
    bar.style.cssText = 'position:sticky;top:0;z-index:50;display:flex;justify-content:center;align-items:center;gap:0.6rem;' +
      'padding:0.35rem 0.6rem;background:#455a64;color:#fff;font-size:0.85rem';
    bar.innerHTML = '<span>🔧 管理員模式（不計瀏覽統計）</span>';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '結束';
    btn.style.cssText = 'border:1px solid #fff;background:none;color:#fff;border-radius:0.4rem;padding:0.15rem 0.6rem;font-size:0.85rem';
    btn.onclick = function () {
      del(STAFF_KEY);
      staff = false;
      bar.remove();
    };
    bar.appendChild(btn);
    const put = function () { document.body.insertBefore(bar, document.body.firstChild); };
    if (document.body) put(); else document.addEventListener('DOMContentLoaded', put);
  }
})();
