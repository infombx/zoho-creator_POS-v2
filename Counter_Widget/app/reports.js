"use strict";

(function (global) {
  const POSPages = global.POSPages || {};

  POSPages.renderReports = function renderReports(container, viewModel) {
    if (!container) return;

    const runtime = global.POSRuntime;
    if (!runtime) {
      container.innerHTML = '<section class="page-placeholder reports-placeholder"><h2>Sales Reports</h2><p>POSRuntime is not available.</p></section>';
      return;
    }

    const vm = viewModel || {};
    const profile = vm.profile || {};
    const session = vm.session || {};
    const cashierEmail = normalizeEmail(session.cashier_email || profile.email || vm.actorEmail || "");
    const cashierName = trim(session.cashier_display_name || profile.display_name || cashierEmail || "Cashier");

    const snapshot = runtime.getPerformanceSnapshot(cashierEmail);
    const dailySeries = runtime.buildDailySeries(cashierEmail, 7);
    const weeklySeries = runtime.buildWeeklySeries(cashierEmail, 6);
    const monthlySeries = runtime.buildMonthlySeries(cashierEmail, 6);

    container.innerHTML = [
      '<section class="reports-page">',
      '  <header class="reports-page__hero">',
      '    <div><h2>Sales Reports</h2><p>Performance view for ' + escapeHtml(cashierName) + " based on the transactions stored in this widget.</p></div>",
      '    <span class="reports-chip">Updated ' + escapeHtml(runtime.formatDateTime(new Date())) + "</span>",
      "  </header>",
      '  <section class="reports-kpi-grid">',
      renderKpi("Today's Sales", runtime.formatCurrency(snapshot.today.grand_total), "Completed sales today"),
      renderKpi("Today's Transactions", String(snapshot.today.transaction_count), "Successful payments today"),
      renderKpi("Weekly Sales", runtime.formatCurrency(snapshot.weekly_sales), "This week so far"),
      renderKpi("Monthly Sales", runtime.formatCurrency(snapshot.monthly_sales), "This month so far"),
      renderKpi("Weekly Count", String(snapshot.weekly_count), "Transactions this week"),
      renderKpi("Monthly Count", String(snapshot.monthly_count), "Transactions this month"),
      "  </section>",
      '  <section class="reports-chart-grid">',
      renderChartCard("Daily Sales", "Last 7 days", renderBarChart(dailySeries, "total", runtime)),
      renderChartCard("Weekly Sales", "Current and previous weeks", renderBarChart(weeklySeries, "total", runtime)),
      renderChartCard("Monthly Sales", "Last 6 months", renderBarChart(monthlySeries, "total", runtime)),
      "  </section>",
      '  <section class="reports-summary-grid">',
      renderSummaryCard("Payment Mix", snapshot),
      renderSummaryCard("Cash Drawer Impact", snapshot),
      renderSummaryCard("Analysis Note", snapshot),
      "  </section>",
      "</section>"
    ].join("");
  };

  function renderKpi(label, value, caption) {
    return [
      '<article class="reports-kpi">',
      "  <span>" + escapeHtml(label) + "</span>",
      "  <strong>" + escapeHtml(value) + "</strong>",
      "  <small>" + escapeHtml(caption) + "</small>",
      "</article>"
    ].join("");
  }

  function renderChartCard(title, subtitle, chartHtml) {
    return [
      '<article class="reports-chart-card">',
      '  <div class="reports-chart-card__header">',
      "    <div><h3>" + escapeHtml(title) + "</h3><p>" + escapeHtml(subtitle) + "</p></div>",
      "  </div>",
      chartHtml,
      "</article>"
    ].join("");
  }

  function renderBarChart(series, valueKey, runtime) {
    const list = Array.isArray(series) ? series : [];
    const max = list.reduce(function (highest, item) {
      return Math.max(highest, Number(item && item[valueKey]) || 0);
    }, 0) || 1;

    const bars = list.map(function (item) {
      const value = Number(item && item[valueKey]) || 0;
      const pct = value > 0 ? Math.max(8, Math.round((value / max) * 100)) : 0;
      return [
        '<div class="reports-bar-row">',
        '  <div class="reports-bar-row__label">' + escapeHtml(item.label) + "</div>",
        '  <div class="reports-bar-row__visual">',
        '    <div class="reports-bar-row__track"><span style="height:' + pct + '%"></span></div>',
        "  </div>",
        '  <div class="reports-bar-row__value">' + escapeHtml(runtime.formatCurrency(value)) + "<small>" + escapeHtml(String(item.count || 0)) + " tx</small></div>",
        "</div>"
      ].join("");
    }).join("");

    return '<div class="reports-bar-chart">' + bars + "</div>";
  }

  function renderSummaryCard(type, snapshot) {
    if (type === "Payment Mix") {
      return [
        '<article class="reports-summary-card">',
        "  <h3>Payment Mix</h3>",
        "  <p>Today's split between cash and card.</p>",
        '  <div class="reports-summary-card__list">',
        "    <div><span>Cash</span><strong>" + escapeHtml(formatPct(snapshot.today.grand_total, snapshot.today.cash_sales)) + "</strong></div>",
        "    <div><span>Card</span><strong>" + escapeHtml(formatPct(snapshot.today.grand_total, snapshot.today.card_sales)) + "</strong></div>",
        "  </div>",
        "</article>"
      ].join("");
    }

    if (type === "Cash Drawer Impact") {
      return [
        '<article class="reports-summary-card">',
        "  <h3>Cash Drawer Impact</h3>",
        "  <p>Useful for the cashier's daily balancing.</p>",
        '  <div class="reports-summary-card__list">',
        "    <div><span>Opening Float</span><strong>" + escapeHtml(global.POSRuntime.formatCurrency(snapshot.today.opening_float)) + "</strong></div>",
        "    <div><span>Estimated Closing</span><strong>" + escapeHtml(global.POSRuntime.formatCurrency(snapshot.today.closing_float)) + "</strong></div>",
        "  </div>",
        "</article>"
      ].join("");
    }

    return [
      '<article class="reports-summary-card">',
      "  <h3>Analysis Note</h3>",
      "  <p>This dashboard currently reads from the sales stored by this widget on this device. For full Creator-wide analysis across devices, add a report-sync endpoint later.</p>",
      "</article>"
    ].join("");
  }

  function formatPct(total, value) {
    const grand = Number(total) || 0;
    const current = Number(value) || 0;
    if (grand <= 0) return "0%";
    return Math.round((current / grand) * 100) + "%";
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

  global.POSPages = POSPages;
})(typeof window !== "undefined" ? window : globalThis);
