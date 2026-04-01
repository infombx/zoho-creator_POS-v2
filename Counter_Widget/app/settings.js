"use strict";

(function (global) {
  const POSPages = global.POSPages || {};

  POSPages.renderSettings = function renderSettings(container) {
    if (!container) return;

    const runtime = global.POSRuntime;
    if (!runtime) {
      container.innerHTML = '<section class="page-placeholder settings-placeholder"><h2>Settings</h2><p>POSRuntime is not available.</p></section>';
      return;
    }

    const settings = runtime.loadSettings();
    const lastTransaction = runtime.getLastTransaction();

    container.innerHTML = [
      '<section class="settings-page">',
      '  <header class="settings-page__hero">',
      "    <div><h2>Settings</h2><p>These preferences are saved locally in the widget browser and applied immediately.</p></div>",
      "  </header>",
      '  <div class="settings-grid">',
      '    <form id="settingsForm" class="settings-card">',
      "      <h3>Receipt & Store Details</h3>",
      '      <label class="field-label" for="settingsStoreName">Store Name</label>',
      '      <input id="settingsStoreName" class="input" type="text" value="' + escapeHtml(settings.storeName) + '" />',
      '      <label class="field-label" for="settingsStoreAddress">Store Address</label>',
      '      <textarea id="settingsStoreAddress" class="input textarea" rows="3">' + escapeHtml(settings.storeAddress) + "</textarea>",
      '      <label class="field-label" for="settingsStorePhone">Store Phone</label>',
      '      <input id="settingsStorePhone" class="input" type="text" value="' + escapeHtml(settings.storePhone) + '" />',
      '      <label class="field-label" for="settingsStoreFooter">Receipt Footer</label>',
      '      <textarea id="settingsStoreFooter" class="input textarea" rows="3">' + escapeHtml(settings.storeFooter) + "</textarea>",
      "      <h3>Terminal Defaults</h3>",
      '      <label class="field-label" for="settingsTerminalId">Terminal ID</label>',
      '      <input id="settingsTerminalId" class="input" type="text" value="' + escapeHtml(settings.terminalId) + '" />',
      '      <label class="field-label" for="settingsTerminalName">Terminal Name</label>',
      '      <input id="settingsTerminalName" class="input" type="text" value="' + escapeHtml(settings.terminalName) + '" />',
      "      <h3>Cash Handling</h3>",
      '      <label class="field-label" for="settingsOpeningFloat">Default Opening Float (fallback)</label>',
      '      <input id="settingsOpeningFloat" class="input" type="number" min="0" step="0.01" value="' + escapeHtml(String(settings.defaultOpeningFloat)) + '" />',
      '      <div class="settings-toggle-list">',
      '        <label class="settings-toggle"><input id="settingsShowReceipt" type="checkbox" ' + (settings.showReceiptAfterSale ? "checked" : "") + ' /> <span>Show receipt preview after successful payment</span></label>',
      '        <label class="settings-toggle"><input id="settingsAutoPrint" type="checkbox" ' + (settings.autoPrintReceipt ? "checked" : "") + ' /> <span>Auto-print receipt after successful payment</span></label>',
      "      </div>",
      '      <div class="action-row">',
      '        <button id="settingsSaveBtn" type="submit" class="btn btn-primary">Save Settings</button>',
      '        <button id="settingsResetBtn" type="button" class="btn btn-ghost">Reset to Defaults</button>',
      "      </div>",
      '      <div id="settingsSaveState" class="settings-save-state" hidden></div>',
      "    </form>",
      '    <aside class="settings-card settings-card--preview">',
      "      <h3>Receipt Preview</h3>",
      "      <p>If a payment was already completed on this device, you can reprint the last receipt from here.</p>",
      renderReceiptPreview(lastTransaction, runtime),
      "      <h3>Diagnostics</h3>",
      '      <ul class="settings-diagnostics">',
      "        <li><span>Saved transactions</span><strong>" + escapeHtml(String(runtime.getTransactions().length)) + "</strong></li>",
      "        <li><span>Auto print</span><strong>" + escapeHtml(settings.autoPrintReceipt ? "Enabled" : "Disabled") + "</strong></li>",
      "        <li><span>Receipt preview</span><strong>" + escapeHtml(settings.showReceiptAfterSale ? "Enabled" : "Disabled") + "</strong></li>",
      "      </ul>",
      "    </aside>",
      "  </div>",
      "</section>"
    ].join("");

    bindSettingsEvents(container, runtime);
  };

  function bindSettingsEvents(container, runtime) {
    const form = container.querySelector("#settingsForm");
    const resetBtn = container.querySelector("#settingsResetBtn");
    const printBtn = container.querySelector("#settingsPrintLastReceiptBtn");
    const stateEl = container.querySelector("#settingsSaveState");

    if (form) {
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        const next = runtime.saveSettings({
          storeName: valueOf(container, "#settingsStoreName"),
          storeAddress: valueOf(container, "#settingsStoreAddress"),
          storePhone: valueOf(container, "#settingsStorePhone"),
          storeFooter: valueOf(container, "#settingsStoreFooter"),
          terminalId: valueOf(container, "#settingsTerminalId"),
          terminalName: valueOf(container, "#settingsTerminalName"),
          defaultOpeningFloat: Number(valueOf(container, "#settingsOpeningFloat")),
          showReceiptAfterSale: checkedOf(container, "#settingsShowReceipt"),
          autoPrintReceipt: checkedOf(container, "#settingsAutoPrint")
        });

        if (stateEl) {
          stateEl.hidden = false;
          stateEl.textContent = "Settings saved successfully.";
        }

        POSPages.renderSettings(container, {});
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        runtime.saveSettings({
          storeName: "Teak World POS",
          storeAddress: "Grand Baie Showroom",
          storePhone: "",
          storeFooter: "Thank you for shopping with us.",
          autoPrintReceipt: false,
          showReceiptAfterSale: true,
          defaultOpeningFloat: 0,
          terminalId: "POS-TERM-001",
          terminalName: "Front Desk POS"
        });
        POSPages.renderSettings(container, {});
      });
    }

    if (printBtn) {
      printBtn.addEventListener("click", function () {
        const lastTransaction = runtime.getLastTransaction();
        if (!lastTransaction) return;
        runtime.openReceiptPreview(lastTransaction, { autoPrint: false });
      });
    }
  }

  function renderReceiptPreview(lastTransaction, runtime) {
    if (!lastTransaction) {
      return '<div class="settings-empty">No receipt has been stored yet on this device.</div>';
    }

    return [
      '<div class="settings-receipt-preview">',
      "  <strong>" + escapeHtml(lastTransaction.books_receipt_number || lastTransaction.transaction_number || "-") + "</strong>",
      "  <span>" + escapeHtml(runtime.formatDateTime(lastTransaction.created_at)) + "</span>",
      "  <span>Total: " + escapeHtml(runtime.formatCurrency(lastTransaction.grand_total)) + "</span>",
      '  <button id="settingsPrintLastReceiptBtn" type="button" class="btn btn-secondary btn-sm">Print Last Receipt</button>',
      "</div>"
    ].join("");
  }

  function valueOf(container, selector) {
    const element = container.querySelector(selector);
    return element ? element.value : "";
  }

  function checkedOf(container, selector) {
    const element = container.querySelector(selector);
    return !!(element && element.checked);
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
