/* Optional Google sign-in. Signed out, the app works as before and keeps work in this browser.
   Signed in, every piece of work is also saved to the account (Supabase table public.projects). */
(function () {
  var TA = window.TA, esc = window.TC.esc;
  var URL_ = 'https://wdraraherctowejupcpr.supabase.co';
  var KEY_ = 'sb_publishable_zwtmgSnX8oYhcS71Lq8A4w_jLe4U2oY';
  var LIB = '/assets/vendor/supabase-2.120.0.js';
  var sb = null, user = null, menu = false, status = '', sent = {}, timer = null;

  function load(cb) {
    if (window.supabase) return cb();
    var s = document.createElement('script'); s.src = LIB; s.onload = cb;
    s.onerror = function () { status = 'Sign-in is not reachable right now.'; paint(); };
    document.head.appendChild(s);
  }

  // Whole session, data included, without what only makes sense while the page is open.
  function pack(s) {
    try {
      var o = JSON.parse(JSON.stringify(s));
      o.upload = null; o.busy = '';
      return o;
    } catch (e) { return null; }
  }
  function settle(o) {
    o.busy = ''; o.upload = null;
    (o.constructs || []).forEach(function (c) { c.busy = false; });
    if (o.review) o.review.loading = '';
    return o;
  }

  function push() {
    if (!sb || !user) return;
    var rows = [];
    TA.sessions().forEach(function (s) {
      if (s.isDemo || !s.id) return;
      var o = pack(s); if (!o) return;
      var str = JSON.stringify(o);
      if (sent[s.id] === str) return;
      rows.push({ sid: String(s.id), title: (s.name || s.objective || 'Untitled').slice(0, 200), state: o, _str: str });
    });
    if (!rows.length) return;
    status = 'Saving…'; paint();
    var body = rows.map(function (r) { return { user_id: user.id, sid: r.sid, title: r.title, state: r.state }; });
    sb.from('projects').upsert(body, { onConflict: 'user_id,sid' }).then(function (res) {
      if (res.error) { status = 'Could not save. Will retry.'; if (window.console) console.warn('Tahleel save:', res.error.message); }
      else { rows.forEach(function (r) { sent[r.sid] = r._str; }); status = 'Saved'; }
      paint();
    });
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(push, 1500); }

  // First sign-in on this device: bring the account's work in, then save what is only here.
  function pull() {
    sb.from('projects').select('sid,state,updated_at').order('updated_at', { ascending: false }).then(function (res) {
      if (res.error) { status = 'Could not load your saved work.'; paint(); return; }
      var local = TA.sessions(), have = {};
      local.forEach(function (s) { have[String(s.id)] = true; });
      var add = [];
      (res.data || []).forEach(function (r) {
        if (have[r.sid] || !r.state) return;
        var o = settle(r.state); o.id = o.id || r.sid;
        sent[r.sid] = JSON.stringify(pack(o));
        add.push(o);
      });
      if (add.length) { TA.setSessions(local.concat(add)); TA.save(); }
      TA.render(); push();
    });
  }

  function signIn() {
    load(function () {
      init();
      sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/app/' } });
    });
  }
  function signOut() { menu = false; sb.auth.signOut().then(function () { user = null; sent = {}; status = ''; TA.render(); }); }

  function init() {
    if (sb || !window.supabase) return;
    sb = window.supabase.createClient(URL_, KEY_, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });
    sb.auth.onAuthStateChange(function (ev, session) {
      var was = user && user.id;
      user = session ? session.user : null;
      if (user && user.id !== was) pull(); else paint();
    });
  }

  function initial(u) {
    var n = (u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || u.email || '?';
    return n.trim().charAt(0).toUpperCase();
  }
  function paint() {
    var rail = document.getElementById('rail'); if (!rail) return;
    var el = rail.querySelector('.acct');
    if (!el) { el = document.createElement('div'); el.className = 'acct'; rail.appendChild(el); }
    if (!user) {
      el.innerHTML = '<button type="button" class="rail-btn" data-act="a-in" title="Sign in to save" aria-label="Sign in to save">' + window.TI.ic('lock') + '</button>';
      return;
    }
    var pic = user.user_metadata && user.user_metadata.avatar_url;
    el.innerHTML = '<button type="button" class="rail-btn av" data-act="a-menu" title="' + esc(user.email || '') + '" aria-label="Account" aria-expanded="' + menu + '">' +
      (pic ? '<img src="' + esc(pic) + '" alt="" referrerpolicy="no-referrer">' : '<span>' + esc(initial(user)) + '</span>') + '</button>' +
      (menu ? '<div class="amenu"><div class="am-e">' + esc(user.email || '') + '</div><div class="am-s">' + esc(status || 'Your work is saved to this account') + '</div>' +
        '<button type="button" class="am-b" data-act="a-out">Sign out</button></div>' : '');
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-act^="a-"]');
    if (!b) { if (menu && !(e.target.closest && e.target.closest('.amenu'))) { menu = false; paint(); } return; }
    var a = b.getAttribute('data-act');
    if (a === 'a-in') signIn();
    else if (a === 'a-menu') { menu = !menu; paint(); }
    else if (a === 'a-out') signOut();
  });

  var render = TA.render;
  TA.render = function () { render.apply(this, arguments); paint(); };
  var save = TA.save;
  TA.save = function () { save.apply(this, arguments); if (user) schedule(); };

  // Load the library straight away only if a session exists or Google just sent the user back.
  var back = /[?&#](code|access_token)=/.test(location.href);
  var had = false;
  try { for (var i = 0; i < localStorage.length; i++) if (/^sb-.*-auth-token/.test(localStorage.key(i))) had = true; } catch (e) {}
  if (back || had) load(init);
  document.addEventListener('DOMContentLoaded', paint);
  TA.auth = { user: function () { return user; } };
})();
