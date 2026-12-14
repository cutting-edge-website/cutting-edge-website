/* Cutting Edge website: visitor-side script */
(function () {
  var CFG = window.CE_CONFIG || {};
  var PHONE = '(216) 282-3995';
  var noMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SERVICES = ["Landscape design", "Hardscape / patio / steps", "Plant & garden installation", "Walkway installation", "Mulch installation", "Lawn maintenance", "Landscape bed maintenance", "Trimming", "Seasonal cleanup", "Leaf & debris hauling", "Lawn reseeding", "Pressure washing", "Stump removal", "Grass removal", "Deck removal", "Commercial snow plowing"];
  var TOWN_NAMES = (window.CE_CONFIG && window.CE_CONFIG.towns) || [];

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
    var quote = $('quote'), box = $('svcChecks'), boxMore = $('svcChecksMore'), moreBtn = $('svcMore'), err = $('q-err'), fsub = $('q-submit'), townIn = $('q-town');
    var source = quote.getAttribute('data-source') || (location.pathname === '/' ? 'home' : location.pathname);
    var POPULAR = ['Lawn maintenance', 'Mulch installation', 'Trimming', 'Seasonal cleanup', 'Hardscape / patio / steps', 'Pressure washing', 'Commercial snow plowing'];
    var showMore = function (open) { boxMore.hidden = !open; moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false'); moreBtn.textContent = open ? 'Fewer services −' : 'More services +'; };
    SERVICES.forEach(function (s, i) {
      var c = h('input', { type: 'checkbox', id: 'svc-' + i, value: s }), l = h('label', { 'for': 'svc-' + i }, s === 'Commercial snow plowing' ? [c, h('span', {}, [s, h('small', { text: 'Commercial properties only. No residential driveways.' })])] : [c, s]);
      if (s === 'Commercial snow plowing') l.className = 'snowopt';
      (POPULAR.indexOf(s) >= 0 ? box : boxMore).appendChild(l); checks[s] = c; c.addEventListener('change', sync);
    });
    moreBtn.addEventListener('click', function () { showMore(boxMore.hidden); });
    var ptypeVal = function () { var r = qform.querySelector('input[name="ptype"]:checked'); return r ? r.value : ''; };
    var bad = function (m, focusEl) { err.textContent = m; err.hidden = false; if (focusEl) focusEl.focus(); };
    var preset = function (o) {
      if (o.svc) o.svc.forEach(function (s) { if (checks[s]) { checks[s].checked = true; if (boxMore.contains(checks[s])) showMore(true); } });
      if (o.type) { var r = qform.querySelector('input[name="ptype"][value="' + o.type + '"]'); if (r) r.checked = true; }
      if (o.town) townIn.value = o.town;
      sync();
    };
    window.__presetQuote = preset;
    try { preset({ svc: JSON.parse(quote.getAttribute('data-svc') || '[]'), type: quote.getAttribute('data-type'), town: quote.getAttribute('data-town') }); } catch (e) {}
    qform.addEventListener('input', function () { err.hidden = true; });

    /* address suggestions (free, OpenStreetMap via Photon); typing your own address always works too */
    (function () {
      var inp = $('q-addr'), list = $('addr-list'), timer = null, items = [], active = -1, lastQ = '', ctrl = null;
      if (!inp || !list || !window.fetch) return;
      function close() { list.hidden = true; list.innerHTML = ''; items = []; active = -1; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); }
      function label(p) {
        var line1 = [p.housenumber, p.street || (p.housenumber ? '' : p.name)].filter(Boolean).join(' ') || p.name || '';
        var town = p.city || p.town || p.village || p.district || p.locality || '';
        return { line1: line1, town: town, full: [line1, town, 'OH', p.postcode].filter(Boolean).join(', ').replace(', OH, ', ', OH ') };
      }
      function pick(i) {
        var it = items[i]; if (!it) return;
        inp.value = it.full;
        var match = TOWN_NAMES.filter(function (t) { return t.toLowerCase() === (it.town || '').toLowerCase(); })[0];
        townIn.value = match || it.town || townIn.value;
        close();
      }
      function render() {
        list.innerHTML = '';
        items.forEach(function (it, i) {
          var li = h('li', { id: 'addr-opt-' + i, role: 'option', 'aria-selected': i === active ? 'true' : 'false' }, [h('b', { text: it.line1 }), h('span', { text: [it.town, 'OH'].filter(Boolean).join(', ') })]);
          li.addEventListener('mousedown', function (e) { e.preventDefault(); pick(i); });
          list.appendChild(li);
        });
        list.appendChild(h('li', { 'class': 'src', 'aria-hidden': 'true', text: 'Suggestions © OpenStreetMap' }));
        list.hidden = !items.length; inp.setAttribute('aria-expanded', items.length ? 'true' : 'false');
        if (active >= 0) inp.setAttribute('aria-activedescendant', 'addr-opt-' + active); else inp.removeAttribute('aria-activedescendant');
      }
      function fetchPhoton(q) {
        var url = 'https://photon.komoot.io/api/?limit=8&lang=en&lat=41.5&lon=-81.5&bbox=-82.3,40.8,-80.5,42.0&q=' + encodeURIComponent(q);
        return fetch(url, ctrl ? { signal: ctrl.signal } : {}).then(function (r) { return r.ok ? r.json() : { features: [] }; })
          .then(function (j) { return (j.features || []).map(function (f) { return f.properties || {}; }); });
      }
      function search(q) {
        if (ctrl && ctrl.abort) ctrl.abort();
        ctrl = window.AbortController ? new AbortController() : null;
        var m = q.match(/^(\d+[a-zA-Z]?)\s+(.{2,})$/), num = m ? m[1] : '', rest = m ? m[2] : q;
        var shape = function (props, addNum) {
          var seen = {};
          return props.filter(function (p) { return (p.state === 'Ohio' || !p.state) && (p.street || p.name) && p.osm_key !== 'boundary' && p.type !== 'city' && p.type !== 'county' && p.type !== 'state'; })
            .map(function (p) {
              // OpenStreetMap often lacks house numbers here: keep the number the visitor typed
              if (addNum && !p.housenumber) { p = Object.assign({}, p, { housenumber: num, street: p.street || p.name }); }
              return label(p);
            })
            .filter(function (x) { if (!x.line1 || seen[x.full]) return false; seen[x.full] = 1; return true; }).slice(0, 5);
        };
        fetchPhoton(q).then(function (props) {
          if (q !== lastQ) return;
          var got = shape(props, !!num);
          if (got.length || !num) { items = got; active = -1; render(); return; }
          return fetchPhoton(rest).then(function (props2) { if (q !== lastQ) return; items = shape(props2, true); active = -1; render(); });
        }).catch(function () {});
      }
      inp.addEventListener('input', function () {
        var q = inp.value.trim(); clearTimeout(timer);
        if (q.length < 4) { close(); return; }
        timer = setTimeout(function () { lastQ = q; search(q); }, 250);
      });
      inp.addEventListener('keydown', function (e) {
        if (list.hidden || !items.length) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % items.length; render(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + items.length) % items.length; render(); }
        else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(active); }
        else if (e.key === 'Escape') close();
      });
      inp.addEventListener('blur', function () { setTimeout(close, 150); });
    })();

    qform.addEventListener('submit', function (e) {
      e.preventDefault(); err.hidden = true;
      var d = { name: val('q-name'), phone: val('q-phone'), email: val('q-email'), type: ptypeVal(), address: val('q-addr'), town: val('q-town'), when: val('q-when'),
        services: SERVICES.filter(function (s) { return checks[s].checked; }), plan: $('q-plan').checked, message: val('q-msg') };
      if (!d.name) return bad('Add your name so we know who to ask for.', $('q-name'));
      if (d.phone.replace(/\D/g, '').length < 10) return bad('Add a phone number with area code so we can call you back.', $('q-phone'));
      fsub.disabled = true; fsub.textContent = 'Sending...';
      var done = function (ok) {
        var v = $('doneView'); v.innerHTML = '';
        if (ok) {
          v.appendChild(h('h3', { text: 'Thanks, ' + d.name.split(' ')[0] + '. Your request is in.' }));
          v.appendChild(h('p', { text: "We'll call you back, usually within one business day. Need us sooner? Call " + PHONE + '.' }));
        } else {
          var s = ['Quote request', 'Name: ' + d.name, 'Phone: ' + d.phone, 'Email: ' + (d.email || '-'), 'Property: ' + (d.type || '-'), 'Address: ' + (d.address || '-'),
            'Services: ' + (d.services.join(', ') || '-'), 'Weekly plan: ' + (d.plan ? 'yes' : 'no'), 'Notes: ' + (d.message || '-')].join('\n');
          v.appendChild(h('h3', { text: "We couldn't send that" }));
          v.appendChild(h('p', { text: 'Something went wrong on our end. Please call or text ' + PHONE + ', or copy your details below and send them to office@cuttingedgecle.com.' }));
          copyBox(s).forEach(function (n) { v.appendChild(n); });
        }
        $('formView').hidden = true; v.hidden = false;
        try { quote.scrollIntoView({ block: 'start', behavior: noMotion ? 'auto' : 'smooth' }); } catch (x) {}
        try { if (ok && window.gtag) window.gtag('event', 'generate_lead', { form: 'quote', source: source }); } catch (x) {}
      };
      if ($('q-hp') && $('q-hp').value) return done(true); // bot
      var row = { kind: 'quote', name: d.name.slice(0, 120), phone: d.phone.slice(0, 40), email: d.email.slice(0, 200) || null, property_type: d.type || null, address: d.address.slice(0, 300) || null,
        town: d.town || null, best_time: d.when || null, services: d.services, weekly_plan: d.plan, message: d.message.slice(0, 4000) || null, source: source.slice(0, 120) };
      Promise.all([saveLead(row), emailLead('quote', { name: d.name, phone: d.phone, email: d.email, property_type: d.type, address: d.address, town: d.town, best_time: d.when,
        services: d.services.join(', '), weekly_plan: d.plan ? 'yes' : 'no', message: d.message, source: source })])
        .then(function (r) { done(r[0] || r[1]); });
    });
    var sb = $('snowbtn');
    if (sb) sb.addEventListener('click', function () { preset({ svc: ['Commercial snow plowing'], type: 'Commercial' }); quote.scrollIntoView({ behavior: noMotion ? 'auto' : 'smooth' }); setTimeout(function () { $('q-name').focus({ preventScroll: true }); }, 500); });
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
      pvid.poster = x.p; if (x.v) pvid.src = x.v; else { pvid.removeAttribute('src'); pvid.load(); } pvid.setAttribute('aria-label', x.c); ptag.textContent = x.c; pt.textContent = x.t; pd.textContent = x.d;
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
    var data; try { data = JSON.parse(dataEl.textContent); } catch (e) { data = []; }
    var pins = Array.isArray(data) ? data : (data.pins || []), area = Array.isArray(data) ? [] : (data.area || []), cover = Array.isArray(data) ? [] : (data.cover || []);
    if (!pins.length) { if (fig) fig.hidden = true; return; }
    var touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    var map = window.L.map(el, { scrollWheelZoom: false, dragging: !touch, tap: false, zoomControl: true, attributionControl: true });
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    var pts = [];
    if (area.length > 2) window.L.polygon(area, { color: '#f15a22', weight: 2, opacity: .8, fillColor: '#f15a22', fillOpacity: .16, interactive: false }).addTo(map);
    if (cover.length) {
      /* one circle per town, drawn solid in their own pane; the pane itself is see-through, so overlaps don't darken */
      map.createPane('cover'); var cp = map.getPane('cover'); cp.style.zIndex = 350; cp.style.opacity = '.22'; cp.style.pointerEvents = 'none';
      var rend = window.L.svg({ pane: 'cover' });
      cover.forEach(function (c) { window.L.circle(c, { radius: 6200, stroke: false, fillColor: '#f15a22', fillOpacity: 1, interactive: false, renderer: rend, pane: 'cover' }).addTo(map); });
    }
    pins.forEach(function (p) {
      var dot = !p.k && !p.me, sz = p.hq ? 38 : p.me ? 30 : dot ? 14 : 28;
      var icon = window.L.divIcon({ className: 'cepin' + (p.hq ? ' hq' : '') + (p.g ? ' grow' : '') + (dot ? ' dot' : '') + (p.me ? ' me' : ''), html: '<span>' + (p.k || '') + '</span>', iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2], popupAnchor: [0, -sz / 2] });
      var m = window.L.marker(p.c, { icon: icon, title: p.n, alt: p.n, riseOnHover: true, zIndexOffset: p.me ? 2000 : p.hq ? 1000 : 0 }).addTo(map);
      var a = document.createElement('a'); a.href = p.u; a.textContent = p.n + ' \u2192';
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
