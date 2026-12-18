'use strict';
/* SCMC 首页自动刷新：每 1 分钟重新加载一次，保证公告/内容是最新的
 * 正在填账号表单或公告没关时跳过这一轮，等下一轮再刷 */
(function (w, d) {
  var INTERVAL = 60 * 1000;
  function busy() {
    var acct = d.getElementById('acct');
    if (acct && acct.classList.contains('open')) return true;
    if (d.getElementById('anmMask')) return true;
    var el = d.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return true;
    return false;
  }
  setInterval(function () {
    if (busy()) return;
    w.location.reload();
  }, INTERVAL);
})(window, document);