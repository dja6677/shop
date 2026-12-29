// 有獎問答浮動按鈕（獨立模組，刪掉 index.html 那一行就整塊消失）
// 系統參數「問答網址」有填才顯示；右下角「🎁 有獎問答」，往下滑時縮成小圓「🎁」，停下來再展開
// 點了開新分頁（FB／Messenger 內建瀏覽器會直接換頁，按返回可回來）
(function () {
  document.addEventListener('shop:data', function (e) {
    const url = String((e.detail && e.detail.quizUrl) || '').trim();
    if (!/^https:\/\//.test(url) || document.getElementById('quizFab')) return;

    const st = document.createElement('style');
    st.textContent =
      '#quizFab { position: fixed; right: 14px; bottom: 18px; z-index: 40; display: flex; align-items: center; gap: 4px;' +
      ' height: 44px; padding: 0 16px; border-radius: 22px; background: #ff8a00; color: #fff; font-size: 15px; font-weight: bold;' +
      ' text-decoration: none; white-space: nowrap; overflow: hidden; box-shadow: 0 3px 10px rgba(0,0,0,.25); transition: padding .2s, width .2s; }' +
      '#quizFab .qf-ico { font-size: 18px; }' +
      '#quizFab.mini { width: 44px; padding: 0; justify-content: center; }' +
      '#quizFab.mini .qf-txt { display: none; }';
    document.head.appendChild(st);

    const a = document.createElement('a');
    a.id = 'quizFab';
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.innerHTML = '<span class="qf-ico">🎁</span><span class="qf-txt">有獎問答</span>';
    document.body.appendChild(a);

    // 往下滑縮小，停止 0.8 秒或往上滑就展開
    let lastY = window.scrollY, timer = 0;
    window.addEventListener('scroll', function () {
      const y = window.scrollY;
      if (y > lastY + 4) a.classList.add('mini');
      else if (y < lastY - 4) a.classList.remove('mini');
      lastY = y;
      clearTimeout(timer);
      timer = setTimeout(function () { a.classList.remove('mini'); }, 800);
    }, { passive: true });
  });
})();
