"use strict";

(function (global) {
  const STORAGE_PREFIX = "metabox-pos";
  const STORAGE_KEYS = {
    settings: STORAGE_PREFIX + ":settings:v1",
    transactions: STORAGE_PREFIX + ":transactions:v1"
  };
  const EVENTS = {
    settingsChanged: "pos:settings-changed",
    transactionsChanged: "pos:transactions-changed"
  };
  const TIME_ZONE = "Indian/Mauritius";
  const memoryStore = {};

  const DEFAULT_SETTINGS = {
    storeName: "Teak World POS",
    storeAddress: "Grand Baie Showroom",
    storePhone: "",
    storeFooter: "Thank you for shopping with us.",
    autoPrintReceipt: false,
    showReceiptAfterSale: true,
    defaultOpeningFloat: 0,
    terminalId: "POS-TERM-001",
    terminalName: "Front Desk POS"
  };

  const POSRuntime = {
    events: EVENTS,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    getTransactions: getTransactions,
    recordTransaction: recordTransaction,
    getLastTransaction: getLastTransaction,
    getTransactionsForDate: getTransactionsForDate,
    getTodayTransactions: getTodayTransactions,
    getOpeningFloat: getOpeningFloat,
    getDrawerSnapshot: getDrawerSnapshot,
    buildDailySeries: buildDailySeries,
    buildWeeklySeries: buildWeeklySeries,
    buildMonthlySeries: buildMonthlySeries,
    getPerformanceSnapshot: getPerformanceSnapshot,
    openReceiptPreview: openReceiptPreview,
    printReceipt: printReceipt,
    formatCurrency: formatCurrency,
    formatDateTime: formatDateTime,
    getDateKey: getDateKey,
    escapeHtml: escapeHtml,
    clone: clone
  };

  let receiptModal = null;
  let currentReceipt = null;

  function loadSettings() {
    const raw = readJson(STORAGE_KEYS.settings, {});
    return Object.assign({}, DEFAULT_SETTINGS, sanitizeSettings(raw));
  }

  function saveSettings(partial) {
    const next = Object.assign({}, loadSettings(), sanitizeSettings(partial));
    writeJson(STORAGE_KEYS.settings, next);
    emit(EVENTS.settingsChanged, { settings: next });
    return next;
  }

  function sanitizeSettings(input) {
    const source = isPlainObject(input) ? input : {};
    return {
      storeName: trim(source.storeName || source.store_name) || DEFAULT_SETTINGS.storeName,
      storeAddress: trim(source.storeAddress || source.store_address) || DEFAULT_SETTINGS.storeAddress,
      storePhone: trim(source.storePhone || source.store_phone),
      storeFooter: trim(source.storeFooter || source.store_footer) || DEFAULT_SETTINGS.storeFooter,
      autoPrintReceipt: toBoolean(source.autoPrintReceipt),
      showReceiptAfterSale: source.showReceiptAfterSale !== undefined ? toBoolean(source.showReceiptAfterSale) : true,
      defaultOpeningFloat: roundCurrency(source.defaultOpeningFloat),
      terminalId: trim(source.terminalId || source.terminal_id) || DEFAULT_SETTINGS.terminalId,
      terminalName: trim(source.terminalName || source.terminal_name) || DEFAULT_SETTINGS.terminalName
    };
  }

  function getTransactions() {
    const records = readJson(STORAGE_KEYS.transactions, []);
    if (!Array.isArray(records)) return [];

    return records
      .map(normalizeTransaction)
      .filter(Boolean)
      .sort(function (a, b) {
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
  }

  function recordTransaction(input) {
    const record = normalizeTransaction(input);
    if (!record) return null;

    const list = getTransactions().filter(function (entry) {
      return !(entry.transaction_id && entry.transaction_id === record.transaction_id);
    });

    list.unshift(record);
    writeJson(STORAGE_KEYS.transactions, list.slice(0, 1500));
    emit(EVENTS.transactionsChanged, { record: record });
    return record;
  }

  function getLastTransaction() {
    const list = getTransactions();
    return list.length ? list[0] : null;
  }

  function getTransactionsForDate(cashierEmail, dateInput) {
    const email = normalizeEmail(cashierEmail);
    const dateKey = getDateKey(dateInput || new Date());
    return getTransactions().filter(function (entry) {
      return matchesCashier(entry, email) && entry.date_key === dateKey;
    });
  }

  function getTodayTransactions(cashierEmail) {
    return getTransactionsForDate(cashierEmail, new Date());
  }

  function getOpeningFloat(cashierEmail, dateInput) {
    const email = normalizeEmail(cashierEmail);
    const dateKey = getDateKey(dateInput || new Date());
    return resolveOpeningFloatInternal(email, dateKey, 0);
  }

  function getDrawerSnapshot(cashierEmail, dateInput) {
    const email = normalizeEmail(cashierEmail);
    const dateKey = getDateKey(dateInput || new Date());
    const transactions = getTransactionsForDate(email, dateKey);
    const openingFloat = getOpeningFloat(email, dateKey);

    let cashSales = 0;
    let cardSales = 0;
    let grandTotal = 0;

    transactions.forEach(function (entry) {
      grandTotal += roundCurrency(entry.grand_total);
      if (String(entry.payment_method || "").toUpperCase() === "CASH") {
        cashSales += roundCurrency(entry.grand_total);
      } else {
        cardSales += roundCurrency(entry.grand_total);
      }
    });

    cashSales = roundCurrency(cashSales);
    cardSales = roundCurrency(cardSales);
    grandTotal = roundCurrency(grandTotal);

    return {
      date_key: dateKey,
      opening_float: openingFloat,
      cash_sales: cashSales,
      card_sales: cardSales,
      closing_float: roundCurrency(openingFloat + cashSales),
      estimated_drawer_total: roundCurrency(openingFloat + cashSales),
      grand_total: grandTotal,
      transaction_count: transactions.length
    };
  }

  function getPerformanceSnapshot(cashierEmail) {
    const today = getDrawerSnapshot(cashierEmail, new Date());
    const all = filterTransactionsByCashier(getTransactions(), cashierEmail);
    let weeklySales = 0;
    let monthlySales = 0;
    let weeklyCount = 0;
    let monthlyCount = 0;
    const todayDate = new Date();
    const weekStart = startOfWeek(todayDate);
    const monthStart = new Date(todayDate.getFullYear(), todayDate.getMonth(), 1);

    all.forEach(function (entry) {
      const created = new Date(entry.created_at);
      if (Number.isNaN(created.getTime())) return;

      if (created >= weekStart) {
        weeklySales += roundCurrency(entry.grand_total);
        weeklyCount += 1;
      }
      if (created >= monthStart) {
        monthlySales += roundCurrency(entry.grand_total);
        monthlyCount += 1;
      }
    });

    return {
      today: today,
      weekly_sales: roundCurrency(weeklySales),
      monthly_sales: roundCurrency(monthlySales),
      weekly_count: weeklyCount,
      monthly_count: monthlyCount
    };
  }

  function buildDailySeries(cashierEmail, days) {
    const count = clampWhole(days, 7, 1, 31);
    const transactions = filterTransactionsByCashier(getTransactions(), cashierEmail);
    const out = [];

    for (let i = count - 1; i >= 0; i--) {
      const date = shiftDate(new Date(), -i);
      const key = getDateKey(date);
      const label = formatDayLabel(date);
      let total = 0;
      let txCount = 0;

      transactions.forEach(function (entry) {
        if (entry.date_key !== key) return;
        total += roundCurrency(entry.grand_total);
        txCount += 1;
      });

      out.push({
        key: key,
        label: label,
        total: roundCurrency(total),
        count: txCount
      });
    }

    return out;
  }

  function buildWeeklySeries(cashierEmail, weeks) {
    const count = clampWhole(weeks, 6, 1, 16);
    const transactions = filterTransactionsByCashier(getTransactions(), cashierEmail);
    const out = [];
    const currentWeekStart = startOfWeek(new Date());

    for (let i = count - 1; i >= 0; i--) {
      const weekStart = shiftDate(currentWeekStart, -(i * 7));
      const weekEnd = shiftDate(weekStart, 6);
      let total = 0;
      let txCount = 0;

      transactions.forEach(function (entry) {
        const created = new Date(entry.created_at);
        if (Number.isNaN(created.getTime())) return;
        if (created < weekStart || created > endOfDay(weekEnd)) return;
        total += roundCurrency(entry.grand_total);
        txCount += 1;
      });

      out.push({
        key: getDateKey(weekStart),
        label: "Wk " + formatShortDate(weekStart),
        total: roundCurrency(total),
        count: txCount
      });
    }

    return out;
  }

  function buildMonthlySeries(cashierEmail, months) {
    const count = clampWhole(months, 6, 1, 12);
    const transactions = filterTransactionsByCashier(getTransactions(), cashierEmail);
    const out = [];
    const now = new Date();

    for (let i = count - 1; i >= 0; i--) {
      const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
      let total = 0;
      let txCount = 0;

      transactions.forEach(function (entry) {
        const created = new Date(entry.created_at);
        if (Number.isNaN(created.getTime())) return;
        const entryKey = created.getFullYear() + "-" + String(created.getMonth() + 1).padStart(2, "0");
        if (entryKey !== key) return;
        total += roundCurrency(entry.grand_total);
        txCount += 1;
      });

      out.push({
        key: key,
        label: date.toLocaleDateString("en-US", { month: "short", year: "numeric" }),
        total: roundCurrency(total),
        count: txCount
      });
    }

    return out;
  }

  function openReceiptPreview(input, options) {
    const record = normalizeTransaction(input);
    if (!record) return;

    currentReceipt = record;
    ensureReceiptModal();

    const settings = loadSettings();
    const opts = isPlainObject(options) ? options : {};
    const titleEl = receiptModal.querySelector("[data-receipt-title]");
    const metaEl = receiptModal.querySelector("[data-receipt-meta]");
    const bodyEl = receiptModal.querySelector("[data-receipt-body]");

    if (titleEl) {
      titleEl.textContent = record.transaction_number || "Receipt Preview";
    }
    if (metaEl) {
      metaEl.textContent = "Generated " + formatDateTime(record.created_at);
    }
    if (bodyEl) {
      bodyEl.innerHTML = buildReceiptMarkup(record, settings);
    }

    receiptModal.hidden = false;
    receiptModal.classList.add("is-open");

    if ((opts.autoPrint || settings.autoPrintReceipt) && opts.silent !== true) {
      global.setTimeout(function () {
        printReceipt(record);
      }, 120);
    }
  }

  function printReceipt(input) {
    const record = normalizeTransaction(input || currentReceipt);
    if (!record) return;

    const settings = loadSettings();
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";

    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(buildReceiptDocument(record, settings));
    doc.close();

    global.setTimeout(function () {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } finally {
        global.setTimeout(function () {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 800);
      }
    }, 120);
  }

  function ensureReceiptModal() {
    if (receiptModal && document.body.contains(receiptModal)) return;

    const modal = document.createElement("div");
    modal.className = "receipt-modal";
    modal.hidden = true;
    modal.innerHTML = [
      '<div class="receipt-modal__backdrop" data-receipt-action="close"></div>',
      '<section class="receipt-modal__panel" role="dialog" aria-modal="true" aria-labelledby="receiptModalTitle">',
      '  <header class="receipt-modal__header">',
      '    <div>',
      '      <h3 id="receiptModalTitle" data-receipt-title>Receipt Preview</h3>',
      '      <p data-receipt-meta></p>',
      "    </div>",
      '    <button type="button" class="receipt-modal__close" data-receipt-action="close" aria-label="Close">×</button>',
      "  </header>",
      '  <div class="receipt-modal__body" data-receipt-body></div>',
      '  <footer class="receipt-modal__footer">',
      '    <button type="button" class="btn btn-ghost btn-sm" data-receipt-action="close">Close</button>',
      '    <button type="button" class="btn btn-primary btn-sm" data-receipt-action="print">Print Receipt</button>',
      "  </footer>",
      "</section>"
    ].join("");

    modal.addEventListener("click", function (event) {
      const action = event.target && event.target.getAttribute("data-receipt-action");
      if (!action) return;
      if (action === "close") {
        modal.hidden = true;
        modal.classList.remove("is-open");
      } else if (action === "print") {
        printReceipt(currentReceipt);
      }
    });

    document.body.appendChild(modal);
    receiptModal = modal;
  }

  function buildReceiptDocument(record, settings) {
    return [
      "<!DOCTYPE html>",
      '<html lang="en">',
      "<head>",
      '<meta charset="UTF-8" />',
      '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
      "<title>Receipt</title>",
      "<style>",
      "body{margin:0;padding:18px;font-family:Segoe UI,Arial,sans-serif;background:#ffffff;color:#111827;}",
      ".receipt-print{max-width:360px;margin:0 auto;border:1px dashed #9ca3af;padding:18px;}",
      ".receipt-print h1{margin:0 0 6px;font-size:22px;}",
      ".receipt-print p{margin:2px 0;font-size:12px;color:#4b5563;}",
      ".receipt-print table{width:100%;border-collapse:collapse;margin-top:14px;font-size:12px;}",
      ".receipt-print th,.receipt-print td{padding:6px 0;border-bottom:1px solid #e5e7eb;text-align:left;vertical-align:top;}",
      ".receipt-print td:last-child,.receipt-print th:last-child{text-align:right;}",
      ".receipt-print .summary{margin-top:14px;display:grid;gap:6px;font-size:13px;}",
      ".receipt-print .summary div{display:flex;justify-content:space-between;gap:12px;}",
      ".receipt-print .summary .grand{font-weight:700;font-size:15px;color:#0f172a;}",
      ".receipt-print .meta{margin-top:12px;padding-top:12px;border-top:1px dashed #9ca3af;display:grid;gap:4px;}",
      ".receipt-print .footer{margin-top:16px;text-align:center;font-size:12px;color:#4b5563;}",
      "@media print{body{padding:0}.receipt-print{border:0;padding:0;max-width:none}}",
      "</style>",
      "</head>",
      "<body>",
      '<div class="receipt-print">',
      buildReceiptMarkup(record, settings),
      "</div>",
      "</body>",
      "</html>"
    ].join("");
  }

  function buildReceiptMarkup(record, settings) {
    const rows = (record.lines || []).map(function (line) {
      return [
        "<tr>",
        "<td>",
        "<div><strong>" + escapeHtml(line.product_name || line.name || "-") + "</strong></div>",
        "<div>" + escapeHtml(line.sku || "") + "</div>",
        "</td>",
        "<td>" + escapeHtml(String(line.quantity || 0)) + "</td>",
        "<td>" + escapeHtml(formatCurrency(line.unit_price)) + "</td>",
        "<td>" + escapeHtml(formatCurrency(line.line_total)) + "</td>",
        "</tr>"
      ].join("");
    }).join("");

    return [
      "<div>",
      "<h1>" + escapeHtml(settings.storeName) + "</h1>",
      settings.storeAddress ? "<p>" + escapeHtml(settings.storeAddress) + "</p>" : "",
      settings.storePhone ? "<p>" + escapeHtml(settings.storePhone) + "</p>" : "",
      "</div>",
      '<div class="meta">',
      "<p><strong>Receipt #:</strong> " + escapeHtml(record.books_receipt_number || record.transaction_number || "-") + "</p>",
      "<p><strong>Transaction #:</strong> " + escapeHtml(record.transaction_number || "-") + "</p>",
      "<p><strong>Date:</strong> " + escapeHtml(formatDateTime(record.created_at)) + "</p>",
      "<p><strong>Cashier:</strong> " + escapeHtml(record.cashier_name || record.cashier_email || "-") + "</p>",
      "<p><strong>Payment:</strong> " + escapeHtml(record.payment_method || "-") + "</p>",
      "</div>",
      "<table>",
      "<thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead>",
      "<tbody>" + rows + "</tbody>",
      "</table>",
      '<div class="summary">',
      "<div><span>Subtotal</span><span>" + escapeHtml(formatCurrency(record.subtotal)) + "</span></div>",
      record.discount_amount > 0
        ? "<div><span>Discount</span><span>-" + escapeHtml(formatCurrency(record.discount_amount)) + "</span></div>"
        : "",
      "<div><span>Tax</span><span>" + escapeHtml(formatCurrency(record.tax_amount)) + "</span></div>",
      '<div class="grand"><span>Grand Total</span><span>' + escapeHtml(formatCurrency(record.grand_total)) + "</span></div>",
      record.payment_method === "CASH"
        ? "<div><span>Cash Received</span><span>" + escapeHtml(formatCurrency(record.cash_received)) + "</span></div>"
        : "",
      record.payment_method === "CASH"
        ? "<div><span>Change</span><span>" + escapeHtml(formatCurrency(record.change_returned)) + "</span></div>"
        : "",
      record.card_reference
        ? "<div><span>Card Ref</span><span>" + escapeHtml(record.card_reference) + "</span></div>"
        : "",
      "</div>",
      settings.storeFooter ? '<div class="footer">' + escapeHtml(settings.storeFooter) + "</div>" : ""
    ].join("");
  }

  function normalizeTransaction(input) {
    if (!isPlainObject(input)) return null;

    const createdAt = normalizeDateTime(input.created_at || input.createdAt || new Date());
    const lines = Array.isArray(input.lines) ? input.lines.map(normalizeLineItem).filter(Boolean) : [];
    const paymentMethod = normalizePaymentMethod(input.payment_method || input.paymentMethod);

    return {
      transaction_id: trim(input.transaction_id || input.id),
      transaction_number: trim(input.transaction_number),
      payment_attempt_id: trim(input.payment_attempt_id),
      books_receipt_id: trim(input.books_receipt_id || input.books_sales_receipt_id || input.books_receipt_number),
      books_receipt_number: trim(input.books_receipt_number || input.books_number || input.sales_receipt_number),
      cashier_email: normalizeEmail(input.cashier_email),
      cashier_name: trim(input.cashier_name),
      actor_email: normalizeEmail(input.actor_email),
      actor_name: trim(input.actor_name),
      session_id: trim(input.session_id),
      session_code: trim(input.session_code),
      terminal_id: trim(input.terminal_id),
      terminal_name: trim(input.terminal_name),
      payment_method: paymentMethod,
      subtotal: roundCurrency(input.subtotal),
      discount_percent: roundCurrency(input.discount_percent),
      discount_amount: roundCurrency(input.discount_amount),
      tax_percent: roundCurrency(input.tax_percent),
      tax_amount: roundCurrency(input.tax_amount),
      grand_total: roundCurrency(input.grand_total),
      cash_received: roundCurrency(input.cash_received),
      change_returned: roundCurrency(input.change_returned),
      card_reference: trim(input.card_reference),
      created_at: createdAt,
      date_key: getDateKey(createdAt),
      lines: lines
    };
  }

  function normalizeLineItem(line) {
    if (!isPlainObject(line)) return null;
    return {
      product_name: trim(line.product_name || line.name),
      sku: trim(line.sku),
      quantity: clampWhole(line.quantity, 0, 0, 999999),
      unit_price: roundCurrency(line.unit_price),
      line_total: roundCurrency(line.line_total)
    };
  }

  function computeClosingForDate(cashierEmail, dateInput, fallbackOpening) {
    const email = normalizeEmail(cashierEmail);
    const opening = roundCurrency(fallbackOpening);
    const list = getTransactionsForDate(email, dateInput);
    const cashSales = list.reduce(function (sum, entry) {
      if (entry.payment_method !== "CASH") return sum;
      return sum + roundCurrency(entry.grand_total);
    }, 0);
    return roundCurrency(opening + cashSales);
  }

  function resolveOpeningFloatInternal(cashierEmail, dateKey, depth) {
    const email = normalizeEmail(cashierEmail);
    const safeDepth = Number(depth) || 0;
    const defaultOpening = roundCurrency(loadSettings().defaultOpeningFloat);

    if (safeDepth > 60) {
      return defaultOpening;
    }

    const previousDate = shiftDate(dateKey, -1);
    const previousKey = getDateKey(previousDate);
    const previousTransactions = getTransactionsForDate(email, previousDate);
    if (!previousTransactions.length) {
      return defaultOpening;
    }

    const previousOpening = resolveOpeningFloatInternal(email, previousKey, safeDepth + 1);
    return computeClosingForDate(email, previousDate, previousOpening);
  }

  function filterTransactionsByCashier(list, cashierEmail) {
    const email = normalizeEmail(cashierEmail);
    if (!email) return list.slice();
    return list.filter(function (entry) {
      return matchesCashier(entry, email);
    });
  }

  function matchesCashier(entry, email) {
    if (!email) return true;
    return normalizeEmail(entry.cashier_email) === email;
  }

  function getDateKey(input) {
    const date = input instanceof Date ? input : new Date(input || new Date());
    if (Number.isNaN(date.getTime())) return "";

    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    });

    const parts = formatter.formatToParts(date);
    const map = {};
    parts.forEach(function (part) {
      map[part.type] = part.value;
    });
    return [map.year, map.month, map.day].join("-");
  }

  function formatDateTime(input) {
    const date = input instanceof Date ? input : new Date(input || new Date());
    if (Number.isNaN(date.getTime())) return trim(input) || "-";
    return date.toLocaleString("en-GB", {
      timeZone: TIME_ZONE,
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatCurrency(value) {
    const amount = roundCurrency(value);
    return "Rs " + amount.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function formatDayLabel(date) {
    return date.toLocaleDateString("en-US", {
      weekday: "short",
      day: "2-digit",
      month: "short"
    });
  }

  function formatShortDate(date) {
    return date.toLocaleDateString("en-US", {
      day: "2-digit",
      month: "short"
    });
  }

  function shiftDate(input, deltaDays) {
    const date = input instanceof Date ? new Date(input.getTime()) : new Date(input);
    if (Number.isNaN(date.getTime())) return new Date();
    date.setDate(date.getDate() + Number(deltaDays || 0));
    return date;
  }

  function startOfWeek(input) {
    const date = input instanceof Date ? new Date(input.getTime()) : new Date(input);
    const day = date.getDay();
    const normalized = day === 0 ? 6 : day - 1;
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - normalized);
    return date;
  }

  function endOfDay(input) {
    const date = input instanceof Date ? new Date(input.getTime()) : new Date(input);
    date.setHours(23, 59, 59, 999);
    return date;
  }

  function normalizeDateTime(input) {
    const date = input instanceof Date ? input : new Date(input || new Date());
    if (Number.isNaN(date.getTime())) return new Date().toISOString();
    return date.toISOString();
  }

  function readJson(key, fallback) {
    try {
      const storage = getStorage();
      const raw = storage.getItem(key);
      if (!raw) return clone(fallback);
      return JSON.parse(raw);
    } catch (_) {
      return clone(fallback);
    }
  }

  function writeJson(key, value) {
    try {
      const storage = getStorage();
      storage.setItem(key, JSON.stringify(value));
    } catch (_) {
      memoryStore[key] = JSON.stringify(value);
    }
  }

  function getStorage() {
    if (global.localStorage) return global.localStorage;
    return {
      getItem: function (key) {
        return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null;
      },
      setItem: function (key, value) {
        memoryStore[key] = String(value);
      }
    };
  }

  function emit(name, detail) {
    if (typeof global.CustomEvent !== "function") return;
    global.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
  }

  function roundCurrency(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
  }

  function clampWhole(value, fallback, min, max) {
    const parsed = Math.round(Number(value));
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  }

  function toBoolean(value) {
    if (value === true || value === false) return value;
    const text = String(value || "").trim().toLowerCase();
    return text === "true" || text === "1" || text === "yes" || text === "on";
  }

  function normalizeEmail(value) {
    return trim(value).toLowerCase();
  }

  function normalizePaymentMethod(value) {
    const text = trim(value).toUpperCase();
    return text === "CARD" ? "CARD" : "CASH";
  }

  function trim(value) {
    return typeof value === "string" ? value.trim() : String(value || "").trim();
  }

  function isPlainObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function clone(value) {
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (_) {
      return value;
    }
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  global.POSRuntime = POSRuntime;
})(typeof window !== "undefined" ? window : globalThis);
