/* Cutting Edge admin panel. Talks straight to Supabase; the database rules only let the admin account read leads or change content. */
(function () {
  var CFG = window.CE_CONFIG || {};
  var SB = CFG.supabaseUrl, KEY = CFG.supabaseKey, BUCKET = 'site-photos';
  var STATUSES = ['New', 'Contacted', 'Quoted', 'Booked', 'Done', 'Review asked', 'Lost'];
  var SKEY = 'ce-admin-session';
  var session = null, siteData = { services: [], pages: [] }, current = null;

  /* ---------- small helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'text') e.textContent = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v;
      else if (k === 'checked') e.checked = !!v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    (kids || []).forEach(function (c) { if (c != null && c !== false) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function field(label, input, extra) { return h('label', null, [label, extra || null, input]); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function slugify(s) { return String(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
  function fmt(d) { try { return new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return d; } }
  var toastT;
  function toast(msg, bad) { var t = $('toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, bad ? 6000 : 3000); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  function counter(input, max) {
    var c = h('span', { 'class': 'count' });
    function up() { var n = input.value.length; c.textContent = ' ' + n + ' / ' + max; c.className = 'count' + (n > max ? ' over' : ''); }
    input.addEventListener('input', up); up(); return c;
  }
  // inline "are you sure" without browser dialogs
  function confirmBtn(label, onYes) {
    var wrap = h('span', { 'class': 'confirm' });
    var b = h('button', { type: 'button', 'class': 'btn sm danger', text: label });
    b.onclick = function () {
      wrap.innerHTML = '';
      wrap.appendChild(h('span', { 'class': 'small', text: 'Delete for good?' }));
      wrap.appendChild(h('button', { type: 'button', 'class': 'btn sm danger on', text: 'Yes, delete', onclick: function () { onYes(); } }));
      wrap.appendChild(h('button', { type: 'button', 'class': 'btn sm ghost', text: 'Cancel', onclick: function () { wrap.innerHTML = ''; wrap.appendChild(b); } }));
    };
    wrap.appendChild(b); return wrap;
  }

  /* ---------- auth ---------- */
  function saveSession(s) {
    session = s ? { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600), email: (s.user && s.user.email) || (session && session.email) } : null;
    lsSet(SKEY, session ? JSON.stringify(session) : null);
  }
  function authCall(grant, body) {
    return fetch(SB + '/auth/v1/token?grant_type=' + grant, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error_description || j.msg || j.message || 'Sign-in failed'); return j; }); });
  }
  var refreshing = null;
  function refresh() {
    if (!session || !session.refresh_token) return Promise.reject(new Error('Signed out'));
    if (!refreshing) refreshing = authCall('refresh_token', { refresh_token: session.refresh_token })
      .then(function (j) { saveSession(j); refreshing = null; }, function (e) { refreshing = null; throw e; });
    return refreshing;
  }
  function token() {
    if (!session) return Promise.reject(new Error('Signed out'));
    if (session.expires_at - 60 < Date.now() / 1000) return refresh().then(function () { return session.access_token; });
    return Promise.resolve(session.access_token);
  }
  function signOut() {
    var t = session && session.access_token;
    saveSession(null);
    if (t) fetch(SB + '/auth/v1/logout', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + t } }).catch(function () {});
    showLogin();
  }

  /* ---------- data API ---------- */
  function api(path, opts, retried) {
    opts = opts || {};
    return token().then(function (tk) {
      var headers = { apikey: KEY, Authorization: 'Bearer ' + tk };
      if (opts.body !== undefined && !(opts.body instanceof Blob)) headers['Content-Type'] = 'application/json';
      if (opts.prefer) headers.Prefer = opts.prefer;
      for (var k in (opts.headers || {})) headers[k] = opts.headers[k];
      return fetch(SB + path, { method: opts.method || 'GET', headers: headers, body: opts.body instanceof Blob ? opts.body : (opts.body !== undefined ? JSON.stringify(opts.body) : undefined) });
    }).then(function (r) {
      if (r.status === 401 && !retried) return refresh().then(function () { return api(path, opts, true); });
      if (r.status === 401) { signOut(); throw new Error('Please sign in again.'); }
      return r.text().then(function (t) {
        var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
        if (!r.ok) throw new Error((j && (j.message || j.error || j.msg)) || ('Request failed (' + r.status + ')'));
        return j;
      });
    });
  }
  var db = {
    list: function (t, q) { return api('/rest/v1/' + t + '?' + (q || 'select=*')); },
    insert: function (t, row) { return api('/rest/v1/' + t, { method: 'POST', body: row, prefer: 'return=representation' }).then(function (r) { return r && r[0]; }); },
    upsert: function (t, row, key) { return api('/rest/v1/' + t + '?on_conflict=' + key, { method: 'POST', body: row, prefer: 'return=representation,resolution=merge-duplicates' }).then(function (r) { return r && r[0]; }); },
    update: function (t, col, id, patch) { return api('/rest/v1/' + t + '?' + col + '=eq.' + encodeURIComponent(id), { method: 'PATCH', body: patch, prefer: 'return=representation' }).then(function (r) { return r && r[0]; }); },
    remove: function (t, col, id) { return api('/rest/v1/' + t + '?' + col + '=eq.' + encodeURIComponent(id), { method: 'DELETE' }); }
  };
  function fail(e) { toast(e && e.message ? e.message : 'Something went wrong', true); }

  /* ---------- photos: shrink in the browser, then upload ---------- */
  function shrink(file, max) {
    max = max || 1600;
    return new Promise(function (res, rej) {
      if (!file || !/^image\//.test(file.type)) return rej(new Error('Choose a photo file (JPG or PNG).'));
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.round(img.naturalWidth * s), hh = Math.round(img.naturalHeight * s);
        var c = document.createElement('canvas'); c.width = w; c.height = hh;
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, hh); x.drawImage(img, 0, 0, w, hh);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? res(b) : rej(new Error('Could not read that photo.')); }, 'image/jpeg', 0.78);
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error("This browser can't open that photo. Try a JPG or PNG (iPhone: share it as 'Most Compatible').")); };
      img.src = url;
    });
  }
  function upload(file, name) {
    return shrink(file).then(function (blob) {
      var d = new Date(), p = 'uploads/' + d.getFullYear() + '/' + Date.now() + '-' + (slugify(name || 'photo') || 'photo').slice(0, 40) + '.jpg';
      return api('/storage/v1/object/' + BUCKET + '/' + p, { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'false', 'cache-control': 'max-age=31536000' } })
        .then(function () { return SB + '/storage/v1/object/public/' + BUCKET + '/' + p; });
    });
  }
  // a photo chooser with preview: returns {el, get()} where get() resolves to the new URL (or the current one)
  function imagePicker(label, currentUrl, name) {
    var file = null, prev = h('img', { alt: '', src: currentUrl || null, hidden: !currentUrl });
    var inp = h('input', { type: 'file', accept: 'image/*' });
    inp.onchange = function () { file = inp.files[0] || null; if (file) { prev.src = URL.createObjectURL(file); prev.hidden = false; } };
    var el = h('div', { 'class': 'stack' }, [h('b', { 'class': 'small', text: label }), h('div', { 'class': 'imgpick' }, [prev, inp])]);
    return { el: el, get: function () { return file ? upload(file, name && name()) : Promise.resolve(currentUrl || null); }, has: function () { return !!file || !!currentUrl; } };
  }

  /* ---------- publishing (Netlify build hook) ---------- */
  var hookUrl = null, pubTimer = null;
  /* Publishing is manual: each publish costs Netlify credits, so saves only count up and the button publishes them all at once. */
  function pending() { return +(lsGet('ce-admin-dirty') || 0) || 0; }
  function setPub(state) {
    var p = $('pubState'), n = pending(), b = $('pubBtn');
    b.textContent = n ? 'Publish ' + n + ' change' + (n === 1 ? '' : 's') : 'Publish changes';
    if (state === 'dirty') { p.textContent = n + ' change' + (n === 1 ? '' : 's') + ' not live yet'; p.className = 'pill warn'; }
    else if (state === 'building') { p.textContent = 'Publishing: live in about a minute'; p.className = 'pill ok'; }
    else { p.textContent = 'Site is up to date'; p.className = 'pill'; }
  }
  function changed() { lsSet('ce-admin-dirty', String(pending() + 1)); setPub('dirty'); }
  function publish() {
    if (!pending() && !confirm('Nothing new to publish. Rebuild the site anyway?')) return;
    if (!hookUrl) { toast('Add your Netlify build hook in Settings so changes can go live.', true); return; }
    fetch(hookUrl, { method: 'POST', mode: 'no-cors' }).then(function () {
      lsSet('ce-admin-dirty', null); setPub('building');
      setTimeout(function () { setPub('ok'); }, 90000);
    }).catch(function () { toast('Could not reach Netlify. Try again in a minute.', true); });
  }

  /* ---------- views ---------- */
  var VIEWS = {};
  function show(v) {
    current = v;
    [].forEach.call($('tabs').children, function (b) { if (b.dataset.v === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    var root = $('view'); root.innerHTML = ''; clearInterval(leadTimer);
    lsSet('ce-admin-tab', v);
    VIEWS[v](root);
  }

  /* --- leads --- */
  var leadTimer = null;
  VIEWS.leads = function (root) {
    var rows = [], q = { text: '', status: 'Open', kind: '' };
    var stats = h('div', { 'class': 'stats' }), list = h('div', { 'class': 'list' });
    var search = h('input', { type: 'search', placeholder: 'Search name, phone, town, notes...', 'aria-label': 'Search leads' });
    var stSel = h('select', { 'aria-label': 'Status filter' }, [h('option', { value: 'Open', text: 'Open (not done or lost)' }), h('option', { value: '', text: 'All statuses' })].concat(STATUSES.map(function (s) { return h('option', { value: s, text: s }); })));
    var kSel = h('select', { 'aria-label': 'Type filter' }, [h('option', { value: '', text: 'Quotes and referrals' }), h('option', { value: 'quote', text: 'Quote requests' }), h('option', { value: 'referral', text: 'Referrals' })]);
    search.oninput = function () { q.text = search.value.toLowerCase(); draw(); };
    stSel.onchange = function () { q.status = stSel.value; draw(); };
    kSel.onchange = function () { q.kind = kSel.value; draw(); };
    root.appendChild(h('div', { 'class': 'bar' }, [h('h1', { text: 'Leads' }),
      h('button', { type: 'button', 'class': 'btn sm ghost', text: 'Refresh', onclick: load }),
      h('button', { type: 'button', 'class': 'btn sm ghost', text: 'Download spreadsheet (CSV)', onclick: csv })]));
    root.appendChild(stats);
    root.appendChild(h('div', { 'class': 'filters' }, [search, stSel, kSel]));
    root.appendChild(list);
    function match(r) {
      if (q.kind && r.kind !== q.kind) return false;
      if (q.status === 'Open' && (r.status === 'Done' || r.status === 'Lost')) return false;
      if (q.status && q.status !== 'Open' && r.status !== q.status) return false;
      if (q.text) { var s = [r.name, r.phone, r.email, r.town, r.address, r.message, r.notes, r.referrer_name, (r.services || []).join(' ')].join(' ').toLowerCase(); if (s.indexOf(q.text) < 0) return false; }
      return true;
    }
    function kv(k, v) { return v ? h('p', { 'class': 'kv' }, [h('span', { text: k + ': ' }), v]) : null; }
    function draw() {
      stats.innerHTML = '';
      var weekAgo = Date.now() - 7 * 864e5;
      [['New', rows.filter(function (r) { return r.status === 'New'; }).length], ['This week', rows.filter(function (r) { return new Date(r.created_at) > weekAgo; }).length],
        ['Quoted', rows.filter(function (r) { return r.status === 'Quoted'; }).length], ['Booked', rows.filter(function (r) { return r.status === 'Booked'; }).length],
        ['Done', rows.filter(function (r) { return r.status === 'Done'; }).length], ['Referrals', rows.filter(function (r) { return r.kind === 'referral'; }).length]]
        .forEach(function (s) { stats.appendChild(h('div', null, [h('b', { text: String(s[1]) }), h('span', { text: s[0] })])); });
      list.innerHTML = '';
      var shown = rows.filter(match);
      if (!shown.length) { list.appendChild(h('p', { 'class': 'empty', text: rows.length ? 'No leads match these filters.' : 'No leads yet. Quote requests and referrals from the website show up here.' })); return; }
      shown.forEach(function (r) {
        var sel = h('select', { 'aria-label': 'Status for ' + r.name }, STATUSES.map(function (s) { return h('option', { value: s, text: s, selected: s === r.status ? 'selected' : null }); }));
        sel.onchange = function () {
          var old = r.status;
          db.update('leads', 'id', r.id, { status: sel.value, updated_at: new Date().toISOString() }).then(function () { r.status = sel.value; toast('Status saved'); draw(); }, function (e) { sel.value = old; fail(e); });
        };
        var notes = h('textarea', { placeholder: 'Notes (only you see these)', 'aria-label': 'Notes for ' + r.name, value: r.notes || '' });
        notes.onchange = function () { db.update('leads', 'id', r.id, { notes: notes.value || null, updated_at: new Date().toISOString() }).then(function () { r.notes = notes.value; toast('Notes saved'); }, fail); };
        var tel = (r.phone || '').replace(/[^0-9+]/g, '');
        list.appendChild(h('div', { 'class': 'card lead' }, [
          h('div', null, [
            h('p', { 'class': 'who', style: 'margin:0 0 .3rem' }, [h('b', { text: r.name }), h('span', { 'class': 'tag' + (r.status === 'New' ? ' new' : ''), text: r.kind === 'referral' ? 'Referral' : 'Quote' })]),
            h('p', { 'class': 'kv muted small', style: 'margin-top:0', text: fmt(r.created_at) + (r.source ? ' · from ' + r.source : '') }),
            kv('Phone', r.phone ? h('a', { href: 'tel:' + tel, text: r.phone }) : null),
            kv('Email', r.email ? h('a', { href: 'mailto:' + r.email, text: r.email }) : null),
            kv('Where', [r.address, r.town].filter(Boolean).join(', ')),
            kv('Property', r.property_type), kv('Needs', (r.services || []).join(', ') + (r.weekly_plan ? ' (wants a weekly plan)' : '')),
            kv('Best time', r.best_time), kv('Message', r.message),
            kv('Referred by', r.referrer_name ? r.referrer_name + (r.referrer_phone ? ' · ' + r.referrer_phone : '') : null)
          ]),
          h('div', { 'class': 'side' }, [field('Status', sel), field('Notes', notes), h('div', null, [confirmBtn('Delete', function () {
            db.remove('leads', 'id', r.id).then(function () { rows = rows.filter(function (x) { return x !== r; }); toast('Deleted'); draw(); }, fail);
          })])])
        ]));
      });
    }
    function load() {
      return db.list('leads', 'select=*&order=created_at.desc&limit=1000').then(function (r) { rows = r || []; draw(); }, fail);
    }
    function csv() {
      var cols = ['created_at', 'kind', 'status', 'name', 'phone', 'email', 'property_type', 'address', 'town', 'services', 'weekly_plan', 'best_time', 'message', 'source', 'referrer_name', 'referrer_phone', 'notes'];
      var lines = [cols.join(',')].concat(rows.filter(match).map(function (r) {
        return cols.map(function (c) { var v = r[c]; if (Array.isArray(v)) v = v.join('; '); v = v == null ? '' : String(v); return '"' + v.replace(/"/g, '""') + '"'; }).join(',');
      }));
      var a = h('a', { href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })), download: 'cutting-edge-leads-' + new Date().toISOString().slice(0, 10) + '.csv' });
      document.body.appendChild(a); a.click(); a.remove();
    }
    stats.appendChild(h('p', { 'class': 'empty', text: 'Loading leads...' }));
    load(); leadTimer = setInterval(function () { if (current === 'leads' && !document.hidden) load(); }, 60000);
  };

  /* --- announcements --- */
  VIEWS.announce = function (root) {
    root.appendChild(h('div', { 'class': 'bar' }, [h('h1', { text: 'Announcements' })]));
    root.appendChild(h('div', { 'class': 'help' }, [h('p', { text: 'The newest active announcement shows as an orange bar across the top of every page. It goes live right away (no publishing needed). Leave the dates empty to show it until you turn it off.' })]));
    var msg = h('input', { maxlength: 160, placeholder: 'Now booking spring cleanups. Spots fill fast!' });
    var lurl = h('input', { placeholder: '/#quote or https://...' }), ltext = h('input', { placeholder: 'Get a quote' });
    var s1 = h('input', { type: 'date' }), s2 = h('input', { type: 'date' });
    var form = h('form', { 'class': 'card stack', novalidate: true }, [h('h2', { text: 'New announcement' }), field('Message', msg, counter(msg, 160)),
      h('div', { 'class': 'grid2' }, [field('Button link (optional)', lurl), field('Button text', ltext)]),
      h('div', { 'class': 'grid2' }, [field('Start showing (optional)', s1), field('Stop showing (optional)', s2)]),
      h('div', null, [h('button', { 'class': 'btn', type: 'submit', text: 'Post announcement' })])]);
    form.onsubmit = function (e) {
      e.preventDefault(); if (!msg.value.trim()) return toast('Write the announcement first.', true);
      db.insert('announcements', { message: msg.value.trim(), link_url: lurl.value.trim() || null, link_text: ltext.value.trim() || null, starts_on: s1.value || null, ends_on: s2.value || null, active: true })
        .then(function () { toast('Announcement is live'); form.reset(); load(); }, fail);
    };
    var list = h('div', { 'class': 'list', style: 'margin-top:1rem' });
    root.appendChild(form); root.appendChild(h('h2', { text: 'All announcements', style: 'margin-top:1.6rem' })); root.appendChild(list);
    function load() {
      db.list('announcements', 'select=*&order=created_at.desc').then(function (rows) {
        list.innerHTML = '';
        if (!rows.length) list.appendChild(h('p', { 'class': 'empty', text: 'No announcements yet.' }));
        rows.forEach(function (a) {
          var on = h('input', { type: 'checkbox', checked: a.active });
          on.onchange = function () { db.update('announcements', 'id', a.id, { active: on.checked }).then(function () { toast(on.checked ? 'Showing on the site' : 'Hidden from the site'); }, fail); };
          list.appendChild(h('div', { 'class': 'card item' }, [h('div', { 'class': 'grow' }, [h('b', { text: a.message }),
            h('p', { 'class': 'small muted', style: 'margin:.2rem 0 0', text: (a.link_url ? 'Button: ' + (a.link_text || 'Learn more') + ' → ' + a.link_url + ' · ' : '') + (a.starts_on || a.ends_on ? 'Shows ' + (a.starts_on || 'now') + ' to ' + (a.ends_on || 'until turned off') : 'No dates') })]),
            h('label', { 'class': 'check' }, [on, 'Showing']),
            confirmBtn('Delete', function () { db.remove('announcements', 'id', a.id).then(function () { toast('Deleted'); load(); }, fail); })]));
        });
      }, fail);
    }
    load();
  };

  /* --- blog --- */
  function md(src) {
    var inline = function (t) {
      return esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>')
        .replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/|mailto:|tel:)[^)\s]+)\)/g, function (m, a, u) { return '<a href="' + u.replace(/"/g, '%22') + '">' + a + '</a>'; });
    };
    var out = [], para = [], list = null;
    function flush() { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } if (list) { out.push('<' + list.t + '>' + list.items.map(function (i) { return '<li>' + inline(i) + '</li>'; }).join('') + '</' + list.t + '>'); list = null; } }
    String(src || '').replace(/\r/g, '').split('\n').forEach(function (raw) {
      var line = raw.trim(), m;
      if (!line) return flush();
      if ((m = line.match(/^(#{2,3})\s+(.*)$/))) { flush(); out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>'); return; }
      if ((m = line.match(/^[-*]\s+(.*)$/)) || (m = line.match(/^\d+[.)]\s+(.*)$/))) {
        var t = /^\d/.test(line) ? 'ol' : 'ul';
        if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; }
        if (!list || list.t !== t) { if (list) flush(); list = { t: t, items: [] }; }
        list.items.push(m[1]); return;
      }
      if (list) flush();
      para.push(line);
    });
    flush(); return out.join('\n');
  }
  /* Every town = each place on the Service Cities sheet (siteData.cities) plus any town added only here.
     A town's database row (intro, photos, on/off) is created the first time it is saved. */
  var townsCache = null;
  function getTowns() {
    if (townsCache) return Promise.resolve(townsCache);
    return db.list('towns', 'select=*&order=name.asc').then(function (rows) {
      var bySlug = {}; rows.forEach(function (r) { bySlug[r.slug] = r; });
      var out = (siteData.cities || []).map(function (c) { return { slug: c.slug, name: c.name, county: c.county, type: c.type, auto: c.auto, row: bySlug[c.slug] || null, sheet: true }; });
      rows.forEach(function (r) { if (!out.some(function (t) { return t.slug === r.slug; })) out.push({ slug: r.slug, name: r.name, county: 'Other', type: '', auto: '', row: r, sheet: false }); });
      out.forEach(function (t) { t.hidden = !!(t.row && t.row.active === false); t.mine = !!(t.row && t.row.intro); });
      townsCache = out; return out;
    });
  }
  /* Full-size viewer: click any photo or clip thumbnail in the admin. */
  function openViewer(src, vid, cap) {
    var box = h('div', { 'class': 'viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': cap || 'Photo' });
    var close = h('button', { type: 'button', 'class': 'vclose', 'aria-label': 'Close', text: '×' });
    var media = vid ? h('video', { src: vid, poster: src, controls: true, autoplay: true, muted: true, loop: true, playsinline: true }) : h('img', { src: src, alt: cap || '' });
    box.appendChild(h('div', { 'class': 'vinner' }, [media, cap ? h('p', { text: cap }) : null]));
    box.appendChild(close);
    function done() { document.removeEventListener('keydown', key); box.remove(); }
    function key(e) { if (e.key === 'Escape') done(); }
    close.onclick = done; box.onclick = function (e) { if (e.target === box) done(); };
    document.addEventListener('keydown', key); document.body.appendChild(box); close.focus();
  }
  function thumb(src, vid, cap) {
    var b = h('button', { type: 'button', 'class': 'thumbbtn', 'aria-label': 'View ' + (vid ? 'video' : 'photo') + ' full size' }, [h('img', { src: src, alt: cap || '', loading: 'lazy' }), vid ? h('span', { 'class': 'play', 'aria-hidden': 'true', text: '▶' }) : null]);
    b.onclick = function () { openViewer(src, vid, cap); };
    return b;
  }
  function countyOrder() { return (siteData.counties || []).concat(['Other']); }
  /* A town picker with a search box: tick towns, ticked ones stay listed first. */
  function townPicker(selected) {
    var chosen = {}; (selected || []).forEach(function (s) { chosen[s] = true; });
    var find = h('input', { type: 'search', placeholder: 'Type a town name...', 'aria-label': 'Find a town' });
    var box = h('div', { 'class': 'chkgrid' }, [h('span', { 'class': 'muted small', text: 'Loading towns...' })]), all = [];
    function draw() {
      var q = find.value.trim().toLowerCase(); box.innerHTML = '';
      var list = all.filter(function (t) { return chosen[t.slug] || !q || t.name.toLowerCase().indexOf(q) >= 0; })
        .sort(function (a, b) { return (chosen[b.slug] ? 1 : 0) - (chosen[a.slug] ? 1 : 0) || a.name.localeCompare(b.name); });
      if (!q) list = list.filter(function (t, i) { return chosen[t.slug] || i < 40; });
      list.forEach(function (t) {
        var c = h('input', { type: 'checkbox', checked: !!chosen[t.slug] });
        c.onchange = function () { if (c.checked) chosen[t.slug] = true; else delete chosen[t.slug]; };
        box.appendChild(h('label', { 'class': 'check' }, [c, t.name]));
      });
      if (!q && all.length > list.length) box.appendChild(h('span', { 'class': 'muted small', text: 'Type above to find the other towns.' }));
    }
    find.oninput = draw;
    getTowns().then(function (ts) { all = ts; draw(); }, fail);
    return { el: h('div', { 'class': 'stack' }, [find, box]), get: function () { return Object.keys(chosen); } };
  }
  /* One-town dropdown grouped by county (for photos). */
  function townSelect(current) {
    var sel = h('select', { 'aria-label': 'Town' }, [h('option', { value: '', text: 'No town' })]);
    getTowns().then(function (ts) {
      countyOrder().forEach(function (cn) {
        var g = ts.filter(function (t) { return t.county === cn; }); if (!g.length) return;
        sel.appendChild(h('optgroup', { label: cn === 'Other' ? 'Other' : cn + ' County' }, g.map(function (t) { return h('option', { value: t.slug, text: t.name, selected: t.slug === current ? 'selected' : null }); })));
      });
    });
    return sel;
  }
  function serviceSelect(current) {
    return h('select', { 'aria-label': 'Service' }, [h('option', { value: '', text: 'No service' })].concat(siteData.services.map(function (sv) { return h('option', { value: sv.slug, text: sv.name, selected: sv.slug === current ? 'selected' : null }); })));
  }
  VIEWS.blog = function (root) {
    root.appendChild(h('div', { 'class': 'bar' }, [h('h1', { text: 'Blog' }), h('button', { type: 'button', 'class': 'btn', text: 'New post', onclick: function () { edit(null); } })]));
    root.appendChild(h('div', { 'class': 'help' }, [h('p', { text: 'Posts help Google find you. A good post: a real job (before/after photos), the town it was in, and what you did. Tag the town and service so the post also shows on those pages.' })]));
    var list = h('div', { 'class': 'list' }); root.appendChild(list);
    function load() {
      db.list('posts', 'select=id,slug,title,published,published_at,created_at,cover_url&order=created_at.desc').then(function (rows) {
        list.innerHTML = '';
        if (!rows.length) list.appendChild(h('p', { 'class': 'empty', text: 'No posts yet. Click "New post" to write your first one.' }));
        rows.forEach(function (p) {
          list.appendChild(h('div', { 'class': 'card item' }, [p.cover_url ? h('img', { 'class': 'thumb', src: p.cover_url, alt: '' }) : null,
            h('div', { 'class': 'grow' }, [h('b', { text: p.title }), h('p', { 'class': 'small muted', style: 'margin:.2rem 0 0', text: (p.published ? 'Published ' + fmt(p.published_at) : 'Draft (not on the website)') + ' · /blog/' + p.slug + '/' })]),
            h('button', { type: 'button', 'class': 'btn sm ghost', text: 'Edit', onclick: function () { db.list('posts', 'select=*&id=eq.' + p.id).then(function (r) { edit(r[0]); }, fail); } })]));
        });
      }, fail);
    }
    function edit(p) {
      p = p || { title: '', slug: '', excerpt: '', body: '', towns: [], services: [], published: false };
      root.innerHTML = '';
      var title = h('input', { value: p.title, maxlength: 120 }), slug = h('input', { value: p.slug, placeholder: 'made-from-the-title' }), slugTouched = !!p.slug;
      title.oninput = function () { if (!slugTouched) slug.value = slugify(title.value).slice(0, 80); };
      slug.oninput = function () { slugTouched = true; };
      var excerpt = h('textarea', { value: p.excerpt || '', maxlength: 300, style: 'min-height:70px', placeholder: 'One or two sentences shown on the blog list.' });
      var body = h('textarea', { value: p.body || '', style: 'min-height:320px', placeholder: 'Write the post here.\n\n## A heading\nA paragraph. **Bold words**, and [a link](/services/lawn-care/).\n\n- A list item\n- Another item' });
      var prev = h('div', { 'class': 'preview', hidden: true });
      var prevBtn = h('button', { type: 'button', 'class': 'btn sm ghost', text: 'Preview' });
      prevBtn.onclick = function () { var on = prev.hidden; prev.hidden = !on; body.hidden = on; prevBtn.textContent = on ? 'Back to editing' : 'Preview'; if (on) prev.innerHTML = '<h1>' + esc(title.value) + '</h1>' + md(body.value); };
      var cover = imagePicker('Cover photo', p.cover_url, function () { return slug.value || title.value; });
      var seoT = h('input', { value: p.seo_title || '', placeholder: 'Defaults to the post title' }), seoD = h('textarea', { value: p.seo_description || '', style: 'min-height:70px', placeholder: 'Defaults to the summary' });
      var pub = h('input', { type: 'checkbox', checked: p.published });
      var townPick = townPicker(p.towns);
      var svcChecks = {}, svcBox = h('div', { 'class': 'chkgrid' }, siteData.services.map(function (s) { var c = h('input', { type: 'checkbox', checked: (p.services || []).indexOf(s.slug) >= 0 }); svcChecks[s.slug] = c; return h('label', { 'class': 'check' }, [c, s.name]); }));
      var saveBtn = h('button', { 'class': 'btn', type: 'submit', text: 'Save post' });
      var form = h('form', { 'class': 'stack', novalidate: true }, [
        h('div', { 'class': 'bar' }, [h('h1', { text: p.id ? 'Edit post' : 'New post' }), h('button', { type: 'button', 'class': 'btn sm ghost', text: '← All posts', onclick: function () { show('blog'); } })]),
        h('div', { 'class': 'card stack' }, [field('Title', title, counter(title, 70)), field('Web address', slug, h('span', { 'class': 'count', text: ' cuttingedgelandscapingdesign.com/blog/your-address/' })), field('Summary', excerpt), cover.el]),
        h('div', { 'class': 'card stack' }, [h('div', { 'class': 'row' }, [h('b', { text: 'Post' }), prevBtn]), body, prev,
          h('p', { 'class': 'small muted', style: 'margin:0', text: 'Formatting: start a line with ## for a heading, - for a bullet. **bold**. Links: [words](address).' })]),
        h('div', { 'class': 'grid2' }, [h('div', { 'class': 'card stack' }, [h('b', { text: 'Towns this post is about' }), townPick.el]), h('div', { 'class': 'card stack' }, [h('b', { text: 'Services this post is about' }), svcBox])]),
        h('div', { 'class': 'card stack' }, [h('b', { text: 'Google search listing (optional)' }), field('Search title', seoT, counter(seoT, 60)), field('Search description', seoD, counter(seoD, 155))]),
        h('div', { 'class': 'card row' }, [h('label', { 'class': 'check' }, [pub, 'Published (visible on the website)']), h('span', { style: 'flex:1' }), saveBtn,
          p.id ? confirmBtn('Delete post', function () { db.remove('posts', 'id', p.id).then(function () { toast('Post deleted'); changed(); show('blog'); }, fail); }) : null])
      ]);
      form.onsubmit = function (e) {
        e.preventDefault();
        var s = slugify(slug.value || title.value).slice(0, 80);
        if (!title.value.trim() || !s) return toast('Add a title first.', true);
        saveBtn.disabled = true; saveBtn.textContent = 'Saving...';
        cover.get().then(function (url) {
          var row = { title: title.value.trim(), slug: s, excerpt: excerpt.value.trim() || null, body: body.value, cover_url: url,
            towns: townPick.get(), services: Object.keys(svcChecks).filter(function (k) { return svcChecks[k].checked; }),
            seo_title: seoT.value.trim() || null, seo_description: seoD.value.trim() || null, published: pub.checked, updated_at: new Date().toISOString() };
          if (pub.checked && !p.published_at) row.published_at = new Date().toISOString();
          return p.id ? db.update('posts', 'id', p.id, row) : db.insert('posts', row);
        }).then(function (saved) {
          p = saved || p; slug.value = p.slug; toast(pub.checked ? 'Saved. It goes live after publishing.' : 'Draft saved'); changed();
        }, function (e) { fail(/duplicate|unique/i.test(e.message) ? new Error('Another post already uses that web address. Change it slightly.') : e); })
          .then(function () { saveBtn.disabled = false; saveBtn.textContent = 'Save post'; });
      };
      root.appendChild(form);
    }
    load();
  };

  /* --- photos --- */
  VIEWS.photos = function (root) {
    root.appendChild(h('div', { 'class': 'bar' }, [h('h1', { text: 'Photos' })]));
    root.appendChild(h('div', { 'class': 'help' }, [h('p', { text: 'Work photos appear in the photo row on the home page; before & after pairs get their own slider. Pick a town and the photo also shows first in that town\'s Recent work. Pick a service and it shows on that service page. Photos are shrunk automatically before upload.' })]));
    var kindW = h('input', { type: 'radio', name: 'pk', value: 'work', checked: true }), kindB = h('input', { type: 'radio', name: 'pk', value: 'before_after' });
    var f1 = h('input', { type: 'file', accept: 'image/*' }), f2 = h('input', { type: 'file', accept: 'image/*' }), cap = h('input', { maxlength: 60, placeholder: 'Paver patio in Pepper Pike' });
    var l1 = h('span', { text: 'Photo' }), beforeRow = h('label', { hidden: true }, ['Before photo', f2]);
    function kind() { var b = kindB.checked; beforeRow.hidden = !b; l1.textContent = b ? 'After photo' : 'Photo'; }
    kindW.onchange = kind; kindB.onchange = kind;
    var upTown = townSelect(''), upSvc = serviceSelect('');
    var up = h('button', { 'class': 'btn', type: 'submit', text: 'Upload' });
    var form = h('form', { 'class': 'card stack', novalidate: true }, [h('h2', { text: 'Add photos' }),
      h('div', { 'class': 'row' }, [h('label', { 'class': 'check' }, [kindW, 'Work photo']), h('label', { 'class': 'check' }, [kindB, 'Before & after pair'])]),
      h('div', { 'class': 'grid2' }, [h('label', null, [l1, f1]), beforeRow]), field('Caption', cap, counter(cap, 40)),
      h('div', { 'class': 'grid2' }, [field('Town (optional)', upTown, h('span', { 'class': 'count', text: ' Shows first in that town\'s Recent work' })), field('Service (optional)', upSvc, h('span', { 'class': 'count', text: ' Shows on that service page' }))]),
      h('div', null, [up])]);
    form.onsubmit = function (e) {
      e.preventDefault();
      var isBA = kindB.checked;
      if (!f1.files[0] || (isBA && !f2.files[0])) return toast(isBA ? 'Choose both the before and the after photo.' : 'Choose a photo.', true);
      up.disabled = true; up.textContent = 'Uploading...';
      Promise.all([upload(f1.files[0], cap.value || 'work'), isBA ? upload(f2.files[0], (cap.value || 'work') + '-before') : null])
        .then(function (u) { return db.insert('photos', { kind: isBA ? 'before_after' : 'work', url: u[0], before_url: u[1], caption: cap.value.trim() || null, town: upTown.value || null, service: upSvc.value || null, active: true, sort: 0 }); })
        .then(function () { toast('Photo added'); form.reset(); kind(); changed(); load(); }, fail)
        .then(function () { up.disabled = false; up.textContent = 'Upload'; });
    };
    var grid = h('div', { 'class': 'photos' });
    root.appendChild(form); root.appendChild(h('h2', { text: 'Your uploaded photos', style: 'margin-top:1.6rem' })); root.appendChild(grid);
    root.appendChild(h('p', { 'class': 'small muted', text: 'Lower "order" numbers show first.' }));
    /* Built-in clips and photos (they came with the site): caption, town, service, show/hide. */
    root.appendChild(h('h2', { text: 'Clips & photos built into the site', style: 'margin-top:1.6rem' }));
    root.appendChild(h('p', { 'class': 'small muted', text: 'These show in "Recent work" on service and town pages. Fix a caption, pin one to the town where it was taken, or hide it.' }));
    var bgrid = h('div', { 'class': 'photos' }); root.appendChild(bgrid);
    function svcNames(list) { return (list || []).map(function (k) { var f = siteData.services.filter(function (x) { return x.slug === k; })[0]; return f ? f.name : k; }).join(', '); }
    function loadBuiltIn() {
      db.list('media_edits', 'select=*').then(function (rows) {
        var ed = {}; rows.forEach(function (r) { ed[r.id] = r; });
        bgrid.innerHTML = '';
        (siteData.media || []).forEach(function (m) {
          var e = ed[m.id] || {};
          var c = h('textarea', { value: e.caption || m.cap, 'aria-label': 'Caption', rows: 2, style: 'min-height:62px' }), on = h('input', { type: 'checkbox', checked: !e.hidden });
          var pt = townSelect(e.town || ''), ps = h('select', { 'aria-label': 'Service' }, [h('option', { value: '', text: 'As built: ' + (svcNames(m.svc) || 'none') })].concat(siteData.services.map(function (sv) { return h('option', { value: sv.slug, text: sv.name, selected: sv.slug === e.service ? 'selected' : null }); })));
          var card = h('div', { 'class': 'card photo' + (e.hidden ? ' off' : '') }, [
            h('div', { 'class': 'imgs' }, [thumb(m.img, m.vid, e.caption || m.cap)]),
            h('span', { 'class': 'small muted', text: (m.vid ? 'Video clip' : 'Photo') + ' · click to view' }),
            field('Caption', c), field('Town', pt), field('Service', ps),
            h('div', { 'class': 'row' }, [h('label', { 'class': 'check' }, [on, 'Showing']), h('span', { style: 'flex:1' }), h('button', { type: 'button', 'class': 'btn sm ghost', text: 'Save', onclick: function () {
              var cap = c.value.trim();
              db.upsert('media_edits', { id: m.id, caption: cap && cap !== m.cap ? cap : null, town: pt.value || null, service: ps.value || null, hidden: !on.checked, updated_at: new Date().toISOString() }, 'id')
                .then(function () { toast('Saved'); changed(); card.className = 'card photo' + (on.checked ? '' : ' off'); }, function (x) { fail(/media_edits/.test(x.message) ? new Error('Run the update-8 SQL in Supabase first.') : x); });
            } })])]);
          bgrid.appendChild(card);
        });
      }, function () { bgrid.innerHTML = ''; bgrid.appendChild(h('p', { 'class': 'empty', text: 'Run the update-8 SQL in Supabase to edit these.' })); });
    }
    loadBuiltIn();
    /* Site images: every other photo and video built into the page layouts. */
    root.appendChild(h('h2', { text: 'Site images', style: 'margin-top:1.6rem' }));
    root.appendChild(h('p', { 'class': 'small muted', text: 'The photos and videos built into the page layouts. A caption becomes the photo\'s description for Google and shows under it where the page has a caption. Hiding a gallery photo or before & after pair removes it; hiding a banner puts another photo in its place; hiding a service video leaves its still photo.' }));
    var sgrid = h('div'); root.appendChild(sgrid);
    function loadSiteImages() {
      db.list('media_edits', 'select=*').then(function (rows) {
        var ed = {}; rows.forEach(function (r) { ed[r.id] = r; });
        sgrid.innerHTML = '';
        var list = siteData.siteImages || [], groups = [];
        list.forEach(function (it) { if (groups.indexOf(it.group) < 0) groups.push(it.group); });
        groups.forEach(function (g) {
          var items = list.filter(function (it) { return it.group === g; });
          var grid = h('div', { 'class': 'photos' });
          items.forEach(function (it) {
            var e = ed[it.id] || {}, isVid = it.kind === 'video';
            var c = h('textarea', { value: e.caption || it.alt || '', 'aria-label': 'Caption', rows: 2, style: 'min-height:62px', placeholder: 'Describe the photo' });
            var on = h('input', { type: 'checkbox', checked: !e.hidden });
            var card = h('div', { 'class': 'card photo' + (e.hidden ? ' off' : '') }, [
              h('div', { 'class': 'imgs' }, [thumb(isVid ? it.poster : it.id, isVid ? it.id : null, e.caption || it.alt)]),
              h('span', { 'class': 'small muted', text: it.label + ' · ' + (it.pages === 1 ? 'on 1 page' : 'on ' + it.pages + ' pages') }),
              field('Caption', c),
              h('div', { 'class': 'row' }, [h('label', { 'class': 'check' }, [on, 'Showing']), h('span', { style: 'flex:1' }), h('button', { type: 'button', 'class': 'btn sm ghost', text: 'Save', onclick: function () {
                var cap = c.value.trim();
                db.upsert('media_edits', { id: it.id, caption: cap && cap !== it.alt ? cap : null, town: null, service: null, hidden: !on.checked, updated_at: new Date().toISOString() }, 'id')
                  .then(function () { toast('Saved'); changed(); card.className = 'card photo' + (on.checked ? '' : ' off'); }, fail);
              } })])]);
            grid.appendChild(card);
          });
          sgrid.appendChild(h('details', { 'class': 'card more', style: 'margin-top:.8rem' }, [h('summary', { text: g + ' (' + items.length + ')' }), h('div', { style: 'margin-top:.8rem' }, [grid])]));
        });
      }, function () { sgrid.innerHTML = ''; sgrid.appendChild(h('p', { 'class': 'empty', text: 'Could not load site images. Refresh and try again.' })); });
    }
    loadSiteImages();
    function load() {
      db.list('photos', 'select=*&order=sort.asc,created_at.desc').then(function (rows) {
        grid.innerHTML = '';
        if (!rows.length) grid.appendChild(h('p', { 'class': 'empty', text: 'No uploaded photos yet.' }));
        rows.forEach(function (p) {
          var pt = townSelect(p.town || ''), ps = serviceSelect(p.service || '');
          var on = h('input', { type: 'checkbox', checked: p.active }), c = h('input', { value: p.caption || '', 'aria-label': 'Caption' }), s = h('input', { type: 'number', value: p.sort, style: 'width:5.5rem', 'aria-label': 'Order' });
          var card = h('div', { 'class': 'card photo' + (p.active ? '' : ' off') }, [
            h('div', { 'class': 'imgs' }, [p.before_url ? thumb(p.before_url, null, 'Before') : null, thumb(p.url, null, p.caption || '')]),
            h('span', { 'class': 'small muted', text: p.kind === 'before_after' ? 'Before & after' : 'Work photo' }),
            field('Caption', c), field('Town', pt), field('Service', ps), h('div', { 'class': 'row' }, [field('Order', s), h('label', { 'class': 'check' }, [on, 'Showing'])]),
            h('div', { 'class': 'row' }, [h('button', { type: 'button', 'class': 'btn sm ghost', text: 'Save', onclick: function () {
              db.update('photos', 'id', p.id, { caption: c.value.trim() || null, town: pt.value || null, service: ps.value || null, sort: +s.value || 0, active: on.checked }).then(function () { toast('Saved'); changed(); card.className = 'card photo' + (on.checked ? '' : ' off'); }, fail);
            } }), confirmBtn('Delete', function () { db.remove('photos', 'id', p.id).then(function () { toast('Deleted'); changed(); load(); }, fail); })])]);
          grid.appendChild(card);
        });
      }, fail);
    }
    load();
  };

  /* --- towns --- */
  VIEWS.towns = function (root) {
    var filter = lsGet('ce-town-filter') || 'todo';
    root.appendChild(h('div', { 'class': 'bar' }, [h('h1', { text: 'Towns we serve' }), h('button', { type: 'button', 'class': 'btn sm ghost', text: '+ Town not on the list', onclick: function () { edit(null); } })]));
    var prog = h('div', { 'class': 'card progress' }); root.appendChild(prog);
    var find = h('input', { type: 'search', placeholder: 'Find a town...', 'aria-label': 'Find a town' });
    var seg = h('div', { 'class': 'seg', role: 'group', 'aria-label': 'Show' });
    [['todo', 'Needs my intro'], ['mine', 'Has my intro'], ['all', 'All'], ['hidden', 'Hidden']].forEach(function (f) {
      seg.appendChild(h('button', { type: 'button', text: f[1], 'aria-pressed': String(f[0] === filter), onclick: function () { filter = f[0]; lsSet('ce-town-filter', filter); [].forEach.call(seg.children, function (b) { b.setAttribute('aria-pressed', String(b === this)); }, this); draw(); } }));
    });
    root.appendChild(h('div', { 'class': 'townbar' }, [find, seg]));
    var list = h('div', { 'class': 'tgroups' }); root.appendChild(list);
    var towns = [];
    function visible() {
      var q = find.value.trim().toLowerCase();
      return towns.filter(function (t) {
        if (q) return t.name.toLowerCase().indexOf(q) >= 0;
        return filter === 'all' ? true : filter === 'mine' ? t.mine : filter === 'hidden' ? t.hidden : (!t.mine && !t.hidden);
      });
    }
    function draw() {
      var done = towns.filter(function (t) { return t.mine; }).length, pct = towns.length ? Math.round(done * 100 / towns.length) : 0;
      prog.innerHTML = '';
      prog.appendChild(h('div', { 'class': 'row' }, [h('b', { text: done + ' of ' + towns.length + ' towns have your own intro' }), h('span', { 'class': 'muted small', text: 'Towns without one use an intro the site writes for you.' })]));
      prog.appendChild(h('div', { 'class': 'pbar' }, [h('span', { style: 'width:' + pct + '%' })]));
      list.innerHTML = '';
      var vis = visible();
      if (!vis.length) list.appendChild(h('p', { 'class': 'empty', text: find.value ? 'No town by that name.' : filter === 'todo' ? 'Every town has your intro. Nice work.' : 'Nothing here.' }));
      countyOrder().forEach(function (cn) {
        var g = vis.filter(function (t) { return t.county === cn; }); if (!g.length) return;
        var rows = g.map(function (t) {
          return h('button', { type: 'button', 'class': 'trow', onclick: function () { edit(t); } }, [
            h('span', { 'class': 'tname', text: t.name }),
            h('span', { 'class': 'tag' + (t.hidden ? '' : t.mine ? ' good' : ''), text: t.hidden ? 'Hidden' : t.mine ? 'My intro' : 'Auto intro' }),
            h('span', { 'class': 'tgo', 'aria-hidden': 'true', text: 'Edit ›' })]);
        });
        list.appendChild(h('section', { 'class': 'tgroup' }, [h('h2', null, [cn === 'Other' ? 'Other towns' : cn + ' County', h('span', { 'class': 'muted small', text: '  ' + g.length })]), h('div', { 'class': 'tlist' }, rows)]));
      });
    }
    find.oninput = draw;
    function load() {
      townsCache = null; list.innerHTML = '<p class="muted">Loading towns...</p>';
      getTowns().then(function (ts) { towns = ts; draw(); }, fail);
    }
    function nextAfter(t) {
      var vis = towns.filter(function (x) { return !x.mine && !x.hidden && x.slug !== t.slug; });
      var i = towns.indexOf(t); for (var k = i + 1; k < towns.length; k++) if (vis.indexOf(towns[k]) >= 0) return towns[k];
      return vis[0] || null;
    }
    function edit(t) {
      var isNew = !t; t = t || { slug: '', name: '', county: 'Other', auto: '', row: null, sheet: false };
      var r = t.row || { intro: '', active: true, sort: 100 };
      root.innerHTML = '';
      var name = h('input', { value: t.name, placeholder: 'Town name' });
      var intro = h('textarea', { value: r.intro || '', style: 'min-height:150px', placeholder: 'Example: We mow and maintain about a dozen homes in ' + (t.name || 'this town') + ', mostly around ... We also built a paver patio on ... last summer.' });
      var heroP = imagePicker('Top photo (wide)', r.hero_url, function () { return (t.slug || name.value) + '-top'; }), sideP = imagePicker('Second photo (square)', r.side_url, function () { return (t.slug || name.value) + '-side'; });
      var active = h('input', { type: 'checkbox', checked: r.active !== false });
      var save = h('button', { 'class': 'btn', type: 'submit', text: 'Save' });
      var saveNext = isNew ? null : h('button', { 'class': 'btn ghost', type: 'button', text: 'Save & next town ›' });
      var path = t.slug ? '/landscaping/' + t.slug + '-oh/' : '';
      var pinned = h('div', { 'class': 'stack' }, [h('p', { 'class': 'small muted', style: 'margin:0', text: 'Loading photos pinned to this town...' })]);
      if (t.slug) Promise.all([db.list('media_edits', 'select=id,caption&town=eq.' + encodeURIComponent(t.slug)), db.list('photos', 'select=url,caption&town=eq.' + encodeURIComponent(t.slug))]).then(function (r) {
        pinned.innerHTML = '';
        var items = r[1].map(function (p) { return { img: p.url, vid: null, cap: p.caption }; }).concat(r[0].map(function (e) {
          var m = (siteData.media || []).filter(function (x) { return x.id === e.id; })[0]; return m ? { img: m.img, vid: m.vid, cap: e.caption || m.cap } : null; }).filter(Boolean));
        pinned.appendChild(h('b', { text: items.length ? 'Photos pinned to ' + t.name + ' (' + items.length + ')' : 'No photos pinned to ' + t.name + ' yet' }));
        if (items.length) pinned.appendChild(h('div', { 'class': 'pinrow' }, items.map(function (m) { return thumb(m.img, m.vid, m.cap); })));
        pinned.appendChild(h('p', { 'class': 'small muted', style: 'margin:0', text: 'Pinned photos show first in this town\'s Recent work. To pin more, open the Photos tab and pick ' + t.name + ' as the town.' }));
        pinned.appendChild(h('button', { type: 'button', 'class': 'btn sm ghost', style: 'justify-self:start', text: 'Open the Photos tab', onclick: function () { show('photos'); } }));
      }, function () { pinned.innerHTML = ''; });
      var autoBox = t.auto ? h('div', { 'class': 'autobox' }, [
        h('p', { 'class': 'small muted', style: 'margin:0', text: r.intro ? 'Without your intro, the page would say:' : 'Right now the page says (written by the site):' }),
        h('blockquote', { text: t.auto }),
        h('button', { type: 'button', 'class': 'btn sm ghost', text: 'Start from this text', onclick: function () { intro.value = t.auto; intro.focus(); } })]) : null;
      var form = h('form', { 'class': 'stack', novalidate: true }, [
        h('div', { 'class': 'bar' }, [h('button', { type: 'button', 'class': 'btn sm ghost', text: '‹ All towns', onclick: function () { show('towns'); } }),
          h('h1', { text: isNew ? 'Add a town' : t.name }), path ? h('a', { 'class': 'btn sm ghost', href: path, target: '_blank', rel: 'noopener', text: 'View page ↗' }) : null]),
        t.sheet ? h('p', { 'class': 'muted small', style: 'margin:-.6rem 0 0', text: [t.county + ' County', t.type, path].filter(Boolean).join(' · ') }) : null,
        h('div', { 'class': 'card stack' }, [
          t.sheet ? null : field('Town name', name),
          field('Your intro: 2 or 3 sentences about real work you do here', intro, h('span', { 'class': 'count', text: ' Streets or neighborhoods, the kind of properties, what you do there. Leave empty to use the automatic intro.' })),
          autoBox]),
        h('details', { 'class': 'card more' }, [h('summary', { text: 'Photos, pinned clips and visibility' }), h('div', { 'class': 'stack', style: 'margin-top:.8rem' }, [
          h('div', { 'class': 'grid2' }, [heroP.el, sideP.el]),
          pinned,
          h('label', { 'class': 'check' }, [active, 'Show this town on the website'])])]),
        h('div', { 'class': 'card row savebar' }, [h('span', { style: 'flex:1' }), saveNext, save])
      ]);
      function doSave(goNext) {
        var nm = t.sheet ? t.name : name.value.trim();
        if (!nm) return toast('Add the town name.', true);
        save.disabled = true; if (saveNext) saveNext.disabled = true;
        Promise.all([heroP.get(), sideP.get()]).then(function (u) {
          var row = { slug: t.slug || slugify(nm), name: nm, status: 'core', intro: intro.value.trim() || null, hero_url: u[0], side_url: u[1], sort: r.sort || 100, active: active.checked };
          return isNew ? db.insert('towns', row) : db.upsert('towns', row, 'slug');
        }).then(function () {
          toast('Saved ' + nm); changed(); townsCache = null;
          if (!goNext) return show('towns');
          return getTowns().then(function (ts) { towns = ts; var cur = ts.filter(function (x) { return x.slug === t.slug; })[0] || t; var n = nextAfter(cur); if (n) edit(n); else show('towns'); });
        }, function (e) {
          fail(/duplicate|unique/i.test(e.message) ? new Error('That town is already on the list.') : e); save.disabled = false; if (saveNext) saveNext.disabled = false;
        });
      }
      form.onsubmit = function (e) { e.preventDefault(); doSave(false); };
      if (saveNext) saveNext.onclick = function () { doSave(true); };
      root.appendChild(form);
      window.scrollTo(0, 0);
    }
    load();
  };

  /* --- SEO --- */
  VIEWS.seo = function (root) {
    root.appendChild(h('div', { 'class': 'bar' }, [h('h1', { text: 'Search (SEO)' })]));
    root.appendChild(h('div', { 'class': 'help' }, [h('p', { text: 'This is what Google shows for each page. Leave a box empty to use the default (shown in grey). Aim for under 60 characters for titles and under 155 for descriptions. Put the main keyword near the start.' })]));
    var list = h('div', { 'class': 'list' }); root.appendChild(list);
    Promise.all([db.list('page_seo', 'select=*'), getTowns()]).then(function (r) {
      var saved = {}; (r[0] || []).forEach(function (x) { saved[x.path] = x; });
      var pages = siteData.pages.concat(siteData.services.map(function (s) { return { path: s.path, name: 'Service: ' + s.name, title: s.title, description: s.description }; }))
        .concat(r[1].filter(function (t) { return !t.hidden; }).map(function (t) { return { path: '/landscaping/' + t.slug + '-oh/', name: 'Town: ' + t.name, title: 'Landscaping & Lawn Care in ' + t.name + ', OH | Cutting Edge Landscaping & Design', description: 'Lawn care, landscape design, patios, cleanups and commercial snow plowing for homes, HOAs and businesses in ' + t.name + '...' }; }));
      pages.forEach(function (pg) {
        var s = saved[pg.path] || {};
        var t = h('input', { value: s.title || '', placeholder: pg.title }), d = h('textarea', { value: s.description || '', placeholder: pg.description, style: 'min-height:64px' }), k = h('input', { value: s.keyword || '', placeholder: 'e.g. lawn care beachwood oh' });
        list.appendChild(h('div', { 'class': 'card seo' }, [h('div', { 'class': 'row' }, [h('b', { text: pg.name }), h('a', { 'class': 'path', href: pg.path, target: '_blank', rel: 'noopener', text: pg.path })]),
          field('Search title', t, counter(t, 60)), field('Search description', d, counter(d, 155)), field('Main keyword (for your tracking)', k),
          h('div', null, [h('button', { type: 'button', 'class': 'btn sm', text: 'Save', onclick: function () {
            db.upsert('page_seo', { path: pg.path, title: t.value.trim() || null, description: d.value.trim() || null, keyword: k.value.trim() || null, updated_at: new Date().toISOString() }, 'path')
              .then(function () { toast('Saved'); changed(); }, fail);
          } })])]));
      });
    }, fail);
  };

  /* --- settings --- */
  VIEWS.settings = function (root) {
    root.appendChild(h('div', { 'class': 'bar' }, [h('h1', { text: 'Settings' })]));
    var hook = h('input', { value: hookUrl || '', placeholder: 'https://api.netlify.com/build_hooks/...' });
    root.appendChild(h('div', { 'class': 'card stack' }, [h('h2', { text: 'Publishing' }),
      h('p', { 'class': 'muted', style: 'margin:0', text: 'Saving in the admin does not change the live site. When you are done for the day, click Publish at the top: everything you saved goes live together in about a minute. Each publish uses Netlify credits (about 20 a month on the free plan), so publish once per editing session.' }),
      field('Netlify build hook URL', hook),
      h('div', { 'class': 'row' }, [h('button', { type: 'button', 'class': 'btn', text: 'Save', onclick: function () {
        db.upsert('settings', { key: 'build_hook', value: hook.value.trim() || null }, 'key').then(function () { hookUrl = hook.value.trim() || null; toast('Saved'); }, fail);
      } }), h('button', { type: 'button', 'class': 'btn ghost', text: 'Rebuild the site now', onclick: publish })])]));
    root.appendChild(h('div', { 'class': 'card stack', style: 'margin-top:1rem' }, [h('h2', { text: 'Account' }),
      h('p', { style: 'margin:0', text: 'Signed in as ' + (session && session.email ? session.email : 'admin') + '.' }),
      h('p', { 'class': 'muted small', style: 'margin:0', text: 'Last site build: ' + (siteData.builtAt ? fmt(siteData.builtAt) : 'unknown') + (siteData.usingDb === false ? ' (built without the database: check the Supabase connection)' : '') })]));
  };

  /* ---------- start ---------- */
  function showLogin() { $('app').hidden = true; $('login').hidden = false; setTimeout(function () { $('lemail').focus(); }, 30); }
  function enter() {
    return api('/rest/v1/rpc/is_admin', { method: 'POST', body: {} }).then(function (ok) {
      if (ok !== true) { saveSession(null); showLogin(); var e = $('lerr'); e.textContent = 'This account is not an admin.'; e.hidden = false; return; }
      $('login').hidden = true; $('app').hidden = false;
      db.list('settings', 'select=*&key=eq.build_hook').then(function (r) { hookUrl = r && r[0] && r[0].value || null; }, function () {});
      fetch('/admin/site-data.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { if (d) siteData = d; }).catch(function () {})
        .then(function () { show(lsGet('ce-admin-tab') || 'leads'); });
      setPub(pending() ? 'dirty' : 'ok');
    });
  }
  $('loginForm').onsubmit = function (e) {
    e.preventDefault();
    var b = $('lbtn'), err = $('lerr'); err.hidden = true; b.disabled = true; b.textContent = 'Signing in...';
    authCall('password', { email: $('lemail').value.trim(), password: $('lpass').value })
      .then(function (j) { saveSession(j); $('lpass').value = ''; return enter(); })
      .catch(function (x) { err.textContent = /invalid/i.test(x.message) ? 'Wrong email or password.' : x.message; err.hidden = false; })
      .then(function () { b.disabled = false; b.textContent = 'Sign in'; });
  };
  $('logout').onclick = function () { if (pending() && !confirm(pending() + ' change(s) are saved but not live yet. Sign out without publishing?')) return; signOut(); };
  $('pubBtn').onclick = publish;
  [].forEach.call($('tabs').children, function (b) { b.onclick = function () { show(b.dataset.v); }; });
  window.addEventListener('beforeunload', function (e) { if (pending()) { e.preventDefault(); e.returnValue = ''; } });

  if (!SB || !KEY) { document.body.innerHTML = '<p style="padding:2rem">Missing Supabase settings in config.js.</p>'; return; }
  try { session = JSON.parse(lsGet(SKEY) || 'null'); } catch (e) { session = null; }
  if (session) enter().catch(function () { saveSession(null); showLogin(); }); else showLogin();
})();
