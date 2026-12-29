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

  function getTodayLocalDateStr() {
    return todayKey();
  }

  function shiftDateKey(key, deltaDays) {
    var parts = String(key || '').split('-');
    var base = parts.length === 3
      ? new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
      : new Date();
    if (isNaN(base.getTime())) base = new Date();
    base.setDate(base.getDate() + (deltaDays || 0));
    return base.getFullYear() + '-' + String(base.getMonth() + 1).padStart(2, '0') + '-' + String(base.getDate()).padStart(2, '0');
  }

  function formatLedgerDateHeading(key) {
    var parts = String(key || '').split('-');
    if (parts.length !== 3) return key;
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (isNaN(d.getTime())) return key;
    return d.toLocaleDateString('en-PH', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
  }

  function formatLedgerDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var datePart = d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
    var timePart = d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
    return datePart + ' · ' + timePart;
  }

  function ledgerMoney(amount) {
    var sym = (state && state.settings && state.settings.currencySymbol) || '₱';
    var n = round2(amount);
    var abs = Math.abs(n).toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    return n < 0 ? '-' + sym + abs : sym + abs;
  }

  var DEFAULT_TAX_FILING_TYPES = [
    'BIR Annual Income Tax',
    'BIR Percentage Tax / VAT',
    "Mayor's / Business Permit",
    'Barangay Business Clearance',
    'BFP Fire Safety Inspection'
  ];
  var TAX_FREQUENCIES = ['Annual', 'Quarterly', 'Monthly', 'One-Time'];

  function isTaxExpenseCategory(cat) {
    return String(cat || '').trim().toLowerCase() === 'taxation';
  }

  function isTaxPaymentRecord(rec) {
    if (!rec || rec.type !== 'EXPENSE') return false;
    return Boolean(
      rec.isTaxPayment ||
      rec.isTaxEntry ||
      String(rec.category || '').trim().toLowerCase() === 'taxation'
    );
  }

  function buildTaxPaymentMethods() {
    var base = buildExpensePaymentMethods();
    var hasBank = base.some(function (m) {
      return String(m || '').trim().toLowerCase() === 'bank transfer';
    });
    if (!hasBank) base.push('Bank Transfer');
    return base;
  }

  function buildLocalIsoFromDateTime(dateStr, timeStr) {
    var cleanDate = String(dateStr || '').trim();
    var todayStr = getTodayLocalDateStr();
    var dp = cleanDate.split('-');
    if (dp.length !== 3) {
      cleanDate = todayStr;
      dp = cleanDate.split('-');
    }
    var y = Number(dp[0]), m = Number(dp[1]), d = Number(dp[2]);
    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
      return new Date().toISOString();
    }
    var cleanTime = String(timeStr || '').trim();
    if (cleanTime && /^\d{1,2}:\d{2}/.test(cleanTime)) {
      var tp = cleanTime.split(':');
      var hh = Math.min(23, Math.max(0, Number(tp[0]) || 0));
      var mm = Math.min(59, Math.max(0, Number(tp[1]) || 0));
      var dt = new Date(y, m - 1, d, hh, mm, 0, 0);
      return isNaN(dt.getTime()) ? new Date().toISOString() : dt.toISOString();
    }
    if (cleanDate === todayStr) {
      return new Date().toISOString();
    }
    var now = new Date();
    var pastDt = new Date(y, m - 1, d, now.getHours(), now.getMinutes(), now.getSeconds(), 0);
    return isNaN(pastDt.getTime()) ? new Date(y, m - 1, d, 12, 0, 0, 0).toISOString() : pastDt.toISOString();
  }

  function extractLocalTimeStr(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function syncLinkedRefillTimestamp(rec, nextIso) {
    if (!rec || !nextIso) return;
    if (rec.type === 'REFILL' && rec.linkedExpenseId) {
      var linkedExp = findRecord(rec.linkedExpenseId);
      if (linkedExp) linkedExp.timestamp = nextIso;
    } else if (rec.type === 'EXPENSE' && rec.linkedRefillId) {
      var linkedRef = findRecord(rec.linkedRefillId);
      if (linkedRef) linkedRef.timestamp = nextIso;
    }
  }

  function buildExpensePaymentMethods() {
    var methods = (state.settings.paymentMethods || []).filter(function (m) {
      return String(m || '').trim().toLowerCase() !== 'utang';
    });
    return methods.length > 0 ? methods : ['Cash', 'GCash', 'Maya'];
  }

  function buildTaxFieldsHtml(prefix, catValue, data) {
    var d = data || {};
    var show = isTaxExpenseCategory(catValue);
    var filingVal = String(d.taxFilingType || DEFAULT_TAX_FILING_TYPES[0]);
    var isPreset = DEFAULT_TAX_FILING_TYPES.indexOf(filingVal) !== -1;
    var selVal = isPreset ? filingVal : 'CUSTOM';
    var customVal = isPreset ? '' : filingVal;
    var periodVal = String(d.taxPeriod || new Date().getFullYear());
    var orVal = String(d.taxOrNumber || '');
    var freqVal = TAX_FREQUENCIES.indexOf(d.taxFrequency) !== -1 ? d.taxFrequency : 'Annual';

    var typeOpts = DEFAULT_TAX_FILING_TYPES.map(function (t) {
      return '<option value="' + esc(t) + '"' + (selVal === t ? ' selected' : '') + '>' + esc(t) + '</option>';
    }).join('') + '<option value="CUSTOM"' + (selVal === 'CUSTOM' ? ' selected' : '') + '>Custom…</option>';

    var freqOpts = TAX_FREQUENCIES.map(function (f) {
      return '<option value="' + esc(f) + '"' + (freqVal === f ? ' selected' : '') + '>' + esc(f) + '</option>';
    }).join('');

    return (
      '<div class="tax-fields-box stack-sm" id="' + prefix + '-tax-wrap"' + (show ? '' : ' hidden') + '>' +
        '<div class="tax-fields-title">Taxation &amp; Permit Details</div>' +
        '<div class="field">' +
          '<label for="' + prefix + '-tax-type">Tax / Filing Type</label>' +
          '<select id="' + prefix + '-tax-type" class="select">' + typeOpts + '</select>' +
        '</div>' +
        '<div class="field" id="' + prefix + '-tax-custom-wrap"' + (selVal === 'CUSTOM' ? '' : ' hidden') + '>' +
          '<label for="' + prefix + '-tax-custom">Custom Filing Type</label>' +
          '<input id="' + prefix + '-tax-custom" class="input" placeholder="e.g., DTI Business Name Renewal" value="' + esc(customVal) + '" />' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<div class="field">' +
            '<label for="' + prefix + '-tax-period">Covered Year / Period</label>' +
            '<input id="' + prefix + '-tax-period" class="input" placeholder="e.g., 2026 or Q4 2026" value="' + esc(periodVal) + '" />' +
          '</div>' +
          '<div class="field">' +
            '<label for="' + prefix + '-tax-freq">Payment Frequency</label>' +
            '<select id="' + prefix + '-tax-freq" class="select">' + freqOpts + '</select>' +
          '</div>' +
        '</div>' +
        '<div class="field">' +
          '<label for="' + prefix + '-tax-or">Official Receipt (OR) / Ref No.</label>' +
          '<input id="' + prefix + '-tax-or" class="input mono" placeholder="e.g., OR-2026-004812" value="' + esc(orVal) + '" />' +
        '</div>' +
      '</div>'
    );
  }

  function wireTaxFieldsToggle(prefix, catSelId) {
    var catSel = document.getElementById(catSelId);
    var wrap = document.getElementById(prefix + '-tax-wrap');
    var typeSel = document.getElementById(prefix + '-tax-type');
    var customWrap = document.getElementById(prefix + '-tax-custom-wrap');
    function syncVis() {
      if (wrap && catSel) wrap.hidden = !isTaxExpenseCategory(catSel.value);
      if (customWrap && typeSel) customWrap.hidden = typeSel.value !== 'CUSTOM';
    }
    if (catSel) catSel.addEventListener('change', syncVis);
    if (typeSel) typeSel.addEventListener('change', syncVis);
    syncVis();
  }

  function readTaxFieldsFromDom(prefix, catVal) {
    if (!isTaxExpenseCategory(catVal)) {
      return { isTaxEntry: false, taxFilingType: '', taxPeriod: '', taxOrNumber: '', taxFrequency: '' };
    }
    var typeEl = document.getElementById(prefix + '-tax-type');
    var customEl = document.getElementById(prefix + '-tax-custom');
    var periodEl = document.getElementById(prefix + '-tax-period');
    var orEl = document.getElementById(prefix + '-tax-or');
    var freqEl = document.getElementById(prefix + '-tax-freq');
    var rawType = typeEl ? typeEl.value : DEFAULT_TAX_FILING_TYPES[0];
    var filing = rawType === 'CUSTOM' ? String((customEl && customEl.value) || '').trim() : rawType;
    return {
      isTaxEntry: true,
      taxFilingType: filing || 'Taxation / Permit',
      taxPeriod: String((periodEl && periodEl.value) || '').trim(),
      taxOrNumber: String((orEl && orEl.value) || '').trim(),
      taxFrequency: String((freqEl && freqEl.value) || 'Annual').trim()
    };
  }

  function buildExpenseTaxChipsHtml(rec) {
    if (!rec || rec.type !== 'EXPENSE') return '';
    var chips = [];
    if (rec.taxFilingType) chips.push('<span class="ops-tax-chip">' + esc(rec.taxFilingType) + '</span>');
    if (rec.taxPeriod) chips.push('<span class="ops-tax-chip">Period: ' + esc(rec.taxPeriod) + '</span>');
    if (rec.taxOrNumber) chips.push('<span class="ops-tax-chip mono">OR# ' + esc(rec.taxOrNumber) + '</span>');
    if (rec.taxFrequency) chips.push('<span class="ops-tax-chip">' + esc(rec.taxFrequency) + '</span>');
    if (chips.length === 0) return '';
    return '<div class="tax-meta-chips">' + chips.join('') + '</div>';
  }

  function processPickedAttachmentFile(file, cb) {
    if (!file) { cb({ ok: false, error: 'No file selected.' }); return; }
    var isImg = String(file.type || '').indexOf('image/') === 0;
    if (isImg) {
      compressImageAttachment(file, function (res) {
        if (!res.ok) { cb({ ok: false, error: res.error || 'Could not attach image.' }); return; }
        cb({
          ok: true,
          item: {
            id: uid('att'),
            name: res.name,
            type: res.type,
            dataUrl: res.dataUrl,
            addedAt: new Date().toISOString()
          }
        });
      });
      return;
    }
    if (file.size > MAX_NON_IMAGE_ATTACHMENT_BYTES) {
      cb({ ok: false, error: 'File too large (max 1.5 MB for non-image files).' });
      return;
    }
    var rdr = new FileReader();
    rdr.onload = function (ev) {
      cb({
        ok: true,
        item: {
          id: uid('att'),
          name: String(file.name || 'attachment'),
          type: String(file.type || 'application/octet-stream'),
          dataUrl: String(ev.target.result || ''),
          addedAt: new Date().toISOString()
        }
      });
    };
    rdr.onerror = function () {
      cb({ ok: false, error: 'Could not read selected file.' });
    };
    rdr.readAsDataURL(file);
  }

  function buildDraftAttChipsHtml(list, removeAttr) {
    if (!Array.isArray(list) || list.length === 0) return '';
    return list.map(function (att) {
      var isImg = String(att.type || '').indexOf('image/') === 0;
      return (
        '<span class="cust-att-chip">' +
          '<span class="cust-att-open" style="cursor:default;">' +
            (isImg
              ? '<img class="cust-att-thumb" src="' + esc(att.dataUrl) + '" alt="' + esc(att.name) + '" />'
              : '<span class="cust-att-file-icon" aria-hidden="true">📄</span>') +
            '<span class="cust-att-name">' + esc(att.name) + '</span>' +
          '</span>' +
          '<button type="button" class="cust-att-rm" ' + removeAttr + '="' + esc(att.id) + '" aria-label="Remove attachment">×</button>' +
        '</span>'
      );
    }).join('');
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
    return 'Household';
  }

  function getSaleDeliveryStatus(rec) {
    if (rec && rec.type === 'SALE' && rec.deliveryStatus === 'PENDING') return 'PENDING';
    return 'DELIVERED';
  }

  function isSplitSale(rec) {
    return Boolean(rec && rec.type === 'SALE' && (rec.isSplitPayment || rec.paymentMethod === 'Cash + Utang'));
  }

  function getSaleUtangAmount(rec) {
    if (!rec || rec.type !== 'SALE') return 0;
    if (rec.paymentMethod === 'Utang') return Math.max(0, round2(toNum(rec.totalSales, 0)));
    if (isSplitSale(rec)) {
      if (rec.utangAmount !== undefined && rec.utangAmount !== null && Number.isFinite(Number(rec.utangAmount))) {
        return Math.max(0, round2(Number(rec.utangAmount)));
      }
      return Math.max(0, round2(toNum(rec.totalSales, 0) - toNum(rec.cashReceived, 0)));
    }
    return 0;
  }

  function getSaleCashPaid(rec) {
    if (!rec || rec.type !== 'SALE') return 0;
    if (rec.paymentMethod === 'Utang') return 0;
    if (isSplitSale(rec)) {
      return Math.max(0, round2(toNum(rec.cashReceived, 0)));
    }
    return Math.max(0, round2(toNum(rec.totalSales, 0)));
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
    ledger: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16v16H4z"/><path d="M9 4v16"/><path d="M13 9h4"/><path d="M13 13h4"/><path d="M13 17h3"/></svg>',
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
        ownerName: '',
        showWelcomeScreen: true,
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
      plantas: [],  // { id, name, brands: [{ tankId, pricePerKg }] }
      contacts: [], // { id, name, phone, address, note, defaultPriceType, createdAt }
      records: [],  // SALE | REFILL | RETURN | UTANG_PAYMENT | EXPENSE | STOCK_EDIT | REPAIR
      loans: [],    // { id, customerName, phone, tankId, brand, sizeKg, qtyLoaned, lastUpdated }
      utangs: [],   // { id, customerName, phone, balance, lastUpdated }
      ledgerNotes: {} // { "YYYY-MM-DD": "Per-date ledger note" }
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
          ownerName: String(raw.settings.ownerName || '').trim(),
          showWelcomeScreen: raw.settings.showWelcomeScreen === undefined ? true : Boolean(raw.settings.showWelcomeScreen),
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
            // Remove 'Taxation' from generic Store Expenses (keep 'Permits' & preserve existing tax records)
            cats = cats.filter(function (c) { return c.trim().toLowerCase() !== 'taxation'; });
            if (cats.length === 0) cats = base.settings.expenseCategories.slice();
            return cats;
          })(),
          lastRefillCheckDate: String(raw.settings.lastRefillCheckDate || ''),
          lastRefillSnoozeDate: String(raw.settings.lastRefillSnoozeDate || ''),
          lastBackupDate: String(raw.settings.lastBackupDate || ''),
          isSetupDone: Boolean(raw.settings.isSetupDone),
          hasSeenTutorial: Boolean(raw.settings.hasSeenTutorial)
        },
        tanks: tanks,
        plantas: (function () {
          var validTankIds = {};
          tanks.forEach(function (t) { validTankIds[t.id] = true; });
          var list = [];
          if (Array.isArray(raw.plantas)) {
            raw.plantas.forEach(function (p) {
              if (!p || typeof p !== 'object') return;
              var pName = String(p.name || '').trim();
              if (!pName) return;
              var seenBrandIds = {};
              var pBrands = [];
              if (Array.isArray(p.brands)) {
                p.brands.forEach(function (b) {
                  if (!b || !b.tankId) return;
                  var tid = String(b.tankId);
                  if (!validTankIds[tid] || seenBrandIds[tid]) return;
                  seenBrandIds[tid] = true;
                  pBrands.push({
                    tankId: tid,
                    pricePerKg: Math.max(0, round2(toNum(b.pricePerKg, 0)))
                  });
                });
              }
              list.push({
                id: String(p.id || uid('planta')),
                name: pName,
                brands: pBrands
              });
            });
          }
          return list;
        })(),
        contacts: contacts,
        records: raw.records.map(function (r) {
          if (!r || typeof r !== 'object') return r;
          var noteVal = r.notes != null ? String(r.notes) : (r.note != null ? String(r.note) : '');
          r.notes = noteVal;
          if (r.note == null) r.note = noteVal;
          if (!Array.isArray(r.attachments)) r.attachments = [];
          if (r.type === 'SALE') {
            r.deliveryStatus = r.deliveryStatus === 'PENDING' ? 'PENDING' : 'DELIVERED';
            if (r.deliveredAt == null) r.deliveredAt = null;
          }
          if (r.type === 'REFILL' || Boolean(r.isPlantaRefill || String(r.category || '').trim().toLowerCase() === 'planta refill')) {
            if (r.plantaId === undefined) r.plantaId = null;
            if (r.plantaName == null) r.plantaName = '';
          }
          if (r.type === 'EXPENSE' && !r.paymentMethod) {
            r.paymentMethod = 'Cash';
          }
          if (r.type === 'EXPENSE' && (r.isTaxPayment || r.isTaxEntry || String(r.category || '').trim().toLowerCase() === 'taxation')) {
            r.isTaxPayment = true;
            r.isTaxEntry = true;
            r.category = 'Taxation';
          }
          return r;
        }),
        loans: raw.loans,
        utangs: raw.utangs,
        ledgerNotes: (function () {
          var out = {};
          if (raw.ledgerNotes && typeof raw.ledgerNotes === 'object' && !Array.isArray(raw.ledgerNotes)) {
            Object.keys(raw.ledgerNotes).forEach(function (k) {
              var val = raw.ledgerNotes[k];
              if (val == null) return;
              var s = String(val);
              if (s.trim()) out[String(k)] = s;
            });
          }
          return out;
        })()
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
      saleDate: getTodayLocalDateStr(),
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
      breakdownMode: 'BRAND_SIZE', // BRAND_SIZE | PRICE_TIER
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
      opsPlanta: 'ALL',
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
    ledger: {
      date: getTodayLocalDateStr(),
      autoTodayDate: getTodayLocalDateStr(),
      filter: 'ALL'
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
    var pendingCount = 0;
    for (var i = 0; i < state.records.length; i++) {
      var r = state.records[i];
      if (r.type === 'SALE' && !r.deleted && String(r.customerName || '').trim().toLowerCase() === norm) {
        if (getSaleDeliveryStatus(r) === 'PENDING') pendingCount += 1;
      }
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
    return { orders: orders, spent: round2(spent), loaned: loaned, utang: round2(utang), pendingCount: pendingCount };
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

  function addLoanEntry(customerName, phone, tank, qty, timestampIso) {
    if (!qty || qty <= 0) return;
    var iso = timestampIso || new Date().toISOString();
    var normName = customerName.trim().toLowerCase();
    for (var i = 0; i < state.loans.length; i++) {
      var l = state.loans[i];
      if (l.customerName.trim().toLowerCase() === normName && l.tankId === tank.id) {
        l.qtyLoaned += qty;
        l.lastUpdated = iso;
        if (!l.loanedAt) l.loanedAt = iso;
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
      loanedAt: iso,
      lastUpdated: iso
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

  function getCustomerLiveUtang(customerName) {
    var normName = String(customerName || '').trim().toLowerCase();
    for (var i = 0; i < state.utangs.length; i++) {
      if (state.utangs[i].customerName.trim().toLowerCase() === normName) {
        return Math.max(0, round2(state.utangs[i].balance));
      }
    }
    return 0;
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

    var utangToAdd = getSaleUtangAmount(rec);
    if (utangToAdd > 0) {
      addUtangBalance(rec.customerName || 'Customer', rec.customerPhone || '', utangToAdd);
      rec.remainingBalanceAfter = getCustomerLiveUtang(rec.customerName || 'Customer');
    } else {
      rec.remainingBalanceAfter = null;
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
    var utangToReverse = getSaleUtangAmount(rec);
    if (utangToReverse > 0) {
      adjustUtangBalance(rec.customerName, -utangToReverse);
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
    var isSplit = isSplitSale(rec);
    var isCash = rec.paymentMethod === 'Cash';
    var statusClass = rec.deleted ? 'voided' : (isSplit ? 'partial' : (isUtang ? 'utang' : 'paid'));
    var statusLabel = rec.deleted ? 'VOIDED' : (isSplit ? 'PARTIAL' : (isUtang ? 'UTANG' : 'PAID'));
    var receiptNo = formatReceiptId(rec);
    var changeVal = getSaleChangeDue(rec);
    var cashVal = toNum(rec.cashReceived, toNum(rec.totalSales, 0));
    var utangVal = getSaleUtangAmount(rec);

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
        (isSplit
          ? '<div class="receipt-row" style="margin-top:4px;"><span>Cash Paid</span><span>' + esc(money(cashVal)) + '</span></div>' +
            '<div class="receipt-row receipt-bold" style="color:#92400e;"><span>Remaining Utang</span><span>' + esc(money(utangVal)) + '</span></div>'
          : (isCash
              ? '<div class="receipt-row" style="margin-top:4px;"><span>Cash Received</span><span>' + esc(money(cashVal)) + '</span></div>' +
                '<div class="receipt-row receipt-bold"><span>Change Due</span><span>' + esc(money(changeVal)) + '</span></div>'
              : (isUtang
                  ? '<div class="receipt-row" style="margin-top:4px;"><span>Status</span><span style="font-weight:700;">UNPAID (UTANG)</span></div>'
                  : '<div class="receipt-row" style="margin-top:4px;"><span>Status</span><span style="font-weight:700;">Paid via ' + esc(rec.paymentMethod) + '</span></div>'
                )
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
    var isSplit = isSplitSale(rec);
    var isCash = rec.paymentMethod === 'Cash';
    var statusLabel = rec.deleted ? 'VOIDED' : (isSplit ? 'PARTIAL' : (isUtang ? 'UTANG' : 'PAID'));
    var receiptNo = formatReceiptId(rec);
    var changeVal = getSaleChangeDue(rec);
    var cashVal = toNum(rec.cashReceived, toNum(rec.totalSales, 0));
    var utangVal = getSaleUtangAmount(rec);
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
    if (isSplit) {
      lines.push('Cash Paid: ' + money(cashVal));
      lines.push('Remaining Utang: ' + money(utangVal));
    } else if (isCash) {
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
    var isSplit = isSplitSale(rec);
    var isCash = rec.paymentMethod === 'Cash';
    var statusLabel = rec.deleted ? 'VOIDED' : (isSplit ? 'PARTIAL' : (isUtang ? 'UTANG' : 'PAID'));
    var receiptNo = formatReceiptId(rec);
    var changeVal = getSaleChangeDue(rec);
    var cashVal = toNum(rec.cashReceived, toNum(rec.totalSales, 0));
    var utangVal = getSaleUtangAmount(rec);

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
    if (isSplit) {
      addRow('Cash Paid', money(cashVal), '500 13px ' + fontMono, '600 13px ' + fontMono, '#334155', '#065f46', 21);
      addRow('Remaining Utang', money(utangVal), '500 13px ' + fontMono, '800 14px ' + fontMono, '#334155', '#92400e', 22);
    } else if (isCash) {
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
          '<tr><td style="padding:6px 0;font-weight:700;">Gross Gas Profit</td><td style="text-align:right;font-weight:700;">' + esc(money(data.grossProfit)) + '</td></tr>' +
          '<tr><td style="padding:6px 0;">Less: Store Expenses &amp; Taxes</td><td style="text-align:right;">-' + esc(money(data.profitExpensesTotal)) + '</td></tr>' +
          '<tr style="border-top:2px solid #000;"><td style="padding:8px 0;font-size:15px;font-weight:800;">Actual Net Profit</td><td style="text-align:right;font-size:15px;font-weight:800;">' + esc(money(data.netProfit)) + '</td></tr>' +
          '<tr><td style="padding:6px 0;color:#475569;">Planta Refill Outlay (Inventory restock — not deducted from profit)</td><td style="text-align:right;color:#475569;">' + esc(money(data.plantaRefillTotal)) + '</td></tr>' +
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

  function dateKeyToIsoWeek(dateKeyOrDate) {
    var d = typeof dateKeyOrDate === 'string' ? parseLocalDateKey(dateKeyOrDate) : new Date(dateKeyOrDate.getTime());
    d.setHours(0, 0, 0, 0);
    // Shift to Thursday of current ISO week
    var dayNum = d.getDay() || 7;
    d.setDate(d.getDate() + 4 - dayNum);
    var yearStart = new Date(d.getFullYear(), 0, 1);
    var weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return d.getFullYear() + '-W' + String(weekNo).padStart(2, '0');
  }

  function isoWeekToMondayKey(val) {
    var s = String(val || '').trim();
    var m = s.match(/^(\d{4})-W(\d{2})$/i);
    if (m) {
      var year = Number(m[1]);
      var week = Number(m[2]);
      if (year >= 1970 && week >= 1 && week <= 53) {
        var jan4 = new Date(year, 0, 4);
        jan4.setHours(0, 0, 0, 0);
        var jan4Day = jan4.getDay() || 7;
        var mon1 = new Date(year, 0, 4 - (jan4Day - 1));
        mon1.setDate(mon1.getDate() + (week - 1) * 7);
        return fmtLocalDate(mon1);
      }
    }
    // Safe fallback for Android WebViews returning YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      return getMondayKey(s);
    }
    return getMondayKey(new Date());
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
    var totalExpenses = 0, plantaRefillTotal = 0, generalStoreExpenses = 0, taxPaymentsTotal = 0;
    var tanksSold = 0, totalWeightKgSold = 0, cashCollected = 0, utangCollected = 0;
    var byBrand = {};
    var byBrandSize = {};
    var byPriceType = {
      RETAILER: { label: 'Retailer / Business', qty: 0, sales: 0, profit: 0 },
      CONSUMER: { label: 'Household', qty: 0, sales: 0, profit: 0 },
      SPECIAL: { label: 'Special Price', qty: 0, sales: 0, profit: 0 }
    };
    var buckets = {};
    var firstHour = null;
    var lastHour = null;
    var hourRangeLabel = '';
    var firstDateKey = null;
    var lastDateKey = null;
    var trimmedRangeLabel = '';

    // Pre-scan active SALE, EXPENSE, REFILL, and UTANG_PAYMENT records to trim X-axis dynamically
    if (mode === 'today') {
      for (var pi = 0; pi < state.records.length; pi++) {
        var pr = state.records[pi];
        if (!pr || (pr.deleted && !pr.keepNumbers)) continue;
        if (pr.type !== 'SALE' && pr.type !== 'EXPENSE' && pr.type !== 'REFILL' && pr.type !== 'UTANG_PAYMENT') continue;
        var pdk = dateKeyFromIso(pr.timestamp);
        if (pdk < startKey || pdk > endKey) continue;
        var pdt = new Date(pr.timestamp);
        if (isNaN(pdt.getTime())) continue;
        var ph = pdt.getHours();
        if (firstHour === null || ph < firstHour) firstHour = ph;
        if (lastHour === null || ph > lastHour) lastHour = ph;
      }
      if (firstHour !== null && lastHour !== null) {
        for (var hr = firstHour; hr <= lastHour; hr++) {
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
        hourRangeLabel = firstHour === lastHour
          ? formatHourLabel(firstHour)
          : (formatHourLabel(firstHour) + ' – ' + formatHourLabel(lastHour));
        trimmedRangeLabel = hourRangeLabel;
      }
    } else {
      for (var di = 0; di < state.records.length; di++) {
        var dr = state.records[di];
        if (!dr || (dr.deleted && !dr.keepNumbers)) continue;
        if (dr.type !== 'SALE' && dr.type !== 'EXPENSE' && dr.type !== 'REFILL' && dr.type !== 'UTANG_PAYMENT') continue;
        var ddk = dateKeyFromIso(dr.timestamp);
        if (!ddk || ddk < startKey || ddk > endKey) continue;
        if (firstDateKey === null || ddk < firstDateKey) firstDateKey = ddk;
        if (lastDateKey === null || ddk > lastDateKey) lastDateKey = ddk;
      }
      if (firstDateKey !== null && lastDateKey !== null) {
        var curD = parseLocalDateKey(firstDateKey);
        var endD = parseLocalDateKey(lastDateKey);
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
        trimmedRangeLabel = firstDateKey === lastDateKey
          ? formatShortDate(firstDateKey)
          : (formatShortDate(firstDateKey) + ' – ' + formatShortDate(lastDateKey));
      }
    }

    function getBucketForRecord(rec, dk) {
      if (mode === 'today') {
        var dt = new Date(rec.timestamp);
        if (isNaN(dt.getTime())) return null;
        return buckets[String(dt.getHours()).padStart(2, '0')] || null;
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
        cashCollected += getSaleCashPaid(r);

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

          var bsSize = round2(toNum(it.sizeKg, 11));
          var bsKey = String(it.brand || 'LPG').trim().toLowerCase() + '__' + bsSize;
          if (!byBrandSize[bsKey]) {
            byBrandSize[bsKey] = {
              key: bsKey,
              brand: String(it.brand || 'LPG').trim(),
              sizeKg: bsSize,
              label: String(it.brand || 'LPG').trim() + ' ' + sizeLabel(bsSize),
              qty: 0,
              sales: 0,
              profit: 0
            };
          }
          byBrandSize[bsKey].qty += iq;
          byBrandSize[bsKey].sales += toNum(it.lineSales, 0);
          byBrandSize[bsKey].profit += toNum(it.lineProfit, 0);

          var pt = it.priceType === 'RETAILER' ? 'RETAILER' : (it.priceType === 'SPECIAL' ? 'SPECIAL' : 'CONSUMER');
          byPriceType[pt].qty += iq;
          byPriceType[pt].sales += toNum(it.lineSales, 0);
          byPriceType[pt].profit += toNum(it.lineProfit, 0);
        }
      } else if (r.type === 'EXPENSE') {
        var expAmt = Math.max(0, round2(toNum(r.amount, 0)));
        totalExpenses += expAmt;
        if (isPlantaRefillExpense(r)) {
          // Inventory restock — excluded from Actual Net Profit so tank Puhunan is not double-counted
          plantaRefillTotal += expAmt;
        } else if (isTaxPaymentRecord(r)) {
          taxPaymentsTotal += expAmt;
          if (bkt) bkt.expenses += expAmt;
        } else {
          generalStoreExpenses += expAmt;
          if (bkt) bkt.expenses += expAmt;
        }
      } else if (r.type === 'UTANG_PAYMENT') {
        utangCollected += toNum(r.amount, 0);
        cashCollected += toNum(r.amount, 0);
      }
    }

    var profitExpensesTotal = round2(generalStoreExpenses + taxPaymentsTotal);
    var netProfit = round2(grossProfit - profitExpensesTotal);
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
      generalStoreExpenses: round2(generalStoreExpenses),
      taxPaymentsTotal: round2(taxPaymentsTotal),
      profitExpensesTotal: profitExpensesTotal,
      netProfit: netProfit,
      tanksSold: tanksSold,
      avgWeightKg: avgWeightKg,
      cashCollected: round2(cashCollected),
      utangCollected: round2(utangCollected),
      totalUnpaidUtang: round2(totalUnpaidUtang),
      byBrand: Object.keys(byBrand).map(function (k) { return byBrand[k]; }).sort(function (a, b) { return b.profit - a.profit; }),
      byBrandSize: Object.keys(byBrandSize).map(function (k) {
        var x = byBrandSize[k];
        return {
          key: x.key,
          brand: x.brand,
          sizeKg: x.sizeKg,
          label: x.label,
          qty: Math.round(x.qty),
          sales: round2(x.sales),
          profit: round2(x.profit)
        };
      }).sort(function (a, b) { return b.sales - a.sales; }),
      byPriceType: byPriceType,
      series: series,
      hourRangeLabel: hourRangeLabel,
      trimmedRangeLabel: trimmedRangeLabel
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

  /* ---------- 7-Tab Navigation Shell ---------- */

  var NAV_ITEMS = [
    { id: 'dashboard', label: 'POS', mobile: 'POS', icon: ICONS.home },
    { id: 'ledger', label: 'Ledger', mobile: 'Ledger', icon: ICONS.ledger },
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
            '<div class="field"><label>Household</label><input class="input mono setup-tank" type="number" min="0" step="1" data-idx="' + idx + '" data-field="consumerPrice" value="' + esc(row.consumerPrice) + '" /></div>' +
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
            '<div class="field"><label>Household Price</label><input class="input mono qp-tank" type="number" min="0" step="1" data-tid="' + esc(t.id) + '" data-field="consumerPrice" value="' + esc(t.consumerPrice) + '" /></div>' +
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
            '<button type="button" class="seg-btn ' + (ui.pos.priceType === 'CONSUMER' ? 'active' : '') + '" data-price-type="CONSUMER">Household</button>' +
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
                  '<div class="field modal-top-date-field">' +
                    '<label for="pos-sale-date">Sale Date</label>' +
                    '<input id="pos-sale-date" class="input" type="date" value="' + esc(ui.pos.saleDate || getTodayLocalDateStr()) + '" />' +
                  '</div>' +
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
        '<button type="button" class="btn btn-tax btn-grow" id="open-tax-btn"><span class="pos-desktop-inline">+ Tax Payment</span><span class="pos-mobile-inline">+ Tax</span></button>' +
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
    var openTax = document.getElementById('open-tax-btn');
    if (refillYes) refillYes.onclick = openRefillModal;
    if (openRefill) openRefill.onclick = openRefillModal;
    if (refillLater) refillLater.onclick = function () {
      state.settings.lastRefillSnoozeDate = todayKey();
      saveState();
      renderApp();
    };
    if (openExp) openExp.onclick = function () { openExpenseModal(null); };
    if (openTax) openTax.onclick = function () { openTaxPaymentModal(); };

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
        if (nextTier === 'SPECIAL' && ui.pos.cart.length > 0) {
          var missingSpecial = [];
          ui.pos.cart.forEach(function (it) {
            var tank = findTank(it.tankId);
            if (tank && getSellingPrice(tank, 'SPECIAL') <= 0) {
              var lbl = tank.brand + ' ' + sizeLabel(tank.sizeKg);
              if (missingSpecial.indexOf(lbl) === -1) missingSpecial.push(lbl);
            }
          });
          if (missingSpecial.length > 0) {
            showToast('Set Special Price for ' + missingSpecial.join(', ') + ' in Settings first.', 'error');
            return;
          }
        }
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
          showToast('Set ' + priceTypeName(nextTier) + ' price for all brands in Settings first.', 'warn');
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
    var saleDateInp = document.getElementById('pos-sale-date');
    if (saleDateInp) saleDateInp.onchange = function () {
      ui.pos.saleDate = String(saleDateInp.value || '').trim() || getTodayLocalDateStr();
    };

    updateSukliDisplay();

    var checkoutBtn = document.getElementById('pos-checkout-btn');
    if (checkoutBtn) checkoutBtn.onclick = function () {
      if (ui.pos.cart.length === 0) return;

      // 0. Guard Special Price: strictly block checkout if any SPECIAL item has unset / ₱0 price
      var badSpecial = [];
      ui.pos.cart.forEach(function (it) {
        if (it.priceType === 'SPECIAL' || ui.pos.priceType === 'SPECIAL') {
          var tk = findTank(it.tankId);
          var sp = tk ? getSellingPrice(tk, 'SPECIAL') : 0;
          if (toNum(it.unitPrice, 0) <= 0 || sp <= 0) {
            var lbl = (it.brand || (tk && tk.brand) || 'Brand') + ' ' + sizeLabel(it.sizeKg || (tk && tk.sizeKg) || 0);
            if (badSpecial.indexOf(lbl) === -1) badSpecial.push(lbl);
          }
        }
      });
      if (badSpecial.length > 0) {
        showToast('Set Special Price for ' + badSpecial.join(', ') + ' in Settings first.', 'error');
        return;
      }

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

      function finalizePosSale(rec, opts) {
        var applied = applySaleEffects(rec);
        if (!applied.ok) { showToast(applied.error, 'error'); return; }

        // Auto-save new customer into Contacts!
        autoSaveContact(rec.customerName, rec.customerPhone, ui.pos.cart[0].priceType);

        state.records.unshift(rec);
        ui.pos.cart = [];
        ui.pos.cashReceived = '';
        ui.pos.selectedContactId = '';
        ui.pos.customerName = '';
        ui.pos.customerPhone = '';
        ui.pos.note = '';
        ui.pos.saleDate = getTodayLocalDateStr();
        ui.pos.sheetOpen = false;
        ui.pos.errors = { customer: '', cash: '' };
        saveState();
        if (opts && opts.toastMsg) {
          showToast(opts.toastMsg, 'success');
        }
        if (tutorial.active && tutorial.step === 2) {
          tutorial.step = 3;
          showToast('Swap done! Full -1, Empty +1.', 'success');
          renderApp();
          return;
        }
        renderApp();
        showReceiptModal(rec);
      }

      // 3. Required Cash Received / Split Payment confirmation for Cash payments
      var cashReceived = round2(totals.totalSales);
      var changeDue = 0;
      var cphone = ui.pos.customerPhone.trim();
      if (isCash) {
        var rawCash = String(ui.pos.cashReceived || '').trim();
        var parsedCash = rawCash === '' ? NaN : toNum(rawCash, NaN);
        if (rawCash === '' || !isFinite(parsedCash) || parsedCash <= 0) {
          var cashErr = 'Insufficient cash received';
          ui.pos.errors.cash = cashErr;
          syncPosInlineError('pos-cash', 'pos-cash-err', cashErr);
          updateSukliDisplay();
          showToast(cashErr, 'error');
          var cashEl = document.getElementById('pos-cash');
          if (cashEl) { cashEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); cashEl.focus(); }
          return;
        }
        var paidToday = round2(parsedCash);
        var cartTotal = round2(totals.totalSales);
        if (paidToday < cartTotal) {
          if (isWalkInName(cname)) {
            var splitWalkErr = 'Enter a real Customer Name first before recording remaining Utang.';
            ui.pos.errors.customer = splitWalkErr;
            syncPosInlineError('pos-cust', 'pos-cust-err', splitWalkErr);
            showToast(splitWalkErr, 'error');
            var custElSplit = document.getElementById('pos-cust');
            if (custElSplit) { custElSplit.scrollIntoView({ behavior: 'smooth', block: 'center' }); custElSplit.focus(); }
            return;
          }
          var shortfall = round2(cartTotal - paidToday);
          openModal('Split Payment Confirmation',
            '<div class="stack-sm">' +
              '<p style="margin:0;line-height:1.5;color:#1e293b;">Cash received (<strong class="mono">' + esc(money(paidToday)) + '</strong>) is <strong class="mono text-red">' + esc(money(shortfall)) + '</strong> short of the <strong class="mono">' + esc(money(cartTotal)) + '</strong> total. Record the remaining <strong class="mono text-red">' + esc(money(shortfall)) + '</strong> as Utang for <strong>' + esc(cname) + '</strong>?</p>' +
              '<div class="btn-row">' +
                '<button type="button" class="btn btn-primary btn-grow" id="split-confirm-btn">Record Remaining as Utang</button>' +
                '<button type="button" class="btn" id="split-cancel-btn">Cancel</button>' +
              '</div>' +
            '</div>',
            function () {
              document.getElementById('split-cancel-btn').onclick = closeModal;
              document.getElementById('split-confirm-btn').onclick = function () {
                closeModal();
                var splitRec = {
                  id: uid('sale'),
                  type: 'SALE',
                  timestamp: buildLocalIsoFromDateTime(ui.pos.saleDate, ''),
                  items: ui.pos.cart.map(function (c) { return Object.assign({}, c); }),
                  totalSales: cartTotal,
                  totalPuhunan: totals.totalPuhunan,
                  grossProfit: totals.totalProfit,
                  paymentMethod: 'Cash + Utang',
                  isSplitPayment: true,
                  cashReceived: paidToday,
                  utangAmount: shortfall,
                  changeDue: 0,
                  sukli: 0,
                  customerName: cname,
                  customerPhone: cphone,
                  note: ui.pos.note.trim(),
                  deliveryStatus: 'PENDING',
                  deliveredAt: null,
                  deleted: false,
                  keepNumbers: false
                };
                finalizePosSale(splitRec, {
                  toastMsg: 'Split sale saved! Cash Paid: ' + money(paidToday) + ' · Utang: ' + money(shortfall)
                });
              };
            }
          );
          return;
        }
        cashReceived = paidToday;
        changeDue = round2(cashReceived - cartTotal);
      }

      var rec = {
        id: uid('sale'),
        type: 'SALE',
        timestamp: buildLocalIsoFromDateTime(ui.pos.saleDate, ''),
        items: ui.pos.cart.map(function (c) { return Object.assign({}, c); }),
        totalSales: totals.totalSales,
        totalPuhunan: totals.totalPuhunan,
        grossProfit: totals.totalProfit,
        paymentMethod: ui.pos.paymentMethod,
        isSplitPayment: false,
        cashReceived: round2(cashReceived),
        utangAmount: isUtang ? round2(totals.totalSales) : 0,
        changeDue: round2(changeDue),
        sukli: round2(changeDue),
        customerName: cname,
        customerPhone: cphone,
        note: ui.pos.note.trim(),
        deliveryStatus: 'PENDING',
        deliveredAt: null,
        deleted: false,
        keepNumbers: false
      };

      finalizePosSale(rec);
    };
  }

  /* ---------- Quick Modals (Refill, Edit Stock, Expense) ---------- */

  function isPlantaRefillExpense(r) {
    if (!r || r.type !== 'EXPENSE') return false;
    return Boolean(r.isPlantaRefill || String(r.category || '').trim().toLowerCase() === 'planta refill');
  }

  /* ---------- Multi-Planta Helpers ---------- */

  function findPlanta(id) {
    var target = String(id || '');
    for (var i = 0; i < (state.plantas || []).length; i++) {
      if (state.plantas[i].id === target) return state.plantas[i];
    }
    return null;
  }

  function getPlantaBrandsResolved(planta) {
    if (!planta || !Array.isArray(planta.brands)) return [];
    var out = [];
    planta.brands.forEach(function (b) {
      if (!b || !b.tankId) return;
      var t = findTank(b.tankId);
      if (!t) return;
      out.push({
        tank: t,
        pricePerKg: Math.max(0, round2(toNum(b.pricePerKg, t.angkatPerKg)))
      });
    });
    return out;
  }

  function getRefillPlantaDisplay(r) {
    if (!r) return '';
    var snap = String(r.plantaName || '').trim();
    if (snap) return snap;
    if (r.plantaId) {
      var found = findPlanta(r.plantaId);
      if (found) return found.name;
    }
    return '';
  }

  function matchesOpsPlanta(r, plantaFilter) {
    if (!plantaFilter || plantaFilter === 'ALL') return true;
    var isRefillRec = r && (r.type === 'REFILL' || isPlantaRefillExpense(r));
    if (!isRefillRec) return false;
    var pid = r.plantaId ? String(r.plantaId) : '';
    var pNameNorm = String(r.plantaName || '').trim().toLowerCase();
    if (plantaFilter === 'LEGACY') {
      return !pid && !pNameNorm;
    }
    if (plantaFilter.indexOf('ID:') === 0) {
      return pid === plantaFilter.slice(3);
    }
    if (plantaFilter.indexOf('NAME:') === 0) {
      return !pid && pNameNorm === plantaFilter.slice(5);
    }
    return pid === plantaFilter;
  }

  function buildOpsPlantaOptions(selected) {
    var activeIds = {};
    var savedOpts = (state.plantas || []).map(function (p) {
      activeIds[p.id] = true;
      var val = 'ID:' + p.id;
      return '<option value="' + esc(val) + '"' + (selected === val ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('');

    // Gather deleted historical Plantas that still appear on refill/expense records
    var deletedSeen = {};
    var deletedOptsList = [];
    var legacyCount = 0;
    state.records.forEach(function (r) {
      if (!r || (r.type !== 'REFILL' && !isPlantaRefillExpense(r))) return;
      var pid = r.plantaId ? String(r.plantaId) : '';
      var pName = String(r.plantaName || '').trim();
      if (!pid && !pName) {
        legacyCount += 1;
        return;
      }
      if (pid && activeIds[pid]) return;
      var key = pid ? ('ID:' + pid) : ('NAME:' + pName.toLowerCase());
      if (deletedSeen[key]) return;
      deletedSeen[key] = true;
      deletedOptsList.push({
        value: key,
        label: (pName || 'Removed Planta') + ' (Deleted)'
      });
    });

    var deletedOpts = deletedOptsList.map(function (d) {
      return '<option value="' + esc(d.value) + '"' + (selected === d.value ? ' selected' : '') + '>' + esc(d.label) + '</option>';
    }).join('');

    var legacyLabel = legacyCount > 0 ? 'Legacy Refills (' + legacyCount + ')' : 'Legacy Refills';
    return (
      '<option value="ALL"' + (!selected || selected === 'ALL' ? ' selected' : '') + '>All Plantas</option>' +
      (savedOpts ? '<optgroup label="Saved Plantas">' + savedOpts + '</optgroup>' : '') +
      (deletedOpts ? '<optgroup label="Past / Deleted Plantas">' + deletedOpts + '</optgroup>' : '') +
      '<option value="LEGACY"' + (selected === 'LEGACY' ? ' selected' : '') + '>' + esc(legacyLabel) + '</option>'
    );
  }

  function openPlantaEditorModal(existing, onSaved) {
    var isEdit = Boolean(existing);
    var pName = isEdit ? String(existing.name || '') : '';
    var existingMap = {};
    if (isEdit && Array.isArray(existing.brands)) {
      existing.brands.forEach(function (b) {
        if (b && b.tankId) existingMap[b.tankId] = Math.max(0, round2(toNum(b.pricePerKg, 0)));
      });
    }

    var brandChecksHtml = state.tanks.length === 0
      ? '<div class="warn-box">Add at least one brand/tank in Settings before assigning brands to a Planta.</div>'
      : state.tanks.map(function (t) {
          var isChecked = Object.prototype.hasOwnProperty.call(existingMap, t.id);
          var rateVal = isChecked ? existingMap[t.id] : Math.max(0, round2(toNum(t.angkatPerKg, 0)));
          return (
            '<div class="planta-brand-pick-row' + (isChecked ? ' selected' : '') + '" data-pb-row="' + esc(t.id) + '">' +
              '<label class="planta-brand-check">' +
                '<input type="checkbox" class="planta-brand-cb" data-tid="' + esc(t.id) + '"' + (isChecked ? ' checked' : '') + ' />' +
                '<span class="tank-card-title-row">' + brandChipHtml(t.brand) + '<strong>' + esc(t.brand + ' ' + sizeLabel(t.sizeKg)) + '</strong></span>' +
              '</label>' +
              '<div class="planta-rate-wrap">' +
                '<label for="pb-rate-' + esc(t.id) + '">Angkat (₱/kg)</label>' +
                '<input id="pb-rate-' + esc(t.id) + '" class="input mono planta-rate-inp" type="number" min="0" step="0.5" data-tid="' + esc(t.id) + '" value="' + esc(rateVal) + '"' + (isChecked ? '' : ' disabled') + ' />' +
              '</div>' +
            '</div>'
          );
        }).join('');

    openModal(isEdit ? 'Edit Planta — ' + pName : 'Add New Planta',
      '<div class="stack-sm">' +
        '<div class="field">' +
          '<label for="pe-name">Planta / Supplier Name</label>' +
          '<input id="pe-name" class="input" value="' + esc(pName) + '" placeholder="e.g., Planta A, Petron Depot" />' +
        '</div>' +
        '<div class="stack-sm">' +
          '<div class="field-label" style="margin-bottom:0;">Assigned Brands &amp; Angkat Price per Kg</div>' +
          '<p class="muted" style="font-size:12px;">Check the brands this Planta supplies. The same brand can belong to multiple Plantas with different ₱/kg rates.</p>' +
          '<div class="stack-sm">' + brandChecksHtml + '</div>' +
        '</div>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-grow" id="pe-cancel">Cancel</button>' +
          '<button type="button" class="btn btn-primary btn-grow" id="pe-save">' + (isEdit ? 'Save Planta Changes' : 'Save Planta') + '</button>' +
        '</div>' +
      '</div>',
      function () {
        document.querySelectorAll('.planta-brand-cb').forEach(function (cb) {
          cb.onchange = function () {
            var tid = cb.getAttribute('data-tid');
            var row = document.querySelector('[data-pb-row="' + tid + '"]');
            var rateInp = document.querySelector('.planta-rate-inp[data-tid="' + tid + '"]');
            if (row) row.classList.toggle('selected', cb.checked);
            if (rateInp) rateInp.disabled = !cb.checked;
          };
        });
        document.getElementById('pe-cancel').onclick = function () {
          closeModal();
        };
        document.getElementById('pe-save').onclick = function () {
          var nameVal = (document.getElementById('pe-name').value || '').trim();
          if (!nameVal) {
            showToast('Enter a Planta name.', 'error');
            var nmEl = document.getElementById('pe-name');
            if (nmEl) nmEl.focus();
            return;
          }
          var selectedBrands = [];
          var cbs = document.querySelectorAll('.planta-brand-cb');
          for (var i = 0; i < cbs.length; i++) {
            if (!cbs[i].checked) continue;
            var tid = cbs[i].getAttribute('data-tid');
            var rEl = document.querySelector('.planta-rate-inp[data-tid="' + tid + '"]');
            var rate = rEl ? Math.max(0, round2(toNum(rEl.value, 0))) : 0;
            selectedBrands.push({ tankId: tid, pricePerKg: rate });
          }
          if (selectedBrands.length === 0) {
            showToast('Assign at least 1 cylinder brand to this Planta.', 'error');
            return;
          }

          var savedObj;
          if (isEdit) {
            existing.name = nameVal;
            existing.brands = selectedBrands;
            savedObj = existing;
          } else {
            savedObj = {
              id: uid('planta'),
              name: nameVal,
              brands: selectedBrands
            };
            if (!Array.isArray(state.plantas)) state.plantas = [];
            state.plantas.push(savedObj);
          }
          saveState();
          showToast(isEdit ? 'Planta updated!' : 'Added Planta "' + nameVal + '".', 'success');
          if (typeof onSaved === 'function') {
            onSaved(savedObj);
          } else {
            closeModal();
            renderApp();
          }
        };
      }
    );
  }

  function openRemovePlantaModal(planta) {
    if (!planta) return;
    openModal('Delete Planta?',
      '<div class="stack-sm">' +
        '<p class="muted">Delete <strong>' + esc(planta.name) + '</strong> from your saved refilling suppliers?</p>' +
        '<div class="warn-box">Past refill and expense records in History will keep their saved <strong>' + esc(planta.name) + '</strong> name tag and stay intact.</div>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-grow" id="rm-planta-cancel">Cancel</button>' +
          '<button type="button" class="btn btn-danger btn-grow" id="rm-planta-yes">Delete Planta</button>' +
        '</div>' +
      '</div>',
      function () {
        document.getElementById('rm-planta-cancel').onclick = closeModal;
        document.getElementById('rm-planta-yes').onclick = function () {
          state.plantas = (state.plantas || []).filter(function (x) { return x.id !== planta.id; });
          saveState();
          closeModal();
          showToast('Deleted Planta "' + planta.name + '". Past history kept.', 'warn');
          renderApp();
        };
      }
    );
  }

  function openRefillModal(selectedPlantaId, preservedNote, preservedDate) {
    if (state.tanks.length === 0) { showToast('Add a tank first in Settings.', 'error'); return; }
    if (!Array.isArray(state.plantas) || state.plantas.length === 0) {
      openModal('Nakargahan — Log Refills',
        '<div class="stack-sm">' +
          '<div class="empty-state" style="padding:18px 12px;">' +
            '<div class="empty-state-title">No Plantas added yet</div>' +
            '<p class="empty-state-sub">Add a refilling supplier (Planta) first to assign which brands it supplies and its ₱/kg angkat rates.</p>' +
          '</div>' +
          '<button type="button" class="btn btn-primary btn-full" id="refill-add-first-planta">+ Add Your First Planta</button>' +
          '<button type="button" class="btn btn-full" id="refill-empty-close">Cancel</button>' +
        '</div>',
        function () {
          document.getElementById('refill-add-first-planta').onclick = function () {
            openPlantaEditorModal(null, function (createdPlanta) {
              openRefillModal(createdPlanta ? createdPlanta.id : '');
            });
          };
          document.getElementById('refill-empty-close').onclick = closeModal;
        }
      );
      return;
    }

    var activePlanta = findPlanta(selectedPlantaId) || state.plantas[0];
    var assignedBrands = getPlantaBrandsResolved(activePlanta);
    var plantaSelectOpts = state.plantas.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === activePlanta.id ? ' selected' : '') + '>' + esc(p.name) + ' (' + getPlantaBrandsResolved(p).length + ' brands)</option>';
    }).join('');

    var rowsHtml = assignedBrands.length === 0
      ? '<div class="warn-box stack-sm" style="margin:0;">' +
          '<span><strong>' + esc(activePlanta.name) + '</strong> has no assigned cylinder brands right now.</span>' +
          '<button type="button" class="btn btn-primary" id="refill-edit-planta-brands">Assign Brands to ' + esc(activePlanta.name) + '</button>' +
        '</div>'
      : assignedBrands.map(function (entry) {
          var t = entry.tank;
          var rate = entry.pricePerKg;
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
                  '<input class="input mono refill-rate-inp" type="number" min="0" step="0.5" data-tid="' + esc(t.id) + '" value="' + esc(rate) + '" />' +
                '</div>' +
              '</div>' +
              '<div class="refill-row-foot">' +
                '<span class="muted mono">Formula: <span id="ref-formula-' + esc(t.id) + '">0 × ' + esc(sizeLabel(t.sizeKg)) + ' × ' + esc(money(rate)) + '</span></span>' +
                '<strong class="mono refill-subtotal" id="ref-sub-' + esc(t.id) + '">' + esc(money(0)) + '</strong>' +
              '</div>' +
            '</div>'
          );
        }).join('');

    openModal('Nakargahan — Log Refills',
      '<div class="stack-sm">' +
        '<div class="field modal-top-date-field">' +
          '<label for="refill-date">Refill Date</label>' +
          '<input id="refill-date" class="input" type="date" value="' + esc(preservedDate || getTodayLocalDateStr()) + '" />' +
        '</div>' +
        '<div class="planta-select-box">' +
          '<div class="field">' +
            '<label for="refill-planta-select">Select Planta (Supplier)</label>' +
            '<select id="refill-planta-select" class="select">' + plantaSelectOpts + '</select>' +
          '</div>' +
          '<div class="muted" style="font-size:11.5px;">Showing only brands assigned to <strong>' + esc(activePlanta.name) + '</strong>. Confirming always updates each refilled brand\'s active Puhunan.</div>' +
        '</div>' +
        rowsHtml +
        '<div class="refill-grand-total-box">' +
          '<div>' +
            '<div class="refill-grand-label">Grand Total to Pay at ' + esc(activePlanta.name) + '</div>' +
            '<div class="muted" style="font-size:11.5px;">Auto-logged to History → Store Expenses (Planta Refill — ' + esc(activePlanta.name) + ')</div>' +
          '</div>' +
          '<strong class="mono refill-grand-val" id="refill-grand-total">' + esc(money(0)) + '</strong>' +
        '</div>' +
        '<label class="refill-sync-check">' +
          '<input type="checkbox" id="refill-sync-rates" />' +
          '<span>Also save edited ₱/kg as this Planta\'s new default rate</span>' +
        '</label>' +
        '<div class="field"><label>Note (Optional)</label><input id="refill-note" class="input" value="' + esc(preservedNote || '') + '" placeholder="e.g., Supplier pickup receipt #104" /></div>' +
        '<button type="button" class="btn btn-green btn-full" id="refill-save-btn"' + (assignedBrands.length === 0 ? ' disabled' : '') + '>Save Refilled Tanks &amp; Log Expense</button>' +
      '</div>',
      function () {
        var plantaSel = document.getElementById('refill-planta-select');
        if (plantaSel) {
          plantaSel.onchange = function () {
            var curNote = document.getElementById('refill-note') ? document.getElementById('refill-note').value : '';
            var curDate = document.getElementById('refill-date') ? document.getElementById('refill-date').value : getTodayLocalDateStr();
            openRefillModal(plantaSel.value, curNote, curDate);
          };
        }

        var editBrandsBtn = document.getElementById('refill-edit-planta-brands');
        if (editBrandsBtn) {
          editBrandsBtn.onclick = function () {
            openPlantaEditorModal(activePlanta, function (updated) {
              openRefillModal(updated ? updated.id : activePlanta.id);
            });
          };
        }

        function recalcRefillTotals() {
          var grand = 0;
          assignedBrands.forEach(function (entry) {
            var t = entry.tank;
            var qEl = document.querySelector('.refill-inp[data-tid="' + t.id + '"]');
            var rEl = document.querySelector('.refill-rate-inp[data-tid="' + t.id + '"]');
            var qty = qEl ? Math.max(0, Math.floor(toNum(qEl.value, 0))) : 0;
            var rate = rEl ? Math.max(0, round2(toNum(rEl.value, 0))) : entry.pricePerKg;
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

        var saveBtn = document.getElementById('refill-save-btn');
        if (saveBtn) saveBtn.onclick = function () {
          var entries = [];
          var grandTotal = 0;
          var savePlantaDefaults = Boolean(document.getElementById('refill-sync-rates') && document.getElementById('refill-sync-rates').checked);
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

          // Always update refilled brands' active angkatPerKg (Puhunan = sizeKg × angkatPerKg)
          entries.forEach(function (e) {
            var t = findTank(e.tankId);
            if (t) {
              t.emptyQty -= e.qty;
              t.fullQty += e.qty;
              t.angkatPerKg = e.pricePerKg;
            }
          });

          // Optional: persist edited ₱/kg rates back into this Planta's saved brand list
          if (savePlantaDefaults && activePlanta && Array.isArray(activePlanta.brands)) {
            activePlanta.brands.forEach(function (pb) {
              var rEl = document.querySelector('.refill-rate-inp[data-tid="' + pb.tankId + '"]');
              if (rEl) pb.pricePerKg = Math.max(0, round2(toNum(rEl.value, pb.pricePerKg)));
            });
          }

          var chosenRefDate = document.getElementById('refill-date') ? document.getElementById('refill-date').value : getTodayLocalDateStr();
          var nowIso = buildLocalIsoFromDateTime(chosenRefDate, '');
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
            plantaId: activePlanta.id,
            plantaName: activePlanta.name,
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
            plantaId: activePlanta.id,
            plantaName: activePlanta.name,
            linkedRefillId: refillId,
            timestamp: nowIso,
            category: 'Planta Refill',
            paymentMethod: 'Cash',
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
          updateHeaderSalesPill();
          showToast('Refills from ' + activePlanta.name + ' saved & logged (' + money(grandTotal) + ')!', 'success');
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
    if (name.toLowerCase() === 'taxation') return { ok: false, error: 'Use the dedicated "+ Tax Payment" button for Taxation entries.' };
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
    var payOptsList = buildExpensePaymentMethods();
    var defaultCat = state.settings.expenseCategories[0] || 'Other';
    var d = (draft && typeof draft === 'object' && typeof draft.category === 'string')
      ? draft
      : {
          date: getTodayLocalDateStr(),
          category: defaultCat,
          paymentMethod: payOptsList[0] || 'Cash',
          amount: '',
          note: '',
          attachments: []
        };
    if (String(d.category || '').trim().toLowerCase() === 'taxation') {
      d.category = defaultCat;
    }
    var draftAtts = Array.isArray(d.attachments) ? d.attachments.slice() : [];
    var chosenPay = payOptsList.indexOf(d.paymentMethod) !== -1 ? d.paymentMethod : (payOptsList[0] || 'Cash');
    var payOptsHtml = payOptsList.map(function (m) {
      return '<option value="' + esc(m) + '"' + (m === chosenPay ? ' selected' : '') + '>' + esc(m) + '</option>';
    }).join('');
    var initChips = buildDraftAttChipsHtml(draftAtts, 'data-exp-att-rm');

    openModal('Add Store Expense',
      '<div class="stack-sm">' +
        '<div class="field modal-top-date-field">' +
          '<label for="exp-date">Date Paid / Expense Date</label>' +
          '<input id="exp-date" class="input" type="date" value="' + esc(d.date || getTodayLocalDateStr()) + '" />' +
        '</div>' +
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
        '<div class="form-grid-2">' +
          '<div class="field"><label for="exp-amt">Amount (' + esc(state.settings.currencySymbol) + ')</label><input id="exp-amt" class="input mono" type="number" min="0.01" step="0.01" placeholder="0" value="' + esc(d.amount) + '" /></div>' +
          '<div class="field"><label for="exp-method">Payment Method</label><select id="exp-method" class="select">' + payOptsHtml + '</select></div>' +
        '</div>' +
        '<div class="field"><label for="exp-note">Note (Optional)</label><input id="exp-note" class="input" placeholder="e.g., Monthly rent, electricity bill, delivery fuel" value="' + esc(d.note) + '" /></div>' +
        '<div class="field">' +
          '<label>Receipt Photo / File (Optional)</label>' +
          '<div class="exp-attach-bar">' +
            '<label class="cust-tx-cam-btn" title="Take photo of receipt" aria-label="Take photo with rear camera">' +
              '<span aria-hidden="true">📷</span>' +
              '<input type="file" id="exp-cam-inp" accept="image/*" capture="environment" hidden />' +
            '</label>' +
            '<label class="cust-tx-attach-btn" title="Attach receipt image or PDF">' +
              '<span>📎 Attach Receipt</span>' +
              '<input type="file" id="exp-file-inp" accept="image/*,.pdf,.doc,.docx,.txt" hidden />' +
            '</label>' +
            '<span class="muted" style="font-size:11.5px;">Optional proof</span>' +
          '</div>' +
          '<div class="cust-att-chips" id="exp-att-chips"' + (initChips ? '' : ' hidden') + '>' + initChips + '</div>' +
        '</div>' +
        '<button type="button" class="btn btn-primary btn-full" id="exp-save-btn">Save Store Expense</button>' +
      '</div>',
      function () {
        function refreshExpChips() {
          var wrap = document.getElementById('exp-att-chips');
          if (!wrap) return;
          var html = buildDraftAttChipsHtml(draftAtts, 'data-exp-att-rm');
          wrap.innerHTML = html;
          wrap.hidden = !html;
        }

        function handleExpFile(inp) {
          var file = inp && inp.files && inp.files[0];
          if (inp) inp.value = '';
          if (!file) return;
          processPickedAttachmentFile(file, function (res) {
            if (!res.ok) { showToast(res.error, 'error'); return; }
            draftAtts.push(res.item);
            refreshExpChips();
            showToast('Receipt attached.', 'success');
          });
        }
        var camEl = document.getElementById('exp-cam-inp');
        var fileEl = document.getElementById('exp-file-inp');
        if (camEl) camEl.onchange = function () { handleExpFile(camEl); };
        if (fileEl) fileEl.onchange = function () { handleExpFile(fileEl); };

        var chipsWrap = document.getElementById('exp-att-chips');
        if (chipsWrap) {
          chipsWrap.addEventListener('click', function (ev) {
            var rm = ev.target && ev.target.closest ? ev.target.closest('[data-exp-att-rm]') : null;
            if (!rm) return;
            var id = rm.getAttribute('data-exp-att-rm');
            draftAtts = draftAtts.filter(function (x) { return x.id !== id; });
            refreshExpChips();
          });
        }

        function captureDraft() {
          return {
            date: document.getElementById('exp-date').value || getTodayLocalDateStr(),
            category: document.getElementById('exp-cat').value,
            paymentMethod: document.getElementById('exp-method').value,
            amount: document.getElementById('exp-amt').value,
            note: document.getElementById('exp-note').value,
            attachments: draftAtts.slice()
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
          var catVal = document.getElementById('exp-cat').value;
          var payVal = document.getElementById('exp-method').value || 'Cash';
          var noteVal = (document.getElementById('exp-note').value || '').trim();
          var dateVal = document.getElementById('exp-date').value || getTodayLocalDateStr();
          var newRec = {
            id: uid('exp'),
            type: 'EXPENSE',
            isTaxPayment: false,
            timestamp: buildLocalIsoFromDateTime(dateVal, ''),
            category: catVal,
            paymentMethod: payVal,
            amount: amt,
            note: noteVal,
            notes: noteVal,
            attachments: draftAtts.slice(),
            deleted: false,
            keepNumbers: false
          };
          state.records.unshift(newRec);
          if (!saveState()) {
            state.records.shift();
            return;
          }
          closeModal();
          showToast('Store expense saved.', 'success');
          renderApp();
        };
      }
    );
  }

  function openTaxPaymentModal() {
    var payOptsList = buildTaxPaymentMethods();
    var payOptsHtml = payOptsList.map(function (m) {
      return '<option value="' + esc(m) + '">' + esc(m) + '</option>';
    }).join('');
    var draftAtts = [];

    openModal('Record Tax Payment',
      '<div class="stack-sm">' +
        '<div class="field modal-top-date-field modal-top-tax-date">' +
          '<label for="tax-date">Date Paid</label>' +
          '<input id="tax-date" class="input" type="date" value="' + esc(getTodayLocalDateStr()) + '" />' +
        '</div>' +
        buildTaxFieldsHtml('tax', 'Taxation', {
          taxFilingType: DEFAULT_TAX_FILING_TYPES[0],
          taxPeriod: String(new Date().getFullYear()),
          taxOrNumber: '',
          taxFrequency: 'Annual'
        }) +
        '<div class="form-grid-2">' +
          '<div class="field">' +
            '<label for="tax-amt">Amount Paid (' + esc(state.settings.currencySymbol) + ')</label>' +
            '<input id="tax-amt" class="input mono" type="number" min="0.01" step="0.01" placeholder="0.00" />' +
          '</div>' +
          '<div class="field">' +
            '<label for="tax-method">Payment Method</label>' +
            '<select id="tax-method" class="select">' + payOptsHtml + '</select>' +
          '</div>' +
        '</div>' +
        '<div class="field">' +
          '<label for="tax-note">Notes (Optional)</label>' +
          '<input id="tax-note" class="input" placeholder="e.g., Paid at RDO / eFPS confirmation" />' +
        '</div>' +
        '<div class="field">' +
          '<label>Receipt Photo / File (Optional)</label>' +
          '<div class="exp-attach-bar">' +
            '<label class="cust-tx-cam-btn" title="Take photo of official receipt" aria-label="Take photo with rear camera">' +
              '<span aria-hidden="true">📷</span>' +
              '<input type="file" id="tax-cam-inp" accept="image/*" capture="environment" hidden />' +
            '</label>' +
            '<label class="cust-tx-attach-btn" title="Attach receipt image or PDF">' +
              '<span>📎 Attach Receipt</span>' +
              '<input type="file" id="tax-file-inp" accept="image/*,.pdf,.doc,.docx,.txt" hidden />' +
            '</label>' +
            '<span class="muted" style="font-size:11.5px;">Audit-ready OR copy</span>' +
          '</div>' +
          '<div class="cust-att-chips" id="tax-att-chips" hidden></div>' +
        '</div>' +
        '<button type="button" class="btn btn-tax-solid btn-full" id="tax-save-btn">Save Tax Payment</button>' +
      '</div>',
      function () {
        var typeSel = document.getElementById('tax-tax-type');
        var customWrap = document.getElementById('tax-tax-custom-wrap');
        if (typeSel && customWrap) {
          typeSel.addEventListener('change', function () {
            customWrap.hidden = typeSel.value !== 'CUSTOM';
          });
          customWrap.hidden = typeSel.value !== 'CUSTOM';
        }

        function refreshTaxChips() {
          var wrap = document.getElementById('tax-att-chips');
          if (!wrap) return;
          var html = buildDraftAttChipsHtml(draftAtts, 'data-tax-att-rm');
          wrap.innerHTML = html;
          wrap.hidden = !html;
        }
        function handleTaxFile(inp) {
          var file = inp && inp.files && inp.files[0];
          if (inp) inp.value = '';
          if (!file) return;
          processPickedAttachmentFile(file, function (res) {
            if (!res.ok) { showToast(res.error, 'error'); return; }
            draftAtts.push(res.item);
            refreshTaxChips();
            showToast('Receipt attached.', 'success');
          });
        }
        var camEl = document.getElementById('tax-cam-inp');
        var fileEl = document.getElementById('tax-file-inp');
        if (camEl) camEl.onchange = function () { handleTaxFile(camEl); };
        if (fileEl) fileEl.onchange = function () { handleTaxFile(fileEl); };

        var chipsWrap = document.getElementById('tax-att-chips');
        if (chipsWrap) {
          chipsWrap.addEventListener('click', function (ev) {
            var rm = ev.target && ev.target.closest ? ev.target.closest('[data-tax-att-rm]') : null;
            if (!rm) return;
            var id = rm.getAttribute('data-tax-att-rm');
            draftAtts = draftAtts.filter(function (x) { return x.id !== id; });
            refreshTaxChips();
          });
        }

        document.getElementById('tax-save-btn').onclick = function () {
          var amt = round2(toNum(document.getElementById('tax-amt').value, 0));
          if (amt <= 0) { showToast('Enter an amount paid greater than 0.', 'error'); return; }
          var dateVal = document.getElementById('tax-date').value || getTodayLocalDateStr();
          var payVal = document.getElementById('tax-method').value || 'Cash';
          var noteVal = (document.getElementById('tax-note').value || '').trim();
          var txInfo = readTaxFieldsFromDom('tax', 'Taxation');
          var newRec = {
            id: uid('tax'),
            type: 'EXPENSE',
            isTaxPayment: true,
            isTaxEntry: true,
            timestamp: buildLocalIsoFromDateTime(dateVal, ''),
            category: 'Taxation',
            taxFilingType: txInfo.taxFilingType,
            taxPeriod: txInfo.taxPeriod,
            taxOrNumber: txInfo.taxOrNumber,
            taxFrequency: txInfo.taxFrequency,
            paymentMethod: payVal,
            amount: amt,
            note: noteVal,
            notes: noteVal,
            attachments: draftAtts.slice(),
            deleted: false,
            keepNumbers: false
          };
          state.records.unshift(newRec);
          if (!saveState()) {
            state.records.shift();
            return;
          }
          closeModal();
          showToast('Tax payment saved! Subtracted from Net Profit.', 'success');
          renderApp();
        };
      }
    );
  }

  function openEditTaxPaymentModal(rec) {
    var initDate = dateKeyFromIso(rec.timestamp) || getTodayLocalDateStr();
    var initTime = extractLocalTimeStr(rec.timestamp);
    var payOptsList = buildTaxPaymentMethods();
    var chosenPay = payOptsList.indexOf(rec.paymentMethod) !== -1 ? rec.paymentMethod : (payOptsList[0] || 'Cash');
    var payOptsHtml = payOptsList.map(function (m) {
      return '<option value="' + esc(m) + '"' + (m === chosenPay ? ' selected' : '') + '>' + esc(m) + '</option>';
    }).join('');
    var editAtts = Array.isArray(rec.attachments) ? rec.attachments.slice() : [];
    var initChips = buildDraftAttChipsHtml(editAtts, 'data-etax-att-rm');

    openModal('Edit Tax Payment',
      '<div class="stack-sm">' +
        '<div class="form-grid-2 modal-top-date-field modal-top-tax-date">' +
          '<div class="field"><label for="etax-date">Date Paid</label><input id="etax-date" class="input" type="date" value="' + esc(initDate) + '" /></div>' +
          '<div class="field"><label for="etax-time">Time</label><input id="etax-time" class="input" type="time" value="' + esc(initTime) + '" /></div>' +
        '</div>' +
        buildTaxFieldsHtml('etax', 'Taxation', rec) +
        '<div class="form-grid-2">' +
          '<div class="field"><label for="etax-amt">Amount Paid (' + esc(state.settings.currencySymbol) + ')</label><input id="etax-amt" class="input mono" type="number" min="0.01" step="0.01" value="' + esc(rec.amount) + '" /></div>' +
          '<div class="field"><label for="etax-method">Payment Method</label><select id="etax-method" class="select">' + payOptsHtml + '</select></div>' +
        '</div>' +
        '<div class="field"><label for="etax-note">Notes (Optional)</label><input id="etax-note" class="input" value="' + esc(rec.note || '') + '" /></div>' +
        '<div class="field">' +
          '<label>Receipt Photo / File</label>' +
          '<div class="exp-attach-bar">' +
            '<label class="cust-tx-cam-btn" title="Take receipt photo" aria-label="Take receipt photo">' +
              '<span aria-hidden="true">📷</span>' +
              '<input type="file" id="etax-cam-inp" accept="image/*" capture="environment" hidden />' +
            '</label>' +
            '<label class="cust-tx-attach-btn" title="Attach receipt image or PDF">' +
              '<span>📎 Attach Receipt</span>' +
              '<input type="file" id="etax-file-inp" accept="image/*,.pdf,.doc,.docx,.txt" hidden />' +
            '</label>' +
          '</div>' +
          '<div class="cust-att-chips" id="etax-att-chips"' + (initChips ? '' : ' hidden') + '>' + initChips + '</div>' +
        '</div>' +
        '<button type="button" class="btn btn-tax-solid btn-full" id="etax-save">Save Tax Payment Changes</button>' +
      '</div>',
      function () {
        var typeSel = document.getElementById('etax-tax-type');
        var customWrap = document.getElementById('etax-tax-custom-wrap');
        if (typeSel && customWrap) {
          typeSel.addEventListener('change', function () {
            customWrap.hidden = typeSel.value !== 'CUSTOM';
          });
          customWrap.hidden = typeSel.value !== 'CUSTOM';
        }

        function refreshEtaxChips() {
          var wrap = document.getElementById('etax-att-chips');
          if (!wrap) return;
          var html = buildDraftAttChipsHtml(editAtts, 'data-etax-att-rm');
          wrap.innerHTML = html;
          wrap.hidden = !html;
        }
        function handleEtaxFile(inp) {
          var file = inp && inp.files && inp.files[0];
          if (inp) inp.value = '';
          if (!file) return;
          processPickedAttachmentFile(file, function (res) {
            if (!res.ok) { showToast(res.error, 'error'); return; }
            editAtts.push(res.item);
            refreshEtaxChips();
            showToast('Receipt attached.', 'success');
          });
        }
        var camEl = document.getElementById('etax-cam-inp');
        var fileEl = document.getElementById('etax-file-inp');
        if (camEl) camEl.onchange = function () { handleEtaxFile(camEl); };
        if (fileEl) fileEl.onchange = function () { handleEtaxFile(fileEl); };

        var chipsWrap = document.getElementById('etax-att-chips');
        if (chipsWrap) {
          chipsWrap.addEventListener('click', function (ev) {
            var rm = ev.target && ev.target.closest ? ev.target.closest('[data-etax-att-rm]') : null;
            if (!rm) return;
            var id = rm.getAttribute('data-etax-att-rm');
            editAtts = editAtts.filter(function (x) { return x.id !== id; });
            refreshEtaxChips();
          });
        }

        document.getElementById('etax-save').onclick = function () {
          var amt = round2(toNum(document.getElementById('etax-amt').value, 0));
          if (amt <= 0) { showToast('Enter an amount paid greater than 0.', 'error'); return; }
          var nextDate = document.getElementById('etax-date').value || initDate;
          var nextTime = document.getElementById('etax-time').value || initTime;
          var txInfo = readTaxFieldsFromDom('etax', 'Taxation');
          rec.timestamp = buildLocalIsoFromDateTime(nextDate, nextTime);
          rec.isTaxPayment = true;
          rec.isTaxEntry = true;
          rec.category = 'Taxation';
          rec.taxFilingType = txInfo.taxFilingType;
          rec.taxPeriod = txInfo.taxPeriod;
          rec.taxOrNumber = txInfo.taxOrNumber;
          rec.taxFrequency = txInfo.taxFrequency;
          rec.paymentMethod = document.getElementById('etax-method').value || 'Cash';
          rec.amount = amt;
          rec.note = (document.getElementById('etax-note').value || '').trim();
          rec.notes = rec.note;
          rec.attachments = editAtts.slice();
          if (!saveState()) return;
          closeModal();
          showToast('Tax payment & profit updated.', 'success');
          renderApp();
        };
      }
    );
  }

  /* ---------- TAB 2: Profit & What-If (Inline SVG Charts) ---------- */

  function renderProfitTrendSvg(series) {
    if (!series || series.length === 0) {
      return emptyStateHtml('chart', 'No transactions in this range', 'Sales, expenses, and refills appear here automatically.');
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
    var dailyExpenses = days > 0 ? data.profitExpensesTotal / days : 0;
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

  function renderProfitBreakdownSvg(data) {
    var mode = ui.profit.breakdownMode === 'PRICE_TIER' ? 'PRICE_TIER' : 'BRAND_SIZE';
    var items = [];
    if (mode === 'BRAND_SIZE') {
      var palette = ['#d97706', '#059669', '#2563eb', '#7c3aed', '#0f766e', '#ea580c'];
      items = (data.byBrandSize || []).map(function (b, idx) {
        return {
          label: b.label,
          qty: b.qty,
          sales: round2(b.sales),
          profit: round2(b.profit),
          color: palette[idx % palette.length]
        };
      });
    } else {
      var pt = data.byPriceType;
      items = [
        { label: 'Retailer / Business', qty: Math.round(pt.RETAILER.qty), sales: round2(pt.RETAILER.sales), profit: round2(pt.RETAILER.profit), color: '#0f172a' },
        { label: 'Household', qty: Math.round(pt.CONSUMER.qty), sales: round2(pt.CONSUMER.sales), profit: round2(pt.CONSUMER.profit), color: '#059669' },
        { label: 'Special Price', qty: Math.round(pt.SPECIAL.qty), sales: round2(pt.SPECIAL.sales), profit: round2(pt.SPECIAL.profit), color: '#7c3aed' }
      ].filter(function (x) { return x.qty > 0 || x.sales > 0; });
    }

    var toggleHtml =
      '<div class="breakdown-head">' +
        '<div>' +
          '<h2 class="card-title">' + (mode === 'BRAND_SIZE' ? 'Sales by Cylinder Brand & Size' : 'Sales by Price Tier') + '</h2>' +
          '<p class="card-subtitle">Bar length reflects Sales Total (₱) for the selected period.</p>' +
        '</div>' +
        '<div class="chart-mode-pills" role="group" aria-label="Breakdown chart view">' +
          '<button type="button" class="chart-mode-btn ' + (mode === 'BRAND_SIZE' ? 'active' : '') + '" data-breakdown-mode="BRAND_SIZE">By Brand &amp; Size</button>' +
          '<button type="button" class="chart-mode-btn ' + (mode === 'PRICE_TIER' ? 'active' : '') + '" data-breakdown-mode="PRICE_TIER">By Price Tier</button>' +
        '</div>' +
      '</div>';

    if (items.length === 0) {
      return toggleHtml + emptyStateHtml('chart', 'No sales in this range', 'Completed sales appear here automatically.');
    }

    var maxSales = Math.max.apply(null, items.map(function (it) { return Math.max(1, it.sales); }));
    var w = 680;
    var padX = 8;
    var barMaxW = w - padX * 2;
    var rowH = 62;
    var topPad = 8;
    var totalH = topPad + items.length * rowH + 6;

    var rowsSvg = items.map(function (it, idx) {
      var y = topPad + idx * rowH;
      var ratio = it.sales > 0 ? Math.max(0.025, it.sales / maxSales) : 0;
      var fillW = Math.round(barMaxW * ratio);
      var profitColor = it.profit >= 0 ? '#059669' : '#dc2626';
      var tanksText = it.qty + ' ' + (it.qty === 1 ? 'tank' : 'tanks');
      var statsText = tanksText + '  ·  Sales ' + money(it.sales) + '  ·  Profit ' + money(it.profit);
      return (
        '<g transform="translate(0,' + y + ')">' +
          '<text x="' + padX + '" y="16" font-size="14" font-weight="700" fill="#0f172a">' + esc(it.label) + '</text>' +
          '<text x="' + (w - padX) + '" y="16" text-anchor="end" font-size="12.5" font-weight="600" fill="#475569" class="mono">' +
            '<tspan fill="#334155">' + esc(tanksText) + '</tspan>' +
            '<tspan fill="#94a3b8"> · </tspan>' +
            '<tspan fill="#0f172a" font-weight="700">Sales ' + esc(money(it.sales)) + '</tspan>' +
            '<tspan fill="#94a3b8"> · </tspan>' +
            '<tspan fill="' + profitColor + '" font-weight="700">Profit ' + esc(money(it.profit)) + '</tspan>' +
          '</text>' +
          '<rect x="' + padX + '" y="26" width="' + barMaxW + '" height="18" rx="9" fill="#f1f5f9" />' +
          (fillW > 0
            ? '<rect x="' + padX + '" y="26" width="' + fillW + '" height="18" rx="9" fill="' + it.color + '" />'
            : '') +
          '<title>' + esc(it.label + ' — ' + statsText) + '</title>' +
        '</g>'
      );
    }).join('');

    return (
      toggleHtml +
      '<div class="breakdown-svg-wrap">' +
        '<svg class="breakdown-svg" viewBox="0 0 ' + w + ' ' + totalH + '" role="img" aria-label="' + esc(mode === 'BRAND_SIZE' ? 'Sales by Cylinder Brand and Size horizontal bar chart' : 'Sales by Price Tier horizontal bar chart') + '">' +
          rowsSvg +
        '</svg>' +
      '</div>'
    );
  }

  function renderProfitTab() {
    var range = getProfitDateRange();
    var data = computeProfit(range.start, range.end, { mode: range.mode });

    var pickerHtml = '';
    if (ui.profit.preset === 'week') {
      pickerHtml =
        '<div class="range-picker-row">' +
          '<button type="button" class="btn range-nav-btn" id="prof-week-prev" aria-label="Previous week">‹</button>' +
          '<div class="field range-picker-field">' +
            '<label for="prof-week-date">Select Week (Mon–Sun)</label>' +
            '<input id="prof-week-date" class="input" type="week" value="' + esc(dateKeyToIsoWeek(range.weekStart)) + '" />' +
          '</div>' +
          '<button type="button" class="btn range-nav-btn" id="prof-week-next" aria-label="Next week">›</button>' +
        '</div>' +
        '<div class="muted mono" style="font-size:12px;">Showing: <strong>' + esc(data.trimmedRangeLabel || range.label) + '</strong>' + (data.trimmedRangeLabel ? ' <span class="muted">(Week: ' + esc(range.label) + ')</span>' : ' · No transactions yet') + '</div>';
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
        '<div class="muted mono" style="font-size:12px;">Showing: <strong>' + esc(data.trimmedRangeLabel || range.label) + '</strong>' + (data.trimmedRangeLabel ? ' <span class="muted">(' + esc(range.label) + ')</span>' : ' · No transactions yet') + '</div>';
    } else if (ui.profit.preset === 'custom') {
      pickerHtml =
        '<div class="form-grid-2">' +
          '<div class="field"><label for="prof-start">From Date</label><input id="prof-start" class="input" type="date" value="' + esc(range.start) + '" /></div>' +
          '<div class="field"><label for="prof-end">To Date</label><input id="prof-end" class="input" type="date" value="' + esc(range.end) + '" /></div>' +
        '</div>' +
        (data.trimmedRangeLabel
          ? '<div class="muted mono" style="font-size:12px;">Showing: <strong>' + esc(data.trimmedRangeLabel) + '</strong></div>'
          : '<div class="muted mono" style="font-size:12px;">No transactions recorded yet in this date range</div>');
    } else {
      pickerHtml = data.hourRangeLabel
        ? '<div class="muted mono" style="font-size:12px;">Showing hourly trend (<strong>' + esc(data.hourRangeLabel) + '</strong>) for <strong>' + esc(range.label) + '</strong></div>'
        : '<div class="muted mono" style="font-size:12px;">No transactions recorded yet for <strong>' + esc(range.label) + '</strong></div>';
    }

    var chartTitle = ui.profit.preset === 'today'
      ? (data.hourRangeLabel ? 'Hourly Sales & Net Profit (' + esc(data.hourRangeLabel) + ')' : 'Hourly Sales & Net Profit')
      : (data.trimmedRangeLabel ? 'Daily Sales & Net Profit (' + esc(data.trimmedRangeLabel) + ')' : 'Daily Sales & Net Profit');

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
          '<div class="kpi-card"><div class="kpi-label">Gross Gas Profit</div><div class="kpi-value text-green">' + esc(money(data.grossProfit)) + '</div><div class="kpi-sub">Sales minus Puhunan</div></div>' +
          '<div class="kpi-card"><div class="kpi-label">Store Expenses &amp; Tax</div><div class="kpi-value text-red">' + esc(money(data.profitExpensesTotal)) + '</div><div class="kpi-sub">Excl. Planta Refills</div></div>' +
          '<div class="kpi-card"><div class="kpi-label">Actual Net Profit</div><div class="kpi-value ' + (data.netProfit >= 0 ? 'text-green' : 'text-red') + '">' + esc(money(data.netProfit)) + '</div><div class="kpi-sub">Gross − Store Exp. &amp; Tax</div></div>' +
        '</div>' +

        '<div class="card stack-sm">' +
          '<div class="history-line" style="flex-wrap:wrap;gap:12px;">' +
            '<span><strong>Total Unpaid Utang:</strong> <span class="mono text-red">' + esc(money(data.totalUnpaidUtang)) + '</span></span>' +
          '</div>' +
        '</div>' +

        '<div class="card stack-sm"><h2 class="card-title">' + chartTitle + '</h2>' + renderProfitTrendSvg(data.series) + '</div>' +

        '<div class="card stack-sm">' + renderProfitBreakdownSvg(data) + '</div>' +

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
    document.querySelectorAll('[data-breakdown-mode]').forEach(function (btn) {
      btn.onclick = function () { ui.profit.breakdownMode = btn.getAttribute('data-breakdown-mode'); renderApp(); };
    });

    var wDate = document.getElementById('prof-week-date');
    var wPrev = document.getElementById('prof-week-prev');
    var wNext = document.getElementById('prof-week-next');
    if (wDate) wDate.onchange = function () { if (wDate.value) { ui.profit.weekStart = isoWeekToMondayKey(wDate.value); renderApp(); } };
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
    if (r.type === 'UTANG_MANUAL') return 'Manual Utang Added';
    if (r.type === 'EXPENSE') {
      if (isTaxPaymentRecord(r)) return 'Taxation: ' + (r.taxFilingType || 'Tax Payment');
      return 'Store Expense: ' + (r.category || '');
    }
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
    if (cat === 'PENDING_DELIVERY') return !r.deleted && r.type === 'SALE' && getSaleDeliveryStatus(r) === 'PENDING';
    if (r.deleted && !includeVoided) return false;
    if (!cat || cat === 'ALL') return true;
    if (cat === 'PAID_SALES') return r.type === 'SALE' && (r.paymentMethod !== 'Utang' || isSplitSale(r));
    if (cat === 'UTANG') return r.type === 'SALE' && (r.paymentMethod === 'Utang' || isSplitSale(r));
    if (cat === 'FREE_LOAN') return r.type === 'SALE' && (r.items || []).some(function (it) { return it.swapType === 'FREE_LOAN'; });
    if (cat === 'RETURN') return r.type === 'RETURN';
    if (cat === 'UTANG_PAYMENT') return r.type === 'UTANG_PAYMENT';
    if (cat.indexOf('PAY:') === 0) {
      var targetMethod = cat.slice(4);
      return r.type === 'SALE' && (r.paymentMethod === targetMethod || (isSplitSale(r) && (targetMethod === 'Cash' || targetMethod === 'Cash + Utang')));
    }
    return true;
  }

  function matchesOpsCategory(r, cat, includeVoided) {
    if (cat === 'VOIDED') return Boolean(r.deleted);
    if (r.deleted && !includeVoided) return false;
    if (!cat || cat === 'ALL') return true;
    if (cat === 'TAXATION') return isTaxPaymentRecord(r);
    if (cat === 'EXPENSE_ALL') return r.type === 'EXPENSE' && !isTaxPaymentRecord(r);
    if (cat.indexOf('EXP_CAT:') === 0) {
      var targetCat = cat.slice(8).toLowerCase();
      return r.type === 'EXPENSE' && !isTaxPaymentRecord(r) && String(r.category || 'Other').trim().toLowerCase() === targetCat;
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
        '<option value="PENDING_DELIVERY"' + (selected === 'PENDING_DELIVERY' ? ' selected' : '') + '>Pending Delivery</option>' +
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
      '<option value="ALL"' + (selected === 'ALL' ? ' selected' : '') + '>All Expenses, Taxes &amp; Ops</option>' +
      '<optgroup label="Taxation">' +
        '<option value="TAXATION"' + (selected === 'TAXATION' ? ' selected' : '') + '>Taxation Payments</option>' +
      '</optgroup>' +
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
      entry.pendingCount = live.pendingCount;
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
            detail += '<div style="font-size:11px;color:#334155;margin-top:3px;">Payment: ' + esc(r.paymentMethod) + (isSplitSale(r) ? ' · Cash Paid: ' + esc(money(getSaleCashPaid(r))) + ' · Remaining Utang: ' + esc(money(getSaleUtangAmount(r))) : (r.paymentMethod !== 'Utang' ? ' · Cash: ' + esc(money(r.cashReceived)) + ' · Sukli: ' + esc(money(r.sukli)) : ' (Unpaid / Utang)')) + '</div>';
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
                '<div class="muted" style="font-size:12px;margin-top:2px;">Payment: <strong>' + esc(r.paymentMethod) + '</strong>' + (isSplitSale(r) ? ' · Cash Paid: <strong>' + esc(money(getSaleCashPaid(r))) + '</strong> · Remaining Utang: <strong class="text-red">' + esc(money(getSaleUtangAmount(r))) + '</strong>' : (r.paymentMethod !== 'Utang' ? ' · Cash: ' + esc(money(r.cashReceived)) + ' · Sukli: ' + esc(money(r.sukli)) : ' · Saved as Utang')) + '</div>' +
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
      rows.push('<div class="ops-detail-row"><span>Payment Method</span><strong>' + esc(rec.paymentMethod || 'Cash') + '</strong></div>');
      if (rec.taxFilingType) {
        rows.push('<div class="ops-detail-row"><span>Filing Type</span><strong>' + esc(rec.taxFilingType) + '</strong></div>');
      }
      if (rec.taxPeriod) {
        rows.push('<div class="ops-detail-row"><span>Tax Year / Period</span><strong>' + esc(rec.taxPeriod) + '</strong></div>');
      }
      if (rec.taxOrNumber) {
        rows.push('<div class="ops-detail-row"><span>OR / Reference No.</span><strong class="mono">' + esc(rec.taxOrNumber) + '</strong></div>');
      }
      if (rec.taxFrequency) {
        rows.push('<div class="ops-detail-row"><span>Frequency</span><strong>' + esc(rec.taxFrequency) + '</strong></div>');
      }
      if (isPlantaRefillExpense(rec)) {
        var expPlantaName = getRefillPlantaDisplay(rec);
        rows.push('<div class="ops-detail-row"><span>Planta</span><strong>' + esc(expPlantaName || 'Legacy (No Planta)') + '</strong></div>');
      }
      rows.push('<div class="ops-detail-row"><span>Amount</span><strong class="mono text-red">-' + esc(money(rec.amount)) + '</strong></div>');
      if (isPlantaRefillExpense(rec) && Array.isArray(rec.items) && rec.items.length > 0) {
        rec.items.forEach(function (it) {
          var sub = it.subtotal != null ? it.subtotal : round2(toNum(it.qty, 0) * toNum(it.sizeKg, 0) * toNum(it.pricePerKg, 0));
          rows.push('<div class="ops-detail-row"><span>' + esc(it.brand + ' ' + sizeLabel(it.sizeKg)) + ' (' + it.qty + '×' + sizeLabel(it.sizeKg) + '×' + esc(money(it.pricePerKg || 0)) + ')</span><strong class="mono">' + esc(money(sub)) + '</strong></div>');
        });
      }
    } else if (rec.type === 'REFILL') {
      var refPlantaName = getRefillPlantaDisplay(rec);
      rows.push('<div class="ops-detail-row"><span>Planta</span><strong>' + esc(refPlantaName || 'Legacy (No Planta)') + '</strong></div>');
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

    var canAttach = (rec.type === 'EXPENSE' || rec.type === 'REFILL') && !rec.deleted;
    var attChips = renderAttachmentChipsHtml(rec);
    var attSectionHtml = (canAttach || attChips)
      ? '<div class="stack-sm" style="margin-top:2px;">' +
          (canAttach
            ? '<div class="exp-attach-bar">' +
                '<label class="cust-tx-cam-btn" title="Take photo of receipt" aria-label="Take photo with rear camera">' +
                  '<span aria-hidden="true">📷</span>' +
                  '<input type="file" id="od-cam-inp" accept="image/*" capture="environment" hidden />' +
                '</label>' +
                '<label class="cust-tx-attach-btn" title="Attach image or PDF">' +
                  '<span>📎 Attach Receipt</span>' +
                  '<input type="file" id="od-file-inp" accept="image/*,.pdf,.doc,.docx,.txt" hidden />' +
                '</label>' +
              '</div>'
            : '') +
          '<div class="cust-att-chips" id="od-att-chips"' + (attChips ? '' : ' hidden') + '>' + attChips + '</div>' +
        '</div>'
      : '';

    var html =
      '<div class="stack-sm">' +
        '<div class="ops-detail-grid">' + rows.join('') + '</div>' +
        attSectionHtml +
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
      function refreshOdChips() {
        var wrap = document.getElementById('od-att-chips');
        if (!wrap) return;
        var next = renderAttachmentChipsHtml(rec);
        wrap.innerHTML = next;
        wrap.hidden = !next;
      }
      function handleOdFile(inp) {
        var file = inp && inp.files && inp.files[0];
        if (inp) inp.value = '';
        if (!file) return;
        if (!Array.isArray(rec.attachments)) rec.attachments = [];
        processPickedAttachmentFile(file, function (res) {
          if (!res.ok) { showToast(res.error, 'error'); return; }
          rec.attachments.push(res.item);
          if (!saveState()) { rec.attachments.pop(); return; }
          refreshOdChips();
          showToast('Receipt attached.', 'success');
          renderApp();
        });
      }
      var odCam = document.getElementById('od-cam-inp');
      var odFile = document.getElementById('od-file-inp');
      if (odCam) odCam.onchange = function () { handleOdFile(odCam); };
      if (odFile) odFile.onchange = function () { handleOdFile(odFile); };

      var odChipsWrap = document.getElementById('od-att-chips');
      if (odChipsWrap) {
        odChipsWrap.addEventListener('click', function (ev) {
          var openBtn = ev.target && ev.target.closest ? ev.target.closest('[data-att-rec]') : null;
          if (openBtn) {
            var attId = openBtn.getAttribute('data-att-id');
            var att = (rec.attachments || []).find(function (x) { return x.id === attId; });
            if (att) openAttachmentLightboxModal(rec, att, returnToCustomer || '');
            return;
          }
          var rmBtn = ev.target && ev.target.closest ? ev.target.closest('[data-att-rm-rec]') : null;
          if (rmBtn) {
            var rmId = rmBtn.getAttribute('data-att-rm-id');
            rec.attachments = (rec.attachments || []).filter(function (x) { return x.id !== rmId; });
            saveState();
            refreshOdChips();
            showToast('Attachment removed.', 'warn');
            renderApp();
          }
        });
      }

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
        '<button type="button" class="btn btn-dark btn-full" id="att-back-btn">Back to ' + esc(returnToCustomer || 'Details') + '</button>' +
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
        if (returnToCustomer) openCustomerHistoryPopup(returnToCustomer);
        else { renderApp(); openRecordDetailModal(rec, ''); }
      };
      document.getElementById('att-back-btn').onclick = function () {
        if (returnToCustomer) openCustomerHistoryPopup(returnToCustomer);
        else openRecordDetailModal(rec, '');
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
            statusPill = isSplitSale(r)
              ? '<span class="status-pill pill-partial">PARTIAL</span>'
              : (r.paymentMethod === 'Utang'
                  ? '<span class="status-pill pill-utang">UTANG</span>'
                  : '<span class="status-pill pill-paid">PAID</span>');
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
            }).join(', ') + ' · ' + esc(r.paymentMethod) + (isSplitSale(r) ? ' · Cash Paid: ' + esc(money(getSaleCashPaid(r))) + ' · Remaining Utang: ' + esc(money(getSaleUtangAmount(r))) : '') + ' · Tap for receipt ›';
          } else if (r.type === 'RETURN') {
            var rCondLabel = r.returnCondition === 'FULL' ? 'unused (+Full)' : 'empty (+Empty)';
            summaryLine = 'Returned ' + r.qty + '× ' + esc(r.brand + ' ' + sizeLabel(r.sizeKg)) + ' ' + rCondLabel + ' · Tap for details ›';
          } else {
            summaryLine = 'Paid via ' + esc(r.paymentMethod || 'Cash') + ' · Tap for details ›';
          }

          var curNote = r.notes != null ? String(r.notes) : (r.note != null ? String(r.note) : '');
          var chipsHtml = renderAttachmentChipsHtml(r);
          var deliveryRowHtml = '';
          if (r.type === 'SALE' && !r.deleted) {
            var dStatus = getSaleDeliveryStatus(r);
            if (dStatus === 'PENDING') {
              deliveryRowHtml =
                '<div class="cust-delivery-row">' +
                  '<span class="status-pill pill-pending">Pending Delivery</span>' +
                  '<button type="button" class="cust-mark-delivered-btn" data-mark-delivered="' + esc(r.id) + '" aria-label="Mark as Delivered" title="Mark as Delivered">✓</button>' +
                '</div>';
            } else {
              var deliveredTimeText = r.deliveredAt ? formatDateTime(r.deliveredAt) : '';
              deliveryRowHtml =
                '<div class="cust-delivery-row">' +
                  '<div class="cust-delivered-meta">' +
                    '<span class="status-pill pill-delivered">Delivered</span>' +
                    (deliveredTimeText ? '<span class="cust-delivered-time">· ' + esc(deliveredTimeText) + '</span>' : '') +
                  '</div>' +
                  '<button type="button" class="cust-undo-delivered-btn" data-undo-delivered="' + esc(r.id) + '" aria-label="Revert to Pending Delivery" title="Undo delivery status">Undo</button>' +
                '</div>';
            }
          }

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
                deliveryRowHtml +
                '<div class="cust-tx-note-row">' +
                  '<input type="text" class="cust-tx-note-inp" data-tx-note="' + esc(r.id) + '" value="' + esc(curNote) + '" placeholder="Add note..." aria-label="Transaction note" />' +
                  '<label class="cust-tx-cam-btn" title="Take photo" aria-label="Take photo with rear camera">' +
                    '<span aria-hidden="true">📷</span>' +
                    '<input type="file" class="cust-tx-file-inp" data-tx-file="' + esc(r.id) + '" accept="image/*" capture="environment" hidden />' +
                  '</label>' +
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

      // Delegated delivery status & attachment chip actions inside modalBody
      modalBody.addEventListener('click', function (ev) {
        var markDelivBtn = ev.target.closest('[data-mark-delivered]');
        if (markDelivBtn) {
          ev.stopPropagation();
          var recDel = findRecord(markDelivBtn.getAttribute('data-mark-delivered'));
          if (!recDel || recDel.type !== 'SALE' || recDel.deleted) return;
          recDel.deliveryStatus = 'DELIVERED';
          recDel.deliveredAt = new Date().toISOString();
          saveState();
          showToast('Marked as Delivered', 'success');
          renderApp();
          openCustomerHistoryPopup(cleanName);
          return;
        }
        var undoDelivBtn = ev.target.closest('[data-undo-delivered]');
        if (undoDelivBtn) {
          ev.stopPropagation();
          var recUndo = findRecord(undoDelivBtn.getAttribute('data-undo-delivered'));
          if (!recUndo || recUndo.type !== 'SALE' || recUndo.deleted) return;
          recUndo.deliveryStatus = 'PENDING';
          recUndo.deliveredAt = null;
          saveState();
          showToast('Reverted to Pending Delivery', 'warn');
          renderApp();
          openCustomerHistoryPopup(cleanName);
          return;
        }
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
      var hasBadges = (c.pendingCount > 0) || (c.utang > 0) || (c.loaned > 0);
      var pendingLabel = c.pendingCount > 1 ? (c.pendingCount + ' Pending') : 'Pending Delivery';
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
                  (c.pendingCount > 0 ? '<span class="status-pill pill-pending">' + esc(pendingLabel) + '</span>' : '') +
                  (c.utang > 0 ? '<span class="status-pill pill-utang">Utang: ' + esc(money(c.utang)) + '</span>' : '') +
                  (c.loaned > 0 ? '<span class="status-pill pill-low">Loaned: ' + c.loaned + ' ' + (c.loaned === 1 ? 'tank' : 'tanks') + '</span>' : '') +
                '</div>'
              : '') +
          '</div>' +
        '</button>'
      );
    }).join('') + '</div>';
  }

  function buildHistoryOpsListHtml(range, opsCat, showDel, searchText, opsPlanta) {
    var opsSearch = String(searchText || '').trim().toLowerCase();
    var opsList = state.records.filter(function (r) {
      if (!isOpsRecord(r)) return false;
      if (!recordInDateRange(r, range)) return false;
      if (!matchesOpsCategory(r, opsCat, showDel)) return false;
      if (!matchesOpsPlanta(r, opsPlanta)) return false;
      if (opsSearch) {
        var text = [
          recordTitle(r),
          r.category || '',
          r.plantaName || '',
          r.taxFilingType || '',
          r.taxPeriod || '',
          r.taxOrNumber || '',
          r.taxFrequency || '',
          r.paymentMethod || '',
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
          var isTaxRec = isTaxPaymentRecord(r);
          var tagClass = isTaxRec ? 'ops-type-tax' : (r.type === 'EXPENSE' ? 'ops-type-expense' : (r.type === 'REFILL' ? 'ops-type-refill' : (r.type === 'REPAIR' ? 'ops-type-repair' : 'ops-type-stock')));
          var tagLabel = isTaxRec ? 'TAXATION' : (r.type === 'EXPENSE' ? 'EXPENSE' : (r.type === 'REFILL' ? 'REFILL' : (r.type === 'REPAIR' ? 'REPAIR' : 'STOCK')));
          var pLabel = getRefillPlantaDisplay(r);
          var isLegacyRefill = (r.type === 'REFILL' || isPlantaRefillExpense(r)) && !pLabel && !r.plantaId;
          var title = isTaxRec
            ? (r.taxFilingType || 'Tax Payment')
            : (r.type === 'EXPENSE'
                ? (isPlantaRefillExpense(r) && pLabel ? ('Planta Refill — ' + pLabel) : (r.category || 'Store Expense'))
                : (r.type === 'REFILL' && pLabel ? ('Supplier Refill — ' + pLabel) : recordTitle(r)));
          var sub = '';
          var rightAmt = '';
          var rightClass = '';

          if (r.type === 'EXPENSE') {
            sub = r.note || (isTaxRec ? 'Taxation payment' : 'Store expense');
            rightAmt = '-' + money(r.amount);
            rightClass = isTaxRec ? 'text-tax' : 'text-red';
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

          var taxChips = r.type === 'EXPENSE' ? buildExpenseTaxChipsHtml(r) : '';
          var attList = Array.isArray(r.attachments) ? r.attachments : [];
          var attCount = attList.length;
          var firstImgAtt = attList.find(function (a) { return String((a && a.type) || '').indexOf('image/') === 0; });
          var thumbHtml = firstImgAtt
            ? '<img class="ops-inline-thumb" src="' + esc(firstImgAtt.dataUrl) + '" alt="' + esc(firstImgAtt.name || 'Receipt') + '" />'
            : '';
          var expInlineBar = r.type === 'EXPENSE'
            ? '<div class="ops-inline-foot' + (isTaxRec ? ' is-tax-foot' : '') + '">' +
                '<span class="ops-pay-pill">' + esc(r.paymentMethod || 'Cash') + '</span>' +
                thumbHtml +
                (attCount > 0 ? '<span class="ops-att-count-pill">📎 ' + attCount + ' ' + (attCount === 1 ? 'file' : 'files') + '</span>' : '') +
                (!r.deleted
                  ? '<div class="ops-inline-att-btns">' +
                      '<label class="cust-tx-cam-btn ops-mini-att" title="Take receipt photo" aria-label="Take receipt photo">' +
                        '<span aria-hidden="true">📷</span>' +
                        '<input type="file" class="ops-att-file-inp" data-ops-att-rec="' + esc(r.id) + '" accept="image/*" capture="environment" hidden />' +
                      '</label>' +
                      '<label class="cust-tx-attach-btn ops-mini-att" title="Attach receipt file">' +
                        '<span>📎</span>' +
                        '<input type="file" class="ops-att-file-inp" data-ops-att-rec="' + esc(r.id) + '" accept="image/*,.pdf,.doc,.docx,.txt" hidden />' +
                      '</label>' +
                    '</div>'
                  : '') +
              '</div>'
            : '';

          return (
            '<div class="ops-list-card-wrap ' + (r.deleted ? 'deleted' : '') + '">' +
              '<button type="button" class="ops-list-row ' + (isTaxRec ? 'ops-row-tax ' : '') + (r.deleted ? 'deleted' : '') + (r.type === 'EXPENSE' ? ' has-inline-foot' : '') + '" data-open-ops-detail="' + esc(r.id) + '">' +
                '<div class="ops-list-left">' +
                  '<div class="ops-list-title-row">' +
                    '<span class="ops-type-tag ' + tagClass + '">' + tagLabel + '</span>' +
                    '<span class="ops-list-title">' + esc(title) + '</span>' +
                    (isLegacyRefill ? '<span class="status-pill pill-legacy">Legacy</span>' : '') +
                    (r.deleted ? '<span class="status-pill pill-voided">VOIDED</span>' : '') +
                  '</div>' +
                  taxChips +
                  '<div class="ops-list-meta">' +
                    '<span>' + esc(formatDateTime(r.timestamp)) + '</span>' +
                    (sub ? '<span>· ' + esc(sub) + '</span>' : '') +
                  '</div>' +
                '</div>' +
                '<div class="ops-list-right">' +
                  '<span class="ops-list-amount ' + rightClass + '">' + esc(rightAmt) + '</span>' +
                  '<span class="ops-list-sub">Details ›</span>' +
                '</div>' +
              '</button>' +
              expInlineBar +
            '</div>'
          );
        }).join('') + '</div>';

    return { html: html, total: opsTotal };
  }

  function renderHistoryTab() {
    var section = ui.history.section === 'OPS' ? 'OPS' : 'CUSTOMERS';
    var range = getHistoryDateRange();
    var custCat = ui.history.customerCategory || 'ALL';
    var opsCat = ui.history.opsCategory || 'ALL';
    var opsPlanta = ui.history.opsPlanta || 'ALL';
    var showDel = Boolean(ui.history.showDeleted);

    // Tab counts respecting active Date range & Planta filter
    var custCountBadge = getCustomersGrouped(range, custCat, showDel, '').length;
    var opsCountBadge = state.records.filter(function (r) {
      return isOpsRecord(r) && recordInDateRange(r, range) && matchesOpsCategory(r, opsCat, showDel) && matchesOpsPlanta(r, opsPlanta);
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
              '<div class="field"><label for="hist-ops-planta">Planta</label><select id="hist-ops-planta" class="select">' + buildOpsPlantaOptions(opsPlanta) + '</select></div>' +
              '<button type="button" class="btn" id="hist-manage-cats" style="min-height:46px;">Manage Categories</button>'
          ) +
        '</div>' +
        (section === 'OPS'
          ? '<div class="ledger-filter-pills" role="tablist" aria-label="Expenses and Taxation quick filter">' +
              '<button type="button" class="ledger-filter-pill' + (opsCat === 'ALL' ? ' active' : '') + '" data-hist-ops-pill="ALL">All</button>' +
              '<button type="button" class="ledger-filter-pill' + (opsCat === 'EXPENSE_ALL' ? ' active' : '') + '" data-hist-ops-pill="EXPENSE_ALL">Store Expenses</button>' +
              '<button type="button" class="ledger-filter-pill' + (opsCat === 'TAXATION' ? ' active' : '') + '" data-hist-ops-pill="TAXATION">Taxation</button>' +
              '<button type="button" class="ledger-filter-pill' + (opsCat === 'REFILL' ? ' active' : '') + '" data-hist-ops-pill="REFILL">Refills</button>' +
            '</div>'
          : '') +
        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">' +
          '<label style="display:flex;align-items:center;gap:8px;font-size:13px;color:#475569;cursor:pointer;"><input id="hist-show-del" type="checkbox" ' + (showDel ? 'checked' : '') + ' style="width:18px;height:18px;" /> Show voided records</label>' +
          (section === 'OPS'
            ? '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
                '<button type="button" class="btn btn-primary" id="hist-add-exp" style="min-height:40px;">+ Store Expense</button>' +
                '<button type="button" class="btn btn-tax" id="hist-add-tax" style="min-height:40px;">+ Tax Payment</button>' +
              '</div>'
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
      var opsRes = buildHistoryOpsListHtml(range, opsCat, showDel, ui.history.search, opsPlanta);
      bodyHtml =
        '<div class="card stack-sm">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
            '<input id="hist-search" class="input" style="flex:1 1 200px;" value="' + esc(ui.history.search) + '" placeholder="Search category, planta, brand, note..." />' +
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
    var isLocked = (rec.type === 'SALE') && (rec.paymentMethod === 'Utang' || isSplitSale(rec) || hasFreeLoan);
    var initDate = dateKeyFromIso(rec.timestamp) || getTodayLocalDateStr();
    var initTime = extractLocalTimeStr(rec.timestamp);

    openModal('Edit Text Only',
      '<div class="stack-sm">' +
        '<div class="form-grid-2 modal-top-date-field">' +
          '<div class="field"><label for="et-date">Date</label><input id="et-date" class="input" type="date" value="' + esc(initDate) + '" /></div>' +
          '<div class="field"><label for="et-time">Time</label><input id="et-time" class="input" type="time" value="' + esc(initTime) + '" /></div>' +
        '</div>' +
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
        '<button type="button" class="btn btn-primary btn-full" id="et-save">Save Changes</button>' +
      '</div>',
      function () {
        document.getElementById('et-save').onclick = function () {
          var nextDate = document.getElementById('et-date').value || initDate;
          var nextTime = document.getElementById('et-time').value || initTime;
          var nextIso = buildLocalIsoFromDateTime(nextDate, nextTime);
          rec.timestamp = nextIso;
          syncLinkedRefillTimestamp(rec, nextIso);
          if (!isLocked) {
            var cEl = document.getElementById('et-cust');
            if (cEl) rec.customerName = cEl.value.trim();
          }
          rec.note = (document.getElementById('et-note').value || '').trim();
          rec.notes = rec.note;
          saveState();
          closeModal();
          showToast('Record updated (stock & profit unchanged).', 'success');
          renderApp();
        };
      }
    );
  }

  function openEditWithNumbersModal(rec) {
    var initDate = dateKeyFromIso(rec.timestamp) || getTodayLocalDateStr();
    var initTime = extractLocalTimeStr(rec.timestamp);

    if (rec.type === 'EXPENSE' && isTaxPaymentRecord(rec)) {
      openEditTaxPaymentModal(rec);
      return;
    }

    if (rec.type === 'EXPENSE') {
      var payOptsList = buildExpensePaymentMethods();
      var chosenPay = payOptsList.indexOf(rec.paymentMethod) !== -1 ? rec.paymentMethod : (payOptsList[0] || 'Cash');
      var payOptsHtml = payOptsList.map(function (m) {
        return '<option value="' + esc(m) + '"' + (m === chosenPay ? ' selected' : '') + '>' + esc(m) + '</option>';
      }).join('');
      var editAtts = Array.isArray(rec.attachments) ? rec.attachments.slice() : [];
      var initChips = buildDraftAttChipsHtml(editAtts, 'data-ee-att-rm');

      openModal('Edit Expense & Profit',
        '<div class="stack-sm">' +
          '<div class="form-grid-2 modal-top-date-field">' +
            '<div class="field"><label for="ee-date">Date</label><input id="ee-date" class="input" type="date" value="' + esc(initDate) + '" /></div>' +
            '<div class="field"><label for="ee-time">Time</label><input id="ee-time" class="input" type="time" value="' + esc(initTime) + '" /></div>' +
          '</div>' +
          (rec.linkedRefillId
            ? '<div class="muted" style="font-size:11.5px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:7px 10px;color:#166534;">Changing the date/time also updates its linked <strong>Planta Refill</strong> record.</div>'
            : '') +
          '<div class="field"><label for="ee-cat">Category</label><select id="ee-cat" class="select">' + buildExpenseCategoryOptions(rec.category) + '</select></div>' +
          '<div class="form-grid-2">' +
            '<div class="field"><label for="ee-amt">Amount</label><input id="ee-amt" class="input mono" type="number" min="0.01" step="0.01" value="' + esc(rec.amount) + '" /></div>' +
            '<div class="field"><label for="ee-method">Payment Method</label><select id="ee-method" class="select">' + payOptsHtml + '</select></div>' +
          '</div>' +
          '<div class="field"><label for="ee-note">Note (Optional)</label><input id="ee-note" class="input" value="' + esc(rec.note || '') + '" /></div>' +
          '<div class="field">' +
            '<label>Receipt Photo / File</label>' +
            '<div class="exp-attach-bar">' +
              '<label class="cust-tx-cam-btn" title="Take receipt photo" aria-label="Take receipt photo">' +
                '<span aria-hidden="true">📷</span>' +
                '<input type="file" id="ee-cam-inp" accept="image/*" capture="environment" hidden />' +
              '</label>' +
              '<label class="cust-tx-attach-btn" title="Attach receipt image or PDF">' +
                '<span>📎 Attach Receipt</span>' +
                '<input type="file" id="ee-file-inp" accept="image/*,.pdf,.doc,.docx,.txt" hidden />' +
              '</label>' +
            '</div>' +
            '<div class="cust-att-chips" id="ee-att-chips"' + (initChips ? '' : ' hidden') + '>' + initChips + '</div>' +
          '</div>' +
          '<button type="button" class="btn btn-primary btn-full" id="ee-save">Save &amp; Update Profit</button>' +
        '</div>',
        function () {
          function refreshEeChips() {
            var wrap = document.getElementById('ee-att-chips');
            if (!wrap) return;
            var html = buildDraftAttChipsHtml(editAtts, 'data-ee-att-rm');
            wrap.innerHTML = html;
            wrap.hidden = !html;
          }
          function handleEeFile(inp) {
            var file = inp && inp.files && inp.files[0];
            if (inp) inp.value = '';
            if (!file) return;
            processPickedAttachmentFile(file, function (res) {
              if (!res.ok) { showToast(res.error, 'error'); return; }
              editAtts.push(res.item);
              refreshEeChips();
              showToast('Receipt attached.', 'success');
            });
          }
          var camEl = document.getElementById('ee-cam-inp');
          var fileEl = document.getElementById('ee-file-inp');
          if (camEl) camEl.onchange = function () { handleEeFile(camEl); };
          if (fileEl) fileEl.onchange = function () { handleEeFile(fileEl); };

          var chipsWrap = document.getElementById('ee-att-chips');
          if (chipsWrap) {
            chipsWrap.addEventListener('click', function (ev) {
              var rm = ev.target && ev.target.closest ? ev.target.closest('[data-ee-att-rm]') : null;
              if (!rm) return;
              var id = rm.getAttribute('data-ee-att-rm');
              editAtts = editAtts.filter(function (x) { return x.id !== id; });
              refreshEeChips();
            });
          }

          document.getElementById('ee-save').onclick = function () {
            var amt = round2(toNum(document.getElementById('ee-amt').value, 0));
            if (amt <= 0) { showToast('Enter an amount greater than 0.', 'error'); return; }
            var nextDate = document.getElementById('ee-date').value || initDate;
            var nextTime = document.getElementById('ee-time').value || initTime;
            var nextIso = buildLocalIsoFromDateTime(nextDate, nextTime);
            rec.timestamp = nextIso;
            syncLinkedRefillTimestamp(rec, nextIso);
            rec.isTaxPayment = false;
            rec.category = document.getElementById('ee-cat').value;
            rec.paymentMethod = document.getElementById('ee-method').value || 'Cash';
            rec.amount = amt;
            rec.note = (document.getElementById('ee-note').value || '').trim();
            rec.notes = rec.note;
            rec.attachments = editAtts.slice();
            if (!saveState()) return;
            closeModal();
            showToast('Expense & profit updated.', 'success');
            renderApp();
          };
        }
      );
      return;
    }

    if (rec.type === 'REFILL') {
      var refAtts = Array.isArray(rec.attachments) ? rec.attachments.slice() : [];
      var refChips = buildDraftAttChipsHtml(refAtts, 'data-er-att-rm');
      openModal('Edit Planta Refill Date & Details',
        '<div class="stack-sm">' +
          '<div class="form-grid-2 modal-top-date-field">' +
            '<div class="field"><label for="er-date">Refill Date</label><input id="er-date" class="input" type="date" value="' + esc(initDate) + '" /></div>' +
            '<div class="field"><label for="er-time">Time</label><input id="er-time" class="input" type="time" value="' + esc(initTime) + '" /></div>' +
          '</div>' +
          (rec.linkedExpenseId
            ? '<div class="muted" style="font-size:11.5px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:7px 10px;color:#166534;">Changing the date/time also updates its linked <strong>Planta Refill Expense</strong> in Ledger &amp; Reports.</div>'
            : '') +
          '<div class="field"><label for="er-note">Note (Optional)</label><textarea id="er-note" class="textarea">' + esc(rec.note || '') + '</textarea></div>' +
          '<div class="field">' +
            '<label>Receipt Photo / File</label>' +
            '<div class="exp-attach-bar">' +
              '<label class="cust-tx-cam-btn" title="Take photo" aria-label="Take photo">' +
                '<span aria-hidden="true">📷</span>' +
                '<input type="file" id="er-cam-inp" accept="image/*" capture="environment" hidden />' +
              '</label>' +
              '<label class="cust-tx-attach-btn" title="Attach file">' +
                '<span>📎 Attach Receipt</span>' +
                '<input type="file" id="er-file-inp" accept="image/*,.pdf,.doc,.docx,.txt" hidden />' +
              '</label>' +
            '</div>' +
            '<div class="cust-att-chips" id="er-att-chips"' + (refChips ? '' : ' hidden') + '>' + refChips + '</div>' +
          '</div>' +
          '<button type="button" class="btn btn-primary btn-full" id="er-save">Save Refill Changes</button>' +
        '</div>',
        function () {
          function refreshErChips() {
            var wrap = document.getElementById('er-att-chips');
            if (!wrap) return;
            var html = buildDraftAttChipsHtml(refAtts, 'data-er-att-rm');
            wrap.innerHTML = html;
            wrap.hidden = !html;
          }
          function handleErFile(inp) {
            var file = inp && inp.files && inp.files[0];
            if (inp) inp.value = '';
            if (!file) return;
            processPickedAttachmentFile(file, function (res) {
              if (!res.ok) { showToast(res.error, 'error'); return; }
              refAtts.push(res.item);
              refreshErChips();
            });
          }
          var erCam = document.getElementById('er-cam-inp');
          var erFile = document.getElementById('er-file-inp');
          if (erCam) erCam.onchange = function () { handleErFile(erCam); };
          if (erFile) erFile.onchange = function () { handleErFile(erFile); };
          var erWrap = document.getElementById('er-att-chips');
          if (erWrap) {
            erWrap.addEventListener('click', function (ev) {
              var rm = ev.target && ev.target.closest ? ev.target.closest('[data-er-att-rm]') : null;
              if (!rm) return;
              var id = rm.getAttribute('data-er-att-rm');
              refAtts = refAtts.filter(function (x) { return x.id !== id; });
              refreshErChips();
            });
          }
          document.getElementById('er-save').onclick = function () {
            var nextDate = document.getElementById('er-date').value || initDate;
            var nextTime = document.getElementById('er-time').value || initTime;
            var nextIso = buildLocalIsoFromDateTime(nextDate, nextTime);
            rec.timestamp = nextIso;
            syncLinkedRefillTimestamp(rec, nextIso);
            rec.note = (document.getElementById('er-note').value || '').trim();
            rec.notes = rec.note;
            rec.attachments = refAtts.slice();
            if (!saveState()) return;
            closeModal();
            showToast('Refill & linked expense updated.', 'success');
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

      var editPayOptions = state.settings.paymentMethods.slice();
      if (isSplitSale(rec) && editPayOptions.indexOf('Cash + Utang') === -1) editPayOptions.push('Cash + Utang');

      openModal('Edit Sale, Stock & Profit',
        '<div class="stack-sm">' +
          '<div class="form-grid-2 modal-top-date-field">' +
            '<div class="field"><label for="esale-date">Sale Date</label><input id="esale-date" class="input" type="date" value="' + esc(initDate) + '" /></div>' +
            '<div class="field"><label for="esale-time">Time</label><input id="esale-time" class="input" type="time" value="' + esc(initTime) + '" /></div>' +
          '</div>' +
          itemsHtml +
          '<div class="form-grid-2"><div class="field"><label>Customer Name</label><input id="esale-cust" class="input" value="' + esc(rec.customerName || '') + '" /></div><div class="field"><label>Payment Method</label><select id="esale-pay" class="select">' + editPayOptions.map(function (m) { return '<option value="' + esc(m) + '" ' + (m === rec.paymentMethod ? 'selected' : '') + '>' + esc(m) + '</option>'; }).join('') + '</select></div></div>' +
          '<div class="field" id="esale-split-cash-wrap"' + (isSplitSale(rec) ? '' : ' hidden') + '><label>Cash Paid Today (Partial)</label><input id="esale-split-cash" class="input mono" type="number" min="0.01" step="0.01" value="' + esc(isSplitSale(rec) ? getSaleCashPaid(rec) : '') + '" /></div>' +
          '<div class="field"><label>Note (Optional)</label><input id="esale-note" class="input" value="' + esc(rec.note || '') + '" /></div>' +
          '<button type="button" class="btn btn-primary btn-full" id="esale-save">Save & Adjust Stock / Profit</button>' +
        '</div>',
        function () {
          var esPaySel = document.getElementById('esale-pay');
          var esSplitWrap = document.getElementById('esale-split-cash-wrap');
          if (esPaySel && esSplitWrap) {
            esPaySel.onchange = function () {
              esSplitWrap.hidden = esPaySel.value !== 'Cash + Utang';
            };
          }
          document.getElementById('esale-save').onclick = function () {
            var nextCustRaw = document.getElementById('esale-cust').value.trim();
            var nextPay = document.getElementById('esale-pay').value;
            var hasLoanItem = rec.items.some(function (it) { return it.swapType === 'FREE_LOAN'; });
            if ((nextPay === 'Utang' || nextPay === 'Cash + Utang' || hasLoanItem) && isWalkInName(nextCustRaw)) {
              showToast('Enter a real Customer Name to save as Utang or Free Loan.', 'error');
              return;
            }
            var nextDate = document.getElementById('esale-date').value || initDate;
            var nextTime = document.getElementById('esale-time').value || initTime;
            var nextIso = buildLocalIsoFromDateTime(nextDate, nextTime);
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
            var roundedTotal = round2(totalS);
            var isSplitNext = nextPay === 'Cash + Utang';
            var isCashNext = nextPay === 'Cash';
            var nextCash = roundedTotal;
            var nextUtangAmt = nextPay === 'Utang' ? roundedTotal : 0;
            var nextChange = 0;
            if (isSplitNext) {
              var rawSplitCash = toNum((document.getElementById('esale-split-cash') || {}).value, 0);
              if (rawSplitCash <= 0 || round2(rawSplitCash) >= roundedTotal) {
                showToast('For Cash + Utang, enter cash paid between ₱0.01 and ' + money(roundedTotal - 0.01) + '.', 'error');
                return;
              }
              nextCash = round2(rawSplitCash);
              nextUtangAmt = round2(roundedTotal - nextCash);
              nextChange = 0;
            } else if (isCashNext) {
              nextCash = Math.max(roundedTotal, toNum(rec.cashReceived, roundedTotal));
              nextChange = round2(nextCash - roundedTotal);
            }
            var prevSnapshot = JSON.stringify(state);
            reverseSaleEffects(rec);
            var candidate = Object.assign({}, rec, {
              timestamp: nextIso,
              items: updatedItems,
              totalSales: roundedTotal,
              totalPuhunan: round2(totalP),
              grossProfit: round2(totalG),
              customerName: nextCustRaw || 'Walk-in Customer',
              paymentMethod: nextPay,
              isSplitPayment: isSplitNext,
              utangAmount: nextUtangAmt,
              note: (document.getElementById('esale-note').value || '').trim(),
              cashReceived: nextCash,
              changeDue: nextChange,
              sukli: nextChange,
              deliveryStatus: getSaleDeliveryStatus(rec),
              deliveredAt: rec.deliveredAt || null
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
      var upMethods = buildExpensePaymentMethods();
      var curUpMethod = upMethods.indexOf(rec.paymentMethod) !== -1 ? rec.paymentMethod : (upMethods[0] || 'Cash');
      openModal('Edit Utang Payment',
        '<div class="stack-sm">' +
          '<div class="form-grid-2 modal-top-date-field">' +
            '<div class="field"><label for="eup-date">Payment Date</label><input id="eup-date" class="input" type="date" value="' + esc(initDate) + '" /></div>' +
            '<div class="field"><label for="eup-time">Time</label><input id="eup-time" class="input" type="time" value="' + esc(initTime) + '" /></div>' +
          '</div>' +
          '<div class="form-grid-2">' +
            '<div class="field"><label for="eup-amt">Amount Paid</label><input id="eup-amt" class="input mono" type="number" min="0.01" step="0.01" value="' + esc(rec.amount) + '" /></div>' +
            '<div class="field"><label for="eup-method">Paid With</label><select id="eup-method" class="select">' + upMethods.map(function (m) { return '<option value="' + esc(m) + '"' + (m === curUpMethod ? ' selected' : '') + '>' + esc(m) + '</option>'; }).join('') + '</select></div>' +
          '</div>' +
          '<div class="field"><label for="eup-note">Note (Optional)</label><input id="eup-note" class="input" value="' + esc(rec.note || '') + '" /></div>' +
          '<button type="button" class="btn btn-primary btn-full" id="eup-save">Save & Update Balance</button>' +
        '</div>',
        function () {
          document.getElementById('eup-save').onclick = function () {
            var newAmt = round2(toNum(document.getElementById('eup-amt').value, 0));
            if (newAmt <= 0) { showToast('Enter an amount greater than 0.', 'error'); return; }
            var nextDate = document.getElementById('eup-date').value || initDate;
            var nextTime = document.getElementById('eup-time').value || initTime;
            rec.timestamp = buildLocalIsoFromDateTime(nextDate, nextTime);
            adjustUtangBalance(rec.customerName, -round2(newAmt - rec.amount));
            rec.amount = newAmt;
            rec.paymentMethod = document.getElementById('eup-method').value || 'Cash';
            rec.remainingBalanceAfter = getCustomerLiveUtang(rec.customerName);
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
    var opsPlantaEl = document.getElementById('hist-ops-planta');
    if (opsPlantaEl) opsPlantaEl.onchange = function () {
      ui.history.opsPlanta = opsPlantaEl.value;
      renderApp();
    };
    var mgCatsBtn = document.getElementById('hist-manage-cats');
    if (mgCatsBtn) mgCatsBtn.onclick = function () { openManageCategoriesModal(null); };

    var sd = document.getElementById('hist-show-del');
    if (sd) sd.onchange = function () { ui.history.showDeleted = sd.checked; renderApp(); };
    var ae = document.getElementById('hist-add-exp');
    if (ae) ae.onclick = function () { openExpenseModal(null); };
    var at = document.getElementById('hist-add-tax');
    if (at) at.onclick = function () { openTaxPaymentModal(); };
    document.querySelectorAll('[data-hist-ops-pill]').forEach(function (btn) {
      btn.onclick = function () {
        ui.history.opsCategory = btn.getAttribute('data-hist-ops-pill') || 'ALL';
        renderApp();
      };
    });

    document.querySelectorAll('.ops-att-file-inp').forEach(function (inp) {
      inp.addEventListener('click', function (ev) { ev.stopPropagation(); });
      inp.addEventListener('change', function () {
        var rid = inp.getAttribute('data-ops-att-rec');
        var rec = findRecord(rid);
        var file = inp.files && inp.files[0];
        inp.value = '';
        if (!rec || !file) return;
        if (!Array.isArray(rec.attachments)) rec.attachments = [];
        processPickedAttachmentFile(file, function (res) {
          if (!res.ok) { showToast(res.error, 'error'); return; }
          rec.attachments.push(res.item);
          if (!saveState()) { rec.attachments.pop(); return; }
          showToast('Receipt attached to ' + (rec.category || 'expense') + '.', 'success');
          renderApp();
        });
      });
    });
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
          var loanDateText = l.loanedAt || l.lastUpdated ? formatShortDate(dateKeyFromIso(l.loanedAt || l.lastUpdated)) : '';
          return (
            '<div class="card stack-sm">' +
              '<div class="history-top">' +
                '<div>' +
                  '<button type="button" class="customer-link" data-jump-hist="' + esc(l.customerName) + '">' + esc(l.customerName) + '</button>' +
                  '<div class="muted" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:3px;">' + brandChipHtml(l.brand) + esc(sizeLabel(l.sizeKg)) + (l.phone ? ' · ' + esc(l.phone) : '') + (loanDateText ? ' · ' + esc(loanDateText) : '') + '</div>' +
                '</div>' +
                '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
                  '<span class="status-pill pill-low">' + l.qtyLoaned + ' LOANED</span>' +
                  '<button type="button" class="btn loan-edit-btn" data-edit-loan="' + esc(l.id) + '" aria-label="Edit loaned tank">Edit</button>' +
                '</div>' +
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

  function openEditLoanModal(loanId) {
    var l = state.loans.find(function (x) { return x.id === loanId; });
    if (!l) return;
    var baseIso = l.loanedAt || l.lastUpdated || new Date().toISOString();
    var initDate = dateKeyFromIso(baseIso) || getTodayLocalDateStr();
    var initTime = extractLocalTimeStr(baseIso);
    openModal('Edit Loaned Tank',
      '<div class="stack-sm">' +
        '<div class="form-grid-2 modal-top-date-field">' +
          '<div class="field"><label for="el-date">Date Loaned</label><input id="el-date" class="input" type="date" value="' + esc(initDate) + '" /></div>' +
          '<div class="field"><label for="el-time">Time</label><input id="el-time" class="input" type="time" value="' + esc(initTime) + '" /></div>' +
        '</div>' +
        '<div class="field"><label for="el-cust">Customer Name</label><input id="el-cust" class="input" value="' + esc(l.customerName || '') + '" /></div>' +
        '<div class="field"><label for="el-phone">Phone (Optional)</label><input id="el-phone" class="input" value="' + esc(l.phone || '') + '" /></div>' +
        '<div class="field"><label for="el-qty">Qty Loaned (' + esc(l.brand + ' ' + sizeLabel(l.sizeKg)) + ')</label><input id="el-qty" class="input mono" type="number" min="0" step="1" value="' + l.qtyLoaned + '" /></div>' +
        '<button type="button" class="btn btn-primary btn-full" id="el-save">Save Loan Changes</button>' +
      '</div>',
      function () {
        document.getElementById('el-save').onclick = function () {
          var nextCust = document.getElementById('el-cust').value.trim();
          var nextPhone = document.getElementById('el-phone').value.trim();
          var nextQty = Math.max(0, Math.floor(toNum(document.getElementById('el-qty').value, l.qtyLoaned)));
          if (!nextCust) { showToast('Enter customer name.', 'error'); return; }
          if (isWalkInName(nextCust)) { showToast('Enter a real Customer Name to track a loaned tank.', 'error'); return; }
          var delta = nextQty - l.qtyLoaned;
          var t = findTank(l.tankId);
          if (t && delta !== 0) {
            if (delta > 0 && t.fullQty < delta) {
              showToast('Not enough Full stock for ' + t.brand + ' ' + sizeLabel(t.sizeKg) + ' (only ' + t.fullQty + ' Full left).', 'error');
              return;
            }
            t.fullQty -= delta;
            t.loanedQty = Math.max(0, t.loanedQty + delta);
          }
          var nextDate = document.getElementById('el-date').value || initDate;
          var nextTime = document.getElementById('el-time').value || initTime;
          var nextIso = buildLocalIsoFromDateTime(nextDate, nextTime);
          l.customerName = nextCust;
          l.phone = nextPhone;
          l.qtyLoaned = nextQty;
          l.loanedAt = nextIso;
          l.lastUpdated = nextIso;
          autoSaveContact(nextCust, nextPhone, 'CONSUMER');
          saveState();
          closeModal();
          showToast('Loaned tank updated.', 'success');
          renderApp();
        };
      }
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
            '<div class="field modal-top-date-field">' +
              '<label for="pu-date">Payment Date</label>' +
              '<input id="pu-date" class="input" type="date" value="' + esc(getTodayLocalDateStr()) + '" />' +
            '</div>' +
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
              var payDate = document.getElementById('pu-date').value || getTodayLocalDateStr();
              var payIso = buildLocalIsoFromDateTime(payDate, '');
              u.balance = Math.max(0, round2(u.balance - amt));
              u.lastUpdated = payIso;
              state.records.unshift({
                id: uid('up'), type: 'UTANG_PAYMENT', timestamp: payIso,
                customerName: u.customerName, amount: amt, remainingBalanceAfter: Math.max(0, round2(u.balance)),
                paymentMethod: document.getElementById('pu-method').value,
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
          '<div class="field modal-top-date-field">' +
            '<label for="ml-date">Date Loaned</label>' +
            '<input id="ml-date" class="input" type="date" value="' + esc(getTodayLocalDateStr()) + '" />' +
          '</div>' +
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
            var loanDate = document.getElementById('ml-date').value || getTodayLocalDateStr();
            var loanIso = buildLocalIsoFromDateTime(loanDate, '');
            if (!cname || !t) { showToast('Enter customer name.', 'error'); return; }
            if (isWalkInName(cname)) { showToast('Enter a real Customer Name to track a loaned tank.', 'error'); return; }
            if (t.fullQty < qty) {
              showToast('Not enough Full stock for ' + t.brand + ' ' + sizeLabel(t.sizeKg) + ' (only ' + t.fullQty + ' Full left).', 'error');
              return;
            }
            t.fullQty -= qty;
            t.loanedQty += qty;
            addLoanEntry(cname, cphone, t, qty, loanIso);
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
          '<div class="field modal-top-date-field">' +
            '<label for="mu-date">Utang Date</label>' +
            '<input id="mu-date" class="input" type="date" value="' + esc(getTodayLocalDateStr()) + '" />' +
          '</div>' +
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
            var utangDate = document.getElementById('mu-date').value || getTodayLocalDateStr();
            var utangIso = buildLocalIsoFromDateTime(utangDate, '');
            if (!cname || amt <= 0) { showToast('Enter customer name and amount.', 'error'); return; }
            addUtangBalance(cname, cphone, amt);
            state.records.unshift({
              id: uid('um'),
              type: 'UTANG_MANUAL',
              timestamp: utangIso,
              customerName: cname,
              customerPhone: cphone,
              amount: amt,
              remainingBalanceAfter: getCustomerLiveUtang(cname),
              note: 'Manual Utang entry',
              deleted: false,
              keepNumbers: false
            });
            autoSaveContact(cname, cphone, 'CONSUMER');
            saveState(); closeModal(); showToast('Utang added.', 'success'); renderApp();
          };
        }
      );
    };
  }

  /* ---------- TAB: Daily Ledger (Utang-Only Chronological View) ---------- */

  function syncLedgerAutoToday() {
    var nowKey = getTodayLocalDateStr();
    if (!ui.ledger) {
      ui.ledger = { date: nowKey, autoTodayDate: nowKey };
      return;
    }
    if (!ui.ledger.date || ui.ledger.date === ui.ledger.autoTodayDate) {
      ui.ledger.date = nowKey;
      ui.ledger.autoTodayDate = nowKey;
    }
  }

  function buildDailyLedgerData(selectedDate) {
    var targetDate = String(selectedDate || '').trim() || getTodayLocalDateStr();
    var matches = [];
    var grossProfit = 0;
    var totalExpenses = 0;
    var plantaRefillTotal = 0;
    var generalStoreExpenses = 0;
    var taxPaymentsTotal = 0;

    for (var i = 0; i < state.records.length; i++) {
      var r = state.records[i];
      if (!r || r.deleted) continue;
      if (dateKeyFromIso(r.timestamp) !== targetDate) continue;
      if (r.type === 'SALE' || r.type === 'UTANG_MANUAL' || r.type === 'UTANG_PAYMENT' || r.type === 'EXPENSE') {
        matches.push(r);
        if (r.type === 'SALE') {
          grossProfit = round2(grossProfit + toNum(r.grossProfit, 0));
        } else if (r.type === 'EXPENSE') {
          var amt = Math.max(0, round2(toNum(r.amount, 0)));
          totalExpenses = round2(totalExpenses + amt);
          if (isPlantaRefillExpense(r)) {
            plantaRefillTotal = round2(plantaRefillTotal + amt);
          } else if (isTaxPaymentRecord(r)) {
            taxPaymentsTotal = round2(taxPaymentsTotal + amt);
          } else {
            generalStoreExpenses = round2(generalStoreExpenses + amt);
          }
        }
      }
    }

    // Chronological order so same-day payments update open Utang rows in place
    matches.sort(function (a, b) {
      return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
    });

    var allRows = [];
    var utangRowsByCustomer = {};
    var olderPayRowByCustomer = {};

    function getLedgerRecordNote(recObj) {
      if (!recObj) return '';
      var n1 = recObj.note != null ? String(recObj.note).trim() : '';
      var n2 = recObj.notes != null ? String(recObj.notes).trim() : '';
      return n1 || n2 || '';
    }

    function pushUniqueNote(list, text) {
      var clean = String(text || '').trim();
      if (!clean) return;
      var low = clean.toLowerCase();
      for (var ni = 0; ni < list.length; ni++) {
        if (String(list[ni] || '').trim().toLowerCase() === low) return;
      }
      list.push(clean);
    }

    function combineLedgerNotes(primaryText, extraList) {
      var parts = [];
      pushUniqueNote(parts, primaryText);
      if (Array.isArray(extraList)) {
        for (var ei = 0; ei < extraList.length; ei++) {
          pushUniqueNote(parts, extraList[ei]);
        }
      }
      return parts.join(' · ');
    }

    function addPaidMethodToRow(rowObj, method) {
      var clean = String(method || '').trim();
      if (!clean) return;
      if (rowObj.paidMethods.indexOf(clean) === -1) rowObj.paidMethods.push(clean);
    }

    for (var j = 0; j < matches.length; j++) {
      var rec = matches[j];
      if (rec.type === 'SALE') {
        var saleCust = getRecordCustomerName(rec) || 'Walk-in Customer';
        var isUtangOrSplit = rec.paymentMethod === 'Utang' || isSplitSale(rec);
        if (!isUtangOrSplit) {
          allRows.push({
            kind: 'SALE',
            isUtangSale: false,
            isExpenseRow: false,
            recordId: rec.id,
            timestamp: rec.timestamp,
            customerName: saleCust,
            displayLabel: saleCust,
            paymentLabel: rec.paymentMethod || 'Cash',
            paidMethods: [rec.paymentMethod || 'Cash'],
            bayad: Math.max(0, round2(toNum(rec.totalSales, 0))),
            utang: 0,
            expense: 0,
            hadSplitSale: false,
            hadUtangPayment: false,
            remarks: 'Completed',
            remarksCls: 'pill-delivered',
            primaryNote: getLedgerRecordNote(rec),
            extraNotes: []
          });
        } else {
          var normSaleCust = saleCust.trim().toLowerCase();
          var initPaid = isSplitSale(rec) ? getSaleCashPaid(rec) : 0;
          var initUtang = isSplitSale(rec) ? getSaleUtangAmount(rec) : Math.max(0, round2(toNum(rec.totalSales, 0)));
          var uRow = {
            kind: 'SALE',
            isUtangSale: true,
            isExpenseRow: false,
            recordId: rec.id,
            timestamp: rec.timestamp,
            customerName: saleCust,
            displayLabel: saleCust,
            paymentLabel: isSplitSale(rec) ? 'Cash + Utang' : 'Utang',
            paidMethods: initPaid > 0 ? ['Cash'] : [],
            bayad: initPaid,
            utang: initUtang,
            expense: 0,
            hadSplitSale: isSplitSale(rec),
            hadUtangPayment: false,
            remarks: 'Pending',
            remarksCls: 'pill-pending',
            primaryNote: getLedgerRecordNote(rec),
            extraNotes: []
          };
          if (!utangRowsByCustomer[normSaleCust]) utangRowsByCustomer[normSaleCust] = [];
          utangRowsByCustomer[normSaleCust].push(uRow);
          allRows.push(uRow);
        }
      } else if (rec.type === 'UTANG_MANUAL') {
        var mCust = getRecordCustomerName(rec) || 'Customer';
        var normMCust = mCust.trim().toLowerCase();
        var mRow = {
          kind: 'UTANG',
          isUtangSale: false,
          isExpenseRow: false,
          recordId: rec.id,
          timestamp: rec.timestamp,
          customerName: mCust,
          displayLabel: mCust,
          paymentLabel: 'Utang',
          paidMethods: [],
          bayad: 0,
          utang: Math.max(0, round2(toNum(rec.amount, 0))),
          expense: 0,
          hadSplitSale: false,
          hadUtangPayment: false,
          remarks: 'Pending',
          remarksCls: 'pill-pending',
          primaryNote: getLedgerRecordNote(rec),
          extraNotes: []
        };
        if (!utangRowsByCustomer[normMCust]) utangRowsByCustomer[normMCust] = [];
        utangRowsByCustomer[normMCust].push(mRow);
        allRows.push(mRow);
      } else if (rec.type === 'UTANG_PAYMENT') {
        var pCust = getRecordCustomerName(rec) || 'Customer';
        var normPCust = pCust.trim().toLowerCase();
        var paidAmt = Math.max(0, round2(toNum(rec.amount, 0)));
        var payMethod = String(rec.paymentMethod || 'Cash').trim() || 'Cash';
        var remainingPay = paidAmt;
        var hasSnapshot = rec.remainingBalanceAfter !== undefined && rec.remainingBalanceAfter !== null && Number.isFinite(Number(rec.remainingBalanceAfter));
        var openList = utangRowsByCustomer[normPCust] || [];

        var payNote = getLedgerRecordNote(rec);
        for (var oi = 0; oi < openList.length && remainingPay > 0; oi++) {
          var targetRow = openList[oi];
          if (targetRow.utang <= 0) continue;
          var applied = Math.min(targetRow.utang, remainingPay);
          targetRow.bayad = round2(targetRow.bayad + applied);
          targetRow.utang = Math.max(0, round2(targetRow.utang - applied));
          targetRow.timestamp = rec.timestamp;
          targetRow.hadUtangPayment = true;
          addPaidMethodToRow(targetRow, payMethod);
          if (payNote) pushUniqueNote(targetRow.extraNotes, payNote);
          remainingPay = round2(remainingPay - applied);
        }

        if (remainingPay > 0) {
          var snapBal = hasSnapshot ? Math.max(0, round2(Number(rec.remainingBalanceAfter))) : getCustomerLiveUtang(pCust);
          if (olderPayRowByCustomer[normPCust]) {
            var op = olderPayRowByCustomer[normPCust];
            op.bayad = round2(op.bayad + remainingPay);
            op.utang = snapBal;
            op.timestamp = rec.timestamp;
            addPaidMethodToRow(op, payMethod);
            if (payNote) pushUniqueNote(op.extraNotes, payNote);
          } else {
            var olderRow = {
              kind: 'UTANG',
              isUtangSale: false,
              isExpenseRow: false,
              recordId: rec.id,
              timestamp: rec.timestamp,
              customerName: pCust,
              displayLabel: pCust + ' (Utang Payment)',
              paymentLabel: payMethod,
              paidMethods: [payMethod],
              bayad: remainingPay,
              utang: snapBal,
              expense: 0,
              hadSplitSale: false,
              hadUtangPayment: true,
              remarks: 'Partial',
              remarksCls: 'pill-partial',
              primaryNote: payNote,
              extraNotes: []
            };
            olderPayRowByCustomer[normPCust] = olderRow;
            allRows.push(olderRow);
          }
        }
      } else if (rec.type === 'EXPENSE') {
        var isTaxRow = isTaxPaymentRecord(rec);
        var expLabel = '';
        if (isTaxRow) {
          var tName = rec.taxFilingType || 'Tax Payment';
          expLabel = 'Taxation — ' + tName + (rec.taxOrNumber ? ' · OR #' + rec.taxOrNumber : '');
        } else if (isPlantaRefillExpense(rec)) {
          var plName = getRefillPlantaDisplay(rec);
          expLabel = plName ? ('Expense: Planta Refill — ' + plName) : 'Expense: Planta Refill';
        } else {
          // Move Store Expense note strictly to subtitle & Notes column (no duplicate in title)
          expLabel = 'Expense: ' + (rec.category || 'Store Expense');
        }
        allRows.push({
          kind: isTaxRow ? 'TAXATION' : 'EXPENSE',
          isUtangSale: false,
          isExpenseRow: true,
          isTaxRow: isTaxRow,
          recordId: rec.id,
          timestamp: rec.timestamp,
          customerName: '',
          displayLabel: expLabel,
          paymentLabel: rec.paymentMethod || 'Cash',
          paidMethods: [rec.paymentMethod || 'Cash'],
          bayad: 0,
          utang: 0,
          expense: Math.max(0, round2(toNum(rec.amount, 0))),
          hadSplitSale: false,
          hadUtangPayment: false,
          remarks: isTaxRow ? 'Tax Paid' : 'Store Expense',
          remarksCls: isTaxRow ? 'pill-tax-paid' : 'pill-expense',
          taxOrNumber: rec.taxOrNumber || '',
          primaryNote: getLedgerRecordNote(rec),
          extraNotes: []
        });
      }
    }

    var totalBayad = 0;
    var totalUtang = 0;
    var countAll = allRows.length;
    var countSales = 0;
    var countUtang = 0;
    var countExpenses = 0;
    var countTax = 0;

    for (var k = 0; k < allRows.length; k++) {
      var item = allRows[k];
      item.dateTimeLabel = formatLedgerDateTime(item.timestamp);
      item.combinedNote = combineLedgerNotes(item.primaryNote, item.extraNotes);

      if (item.kind === 'TAXATION') {
        item.remarks = 'Tax Paid';
        item.remarksCls = 'pill-tax-paid';
        countTax++;
      } else if (item.kind === 'EXPENSE') {
        item.remarks = 'Store Expense';
        item.remarksCls = 'pill-expense';
        countExpenses++;
      } else if (item.kind === 'SALE' && !item.isUtangSale) {
        item.remarks = 'Completed';
        item.remarksCls = 'pill-delivered';
        countSales++;
      } else {
        // Utang sales, Split sales, Manual Utang, and older Utang payments
        if (item.isUtangSale) countSales++;
        countUtang++;
        if (item.bayad <= 0) {
          item.paymentLabel = 'Utang';
        } else if (item.hadSplitSale && !item.hadUtangPayment && item.utang > 0) {
          item.paymentLabel = 'Cash + Utang';
        } else if (item.paidMethods.length > 0) {
          item.paymentLabel = item.paidMethods.join(' + ');
        } else {
          item.paymentLabel = 'Cash';
        }

        if (item.utang <= 0) {
          item.remarks = 'Completed';
          item.remarksCls = 'pill-delivered';
        } else if (item.bayad > 0) {
          item.remarks = 'Partial';
          item.remarksCls = 'pill-partial';
        } else {
          item.remarks = 'Pending';
          item.remarksCls = 'pill-pending';
        }
      }

      totalBayad = round2(totalBayad + item.bayad);
      totalUtang = round2(totalUtang + item.utang);
    }

    allRows.sort(function (a, b) {
      return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
    });

    return {
      date: targetDate,
      rows: allRows,
      counts: {
        ALL: countAll,
        SALES: countSales,
        UTANG: countUtang,
        EXPENSES: countExpenses,
        TAXATION: countTax
      },
      totalBayad: totalBayad,
      totalUtang: totalUtang,
      grossProfit: grossProfit,
      totalExpenses: totalExpenses,
      plantaRefillTotal: plantaRefillTotal,
      generalStoreExpenses: generalStoreExpenses,
      taxPaymentsTotal: taxPaymentsTotal,
      operationalExpensesExclTax: round2(plantaRefillTotal + generalStoreExpenses),
      totalAmountOnHand: round2(totalBayad - (plantaRefillTotal + generalStoreExpenses)),
      profitExpensesTotal: round2(generalStoreExpenses + taxPaymentsTotal),
      netProfit: round2(grossProfit - (generalStoreExpenses + taxPaymentsTotal))
    };
  }

  function renderLedgerTab() {
    syncLedgerAutoToday();
    var todayStr = getTodayLocalDateStr();
    var selectedDate = ui.ledger.date || todayStr;
    var isToday = selectedDate === todayStr;
    var activeFilter = ui.ledger.filter || 'ALL';
    var data = buildDailyLedgerData(selectedDate);

    var visibleRows = data.rows.filter(function (row) {
      if (activeFilter === 'SALES') return row.kind === 'SALE';
      if (activeFilter === 'UTANG') return row.kind === 'UTANG' || row.isUtangSale;
      if (activeFilter === 'EXPENSES') return row.kind === 'EXPENSE';
      if (activeFilter === 'TAXATION') return row.kind === 'TAXATION';
      return true;
    });

    var visBayad = 0, visUtang = 0, visExp = 0;
    visibleRows.forEach(function (r) {
      visBayad = round2(visBayad + r.bayad);
      visUtang = round2(visUtang + r.utang);
      visExp = round2(visExp + r.expense);
    });

    var filterPills = [
      { key: 'ALL', label: 'All (' + data.counts.ALL + ')' },
      { key: 'SALES', label: 'Sales (' + data.counts.SALES + ')' },
      { key: 'UTANG', label: 'Utang (' + data.counts.UTANG + ')' },
      { key: 'EXPENSES', label: 'Expenses (' + data.counts.EXPENSES + ')' },
      { key: 'TAXATION', label: 'Taxation (' + data.counts.TAXATION + ')' }
    ].map(function (p) {
      return '<button type="button" class="ledger-filter-pill' + (activeFilter === p.key ? ' active' : '') + (p.key === 'TAXATION' ? ' pill-filter-tax' : '') + '" data-ledger-filter="' + p.key + '">' + esc(p.label) + '</button>';
    }).join('');

    var emptyMsg = activeFilter === 'TAXATION'
      ? 'No tax payments recorded on ' + formatShortDate(selectedDate) + '.'
      : (activeFilter === 'EXPENSES'
          ? 'No store expenses or refills recorded on ' + formatShortDate(selectedDate) + '.'
          : (activeFilter === 'UTANG'
              ? 'No Utang sales, manual Utang entries, or payments on ' + formatShortDate(selectedDate) + '.'
              : (activeFilter === 'SALES'
                  ? 'No sales recorded on ' + formatShortDate(selectedDate) + '.'
                  : 'All sales, Utang entries, payments, refills, expenses, and taxes for ' + formatShortDate(selectedDate) + ' will appear here.')));

    var tableHtml = visibleRows.length === 0
      ? emptyStateHtml('history', 'No entries for this view', emptyMsg)
      : '<div class="ledger-table-wrap">' +
          '<table class="ledger-table">' +
            '<thead>' +
              '<tr>' +
                '<th class="ledger-col-left ledger-col-time">Date &amp; Time</th>' +
                '<th class="ledger-col-left ledger-col-cust">Customer / Description</th>' +
                '<th class="ledger-col-center ledger-col-pay">Payment</th>' +
                '<th class="ledger-col-right ledger-col-money">Bayad</th>' +
                '<th class="ledger-col-right ledger-col-money">Utang</th>' +
                '<th class="ledger-col-right ledger-col-money">Expense</th>' +
                '<th class="ledger-col-center ledger-col-remarks">Remarks</th>' +
                '<th class="ledger-col-left ledger-col-notes">Notes</th>' +
              '</tr>' +
            '</thead>' +
            '<tbody>' +
              visibleRows.map(function (row) {
                var descHtml = row.isExpenseRow
                  ? '<button type="button" class="' + (row.isTaxRow ? 'ledger-tax-btn' : 'ledger-exp-btn') + '" data-open-ops-detail="' + esc(row.recordId) + '">' + esc(row.displayLabel) + '</button>'
                  : '<button type="button" class="ledger-cust-btn" data-ledger-cust="' + esc(row.customerName) + '">' + esc(row.displayLabel) + '</button>';
                var subNoteHtml = '<div class="ledger-row-note" data-ledger-subnote-id="' + esc(row.recordId) + '"' + (row.combinedNote ? '' : ' hidden') + '>' + esc(row.combinedNote) + '</div>';
                var rowCls = row.isTaxRow ? 'ledger-row-tax' : (row.isExpenseRow ? 'ledger-row-expense' : '');
                var expAmtCls = row.expense > 0 ? (row.isTaxRow ? ' text-tax' : ' text-red') : '';
                return (
                  '<tr class="' + rowCls + '">' +
                    '<td class="ledger-col-left ledger-time-cell">' + esc(row.dateTimeLabel) + '</td>' +
                    '<td class="ledger-col-left ledger-cust-cell">' + descHtml + subNoteHtml + '</td>' +
                    '<td class="ledger-col-center ledger-pay-cell"><span class="status-pill pill-pay-type">' + esc(row.paymentLabel) + '</span></td>' +
                    '<td class="ledger-col-right ledger-num-cell mono">' + esc(ledgerMoney(row.bayad)) + '</td>' +
                    '<td class="ledger-col-right ledger-num-cell mono">' + esc(ledgerMoney(row.utang)) + '</td>' +
                    '<td class="ledger-col-right ledger-num-cell mono' + expAmtCls + '">' + esc(ledgerMoney(row.expense)) + '</td>' +
                    '<td class="ledger-col-center ledger-remarks-cell"><span class="status-pill ' + esc(row.remarksCls) + '">' + esc(row.remarks) + '</span></td>' +
                    '<td class="ledger-col-left ledger-notes-cell">' +
                      '<input type="text" class="ledger-inline-note-input" data-ledger-note-id="' + esc(row.recordId) + '" data-ledger-extra-notes="' + esc(JSON.stringify(row.extraNotes || [])) + '" value="' + esc(row.primaryNote || '') + '" placeholder="Add note..." aria-label="Note for ' + esc(row.displayLabel) + '" />' +
                    '</td>' +
                  '</tr>'
                );
              }).join('') +
            '</tbody>' +
            '<tfoot>' +
              '<tr class="ledger-total-row">' +
                '<td colspan="3" class="ledger-col-left ledger-total-label">Totals (' + visibleRows.length + ' ' + (visibleRows.length === 1 ? 'entry' : 'entries') + ')</td>' +
                '<td class="ledger-col-right ledger-num-cell mono">' + esc(ledgerMoney(visBayad)) + '</td>' +
                '<td class="ledger-col-right ledger-num-cell mono">' + esc(ledgerMoney(visUtang)) + '</td>' +
                '<td class="ledger-col-right ledger-num-cell mono text-red">' + esc(ledgerMoney(visExp)) + '</td>' +
                '<td colspan="2" class="ledger-col-center ledger-remarks-cell"></td>' +
              '</tr>' +
            '</tfoot>' +
          '</table>' +
        '</div>';

    var cashHandClass = data.totalAmountOnHand >= 0 ? 'ledger-cash-positive' : 'ledger-net-negative';
    var netClass = data.netProfit >= 0 ? 'ledger-net-positive' : 'ledger-net-negative';
    var finSummaryHtml =
      '<div class="card ledger-fin-summary stack-sm">' +
        '<div class="card-header" style="margin-bottom:0;">' +
          '<div>' +
            '<h3 class="card-title">Daily Financial Summary</h3>' +
            '<p class="card-subtitle">All active records for ' + esc(formatLedgerDateHeading(selectedDate)) + '</p>' +
          '</div>' +
        '</div>' +
        '<div class="ledger-fin-grid">' +
          '<div class="ledger-fin-section-label">Cash on Hand (Daily Ledger Only)</div>' +
          '<div class="ledger-fin-row">' +
            '<span class="ledger-fin-lbl">Total Bayad (Collected)</span>' +
            '<strong class="ledger-fin-val text-green mono">' + esc(ledgerMoney(data.totalBayad)) + '</strong>' +
          '</div>' +
          '<div class="ledger-fin-row">' +
            '<span class="ledger-fin-lbl">Operational Expenses (Excl. Tax)</span>' +
            '<strong class="ledger-fin-val text-red mono">− ' + esc(ledgerMoney(data.operationalExpensesExclTax)) + '</strong>' +
          '</div>' +
          '<div class="ledger-fin-row ledger-fin-net ' + cashHandClass + '">' +
            '<span class="ledger-fin-net-lbl">Total Amount on Hand</span>' +
            '<strong class="ledger-fin-net-val mono">' + esc(ledgerMoney(data.totalAmountOnHand)) + '</strong>' +
          '</div>' +
          '<div class="ledger-fin-row">' +
            '<span class="ledger-fin-lbl">Total Utang (Remaining)</span>' +
            '<strong class="ledger-fin-val text-red mono">' + esc(ledgerMoney(data.totalUtang)) + '</strong>' +
          '</div>' +
          '<div class="ledger-fin-divider" role="separator"></div>' +
          '<div class="ledger-fin-section-label">Daily Profitability (No Double-Counting Refills)</div>' +
          '<div class="ledger-fin-row">' +
            '<span class="ledger-fin-lbl">Gross Gas Profit</span>' +
            '<strong class="ledger-fin-val text-green mono">' + esc(ledgerMoney(data.grossProfit)) + '</strong>' +
          '</div>' +
          '<div class="ledger-fin-row">' +
            '<span class="ledger-fin-lbl">Minus Store Expenses &amp; Tax</span>' +
            '<strong class="ledger-fin-val text-red mono">− ' + esc(ledgerMoney(data.profitExpensesTotal)) + '</strong>' +
          '</div>' +
          '<div class="ledger-fin-row ledger-fin-net ' + netClass + '">' +
            '<span class="ledger-fin-net-lbl">Actual Net Profit</span>' +
            '<strong class="ledger-fin-net-val mono">' + esc(ledgerMoney(data.netProfit)) + '</strong>' +
          '</div>' +
        '</div>' +
      '</div>';

    var dayNoteVal = (state.ledgerNotes && typeof state.ledgerNotes === 'object' && !Array.isArray(state.ledgerNotes) && typeof state.ledgerNotes[selectedDate] === 'string')
      ? state.ledgerNotes[selectedDate]
      : '';
    var dayNoteStatusText = dayNoteVal.trim() ? 'Saved for ' + formatShortDate(selectedDate) : 'Auto-saves as you type';
    var dayNotesHtml =
      '<div class="card ledger-notes-card stack-sm">' +
        '<div class="ledger-notes-head">' +
          '<div>' +
            '<h3 class="card-title">Daily Ledger Notes</h3>' +
            '<p class="card-subtitle">General notes or remarks for ' + esc(formatLedgerDateHeading(selectedDate)) + '</p>' +
          '</div>' +
          '<span class="ledger-notes-status" id="ledger-day-note-status">' + esc(dayNoteStatusText) + '</span>' +
        '</div>' +
        '<textarea id="ledger-day-note" class="textarea ledger-day-note-input" rows="3" placeholder="Add notes or remarks for this date..." aria-label="Daily Ledger Notes for ' + esc(selectedDate) + '">' + esc(dayNoteVal) + '</textarea>' +
      '</div>';

    return (
      '<section class="stack">' +
        '<div class="card ledger-date-card stack-sm">' +
          '<div class="ledger-date-top">' +
            '<div>' +
              '<h2 class="card-title">Daily Ledger</h2>' +
              '<p class="card-subtitle">' + esc(formatLedgerDateHeading(selectedDate)) + (isToday ? ' <span class="status-pill pill-delivered" style="margin-left:6px;">Today</span>' : '') + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="ledger-date-controls">' +
            '<button type="button" class="btn ledger-nav-btn" id="ledger-prev-btn">&lt; Prev</button>' +
            '<input type="date" class="input ledger-date-input" id="ledger-date-input" value="' + esc(selectedDate) + '" aria-label="Select ledger date" />' +
            '<button type="button" class="btn ' + (isToday ? 'btn-primary' : '') + ' ledger-nav-btn" id="ledger-today-btn">Today</button>' +
            '<button type="button" class="btn ledger-nav-btn" id="ledger-next-btn">Next &gt;</button>' +
          '</div>' +
        '</div>' +
        '<div class="card stack-sm">' +
          '<div class="card-header" style="margin-bottom:2px;">' +
            '<div><h3 class="card-title">All Daily Transactions &amp; Expenses</h3><p class="card-subtitle">Tap any customer name for history, any expense row to edit, or update notes directly in the Notes column.</p></div>' +
          '</div>' +
          '<div class="ledger-filter-pills" role="tablist" aria-label="Ledger filter">' + filterPills + '</div>' +
          tableHtml +
        '</div>' +
        finSummaryHtml +
        dayNotesHtml +
      '</section>'
    );
  }

  function bindLedgerEvents() {
    var prevBtn = document.getElementById('ledger-prev-btn');
    var nextBtn = document.getElementById('ledger-next-btn');
    var todayBtn = document.getElementById('ledger-today-btn');
    var dateInp = document.getElementById('ledger-date-input');

    if (prevBtn) prevBtn.onclick = function () {
      ui.ledger.date = shiftDateKey(ui.ledger.date || getTodayLocalDateStr(), -1);
      renderApp();
    };
    if (nextBtn) nextBtn.onclick = function () {
      ui.ledger.date = shiftDateKey(ui.ledger.date || getTodayLocalDateStr(), 1);
      renderApp();
    };
    if (todayBtn) todayBtn.onclick = function () {
      var nowKey = getTodayLocalDateStr();
      ui.ledger.date = nowKey;
      ui.ledger.autoTodayDate = nowKey;
      renderApp();
    };
    if (dateInp) dateInp.onchange = function () {
      var val = String(dateInp.value || '').trim();
      ui.ledger.date = val || getTodayLocalDateStr();
      renderApp();
    };

    document.querySelectorAll('[data-ledger-filter]').forEach(function (btn) {
      btn.onclick = function () {
        ui.ledger.filter = btn.getAttribute('data-ledger-filter') || 'ALL';
        renderApp();
      };
    });

    document.querySelectorAll('[data-ledger-cust]').forEach(function (btn) {
      btn.onclick = function () {
        var cname = btn.getAttribute('data-ledger-cust') || '';
        if (cname) openCustomerHistoryPopup(cname, { syncFromTab: false, resetCategory: true });
      };
    });

    // Auto-saving Per-Date Daily Ledger Notes
    var dayNoteEl = document.getElementById('ledger-day-note');
    var dayNoteStatusEl = document.getElementById('ledger-day-note-status');
    var activeLedgerDateKey = ui.ledger.date || getTodayLocalDateStr();
    var dayNoteTimer = null;

    function persistDayNote(rawVal, flushNow) {
      if (!state.ledgerNotes || typeof state.ledgerNotes !== 'object' || Array.isArray(state.ledgerNotes)) {
        state.ledgerNotes = {};
      }
      var strVal = String(rawVal || '');
      if (strVal.trim()) {
        state.ledgerNotes[activeLedgerDateKey] = strVal;
      } else {
        delete state.ledgerNotes[activeLedgerDateKey];
      }
      if (dayNoteTimer) {
        clearTimeout(dayNoteTimer);
        dayNoteTimer = null;
      }
      var writeNow = function () {
        saveState();
        if (dayNoteStatusEl) {
          dayNoteStatusEl.textContent = strVal.trim() ? 'Saved for ' + formatShortDate(activeLedgerDateKey) : 'Auto-saves as you type';
          dayNoteStatusEl.classList.remove('is-saving');
        }
      };
      if (flushNow) {
        writeNow();
      } else {
        if (dayNoteStatusEl) {
          dayNoteStatusEl.textContent = 'Saving…';
          dayNoteStatusEl.classList.add('is-saving');
        }
        dayNoteTimer = setTimeout(writeNow, 250);
      }
    }

    if (dayNoteEl) {
      dayNoteEl.oninput = function () {
        persistDayNote(dayNoteEl.value, false);
      };
      dayNoteEl.onblur = function () {
        persistDayNote(dayNoteEl.value, true);
      };
    }

    // Inline Row Notes synced directly with History (state.records[].note & .notes)
    function buildCombinedRowNote(primaryStr, extraJson) {
      var parts = [];
      var seen = {};
      function addPart(t) {
        var c = String(t || '').trim();
        if (!c) return;
        var k = c.toLowerCase();
        if (seen[k]) return;
        seen[k] = true;
        parts.push(c);
      }
      addPart(primaryStr);
      if (extraJson) {
        try {
          var arr = JSON.parse(extraJson);
          if (Array.isArray(arr)) {
            arr.forEach(addPart);
          }
        } catch (e) { /* ignore malformed metadata */ }
      }
      return parts.join(' · ');
    }

    var rowNoteTimers = {};
    document.querySelectorAll('[data-ledger-note-id]').forEach(function (inp) {
      var recId = inp.getAttribute('data-ledger-note-id') || '';
      var extraJson = inp.getAttribute('data-ledger-extra-notes') || '[]';
      if (!recId) return;

      function syncRowNote(flushNow) {
        var val = String(inp.value || '');
        var rec = findRecord(recId);
        if (rec) {
          rec.note = val;
          rec.notes = val;
        }
        var subEl = document.querySelector('[data-ledger-subnote-id="' + recId.replace(/"/g, '\\"') + '"]');
        if (subEl) {
          var combined = buildCombinedRowNote(val, extraJson);
          subEl.textContent = combined;
          if (combined) {
            subEl.removeAttribute('hidden');
          } else {
            subEl.setAttribute('hidden', '');
          }
        }
        if (rowNoteTimers[recId]) {
          clearTimeout(rowNoteTimers[recId]);
          delete rowNoteTimers[recId];
        }
        if (flushNow) {
          saveState();
        } else {
          rowNoteTimers[recId] = setTimeout(function () {
            saveState();
            delete rowNoteTimers[recId];
          }, 250);
        }
      }

      inp.oninput = function () { syncRowNote(false); };
      inp.onblur = function () { syncRowNote(true); };
    });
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
            '<span class="inline-badge ' + (c.defaultPriceType === 'RETAILER' ? 'badge-total' : (c.defaultPriceType === 'SPECIAL' ? 'badge-loan' : 'badge-full')) + '">' + (c.defaultPriceType === 'RETAILER' ? 'Retailer' : (c.defaultPriceType === 'SPECIAL' ? 'Special' : 'Household')) + '</span>' +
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
          '<option value="CONSUMER" ' + (c.defaultPriceType !== 'RETAILER' && c.defaultPriceType !== 'SPECIAL' ? 'selected' : '') + '>Household</option>' +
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
          '<div class="muted mono">Angkat: ' + esc(money(t.angkatPerKg)) + '/kg · Weight: ' + esc(sizeLabel(t.sizeKg)) + ' · Ret: ' + esc(money(t.retailerPrice)) + ' · HH: ' + esc(money(t.consumerPrice)) + (t.specialPrice > 0 ? ' · Spec: ' + esc(money(t.specialPrice)) : '') + ' · Puhunan: <strong>' + esc(money(puh)) + '</strong></div>' +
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

    var plantaCardsHtml = (state.plantas || []).map(function (p) {
      var resolved = getPlantaBrandsResolved(p);
      var summary = resolved.length === 0
        ? '<span class="muted">No active brands assigned</span>'
        : resolved.map(function (entry) {
            return esc(entry.tank.brand + ' ' + sizeLabel(entry.tank.sizeKg)) + ': <strong>' + esc(money(entry.pricePerKg)) + '/kg</strong>';
          }).join(' · ');
      return (
        '<div class="price-row planta-card-row">' +
          '<div class="price-row-head">' +
            '<strong>' + esc(p.name) + '</strong>' +
            '<span class="muted mono">' + resolved.length + ' ' + (resolved.length === 1 ? 'brand' : 'brands') + '</span>' +
          '</div>' +
          '<div class="muted mono" style="font-size:12.5px;">' + summary + '</div>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-primary" data-set-planta-edit="' + esc(p.id) + '">Edit / Brands</button>' +
            '<button type="button" class="btn btn-danger-outline" data-set-planta-del="' + esc(p.id) + '">Delete</button>' +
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
          '<h2 class="card-title">Store &amp; Welcome Screen</h2>' +
          '<div class="form-grid-2">' +
            '<div class="field">' +
              '<label for="set-store">Store Name</label>' +
              '<input id="set-store" class="input" value="' + esc(state.settings.storeName) + '" placeholder="My LPG Store" />' +
            '</div>' +
            '<div class="field">' +
              '<label for="set-owner">Owner Name (Greeting)</label>' +
              '<input id="set-owner" class="input" value="' + esc(state.settings.ownerName || '') + '" placeholder="e.g., Juan (defaults to Boss)" />' +
            '</div>' +
          '</div>' +
          '<div class="welcome-setting-row">' +
            '<label class="welcome-toggle-label">' +
              '<input id="set-show-welcome" type="checkbox"' + (state.settings.showWelcomeScreen !== false ? ' checked' : '') + ' />' +
              '<span>Show Welcome Screen on launch</span>' +
            '</label>' +
            '<div class="btn-row">' +
              '<button type="button" class="btn" id="preview-welcome-btn">Preview Welcome Screen</button>' +
              '<button type="button" class="btn btn-primary" id="set-save-store">Save Name</button>' +
            '</div>' +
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

        '<div class="card stack-sm" id="settings-plantas-card">' +
          '<div class="card-header" style="margin-bottom:4px;">' +
            '<div><h2 class="card-title">Plantas (Refilling Suppliers)</h2><p class="card-subtitle">Configure suppliers, assign cylinder brands, and set each Planta\'s ₱/kg angkat rates.</p></div>' +
            '<button type="button" class="btn btn-primary" id="add-planta-btn">+ Add Planta</button>' +
          '</div>' +
          (plantaCardsHtml || '<p class="muted">No Plantas added yet. Add your first refilling supplier to log refills by Planta.</p>') +
        '</div>' +

        '<div class="card stack-sm">' +
          '<div class="card-header" style="margin-bottom:4px;">' +
            '<div><h2 class="card-title">Brands, Angkat/kg & Pricing</h2><p class="card-subtitle">Each brand has its own Angkat/kg, weight, Retailer price, Household price, and automatic Puhunan.</p></div>' +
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
          (state.plantas || []).forEach(function (p) {
            if (Array.isArray(p.brands)) {
              p.brands = p.brands.filter(function (b) { return b && b.tankId !== tank.id; });
            }
          });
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
          '<div class="field"><label>Household</label><input id="te-con" class="input mono" type="number" min="0" step="1" value="' + esc(t.consumerPrice) + '" /></div>' +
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
      var ownerEl = document.getElementById('set-owner');
      var ownerVal = ownerEl ? ownerEl.value.trim() : '';
      if (!val) { showToast('Store name cannot be empty.', 'error'); return; }
      state.settings.storeName = val;
      state.settings.ownerName = ownerVal;
      saveState(); showToast('Store & owner name saved!', 'success'); renderApp();
    };
    var swChk = document.getElementById('set-show-welcome');
    if (swChk) swChk.onchange = function () {
      state.settings.showWelcomeScreen = Boolean(swChk.checked);
      saveState();
      showToast(state.settings.showWelcomeScreen ? 'Welcome Screen enabled on launch.' : 'Welcome Screen turned off on launch.', 'success');
    };
    var prevWelBtn = document.getElementById('preview-welcome-btn');
    if (prevWelBtn) prevWelBtn.onclick = function () {
      showWelcomeLockscreen({ preview: true });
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

    var addPlantaBtn = document.getElementById('add-planta-btn');
    if (addPlantaBtn) addPlantaBtn.onclick = function () { openPlantaEditorModal(null); };
    document.querySelectorAll('[data-set-planta-edit]').forEach(function (btn) {
      btn.onclick = function () {
        var p = findPlanta(btn.getAttribute('data-set-planta-edit'));
        if (p) openPlantaEditorModal(p);
      };
    });
    document.querySelectorAll('[data-set-planta-del]').forEach(function (btn) {
      btn.onclick = function () {
        var p = findPlanta(btn.getAttribute('data-set-planta-del'));
        if (p) openRemovePlantaModal(p);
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
    else if (ui.tab === 'ledger') body = renderLedgerTab();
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
    else if (ui.tab === 'ledger') bindLedgerEvents();
    else if (ui.tab === 'profit') bindProfitEvents();
    else if (ui.tab === 'history') bindHistoryEvents();
    else if (ui.tab === 'loans') bindLoansEvents();
    else if (ui.tab === 'contacts') bindContactsEvents();
    else if (ui.tab === 'settings') bindSettingsEvents();

    // Auto-scroll active bottom nav tab into view on narrow scrollable phones
    var activeBotBtn = document.querySelector('.bottom-nav .bottom-nav-btn.active');
    if (activeBotBtn && typeof activeBotBtn.scrollIntoView === 'function') {
      try {
        activeBotBtn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'auto' });
      } catch (e) {}
    }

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
      if (ui.pos.priceType === 'SPECIAL') {
        showToast('Set Special Price for ' + tank.brand + ' ' + sizeLabel(tank.sizeKg) + ' in Settings first.', 'error');
        return;
      }
      showToast('Set price for ' + tank.brand + ' in Settings first.', 'error');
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

      var editLoanBtn = t.closest('[data-edit-loan]');
      if (editLoanBtn) {
        openEditLoanModal(editLoanBtn.getAttribute('data-edit-loan'));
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
            ui.history.search,
            ui.history.opsPlanta || 'ALL'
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
      // 0. Ignore Back while Welcome Lock Screen is covering the app
      var welEl = document.getElementById('welcome-lockscreen');
      if (welEl && !welEl.hidden) {
        return;
      }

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

  /* ---------- Lock-Screen Style Welcome Overlay ---------- */

  var welcomeClockTimer = null;

  function getTimeGreeting(dateObj) {
    var hr = dateObj.getHours();
    if (hr >= 5 && hr < 12) return 'Good Morning';
    if (hr >= 12 && hr < 18) return 'Good Afternoon';
    return 'Good Evening';
  }

  function buildWelcomeTankSvg() {
    return (
      '<svg class="wel-lpg-art" viewBox="0 0 180 180" aria-hidden="true">' +
        '<circle cx="90" cy="90" r="82" fill="none" stroke="rgba(245,158,11,0.16)" stroke-width="1.5" />' +
        '<circle cx="90" cy="90" r="68" fill="rgba(245,158,11,0.06)" stroke="rgba(56,189,248,0.18)" stroke-width="1" stroke-dasharray="4 5" />' +
        '<ellipse cx="90" cy="148" rx="34" ry="7" fill="rgba(2,6,23,0.45)" />' +
        // Cylinder protective collar & valve
        '<path d="M72 48 C72 39 108 39 108 48 L108 58 L72 58 Z" fill="#1e293b" stroke="#64748b" stroke-width="2" />' +
        '<rect x="85" y="45" width="10" height="9" rx="2" fill="#f59e0b" />' +
        // Cylinder body
        '<rect x="56" y="58" width="68" height="84" rx="24" fill="#334155" stroke="#94a3b8" stroke-width="2.2" />' +
        '<path d="M68 62 C62 72 62 126 68 138" fill="none" stroke="rgba(255,255,255,0.2)" stroke-width="4" stroke-linecap="round" />' +
        '<rect x="56" y="96" width="68" height="4" fill="rgba(15,23,42,0.45)" />' +
        // Base ring
        '<path d="M65 137 L115 137 L119 147 L61 147 Z" fill="#1e293b" stroke="#64748b" stroke-width="1.8" stroke-linejoin="round" />' +
        // Flame emblem inside tank body
        '<path d="M90 73 C101 85 104 94 104 103 C104 112 97.5 119 90 119 C82.5 119 76 112 76 103 C76 94 82 84 90 73 Z" fill="#38bdf8" />' +
        '<path d="M90 86 C96 93 97.5 99 97.5 104.5 C97.5 110 94 114 90 114 C86 114 82.5 110 82.5 104.5 C82.5 99 85 92.5 90 86 Z" fill="#f59e0b" />' +
        '<circle cx="90" cy="107" r="4" fill="#fef3c7" />' +
      '</svg>'
    );
  }

  function showWelcomeLockscreen(opts) {
    var root = document.getElementById('welcome-lockscreen');
    if (!root) return;
    if (welcomeClockTimer) {
      clearInterval(welcomeClockTimer);
      welcomeClockTimer = null;
    }

    var rawOwner = String((state.settings && state.settings.ownerName) || '').trim();
    var displayOwner = rawOwner || 'Boss';
    var storeName = String((state.settings && state.settings.storeName) || 'My LPG Store').trim() || 'My LPG Store';
    var showOwnerHint = !rawOwner;
    var dismissed = false;
    var onDismissCb = opts && typeof opts.onDismiss === 'function' ? opts.onDismiss : null;

    root.innerHTML =
      '<div class="wel-inner" id="wel-inner">' +
        '<div class="wel-top">' +
          '<div class="wel-clock mono" id="wel-clock">--:--</div>' +
          '<div class="wel-date" id="wel-date">—</div>' +
        '</div>' +
        '<div class="wel-center">' +
          buildWelcomeTankSvg() +
          '<div class="wel-greeting" id="wel-greeting">Welcome, ' + esc(displayOwner) + '</div>' +
          (showOwnerHint ? '<div class="wel-owner-hint">Customize your name in Settings</div>' : '') +
          '<div class="wel-store">' + esc(storeName) + '</div>' +
        '</div>' +
        '<div class="wel-bottom">' +
          '<button type="button" class="wel-unlock-btn" id="wel-unlock-btn" aria-label="Swipe up or tap to open POS">' +
            '<span class="wel-chevrons" aria-hidden="true">' +
              '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"></polyline></svg>' +
              '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"></polyline></svg>' +
            '</span>' +
            '<span>Swipe up or tap to open POS</span>' +
          '</button>' +
        '</div>' +
      '</div>';

    function syncClock() {
      var now = new Date();
      var clkEl = document.getElementById('wel-clock');
      var dtEl = document.getElementById('wel-date');
      var grEl = document.getElementById('wel-greeting');
      if (clkEl) {
        clkEl.textContent = now.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', hour12: true });
      }
      if (dtEl) {
        dtEl.textContent = now.toLocaleDateString('en-PH', { weekday: 'long', month: 'short', day: 'numeric' });
      }
      if (grEl) {
        grEl.textContent = getTimeGreeting(now) + ', ' + displayOwner;
      }
    }

    syncClock();
    root.style.transition = 'none';
    root.style.transform = 'translateY(0)';
    root.style.opacity = '1';
    root.hidden = false;
    document.body.classList.add('welcome-locked');
    welcomeClockTimer = setInterval(syncClock, 1000);

    function dismissWelcome() {
      if (dismissed) return;
      dismissed = true;
      if (welcomeClockTimer) {
        clearInterval(welcomeClockTimer);
        welcomeClockTimer = null;
      }
      root.style.transition = 'transform 0.36s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.32s ease';
      root.style.transform = 'translateY(-100%)';
      root.style.opacity = '0';
      setTimeout(function () {
        root.hidden = true;
        root.style.transition = '';
        root.style.transform = '';
        root.style.opacity = '';
        document.body.classList.remove('welcome-locked');
        if (onDismissCb) onDismissCb();
      }, 370);
    }

    // Touch drag physics (swipe upward to unlock)
    var dragStartY = 0;
    var dragStartTime = 0;
    var dragDeltaY = 0;
    var lastDragMoved = false;
    var isDragging = false;

    root.ontouchstart = function (ev) {
      if (dismissed || !ev.touches || ev.touches.length !== 1) return;
      isDragging = true;
      dragStartY = ev.touches[0].clientY;
      dragStartTime = Date.now();
      dragDeltaY = 0;
      lastDragMoved = false;
      root.style.transition = 'none';
    };

    root.ontouchmove = function (ev) {
      if (!isDragging || dismissed || !ev.touches || ev.touches.length !== 1) return;
      var curY = ev.touches[0].clientY;
      dragDeltaY = Math.max(0, dragStartY - curY);
      if (dragDeltaY > 8) lastDragMoved = true;
      if (dragDeltaY > 0) {
        ev.preventDefault();
        var vh = Math.max(320, window.innerHeight || 640);
        var fade = Math.max(0.28, 1 - (dragDeltaY / (vh * 0.9)));
        root.style.transform = 'translateY(-' + dragDeltaY.toFixed(1) + 'px)';
        root.style.opacity = String(fade);
      }
    };

    function finishDrag() {
      if (!isDragging || dismissed) return;
      isDragging = false;
      var vh = Math.max(320, window.innerHeight || 640);
      var elapsed = Math.max(1, Date.now() - dragStartTime);
      var isFastFlick = dragDeltaY > 45 && elapsed < 260;
      if (dragDeltaY >= vh * 0.25 || isFastFlick) {
        dismissWelcome();
      } else {
        root.style.transition = 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.24s ease';
        root.style.transform = 'translateY(0)';
        root.style.opacity = '1';
      }
      dragDeltaY = 0;
    }

    root.ontouchend = finishDrag;
    root.ontouchcancel = finishDrag;

    var unlockBtn = document.getElementById('wel-unlock-btn');
    if (unlockBtn) {
      unlockBtn.onclick = function (ev) {
        ev.stopPropagation();
        dismissWelcome();
      };
    }

    root.onclick = function (ev) {
      if (lastDragMoved) {
        lastDragMoved = false;
        return;
      }
      if (ev.target && ev.target.closest && ev.target.closest('#wel-unlock-btn')) return;
      dismissWelcome();
    };
  }

  function checkLocalDayRollover() {
    var nowKey = todayKey();
    if (nowKey !== lastRenderedDate) {
      var prevKey = lastRenderedDate;
      lastRenderedDate = nowKey;
      if (!ui.pos.saleDate || ui.pos.saleDate === prevKey) {
        ui.pos.saleDate = nowKey;
      }
      syncLedgerAutoToday();
      updateHeaderSalesPill();
      if (ui.tab === 'dashboard' || ui.tab === 'ledger' || ui.tab === 'profit' || ui.tab === 'settings') {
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

  if (state.settings.showWelcomeScreen !== false) {
    showWelcomeLockscreen({
      onDismiss: function () {
        if (!state.settings.hasSeenTutorial) {
          setTimeout(openWelcomeTutorialModal, 180);
        }
      }
    });
  } else if (!state.settings.hasSeenTutorial) {
    setTimeout(openWelcomeTutorialModal, 180);
  }
})();
