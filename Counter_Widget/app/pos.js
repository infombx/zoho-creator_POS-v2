"use strict";

(function (global) {
  const POSPages = global.POSPages || {};
  const TAX_RATE = 0.15;

  const catalogState = {
    products: [],
    query: "",
    loading: false,
    loaded: false,
    error: "",
    attempted: false,
    sessionId: "",
    fetchPromise: null,
    source: "unknown",
    lastLoadedAt: "",
    container: null,
    viewModel: null
  };

  const cartState = {
    sessionId: "",
    items: [],
    subtotal: 0,
    discounted_subtotal: 0,
    discount_percent: 0,
    discount_amount: 0,
    tax: 0,
    grand_total: 0,
    total_items: 0,
    message: "",
    messageType: ""
  };

  const discountState = {
    canApply: false,
    maxPercent: 0,
    buttonEl: null,
    hintEl: null,
    panelEl: null,
    inputEl: null,
    messageEl: null,
    maxTextEl: null,
    applyBtn: null,
    cancelBtn: null,
    removeBtn: null,
    isOpen: false
  };

  const paymentState = {
    modalEl: null,
    method: "CASH",
    methodButtons: [],
    summaryEl: null,
    statusEl: null,
    errorEl: null,
    cashPaneEl: null,
    cardPaneEl: null,
    cashInputEl: null,
    cashChangeEl: null,
    cashConfirmBtn: null,
    cardStatusEl: null,
    cardProcessBtn: null,
    cardRetryBtn: null,
    cancelBtn: null,
    isOpen: false,
    isProcessing: false,
    cardStatus: "idle",
    attemptId: "",
    cardReference: ""
  };

  const scannerState = {
    modalEl: null,
    videoEl: null,
    statusEl: null,
    errorEl: null,
    manualInputEl: null,
    manualLabelEl: null,
    manualSubmitEl: null,
    titleEl: null,
    isOpen: false,
    mode: "product",
    engine: "",
    stream: null,
    detector: null,
    zxingReader: null,
    zxingControls: null,
    frameHandle: null,
    detectInFlight: false,
    lastDetectAttemptAt: 0,
    lastScanValue: "",
    lastScanAt: 0,
    awaitingClearForValue: "",
    lastNoDetectionAt: 0
  };

  const overrideState = {
    modalEl: null,
    inputEl: null,
    statusEl: null,
    errorEl: null,
    approveBtn: null,
    scanBtn: null,
    cancelBtn: null,
    isOpen: false,
    isBusy: false,
    hiddenByScan: false
  };

  const overrideScannerState = {
    modalEl: null,
    videoEl: null,
    statusEl: null,
    errorEl: null,
    isOpen: false,
    engine: "",
    stream: null,
    detector: null,
    zxingReader: null,
    zxingControls: null,
    frameHandle: null,
    detectInFlight: false,
    lastDetectAttemptAt: 0,
    lastScanValue: "",
    lastScanAt: 0,
    awaitingClearForValue: "",
    lastNoDetectionAt: 0
  };

  const SCAN_COOLDOWN_MS = 900;
  const SCAN_READ_THROTTLE_MS = 180;
  const SCAN_CLEAR_GAP_MS = 250;

  POSPages.renderPos = function renderPos(container, viewModel) {
    if (!container) return;

    const vm = viewModel || {};
    const cfg = getConfig();
    const reportName = trim(cfg.productsReportName) || "All_Products";
    const session = vm.session || {};
    const profile = vm.profile || {};
    const heartbeat = vm.heartbeat || {};

    catalogState.container = container;
    catalogState.viewModel = vm;

    syncCatalogForSession(session);
    syncCartForSession(session);
    syncDiscountPolicy(vm);
    ensureCatalogLoaded(false);

    const cashierName = escapeHtml(session.cashier_display_name || profile.display_name || "-");
    const cashierEmail = escapeHtml(session.cashier_email || vm.actorEmail || "-");
    const actorName = escapeHtml(session.actual_actor_display_name || profile.display_name || "-");
    const actorEmail = escapeHtml(session.actual_actor_email || vm.actorEmail || "-");
    const assisted = isAdminAssistedSession(session);
    const modeLabel = assisted ? "Admin Assisted Access" : "Self Login";

    const sessionCode = escapeHtml(session.session_code || "-");
    const heartbeatLabel = heartbeat.lastAt
      ? escapeHtml(formatTimestamp(heartbeat.lastAt))
      : escapeHtml(heartbeat.state || "Not started");

    const identityLine = assisted
      ? `Cashier Session: ${cashierName} (${cashierEmail}) | Admin Assisting: ${actorName} (${actorEmail}) | Mode: ${modeLabel}`
      : `Cashier Session: ${cashierName} (${cashierEmail}) | Mode: ${modeLabel}`;

    container.innerHTML = `
      <div class="pos-main-grid">
        <section class="pos-left-col">
          <article class="pos-surface">
            <h2 class="surface-title">POS</h2>
            <p class="surface-subtitle">Search by product name or SKU from Creator report <b>${escapeHtml(reportName)}</b>.</p>
            <div class="search-shell">
              <span class="icon" aria-hidden="true">Search</span>
              <input
                id="posProductSearchInput"
                type="text"
                placeholder="Search for item"
                value="${escapeHtml(catalogState.query)}"
                autocomplete="off"
              />
              <button id="posSearchClearBtn" type="button" class="search-clear-btn" ${catalogState.query ? "" : "disabled"}>Clear</button>
            </div>
            <div class="catalog-count" id="posCatalogCountText">
              Loading products...
            </div>
          </article>

          <article class="pos-surface">
            <h3 class="surface-title">Product Catalog</h3>
            <p class="surface-subtitle">Live records from Creator read model, excluding deleted products. Source: ${escapeHtml(getCatalogSourceLabel())}.</p>
            <div id="posCatalogBody"></div>
          </article>

          <article class="pos-surface">
            <h3 class="surface-title">Low Stock</h3>
            <p class="surface-subtitle">Basic low-stock view (stock <= reorder level).</p>
            <div id="posLowStockBody"></div>
          </article>
        </section>

        <aside class="pos-right-col">
          <article class="cart-card">
            <h3 class="cart-header">CART</h3>
            <div id="posCartNotice" class="cart-notice" hidden></div>
            <div class="cart-toolbar">
              <button id="posClearCartBtn" type="button" class="btn btn-ghost btn-sm">Clear Cart</button>
            </div>
            <table class="cart-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Qty</th>
                  <th>Price</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody id="posCartTbody"></tbody>
            </table>

            <div class="cart-summary">
              <div class="cart-summary-row"><span>Subtotal</span><span id="posSubtotalValue">Rs 0</span></div>
              <div class="cart-summary-row" id="posDiscountRow" hidden>
                <span id="posDiscountLabel">Discount</span>
                <span id="posDiscountValue">-Rs 0</span>
              </div>
              <div class="cart-summary-row"><span>Tax (15%)</span><span id="posTaxValue">Rs 0</span></div>
              <div class="cart-summary-row total"><span>Grand Total</span><span id="posGrandTotalValue">Rs 0</span></div>
              <div class="cart-summary-row"><span>Total Items</span><span id="posTotalItemsValue">0</span></div>
            </div>

            <div class="cart-actions">
              <button id="posLastReceiptBtn" type="button" class="btn btn-ghost">Last Receipt</button>
              <button id="posPayBtn" type="button" class="btn btn-primary" disabled>Pay</button>
            </div>
          </article>

          <article class="pos-surface">
            <h3 class="surface-title">Actions</h3>
            <p class="surface-subtitle">Use camera scan to add products quickly by barcode.</p>
            <div class="pos-actions">
              <button id="posDiscountBtn" type="button" class="btn btn-secondary">Apply Discount</button>
              <button id="posScanBarcodeBtn" type="button" class="btn btn-secondary">Scan Barcode</button>
            </div>
            <div id="posDiscountHint" class="discount-hint" hidden></div>
            <div id="posDiscountPanel" class="discount-panel" hidden>
              <div class="discount-panel-title">Cart Discount</div>
              <div id="posDiscountMaxText" class="discount-panel-text">Maximum allowed: -</div>
              <label class="discount-panel-label" for="posDiscountInput">Discount percent</label>
              <div class="discount-panel-row">
                <input
                  id="posDiscountInput"
                  type="number"
                  inputmode="decimal"
                  min="0"
                  step="0.01"
                  placeholder="Enter %"
                  autocomplete="off"
                />
                <button id="posDiscountApplyBtn" type="button" class="btn btn-primary btn-sm">Apply</button>
              </div>
              <div id="posDiscountMessage" class="discount-message" hidden></div>
              <div class="discount-panel-actions">
                <button id="posDiscountCancelBtn" type="button" class="btn btn-ghost btn-sm">Cancel</button>
                <button id="posDiscountRemoveBtn" type="button" class="btn btn-ghost btn-sm">Remove Discount</button>
              </div>
            </div>
            <div class="operator-footer">
              ${identityLine} | Session: ${sessionCode} | Heartbeat: ${heartbeatLabel}
            </div>
          </article>
        </aside>
      </div>
    `;

    bindPosEvents(container);
    refreshCatalogSections(container);
    refreshCartSections(container);
  };

  function bindPosEvents(container) {
    const searchInput = container.querySelector("#posProductSearchInput");
    if (searchInput) {
      searchInput.addEventListener("input", onSearchInput);
    }

    const clearButton = container.querySelector("#posSearchClearBtn");
    if (clearButton) {
      clearButton.addEventListener("click", onClearSearchClick);
    }

    const clearCartButton = container.querySelector("#posClearCartBtn");
    if (clearCartButton) {
      clearCartButton.addEventListener("click", onClearCartClick);
    }

    const payButton = container.querySelector("#posPayBtn");
    if (payButton) {
      payButton.addEventListener("click", onPayClick);
    }

    const lastReceiptButton = container.querySelector("#posLastReceiptBtn");
    if (lastReceiptButton) {
      lastReceiptButton.addEventListener("click", onLastReceiptClick);
    }

    const scanBarcodeButton = container.querySelector("#posScanBarcodeBtn");
    if (scanBarcodeButton) {
      scanBarcodeButton.addEventListener("click", onScanBarcodeClick);
    }

    discountState.buttonEl = container.querySelector("#posDiscountBtn");
    discountState.hintEl = container.querySelector("#posDiscountHint");
    discountState.panelEl = container.querySelector("#posDiscountPanel");
    discountState.inputEl = container.querySelector("#posDiscountInput");
    discountState.messageEl = container.querySelector("#posDiscountMessage");
    discountState.maxTextEl = container.querySelector("#posDiscountMaxText");
    discountState.applyBtn = container.querySelector("#posDiscountApplyBtn");
    discountState.cancelBtn = container.querySelector("#posDiscountCancelBtn");
    discountState.removeBtn = container.querySelector("#posDiscountRemoveBtn");

    if (discountState.buttonEl) {
      discountState.buttonEl.addEventListener("click", onDiscountButtonClick);
    }

    if (discountState.applyBtn) {
      discountState.applyBtn.addEventListener("click", onDiscountApplyClick);
    }

    if (discountState.cancelBtn) {
      discountState.cancelBtn.addEventListener("click", closeDiscountPanel);
    }

    if (discountState.removeBtn) {
      discountState.removeBtn.addEventListener("click", onDiscountRemoveClick);
    }

    if (discountState.inputEl) {
      discountState.inputEl.addEventListener("keydown", function (event) {
        if (event.key !== "Enter") return;
        event.preventDefault();
        onDiscountApplyClick();
      });
    }

    container.addEventListener("click", onPosContainerClick);
    container.addEventListener("keydown", onPosContainerKeydown);
  }

  function onSearchInput(event) {
    catalogState.query = trim(event && event.target ? event.target.value : "");
    refreshCatalogSections(catalogState.container);
  }

  function onClearSearchClick() {
    if (!catalogState.query) return;
    catalogState.query = "";
    if (!catalogState.container) return;
    const input = catalogState.container.querySelector("#posProductSearchInput");
    if (input) {
      input.value = "";
      input.focus();
    }
    refreshCatalogSections(catalogState.container);
  }

  function onClearCartClick() {
    if (!cartState.items.length) {
      setCartMessage("Cart is already empty.", "info");
      refreshCartSections(catalogState.container);
      return;
    }

    openClearCartOverrideModal();
  }

  function onPayClick() {
    if (!cartState.items.length) {
      setCartMessage("Add items to the cart before payment.", "info");
      refreshCartSections(catalogState.container);
      return;
    }

    openPaymentModal();
  }

  function onLastReceiptClick() {
    const runtime = getRuntime();
    if (!runtime || typeof runtime.getLastTransaction !== "function") {
      setCartMessage("Receipt tools are unavailable in this runtime.", "error");
      refreshCartSections(catalogState.container);
      return;
    }

    const lastReceipt = runtime.getLastTransaction();
    if (!lastReceipt) {
      setCartMessage("No completed receipt has been stored on this device yet.", "info");
      refreshCartSections(catalogState.container);
      return;
    }

    runtime.openReceiptPreview(lastReceipt, { autoPrint: false });
  }

  async function onScanBarcodeClick() {
    await openBarcodeScanner({ mode: "product" });
  }

  function onDiscountButtonClick() {
    if (!discountState.canApply || discountState.maxPercent <= 0) {
      setCartMessage("Discounts are not enabled for this user.", "error");
      refreshCartSections(catalogState.container);
      return;
    }

    if (!cartState.items.length) {
      setCartMessage("Add items to the cart before applying a discount.", "info");
      refreshCartSections(catalogState.container);
      return;
    }

    clearCartMessage();
    openDiscountPanel();
  }

  function openDiscountPanel() {
    if (!discountState.panelEl) return;
    discountState.isOpen = true;
    discountState.panelEl.hidden = false;
    clearDiscountPanelMessage();
    updateDiscountPanelText();

    if (discountState.inputEl) {
      discountState.inputEl.value = cartState.discount_percent > 0
        ? formatPercent(cartState.discount_percent)
        : "";
      discountState.inputEl.focus();
      discountState.inputEl.select();
    }
  }

  function closeDiscountPanel() {
    if (!discountState.panelEl) return;
    discountState.isOpen = false;
    discountState.panelEl.hidden = true;
    clearDiscountPanelMessage();
  }

  function onDiscountApplyClick() {
    if (!discountState.canApply || discountState.maxPercent <= 0) {
      setDiscountPanelMessage("Discounts are not enabled for this user.", "error");
      return;
    }

    if (!cartState.items.length) {
      setDiscountPanelMessage("Add items to the cart before applying a discount.", "error");
      return;
    }

    const rawInput = discountState.inputEl ? discountState.inputEl.value : "";
    const parsed = toNumberFlexible(rawInput);

    if (!Number.isFinite(parsed)) {
      setDiscountPanelMessage("Enter a valid numeric discount percent.", "error");
      return;
    }

    const normalized = roundPercent(parsed);

    if (normalized <= 0) {
      setDiscountPanelMessage("Discount must be greater than 0%.", "error");
      return;
    }

    if (normalized > discountState.maxPercent) {
      setDiscountPanelMessage(
        `Discount cannot exceed ${formatPercent(discountState.maxPercent)}%.`,
        "error"
      );
      return;
    }

    applyDiscountPercent(normalized);
    closeDiscountPanel();
  }

  function onDiscountRemoveClick() {
    clearDiscountPercent();
    closeDiscountPanel();
  }

  function applyDiscountPercent(percent) {
    cartState.discount_percent = normalizeDiscountPercent(percent);
    clearCartMessage();
    recalculateCart();
    refreshCartSections(catalogState.container);
  }

  function clearDiscountPercent() {
    cartState.discount_percent = 0;
    cartState.discount_amount = 0;
    cartState.discounted_subtotal = cartState.subtotal;
    clearCartMessage();
    recalculateCart();
    refreshCartSections(catalogState.container);
  }

  function updateDiscountPanelText() {
    if (discountState.maxTextEl) {
      discountState.maxTextEl.textContent = discountState.canApply && discountState.maxPercent > 0
        ? `Maximum allowed: ${formatPercent(discountState.maxPercent)}%`
        : "Discounts are not enabled for this user.";
    }

    if (discountState.removeBtn) {
      discountState.removeBtn.hidden = !(cartState.discount_percent > 0);
    }
  }

  function setDiscountPanelMessage(message, type) {
    if (!discountState.messageEl) return;
    const text = trim(message);
    discountState.messageEl.hidden = !text;
    discountState.messageEl.textContent = text;
    discountState.messageEl.className = `discount-message${type ? " is-" + type : ""}`;
  }

  function clearDiscountPanelMessage() {
    if (!discountState.messageEl) return;
    discountState.messageEl.hidden = true;
    discountState.messageEl.textContent = "";
    discountState.messageEl.className = "discount-message";
  }

  function openPaymentModal() {
    if (!cartState.items.length) {
      setCartMessage("Add items to the cart before payment.", "info");
      refreshCartSections(catalogState.container);
      return;
    }

    ensurePaymentModal();
    if (!paymentState.modalEl) return;

    paymentState.isOpen = true;
    paymentState.isProcessing = false;
    paymentState.cardStatus = "idle";
    paymentState.cardReference = "";
    paymentState.attemptId = generateAttemptId();

    setPaymentMethod("CASH");
    updatePaymentSummary();
    updateCashChange();
    setPaymentStatus("Ready for payment.");
    clearPaymentError();
    setPaymentBusy(false);

    paymentState.modalEl.hidden = false;
    paymentState.modalEl.classList.add("is-open");
    paymentState.modalEl.style.display = "";

    if (paymentState.cashInputEl) {
      paymentState.cashInputEl.focus();
      paymentState.cashInputEl.select();
    }
  }

  function closePaymentModal() {
    paymentState.isOpen = false;
    paymentState.isProcessing = false;
    paymentState.cardStatus = "idle";
    paymentState.cardReference = "";
    paymentState.attemptId = "";

    if (paymentState.modalEl) {
      paymentState.modalEl.classList.remove("is-open");
      paymentState.modalEl.hidden = true;
      paymentState.modalEl.style.display = "none";
    }

    clearPaymentError();
    setPaymentStatus("");
    setPaymentBusy(false);
  }

  function resetPaymentState() {
    paymentState.method = "CASH";
    paymentState.isOpen = false;
    paymentState.isProcessing = false;
    paymentState.cardStatus = "idle";
    paymentState.attemptId = "";
    paymentState.cardReference = "";
    if (paymentState.cashInputEl) paymentState.cashInputEl.value = "";
    if (paymentState.cardStatusEl) paymentState.cardStatusEl.textContent = "Waiting for card...";
    closePaymentModal();
  }

  function ensurePaymentModal() {
    if (paymentState.modalEl && document.body.contains(paymentState.modalEl)) return;

    const modal = document.createElement("div");
    modal.id = "posPaymentModal";
    modal.className = "payment-modal";
    modal.hidden = true;
    modal.innerHTML = `
      <div class="payment-backdrop" data-payment-action="close">
        <section class="payment-panel" role="dialog" aria-modal="true" aria-labelledby="posPaymentTitle">
          <header class="payment-header">
            <h3 id="posPaymentTitle">Checkout Payment</h3>
            <button type="button" class="payment-close" data-payment-action="close" aria-label="Close">×</button>
          </header>

          <div class="payment-summary" id="posPaymentSummary"></div>

          <div class="payment-methods">
            <button type="button" class="payment-method-btn is-active" data-payment-method="CASH">Cash</button>
            <button type="button" class="payment-method-btn" data-payment-method="CARD">Card</button>
          </div>

          <div class="payment-body">
            <div class="payment-pane payment-cash" data-payment-pane="CASH">
              <label class="payment-label" for="posCashReceivedInput">Cash received</label>
              <div class="payment-input-row">
                <input id="posCashReceivedInput" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Enter cash amount" autocomplete="off" />
              </div>
              <div class="payment-change-row">
                <span>Change</span>
                <span id="posCashChangeValue">Rs 0</span>
              </div>
              <button id="posCashConfirmBtn" type="button" class="btn btn-primary">Confirm Cash Payment</button>
            </div>

            <div class="payment-pane payment-card" data-payment-pane="CARD" hidden>
              <div class="payment-card-note">Simulated card terminal (internal testing only).</div>
              <div class="payment-card-status" id="posCardStatusText">Waiting for card...</div>
              <div class="payment-card-actions">
                <button id="posCardProcessBtn" type="button" class="btn btn-primary">Process Card</button>
                <button id="posCardRetryBtn" type="button" class="btn btn-ghost" hidden>Try Again</button>
              </div>
            </div>
          </div>

          <div id="posPaymentStatus" class="payment-status" hidden></div>
          <div id="posPaymentError" class="payment-error" hidden></div>

          <div class="payment-actions">
            <button id="posPaymentCancelBtn" type="button" class="btn btn-ghost">Cancel</button>
          </div>
        </section>
      </div>
    `;

    document.body.appendChild(modal);

    paymentState.modalEl = modal;
    paymentState.summaryEl = modal.querySelector("#posPaymentSummary");
    paymentState.statusEl = modal.querySelector("#posPaymentStatus");
    paymentState.errorEl = modal.querySelector("#posPaymentError");
    paymentState.cashPaneEl = modal.querySelector("[data-payment-pane='CASH']");
    paymentState.cardPaneEl = modal.querySelector("[data-payment-pane='CARD']");
    paymentState.cashInputEl = modal.querySelector("#posCashReceivedInput");
    paymentState.cashChangeEl = modal.querySelector("#posCashChangeValue");
    paymentState.cashConfirmBtn = modal.querySelector("#posCashConfirmBtn");
    paymentState.cardStatusEl = modal.querySelector("#posCardStatusText");
    paymentState.cardProcessBtn = modal.querySelector("#posCardProcessBtn");
    paymentState.cardRetryBtn = modal.querySelector("#posCardRetryBtn");
    paymentState.cancelBtn = modal.querySelector("#posPaymentCancelBtn");
    paymentState.methodButtons = Array.prototype.slice.call(modal.querySelectorAll("[data-payment-method]"));

    const closeElements = modal.querySelectorAll("[data-payment-action='close']");
    closeElements.forEach(function (element) {
      element.addEventListener("click", function (event) {
        if (event.target !== element && element.classList.contains("payment-backdrop")) return;
        closePaymentModal();
      });
    });

    modal.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        event.preventDefault();
        closePaymentModal();
      }
    });

    paymentState.methodButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        setPaymentMethod(trim(btn.getAttribute("data-payment-method")));
      });
    });

    if (paymentState.cashInputEl) {
      paymentState.cashInputEl.addEventListener("input", updateCashChange);
      paymentState.cashInputEl.addEventListener("keydown", function (event) {
        if (event.key !== "Enter") return;
        event.preventDefault();
        onCashConfirmClick();
      });
    }

    if (paymentState.cashConfirmBtn) {
      paymentState.cashConfirmBtn.addEventListener("click", onCashConfirmClick);
    }

    if (paymentState.cardProcessBtn) {
      paymentState.cardProcessBtn.addEventListener("click", onCardProcessClick);
    }

    if (paymentState.cardRetryBtn) {
      paymentState.cardRetryBtn.addEventListener("click", onCardRetryClick);
    }

    if (paymentState.cancelBtn) {
      paymentState.cancelBtn.addEventListener("click", closePaymentModal);
    }
  }

  function setPaymentMethod(method) {
    const next = String(method || "").toUpperCase() === "CARD" ? "CARD" : "CASH";
    paymentState.method = next;
    paymentState.cardStatus = "idle";
    paymentState.cardReference = "";

    paymentState.methodButtons.forEach(function (btn) {
      const isActive = trim(btn.getAttribute("data-payment-method")).toUpperCase() === next;
      btn.classList.toggle("is-active", isActive);
    });

    if (paymentState.cashPaneEl) paymentState.cashPaneEl.hidden = next !== "CASH";
    if (paymentState.cardPaneEl) paymentState.cardPaneEl.hidden = next !== "CARD";

    if (next === "CASH") {
      updateCashChange();
    } else {
      setCardStatus("Waiting for card...");
      if (paymentState.cardRetryBtn) paymentState.cardRetryBtn.hidden = true;
    }
  }

  function updatePaymentSummary() {
    if (!paymentState.summaryEl) return;

    const discountLabel = cartState.discount_percent > 0
      ? `Discount (${formatPercent(cartState.discount_percent)}%)`
      : "Discount";

    paymentState.summaryEl.innerHTML = `
      <div><span>Subtotal</span><span>${formatCurrency(cartState.subtotal)}</span></div>
      <div><span>${discountLabel}</span><span>-${formatCurrency(cartState.discount_amount)}</span></div>
      <div><span>Tax (${formatPercent(TAX_RATE * 100)}%)</span><span>${formatCurrency(cartState.tax)}</span></div>
      <div class="is-total"><span>Grand Total</span><span>${formatCurrency(cartState.grand_total)}</span></div>
    `;
  }

  function updateCashChange() {
    if (!paymentState.cashInputEl || !paymentState.cashChangeEl) return;
    const value = toNumberFlexible(paymentState.cashInputEl.value);
    const received = Number.isFinite(value) ? value : 0;
    const change = roundCurrency(received - cartState.grand_total);
    paymentState.cashChangeEl.textContent = formatCurrency(Math.max(change, 0));
  }

  async function onCashConfirmClick() {
    if (paymentState.isProcessing) return;
    clearPaymentError();

    const receivedValue = toNumberFlexible(paymentState.cashInputEl ? paymentState.cashInputEl.value : "");
    if (!Number.isFinite(receivedValue) || receivedValue <= 0) {
      setPaymentError("Enter the cash amount received.");
      return;
    }

    const change = roundCurrency(receivedValue - cartState.grand_total);
    if (change < 0) {
      setPaymentError("Cash received is less than the grand total.");
      return;
    }

    setPaymentStatus("Cash received. Completing checkout...");
    setPaymentBusy(true);
    const cartSnapshot = snapshotCartForReceipt();

    const result = await submitCheckout("CASH", {
      cash_received: receivedValue,
      change_returned: change
    });

    if (!result.ok) {
      setPaymentBusy(false);
      setPaymentError(result.message || "Payment failed.");
      setPaymentStatus("");
      return;
    }

    closePaymentModal();
    handleSuccessfulCheckout("CASH", {
      cash_received: receivedValue,
      change_returned: change
    }, result, cartSnapshot);
    clearCart("Payment successful. Please open the cash drawer.");
    ensureCatalogLoaded(true);
  }

  async function onCardProcessClick() {
    if (paymentState.isProcessing) return;
    clearPaymentError();
    setPaymentStatus("Card presented. Processing...");
    setCardStatus("Processing...");
    setPaymentBusy(true);

    paymentState.cardStatus = "processing";

    await delay(1200);

    const approved = Math.random() > 0.25;
    if (!approved) {
      paymentState.cardStatus = "declined";
      setPaymentStatus("");
      setCardStatus("Declined");
      if (paymentState.cardRetryBtn) paymentState.cardRetryBtn.hidden = false;
      setPaymentError("Card declined. Ask customer to retry or pay with cash.");
      setPaymentBusy(false);
      return;
    }

    paymentState.cardStatus = "approved";
    paymentState.cardReference = generateCardReference();
    setCardStatus("Approved");
    setPaymentStatus("Card approved. Completing checkout...");
    const cartSnapshot = snapshotCartForReceipt();

    const result = await submitCheckout("CARD", {
      card_reference: paymentState.cardReference
    });

    if (!result.ok) {
      setPaymentBusy(false);
      setPaymentError(result.message || "Card payment failed.");
      setPaymentStatus("");
      return;
    }

    closePaymentModal();
    handleSuccessfulCheckout("CARD", {
      card_reference: paymentState.cardReference
    }, result, cartSnapshot);
    clearCart("Payment successful.");
    ensureCatalogLoaded(true);
  }

  function onCardRetryClick() {
    if (paymentState.isProcessing) return;
    clearPaymentError();
    setPaymentStatus("");
    setCardStatus("Waiting for card...");
    paymentState.cardStatus = "idle";
    if (paymentState.cardRetryBtn) paymentState.cardRetryBtn.hidden = true;
  }

  async function submitCheckout(method, details) {
    try {
      const api = global.POSApi;
      if (!api || typeof api.completeCheckout !== "function") {
        return { ok: false, message: "POSApi checkout endpoint is unavailable." };
      }

      const payload = buildCheckoutPayload(method, details || {});
      const result = await api.completeCheckout(payload);
      if (!result || !result.ok) {
        return { ok: false, message: buildApiErrorMessage(result) || "Checkout failed." };
      }
      return { ok: true, data: result.data || {} };
    } catch (error) {
      return { ok: false, message: error && error.message ? error.message : String(error) };
    }
  }

  function snapshotCartForReceipt() {
    return {
      subtotal: roundCurrency(cartState.subtotal),
      discount_percent: roundPercent(cartState.discount_percent),
      discount_amount: roundCurrency(cartState.discount_amount),
      tax_amount: roundCurrency(cartState.tax),
      tax_percent: roundPercent(TAX_RATE * 100),
      grand_total: roundCurrency(cartState.grand_total),
      total_items: intOrFallback(cartState.total_items, 0),
      lines: cartState.items.map(function (line) {
        return {
          product_name: trim(line.name),
          sku: trim(line.sku),
          quantity: intOrFallback(line.quantity, 1),
          unit_price: roundCurrency(line.unit_price),
          line_total: roundCurrency(line.line_total)
        };
      })
    };
  }

  function handleSuccessfulCheckout(method, details, result, cartSnapshot) {
    const runtime = getRuntime();
    if (!runtime || typeof runtime.recordTransaction !== "function") return;

    const vm = catalogState.viewModel || {};
    const session = vm.session || {};
    const profile = vm.profile || {};
    const payload = result && result.data ? result.data : {};
    const books = payload.books || {};

    const record = runtime.recordTransaction({
      transaction_id: trim(payload.transaction_id),
      transaction_number: trim(payload.transaction_number),
      payment_attempt_id: trim(payload.payment_attempt_id),
      books_receipt_id: trim(books.receipt_id),
      books_receipt_number: trim(books.receipt_number),
      cashier_email: trim(session.cashier_email || profile.email || vm.actorEmail),
      cashier_name: trim(session.cashier_display_name || profile.display_name),
      actor_email: trim(session.actual_actor_email || vm.actorEmail),
      actor_name: trim(session.actual_actor_display_name || profile.display_name),
      session_id: trim(session.session_id),
      session_code: trim(session.session_code),
      terminal_id: trim(session.terminal_id),
      terminal_name: trim(session.terminal_name),
      payment_method: method,
      subtotal: cartSnapshot.subtotal,
      discount_percent: cartSnapshot.discount_percent,
      discount_amount: cartSnapshot.discount_amount,
      tax_percent: cartSnapshot.tax_percent,
      tax_amount: cartSnapshot.tax_amount,
      grand_total: cartSnapshot.grand_total,
      cash_received: roundCurrency(details.cash_received),
      change_returned: roundCurrency(details.change_returned),
      card_reference: trim(details.card_reference),
      lines: cartSnapshot.lines
    });

    const settings = runtime.loadSettings ? runtime.loadSettings() : null;
    const shouldShowReceipt = !settings || settings.showReceiptAfterSale !== false;
    if (record && shouldShowReceipt) {
      runtime.openReceiptPreview(record, {
        autoPrint: !!(settings && settings.autoPrintReceipt)
      });
    } else if (record && settings && settings.autoPrintReceipt && typeof runtime.printReceipt === "function") {
      runtime.printReceipt(record);
    }
  }

  function buildCheckoutPayload(method, details) {
    const vm = catalogState.viewModel || {};
    const session = vm.session || {};
    const profile = vm.profile || {};
    const actorEmail = trim(session.actual_actor_email || vm.actorEmail || "");
    const cashierEmail = trim(session.cashier_email || profile.email || "");

    const lines = cartState.items.map(function (line) {
      const qty = intOrFallback(line.quantity, 1);
      const unit = roundCurrency(Number(line.unit_price) || 0);
      const lineSubtotal = roundCurrency(unit * qty);
      return {
        product_id: trim(line.id),
        product_name: trim(line.name),
        sku: trim(line.sku),
        barcode_value: trim(line.barcode),
        category: trim(line.category),
        quantity: qty,
        unit_price: unit,
        line_discount_amount: 0,
        line_subtotal: lineSubtotal,
        line_total: roundCurrency(line.line_total || lineSubtotal)
      };
    });

    return {
      attempt_number: paymentState.attemptId || generateAttemptId(),
      session_id: trim(session.session_id),
      session_code: trim(session.session_code),
      cashier_email: cashierEmail,
      actor_email: actorEmail,
      terminal_id: trim(session.terminal_id),
      terminal_name: trim(session.terminal_name),
      payment_method: method,
      cash_received: Number(details.cash_received) || 0,
      change_returned: Number(details.change_returned) || 0,
      card_reference: trim(details.card_reference),
      subtotal: roundCurrency(cartState.subtotal),
      discount_percent: roundPercent(cartState.discount_percent),
      discount_amount: roundCurrency(cartState.discount_amount),
      tax_percent: roundPercent(TAX_RATE * 100),
      tax_amount: roundCurrency(cartState.tax),
      grand_total: roundCurrency(cartState.grand_total),
      lines: lines
    };
  }

  function setPaymentStatus(message) {
    if (!paymentState.statusEl) return;
    const text = trim(message);
    paymentState.statusEl.hidden = !text;
    paymentState.statusEl.textContent = text;
  }

  function setPaymentError(message) {
    if (!paymentState.errorEl) return;
    const text = trim(message);
    paymentState.errorEl.hidden = !text;
    paymentState.errorEl.textContent = text;
  }

  function clearPaymentError() {
    if (!paymentState.errorEl) return;
    paymentState.errorEl.hidden = true;
    paymentState.errorEl.textContent = "";
  }

  function setPaymentBusy(isBusy) {
    paymentState.isProcessing = !!isBusy;
    if (paymentState.methodButtons && paymentState.methodButtons.length) {
      paymentState.methodButtons.forEach(function (btn) {
        btn.disabled = paymentState.isProcessing;
      });
    }
    if (paymentState.cashConfirmBtn) paymentState.cashConfirmBtn.disabled = paymentState.isProcessing;
    if (paymentState.cardProcessBtn) paymentState.cardProcessBtn.disabled = paymentState.isProcessing;
    if (paymentState.cardRetryBtn) paymentState.cardRetryBtn.disabled = paymentState.isProcessing;
    if (paymentState.cancelBtn) paymentState.cancelBtn.disabled = paymentState.isProcessing;
    if (paymentState.cashInputEl) paymentState.cashInputEl.disabled = paymentState.isProcessing;
  }

  function setCardStatus(message) {
    if (!paymentState.cardStatusEl) return;
    paymentState.cardStatusEl.textContent = trim(message) || "Waiting for card...";
  }

  function generateAttemptId() {
    const stamp = Date.now();
    const rand = Math.floor(Math.random() * 9000) + 1000;
    return `ATT-${stamp}-${rand}`;
  }

  function generateCardReference() {
    const stamp = Date.now().toString().slice(-6);
    const rand = Math.floor(Math.random() * 900) + 100;
    return `CARD-${stamp}-${rand}`;
  }

  function delay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function openClearCartOverrideModal(options) {
    const opts = options || {};
    ensureClearCartOverrideModal();
    if (!overrideState.modalEl) return;

    overrideState.isOpen = true;
    overrideState.isBusy = false;
    overrideState.hiddenByScan = false;
    overrideState.modalEl.hidden = false;
    overrideState.modalEl.classList.add("is-open");
    overrideState.modalEl.style.display = "";
    setClearCartOverrideStatus(opts.statusMessage || "Admin approval required to clear the cart.");
    if (opts.errorMessage) {
      setClearCartOverrideError(opts.errorMessage);
    } else {
      clearClearCartOverrideError();
    }

    if (overrideState.inputEl) {
      overrideState.inputEl.value = trim(opts.prefillValue) || "";
      overrideState.inputEl.focus();
    }

    setClearCartOverrideBusy(false);
  }

  function closeClearCartOverrideModal() {
    overrideState.isOpen = false;
    overrideState.isBusy = false;
    overrideState.hiddenByScan = false;

    if (overrideState.modalEl) {
      overrideState.modalEl.classList.remove("is-open");
      overrideState.modalEl.hidden = true;
      overrideState.modalEl.style.display = "none";
    }

    if (overrideState.inputEl) {
      overrideState.inputEl.value = "";
    }

    clearClearCartOverrideError();
    setClearCartOverrideStatus("");
  }

  function hideClearCartOverrideModalForScan() {
    if (!overrideState.modalEl) return;
    overrideState.isOpen = false;
    overrideState.hiddenByScan = true;
    overrideState.modalEl.classList.remove("is-open");
    overrideState.modalEl.hidden = true;
    overrideState.modalEl.style.display = "none";
  }

  function ensureClearCartOverrideModal() {
    if (overrideState.modalEl && document.body.contains(overrideState.modalEl)) return;

    const modal = document.createElement("div");
    modal.id = "posClearCartOverrideModal";
    modal.className = "override-modal";
    modal.hidden = true;
    modal.innerHTML = `
      <div class="override-backdrop" data-override-action="close">
        <section class="override-panel" role="dialog" aria-modal="true" aria-labelledby="clearCartOverrideTitle">
          <header class="override-header">
            <h3 id="clearCartOverrideTitle">Admin Approval Required</h3>
            <button type="button" class="override-close" data-override-action="close" aria-label="Close">×</button>
          </header>
          <p class="override-subtitle">Admin approval is required to clear the cart. Scan or enter the admin QR value.</p>

          <label class="override-label" for="posClearCartOverrideInput">Admin QR Value</label>
          <div class="override-input-row">
            <input id="posClearCartOverrideInput" type="text" placeholder="Scan or enter QR value" autocomplete="off" />
            <button id="posClearCartOverrideScanBtn" type="button" class="btn btn-secondary btn-sm">Scan QR</button>
            <button id="posClearCartOverrideApproveBtn" type="button" class="btn btn-primary btn-sm">Verify</button>
          </div>

          <div id="posClearCartOverrideStatus" class="override-status" hidden></div>
          <div id="posClearCartOverrideError" class="override-error" hidden></div>

          <div class="override-actions">
            <button id="posClearCartOverrideCancelBtn" type="button" class="btn btn-ghost btn-sm">Cancel</button>
          </div>
        </section>
      </div>
    `;

    document.body.appendChild(modal);

    overrideState.modalEl = modal;
    overrideState.inputEl = modal.querySelector("#posClearCartOverrideInput");
    overrideState.statusEl = modal.querySelector("#posClearCartOverrideStatus");
    overrideState.errorEl = modal.querySelector("#posClearCartOverrideError");
    overrideState.approveBtn = modal.querySelector("#posClearCartOverrideApproveBtn");
    overrideState.cancelBtn = modal.querySelector("#posClearCartOverrideCancelBtn");
    overrideState.scanBtn = modal.querySelector("#posClearCartOverrideScanBtn");

    const closeElements = modal.querySelectorAll("[data-override-action='close']");
    closeElements.forEach(function (element) {
      element.addEventListener("click", function (event) {
        if (event.target !== element && element.classList.contains("override-backdrop")) return;
        closeClearCartOverrideModal();
      });
    });

    modal.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeClearCartOverrideModal();
      }
    });

    if (overrideState.cancelBtn) {
      overrideState.cancelBtn.addEventListener("click", closeClearCartOverrideModal);
    }

    if (overrideState.approveBtn) {
      overrideState.approveBtn.addEventListener("click", function (event) {
        if (event && typeof event.preventDefault === "function") {
          event.preventDefault();
        }
        onClearCartOverrideApprove();
      });
    }

    if (overrideState.scanBtn) {
      overrideState.scanBtn.addEventListener("click", onClearCartOverrideScan);
    }

    if (overrideState.inputEl) {
      overrideState.inputEl.addEventListener("keydown", function (event) {
        if (event.key !== "Enter") return;
        event.preventDefault();
        onClearCartOverrideApprove();
      });
    }
  }

  function onClearCartOverrideScan() {
    hideClearCartOverrideModalForScan();
    openOverrideScanner();
  }

  async function onClearCartOverrideApprove(valueOverride) {
    if (overrideState.isBusy) return;

    if (valueOverride && typeof valueOverride === "object" && typeof valueOverride.type === "string") {
      valueOverride = "";
    }

    const qrValue = trim(valueOverride || (overrideState.inputEl && overrideState.inputEl.value));
    if (!qrValue) {
      setClearCartOverrideError("Admin QR value is required.");
      if (!overrideState.isOpen) {
        openClearCartOverrideModal({ errorMessage: "Admin QR value is required." });
      }
      return;
    }

    clearClearCartOverrideError();
    setClearCartOverrideStatus("Verifying admin approval...");
    setClearCartOverrideBusy(true);

    try {
      const api = global.POSApi;
      if (!api || typeof api.authorizeClearCartOverride !== "function") {
        throw new Error("POSApi override endpoint is unavailable.");
      }

      const vm = catalogState.viewModel || {};
      const session = vm.session || {};
      const profile = vm.profile || {};

      const payload = {
        qr_value: qrValue,
        action: "CLEAR_CART",
        session_id: trim(session.session_id),
        session_code: trim(session.session_code),
        cashier_email: trim(session.cashier_email || profile.email || ""),
        actor_email: trim(session.actual_actor_email || vm.actorEmail || ""),
        terminal_id: trim(session.terminal_id),
        terminal_name: trim(session.terminal_name)
      };

      const result = await api.authorizeClearCartOverride(payload);

      if (!result || !result.ok || !result.data || result.data.approved !== true) {
        const message = buildApiErrorMessage(result) || "Admin approval failed.";
        setClearCartOverrideError(message);
        setClearCartOverrideStatus("");
        setClearCartOverrideBusy(false);
        if (!overrideState.isOpen) {
          openClearCartOverrideModal({
            prefillValue: qrValue,
            errorMessage: message,
            statusMessage: ""
          });
        }
        return;
      }

      closeClearCartOverrideModal();
      clearCart("Cart cleared after admin approval.");
    } catch (error) {
      setClearCartOverrideError(error && error.message ? error.message : String(error));
      setClearCartOverrideStatus("");
      setClearCartOverrideBusy(false);
      if (!overrideState.isOpen) {
        openClearCartOverrideModal({
          prefillValue: qrValue,
          errorMessage: error && error.message ? error.message : String(error),
          statusMessage: ""
        });
      }
    }
  }

  function setClearCartOverrideStatus(message) {
    if (!overrideState.statusEl) return;
    const text = trim(message);
    overrideState.statusEl.hidden = !text;
    overrideState.statusEl.textContent = text;
  }

  function setClearCartOverrideError(message) {
    if (!overrideState.errorEl) return;
    const text = trim(message);
    overrideState.errorEl.hidden = !text;
    overrideState.errorEl.textContent = text;
  }

  function clearClearCartOverrideError() {
    if (!overrideState.errorEl) return;
    overrideState.errorEl.hidden = true;
    overrideState.errorEl.textContent = "";
  }

  function setClearCartOverrideBusy(isBusy) {
    overrideState.isBusy = !!isBusy;
    if (overrideState.approveBtn) overrideState.approveBtn.disabled = overrideState.isBusy;
    if (overrideState.scanBtn) overrideState.scanBtn.disabled = overrideState.isBusy;
    if (overrideState.cancelBtn) overrideState.cancelBtn.disabled = overrideState.isBusy;
    if (overrideState.inputEl) overrideState.inputEl.disabled = overrideState.isBusy;
  }

  async function openOverrideScanner() {
    ensureOverrideScannerModal();
    if (!overrideScannerState.modalEl) return;

    overrideScannerState.isOpen = true;
    overrideScannerState.engine = "";
    overrideScannerState.lastDetectAttemptAt = 0;
    overrideScannerState.lastScanValue = "";
    overrideScannerState.lastScanAt = 0;
    overrideScannerState.awaitingClearForValue = "";
    overrideScannerState.lastNoDetectionAt = 0;
    overrideScannerState.modalEl.hidden = false;
    overrideScannerState.modalEl.classList.add("is-open");
    clearOverrideScannerError();
    setOverrideScannerStatus("Requesting camera access...");

    try {
      const detector = await ensureOverrideBarcodeDetector();

      if (detector) {
        overrideScannerState.engine = "native";
        await startOverrideScannerStream();
        setOverrideScannerStatus("Scanner active. Point camera to the admin QR code.");
        startOverrideScanLoop();
        return;
      }

      if (isZxingScannerAvailable()) {
        overrideScannerState.engine = "zxing";
        await startOverrideZxingScan();
        setOverrideScannerStatus("Scanner active (ZXing fallback). Point camera to the admin QR code.");
        clearOverrideScannerError();
        return;
      }

      await startOverrideScannerStream();
      overrideScannerState.engine = "preview-only";
      setOverrideScannerStatus("Camera is ready. Automatic scan is not supported in this browser/runtime.");
      setOverrideScannerError("Automatic scan is unavailable here. Enter admin QR value manually.");
    } catch (error) {
      const message = normalizeScannerError(error);
      setOverrideScannerStatus("Camera unavailable.");
      setOverrideScannerError(message);
    }
  }

  function closeOverrideScanner(options) {
    const opts = options || {};
    overrideScannerState.isOpen = false;
    stopOverrideScanLoop();
    stopOverrideZxingScan();
    stopOverrideScannerStream();
    overrideScannerState.engine = "";

    if (overrideScannerState.modalEl) {
      overrideScannerState.modalEl.classList.remove("is-open");
      overrideScannerState.modalEl.hidden = true;
    }

    if (opts.restoreOverride !== false && overrideState.hiddenByScan) {
      openClearCartOverrideModal({
        prefillValue: overrideState.inputEl ? overrideState.inputEl.value : "",
        statusMessage: "Admin approval required to clear the cart."
      });
    }

    overrideState.hiddenByScan = false;
  }

  function ensureOverrideScannerModal() {
    if (overrideScannerState.modalEl && document.body.contains(overrideScannerState.modalEl)) return;

    const modal = document.createElement("div");
    modal.id = "posOverrideScannerModal";
    modal.className = "override-scanner-modal";
    modal.hidden = true;
    modal.innerHTML = `
      <div class="override-scanner-backdrop" data-override-scan-action="close">
        <section class="override-scanner-panel" role="dialog" aria-modal="true" aria-labelledby="overrideScannerTitle">
          <header class="override-scanner-header">
            <h3 id="overrideScannerTitle">Scan Admin QR</h3>
            <button type="button" class="override-scanner-close" data-override-scan-action="close" aria-label="Close scanner">×</button>
          </header>

          <div class="override-scanner-video-wrap">
            <video id="posOverrideScannerVideo" class="override-scanner-video" autoplay playsinline muted></video>
            <div class="override-scanner-reticle" aria-hidden="true"></div>
          </div>

          <div class="override-scanner-status-row">
            <span class="override-scanner-indicator" aria-hidden="true"></span>
            <span id="posOverrideScannerStatus">Preparing scanner...</span>
          </div>

          <div id="posOverrideScannerError" class="override-scanner-error" hidden></div>

          <div class="override-scanner-actions">
            <button id="posOverrideScannerCancelBtn" type="button" class="btn btn-ghost btn-sm">Cancel</button>
          </div>
        </section>
      </div>
    `;

    document.body.appendChild(modal);

    overrideScannerState.modalEl = modal;
    overrideScannerState.videoEl = modal.querySelector("#posOverrideScannerVideo");
    overrideScannerState.statusEl = modal.querySelector("#posOverrideScannerStatus");
    overrideScannerState.errorEl = modal.querySelector("#posOverrideScannerError");

    const closeElements = modal.querySelectorAll("[data-override-scan-action='close']");
    closeElements.forEach(function (element) {
      element.addEventListener("click", function (event) {
        if (event.target !== element && element.classList.contains("override-scanner-backdrop")) return;
        closeOverrideScanner();
      });
    });

    modal.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeOverrideScanner();
      }
    });

    const cancelBtn = modal.querySelector("#posOverrideScannerCancelBtn");
    if (cancelBtn) {
      cancelBtn.addEventListener("click", closeOverrideScanner);
    }
  }

  async function startOverrideScannerStream() {
    if (!overrideScannerState.videoEl) return;
    stopOverrideScannerStream();

    if (!global.navigator || !global.navigator.mediaDevices || typeof global.navigator.mediaDevices.getUserMedia !== "function") {
      throw new Error("Camera access is not supported in this browser.");
    }

    const stream = await global.navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      },
      audio: false
    });

    overrideScannerState.stream = stream;
    overrideScannerState.videoEl.srcObject = stream;

    await overrideScannerState.videoEl.play().catch(function () {
      // Ignore autoplay timing issues; stream is still attached.
    });
  }

  function stopOverrideScannerStream() {
    if (overrideScannerState.stream && typeof overrideScannerState.stream.getTracks === "function") {
      overrideScannerState.stream.getTracks().forEach(function (track) {
        if (track && typeof track.stop === "function") track.stop();
      });
    }

    overrideScannerState.stream = null;

    if (overrideScannerState.videoEl) {
      try {
        overrideScannerState.videoEl.pause();
      } catch (_) {}
      overrideScannerState.videoEl.srcObject = null;
    }
  }

  async function ensureOverrideBarcodeDetector() {
    if (overrideScannerState.detector) return overrideScannerState.detector;
    if (!global.BarcodeDetector) return null;

    const preferredFormats = [
      "code_128",
      "code_39",
      "code_93",
      "codabar",
      "ean_13",
      "ean_8",
      "upc_a",
      "upc_e",
      "itf",
      "qr_code"
    ];

    try {
      let formats = preferredFormats;
      if (typeof global.BarcodeDetector.getSupportedFormats === "function") {
        const supported = await global.BarcodeDetector.getSupportedFormats();
        const supportedList = Array.isArray(supported) ? supported : [];
        const filtered = preferredFormats.filter(function (format) {
          return supportedList.includes(format);
        });
        formats = filtered.length ? filtered : supportedList;
      }

      overrideScannerState.detector = formats && formats.length
        ? new global.BarcodeDetector({ formats: formats })
        : new global.BarcodeDetector();
      return overrideScannerState.detector;
    } catch (_) {
      return null;
    }
  }

  function startOverrideScanLoop() {
    stopOverrideScanLoop();

    const tick = async function () {
      if (!overrideScannerState.isOpen) return;
      overrideScannerState.frameHandle = global.requestAnimationFrame(tick);

      if (!overrideScannerState.detector || overrideScannerState.detectInFlight || !overrideScannerState.videoEl) return;
      if (overrideScannerState.videoEl.readyState < 2) return;

      const now = Date.now();
      if (now - overrideScannerState.lastDetectAttemptAt < SCAN_READ_THROTTLE_MS) return;
      overrideScannerState.lastDetectAttemptAt = now;
      overrideScannerState.detectInFlight = true;

      try {
        const detected = await overrideScannerState.detector.detect(overrideScannerState.videoEl);
        if (!Array.isArray(detected) || !detected.length) {
          markOverrideScannerNoDetection();
          return;
        }

        for (let i = 0; i < detected.length; i++) {
          const value = extractDetectedCodeValue(detected[i]);
          if (!value) continue;
          processOverrideScannedCode(value, "camera");
          break;
        }
      } catch (_) {
        // Ignore transient detector read failures while camera is active.
      } finally {
        overrideScannerState.detectInFlight = false;
      }
    };

    tick();
  }

  function stopOverrideScanLoop() {
    if (overrideScannerState.frameHandle) {
      global.cancelAnimationFrame(overrideScannerState.frameHandle);
    }
    overrideScannerState.frameHandle = null;
    overrideScannerState.detectInFlight = false;
  }

  async function startOverrideZxingScan() {
    stopOverrideZxingScan();
    stopOverrideScannerStream();

    if (!isZxingScannerAvailable() || !overrideScannerState.videoEl) {
      throw new Error("ZXing scanner is unavailable.");
    }

    overrideScannerState.zxingReader = new global.ZXingBrowser.BrowserMultiFormatReader();

    const constraints = {
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      },
      audio: false
    };

    const controls = await overrideScannerState.zxingReader.decodeFromConstraints(
      constraints,
      overrideScannerState.videoEl,
      function (result, error) {
        if (!overrideScannerState.isOpen) return;

        if (result && typeof result.getText === "function") {
          processOverrideScannedCode(result.getText(), "camera");
          return;
        }

        if (error) {
          if (isIgnorableZxingError(error)) {
            markOverrideScannerNoDetection();
          } else {
            setOverrideScannerError(normalizeScannerError(error));
          }
        }
      }
    );

    overrideScannerState.zxingControls = controls;
  }

  function stopOverrideZxingScan() {
    if (overrideScannerState.zxingControls && typeof overrideScannerState.zxingControls.stop === "function") {
      try {
        overrideScannerState.zxingControls.stop();
      } catch (_) {}
    }
    overrideScannerState.zxingControls = null;
  }

  function processOverrideScannedCode(rawValue) {
    const value = normalizeCode(rawValue);
    if (!value) {
      setOverrideScannerError("Scanned value is empty.");
      return;
    }

    const now = Date.now();
    markOverrideScannerDetection();

    if (
      overrideScannerState.lastScanValue === value &&
      now - overrideScannerState.lastScanAt < SCAN_COOLDOWN_MS
    ) {
      return;
    }

    overrideScannerState.lastScanValue = value;
    overrideScannerState.lastScanAt = now;

    closeOverrideScanner({ restoreOverride: false });
    onClearCartOverrideApprove(value);
  }

  function markOverrideScannerDetection() {
    overrideScannerState.lastNoDetectionAt = 0;
  }

  function markOverrideScannerNoDetection() {
    if (!overrideScannerState.awaitingClearForValue) return;
    const now = Date.now();
    if (!overrideScannerState.lastNoDetectionAt) {
      overrideScannerState.lastNoDetectionAt = now;
      return;
    }
    if (now - overrideScannerState.lastNoDetectionAt >= SCAN_CLEAR_GAP_MS) {
      overrideScannerState.awaitingClearForValue = "";
      overrideScannerState.lastNoDetectionAt = 0;
    }
  }

  function setOverrideScannerStatus(message) {
    if (!overrideScannerState.statusEl) return;
    overrideScannerState.statusEl.textContent = trim(message) || "Ready to scan";
  }

  function setOverrideScannerError(message) {
    if (!overrideScannerState.errorEl) return;
    const text = trim(message);
    overrideScannerState.errorEl.hidden = !text;
    overrideScannerState.errorEl.textContent = text;
  }

  function clearOverrideScannerError() {
    setOverrideScannerError("");
  }

  async function openBarcodeScanner(options) {
    const opts = options || {};
    ensureScannerModal();
    if (!scannerState.modalEl) return;

    scannerState.mode = opts.mode === "override" ? "override" : "product";
    updateScannerLabels();

    scannerState.isOpen = true;
    scannerState.engine = "";
    scannerState.lastDetectAttemptAt = 0;
    scannerState.lastScanValue = "";
    scannerState.lastScanAt = 0;
    scannerState.awaitingClearForValue = "";
    scannerState.lastNoDetectionAt = 0;
    scannerState.modalEl.hidden = false;
    scannerState.modalEl.classList.add("is-open");
    clearScannerError();
    setScannerStatus(scannerState.mode === "override"
      ? "Requesting camera access for admin QR..."
      : "Requesting camera access...");

    try {
      const detector = await ensureBarcodeDetector();

      if (detector) {
        scannerState.engine = "native";
        await startScannerStream();
        setScannerStatus(scannerState.mode === "override"
          ? "Scanner active. Point camera to the admin QR code."
          : "Scanner active. Point camera to a product barcode.");
        startScanLoop();
        return;
      }

      if (isZxingScannerAvailable()) {
        scannerState.engine = "zxing";
        await startZxingScan();
        setScannerStatus(scannerState.mode === "override"
          ? "Scanner active (ZXing fallback). Point camera to the admin QR code."
          : "Scanner active (ZXing fallback). Point camera to a product barcode.");
        clearScannerError();
        return;
      }

      // Last fallback: camera preview only + manual input.
      await startScannerStream();
      scannerState.engine = "preview-only";
      setScannerStatus("Camera is ready. Automatic scan is not supported in this browser/runtime.");
      setScannerError(scannerState.mode === "override"
        ? "Automatic scan is unavailable here. Enter admin QR value manually below."
        : "Automatic scan is unavailable here. Enter barcode manually below.");
    } catch (error) {
      const message = normalizeScannerError(error);
      setScannerStatus("Camera unavailable.");
      setScannerError(message);
    }
  }

  function closeBarcodeScanner() {
    scannerState.isOpen = false;
    stopScanLoop();
    stopZxingScan();
    stopScannerStream();
    scannerState.engine = "";
    scannerState.mode = "product";
    updateScannerLabels();

    if (scannerState.modalEl) {
      scannerState.modalEl.classList.remove("is-open");
      scannerState.modalEl.hidden = true;
    }

    if (scannerState.manualInputEl) {
      scannerState.manualInputEl.value = "";
    }
  }

  function updateScannerLabels() {
    const isOverride = scannerState.mode === "override";

    if (scannerState.titleEl) {
      scannerState.titleEl.textContent = isOverride ? "Scan Admin QR" : "Scan Barcode";
    }

    if (scannerState.manualLabelEl) {
      scannerState.manualLabelEl.textContent = isOverride ? "Manual admin QR value" : "Manual barcode / SKU";
    }

    if (scannerState.manualSubmitEl) {
      scannerState.manualSubmitEl.textContent = isOverride ? "Use" : "Add";
    }
  }

  function ensureScannerModal() {
    if (scannerState.modalEl && document.body.contains(scannerState.modalEl)) return;

    const modal = document.createElement("div");
    modal.id = "posBarcodeScannerModal";
    modal.className = "barcode-scanner-modal";
    modal.hidden = true;
    modal.innerHTML = `
      <div class="barcode-scanner-backdrop" data-scan-action="close">
        <section class="barcode-scanner-panel" role="dialog" aria-modal="true" aria-labelledby="barcodeScannerTitle">
          <header class="barcode-scanner-header">
            <h3 id="barcodeScannerTitle">Scan Barcode</h3>
            <button type="button" class="barcode-scanner-close" data-scan-action="close" aria-label="Close scanner">×</button>
          </header>

          <div class="barcode-scanner-video-wrap">
            <video id="posScannerVideo" class="barcode-scanner-video" autoplay playsinline muted></video>
            <div class="barcode-scanner-reticle" aria-hidden="true"></div>
          </div>

          <div class="barcode-scanner-status-row">
            <span class="barcode-scanner-indicator" aria-hidden="true"></span>
            <span id="posScannerStatus">Preparing scanner...</span>
          </div>

          <div id="posScannerError" class="barcode-scanner-error" hidden></div>

          <div class="barcode-scanner-manual">
            <label for="posScannerManualInput">Manual barcode / SKU</label>
            <div class="barcode-scanner-manual-row">
              <input id="posScannerManualInput" type="text" placeholder="Type barcode or SKU" autocomplete="off" />
              <button id="posScannerManualSubmit" type="button" class="btn btn-secondary">Add</button>
            </div>
          </div>
        </section>
      </div>
    `;

    document.body.appendChild(modal);

    scannerState.modalEl = modal;
    scannerState.videoEl = modal.querySelector("#posScannerVideo");
    scannerState.statusEl = modal.querySelector("#posScannerStatus");
    scannerState.errorEl = modal.querySelector("#posScannerError");
    scannerState.manualInputEl = modal.querySelector("#posScannerManualInput");
    scannerState.manualLabelEl = modal.querySelector("label[for='posScannerManualInput']");
    scannerState.titleEl = modal.querySelector("#barcodeScannerTitle");

    const closeElements = modal.querySelectorAll("[data-scan-action='close']");
    closeElements.forEach(function (element) {
      element.addEventListener("click", function (event) {
        if (event.target !== element && element.classList.contains("barcode-scanner-backdrop")) return;
        closeBarcodeScanner();
      });
    });

    modal.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeBarcodeScanner();
      }
    });

    const manualSubmitButton = modal.querySelector("#posScannerManualSubmit");
    if (manualSubmitButton) {
      scannerState.manualSubmitEl = manualSubmitButton;
      manualSubmitButton.addEventListener("click", onManualScannerSubmit);
    }

    if (scannerState.manualInputEl) {
      scannerState.manualInputEl.addEventListener("keydown", function (event) {
        if (event.key !== "Enter") return;
        event.preventDefault();
        onManualScannerSubmit();
      });
    }
  }

  async function startScannerStream() {
    if (!scannerState.videoEl) return;
    stopScannerStream();

    if (!global.navigator || !global.navigator.mediaDevices || typeof global.navigator.mediaDevices.getUserMedia !== "function") {
      throw new Error("Camera access is not supported in this browser.");
    }

    const stream = await global.navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      },
      audio: false
    });

    scannerState.stream = stream;
    scannerState.videoEl.srcObject = stream;

    await scannerState.videoEl.play().catch(function () {
      // Ignore autoplay timing issues; stream is still attached.
    });
  }

  function stopScannerStream() {
    if (scannerState.stream && typeof scannerState.stream.getTracks === "function") {
      scannerState.stream.getTracks().forEach(function (track) {
        if (track && typeof track.stop === "function") track.stop();
      });
    }

    scannerState.stream = null;

    if (scannerState.videoEl) {
      try {
        scannerState.videoEl.pause();
      } catch (_) {}
      scannerState.videoEl.srcObject = null;
    }
  }

  async function ensureBarcodeDetector() {
    if (scannerState.detector) return scannerState.detector;
    if (!global.BarcodeDetector) return null;

    const preferredFormats = [
      "code_128",
      "code_39",
      "code_93",
      "codabar",
      "ean_13",
      "ean_8",
      "upc_a",
      "upc_e",
      "itf",
      "qr_code"
    ];

    try {
      let formats = preferredFormats;
      if (typeof global.BarcodeDetector.getSupportedFormats === "function") {
        const supported = await global.BarcodeDetector.getSupportedFormats();
        const supportedList = Array.isArray(supported) ? supported : [];
        const filtered = preferredFormats.filter(function (format) {
          return supportedList.includes(format);
        });
        formats = filtered.length ? filtered : supportedList;
      }

      scannerState.detector = formats && formats.length
        ? new global.BarcodeDetector({ formats: formats })
        : new global.BarcodeDetector();
      return scannerState.detector;
    } catch (_) {
      return null;
    }
  }

  function startScanLoop() {
    stopScanLoop();

    const tick = async function () {
      if (!scannerState.isOpen) return;
      scannerState.frameHandle = global.requestAnimationFrame(tick);

      if (!scannerState.detector || scannerState.detectInFlight || !scannerState.videoEl) return;
      if (scannerState.videoEl.readyState < 2) return;

      const now = Date.now();
      if (now - scannerState.lastDetectAttemptAt < SCAN_READ_THROTTLE_MS) return;
      scannerState.lastDetectAttemptAt = now;
      scannerState.detectInFlight = true;

      try {
        const detected = await scannerState.detector.detect(scannerState.videoEl);
        if (!Array.isArray(detected) || !detected.length) {
          markScannerNoDetection();
          return;
        }

        for (let i = 0; i < detected.length; i++) {
          const value = extractDetectedCodeValue(detected[i]);
          if (!value) continue;
          processScannedCode(value, "camera");
          break;
        }
      } catch (_) {
        // Ignore transient detector read failures while camera is active.
      } finally {
        scannerState.detectInFlight = false;
      }
    };

    tick();
  }

  function stopScanLoop() {
    if (scannerState.frameHandle) {
      global.cancelAnimationFrame(scannerState.frameHandle);
    }
    scannerState.frameHandle = null;
    scannerState.detectInFlight = false;
  }

  function isZxingScannerAvailable() {
    const zxing = global.ZXingBrowser;
    return !!(zxing && typeof zxing.BrowserMultiFormatReader === "function");
  }

  function getZxingReader() {
    if (scannerState.zxingReader) return scannerState.zxingReader;
    if (!isZxingScannerAvailable()) return null;
    scannerState.zxingReader = new global.ZXingBrowser.BrowserMultiFormatReader();
    return scannerState.zxingReader;
  }

  async function startZxingScan() {
    stopZxingScan();
    stopScannerStream();

    const reader = getZxingReader();
    if (!reader || !scannerState.videoEl) {
      throw new Error("ZXing scanner is unavailable.");
    }

    const constraints = {
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      },
      audio: false
    };

    const controls = await reader.decodeFromConstraints(
      constraints,
      scannerState.videoEl,
      function (result, error) {
        if (!scannerState.isOpen) return;

        if (result && typeof result.getText === "function") {
          processScannedCode(result.getText(), "camera");
          return;
        }

        if (error) {
          if (isIgnorableZxingError(error)) {
            markScannerNoDetection();
          } else {
            setScannerError(normalizeScannerError(error));
          }
        }
      }
    );

    scannerState.zxingControls = controls;
  }

  function stopZxingScan() {
    if (scannerState.zxingControls && typeof scannerState.zxingControls.stop === "function") {
      try {
        scannerState.zxingControls.stop();
      } catch (_) {}
    }
    scannerState.zxingControls = null;
  }

  function isIgnorableZxingError(error) {
    const name = trim(error && error.name);
    return (
      name === "NotFoundException" ||
      name === "ChecksumException" ||
      name === "FormatException"
    );
  }

  function extractDetectedCodeValue(entry) {
    if (!entry || typeof entry !== "object") return "";
    return trim(entry.rawValue || entry.value || "");
  }

  function onManualScannerSubmit() {
    const value = trim(scannerState.manualInputEl && scannerState.manualInputEl.value);
    if (!value) {
      setScannerError(scannerState.mode === "override"
        ? "Enter the admin QR value."
        : "Enter a barcode or SKU to add manually.");
      return;
    }
    processScannedCode(value, "manual", { force: true });
  }

  function processScannedCode(rawValue, source, options) {
    const opts = options || {};
    const value = normalizeCode(rawValue);
    if (!value) {
      setScannerError("Scanned value is empty.");
      return;
    }

    if (scannerState.mode === "override") {
      handleOverrideScanValue(value);
      return;
    }

    const now = Date.now();
    markScannerDetection();

    if (!opts.force && scannerState.awaitingClearForValue === value) {
      return;
    }

    if (
      !opts.force &&
      scannerState.lastScanValue === value &&
      now - scannerState.lastScanAt < SCAN_COOLDOWN_MS
    ) {
      return;
    }

    scannerState.lastScanValue = value;
    scannerState.lastScanAt = now;

    const matched = findProductByScannedCode(value);
    if (!matched) {
      setScannerError(`Product not found for code: ${value}`);
      setScannerStatus("No matching product found. Try again.");
      return;
    }

    const beforeItems = cartState.total_items;
    addProductToCart(matched.id);

    if (cartState.total_items <= beforeItems) {
      setScannerError(`Could not add ${matched.name}. ${cartState.message || ""}`.trim());
      return;
    }

    scannerState.awaitingClearForValue = value;
    scannerState.lastNoDetectionAt = 0;

    setCartMessage(`Scanned ${matched.name} (${source}).`, "info");
    refreshCartSections(catalogState.container);

    clearScannerError();
    setScannerStatus(`Added ${matched.name}. Ready for next scan (Close when done).`);

    if (scannerState.manualInputEl && source === "manual") {
      scannerState.manualInputEl.value = "";
      scannerState.manualInputEl.focus();
    }
  }

  function handleOverrideScanValue(value) {
    if (!overrideState.inputEl) return;

    overrideState.inputEl.value = value;
    clearClearCartOverrideError();
    setClearCartOverrideStatus("Admin QR captured. Click Verify to approve.");

    if (overrideState.isOpen) {
      overrideState.inputEl.focus();
    }
  }

  function markScannerDetection() {
    scannerState.lastNoDetectionAt = 0;
  }

  function markScannerNoDetection() {
    if (!scannerState.awaitingClearForValue) return;
    const now = Date.now();
    if (!scannerState.lastNoDetectionAt) {
      scannerState.lastNoDetectionAt = now;
      return;
    }
    if (now - scannerState.lastNoDetectionAt >= SCAN_CLEAR_GAP_MS) {
      scannerState.awaitingClearForValue = "";
      scannerState.lastNoDetectionAt = 0;
    }
  }

  function findProductByScannedCode(scannedValue) {
    const normalizedBarcode = normalizeCode(scannedValue);
    const normalizedSku = normalizeSku(scannedValue);

    for (let i = 0; i < catalogState.products.length; i++) {
      const product = catalogState.products[i];
      if (normalizeCode(product && product.barcode) === normalizedBarcode) {
        return product;
      }
    }

    for (let i = 0; i < catalogState.products.length; i++) {
      const product = catalogState.products[i];
      if (normalizeSku(product && product.sku) === normalizedSku) {
        return product;
      }
    }

    return null;
  }

  function normalizeCode(value) {
    return trim(value).replace(/\s+/g, "");
  }

  function normalizeSku(value) {
    return trim(value).replace(/\s+/g, "").toUpperCase();
  }

  function setScannerStatus(message) {
    if (!scannerState.statusEl) return;
    scannerState.statusEl.textContent = trim(message) || "Ready to scan";
  }

  function setScannerError(message) {
    if (!scannerState.errorEl) return;
    const text = trim(message);
    scannerState.errorEl.hidden = !text;
    scannerState.errorEl.textContent = text;
  }

  function clearScannerError() {
    setScannerError("");
  }

  function normalizeScannerError(error) {
    const name = trim(error && error.name);
    if (name === "NotAllowedError" || name === "SecurityError") {
      return "Camera access was denied. Allow camera permission and try again.";
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return "No camera device was found on this laptop.";
    }
    if (name === "NotReadableError" || name === "TrackStartError") {
      return "Camera is busy or unavailable. Close other apps using camera and retry.";
    }
    if (name === "OverconstrainedError") {
      return "Camera constraints are not supported on this device. Try again.";
    }
    return trim(error && error.message) || "Unable to start barcode scanner camera.";
  }

  function onPosContainerClick(event) {
    const target = event && event.target ? event.target : null;
    if (!target || !catalogState.container) return;

    const card = target.closest(".product-card[data-product-id]");
    if (card && catalogState.container.contains(card)) {
      const productId = trim(card.getAttribute("data-product-id"));
      if (productId) {
        addProductToCart(productId);
      }
      return;
    }

    const actionElement = target.closest("[data-cart-action][data-cart-id]");
    if (!actionElement || !catalogState.container.contains(actionElement)) return;

    const action = trim(actionElement.getAttribute("data-cart-action"));
    const itemId = trim(actionElement.getAttribute("data-cart-id"));
    if (!itemId || !action) return;

    if (action === "remove" || action === "dec") {
      if (wouldEmptyCartAfterAction(action, itemId)) {
        openClearCartOverrideModal({
          statusMessage: "Admin approval is required to remove the last item from the cart."
        });
        return;
      }
    }

    if (action === "inc") {
      incrementLineItem(itemId);
      return;
    }

    if (action === "dec") {
      decrementLineItem(itemId);
      return;
    }

    if (action === "remove") {
      removeLineItem(itemId);
      return;
    }
  }

  function wouldEmptyCartAfterAction(action, itemId) {
    if (!cartState.items.length) return false;
    if (cartState.items.length > 1) return false;

    if (action === "remove") return true;
    if (action !== "dec") return false;

    const idx = getLineItemIndex(itemId);
    if (idx < 0) return false;

    const qty = intOrFallback(cartState.items[idx].quantity, 0);
    return qty <= 1;
  }

  function onPosContainerKeydown(event) {
    const target = event && event.target ? event.target : null;
    if (!target || !catalogState.container) return;
    if (event.key !== "Enter" && event.key !== " ") return;

    const card = target.closest(".product-card[data-product-id]");
    if (!card || !catalogState.container.contains(card)) return;

    event.preventDefault();
    const productId = trim(card.getAttribute("data-product-id"));
    if (productId) addProductToCart(productId);
  }

  function syncCatalogForSession(session) {
    const nextSessionId = trim(session && session.session_id);
    if (nextSessionId === catalogState.sessionId) return;

    catalogState.sessionId = nextSessionId;
    catalogState.products = [];
    catalogState.query = "";
    catalogState.loading = false;
    catalogState.loaded = false;
    catalogState.error = "";
    catalogState.attempted = false;
    catalogState.fetchPromise = null;
    catalogState.source = "unknown";
    catalogState.lastLoadedAt = "";
  }

  function syncCartForSession(session) {
    const nextSessionId = trim(session && session.session_id);
    if (nextSessionId === cartState.sessionId) return;
    cartState.sessionId = nextSessionId;
    resetCartState();
  }

  function syncDiscountPolicy(viewModel) {
    const vm = isPlainObject(viewModel) ? viewModel : {};
    const permissions = isPlainObject(vm.permissions) ? vm.permissions : {};
    const profile = isPlainObject(vm.profile) ? vm.profile : {};

    const rawCanApply = firstDefinedValue([
      permissions.canApplyDiscount,
      permissions.can_apply_discount,
      permissions.Can_Apply_Discount,
      profile.canApplyDiscount,
      profile.can_apply_discount,
      profile.Can_Apply_Discount
    ]);

    const rawMaxPercent = firstDefinedValue([
      permissions.maxDiscountPercent,
      permissions.max_discount_percent,
      permissions.Max_Discount_Percent,
      profile.maxDiscountPercent,
      profile.max_discount_percent,
      profile.Max_Discount_Percent
    ]);

    const canApply = toBooleanFlexible(rawCanApply);
    let maxPercent = toNumberFlexible(rawMaxPercent);
    if (!Number.isFinite(maxPercent) || maxPercent < 0) {
      maxPercent = 0;
    }

    discountState.canApply = canApply;
    discountState.maxPercent = maxPercent;

    if (!canApply || maxPercent <= 0) {
      cartState.discount_percent = 0;
      cartState.discount_amount = 0;
      cartState.discounted_subtotal = cartState.subtotal;
      return;
    }

    if (cartState.discount_percent > maxPercent) {
      cartState.discount_percent = maxPercent;
    }
  }

  function resetCartState() {
    cartState.items = [];
    cartState.subtotal = 0;
    cartState.discounted_subtotal = 0;
    cartState.discount_percent = 0;
    cartState.discount_amount = 0;
    cartState.tax = 0;
    cartState.grand_total = 0;
    cartState.total_items = 0;
    cartState.message = "";
    cartState.messageType = "";
    discountState.isOpen = false;
    resetPaymentState();
  }

  function setCartMessage(message, type) {
    cartState.message = trim(message);
    cartState.messageType = trim(type) || "warning";
  }

  function clearCartMessage() {
    cartState.message = "";
    cartState.messageType = "";
  }

  function addProductToCart(productId) {
    const product = findCatalogProduct(productId);
    if (!product) {
      setCartMessage("Selected product could not be found.", "error");
      refreshCartSections(catalogState.container);
      return;
    }

    const idx = getLineItemIndex(productId);
    if (idx >= 0) {
      incrementLineItem(productId);
      return;
    }

    const line = createLineItemFromProduct(product);
    const stockValidation = validateStockLimit(line, 1);
    if (!stockValidation.ok) {
      setCartMessage(stockValidation.message, "error");
      refreshCartSections(catalogState.container);
      return;
    }

    cartState.items.push(line);
    clearCartMessage();
    recalculateCart();
    refreshCartSections(catalogState.container);
  }

  function incrementLineItem(itemId) {
    const idx = getLineItemIndex(itemId);
    if (idx < 0) return;
    const line = cartState.items[idx];
    const nextQty = intOrFallback(line.quantity, 0) + 1;
    setLineQuantity(itemId, nextQty);
  }

  function decrementLineItem(itemId) {
    const idx = getLineItemIndex(itemId);
    if (idx < 0) return;
    const line = cartState.items[idx];
    const nextQty = intOrFallback(line.quantity, 0) - 1;
    setLineQuantity(itemId, nextQty);
  }

  function setLineQuantity(itemId, nextQtyRaw) {
    const idx = getLineItemIndex(itemId);
    if (idx < 0) return;

    const line = cartState.items[idx];
    const nextQty = Math.floor(Number(nextQtyRaw));

    if (!Number.isFinite(nextQty) || nextQty <= 0) {
      cartState.items.splice(idx, 1);
      if (!cartState.items.length) {
        setCartMessage("Cart is empty.", "info");
      } else {
        clearCartMessage();
      }
      recalculateCart();
      refreshCartSections(catalogState.container);
      return;
    }

    const validation = validateStockLimit(line, nextQty);
    if (!validation.ok) {
      setCartMessage(validation.message, "error");
      refreshCartSections(catalogState.container);
      return;
    }

    line.quantity = nextQty;
    line.line_total = roundCurrency((line.unit_price || 0) * nextQty);
    clearCartMessage();
    recalculateCart();
    refreshCartSections(catalogState.container);
  }

  function removeLineItem(itemId) {
    const idx = getLineItemIndex(itemId);
    if (idx < 0) return;
    cartState.items.splice(idx, 1);
    if (!cartState.items.length) {
      setCartMessage("Cart is empty.", "info");
    } else {
      clearCartMessage();
    }
    recalculateCart();
    refreshCartSections(catalogState.container);
  }

  function clearCart(message) {
    resetCartState();
    if (message) {
      setCartMessage(message, "info");
    }
    refreshCartSections(catalogState.container);
  }

  function getLineItemIndex(itemId) {
    const key = trim(itemId);
    if (!key) return -1;
    for (let i = 0; i < cartState.items.length; i++) {
      if (trim(cartState.items[i].id) === key) return i;
    }
    return -1;
  }

  function findCatalogProduct(productId) {
    const key = trim(productId);
    if (!key) return null;
    for (let i = 0; i < catalogState.products.length; i++) {
      const p = catalogState.products[i];
      if (trim(p && p.id) === key) return p;
    }
    return null;
  }

  function createLineItemFromProduct(product) {
    const unitPrice = Number.isFinite(Number(product && product.selling_price))
      ? roundCurrency(Number(product.selling_price))
      : 0;

    const stockNumber = Number(product && product.stock);
    const normalizedStock = Number.isFinite(stockNumber) ? Math.max(0, Math.floor(stockNumber)) : null;

    return {
      id: trim(product && product.id),
      name: trim(product && product.name) || "Unnamed Product",
      sku: trim(product && product.sku),
      barcode: trim(product && product.barcode),
      category: trim(product && product.category),
      unit_price: unitPrice,
      quantity: 1,
      stock: normalizedStock,
      line_total: roundCurrency(unitPrice)
    };
  }

  function validateStockLimit(line, requestedQty) {
    const qty = intOrFallback(requestedQty, 0);
    if (qty <= 0) {
      return {
        ok: false,
        message: "Quantity must be at least 1."
      };
    }

    const stockLimit = Number(line && line.stock);
    if (!Number.isFinite(stockLimit)) {
      return { ok: true, message: "" };
    }

    if (qty > stockLimit) {
      return {
        ok: false,
        message: `${line.name}: only ${stockLimit} in stock.`
      };
    }

    return { ok: true, message: "" };
  }

  function recalculateCart() {
    let subtotal = 0;
    let totalItems = 0;

    for (let i = 0; i < cartState.items.length; i++) {
      const line = cartState.items[i];
      line.quantity = Math.max(1, intOrFallback(line.quantity, 1));
      line.unit_price = roundCurrency(Number(line.unit_price) || 0);
      line.line_total = roundCurrency(line.unit_price * line.quantity);
      subtotal += line.line_total;
      totalItems += line.quantity;
    }

    subtotal = roundCurrency(subtotal);
    let discountPercent = normalizeDiscountPercent(cartState.discount_percent);

    if (!cartState.items.length || subtotal <= 0) {
      discountPercent = 0;
    }

    if (!discountState.canApply || discountState.maxPercent <= 0) {
      discountPercent = 0;
    } else if (discountPercent > discountState.maxPercent) {
      discountPercent = discountState.maxPercent;
    }

    const rawDiscountAmount = discountPercent > 0
      ? roundCurrency(subtotal * (discountPercent / 100))
      : 0;
    const discountAmount = Math.min(subtotal, rawDiscountAmount);
    const discountedSubtotal = roundCurrency(subtotal - discountAmount);
    const tax = roundCurrency(discountedSubtotal * TAX_RATE);
    const grandTotal = roundCurrency(discountedSubtotal + tax);

    cartState.subtotal = subtotal;
    cartState.discount_percent = discountPercent;
    cartState.discount_amount = discountAmount;
    cartState.discounted_subtotal = discountedSubtotal;
    cartState.tax = tax;
    cartState.grand_total = grandTotal;
    cartState.total_items = totalItems;
  }

  function refreshCartSections(container) {
    if (!container) return;

    const notice = container.querySelector("#posCartNotice");
    if (notice) {
      const hasMessage = !!cartState.message;
      notice.hidden = !hasMessage;
      notice.className = `cart-notice${hasMessage && cartState.messageType ? ` ${"type-" + cartState.messageType}` : ""}`;
      notice.textContent = cartState.message;
    }

    const tbody = container.querySelector("#posCartTbody");
    if (tbody) {
      tbody.innerHTML = renderCartBody();
    }

    const subtotalEl = container.querySelector("#posSubtotalValue");
    if (subtotalEl) subtotalEl.textContent = formatCurrency(cartState.subtotal);

    const discountRow = container.querySelector("#posDiscountRow");
    const discountLabel = container.querySelector("#posDiscountLabel");
    const discountValue = container.querySelector("#posDiscountValue");
    const hasDiscount = cartState.discount_percent > 0;

    if (discountRow) discountRow.hidden = !hasDiscount;
    if (discountLabel) {
      discountLabel.textContent = hasDiscount
        ? `Discount (${formatPercent(cartState.discount_percent)}%)`
        : "Discount";
    }
    if (discountValue) {
      discountValue.textContent = hasDiscount
        ? `-${formatCurrency(cartState.discount_amount)}`
        : formatCurrency(0);
    }

    const taxEl = container.querySelector("#posTaxValue");
    if (taxEl) taxEl.textContent = formatCurrency(cartState.tax);

    const grandTotalEl = container.querySelector("#posGrandTotalValue");
    if (grandTotalEl) grandTotalEl.textContent = formatCurrency(cartState.grand_total);

    const totalItemsEl = container.querySelector("#posTotalItemsValue");
    if (totalItemsEl) totalItemsEl.textContent = String(cartState.total_items);

    const clearButton = container.querySelector("#posClearCartBtn");
    if (clearButton) clearButton.disabled = cartState.items.length === 0;

    const payButton = container.querySelector("#posPayBtn");
    const canPay = cartState.items.length > 0 && !!cartState.sessionId;
    if (payButton) payButton.disabled = !canPay || paymentState.isProcessing;

    const lastReceiptButton = container.querySelector("#posLastReceiptBtn");
    if (lastReceiptButton) {
      const runtime = getRuntime();
      const lastReceipt = runtime && typeof runtime.getLastTransaction === "function"
        ? runtime.getLastTransaction()
        : null;
      lastReceiptButton.disabled = !lastReceipt || paymentState.isProcessing;
    }

    const discountButton = discountState.buttonEl || container.querySelector("#posDiscountBtn");
    const blockedByPermission = !discountState.canApply || discountState.maxPercent <= 0;
    const blockedByCart = cartState.items.length === 0;

    if (discountButton) {
      discountButton.disabled = blockedByPermission || blockedByCart;
      discountButton.textContent = hasDiscount ? "Edit Discount" : "Apply Discount";
    }

    if (discountState.hintEl) {
      let hintText = "";
      let isError = false;

      if (blockedByPermission) {
        hintText = "Discounts are not enabled for this user.";
        isError = true;
      } else if (blockedByCart) {
        hintText = "Add items to the cart to apply a discount.";
      }

      discountState.hintEl.hidden = !hintText;
      discountState.hintEl.textContent = hintText;
      discountState.hintEl.classList.toggle("is-error", isError);
    }

    if (discountState.applyBtn) {
      discountState.applyBtn.disabled = blockedByPermission || blockedByCart;
    }
    if (discountState.inputEl) {
      discountState.inputEl.disabled = blockedByPermission || blockedByCart;
    }

    updateDiscountPanelText();

    if (!cartState.items.length && discountState.isOpen) {
      closeDiscountPanel();
    }

    if (!cartState.items.length && overrideState.isOpen) {
      closeClearCartOverrideModal();
    }

    if (!cartState.items.length && paymentState.isOpen) {
      closePaymentModal();
    }

    if (paymentState.isOpen) {
      updatePaymentSummary();
      updateCashChange();
    }
  }

  function renderCartBody() {
    if (!cartState.items.length) {
      return `<tr><td colspan="4" class="cart-empty">Cart is empty. Click a product card to add items.</td></tr>`;
    }

    return cartState.items.map(function (line) {
      return `
        <tr>
          <td>
            <div class="cart-item-name">${escapeHtml(line.name)}</div>
            <div class="cart-item-sku">${escapeHtml(line.sku || "-")}</div>
            <button
              type="button"
              class="cart-remove-btn"
              data-cart-action="remove"
              data-cart-id="${escapeHtml(line.id)}"
            >
              Remove
            </button>
          </td>
          <td>
            <div class="cart-qty-controls">
              <button type="button" class="cart-qty-btn" data-cart-action="dec" data-cart-id="${escapeHtml(line.id)}">-</button>
              <span class="cart-qty-value">${escapeHtml(String(line.quantity))}</span>
              <button type="button" class="cart-qty-btn" data-cart-action="inc" data-cart-id="${escapeHtml(line.id)}">+</button>
            </div>
          </td>
          <td>${escapeHtml(formatCurrency(line.unit_price))}</td>
          <td>${escapeHtml(formatCurrency(line.line_total))}</td>
        </tr>
      `;
    }).join("");
  }

  function ensureCatalogLoaded(force) {
    if (catalogState.loading) return catalogState.fetchPromise;
    if (catalogState.loaded && !force) return Promise.resolve(catalogState.products);
    if (!force && catalogState.attempted && catalogState.error) {
      return Promise.resolve(catalogState.products);
    }

    catalogState.loading = true;
    catalogState.error = "";
    catalogState.attempted = true;
    refreshCatalogSections(catalogState.container);

    const promise = loadProductsFromApi()
      .then(function (products) {
        catalogState.products = products;
        catalogState.loaded = true;
        catalogState.lastLoadedAt = new Date().toISOString();
      })
      .catch(function (error) {
        catalogState.products = [];
        catalogState.loaded = false;
        catalogState.error = error && error.message ? error.message : String(error);
      })
      .finally(function () {
        catalogState.loading = false;
        catalogState.fetchPromise = null;
        refreshCatalogSections(catalogState.container);
      });

    catalogState.fetchPromise = promise;
    return promise;
  }

  async function loadProductsFromApi() {
    const cfg = getConfig();
    const reportName = trim(cfg.productsReportName) || "All_Products";
    const pageSize = normalizeLimit(cfg.productsPageSize);
    const creatorRuntime = isCreatorRuntimeHost();

    async function loadFromCreator() {
      const creatorFallback = await tryLoadProductsFromCreatorWidget({
        reportName: reportName,
        pageSize: pageSize,
        appName: trim(cfg.creatorAppName),
        ownerName: trim(cfg.creatorOwnerName)
      });

      if (creatorFallback.ok) {
        catalogState.source = "creator_widget";
        return normalizeAndSortProducts(creatorFallback.records);
      }

      throw new Error(creatorFallback.message || "Unknown Creator widget API error");
    }

    // In Creator runtime, prefer direct Creator SDK fetch first to avoid backend CORS constraints.
    if (creatorRuntime) {
      try {
        return await loadFromCreator();
      } catch (_) {
        // Continue to backend attempt below as secondary path.
      }
    }

    let backendResult = null;
    if (global.POSApi && typeof global.POSApi.getProducts === "function") {
      backendResult = await global.POSApi.getProducts({
        report: reportName,
        includeDeleted: false,
        limit: pageSize
      });

      if (backendResult && backendResult.ok) {
        catalogState.source = "pos_backend";
        return normalizeAndSortProducts(backendResult.data);
      }
    }

    try {
      return await loadFromCreator();
    } catch (creatorError) {
      const backendMessage = backendResult
        ? buildApiErrorMessage(backendResult)
        : "POSApi.getProducts() is not available in this runtime";
      const creatorMessage = creatorError && creatorError.message ? creatorError.message : String(creatorError);
      throw new Error(`${backendMessage}. Creator direct fallback failed: ${creatorMessage}`);
    }
  }

  function normalizeAndSortProducts(inputData) {
    return normalizeProductCollection(inputData)
      .filter(function (product) {
        return !!product && !product.is_deleted;
      })
      .sort(function (a, b) {
        return String(a.name).localeCompare(String(b.name));
      });
  }

  function normalizeProductCollection(data) {
    const records = extractRecordList(data);
    const out = [];

    for (let i = 0; i < records.length; i++) {
      const mapped = mapProductRecord(records[i], i);
      if (mapped) out.push(mapped);
    }

    return out;
  }

  function extractRecordList(data) {
    if (Array.isArray(data)) return data;
    if (!isPlainObject(data)) return [];

    const knownCandidates = [
      data.products,
      data.items,
      data.records,
      data.data,
      data.result && data.result.data,
      data.result
    ];

    for (let i = 0; i < knownCandidates.length; i++) {
      if (Array.isArray(knownCandidates[i])) return knownCandidates[i];
    }

    const values = Object.keys(data).map(function (key) { return data[key]; });
    for (let i = 0; i < values.length; i++) {
      if (Array.isArray(values[i])) return values[i];
    }

    return [];
  }

  function mapProductRecord(record, index) {
    if (!isPlainObject(record)) return null;

    const name = firstStringValue([
      record.Product_Name,
      record.product_name,
      record.Item_Name,
      record.item_name,
      record.Name,
      record.name
    ]);

    if (!name) return null;

    const sku = firstStringValue([
      record.SKU,
      record.sku,
      record.Item_SKU,
      record.item_sku,
      record.Product_SKU
    ]);

    const sellingPrice = toNumberFlexible(firstDefinedValue([
      record.Selling_Price,
      record.selling_price,
      record.Price,
      record.price,
      record.Rate,
      record.rate
    ]));

    const stock = toNumberFlexible(firstDefinedValue([
      record.Stock,
      record.stock,
      record.Available_Stock,
      record.available_stock,
      record.Current_Stock,
      record.current_stock,
      record.Opening_Stock,
      record.opening_stock
    ]));

    const reorderLevel = toNumberFlexible(firstDefinedValue([
      record.Reorder_Level,
      record.reorder_level,
      record.Re_Order_Level,
      record.re_order_level,
      record.Minimum_Stock,
      record.minimum_stock
    ]));

    const isDeleted = toBooleanFlexible(firstDefinedValue([
      record.Is_Deleted,
      record.is_deleted,
      record.Deleted,
      record.deleted
    ]));

    const lowStockAlertSent = toBooleanFlexible(firstDefinedValue([
      record.Low_Stock_Alert_Sent,
      record.low_stock_alert_sent
    ]));

    return {
      id: firstStringValue([
        record.ID,
        record.id,
        record.ID_string,
        record.record_id,
        record.row_id,
        record.Product_ID,
        record.product_id,
        record.Item_ID,
        record.item_id,
        sku,
        String(index + 1)
      ]),
      name: name,
      sku: sku,
      barcode: firstStringValue([
        record.Barcode_Value,
        record.barcode_value,
        record.Barcode,
        record.barcode,
        record.Bar_Code,
        record.bar_code
      ]),
      selling_price: sellingPrice,
      stock: stock,
      reorder_level: reorderLevel,
      supplier: firstStringValue([record.Supplier, record.supplier]),
      category: firstStringValue([record.Category, record.category]),
      is_deleted: isDeleted,
      low_stock_alert_sent: lowStockAlertSent,
      raw: record
    };
  }

  function filterProducts(products, query) {
    const list = Array.isArray(products) ? products : [];
    const q = trim(query).toLowerCase();

    if (!q) return list;

    return list.filter(function (product) {
      const name = String(product && product.name || "").toLowerCase();
      const sku = String(product && product.sku || "").toLowerCase();
      return name.includes(q) || sku.includes(q);
    });
  }

  function deriveLowStockProducts(products) {
    const list = Array.isArray(products) ? products : [];

    return list
      .filter(function (product) {
        const stock = Number(product && product.stock);
        const reorder = Number(product && product.reorder_level);
        if (!Number.isFinite(stock) || !Number.isFinite(reorder)) return false;
        if (reorder <= 0) return false;
        return stock <= reorder;
      })
      .sort(function (a, b) {
        return Number(a.stock) - Number(b.stock);
      })
      .slice(0, 6);
  }

  function renderCatalogCountText(visibleCount, totalCount) {
    if (catalogState.loading && !catalogState.loaded) {
      return "Loading products...";
    }

    if (!totalCount) {
      return "No products loaded.";
    }

    if (!catalogState.query) {
      return `Showing ${totalCount} products`;
    }

    return `Showing ${visibleCount} of ${totalCount} products for \"${catalogState.query}\"`;
  }

  function renderCatalogBody(filteredProducts) {
    if (catalogState.loading && !catalogState.loaded) {
      return `<div class="catalog-state">Loading products from All_Products...</div>`;
    }

    if (catalogState.error) {
      return `
        <div class="catalog-state state-error">
          <div class="catalog-error-title">Failed to load products</div>
          <div class="catalog-error-text">${escapeHtml(catalogState.error)}</div>
          <button id="posCatalogRetryBtn" type="button" class="btn btn-secondary catalog-retry-btn">Retry</button>
        </div>
      `;
    }

    if (!catalogState.products.length) {
      return `<div class="catalog-state state-empty">No products found in All_Products report.</div>`;
    }

    if (!filteredProducts.length) {
      return `<div class="catalog-state state-empty">No products match your search.</div>`;
    }

    return `
      <div class="product-grid">
        ${filteredProducts.map(renderProductCard).join("")}
      </div>
    `;
  }

  function renderProductCard(product) {
    const hasLowStock = Number.isFinite(product.stock) && Number.isFinite(product.reorder_level)
      && Number(product.reorder_level) > 0
      && Number(product.stock) <= Number(product.reorder_level);

    return `
      <article
        class="product-card${hasLowStock ? " is-low-stock" : ""}"
        data-product-id="${escapeHtml(product.id)}"
        role="button"
        tabindex="0"
        aria-label="Add ${escapeHtml(product.name)} to cart"
      >
        <div class="product-card-name">${escapeHtml(product.name)}</div>
        <div class="product-card-price">${escapeHtml(formatCurrency(product.selling_price))}</div>
        <div class="product-card-meta">Category: ${escapeHtml(product.category || "-")}</div>
      </article>
    `;
  }

  function renderLowStockBody(lowStockProducts) {
    if (catalogState.loading && !catalogState.loaded) {
      return `<div class="catalog-state">Preparing low-stock view...</div>`;
    }

    if (!catalogState.products.length) {
      return `<div class="catalog-state state-empty">Low-stock panel will appear once products are loaded.</div>`;
    }

    if (!lowStockProducts.length) {
      return `<div class="catalog-state state-empty">No low-stock products right now.</div>`;
    }

    return `
      <div class="low-stock-list">
        ${lowStockProducts.map(function (product) {
          return `
            <div class="low-stock-item">
              <b>${escapeHtml(product.name)}</b>
              <span>Stock ${escapeHtml(String(product.stock))} | Reorder at ${escapeHtml(String(product.reorder_level))}</span>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function refreshCatalogSections(container) {
    if (!container) return;

    const filteredProducts = filterProducts(catalogState.products, catalogState.query);
    const lowStockProducts = deriveLowStockProducts(catalogState.products);

    const countTextElement = container.querySelector("#posCatalogCountText");
    if (countTextElement) {
      countTextElement.textContent = renderCatalogCountText(filteredProducts.length, catalogState.products.length);
    }

    const catalogBodyElement = container.querySelector("#posCatalogBody");
    if (catalogBodyElement) {
      catalogBodyElement.innerHTML = renderCatalogBody(filteredProducts);
    }

    const lowStockBodyElement = container.querySelector("#posLowStockBody");
    if (lowStockBodyElement) {
      lowStockBodyElement.innerHTML = renderLowStockBody(lowStockProducts);
    }

    const clearButton = container.querySelector("#posSearchClearBtn");
    if (clearButton) {
      clearButton.disabled = !catalogState.query;
    }

    const retryButton = container.querySelector("#posCatalogRetryBtn");
    if (retryButton) {
      retryButton.addEventListener("click", function () {
        ensureCatalogLoaded(true);
      });
    }
  }

  async function tryLoadProductsFromCreatorWidget(params) {
    const reportName = trim(params && params.reportName) || "All_Products";
    const pageSize = normalizeLimit(params && params.pageSize);
    const context = resolveCreatorContext(params);
    const creator = global.ZOHO && global.ZOHO.CREATOR;
    const api = creator && creator.API;
    const data = creator && creator.DATA;

    if (!creator) {
      return {
        ok: false,
        message: "ZOHO.CREATOR SDK is unavailable in this runtime."
      };
    }

    try {
      await initCreatorSdk(creator);
    } catch (error) {
      return {
        ok: false,
        message: "Creator SDK init failed: " + (error && error.message ? error.message : String(error))
      };
    }

    // Preferred path for Creator widgets.
    if (api && typeof api.getAllRecords === "function") {
      try {
        const all = [];
        const maxPages = 25; // up to 12,500 rows with pageSize=500
        let page = 1;

        while (page <= maxPages) {
          const requestPayload = {
            reportName: reportName,
            page: page,
            pageSize: pageSize
          };

          if (context.ownerName) requestPayload.ownerName = context.ownerName;
          if (context.appName) requestPayload.appName = context.appName;

          const response = await api.getAllRecords(requestPayload);
          const code = Number(response && response.code);

          if (Number.isFinite(code) && code !== 3000) {
            return {
              ok: false,
              message: extractCreatorResponseError(response)
            };
          }

          const chunk = normalizeCreatorRecordsFromResponse(response);
          all.push.apply(all, chunk);

          if (chunk.length < pageSize) break;
          page += 1;
        }

        return {
          ok: true,
          records: all
        };
      } catch (error) {
        // Keep trying compatibility paths below.
      }
    }

    // Compatibility path for some widget SDK builds.
    if (api && typeof api.getRecords === "function") {
      try {
        const requestPayload = {
          reportName: reportName
        };

        if (context.ownerName) requestPayload.ownerName = context.ownerName;
        if (context.appName) requestPayload.appName = context.appName;
        requestPayload.criteria = "";
        requestPayload.page = 1;
        requestPayload.pageSize = pageSize;

        const response = await api.getRecords(requestPayload);
        const code = Number(response && response.code);
        if (Number.isFinite(code) && code !== 3000) {
          return {
            ok: false,
            message: extractCreatorResponseError(response)
          };
        }

        return {
          ok: true,
          records: normalizeCreatorRecordsFromResponse(response)
        };
      } catch (error) {
        // Continue to DATA fallback.
      }
    }

    // Legacy fallback.
    if (data && typeof data.getRecords === "function") {
      try {
        const requestConfig = {
          report_name: reportName,
          field_config: "all",
          max_records: pageSize
        };

        if (context.appName) requestConfig.app_name = context.appName;

        const response = await data.getRecords(requestConfig);
        const code = Number(response && response.code);

        if (Number.isFinite(code) && code !== 3000) {
          return {
            ok: false,
            message: extractCreatorResponseError(response)
          };
        }

        return {
          ok: true,
          records: normalizeCreatorRecordsFromResponse(response)
        };
      } catch (error) {
        return {
          ok: false,
          message: error && error.message ? error.message : String(error)
        };
      }
    }

    return {
      ok: false,
      message: "No supported Creator record API found (expected API.getAllRecords, API.getRecords, or DATA.getRecords)."
    };
  }

  let creatorInitPromise = null;

  async function initCreatorSdk(creator) {
    if (!creator || typeof creator.init !== "function") return;
    if (!creatorInitPromise) {
      creatorInitPromise = creator.init().catch(function (error) {
        creatorInitPromise = null;
        throw error;
      });
    }
    await creatorInitPromise;
  }

  function resolveCreatorContext(params) {
    const cfg = getConfig();
    const explicitOwner = trim(cfg && cfg.creatorOwnerName) || trim(params && params.ownerName);
    const explicitApp = trim(cfg && cfg.creatorAppName) || trim(params && params.appName);
    if (explicitOwner && explicitApp) {
      return {
        ownerName: explicitOwner,
        appName: explicitApp
      };
    }

    const pathname = String(global.location && global.location.pathname || "");
    // Typical Creator URL format:
    // /{owner}/environment/{env}/{app}/#Page:...
    const match = pathname.match(/^\/([^/]+)\/environment\/[^/]+\/([^/]+)/i);
    return {
      ownerName: explicitOwner || trim(match && match[1]),
      appName: explicitApp || trim(match && match[2])
    };
  }

  function normalizeCreatorRecordsFromResponse(response) {
    if (!isPlainObject(response)) return [];

    const candidates = [
      response.data,
      response.result && response.result.data,
      response.result,
      response.records,
      response.items
    ];

    for (let i = 0; i < candidates.length; i++) {
      if (Array.isArray(candidates[i])) return candidates[i];
    }

    return [];
  }

  function extractCreatorResponseError(response) {
    if (!response) return "Unknown Creator widget API error";

    const msg = trim(response.message);
    if (msg) return msg;

    if (Array.isArray(response.error) && response.error.length) {
      return response.error.map(function (item) { return String(item); }).join("; ");
    }

    if (isPlainObject(response.error)) {
      const detail = trim(response.error.message || response.error.msg || response.error.code);
      if (detail) return detail;
    }

    const code = trim(response.code);
    return code ? `Creator widget API code ${code}` : "Unknown Creator widget API error";
  }

  function normalizeLimit(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return 200;
    return Math.min(200, Math.max(1, Math.round(parsed)));
  }

  function isCreatorRuntimeHost() {
    const host = trim(global.location && global.location.hostname).toLowerCase();
    return (
      host.endsWith("creatorapp.zoho.com") ||
      host.endsWith("creator.zoho.com") ||
      host.endsWith("zappsusercontent.com") ||
      host.endsWith("zntrlusercontent.com") ||
      host.endsWith("sigmausercontent.com")
    );
  }

  function getCatalogSourceLabel() {
    if (catalogState.source === "creator_widget") return "Zoho Creator Widget API";
    if (catalogState.source === "pos_backend") return "POS backend endpoint";
    if (catalogState.loading) return "loading...";
    return "not loaded";
  }

  function buildApiErrorMessage(result) {
    if (!result) return "Unknown API error";

    const code = trim(result.code);
    const message = trim(result.message);
    const debug = trim(
      result &&
      result.error &&
      result.error.details &&
      result.error.details.response &&
      result.error.details.response.data &&
      result.error.details.response.data.debug
    );

    if (code && message && debug) return `${code}: ${message} (${debug})`;
    if (code && message) return `${code}: ${message}`;
    if (message && debug) return `${message} (${debug})`;
    return message || code || debug || "Unknown API error";
  }

  function intOrFallback(value, fallback) {
    const parsed = Math.floor(Number(value));
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function roundCurrency(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.round(number * 100) / 100;
  }

  function roundPercent(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.round(number * 100) / 100;
  }

  function normalizeDiscountPercent(value) {
    const number = roundPercent(value);
    if (!Number.isFinite(number) || number <= 0) return 0;
    return Math.min(100, number);
  }

  function formatPercent(value) {
    const number = roundPercent(value);
    if (!Number.isFinite(number) || number <= 0) return "0";
    return number % 1 === 0 ? String(number.toFixed(0)) : String(number);
  }

  function formatCurrency(value) {
    if (!Number.isFinite(value)) return "Rs -";

    const rounded = Math.round(value);
    if (Math.abs(value - rounded) < 0.0000001) {
      return `Rs ${rounded.toLocaleString("en-US")}`;
    }

    return `Rs ${value.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  }

  function formatTimestamp(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value || "-");
    return date.toLocaleString();
  }

  function isAdminAssistedSession(session) {
    const method = String(session && session.session_start_method || "").trim().toUpperCase();
    const flag = String(session && session.is_admin_assisted_access || "").trim().toLowerCase();
    return method === "ADMIN_SUPPORT_ACCESS" || flag === "true" || flag === "1" || flag === "yes";
  }

  function firstDefinedValue(values) {
    for (let i = 0; i < values.length; i++) {
      const value = values[i];
      if (value === undefined || value === null) continue;
      if (typeof value === "string" && value.trim() === "") continue;
      if (Array.isArray(value) && value.length === 0) continue;
      return value;
    }
    return undefined;
  }

  function firstStringValue(values) {
    const value = firstDefinedValue(values);
    if (value === undefined || value === null) return "";

    if (Array.isArray(value)) {
      if (!value.length) return "";
      return trim(value[0]);
    }

    return trim(value);
  }

  function toNumberFlexible(value) {
    if (value === undefined || value === null) return null;

    if (Array.isArray(value)) {
      if (!value.length) return null;
      return toNumberFlexible(value[0]);
    }

    if (typeof value === "number") {
      return Number.isFinite(value) ? value : null;
    }

    const text = trim(value);
    if (!text) return null;

    const cleaned = text
      .replace(/,/g, "")
      .replace(/[^0-9.-]/g, "");

    if (!cleaned) return null;

    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function toBooleanFlexible(value) {
    if (Array.isArray(value)) {
      if (value.length === 0) return false;
      for (let i = 0; i < value.length; i++) {
        if (toBooleanFlexible(value[i])) return true;
      }
      return false;
    }

    if (value === true) return true;
    if (value === false || value == null) return false;

    if (typeof value === "number") return value !== 0;

    const text = trim(value).toLowerCase();
    if (!text) return false;

    if (["false", "0", "no", "off", "unchecked", "null", "undefined"].includes(text)) {
      return false;
    }

    if (["true", "1", "yes", "on", "checked", "choice 1"].includes(text)) {
      return true;
    }

    // Creator checkbox choice labels are often custom non-empty strings.
    return true;
  }

  function trim(value) {
    return typeof value === "string" ? value.trim() : String(value || "").trim();
  }

  function getConfig() {
    return global.POSWidgetConfig || {};
  }

  function getRuntime() {
    return global.POSRuntime || null;
  }

  function isPlainObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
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
