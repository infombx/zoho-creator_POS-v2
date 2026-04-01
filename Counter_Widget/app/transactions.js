"use strict";

(function (global) {
  const POSPages = global.POSPages || {};

  POSPages.renderTransactions = function renderTransactions(container, viewModel) {
    if (!container) return;

    const runtime = global.POSRuntime;
    if (!runtime) {
      container.innerHTML = '<section class="page-placeholder transactions-placeholder"><h2>Transactions</h2><p>POSRuntime is not available.</p></section>';
      return;
    }

    const vm = viewModel || {};
    const profile = vm.profile || {};
    const session = vm.session || {};
    const cashierEmail = normalizeEmail(session.cashier_email || profile.email || vm.actorEmail || "");
    const cashierName = trim(session.cashier_display_name || profile.display_name || cashierEmail || "Cashier");
    const todayTransactions = runtime.getTodayTransactions(cashierEmail);
    const drawer = runtime.getDrawerSnapshot(cashierEmail, new Date());
    const latestTransaction = todayTransactions.length ? todayTransactions[0] : null;

    container.innerHTML = [
      '<section class="transactions-page">',
      '  <header class="transactions-page__hero">',
      '    <div>',
      "      <h2>Transactions</h2>",
      "      <p>Today only, for the signed-in cashier on this device. Receipts can be reprinted any time.</p>",
      "    </div>",
      '    <div class="transactions-page__hero-meta">',
      '      <span class="transactions-chip">Cashier: ' + escapeHtml(cashierName) + "</span>",
      '      <span class="transactions-chip">Date: ' + escapeHtml(runtime.getDateKey(new Date())) + "</span>",
      "    </div>",
      "  </header>",
      '  <section class="transactions-opening-card">',
      "    <div>",
      "      <h3>Opening Float</h3>",
      "      <p>Today's opening float is carried forward automatically from the previous closed session cash. Manual override is disabled.</p>",
      "    </div>",
      '    <div class="transactions-opening-controls">',
      '      <div class="transactions-chip">Opening Float: ' + escapeHtml(runtime.formatCurrency(drawer.opening_float)) + "</div>",
      "    </div>",
      "  </section>",
      '  <section class="transactions-kpi-grid">',
      renderKpi("Opening Float", runtime.formatCurrency(drawer.opening_float), "Estimated start of drawer"),
      renderKpi("Cash Sales", runtime.formatCurrency(drawer.cash_sales), "Cash transactions today"),
      renderKpi("Card Sales", runtime.formatCurrency(drawer.card_sales), "Card transactions today"),
      renderKpi("Closing Float", runtime.formatCurrency(drawer.closing_float), "Opening float + cash sales"),
      renderKpi("Transactions", String(drawer.transaction_count), "Completed transactions today"),
      renderKpi("Grand Total", runtime.formatCurrency(drawer.grand_total), "Total sales today"),
      "  </section>",
      '  <section class="transactions-grid">',
      '    <article class="transactions-panel">',
      "      <div class=\"transactions-panel__header\">",
      "        <div>",
      "          <h3>Today's Sales</h3>",
      "          <p>Only successful sales saved from this widget installation are shown here.</p>",
      "        </div>",
      "      </div>",
      renderTransactionsTable(todayTransactions, runtime),
      "    </article>",
      '    <aside class="transactions-panel transactions-panel--detail">',
      renderLatestTransaction(latestTransaction, runtime),
      "    </aside>",
      "  </section>",
      "</section>"
    ].join("");

    bindEvents(container, todayTransactions, runtime);
  };

  function bindEvents(container, todayTransactions, runtime) {
    const receiptButtons = container.querySelectorAll("[data-transaction-action='receipt']");
    Array.prototype.forEach.call(receiptButtons, function (button) {
      button.addEventListener("click", function () {
        const txId = trim(button.getAttribute("data-transaction-id"));
        const record = todayTransactions.find(function (entry) {
          return trim(entry.transaction_id) === txId || trim(entry.transaction_number) === txId;
        });
        if (!record) return;
        runtime.openReceiptPreview(record, { autoPrint: false });
      });
    });
  }

  function renderTransactionsTable(transactions, runtime) {
    if (!transactions.length) {
      return '<div class="transactions-empty">No completed sales have been stored for today yet.</div>';
    }

    const rows = transactions.map(function (entry) {
      return [
        "<tr>",
        "<td>" + escapeHtml(runtime.formatDateTime(entry.created_at)) + "</td>",
        "<td><strong>" + escapeHtml(entry.transaction_number || "-") + "</strong></td>",
        "<td><span class=\"transactions-method transactions-method--" + escapeHtml(String(entry.payment_method || "").toLowerCase()) + "\">" + escapeHtml(entry.payment_method || "-") + "</span></td>",
        "<td>" + escapeHtml(runtime.formatCurrency(entry.grand_total)) + "</td>",
        "<td>" + escapeHtml(entry.books_receipt_number || "-") + "</td>",
        "<td><button type=\"button\" class=\"btn btn-ghost btn-sm\" data-transaction-action=\"receipt\" data-transaction-id=\"" + escapeHtml(entry.transaction_id || entry.transaction_number) + "\">Print</button></td>",
        "</tr>"
      ].join("");
    }).join("");

    return [
      '<div class="transactions-table-wrap">',
      '  <table class="transactions-table">',
      "    <thead><tr><th>Time</th><th>Transaction</th><th>Payment</th><th>Total</th><th>Books Receipt</th><th></th></tr></thead>",
      "    <tbody>" + rows + "</tbody>",
      "  </table>",
      "</div>"
    ].join("");
  }

  function renderLatestTransaction(entry, runtime) {
    if (!entry) {
      return [
        '<div class="transactions-panel__header">',
        "  <div><h3>Latest Receipt</h3><p>Your most recent successful sale will appear here.</p></div>",
        "</div>",
        '<div class="transactions-empty">No receipt preview is available yet.</div>'
      ].join("");
    }

    const lines = (entry.lines || []).map(function (line) {
      return '<li><span>' + escapeHtml(line.product_name || "-") + "</span><b>" + escapeHtml(String(line.quantity || 0)) + " × " + escapeHtml(runtime.formatCurrency(line.unit_price)) + "</b></li>";
    }).join("");

    return [
      '<div class="transactions-panel__header">',
      "  <div><h3>Latest Receipt</h3><p>Quick proof of the most recent successful payment.</p></div>",
      "</div>",
      '<div class="transactions-receipt-card">',
      '  <div class="transactions-receipt-card__top">',
      "    <strong>" + escapeHtml(entry.books_receipt_number || entry.transaction_number || "-") + "</strong>",
      "    <span>" + escapeHtml(runtime.formatDateTime(entry.created_at)) + "</span>",
      "  </div>",
      "  <div class=\"transactions-receipt-card__meta\">Cashier: " + escapeHtml(entry.cashier_name || entry.cashier_email || "-") + "</div>",
      "  <ul class=\"transactions-receipt-card__lines\">" + lines + "</ul>",
      '  <div class="transactions-receipt-card__summary">',
      "    <span>Total</span>",
      "    <strong>" + escapeHtml(runtime.formatCurrency(entry.grand_total)) + "</strong>",
      "  </div>",
      "  <button type=\"button\" class=\"btn btn-primary btn-sm\" data-transaction-action=\"receipt\" data-transaction-id=\"" + escapeHtml(entry.transaction_id || entry.transaction_number) + "\">Print Latest Receipt</button>",
      "</div>"
    ].join("");
  }

  function renderKpi(label, value, caption) {
    return [
      '<article class="transactions-kpi">',
      "  <span>" + escapeHtml(label) + "</span>",
      "  <strong>" + escapeHtml(value) + "</strong>",
      "  <small>" + escapeHtml(caption) + "</small>",
      "</article>"
    ].join("");
  }

  function currentViewModel(container) {
    return container && container.__vm ? container.__vm : {};
  }

  function normalizeEmail(value) {
    return trim(value).toLowerCase();
  }

  function trim(value) {
    return typeof value === "string" ? value.trim() : String(value || "").trim();
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const originalRender = POSPages.renderTransactions;
  POSPages.renderTransactions = function (container, viewModel) {
    if (container) container.__vm = viewModel || {};
    return originalRender(container, viewModel);
  };

  global.POSPages = POSPages;
})(typeof window !== "undefined" ? window : globalThis);
