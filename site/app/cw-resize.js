/* Drag the line between chat and canvas to resize; width is remembered. */
(function () {
  var KEY = 'tahleel.cwLeft', L = null;
  try { L = parseFloat(localStorage.getItem(KEY)) || null; } catch (e) {}
  function apply() {
    var cw = document.querySelector('.cw'); if (!cw) return;
    var d = cw.querySelector(':scope > .cw-drag');
    if (!d) { d = document.createElement('div'); d.className = 'cw-drag'; d.title = 'Drag to resize'; cw.appendChild(d); }
    var w = cw.getBoundingClientRect().width;
    var px = L ? Math.max(300, Math.min(w - 360, L)) : null;
    if (px) { cw.classList.add('sized'); cw.style.setProperty('--cw-l', px + 'px'); }
    var c = cw.querySelector('.convo'); if (c) d.style.left = c.getBoundingClientRect().width + 'px';
  }
  document.addEventListener('mousedown', function (e) {
    if (!e.target.classList || !e.target.classList.contains('cw-drag')) return;
    e.preventDefault(); var cw = e.target.parentNode, x0 = cw.getBoundingClientRect().left; e.target.classList.add('on');
    function mv(ev) { L = ev.clientX - x0; apply(); }
    function up() { e.target.classList.remove('on'); document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); try { localStorage.setItem(KEY, L); } catch (er) {} }
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
  });
  document.addEventListener('dblclick', function (e) { if (e.target.classList && e.target.classList.contains('cw-drag')) { L = null; try { localStorage.removeItem(KEY); } catch (er) {} var cw = e.target.parentNode; cw.classList.remove('sized'); apply(); } });
  new MutationObserver(function () { requestAnimationFrame(apply); }).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('resize', apply);
})();
