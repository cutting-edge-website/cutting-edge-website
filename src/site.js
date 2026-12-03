/* Cutting Edge website: visitor-side script */
(function () {
  var CFG = window.CE_CONFIG || {};
  var PHONE = '(216) 282-3995';
  var noMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SERVICES = ["Landscape design", "Hardscape / patio / steps", "Plant & garden installation", "Walkway installation", "Mulch installation", "Lawn maintenance", "Landscape bed maintenance", "Trimming", "Seasonal cleanup", "Leaf & debris hauling", "Lawn reseeding", "Pressure washing", "Stump removal", "Grass removal", "Deck removal", "Commercial snow plowing"];
  var TOWN_NAMES = [].map.call(document.querySelectorAll('#ftown a'), function (a) { return a.textContent; });

  function $(id) { return document.getElementById(id); }
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) { if (k === 'text') e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function play(v) { if (noMotion) { v.controls = true; return; } try { var p = v.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }
  function val(id) { var e = $(id); return e ? e.value.trim() : ''; }

  /* ---------- saving leads: Supabase (lead board) + Netlify Forms (email alert) ---------- */
  function saveLead(row) {
    if (!CFG.supabaseUrl) return Promise.resolve(false);
    return fetch(CFG.supabaseUrl + '/rest/v1/leads', {
      method: 'POST',
      headers: { apikey: CFG.supabaseKey, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(row)
    }).then(function (r) { return r.ok; }).catch(function () { return false; });
  }
  function emailLead(form, fields) {
    var body = new URLSearchParams();
    body.append('form-name', form);
    Object.keys(fields).forEach(function (k) { body.append(k, fields[k] == null ? '' : String(fields[k])); });
    return fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() })
      .then(function (r) { return r.ok; }).catch(function () { return false; });
  }
  function copyBox(text) {
    var pre = h('pre', { text: text }), b = h('button', { type: 'button', 'class': 'btn dark sm', text: 'Copy details' });
    b.onclick = function () {
      try { navigator.clipboard.writeText(text).then(function () { b.textContent = 'Copied'; }, function () {}); } catch (e) {}
    };
    return [pre, b];
  }

  /* ---------- announcement: refresh live so changes show without a rebuild ---------- */
  (function () {
    var bar = $('announce'); if (!bar || !CFG.supabaseUrl) return;
    var today = new Date(); var d = today.getFullYear() + '-' + ('0' + (today.getMonth() + 1)).slice(-2) + '-' + ('0' + today.getDate()).slice(-2);
    fetch(CFG.supabaseUrl + '/rest/v1/announcements?select=message,link_url,link_text,starts_on,ends_on&active=eq.true&order=created_at.desc', { headers: { apikey: CFG.supabaseKey } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (rows) {
        if (!rows) return;
        var a = rows.filter(function (x) { return (!x.starts_on || x.starts_on <= d) && (!x.ends_on || x.ends_on >= d); })[0];
        if (!a) { bar.hidden = true; return; }
        $('announce-text').textContent = a.message;
        var l = $('announce-link');
        if (a.link_url) { l.href = a.link_url; l.textContent = a.link_text || 'Learn more'; l.hidden = false; } else l.hidden = true;
        bar.hidden = false;
      }).catch(function () {});
  })();

  /* ---------- quote funnel (on every page that has #quote) ---------- */
  var qform = $('quoteForm'), checks = {};
  function sync() {
    var picked = $('picked'), pickedN = $('pickedN');
    if (picked) {
      var n = SERVICES.filter(function (s) { return checks[s] && checks[s].checked; }).length;
      picked.hidden = n === 0; pickedN.textContent = n + ' service' + (n === 1 ? '' : 's') + ' on your quote';
    }
    if (window.__refreshAdd) window.__refreshAdd();
  }
  if (qform) {
    var quote = $('quote'), box = $('svcChecks'), err = $('q-err'), steps = [].slice.call(qform.querySelectorAll('.fs')),
      fnext = $('fnext'), fback = $('fback'), fsub = $('q-submit'), fstep = $('fstep'), fbar = $('fbar'), townSel = $('q-town'), step = 1;
    var source = quote.getAttribute('data-source') || (location.pathname === '/' ? 'home' : location.pathname);
    SERVICES.forEach(function (s, i) {
      var c = h('input', { type: 'checkbox', id: 'svc-' + i, value: s }), l = h('label', { 'for': 'svc-' + i }, [c, s]);
      box.appendChild(l); checks[s] = c; c.addEventListener('change', sync);
    });
    townSel.appendChild(h('option', { value: '', text: 'Choose your town' }));
    TOWN_NAMES.forEach(function (t) { townSel.appendChild(h('option', { value: t, text: t })); });
    townSel.appendChild(h('option', { value: 'Other', text: 'Other / not listed' }));
    var ptypeVal = function () { var r = qform.querySelector('input[name="ptype"]:checked'); return r ? r.value : ''; };
    var go = function (n) {
      step = n; steps.forEach(function (s) { s.hidden = +s.getAttribute('data-step') !== n; });
      fstep.textContent = 'Step ' + n + ' of 4'; fbar.style.width = (n * 25) + '%'; fback.hidden = n === 1; fnext.hidden = n === 4; fsub.hidden = n !== 4; err.hidden = true;
    };
    var bad = function (m) { err.textContent = m; err.hidden = false; };
    fnext.addEventListener('click', function () {
      var none = !SERVICES.some(function (c) { return checks[c].checked; }) && !$('q-plan').checked;
      if (step === 1 && none && fnext.dataset.skip !== '1') { fnext.dataset.skip = '1'; fnext.textContent = 'Skip this step'; return bad('Pick at least one service, or skip and tell us in the notes.'); }
      if (step === 2 && !ptypeVal()) return bad('Choose the type of property.');
      fnext.textContent = 'Next'; delete fnext.dataset.skip; go(step + 1);
    });
    fback.addEventListener('click', function () { go(step - 1); });
    qform.addEventListener('change', function (e) {
      if (e.target.name === 'ptype' && step === 2) setTimeout(function () { go(3); }, 180);
      if (step === 1 && fnext.dataset.skip === '1') { delete fnext.dataset.skip; fnext.textContent = 'Next'; err.hidden = true; }
    });
    var preset = function (o) {
      if (o.svc) o.svc.forEach(function (s) { if (checks[s]) checks[s].checked = true; });
      if (o.type) { var r = qform.querySelector('input[name="ptype"][value="' + o.type + '"]'); if (r) r.checked = true; }
      if (o.town) townSel.value = o.town;
      sync(); if (o.step) go(o.step);
    };
    window.__presetQuote = preset;
    try { preset({ svc: JSON.parse(quote.getAttribute('data-svc') || '[]'), type: quote.getAttribute('data-type'), town: quote.getAttribute('data-town') }); } catch (e) {}
    qform.addEventListener('submit', function (e) {
      e.preventDefault(); err.hidden = true;
      var d = { name: val('q-name'), phone: val('q-phone'), email: val('q-email'), type: ptypeVal(), address: val('q-addr'), town: val('q-town'), when: val('q-when'),
        services: SERVICES.filter(function (s) { return checks[s].checked; }), plan: $('q-plan').checked, message: val('q-msg') };
      if (!d.name || !d.phone) return bad('Add your name and a phone number so we can reach you.');
      fsub.disabled = true; fsub.textContent = 'Sending...';
      var done = function (ok) {
        var v = $('doneView'); v.innerHTML = '';
        if (ok) {
          v.appendChild(h('h3', { text: 'Thanks, ' + d.name.split(' ')[0] + '. Your request is in.' }));
          v.appendChild(h('p', { text: "We'll call you back, usually within one business day. Need us sooner? Call " + PHONE + '.' }));
        } else {
          var s = ['Quote request', 'Name: ' + d.name, 'Phone: ' + d.phone, 'Email: ' + (d.email || '-'), 'Property: ' + (d.type || '-'), 'Address: ' + (d.address || '-') + (d.town ? ', ' + d.town : ''),
            'Services: ' + (d.services.join(', ') || '-'), 'Weekly plan: ' + (d.plan ? 'yes' : 'no'), 'Notes: ' + (d.message || '-')].join('\n');
          v.appendChild(h('h3', { text: "We couldn't send that" }));
          v.appendChild(h('p', { text: 'Something went wrong on our end. Please call or text ' + PHONE + ', or copy your details below and send them to office@cuttingedgecle.com.' }));
          copyBox(s).forEach(function (n) { v.appendChild(n); });
        }
        $('formView').hidden = true; v.hidden = false;
        try { if (ok && window.gtag) window.gtag('event', 'generate_lead', { form: 'quote', source: source }); } catch (x) {}
      };
      if ($('q-hp') && $('q-hp').value) return done(true); // bot
      var row = { kind: 'quote', name: d.name.slice(0, 120), phone: d.phone.slice(0, 40), email: d.email.slice(0, 200) || null, property_type: d.type || null, address: d.address.slice(0, 300) || null,
        town: d.town || null, best_time: d.when || null, services: d.services, weekly_plan: d.plan, message: d.message.slice(0, 4000) || null, source: source.slice(0, 120) };
      Promise.all([saveLead(row), emailLead('quote', { name: d.name, phone: d.phone, email: d.email, property_type: d.type, address: d.address, town: d.town, best_time: d.when,
        services: d.services.join(', '), weekly_plan: d.plan ? 'yes' : 'no', message: d.message, source: source })])
        .then(function (r) { done(r[0] || r[1]); });
    });
    go(1);
    var sb = $('snowbtn');
    if (sb) sb.addEventListener('click', function () { preset({ svc: ['Commercial snow plowing'], type: 'Commercial', step: 3 }); quote.scrollIntoView({ behavior: noMotion ? 'auto' : 'smooth' }); });
  }

  /* ---------- home: service explorer tabs ---------- */
  (function () {
    var dataEl = $('tabs-data'), tabs = $('tabs'); if (!dataEl || !tabs) return;
    var D = JSON.parse(dataEl.textContent), T = D.tabs, KEYS = D.keys;
    var pvid = $('pvid'), ptag = $('ptag'), pt = $('pt'), pd = $('pd'), pl = $('pl'), padd = $('padd'), cur = 0, btns = [], seen = false;
    function refreshAdd() { var all = T[cur].s.every(function (s) { return checks[s] && checks[s].checked; }); padd.textContent = all ? 'Added to your quote' : 'Add to my quote'; padd.disabled = all; }
    window.__refreshAdd = refreshAdd;
    function show(i, user) {
      cur = i; var x = T[i];
      btns.forEach(function (b, k) { b.setAttribute('aria-selected', k === i ? 'true' : 'false'); b.tabIndex = k === i ? 0 : -1; });
      pvid.poster = x.p; pvid.src = x.v; pvid.setAttribute('aria-label', x.c); ptag.textContent = x.c; pt.textContent = x.t; pd.textContent = x.d;
      var pm = $('pmore'); if (pm) pm.href = '/services/' + KEYS[i] + '/';
      pl.innerHTML = ''; x.b.forEach(function (s) { pl.appendChild(h('li', { text: s })); }); refreshAdd();
      if (user || seen) play(pvid);
    }
    T.forEach(function (x, i) {
      var b = h('button', { type: 'button', 'class': 'tab', role: 'tab' }, [h('span', { text: x.t }), h('small', { text: '0' + (i + 1) })]);
      b.addEventListener('click', function () { show(i, true); });
      b.addEventListener('keydown', function (e) {
        var d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
        if (d) { e.preventDefault(); var n = (i + d + T.length) % T.length; show(n, true); btns[n].focus(); }
      });
      tabs.appendChild(b); btns.push(b);
    });
    padd.addEventListener('click', function () { T[cur].s.forEach(function (s) { if (checks[s]) checks[s].checked = true; }); sync(); });
    show(0); sync();
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { es.forEach(function (e) { seen = e.isIntersecting; if (seen) play(pvid); else { try { pvid.pause(); } catch (x) {} } }); }, { threshold: .3 }).observe(pvid);
  })();

  /* ---------- before/after sliders, process steps, service-page video ---------- */
  [].forEach.call(document.querySelectorAll('.ba'), function (b) { var inp = b.querySelector('input'); function up() { b.style.setProperty('--pos', inp.value + '%'); } inp.addEventListener('input', up); up(); });
  var procSteps = [].slice.call(document.querySelectorAll('.steps details'));
  procSteps.forEach(function (d) { d.addEventListener('toggle', function () { if (d.open) procSteps.forEach(function (o) { if (o !== d) o.open = false; }); }); });
  [].forEach.call(document.querySelectorAll('[data-pick]'), function (a) { a.addEventListener('click', function () { var s = a.getAttribute('data-pick'); if (checks[s]) { checks[s].checked = true; sync(); } }); });
  [].forEach.call(document.querySelectorAll('video[data-autoplay]'), function (v) {
    v.muted = true;
    if (!noMotion && 'IntersectionObserver' in window) new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) play(v); else { try { v.pause(); } catch (x) {} } }); }, { threshold: .3 }).observe(v);
    else v.controls = true;
  });

  /* ---------- "Towns we serve" live map (Leaflet + OpenStreetMap) ---------- */
  (function () {
    var el = $('svcmap'), dataEl = $('map-data');
    if (!el || !dataEl) return;
    var fig = el.closest('figure');
    if (!window.L) { if (fig) fig.hidden = true; return; } // map library didn't load: the town list still works
    var pins; try { pins = JSON.parse(dataEl.textContent); } catch (e) { pins = []; }
    if (!pins.length) { if (fig) fig.hidden = true; return; }
    var touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    var map = window.L.map(el, { scrollWheelZoom: false, dragging: !touch, tap: false, zoomControl: true, attributionControl: true });
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    var pts = [];
    pins.forEach(function (p) {
      var icon = window.L.divIcon({ className: 'cepin' + (p.hq ? ' hq' : '') + (p.g ? ' grow' : ''), html: '<span>' + p.k + '</span>', iconSize: p.hq ? [38, 38] : [28, 28], iconAnchor: p.hq ? [19, 19] : [14, 14], popupAnchor: [0, -14] });
      var m = window.L.marker(p.c, { icon: icon, title: p.n, alt: p.n, riseOnHover: true, zIndexOffset: p.hq ? 1000 : 0 }).addTo(map);
      var a = document.createElement('a'); a.href = p.u; a.textContent = p.n + (p.hq ? ' (our base)' : '') + ' \u2192';
      m.bindPopup(a);
      pts.push(p.c);
    });
    var fit = function () { map.invalidateSize(); map.fitBounds(pts, { padding: [30, 30], maxZoom: 11 }); };
    fit(); window.addEventListener('load', fit);
    // when the map first scrolls into view, make sure it's sized right (it may have been laid out while hidden)
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es, o) { if (es[0].isIntersecting) { fit(); o.disconnect(); } }).observe(el);
    if (touch) { var n = document.createElement('p'); n.className = 'maphint'; n.textContent = 'Use two fingers or the + / \u2212 buttons to zoom.'; fig.appendChild(n); }
  })();

  /* ---------- review QR ---------- */
  var qr = $('qr');
  if (qr && window.qrcode) { try { var qrc = window.qrcode(0, 'M'); qrc.addData(qr.getAttribute('data-url')); qrc.make(); qr.innerHTML = qrc.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); } catch (e) {} }

  /* ---------- referral form ---------- */
  var rf = $('referForm');
  if (rf) rf.addEventListener('submit', function (e) {
    e.preventDefault();
    var d = { you: val('r-you'), yphone: val('r-yphone'), name: val('r-name'), contact: val('r-phone'), note: val('r-note') }, re = $('r-err'), out = $('referDone');
    if (!d.you || !d.name || !d.contact) { re.textContent = 'Add your name and theirs, plus a way to reach them.'; re.hidden = false; return; }
    var btn = rf.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Sending...';
    var finish = function (ok) {
      out.innerHTML = '';
      if (ok) { out.appendChild(h('h3', { text: 'Thank you, ' + d.you.split(' ')[0] + '!' })); out.appendChild(h('p', { text: "We'll reach out to " + d.name + ' and let you know how it goes.' })); }
      else {
        out.appendChild(h('h3', { text: "We couldn't send that" })); out.appendChild(h('p', { text: 'Please text these details to ' + PHONE + '.' }));
        copyBox('Referral\nFrom: ' + d.you + ' ' + d.yphone + '\nFor: ' + d.name + ' ' + d.contact + '\nNeeds: ' + (d.note || '-')).forEach(function (n) { out.appendChild(n); });
      }
      rf.hidden = true; out.hidden = false;
    };
    if ($('r-hp') && $('r-hp').value) return finish(true);
    var isEmail = d.contact.indexOf('@') > 0;
    Promise.all([
      saveLead({ kind: 'referral', name: d.name.slice(0, 120), phone: isEmail ? null : d.contact.slice(0, 40), email: isEmail ? d.contact.slice(0, 200) : null, message: d.note.slice(0, 4000) || null,
        referrer_name: d.you.slice(0, 120), referrer_phone: d.yphone.slice(0, 40) || null, source: 'refer' }),
      emailLead('referral', { referrer_name: d.you, referrer_phone: d.yphone, name: d.name, contact: d.contact, message: d.note })
    ]).then(function (r) { finish(r[0] || r[1]); });
  });
})();
