/* Itemwise website layer: sign-in, sync storage and receipt reading, using the same
   window.claude.use('user'|'db'|'sample') calls the app already makes. */
(function () {
  if (window.claude && window.claude.use) return;           // inside Claude: nothing to do
  const cfg = window.ITEMWISE_CONFIG || {};
  const MEDIA = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let sb = null, session = null, resolveReady, hh = { role: 'none', unavailable: true }, dataUid = null; const ready = new Promise(r => (resolveReady = r));

  function overlay(html) {
    let o = document.getElementById('iw-auth');
    if (!o) {
      o = document.createElement('div'); o.id = 'iw-auth';
      o.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#0f1419;color:#e8ecf1;display:flex;align-items:center;justify-content:center;padding:24px;font-family:Inter,system-ui,sans-serif;overflow:auto';
      document.body.appendChild(o);
    }
    o.innerHTML = '<div style="width:100%;max-width:340px">' + html + '</div>'; return o;
  }
  const inp = 'width:100%;box-sizing:border-box;padding:12px;margin:6px 0;border-radius:8px;border:1px solid #3a4452;background:#1a212b;color:#e8ecf1;font-size:16px';
  const btn = 'width:100%;padding:12px;margin:8px 0;border-radius:8px;border:0;background:#4f8cff;color:#fff;font-size:16px;font-weight:600;cursor:pointer';
  const link = 'background:none;border:0;color:#8fb4ff;cursor:pointer;font-size:14px;padding:6px 0;text-decoration:underline';

  const here = () => location.origin + location.pathname;
  function showAuth(mode, msg, resendFor) {
    const sign = mode === 'in';
    const o = overlay(
      '<h1 style="font-size:24px;margin:0 0 4px">Itemwise</h1>' +
      '<p style="margin:0 0 14px;color:#9aa6b5">' + (sign ? 'Sign in to your budget.' : 'Create your account.') + '</p>' +
      (msg ? '<p role="status" style="background:#26303d;padding:10px;border-radius:8px">' + esc(msg) + '</p>' : '') +
      '<input id="iw-em" type="email" autocomplete="email" placeholder="Email" style="' + inp + '">' +
      '<input id="iw-pw" type="password" autocomplete="' + (sign ? 'current-password' : 'new-password') + '" placeholder="Password' + (sign ? '' : ' (at least 10 characters)') + '" style="' + inp + '">' +
      '<button id="iw-go" style="' + btn + '">' + (sign ? 'Sign in' : 'Create account') + '</button>' +
      '<div><button id="iw-sw" style="' + link + '">' + (sign ? 'New here? Create an account' : 'Have an account? Sign in') + '</button></div>' +
      (resendFor ? '<div><button id="iw-rs" style="' + btn + '">Resend confirmation email</button></div>' : '') +
      (sign ? '<div><button id="iw-fp" style="' + link + '">Forgot password</button></div>' : ''));
    const em = o.querySelector('#iw-em'), pw = o.querySelector('#iw-pw');
    const go = async () => {
      const email = em.value.trim(), password = pw.value;
      if (!email || !password) return showAuth(mode, 'Enter your email and password.');
      if (!sign && password.length < 10) return showAuth(mode, 'Use at least 10 characters for your password.');
      o.querySelector('#iw-go').disabled = true;
      const r = sign ? await sb.auth.signInWithPassword({ email, password }) : await sb.auth.signUp({ email, password, options: { emailRedirectTo: here() } });
      if (r.error) {
        if (sign && (r.error.code === 'email_not_confirmed' || /not confirmed/i.test(r.error.message || ''))) return showAuth('in', 'Your email is not confirmed yet. Use the newest email from us, or send a new one.', email);
        return showAuth(mode, sign ? 'That email and password did not match.' : r.error.message);
      }
      if (!sign && !r.data.session) return showAuth('in', 'Account created. Check your email to confirm it, then sign in.');
    };
    o.querySelector('#iw-go').onclick = go;
    pw.onkeydown = e => { if (e.key === 'Enter') go(); };
    o.querySelector('#iw-sw').onclick = () => showAuth(sign ? 'up' : 'in');
    const rs = o.querySelector('#iw-rs');
    if (rs) rs.onclick = async () => {
      const r = await sb.auth.resend({ type: 'signup', email: resendFor, options: { emailRedirectTo: here() } });
      showAuth('in', r.error ? 'Could not send it just now. Wait a minute and try again.' : 'Sent. Open the newest email (check spam) and click its link.');
    };
    const fp = o.querySelector('#iw-fp');
    if (fp) fp.onclick = async () => {
      const email = em.value.trim(); if (!email) return showAuth('in', 'Type your email first, then tap Forgot password.');
      await sb.auth.resetPasswordForEmail(email, { redirectTo: here() });
      showAuth('in', 'If that email has an account, a reset link is on its way.');
    };
  }

  function showReset() {
    const o = overlay('<h1 style="font-size:22px;margin:0 0 10px">Choose a new password</h1>' +
      '<input id="iw-np" type="password" autocomplete="new-password" placeholder="New password (10+ characters)" style="' + inp + '">' +
      '<button id="iw-sv" style="' + btn + '">Save password</button>');
    o.querySelector('#iw-sv').onclick = async () => {
      const p = o.querySelector('#iw-np').value;
      if (p.length < 10) return;
      const r = await sb.auth.updateUser({ password: p });
      if (r.error) return showAuth('in', r.error.message);
      done(session);
    };
  }

  function chip() {
    if (document.getElementById('iw-chip') || !session) return;
    const d = document.createElement('div'); d.id = 'iw-chip';
    d.style.cssText = 'text-align:center;font-size:12px;color:#8a95a5;padding:18px 12px calc(18px + env(safe-area-inset-bottom,0px))';
    d.innerHTML = esc(session.user.email || '') + ' · <button id="iw-rf" style="' + link + ';font-size:12px">Refresh</button>' + (hh.unavailable ? '' : ' · <button id="iw-hhb" style="' + link + ';font-size:12px">' + (hh.role === 'member' ? 'Shared budget' : 'Household') + '</button>') + ' · <button id="iw-how" style="' + link + ';font-size:12px">How it works</button> · <button id="iw-out" style="' + link + ';font-size:12px">Sign out</button>';
    d.querySelector('#iw-how').onclick = () => walkthrough(true);
    d.querySelector('#iw-rf').onclick = refreshNow;
    const hb = d.querySelector('#iw-hhb'); if (hb) hb.onclick = () => showHousehold();
    d.querySelector('#iw-out').onclick = async () => {
      if (!confirm('Sign out? Anything not yet synced on this device will be removed from it.')) return;
      await sb.auth.signOut();
      try { Object.keys(localStorage).filter(k => k.indexOf('itemwise.') === 0).forEach(k => localStorage.removeItem(k)); } catch (e) {}
      location.reload();
    };
    document.body.appendChild(d);
  }


  /* ---- first-run walkthrough: a short bottom sheet that opens each tab in turn ---- */
  const STEPS = [
    { tab: 'overview', t: 'Overview: your whole picture', b: 'Add your bank, savings, investment and debt balances under Accounts. Then Overview shows net worth and money available. Tap Customize to choose and reorder what it shows.' },
    { tab: 'budgets', t: 'Budgets: start here', b: 'Tap “Show income lines” and add what you earn, then give each category a planned amount. When income minus plans is $0, every dollar has a job.' },
    { tab: 'import', t: 'Import: bring in charges', b: 'Download a CSV from your bank’s website and add it here. Importing the same file twice adds nothing.' },
    { tab: 'review', t: 'Review: decide what’s unclear', b: 'Charges at stores like Walmart or Target can be split by item or filed under one category. Confirm any guessed categories here too.' },
    { tab: 'activity', t: 'Activity and Rules', b: 'Activity lists every charge, so you can fix a category any time. Rules remember each store so the next charge files itself.' },
    { tab: 'data', t: 'Data: keep a backup', b: 'Your budget is saved to your account, so phone and computer match. It isn’t end-to-end encrypted, so the site owner could technically read it. Tap Copy backup now and then. On iPhone, use Share, then Add to Home Screen.' }
  ];
  let walkShown = false;
  function walkthrough(force) {
    const key = 'iw.welcome.' + (session && session.user.id);
    if (!force) {
      if (walkShown) return;
      if (session && session.user && session.user.user_metadata && session.user.user_metadata.welcomed) return;
      try { if (localStorage.getItem(key)) return; } catch (e) {}
      // Count it as seen as soon as it appears, here and on the account, so it never repeats.
      walkShown = true;
      try { localStorage.setItem(key, '1'); } catch (e) {}
      try { Promise.resolve(sb.auth.updateUser({ data: { welcomed: true } })).catch(() => {}); } catch (e) {}
    }
    // The tour itself lives in the app, so it can cover every feature. The older sheet below is only a fallback.
    if (typeof window.itemwiseTour === 'function') { window.itemwiseTour(0); return; }
    let i = 0;
    const sheet = document.createElement('div'); sheet.id = 'iw-walk'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'Welcome walkthrough');
    sheet.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;background:#1a212b;color:#e8ecf1;border-top:1px solid #3a4452;padding:16px 18px calc(16px + env(safe-area-inset-bottom,0px));font-family:Inter,system-ui,sans-serif;box-shadow:0 -8px 24px rgba(0,0,0,.4)';
    const close = () => { try { localStorage.setItem(key, '1'); } catch (e) {} sheet.remove(); };
    const draw = () => {
      const s = STEPS[i], last = i === STEPS.length - 1;
      if (location.hash !== '#' + s.tab) location.hash = s.tab;
      sheet.innerHTML = '<div style="max-width:560px;margin:auto"><div style="font-size:12px;color:#9aa6b5">' + (i + 1) + ' of ' + STEPS.length + '</div>' +
        '<div style="font-size:17px;font-weight:600;margin:2px 0 6px">' + esc(s.t) + '</div><div style="font-size:15px;line-height:1.45;color:#cfd7e2">' + esc(s.b) + '</div>' +
        '<div style="display:flex;gap:8px;align-items:center;margin-top:12px"><button id="iw-wk" style="' + link + ';margin-right:auto">Skip</button>' +
        (i ? '<button id="iw-wb" style="padding:10px 14px;border-radius:8px;border:1px solid #3a4452;background:none;color:#e8ecf1;font-size:15px;cursor:pointer">Back</button>' : '') +
        '<button id="iw-wn" style="padding:10px 18px;border-radius:8px;border:0;background:#4f8cff;color:#fff;font-size:15px;font-weight:600;cursor:pointer">' + (last ? 'Done' : 'Next') + '</button></div></div>';
      sheet.querySelector('#iw-wk').onclick = close;
      sheet.querySelector('#iw-wn').onclick = () => { if (last) { close(); location.hash = 'budgets'; } else { i++; draw(); } };
      const b = sheet.querySelector('#iw-wb'); if (b) b.onclick = () => { i--; draw(); };
    };
    const old = document.getElementById('iw-walk'); if (old) old.remove();
    document.body.appendChild(sheet); draw();
  }

  /* ---- household: two accounts sharing one budget ---- */
  async function fetchHH() {
    const key = 'iw.hh.' + (session && session.user.id);
    try { const r = await sb.rpc('household_info'); if (r.error) throw r.error; const d = r.data || { role: 'none' }; try { localStorage.setItem(key, JSON.stringify({ role: d.role, owner_id: d.owner_id, owner_email: d.owner_email })); } catch (e) {} return d; }
    catch (e) {
      /* offline: keep using the budget this account used last time, so a shared budget never switches to an empty one */
      if (!navigator.onLine) { try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (c) return Object.assign({ members: [] }, c, { offline: true }); } catch (x) {} }
      return { role: 'none', unavailable: true };
    }
  }
  const budgetUid = (info, s) => (info.role === 'member' && info.owner_id) ? info.owner_id : s.user.id;
  function switchBudget() {
    try { Object.keys(localStorage).filter(k => k.indexOf('itemwise.') === 0).forEach(k => localStorage.removeItem(k)); } catch (e) {}
    location.reload();
  }
  function panel(html, title) {
    ensurePrefCss();
    let o = document.getElementById('iw-hh');
    if (!o) {
      o = document.createElement('div'); o.id = 'iw-hh'; o.className = 'iwp-o'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true');
      o.addEventListener('click', e => { if (e.target === o) closePanel(); });
      document.body.appendChild(o);
      document.documentElement.classList.add('iwp-lock');
      document.addEventListener('keydown', panelKey);
    }
    o.setAttribute('aria-label', title || 'Household');
    const sc = o.querySelector('.iwp') ? o.querySelector('.iwp').scrollTop : 0;
    o.innerHTML = '<div class="iwp"><div class="iwp-h"><span class="iwp-grab" aria-hidden="true"></span><b>' + esc(title || '') + '</b><button id="iw-hc" class="iwp-x" type="button" aria-label="Close">✕</button></div><div class="iwp-b">' + html + '</div></div>';
    o.querySelector('.iwp').scrollTop = sc;
    o.querySelector('#iw-hc').onclick = closePanel;
    o.remove = closePanel;
    return o;
  }
  function alertSheet(msg) { const o = document.getElementById('iw-hh'); const b = o && o.querySelector('.iwp-b'); if (!b) return; const n = document.createElement('p'); n.className = 'iws-note'; n.textContent = msg; b.insertBefore(n, b.firstChild); }
  function panelKey(e) { if (e.key === 'Escape') closePanel(); }
  function closePanel() {
    const o = document.getElementById('iw-hh'); if (!o) return;
    Element.prototype.remove.call(o);
    document.documentElement.classList.remove('iwp-lock'); document.removeEventListener('keydown', panelKey);
  }
  const fmtCode = c => String(c || '').replace(/(.{4})(?=.)/g, '$1-');
  const joinMsg = code => 'Join my Itemwise budget: open ' + here() + ', sign in, tap Household at the bottom, choose Join, and enter this code: ' + fmtCode(code) + ' (good for 48 hours).';
  const JOIN_ERR = {
    invalid: 'That code is not valid or has expired. Ask for a new one.',
    already_member: 'You have already joined a household.',
    has_members: 'Other people are already using your budget. Remove them first if you want to join someone else.',
    self: 'That is your own code. Send it to the other person.'
  };
  async function showHousehold(note) {
    const info = await fetchHH();
    if (!info.unavailable && budgetUid(info, session) !== dataUid) { switchBudget(); return; }   // changed from another device
    hh = info;
    const box = 'border-top:1px solid #3a4452;margin-top:12px;padding-top:12px';
    let h = '<h2 style="font-size:20px;margin:0 0 6px">Household</h2>' + (note ? '<p role="status" style="background:#26303d;padding:10px;border-radius:8px">' + esc(note) + '</p>' : '');
    if (info.unavailable) {
      h += '<p style="color:#9aa6b5">Sharing is not available yet. The owner of this site needs to turn it on.</p>';
    } else if (info.role === 'member') {
      h += '<p style="color:#cfd7e2">You are sharing <b>' + esc(info.owner_email || 'another account') + '</b>’s budget. What you change here is saved to that budget, and they see it too.</p>' +
        '<div style="' + box + '"><button id="iw-leave" style="' + btn + ';background:#8a3a3a">Leave this household</button><p style="color:#9aa6b5;font-size:13px;margin:4px 0 0">You will go back to your own budget, which is unchanged.</p></div>';
    } else {
      h += '<p style="color:#cfd7e2">Share this budget with someone you trust, like your spouse. They sign in with their own account and see and edit the same budget.</p>';
      if ((info.members || []).length) {
        h += '<div style="' + box + '"><div style="color:#9aa6b5;font-size:13px">Sharing with</div>' + info.members.map(m => '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0"><span>' + esc(m.email || 'account') + '</span><button data-rm="' + esc(m.id) + '" style="' + link + '">Remove</button></div>').join('') + '</div>';
      }
      h += '<div style="' + box + '">';
      if (info.invite) {
        const hrs = Math.max(1, Math.round((new Date(info.invite.expires_at) - Date.now()) / 36e5));
        h += '<div style="color:#9aa6b5;font-size:13px">Invite code (good for about ' + hrs + ' more hours, one use)</div><div id="iw-code" style="font:600 24px/1.4 ui-monospace,monospace;letter-spacing:1px;margin:4px 0">' + esc(fmtCode(info.invite.code)) + '</div>' +
          '<button id="iw-copy" style="' + btn + '">Copy a message to send</button><button id="iw-new" style="' + link + '">Make a new code</button>';
      } else {
        h += '<button id="iw-new" style="' + btn + '">Create an invite code</button>';
      }
      h += '<p style="color:#9aa6b5;font-size:13px;margin:6px 0 0">Anyone who has the code can join within 48 hours and can change or delete everything in this budget. Give it only to the person you mean to. You can remove them any time.</p></div>';
      if (!(info.members || []).length) {
        h += '<div style="' + box + '"><div style="font-weight:600">Have a code from someone?</div><input id="iw-jc" placeholder="XXXX-XXXX-XXXX" autocapitalize="characters" autocomplete="off" style="' + inp + '"><button id="iw-join" style="' + btn + '">Join their budget</button>' +
          '<p style="color:#9aa6b5;font-size:13px;margin:4px 0 0">You will see their budget instead of your own. Your own budget stays in your account and comes back if you leave.</p></div>';
      }
    }
    h = h.replace(/color:#cfd7e2/g, 'color:var(--ink)').replace(/color:#9aa6b5/g, 'color:var(--muted)').replace(/background:#26303d/g, 'background:var(--accent-soft)').replace(/1px solid #3a4452/g, '1px solid var(--line)');
    const o = panel(h, 'Household');
    const q = id => o.querySelector(id);
    const again = n => showHousehold(n);
    if (q('#iw-new')) q('#iw-new').onclick = async () => { const r = await sb.rpc('create_invite'); again(r.error ? 'Could not make a code just now. Try again.' : ''); };
    if (q('#iw-copy')) q('#iw-copy').onclick = async () => { try { await navigator.clipboard.writeText(joinMsg(info.invite.code)); q('#iw-copy').textContent = 'Copied. Paste it into a text or email.'; } catch (e) { q('#iw-copy').textContent = 'Could not copy. Select the code above instead.'; } };
    if (q('#iw-join')) q('#iw-join').onclick = async () => {
      const code = q('#iw-jc').value.trim(); if (!code) return again('Type the code first.');
      const r = await sb.rpc('accept_invite', { p_code: code });
      if (r.error || !r.data) return again('Could not join just now. Try again.');
      if (r.data.ok) return switchBudget();
      again(JOIN_ERR[r.data.code] || JOIN_ERR.invalid);
    };
    if (q('#iw-leave')) q('#iw-leave').onclick = async () => { if (!confirm('Leave this household? You will go back to your own budget.')) return; const r = await sb.rpc('leave_household'); if (r.error) return again('Could not leave just now. Try again.'); switchBudget(); };
    o.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { if (!confirm('Remove this person from your budget? They keep their own account.')) return; const r = await sb.rpc('remove_member', { p_member: b.dataset.rm }); again(r.error ? 'Could not remove them just now.' : 'Removed.'); });
  }


  /* ---- settings: appearance, layout, refresh, account ---- */
  const DEFAULT_PREFS = { theme: 'auto', accent: 'blue', density: 'comfortable', size: 'normal', width: 'standard', notify: 'off', nReview: 'on', nLimit: 'on', nTally: 'on', nPrice: 'on' };
  /* themes: [label, mode, background, surface, ink, muted, line] */
  const THEMES = {
    auto: ['Match my phone', ''], light: ['Light', 'light'], dark: ['Dark', 'dark'],
    sand: ['Sand', 'light', '#F4EEE3', '#FFFCF6', '#2A241B', '#6E6455', '#E3D8C7'],
    contrast: ['High contrast', 'light', '#FFFFFF', '#FFFFFF', '#000000', '#2E2E2E', '#7A7A7A'],
    midnight: ['Midnight', 'dark', '#0A0F1F', '#121A30', '#E6EAF6', '#9AA4C2', '#232D4A'],
    forest: ['Forest', 'dark', '#0B1611', '#13231B', '#E2EFE6', '#92AB9B', '#22382C'],
    slate: ['Slate', 'dark', '#111214', '#1A1C20', '#ECECEE', '#A2A5AB', '#2B2E33']
  };
  /* accents: [label, light accent, light soft, dark accent, dark soft, dark ink] */
  const ACCENTS = {
    blue: ['Blue', '#2457D6', '#E6ECFB', '#82A6FF', '#1B2745', '#0B1330'],
    green: ['Green', '#1B7A4B', '#DFF2E7', '#6FD39D', '#14301F', '#06210F'],
    teal: ['Teal', '#0F766E', '#D9F2EF', '#5DD3C4', '#102E2B', '#04201C'],
    purple: ['Purple', '#6B46C1', '#EDE7FA', '#B79CFF', '#2A2145', '#150C30'],
    pink: ['Pink', '#BE185D', '#FBE4EE', '#F59CC4', '#3A1627', '#2A0716'],
    red: ['Red', '#B91C1C', '#FBE4E1', '#FF9C94', '#3A1A17', '#2A0705'],
    orange: ['Orange', '#B45309', '#FBEBD5', '#F0B35A', '#33270F', '#2A1A00'],
    graphite: ['Graphite', '#3F4650', '#E8EAED', '#C9CED6', '#2A2E34', '#121418']
  };
  const MODE_CSS = `:root[data-mode="light"]{color-scheme:light;--bg:#F5F7F4;--surface:#FFFFFF;--ink:#15201B;--muted:#5A6760;--line:#DCE2DD;--warn:#8F5400;--warn-soft:#FBEFD9;--bad:#B3261E;--bad-soft:#FBE4E1;--ok:#1B7A4B;--ok-soft:#DFF2E7;--paper:#FCFBF5;--paper-line:#CFCBB8;--paper-ink:#25241D;--accent-ink:#FFFFFF}
:root[data-mode="dark"]{color-scheme:dark;--bg:#0E1411;--surface:#161E1A;--ink:#E7EEEA;--muted:#97A59D;--line:#27322D;--warn:#F0B35A;--warn-soft:#33270F;--bad:#FF8F85;--bad-soft:#3A1A17;--ok:#6FD39D;--ok-soft:#14301F;--paper:#1D231F;--paper-line:#3A443E;--paper-ink:#E3E6DA}
` + Object.keys(THEMES).filter(k => THEMES[k][2]).map(k => { const t = THEMES[k]; return `:root[data-theme="${k}"]{--bg:${t[2]};--surface:${t[3]};--ink:${t[4]};--muted:${t[5]};--line:${t[6]};--paper:${t[3]};--paper-line:${t[6]};--paper-ink:${t[4]}}`; }).join('\n') + '\n' +
    Object.keys(ACCENTS).map(k => { const a = ACCENTS[k]; return `:root[data-mode="light"][data-accent="${k}"]{--accent:${a[1]};--accent-soft:${a[2]};--accent-ink:#FFFFFF}\n:root[data-mode="dark"][data-accent="${k}"]{--accent:${a[3]};--accent-soft:${a[4]};--accent-ink:${a[5]}}`; }).join('\n');
  const PREF_CSS = MODE_CSS + `
:root[data-density="compact"] body{font-size:14px;line-height:1.4}
:root[data-density="compact"] .card{padding:11px}
:root[data-density="compact"] .wrap{padding-block-start:10px}
:root[data-density="compact"] .incrow{padding:3px 0}
:root[data-density="compact"] .tabs{margin-bottom:12px}
:root[data-size="large"] .wrap>*:not(.tabs){zoom:1.15}
:root[data-size="xl"] .wrap>*:not(.tabs){zoom:1.3}
:root[data-size="large"] .tabs a{font-size:12.5px}
:root[data-size="xl"] .tabs a{font-size:13.5px}
:root[data-width="wide"] .wrap{max-width:1280px}
#topact #iw-gear{width:38px;height:38px}
#iw-gear{width:44px;height:44px;border-radius:50%;border:1px solid var(--line,#3a4452);background:var(--surface,#1a212b);color:var(--ink,#e8ecf1);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0;flex:none}
#iw-gear:focus-visible{outline:2px solid var(--accent,#4f8cff);outline-offset:2px}
#iw-ptr{position:fixed;left:50%;top:calc(8px + env(safe-area-inset-top,0px));transform:translate(-50%,-70px);z-index:99997;background:var(--ink,#e8ecf1);color:var(--bg,#0f1419);padding:8px 14px;border-radius:999px;font:600 13px Inter,system-ui,sans-serif;transition:transform .15s}
html.iwp-lock,html.iwp-lock body{overflow:hidden}
.iwp-o{position:fixed;inset:0;z-index:99998;background:rgba(10,14,20,.55);display:flex;align-items:flex-end;justify-content:center;font-family:var(--font-body,Inter,system-ui,sans-serif);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);animation:iwpfade .15s ease-out}
.iwp{width:100%;max-width:560px;max-height:calc(100dvh - 24px - env(safe-area-inset-top,0px));overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;background:var(--surface,#fff);color:var(--ink,#111);border-radius:22px 22px 0 0;box-shadow:0 -8px 40px rgba(0,0,0,.25);animation:iwpup .22s cubic-bezier(.2,.8,.2,1);box-sizing:border-box}
.iwp-h{position:sticky;top:0;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:14px 18px 10px;background:var(--surface,#fff);border-bottom:1px solid var(--line,#ddd)}
.iwp-h b{font-size:18px;font-family:var(--font-display,inherit)}
.iwp-grab{position:absolute;left:50%;top:6px;width:38px;height:4px;margin-left:-19px;border-radius:4px;background:var(--line,#ccc)}
.iwp-x{width:36px;height:36px;border-radius:50%;border:0;background:var(--bg,#f2f2f2);color:var(--ink,#111);font-size:16px;cursor:pointer}
.iwp-b{padding:6px 18px calc(22px + env(safe-area-inset-bottom,0px))}
.iwp-b input{background:var(--bg)!important;color:var(--ink)!important;border-color:var(--line)!important}
.iwp-b button[style*="#4f8cff"]{background:var(--accent)!important;color:var(--accent-ink)!important}
.iwp-b button[style*="#8fb4ff"]{color:var(--accent)!important}
@media (min-width:640px){.iwp-o{align-items:center;padding:24px}.iwp{border-radius:20px;max-height:calc(100dvh - 48px)}.iwp-grab{display:none}}
@keyframes iwpup{from{transform:translateY(40px);opacity:.6}to{transform:none;opacity:1}}
@keyframes iwpfade{from{opacity:0}to{opacity:1}}
@media (prefers-reduced-motion:reduce){.iwp,.iwp-o{animation:none}}
.iws{margin:14px 0 0}.iws>h4{margin:0 0 8px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.iws-card{background:var(--bg);border:1px solid var(--line);border-radius:14px;padding:12px}
.iws-lbl{font-size:13px;color:var(--muted);margin:12px 0 6px}.iws-lbl:first-child{margin-top:0}
.iws-themes{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px}
.iws-th{display:flex;flex-direction:column;gap:6px;padding:6px;border-radius:12px;border:2px solid transparent;background:none;color:var(--ink);font:inherit;font-size:12.5px;cursor:pointer;text-align:center}
.iws-th[aria-pressed="true"]{border-color:var(--accent)}
.iws-prev{height:46px;border-radius:9px;border:1px solid var(--line);display:flex;align-items:flex-end;gap:4px;padding:6px;overflow:hidden}
.iws-prev i{display:block;height:10px;border-radius:3px;flex:1}
.iws-dots{display:flex;flex-wrap:wrap;gap:10px}
.iws-dot{width:34px;height:34px;border-radius:50%;border:3px solid var(--surface);box-shadow:0 0 0 1px var(--line);cursor:pointer;padding:0}
.iws-dot[aria-pressed="true"]{box-shadow:0 0 0 2px var(--ink)}
.iws-seg{display:flex;background:var(--surface);border:1px solid var(--line);border-radius:11px;padding:3px;gap:3px}
.iws-seg button{flex:1;border:0;background:none;color:var(--ink);font:inherit;font-size:14px;padding:8px 6px;border-radius:8px;cursor:pointer}
.iws-seg button[aria-pressed="true"]{background:var(--accent);color:var(--accent-ink);font-weight:600}
.iws-row{display:flex;align-items:center;justify-content:space-between;width:100%;padding:13px 12px;border:0;border-bottom:1px solid var(--line);background:none;color:var(--ink);font:inherit;font-size:15px;text-align:left;cursor:pointer}
.iws-row:last-child{border-bottom:0}.iws-row span{color:var(--muted)}
.iws-card.list{padding:0 0 0 2px}
.iws-meta{font-size:13px;color:var(--muted);margin:6px 2px 0}
.iws-out{color:var(--bad)!important}
.iws-tg{display:flex;align-items:center;justify-content:space-between;gap:12px}
.iws-sw{width:52px;height:32px;border-radius:999px;border:0;background:var(--line);position:relative;cursor:pointer;flex:none;padding:0}
.iws-sw i{position:absolute;top:3px;left:3px;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3);transition:left .15s}
.iws-sw[aria-checked="true"]{background:var(--accent)}.iws-sw[aria-checked="true"] i{left:23px}
.iws-ck{display:flex;align-items:center;gap:10px;padding:8px 2px;font-size:15px}.iws-ck input{width:20px;height:20px;accent-color:var(--accent)}
.iws-note{background:var(--accent-soft);color:var(--ink);padding:10px 12px;border-radius:10px;font-size:14px}
.iws-plan{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px}.iws-plan b{font-size:16px}
.iws-badge{display:inline-block;padding:3px 9px;border-radius:999px;background:var(--accent);color:var(--accent-ink);font-size:12px;font-weight:700}
.iws-badge.free{background:var(--line);color:var(--ink)}
.iws-perks{margin:8px 0 4px;padding-left:20px;font-size:14px}.iws-perks li{margin:3px 0}
.iws-pbtn{display:block;width:100%;margin-top:8px;padding:12px;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:var(--ink);font:inherit;font-size:15px;font-weight:600;cursor:pointer;text-align:center}
.iws-pbtn.pri{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}.iws-pbtn small{display:block;font-weight:400;font-size:12.5px;opacity:.85}
.iws-pbtn[disabled]{opacity:.6;cursor:wait}
#iw-off{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(76px + env(safe-area-inset-bottom,0px));z-index:9500;background:var(--ink);color:var(--bg);padding:7px 14px;border-radius:999px;font:600 13px var(--font-body,Inter,system-ui,sans-serif);box-shadow:0 4px 14px rgba(0,0,0,.25)}
`;
  function ensurePrefCss() { if (!document.getElementById('iw-prefs-css')) { const st = document.createElement('style'); st.id = 'iw-prefs-css'; st.textContent = PREF_CSS; document.head.appendChild(st); } }
  const darkMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  let prefs = Object.assign({}, DEFAULT_PREFS), prefTimer = null;
  if (darkMq) { const f = () => { if (prefs.theme === 'auto') applyPrefs(); }; if (darkMq.addEventListener) darkMq.addEventListener('change', f); else if (darkMq.addListener) darkMq.addListener(f); }
  function loadPrefs(s) {
    let p = {};
    try { p = JSON.parse(localStorage.getItem('iw.prefs') || '{}'); } catch (e) {}
    const m = s && s.user && s.user.user_metadata && s.user.user_metadata.prefs;
    if (m && typeof m === 'object') p = m;
    prefs = Object.assign({}, DEFAULT_PREFS, p);
    applyPrefs();
  }
  function applyPrefs() {
    const r = document.documentElement; ensurePrefCss();
    if (!THEMES[prefs.theme]) prefs.theme = 'auto';
    if (!ACCENTS[prefs.accent]) prefs.accent = 'blue';
    const mode = THEMES[prefs.theme][1] || (darkMq && darkMq.matches ? 'dark' : 'light');
    if (prefs.theme === 'auto') r.removeAttribute('data-theme'); else r.setAttribute('data-theme', prefs.theme);
    r.setAttribute('data-mode', mode);
    r.setAttribute('data-accent', prefs.accent); r.setAttribute('data-density', prefs.density); r.setAttribute('data-size', prefs.size); r.setAttribute('data-width', prefs.width);
  }
  function setPref(k, v) {
    prefs[k] = v; applyPrefs();
    try { localStorage.setItem('iw.prefs', JSON.stringify(prefs)); } catch (e) {}
    clearTimeout(prefTimer);
    prefTimer = setTimeout(() => { try { Promise.resolve(sb.auth.updateUser({ data: { prefs } })).catch(() => {}); } catch (e) {} }, 700);
  }

  /* Refresh: fetch fresh copies of the page files, drop saved copies, then reload. Works on a pinned home-screen icon. */
  let refreshing = false;
  async function hardRefresh() {
    if (refreshing) return; refreshing = true;
    const note = document.getElementById('iw-ptr'); if (note) { note.textContent = 'Refreshing…'; note.style.transform = 'translate(-50%,0)'; }
    try {
      const urls = [location.href.split('#')[0]].concat([].slice.call(document.scripts).map(x => x.src).filter(u => u && u.indexOf(location.origin) === 0));
      await Promise.all(urls.map(u => fetch(u, { cache: 'reload' }).catch(() => {})));
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister())); }
      if (window.caches && caches.keys) { const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); }
    } catch (e) {}
    location.reload();
    setTimeout(() => { refreshing = false; }, 3000);   // if the reload did not happen, allow another try
  }
  function pullToRefresh() {
    const standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    if (!standalone) return;
    let y0 = null, pull = 0;
    const bar = () => { let n = document.getElementById('iw-ptr'); if (!n) { n = document.createElement('div'); n.id = 'iw-ptr'; n.setAttribute('role', 'status'); document.body.appendChild(n); } return n; };
    const busy = () => document.getElementById('iw-auth') || document.getElementById('iw-hh') || document.getElementById('iw-walk') || (document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName));
    document.addEventListener('touchstart', e => { y0 = (window.scrollY <= 0 && !busy() && e.touches && e.touches.length === 1) ? e.touches[0].clientY : null; pull = 0; }, { passive: true });
    document.addEventListener('touchmove', e => {
      if (y0 === null || !e.touches || !e.touches.length) return;
      pull = e.touches[0].clientY - y0;
      if (pull > 20) { const n = bar(); n.textContent = pull > 90 ? 'Release to refresh' : 'Pull to refresh'; n.style.transform = 'translate(-50%,' + Math.min(0, pull - 70) + 'px)'; }
    }, { passive: true });
    document.addEventListener('touchend', () => {
      const go = y0 !== null && pull > 90; y0 = null;
      if (go) hardRefresh(); else { const n = document.getElementById('iw-ptr'); if (n && !refreshing) n.style.transform = 'translate(-50%,-70px)'; }
    }, { passive: true });
  }

  async function accountInfo() {
    const out = { email: session.user.email || '' };
    try {
      const m = new Date().toISOString().slice(0, 7);
      const p = await sb.from('profiles').select('is_admin,ai_enabled,ai_monthly_cap,plaid_enabled').eq('id', session.user.id).maybeSingle();
      if (p && p.data) Object.assign(out, p.data);
      const hp = await sb.rpc('my_plan'); out.plan = (hp && hp.data) || { premium: false }; out.premium = !!out.plan.premium;   /* Premium covers the whole household */
      if (out.premium) { const bs = await sb.from('billing_settings').select('premium_ai_cap').eq('id', 1).maybeSingle(); out.ai_monthly_cap = Math.max(out.ai_monthly_cap || 0, (bs.data && bs.data.premium_ai_cap) || 30); }
      const u = await sb.rpc('my_ai_used'); out.used = (u && typeof u.data === 'number') ? u.data : 0;
    } catch (e) {}
    return out;
  }
  function notifyHTML() {
    const on = prefs.notify === 'on' && notifyOk() && Notification.permission === 'granted';
    let state;
    if (!notifyOk()) state = '<div class="iws-meta">This browser cannot show notifications.</div>';
    else if (isIOS() && !standalone()) state = '<div class="iws-meta">On iPhone, first add Itemwise to your Home Screen: tap Share, then Add to Home Screen. Open it from there and turn this on.</div>';
    else if (Notification.permission === 'denied') state = '<div class="iws-meta">Notifications are blocked for this site. Allow them in your browser or phone settings, then come back.</div>';
    else state = '';
    const kinds = [['nReview', 'Charges waiting in Review'], ['nLimit', 'A category almost used up or over'], ['nTally', 'Your monthly Tally is ready'], ['nPrice', 'A subscription costs more']];
    return '<section class="iws"><h4>Notifications</h4><div class="iws-card"><div class="iws-tg"><span><b>Notifications</b><span class="iws-meta" style="display:block;margin:2px 0 0">' + (on ? 'On for this device' : 'Off') + '</span></span><button type="button" id="iw-ntog" class="iws-sw" role="switch" aria-checked="' + on + '" aria-label="Notifications"><i></i></button></div>' + state +
      (on ? '<div class="iws-lbl">Tell me when</div>' + kinds.map(([k, t]) => '<label class="iws-ck"><input type="checkbox" data-nk="' + k + '"' + (prefs[k] !== 'off' ? ' checked' : '') + '> ' + t + '</label>').join('') + '<div class="iws-meta">Notifications come while Itemwise is open or recently used. Each one is sent once.</div>' : '') + '</div></section>';
  }
  async function showSettings() {
    const acct = await accountInfo();
    const seg = (label, key, opts) => '<div class="iws-lbl">' + label + '</div><div class="iws-seg" role="group" aria-label="' + label + '">' +
      opts.map(([v, t]) => '<button type="button" data-pref="' + key + '" data-val="' + v + '" aria-pressed="' + (prefs[key] === v) + '">' + t + '</button>').join('') + '</div>';
    const prevOf = k => { const t = THEMES[k]; if (k === 'auto') return 'background:linear-gradient(135deg,#F5F7F4 50%,#0E1411 50%)'; const d = t[1] === 'dark'; return 'background:' + (t[2] || (d ? '#0E1411' : '#F5F7F4')); };
    const barOf = k => { const t = THEMES[k], d = t[1] === 'dark' || (k === 'auto' && false); const a = ACCENTS[prefs.accent]; return '<i style="background:' + (d ? a[3] : a[1]) + '"></i><i style="background:' + (t[3] || (d ? '#161E1A' : '#FFFFFF')) + ';border:1px solid ' + (t[6] || (d ? '#27322D' : '#DCE2DD')) + '"></i>'; };
    const themes = '<div class="iws-themes" role="group" aria-label="Theme">' + Object.keys(THEMES).map(k => '<button type="button" class="iws-th" data-pref="theme" data-val="' + k + '" aria-pressed="' + (prefs.theme === k) + '"><span class="iws-prev" style="' + prevOf(k) + '">' + barOf(k) + '</span>' + THEMES[k][0] + '</button>').join('') + '</div>';
    const dots = '<div class="iws-dots" role="group" aria-label="Accent color">' + Object.keys(ACCENTS).map(k => '<button type="button" class="iws-dot" data-pref="accent" data-val="' + k + '" aria-pressed="' + (prefs.accent === k) + '" aria-label="' + ACCENTS[k][0] + '" title="' + ACCENTS[k][0] + '" style="background:' + ACCENTS[k][1] + '"></button>').join('') + '</div>';
    const row = (id, t, hint, cls) => '<button type="button" id="' + id + '" class="iws-row' + (cls ? ' ' + cls : '') + '">' + t + (hint ? '<span>' + hint + '</span>' : '<span>›</span>') + '</button>';
    await premLoad();
    const usage = (acct.ai_enabled || acct.premium) ? 'AI uses this month' + (acct.premium && !hh.unavailable && (hh.role === 'member' || (hh.members || []).length) ? ', shared by your household' : '') + ': <b>' + (acct.used || 0) + '</b> of ' + acct.ai_monthly_cap : (premOn() ? 'AI features (receipt reading, Ask Itemwise, Build my budget) come with Premium.' : 'AI features (receipt reading, Ask Itemwise, Build my budget) are not turned on for this account yet.');
    const h =
      '<section class="iws"><h4>Appearance</h4><div class="iws-card"><div class="iws-lbl">Theme</div>' + themes + '<div class="iws-lbl">Accent color</div>' + dots + '</div></section>' +
      '<section class="iws"><h4>Layout</h4><div class="iws-card">' + seg('Text size', 'size', [['normal', 'Normal'], ['large', 'Large'], ['xl', 'Largest']]) + seg('Spacing', 'density', [['comfortable', 'Comfortable'], ['compact', 'Compact']]) + seg('Page width on bigger screens', 'width', [['standard', 'Standard'], ['wide', 'Wide']]) + '</div></section>' +
      notifyHTML() +
      '<section class="iws"><h4>App</h4><div class="iws-card list">' + row('iw-set-how', 'How it works', 'Tour') + (hh.unavailable ? '' : row('iw-set-hh', hh.role === 'member' ? 'Shared budget' : 'Household', 'Share with your spouse')) + row('iw-set-refresh', 'Refresh the app', 'Newest version') + row('iw-set-priv', 'Privacy & AI') + (acct.is_admin ? row('iw-set-admin', 'Admin: people, Premium and suggestions') : '') + '</div><p class="iws-meta">On the home screen app you can also pull down from the top to refresh.</p></section>' +
      '<section class="iws"><h4>Account</h4><div class="iws-card"><div style="font-size:15px;word-break:break-all">' + esc(acct.email) + '</div><div class="iws-meta">' + usage + '</div>' + planHTML(acct) + '</div><div class="iws-card list" style="margin-top:8px">' + row('iw-set-out', 'Sign out', ' ', 'iws-out') + '</div></section>';
    const o = panel(h, 'Settings');
    o.querySelectorAll('[data-pref]').forEach(b => b.onclick = () => {
      setPref(b.dataset.pref, b.dataset.val);
      o.querySelectorAll('[data-pref="' + b.dataset.pref + '"]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      if (b.dataset.pref === 'accent') showSettings();   /* theme previews pick up the new accent */
    });
    const nt = o.querySelector('#iw-ntog');
    if (nt) nt.onclick = async () => {
      if (prefs.notify === 'on' && Notification.permission === 'granted') { setPref('notify', 'off'); return showSettings(); }
      const r = await turnOnNotify();
      if (r === 'ios-home') { alertSheet('Add Itemwise to your Home Screen first: tap Share, then Add to Home Screen. Open it from there and turn notifications on.'); return; }
      showSettings();
    };
    o.querySelectorAll('[data-nk]').forEach(c => c.onchange = () => setPref(c.dataset.nk, c.checked ? 'on' : 'off'));
    o.querySelector('#iw-set-refresh').onclick = () => { closePanel(); hardRefresh(); };
    o.querySelector('#iw-set-priv').onclick = () => { closePanel(); location.hash = 'more'; setTimeout(() => { const e = document.getElementById('privacy'); if (e) e.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 150); };
    const hb = o.querySelector('#iw-set-hh'); if (hb) hb.onclick = () => { closePanel(); showHousehold(); };
    o.querySelector('#iw-set-how').onclick = () => { closePanel(); walkthrough(true); };
    wirePlan(o);
    const ab = o.querySelector('#iw-set-admin'); if (ab) ab.onclick = () => { location.href = 'admin.html'; };
    o.querySelector('#iw-set-out').onclick = () => { closePanel(); const x = document.getElementById('iw-out'); if (x) x.click(); };
  }
  /* ---- notifications: the app decides what is worth telling (once each); this shows it ---- */
  const notifyOk = () => 'Notification' in window && 'serviceWorker' in navigator;
  const standalone = () => window.navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  window.iwNotifyWants = k => prefs.notify === 'on' && prefs['n' + k.charAt(0).toUpperCase() + k.slice(1)] !== 'off';
  window.iwNotify = async (title, body, tag, tab) => {
    if (prefs.notify !== 'on' || !notifyOk() || Notification.permission !== 'granted') return;
    try { const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('no worker')), 3000))]); await reg.showNotification(title, { body, tag, icon: 'icon-192.png', badge: 'icon-192.png', data: { tab: tab || '' } }); }
    catch (e) { try { new Notification(title, { body, tag }); } catch (x) {} }
  };
  async function turnOnNotify() {
    if (!notifyOk()) return 'unsupported';
    if (isIOS() && !standalone()) return 'ios-home';
    let p = Notification.permission;
    if (p === 'default') { try { p = await Notification.requestPermission(); } catch (e) { p = 'denied'; } }
    if (p !== 'granted') return p;
    setPref('notify', 'on');
    window.iwNotify('Notifications are on', 'Itemwise will tell you about charges to review, categories near their limit, price increases and your monthly Tally.', 'iw-on', 'overview');
    try { localStorage.removeItem('iw.notified'); } catch (e) {}
    if (window.iwNotifyScan) window.iwNotifyScan();
    return 'granted';
  }
  function gear() {
    if (document.getElementById('iw-gear')) return;
    const b = document.createElement('button'); b.id = 'iw-gear'; b.type = 'button'; b.setAttribute('aria-label', 'Settings');
    b.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
    b.onclick = () => showSettings();
    const top = document.querySelector('#topact') || document.querySelector('header.top');
    if (top) top.appendChild(b); else { b.style.cssText += ';position:fixed;top:calc(10px + env(safe-area-inset-top,0px));right:12px;z-index:9000'; document.body.appendChild(b); }
  }


  /* ---- Premium: people start, switch and cancel on their own through Stripe; the server turns Premium on and off ---- */
  const premActive = p => !!p && ['trialing', 'active', 'past_due'].includes(p.sub_status) && (!p.premium_until || Date.parse(p.premium_until) > Date.now() - 3 * 864e5);
  const prem = { loaded: false, configured: false, open: false, mode: 'test', prices: { month: 499, year: 4900 }, trial_days: 14, plan: { premium: false }, busy: false };
  async function billCall(action, body) {
    try {
      const r = await fetch(cfg.SUPABASE_URL + '/functions/v1/billing', { method: 'POST', headers: { 'content-type': 'application/json', apikey: cfg.SUPABASE_ANON_KEY, authorization: 'Bearer ' + (session && session.access_token) }, body: JSON.stringify(Object.assign({ action }, body || {})) });
      let data = {}; try { data = await r.json(); } catch (e) {}
      return { ok: r.ok, status: r.status, data };
    } catch (e) { return { ok: false, status: 0, data: { code: 'network' } }; }
  }
  async function premLoad(action) {
    if (prem.loaded && !action) return prem;
    const r = await billCall(action || 'status');
    if (r.ok) Object.assign(prem, r.data, { loaded: true });
    try { if (window.iwPremiumRender) window.iwPremiumRender(); } catch (e) {}
    return prem;
  }
  const premOn = () => prem.loaded && prem.configured && prem.open;
  const usd = c => '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
  const longDate = iso => { try { return new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }); } catch (e) { return ''; } };
  const PREM_ERR = { not_open: 'Premium is not open yet.', not_configured: 'Premium is not set up yet.', bad_key: 'The payment service key is not right. The site owner needs to fix it.', network: 'Could not reach the payment service. Check your internet and try again.', session_expired: 'Your sign-in expired. Sign in again.' };
  function planHTML(acct) {
    const pl = Object.assign({}, prem.plan || {}, acct.plan && acct.plan.premium && !(prem.plan && prem.plan.premium) ? acct.plan : {});
    const shared = (hh.role === 'member' || (hh.members || []).length) ? ' It covers everyone sharing this budget.' : '';
    if (pl.via === 'household') return '<div class="iws-plan"><b>Premium</b><span class="iws-badge">Household</span></div><div class="iws-meta">Shared through ' + esc(pl.payer_email || 'your household') + '. Nothing to pay.</div>' +
      (pl.self_paying ? '<p class="iws-note">You are also paying for Premium, but your household already has it. You can cancel yours.</p><button type="button" class="iws-pbtn" id="iw-plan-manage">Manage my plan</button>' : pl.has_customer ? '<button type="button" class="iws-pbtn" id="iw-plan-manage">Billing history</button>' : '');
    if (pl.via === 'free' || (!pl.premium && acct.ai_enabled && acct.plaid_enabled)) return '<div class="iws-plan"><b>Premium</b><span class="iws-badge">Included</span></div><div class="iws-meta">Turned on by the site owner. Nothing to pay.' + esc(shared) + '</div>';
    if (pl.premium) {
      const iv = pl.interval === 'year' ? 'Yearly' : pl.interval === 'month' ? 'Monthly' : '';
      const when = pl.status === 'trialing' ? (pl.canceling ? 'Free trial ends ' : 'Free trial until ') + longDate(pl.until) + (pl.canceling ? '. You will not be charged.' : ', then ' + usd(pl.interval === 'year' ? prem.prices.year : prem.prices.month) + (pl.interval === 'year' ? ' a year.' : ' a month.'))
        : pl.status === 'past_due' ? 'Your last payment did not go through. Update your card to keep Premium.'
        : pl.canceling ? 'Canceled. Premium stays on until ' + longDate(pl.until) + '.' : 'Renews ' + longDate(pl.until) + '.';
      return '<div class="iws-plan"><b>Premium</b><span class="iws-badge">' + (iv || 'On') + '</span></div><div class="iws-meta">' + esc(when + shared) + '</div>' +
        (pl.others_paying ? '<p class="iws-note">Someone else in your household also pays for Premium. One plan covers everyone, so one of you can cancel.</p>' : '') +
        (pl.has_customer ? '<button type="button" class="iws-pbtn" id="iw-plan-manage">Manage plan<small>Switch monthly or yearly, update your card, or cancel</small></button>' : '');
    }
    if (!premOn()) return acct.is_admin && prem.loaded && !prem.configured ? '<div class="iws-meta"><b>Premium:</b> not connected to Stripe yet. Add the Stripe key in Supabase, then open Admin.</div>' : '';
    const save = Math.round(100 - prem.prices.year / (prem.prices.month * 12) * 100), trial = !pl.trial_used && prem.trial_days > 0;
    return '<div class="iws-plan"><b>Free plan</b><span class="iws-badge free">Free</span></div>' + premPitch() +
      '<button type="button" class="iws-pbtn pri" data-plan="month">' + (trial ? 'Try ' + prem.trial_days + ' days free' : 'Go Premium monthly') + '<small>' + (trial ? 'Then ' : '') + usd(prem.prices.month) + ' a month · cancel anytime</small></button>' +
      '<button type="button" class="iws-pbtn" data-plan="year">' + (trial ? 'Try free, then yearly' : 'Go Premium yearly') + '<small>' + usd(prem.prices.year) + ' a year' + (save > 0 ? ' · save ' + save + '%' : '') + '</small></button>' +
      (pl.has_customer ? '<button type="button" class="iws-pbtn" id="iw-plan-manage">Billing history</button>' : '') +
      (prem.mode === 'test' ? '<div class="iws-meta">Test mode: no real money. Use card 4242 4242 4242 4242, any future date and any 3 digits.</div>' : '');
  }
  const premPitch = () => '<ul class="iws-perks"><li><b>Connect your bank</b>: charges come in on their own</li><li><b>Scan receipts</b> and split them by item</li><li><b>Ask Itemwise</b> and <b>Build my budget</b></li></ul><div class="iws-meta">One plan covers your whole household. Everything else stays free.</div>';
  function wirePlan(o) {
    o.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => premCheckout(b.dataset.plan, b));
    const m = o.querySelector('#iw-plan-manage'); if (m) m.onclick = () => premManage(m);
  }
  const busyBtn = (b, t) => { if (b) { b.disabled = true; b.dataset.t = b.innerHTML; b.textContent = t; } };
  const freeBtn = b => { if (b && b.dataset.t) { b.disabled = false; b.innerHTML = b.dataset.t; } };
  async function premCheckout(interval, btn) {
    if (prem.busy) return; prem.busy = true; busyBtn(btn, 'Opening checkout…');
    const r = await billCall('checkout', { interval: interval === 'year' ? 'year' : 'month', return_url: location.origin + location.pathname });
    prem.busy = false;
    if (r.ok && r.data.url) { location.href = r.data.url; return; }
    freeBtn(btn);
    if (r.data.code === 'already_premium') { await premLoad('sync'); if (document.getElementById('iw-hh')) showSettings(); if (window.toast) window.toast('You already have Premium.'); return; }
    const msg = PREM_ERR[r.data.code] || 'Could not open checkout. Try again.';
    if (document.getElementById('iw-hh')) alertSheet(msg); else if (window.toast) window.toast(msg);
  }
  async function premManage(btn) {
    busyBtn(btn, 'Opening…');
    const r = await billCall('portal', { return_url: location.origin + location.pathname });
    if (r.ok && r.data.url) { location.href = r.data.url; return; }
    freeBtn(btn); alertSheet(PREM_ERR[r.data.code] || 'Could not open your billing page. Try again.');
  }
  /* the offer, opened from the app (setup, a locked feature) */
  async function premOffer(why) {
    await premLoad();
    if (!premOn()) { if (window.toast) window.toast('Premium is not available yet.'); return; }
    const acct = await accountInfo();
    const o = panel((why ? '<p class="iws-note">' + esc(why) + '</p>' : '') + '<section class="iws"><div class="iws-card">' + planHTML(acct) + '</div></section>', 'Itemwise Premium');
    wirePlan(o);
  }
  window.iwPremium = {
    state: prem,
    available: () => premOn(),
    isPremium: () => !!(prem.plan && prem.plan.premium),
    offer: premOffer,
    checkout: interval => premCheckout(interval),
    manage: () => premManage(),
    refresh: () => premLoad('status'),
  };
  /* back from Stripe: ?billing=done (paid or trial started), cancel, or back (from the billing page) */
  async function premReturn() {
    const m = /[?&]billing=(done|cancel|back)/.exec(location.search);
    let msg = ''; try { msg = sessionStorage.getItem('iw.premMsg') || ''; sessionStorage.removeItem('iw.premMsg'); } catch (e) {}
    if (msg && window.toast) setTimeout(() => window.toast(msg), 900);
    await premLoad();
    if (!m) return;
    const clear = () => { try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {} };
    if (m[1] === 'cancel') { clear(); if (window.toast) window.toast('Checkout canceled. Nothing was charged.'); return; }
    const was = !!(prem.plan && prem.plan.premium), wasCancel = !!(prem.plan && prem.plan.canceling), wasIv = prem.plan && prem.plan.interval;
    for (let i = 0; i < (m[1] === 'done' ? 6 : 2); i++) {
      await premLoad('sync');
      if (m[1] === 'back' || (prem.plan && prem.plan.premium)) break;
      await new Promise(r => setTimeout(r, 2000));
    }
    const now = !!(prem.plan && prem.plan.premium), pl = prem.plan || {};
    let say = '';
    if (m[1] === 'done') say = now ? (pl.status === 'trialing' ? 'Premium is on. Your free trial runs until ' + longDate(pl.until) + '.' : 'Premium is on. Thank you!') : 'Payment received. Premium turns on in a minute; refresh if it does not.';
    else if (now !== was || pl.canceling !== wasCancel || pl.interval !== wasIv) say = !now ? 'Premium is off.' : pl.canceling ? 'Canceled. Premium stays on until ' + longDate(pl.until) + '.' : 'Your plan is updated.';
    if (now !== was) { try { sessionStorage.setItem('iw.premMsg', say); localStorage.removeItem('iw.ai.' + session.user.id); } catch (e) {} location.replace(location.pathname + location.hash); return; }   // reload so AI and bank features pick up the change
    clear(); if (say && window.toast) window.toast(say);
  }

  /* ---- bank connections (Plaid): the app shows the card; this does the talking to the server and to Plaid ---- */
  const bankState = { loaded: false, enabled: false, cap: 0, mine: 0, items: [], busy: false, error: '', reconnect: '', last: '' };
  const BANK_ERR = {
    plaid_not_enabled: 'Bank connections come with Premium.',
    plaid_cap_reached: 'You have used all the bank connections your account allows.',
    plaid_global_cap: 'The site has used all its free bank connections.',
    session_expired: 'Your sign-in expired. Sign in again.',
    login_required: 'The bank needs you to sign in again.',
    plaid_error: 'The bank connection had a problem. Try again in a little while.',
    server_error: 'Something went wrong on the server. Try again.'
  };
  const bankTell = () => { try { if (window.iwBankRender) window.iwBankRender(); } catch (e) {} };
  async function bankCall(action, body) {
    try {
      const r = await fetch(cfg.SUPABASE_URL + '/functions/v1/plaid', { method: 'POST', headers: { 'content-type': 'application/json', apikey: cfg.SUPABASE_ANON_KEY, authorization: 'Bearer ' + (session && session.access_token) }, body: JSON.stringify(Object.assign({ action }, body || {})) });
      let data = {}; try { data = await r.json(); } catch (e) {}
      return { ok: r.ok, status: r.status, data };
    } catch (e) { return { ok: false, status: 0, data: { code: 'network' } }; }
  }
  const bankFail = (r, item) => { bankState.error = BANK_ERR[r.data.code] || 'Could not reach the bank service. Try again.'; bankState.reconnect = r.data.code === 'login_required' ? item || '' : ''; };
  async function bankRefresh() {
    const r = await bankCall('status');
    if (r.ok) { Object.assign(bankState, r.data, { loaded: true }); bank.available = true; }
    else if (r.status === 404 || r.status === 0) { bank.available = false; }   // the server piece is not installed yet: hide the card
    else { bank.available = true; bankState.loaded = true; bankState.enabled = false; }
    bankTell();
  }
  function loadPlaid() {
    if (window.Plaid) return Promise.resolve();
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js'; s.onload = res; s.onerror = () => rej(new Error('load')); document.head.appendChild(s); });
  }
  async function bankSync(auto, reset) {
    if (bankState.busy) return; bankState.busy = true; bankState.error = ''; bankState.reconnect = ''; bankTell();
    let pend = false;
    for (const it of bankState.items.slice()) {
      for (let page = 0; page < 6; page++) {
        const r = await bankCall('sync', Object.assign({ item_id: it.item_id }, (reset && page === 0) ? { reset: true } : {}));
        if (!r.ok) { bankFail(r, it.item_id); break; }
        try { if (window.iwApplyBank) window.iwApplyBank(r.data); } catch (e) { bankState.error = 'Could not add the bank data. Nothing was lost; try again.'; break; }
        pend = pend || !!r.data.pending;
        if (!r.data.pending) await bankCall('ack', { item_id: it.item_id, cursor: r.data.next_cursor });
        if (!r.data.more) break;
      }
    }
    bankState.busy = false; bankState.last = new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    try { localStorage.setItem('iw.plaid.last', String(Date.now())); } catch (e) {}
    if (!auto && !bankState.error && window.toast) window.toast(pend ? 'Your bank is still preparing its data. Try again in a few minutes.' : 'Bank updated.');
    bankTell();
  }
  async function bankOpen(token, onDone) {
    try { await loadPlaid(); } catch (e) { bankState.error = 'Could not load the bank connection window. Check your internet and try again.'; bankState.busy = false; bankTell(); return; }
    try { localStorage.setItem('iw.plaid.lt', token); } catch (e) {}
    const h = window.Plaid.create({ token, onSuccess: async (pt, meta) => { await onDone(pt, meta); }, onExit: () => { bankState.busy = false; bankTell(); } });
    h.open();
  }
  const bank = {
    available: false, state: bankState,
    async connect(mode) {
      if (bankState.busy) return; bankState.busy = true; bankState.error = ''; bankTell();
      const r = await bankCall('link_token', { mode });
      if (!r.ok) { bankFail(r); bankState.busy = false; bankTell(); return; }
      await bankOpen(r.data.link_token, async (pt, meta) => {
        const x = await bankCall('exchange', { public_token: pt, institution_name: meta && meta.institution && meta.institution.name });
        bankState.busy = false;
        if (!x.ok) { bankFail(x); bankTell(); return; }
        await bankRefresh(); await bankSync(false);
      });
    },
    async reconnect(itemId) {
      if (bankState.busy) return; bankState.busy = true; bankState.error = ''; bankTell();
      const r = await bankCall('link_token', { item_id: itemId });
      if (!r.ok) { bankFail(r); bankState.busy = false; bankTell(); return; }
      await bankOpen(r.data.link_token, async () => { bankState.busy = false; await bankSync(false); });
    },
    async sync() { await bankSync(false); },
    async resync() { await bankSync(false, true); },
    async remove(itemId) {
      bankState.error = ''; const r = await bankCall('remove', { item_id: itemId });
      if (!r.ok) bankFail(r); else { await bankRefresh(); if (window.toast) window.toast('Connection removed.'); }
      bankTell();
    }
  };
  window.iwBank = bank;
  async function bankStart() {
    await bankRefresh();
    if (/oauth_state_id=/.test(location.search) && bank.available && bankState.enabled) {   // coming back from a bank's own sign-in page
      let tok = ''; try { tok = localStorage.getItem('iw.plaid.lt') || ''; } catch (e) {}
      if (tok) { try { await loadPlaid(); window.Plaid.create({ token: tok, receivedRedirectUri: location.href, onSuccess: async (pt, meta) => { const x = await bankCall('exchange', { public_token: pt, institution_name: meta && meta.institution && meta.institution.name }); if (x.ok) { await bankRefresh(); await bankSync(false); } else { bankFail(x); bankTell(); } }, onExit: () => {} }).open(); } catch (e) {} }
      try { history.replaceState(null, '', location.pathname); } catch (e) {}
    }
    if (!(bank.available && bankState.enabled && bankState.items.length)) return;
    const num = k => { try { return +localStorage.getItem(k) || 0; } catch (e) { return 0; } };
    const nav = (window.performance && performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || {};
    if (nav.type === 'reload' && Date.now() - num('iw.plaid.refresh') > 5 * 60e3) await bankFetchNow();   // you pressed refresh: have the bank checked right now
    else if (Date.now() - num('iw.plaid.last') > 60e3) bankSync(true);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && bankState.items.length && Date.now() - num('iw.plaid.last') > 30 * 60e3) bankSync(true); });
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  /* Ask Plaid to fetch from each bank now, give it a few seconds, then bring the charges in; once more shortly after for slower banks. */
  async function bankFetchNow() {
    try { localStorage.setItem('iw.plaid.refresh', String(Date.now())); } catch (e) {}
    await Promise.all(bankState.items.map(it => bankCall('refresh', { item_id: it.item_id })));
    await sleep(cfg.REFRESH_WAIT_MS != null ? cfg.REFRESH_WAIT_MS : 6000);
    await bankSync(true);
    setTimeout(() => bankSync(true), cfg.REFRESH_SECOND_MS != null ? cfg.REFRESH_SECOND_MS : 25000);
  }

  async function done(s) {
    session = s; hh = await fetchHH(); dataUid = budgetUid(hh, s); loadPrefs(s);
    try { localStorage.setItem('iw.lastUser', JSON.stringify({ id: s.user.id, email: s.user.email || '' })); } catch (e) {}
    const o = document.getElementById('iw-auth'); if (o) o.remove(); chip(); gear(); resolveReady(s);
    setTimeout(premReturn, 300);
    if (navigator.onLine) setTimeout(bankStart, 800); else window.addEventListener('online', () => setTimeout(bankStart, 1500), { once: true });
    setTimeout(() => walkthrough(false), 600); offlinePill();
  }
  /* a small pill while offline */
  function offlinePill() {
    const show = () => { let n = document.getElementById('iw-off'); if (navigator.onLine) { if (n) n.remove(); return; } if (!n) { n = document.createElement('div'); n.id = 'iw-off'; n.setAttribute('role', 'status'); n.textContent = 'Offline · changes save on this device'; document.body.appendChild(n); } };
    window.addEventListener('online', show); window.addEventListener('offline', show); show();
  }

  /* ---- refresh: a home-screen app has no reload button, so give it two ways ---- */
  function refreshNow() {
    document.dispatchEvent(new Event('iw-refresh'));
    const go = () => location.reload();
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {});
      if (window.caches && caches.keys) caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))).then(go, go); else go();
    } catch (e) { go(); }
  }
  (function pullToRefresh() {
    const standalone = () => window.navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    let y0 = null, tip = null;
    const free = () => !document.getElementById('iw-hh') && !document.getElementById('iw-auth') && !document.getElementById('iw-walk');
    const hide = () => { if (tip) { tip.remove(); tip = null; } };
    document.addEventListener('touchstart', e => { y0 = (standalone() && window.scrollY <= 0 && e.touches && e.touches.length === 1 && free()) ? e.touches[0].clientY : null; }, { passive: true });
    document.addEventListener('touchmove', e => {
      if (y0 === null) return; const dy = e.touches[0].clientY - y0;
      if (dy > 30) {
        if (!tip) { tip = document.createElement('div'); tip.style.cssText = 'position:fixed;top:calc(8px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:99997;background:#26303d;color:#e8ecf1;padding:6px 14px;border-radius:16px;font:13px Inter,system-ui,sans-serif'; document.body.appendChild(tip); }
        tip.textContent = dy > 110 ? 'Release to refresh' : 'Pull down to refresh';
      } else hide();
    }, { passive: true });
    document.addEventListener('touchend', e => {
      if (y0 === null) return; const dy = (e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientY : y0) - y0; y0 = null; hide();
      if (dy > 110) refreshNow();
    }, { passive: true });
  })();

  function codeErr(code) { const e = new Error(code); e.code = code; return e; }

  /* ---- db: the app stores small chunks under one collection; we keep them in user_data ---- */
  function makeDb() {
    return {
      doc(path) {
        return { collection(name) {
          const scope = path + '/' + name;
          return {
            doc(id) { return { async set(v) {
              const r = await sb.rpc('put_doc', { p_scope: scope, p_doc: id, p_j: v.j, p_t: v.t });
              if (r.error) throw codeErr(/size|too large/i.test(r.error.message) ? 'quota_exceeded' : 'unavailable');
            } }; },
            onSnapshot(cb, errCb) {
              let stopped = false, busy = false, again = false, timer = null;
              const pull = async () => {
                if (stopped) return; if (busy) { again = true; return; } busy = true;
                try {
                  const r = await sb.from('user_data').select('doc_id,j,t').eq('scope', scope);
                  if (r.error) throw r.error;
                  cb({ docs: (r.data || []).map(x => ({ id: x.doc_id, data: () => ({ j: x.j, t: +x.t }) })) });
                } catch (e) { if (errCb) errCb({ code: 'unavailable' }); }
                busy = false; if (again) { again = false; pull(); }
              };
              const ch = sb.channel('iw-' + scope).on('postgres_changes', { event: '*', schema: 'public', table: 'user_data' }, () => {
                clearTimeout(timer); timer = setTimeout(pull, 400);
              }).subscribe();
              const poll = setInterval(pull, 30000);
              document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pull(); });
              window.addEventListener('online', () => setTimeout(pull, 300));
              pull();
              return () => { stopped = true; clearInterval(poll); try { sb.removeChannel(ch); } catch (e) {} };
            }
          };
        } };
      }
    };
  }

  /* ---- sample: receipt photo -> text, through our own server function ---- */
  async function shrink(file) {
    let bmp; try { bmp = await createImageBitmap(file); } catch (e) { throw codeErr('image_rejected'); }
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
    if (!blob) throw codeErr('image_rejected');
    return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = () => rej(codeErr('image_rejected')); fr.readAsDataURL(blob); });
  }
  /* Claude's answer as JSON. Small slips (code fences, curly quotes, trailing commas) are repaired. */
  function parseJson(t, stop) {
    const x = String(t || '').replace(/```(?:json)?/gi, '').trim(); if (!x) throw codeErr('empty_completion');
    const a = x.indexOf('{'), b = x.lastIndexOf('}');
    if (a < 0 || b < a) throw codeErr(stop === 'max_tokens' ? 'truncated' : 'invalid_json');
    const raw = x.slice(a, b + 1);
    for (const f of [s => s, s => s.replace(/[\u201c\u201d]/g, '"').replace(/,\s*([}\]])/g, '$1')]) { try { return JSON.parse(f(raw)); } catch (e) {} }
    throw codeErr(stop === 'max_tokens' ? 'truncated' : 'invalid_json');
  }
  function makeSample() {
    const fn = async () => { throw codeErr('images_unavailable'); };
    /* Claude features are on only for accounts the admin approved (receipt reads, Ask, the budget builder share one allowance) */
    let aiOn = null;
    const aiKey = () => 'iw.ai.' + (session && session.user.id);
    fn.limits = async () => {
      if (aiOn === null) {
        try { const p = await sb.from('profiles').select('ai_enabled').eq('id', session.user.id).maybeSingle(); if (p.error) throw p.error; let hp = null; try { hp = (await sb.rpc('my_plan')).data; } catch (x) {} aiOn = !!((p.data && p.data.ai_enabled) || (hp && hp.premium)); try { localStorage.setItem(aiKey(), aiOn ? '1' : '0'); } catch (e) {} }
        catch (e) { try { aiOn = localStorage.getItem(aiKey()) === '1'; } catch (x) { aiOn = false; } }
      }
      return aiOn ? { images: { mediaTypes: MEDIA, maxCount: 20 }, text: true, enabled: true } : { images: null, text: false, enabled: false };
    };
    fn.json = async (prompt, opts) => {
      opts = opts || {}; const files = (opts.images || []).slice(0, 20);
      const images = [];
      for (const f of files) images.push({ media_type: 'image/jpeg', data: await shrink(f) });
      if (images.reduce((n, x) => n + x.data.length, 0) > 18e6) throw codeErr('too_big');
      let r;
      try {
        r = await fetch(cfg.SUPABASE_URL + '/functions/v1/read-receipt', {
          method: 'POST', signal: opts.signal,
          headers: { 'content-type': 'application/json', apikey: cfg.SUPABASE_ANON_KEY, authorization: 'Bearer ' + (session && session.access_token) },
          body: JSON.stringify(images.length ? { prompt, images } : { prompt, text: true })
        });
      } catch (e) { throw codeErr(e && e.name === 'AbortError' ? 'cancelled' : 'network'); }
      let body = {}; try { body = await r.json(); } catch (e) {}
      if (r.status === 413) throw codeErr('too_big');
      if (!r.ok) throw codeErr(body.code || 'upstream_error');
      return parseJson(body.text, body.stop);
    };
    return fn;
  }

  /* feedback from the Suggest-a-feature card and the 👍/👎 buttons */
  window.iwSendFeedback = async items => {
    if (!session || !session.access_token || !sb) throw codeErr('unavailable');
    const rows = (items || []).filter(x => x && x.id && ['idea', 'bug', 'rating'].includes(x.kind)).map(x => ({ item_id: String(x.id).slice(0, 60), kind: x.kind, body: x.text ? String(x.text).slice(0, 1000) : null, what: x.what ? String(x.what).slice(0, 80) : null, up: typeof x.up === 'boolean' ? x.up : null }));
    if (!rows.length) return;
    const r = await sb.from('feedback').upsert(rows, { onConflict: 'user_id,item_id', ignoreDuplicates: true });
    if (r.error) throw codeErr('unavailable');
  };

  const NS = { user: { id: async () => dataUid || (session && session.user.id) }, db: null, sample: null };
  window.claude = { use: async name => { await ready; if (name === 'db') return NS.db || (NS.db = makeDb()); if (name === 'sample') return NS.sample || (NS.sample = makeSample()); return NS[name] || null; } };

  function start() {
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || !window.supabase) {
      overlay('<h1 style="font-size:22px">Itemwise is not set up yet</h1><p style="color:#9aa6b5">Add your Supabase address and key to config.js (see README step 5).</p>'); return;
    }
    try { prefs = Object.assign({}, DEFAULT_PREFS, JSON.parse(localStorage.getItem('iw.prefs') || '{}')); applyPrefs(); } catch (e) {}
    pullToRefresh();
    sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    let recovering = false;
    sb.auth.onAuthStateChange((ev, s) => {
      if (ev === 'PASSWORD_RECOVERY') { recovering = true; session = s; showReset(); return; }
      if (ev === 'SIGNED_IN' && s && !recovering) done(s);
      if (ev === 'TOKEN_REFRESHED' && s) session = s;
      if (ev === 'SIGNED_OUT') { session = null; }
    });
    const linkErr = /error_code=(otp_expired|access_denied)/.test(location.hash) ? 'That email link expired or was already used. Sign in below. If it says your email is not confirmed, tap Resend.' : '';
    const offlineStart = () => {   /* no signal and the sign-in could not be checked: open the budget saved on this device */
      let u = null; try { u = JSON.parse(localStorage.getItem('iw.lastUser') || 'null'); } catch (e) {}
      if (!u || navigator.onLine) return false;
      done({ access_token: '', user: { id: u.id, email: u.email, user_metadata: { welcomed: true } }, offline: true });
      window.addEventListener('online', () => location.reload(), { once: true });
      return true;
    };
    sb.auth.getSession().then(r => { const s = r.data && r.data.session; if (s && !recovering) done(s); else if (!recovering && !offlineStart()) showAuth('in', linkErr); }, () => { if (!offlineStart()) showAuth('in', linkErr); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
