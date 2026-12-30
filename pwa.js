/* IW MAP FINDER v3.15 — phone app layer.
   Adds: installable app (manifest + service worker), an offline state that says what is
   saved, a directions button that hands the route to the phone's own maps app, and the
   touch fixes for a phone screen. Everything here is additive and guarded: if a hook is
   missing the page carries on exactly as it did before. */
(function () {
  'use strict';

  var VERSION = 'v3.15';
  var CACHE_TAG = 'v3.15-1';
  var SW_URL = './sw.js';
  var LS_DISMISS = 'iwmap_pwa_install_dismissed';
  var LS_PREFETCH = 'iwmap_pwa_prefetched_' + CACHE_TAG;
  var isHttp = location.protocol === 'http:' || location.protocol === 'https:';

  var STR = {
    en: {
      installTitle: 'Install on this phone',
      installBody: 'Adds IW MAP FINDER to the home screen and opens it full screen, like an app. No store, no account.',
      installBtn: 'Install',
      laterBtn: 'Not now',
      installIos: 'On iPhone: open this page in Safari, tap Share, then "Add to Home Screen".',
      installDone: 'Installed on this phone.',
      installBlocked: 'The browser did not offer the install prompt. On Android: menu ⋮, then "Install app" or "Add to Home screen".',
      offlineTitle: 'Offline',
      offlineChip: 'Showing what this phone has saved.',
      offTitle: 'Offline on this phone',
      offBody: 'The address data is saved here, so reading an address and checking it keeps working without a connection.',
      offCoreOk: 'Address data saved',
      offCoreWait: 'Address data still downloading',
      offAreas: '{n} area files saved',
      offNone: 'No area files saved yet',
      saveArea: 'Save this area',
      saveNeed: 'Type an area name first, then save it.',
      saveBusy: 'Saving {a}…',
      saveDone: '{a} is saved on this phone.',
      saveFail: 'Could not save {a}. Check the connection and try again.',
      saveNoArea: 'That area is not in the saved area list.',
      offNote: 'The base map is saved as you look at it, so a place you have never opened shows a blank background offline. Addresses, blocks and areas still read from the saved data.',
      dirs: 'Directions',
      dirsNote: 'opens {app}',
      dirsAria: 'Open the route in the phone maps app',
      offlineSearch: 'You are offline: search needs a connection.',
      offlineArea: 'You are offline and {a} is not saved on this phone. Open it once with a connection, then it stays available.',
      offlineErr: 'Offline — this data is not saved on this phone.',
      layers: 'Layers',
      appGoogle: 'Google Maps',
      appApple: 'Apple Maps'
    },
    ar: {
      installTitle: 'ثبّت التطبيق على الموبايل',
      installBody: 'بيضيف IW MAP FINDER لشاشة الموبايل ويفتحها كاملة زي أي تطبيق. من غير متجر ومن غير حساب.',
      installBtn: 'تثبيت',
      laterBtn: 'مش دلوقتي',
      installIos: 'على الآيفون: افتح الصفحة في سفاري، اضغط زر المشاركة، وبعدها «إضافة إلى الشاشة الرئيسية».',
      installDone: 'متثبّت على الموبايل.',
      installBlocked: 'المتصفح ماعرضش التثبيت. على أندرويد: من قائمة ⋮ اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».',
      offlineTitle: 'أوفلاين',
      offlineChip: 'بيتم عرض اللي محفوظ على الموبايل.',
      offTitle: 'العمل أوفلاين على الموبايل',
      offBody: 'بيانات العناوين محفوظة هنا، فقراءة العنوان وفحصه بتفضل شغالة من غير إنترنت.',
      offCoreOk: 'بيانات العناوين محفوظة',
      offCoreWait: 'بيانات العناوين لسه بتتحمّل',
      offAreas: '{n} ملف منطقة محفوظ',
      offNone: 'مفيش ملفات مناطق محفوظة لسه',
      saveArea: 'احفظ المنطقة دي',
      saveNeed: 'اكتب اسم المنطقة الأول، وبعدين احفظها.',
      saveBusy: 'بيتم حفظ {a}…',
      saveDone: '{a} اتحفظت على الموبايل.',
      saveFail: 'مقدرتش أحفظ {a}. اتأكد من الاتصال وجرب تاني.',
      saveNoArea: 'المنطقة دي مش في قائمة المناطق المحفوظة.',
      offNote: 'الخريطة الأساسية بتتحفظ وأنت بتتصفح، فالمكان اللي مفتحتهوش قبل كده هيبان فاضي أوفلاين. العناوين والقطع والمناطق بتتقري من البيانات المحفوظة.',
      dirs: 'الاتجاهات',
      dirsNote: 'بيفتح {app}',
      dirsAria: 'افتح الطريق في تطبيق الخرائط على الموبايل',
      offlineSearch: 'أنت أوفلاين: البحث محتاج اتصال.',
      offlineArea: 'أنت أوفلاين و{a} مش محفوظة على الموبايل. افتحها مرة واحدة وانت متصل، وبعدها هتفضل متاحة.',
      offlineErr: 'أوفلاين — البيانات دي مش محفوظة على الموبايل.',
      layers: 'الطبقات',
      appGoogle: 'خرائط جوجل',
      appApple: 'خرائط آبل'
    }
  };

  function $(id) { return document.getElementById(id); }
  function lang() { return document.documentElement.getAttribute('lang') === 'ar' ? 'ar' : 'en'; }
  function t(k, v) {
    var s = (STR[lang()] && STR[lang()][k]) || STR.en[k] || k;
    if (v) Object.keys(v).forEach(function (key) { s = s.replace(new RegExp('\\{' + key + '\\}', 'g'), v[key]); });
    return s;
  }
  function isIOS() {
    var ua = navigator.userAgent || '';
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  }
  function isStandalone() {
    try { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; }
  }
  function appName() { return isIOS() ? t('appApple') : t('appGoogle'); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  var ICON_ROUTE = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M21.7 11.3 12.7 2.3a1 1 0 0 0-1.4 0l-9 9a1 1 0 0 0 0 1.4l1.1 1.1a1 1 0 0 0 1.4 0l.6-.6V19a1 1 0 0 0 1 1h4v-5h4v5h4a1 1 0 0 0 1-1v-5.8l.6.6a1 1 0 0 0 1.4 0l1.1-1.1a1 1 0 0 0 0-1.4Z" opacity="0"/><path d="M21.4 15.6 15 9.2V4.5l6.4 6.4a1 1 0 0 1 0 1.4v3.3ZM3 15.6V12l8.6-8.6a1 1 0 0 1 1.4 0l2 2L3 15.6ZM13 21v-4.5l3-3 5 5V21h-8Z"/></svg>';

  /* ---------------- what we insert ---------------- */
  function buildDom() {
    var mapTop = $('mapTop');
    if (mapTop && !$('pwaNet')) {
      var net = document.createElement('div');
      net.id = 'pwaNet';
      net.className = 'pwa-net';
      net.setAttribute('hidden', '');
      net.innerHTML = '<i class="pwa-dot"></i><b data-pwa="offlineTitle">Offline</b><span data-pwa="offlineChip">Showing what this phone has saved.</span>';
      mapTop.insertBefore(net, mapTop.firstChild);
    }

    var body = $('body');
    if (body && !$('pwaInstallCard')) {
      var card = document.createElement('div');
      card.className = 'card pwa-install';
      card.id = 'pwaInstallCard';
      card.setAttribute('hidden', '');
      card.innerHTML = '<h2 data-pwa="installTitle">Install on this phone</h2>'
        + '<div class="pwa-body" data-pwa="installBody"></div>'
        + '<div class="btnrow"><button type="button" class="primary" id="pwaInstallBtn" data-pwa="installBtn">Install</button>'
        + '<button type="button" class="ghost" id="pwaInstallLater" data-pwa="laterBtn">Not now</button></div>'
        + '<div class="pwa-note" id="pwaInstallNote"></div>';
      body.insertBefore(card, body.firstChild);
    }

    var resAr = $('resAddrAr');
    if (resAr && !$('pwaDirsRow')) {
      var row = document.createElement('div');
      row.className = 'pwa-dirs';
      row.id = 'pwaDirsRow';
      row.setAttribute('hidden', '');
      row.innerHTML = '<a class="pwa-dirs-btn" id="pwaDirs" href="#" target="_blank" rel="noopener">' + ICON_ROUTE
        + '<span data-pwa="dirs">Directions</span></a>'
        + '<div class="pwa-dirs-note" id="pwaDirsNote"></div>';
      resAr.parentNode.insertBefore(row, resAr.nextSibling);
    }

    var addrBar = $('addrBar');
    if (addrBar && !$('pwaABar')) {
      var ab = document.createElement('div');
      ab.className = 'pwa-abar';
      ab.id = 'pwaABar';
      ab.setAttribute('hidden', '');
      ab.innerHTML = '<a class="pwa-abar-btn" id="pwaADirs" href="#" target="_blank" rel="noopener">' + ICON_ROUTE
        + '<span data-pwa="dirs">Directions</span></a>'
        + '<span class="pwa-abar-note" id="pwaADirsNote"></span>';
      addrBar.appendChild(ab);
      if (window.L && L.DomEvent) L.DomEvent.disableClickPropagation(ab);
      ab.addEventListener('click', function (e) { e.stopPropagation(); }, true);
    }

    var mapEl = $('map'), lbox = document.querySelector('.lbox');
    if (mapEl && lbox && !$('pwaLayers')) {
      var lb = document.createElement('button');
      lb.id = 'pwaLayers';
      lb.type = 'button';
      lb.className = 'pwa-layers';
      lb.innerHTML = '<span data-pwa="layers">Layers</span>';
      lb.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = lbox.classList.toggle('pwa-open');
        lb.classList.toggle('on', open);
      });
      mapEl.appendChild(lb);
      if (window.L && L.DomEvent) L.DomEvent.disableClickPropagation(lb);
    }

    var about = null;
    var cards = body ? body.querySelectorAll('.card') : [];
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].querySelector('details.chg')) { about = cards[i]; break; }
    }
    if (body && !$('pwaOffCard')) {
      var off = document.createElement('div');
      off.className = 'card pwa-off';
      off.id = 'pwaOffCard';
      off.innerHTML = '<h2 data-pwa="offTitle">Offline on this phone</h2>'
        + '<div class="pwa-body" data-pwa="offBody"></div>'
        + '<div class="pwa-stat" id="pwaOffStat"></div>'
        + '<div class="btnrow"><button type="button" id="pwaSaveArea" data-pwa="saveArea">Save this area</button></div>'
        + '<div class="pwa-note" id="pwaOffNote" data-pwa="offNote"></div>';
      if (about && about.parentNode) about.parentNode.insertBefore(off, about);
      else body.appendChild(off);
    }
  }

  function applyLang() {
    var nodes = document.querySelectorAll('[data-pwa]');
    for (var i = 0; i < nodes.length; i++) {
      var k = nodes[i].getAttribute('data-pwa');
      if (k) nodes[i].textContent = t(k);
    }
    var dn = $('pwaDirsNote'), an = $('pwaADirsNote');
    if (dn) dn.textContent = t('dirsNote', { app: appName() });
    if (an) an.textContent = t('dirsNote', { app: appName() });
    var d1 = $('pwaDirs'), d2 = $('pwaADirs');
    if (d1) d1.setAttribute('aria-label', t('dirsAria'));
    if (d2) d2.setAttribute('aria-label', t('dirsAria'));
    paintNet();
    paintInstall();
  }

  /* ---------------- directions ---------------- */
  function pinCoords() {
    var txt = ($('resCoords') && $('resCoords').textContent) || '';
    var m = txt.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
    if (m) return { lat: parseFloat(m[1]), lng: parseFloat(m[2]) };
    var href = ($('resMaps') && $('resMaps').getAttribute('href')) || '';
    m = href.match(/[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (m) return { lat: parseFloat(m[1]), lng: parseFloat(m[2]) };
    return null;
  }
  function dirsHref(c) {
    if (isIOS()) return 'https://maps.apple.com/?daddr=' + c.lat.toFixed(6) + ',' + c.lng.toFixed(6) + '&dirflg=d';
    return 'https://www.google.com/maps/dir/?api=1&destination=' + c.lat.toFixed(6) + ',' + c.lng.toFixed(6) + '&travelmode=driving';
  }
  function syncDirs() {
    var c = pinCoords();
    var row = $('pwaDirsRow'), a = $('pwaDirs'), abar = $('pwaABar'), aa = $('pwaADirs');
    if (row && a) {
      if (c) { a.setAttribute('href', dirsHref(c)); row.removeAttribute('hidden'); }
      else { a.setAttribute('href', '#'); row.setAttribute('hidden', ''); }
    }
    var bar = $('addrBar');
    var barOpen = !!(bar && !bar.classList.contains('hidden'));
    if (abar && aa) {
      if (c && barOpen) { aa.setAttribute('href', dirsHref(c)); abar.removeAttribute('hidden'); }
      else abar.setAttribute('hidden', '');
    }
  }

  /* ---------------- network chip ---------------- */
  function paintNet() {
    var net = $('pwaNet');
    if (!net) return;
    if (navigator.onLine) net.setAttribute('hidden', '');
    else net.removeAttribute('hidden');
  }

  /* ---------------- install ---------------- */
  var deferred = null;

  function installDismissed() {
    try { return localStorage.getItem(LS_DISMISS) === VERSION; } catch (e) { return false; }
  }
  function paintInstall() {
    var card = $('pwaInstallCard'), note = $('pwaInstallNote'), btn = $('pwaInstallBtn');
    if (!card) return;
    if (isStandalone() || installDismissed()) { card.setAttribute('hidden', ''); return; }
    if (deferred) {
      card.removeAttribute('hidden');
      if (btn) btn.removeAttribute('hidden');
      if (note) note.textContent = '';
    } else if (isIOS()) {
      card.removeAttribute('hidden');
      if (btn) btn.setAttribute('hidden', '');
      if (note) note.textContent = t('installIos');
    } else {
      card.setAttribute('hidden', '');
    }
  }
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    paintInstall();
  });
  window.addEventListener('appinstalled', function () {
    deferred = null;
    try { localStorage.setItem(LS_DISMISS, VERSION); } catch (e) {}
    paintInstall();
  });

  function wireInstall() {
    var btn = $('pwaInstallBtn'), later = $('pwaInstallLater');
    if (btn) btn.addEventListener('click', function () {
      if (!deferred) { var n = $('pwaInstallNote'); if (n) n.textContent = t('installBlocked'); return; }
      var p = deferred;
      deferred = null;
      p.prompt();
      if (p.userChoice && p.userChoice.then) p.userChoice.then(function () { paintInstall(); });
    });
    if (later) later.addEventListener('click', function () {
      try { localStorage.setItem(LS_DISMISS, VERSION); } catch (e) {}
      paintInstall();
    });
  }

  /* ---------------- offline: what is saved ---------------- */
  function norm(s) {
    return String(s || '').toLowerCase()
      .replace(/[\u0640\u064B-\u065F]/g, '')
      .replace(/[إأآا]/g, 'ا').replace(/[ىي]/g, 'ي').replace(/ة/g, 'ه')
      .replace(/\s+/g, ' ').trim();
  }
  async function dataCache() {
    var names = await caches.keys();
    var name = names.filter(function (n) { return n.indexOf('iwmap-data-') === 0; })[0];
    return name ? caches.open(name) : null;
  }
  async function refreshOfflineStat() {
    var stat = $('pwaOffStat');
    if (!stat) return;
    var core = false, areas = 0;
    try {
      var names = await caches.keys();
      var seen = {};
      for (var i = 0; i < names.length; i++) {
        if (names[i].indexOf('iwmap-') !== 0) continue;
        var c = await caches.open(names[i]);
        var keys = await c.keys();
        for (var j = 0; j < keys.length; j++) {
          var p = new URL(keys[j].url).pathname;
          if (/\/data\/address-index\.json$/.test(p)) core = true;
          if (/\/(buildings|places)\/area-[^/]+\.(geojson|json)$/.test(p) && !seen[p]) { seen[p] = 1; areas++; }
        }
      }
    } catch (e) {}
    var chips = '<span class="pwa-chip ' + (core ? 'ok' : 'wait') + '">' + esc(t(core ? 'offCoreOk' : 'offCoreWait')) + '</span>';
    chips += '<span class="pwa-chip">' + esc(areas ? t('offAreas', { n: areas }) : t('offNone')) + '</span>';
    stat.innerHTML = chips;
  }
  function offNote(msg) {
    var n = $('pwaOffNote');
    if (n) n.textContent = msg;
  }
  async function getJson(url) {
    var r = await fetch(url);
    if (!r || !r.ok) throw new Error('HTTP ' + (r ? r.status : '?'));
    return r.json();
  }
  function matchAreaRec(areas, name) {
    if (!areas) return null;
    var want = norm(name);
    var list = Object.keys(areas).map(function (k) { return areas[k]; });
    var byExact = list.filter(function (a) { return norm(a.en) === want || norm(a.ar) === want; });
    if (byExact.length) return byExact[0];
    var byStart = list.filter(function (a) { return norm(a.en).indexOf(want) === 0 || norm(a.ar).indexOf(want) === 0; });
    if (byStart.length === 1) return byStart[0];
    return null;
  }
  async function cacheFile(url) {
    var res = await fetch(url);
    if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : '?'));
    var c = await dataCache();
    if (c) { try { await c.put(url, res.clone()); } catch (e) {} }
    return true;
  }
  async function saveArea() {
    var input = $('area');
    var name = input ? input.value.trim() : '';
    if (!name) { offNote(t('saveNeed')); return; }
    if (!navigator.onLine) { offNote(t('saveFail', { a: name })); return; }
    var btn = $('pwaSaveArea');
    if (btn) btn.disabled = true;
    offNote(t('saveBusy', { a: name }));
    try {
      var bi = await getJson('buildings/index.json');
      var pi = await getJson('places/index.json');
      var rec = matchAreaRec(bi.areas, name);
      var prec = matchAreaRec(pi.areas, name);
      if (!rec && !prec) throw new Error('no such area');
      if (rec && rec.file) await cacheFile(rec.file);
      if (prec && prec.file) await cacheFile(prec.file);
      offNote(t('saveDone', { a: (rec && rec.en) || (prec && prec.en) || name }));
      await refreshOfflineStat();
    } catch (e) {
      offNote(t(e && e.message === 'no such area' ? 'saveNoArea' : 'saveFail', { a: name }));
    }
    if (btn) btn.disabled = false;
  }

  /* ---------------- service worker ---------------- */
  function requestPrefetch(target) {
    if (!target) return;
    try {
      if (localStorage.getItem(LS_PREFETCH) === 'done') return;
    } catch (e) {}
    target.postMessage({ type: 'iw-prefetch' });
  }
  function registerSW() {
    if (!('serviceWorker' in navigator) || !isHttp) return;
    navigator.serviceWorker.addEventListener('message', function (ev) {
      var d = ev.data || {};
      if (d.type === 'iw-prefetch-done') {
        try { localStorage.setItem(LS_PREFETCH, 'done'); } catch (e) {}
        refreshOfflineStat();
      }
    });
    navigator.serviceWorker.register(SW_URL, { scope: './', updateViaCache: 'none' }).then(function (reg) {
      if (reg.active) requestPrefetch(reg.active);
      navigator.serviceWorker.ready.then(function (r) { requestPrefetch(r.active); });
      setInterval(function () { if (navigator.onLine) reg.update().catch(function () {}); }, 3600000);
    }).catch(function (e) {
      if (window.console && console.warn) console.warn('PWA: service worker not registered:', e && e.message);
    });
  }

  /* ---------------- theme colour for the phone's status bar ---------------- */
  function paintThemeColor() {
    var m = document.querySelector('meta[name="theme-color"]');
    if (!m) return;
    try {
      var v = getComputedStyle(document.documentElement).getPropertyValue('--panel').trim();
      if (v) m.setAttribute('content', v);
    } catch (e) {}
  }

  /* ---------------- hooks into the page ---------------- */
  function hook(name, after) {
    var fn = window[name];
    if (typeof fn !== 'function') return;
    window[name] = function () {
      var out = fn.apply(this, arguments);
      try { after.apply(this, arguments); } catch (e) { if (window.__pwaDebug) console.warn('pwa hook ' + name + ':', e && e.message); }
      return out;
    };
  }

  /* offline: an area the page has never loaded is not available, so say it at once
     instead of leaving a spinner that waits on a service that cannot answer */
  function areaRowsCached(name) {
    if (!name) return false;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i) || '';
        if (k.indexOf('kwmap_idx_v2_') === 0 && k.slice(-name.length) === name) return true;
      }
    } catch (e) {}
    return false;
  }
  function canonArea(name) {
    try {
      var a = window.findArea ? window.findArea(name) : null;
      if (a && a.en) return a.en;
    } catch (e) {}
    return name;
  }
  function offlineAreaGuard(e) {
    if (navigator.onLine) return;
    var btn = e.target && e.target.closest ? e.target.closest('#loadBtn') : null;
    if (!btn) return;
    var nm = ($('area') && $('area').value || '').trim();
    var canon = canonArea(nm);
    if (areaRowsCached(canon) || areaRowsCached(nm)) return;
    e.stopPropagation();
    e.preventDefault();
    var st = $('areaStatus');
    if (st) { st.className = 'status err'; st.textContent = t('offlineArea', { a: canon || nm }); }
  }

  function init() {
    buildDom();
    applyLang();
    wireInstall();
    paintInstall();
    paintNet();
    paintThemeColor();
    syncDirs();
    refreshOfflineStat();

    document.addEventListener('click', offlineAreaGuard, true);

    var save = $('pwaSaveArea');
    if (save) save.addEventListener('click', saveArea);

    hook('renderResult', function () { syncDirs(); });
    hook('setLang', function () { applyLang(); syncDirs(); });
    hook('setTheme', function () { paintThemeColor(); });
    hook('setAddrBar', function () { syncDirs(); });
    hook('showSearchMsg', function (msg) {
      var box = $('qRes');
      if (!navigator.onLine && box && box.classList.contains('on')) {
        box.innerHTML = '<div class="qmsg">' + esc(t('offlineSearch')) + '</div>';
      }
    });
    hook('setStatus', function (id, text, cls) {
      var el2 = $(id);
      if (!navigator.onLine && cls === 'err' && el2) {
        el2.textContent = String(text || '') + ' · ' + t('offlineErr');
      }
    });

    var bar = $('addrBar');
    if (bar && window.MutationObserver) {
      new MutationObserver(function () { syncDirs(); })
        .observe(bar, { attributes: true, attributeFilter: ['class'] });
    }
    window.addEventListener('online', function () { paintNet(); refreshOfflineStat(); });
    window.addEventListener('offline', function () { paintNet(); });

    registerSW();
  }

  window.__pwaState = function () {
    return {
      version: VERSION,
      sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
      offline: !navigator.onLine,
      dirs: ($('pwaDirs') && $('pwaDirs').getAttribute('href')) || '',
      dirsShown: !!($('pwaDirsRow') && !$('pwaDirsRow').hasAttribute('hidden')),
      install: !!deferred,
      standalone: isStandalone(),
      lang: lang()
    };
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
