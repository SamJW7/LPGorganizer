/* ==========================================================================
   LPG Inventory, POS & Profit/Loss Tracker
   Pure Vanilla JavaScript — Zero Frameworks, Zero TypeScript, 100% Offline.
   Works together with index.html and styles.css in the same folder.
   All data saves immediately to localStorage with JSON backup & restore.
   ========================================================================== */

(function () {
  'use strict';

  var STORAGE_KEY = 'lpg_store_html_v1';

  /* ---------- Utilities ---------- */

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toNum(val, fallback) {
    var n = Number(val);
    return Number.isFinite(n) ? n : (fallback || 0);
  }

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function dateKeyFromIso(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function formatDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString('en-PH', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  }

  function formatShortDate(key) {
    var parts = String(key || '').split('-');
    if (parts.length !== 3) return key;
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
  }

  function money(amount) {
    var sym = (state && state.settings && state.settings.currencySymbol) || '₱';
    var n = round2(amount);
    var abs = Math.abs(n).toLocaleString('en-PH', {
      minimumFractionDigits: n % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2
    });
    return n < 0 ? '-' + sym + abs : sym + abs;
  }

  function sizeLabel(kg) {
    return String(round2(kg)) + 'kg';
  }

  function priceTypeName(type) {
    if (type === 'RETAILER') return 'Retailer / Business';
    if (type === 'SPECIAL') return 'Special Price';
    return 'Economic Consumer';
  }

  function swapTypeName(type) {
    if (type === 'SAME_SWAP') return 'Same-Brand';
    if (type === 'CROSS_SWAP') return 'Cross-Brand Swap (₱0 fee)';
    if (type === 'GAS_ONLY') return 'Own Tank (Gas Only)';
    if (type === 'FREE_LOAN') return 'Free Tank Loan (₱0 deposit)';
    if (type === 'OUTRIGHT') return 'Outright Tank Sale';
    return type;
  }

  function isWalkInName(name) {
    var n = String(name || '').trim().toLowerCase();
    return !n || n === 'walk-in' || n === 'walk-in customer' || n === 'customer';
  }

  /* ---------- Capacitor Native Bridge (100% Browser-Safe) ---------- */

  function getCapacitorPlugins() {
    if (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins) {
      return window.Capacitor.Plugins;
    }
    return null;
  }

  function hasNativeFileShare() {
    var plugins = getCapacitorPlugins();
    return Boolean(plugins && plugins.Filesystem && plugins.Share);
  }

  function isShareCancelError(err) {
    if (!err) return false;
    var name = String(err.name || '').toLowerCase();
    var msg = String(err.message || err || '').toLowerCase();
    return name === 'aborterror' || msg.indexOf('cancel') !== -1 || msg.indexOf('abort') !== -1;
  }

  function utf8ToBase64(str) {
    var text = String(str == null ? '' : str);
    if (typeof TextEncoder === 'function') {
      var bytes = new TextEncoder().encode(text);
      var binary = '';
      var chunk = 0x8000;
      for (var i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return btoa(binary);
    }
    return btoa(unescape(encodeURIComponent(text)));
  }

  function base64ToBlob(base64Data, mimeType) {
    var clean = String(base64Data || '');
    var commaIdx = clean.indexOf(',');
    if (commaIdx !== -1 && clean.indexOf('data:') === 0) {
      clean = clean.slice(commaIdx + 1);
    }
    var binary = atob(clean);
    var len = binary.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
  }

  function blobToBase64(blob, cb) {
    if (!blob) {
      cb('');
      return;
    }
    var reader = new FileReader();
    reader.onloadend = function () {
      var res = String(reader.result || '');
      var idx = res.indexOf(',');
      cb(idx !== -1 ? res.slice(idx + 1) : res);
    };
    reader.onerror = function () {
      cb('');
    };
    reader.readAsDataURL(blob);
  }

  function triggerBrowserBlobDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2500);
  }

  function saveOrShareNativeFile(filename, base64Data, mimeType, shareTitle, shareText, opts) {
    var options = opts || {};
    var onSuccess = typeof options.onSuccess === 'function' ? options.onSuccess : null;
    var onCancel = typeof options.onCancel === 'function' ? options.onCancel : null;
    var onError = typeof options.onError === 'function' ? options.onError : null;
    var fallbackBlob = options.fallbackBlob || null;

    function runWebFallback() {
      try {
        var blob = fallbackBlob || base64ToBlob(base64Data, mimeType);
        triggerBrowserBlobDownload(blob, filename);
        if (onSuccess) onSuccess('web');
      } catch (err) {
        if (onError) onError(err);
      }
    }

    var plugins = getCapacitorPlugins();
    if (plugins && plugins.Filesystem && plugins.Share && base64Data) {
      var cleanBase64 = String(base64Data);
      var commaIdx = cleanBase64.indexOf(',');
      if (commaIdx !== -1 && cleanBase64.indexOf('data:') === 0) {
        cleanBase64 = cleanBase64.slice(commaIdx + 1);
      }
      plugins.Filesystem.writeFile({
        path: filename,
        data: cleanBase64,
        directory: 'CACHE'
      }).then(function () {
        return plugins.Filesystem.getUri({
          path: filename,
          directory: 'CACHE'
        });
      }).then(function (uriResult) {
        return plugins.Share.share({
          title: shareTitle || filename,
          text: shareText || '',
          url: uriResult && uriResult.uri ? uriResult.uri : undefined
        });
      }).then(function () {
        if (onSuccess) onSuccess('native');
      }).catch(function (err) {
        if (isShareCancelError(err)) {
          if (onCancel) onCancel();
          return;
        }
        runWebFallback();
      });
      return;
    }

    runWebFallback();
  }

  function downloadFile(content, filename, mimeType, opts) {
    var options = opts || {};
    var blob = new Blob([content], { type: mimeType });
    if (hasNativeFileShare()) {
      var b64 = '';
      try {
        b64 = utf8ToBase64(content);
      } catch (e) {
        b64 = '';
      }
      if (b64) {
        saveOrShareNativeFile(
          filename,
          b64,
          mimeType,
          options.shareTitle || filename,
          options.shareText || 'LPG Store Tracker backup file',
          {
            fallbackBlob: blob,
            onSuccess: options.onSuccess,
            onCancel: options.onCancel,
            onError: options.onError
          }
        );
        return;
      }
    }
    try {
      triggerBrowserBlobDownload(blob, filename);
      if (typeof options.onSuccess === 'function') options.onSuccess('web');
    } catch (err) {
      if (typeof options.onError === 'function') options.onError(err);
    }
  }

  /* ---------- Icons (Lightweight Inline SVGs) ---------- */

  var ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 10v10h14V10"/></svg>',
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 16v-5"/><path d="M12 16V8"/><path d="M17 16v-3"/></svg>',
    history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>',
    loans: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/></svg>',
    contacts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.66.08 1.24.51 1.51 1H21a2 2 0 1 1 0 4h-.09c-.52.08-1.02.45-1.51 1z"/></svg>'
  };

  var EMPTY_SVGS = {
    tank: '<svg class="empty-illu" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 10h12M21 10V6h6v4"/><rect x="14" y="14" width="20" height="26" rx="8"/><path d="M19 40v3h10v-3"/></svg>',
    chart: '<svg class="empty-illu" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 40h32"/><rect x="12" y="26" width="6" height="14" rx="1.5"/><rect x="22" y="18" width="6" height="22" rx="1.5"/><rect x="32" y="10" width="6" height="30" rx="1.5"/></svg>',
    history: '<svg class="empty-illu" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="10" y="6" width="28" height="36" rx="4"/><path d="M16 16h16M16 24h16M16 32h10"/></svg>',
    wallet: '<svg class="empty-illu" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="12" width="36" height="26" rx="4"/><path d="M6 20h36"/><circle cx="34" cy="29" r="2.5"/></svg>',
    contacts: '<svg class="empty-illu" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="24" cy="17" r="7"/><path d="M10 39c0-7 6.3-11 14-11s14 4 14 11"/></svg>'
  };

  function emptyStateHtml(kind, title, text) {
    return '<div class="empty-state">' + (EMPTY_SVGS[kind] || EMPTY_SVGS.history) + '<h3>' + esc(title) + '</h3>' + (text ? '<p>' + esc(text) + '</p>' : '') + '</div>';
  }

  function getBrandBadge(brandName) {
    var b = String(brandName || '').trim().toLowerCase();
    if (b.indexOf('petron') !== -1 || b.indexOf('gasul') !== -1) {
      return { cls: 'brand-petron', label: 'Petron' };
    }
    if (b.indexOf('solane') !== -1) {
      return { cls: 'brand-solane', label: 'Solane' };
    }
    if (b.indexOf('fiesta') !== -1) {
      return { cls: 'brand-fiesta', label: 'Fiesta' };
    }
    if (b.indexOf('pryce') !== -1) {
      return { cls: 'brand-pryce', label: 'Prycegas' };
    }
    if (b.indexOf('phoenix') !== -1) {
      return { cls: 'brand-phoenix', label: 'Phoenix' };
    }
    if (b.indexOf('regasco') !== -1) {
      return { cls: 'brand-regasco', label: 'Regasco' };
    }
    var shortName = String(brandName || 'LPG').trim().split(/\s+/)[0].slice(0, 10) || 'LPG';
    return { cls: 'brand-generic', label: shortName };
  }

  function brandChipHtml(brandName) {
    var info = getBrandBadge(brandName);
    return '<span class="brand-chip ' + info.cls + '">' + esc(info.label) + '</span>';
  }

  /* ---------- Interactive Sandbox Tutorial State ---------- */

  var tutorialBackupSnapshot = null;
  var tutorialUiBackupSnapshot = null;
  var tutorial = {
    active: false,
    step: 0,      // 1..4
    subStep: ''   // for Step 4: 'tab' -> 'backup'
  };

  /* ---------- Default State, Migration & Persistence ---------- */

  function createEmptyState() {
    return {
      version: 2,
      settings: {
        storeName: 'My LPG Store',
        currencySymbol: '₱',
        paymentMethods: ['Cash', 'GCash', 'Maya', 'Utang'],
        expenseCategories: ['Planta Refill', 'Rent', 'Electricity', 'Permits', 'Delivery Fuel', 'Repairs', 'Supplies', 'Other'],
        lastRefillCheckDate: '',
        lastRefillSnoozeDate: '',
        lastBackupDate: '',
        isSetupDone: false,
        hasSeenTutorial: false
      },
      // Each tank has its own customizable angkatPerKg, sizeKg, retailerPrice, consumerPrice
      // Puhunan is always automatic: angkatPerKg * sizeKg
      tanks: [],
      contacts: [], // { id, name, phone, address, note, defaultPriceType, createdAt }
      records: [],  // SALE | REFILL | RETURN | UTANG_PAYMENT | EXPENSE | STOCK_EDIT | REPAIR
      loans: [],    // { id, customerName, phone, tankId, brand, sizeKg, qtyLoaned, lastUpdated }
      utangs: []    // { id, customerName, phone, balance, lastUpdated }
    };
  }

  function lookupLegacySizePrice(sizePrices, sizeKg) {
    if (!Array.isArray(sizePrices)) return null;
    var target = round2(sizeKg);
    for (var i = 0; i < sizePrices.length; i++) {
      if (round2(sizePrices[i].sizeKg) === target) return sizePrices[i];
    }
    return null;
  }

  function validateAndMigrateState(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: 'Backup file is not a valid store data object.' };
    }
    if (!raw.settings || typeof raw.settings !== 'object') {
      return { ok: false, error: 'Missing store settings.' };
    }
    if (!Array.isArray(raw.tanks) || !Array.isArray(raw.records) || !Array.isArray(raw.loans) || !Array.isArray(raw.utangs)) {
      return { ok: false, error: 'Missing tanks, records, loans, or utangs list.' };
    }

    var base = createEmptyState();
    var legacyAngkat = Math.max(0, toNum(raw.settings.angkatPerKg, 85));
    var legacySizes = raw.settings.sizePrices;

    var tanks = raw.tanks.map(function (t) {
      var sz = Math.max(0.1, round2(toNum(t.sizeKg, 11)));
      var legacySp = lookupLegacySizePrice(legacySizes, sz);
      var angkat = t.angkatPerKg != null ? Math.max(0, round2(toNum(t.angkatPerKg, legacyAngkat))) : legacyAngkat;
      var retP = t.retailerPrice != null
        ? Math.max(0, round2(toNum(t.retailerPrice, 0)))
        : (legacySp ? Math.max(0, round2(toNum(legacySp.retailerPrice, 0))) : (sz === 11 ? 1130 : 0));
      var conP = t.consumerPrice != null
        ? Math.max(0, round2(toNum(t.consumerPrice, 0)))
        : (legacySp ? Math.max(0, round2(toNum(legacySp.consumerPrice, 0))) : (sz === 11 ? 1210 : 0));

      var specRaw = t.specialPrice;
      var specP = (specRaw !== undefined && specRaw !== null && specRaw !== '' && toNum(specRaw, 0) > 0)
        ? round2(toNum(specRaw, 0))
        : null;

      return {
        id: String(t.id || uid('tank')),
        brand: String(t.brand || 'LPG').trim(),
        sizeKg: sz,
        angkatPerKg: angkat,
        retailerPrice: retP,
        consumerPrice: conP,
        specialPrice: specP,
        fullQty: Math.max(0, Math.floor(toNum(t.fullQty, 0))),
        emptyQty: Math.max(0, Math.floor(toNum(t.emptyQty, 0))),
        loanedQty: Math.max(0, Math.floor(toNum(t.loanedQty, 0))),
        damagedQty: Math.max(0, Math.floor(toNum(t.damagedQty, 0))),
        lowStockAt: Math.max(0, Math.floor(toNum(t.lowStockAt, 3)))
      };
    });

    // Migrate or validate contacts list
    var contactsMap = {};
    var contacts = [];
    function ensureContact(name, phone, address, note, defaultPriceType, createdAt) {
      var cleanName = String(name || '').trim();
      if (isWalkInName(cleanName)) return;
      var key = cleanName.toLowerCase();
      if (contactsMap[key]) {
        if (phone && !contactsMap[key].phone) contactsMap[key].phone = String(phone).trim();
        if (address && !contactsMap[key].address) contactsMap[key].address = String(address).trim();
        return;
      }
      var safeTier = defaultPriceType === 'RETAILER' ? 'RETAILER' : (defaultPriceType === 'SPECIAL' ? 'SPECIAL' : 'CONSUMER');
      var c = {
        id: uid('cust'),
        name: cleanName,
        phone: String(phone || '').trim(),
        address: String(address || '').trim(),
        note: String(note || '').trim(),
        defaultPriceType: safeTier,
        createdAt: createdAt || new Date().toISOString()
      };
      contactsMap[key] = c;
      contacts.push(c);
    }

    if (Array.isArray(raw.contacts)) {
      raw.contacts.forEach(function (c) {
        if (c && c.name) {
          ensureContact(c.name, c.phone, c.address, c.note, c.defaultPriceType, c.createdAt);
        }
      });
    }
    // Pull any existing customer names from records/loans/utangs when migrating
    raw.loans.forEach(function (l) { ensureContact(l.customerName, l.phone, '', '', 'CONSUMER', l.lastUpdated); });
    raw.utangs.forEach(function (u) { ensureContact(u.customerName, u.phone, '', '', 'CONSUMER', u.lastUpdated); });
    raw.records.forEach(function (r) {
      if (r && r.customerName) ensureContact(r.customerName, r.customerPhone, '', '', 'CONSUMER', r.timestamp);
    });

    return {
      ok: true,
      state: {
        version: 2,
        settings: {
          storeName: String(raw.settings.storeName || base.settings.storeName).trim() || base.settings.storeName,
          currencySymbol: String(raw.settings.currencySymbol || '₱').trim() || '₱',
          paymentMethods: Array.isArray(raw.settings.paymentMethods) && raw.settings.paymentMethods.length
            ? raw.settings.paymentMethods.map(String)
            : base.settings.paymentMethods,
          expenseCategories: (function () {
            var cats = Array.isArray(raw.settings.expenseCategories) && raw.settings.expenseCategories.length
              ? raw.settings.expenseCategories.map(String)
              : base.settings.expenseCategories.slice();
            var hasPlanta = cats.some(function (c) { return c.trim().toLowerCase() === 'planta refill'; });
            if (!hasPlanta) cats.unshift('Planta Refill');
            return cats;
          })(),
          lastRefillCheckDate: String(raw.settings.lastRefillCheckDate || ''),
          lastRefillSnoozeDate: String(raw.settings.lastRefillSnoozeDate || ''),
          lastBackupDate: String(raw.settings.lastBackupDate || ''),
          isSetupDone: Boolean(raw.settings.isSetupDone),
          hasSeenTutorial: Boolean(raw.settings.hasSeenTutorial)
        },
        tanks: tanks,
        contacts: contacts,
        records: raw.records.map(function (r) {
          if (!r || typeof r !== 'object') return r;
          var noteVal = r.notes != null ? String(r.notes) : (r.note != null ? String(r.note) : '');
          r.notes = noteVal;
          if (r.note == null) r.note = noteVal;
          if (!Array.isArray(r.attachments)) r.attachments = [];
          return r;
        }),
        loans: raw.loans,
        utangs: raw.utangs
      }
    };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createEmptyState();
      var parsed = JSON.parse(raw);
      var res = validateAndMigrateState(parsed);
      return res.ok ? res.state : createEmptyState();
    } catch (e) {
      return createEmptyState();
    }
  }

  function saveState() {
    if (tutorial.active) return true; // Zero real-data pollution during Practice Mode
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      showToast('Storage is full! Remove old attachments or save a backup file.', 'error');
      return false;
    }
  }

  var state = loadState();
  // Persist migration immediately if tanks exist and old format was loaded
  if (state.settings.isSetupDone) {
    saveState();
  }

  /* ---------- UI State ---------- */

  var lastRenderedDate = todayKey();

  var ui = {
    tab: 'dashboard',
    headerPillMode: 'CASH_IN', // CASH_IN | SALES
    priceAdjustOpen: false,
    pos: {
      tankId: '',
      qty: '1',
      priceType: 'CONSUMER',
      swapType: 'SAME_SWAP',
      returnedTankId: '',
      cart: [],
      paymentMethod: 'Cash',
      cashReceived: '',
      selectedContactId: '',
      customerName: '',
      customerPhone: '',
      note: '',
      sheetOpen: false,
      errors: { customer: '', cash: '' }
    },
    profit: {
      preset: 'month',
      weekStart: '',
      monthKey: '',
      startDate: '',
      endDate: '',
      chartSeriesMode: 'BOTH', // BOTH | SALES | PROFIT
      simAngkatDelta: 0,
      simPriceDelta: 0,
      simExtraVol: 0
    },
    history: {
      section: 'CUSTOMERS', // CUSTOMERS | OPS
      search: '',
      customerSearch: '',
      customerCategory: 'ALL',
      opsCategory: 'ALL',
      typeFilter: 'ALL',
      customerFilter: 'ALL',
      dateFrom: '',
      dateTo: '',
      showDeleted: false,
      orderFormScope: 'ALL',
      popupCustomer: '',
      popupDateFrom: '',
      popupDateTo: '',
      popupCategory: 'ALL'
    },
    contacts: {
      search: ''
    },
    setup: {
      storeName: '',
      rows: [
        {
          brand: '',
          angkatPerKg: '85',
          sizeKg: '11',
          retailerPrice: '1130',
          consumerPrice: '1210',
          specialPrice: '',
          fullQty: '0',
          emptyQty: '0',
          lowStockAt: '3'
        }
      ]
    }
  };

  /* ---------- Tank Pricing Helpers (Per-Brand!) ---------- */

  function getPuhunan(tank) {
    if (!tank) return 0;
    return round2(toNum(tank.angkatPerKg, 0) * toNum(tank.sizeKg, 0));
  }

  function getTankTotal(tank) {
    if (!tank) return 0;
    return Math.max(0, Math.floor(toNum(tank.fullQty, 0))) +
      Math.max(0, Math.floor(toNum(tank.emptyQty, 0))) +
      Math.max(0, Math.floor(toNum(tank.loanedQty, 0))) +
      Math.max(0, Math.floor(toNum(tank.damagedQty, 0)));
  }

  function getSellingPrice(tank, priceType) {
    if (!tank) return 0;
    if (priceType === 'RETAILER') return round2(toNum(tank.retailerPrice, 0));
    if (priceType === 'SPECIAL') {
      if (tank.specialPrice === null || tank.specialPrice === undefined || tank.specialPrice === '') return 0;
      return round2(Math.max(0, toNum(tank.specialPrice, 0)));
    }
    return round2(toNum(tank.consumerPrice, 0));
  }

  function findTank(id) {
    for (var i = 0; i < state.tanks.length; i++) {
      if (state.tanks[i].id === id) return state.tanks[i];
    }
    return null;
  }

  function findContact(id) {
    for (var i = 0; i < state.contacts.length; i++) {
      if (state.contacts[i].id === id) return state.contacts[i];
    }
    return null;
  }

  function findContactByName(name) {
    var norm = String(name || '').trim().toLowerCase();
    if (!norm) return null;
    for (var i = 0; i < state.contacts.length; i++) {
      if (state.contacts[i].name.trim().toLowerCase() === norm) return state.contacts[i];
    }
    return null;
  }

  function autoSaveContact(name, phone, priceType) {
    var cleanName = String(name || '').trim();
    if (isWalkInName(cleanName)) return;
    var existing = findContactByName(cleanName);
    if (existing) {
      if (phone && !existing.phone) existing.phone = String(phone).trim();
      return;
    }
    var safeTier = priceType === 'RETAILER' ? 'RETAILER' : (priceType === 'SPECIAL' ? 'SPECIAL' : 'CONSUMER');
    state.contacts.unshift({
      id: uid('cust'),
      name: cleanName,
      phone: String(phone || '').trim(),
      address: '',
      note: '',
      defaultPriceType: safeTier,
      createdAt: new Date().toISOString()
    });
  }

  function findSameWeightOtherTanks(tank) {
    if (!tank) return [];
    var w = round2(tank.sizeKg);
    return state.tanks.filter(function (t) {
      return t.id !== tank.id && round2(t.sizeKg) === w;
    });
  }

  function getCustomerSummary(customerName) {
    var norm = String(customerName || '').trim().toLowerCase();
    var orders = 0;
    var spent = 0;
    for (var i = 0; i < state.records.length; i++) {
      var r = state.records[i];
      if (r.deleted && !r.keepNumbers) continue;
      if (r.type === 'SALE' && String(r.customerName || '').trim().toLowerCase() === norm) {
        orders += 1;
        spent += toNum(r.totalSales, 0);
      }
    }
    var loaned = 0;
    for (var j = 0; j < state.loans.length; j++) {
      var l = state.loans[j];
      if (String(l.customerName || '').trim().toLowerCase() === norm) {
        loaned += Math.max(0, toNum(l.qtyLoaned, 0));
      }
    }
    var utang = 0;
    for (var k = 0; k < state.utangs.length; k++) {
      var u = state.utangs[k];
      if (String(u.customerName || '').trim().toLowerCase() === norm) {
        utang += Math.max(0, toNum(u.balance, 0));
      }
    }
    return { orders: orders, spent: round2(spent), loaned: loaned, utang: round2(utang) };
  }

  /* ---------- Toast & Modal Helpers ---------- */

  function showToast(message, type) {
    var root = document.getElementById('toast-root');
    if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast ' + (type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : type === 'warn' ? 'toast-warn' : '');
    el.innerHTML = '<span>' + esc(message) + '</span>';
    root.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3400);
  }

  function closeModal() {
    var root = document.getElementById('modal-root');
    if (root) root.innerHTML = '';
    document.body.style.overflow = '';
  }

  function openModal(title, bodyHtml, onBind, opts) {
    var root = document.getElementById('modal-root');
    if (!root) return;
    var isFull = Boolean(opts && opts.fullScreen);
    root.innerHTML =
      '<div class="modal-backdrop' + (isFull ? ' modal-full' : '') + '" id="active-backdrop">' +
        '<div class="modal-sheet' + (isFull ? ' modal-sheet-full' : '') + '" role="dialog" aria-modal="true">' +
          '<div class="modal-header">' +
            '<h2 class="modal-title">' + esc(title) + '</h2>' +
            '<button type="button" class="modal-close" id="modal-close-btn" aria-label="Close">×</button>' +
          '</div>' +
          '<div class="modal-body" id="modal-body">' + bodyHtml + '</div>' +
        '</div>' +
      '</div>';
    document.body.style.overflow = 'hidden';

    document.getElementById('modal-close-btn').onclick = closeModal;
    document.getElementById('active-backdrop').onclick = function (e) {
      if (e.target.id === 'active-backdrop') closeModal();
    };
    if (typeof onBind === 'function') onBind(document.getElementById('modal-body'));
  }

  /* ---------- Stock & Loan / Utang Mutation Helpers ---------- */

  function addLoanEntry(customerName, phone, tank, qty) {
    if (!qty || qty <= 0) return;
    var normName = customerName.trim().toLowerCase();
    for (var i = 0; i < state.loans.length; i++) {
      var l = state.loans[i];
      if (l.customerName.trim().toLowerCase() === normName && l.tankId === tank.id) {
        l.qtyLoaned += qty;
        l.lastUpdated = new Date().toISOString();
        if (phone) l.phone = phone;
        return;
      }
    }
    state.loans.unshift({
      id: uid('loan'),
      customerName: customerName.trim(),
      phone: (phone || '').trim(),
      tankId: tank.id,
      brand: tank.brand,
      sizeKg: tank.sizeKg,
      qtyLoaned: qty,
      lastUpdated: new Date().toISOString()
    });
  }

  function reverseLoanEntry(customerName, tankId, qty) {
    if (!qty || qty <= 0) return;
    var normName = String(customerName || '').trim().toLowerCase();
    for (var i = 0; i < state.loans.length; i++) {
      var l = state.loans[i];
      if (l.customerName.trim().toLowerCase() === normName && l.tankId === tankId) {
        l.qtyLoaned = Math.max(0, l.qtyLoaned - qty);
        l.lastUpdated = new Date().toISOString();
        break;
      }
    }
  }

  function addUtangBalance(customerName, phone, amount) {
    if (!amount || amount <= 0) return;
    var normName = customerName.trim().toLowerCase();
    for (var i = 0; i < state.utangs.length; i++) {
      if (state.utangs[i].customerName.trim().toLowerCase() === normName) {
        state.utangs[i].balance = round2(state.utangs[i].balance + amount);
        state.utangs[i].lastUpdated = new Date().toISOString();
        if (phone) state.utangs[i].phone = phone;
        return;
      }
    }
    state.utangs.unshift({
      id: uid('utang'),
      customerName: customerName.trim(),
      phone: (phone || '').trim(),
      balance: round2(amount),
      lastUpdated: new Date().toISOString()
    });
  }

  function adjustUtangBalance(customerName, delta) {
    var normName = String(customerName || '').trim().toLowerCase();
    for (var i = 0; i < state.utangs.length; i++) {
      if (state.utangs[i].customerName.trim().toLowerCase() === normName) {
        state.utangs[i].balance = Math.max(0, round2(state.utangs[i].balance + delta));
        state.utangs[i].lastUpdated = new Date().toISOString();
        return;
      }
    }
    if (delta > 0 && customerName.trim()) {
      addUtangBalance(customerName, '', delta);
    }
  }

  function applySaleEffects(rec) {
    var fullNeeded = {};
    var emptyNeeded = {};
    var i, item, soldTank;
    for (i = 0; i < rec.items.length; i++) {
      item = rec.items[i];
      if (item.swapType === 'GAS_ONLY') continue;
      if (item.swapType === 'OUTRIGHT' && item.sourceStock === 'EMPTY') {
        emptyNeeded[item.tankId] = (emptyNeeded[item.tankId] || 0) + item.qty;
      } else {
        fullNeeded[item.tankId] = (fullNeeded[item.tankId] || 0) + item.qty;
      }
    }
    var fullIds = Object.keys(fullNeeded);
    for (i = 0; i < fullIds.length; i++) {
      soldTank = findTank(fullIds[i]);
      if (!soldTank) return { ok: false, error: 'A selected tank was removed from Settings.' };
      if (soldTank.fullQty < fullNeeded[fullIds[i]]) {
        return {
          ok: false,
          error: 'Not enough Full stock for ' + soldTank.brand + ' ' + sizeLabel(soldTank.sizeKg) + ' (only ' + soldTank.fullQty + ' Full left).'
        };
      }
    }
    var emptyIds = Object.keys(emptyNeeded);
    for (i = 0; i < emptyIds.length; i++) {
      soldTank = findTank(emptyIds[i]);
      if (!soldTank) return { ok: false, error: 'A selected tank was removed from Settings.' };
      if (soldTank.emptyQty < emptyNeeded[emptyIds[i]]) {
        return {
          ok: false,
          error: 'Not enough Empty stock for ' + soldTank.brand + ' ' + sizeLabel(soldTank.sizeKg) + ' (only ' + soldTank.emptyQty + ' Empty left).'
        };
      }
    }

    for (i = 0; i < rec.items.length; i++) {
      item = rec.items[i];
      soldTank = findTank(item.tankId);
      if (!soldTank) continue;
      if (item.swapType === 'SAME_SWAP') {
        soldTank.fullQty -= item.qty;
        soldTank.emptyQty += item.qty;
      } else if (item.swapType === 'CROSS_SWAP') {
        soldTank.fullQty -= item.qty;
        var retTank = findTank(item.returnedTankId);
        if (retTank) retTank.emptyQty += item.qty;
      } else if (item.swapType === 'GAS_ONLY') {
        // Customer brought own tank — stock unchanged
      } else if (item.swapType === 'FREE_LOAN') {
        soldTank.fullQty -= item.qty;
        soldTank.loanedQty += item.qty;
        addLoanEntry(rec.customerName || 'Walk-in Customer', rec.customerPhone || '', soldTank, item.qty);
      } else if (item.swapType === 'OUTRIGHT') {
        // Outright sale permanently removes tank from store without adding to Loaned
        if (item.sourceStock === 'EMPTY') {
          soldTank.emptyQty -= item.qty;
        } else {
          soldTank.fullQty -= item.qty;
        }
      }
    }

    if (rec.paymentMethod === 'Utang') {
      addUtangBalance(rec.customerName || 'Customer', rec.customerPhone || '', rec.totalSales);
    }
    return { ok: true };
  }

  function reverseSaleEffects(rec) {
    for (var i = 0; i < rec.items.length; i++) {
      var item = rec.items[i];
      var soldTank = findTank(item.tankId);
      if (soldTank) {
        if (item.swapType === 'SAME_SWAP') {
          soldTank.fullQty += item.qty;
          soldTank.emptyQty = Math.max(0, soldTank.emptyQty - item.qty);
        } else if (item.swapType === 'CROSS_SWAP') {
          soldTank.fullQty += item.qty;
          var retTank = findTank(item.returnedTankId);
          if (retTank) retTank.emptyQty = Math.max(0, retTank.emptyQty - item.qty);
        } else if (item.swapType === 'FREE_LOAN') {
          soldTank.fullQty += item.qty;
          soldTank.loanedQty = Math.max(0, soldTank.loanedQty - item.qty);
          reverseLoanEntry(rec.customerName, item.tankId, item.qty);
        } else if (item.swapType === 'OUTRIGHT') {
          if (item.sourceStock === 'EMPTY') {
            soldTank.emptyQty += item.qty;
          } else {
            soldTank.fullQty += item.qty;
          }
        }
      }
    }
    if (rec.paymentMethod === 'Utang') {
      adjustUtangBalance(rec.customerName, -rec.totalSales);
    }
  }

  /* ---------- Digital Thermal Receipt (PNG Save, Share, Copy Text) ---------- */

  function getSaleChangeDue(rec) {
    if (!rec) return 0;
    if (rec.changeDue !== undefined && rec.changeDue !== null) return round2(toNum(rec.changeDue, 0));
    return round2(toNum(rec.sukli, 0));
  }

  function formatReceiptId(rec) {
    var raw = String((rec && rec.id) || '').trim();
    if (!raw) return 'LPG';
    return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(-10).toUpperCase();
  }

  function buildReceiptHtml(rec) {
    var isUtang = rec.paymentMethod === 'Utang';
    var isCash = rec.paymentMethod === 'Cash';
    var statusClass = rec.deleted ? 'voided' : (isUtang ? 'utang' : 'paid');
    var statusLabel = rec.deleted ? 'VOIDED' : (isUtang ? 'UTANG' : 'PAID');
    var receiptNo = formatReceiptId(rec);
    var changeVal = getSaleChangeDue(rec);
    var cashVal = toNum(rec.cashReceived, toNum(rec.totalSales, 0));

    var lines = (rec.items || []).map(function (it) {
      var retText = it.swapType === 'CROSS_SWAP' && it.returnedBrand
        ? ' (returned ' + esc(it.returnedBrand) + ' empty)'
        : '';
      return (
        '<div style="margin-bottom:7px;">' +
          '<div class="receipt-row receipt-bold">' +
            '<span>' + esc(it.qty) + 'x ' + esc(it.brand) + ' ' + esc(sizeLabel(it.sizeKg)) + '</span>' +
            '<span>' + esc(money(it.lineSales)) + '</span>' +
          '</div>' +
          '<div style="font-size:10.5px;color:#334155;">' +
            esc(swapTypeName(it.swapType)) + ' · ' + esc(priceTypeName(it.priceType)) + ' @ ' + esc(money(it.unitPrice)) + retText +
          '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<div class="receipt-paper-digital">' +
        '<div class="receipt-center">' +
          '<div style="font-size:15.5px;font-weight:800;letter-spacing:0.01em;">' + esc(state.settings.storeName) + '</div>' +
          '<div style="font-size:10.5px;color:#475569;margin-top:1px;">Digital Sales Receipt</div>' +
          '<div style="margin-top:6px;"><span class="receipt-status-badge ' + statusClass + '">' + statusLabel + '</span></div>' +
        '</div>' +
        '<hr class="receipt-rule" />' +
        '<div class="receipt-row"><span>Receipt #</span><span>' + esc(receiptNo) + '</span></div>' +
        '<div class="receipt-row"><span>Date</span><span>' + esc(formatDateTime(rec.timestamp)) + '</span></div>' +
        '<div class="receipt-row"><span>Customer</span><span style="text-align:right;font-weight:700;">' + esc(rec.customerName || 'Walk-in Customer') + '</span></div>' +
        (rec.customerPhone ? '<div class="receipt-row"><span>Phone</span><span>' + esc(rec.customerPhone) + '</span></div>' : '') +
        '<div class="receipt-row"><span>Payment</span><span>' + esc(rec.paymentMethod) + ' (' + statusLabel + ')</span></div>' +
        '<hr class="receipt-rule" />' +
        lines +
        '<hr class="receipt-rule" />' +
        '<div class="receipt-row receipt-bold" style="font-size:14.5px;">' +
          '<span>TOTAL</span>' +
          '<span>' + esc(money(rec.totalSales)) + '</span>' +
        '</div>' +
        (isCash
          ? '<div class="receipt-row" style="margin-top:4px;"><span>Cash Received</span><span>' + esc(money(cashVal)) + '</span></div>' +
            '<div class="receipt-row receipt-bold"><span>Change Due</span><span>' + esc(money(changeVal)) + '</span></div>'
          : (isUtang
              ? '<div class="receipt-row" style="margin-top:4px;"><span>Status</span><span style="font-weight:700;">UNPAID (UTANG)</span></div>'
              : '<div class="receipt-row" style="margin-top:4px;"><span>Status</span><span style="font-weight:700;">Paid via ' + esc(rec.paymentMethod) + '</span></div>'
            )
        ) +
        (rec.note ? '<hr class="receipt-rule" /><div style="font-size:10.5px;color:#334155;">Note: ' + esc(rec.note) + '</div>' : '') +
        '<hr class="receipt-rule" />' +
        '<div class="receipt-center" style="font-size:10.5px;color:#475569;">No tank deposits · Free swap<br/>Thank you for your purchase!</div>' +
      '</div>'
    );
  }

  function buildReceiptText(rec) {
    var isUtang = rec.paymentMethod === 'Utang';
    var isCash = rec.paymentMethod === 'Cash';
    var statusLabel = rec.deleted ? 'VOIDED' : (isUtang ? 'UTANG' : 'PAID');
    var receiptNo = formatReceiptId(rec);
    var changeVal = getSaleChangeDue(rec);
    var cashVal = toNum(rec.cashReceived, toNum(rec.totalSales, 0));
    var sep = '----------------------------';
    var lines = [];

    lines.push(state.settings.storeName.toUpperCase());
    lines.push('Digital Sales Receipt [' + statusLabel + ']');
    lines.push(sep);
    lines.push('Receipt #: ' + receiptNo);
    lines.push('Date: ' + formatDateTime(rec.timestamp));
    lines.push('Customer: ' + (rec.customerName || 'Walk-in Customer'));
    if (rec.customerPhone) lines.push('Phone: ' + rec.customerPhone);
    lines.push('Payment: ' + rec.paymentMethod + ' (' + statusLabel + ')');
    lines.push(sep);

    (rec.items || []).forEach(function (it) {
      lines.push(it.qty + 'x ' + it.brand + ' ' + sizeLabel(it.sizeKg) + ' - ' + money(it.lineSales));
      var retText = it.swapType === 'CROSS_SWAP' && it.returnedBrand ? ' (ret ' + it.returnedBrand + ')' : '';
      lines.push('  ' + swapTypeName(it.swapType) + ' | ' + priceTypeName(it.priceType) + ' @ ' + money(it.unitPrice) + retText);
    });

    lines.push(sep);
    lines.push('TOTAL: ' + money(rec.totalSales));
    if (isCash) {
      lines.push('Cash Received: ' + money(cashVal));
      lines.push('Change Due: ' + money(changeVal));
    } else if (isUtang) {
      lines.push('Status: UNPAID (UTANG)');
    } else {
      lines.push('Status: Paid via ' + rec.paymentMethod);
    }
    if (rec.note) {
      lines.push(sep);
      lines.push('Note: ' + rec.note);
    }
    lines.push(sep);
    lines.push('Thank you for your purchase!');
    return lines.join('\n');
  }

  function wrapCanvasText(ctx, text, maxWidth) {
    var words = String(text || '').split(/\s+/);
    var lines = [];
    var current = '';
    for (var i = 0; i < words.length; i++) {
      var word = words[i];
      var test = current ? (current + ' ' + word) : word;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
    return lines.length ? lines : [''];
  }

  function generateReceiptPngBlob(rec, cb) {
    var isUtang = rec.paymentMethod === 'Utang';
    var isCash = rec.paymentMethod === 'Cash';
    var statusLabel = rec.deleted ? 'VOIDED' : (isUtang ? 'UTANG' : 'PAID');
    var receiptNo = formatReceiptId(rec);
    var changeVal = getSaleChangeDue(rec);
    var cashVal = toNum(rec.cashReceived, toNum(rec.totalSales, 0));

    var W = 420;
    var SCALE = 2;
    var PAD = 28;
    var INNER = W - PAD * 2;
    var fontMono = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

    var mCanvas = document.createElement('canvas');
    var mCtx = mCanvas.getContext('2d');

    var ops = [];
    var y = 32;

    function addCenter(text, font, color, lineH) {
      mCtx.font = font;
      var wrapped = wrapCanvasText(mCtx, text, INNER);
      wrapped.forEach(function (ln) {
        ops.push({ type: 'center', text: ln, font: font, color: color, y: y + lineH * 0.72 });
        y += lineH;
      });
    }

    function addBadge(label) {
      y += 6;
      ops.push({ type: 'badge', text: label, y: y });
      y += 28;
    }

    function addRule() {
      y += 8;
      ops.push({ type: 'rule', y: y });
      y += 12;
    }

    function addRow(left, right, fontLeft, fontRight, colorLeft, colorRight, lineH) {
      mCtx.font = fontRight;
      var rightW = mCtx.measureText(right).width;
      mCtx.font = fontLeft;
      var maxLeft = Math.max(80, INNER - rightW - 14);
      var leftLines = wrapCanvasText(mCtx, left, maxLeft);
      leftLines.forEach(function (ln, idx) {
        ops.push({
          type: 'row',
          left: ln,
          right: idx === 0 ? right : '',
          fontLeft: fontLeft,
          fontRight: fontRight,
          colorLeft: colorLeft,
          colorRight: colorRight,
          y: y + lineH * 0.72
        });
        y += lineH;
      });
    }

    function addLeft(text, font, color, lineH) {
      mCtx.font = font;
      var wrapped = wrapCanvasText(mCtx, text, INNER);
      wrapped.forEach(function (ln) {
        ops.push({ type: 'left', text: ln, font: font, color: color, y: y + lineH * 0.72 });
        y += lineH;
      });
    }

    addCenter(state.settings.storeName, '800 22px ' + fontMono, '#0f172a', 28);
    addCenter('Digital Sales Receipt', '500 12px ' + fontMono, '#475569', 18);
    addBadge(statusLabel);
    addRule();

    addRow('Receipt #', receiptNo, '500 12.5px ' + fontMono, '700 12.5px ' + fontMono, '#475569', '#0f172a', 20);
    addRow('Date', formatDateTime(rec.timestamp), '500 12.5px ' + fontMono, '500 12.5px ' + fontMono, '#475569', '#0f172a', 20);
    addRow('Customer', rec.customerName || 'Walk-in Customer', '500 12.5px ' + fontMono, '700 12.5px ' + fontMono, '#475569', '#0f172a', 20);
    if (rec.customerPhone) {
      addRow('Phone', rec.customerPhone, '500 12.5px ' + fontMono, '500 12.5px ' + fontMono, '#475569', '#0f172a', 20);
    }
    addRow('Payment', rec.paymentMethod + ' (' + statusLabel + ')', '500 12.5px ' + fontMono, '700 12.5px ' + fontMono, '#475569', '#0f172a', 20);
    addRule();

    (rec.items || []).forEach(function (it) {
      var title = it.qty + 'x ' + it.brand + ' ' + sizeLabel(it.sizeKg);
      addRow(title, money(it.lineSales), '700 13.5px ' + fontMono, '700 13.5px ' + fontMono, '#0f172a', '#0f172a', 21);
      var retText = it.swapType === 'CROSS_SWAP' && it.returnedBrand ? ' (ret ' + it.returnedBrand + ')' : '';
      var meta = swapTypeName(it.swapType) + ' · ' + priceTypeName(it.priceType) + ' @ ' + money(it.unitPrice) + retText;
      addLeft(meta, '500 11px ' + fontMono, '#475569', 16);
      y += 6;
    });

    addRule();
    addRow('TOTAL', money(rec.totalSales), '800 18px ' + fontMono, '800 18px ' + fontMono, '#0f172a', '#0f172a', 28);
    y += 4;
    if (isCash) {
      addRow('Cash Received', money(cashVal), '500 13px ' + fontMono, '600 13px ' + fontMono, '#334155', '#0f172a', 21);
      addRow('Change Due', money(changeVal), '800 14px ' + fontMono, '800 14px ' + fontMono, '#0f172a', '#0f172a', 22);
    } else if (isUtang) {
      addRow('Status', 'UNPAID (UTANG)', '500 13px ' + fontMono, '800 13px ' + fontMono, '#334155', '#92400e', 21);
    } else {
      addRow('Status', 'Paid via ' + rec.paymentMethod, '500 13px ' + fontMono, '700 13px ' + fontMono, '#334155', '#065f46', 21);
    }

    if (rec.note) {
      addRule();
      addLeft('Note: ' + rec.note, '500 11.5px ' + fontMono, '#334155', 17);
    }

    addRule();
    addCenter('No tank deposits · Free swap', '500 11.5px ' + fontMono, '#475569', 17);
    addCenter('Thank you for your purchase!', '700 12px ' + fontMono, '#0f172a', 19);
    y += 28;

    var H = y;
    var canvas = document.createElement('canvas');
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    var ctx = canvas.getContext('2d');
    ctx.scale(SCALE, SCALE);

    // Clean white thermal paper background with crisp border
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, W - 1, H - 1);

    ops.forEach(function (op) {
      if (op.type === 'center') {
        ctx.font = op.font;
        ctx.fillStyle = op.color;
        ctx.textAlign = 'center';
        ctx.fillText(op.text, W / 2, op.y);
      } else if (op.type === 'left') {
        ctx.font = op.font;
        ctx.fillStyle = op.color;
        ctx.textAlign = 'left';
        ctx.fillText(op.text, PAD, op.y);
      } else if (op.type === 'row') {
        ctx.textAlign = 'left';
        ctx.font = op.fontLeft;
        ctx.fillStyle = op.colorLeft;
        ctx.fillText(op.left, PAD, op.y);
        if (op.right) {
          ctx.textAlign = 'right';
          ctx.font = op.fontRight;
          ctx.fillStyle = op.colorRight;
          ctx.fillText(op.right, W - PAD, op.y);
        }
      } else if (op.type === 'rule') {
        ctx.save();
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(PAD, op.y);
        ctx.lineTo(W - PAD, op.y);
        ctx.stroke();
        ctx.restore();
      } else if (op.type === 'badge') {
        ctx.font = '800 11px ' + fontMono;
        var bw = Math.max(66, ctx.measureText(op.text).width + 22);
        var bx = (W - bw) / 2;
        var bh = 21;
        var bg = op.text === 'VOIDED' ? '#fee2e2' : (op.text === 'UTANG' ? '#fef3c7' : '#ecfdf5');
        var fg = op.text === 'VOIDED' ? '#991b1b' : (op.text === 'UTANG' ? '#92400e' : '#065f46');
        ctx.fillStyle = bg;
        ctx.fillRect(bx, op.y, bw, bh);
        ctx.strokeStyle = fg;
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, op.y + 0.5, bw - 1, bh - 1);
        ctx.fillStyle = fg;
        ctx.textAlign = 'center';
        ctx.fillText(op.text, W / 2, op.y + 14.5);
      }
    });

    var filename = 'LPG_Receipt_' + receiptNo + '.png';
    if (canvas.toBlob) {
      canvas.toBlob(function (blob) {
        cb(blob, filename);
      }, 'image/png');
    } else {
      try {
        var dataUrl = canvas.toDataURL('image/png');
        cb(null, filename, dataUrl);
      } catch (e) {
        cb(null, filename, null);
      }
    }
  }

  function copyPlainText(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast(successMsg || 'Receipt text copied!', 'success');
      }).catch(function () {
        fallbackCopyText(text, successMsg);
      });
      return;
    }
    fallbackCopyText(text, successMsg);
  }

  function fallbackCopyText(text, successMsg) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast(successMsg || 'Receipt text copied!', 'success');
    } catch (e) {
      showToast('Could not copy text. Please select manually.', 'error');
    }
  }

  function downloadReceiptPng(rec) {
    var title = state.settings.storeName + ' Receipt #' + formatReceiptId(rec);
    var text = buildReceiptText(rec);
    generateReceiptPngBlob(rec, function (blob, filename, fallbackUrl) {
      if (!blob && !fallbackUrl) {
        showToast('Could not generate receipt image.', 'error');
        return;
      }
      if (hasNativeFileShare()) {
        function shareFromBase64(b64) {
          if (!b64) {
            showToast('Could not prepare receipt image.', 'error');
            return;
          }
          saveOrShareNativeFile(filename, b64, 'image/png', title, text, {
            fallbackBlob: blob || null,
            onSuccess: function (mode) {
              if (mode === 'web') showToast('Saved ' + filename, 'success');
            },
            onError: function () {
              showToast('Could not save receipt image.', 'error');
            }
          });
        }
        if (blob) {
          blobToBase64(blob, shareFromBase64);
        } else {
          shareFromBase64(fallbackUrl);
        }
        return;
      }
      var url = blob ? URL.createObjectURL(blob) : fallbackUrl;
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      if (blob) {
        setTimeout(function () { URL.revokeObjectURL(url); }, 2500);
      }
      showToast('Saved ' + filename, 'success');
    });
  }

  function shareReceipt(rec) {
    var text = buildReceiptText(rec);
    var title = state.settings.storeName + ' Receipt #' + formatReceiptId(rec);
    generateReceiptPngBlob(rec, function (blob, filename, fallbackUrl) {
      if (hasNativeFileShare() && (blob || fallbackUrl)) {
        function nativeShare(b64) {
          if (!b64) {
            copyPlainText(text, 'Receipt text copied — ready to paste!');
            return;
          }
          saveOrShareNativeFile(filename, b64, 'image/png', title, text, {
            fallbackBlob: blob || null,
            onSuccess: function (mode) {
              if (mode === 'web') showToast('Saved ' + filename, 'success');
            },
            onError: function () {
              copyPlainText(text, 'Share unavailable — receipt text copied!');
            }
          });
        }
        if (blob) {
          blobToBase64(blob, nativeShare);
        } else {
          nativeShare(fallbackUrl);
        }
        return;
      }
      if (navigator.share) {
        var fileObj = null;
        if (blob && typeof File === 'function') {
          try { fileObj = new File([blob], filename, { type: 'image/png' }); } catch (e) { fileObj = null; }
        }
        if (fileObj && navigator.canShare && navigator.canShare({ files: [fileObj] })) {
          navigator.share({ files: [fileObj], title: title, text: text }).catch(function (err) {
            if (err && err.name === 'AbortError') return;
            navigator.share({ title: title, text: text }).catch(function (err2) {
              if (err2 && err2.name === 'AbortError') return;
              copyPlainText(text, 'Share unavailable — receipt text copied!');
            });
          });
          return;
        }
        navigator.share({ title: title, text: text }).catch(function (err) {
          if (err && err.name === 'AbortError') return;
          copyPlainText(text, 'Share unavailable — receipt text copied!');
        });
        return;
      }
      copyPlainText(text, 'Receipt text copied — ready to paste!');
    });
  }

  var activePrintCleanup = null;

  function triggerOfflinePrint(modeClass, htmlContent) {
    var printRoot = document.getElementById('print-root');
    if (!printRoot) return;
    if (activePrintCleanup) activePrintCleanup();

    printRoot.innerHTML = htmlContent;
    document.body.classList.remove('print-thermal', 'print-a4');
    document.body.classList.add(modeClass);

    var cleaned = false;
    var fallbackTimer = null;
    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      window.removeEventListener('afterprint', cleanup);
      document.body.classList.remove('print-thermal', 'print-a4');
      printRoot.innerHTML = '';
      if (activePrintCleanup === cleanup) activePrintCleanup = null;
    }

    activePrintCleanup = cleanup;
    window.addEventListener('afterprint', cleanup);
    fallbackTimer = setTimeout(cleanup, 30000);

    setTimeout(function () {
      try {
        window.print();
      } catch (e) {
        cleanup();
        showToast('Could not open print dialog. Open index.html directly in your browser to print.', 'warn');
      }
    }, 80);
  }

  function showReceiptModal(rec, opts) {
    var options = opts || {};
    var fromHistory = Boolean(options.fromHistory);
    var returnToCustomer = options.returnToCustomer || '';
    var showManageBtns = fromHistory && !rec.deleted;

    var html =
      '<div class="stack">' +
        '<div class="digital-receipt-stage">' + buildReceiptHtml(rec) + '</div>' +
        '<div class="receipt-actions-grid">' +
          '<button type="button" class="btn btn-primary" id="rcpt-save-img">📥 Save Image</button>' +
          '<button type="button" class="btn btn-green" id="rcpt-send-btn">📤 Send Receipt</button>' +
          '<button type="button" class="btn" id="rcpt-copy-btn">📋 Copy Text</button>' +
        '</div>' +
        (showManageBtns
          ? '<div class="receipt-secondary-actions">' +
              '<button type="button" class="btn btn-grow" id="rcpt-edit-btn">Edit Sale</button>' +
              '<button type="button" class="btn btn-danger-outline btn-grow" id="rcpt-void-btn">Void Sale</button>' +
            '</div>'
          : '') +
        '<button type="button" class="btn btn-dark btn-full" id="done-receipt-btn">' +
          (returnToCustomer ? 'Back to ' + esc(returnToCustomer) : 'Done') +
        '</button>' +
      '</div>';

    var modalTitle = fromHistory ? ('Digital Receipt #' + formatReceiptId(rec)) : 'Sale Saved — Digital Receipt';
    openModal(modalTitle, html, function () {
      document.getElementById('rcpt-save-img').onclick = function () { downloadReceiptPng(rec); };
      document.getElementById('rcpt-send-btn').onclick = function () { shareReceipt(rec); };
      document.getElementById('rcpt-copy-btn').onclick = function () {
        copyPlainText(buildReceiptText(rec), 'Receipt text copied!');
      };
      var editBtn = document.getElementById('rcpt-edit-btn');
      if (editBtn) editBtn.onclick = function () { openEditChoiceModal(rec); };
      var voidBtn = document.getElementById('rcpt-void-btn');
      if (voidBtn) voidBtn.onclick = function () { openDeleteChoiceModal(rec); };
      document.getElementById('done-receipt-btn').onclick = function () {
        if (returnToCustomer) {
          openCustomerHistoryPopup(returnToCustomer);
        } else {
          closeModal();
        }
      };
    });
  }

  function getExpenseBreakdown(startKey, endKey) {
    var byCat = {};
    for (var i = 0; i < state.records.length; i++) {
      var r = state.records[i];
      if (r.type !== 'EXPENSE') continue;
      if (r.deleted && !r.keepNumbers) continue;
      var dk = dateKeyFromIso(r.timestamp);
      if (dk < startKey || dk > endKey) continue;
      var cat = String(r.category || 'Other').trim() || 'Other';
      byCat[cat] = round2((byCat[cat] || 0) + toNum(r.amount, 0));
    }
    return Object.keys(byCat).map(function (k) {
      return { category: k, amount: byCat[k] };
    }).sort(function (a, b) { return b.amount - a.amount; });
  }

  function printShiftSummary() {
    var today = todayKey();
    var data = computeProfit(today, today);
    var expCats = getExpenseBreakdown(today, today);
    var totalDamaged = state.tanks.reduce(function (s, t) { return s + toNum(t.damagedQty, 0); }, 0);

    var expRows = expCats.length === 0
      ? '<tr><td colspan="2" style="padding:6px 0;color:#64748b;">No store expenses logged today.</td></tr>'
      : expCats.map(function (ec) {
          return '<tr><td style="padding:5px 0;border-bottom:1px solid #e2e8f0;">' + esc(ec.category) + '</td><td style="padding:5px 0;text-align:right;border-bottom:1px solid #e2e8f0;">' + esc(money(ec.amount)) + '</td></tr>';
        }).join('');

    var rows = state.tanks.length === 0
      ? '<tr><td colspan="6" style="padding:8px 6px;color:#64748b;">No active brands listed.</td></tr>'
      : state.tanks.map(function (t) {
          return (
            '<tr>' +
              '<td style="padding:6px;border-bottom:1px solid #e2e8f0;">' + esc(t.brand + ' ' + sizeLabel(t.sizeKg)) + '</td>' +
              '<td style="padding:6px;text-align:right;border-bottom:1px solid #e2e8f0;font-weight:700;">' + getTankTotal(t) + '</td>' +
              '<td style="padding:6px;text-align:right;border-bottom:1px solid #e2e8f0;">' + t.emptyQty + '</td>' +
              '<td style="padding:6px;text-align:right;border-bottom:1px solid #e2e8f0;">' + t.loanedQty + '</td>' +
              '<td style="padding:6px;text-align:right;border-bottom:1px solid #e2e8f0;">' + t.fullQty + '</td>' +
              '<td style="padding:6px;text-align:right;border-bottom:1px solid #e2e8f0;">' + esc(money(getPuhunan(t))) + '</td>' +
            '</tr>'
          );
        }).join('');

    var html =
      '<div class="print-summary-sheet" style="max-width:740px;margin:0 auto;">' +
        '<h1 style="margin:0 0 4px 0;font-size:20px;">' + esc(state.settings.storeName) + ' — Daily Shift Summary</h1>' +
        '<p style="margin:0 0 16px 0;color:#475569;">Date: ' + esc(today) + ' · Printed: ' + esc(formatDateTime(new Date().toISOString())) + '</p>' +
        '<table>' +
          '<tr><td style="padding:6px 0;">Gas Sales (' + data.tanksSold + ' tanks)</td><td style="text-align:right;font-weight:700;">' + esc(money(data.totalSales)) + '</td></tr>' +
          '<tr><td style="padding:6px 0;">Less: Puhunan (Angkat)</td><td style="text-align:right;">-' + esc(money(data.totalPuhunan)) + '</td></tr>' +
          '<tr><td style="padding:6px 0;font-weight:700;">Gross Profit</td><td style="text-align:right;font-weight:700;">' + esc(money(data.grossProfit)) + '</td></tr>' +
          '<tr><td style="padding:6px 0;">Less: Store Expenses</td><td style="text-align:right;">-' + esc(money(data.totalExpenses)) + '</td></tr>' +
          '<tr style="border-top:2px solid #000;"><td style="padding:8px 0;font-size:15px;font-weight:800;">Actual Net Profit</td><td style="text-align:right;font-size:15px;font-weight:800;">' + esc(money(data.netProfit)) + '</td></tr>' +
          '<tr><td style="padding:6px 0;">Cash Received from Utang Paid</td><td style="text-align:right;">' + esc(money(data.utangCollected)) + '</td></tr>' +
          '<tr><td style="padding:6px 0;">Remaining Unpaid Utang (All Time)</td><td style="text-align:right;">' + esc(money(data.totalUnpaidUtang)) + '</td></tr>' +
        '</table>' +
        '<h2 style="margin:14px 0 6px 0;font-size:14px;">Store Expenses by Category (Today)</h2>' +
        '<table><tbody>' + expRows + '</tbody></table>' +
        '<h2 style="margin:14px 0 8px 0;font-size:14px;">Current Tank Counts</h2>' +
        '<table>' +
          '<thead><tr style="border-bottom:2px solid #000;">' +
            '<th style="text-align:left;padding:6px;">Brand & Size</th>' +
            '<th style="text-align:right;padding:6px;">Total</th>' +
            '<th style="text-align:right;padding:6px;">Empty</th>' +
            '<th style="text-align:right;padding:6px;">Loaned</th>' +
            '<th style="text-align:right;padding:6px;">Full</th>' +
            '<th style="text-align:right;padding:6px;">Puhunan</th>' +
          '</tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
        '</table>' +
        (totalDamaged > 0 ? '<p style="margin-top:8px;color:#475569;font-size:11px;">Note: Total count includes ' + totalDamaged + ' damaged tank(s) currently awaiting repair in Settings.</p>' : '') +
      '</div>';

    triggerOfflinePrint('print-a4', html);
  }

  /* ---------- Profit Calculations ---------- */

  function fmtLocalDate(dt) {
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  }

  function parseLocalDateKey(key) {
    var parts = String(key || '').split('-').map(Number);
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      var fallback = new Date();
      fallback.setHours(0, 0, 0, 0);
      return fallback;
    }
    var d = new Date(parts[0], parts[1] - 1, parts[2]);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function getMondayKey(dateKeyOrDate) {
    var d = typeof dateKeyOrDate === 'string' ? parseLocalDateKey(dateKeyOrDate) : new Date(dateKeyOrDate.getTime());
    d.setHours(0, 0, 0, 0);
    var day = d.getDay(); // 0=Sun..6=Sat
    var diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return fmtLocalDate(d);
  }

  function addDaysToKey(key, deltaDays) {
    var d = parseLocalDateKey(key);
    d.setDate(d.getDate() + deltaDays);
    return fmtLocalDate(d);
  }

  function getMonthKeyFromDate(dt) {
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0');
  }

  function shiftMonthKey(mk, deltaMonths) {
    var parts = String(mk || getMonthKeyFromDate(new Date())).split('-').map(Number);
    var d = new Date(parts[0], (parts[1] - 1) + deltaMonths, 1);
    return getMonthKeyFromDate(d);
  }

  function formatHourLabel(hr) {
    if (hr === 0) return '12 AM';
    if (hr < 12) return hr + ' AM';
    if (hr === 12) return '12 PM';
    return (hr - 12) + ' PM';
  }

  function getProfitDateRange() {
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    var tKey = fmtLocalDate(today);
    var p = ui.profit.preset;

    if (p === 'today') {
      return { start: tKey, end: tKey, days: 1, mode: 'today', label: 'Today (' + formatShortDate(tKey) + ')' };
    }
    if (p === 'week') {
      var wsKey = ui.profit.weekStart ? getMondayKey(ui.profit.weekStart) : getMondayKey(today);
      var weKey = addDaysToKey(wsKey, 6);
      return {
        start: wsKey,
        end: weKey,
        days: 7,
        mode: 'week',
        weekStart: wsKey,
        label: formatShortDate(wsKey) + ' – ' + formatShortDate(weKey)
      };
    }
    if (p === 'month') {
      var mk = ui.profit.monthKey || getMonthKeyFromDate(today);
      var mParts = mk.split('-').map(Number);
      var mStart = new Date(mParts[0], mParts[1] - 1, 1);
      var mEnd = new Date(mParts[0], mParts[1], 0);
      var mLabel = mStart.toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
      return {
        start: fmtLocalDate(mStart),
        end: fmtLocalDate(mEnd),
        days: mEnd.getDate(),
        mode: 'month',
        monthKey: mk,
        label: mLabel
      };
    }
    var s = ui.profit.startDate || addDaysToKey(tKey, -6);
    var e = ui.profit.endDate || tKey;
    var safeStart = s <= e ? s : e;
    var safeEnd = s <= e ? e : s;
    var sd = parseLocalDateKey(safeStart);
    var ed = parseLocalDateKey(safeEnd);
    var days = Math.max(1, Math.round((ed - sd) / 86400000) + 1);
    return {
      start: safeStart,
      end: safeEnd,
      days: days,
      mode: 'custom',
      label: safeStart === safeEnd ? formatShortDate(safeStart) : (formatShortDate(safeStart) + ' – ' + formatShortDate(safeEnd))
    };
  }

  function computeProfit(startKey, endKey, opts) {
    var mode = (opts && opts.mode) || (startKey === endKey ? 'today' : 'days');
    var totalSales = 0, totalPuhunan = 0, grossProfit = 0;
    var totalExpenses = 0, plantaRefillTotal = 0;
    var tanksSold = 0, totalWeightKgSold = 0, cashCollected = 0, utangCollected = 0;
    var byBrand = {};
    var byPriceType = {
      RETAILER: { label: 'Retailer / Business', qty: 0, sales: 0, profit: 0 },
      CONSUMER: { label: 'Economic Consumer', qty: 0, sales: 0, profit: 0 },
      SPECIAL: { label: 'Special Price', qty: 0, sales: 0, profit: 0 }
    };
    var buckets = {};

    // Pre-seed continuous timeline buckets so zero-sale hours/days plot cleanly as ₱0
    if (mode === 'today') {
      for (var hr = 6; hr <= 22; hr++) {
        var hk = String(hr).padStart(2, '0');
        buckets[hk] = {
          key: hk,
          label: formatHourLabel(hr),
          fullLabel: formatShortDate(startKey) + ' · ' + formatHourLabel(hr),
          sales: 0,
          puhunan: 0,
          profit: 0,
          expenses: 0,
          tanks: 0
        };
      }
    } else {
      var curD = parseLocalDateKey(startKey);
      var endD = parseLocalDateKey(endKey);
      var guard = 0;
      while (curD <= endD && guard < 400) {
        var curKey = fmtLocalDate(curD);
        var shortLbl = mode === 'month'
          ? String(curD.getDate())
          : (mode === 'week'
            ? curD.toLocaleDateString('en-PH', { weekday: 'short' })
            : formatShortDate(curKey));
        buckets[curKey] = {
          key: curKey,
          label: shortLbl,
          fullLabel: curD.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
          sales: 0,
          puhunan: 0,
          profit: 0,
          expenses: 0,
          tanks: 0
        };
        curD.setDate(curD.getDate() + 1);
        guard += 1;
      }
    }

    function getBucketForRecord(rec, dk) {
      if (mode === 'today') {
        var dt = new Date(rec.timestamp);
        var h = isNaN(dt.getTime()) ? 12 : dt.getHours();
        var clamped = Math.max(6, Math.min(22, h));
        return buckets[String(clamped).padStart(2, '0')];
      }
      return buckets[dk];
    }

    for (var i = 0; i < state.records.length; i++) {
      var r = state.records[i];
      if (r.deleted && !r.keepNumbers) continue;
      var dk = dateKeyFromIso(r.timestamp);
      if (dk < startKey || dk > endKey) continue;
      var bkt = getBucketForRecord(r, dk);

      if (r.type === 'SALE') {
        totalSales += toNum(r.totalSales, 0);
        totalPuhunan += toNum(r.totalPuhunan, 0);
        grossProfit += toNum(r.grossProfit, 0);
        if (r.paymentMethod !== 'Utang') cashCollected += toNum(r.totalSales, 0);

        if (bkt) {
          bkt.sales += toNum(r.totalSales, 0);
          bkt.puhunan += toNum(r.totalPuhunan, 0);
          bkt.profit += toNum(r.grossProfit, 0);
        }

        for (var j = 0; j < (r.items || []).length; j++) {
          var it = r.items[j];
          var iq = toNum(it.qty, 0);
          tanksSold += iq;
          if (bkt) bkt.tanks += iq;
          totalWeightKgSold += toNum(it.sizeKg, 11) * iq;
          if (!byBrand[it.brand]) byBrand[it.brand] = { brand: it.brand, qty: 0, sales: 0, profit: 0 };
          byBrand[it.brand].qty += iq;
          byBrand[it.brand].sales += toNum(it.lineSales, 0);
          byBrand[it.brand].profit += toNum(it.lineProfit, 0);

          var pt = it.priceType === 'RETAILER' ? 'RETAILER' : (it.priceType === 'SPECIAL' ? 'SPECIAL' : 'CONSUMER');
          byPriceType[pt].qty += iq;
          byPriceType[pt].sales += toNum(it.lineSales, 0);
          byPriceType[pt].profit += toNum(it.lineProfit, 0);
        }
      } else if (r.type === 'EXPENSE') {
        var expAmt = toNum(r.amount, 0);
        if (isPlantaRefillExpense(r)) {
          // Track separately so Planta Refill is NEVER double-counted against per-sale Puhunan/COGS
          plantaRefillTotal += expAmt;
        } else {
          totalExpenses += expAmt;
          if (bkt) bkt.expenses += expAmt;
        }
      } else if (r.type === 'UTANG_PAYMENT') {
        utangCollected += toNum(r.amount, 0);
        cashCollected += toNum(r.amount, 0);
      }
    }

    var netProfit = round2(grossProfit - totalExpenses);
    var totalUnpaidUtang = state.utangs.reduce(function (s, u) { return s + Math.max(0, toNum(u.balance, 0)); }, 0);
    var avgWeightKg = tanksSold > 0 ? totalWeightKgSold / tanksSold : (state.tanks[0] ? state.tanks[0].sizeKg : 11);

    var bucketKeys = Object.keys(buckets).sort();
    var series = bucketKeys.map(function (k) {
      var b = buckets[k];
      return {
        key: b.key,
        label: b.label,
        fullLabel: b.fullLabel,
        sales: round2(b.sales),
        puhunan: round2(b.puhunan),
        net: round2(b.profit - b.expenses),
        tanks: Math.round(b.tanks)
      };
    });

    return {
      totalSales: round2(totalSales),
      totalPuhunan: round2(totalPuhunan),
      grossProfit: round2(grossProfit),
      totalExpenses: round2(totalExpenses),
      plantaRefillTotal: round2(plantaRefillTotal),
      netProfit: netProfit,
      tanksSold: tanksSold,
      avgWeightKg: avgWeightKg,
      cashCollected: round2(cashCollected),
      utangCollected: round2(utangCollected),
      totalUnpaidUtang: round2(totalUnpaidUtang),
      byBrand: Object.keys(byBrand).map(function (k) { return byBrand[k]; }).sort(function (a, b) { return b.profit - a.profit; }),
      byPriceType: byPriceType,
      series: series
    };
  }

  /* ---------- Backup Helper ---------- */

  function saveBackupNow() {
    if (tutorial.active) {
      if (tutorial.step === 4) {
        finishTutorial(true);
      } else {
        showToast('Practice mode: backup download paused.', 'success');
      }
      return;
    }
    state.settings.lastBackupDate = todayKey();
    saveState();
    var name = 'lpg_backup_' + todayKey() + '.json';
    var storeLabel = (state.settings && state.settings.storeName) ? state.settings.storeName : 'LPG Store Tracker';
    downloadFile(JSON.stringify(state, null, 2), name, 'application/json;charset=utf-8', {
      shareTitle: storeLabel + ' Backup (' + todayKey() + ')',
      shareText: 'Save this backup file to Google Drive, Downloads, or Messenger.',
      onSuccess: function (mode) {
        if (mode === 'web') {
          showToast('Backup saved: ' + name, 'success');
        } else {
          showToast('Backup ready: ' + name, 'success');
        }
      },
      onError: function () {
        showToast('Could not save backup file.', 'error');
      }
    });
    renderApp();
  }

  /* ---------- 6-Tab Navigation Shell ---------- */

  var NAV_ITEMS = [
    { id: 'dashboard', label: 'POS', mobile: 'POS', icon: ICONS.home },
    { id: 'profit', label: 'Reports', mobile: 'Reports', icon: ICONS.chart, tour: 'nav-reports' },
    { id: 'history', label: 'History', mobile: 'History', icon: ICONS.history },
    { id: 'loans', label: 'Utang', mobile: 'Utang', icon: ICONS.loans },
    { id: 'contacts', label: 'Contacts', mobile: 'Contacts', icon: ICONS.contacts },
    { id: 'settings', label: 'Settings', mobile: 'Settings', icon: ICONS.settings, tour: 'nav-settings' }
  ];

  function getHeaderPillSnapshot() {
    var tKey = todayKey();
    var todayStats = computeProfit(tKey, tKey, { mode: 'today' });
    var isCashIn = ui.headerPillMode !== 'SALES';
    return {
      isCashIn: isCashIn,
      label: isCashIn ? 'Cash In' : 'Sales',
      amount: isCashIn ? todayStats.cashCollected : todayStats.totalSales,
      title: isCashIn
        ? 'Today Cash In (Sales + Utang Paid: ' + money(todayStats.utangCollected) + ') — tap to switch to Gas Sales'
        : 'Today Gas Sales — tap to switch to Cash In (incl. Utang Paid)'
    };
  }

  function updateHeaderSalesPill() {
    var btn = document.getElementById('hdr-sales-btn');
    if (!btn) return;
    var snap = getHeaderPillSnapshot();
    btn.setAttribute('title', snap.title);
    btn.setAttribute('aria-label', snap.label + ' ' + money(snap.amount));
    btn.classList.toggle('is-sales-mode', !snap.isCashIn);
    var lblEl = btn.querySelector('.header-sales-label');
    var valEl = btn.querySelector('.header-sales-val');
    if (lblEl) lblEl.textContent = snap.label;
    if (valEl) valEl.textContent = money(snap.amount);
  }

  function renderHeaderAndNav() {
    var pill = getHeaderPillSnapshot();
    var isBackedUp = state.settings.lastBackupDate === todayKey();

    var topBtns = NAV_ITEMS.map(function (n) {
      var tourAttr = n.tour ? ' data-tour-target="' + n.tour + '"' : '';
      return '<button type="button" class="desktop-nav-btn ' + (ui.tab === n.id ? 'active' : '') + '" data-nav="' + n.id + '"' + tourAttr + '>' + esc(n.label) + '</button>';
    }).join('');
    var botBtns = NAV_ITEMS.map(function (n) {
      var tourAttr = n.tour ? ' data-tour-target="' + n.tour + '"' : '';
      return '<button type="button" class="bottom-nav-btn ' + (ui.tab === n.id ? 'active' : '') + '" data-nav="' + n.id + '"' + tourAttr + '>' + n.icon + '<span>' + esc(n.mobile) + '</span></button>';
    }).join('');

    return {
      header:
        '<header class="app-header">' +
          '<div class="header-inner">' +
            '<button type="button" class="store-brand" data-nav="dashboard">' + esc(state.settings.storeName) + '</button>' +
            '<nav class="desktop-nav" aria-label="Main navigation">' + topBtns + '</nav>' +
            '<div class="header-right">' +
              '<button type="button" class="header-sales-badge' + (pill.isCashIn ? '' : ' is-sales-mode') + '" id="hdr-sales-btn" title="' + esc(pill.title) + '">' +
                '<span class="header-sales-label">' + esc(pill.label) + '</span>' +
                '<span class="mono header-sales-val">' + esc(money(pill.amount)) + '</span>' +
              '</button>' +
              '<button type="button" class="header-backup-btn" id="hdr-backup-btn" aria-label="' + (isBackedUp ? 'Backed up today' : 'Backup needed today') + '" title="' + (isBackedUp ? 'Backed up today' : 'Backup due today') + '">' +
                '<span class="backup-dot' + (isBackedUp ? ' ok' : '') + '"></span>' +
                '<span class="header-backup-text">' + (isBackedUp ? 'Saved' : 'Backup') + '</span>' +
              '</button>' +
              '<button type="button" class="header-action-btn" id="hdr-pos-btn">+ Sale</button>' +
            '</div>' +
          '</div>' +
        '</header>',
      bottom: '<nav class="bottom-nav" aria-label="Mobile navigation">' + botBtns + '</nav>'
    };
  }

  function renderBackupBannerIfNeeded() {
    var hr = new Date().getHours();
    if (hr >= 17 && state.settings.lastBackupDate !== todayKey()) {
      return (
        '<div class="banner banner-amber">' +
          '<div>' +
            '<div class="banner-title">5:00 PM Backup Reminder</div>' +
            '<div class="banner-text">Save today\'s store records to a backup file so nothing is ever lost.</div>' +
          '</div>' +
          '<div class="banner-actions">' +
            '<button type="button" class="btn btn-primary" data-action="save-backup">Save Backup File</button>' +
          '</div>' +
        '</div>'
      );
    }
    return '';
  }

  /* ---------- First-Visit Clean Setup Screen (Per-Brand Angkat/kg!) ---------- */

  function renderSetupScreen() {
    var rowsHtml = ui.setup.rows.map(function (row, idx) {
      var puhunan = round2(toNum(row.angkatPerKg, 0) * toNum(row.sizeKg, 0));
      return (
        '<div class="card-soft stack-sm">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;">' +
            '<strong>Brand #' + (idx + 1) + '</strong>' +
            (ui.setup.rows.length > 1
              ? '<button type="button" class="btn btn-danger-outline" style="min-height:36px;padding:0 10px;font-size:12px;" data-setup-rm="' + idx + '">Remove</button>'
              : '') +
          '</div>' +
          '<div class="form-grid-3">' +
            '<div class="field" style="grid-column: span 2;"><label>Brand</label><input class="input setup-tank" data-idx="' + idx + '" data-field="brand" value="' + esc(row.brand) + '" placeholder="e.g., Petron Gasul, Solane" /></div>' +
            '<div class="field"><label>Weight (kg)</label><input class="input mono setup-tank" type="number" min="0.5" step="0.1" data-idx="' + idx + '" data-field="sizeKg" value="' + esc(row.sizeKg) + '" /></div>' +
          '</div>' +
          '<div class="form-grid-2">' +
            '<div class="field"><label>Angkat per kg (₱/kg)</label><input class="input mono setup-tank" type="number" min="0" step="0.5" data-idx="' + idx + '" data-field="angkatPerKg" value="' + esc(row.angkatPerKg) + '" /></div>' +
            '<div class="field"><label>Puhunan (Automatic)</label><div class="puhunan-auto-box mono" id="setup-puh-' + idx + '"><span>' + esc(money(puhunan)) + '</span></div></div>' +
            '<div class="field"><label>Retailer / Business</label><input class="input mono setup-tank" type="number" min="0" step="1" data-idx="' + idx + '" data-field="retailerPrice" value="' + esc(row.retailerPrice) + '" /></div>' +
            '<div class="field"><label>Economic Consumer</label><input class="input mono setup-tank" type="number" min="0" step="1" data-idx="' + idx + '" data-field="consumerPrice" value="' + esc(row.consumerPrice) + '" /></div>' +
            '<div class="field"><label>Special Price (₱, optional)</label><input class="input mono setup-tank" type="number" min="0" step="1" data-idx="' + idx + '" data-field="specialPrice" value="' + esc(row.specialPrice || '') + '" placeholder="Leave empty" /></div>' +
            '<div class="field"><label>Full Now</label><input class="input mono setup-tank" type="number" min="0" step="1" data-idx="' + idx + '" data-field="fullQty" value="' + esc(row.fullQty) + '" /></div>' +
            '<div class="field"><label>Empty Now</label><input class="input mono setup-tank" type="number" min="0" step="1" data-idx="' + idx + '" data-field="emptyQty" value="' + esc(row.emptyQty) + '" /></div>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<div class="setup-wrap">' +
        '<div class="setup-hero">' +
          '<h1>Welcome to LPG Store Tracker</h1>' +
          '<p class="muted" style="margin-top:6px;">Set each brand\'s own Angkat/kg, weight, and selling prices. Puhunan calculates automatically.</p>' +
        '</div>' +
        '<div class="stack">' +
          '<div class="card stack-sm">' +
            '<h2 class="card-title">1. Store Name</h2>' +
            '<div class="field"><label>Store Name</label><input id="setup-store-name" class="input" value="' + esc(ui.setup.storeName) + '" placeholder="e.g., Santos LPG Store" /></div>' +
          '</div>' +

          '<div class="card stack-sm">' +
            '<h2 class="card-title">2. Your Brands, Pricing & Starting Stock</h2>' +
            '<p class="card-subtitle">Each brand can have its own Angkat per kg and selling prices. Puhunan = Angkat/kg × Weight.</p>' +
            rowsHtml +
            '<button type="button" class="btn" id="setup-add-row">+ Add Another Brand / Size</button>' +
          '</div>' +

          '<button type="button" class="btn btn-primary btn-full" id="setup-finish-btn" style="min-height:52px;font-size:16px;">Start Using Store Tracker</button>' +
        '</div>' +
      '</div>'
    );
  }

  function bindSetupEvents() {
    var storeEl = document.getElementById('setup-store-name');
    if (storeEl) storeEl.oninput = function () { ui.setup.storeName = storeEl.value; };

    document.querySelectorAll('.setup-tank').forEach(function (el) {
      el.oninput = function () {
        var idx = Number(el.getAttribute('data-idx'));
        var field = el.getAttribute('data-field');
        ui.setup.rows[idx][field] = el.value;
        var puhEl = document.getElementById('setup-puh-' + idx);
        if (puhEl) {
          var puh = round2(toNum(ui.setup.rows[idx].angkatPerKg, 0) * toNum(ui.setup.rows[idx].sizeKg, 0));
          puhEl.innerHTML = '<span>' + esc(money(puh)) + '</span>';
        }
      };
    });

    document.querySelectorAll('[data-setup-rm]').forEach(function (btn) {
      btn.onclick = function () {
        ui.setup.rows.splice(Number(btn.getAttribute('data-setup-rm')), 1);
        renderApp();
      };
    });

    var addBtn = document.getElementById('setup-add-row');
    if (addBtn) addBtn.onclick = function () {
      ui.setup.rows.push({
        brand: '',
        angkatPerKg: '85',
        sizeKg: '11',
        retailerPrice: '1130',
        consumerPrice: '1210',
        specialPrice: '',
        fullQty: '0',
        emptyQty: '0',
        lowStockAt: '3'
      });
      renderApp();
    };

    var finishBtn = document.getElementById('setup-finish-btn');
    if (finishBtn) finishBtn.onclick = function () {
      var name = ui.setup.storeName.trim();
      if (!name) { showToast('Please enter your Store Name.', 'error'); return; }
      var tanks = [];
      for (var i = 0; i < ui.setup.rows.length; i++) {
        var r = ui.setup.rows[i];
        if (!r.brand.trim()) { showToast('Please enter a brand name for Brand #' + (i + 1) + '.', 'error'); return; }
        var specVal = (r.specialPrice !== '' && r.specialPrice != null && toNum(r.specialPrice, 0) > 0) ? round2(toNum(r.specialPrice, 0)) : null;
        tanks.push({
          id: uid('tank'),
          brand: r.brand.trim(),
          sizeKg: Math.max(0.1, round2(toNum(r.sizeKg, 11))),
          angkatPerKg: Math.max(0, round2(toNum(r.angkatPerKg, 0))),
          retailerPrice: Math.max(0, round2(toNum(r.retailerPrice, 0))),
          consumerPrice: Math.max(0, round2(toNum(r.consumerPrice, 0))),
          specialPrice: specVal,
          fullQty: Math.max(0, Math.floor(toNum(r.fullQty, 0))),
          emptyQty: Math.max(0, Math.floor(toNum(r.emptyQty, 0))),
          loanedQty: 0,
          damagedQty: 0,
          lowStockAt: Math.max(0, Math.floor(toNum(r.lowStockAt, 3)))
        });
      }
      state.settings.storeName = name;
      state.tanks = tanks;
      state.settings.isSetupDone = true;
      ui.pos.tankId = tanks[0].id;
      saveState();
      showToast('Store ready! You can now record sales.', 'success');
      renderApp();
    };
  }

  /* ---------- TAB 1: Dashboard & Quick POS ---------- */

  function getCartTotals() {
    var totalSales = 0, totalPuhunan = 0, totalProfit = 0;
    for (var i = 0; i < ui.pos.cart.length; i++) {
      totalSales += ui.pos.cart[i].lineSales;
      totalPuhunan += ui.pos.cart[i].linePuhunan;
      totalProfit += ui.pos.cart[i].lineProfit;
    }
    return {
      totalSales: round2(totalSales),
      totalPuhunan: round2(totalPuhunan),
      totalProfit: round2(totalProfit)
    };
  }

  function updateSukliDisplay() {
    var box = document.getElementById('sukli-display');
    if (!box) return;
    var totals = getCartTotals();
    if (ui.pos.paymentMethod !== 'Cash') {
      box.style.display = 'none';
      return;
    }
    box.style.display = '';
    var raw = String(ui.pos.cashReceived || '').trim();
    if (raw === '') {
      box.className = 'sukli-box';
      box.innerHTML = '<span>Change Due</span><span class="sukli-amount">' + esc(money(0)) + '</span>';
      return;
    }
    var cash = toNum(raw, 0);
    if (cash <= 0) {
      box.className = 'sukli-box short';
      box.innerHTML = '<span>Insufficient cash received</span><span class="sukli-amount">' + esc(money(totals.totalSales)) + ' short</span>';
      return;
    }
    var diff = round2(cash - totals.totalSales);
    if (diff >= 0) {
      box.className = 'sukli-box ok';
      box.innerHTML = '<span>Change Due</span><span class="sukli-amount">' + esc(money(diff)) + '</span>';
    } else {
      box.className = 'sukli-box short';
      box.innerHTML = '<span>Insufficient cash received · Short by</span><span class="sukli-amount">' + esc(money(Math.abs(diff))) + '</span>';
    }
  }

  function renderDashboardTab() {
    var today = todayKey();
    var showRefillBanner =
      state.tanks.length > 0 &&
      state.settings.lastRefillCheckDate !== today &&
      state.settings.lastRefillSnoozeDate !== today;

    var refillBanner = showRefillBanner
      ? '<div class="banner banner-green">' +
          '<div>' +
            '<div class="banner-title">Nakargahan na ba ang mga tangke?</div>' +
            '<div class="banner-text">Did your supplier deliver refilled tanks today? Log them to turn Empty into Full.</div>' +
          '</div>' +
          '<div class="banner-actions">' +
            '<button type="button" class="btn btn-green" id="refill-yes-btn">Yes</button>' +
            '<button type="button" class="btn" id="refill-later-btn">Later</button>' +
          '</div>' +
        '</div>'
      : '';

    if (!findTank(ui.pos.tankId) && state.tanks.length > 0) {
      ui.pos.tankId = state.tanks[0].id;
    }
    var selTank = findTank(ui.pos.tankId);
    var sameWeightOthers = findSameWeightOtherTanks(selTank);
    if (ui.pos.swapType === 'CROSS_SWAP' && sameWeightOthers.length > 0 && !sameWeightOthers.some(function (t) { return t.id === ui.pos.returnedTankId; })) {
      ui.pos.returnedTankId = sameWeightOthers[0].id;
    }

    // Per-Brand Quick Price & Angkat Adjust Card
    var priceRowsHtml = state.tanks.map(function (t) {
      var puh = getPuhunan(t);
      return (
        '<div class="price-row">' +
          '<div class="price-row-head">' +
            '<div class="tank-card-title-row">' + brandChipHtml(t.brand) + '<strong>' + esc(t.brand) + '</strong></div>' +
            '<span class="muted mono" id="qp-puh-' + esc(t.id) + '">Puhunan: ' + esc(money(puh)) + '</span>' +
          '</div>' +
          '<div class="form-grid-2">' +
            '<div class="field"><label>Angkat/kg (₱/kg)</label><input class="input mono qp-tank" type="number" min="0" step="0.5" data-tid="' + esc(t.id) + '" data-field="angkatPerKg" value="' + esc(t.angkatPerKg) + '" /></div>' +
            '<div class="field"><label>Weight (kg)</label><input class="input mono qp-tank" type="number" min="0.1" step="0.1" data-tid="' + esc(t.id) + '" data-field="sizeKg" value="' + esc(t.sizeKg) + '" /></div>' +
            '<div class="field"><label>Retailer Price</label><input class="input mono qp-tank" type="number" min="0" step="1" data-tid="' + esc(t.id) + '" data-field="retailerPrice" value="' + esc(t.retailerPrice) + '" /></div>' +
            '<div class="field"><label>Consumer Price</label><input class="input mono qp-tank" type="number" min="0" step="1" data-tid="' + esc(t.id) + '" data-field="consumerPrice" value="' + esc(t.consumerPrice) + '" /></div>' +
            '<div class="field" style="grid-column: span 2;"><label>Special Price (₱, optional)</label><input class="input mono qp-tank" type="number" min="0" step="1" data-tid="' + esc(t.id) + '" data-field="specialPrice" value="' + esc(t.specialPrice > 0 ? t.specialPrice : '') + '" placeholder="Unset — leave empty until needed" /></div>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    var quickPriceCard =
      '<div class="card quick-price-card' + (ui.priceAdjustOpen ? ' is-open' : '') + '">' +
        '<div class="card-header" style="margin-bottom:' + (ui.priceAdjustOpen ? '12px' : '0') + ';">' +
          '<div>' +
            '<h2 class="card-title">Prices & Angkat per Brand</h2>' +
            '<p class="card-subtitle">Past receipts keep their locked prices.</p>' +
          '</div>' +
          '<button type="button" class="btn btn-amber-soft" id="toggle-price-btn">' + (ui.priceAdjustOpen ? 'Hide' : 'Edit Prices') + '</button>' +
        '</div>' +
        (ui.priceAdjustOpen
          ? '<div class="stack-sm">' +
              (priceRowsHtml || '<p class="muted">Add a brand in Settings first.</p>') +
              (state.tanks.length > 0 ? '<button type="button" class="btn btn-primary btn-full" id="qp-save-btn">Save Brand Prices</button>' : '') +
            '</div>'
          : '') +
      '</div>';

    // Pick first tank with stock > 0 for Tutorial Step 1 target
    var firstTourTankId = '';
    for (var ti = 0; ti < state.tanks.length; ti++) {
      if (state.tanks[ti].fullQty > 0) { firstTourTankId = state.tanks[ti].id; break; }
    }
    if (!firstTourTankId && state.tanks[0]) firstTourTankId = state.tanks[0].id;

    function getCartQtyForTank(tid) {
      var q = 0;
      for (var i = 0; i < ui.pos.cart.length; i++) {
        if (ui.pos.cart[i].tankId === tid) q += Math.max(0, toNum(ui.pos.cart[i].qty, 0));
      }
      return q;
    }

    function getCartStockUsedForTank(tid) {
      var q = 0;
      for (var i = 0; i < ui.pos.cart.length; i++) {
        var c = ui.pos.cart[i];
        if (c.tankId === tid && c.swapType !== 'GAS_ONLY') q += Math.max(0, toNum(c.qty, 0));
      }
      return q;
    }

    // Live Tank Count Cards — compact 2-col on mobile (<=768px), full 4-badge cards on desktop
    var tankCardsHtml = state.tanks.length === 0
      ? emptyStateHtml('tank', 'No tanks yet', 'Add brands in Settings to start selling.')
      : '<div class="tank-cards-grid">' + state.tanks.map(function (t) {
          var total = getTankTotal(t);
          var puh = getPuhunan(t);
          var isOut = t.fullQty === 0;
          var isLow = !isOut && t.fullQty <= t.lowStockAt;
          var statusPill = isOut
            ? '<span class="status-pill pill-out">OUT OF STOCK</span>'
            : (isLow ? '<span class="status-pill pill-low">LOW STOCK</span>' : '');
          var qtyInCart = getCartQtyForTank(t.id);
          var stockUsed = getCartStockUsedForTank(t.id);
          var canInc = ui.pos.swapType === 'GAS_ONLY' || (t.fullQty > stockUsed);
          var tourAttr = t.id === firstTourTankId ? ' data-tour-target="pos-add-one"' : '';
          var mobStockCls = isOut ? ' is-out' : (isLow ? ' is-low' : '');
          return (
            '<div class="card tank-card' + (qtyInCart > 0 ? ' in-cart' : '') + '" data-tank-card="' + esc(t.id) + '">' +
              '<div class="tank-card-mobile-top pos-mobile-only">' +
                '<div class="tank-card-mobile-title">' +
                  brandChipHtml(t.brand) +
                  '<span class="tank-card-mobile-size">' + esc(sizeLabel(t.sizeKg)) + '</span>' +
                '</div>' +
                '<button type="button" class="tank-audit-kebab" data-edit-stock="' + esc(t.id) + '" aria-label="Audit ' + esc(t.brand + ' ' + sizeLabel(t.sizeKg)) + '">⋮</button>' +
              '</div>' +
              '<div class="tank-card-mobile-stock pos-mobile-only' + mobStockCls + '">' +
                '<div class="tank-card-full-num mono">' + t.fullQty + '</div>' +
                '<div class="tank-card-full-lbl">Full</div>' +
                '<div class="tank-card-sub-meta mono">Empty ' + t.emptyQty + ' • Loaned ' + t.loanedQty + '</div>' +
              '</div>' +
              '<div class="tank-card-head pos-desktop-only">' +
                '<div>' +
                  '<div class="tank-card-title-row">' +
                    brandChipHtml(t.brand) +
                    '<h3 class="card-title" style="font-size:16px;">' + esc(t.brand) + ' ' + esc(sizeLabel(t.sizeKg)) + '</h3>' +
                  '</div>' +
                  '<p class="card-subtitle mono">Puhunan ' + esc(money(puh)) + ' · ' + esc(money(getSellingPrice(t, ui.pos.priceType))) + '</p>' +
                '</div>' +
                statusPill +
              '</div>' +
              '<div class="tank-badges pos-desktop-only">' +
                '<div class="tank-badge badge-total"><div class="tank-badge-label">Total</div><div class="tank-badge-value">' + total + '</div></div>' +
                '<div class="tank-badge badge-empty"><div class="tank-badge-label">Empty</div><div class="tank-badge-value">' + t.emptyQty + '</div></div>' +
                '<div class="tank-badge badge-loan"><div class="tank-badge-label">Loaned</div><div class="tank-badge-value">' + t.loanedQty + '</div></div>' +
                '<div class="tank-badge badge-full"><div class="tank-badge-label">Full</div><div class="tank-badge-value">' + t.fullQty + '</div></div>' +
              '</div>' +
              '<div class="btn-row tank-card-footer-row">' +
                '<div class="tank-card-stepper">' +
                  '<button type="button" class="tank-card-step-btn is-dec" data-card-dec="' + esc(t.id) + '" aria-label="Remove 1 ' + esc(t.brand) + ' from cart"' + (qtyInCart > 0 ? '' : ' disabled') + '>−</button>' +
                  '<span class="tank-card-step-qty mono" data-card-qty="' + esc(t.id) + '" aria-live="polite">' + qtyInCart + '</span>' +
                  '<button type="button" class="tank-card-step-btn is-inc" data-card-inc="' + esc(t.id) + '" aria-label="Add 1 ' + esc(t.brand) + ' to cart"' + (canInc ? '' : ' disabled') + tourAttr + '>+</button>' +
                '</div>' +
                '<button type="button" class="btn pos-desktop-only" data-edit-stock="' + esc(t.id) + '">Audit</button>' +
              '</div>' +
            '</div>'
          );
        }).join('') + '</div>';

    // Selected Items Summary Strip & Cart Rows
    var totals = getCartTotals();
    var summaryStripHtml = buildPosSummaryStripHtml();

    var cartHtml = ui.pos.cart.length === 0
      ? '<div class="empty-inline">' + EMPTY_SVGS.tank + '<span>Tap <strong>+</strong> on any tank card to add items.</span></div>'
      : '<div class="cart-list">' + ui.pos.cart.map(function (it, idx) {
          var tankObj = findTank(it.tankId);
          var others = tankObj ? findSameWeightOtherTanks(tankObj) : [];
          var crossRowHtml = '';
          if (it.swapType === 'CROSS_SWAP') {
            crossRowHtml =
              '<div class="cart-cross-row">' +
                '<label>Returned empty brand:</label>' +
                (others.length > 0
                  ? '<select class="select" data-cart-ret="' + idx + '">' +
                      others.map(function (o) {
                        return '<option value="' + esc(o.id) + '" ' + (o.id === it.returnedTankId ? 'selected' : '') + '>' + esc(o.brand + ' ' + sizeLabel(o.sizeKg)) + ' empty</option>';
                      }).join('') +
                    '</select>'
                  : '<span class="muted text-amber" style="font-size:12px;">Add another ' + esc(sizeLabel(it.sizeKg)) + ' brand in Settings to cross-swap.</span>') +
              '</div>';
          }
          return (
            '<div class="cart-item" data-cart-idx="' + idx + '">' +
              '<div class="cart-item-top">' +
                '<div>' +
                  '<div class="cart-item-head">' + brandChipHtml(it.brand) + '<strong>' + esc(it.brand) + ' ' + esc(sizeLabel(it.sizeKg)) + '</strong></div>' +
                  '<div class="muted">' + esc(priceTypeName(it.priceType)) + ' · ' + esc(swapTypeName(it.swapType)) + (it.swapType === 'CROSS_SWAP' && it.returnedBrand ? ' (' + esc(it.returnedBrand) + ')' : '') + '</div>' +
                '</div>' +
                '<strong class="mono cart-line-sales" style="font-size:16px;">' + esc(money(it.lineSales)) + '</strong>' +
              '</div>' +
              '<div class="cart-item-swap-bar">' +
                '<select class="cart-swap-select" data-cart-swap="' + idx + '" aria-label="Swap option for ' + esc(it.brand) + '">' +
                  '<option value="SAME_SWAP"' + (it.swapType === 'SAME_SWAP' ? ' selected' : '') + '>Same-Brand</option>' +
                  '<option value="CROSS_SWAP"' + (it.swapType === 'CROSS_SWAP' ? ' selected' : '') + '>Cross-Brand Swap</option>' +
                  '<option value="GAS_ONLY"' + (it.swapType === 'GAS_ONLY' ? ' selected' : '') + '>Own Tank (Gas Only)</option>' +
                  '<option value="FREE_LOAN"' + (it.swapType === 'FREE_LOAN' ? ' selected' : '') + '>Free Loan (₱0 Deposit)</option>' +
                '</select>' +
                (it.qty >= 2
                  ? '<button type="button" class="cart-split-btn" data-cart-split="' + idx + '">+ Split</button>'
                  : '') +
              '</div>' +
              crossRowHtml +
              '<div class="cart-item-actions">' +
                '<div class="stepper stepper-sm">' +
                  '<button type="button" class="stepper-btn" data-cart-dec="' + idx + '" aria-label="Decrease quantity">−</button>' +
                  '<input class="stepper-input mono cart-line-qty" type="number" readonly value="' + it.qty + '" aria-label="Quantity in cart" />' +
                  '<button type="button" class="stepper-btn stepper-plus" data-cart-inc="' + idx + '" aria-label="Increase quantity">+</button>' +
                '</div>' +
                '<span class="muted mono">Profit: <strong class="text-green cart-line-profit">' + esc(money(it.lineProfit)) + '</strong></span>' +
                '<button type="button" class="btn btn-danger-outline" style="min-height:38px;padding:0 10px;font-size:12px;" data-cart-rm="' + idx + '">Remove</button>' +
              '</div>' +
            '</div>'
          );
        }).join('') + '</div>';

    var contactOptions = '<option value="">-- Pick Saved Contact (or type below) --</option>' +
      state.contacts.map(function (c) {
        return '<option value="' + esc(c.id) + '" ' + (c.id === ui.pos.selectedContactId ? 'selected' : '') + '>' + esc(c.name) + (c.phone ? ' (' + esc(c.phone) + ')' : '') + '</option>';
      }).join('');

    var posSheetOpen = Boolean(ui.pos.sheetOpen);
    var posCard =
      '<div class="pos-sheet-backdrop' + (posSheetOpen ? ' sheet-open' : '') + '" id="pos-sheet-backdrop"></div>' +
      '<div class="card stack' + (posSheetOpen ? ' sheet-open' : '') + '" id="quick-pos-card">' +
        '<div class="pos-sheet-chrome">' +
          '<div class="pos-sheet-handle"></div>' +
          '<div class="pos-sheet-head">' +
            '<span class="pos-sheet-title">Checkout</span>' +
            '<button type="button" class="pos-sheet-close" id="pos-sheet-close" aria-label="Close checkout">×</button>' +
          '</div>' +
        '</div>' +
        '<div class="pos-desktop-only">' +
          '<h2 class="card-title">Quick POS</h2>' +
          '<p class="card-subtitle">Tap <strong>+</strong> on the tank cards to build the order.</p>' +
        '</div>' +

        summaryStripHtml +

        '<div class="stack-sm">' +
          '<div class="field-label"><span class="pos-step-num">1</span>Pick Price Type</div>' +
          '<div class="segmented segmented-3">' +
            '<button type="button" class="seg-btn ' + (ui.pos.priceType === 'RETAILER' ? 'active' : '') + '" data-price-type="RETAILER">Retailer</button>' +
            '<button type="button" class="seg-btn ' + (ui.pos.priceType === 'CONSUMER' ? 'active' : '') + '" data-price-type="CONSUMER">Economic</button>' +
            '<button type="button" class="seg-btn ' + (ui.pos.priceType === 'SPECIAL' ? 'active' : '') + '" data-price-type="SPECIAL">Special Price</button>' +
          '</div>' +
        '</div>' +

        '<div class="stack-sm">' +
          '<div class="field-label"><span class="pos-step-num">2</span>Pick Tank Swap Option</div>' +
          '<div class="swap-options">' +
            '<button type="button" class="swap-option ' + (ui.pos.swapType === 'SAME_SWAP' ? 'active' : '') + '" data-swap-type="SAME_SWAP"><span class="swap-option-title">Same-Brand</span><span class="swap-option-sub">-Full, +Empty of same brand</span></button>' +
            '<button type="button" class="swap-option ' + (ui.pos.swapType === 'CROSS_SWAP' ? 'active' : '') + '" data-swap-type="CROSS_SWAP"><span class="swap-option-title">Free Cross-Brand Swap</span><span class="swap-option-sub">₱0 fee · choose returned brand</span></button>' +
            '<button type="button" class="swap-option ' + (ui.pos.swapType === 'GAS_ONLY' ? 'active' : '') + '" data-swap-type="GAS_ONLY"><span class="swap-option-title">Customer Own Tank</span><span class="swap-option-sub">Gas only · no stock change</span></button>' +
            '<button type="button" class="swap-option ' + (ui.pos.swapType === 'FREE_LOAN' ? 'active' : '') + '" data-swap-type="FREE_LOAN"><span class="swap-option-title">No Empty (Free Loan)</span><span class="swap-option-sub">₱0 deposit · -Full, +Loaned</span></button>' +
          '</div>' +
        '</div>' +

        '<div class="card-soft stack-sm" id="pos-checkout-section">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;">' +
            '<strong><span class="pos-step-num">3</span>Customer &amp; Payment (' + ui.pos.cart.length + ')</strong>' +
            (ui.pos.cart.length > 0 ? '<button type="button" class="btn" style="min-height:36px;padding:0 10px;font-size:12px;" id="pos-clear-btn">Clear</button>' : '') +
          '</div>' +
          cartHtml +
          (ui.pos.cart.length > 0
            ? '<div style="border-top:1px solid var(--border);padding-top:10px;display:flex;justify-content:space-between;align-items:baseline;">' +
                '<span class="muted">Profit: <strong class="text-green mono" id="cart-total-profit">' + esc(money(totals.totalProfit)) + '</strong></span>' +
                '<span style="font-size:18px;font-weight:800;" class="mono" id="cart-total-sales">Total: ' + esc(money(totals.totalSales)) + '</span>' +
              '</div>' +
              (function () {
                var posErr = ui.pos.errors || { customer: '', cash: '' };
                var isCash = ui.pos.paymentMethod === 'Cash';
                var isUtang = ui.pos.paymentMethod === 'Utang';
                var hasLoanItem = ui.pos.cart.some(function (c) { return c.swapType === 'FREE_LOAN'; });
                var custTrim = String(ui.pos.customerName || '').trim();
                var isWalkInActive = custTrim.toLowerCase() === 'walk-in customer';
                var datalistHtml = '<datalist id="pos-contacts-list">' +
                  state.contacts.map(function (c) {
                    return '<option value="' + esc(c.name) + '"></option>';
                  }).join('') +
                  '</datalist>';
                return (
                  (state.contacts.length > 0
                    ? '<div class="field"><label>Saved Contact</label><select id="pos-contact-pick" class="select">' + contactOptions + '</select></div>'
                    : '') +
                  '<div class="form-grid-2">' +
                    '<div class="field">' +
                      '<div class="field-label-row">' +
                        '<label for="pos-cust">Customer Name <span class="text-red">*</span></label>' +
                        (!isUtang && !hasLoanItem
                          ? '<button type="button" class="quick-pill-btn walkin-pill' + (isWalkInActive ? ' active' : '') + '" id="pos-walkin-btn">Walk-in Customer</button>'
                          : '<button type="button" class="quick-pill-btn walkin-pill" id="pos-walkin-btn" title="Utang/Free Loan needs a real name">Walk-in Customer</button>') +
                      '</div>' +
                      '<input id="pos-cust" class="input' + (posErr.customer ? ' input-error' : '') + '" list="pos-contacts-list" autocomplete="off" value="' + esc(ui.pos.customerName) + '" placeholder="Enter customer name..." />' +
                      datalistHtml +
                      (posErr.customer ? '<div class="field-error" id="pos-cust-err">' + esc(posErr.customer) + '</div>' : '<div class="field-error" id="pos-cust-err" hidden></div>') +
                    '</div>' +
                    '<div class="field"><label for="pos-phone">Phone (Optional)</label><input id="pos-phone" class="input" value="' + esc(ui.pos.customerPhone) + '" placeholder="09xx-..." /></div>' +
                  '</div>' +
                  '<div class="form-grid-2">' +
                    '<div class="field"><label for="pos-payment">Payment Method</label><select id="pos-payment" class="select">' +
                      state.settings.paymentMethods.map(function (m) { return '<option value="' + esc(m) + '" ' + (m === ui.pos.paymentMethod ? 'selected' : '') + '>' + esc(m) + '</option>'; }).join('') +
                    '</select></div>' +
                    (isCash
                      ? '<div class="field">' +
                          '<label for="pos-cash">Cash Received (₱) <span class="text-red">*</span></label>' +
                          '<input id="pos-cash" class="input mono' + (posErr.cash ? ' input-error' : '') + '" type="number" inputmode="decimal" min="0" step="any" value="' + esc(ui.pos.cashReceived) + '" placeholder="Enter amount received..." />' +
                          (posErr.cash ? '<div class="field-error" id="pos-cash-err">' + esc(posErr.cash) + '</div>' : '<div class="field-error" id="pos-cash-err" hidden></div>') +
                        '</div>'
                      : '<div class="field">' +
                          '<label>Payment Status</label>' +
                          '<div class="pay-status-box ' + (isUtang ? 'is-utang' : 'is-paid') + '">' +
                            (isUtang ? 'Saved as Utang' : ('Paid via ' + esc(ui.pos.paymentMethod))) +
                          '</div>' +
                        '</div>'
                    ) +
                  '</div>' +
                  '<div id="sukli-display" class="sukli-box"' + (isCash ? '' : ' style="display:none;"') + '></div>' +
                  '<div class="field"><label for="pos-note">Note (Optional)</label><input id="pos-note" class="input" value="' + esc(ui.pos.note) + '" placeholder="Optional note" /></div>' +
                  '<button type="button" class="btn btn-green btn-full" id="pos-checkout-btn" data-tour-target="pos-complete-sale" style="min-height:52px;font-size:16px;">Complete Sale</button>'
                );
              })()
            : '') +
        '</div>' +
      '</div>';

    var actionsBar =
      '<div class="btn-row pos-top-actions">' +
        '<button type="button" class="btn btn-green btn-grow" id="open-refill-btn"><span class="pos-desktop-inline">Log Refilled Tanks</span><span class="pos-mobile-inline">Log Refill</span></button>' +
        '<button type="button" class="btn btn-grow" id="open-expense-btn"><span class="pos-desktop-inline">+ Store Expense</span><span class="pos-mobile-inline">+ Expense</span></button>' +
      '</div>';

    return (
      '<div class="stack">' +
        renderBackupBannerIfNeeded() +
        refillBanner +
        actionsBar +
        '<div class="dashboard-split">' +
          '<div class="stack">' +
            quickPriceCard +
            '<div class="pos-heading-row">' +
              '<h2 class="section-heading">Live Tank Counts</h2>' +
              '<span class="muted pos-desktop-only">Total · Empty · Loaned · Full</span>' +
              '<button type="button" class="mobile-edit-prices-pill pos-mobile-only' + (ui.priceAdjustOpen ? ' active' : '') + '" id="mobile-edit-prices-btn">' + (ui.priceAdjustOpen ? 'Hide Prices' : 'Edit Prices') + '</button>' +
            '</div>' +
            tankCardsHtml +
          '</div>' +
          '<div>' + posCard + '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function bindDashboardEvents() {
    var refillYes = document.getElementById('refill-yes-btn');
    var refillLater = document.getElementById('refill-later-btn');
    var openRefill = document.getElementById('open-refill-btn');
    var openExp = document.getElementById('open-expense-btn');
    if (refillYes) refillYes.onclick = openRefillModal;
    if (openRefill) openRefill.onclick = openRefillModal;
    if (refillLater) refillLater.onclick = function () {
      state.settings.lastRefillSnoozeDate = todayKey();
      saveState();
      renderApp();
    };
    if (openExp) openExp.onclick = function () { openExpenseModal(null); };

    var togglePrice = document.getElementById('toggle-price-btn');
    if (togglePrice) togglePrice.onclick = function () {
      ui.priceAdjustOpen = !ui.priceAdjustOpen;
      renderApp();
    };

    // Live auto-Puhunan update while typing in Quick Price & Angkat card
    document.querySelectorAll('.qp-tank').forEach(function (inp) {
      inp.oninput = function () {
        var tid = inp.getAttribute('data-tid');
        var angEl = document.querySelector('.qp-tank[data-tid="' + tid + '"][data-field="angkatPerKg"]');
        var wtEl = document.querySelector('.qp-tank[data-tid="' + tid + '"][data-field="sizeKg"]');
        var puhEl = document.getElementById('qp-puh-' + tid);
        if (angEl && wtEl && puhEl) {
          puhEl.textContent = 'Puhunan (auto): ' + money(round2(toNum(angEl.value, 0) * toNum(wtEl.value, 0)));
        }
      };
    });

    var qpSave = document.getElementById('qp-save-btn');
    if (qpSave) qpSave.onclick = function () {
      document.querySelectorAll('.qp-tank').forEach(function (inp) {
        var t = findTank(inp.getAttribute('data-tid'));
        var field = inp.getAttribute('data-field');
        if (!t) return;
        if (field === 'sizeKg') t.sizeKg = Math.max(0.1, round2(toNum(inp.value, t.sizeKg)));
        else if (field === 'specialPrice') {
          t.specialPrice = (inp.value !== '' && toNum(inp.value, 0) > 0) ? round2(toNum(inp.value, 0)) : null;
        } else t[field] = Math.max(0, round2(toNum(inp.value, 0)));
      });
      saveState();
      ui.priceAdjustOpen = false;
      showToast('Brand prices & Angkat/kg updated! Past receipts stay locked.', 'success');
      renderApp();
    };

    document.querySelectorAll('[data-edit-stock]').forEach(function (btn) {
      btn.onclick = function () { openEditStockModal(btn.getAttribute('data-edit-stock')); };
    });

    // Live Tank card steppers ([data-card-inc], [data-card-dec]) and cart controls
    // ([data-cart-inc], [data-cart-dec], [data-cart-rm], [data-cart-swap], [data-cart-ret], [data-cart-split])
    // are handled via single delegated listeners on #app.

    document.querySelectorAll('[data-price-type]').forEach(function (btn) {
      btn.onclick = function () {
        var nextTier = btn.getAttribute('data-price-type');
        ui.pos.priceType = nextTier;
        var skipped = 0;
        ui.pos.cart.forEach(function (it) {
          var tank = findTank(it.tankId);
          if (!tank) return;
          var nextPrice = getSellingPrice(tank, nextTier);
          if (nextPrice <= 0) { skipped += 1; return; }
          it.priceType = nextTier;
          it.unitPrice = nextPrice;
          it.unitCost = getPuhunan(tank);
          it.lineSales = round2(it.unitPrice * it.qty);
          it.linePuhunan = round2(it.unitCost * it.qty);
          it.lineProfit = round2((it.unitPrice - it.unitCost) * it.qty);
        });
        if (skipped > 0) {
          showToast('Set ' + priceTypeName(nextTier) + ' price for all brands first.', 'warn');
        }
        renderApp();
      };
    });

    document.querySelectorAll('[data-swap-type]').forEach(function (btn) {
      btn.onclick = function () {
        var nextSwap = btn.getAttribute('data-swap-type');
        // Validate Full stock when moving from GAS_ONLY to a stock-consuming swap
        if (nextSwap !== 'GAS_ONLY' && ui.pos.cart.length > 0) {
          var neededByTank = {};
          ui.pos.cart.forEach(function (it) {
            neededByTank[it.tankId] = (neededByTank[it.tankId] || 0) + Math.max(0, toNum(it.qty, 0));
          });
          var tankIds = Object.keys(neededByTank);
          for (var i = 0; i < tankIds.length; i++) {
            var tk = findTank(tankIds[i]);
            if (tk && tk.fullQty < neededByTank[tankIds[i]]) {
              showToast('Only ' + tk.fullQty + ' Full left for ' + tk.brand + ' ' + sizeLabel(tk.sizeKg) + '.', 'error');
              return;
            }
          }
        }
        ui.pos.swapType = nextSwap;
        var fellBack = 0;
        ui.pos.cart.forEach(function (it) {
          if (nextSwap === 'CROSS_SWAP') {
            var tk = findTank(it.tankId);
            var others = tk ? findSameWeightOtherTanks(tk) : [];
            if (others.length === 0) {
              it.swapType = 'SAME_SWAP';
              it.returnedTankId = '';
              it.returnedBrand = '';
              fellBack += 1;
            } else {
              var existingMatch = others.find(function (o) { return o.id === it.returnedTankId; });
              var chosen = existingMatch || others[0];
              it.swapType = 'CROSS_SWAP';
              it.returnedTankId = chosen.id;
              it.returnedBrand = chosen.brand;
            }
          } else {
            it.swapType = nextSwap;
            it.returnedTankId = '';
            it.returnedBrand = '';
          }
        });
        if (fellBack > 0) {
          showToast('No alternate same-weight brand yet — kept Same-Brand.', 'warn');
        }
        renderApp();
      };
    });

    // Cart item steppers ([data-cart-dec], [data-cart-inc], [data-cart-rm])
    // are handled via single delegated listeners on #app for instant updates.

    var clrBtn = document.getElementById('pos-clear-btn');
    if (clrBtn) clrBtn.onclick = function () {
      ui.pos.cart = [];
      ui.pos.errors = { customer: '', cash: '' };
      renderApp();
    };

    var pickContact = document.getElementById('pos-contact-pick');
    if (pickContact) pickContact.onchange = function () {
      ui.pos.selectedContactId = pickContact.value;
      var c = findContact(pickContact.value);
      if (c) {
        ui.pos.customerName = c.name;
        ui.pos.customerPhone = c.phone || '';
        ui.pos.priceType = c.defaultPriceType === 'RETAILER' ? 'RETAILER' : (c.defaultPriceType === 'SPECIAL' ? 'SPECIAL' : 'CONSUMER');
        if (ui.pos.errors) ui.pos.errors.customer = '';
        renderApp();
      }
    };

    function syncPosInlineError(inputId, errId, msg) {
      var inp = document.getElementById(inputId);
      var err = document.getElementById(errId);
      if (inp) inp.classList.toggle('input-error', Boolean(msg));
      if (err) {
        err.textContent = msg || '';
        err.hidden = !msg;
      }
    }

    var walkInBtn = document.getElementById('pos-walkin-btn');
    if (walkInBtn) walkInBtn.onclick = function () {
      var hasLoanNow = ui.pos.cart.some(function (it) { return it.swapType === 'FREE_LOAN'; });
      var isUtangNow = ui.pos.paymentMethod === 'Utang';
      if (hasLoanNow || isUtangNow) {
        var msg = 'Enter a real Customer Name for Utang or Free Loan.';
        ui.pos.errors.customer = msg;
        syncPosInlineError('pos-cust', 'pos-cust-err', msg);
        showToast(msg, 'error');
        var cEl = document.getElementById('pos-cust');
        if (cEl) cEl.focus();
        return;
      }
      ui.pos.customerName = 'Walk-in Customer';
      ui.pos.selectedContactId = '';
      ui.pos.errors.customer = '';
      var custEl = document.getElementById('pos-cust');
      if (custEl) custEl.value = 'Walk-in Customer';
      syncPosInlineError('pos-cust', 'pos-cust-err', '');
      walkInBtn.classList.add('active');
    };

    var paySel = document.getElementById('pos-payment');
    if (paySel) paySel.onchange = function () {
      ui.pos.paymentMethod = paySel.value;
      ui.pos.errors.cash = '';
      if (paySel.value !== 'Cash') {
        ui.pos.cashReceived = '';
      }
      renderApp();
    };

    var cashInp = document.getElementById('pos-cash');
    if (cashInp) cashInp.oninput = function () {
      ui.pos.cashReceived = cashInp.value;
      ui.pos.errors.cash = '';
      syncPosInlineError('pos-cash', 'pos-cash-err', '');
      updateSukliDisplay();
    };

    var custInp = document.getElementById('pos-cust');
    if (custInp) custInp.oninput = function () {
      ui.pos.customerName = custInp.value;
      ui.pos.selectedContactId = '';
      ui.pos.errors.customer = '';
      syncPosInlineError('pos-cust', 'pos-cust-err', '');
      var wBtn = document.getElementById('pos-walkin-btn');
      if (wBtn) wBtn.classList.toggle('active', custInp.value.trim().toLowerCase() === 'walk-in customer');
      // Auto-fill phone & price tier when exact saved contact matches
      var typedNorm = custInp.value.trim().toLowerCase();
      if (typedNorm) {
        for (var ci = 0; ci < state.contacts.length; ci++) {
          if (state.contacts[ci].name.trim().toLowerCase() === typedNorm) {
            ui.pos.selectedContactId = state.contacts[ci].id;
            if (state.contacts[ci].phone) {
              ui.pos.customerPhone = state.contacts[ci].phone;
              var phEl = document.getElementById('pos-phone');
              if (phEl) phEl.value = state.contacts[ci].phone;
            }
            break;
          }
        }
      }
    };
    var phoneInp = document.getElementById('pos-phone');
    if (phoneInp) phoneInp.oninput = function () { ui.pos.customerPhone = phoneInp.value; };
    var noteInp = document.getElementById('pos-note');
    if (noteInp) noteInp.oninput = function () { ui.pos.note = noteInp.value; };

    updateSukliDisplay();

    var checkoutBtn = document.getElementById('pos-checkout-btn');
    if (checkoutBtn) checkoutBtn.onclick = function () {
      if (ui.pos.cart.length === 0) return;
      var hasLoan = ui.pos.cart.some(function (it) { return it.swapType === 'FREE_LOAN'; });
      var isUtang = ui.pos.paymentMethod === 'Utang';
      var isCash = ui.pos.paymentMethod === 'Cash';
      var cname = String(ui.pos.customerName || '').trim();
      var totals = getCartTotals();

      ui.pos.errors = { customer: '', cash: '' };

      // 1. Required Customer Name
      if (!cname) {
        var blankMsg = 'Customer Name is required.';
        ui.pos.errors.customer = blankMsg;
        syncPosInlineError('pos-cust', 'pos-cust-err', blankMsg);
        showToast(blankMsg, 'error');
        var custEl1 = document.getElementById('pos-cust');
        if (custEl1) { custEl1.scrollIntoView({ behavior: 'smooth', block: 'center' }); custEl1.focus(); }
        return;
      }

      // 2. Block Walk-in Customer for Utang or Free Loan
      if ((hasLoan || isUtang) && isWalkInName(cname)) {
        var walkErr = 'Enter a real Customer Name for Utang or Free Loan.';
        ui.pos.errors.customer = walkErr;
        syncPosInlineError('pos-cust', 'pos-cust-err', walkErr);
        showToast(walkErr, 'error');
        var custEl2 = document.getElementById('pos-cust');
        if (custEl2) { custEl2.scrollIntoView({ behavior: 'smooth', block: 'center' }); custEl2.focus(); }
        return;
      }

      // 3. Required Cash Received for Cash payments
      var cashReceived = round2(totals.totalSales);
      var changeDue = 0;
      if (isCash) {
        var rawCash = String(ui.pos.cashReceived || '').trim();
        var parsedCash = rawCash === '' ? NaN : toNum(rawCash, NaN);
        if (rawCash === '' || !isFinite(parsedCash) || parsedCash <= 0 || round2(parsedCash) < round2(totals.totalSales)) {
          var cashErr = 'Insufficient cash received';
          ui.pos.errors.cash = cashErr;
          syncPosInlineError('pos-cash', 'pos-cash-err', cashErr);
          updateSukliDisplay();
          showToast(cashErr, 'error');
          var cashEl = document.getElementById('pos-cash');
          if (cashEl) { cashEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); cashEl.focus(); }
          return;
        }
        cashReceived = round2(parsedCash);
        changeDue = round2(cashReceived - totals.totalSales);
      }

      var cphone = ui.pos.customerPhone.trim();

      var rec = {
        id: uid('sale'),
        type: 'SALE',
        timestamp: new Date().toISOString(),
        items: ui.pos.cart.map(function (c) { return Object.assign({}, c); }),
        totalSales: totals.totalSales,
        totalPuhunan: totals.totalPuhunan,
        grossProfit: totals.totalProfit,
        paymentMethod: ui.pos.paymentMethod,
        cashReceived: round2(cashReceived),
        changeDue: round2(changeDue),
        sukli: round2(changeDue),
        customerName: cname,
        customerPhone: cphone,
        note: ui.pos.note.trim(),
        deleted: false,
        keepNumbers: false
      };

      var applied = applySaleEffects(rec);
      if (!applied.ok) { showToast(applied.error, 'error'); return; }

      // Auto-save new customer into Contacts!
      autoSaveContact(cname, cphone, ui.pos.cart[0].priceType);

      state.records.unshift(rec);
      ui.pos.cart = [];
      ui.pos.cashReceived = '';
      ui.pos.selectedContactId = '';
      ui.pos.customerName = '';
      ui.pos.customerPhone = '';
      ui.pos.note = '';
      ui.pos.sheetOpen = false;
      ui.pos.errors = { customer: '', cash: '' };
      saveState();
      if (tutorial.active && tutorial.step === 2) {
        tutorial.step = 3;
        showToast('Swap done! Full -1, Empty +1.', 'success');
        renderApp();
        return;
      }
      renderApp();
      showReceiptModal(rec);
    };
  }

  /* ---------- Quick Modals (Refill, Edit Stock, Expense) ---------- */

  function isPlantaRefillExpense(r) {
    if (!r || r.type !== 'EXPENSE') return false;
    return Boolean(r.isPlantaRefill || String(r.category || '').trim().toLowerCase() === 'planta refill');
  }

  function openRefillModal() {
    if (state.tanks.length === 0) { showToast('Add a tank first in Settings.', 'error'); return; }
    var rowsHtml = state.tanks.map(function (t) {
      return (
        '<div class="price-row refill-brand-row" data-ref-row="' + esc(t.id) + '">' +
          '<div class="price-row-head">' +
            '<div class="tank-card-title-row">' + brandChipHtml(t.brand) + '<strong>' + esc(t.brand + ' ' + sizeLabel(t.sizeKg)) + '</strong></div>' +
            '<span class="muted">Empty: <strong>' + t.emptyQty + '</strong></span>' +
          '</div>' +
          '<div class="refill-row-grid">' +
            '<div class="stepper-field">' +
              '<label>Refill Qty (Empty → Full)</label>' +
              '<div class="stepper">' +
                '<button type="button" class="stepper-btn ref-dec" data-tid="' + esc(t.id) + '" aria-label="Decrease refill">−</button>' +
                '<input class="stepper-input mono refill-inp" type="number" min="0" max="' + t.emptyQty + '" step="1" data-tid="' + esc(t.id) + '" value="0" />' +
                '<button type="button" class="stepper-btn stepper-plus ref-inc" data-tid="' + esc(t.id) + '" data-max="' + t.emptyQty + '" aria-label="Increase refill">+</button>' +
              '</div>' +
            '</div>' +
            '<div class="field">' +
              '<label>Angkat Rate (₱/kg)</label>' +
              '<input class="input mono refill-rate-inp" type="number" min="0" step="0.5" data-tid="' + esc(t.id) + '" value="' + esc(t.angkatPerKg) + '" />' +
            '</div>' +
          '</div>' +
          '<div class="refill-row-foot">' +
            '<span class="muted mono">Formula: <span id="ref-formula-' + esc(t.id) + '">0 × ' + esc(sizeLabel(t.sizeKg)) + ' × ' + esc(money(t.angkatPerKg)) + '</span></span>' +
            '<strong class="mono refill-subtotal" id="ref-sub-' + esc(t.id) + '">' + esc(money(0)) + '</strong>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    openModal('Nakargahan — Log Refills',
      '<div class="stack-sm">' +
        rowsHtml +
        '<div class="refill-grand-total-box">' +
          '<div>' +
            '<div class="refill-grand-label">Grand Total to Pay at Planta</div>' +
            '<div class="muted" style="font-size:11.5px;">Auto-logged to History → Store Expenses (Planta Refill)</div>' +
          '</div>' +
          '<strong class="mono refill-grand-val" id="refill-grand-total">' + esc(money(0)) + '</strong>' +
        '</div>' +
        '<label class="refill-sync-check">' +
          '<input type="checkbox" id="refill-sync-rates" />' +
          '<span>Update brand Angkat/kg rates in Settings to the values above</span>' +
        '</label>' +
        '<div class="field"><label>Note (Optional)</label><input id="refill-note" class="input" placeholder="e.g., Supplier pickup receipt #104" /></div>' +
        '<button type="button" class="btn btn-green btn-full" id="refill-save-btn">Save Refilled Tanks & Log Expense</button>' +
      '</div>',
      function () {
        function recalcRefillTotals() {
          var grand = 0;
          state.tanks.forEach(function (t) {
            var qEl = document.querySelector('.refill-inp[data-tid="' + t.id + '"]');
            var rEl = document.querySelector('.refill-rate-inp[data-tid="' + t.id + '"]');
            var qty = qEl ? Math.max(0, Math.floor(toNum(qEl.value, 0))) : 0;
            var rate = rEl ? Math.max(0, round2(toNum(rEl.value, 0))) : Math.max(0, toNum(t.angkatPerKg, 0));
            var sub = round2(qty * toNum(t.sizeKg, 0) * rate);
            grand = round2(grand + sub);
            var subEl = document.getElementById('ref-sub-' + t.id);
            var formEl = document.getElementById('ref-formula-' + t.id);
            if (subEl) subEl.textContent = money(sub);
            if (formEl) formEl.textContent = qty + ' × ' + sizeLabel(t.sizeKg) + ' × ' + money(rate);
          });
          var grandEl = document.getElementById('refill-grand-total');
          if (grandEl) grandEl.textContent = money(grand);
        }

        document.querySelectorAll('.ref-dec').forEach(function (btn) {
          btn.onclick = function () {
            var tid = btn.getAttribute('data-tid');
            var inp = document.querySelector('.refill-inp[data-tid="' + tid + '"]');
            if (inp) {
              inp.value = String(Math.max(0, Math.floor(toNum(inp.value, 0)) - 1));
              recalcRefillTotals();
            }
          };
        });
        document.querySelectorAll('.ref-inc').forEach(function (btn) {
          btn.onclick = function () {
            var tid = btn.getAttribute('data-tid');
            var maxVal = Math.max(0, Math.floor(toNum(btn.getAttribute('data-max'), 0)));
            var inp = document.querySelector('.refill-inp[data-tid="' + tid + '"]');
            if (inp) {
              inp.value = String(Math.min(maxVal, Math.floor(toNum(inp.value, 0)) + 1));
              recalcRefillTotals();
            }
          };
        });
        document.querySelectorAll('.refill-inp, .refill-rate-inp').forEach(function (inp) {
          inp.oninput = recalcRefillTotals;
        });

        document.getElementById('refill-save-btn').onclick = function () {
          var entries = [];
          var grandTotal = 0;
          var syncRates = Boolean(document.getElementById('refill-sync-rates') && document.getElementById('refill-sync-rates').checked);
          var inputs = document.querySelectorAll('.refill-inp');
          for (var i = 0; i < inputs.length; i++) {
            var tid = inputs[i].getAttribute('data-tid');
            var qty = Math.floor(toNum(inputs[i].value, 0));
            if (qty <= 0) continue;
            var t = findTank(tid);
            if (!t) continue;
            if (qty > t.emptyQty) { showToast('Only ' + t.emptyQty + ' Empty available for ' + t.brand + ' ' + sizeLabel(t.sizeKg) + '.', 'error'); return; }
            var rEl = document.querySelector('.refill-rate-inp[data-tid="' + tid + '"]');
            var rate = rEl ? Math.max(0, round2(toNum(rEl.value, t.angkatPerKg))) : Math.max(0, toNum(t.angkatPerKg, 0));
            var subtotal = round2(qty * toNum(t.sizeKg, 0) * rate);
            grandTotal = round2(grandTotal + subtotal);
            entries.push({
              tankId: t.id,
              brand: t.brand,
              sizeKg: t.sizeKg,
              qty: qty,
              pricePerKg: rate,
              subtotal: subtotal
            });
          }
          if (entries.length === 0) { showToast('Add at least 1 refilled tank.', 'warn'); return; }

          entries.forEach(function (e) {
            var t = findTank(e.tankId);
            if (t) {
              t.emptyQty -= e.qty;
              t.fullQty += e.qty;
              if (syncRates) t.angkatPerKg = e.pricePerKg;
            }
          });
          // Also sync rates for any brand edited even if qty=0 when checkbox is checked
          if (syncRates) {
            state.tanks.forEach(function (t) {
              var rEl = document.querySelector('.refill-rate-inp[data-tid="' + t.id + '"]');
              if (rEl) t.angkatPerKg = Math.max(0, round2(toNum(rEl.value, t.angkatPerKg)));
            });
          }

          var nowIso = new Date().toISOString();
          var userNote = (document.getElementById('refill-note').value || '').trim();
          var breakdownText = entries.map(function (e) {
            return e.brand + ' ' + sizeLabel(e.sizeKg) + ': ' + e.qty + '×' + sizeLabel(e.sizeKg) + '×' + money(e.pricePerKg) + '=' + money(e.subtotal);
          }).join('; ');
          var fullNote = userNote ? (breakdownText + ' — ' + userNote) : breakdownText;

          // Ensure 'Planta Refill' category exists in Settings
          var hasPlanta = (state.settings.expenseCategories || []).some(function (c) {
            return c.trim().toLowerCase() === 'planta refill';
          });
          if (!hasPlanta) state.settings.expenseCategories.unshift('Planta Refill');

          var refillId = uid('ref');
          var expenseId = uid('exp');

          state.records.unshift({
            id: refillId,
            type: 'REFILL',
            timestamp: nowIso,
            items: entries,
            totalQty: entries.reduce(function (s, e) { return s + e.qty; }, 0),
            totalCost: grandTotal,
            linkedExpenseId: expenseId,
            note: fullNote,
            notes: fullNote,
            attachments: [],
            deleted: false,
            keepNumbers: false
          });

          state.records.unshift({
            id: expenseId,
            type: 'EXPENSE',
            isPlantaRefill: true,
            linkedRefillId: refillId,
            timestamp: nowIso,
            category: 'Planta Refill',
            amount: grandTotal,
            items: entries,
            note: fullNote,
            notes: fullNote,
            attachments: [],
            deleted: false,
            keepNumbers: false
          });

          state.settings.lastRefillCheckDate = todayKey();
          saveState();
          closeModal();
          showToast('Refills saved & logged to Expenses (' + money(grandTotal) + ')!', 'success');
          renderApp();
        };
      }
    );
  }

  function openEditStockModal(tankId) {
    var t = findTank(tankId);
    if (!t) return;
    function stockStepper(id, label, val) {
      return (
        '<div class="stepper-field">' +
          '<label for="' + id + '">' + label + '</label>' +
          '<div class="stepper">' +
            '<button type="button" class="stepper-btn es-dec" data-target="' + id + '" aria-label="Decrease ' + label + '">−</button>' +
            '<input id="' + id + '" class="stepper-input mono es-count" type="number" min="0" value="' + val + '" />' +
            '<button type="button" class="stepper-btn stepper-plus es-inc" data-target="' + id + '" aria-label="Increase ' + label + '">+</button>' +
          '</div>' +
        '</div>'
      );
    }
    openModal('Audit Stock — ' + t.brand + ' ' + sizeLabel(t.sizeKg),
      '<div class="stack-sm">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' + brandChipHtml(t.brand) + '<div class="puhunan-auto-box mono" style="flex:1;" id="es-total-box"><span>Total Owned</span><span id="es-total-val">' + getTankTotal(t) + '</span></div></div>' +
        '<div class="form-grid-2">' +
          stockStepper('es-empty', 'Empty', t.emptyQty) +
          stockStepper('es-loan', 'Loaned', t.loanedQty) +
          stockStepper('es-full', 'Full', t.fullQty) +
          stockStepper('es-dmg', 'Damaged', t.damagedQty) +
        '</div>' +
        '<div class="field"><label>Note (Optional)</label><input id="es-note" class="input" placeholder="Optional note" /></div>' +
        '<button type="button" class="btn btn-primary btn-full" id="es-save-btn">Save Exact Counts</button>' +
      '</div>',
      function () {
        function syncAuditTotal() {
          var sum = Math.max(0, Math.floor(toNum(document.getElementById('es-empty').value, 0))) +
            Math.max(0, Math.floor(toNum(document.getElementById('es-loan').value, 0))) +
            Math.max(0, Math.floor(toNum(document.getElementById('es-full').value, 0))) +
            Math.max(0, Math.floor(toNum(document.getElementById('es-dmg').value, 0)));
          document.getElementById('es-total-val').textContent = String(sum);
        }
        document.querySelectorAll('.es-count').forEach(function (inp) {
          inp.oninput = syncAuditTotal;
        });
        document.querySelectorAll('.es-dec').forEach(function (btn) {
          btn.onclick = function () {
            var el = document.getElementById(btn.getAttribute('data-target'));
            if (el) { el.value = String(Math.max(0, Math.floor(toNum(el.value, 0)) - 1)); syncAuditTotal(); }
          };
        });
        document.querySelectorAll('.es-inc').forEach(function (btn) {
          btn.onclick = function () {
            var el = document.getElementById(btn.getAttribute('data-target'));
            if (el) { el.value = String(Math.floor(toNum(el.value, 0)) + 1); syncAuditTotal(); }
          };
        });
        document.getElementById('es-save-btn').onclick = function () {
          var ne = Math.max(0, Math.floor(toNum(document.getElementById('es-empty').value, 0)));
          var nl = Math.max(0, Math.floor(toNum(document.getElementById('es-loan').value, 0)));
          var nf = Math.max(0, Math.floor(toNum(document.getElementById('es-full').value, 0)));
          var nd = Math.max(0, Math.floor(toNum(document.getElementById('es-dmg').value, 0)));
          state.records.unshift({
            id: uid('adj'),
            type: 'STOCK_EDIT',
            timestamp: new Date().toISOString(),
            tankId: t.id,
            brand: t.brand,
            sizeKg: t.sizeKg,
            before: { full: t.fullQty, empty: t.emptyQty, loan: t.loanedQty, dmg: t.damagedQty },
            after: { full: nf, empty: ne, loan: nl, dmg: nd },
            note: (document.getElementById('es-note').value || '').trim(),
            deleted: false,
            keepNumbers: false
          });
          t.emptyQty = ne;
          t.loanedQty = nl;
          t.fullQty = nf;
          t.damagedQty = nd;
          saveState();
          closeModal();
          showToast('Stock updated for ' + t.brand + ' ' + sizeLabel(t.sizeKg) + '.', 'success');
          renderApp();
        };
      }
    );
  }

  function findExpenseCategoryIndex(name) {
    var key = String(name || '').trim().toLowerCase();
    for (var i = 0; i < state.settings.expenseCategories.length; i++) {
      if (state.settings.expenseCategories[i].trim().toLowerCase() === key) return i;
    }
    return -1;
  }

  function buildExpenseCategoryOptions(selectedCat) {
    var list = state.settings.expenseCategories.slice();
    var hasSelected = !selectedCat || list.some(function (c) { return c === selectedCat; });
    var html = '';
    if (!hasSelected && selectedCat) {
      html += '<option value="' + esc(selectedCat) + '" selected>' + esc(selectedCat) + ' (old category)</option>';
    }
    html += list.map(function (c) {
      return '<option value="' + esc(c) + '" ' + (c === selectedCat ? 'selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    return html;
  }

  function addExpenseCategory(rawName) {
    var name = String(rawName || '').trim();
    if (!name) return { ok: false, error: 'Type a category name first.' };
    if (findExpenseCategoryIndex(name) >= 0) return { ok: false, error: 'That category already exists.' };
    state.settings.expenseCategories.push(name);
    saveState();
    return { ok: true, name: name };
  }

  function openRenameCategoryModal(oldName, onDone) {
    var matchCount = state.records.filter(function (r) {
      return r.type === 'EXPENSE' && r.category === oldName;
    }).length;
    openModal('Rename Expense Category',
      '<div class="stack-sm">' +
        '<div class="field"><label>New Category Name</label><input id="rc-name" class="input" value="' + esc(oldName) + '" placeholder="e.g., Water Bill" /></div>' +
        (matchCount > 0
          ? '<label class="check-row"><input id="rc-sync" type="checkbox" checked /><span>Also update ' + matchCount + ' past expense record(s)</span></label>'
          : '') +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-grow" id="rc-cancel">Cancel</button>' +
          '<button type="button" class="btn btn-primary btn-grow" id="rc-save">Save Name</button>' +
        '</div>' +
      '</div>',
      function () {
        document.getElementById('rc-cancel').onclick = function () { if (onDone) onDone(oldName); else closeModal(); };
        document.getElementById('rc-save').onclick = function () {
          var next = String(document.getElementById('rc-name').value || '').trim();
          if (!next) { showToast('Category name cannot be empty.', 'error'); return; }
          var existingIdx = findExpenseCategoryIndex(next);
          var oldIdx = findExpenseCategoryIndex(oldName);
          if (oldIdx < 0) { if (onDone) onDone(next); else closeModal(); return; }
          if (existingIdx >= 0 && existingIdx !== oldIdx) {
            showToast('Another category already uses that name.', 'error'); return;
          }
          state.settings.expenseCategories[oldIdx] = next;
          var syncEl = document.getElementById('rc-sync');
          if (syncEl && syncEl.checked) {
            state.records.forEach(function (r) {
              if (r.type === 'EXPENSE' && r.category === oldName) r.category = next;
            });
          }
          saveState();
          showToast('Category renamed to "' + next + '".', 'success');
          if (onDone) onDone(next); else { closeModal(); renderApp(); }
        };
      }
    );
  }

  function openRemoveCategoryModal(catName, onDone) {
    if (state.settings.expenseCategories.length <= 1) {
      showToast('Keep at least 1 expense category.', 'warn');
      return;
    }
    var matchCount = state.records.filter(function (r) {
      return r.type === 'EXPENSE' && r.category === catName;
    }).length;
    openModal('Remove Expense Category?',
      '<div class="stack-sm">' +
        '<p class="muted">Remove <strong>' + esc(catName) + '</strong> from your category dropdown?</p>' +
        (matchCount > 0
          ? '<div class="warn-box"><strong>' + matchCount + ' past expense record(s)</strong> use "' + esc(catName) + '". They will stay safely in History and Profit with their original label.</div>'
          : '') +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-grow" id="dc-cancel">Cancel</button>' +
          '<button type="button" class="btn btn-danger btn-grow" id="dc-yes">Remove</button>' +
        '</div>' +
      '</div>',
      function () {
        document.getElementById('dc-cancel').onclick = function () { if (onDone) onDone(catName); else closeModal(); };
        document.getElementById('dc-yes').onclick = function () {
          state.settings.expenseCategories = state.settings.expenseCategories.filter(function (c) { return c !== catName; });
          saveState();
          showToast('Removed category "' + catName + '".', 'warn');
          if (onDone) onDone(state.settings.expenseCategories[0] || ''); else { closeModal(); renderApp(); }
        };
      }
    );
  }

  function openManageCategoriesModal(returnDraft) {
    var rows = state.settings.expenseCategories.map(function (c) {
      return (
        '<div class="cat-row">' +
          '<span class="cat-row-name">' + esc(c) + '</span>' +
          '<div class="cat-row-actions">' +
            '<button type="button" class="btn" style="min-height:38px;padding:0 12px;" data-mc-ren="' + esc(c) + '">Rename</button>' +
            '<button type="button" class="btn btn-danger-outline" style="min-height:38px;padding:0 12px;" data-mc-del="' + esc(c) + '"' + (state.settings.expenseCategories.length <= 1 ? ' disabled' : '') + '>Remove</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    openModal('Manage Expense Categories',
      '<div class="stack-sm">' +
        '<div class="inline-add-cat">' +
          '<input id="mc-new" class="input" placeholder="New category (e.g., Water, Load)" />' +
          '<button type="button" class="btn btn-primary" id="mc-add-btn">+ Add</button>' +
        '</div>' +
        '<div class="stack-sm" style="max-height:50vh;overflow-y:auto;">' + rows + '</div>' +
        '<button type="button" class="btn btn-dark btn-full" id="mc-done">' + (returnDraft ? 'Back to Store Expense' : 'Done') + '</button>' +
      '</div>',
      function () {
        document.getElementById('mc-add-btn').onclick = function () {
          var res = addExpenseCategory(document.getElementById('mc-new').value);
          if (!res.ok) { showToast(res.error, 'error'); return; }
          if (returnDraft) returnDraft.category = res.name;
          showToast('Added "' + res.name + '".', 'success');
          openManageCategoriesModal(returnDraft);
        };
        document.querySelectorAll('[data-mc-ren]').forEach(function (btn) {
          btn.onclick = function () {
            var oldName = btn.getAttribute('data-mc-ren');
            openRenameCategoryModal(oldName, function (nextName) {
              if (returnDraft && returnDraft.category === oldName) returnDraft.category = nextName;
              openManageCategoriesModal(returnDraft);
            });
          };
        });
        document.querySelectorAll('[data-mc-del]').forEach(function (btn) {
          btn.onclick = function () {
            var catName = btn.getAttribute('data-mc-del');
            openRemoveCategoryModal(catName, function () {
              if (returnDraft && returnDraft.category === catName) {
                returnDraft.category = state.settings.expenseCategories[0] || '';
              }
              openManageCategoriesModal(returnDraft);
            });
          };
        });
        document.getElementById('mc-done').onclick = function () {
          if (returnDraft) openExpenseModal(returnDraft);
          else { closeModal(); renderApp(); }
        };
      }
    );
  }

  function openExpenseModal(draft) {
    var d = (draft && typeof draft === 'object' && typeof draft.category === 'string')
      ? draft
      : {
          category: state.settings.expenseCategories[0] || 'Other',
          amount: '',
          note: ''
        };
    openModal('Add Store Expense',
      '<div class="stack-sm">' +
        '<div class="field">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
            '<label for="exp-cat" style="margin:0;">Category</label>' +
            '<button type="button" class="customer-link" id="exp-manage-cats" style="font-size:12px;">Manage categories</button>' +
          '</div>' +
          '<select id="exp-cat" class="select">' + buildExpenseCategoryOptions(d.category) + '</select>' +
          '<div class="inline-add-cat">' +
            '<input id="exp-new-cat" class="input" placeholder="Or type new category..." />' +
            '<button type="button" class="btn" id="exp-add-cat-btn">+ Add New</button>' +
          '</div>' +
        '</div>' +
        '<div class="field"><label>Amount (' + esc(state.settings.currencySymbol) + ')</label><input id="exp-amt" class="input mono" type="number" min="0.01" step="0.01" placeholder="0" value="' + esc(d.amount) + '" /></div>' +
        '<div class="field"><label>Note (Optional)</label><input id="exp-note" class="input" placeholder="e.g., Monthly rent, electricity bill" value="' + esc(d.note) + '" /></div>' +
        '<button type="button" class="btn btn-primary btn-full" id="exp-save-btn">Save Store Expense</button>' +
      '</div>',
      function () {
        function captureDraft() {
          return {
            category: document.getElementById('exp-cat').value,
            amount: document.getElementById('exp-amt').value,
            note: document.getElementById('exp-note').value
          };
        }
        document.getElementById('exp-add-cat-btn').onclick = function () {
          var newInp = document.getElementById('exp-new-cat');
          var res = addExpenseCategory(newInp.value);
          if (!res.ok) { showToast(res.error, 'error'); return; }
          var sel = document.getElementById('exp-cat');
          sel.innerHTML = buildExpenseCategoryOptions(res.name);
          newInp.value = '';
          showToast('Category "' + res.name + '" added & selected.', 'success');
        };
        document.getElementById('exp-manage-cats').onclick = function () {
          openManageCategoriesModal(captureDraft());
        };
        document.getElementById('exp-save-btn').onclick = function () {
          var amt = round2(toNum(document.getElementById('exp-amt').value, 0));
          if (amt <= 0) { showToast('Enter an amount greater than 0.', 'error'); return; }
          state.records.unshift({
            id: uid('exp'),
            type: 'EXPENSE',
            timestamp: new Date().toISOString(),
            category: document.getElementById('exp-cat').value,
            amount: amt,
            note: (document.getElementById('exp-note').value || '').trim(),
            deleted: false,
            keepNumbers: false
          });
          saveState();
          closeModal();
          showToast('Store expense saved.', 'success');
          renderApp();
        };
      }
    );
  }

  /* ---------- TAB 2: Profit & What-If (Inline SVG Charts) ---------- */

  function renderProfitTrendSvg(series) {
    if (!series || series.length === 0) {
      return emptyStateHtml('chart', 'No data in this range', 'Saved sales appear here automatically.');
    }
    var mode = ui.profit.chartSeriesMode || 'BOTH'; // BOTH | SALES | PROFIT
    var showSales = mode === 'BOTH' || mode === 'SALES';
    var showProfit = mode === 'BOTH' || mode === 'PROFIT';

    var w = 680, h = 250, padL = 56, padR = 20, padT = 20, padB = 38;
    var plotW = w - padL - padR, plotH = h - padT - padB;

    var maxVal = 0;
    var minVal = 0;
    series.forEach(function (d) {
      if (showSales) { maxVal = Math.max(maxVal, d.sales); minVal = Math.min(minVal, d.sales); }
      if (showProfit) { maxVal = Math.max(maxVal, d.net); minVal = Math.min(minVal, d.net); }
    });
    if (maxVal === 0 && minVal === 0) maxVal = 1000;
    else maxVal = maxVal * 1.12;
    if (minVal < 0) minVal = minVal * 1.15;
    var span = Math.max(1, maxVal - minVal);

    function xAt(idx) {
      if (series.length === 1) return padL + plotW / 2;
      return padL + (idx / (series.length - 1)) * plotW;
    }
    function yAt(val) {
      return padT + ((maxVal - val) / span) * plotH;
    }

    var baseZeroY = yAt(Math.max(minVal, Math.min(maxVal, 0)));

    // Y gridlines (4 crisp levels)
    var yLines = [];
    for (var gy = 0; gy <= 3; gy++) {
      var frac = gy / 3;
      var val = minVal + frac * span;
      var yy = yAt(val);
      var lbl = Math.abs(val) >= 1000 ? (val < 0 ? '-' : '') + (Math.abs(val) / 1000).toFixed(Math.abs(val) >= 10000 ? 0 : 1) + 'k' : String(Math.round(val));
      yLines.push(
        '<line x1="' + padL + '" y1="' + yy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + yy.toFixed(1) + '" stroke="#e2e8f0" stroke-dasharray="3 3" />' +
        '<text x="' + (padL - 8) + '" y="' + (yy + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="#64748b">' + esc(lbl) + '</text>'
      );
    }

    // Build smooth polyline & area paths
    var salesPts = series.map(function (d, i) { return xAt(i).toFixed(1) + ',' + yAt(d.sales).toFixed(1); });
    var profitPts = series.map(function (d, i) { return xAt(i).toFixed(1) + ',' + yAt(d.net).toFixed(1); });

    var salesLayer = '';
    if (showSales) {
      var sArea = 'M ' + xAt(0).toFixed(1) + ' ' + baseZeroY.toFixed(1) +
        series.map(function (d, i) { return ' L ' + xAt(i).toFixed(1) + ' ' + yAt(d.sales).toFixed(1); }).join('') +
        ' L ' + xAt(series.length - 1).toFixed(1) + ' ' + baseZeroY.toFixed(1) + ' Z';
      salesLayer =
        '<path d="' + sArea + '" fill="#d97706" fill-opacity="0.10" />' +
        '<polyline fill="none" stroke="#d97706" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="' + salesPts.join(' ') + '" />';
    }

    var profitLayer = '';
    if (showProfit) {
      var pArea = 'M ' + xAt(0).toFixed(1) + ' ' + baseZeroY.toFixed(1) +
        series.map(function (d, i) { return ' L ' + xAt(i).toFixed(1) + ' ' + yAt(d.net).toFixed(1); }).join('') +
        ' L ' + xAt(series.length - 1).toFixed(1) + ' ' + baseZeroY.toFixed(1) + ' Z';
      profitLayer =
        '<path d="' + pArea + '" fill="#059669" fill-opacity="0.11" />' +
        '<polyline fill="none" stroke="#059669" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="' + profitPts.join(' ') + '" />';
    }

    // X axis labels thinned cleanly so they never collide on mobile
    var step = series.length <= 8 ? 1 : Math.ceil(series.length / 7);
    var xLabels = series.map(function (d, i) {
      if (i % step !== 0 && i !== series.length - 1) return '';
      return '<text x="' + xAt(i).toFixed(1) + '" y="' + (h - 12) + '" text-anchor="middle" font-size="11" fill="#475569">' + esc(d.label) + '</text>';
    }).join('');

    // Data dots (visible when series has <= 31 points)
    var dots = '';
    if (series.length <= 35) {
      dots = series.map(function (d, i) {
        var cx = xAt(i).toFixed(1);
        var out = '';
        if (showSales) {
          out += '<circle class="chart-dot" data-pt-idx="' + i + '" cx="' + cx + '" cy="' + yAt(d.sales).toFixed(1) + '" r="' + (d.sales > 0 ? 3.5 : 2.2) + '" fill="#d97706" stroke="#fff" stroke-width="1.2" />';
        }
        if (showProfit) {
          out += '<circle class="chart-dot" data-pt-idx="' + i + '" cx="' + cx + '" cy="' + yAt(d.net).toFixed(1) + '" r="' + (d.net !== 0 ? 3.5 : 2.2) + '" fill="#059669" stroke="#fff" stroke-width="1.2" />';
        }
        return out;
      }).join('');
    }

    // Invisible wide hit columns for effortless touch/hover selection
    var hitCols = series.map(function (d, i) {
      var colW = series.length === 1 ? plotW : (plotW / Math.max(1, series.length - 1));
      var rx = Math.max(padL, xAt(i) - colW / 2);
      var rw = Math.min(w - padR - rx, colW);
      return '<rect class="chart-hit-col" data-pt-idx="' + i + '" x="' + rx.toFixed(1) + '" y="' + padT + '" width="' + Math.max(8, rw).toFixed(1) + '" height="' + plotH + '" fill="transparent" style="cursor:pointer;" />';
    }).join('');

    var guideLine = '<line id="chart-active-guide" x1="0" y1="' + padT + '" x2="0" y2="' + (padT + plotH) + '" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="3 3" visibility="hidden" />' +
      '<circle id="chart-active-sales-dot" cx="0" cy="0" r="5.5" fill="#d97706" stroke="#fff" stroke-width="2" visibility="hidden" />' +
      '<circle id="chart-active-profit-dot" cx="0" cy="0" r="5.5" fill="#059669" stroke="#fff" stroke-width="2" visibility="hidden" />';

    return (
      '<div class="chart-legend-bar">' +
        '<div class="chart-mode-pills" role="group" aria-label="Chart series toggle">' +
          '<button type="button" class="chart-mode-btn ' + (mode === 'BOTH' ? 'active' : '') + '" data-chart-mode="BOTH">Both</button>' +
          '<button type="button" class="chart-mode-btn ' + (mode === 'SALES' ? 'active' : '') + '" data-chart-mode="SALES"><span class="chart-dot-swatch" style="background:#d97706;"></span>Sales</button>' +
          '<button type="button" class="chart-mode-btn ' + (mode === 'PROFIT' ? 'active' : '') + '" data-chart-mode="PROFIT"><span class="chart-dot-swatch" style="background:#059669;"></span>Profit</button>' +
        '</div>' +
        '<span class="muted" style="font-size:11.5px;">Tap or hover a point for exact totals</span>' +
      '</div>' +
      '<div class="chart-interactive-wrap" id="chart-wrap">' +
        '<div class="chart-tooltip" id="chart-tooltip" hidden></div>' +
        '<div class="chart-box"><svg id="profit-line-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Interactive Sales and Net Profit line graph">' +
          yLines.join('') +
          (minVal < 0 ? '<line x1="' + padL + '" y1="' + baseZeroY.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + baseZeroY.toFixed(1) + '" stroke="#94a3b8" stroke-width="1" />' : '') +
          salesLayer + profitLayer + guideLine + xLabels + dots + hitCols +
        '</svg></div>' +
      '</div>'
    );
  }

  function renderWhatIfOutput(data, days) {
    var avgDailyTanks = days > 0 ? data.tanksSold / days : 0;
    var firstTank = state.tanks[0];
    var fallbackMargin = firstTank ? Math.max(0, getSellingPrice(firstTank, 'CONSUMER') - getPuhunan(firstTank)) : 0;
    var baseProfitPerTank = data.tanksSold > 0 ? data.grossProfit / data.tanksSold : fallbackMargin;
    var dailyExpenses = days > 0 ? data.totalExpenses / days : 0;
    var current30Net = round2(avgDailyTanks * baseProfitPerTank * 30 - dailyExpenses * 30);

    var puhunanChangePerTank = toNum(ui.profit.simAngkatDelta, 0) * data.avgWeightKg;
    var simProfitPerTank = baseProfitPerTank + toNum(ui.profit.simPriceDelta, 0) - puhunanChangePerTank;
    var simDailyTanks = Math.max(0, avgDailyTanks + toNum(ui.profit.simExtraVol, 0));
    var sim30Net = round2(simDailyTanks * simProfitPerTank * 30 - dailyExpenses * 30);
    var diff = round2(sim30Net - current30Net);

    var maxBar = Math.max(100, Math.abs(current30Net), Math.abs(sim30Net));
    var curPct = Math.max(4, Math.round((Math.max(0, current30Net) / maxBar) * 100));
    var simPct = Math.max(4, Math.round((Math.max(0, sim30Net) / maxBar) * 100));

    return (
      '<div class="stack-sm">' +
        '<div>' +
          '<div class="muted" style="font-weight:700;">Projected 30-Day Actual Net Profit</div>' +
          '<div class="whatif-result-number ' + (sim30Net >= 0 ? '' : 'text-red') + '">' + esc(money(sim30Net)) + '</div>' +
          '<div style="font-size:14px;font-weight:700;margin-top:4px;">Change vs Current: <span class="mono ' + (diff >= 0 ? 'text-green' : 'text-red') + '">' + (diff >= 0 ? '+' : '') + esc(money(diff)) + '</span></div>' +
        '</div>' +
        '<div class="stack-sm">' +
          '<div class="bar-row" style="margin:0;"><div class="history-line"><span>Current 30 Days</span><strong class="mono">' + esc(money(current30Net)) + '</strong></div><div class="bar-track"><div class="bar-fill" style="width:' + curPct + '%;background:#94a3b8;"></div></div></div>' +
          '<div class="bar-row" style="margin:0;"><div class="history-line"><span>What-If 30 Days</span><strong class="mono ' + (diff >= 0 ? 'text-green' : 'text-red') + '">' + esc(money(sim30Net)) + '</strong></div><div class="bar-track"><div class="bar-fill" style="width:' + simPct + '%;background:' + (diff >= 0 ? '#059669' : '#dc2626') + ';"></div></div></div>' +
        '</div>' +
        '<p class="muted">' +
          (simProfitPerTank < 0
            ? '<strong class="text-red">Lugi alert:</strong> At this Angkat/kg and price, you lose ' + esc(money(Math.abs(simProfitPerTank))) + ' per tank.'
            : 'Estimated profit per tank: <strong class="mono text-green">' + esc(money(simProfitPerTank)) + '</strong> (avg tank weight: ' + data.avgWeightKg.toFixed(1) + 'kg).') +
        '</p>' +
      '</div>'
    );
  }

  function renderProfitTab() {
    var range = getProfitDateRange();
    var data = computeProfit(range.start, range.end, { mode: range.mode });
    var brandMax = data.byBrand.length ? Math.max.apply(null, data.byBrand.map(function (b) { return Math.max(1, b.profit); })) : 1;
    var brandHtml = data.byBrand.length === 0
      ? '<p class="muted">No sales yet in this period.</p>'
      : data.byBrand.map(function (b) {
          var pct = Math.max(3, Math.round((Math.max(0, b.profit) / brandMax) * 100));
          return '<div class="bar-row"><div class="history-line"><strong>' + esc(b.brand) + ' (' + b.qty + ' tanks)</strong><span class="mono text-green"><strong>' + esc(money(b.profit)) + '</strong></span></div><div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;background:#d97706;"></div></div></div>';
        }).join('');

    var retPt = data.byPriceType.RETAILER;
    var conPt = data.byPriceType.CONSUMER;
    var spcPt = data.byPriceType.SPECIAL;
    var totalPtSales = Math.max(1, retPt.sales + conPt.sales + spcPt.sales);

    var pickerHtml = '';
    if (ui.profit.preset === 'week') {
      pickerHtml =
        '<div class="range-picker-row">' +
          '<button type="button" class="btn range-nav-btn" id="prof-week-prev" aria-label="Previous week">‹</button>' +
          '<div class="field range-picker-field">' +
            '<label for="prof-week-date">Week of (Mon–Sun)</label>' +
            '<input id="prof-week-date" class="input" type="date" value="' + esc(range.weekStart) + '" />' +
          '</div>' +
          '<button type="button" class="btn range-nav-btn" id="prof-week-next" aria-label="Next week">›</button>' +
        '</div>' +
        '<div class="muted mono" style="font-size:12px;">Showing: <strong>' + esc(range.label) + '</strong></div>';
    } else if (ui.profit.preset === 'month') {
      pickerHtml =
        '<div class="range-picker-row">' +
          '<button type="button" class="btn range-nav-btn" id="prof-month-prev" aria-label="Previous month">‹</button>' +
          '<div class="field range-picker-field">' +
            '<label for="prof-month-inp">Select Month</label>' +
            '<input id="prof-month-inp" class="input" type="month" value="' + esc(range.monthKey) + '" />' +
          '</div>' +
          '<button type="button" class="btn range-nav-btn" id="prof-month-next" aria-label="Next month">›</button>' +
        '</div>' +
        '<div class="muted mono" style="font-size:12px;">Showing: <strong>' + esc(range.label) + '</strong> (Day 1–' + range.days + ')</div>';
    } else if (ui.profit.preset === 'custom') {
      pickerHtml =
        '<div class="form-grid-2">' +
          '<div class="field"><label for="prof-start">From Date</label><input id="prof-start" class="input" type="date" value="' + esc(range.start) + '" /></div>' +
          '<div class="field"><label for="prof-end">To Date</label><input id="prof-end" class="input" type="date" value="' + esc(range.end) + '" /></div>' +
        '</div>';
    } else {
      pickerHtml = '<div class="muted mono" style="font-size:12px;">Showing hourly trend (6 AM – 10 PM) for <strong>' + esc(range.label) + '</strong></div>';
    }

    var chartTitle = ui.profit.preset === 'today'
      ? 'Hourly Sales & Net Profit (6 AM – 10 PM)'
      : 'Daily Sales & Net Profit';

    return (
      '<div class="stack">' +
        '<div class="card stack-sm">' +
          '<div class="segmented">' +
            ['today', 'week', 'month', 'custom'].map(function (p) {
              var lbl = p === 'today' ? 'Today' : p === 'week' ? 'Weekly' : p === 'month' ? 'Monthly' : 'Custom';
              return '<button type="button" class="seg-btn ' + (ui.profit.preset === p ? 'active' : '') + '" data-prof-preset="' + p + '">' + lbl + '</button>';
            }).join('') +
          '</div>' +
          pickerHtml +
        '</div>' +

        '<div class="grid-kpi">' +
          '<div class="kpi-card"><div class="kpi-label">Gas Sales</div><div class="kpi-value">' + esc(money(data.totalSales)) + '</div><div class="kpi-sub">' + data.tanksSold + ' tanks sold</div></div>' +
          '<div class="kpi-card"><div class="kpi-label">Puhunan (Angkat)</div><div class="kpi-value">' + esc(money(data.totalPuhunan)) + '</div><div class="kpi-sub">Locked per receipt</div></div>' +
          '<div class="kpi-card"><div class="kpi-label">Gross Profit</div><div class="kpi-value text-green">' + esc(money(data.grossProfit)) + '</div><div class="kpi-sub">Sales minus Puhunan</div></div>' +
          '<div class="kpi-card"><div class="kpi-label">Operating Expenses</div><div class="kpi-value text-red">' + esc(money(data.totalExpenses)) + '</div><div class="kpi-sub">Excl. Planta Refill</div></div>' +
          '<div class="kpi-card"><div class="kpi-label">Actual Net Profit</div><div class="kpi-value ' + (data.netProfit >= 0 ? 'text-green' : 'text-red') + '">' + esc(money(data.netProfit)) + '</div><div class="kpi-sub">Gross − Operating Exp.</div></div>' +
        '</div>' +

        '<div class="card stack-sm">' +
          '<div class="history-line" style="flex-wrap:wrap;gap:12px;">' +
            '<span><strong>Cash Collected (incl. Utang Paid):</strong> <span class="mono text-green">' + esc(money(data.cashCollected)) + '</span> (Utang paid: ' + esc(money(data.utangCollected)) + ')</span>' +
            '<span><strong>Total Unpaid Utang:</strong> <span class="mono text-red">' + esc(money(data.totalUnpaidUtang)) + '</span></span>' +
          '</div>' +
          '<div class="history-line" style="flex-wrap:wrap;gap:12px;border-top:1px solid var(--border);padding-top:8px;">' +
            '<span><strong>Planta Refill Purchases (Cash Outflow):</strong> <span class="mono">' + esc(money(data.plantaRefillTotal)) + '</span> <span class="muted" style="font-size:11.5px;">· Shown separately so Net Profit is never double-counted</span></span>' +
          '</div>' +
        '</div>' +

        '<div class="card stack-sm"><h2 class="card-title">' + chartTitle + '</h2>' + renderProfitTrendSvg(data.series) + '</div>' +

        '<div class="grid-2">' +
          '<div class="card"><h2 class="card-title" style="margin-bottom:12px;">Profit by Brand</h2>' + brandHtml + '</div>' +
          '<div class="card"><h2 class="card-title" style="margin-bottom:12px;">Sales by Price Type</h2>' +
            '<div class="bar-row"><div class="history-line"><strong>Retailer / Business (' + retPt.qty + ')</strong><span class="mono">' + esc(money(retPt.sales)) + ' · Profit ' + esc(money(retPt.profit)) + '</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round((retPt.sales / totalPtSales) * 100) + '%;background:#0f172a;"></div></div></div>' +
            '<div class="bar-row"><div class="history-line"><strong>Economic Consumer (' + conPt.qty + ')</strong><span class="mono">' + esc(money(conPt.sales)) + ' · Profit ' + esc(money(conPt.profit)) + '</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round((conPt.sales / totalPtSales) * 100) + '%;background:#059669;"></div></div></div>' +
            '<div class="bar-row"><div class="history-line"><strong>Special Price (' + spcPt.qty + ')</strong><span class="mono">' + esc(money(spcPt.sales)) + ' · Profit ' + esc(money(spcPt.profit)) + '</span></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round((spcPt.sales / totalPtSales) * 100) + '%;background:#7c3aed;"></div></div></div>' +
          '</div>' +
        '</div>' +

        '<div class="card whatif-hero stack">' +
          '<div class="card-header" style="margin-bottom:0;"><div><h2 class="card-title">What-If Profit Calculator</h2><p class="card-subtitle">Slide to test Angkat/kg hikes, new prices, or extra daily tank sales.</p></div><button type="button" class="btn" id="sim-reset-btn">Reset</button></div>' +
          '<div class="grid-3">' +
            '<div class="slider-wrap"><div class="slider-head"><strong>Angkat per kg</strong><span class="mono" id="sim-angkat-lbl">' + (ui.profit.simAngkatDelta >= 0 ? '+' : '') + esc(money(ui.profit.simAngkatDelta)) + '/kg</span></div><input id="sim-angkat" class="range" type="range" min="-15" max="20" step="0.5" value="' + ui.profit.simAngkatDelta + '" /></div>' +
            '<div class="slider-wrap"><div class="slider-head"><strong>Selling Price / tank</strong><span class="mono" id="sim-price-lbl">' + (ui.profit.simPriceDelta >= 0 ? '+' : '') + esc(money(ui.profit.simPriceDelta)) + '</span></div><input id="sim-price" class="range" type="range" min="-100" max="150" step="5" value="' + ui.profit.simPriceDelta + '" /></div>' +
            '<div class="slider-wrap"><div class="slider-head"><strong>Extra Daily Tanks</strong><span class="mono" id="sim-vol-lbl">+' + ui.profit.simExtraVol + '/day</span></div><input id="sim-vol" class="range" type="range" min="0" max="20" step="1" value="' + ui.profit.simExtraVol + '" /></div>' +
          '</div>' +
          '<div id="whatif-output">' + renderWhatIfOutput(data, range.days) + '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function bindProfitEvents() {
    document.querySelectorAll('[data-prof-preset]').forEach(function (btn) {
      btn.onclick = function () { ui.profit.preset = btn.getAttribute('data-prof-preset'); renderApp(); };
    });
    document.querySelectorAll('[data-chart-mode]').forEach(function (btn) {
      btn.onclick = function () { ui.profit.chartSeriesMode = btn.getAttribute('data-chart-mode'); renderApp(); };
    });

    var wDate = document.getElementById('prof-week-date');
    var wPrev = document.getElementById('prof-week-prev');
    var wNext = document.getElementById('prof-week-next');
    if (wDate) wDate.onchange = function () { if (wDate.value) { ui.profit.weekStart = getMondayKey(wDate.value); renderApp(); } };
    if (wPrev) wPrev.onclick = function () { ui.profit.weekStart = addDaysToKey(ui.profit.weekStart || getMondayKey(new Date()), -7); renderApp(); };
    if (wNext) wNext.onclick = function () { ui.profit.weekStart = addDaysToKey(ui.profit.weekStart || getMondayKey(new Date()), 7); renderApp(); };

    var mInp = document.getElementById('prof-month-inp');
    var mPrev = document.getElementById('prof-month-prev');
    var mNext = document.getElementById('prof-month-next');
    if (mInp) mInp.onchange = function () { if (mInp.value) { ui.profit.monthKey = mInp.value; renderApp(); } };
    if (mPrev) mPrev.onclick = function () { ui.profit.monthKey = shiftMonthKey(ui.profit.monthKey || getMonthKeyFromDate(new Date()), -1); renderApp(); };
    if (mNext) mNext.onclick = function () { ui.profit.monthKey = shiftMonthKey(ui.profit.monthKey || getMonthKeyFromDate(new Date()), 1); renderApp(); };

    var sEl = document.getElementById('prof-start');
    var eEl = document.getElementById('prof-end');
    if (sEl) sEl.onchange = function () { ui.profit.startDate = sEl.value; renderApp(); };
    if (eEl) eEl.onchange = function () { ui.profit.endDate = eEl.value; renderApp(); };

    var range = getProfitDateRange();
    var data = computeProfit(range.start, range.end, { mode: range.mode });

    // Interactive SVG Line Graph tooltip & active guide
    var svgEl = document.getElementById('profit-line-svg');
    var tipEl = document.getElementById('chart-tooltip');
    var wrapEl = document.getElementById('chart-wrap');
    if (svgEl && tipEl && wrapEl && data.series && data.series.length > 0) {
      var mode = ui.profit.chartSeriesMode || 'BOTH';
      var showSales = mode === 'BOTH' || mode === 'SALES';
      var showProfit = mode === 'BOTH' || mode === 'PROFIT';
      var w = 680, h = 250, padL = 56, padR = 20, padT = 20, padB = 38;
      var plotW = w - padL - padR, plotH = h - padT - padB;
      var maxVal = 0, minVal = 0;
      data.series.forEach(function (d) {
        if (showSales) { maxVal = Math.max(maxVal, d.sales); minVal = Math.min(minVal, d.sales); }
        if (showProfit) { maxVal = Math.max(maxVal, d.net); minVal = Math.min(minVal, d.net); }
      });
      if (maxVal === 0 && minVal === 0) maxVal = 1000;
      else maxVal = maxVal * 1.12;
      if (minVal < 0) minVal = minVal * 1.15;
      var span = Math.max(1, maxVal - minVal);
      var guide = document.getElementById('chart-active-guide');
      var dotS = document.getElementById('chart-active-sales-dot');
      var dotP = document.getElementById('chart-active-profit-dot');

      function showPoint(idx) {
        var d = data.series[idx];
        if (!d) return;
        var cx = data.series.length === 1 ? (padL + plotW / 2) : (padL + (idx / (data.series.length - 1)) * plotW);
        var sy = padT + ((maxVal - d.sales) / span) * plotH;
        var py = padT + ((maxVal - d.net) / span) * plotH;
        if (guide) {
          guide.setAttribute('x1', cx.toFixed(1));
          guide.setAttribute('x2', cx.toFixed(1));
          guide.setAttribute('visibility', 'visible');
        }
        if (dotS) {
          dotS.setAttribute('cx', cx.toFixed(1));
          dotS.setAttribute('cy', sy.toFixed(1));
          dotS.setAttribute('visibility', showSales ? 'visible' : 'hidden');
        }
        if (dotP) {
          dotP.setAttribute('cx', cx.toFixed(1));
          dotP.setAttribute('cy', py.toFixed(1));
          dotP.setAttribute('visibility', showProfit ? 'visible' : 'hidden');
        }
        tipEl.innerHTML =
          '<div class="chart-tip-title">' + esc(d.fullLabel) + '</div>' +
          '<div class="chart-tip-row"><span>Sales</span><strong class="mono" style="color:#b45309;">' + esc(money(d.sales)) + '</strong></div>' +
          '<div class="chart-tip-row"><span>Net Profit</span><strong class="mono ' + (d.net >= 0 ? 'text-green' : 'text-red') + '">' + esc(money(d.net)) + '</strong></div>' +
          '<div class="chart-tip-row"><span>Tanks Sold</span><strong class="mono">' + d.tanks + '</strong></div>';
        tipEl.hidden = false;
        var pctX = Math.max(12, Math.min(88, (cx / w) * 100));
        tipEl.style.left = pctX + '%';
      }

      svgEl.querySelectorAll('[data-pt-idx]').forEach(function (el) {
        var idx = Number(el.getAttribute('data-pt-idx'));
        el.addEventListener('pointerenter', function () { showPoint(idx); });
        el.addEventListener('click', function (ev) { ev.stopPropagation(); showPoint(idx); });
      });

      wrapEl.addEventListener('mouseleave', function () {
        tipEl.hidden = true;
        if (guide) guide.setAttribute('visibility', 'hidden');
        if (dotS) dotS.setAttribute('visibility', 'hidden');
        if (dotP) dotP.setAttribute('visibility', 'hidden');
      });
    }

    function syncSim() {
      document.getElementById('sim-angkat-lbl').textContent = (ui.profit.simAngkatDelta >= 0 ? '+' : '') + money(ui.profit.simAngkatDelta) + '/kg';
      document.getElementById('sim-price-lbl').textContent = (ui.profit.simPriceDelta >= 0 ? '+' : '') + money(ui.profit.simPriceDelta);
      document.getElementById('sim-vol-lbl').textContent = '+' + ui.profit.simExtraVol + '/day';
      document.getElementById('whatif-output').innerHTML = renderWhatIfOutput(data, range.days);
    }
    var sa = document.getElementById('sim-angkat');
    var sp = document.getElementById('sim-price');
    var sv = document.getElementById('sim-vol');
    if (sa) sa.oninput = function () { ui.profit.simAngkatDelta = toNum(sa.value, 0); syncSim(); };
    if (sp) sp.oninput = function () { ui.profit.simPriceDelta = toNum(sp.value, 0); syncSim(); };
    if (sv) sv.oninput = function () { ui.profit.simExtraVol = toNum(sv.value, 0); syncSim(); };
    var rst = document.getElementById('sim-reset-btn');
    if (rst) rst.onclick = function () { ui.profit.simAngkatDelta = 0; ui.profit.simPriceDelta = 0; ui.profit.simExtraVol = 0; renderApp(); };
  }

  /* ---------- TAB 3: History (Customer Filter + Edit & Delete Option A/B) ---------- */

  function recordTitle(r) {
    if (r.type === 'SALE') return 'Gas Sale Receipt';
    if (r.type === 'REFILL') return 'Supplier Refill (Nakargahan)';
    if (r.type === 'RETURN') return 'Returned Empty Tank';
    if (r.type === 'UTANG_PAYMENT') return 'Utang Payment';
    if (r.type === 'EXPENSE') return 'Store Expense: ' + (r.category || '');
    if (r.type === 'REPAIR') return 'Marked Fixed (Damaged → Empty)';
    if (r.type === 'STOCK_EDIT') return 'Stock Edited';
    return r.type;
  }

  function getAllHistoryCustomerNames() {
    var seen = {};
    var names = [];
    state.contacts.forEach(function (c) {
      var k = c.name.trim().toLowerCase();
      if (k && !seen[k]) { seen[k] = true; names.push(c.name.trim()); }
    });
    state.records.forEach(function (r) {
      if (!r.customerName) return;
      var k = r.customerName.trim().toLowerCase();
      if (k && !seen[k]) { seen[k] = true; names.push(r.customerName.trim()); }
    });
    return names.sort(function (a, b) { return a.localeCompare(b); });
  }

  function getHistoryDateRange() {
    var f = String(ui.history.dateFrom || '').trim();
    var t = String(ui.history.dateTo || '').trim();
    if (!f && !t) return { from: '', to: '', active: false };
    if (f && !t) return { from: f, to: f, active: true };
    if (!f && t) return { from: t, to: t, active: true };
    return f <= t ? { from: f, to: t, active: true } : { from: t, to: f, active: true };
  }

  function recordInDateRange(r, range) {
    if (!range || !range.active) return true;
    var dk = dateKeyFromIso(r.timestamp);
    return dk >= range.from && dk <= range.to;
  }

  function getRecordCustomerName(r) {
    var display = String((r && r.customerName) || '').trim();
    if (!display && r && r.type === 'SALE') display = 'Walk-in Customer';
    return display;
  }

  function isCustomerRecord(r) {
    return r && (r.type === 'SALE' || r.type === 'RETURN' || r.type === 'UTANG_PAYMENT');
  }

  function isOpsRecord(r) {
    return r && (r.type === 'EXPENSE' || r.type === 'REFILL' || r.type === 'REPAIR' || r.type === 'STOCK_EDIT');
  }

  function matchesCustomerCategory(r, cat, includeVoided) {
    if (cat === 'VOIDED') return Boolean(r.deleted);
    if (r.deleted && !includeVoided) return false;
    if (!cat || cat === 'ALL') return true;
    if (cat === 'PAID_SALES') return r.type === 'SALE' && r.paymentMethod !== 'Utang';
    if (cat === 'UTANG') return r.type === 'SALE' && r.paymentMethod === 'Utang';
    if (cat === 'FREE_LOAN') return r.type === 'SALE' && (r.items || []).some(function (it) { return it.swapType === 'FREE_LOAN'; });
    if (cat === 'RETURN') return r.type === 'RETURN';
    if (cat === 'UTANG_PAYMENT') return r.type === 'UTANG_PAYMENT';
    if (cat.indexOf('PAY:') === 0) {
      var targetMethod = cat.slice(4);
      return r.type === 'SALE' && r.paymentMethod === targetMethod;
    }
    return true;
  }

  function matchesOpsCategory(r, cat, includeVoided) {
    if (cat === 'VOIDED') return Boolean(r.deleted);
    if (r.deleted && !includeVoided) return false;
    if (!cat || cat === 'ALL') return true;
    if (cat === 'EXPENSE_ALL') return r.type === 'EXPENSE';
    if (cat.indexOf('EXP_CAT:') === 0) {
      var targetCat = cat.slice(8).toLowerCase();
      return r.type === 'EXPENSE' && String(r.category || 'Other').trim().toLowerCase() === targetCat;
    }
    if (cat === 'REFILL') return r.type === 'REFILL';
    if (cat === 'REPAIR') return r.type === 'REPAIR';
    if (cat === 'STOCK_EDIT') return r.type === 'STOCK_EDIT';
    return true;
  }

  function buildCustomerCategoryOptions(selected) {
    var payOpts = (state.settings.paymentMethods || []).map(function (m) {
      var val = 'PAY:' + m;
      return '<option value="' + esc(val) + '"' + (selected === val ? ' selected' : '') + '>' + esc(m) + ' Sales</option>';
    }).join('');
    return (
      '<option value="ALL"' + (selected === 'ALL' ? ' selected' : '') + '>All Customer Records</option>' +
      '<optgroup label="By Type">' +
        '<option value="PAID_SALES"' + (selected === 'PAID_SALES' ? ' selected' : '') + '>Paid Sales (Non-Utang)</option>' +
        '<option value="UTANG"' + (selected === 'UTANG' ? ' selected' : '') + '>Utang Sales</option>' +
        '<option value="FREE_LOAN"' + (selected === 'FREE_LOAN' ? ' selected' : '') + '>Free Loan Sales</option>' +
        '<option value="RETURN"' + (selected === 'RETURN' ? ' selected' : '') + '>Empty Tank Returns</option>' +
        '<option value="UTANG_PAYMENT"' + (selected === 'UTANG_PAYMENT' ? ' selected' : '') + '>Utang Payments</option>' +
        '<option value="VOIDED"' + (selected === 'VOIDED' ? ' selected' : '') + '>Voided Records</option>' +
      '</optgroup>' +
      (payOpts ? '<optgroup label="By Payment Method">' + payOpts + '</optgroup>' : '')
    );
  }

  function buildOpsCategoryOptions(selected) {
    var expOpts = (state.settings.expenseCategories || []).map(function (c) {
      var val = 'EXP_CAT:' + c;
      return '<option value="' + esc(val) + '"' + (selected === val ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    return (
      '<option value="ALL"' + (selected === 'ALL' ? ' selected' : '') + '>All Expenses & Ops</option>' +
      '<optgroup label="Store Expenses">' +
        '<option value="EXPENSE_ALL"' + (selected === 'EXPENSE_ALL' ? ' selected' : '') + '>All Store Expenses</option>' +
        expOpts +
      '</optgroup>' +
      '<optgroup label="Tank Operations">' +
        '<option value="REFILL"' + (selected === 'REFILL' ? ' selected' : '') + '>Supplier Refills</option>' +
        '<option value="REPAIR"' + (selected === 'REPAIR' ? ' selected' : '') + '>Tank Repairs / Damages</option>' +
        '<option value="STOCK_EDIT"' + (selected === 'STOCK_EDIT' ? ' selected' : '') + '>Stock Audits / Edits</option>' +
        '<option value="VOIDED"' + (selected === 'VOIDED' ? ' selected' : '') + '>Voided Records</option>' +
      '</optgroup>'
    );
  }

  function getCustomersGrouped(range, cat, includeVoided, searchText) {
    var map = {};
    var q = String(searchText || '').trim().toLowerCase();
    for (var i = 0; i < state.records.length; i++) {
      var r = state.records[i];
      if (!isCustomerRecord(r)) continue;
      if (!recordInDateRange(r, range)) continue;
      if (!matchesCustomerCategory(r, cat, includeVoided)) continue;

      var display = getRecordCustomerName(r);
      if (!display) continue;
      var norm = display.toLowerCase();
      if (!map[norm]) {
        map[norm] = {
          displayName: display,
          salesCount: 0,
          returnsCount: 0,
          paymentsCount: 0,
          totalCount: 0,
          spent: 0,
          paidUtang: 0,
          lastTimestamp: r.timestamp
        };
      }
      var entry = map[norm];
      entry.totalCount += 1;
      if (new Date(r.timestamp).getTime() > new Date(entry.lastTimestamp).getTime()) {
        entry.lastTimestamp = r.timestamp;
      }
      if (r.type === 'SALE' && !r.deleted) {
        entry.salesCount += 1;
        entry.spent = round2(entry.spent + toNum(r.totalSales, 0));
      } else if (r.type === 'RETURN' && !r.deleted) {
        entry.returnsCount += 1;
      } else if (r.type === 'UTANG_PAYMENT' && !r.deleted) {
        entry.paymentsCount += 1;
        entry.paidUtang = round2(entry.paidUtang + toNum(r.amount, 0));
      }
    }
    return Object.keys(map).map(function (k) {
      var entry = map[k];
      var live = getCustomerSummary(entry.displayName);
      entry.loaned = live.loaned;
      entry.utang = live.utang;
      return entry;
    }).filter(function (entry) {
      if (!q) return true;
      return entry.displayName.toLowerCase().indexOf(q) !== -1;
    }).sort(function (a, b) {
      return new Date(b.lastTimestamp).getTime() - new Date(a.lastTimestamp).getTime();
    });
  }

  function getCustomersInRange(range) {
    var map = {};
    for (var i = 0; i < state.records.length; i++) {
      var r = state.records[i];
      if (r.deleted && !r.keepNumbers) continue;
      if (r.type !== 'SALE' && r.type !== 'RETURN' && r.type !== 'UTANG_PAYMENT') continue;
      if (!recordInDateRange(r, range)) continue;

      var display = getRecordCustomerName(r);
      if (!display) continue;
      var norm = display.toLowerCase();
      if (!map[norm]) {
        map[norm] = { displayName: display, salesCount: 0, spent: 0, returnsCount: 0, paymentsCount: 0, paidUtang: 0 };
      }
      if (r.type === 'SALE') {
        map[norm].salesCount += 1;
        map[norm].spent = round2(map[norm].spent + toNum(r.totalSales, 0));
      } else if (r.type === 'RETURN') {
        map[norm].returnsCount += 1;
      } else if (r.type === 'UTANG_PAYMENT') {
        map[norm].paymentsCount += 1;
        map[norm].paidUtang = round2(map[norm].paidUtang + toNum(r.amount, 0));
      }
    }
    return Object.keys(map).map(function (k) {
      var entry = map[k];
      var live = getCustomerSummary(entry.displayName);
      entry.loaned = live.loaned;
      entry.utang = live.utang;
      return entry;
    }).sort(function (a, b) {
      return a.displayName.localeCompare(b.displayName);
    });
  }

  function getCustomerOrderFormRecords(customerName, scope, range) {
    var norm = String(customerName || '').trim().toLowerCase();
    return state.records.filter(function (r) {
      if (r.deleted && !r.keepNumbers) return false;
      if (r.type !== 'SALE' && r.type !== 'RETURN' && r.type !== 'UTANG_PAYMENT') return false;
      var rName = String(r.customerName || '').trim();
      if (!rName && r.type === 'SALE') rName = 'Walk-in Customer';
      if (rName.toLowerCase() !== norm) return false;
      if (scope === 'RANGE' && range && range.active && !recordInDateRange(r, range)) return false;
      return true;
    }).sort(function (a, b) {
      return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    });
  }

  function buildOrderFormPrintHtml(customerName, contact, txs, stats, scopeLabel) {
    var txRows = txs.length === 0
      ? '<p style="color:#64748b;padding:8px 0;">No transactions in this period.</p>'
      : txs.map(function (r) {
          var badge = r.type === 'SALE' ? 'Gas Sale' : (r.type === 'RETURN' ? 'Returned Empty' : 'Utang Payment');
          var amountTxt = r.type === 'SALE'
            ? esc(money(r.totalSales))
            : (r.type === 'UTANG_PAYMENT' ? '+' + esc(money(r.amount)) : r.qty + ' tank(s)');
          var detail = '';
          if (r.type === 'SALE') {
            detail = (r.items || []).map(function (it) {
              return '<div style="display:flex;justify-content:space-between;gap:8px;font-size:11px;padding:2px 0;">' +
                '<span>' + it.qty + '× ' + esc(it.brand + ' ' + sizeLabel(it.sizeKg)) + ' · ' + esc(priceTypeName(it.priceType)) + ' @ ' + esc(money(it.unitPrice)) + ' · ' + esc(swapTypeName(it.swapType)) + (it.swapType === 'CROSS_SWAP' && it.returnedBrand ? ' (' + esc(it.returnedBrand) + ')' : '') + '</span>' +
                '<span style="font-weight:700;">' + esc(money(it.lineSales)) + '</span>' +
              '</div>';
            }).join('');
            detail += '<div style="font-size:11px;color:#334155;margin-top:3px;">Payment: ' + esc(r.paymentMethod) + (r.paymentMethod !== 'Utang' ? ' · Cash: ' + esc(money(r.cashReceived)) + ' · Sukli: ' + esc(money(r.sukli)) : ' (Unpaid / Utang)') + '</div>';
          } else if (r.type === 'RETURN') {
            detail = '<div style="font-size:11px;">Returned ' + r.qty + '× ' + esc(r.brand + ' ' + sizeLabel(r.sizeKg)) + ' empty tank(s).</div>';
          } else if (r.type === 'UTANG_PAYMENT') {
            detail = '<div style="font-size:11px;">Paid Utang via ' + esc(r.paymentMethod) + '.</div>';
          }
          return (
            '<div class="order-form-tx" style="border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;margin-bottom:8px;">' +
              '<div style="display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid #e2e8f0;padding-bottom:4px;margin-bottom:4px;">' +
                '<div><strong>' + esc(badge) + '</strong> <span style="color:#475569;font-size:11px;">· ' + esc(formatDateTime(r.timestamp)) + '</span></div>' +
                '<strong>' + amountTxt + '</strong>' +
              '</div>' +
              detail +
              (r.note ? '<div style="font-size:11px;color:#475569;margin-top:3px;">Note: ' + esc(r.note) + '</div>' : '') +
            '</div>'
          );
        }).join('');

    return (
      '<div class="print-summary-sheet" style="max-width:740px;margin:0 auto;">' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #000;padding-bottom:10px;margin-bottom:12px;">' +
          '<div>' +
            '<h1 style="margin:0 0 2px 0;font-size:20px;">' + esc(state.settings.storeName) + '</h1>' +
            '<div style="font-size:13px;font-weight:700;">CUSTOMER ORDER FORM</div>' +
          '</div>' +
          '<div style="text-align:right;font-size:11px;color:#334155;">' +
            '<div>Printed: ' + esc(formatDateTime(new Date().toISOString())) + '</div>' +
            '<div>Scope: <strong>' + esc(scopeLabel) + '</strong></div>' +
          '</div>' +
        '</div>' +
        '<div style="border:1px solid #cbd5e1;border-radius:8px;padding:10px;margin-bottom:12px;">' +
          '<div style="font-size:15px;font-weight:800;">Customer: ' + esc(customerName) + '</div>' +
          (contact && (contact.phone || contact.address)
            ? '<div style="font-size:11px;color:#334155;margin-top:2px;">' + esc([contact.phone, contact.address].filter(Boolean).join(' · ')) + '</div>'
            : '') +
        '</div>' +
        '<table style="margin-bottom:14px;">' +
          '<thead><tr style="border-bottom:2px solid #000;">' +
            '<th style="text-align:left;padding:6px;">Sales Orders</th>' +
            '<th style="text-align:right;padding:6px;">Total Spent</th>' +
            '<th style="text-align:right;padding:6px;">Utang Paid</th>' +
            '<th style="text-align:right;padding:6px;">Loaned Tanks</th>' +
            '<th style="text-align:right;padding:6px;">Unpaid Utang</th>' +
          '</tr></thead>' +
          '<tbody><tr>' +
            '<td style="padding:6px;font-weight:700;">' + stats.salesOrders + '</td>' +
            '<td style="padding:6px;text-align:right;font-weight:700;">' + esc(money(stats.totalSpent)) + '</td>' +
            '<td style="padding:6px;text-align:right;font-weight:700;">' + esc(money(stats.utangPaid)) + '</td>' +
            '<td style="padding:6px;text-align:right;font-weight:700;">' + stats.loaned + '</td>' +
            '<td style="padding:6px;text-align:right;font-weight:700;">' + esc(money(stats.utang)) + '</td>' +
          '</tr></tbody>' +
        '</table>' +
        '<h2 style="margin:0 0 8px 0;font-size:13px;text-transform:uppercase;letter-spacing:0.04em;">All Transactions (' + txs.length + ')</h2>' +
        txRows +
        '<div class="order-form-sig-row">' +
          '<div class="order-form-sig-box">Customer Signature</div>' +
          '<div class="order-form-sig-box">Store Representative</div>' +
        '</div>' +
      '</div>'
    );
  }

  function openOrderFormModal(customerName) {
    var range = getHistoryDateRange();
    if (!range.active) ui.history.orderFormScope = 'ALL';
    var scope = ui.history.orderFormScope === 'RANGE' && range.active ? 'RANGE' : 'ALL';
    var scopeLabel = scope === 'RANGE'
      ? (range.from === range.to ? formatShortDate(range.from) : formatShortDate(range.from) + ' – ' + formatShortDate(range.to))
      : 'All Time';

    var norm = String(customerName || '').trim().toLowerCase();
    var contact = state.contacts.find(function (c) { return c.name.trim().toLowerCase() === norm; }) || null;
    var txs = getCustomerOrderFormRecords(customerName, scope, range);
    var live = getCustomerSummary(customerName);

    var salesOrders = 0;
    var totalSpent = 0;
    var utangPaid = 0;
    txs.forEach(function (r) {
      if (r.type === 'SALE') { salesOrders += 1; totalSpent = round2(totalSpent + toNum(r.totalSales, 0)); }
      if (r.type === 'UTANG_PAYMENT') { utangPaid = round2(utangPaid + toNum(r.amount, 0)); }
    });
    var stats = {
      salesOrders: salesOrders,
      totalSpent: totalSpent,
      utangPaid: utangPaid,
      loaned: live.loaned,
      utang: live.utang
    };

    var txHtml = txs.length === 0
      ? '<div class="empty-state"><h3>No transactions in this view</h3><p>Switch to "All Time" to see every order made by this customer.</p></div>'
      : txs.map(function (r) {
          var badgeClass = r.type === 'SALE' ? 'badge-full' : (r.type === 'RETURN' ? 'badge-empty' : 'badge-total');
          var badgeText = r.type === 'SALE' ? 'Gas Sale' : (r.type === 'RETURN' ? 'Returned Empty' : 'Utang Payment');
          var rightVal = r.type === 'SALE'
            ? '<strong class="mono" style="font-size:16px;">' + esc(money(r.totalSales)) + '</strong>'
            : (r.type === 'UTANG_PAYMENT'
                ? '<strong class="mono text-green" style="font-size:16px;">+' + esc(money(r.amount)) + '</strong>'
                : '<strong class="mono">' + r.qty + ' tank(s)</strong>');
          var itemsHtml = '';
          if (r.type === 'SALE') {
            itemsHtml =
              '<div class="order-form-items">' +
                (r.items || []).map(function (it) {
                  return '<div class="history-line"><span>' + it.qty + '× ' + esc(it.brand + ' ' + sizeLabel(it.sizeKg)) + ' · ' + esc(priceTypeName(it.priceType)) + ' @ ' + esc(money(it.unitPrice)) + ' · ' + esc(swapTypeName(it.swapType)) + (it.swapType === 'CROSS_SWAP' && it.returnedBrand ? ' (' + esc(it.returnedBrand) + ')' : '') + '</span><span class="mono">' + esc(money(it.lineSales)) + '</span></div>';
                }).join('') +
                '<div class="muted" style="font-size:12px;margin-top:2px;">Payment: <strong>' + esc(r.paymentMethod) + '</strong>' + (r.paymentMethod !== 'Utang' ? ' · Cash: ' + esc(money(r.cashReceived)) + ' · Sukli: ' + esc(money(r.sukli)) : ' · Saved as Utang') + '</div>' +
              '</div>';
          } else if (r.type === 'RETURN') {
            itemsHtml = '<div class="muted">Returned <strong>' + r.qty + '× ' + esc(r.brand + ' ' + sizeLabel(r.sizeKg)) + '</strong> empty tank(s).</div>';
          } else if (r.type === 'UTANG_PAYMENT') {
            itemsHtml = '<div class="muted">Paid Utang via <strong>' + esc(r.paymentMethod) + '</strong>.</div>';
          }
          return (
            '<div class="order-form-tx">' +
              '<div class="order-form-tx-head">' +
                '<div>' +
                  '<span class="inline-badge ' + badgeClass + '">' + esc(badgeText) + '</span>' +
                  '<div class="muted" style="margin-top:3px;">' + esc(formatDateTime(r.timestamp)) + '</div>' +
                '</div>' +
                rightVal +
              '</div>' +
              itemsHtml +
              (r.note ? '<div class="muted">Note: ' + esc(r.note) + '</div>' : '') +
              (r.type === 'SALE'
                ? '<div style="margin-top:4px;"><button type="button" class="btn" style="min-height:36px;padding:0 12px;font-size:12px;" data-of-receipt="' + esc(r.id) + '">View Digital Receipt</button></div>'
                : '') +
            '</div>'
          );
        }).join('');

    var html =
      '<div class="stack">' +
        '<div class="order-form-header">' +
          '<div>' +
            '<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--total-text);">' + esc(state.settings.storeName) + ' · Order Form</div>' +
            '<div style="font-size:20px;font-weight:800;margin-top:2px;">' + esc(customerName) + '</div>' +
            (contact && (contact.phone || contact.address)
              ? '<div class="muted" style="margin-top:2px;">' + esc([contact.phone, contact.address].filter(Boolean).join(' · ')) + '</div>'
              : '') +
          '</div>' +
          '<div class="muted" style="text-align:right;">' +
            '<div>Showing: <strong>' + esc(scopeLabel) + '</strong></div>' +
            '<div>' + txs.length + ' transaction' + (txs.length === 1 ? '' : 's') + '</div>' +
          '</div>' +
        '</div>' +

        (range.active
          ? '<div class="segmented">' +
              '<button type="button" class="seg-btn ' + (scope === 'ALL' ? 'active' : '') + '" id="of-scope-all">All Transactions (All Time)</button>' +
              '<button type="button" class="seg-btn ' + (scope === 'RANGE' ? 'active' : '') + '" id="of-scope-range">Selected Dates Only<br><span class="mono" style="font-size:11px;">' + esc(range.from === range.to ? formatShortDate(range.from) : formatShortDate(range.from) + ' – ' + formatShortDate(range.to)) + '</span></button>' +
            '</div>'
          : '') +

        '<div class="order-form-summary">' +
          '<div class="order-form-stat"><span class="order-form-stat-lbl">Orders</span><span class="order-form-stat-val mono">' + stats.salesOrders + '</span></div>' +
          '<div class="order-form-stat"><span class="order-form-stat-lbl">Total Spent</span><span class="order-form-stat-val mono">' + esc(money(stats.totalSpent)) + '</span></div>' +
          '<div class="order-form-stat"><span class="order-form-stat-lbl">Utang Paid</span><span class="order-form-stat-val mono text-green">' + esc(money(stats.utangPaid)) + '</span></div>' +
          '<div class="order-form-stat"><span class="order-form-stat-lbl">Loaned Now</span><span class="order-form-stat-val mono">' + stats.loaned + '</span></div>' +
          '<div class="order-form-stat"><span class="order-form-stat-lbl">Unpaid Utang</span><span class="order-form-stat-val mono ' + (stats.utang > 0 ? 'text-red' : '') + '">' + esc(money(stats.utang)) + '</span></div>' +
        '</div>' +

        '<div class="stack-sm">' + txHtml + '</div>' +

        '<div class="order-form-footer">' +
          '<button type="button" class="btn btn-dark btn-grow" id="of-print-btn">Print Order Form (A4)</button>' +
          '<button type="button" class="btn" id="of-close-btn">Close</button>' +
        '</div>' +
      '</div>';

    openModal('Order Form — ' + customerName, html, function () {
      var btnAll = document.getElementById('of-scope-all');
      var btnRange = document.getElementById('of-scope-range');
      if (btnAll) btnAll.onclick = function () { ui.history.orderFormScope = 'ALL'; openOrderFormModal(customerName); };
      if (btnRange) btnRange.onclick = function () { ui.history.orderFormScope = 'RANGE'; openOrderFormModal(customerName); };
      document.getElementById('of-print-btn').onclick = function () {
        triggerOfflinePrint('print-a4', buildOrderFormPrintHtml(customerName, contact, txs, stats, scopeLabel));
      };
      document.getElementById('of-close-btn').onclick = closeModal;
      document.querySelectorAll('[data-of-receipt]').forEach(function (btn) {
        btn.onclick = function () {
          var r = findRecord(btn.getAttribute('data-of-receipt'));
          if (r) showReceiptModal(r, { fromHistory: true });
        };
      });
    }, { fullScreen: true });
  }

  function openRecordDetailModal(rec, returnToCustomer) {
    var rows = [];
    var typeLabel = recordTitle(rec);
    rows.push('<div class="ops-detail-row"><span>Date</span><strong>' + esc(formatDateTime(rec.timestamp)) + '</strong></div>');
    rows.push('<div class="ops-detail-row"><span>Status</span><strong>' + (rec.deleted ? 'VOIDED' : 'ACTIVE') + '</strong></div>');

    if (rec.type === 'EXPENSE') {
      rows.push('<div class="ops-detail-row"><span>Category</span><strong>' + esc(rec.category || 'Other') + '</strong></div>');
      rows.push('<div class="ops-detail-row"><span>Amount</span><strong class="mono text-red">-' + esc(money(rec.amount)) + '</strong></div>');
      if (isPlantaRefillExpense(rec) && Array.isArray(rec.items) && rec.items.length > 0) {
        rec.items.forEach(function (it) {
          var sub = it.subtotal != null ? it.subtotal : round2(toNum(it.qty, 0) * toNum(it.sizeKg, 0) * toNum(it.pricePerKg, 0));
          rows.push('<div class="ops-detail-row"><span>' + esc(it.brand + ' ' + sizeLabel(it.sizeKg)) + ' (' + it.qty + '×' + sizeLabel(it.sizeKg) + '×' + esc(money(it.pricePerKg || 0)) + ')</span><strong class="mono">' + esc(money(sub)) + '</strong></div>');
        });
      }
    } else if (rec.type === 'REFILL') {
      (rec.items || []).forEach(function (it) {
        var extra = it.pricePerKg != null ? (' · ' + money(it.subtotal != null ? it.subtotal : round2(it.qty * it.sizeKg * it.pricePerKg))) : '';
        rows.push('<div class="ops-detail-row"><span>' + esc(it.brand + ' ' + sizeLabel(it.sizeKg)) + '</span><strong class="mono text-green">+' + it.qty + ' Full' + esc(extra) + '</strong></div>');
      });
      if (rec.totalCost != null && rec.totalCost > 0) {
        rows.push('<div class="ops-detail-row"><span>Planta Total</span><strong class="mono">' + esc(money(rec.totalCost)) + '</strong></div>');
      }
    } else if (rec.type === 'RETURN') {
      var condTxt = rec.returnCondition === 'FULL' ? 'Unused (→ Full)' : 'Empty (→ Empty)';
      rows.push('<div class="ops-detail-row"><span>Customer</span><strong>' + esc(rec.customerName || 'Customer') + '</strong></div>');
      rows.push('<div class="ops-detail-row"><span>Tank Returned</span><strong>' + rec.qty + '× ' + esc(rec.brand + ' ' + sizeLabel(rec.sizeKg)) + '</strong></div>');
      rows.push('<div class="ops-detail-row"><span>Condition</span><strong>' + condTxt + '</strong></div>');
    } else if (rec.type === 'UTANG_PAYMENT') {
      rows.push('<div class="ops-detail-row"><span>Customer</span><strong>' + esc(rec.customerName || 'Customer') + '</strong></div>');
      rows.push('<div class="ops-detail-row"><span>Method</span><strong>' + esc(rec.paymentMethod || 'Cash') + '</strong></div>');
      rows.push('<div class="ops-detail-row"><span>Amount Paid</span><strong class="mono text-green">+' + esc(money(rec.amount)) + '</strong></div>');
    } else if (rec.type === 'REPAIR') {
      rows.push('<div class="ops-detail-row"><span>Tank Fixed</span><strong>' + rec.qty + '× ' + esc(rec.brand + ' ' + sizeLabel(rec.sizeKg)) + '</strong></div>');
      rows.push('<div class="ops-detail-row"><span>Stock Move</span><strong>Damaged → Empty</strong></div>');
    } else if (rec.type === 'STOCK_EDIT' && rec.after) {
      rows.push('<div class="ops-detail-row"><span>Tank</span><strong>' + esc(rec.brand + ' ' + sizeLabel(rec.sizeKg)) + '</strong></div>');
      rows.push('<div class="ops-detail-row"><span>Set To</span><strong class="mono">F:' + rec.after.full + ' · E:' + rec.after.empty + ' · L:' + rec.after.loan + ' · D:' + rec.after.dmg + '</strong></div>');
    }
    if (rec.note) {
      rows.push('<div class="ops-detail-row"><span>Note</span><strong>' + esc(rec.note) + '</strong></div>');
    }

    var html =
      '<div class="stack-sm">' +
        '<div class="ops-detail-grid">' + rows.join('') + '</div>' +
        (!rec.deleted
          ? '<div class="btn-row">' +
              '<button type="button" class="btn btn-primary btn-grow" id="od-edit-btn">Edit</button>' +
              '<button type="button" class="btn btn-danger-outline btn-grow" id="od-void-btn">Void</button>' +
            '</div>'
          : '<div class="warn-box">' + (rec.keepNumbers ? 'Text deleted (numbers kept).' : 'Voided — stock & profit reversed.') + '</div>') +
        '<button type="button" class="btn btn-dark btn-full" id="od-close-btn">' +
          (returnToCustomer ? 'Back to ' + esc(returnToCustomer) : 'Close') +
        '</button>' +
      '</div>';

    openModal(typeLabel, html, function () {
      var editBtn = document.getElementById('od-edit-btn');
      if (editBtn) editBtn.onclick = function () { openEditChoiceModal(rec); };
      var voidBtn = document.getElementById('od-void-btn');
      if (voidBtn) voidBtn.onclick = function () { openDeleteChoiceModal(rec); };
      document.getElementById('od-close-btn').onclick = function () {
        if (returnToCustomer) openCustomerHistoryPopup(returnToCustomer);
        else closeModal();
      };
    });
  }

  var MAX_NON_IMAGE_ATTACHMENT_BYTES = 1.5 * 1024 * 1024; // 1.5 MB

  function compressImageAttachment(file, cb) {
    var reader = new FileReader();
    reader.onload = function (ev) {
      var img = new Image();
      img.onload = function () {
        var maxW = 800;
        var w = img.naturalWidth || img.width || 1;
        var h = img.naturalHeight || img.height || 1;
        if (w > maxW) {
          h = Math.max(1, Math.round((h * maxW) / w));
          w = maxW;
        }
        var canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        var ctx = canvas.getContext('2d');
        if (!ctx) {
          cb({ ok: false, error: 'Could not process image.' });
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        try {
          var dataUrl = canvas.toDataURL('image/jpeg', 0.7);
          cb({
            ok: true,
            dataUrl: dataUrl,
            type: 'image/jpeg',
            name: String(file.name || 'photo.jpg').replace(/\.[^.]+$/, '') + '.jpg'
          });
        } catch (err) {
          cb({ ok: false, error: 'Could not compress image.' });
        }
      };
      img.onerror = function () {
        cb({ ok: false, error: 'Could not read image file.' });
      };
      img.src = ev.target.result;
    };
    reader.onerror = function () {
      cb({ ok: false, error: 'Could not load image file.' });
    };
    reader.readAsDataURL(file);
  }

  function renderAttachmentChipsHtml(rec) {
    var list = Array.isArray(rec.attachments) ? rec.attachments : [];
    if (list.length === 0) return '';
    return list.map(function (att) {
      var isImg = String(att.type || '').indexOf('image/') === 0;
      return (
        '<span class="cust-att-chip">' +
          '<button type="button" class="cust-att-open" data-att-rec="' + esc(rec.id) + '" data-att-id="' + esc(att.id) + '">' +
            (isImg
              ? '<img class="cust-att-thumb" src="' + esc(att.dataUrl) + '" alt="' + esc(att.name) + '" />'
              : '<span class="cust-att-file-icon" aria-hidden="true">📄</span>') +
            '<span class="cust-att-name">' + esc(att.name) + '</span>' +
          '</button>' +
          '<button type="button" class="cust-att-rm" data-att-rm-rec="' + esc(rec.id) + '" data-att-rm-id="' + esc(att.id) + '" aria-label="Remove attachment">×</button>' +
        '</span>'
      );
    }).join('');
  }

  function openAttachmentLightboxModal(rec, att, returnToCustomer) {
    var isImg = String(att.type || '').indexOf('image/') === 0;
    var bodyHtml =
      '<div class="stack-sm">' +
        (isImg
          ? '<div class="att-lightbox-img-wrap"><img class="att-lightbox-img" src="' + esc(att.dataUrl) + '" alt="' + esc(att.name) + '" /></div>'
          : '<div class="att-lightbox-doc">' +
              '<div style="font-size:36px;">📄</div>' +
              '<strong>' + esc(att.name) + '</strong>' +
              '<div class="muted" style="font-size:12px;">' + esc(att.type || 'Document') + ' · Added ' + esc(formatDateTime(att.addedAt)) + '</div>' +
            '</div>') +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-primary btn-grow" id="att-dl-btn">' + (hasNativeFileShare() ? 'Share / Save File' : 'Download File') + '</button>' +
          '<button type="button" class="btn btn-danger-outline" id="att-del-btn">Remove</button>' +
        '</div>' +
        '<button type="button" class="btn btn-dark btn-full" id="att-back-btn">Back to ' + esc(returnToCustomer || 'History') + '</button>' +
      '</div>';

    openModal(att.name || 'Attachment Preview', bodyHtml, function () {
      document.getElementById('att-dl-btn').onclick = function () {
        var b64 = String(att.dataUrl || '');
        var idx = b64.indexOf(',');
        if (idx !== -1) b64 = b64.slice(idx + 1);
        saveOrShareNativeFile(att.name || 'attachment', b64, att.type || 'application/octet-stream', att.name || 'Attachment', 'Saved from LPG Store Tracker', {
          onSuccess: function (mode) {
            if (mode === 'web') showToast('Downloaded ' + (att.name || 'file'), 'success');
          },
          onError: function () {
            showToast('Could not save attachment.', 'error');
          }
        });
      };
      document.getElementById('att-del-btn').onclick = function () {
        rec.attachments = (rec.attachments || []).filter(function (x) { return x.id !== att.id; });
        saveState();
        showToast('Attachment removed.', 'warn');
        openCustomerHistoryPopup(returnToCustomer);
      };
      document.getElementById('att-back-btn').onclick = function () {
        openCustomerHistoryPopup(returnToCustomer);
      };
    });
  }

  function openCustomerHistoryPopup(customerName, opts) {
    var options = opts || {};
    var cleanName = String(customerName || '').trim() || 'Walk-in Customer';
    if (options.syncFromTab || ui.history.popupCustomer.toLowerCase() !== cleanName.toLowerCase()) {
      ui.history.popupCustomer = cleanName;
      ui.history.popupDateFrom = ui.history.dateFrom || '';
      ui.history.popupDateTo = ui.history.dateTo || '';
      ui.history.popupCategory = options.resetCategory ? 'ALL' : (ui.history.customerCategory || 'ALL');
    }

    var pFrom = String(ui.history.popupDateFrom || '').trim();
    var pTo = String(ui.history.popupDateTo || '').trim();
    var pRange = (!pFrom && !pTo)
      ? { from: '', to: '', active: false }
      : { from: pFrom && pTo ? (pFrom <= pTo ? pFrom : pTo) : (pFrom || pTo), to: pFrom && pTo ? (pFrom <= pTo ? pTo : pFrom) : (pFrom || pTo), active: true };
    var pCat = ui.history.popupCategory || 'ALL';
    var norm = cleanName.toLowerCase();

    var allCustomerTx = state.records.filter(function (r) {
      if (!isCustomerRecord(r)) return false;
      return getRecordCustomerName(r).toLowerCase() === norm;
    }).sort(function (a, b) {
      return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    });

    var filteredTx = allCustomerTx.filter(function (r) {
      if (!recordInDateRange(r, pRange)) return false;
      if (!matchesCustomerCategory(r, pCat, ui.history.showDeleted)) return false;
      return true;
    });

    var contact = findContactByName(cleanName);
    var live = getCustomerSummary(cleanName);
    var hasActiveBadges = (live.utang > 0) || (live.loaned > 0);

    var txHtml = filteredTx.length === 0
      ? emptyStateHtml('history', 'No matching records', 'Try changing date or category.')
      : '<div class="stack-sm cust-popup-tx-list">' + filteredTx.map(function (r) {
          var tagClass = r.type === 'SALE' ? 'ops-type-sale' : (r.type === 'RETURN' ? 'ops-type-return' : 'ops-type-pay');
          var tagLabel = r.type === 'SALE' ? 'SALE' : (r.type === 'RETURN' ? 'RETURN' : 'UTANG PAY');
          var statusPill = '';
          if (r.deleted) {
            statusPill = '<span class="status-pill pill-voided">VOIDED</span>';
          } else if (r.type === 'SALE') {
            statusPill = r.paymentMethod === 'Utang'
              ? '<span class="status-pill pill-utang">UTANG</span>'
              : '<span class="status-pill pill-paid">PAID</span>';
          } else if (r.type === 'UTANG_PAYMENT') {
            statusPill = '<span class="status-pill pill-paid">PAID</span>';
          }

          var rightText = r.type === 'SALE'
            ? esc(money(r.totalSales))
            : (r.type === 'UTANG_PAYMENT' ? '+' + esc(money(r.amount)) : r.qty + ' tank' + (r.qty === 1 ? '' : 's'));
          var rightClass = r.type === 'UTANG_PAYMENT' ? 'text-green' : '';

          var summaryLine = '';
          if (r.type === 'SALE') {
            summaryLine = (r.items || []).map(function (it) {
              return it.qty + '× ' + esc(it.brand + ' ' + sizeLabel(it.sizeKg));
            }).join(', ') + ' · ' + esc(r.paymentMethod) + ' · Tap for receipt ›';
          } else if (r.type === 'RETURN') {
            var rCondLabel = r.returnCondition === 'FULL' ? 'unused (+Full)' : 'empty (+Empty)';
            summaryLine = 'Returned ' + r.qty + '× ' + esc(r.brand + ' ' + sizeLabel(r.sizeKg)) + ' ' + rCondLabel + ' · Tap for details ›';
          } else {
            summaryLine = 'Paid via ' + esc(r.paymentMethod || 'Cash') + ' · Tap for details ›';
          }

          var curNote = r.notes != null ? String(r.notes) : (r.note != null ? String(r.note) : '');
          var chipsHtml = renderAttachmentChipsHtml(r);

          return (
            '<div class="cust-popup-tx-card ' + (r.deleted ? 'deleted' : '') + '" data-tx-card="' + esc(r.id) + '">' +
              '<button type="button" class="cust-popup-tx-main" data-popup-tx="' + esc(r.id) + '">' +
                '<div class="cust-popup-tx-top">' +
                  '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                    '<span class="ops-type-tag ' + tagClass + '">' + tagLabel + '</span>' +
                    statusPill +
                  '</div>' +
                  '<strong class="mono ' + rightClass + '">' + rightText + '</strong>' +
                '</div>' +
                '<div style="font-size:12.5px;color:#334155;">' + summaryLine + '</div>' +
                '<div style="font-size:11.5px;color:#64748b;">' + esc(formatDateTime(r.timestamp)) + '</div>' +
              '</button>' +
              '<div class="cust-tx-footer">' +
                '<div class="cust-tx-note-row">' +
                  '<input type="text" class="cust-tx-note-inp" data-tx-note="' + esc(r.id) + '" value="' + esc(curNote) + '" placeholder="Add note..." aria-label="Transaction note" />' +
                  '<label class="cust-tx-attach-btn" title="Attach image or file">' +
                    '<span>📎 Attach</span>' +
                    '<input type="file" class="cust-tx-file-inp" data-tx-file="' + esc(r.id) + '" accept="image/*,.pdf,.doc,.docx,.txt" hidden />' +
                  '</label>' +
                '</div>' +
                '<div class="cust-att-chips" id="att-chips-' + esc(r.id) + '"' + (chipsHtml ? '' : ' hidden') + '>' + chipsHtml + '</div>' +
              '</div>' +
            '</div>'
          );
        }).join('') + '</div>';

    var html =
      '<div class="stack-sm">' +
        ((contact && contact.phone) || hasActiveBadges
          ? '<div class="cust-popup-clean-meta">' +
              (contact && contact.phone ? '<span class="muted mono">📞 ' + esc(contact.phone) + '</span>' : '') +
              (hasActiveBadges
                ? '<div class="cust-badges-row" style="margin-top:0;">' +
                    (live.utang > 0 ? '<span class="status-pill pill-utang">Utang: ' + esc(money(live.utang)) + '</span>' : '') +
                    (live.loaned > 0 ? '<span class="status-pill pill-low">Loaned: ' + live.loaned + ' ' + (live.loaned === 1 ? 'tank' : 'tanks') + '</span>' : '') +
                  '</div>'
                : '') +
            '</div>'
          : '') +
        '<div class="cust-popup-filters">' +
          '<div class="form-grid-2">' +
            '<div class="field"><label for="cp-from">From</label><input id="cp-from" class="input" type="date" value="' + esc(pFrom) + '" /></div>' +
            '<div class="field"><label for="cp-to">To</label><input id="cp-to" class="input" type="date" value="' + esc(pTo) + '" /></div>' +
          '</div>' +
          '<div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;">' +
            '<div class="field" style="flex:1 1 170px;"><label for="cp-cat">Category</label><select id="cp-cat" class="select">' + buildCustomerCategoryOptions(pCat) + '</select></div>' +
            (pRange.active || pCat !== 'ALL'
              ? '<button type="button" class="btn" id="cp-reset" style="min-height:46px;">Reset</button>'
              : '') +
          '</div>' +
        '</div>' +
        txHtml +
        '<button type="button" class="btn btn-dark btn-full" id="cp-close">Close</button>' +
      '</div>';

    openModal('Customer History: ' + cleanName, html, function (modalBody) {
      var pf = document.getElementById('cp-from');
      var pt = document.getElementById('cp-to');
      var pc = document.getElementById('cp-cat');
      var pr = document.getElementById('cp-reset');
      if (pf) pf.onchange = function () { ui.history.popupDateFrom = pf.value; openCustomerHistoryPopup(cleanName); };
      if (pt) pt.onchange = function () { ui.history.popupDateTo = pt.value; openCustomerHistoryPopup(cleanName); };
      if (pc) pc.onchange = function () { ui.history.popupCategory = pc.value; openCustomerHistoryPopup(cleanName); };
      if (pr) pr.onclick = function () {
        ui.history.popupDateFrom = '';
        ui.history.popupDateTo = '';
        ui.history.popupCategory = 'ALL';
        openCustomerHistoryPopup(cleanName);
      };

      function refreshCardChips(rec) {
        var wrap = document.getElementById('att-chips-' + rec.id);
        if (!wrap) return;
        var nextHtml = renderAttachmentChipsHtml(rec);
        wrap.innerHTML = nextHtml;
        wrap.hidden = !nextHtml;
      }

      // Open receipt/detail when tapping card body
      modalBody.querySelectorAll('[data-popup-tx]').forEach(function (btn) {
        btn.onclick = function () {
          var rec = findRecord(btn.getAttribute('data-popup-tx'));
          if (!rec) return;
          if (rec.type === 'SALE') {
            showReceiptModal(rec, { fromHistory: true, returnToCustomer: cleanName });
          } else {
            openRecordDetailModal(rec, cleanName);
          }
        };
      });

      // Inline note auto-save (debounced oninput + immediate onblur)
      var noteTimers = {};
      modalBody.querySelectorAll('[data-tx-note]').forEach(function (inp) {
        var rid = inp.getAttribute('data-tx-note');
        function commitNote() {
          var rec = findRecord(rid);
          if (!rec) return;
          var val = inp.value;
          rec.notes = val;
          rec.note = val;
          saveState();
        }
        inp.addEventListener('click', function (ev) { ev.stopPropagation(); });
        inp.addEventListener('input', function () {
          clearTimeout(noteTimers[rid]);
          noteTimers[rid] = setTimeout(commitNote, 250);
        });
        inp.addEventListener('blur', function () {
          clearTimeout(noteTimers[rid]);
          commitNote();
        });
      });

      // Per-card file / photo attachments with offline safety
      modalBody.querySelectorAll('[data-tx-file]').forEach(function (fileInp) {
        fileInp.addEventListener('click', function (ev) { ev.stopPropagation(); });
        fileInp.addEventListener('change', function () {
          var rid = fileInp.getAttribute('data-tx-file');
          var rec = findRecord(rid);
          var file = fileInp.files && fileInp.files[0];
          fileInp.value = '';
          if (!rec || !file) return;
          if (!Array.isArray(rec.attachments)) rec.attachments = [];

          var isImg = String(file.type || '').indexOf('image/') === 0;
          if (isImg) {
            compressImageAttachment(file, function (res) {
              if (!res.ok) { showToast(res.error || 'Could not attach image.', 'error'); return; }
              var item = {
                id: uid('att'),
                name: res.name,
                type: res.type,
                dataUrl: res.dataUrl,
                addedAt: new Date().toISOString()
              };
              rec.attachments.push(item);
              if (!saveState()) {
                rec.attachments.pop();
                return;
              }
              refreshCardChips(rec);
              showToast('Photo attached!', 'success');
            });
          } else {
            if (file.size > MAX_NON_IMAGE_ATTACHMENT_BYTES) {
              showToast('File too large (max 1.5 MB for offline storage).', 'error');
              return;
            }
            var reader = new FileReader();
            reader.onload = function (ev) {
              var item = {
                id: uid('att'),
                name: file.name || 'document',
                type: file.type || 'application/octet-stream',
                dataUrl: String(ev.target.result || ''),
                addedAt: new Date().toISOString()
              };
              rec.attachments.push(item);
              if (!saveState()) {
                rec.attachments.pop();
                return;
              }
              refreshCardChips(rec);
              showToast('File attached!', 'success');
            };
            reader.onerror = function () {
              showToast('Could not read file.', 'error');
            };
            reader.readAsDataURL(file);
          }
        });
      });

      // Delegated chip open & remove inside modalBody
      modalBody.addEventListener('click', function (ev) {
        var openBtn = ev.target.closest('[data-att-rec]');
        if (openBtn) {
          ev.stopPropagation();
          var rec = findRecord(openBtn.getAttribute('data-att-rec'));
          var attId = openBtn.getAttribute('data-att-id');
          if (!rec || !Array.isArray(rec.attachments)) return;
          var att = rec.attachments.find(function (x) { return x.id === attId; });
          if (att) openAttachmentLightboxModal(rec, att, cleanName);
          return;
        }
        var rmBtn = ev.target.closest('[data-att-rm-rec]');
        if (rmBtn) {
          ev.stopPropagation();
          var r2 = findRecord(rmBtn.getAttribute('data-att-rm-rec'));
          var rmId = rmBtn.getAttribute('data-att-rm-id');
          if (!r2 || !Array.isArray(r2.attachments)) return;
          r2.attachments = r2.attachments.filter(function (x) { return x.id !== rmId; });
          saveState();
          refreshCardChips(r2);
          showToast('Attachment removed.', 'warn');
        }
      });

      document.getElementById('cp-close').onclick = closeModal;
    });
  }

  function buildHistoryCustomersListHtml(range, custCat, showDel, searchText) {
    var customersList = getCustomersGrouped(range, custCat, showDel, searchText);
    if (customersList.length === 0) {
      return emptyStateHtml('history', 'No customer orders found', 'Try clearing dates or switching category.');
    }
    return '<div class="cust-list">' + customersList.map(function (c) {
      var hasBadges = (c.utang > 0) || (c.loaned > 0);
      return (
        '<button type="button" class="cust-list-row" data-open-cust-popup="' + esc(c.displayName) + '">' +
          '<div class="cust-list-left">' +
            '<div class="cust-list-title-row">' +
              '<span class="cust-list-name">' + esc(c.displayName) + '</span>' +
            '</div>' +
            '<div class="cust-list-meta">' +
              '<span>Last order: ' + esc(formatDateTime(c.lastTimestamp)) + '</span>' +
            '</div>' +
            (hasBadges
              ? '<div class="cust-badges-row">' +
                  (c.utang > 0 ? '<span class="status-pill pill-utang">Utang: ' + esc(money(c.utang)) + '</span>' : '') +
                  (c.loaned > 0 ? '<span class="status-pill pill-low">Loaned: ' + c.loaned + ' ' + (c.loaned === 1 ? 'tank' : 'tanks') + '</span>' : '') +
                '</div>'
              : '') +
          '</div>' +
        '</button>'
      );
    }).join('') + '</div>';
  }

  function buildHistoryOpsListHtml(range, opsCat, showDel, searchText) {
    var opsSearch = String(searchText || '').trim().toLowerCase();
    var opsList = state.records.filter(function (r) {
      if (!isOpsRecord(r)) return false;
      if (!recordInDateRange(r, range)) return false;
      if (!matchesOpsCategory(r, opsCat, showDel)) return false;
      if (opsSearch) {
        var text = [
          recordTitle(r),
          r.category || '',
          r.note || '',
          r.brand || '',
          (r.items || []).map(function (i) { return i.brand + ' ' + i.sizeKg + 'kg'; }).join(' ')
        ].join(' ').toLowerCase();
        if (text.indexOf(opsSearch) === -1) return false;
      }
      return true;
    }).sort(function (a, b) {
      return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    });

    var opsTotal = 0;
    opsList.forEach(function (r) {
      if (r.type === 'EXPENSE' && !r.deleted) opsTotal = round2(opsTotal + toNum(r.amount, 0));
    });

    var html = opsList.length === 0
      ? emptyStateHtml('history', 'No store records found', 'Expenses, refills, and repairs appear here.')
      : '<div class="ops-list">' + opsList.map(function (r) {
          var tagClass = r.type === 'EXPENSE' ? 'ops-type-expense' : (r.type === 'REFILL' ? 'ops-type-refill' : (r.type === 'REPAIR' ? 'ops-type-repair' : 'ops-type-stock'));
          var tagLabel = r.type === 'EXPENSE' ? 'EXPENSE' : (r.type === 'REFILL' ? 'REFILL' : (r.type === 'REPAIR' ? 'REPAIR' : 'STOCK'));
          var title = r.type === 'EXPENSE' ? (r.category || 'Store Expense') : recordTitle(r);
          var sub = '';
          var rightAmt = '';
          var rightClass = '';

          if (r.type === 'EXPENSE') {
            sub = r.note || 'Store expense';
            rightAmt = '-' + money(r.amount);
            rightClass = 'text-red';
          } else if (r.type === 'REFILL') {
            var totalQty = (r.items || []).reduce(function (s, it) { return s + toNum(it.qty, 0); }, 0);
            sub = (r.items || []).map(function (it) { return it.qty + '× ' + it.brand; }).join(', ');
            rightAmt = '+' + totalQty + ' Full';
            rightClass = 'text-green';
          } else if (r.type === 'REPAIR') {
            sub = r.qty + '× ' + r.brand + ' ' + sizeLabel(r.sizeKg);
            rightAmt = 'Damaged → Empty';
          } else if (r.type === 'STOCK_EDIT' && r.after) {
            sub = r.brand + ' ' + sizeLabel(r.sizeKg);
            rightAmt = 'F:' + r.after.full + ' E:' + r.after.empty;
          }

          return (
            '<button type="button" class="ops-list-row ' + (r.deleted ? 'deleted' : '') + '" data-open-ops-detail="' + esc(r.id) + '">' +
              '<div class="ops-list-left">' +
                '<div class="ops-list-title-row">' +
                  '<span class="ops-type-tag ' + tagClass + '">' + tagLabel + '</span>' +
                  '<span class="ops-list-title">' + esc(title) + '</span>' +
                  (r.deleted ? '<span class="status-pill pill-voided">VOIDED</span>' : '') +
                '</div>' +
                '<div class="ops-list-meta">' +
                  '<span>' + esc(formatDateTime(r.timestamp)) + '</span>' +
                  (sub ? '<span>· ' + esc(sub) + '</span>' : '') +
                '</div>' +
              '</div>' +
              '<div class="ops-list-right">' +
                '<span class="ops-list-amount ' + rightClass + '">' + esc(rightAmt) + '</span>' +
                '<span class="ops-list-sub">Details ›</span>' +
              '</div>' +
            '</button>'
          );
        }).join('') + '</div>';

    return { html: html, total: opsTotal };
  }

  function renderHistoryTab() {
    var section = ui.history.section === 'OPS' ? 'OPS' : 'CUSTOMERS';
    var range = getHistoryDateRange();
    var custCat = ui.history.customerCategory || 'ALL';
    var opsCat = ui.history.opsCategory || 'ALL';
    var showDel = Boolean(ui.history.showDeleted);

    // Tab counts respecting active Date range
    var custCountBadge = getCustomersGrouped(range, custCat, showDel, '').length;
    var opsCountBadge = state.records.filter(function (r) {
      return isOpsRecord(r) && recordInDateRange(r, range) && matchesOpsCategory(r, opsCat, showDel);
    }).length;

    var filterBarHtml =
      '<div class="card stack-sm">' +
        '<div class="form-grid-2">' +
          '<div class="field"><label for="hist-date-from">From Date</label><input id="hist-date-from" class="input" type="date" value="' + esc(ui.history.dateFrom) + '" /></div>' +
          '<div class="field"><label for="hist-date-to">To Date</label><input id="hist-date-to" class="input" type="date" value="' + esc(ui.history.dateTo) + '" /></div>' +
        '</div>' +
        '<div class="date-presets">' +
          '<button type="button" class="btn" data-hist-date-preset="today">Today</button>' +
          '<button type="button" class="btn" data-hist-date-preset="week">7 Days</button>' +
          '<button type="button" class="btn" data-hist-date-preset="month">This Month</button>' +
          (range.active ? '<button type="button" class="btn btn-danger-outline" data-hist-date-preset="clear">Clear Dates</button>' : '') +
        '</div>' +
        '<div class="hist-cat-row">' +
          (section === 'CUSTOMERS'
            ? '<div class="field"><label for="hist-cust-cat">Category</label><select id="hist-cust-cat" class="select">' + buildCustomerCategoryOptions(custCat) + '</select></div>'
            : '<div class="field"><label for="hist-ops-cat">Category</label><select id="hist-ops-cat" class="select">' + buildOpsCategoryOptions(opsCat) + '</select></div>' +
              '<button type="button" class="btn" id="hist-manage-cats" style="min-height:46px;">Manage Categories</button>'
          ) +
        '</div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">' +
          '<label style="display:flex;align-items:center;gap:8px;font-size:13px;color:#475569;cursor:pointer;"><input id="hist-show-del" type="checkbox" ' + (showDel ? 'checked' : '') + ' style="width:18px;height:18px;" /> Show voided records</label>' +
          (section === 'OPS'
            ? '<button type="button" class="btn btn-primary" id="hist-add-exp" style="min-height:40px;">+ Store Expense</button>'
            : '') +
        '</div>' +
      '</div>';

    var switcherHtml =
      '<div class="hist-switcher" role="tablist" aria-label="History sections">' +
        '<button type="button" role="tab" aria-selected="' + (section === 'CUSTOMERS' ? 'true' : 'false') + '" class="hist-switch-btn' + (section === 'CUSTOMERS' ? ' active' : '') + '" data-hist-section="CUSTOMERS">' +
          'Customers <span class="hist-switch-count">' + custCountBadge + '</span>' +
        '</button>' +
        '<button type="button" role="tab" aria-selected="' + (section === 'OPS' ? 'true' : 'false') + '" class="hist-switch-btn' + (section === 'OPS' ? ' active' : '') + '" data-hist-section="OPS">' +
          'Expenses &amp; Ops <span class="hist-switch-count">' + opsCountBadge + '</span>' +
        '</button>' +
      '</div>';

    var bodyHtml = '';
    if (section === 'CUSTOMERS') {
      bodyHtml =
        '<div class="card stack-sm">' +
          '<input id="hist-cust-search" class="input" value="' + esc(ui.history.customerSearch || '') + '" placeholder="Search customer name..." />' +
          '<div id="hist-cust-list-wrap">' + buildHistoryCustomersListHtml(range, custCat, showDel, ui.history.customerSearch) + '</div>' +
        '</div>';
    } else {
      var opsRes = buildHistoryOpsListHtml(range, opsCat, showDel, ui.history.search);
      bodyHtml =
        '<div class="card stack-sm">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
            '<input id="hist-search" class="input" style="flex:1 1 200px;" value="' + esc(ui.history.search) + '" placeholder="Search category, brand, note..." />' +
            '<span class="muted" id="hist-ops-exp-wrap"' + (opsRes.total > 0 ? '' : ' hidden') + '>Expenses: <strong class="mono text-red" id="hist-ops-exp-total">-' + esc(money(opsRes.total)) + '</strong></span>' +
          '</div>' +
          '<div id="hist-ops-list-wrap">' + opsRes.html + '</div>' +
        '</div>';
    }

    return '<div class="stack">' + filterBarHtml + switcherHtml + bodyHtml + '</div>';
  }

  function findRecord(id) {
    for (var i = 0; i < state.records.length; i++) {
      if (state.records[i].id === id) return state.records[i];
    }
    return null;
  }

  function openEditChoiceModal(rec) {
    openModal('Edit Record',
      '<div class="stack-sm">' +
        '<p class="muted">How would you like to edit <strong>' + esc(recordTitle(rec)) + '</strong>?</p>' +
        '<button type="button" class="choice-card" id="edit-opt-a"><strong>Option A: Update AND adjust Tank Stock & Profit numbers</strong><span class="muted">Reverses old quantities/amounts and applies your updated numbers.</span></button>' +
        '<button type="button" class="choice-card" id="edit-opt-b"><strong>Option B: Update record text only (keep stock & profit as is)</strong><span class="muted">Only updates name or optional note without changing counts or profit.</span></button>' +
      '</div>',
      function () {
        document.getElementById('edit-opt-b').onclick = function () { openEditTextOnlyModal(rec); };
        document.getElementById('edit-opt-a').onclick = function () { openEditWithNumbersModal(rec); };
      }
    );
  }

  function openEditTextOnlyModal(rec) {
    var hasFreeLoan = rec.type === 'SALE' && Array.isArray(rec.items) && rec.items.some(function (it) { return it.swapType === 'FREE_LOAN'; });
    var isLocked = (rec.type === 'SALE') && (rec.paymentMethod === 'Utang' || hasFreeLoan);

    openModal('Edit Text Only',
      '<div class="stack-sm">' +
        (isLocked
          ? '<div class="warn-box">Customer Name and Payment Method are locked for Utang/Loan receipts. Use <strong>Option A</strong> to change them.</div>'
          : '') +
        (rec.customerName !== undefined
          ? '<div class="field"><label>Customer Name' + (isLocked ? ' (Locked)' : '') + '</label><input id="et-cust" class="input" value="' + esc(rec.customerName) + '"' + (isLocked ? ' readonly disabled' : '') + ' /></div>'
          : '') +
        (rec.type === 'SALE'
          ? '<div class="field"><label>Payment Method' + (isLocked ? ' (Locked)' : '') + '</label><input id="et-pay" class="input" value="' + esc(rec.paymentMethod || '') + '" readonly disabled /></div>'
          : '') +
        '<div class="field"><label>Note (Optional)</label><textarea id="et-note" class="textarea">' + esc(rec.note || '') + '</textarea></div>' +
        '<button type="button" class="btn btn-primary btn-full" id="et-save">Save Text Changes</button>' +
      '</div>',
      function () {
        document.getElementById('et-save').onclick = function () {
          if (!isLocked) {
            var cEl = document.getElementById('et-cust');
            if (cEl) rec.customerName = cEl.value.trim();
          }
          rec.note = (document.getElementById('et-note').value || '').trim();
          saveState();
          closeModal();
          showToast('Record text updated (stock & profit unchanged).', 'success');
          renderApp();
        };
      }
    );
  }

  function openEditWithNumbersModal(rec) {
    if (rec.type === 'EXPENSE') {
      openModal('Edit Expense & Profit',
        '<div class="stack-sm">' +
          '<div class="field"><label>Category</label><select id="ee-cat" class="select">' + buildExpenseCategoryOptions(rec.category) + '</select></div>' +
          '<div class="field"><label>Amount</label><input id="ee-amt" class="input mono" type="number" min="0.01" step="0.01" value="' + esc(rec.amount) + '" /></div>' +
          '<div class="field"><label>Note (Optional)</label><input id="ee-note" class="input" value="' + esc(rec.note || '') + '" /></div>' +
          '<button type="button" class="btn btn-primary btn-full" id="ee-save">Save & Update Profit</button>' +
        '</div>',
        function () {
          document.getElementById('ee-save').onclick = function () {
            var amt = round2(toNum(document.getElementById('ee-amt').value, 0));
            if (amt <= 0) { showToast('Enter an amount greater than 0.', 'error'); return; }
            rec.category = document.getElementById('ee-cat').value;
            rec.amount = amt;
            rec.note = (document.getElementById('ee-note').value || '').trim();
            saveState();
            closeModal();
            showToast('Expense & profit updated.', 'success');
            renderApp();
          };
        }
      );
      return;
    }

    if (rec.type === 'SALE') {
      var itemsHtml = rec.items.map(function (it, idx) {
        return '<div class="price-row"><strong>' + esc(it.brand + ' ' + sizeLabel(it.sizeKg)) + '</strong><div class="form-grid-2"><div class="field"><label>Qty</label><input class="input mono esale-q" type="number" min="1" data-idx="' + idx + '" value="' + it.qty + '" /></div><div class="field"><label>Price / tank</label><input class="input mono esale-p" type="number" min="0" step="1" data-idx="' + idx + '" value="' + it.unitPrice + '" /></div></div></div>';
      }).join('');

      openModal('Edit Sale, Stock & Profit',
        '<div class="stack-sm">' + itemsHtml +
          '<div class="form-grid-2"><div class="field"><label>Customer Name</label><input id="esale-cust" class="input" value="' + esc(rec.customerName || '') + '" /></div><div class="field"><label>Payment Method</label><select id="esale-pay" class="select">' + state.settings.paymentMethods.map(function (m) { return '<option value="' + esc(m) + '" ' + (m === rec.paymentMethod ? 'selected' : '') + '>' + esc(m) + '</option>'; }).join('') + '</select></div></div>' +
          '<div class="field"><label>Note (Optional)</label><input id="esale-note" class="input" value="' + esc(rec.note || '') + '" /></div>' +
          '<button type="button" class="btn btn-primary btn-full" id="esale-save">Save & Adjust Stock / Profit</button>' +
        '</div>',
        function () {
          document.getElementById('esale-save').onclick = function () {
            var nextCustRaw = document.getElementById('esale-cust').value.trim();
            var nextPay = document.getElementById('esale-pay').value;
            var hasLoanItem = rec.items.some(function (it) { return it.swapType === 'FREE_LOAN'; });
            if ((nextPay === 'Utang' || hasLoanItem) && isWalkInName(nextCustRaw)) {
              showToast('Enter a real Customer Name to save as Utang or Free Loan.', 'error');
              return;
            }
            var prevSnapshot = JSON.stringify(state);
            reverseSaleEffects(rec);
            var updatedItems = rec.items.map(function (it) { return Object.assign({}, it); });
            document.querySelectorAll('.esale-q').forEach(function (inp) {
              updatedItems[Number(inp.getAttribute('data-idx'))].qty = Math.max(1, Math.floor(toNum(inp.value, 1)));
            });
            document.querySelectorAll('.esale-p').forEach(function (inp) {
              updatedItems[Number(inp.getAttribute('data-idx'))].unitPrice = Math.max(0, round2(toNum(inp.value, 0)));
            });
            var totalS = 0, totalP = 0, totalG = 0;
            updatedItems.forEach(function (it) {
              it.lineSales = round2(it.unitPrice * it.qty);
              it.linePuhunan = round2(it.unitCost * it.qty);
              it.lineProfit = round2(it.lineSales - it.linePuhunan);
              totalS += it.lineSales; totalP += it.linePuhunan; totalG += it.lineProfit;
            });
            var isCashNext = nextPay === 'Cash';
            var nextCash = isCashNext ? Math.max(round2(totalS), toNum(rec.cashReceived, round2(totalS))) : round2(totalS);
            var nextChange = isCashNext ? round2(nextCash - round2(totalS)) : 0;
            var candidate = Object.assign({}, rec, {
              items: updatedItems,
              totalSales: round2(totalS),
              totalPuhunan: round2(totalP),
              grossProfit: round2(totalG),
              customerName: nextCustRaw || 'Walk-in Customer',
              paymentMethod: nextPay,
              note: (document.getElementById('esale-note').value || '').trim(),
              cashReceived: nextCash,
              changeDue: nextChange,
              sukli: nextChange
            });
            var res = applySaleEffects(candidate);
            if (!res.ok) {
              state = JSON.parse(prevSnapshot);
              rec = findRecord(candidate.id) || rec;
              showToast(res.error, 'error');
              return;
            }
            Object.assign(rec, candidate);
            autoSaveContact(rec.customerName, rec.customerPhone, rec.items[0].priceType);
            saveState();
            closeModal();
            showToast('Sale, stock & profit updated!', 'success');
            renderApp();
          };
        }
      );
      return;
    }

    if (rec.type === 'UTANG_PAYMENT') {
      openModal('Edit Utang Payment',
        '<div class="stack-sm">' +
          '<div class="field"><label>Amount Paid</label><input id="eup-amt" class="input mono" type="number" min="0.01" step="0.01" value="' + esc(rec.amount) + '" /></div>' +
          '<div class="field"><label>Note (Optional)</label><input id="eup-note" class="input" value="' + esc(rec.note || '') + '" /></div>' +
          '<button type="button" class="btn btn-primary btn-full" id="eup-save">Save & Update Balance</button>' +
        '</div>',
        function () {
          document.getElementById('eup-save').onclick = function () {
            var newAmt = round2(toNum(document.getElementById('eup-amt').value, 0));
            if (newAmt <= 0) { showToast('Enter an amount greater than 0.', 'error'); return; }
            adjustUtangBalance(rec.customerName, -round2(newAmt - rec.amount));
            rec.amount = newAmt;
            rec.note = (document.getElementById('eup-note').value || '').trim();
            saveState();
            closeModal();
            showToast('Utang payment updated.', 'success');
            renderApp();
          };
        }
      );
      return;
    }
    openEditTextOnlyModal(rec);
  }

  function openDeleteChoiceModal(rec) {
    var linkedHint = (rec.type === 'REFILL' || isPlantaRefillExpense(rec))
      ? ' Reverses refill tank counts (-Full, +Empty) and voids the linked refill/expense entry.'
      : ' Reverses stock, loans, Utang, and removes this amount from Profit.';
    openModal('Delete Record',
      '<div class="stack-sm">' +
        '<p class="muted">How would you like to delete <strong>' + esc(recordTitle(rec)) + '</strong>?</p>' +
        '<button type="button" class="choice-card danger" id="del-opt-a"><strong>Option A: Delete AND adjust Tank Stock & Profit numbers</strong><span class="muted">' + linkedHint + '</span></button>' +
        '<button type="button" class="choice-card" id="del-opt-b"><strong>Option B: Delete record text only (keep stock & profit as is)</strong><span class="muted">Hides this record from History while leaving Tank Stock & Profit unchanged.</span></button>' +
      '</div>',
      function () {
        document.getElementById('del-opt-a').onclick = function () {
          if (rec.type === 'SALE') reverseSaleEffects(rec);
          else if (rec.type === 'REFILL') {
            (rec.items || []).forEach(function (it) {
              var t = findTank(it.tankId);
              if (t) { t.fullQty = Math.max(0, t.fullQty - it.qty); t.emptyQty += it.qty; }
            });
            if (rec.linkedExpenseId) {
              var linkedExp = findRecord(rec.linkedExpenseId);
              if (linkedExp) { linkedExp.deleted = true; linkedExp.keepNumbers = false; }
            }
          } else if (isPlantaRefillExpense(rec)) {
            var refillItems = Array.isArray(rec.items) ? rec.items : [];
            if (refillItems.length === 0 && rec.linkedRefillId) {
              var lr = findRecord(rec.linkedRefillId);
              if (lr && Array.isArray(lr.items)) refillItems = lr.items;
            }
            refillItems.forEach(function (it) {
              var t = findTank(it.tankId);
              if (t) { t.fullQty = Math.max(0, t.fullQty - it.qty); t.emptyQty += it.qty; }
            });
            if (rec.linkedRefillId) {
              var linkedRef = findRecord(rec.linkedRefillId);
              if (linkedRef) { linkedRef.deleted = true; linkedRef.keepNumbers = false; }
            }
          } else if (rec.type === 'RETURN') {
            var rt = findTank(rec.tankId);
            if (rt) {
              if (rec.returnCondition === 'FULL') {
                rt.fullQty = Math.max(0, rt.fullQty - rec.qty);
              } else {
                rt.emptyQty = Math.max(0, rt.emptyQty - rec.qty);
              }
              rt.loanedQty += rec.qty;
              addLoanEntry(rec.customerName, '', rt, rec.qty);
            }
          } else if (rec.type === 'UTANG_PAYMENT') {
            adjustUtangBalance(rec.customerName, rec.amount);
          } else if (rec.type === 'REPAIR') {
            var rpt = findTank(rec.tankId);
            if (rpt) { rpt.emptyQty = Math.max(0, rpt.emptyQty - rec.qty); rpt.damagedQty += rec.qty; }
          }
          rec.deleted = true; rec.keepNumbers = false;
          saveState(); closeModal();
          updateHeaderSalesPill();
          showToast('Record deleted and stock/profit adjusted.', 'warn');
          renderApp();
        };
        document.getElementById('del-opt-b').onclick = function () {
          rec.deleted = true; rec.keepNumbers = true;
          saveState(); closeModal();
          updateHeaderSalesPill();
          showToast('Record text deleted (stock & profit kept as is).', 'warn');
          renderApp();
        };
      }
    );
  }

  function bindHistoryEvents() {
    var dfEl = document.getElementById('hist-date-from');
    var dtEl = document.getElementById('hist-date-to');
    if (dfEl) dfEl.onchange = function () { ui.history.dateFrom = dfEl.value; renderApp(); };
    if (dtEl) dtEl.onchange = function () { ui.history.dateTo = dtEl.value; renderApp(); };

    document.querySelectorAll('[data-hist-date-preset]').forEach(function (btn) {
      btn.onclick = function () {
        var preset = btn.getAttribute('data-hist-date-preset');
        var today = new Date();
        today.setHours(0, 0, 0, 0);
        function fmt(dt) {
          return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
        }
        if (preset === 'today') {
          ui.history.dateFrom = fmt(today);
          ui.history.dateTo = fmt(today);
        } else if (preset === 'week') {
          var ws = new Date(today);
          ws.setDate(ws.getDate() - 6);
          ui.history.dateFrom = fmt(ws);
          ui.history.dateTo = fmt(today);
        } else if (preset === 'month') {
          var ms = new Date(today.getFullYear(), today.getMonth(), 1);
          ui.history.dateFrom = fmt(ms);
          ui.history.dateTo = fmt(today);
        } else {
          ui.history.dateFrom = '';
          ui.history.dateTo = '';
        }
        renderApp();
      };
    });

    var custCatEl = document.getElementById('hist-cust-cat');
    if (custCatEl) custCatEl.onchange = function () {
      ui.history.customerCategory = custCatEl.value;
      renderApp();
    };
    var opsCatEl = document.getElementById('hist-ops-cat');
    if (opsCatEl) opsCatEl.onchange = function () {
      ui.history.opsCategory = opsCatEl.value;
      renderApp();
    };
    var mgCatsBtn = document.getElementById('hist-manage-cats');
    if (mgCatsBtn) mgCatsBtn.onclick = function () { openManageCategoriesModal(null); };

    var sd = document.getElementById('hist-show-del');
    if (sd) sd.onchange = function () { ui.history.showDeleted = sd.checked; renderApp(); };
    var ae = document.getElementById('hist-add-exp');
    if (ae) ae.onclick = function () { openExpenseModal(null); };
    // Switcher, search inputs (debounced), customer popup rows, and ops detail rows
    // are handled via single delegated listeners on #app.
  }

  /* ---------- TAB 4: Loans & Utang ---------- */

  function renderLoansTab() {
    var activeLoans = state.loans.filter(function (l) { return l.qtyLoaned > 0; });
    var activeUtangs = state.utangs.filter(function (u) { return u.balance > 0; });
    var totalLoaned = activeLoans.reduce(function (s, l) { return s + l.qtyLoaned; }, 0);
    var totalUtang = activeUtangs.reduce(function (s, u) { return s + u.balance; }, 0);

    var loansHtml = activeLoans.length === 0
      ? emptyStateHtml('tank', 'No loaned tanks', 'Free loans appear here automatically.')
      : '<div class="grid-2">' + activeLoans.map(function (l) {
          return (
            '<div class="card stack-sm">' +
              '<div class="history-top">' +
                '<div><button type="button" class="customer-link" data-jump-hist="' + esc(l.customerName) + '">' + esc(l.customerName) + '</button><div class="muted" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:3px;">' + brandChipHtml(l.brand) + esc(sizeLabel(l.sizeKg)) + (l.phone ? ' · ' + esc(l.phone) : '') + '</div></div>' +
                '<span class="status-pill pill-low">' + l.qtyLoaned + ' LOANED</span>' +
              '</div>' +
              '<div class="btn-row">' +
                '<button type="button" class="btn btn-green btn-grow" data-return-one="' + esc(l.id) + '" data-return-cond="EMPTY">Returned Empty</button>' +
                '<button type="button" class="btn btn-grow" data-return-one="' + esc(l.id) + '" data-return-cond="FULL">Returned Unused</button>' +
              '</div>' +
              (l.qtyLoaned > 1
                ? '<div class="btn-row">' +
                    '<button type="button" class="btn btn-grow" style="min-height:38px;font-size:12.5px;" data-return-all="' + esc(l.id) + '" data-return-cond="EMPTY">All ' + l.qtyLoaned + ' Empty</button>' +
                    '<button type="button" class="btn btn-grow" style="min-height:38px;font-size:12.5px;" data-return-all="' + esc(l.id) + '" data-return-cond="FULL">All ' + l.qtyLoaned + ' Unused</button>' +
                  '</div>'
                : '') +
            '</div>'
          );
        }).join('') + '</div>';

    var utangsHtml = activeUtangs.length === 0
      ? emptyStateHtml('wallet', 'No unpaid Utang', 'Sales marked Utang appear here.')
      : '<div class="grid-2">' + activeUtangs.map(function (u) {
          return (
            '<div class="card stack-sm">' +
              '<div class="history-top">' +
                '<div><div class="history-title-row"><button type="button" class="customer-link" data-jump-hist="' + esc(u.customerName) + '">' + esc(u.customerName) + '</button><span class="status-pill pill-utang">UTANG</span></div>' + (u.phone ? '<div class="muted">' + esc(u.phone) + '</div>' : '') + '</div>' +
                '<strong class="mono text-red" style="font-size:20px;">' + esc(money(u.balance)) + '</strong>' +
              '</div>' +
              '<button type="button" class="btn btn-primary btn-full" data-pay-utang="' + esc(u.id) + '">Record Payment</button>' +
            '</div>'
          );
        }).join('') + '</div>';

    return (
      '<div class="stack">' +
        '<div class="grid-2">' +
          '<div class="kpi-card"><div class="kpi-label">Total Loaned Tanks</div><div class="kpi-value text-amber">' + totalLoaned + '</div><div class="kpi-sub">₱0 deposit tracked</div></div>' +
          '<div class="kpi-card"><div class="kpi-label">Total Unpaid Utang</div><div class="kpi-value text-red">' + esc(money(totalUtang)) + '</div><div class="kpi-sub">Unpaid gas bills</div></div>' +
        '</div>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-grow" id="add-manual-loan-btn">+ Add Loaned Tank</button>' +
          '<button type="button" class="btn btn-grow" id="add-manual-utang-btn">+ Add Utang</button>' +
        '</div>' +
        '<h2 class="section-heading">Loaned Tanks (₱0 Deposit)</h2>' + loansHtml +
        '<h2 class="section-heading" style="margin-top:8px;">Customer Utang (Unpaid Gas Bills)</h2>' + utangsHtml +
      '</div>'
    );
  }

  function processLoanReturn(loanId, qty, condition) {
    var cond = condition === 'FULL' ? 'FULL' : 'EMPTY';
    var l = state.loans.find(function (x) { return x.id === loanId; });
    if (!l || l.qtyLoaned < qty) return;
    l.qtyLoaned -= qty;
    l.lastUpdated = new Date().toISOString();
    var t = findTank(l.tankId);
    if (t) {
      t.loanedQty = Math.max(0, t.loanedQty - qty);
      if (cond === 'FULL') {
        t.fullQty += qty;
      } else {
        t.emptyQty += qty;
      }
    }
    var condWord = cond === 'FULL' ? 'unused' : 'empty';
    state.records.unshift({
      id: uid('ret'),
      type: 'RETURN',
      timestamp: new Date().toISOString(),
      tankId: l.tankId,
      brand: l.brand,
      sizeKg: l.sizeKg,
      qty: qty,
      returnCondition: cond,
      customerName: l.customerName,
      note: cond === 'FULL' ? 'Returned unused tank (+Full)' : 'Returned empty tank (+Empty)',
      deleted: false,
      keepNumbers: false
    });
    saveState();
    showToast(l.customerName + ' returned ' + qty + ' ' + condWord + ' ' + l.brand + ' tank(s).', 'success');
    renderApp();
  }

  function bindLoansEvents() {
    // [data-jump-hist], [data-return-one], [data-return-all] are delegated on #app.
    document.querySelectorAll('[data-pay-utang]').forEach(function (btn) {
      btn.onclick = function () {
        var u = state.utangs.find(function (x) { return x.id === btn.getAttribute('data-pay-utang'); });
        if (!u) return;
        var payMethods = state.settings.paymentMethods.filter(function (m) { return m !== 'Utang'; });
        openModal('Record Utang Payment',
          '<div class="stack-sm">' +
            '<p class="muted">' + esc(u.customerName) + ' owes <strong class="text-red mono">' + esc(money(u.balance)) + '</strong>. Paying updates Cash Collected without double-counting gas profit.</p>' +
            '<div class="field"><label>Amount Paid</label><input id="pu-amt" class="input mono" type="number" min="0.01" step="0.01" max="' + u.balance + '" value="' + u.balance + '" /></div>' +
            '<div class="field"><label>Paid With</label><select id="pu-method" class="select">' + (payMethods.length ? payMethods : ['Cash']).map(function (m) { return '<option value="' + esc(m) + '">' + esc(m) + '</option>'; }).join('') + '</select></div>' +
            '<div class="field"><label>Note (Optional)</label><input id="pu-note" class="input" placeholder="Optional note" /></div>' +
            '<button type="button" class="btn btn-green btn-full" id="pu-save">Save Payment</button>' +
          '</div>',
          function () {
            document.getElementById('pu-save').onclick = function () {
              var amt = round2(toNum(document.getElementById('pu-amt').value, 0));
              if (amt <= 0 || amt > u.balance) { showToast('Enter a valid amount up to ' + money(u.balance) + '.', 'error'); return; }
              u.balance = Math.max(0, round2(u.balance - amt));
              u.lastUpdated = new Date().toISOString();
              state.records.unshift({
                id: uid('up'), type: 'UTANG_PAYMENT', timestamp: new Date().toISOString(),
                customerName: u.customerName, amount: amt, paymentMethod: document.getElementById('pu-method').value,
                note: (document.getElementById('pu-note').value || '').trim(), deleted: false, keepNumbers: false
              });
              saveState(); closeModal();
              updateHeaderSalesPill();
              showToast('Payment saved! Remaining: ' + money(u.balance), 'success');
              renderApp();
            };
          }
        );
      };
    });

    function buildContactChipsHtml(filterText, activeName) {
      if (state.contacts.length === 0) {
        return '<div class="muted" style="font-size:12px;">No saved contacts yet — new names save automatically.</div>';
      }
      var q = String(filterText || '').trim().toLowerCase();
      var activeNorm = String(activeName || '').trim().toLowerCase();
      var matches = state.contacts.filter(function (c) {
        if (!q) return true;
        return [c.name, c.phone || ''].join(' ').toLowerCase().indexOf(q) !== -1;
      }).sort(function (a, b) { return a.name.localeCompare(b.name); });
      if (matches.length === 0) {
        return '<div class="muted" style="font-size:12px;">No match — new name will save to Contacts.</div>';
      }
      return (
        '<div class="contact-chips-label">Saved Contacts</div>' +
        '<div class="contact-chips-scroll">' +
          matches.map(function (c) {
            var isAct = activeNorm && c.name.trim().toLowerCase() === activeNorm;
            return (
              '<button type="button" class="contact-chip' + (isAct ? ' active' : '') + '" data-chip-name="' + esc(c.name) + '" data-chip-phone="' + esc(c.phone || '') + '">' +
                '<span>' + esc(c.name) + '</span>' +
                (c.phone ? '<span class="contact-chip-phone">' + esc(c.phone) + '</span>' : '') +
              '</button>'
            );
          }).join('') +
        '</div>'
      );
    }

    function wireContactChips(custId, phoneId, wrapId) {
      var custEl = document.getElementById(custId);
      var phoneEl = document.getElementById(phoneId);
      var wrapEl = document.getElementById(wrapId);
      if (!custEl || !wrapEl) return;
      wrapEl.innerHTML = buildContactChipsHtml(custEl.value, custEl.value);
      custEl.addEventListener('input', function () {
        wrapEl.innerHTML = buildContactChipsHtml(custEl.value, custEl.value);
      });
      wrapEl.addEventListener('click', function (e) {
        var chip = e.target && e.target.closest ? e.target.closest('[data-chip-name]') : null;
        if (!chip) return;
        var cname = chip.getAttribute('data-chip-name') || '';
        var cphone = chip.getAttribute('data-chip-phone') || '';
        custEl.value = cname;
        if (phoneEl) phoneEl.value = cphone;
        wrapEl.querySelectorAll('.contact-chip').forEach(function (b) {
          b.classList.toggle('active', b === chip);
        });
      });
    }

    var mlBtn = document.getElementById('add-manual-loan-btn');
    if (mlBtn) mlBtn.onclick = function () {
      if (state.tanks.length === 0) { showToast('Add a tank first in Settings.', 'error'); return; }
      openModal('Add Loaned Tank (₱0 Deposit)',
        '<div class="stack-sm">' +
          '<p class="muted">Deducts from <strong>Full</strong> stock and adds to <strong>Loaned</strong> so total tanks stay balanced.</p>' +
          '<div class="field"><label for="ml-cust">Customer Name</label><input id="ml-cust" class="input" autocomplete="off" placeholder="e.g., Ate Marites" /></div>' +
          '<div class="contact-chips-wrap" id="ml-contact-chips"></div>' +
          '<div class="field"><label for="ml-phone">Phone (Optional)</label><input id="ml-phone" class="input" placeholder="09xx-..." /></div>' +
          '<div class="form-grid-2"><div class="field"><label>Brand & Size</label><select id="ml-tank" class="select">' + state.tanks.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.brand + ' ' + sizeLabel(t.sizeKg)) + ' (Full: ' + t.fullQty + ')</option>'; }).join('') + '</select></div><div class="field"><label>Qty Loaned</label><input id="ml-qty" class="input mono" type="number" min="1" value="1" /></div></div>' +
          '<button type="button" class="btn btn-primary btn-full" id="ml-save">Save Loaned Tank</button>' +
        '</div>',
        function () {
          wireContactChips('ml-cust', 'ml-phone', 'ml-contact-chips');
          document.getElementById('ml-save').onclick = function () {
            var cname = document.getElementById('ml-cust').value.trim();
            var cphone = document.getElementById('ml-phone').value.trim();
            var t = findTank(document.getElementById('ml-tank').value);
            var qty = Math.max(1, Math.floor(toNum(document.getElementById('ml-qty').value, 1)));
            if (!cname || !t) { showToast('Enter customer name.', 'error'); return; }
            if (isWalkInName(cname)) { showToast('Enter a real Customer Name to track a loaned tank.', 'error'); return; }
            if (t.fullQty < qty) {
              showToast('Not enough Full stock for ' + t.brand + ' ' + sizeLabel(t.sizeKg) + ' (only ' + t.fullQty + ' Full left).', 'error');
              return;
            }
            t.fullQty -= qty;
            t.loanedQty += qty;
            addLoanEntry(cname, cphone, t, qty);
            autoSaveContact(cname, cphone, 'CONSUMER');
            saveState(); closeModal();
            showToast('Loaned ' + qty + '× ' + t.brand + ' (-Full, +Loaned).', 'success');
            renderApp();
          };
        }
      );
    };

    var muBtn = document.getElementById('add-manual-utang-btn');
    if (muBtn) muBtn.onclick = function () {
      openModal('Add Customer Utang',
        '<div class="stack-sm">' +
          '<div class="field"><label for="mu-cust">Customer Name</label><input id="mu-cust" class="input" autocomplete="off" placeholder="e.g., Kuya Boy" /></div>' +
          '<div class="contact-chips-wrap" id="mu-contact-chips"></div>' +
          '<div class="field"><label for="mu-phone">Phone (Optional)</label><input id="mu-phone" class="input" placeholder="09xx-..." /></div>' +
          '<div class="field"><label for="mu-amt">Unpaid Amount</label><input id="mu-amt" class="input mono" type="number" min="1" step="0.01" /></div>' +
          '<button type="button" class="btn btn-primary btn-full" id="mu-save">Save Utang</button>' +
        '</div>',
        function () {
          wireContactChips('mu-cust', 'mu-phone', 'mu-contact-chips');
          document.getElementById('mu-save').onclick = function () {
            var cname = document.getElementById('mu-cust').value.trim();
            var cphone = document.getElementById('mu-phone').value.trim();
            var amt = round2(toNum(document.getElementById('mu-amt').value, 0));
            if (!cname || amt <= 0) { showToast('Enter customer name and amount.', 'error'); return; }
            addUtangBalance(cname, cphone, amt);
            autoSaveContact(cname, cphone, 'CONSUMER');
            saveState(); closeModal(); showToast('Utang added.', 'success'); renderApp();
          };
        }
      );
    };
  }

  /* ---------- TAB 5: Contacts Directory (Auto-saved + Manual Add/Edit + History Lookup) ---------- */

  function buildContactsListHtml(searchText) {
    var q = String(searchText || '').trim().toLowerCase();
    var list = state.contacts.filter(function (c) {
      if (!q) return true;
      return [c.name, c.phone || '', c.address || '', c.note || ''].join(' ').toLowerCase().indexOf(q) !== -1;
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });

    if (list.length === 0) {
      return emptyStateHtml('contacts', 'No saved contacts', 'New customer names save automatically.');
    }
    return '<div class="grid-2">' + list.map(function (c) {
      var cs = getCustomerSummary(c.name);
      return (
        '<div class="card stack-sm">' +
          '<div class="history-top">' +
            '<div>' +
              '<strong style="font-size:16px;">' + esc(c.name) + '</strong>' +
              '<div class="muted">' + esc([c.phone, c.address].filter(Boolean).join(' · ') || 'No phone/address yet') + '</div>' +
            '</div>' +
            '<span class="inline-badge ' + (c.defaultPriceType === 'RETAILER' ? 'badge-total' : (c.defaultPriceType === 'SPECIAL' ? 'badge-loan' : 'badge-full')) + '">' + (c.defaultPriceType === 'RETAILER' ? 'Retailer' : (c.defaultPriceType === 'SPECIAL' ? 'Special' : 'Economic')) + '</span>' +
          '</div>' +
          (c.note ? '<p class="muted">Note: ' + esc(c.note) + '</p>' : '') +
          '<div class="muted mono" style="border-top:1px solid var(--bg);padding-top:8px;">' +
            cs.orders + ' order(s) · Spent ' + esc(money(cs.spent)) +
            (cs.loaned > 0 ? ' · <strong class="text-amber">' + cs.loaned + ' Loaned</strong>' : '') +
            (cs.utang > 0 ? ' · <strong class="text-red">Utang ' + esc(money(cs.utang)) + '</strong>' : '') +
          '</div>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-primary btn-grow" data-ct-sell="' + esc(c.id) + '">New Sale</button>' +
            '<button type="button" class="btn btn-grow" data-ct-hist="' + esc(c.name) + '">View History</button>' +
            '<button type="button" class="btn" data-ct-edit="' + esc(c.id) + '">Edit</button>' +
            '<button type="button" class="btn btn-danger-outline" data-ct-del="' + esc(c.id) + '">Delete</button>' +
          '</div>' +
        '</div>'
      );
    }).join('') + '</div>';
  }

  function renderContactsTab() {
    return (
      '<div class="stack">' +
        '<div class="card stack-sm">' +
          '<div class="history-top">' +
            '<div><h2 class="card-title">Customer Contacts (' + state.contacts.length + ')</h2><p class="card-subtitle">Tap <strong>New Sale</strong> to pre-fill Quick POS, or <strong>View History</strong> to see every order.</p></div>' +
            '<button type="button" class="btn btn-primary" id="add-contact-btn">+ Add Contact</button>' +
          '</div>' +
          '<input id="contact-search" class="input" value="' + esc(ui.contacts.search) + '" placeholder="Search name, phone, address, note..." />' +
        '</div>' +
        '<div id="contacts-list-wrap">' + buildContactsListHtml(ui.contacts.search) + '</div>' +
      '</div>'
    );
  }

  function openContactModal(existing) {
    var isEdit = Boolean(existing);
    var c = existing || { name: '', phone: '', address: '', note: '', defaultPriceType: 'CONSUMER' };
    openModal(isEdit ? 'Edit Contact' : 'Add Contact',
      '<div class="stack-sm">' +
        '<div class="field"><label>Customer Name</label><input id="cm-name" class="input" value="' + esc(c.name) + '" placeholder="e.g., Ate Marites" /></div>' +
        '<div class="field"><label>Phone (Optional)</label><input id="cm-phone" class="input" value="' + esc(c.phone) + '" placeholder="09xx-..." /></div>' +
        '<div class="field"><label>Address / Landmark (Optional)</label><input id="cm-addr" class="input" value="' + esc(c.address) + '" placeholder="Street / Barangay" /></div>' +
        '<div class="field"><label>Default Price Type</label><select id="cm-tier" class="select">' +
          '<option value="CONSUMER" ' + (c.defaultPriceType !== 'RETAILER' && c.defaultPriceType !== 'SPECIAL' ? 'selected' : '') + '>Economic Consumer</option>' +
          '<option value="RETAILER" ' + (c.defaultPriceType === 'RETAILER' ? 'selected' : '') + '>Retailer / Business</option>' +
          '<option value="SPECIAL" ' + (c.defaultPriceType === 'SPECIAL' ? 'selected' : '') + '>Special Price</option>' +
        '</select></div>' +
        '<div class="field"><label>Note (Optional)</label><input id="cm-note" class="input" value="' + esc(c.note) + '" placeholder="Optional note" /></div>' +
        '<button type="button" class="btn btn-primary btn-full" id="cm-save">' + (isEdit ? 'Save Changes' : 'Save Contact') + '</button>' +
      '</div>',
      function () {
        document.getElementById('cm-save').onclick = function () {
          var name = document.getElementById('cm-name').value.trim();
          if (!name) { showToast('Enter a customer name.', 'error'); return; }
          var phone = document.getElementById('cm-phone').value.trim();
          var address = document.getElementById('cm-addr').value.trim();
          var defaultPriceType = document.getElementById('cm-tier').value;
          var note = document.getElementById('cm-note').value.trim();
          if (isEdit) {
            var oldName = existing.name;
            var oldNorm = String(oldName || '').trim().toLowerCase();
            var newNorm = name.toLowerCase();
            existing.name = name;
            existing.phone = phone;
            existing.address = address;
            existing.defaultPriceType = defaultPriceType;
            existing.note = note;

            // Cascade rename across records, utangs, and loans so balances stay linked
            if (oldNorm && oldNorm !== newNorm) {
              state.records.forEach(function (r) {
                if (r.customerName && r.customerName.trim().toLowerCase() === oldNorm) {
                  r.customerName = name;
                  if (phone && r.type === 'SALE') r.customerPhone = phone;
                }
              });

              var mergedUtangs = [];
              var utangByNorm = {};
              state.utangs.forEach(function (u) {
                var key = String(u.customerName || '').trim().toLowerCase();
                if (key === oldNorm) {
                  u.customerName = name;
                  if (phone) u.phone = phone;
                  key = newNorm;
                }
                if (utangByNorm[key]) {
                  utangByNorm[key].balance = round2(utangByNorm[key].balance + toNum(u.balance, 0));
                  utangByNorm[key].lastUpdated = new Date().toISOString();
                  if (u.phone && !utangByNorm[key].phone) utangByNorm[key].phone = u.phone;
                } else {
                  utangByNorm[key] = u;
                  mergedUtangs.push(u);
                }
              });
              state.utangs = mergedUtangs;

              var mergedLoans = [];
              var loanByKey = {};
              state.loans.forEach(function (l) {
                var cnameNorm = String(l.customerName || '').trim().toLowerCase();
                if (cnameNorm === oldNorm) {
                  l.customerName = name;
                  if (phone) l.phone = phone;
                  cnameNorm = newNorm;
                }
                var lkey = cnameNorm + '|' + l.tankId;
                if (loanByKey[lkey]) {
                  loanByKey[lkey].qtyLoaned += Math.max(0, toNum(l.qtyLoaned, 0));
                  loanByKey[lkey].lastUpdated = new Date().toISOString();
                  if (l.phone && !loanByKey[lkey].phone) loanByKey[lkey].phone = l.phone;
                } else {
                  loanByKey[lkey] = l;
                  mergedLoans.push(l);
                }
              });
              state.loans = mergedLoans;

              if (ui.history.customerFilter !== 'ALL' && ui.history.customerFilter.trim().toLowerCase() === oldNorm) {
                ui.history.customerFilter = name;
              }
              if (ui.history.popupCustomer && ui.history.popupCustomer.trim().toLowerCase() === oldNorm) {
                ui.history.popupCustomer = name;
              }
              if (ui.pos.selectedContactId === existing.id) {
                ui.pos.customerName = name;
                ui.pos.customerPhone = phone;
              }
            }
          } else {
            state.contacts.unshift({
              id: uid('cust'),
              name: name,
              phone: phone,
              address: address,
              defaultPriceType: defaultPriceType,
              note: note,
              createdAt: new Date().toISOString()
            });
          }
          saveState(); closeModal();
          showToast(isEdit ? 'Contact & linked records updated.' : 'Contact saved!', 'success');
          renderApp();
        };
      }
    );
  }

  function bindContactsEvents() {
    var addBtn = document.getElementById('add-contact-btn');
    if (addBtn) addBtn.onclick = function () { openContactModal(null); };
    // #contact-search (debounced), [data-ct-sell], [data-ct-hist], [data-ct-edit],
    // and [data-ct-del] are handled via single delegated listeners on #app.
  }

  /* ---------- TAB 6: Settings & Backup (Per-Brand Editor + Damaged/Fixed) ---------- */

  function renderSettingsTab() {
    var brandCardsHtml = state.tanks.map(function (t) {
      var puh = getPuhunan(t);
      return (
        '<div class="price-row">' +
          '<div class="price-row-head">' +
            '<div class="tank-card-title-row">' + brandChipHtml(t.brand) + '<strong>' + esc(t.brand) + ' ' + esc(sizeLabel(t.sizeKg)) + '</strong></div>' +
            '<span class="muted mono">Total:' + getTankTotal(t) + ' · E:' + t.emptyQty + ' · L:' + t.loanedQty + ' · F:' + t.fullQty + (t.damagedQty > 0 ? ' · Dmg:' + t.damagedQty : '') + '</span>' +
          '</div>' +
          '<div class="muted mono">Angkat: ' + esc(money(t.angkatPerKg)) + '/kg · Weight: ' + esc(sizeLabel(t.sizeKg)) + ' · Ret: ' + esc(money(t.retailerPrice)) + ' · Con: ' + esc(money(t.consumerPrice)) + (t.specialPrice > 0 ? ' · Spec: ' + esc(money(t.specialPrice)) : '') + ' · Puhunan: <strong>' + esc(money(puh)) + '</strong></div>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-primary" data-set-brand-edit="' + esc(t.id) + '">Edit Brand & Prices</button>' +
            '<button type="button" class="btn" data-set-edit="' + esc(t.id) + '">+/- Stock</button>' +
            '<button type="button" class="btn" data-adj-dmg="' + esc(t.id) + '">Mark Damaged</button>' +
            (t.damagedQty > 0 ? '<button type="button" class="btn btn-green" data-set-fix="' + esc(t.id) + '">Mark Fixed (' + t.damagedQty + ' → Empty)</button>' : '') +
            '<button type="button" class="btn btn-danger-outline" data-set-brand-del="' + esc(t.id) + '">Remove</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    var catRowsHtml = state.settings.expenseCategories.map(function (c) {
      return (
        '<div class="cat-row">' +
          '<span class="cat-row-name">' + esc(c) + '</span>' +
          '<div class="cat-row-actions">' +
            '<button type="button" class="btn" style="min-height:38px;padding:0 12px;" data-set-cat-ren="' + esc(c) + '">Rename</button>' +
            '<button type="button" class="btn btn-danger-outline" style="min-height:38px;padding:0 12px;" data-set-cat-del="' + esc(c) + '"' + (state.settings.expenseCategories.length <= 1 ? ' disabled' : '') + '>Remove</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<div class="stack">' +
        renderBackupBannerIfNeeded() +

        '<div class="card practice-card stack-sm">' +
          '<div class="card-header" style="margin-bottom:0;">' +
            '<div><h2 class="card-title">Staff Practice Mode</h2><p class="card-subtitle">Train new cashiers safely without changing real records.</p></div>' +
            '<button type="button" class="btn btn-primary" id="start-tutorial-btn">🎓 Start Interactive Practice</button>' +
          '</div>' +
        '</div>' +

        '<div class="card stack-sm" id="settings-backup-card">' +
          '<h2 class="card-title">Backup & Restore</h2>' +
          '<p class="muted">Last backup: <strong>' + esc(state.settings.lastBackupDate || 'Not yet saved') + '</strong></p>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-primary btn-grow" data-action="save-backup" data-tour-target="settings-backup-btn">Save Backup File</button>' +
            '<button type="button" class="btn btn-grow" id="restore-btn">Restore Backup File</button>' +
            '<input id="restore-input" type="file" accept=".json,application/json" class="hidden" />' +
          '</div>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-dark btn-grow" id="print-shift-btn">Print Today Summary (A4)</button>' +
            '<button type="button" class="btn btn-danger-outline" id="reset-all-btn">Reset All Data</button>' +
          '</div>' +
        '</div>' +

        '<div class="card stack-sm">' +
          '<h2 class="card-title">Store Name</h2>' +
          '<div class="btn-row">' +
            '<input id="set-store" class="input" style="flex:1 1 220px;" value="' + esc(state.settings.storeName) + '" />' +
            '<button type="button" class="btn btn-primary" id="set-save-store">Save Name</button>' +
          '</div>' +
        '</div>' +

        '<div class="card stack-sm">' +
          '<div class="card-header" style="margin-bottom:4px;">' +
            '<div><h2 class="card-title">Store Expense Categories</h2><p class="card-subtitle">Add, rename, or remove categories used in Store Expenses.</p></div>' +
          '</div>' +
          '<div class="inline-add-cat">' +
            '<input id="set-cat-new" class="input" placeholder="e.g., Water, Phone Load, Wages" />' +
            '<button type="button" class="btn btn-primary" id="set-cat-add">+ Add Category</button>' +
          '</div>' +
          '<div class="stack-sm">' + catRowsHtml + '</div>' +
        '</div>' +

        '<div class="card stack-sm">' +
          '<div class="card-header" style="margin-bottom:4px;">' +
            '<div><h2 class="card-title">Brands, Angkat/kg & Pricing</h2><p class="card-subtitle">Each brand has its own Angkat/kg, weight, Retailer price, Economic Consumer price, and automatic Puhunan.</p></div>' +
            '<button type="button" class="btn btn-primary" id="add-brand-btn">+ Add Brand / Tank</button>' +
          '</div>' +
          (brandCardsHtml || '<p class="muted">No tanks yet.</p>') +
        '</div>' +
      '</div>'
    );
  }

  function openRemoveBrandModal(tank) {
    var totalStock = getTankTotal(tank);
    var activeLoanTanks = state.loans.reduce(function (sum, l) {
      return l.tankId === tank.id && l.qtyLoaned > 0 ? sum + l.qtyLoaned : sum;
    }, 0);
    var activeLoanCount = state.loans.filter(function (l) {
      return l.tankId === tank.id && l.qtyLoaned > 0;
    }).length;
    var hasStockOrLoans = totalStock > 0 || activeLoanTanks > 0;
    var inCartCount = ui.pos.cart.filter(function (it) {
      return it.tankId === tank.id || it.returnedTankId === tank.id;
    }).length;

    var warnHtml = '';
    if (hasStockOrLoans) {
      var details = [];
      if (totalStock > 0) {
        details.push('Current stock: <strong>Total ' + totalStock + '</strong> (Empty: ' + tank.emptyQty + ', Loaned: ' + tank.loanedQty + ', Full: ' + tank.fullQty + (tank.damagedQty > 0 ? ', Damaged: ' + tank.damagedQty : '') + ')');
      }
      if (activeLoanTanks > 0) {
        details.push('Active customer loans: <strong>' + activeLoanTanks + ' tank(s)</strong> across ' + activeLoanCount + ' loan record(s)');
      }
      warnHtml =
        '<div class="warn-box">' +
          '<strong>Heads up — this brand still has active stock or loans:</strong><br/>' +
          details.join('<br/>') +
        '</div>';
    }

    openModal('Remove Brand?',
      '<div class="stack-sm">' +
        '<p class="muted">Remove <strong>' + esc(tank.brand + ' ' + sizeLabel(tank.sizeKg)) + '</strong> from your active brands list?</p>' +
        warnHtml +
        (inCartCount > 0 ? '<div class="print-tip">Note: ' + inCartCount + ' item(s) using this brand in your current Quick POS order will be cleared.</div>' : '') +
        '<p class="muted">All past History, Profit, Receipts, Loans, and Utang records will stay completely intact.</p>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-grow" id="rm-brand-cancel">Cancel</button>' +
          '<button type="button" class="btn btn-danger btn-grow" id="rm-brand-yes">Remove Brand</button>' +
        '</div>' +
      '</div>',
      function () {
        document.getElementById('rm-brand-cancel').onclick = closeModal;
        document.getElementById('rm-brand-yes').onclick = function () {
          state.tanks = state.tanks.filter(function (x) { return x.id !== tank.id; });
          ui.pos.cart = ui.pos.cart.filter(function (it) {
            return it.tankId !== tank.id && it.returnedTankId !== tank.id;
          });
          if (ui.pos.tankId === tank.id) {
            ui.pos.tankId = state.tanks[0] ? state.tanks[0].id : '';
          }
          if (ui.pos.returnedTankId === tank.id) {
            ui.pos.returnedTankId = '';
          }
          saveState();
          closeModal();
          showToast('Removed ' + tank.brand + ' ' + sizeLabel(tank.sizeKg) + '. Past history kept.', 'warn');
          renderApp();
        };
      }
    );
  }

  function openTankEditorModal(existing) {
    var isEdit = Boolean(existing);
    var t = existing || {
      brand: '',
      angkatPerKg: 85,
      sizeKg: 11,
      retailerPrice: 1130,
      consumerPrice: 1210,
      specialPrice: null,
      fullQty: 0,
      emptyQty: 0,
      lowStockAt: 3
    };
    var puh = round2(toNum(t.angkatPerKg, 0) * toNum(t.sizeKg, 0));

    openModal(isEdit ? 'Edit Brand & Prices' : 'Add Brand & Tank',
      '<div class="stack-sm">' +
        '<div class="field"><label>Brand</label><input id="te-brand" class="input" value="' + esc(t.brand) + '" placeholder="e.g., Petron Gasul, Solane" /></div>' +
        '<div class="form-grid-2">' +
          '<div class="field"><label>Angkat per kg (₱/kg)</label><input id="te-angkat" class="input mono" type="number" min="0" step="0.5" value="' + esc(t.angkatPerKg) + '" /></div>' +
          '<div class="field"><label>Weight (kg)</label><input id="te-kg" class="input mono" type="number" min="0.1" step="0.1" value="' + esc(t.sizeKg) + '" /></div>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="field"><label>Retailer / Business</label><input id="te-ret" class="input mono" type="number" min="0" step="1" value="' + esc(t.retailerPrice) + '" /></div>' +
          '<div class="field"><label>Economic Consumer</label><input id="te-con" class="input mono" type="number" min="0" step="1" value="' + esc(t.consumerPrice) + '" /></div>' +
        '</div>' +
        '<div class="field"><label>Special Price (₱, optional)</label><input id="te-spec" class="input mono" type="number" min="0" step="1" value="' + esc(t.specialPrice > 0 ? t.specialPrice : '') + '" placeholder="Leave empty until needed" /></div>' +
        '<div class="field"><label>Puhunan (Automatic: Angkat/kg × Weight)</label><div class="puhunan-auto-box mono" id="te-puh-box"><span>' + esc(money(puh)) + '</span></div></div>' +
        (!isEdit
          ? '<div class="form-grid-2">' +
              '<div class="field"><label>Full Now</label><input id="te-full" class="input mono" type="number" min="0" value="0" /></div>' +
              '<div class="field"><label>Empty Now</label><input id="te-empty" class="input mono" type="number" min="0" value="0" /></div>' +
            '</div>'
          : '') +
        '<div class="field"><label>Low Stock Alert At (Full tanks)</label><input id="te-low" class="input mono" type="number" min="0" value="' + esc(t.lowStockAt) + '" /></div>' +
        '<button type="button" class="btn btn-primary btn-full" id="te-save">' + (isEdit ? 'Save Brand Changes' : 'Add Brand & Tank') + '</button>' +
      '</div>',
      function () {
        function syncPuh() {
          var v = round2(toNum(document.getElementById('te-angkat').value, 0) * toNum(document.getElementById('te-kg').value, 0));
          document.getElementById('te-puh-box').innerHTML = '<span>' + esc(money(v)) + '</span>';
        }
        document.getElementById('te-angkat').oninput = syncPuh;
        document.getElementById('te-kg').oninput = syncPuh;
        document.getElementById('te-save').onclick = function () {
          var brand = document.getElementById('te-brand').value.trim();
          var kg = round2(toNum(document.getElementById('te-kg').value, 0));
          if (!brand || kg <= 0) { showToast('Enter a brand name and valid weight.', 'error'); return; }
          var angkat = Math.max(0, round2(toNum(document.getElementById('te-angkat').value, 0)));
          var ret = Math.max(0, round2(toNum(document.getElementById('te-ret').value, 0)));
          var con = Math.max(0, round2(toNum(document.getElementById('te-con').value, 0)));
          var specRaw = document.getElementById('te-spec').value.trim();
          var spec = (specRaw !== '' && toNum(specRaw, 0) > 0) ? round2(toNum(specRaw, 0)) : null;
          var low = Math.max(0, Math.floor(toNum(document.getElementById('te-low').value, 3)));
          if (isEdit) {
            existing.brand = brand;
            existing.sizeKg = kg;
            existing.angkatPerKg = angkat;
            existing.retailerPrice = ret;
            existing.consumerPrice = con;
            existing.specialPrice = spec;
            existing.lowStockAt = low;
          } else {
            var created = {
              id: uid('tank'), brand: brand, sizeKg: kg, angkatPerKg: angkat,
              retailerPrice: ret, consumerPrice: con, specialPrice: spec,
              fullQty: Math.max(0, Math.floor(toNum(document.getElementById('te-full').value, 0))),
              emptyQty: Math.max(0, Math.floor(toNum(document.getElementById('te-empty').value, 0))),
              loanedQty: 0, damagedQty: 0, lowStockAt: low
            };
            state.tanks.push(created);
            if (!ui.pos.tankId) ui.pos.tankId = created.id;
          }
          saveState(); closeModal();
          showToast(isEdit ? 'Brand prices updated!' : 'Added ' + brand + ' ' + sizeLabel(kg) + '.', 'success');
          renderApp();
        };
      }
    );
  }

  function bindSettingsEvents() {
    var ri = document.getElementById('restore-input');
    var rb = document.getElementById('restore-btn');
    if (rb && ri) {
      rb.onclick = function () { ri.click(); };
      ri.onchange = function () {
        var file = ri.files && ri.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var res = validateAndMigrateState(JSON.parse(String(reader.result)));
            if (!res.ok) { showToast(res.error, 'error'); return; }
            state = res.state;
            ui.pos.tankId = state.tanks[0] ? state.tanks[0].id : '';
            ui.pos.cart = [];
            saveState();
            showToast('Backup restored successfully!', 'success');
            renderApp();
          } catch (e) {
            showToast('Could not read backup file. Make sure it is a valid .json backup.', 'error');
          }
        };
        reader.readAsText(file);
        ri.value = '';
      };
    }

    var psBtn = document.getElementById('print-shift-btn');
    if (psBtn) psBtn.onclick = printShiftSummary;

    var rstBtn = document.getElementById('reset-all-btn');
    if (rstBtn) rstBtn.onclick = function () {
      openModal('Reset All Data?',
        '<p class="muted" style="margin-bottom:14px;">This clears all tanks, contacts, history, loans, and Utang on this device. Save a backup file first if you want a copy.</p>' +
        '<div class="btn-row"><button type="button" class="btn btn-grow" id="rst-cancel">Cancel</button><button type="button" class="btn btn-danger btn-grow" id="rst-yes">Yes, Reset</button></div>',
        function () {
          document.getElementById('rst-cancel').onclick = closeModal;
          document.getElementById('rst-yes').onclick = function () {
            state = createEmptyState(); ui.pos.cart = []; saveState(); closeModal(); renderApp();
          };
        }
      );
    };

    var ssBtn = document.getElementById('set-save-store');
    if (ssBtn) ssBtn.onclick = function () {
      var val = document.getElementById('set-store').value.trim();
      if (!val) { showToast('Store name cannot be empty.', 'error'); return; }
      state.settings.storeName = val;
      saveState(); showToast('Store name saved!', 'success'); renderApp();
    };

    var catAddBtn = document.getElementById('set-cat-add');
    if (catAddBtn) catAddBtn.onclick = function () {
      var inp = document.getElementById('set-cat-new');
      var res = addExpenseCategory(inp.value);
      if (!res.ok) { showToast(res.error, 'error'); return; }
      showToast('Added category "' + res.name + '".', 'success');
      renderApp();
    };
    document.querySelectorAll('[data-set-cat-ren]').forEach(function (btn) {
      btn.onclick = function () {
        openRenameCategoryModal(btn.getAttribute('data-set-cat-ren'), function () { closeModal(); renderApp(); });
      };
    });
    document.querySelectorAll('[data-set-cat-del]').forEach(function (btn) {
      btn.onclick = function () {
        openRemoveCategoryModal(btn.getAttribute('data-set-cat-del'), function () { closeModal(); renderApp(); });
      };
    });

    var addBrandBtn = document.getElementById('add-brand-btn');
    if (addBrandBtn) addBrandBtn.onclick = function () { openTankEditorModal(null); };

    document.querySelectorAll('[data-set-brand-edit]').forEach(function (btn) {
      btn.onclick = function () {
        var t = findTank(btn.getAttribute('data-set-brand-edit'));
        if (t) openTankEditorModal(t);
      };
    });
    document.querySelectorAll('[data-set-brand-del]').forEach(function (btn) {
      btn.onclick = function () {
        var t = findTank(btn.getAttribute('data-set-brand-del'));
        if (t) openRemoveBrandModal(t);
      };
    });
    document.querySelectorAll('[data-set-edit]').forEach(function (btn) {
      btn.onclick = function () { openEditStockModal(btn.getAttribute('data-set-edit')); };
    });
    document.querySelectorAll('[data-adj-dmg]').forEach(function (btn) {
      btn.onclick = function () {
        var t = findTank(btn.getAttribute('data-adj-dmg'));
        if (!t) return;
        openModal('Mark Tank Damaged',
          '<div class="stack-sm">' +
            '<p class="muted">Move a damaged <strong>' + esc(t.brand + ' ' + sizeLabel(t.sizeKg)) + '</strong> tank to Damaged.</p>' +
            '<div class="field"><label>Take From</label><select id="dm-src" class="select"><option value="emptyQty">Empty (' + t.emptyQty + ')</option><option value="fullQty">Full (' + t.fullQty + ')</option></select></div>' +
            '<div class="field"><label>Note (Optional)</label><input id="dm-note" class="input" placeholder="e.g., Valve leak" /></div>' +
            '<button type="button" class="btn btn-danger btn-full" id="dm-save">Mark 1 Tank Damaged</button>' +
          '</div>',
          function () {
            document.getElementById('dm-save').onclick = function () {
              var src = document.getElementById('dm-src').value;
              if (t[src] <= 0) { showToast('No tank available in that count.', 'error'); return; }
              t[src] -= 1; t.damagedQty += 1;
              saveState(); closeModal(); showToast('Moved 1 tank to Damaged.', 'warn'); renderApp();
            };
          }
        );
      };
    });
    document.querySelectorAll('[data-set-fix]').forEach(function (btn) {
      btn.onclick = function () {
        var t = findTank(btn.getAttribute('data-set-fix'));
        if (!t || t.damagedQty <= 0) return;
        t.damagedQty -= 1; t.emptyQty += 1;
        state.records.unshift({
          id: uid('rec'), type: 'REPAIR', timestamp: new Date().toISOString(),
          tankId: t.id, brand: t.brand, sizeKg: t.sizeKg, qty: 1,
          note: 'Marked fixed (Damaged → Empty)', deleted: false, keepNumbers: false
        });
        saveState(); showToast('Moved 1 ' + t.brand + ' tank to Empty.', 'success'); renderApp();
      };
    });
    var startTutBtn = document.getElementById('start-tutorial-btn');
    if (startTutBtn) startTutBtn.onclick = startTutorial;
  }

  /* ---------- Sticky POS Checkout Footer ---------- */

  function renderStickyCheckoutFooter() {
    if (ui.tab !== 'dashboard' || ui.pos.cart.length === 0) {
      document.body.classList.remove('has-sticky-checkout');
      return '';
    }
    document.body.classList.add('has-sticky-checkout');
    var totals = getCartTotals();
    var qtySum = ui.pos.cart.reduce(function (s, it) { return s + Math.max(0, toNum(it.qty, 0)); }, 0);
    return (
      '<div class="sticky-pos-bar" id="sticky-pos-footer">' +
        '<div class="sticky-pos-info">' +
          '<span class="sticky-pos-count">' + qtySum + ' ' + (qtySum === 1 ? 'item' : 'items') + '<span class="pos-desktop-inline"> in cart</span></span>' +
          '<span class="sticky-pos-sep pos-mobile-inline">•</span>' +
          '<span class="sticky-pos-total">' + esc(money(totals.totalSales)) + '</span>' +
        '</div>' +
        '<button type="button" class="sticky-checkout-btn" id="sticky-checkout-btn">Checkout →</button>' +
      '</div>'
    );
  }

  /* ---------- Interactive Spotlight & Sandbox Tutorial Engine ---------- */

  function clearSpotlightClasses() {
    document.querySelectorAll('.tour-spotlight-target').forEach(function (el) {
      el.classList.remove('tour-spotlight-target');
    });
  }

  function findVisibleTourTarget(key) {
    var nodes = document.querySelectorAll('[data-tour-target="' + key + '"]');
    for (var i = 0; i < nodes.length; i++) {
      var rect = nodes[i].getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return nodes[i];
    }
    return null;
  }

  function scrollToTourTarget(key) {
    setTimeout(function () {
      var el = findVisibleTourTarget(key);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(updateTutorialCoach, 240);
      }
    }, 60);
  }

  function renderPracticeBanner() {
    var root = document.getElementById('practice-banner-root');
    if (!root) return;
    if (!tutorial.active) {
      root.innerHTML = '';
      document.body.classList.remove('practice-active');
      document.documentElement.style.removeProperty('--practice-banner-h');
      return;
    }
    root.innerHTML =
      '<div class="practice-banner" id="practice-banner">' +
        '<span class="practice-banner-text">🎓 PRACTICE MODE — Tap the highlighted steps below. Your real store data is safely paused.</span>' +
        '<button type="button" class="practice-exit-btn" id="exit-practice-btn">Exit Practice</button>' +
      '</div>';
    document.body.classList.add('practice-active');
    if (root) {
      document.documentElement.style.setProperty('--practice-banner-h', root.offsetHeight + 'px');
    }
    document.getElementById('exit-practice-btn').onclick = function () {
      finishTutorial(false);
    };
  }

  function updateTutorialCoach() {
    var coach = document.getElementById('tutorial-coach');
    clearSpotlightClasses();
    if (!coach) return;
    if (!tutorial.active || tutorial.step < 1 || tutorial.step > 4) {
      coach.hidden = true;
      coach.innerHTML = '';
      return;
    }

    var targetKey = '';
    var msg = '';
    var isFinal = false;
    if (tutorial.step === 1) {
      targetKey = 'pos-add-one';
      msg = 'Tap + to add 1 cylinder to the cart.';
    } else if (tutorial.step === 2) {
      targetKey = 'pos-complete-sale';
      msg = 'Tap Complete Sale to record a Swap.';
    } else if (tutorial.step === 3) {
      targetKey = 'nav-reports';
      msg = 'Tap Reports to see True Gas Profit.';
    } else if (tutorial.step === 4) {
      if (ui.tab !== 'settings') {
        targetKey = 'nav-settings';
        msg = 'Tap Settings to find your daily JSON Backup.';
      } else {
        targetKey = 'settings-backup-btn';
        msg = 'Tap Save Backup File before closing.';
        isFinal = true;
      }
    }

    var targetEl = findVisibleTourTarget(targetKey);
    var placeTop = false;
    if (targetEl) {
      targetEl.classList.add('tour-spotlight-target');
      var rect = targetEl.getBoundingClientRect();
      placeTop = rect.top > window.innerHeight * 0.5;
    }

    coach.hidden = false;
    coach.className = placeTop ? 'coach-top' : 'coach-bottom';
    coach.innerHTML =
      '<div class="tour-coach-card">' +
        '<div class="tour-coach-top-row">' +
          '<span class="tour-step-badge">STEP ' + tutorial.step + ' OF 4</span>' +
          '<button type="button" class="tour-btn-skip" id="tour-skip-btn">' + (isFinal ? 'Finish' : 'Skip Step') + '</button>' +
        '</div>' +
        '<div class="tour-coach-msg">' + esc(msg) + '</div>' +
      '</div>';

    document.getElementById('tour-skip-btn').onclick = function () {
      if (tutorial.step === 1) {
        if (ui.pos.cart.length === 0 && state.tanks[0]) {
          var firstT = state.tanks[0];
          var unitP = getSellingPrice(firstT, ui.pos.priceType);
          var unitC = getPuhunan(firstT);
          ui.pos.cart.push({
            tankId: firstT.id, brand: firstT.brand, sizeKg: firstT.sizeKg, qty: 1,
            priceType: ui.pos.priceType, swapType: 'SAME_SWAP', returnedTankId: '', returnedBrand: '',
            angkatPerKg: firstT.angkatPerKg, unitCost: unitC, unitPrice: unitP,
            lineSales: unitP, linePuhunan: unitC, lineProfit: round2(unitP - unitC)
          });
        }
        tutorial.step = 2;
        ui.tab = 'dashboard';
        renderApp();
        scrollToTourTarget('pos-complete-sale');
      } else if (tutorial.step === 2) {
        tutorial.step = 3;
        renderApp();
      } else if (tutorial.step === 3) {
        ui.tab = 'profit';
        tutorial.step = 4;
        window.scrollTo({ top: 0, behavior: 'auto' });
        renderApp();
      } else if (tutorial.step === 4) {
        if (ui.tab !== 'settings') {
          ui.tab = 'settings';
          window.scrollTo({ top: 0, behavior: 'auto' });
          renderApp();
          scrollToTourTarget('settings-backup-btn');
        } else {
          finishTutorial(true);
        }
      }
    };
  }

  function startTutorial() {
    closeModal();
    if (tutorial.active) return;

    tutorialBackupSnapshot = JSON.parse(JSON.stringify(state));
    tutorialUiBackupSnapshot = JSON.parse(JSON.stringify(ui));
    tutorial.active = true;
    tutorial.step = 1;
    tutorial.subStep = '';

    // Load temporary sample tanks if store has zero tanks (fresh install / pre-setup)
    if (!state.tanks || state.tanks.length === 0) {
      state.settings.isSetupDone = true;
      state.settings.storeName = state.settings.storeName || 'Practice LPG Store';
      state.settings.lastRefillCheckDate = todayKey();
      state.settings.lastRefillSnoozeDate = todayKey();
      state.tanks = [
        { id: 'tour_petron_11', brand: 'Petron Gasul', sizeKg: 11, angkatPerKg: 85, retailerPrice: 1130, consumerPrice: 1210, fullQty: 12, emptyQty: 4, loanedQty: 1, damagedQty: 0, lowStockAt: 3 },
        { id: 'tour_solane_11', brand: 'Solane', sizeKg: 11, angkatPerKg: 86, retailerPrice: 1140, consumerPrice: 1220, fullQty: 8, emptyQty: 3, loanedQty: 0, damagedQty: 0, lowStockAt: 3 },
        { id: 'tour_fiesta_11', brand: 'Fiesta', sizeKg: 11, angkatPerKg: 83, retailerPrice: 1100, consumerPrice: 1180, fullQty: 2, emptyQty: 5, loanedQty: 0, damagedQty: 0, lowStockAt: 3 }
      ];
    } else {
      state.settings.isSetupDone = true;
      state.settings.lastRefillCheckDate = todayKey();
      if (state.tanks.every(function (t) { return t.fullQty === 0; })) {
        state.tanks[0].fullQty = 5;
      }
    }

    ui.tab = 'dashboard';
    ui.pos.cart = [];
    ui.pos.paymentMethod = 'Cash';
    ui.pos.swapType = 'SAME_SWAP';
    ui.pos.priceType = 'CONSUMER';
    ui.pos.cashReceived = '';
    ui.pos.customerName = '';
    ui.pos.customerPhone = '';
    ui.pos.note = '';
    ui.pos.errors = { customer: '', cash: '' };
    ui.priceAdjustOpen = false;
    window.scrollTo({ top: 0, behavior: 'auto' });
    renderApp();
    scrollToTourTarget('pos-add-one');
  }

  function finishTutorial(completed) {
    tutorial.active = false;
    tutorial.step = 0;
    tutorial.subStep = '';
    clearSpotlightClasses();

    if (tutorialBackupSnapshot) {
      state = JSON.parse(JSON.stringify(tutorialBackupSnapshot));
      tutorialBackupSnapshot = null;
    }
    if (tutorialUiBackupSnapshot) {
      ui = JSON.parse(JSON.stringify(tutorialUiBackupSnapshot));
      tutorialUiBackupSnapshot = null;
    }

    state.settings.hasSeenTutorial = true;
    saveState();
    renderApp();
    showToast(completed ? 'Practice done! Real store data restored.' : 'Practice exited. Real data untouched.', 'success');
  }

  function openWelcomeTutorialModal() {
    openModal('Quick Interactive Practice',
      '<div class="stack-sm" style="text-align:center;">' +
        '<div><span class="welcome-tour-icon">🎓</span></div>' +
        '<h3 style="font-size:18px;font-weight:800;">Start 30-Second Interactive Practice?</h3>' +
        '<p class="muted">Try 4 real taps safely—your store data stays paused.</p>' +
        '<div class="btn-row" style="margin-top:8px;">' +
          '<button type="button" class="btn btn-grow" id="wel-skip-btn">Skip for Now</button>' +
          '<button type="button" class="btn btn-primary btn-grow" id="wel-start-btn">Start Practice</button>' +
        '</div>' +
      '</div>',
      function () {
        document.getElementById('wel-skip-btn').onclick = function () {
          state.settings.hasSeenTutorial = true;
          saveState();
          closeModal();
        };
        document.getElementById('wel-start-btn').onclick = startTutorial;
      }
    );
  }

  /* ---------- Prevent Android Keyboard Overlap on Focus ---------- */

  document.addEventListener('focusin', function (e) {
    var target = e.target;
    if (!target || !target.tagName) return;
    var tag = target.tagName.toUpperCase();
    if (tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') return;
    if (target.closest && (target.closest('#modal-root') || target.closest('#pos-checkout-section'))) {
      setTimeout(function () {
        try {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (err) {
          target.scrollIntoView();
        }
      }, 260);
    }
  });

  window.addEventListener('resize', function () {
    if (tutorial.active) {
      var bannerRoot = document.getElementById('practice-banner-root');
      if (bannerRoot) {
        document.documentElement.style.setProperty('--practice-banner-h', bannerRoot.offsetHeight + 'px');
      }
      updateTutorialCoach();
    }
  });

  /* ---------- Main Render ---------- */

  function renderApp() {
    var root = document.getElementById('app');
    if (!root) return;

    renderPracticeBanner();

    if (!state.settings.isSetupDone) {
      document.body.classList.remove('has-sticky-checkout');
      root.innerHTML = renderSetupScreen();
      bindSetupEvents();
      updateTutorialCoach();
      return;
    }

    var nav = renderHeaderAndNav();
    var body = '';
    if (ui.tab === 'dashboard') body = renderDashboardTab();
    else if (ui.tab === 'profit') body = renderProfitTab();
    else if (ui.tab === 'history') body = renderHistoryTab();
    else if (ui.tab === 'loans') body = renderLoansTab();
    else if (ui.tab === 'contacts') body = renderContactsTab();
    else if (ui.tab === 'settings') body = renderSettingsTab();

    var stickyBar = renderStickyCheckoutFooter();
    var isSheetLocked = ui.tab === 'dashboard' && Boolean(ui.pos.sheetOpen) && window.innerWidth <= 768;
    document.body.classList.toggle('pos-sheet-locked', isSheetLocked);
    root.innerHTML = nav.header + '<main class="main-container">' + body + '</main>' + stickyBar + nav.bottom;

    document.querySelectorAll('[data-nav]').forEach(function (btn) {
      btn.onclick = function () {
        var nextTab = btn.getAttribute('data-nav');
        ui.tab = nextTab;
        ui.pos.sheetOpen = false;
        if (tutorial.active) {
          if (tutorial.step === 3 && nextTab === 'profit') {
            tutorial.step = 4;
          }
        }
        window.scrollTo({ top: 0, behavior: 'auto' });
        renderApp();
        if (tutorial.active && tutorial.step === 4 && nextTab === 'settings') {
          scrollToTourTarget('settings-backup-btn');
        }
      };
    });

    var hdrSales = document.getElementById('hdr-sales-btn');
    if (hdrSales) hdrSales.onclick = function () {
      ui.headerPillMode = ui.headerPillMode === 'SALES' ? 'CASH_IN' : 'SALES';
      updateHeaderSalesPill();
    };

    var hdrBackup = document.getElementById('hdr-backup-btn');
    if (hdrBackup) hdrBackup.onclick = function () {
      ui.tab = 'settings';
      window.scrollTo({ top: 0, behavior: 'auto' });
      renderApp();
      setTimeout(function () {
        var el = document.getElementById('settings-backup-card');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
    };

    var hdrPos = document.getElementById('hdr-pos-btn');
    if (hdrPos) hdrPos.onclick = function () {
      ui.tab = 'dashboard';
      renderApp();
      setTimeout(function () {
        var el = document.getElementById('quick-pos-card');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    };

    // #sticky-checkout-btn is delegated on #app.
    document.querySelectorAll('[data-action="save-backup"]').forEach(function (btn) {
      btn.onclick = saveBackupNow;
    });

    if (ui.tab === 'dashboard') bindDashboardEvents();
    else if (ui.tab === 'profit') bindProfitEvents();
    else if (ui.tab === 'history') bindHistoryEvents();
    else if (ui.tab === 'loans') bindLoansEvents();
    else if (ui.tab === 'contacts') bindContactsEvents();
    else if (ui.tab === 'settings') bindSettingsEvents();

    updateTutorialCoach();
  }

  /* ---------- Fast In-Place DOM Sync & Single Delegated Listener Layer ---------- */

  var searchTimers = { histCust: null, histOps: null, contacts: null };
  var appDelegationBound = false;

  function buildPosSummaryStripHtml() {
    if (ui.pos.cart.length === 0) {
      return '<div class="pos-cart-summary-strip is-empty" id="pos-cart-summary">Selected items appear here as you tap <strong>+</strong> on tank cards.</div>';
    }
    var totals = getCartTotals();
    var lines = ui.pos.cart.map(function (it) {
      return (
        '<div class="pos-cart-summary-line">' +
          '<span>' + it.qty + '× ' + esc(it.brand + ' ' + sizeLabel(it.sizeKg)) + '</span>' +
          '<span class="mono">' + esc(money(it.lineSales)) + '</span>' +
        '</div>'
      );
    }).join('');
    return (
      '<div class="pos-cart-summary-strip" id="pos-cart-summary">' +
        '<div class="pos-cart-summary-head">' +
          '<span>Selected Items in Cart</span>' +
          '<span class="mono">' + esc(money(totals.totalSales)) + '</span>' +
        '</div>' +
        '<div class="pos-cart-summary-lines">' + lines + '</div>' +
      '</div>'
    );
  }

  function syncPosSummaryStripDom() {
    var existing = document.getElementById('pos-cart-summary');
    if (!existing) return;
    var tmp = document.createElement('div');
    tmp.innerHTML = buildPosSummaryStripHtml();
    if (tmp.firstChild) existing.replaceWith(tmp.firstChild);
  }

  function syncTankCardDom(tid) {
    var t = findTank(tid);
    if (!t) return;
    var qtyInCart = 0;
    var stockUsed = 0;
    for (var i = 0; i < ui.pos.cart.length; i++) {
      var c = ui.pos.cart[i];
      if (c.tankId === tid) {
        qtyInCart += Math.max(0, toNum(c.qty, 0));
        if (c.swapType !== 'GAS_ONLY') stockUsed += Math.max(0, toNum(c.qty, 0));
      }
    }
    var card = document.querySelector('[data-tank-card="' + tid + '"]');
    if (card) {
      card.classList.toggle('in-cart', qtyInCart > 0);
      var qEl = card.querySelector('[data-card-qty="' + tid + '"]');
      var dBtn = card.querySelector('[data-card-dec="' + tid + '"]');
      var iBtn = card.querySelector('[data-card-inc="' + tid + '"]');
      if (qEl) qEl.textContent = String(qtyInCart);
      if (dBtn) dBtn.disabled = qtyInCart <= 0;
      if (iBtn) iBtn.disabled = !(ui.pos.swapType === 'GAS_ONLY' || t.fullQty > stockUsed);
    }
  }

  function syncStickyCheckoutFooterDom() {
    var footer = document.getElementById('sticky-pos-footer');
    if (!footer) return;
    var totals = getCartTotals();
    var qtySum = ui.pos.cart.reduce(function (s, it) { return s + Math.max(0, toNum(it.qty, 0)); }, 0);
    var cntEl = footer.querySelector('.sticky-pos-count');
    var totEl = footer.querySelector('.sticky-pos-total');
    if (cntEl) cntEl.innerHTML = qtySum + ' ' + (qtySum === 1 ? 'item' : 'items') + '<span class="pos-desktop-inline"> in cart</span>';
    if (totEl) totEl.textContent = money(totals.totalSales);
  }

  function syncCartItemDom(idx) {
    var it = ui.pos.cart[idx];
    if (!it) return;
    var rowEl = document.querySelector('.cart-item[data-cart-idx="' + idx + '"]');
    if (rowEl) {
      var qEl = rowEl.querySelector('.cart-line-qty');
      var sEl = rowEl.querySelector('.cart-line-sales');
      var pEl = rowEl.querySelector('.cart-line-profit');
      if (qEl) qEl.value = String(it.qty);
      if (sEl) sEl.textContent = money(it.lineSales);
      if (pEl) pEl.textContent = money(it.lineProfit);
    }
    var totals = getCartTotals();
    var tpEl = document.getElementById('cart-total-profit');
    var tsEl = document.getElementById('cart-total-sales');
    if (tpEl) tpEl.textContent = money(totals.totalProfit);
    if (tsEl) tsEl.textContent = 'Total: ' + money(totals.totalSales);
    syncTankCardDom(it.tankId);
    syncPosSummaryStripDom();
    syncStickyCheckoutFooterDom();
    if (ui.pos.paymentMethod === 'Cash') {
      updateSukliDisplay();
    }
  }

  function addOneFromTankCard(tid) {
    var tank = findTank(tid);
    if (!tank) return;
    var unitPrice = getSellingPrice(tank, ui.pos.priceType);
    if (unitPrice <= 0) {
      showToast('Set price for ' + tank.brand + ' first.', 'error');
      ui.priceAdjustOpen = true;
      renderApp();
      return;
    }
    var activeSwap = ui.pos.swapType;
    var returnedTank = null;
    if (activeSwap === 'CROSS_SWAP') {
      var others = findSameWeightOtherTanks(tank);
      returnedTank = others[0] || null;
      if (!returnedTank) activeSwap = 'SAME_SWAP';
    }
    if (activeSwap !== 'GAS_ONLY') {
      var usedInCart = ui.pos.cart.reduce(function (s, c) {
        return (c.tankId === tank.id && c.swapType !== 'GAS_ONLY') ? s + c.qty : s;
      }, 0);
      if (tank.fullQty < usedInCart + 1) {
        showToast('Only ' + tank.fullQty + ' Full left for ' + tank.brand + '.', 'error');
        return;
      }
    }
    var unitCost = getPuhunan(tank);
    var mergedIdx = -1;
    for (var ci = 0; ci < ui.pos.cart.length; ci++) {
      var ex = ui.pos.cart[ci];
      if (ex.tankId === tank.id && ex.priceType === ui.pos.priceType && ex.swapType === activeSwap && ex.returnedTankId === (returnedTank ? returnedTank.id : '')) {
        mergedIdx = ci;
        break;
      }
    }
    if (mergedIdx !== -1) {
      var merged = ui.pos.cart[mergedIdx];
      var wasOne = merged.qty === 1;
      merged.qty += 1;
      merged.lineSales = round2(merged.unitPrice * merged.qty);
      merged.linePuhunan = round2(merged.unitCost * merged.qty);
      merged.lineProfit = round2((merged.unitPrice - merged.unitCost) * merged.qty);
      if (tutorial.active && tutorial.step === 1) {
        tutorial.step = 2;
        if (!ui.pos.customerName.trim()) ui.pos.customerName = 'Walk-in Customer';
        ui.pos.paymentMethod = 'Cash';
        ui.pos.cashReceived = String(getCartTotals().totalSales);
        ui.pos.errors = { customer: '', cash: '' };
        if (window.innerWidth <= 768) ui.pos.sheetOpen = true;
        renderApp();
        scrollToTourTarget('pos-complete-sale');
      } else if (wasOne) {
        // Re-render once so "+ Split" button appears cleanly at qty >= 2
        renderApp();
      } else {
        syncCartItemDom(mergedIdx);
      }
    } else {
      ui.pos.cart.push({
        tankId: tank.id,
        brand: tank.brand,
        sizeKg: tank.sizeKg,
        qty: 1,
        priceType: ui.pos.priceType,
        swapType: activeSwap,
        returnedTankId: returnedTank ? returnedTank.id : '',
        returnedBrand: returnedTank ? returnedTank.brand : '',
        angkatPerKg: tank.angkatPerKg,
        unitCost: unitCost,
        unitPrice: unitPrice,
        lineSales: unitPrice,
        linePuhunan: unitCost,
        lineProfit: round2(unitPrice - unitCost)
      });
      if (tutorial.active && tutorial.step === 1) {
        tutorial.step = 2;
        if (!ui.pos.customerName.trim()) ui.pos.customerName = 'Walk-in Customer';
        ui.pos.paymentMethod = 'Cash';
        ui.pos.cashReceived = String(getCartTotals().totalSales);
        ui.pos.errors = { customer: '', cash: '' };
        if (window.innerWidth <= 768) ui.pos.sheetOpen = true;
        renderApp();
        scrollToTourTarget('pos-complete-sale');
      } else {
        renderApp();
      }
    }
  }

  function removeOneFromTankCard(tid) {
    var targetIdx = -1;
    for (var i = ui.pos.cart.length - 1; i >= 0; i--) {
      if (ui.pos.cart[i].tankId === tid) { targetIdx = i; break; }
    }
    if (targetIdx === -1) return;
    var it = ui.pos.cart[targetIdx];
    if (it.qty <= 1) {
      ui.pos.cart.splice(targetIdx, 1);
      renderApp();
    } else {
      var wasTwo = it.qty === 2;
      it.qty -= 1;
      it.lineSales = round2(it.unitPrice * it.qty);
      it.linePuhunan = round2(it.unitCost * it.qty);
      it.lineProfit = round2((it.unitPrice - it.unitCost) * it.qty);
      if (wasTwo) renderApp();
      else syncCartItemDom(targetIdx);
    }
  }

  function bindAppDelegation() {
    if (appDelegationBound) return;
    var root = document.getElementById('app');
    if (!root) return;
    appDelegationBound = true;

    root.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;

      var cardInc = t.closest('[data-card-inc]');
      if (cardInc && !cardInc.disabled) {
        addOneFromTankCard(cardInc.getAttribute('data-card-inc'));
        return;
      }

      var cardDec = t.closest('[data-card-dec]');
      if (cardDec && !cardDec.disabled) {
        removeOneFromTankCard(cardDec.getAttribute('data-card-dec'));
        return;
      }

      var cartSplit = t.closest('[data-cart-split]');
      if (cartSplit) {
        var spIdx = Number(cartSplit.getAttribute('data-cart-split'));
        var spItem = ui.pos.cart[spIdx];
        if (!spItem || spItem.qty < 2) return;
        spItem.qty -= 1;
        spItem.lineSales = round2(spItem.unitPrice * spItem.qty);
        spItem.linePuhunan = round2(spItem.unitCost * spItem.qty);
        spItem.lineProfit = round2((spItem.unitPrice - spItem.unitCost) * spItem.qty);
        var nextSplitSwap = spItem.swapType === 'GAS_ONLY'
          ? 'GAS_ONLY'
          : (spItem.swapType === 'FREE_LOAN' ? 'SAME_SWAP' : 'FREE_LOAN');
        var splitClone = Object.assign({}, spItem, {
          qty: 1,
          swapType: nextSplitSwap,
          returnedTankId: '',
          returnedBrand: '',
          lineSales: spItem.unitPrice,
          linePuhunan: spItem.unitCost,
          lineProfit: round2(spItem.unitPrice - spItem.unitCost)
        });
        ui.pos.cart.splice(spIdx + 1, 0, splitClone);
        showToast('Split 1× ' + spItem.brand + ' into a separate line.', 'success');
        renderApp();
        return;
      }

      var cartInc = t.closest('[data-cart-inc]');
      if (cartInc) {
        var ciIdx = Number(cartInc.getAttribute('data-cart-inc'));
        var ciItem = ui.pos.cart[ciIdx];
        if (!ciItem) return;
        var ciTank = findTank(ciItem.tankId);
        if (ciTank && ciItem.swapType !== 'GAS_ONLY') {
          var used = ui.pos.cart.reduce(function (s, c) {
            return (c.tankId === ciTank.id && c.swapType !== 'GAS_ONLY') ? s + c.qty : s;
          }, 0);
          if (ciTank.fullQty < used + 1) {
            showToast('Only ' + ciTank.fullQty + ' Full left for ' + ciTank.brand + '.', 'error');
            return;
          }
        }
        var ciWasOne = ciItem.qty === 1;
        ciItem.qty += 1;
        ciItem.lineSales = round2(ciItem.unitPrice * ciItem.qty);
        ciItem.linePuhunan = round2(ciItem.unitCost * ciItem.qty);
        ciItem.lineProfit = round2((ciItem.unitPrice - ciItem.unitCost) * ciItem.qty);
        if (ciWasOne) renderApp();
        else syncCartItemDom(ciIdx);
        return;
      }

      var cartDec = t.closest('[data-cart-dec]');
      if (cartDec) {
        var cdIdx = Number(cartDec.getAttribute('data-cart-dec'));
        var cdItem = ui.pos.cart[cdIdx];
        if (!cdItem) return;
        if (cdItem.qty <= 1) {
          ui.pos.cart.splice(cdIdx, 1);
          renderApp();
        } else {
          var cdWasTwo = cdItem.qty === 2;
          cdItem.qty -= 1;
          cdItem.lineSales = round2(cdItem.unitPrice * cdItem.qty);
          cdItem.linePuhunan = round2(cdItem.unitCost * cdItem.qty);
          cdItem.lineProfit = round2((cdItem.unitPrice - cdItem.unitCost) * cdItem.qty);
          if (cdWasTwo) renderApp();
          else syncCartItemDom(cdIdx);
        }
        return;
      }

      var cartRm = t.closest('[data-cart-rm]');
      if (cartRm) {
        ui.pos.cart.splice(Number(cartRm.getAttribute('data-cart-rm')), 1);
        renderApp();
        return;
      }

      var mobileEditPrices = t.closest('#mobile-edit-prices-btn');
      if (mobileEditPrices) {
        ui.priceAdjustOpen = !ui.priceAdjustOpen;
        renderApp();
        return;
      }

      var closeSheet = t.closest('#pos-sheet-close, #pos-sheet-backdrop');
      if (closeSheet) {
        ui.pos.sheetOpen = false;
        document.body.classList.remove('pos-sheet-locked');
        var shCard = document.getElementById('quick-pos-card');
        var shBg = document.getElementById('pos-sheet-backdrop');
        if (shCard) shCard.classList.remove('sheet-open');
        if (shBg) shBg.classList.remove('sheet-open');
        return;
      }

      var stickyChk = t.closest('#sticky-checkout-btn');
      if (stickyChk) {
        if (window.innerWidth <= 768) {
          ui.pos.sheetOpen = true;
          document.body.classList.add('pos-sheet-locked');
          var openCard = document.getElementById('quick-pos-card');
          var openBg = document.getElementById('pos-sheet-backdrop');
          if (openCard) openCard.classList.add('sheet-open');
          if (openBg) openBg.classList.add('sheet-open');
          return;
        }
        var targetEl = document.getElementById('pos-checkout-section');
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(function () {
            var btn = document.getElementById('pos-checkout-btn');
            if (btn) btn.focus({ preventScroll: true });
          }, 320);
        }
        return;
      }

      var histSec = t.closest('[data-hist-section]');
      if (histSec) {
        ui.history.section = histSec.getAttribute('data-hist-section') === 'OPS' ? 'OPS' : 'CUSTOMERS';
        renderApp();
        return;
      }

      var openCust = t.closest('[data-open-cust-popup]');
      if (openCust) {
        openCustomerHistoryPopup(openCust.getAttribute('data-open-cust-popup'), { syncFromTab: true });
        return;
      }

      var openOps = t.closest('[data-open-ops-detail]');
      if (openOps) {
        var opsRec = findRecord(openOps.getAttribute('data-open-ops-detail'));
        if (opsRec) openRecordDetailModal(opsRec, '');
        return;
      }

      var jumpHist = t.closest('[data-jump-hist]');
      if (jumpHist) {
        var cname = jumpHist.getAttribute('data-jump-hist');
        ui.history.section = 'CUSTOMERS';
        ui.history.customerFilter = cname;
        ui.tab = 'history';
        renderApp();
        openCustomerHistoryPopup(cname, { syncFromTab: false, resetCategory: true });
        return;
      }

      var retOne = t.closest('[data-return-one]');
      if (retOne) {
        processLoanReturn(retOne.getAttribute('data-return-one'), 1, retOne.getAttribute('data-return-cond') || 'EMPTY');
        return;
      }

      var retAll = t.closest('[data-return-all]');
      if (retAll) {
        var rId = retAll.getAttribute('data-return-all');
        var rCond = retAll.getAttribute('data-return-cond') || 'EMPTY';
        var loanObj = state.loans.find(function (x) { return x.id === rId; });
        if (loanObj) processLoanReturn(rId, loanObj.qtyLoaned, rCond);
        return;
      }

      var ctSell = t.closest('[data-ct-sell]');
      if (ctSell) {
        var csContact = findContact(ctSell.getAttribute('data-ct-sell'));
        if (!csContact) return;
        ui.pos.selectedContactId = csContact.id;
        ui.pos.customerName = csContact.name;
        ui.pos.customerPhone = csContact.phone || '';
        ui.pos.priceType = csContact.defaultPriceType === 'RETAILER' ? 'RETAILER' : 'CONSUMER';
        ui.tab = 'dashboard';
        renderApp();
        setTimeout(function () {
          var qEl = document.getElementById('quick-pos-card');
          if (qEl) qEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 40);
        return;
      }

      var ctHist = t.closest('[data-ct-hist]');
      if (ctHist) {
        var cHistName = ctHist.getAttribute('data-ct-hist');
        ui.history.section = 'CUSTOMERS';
        ui.history.customerFilter = cHistName;
        ui.history.customerSearch = '';
        ui.history.customerCategory = 'ALL';
        ui.tab = 'history';
        renderApp();
        openCustomerHistoryPopup(cHistName, { syncFromTab: false, resetCategory: true });
        return;
      }

      var ctEdit = t.closest('[data-ct-edit]');
      if (ctEdit) {
        var ceContact = findContact(ctEdit.getAttribute('data-ct-edit'));
        if (ceContact) openContactModal(ceContact);
        return;
      }

      var ctDel = t.closest('[data-ct-del]');
      if (ctDel) {
        var delId = ctDel.getAttribute('data-ct-del');
        var delContact = findContact(delId);
        if (!delContact) return;
        openModal('Delete Contact?',
          '<p class="muted" style="margin-bottom:14px;">Remove <strong>' + esc(delContact.name) + '</strong> from saved contacts? Past sales and history stay intact.</p>' +
          '<div class="btn-row"><button type="button" class="btn btn-grow" id="cd-no">Cancel</button><button type="button" class="btn btn-danger btn-grow" id="cd-yes">Delete</button></div>',
          function () {
            document.getElementById('cd-no').onclick = closeModal;
            document.getElementById('cd-yes').onclick = function () {
              state.contacts = state.contacts.filter(function (x) { return x.id !== delId; });
              saveState(); closeModal(); showToast('Contact deleted.', 'warn'); renderApp();
            };
          }
        );
      }
    });

    root.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.classList) return;

      if (t.hasAttribute && t.hasAttribute('data-cart-swap')) {
        var swIdx = Number(t.getAttribute('data-cart-swap'));
        var swItem = ui.pos.cart[swIdx];
        if (!swItem) return;
        var nextRowSwap = t.value;
        var swTank = findTank(swItem.tankId);
        if (nextRowSwap !== 'GAS_ONLY' && swItem.swapType === 'GAS_ONLY' && swTank) {
          var otherUsed = ui.pos.cart.reduce(function (s, c, i) {
            return (i !== swIdx && c.tankId === swTank.id && c.swapType !== 'GAS_ONLY') ? s + c.qty : s;
          }, 0);
          if (swTank.fullQty < otherUsed + swItem.qty) {
            showToast('Only ' + swTank.fullQty + ' Full left for ' + swTank.brand + '.', 'error');
            t.value = swItem.swapType;
            return;
          }
        }
        if (nextRowSwap === 'CROSS_SWAP') {
          var swOthers = swTank ? findSameWeightOtherTanks(swTank) : [];
          if (swOthers.length === 0) {
            showToast('Add another ' + sizeLabel(swItem.sizeKg) + ' brand in Settings to cross-swap.', 'warn');
            t.value = swItem.swapType;
            return;
          }
          swItem.swapType = 'CROSS_SWAP';
          var matchSw = swOthers.find(function (o) { return o.id === swItem.returnedTankId; });
          var pickSw = matchSw || swOthers[0];
          swItem.returnedTankId = pickSw.id;
          swItem.returnedBrand = pickSw.brand;
        } else {
          swItem.swapType = nextRowSwap;
          swItem.returnedTankId = '';
          swItem.returnedBrand = '';
        }
        renderApp();
        return;
      }

      if (t.hasAttribute && t.hasAttribute('data-cart-ret')) {
        var retIdx = Number(t.getAttribute('data-cart-ret'));
        var retItem = ui.pos.cart[retIdx];
        if (!retItem) return;
        var retTank = findTank(t.value);
        if (retTank) {
          retItem.returnedTankId = retTank.id;
          retItem.returnedBrand = retTank.brand;
          renderApp();
        }
        return;
      }
    });

    root.addEventListener('input', function (e) {
      var t = e.target;
      if (!t) return;

      if (t.id === 'hist-cust-search') {
        ui.history.customerSearch = t.value;
        clearTimeout(searchTimers.histCust);
        searchTimers.histCust = setTimeout(function () {
          var wrap = document.getElementById('hist-cust-list-wrap');
          if (!wrap) return;
          wrap.innerHTML = buildHistoryCustomersListHtml(
            getHistoryDateRange(),
            ui.history.customerCategory || 'ALL',
            Boolean(ui.history.showDeleted),
            ui.history.customerSearch
          );
        }, 150);
        return;
      }

      if (t.id === 'hist-search') {
        ui.history.search = t.value;
        clearTimeout(searchTimers.histOps);
        searchTimers.histOps = setTimeout(function () {
          var wrap = document.getElementById('hist-ops-list-wrap');
          if (!wrap) return;
          var res = buildHistoryOpsListHtml(
            getHistoryDateRange(),
            ui.history.opsCategory || 'ALL',
            Boolean(ui.history.showDeleted),
            ui.history.search
          );
          wrap.innerHTML = res.html;
          var expWrap = document.getElementById('hist-ops-exp-wrap');
          var expTot = document.getElementById('hist-ops-exp-total');
          if (expWrap) expWrap.hidden = !(res.total > 0);
          if (expTot) expTot.textContent = '-' + money(res.total);
        }, 150);
        return;
      }

      if (t.id === 'contact-search') {
        ui.contacts.search = t.value;
        clearTimeout(searchTimers.contacts);
        searchTimers.contacts = setTimeout(function () {
          var wrap = document.getElementById('contacts-list-wrap');
          if (!wrap) return;
          wrap.innerHTML = buildContactsListHtml(ui.contacts.search);
        }, 150);
      }
    });
  }

  var lastAndroidBackPressAt = 0;

  function bindCapacitorBackButton() {
    var plugins = getCapacitorPlugins();
    var capApp = plugins && plugins.App;
    if (!capApp || typeof capApp.addListener !== 'function') return;

    capApp.addListener('backButton', function () {
      // 1. Close any open modal in #modal-root
      var modalRoot = document.getElementById('modal-root');
      if (modalRoot && modalRoot.querySelector('#active-backdrop')) {
        closeModal();
        return;
      }

      // 2. Slide down mobile POS checkout sheet if open
      if (window.innerWidth <= 768 && ui.pos && ui.pos.sheetOpen) {
        ui.pos.sheetOpen = false;
        document.body.classList.remove('pos-sheet-locked');
        var shCard = document.getElementById('quick-pos-card');
        var shBg = document.getElementById('pos-sheet-backdrop');
        if (shCard) shCard.classList.remove('sheet-open');
        if (shBg) shBg.classList.remove('sheet-open');
        return;
      }

      // 3. Return to POS tab if on another tab
      if (ui.tab !== 'dashboard') {
        ui.tab = 'dashboard';
        renderApp();
        return;
      }

      // 4. Double-press within 2 seconds to exit app
      var now = Date.now();
      if (now - lastAndroidBackPressAt < 2000) {
        if (typeof capApp.exitApp === 'function') capApp.exitApp();
      } else {
        lastAndroidBackPressAt = now;
        showToast('Press back again to exit', 'info');
      }
    });
    // Re-check local calendar day when returning to foreground on Android APK
    if (typeof capApp.addListener === 'function') {
      capApp.addListener('appStateChange', function (st) {
        if (st && st.isActive) checkLocalDayRollover();
      });
    }
  }

  function checkLocalDayRollover() {
    var nowKey = todayKey();
    if (nowKey !== lastRenderedDate) {
      lastRenderedDate = nowKey;
      updateHeaderSalesPill();
      if (ui.tab === 'dashboard' || ui.tab === 'profit' || ui.tab === 'settings') {
        renderApp();
      }
    }
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) checkLocalDayRollover();
  });
  setInterval(checkLocalDayRollover, 30000);

  bindAppDelegation();
  bindCapacitorBackButton();
  lastRenderedDate = todayKey();
  renderApp();

  if (!state.settings.hasSeenTutorial) {
    setTimeout(openWelcomeTutorialModal, 180);
  }
})();
