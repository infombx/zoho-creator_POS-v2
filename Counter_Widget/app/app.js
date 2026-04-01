"use strict";

(function (global) {
  const STATUS = {
    loading: "loading",
    unauthorized: "unauthorized",
    awaiting_pin: "awaiting_pin",
    verifying_pin: "verifying_pin",
    pin_invalid: "pin_invalid",
    ready_to_start_session: "ready_to_start_session",
    starting_session: "starting_session",
    session_active: "session_active",
    ending_session: "ending_session",
    error: "error"
  };

  const TABS = ["pos", "transactions", "reports", "settings"];

  const state = {
    status: STATUS.loading,
    profile: null,
    permissions: null,
    session: null,
    activeTab: "pos",
    heartbeatTimer: null,
    heartbeatInFlight: false,
    lastHeartbeatAt: null,
    heartbeatStateText: "Not started",
    errorMessage: "",
    warningMessage: "",
    actorEmail: "",
    isBusy: false,
    pinVerified: false,
    pinVerifiedEmail: "",
    pinVerificationMessage: "PIN not verified",
    lastResolvedEmail: "",

    availableCashiers: [],
    cashierSource: "none",
    startMode: "self", // self | assisted
    selectedTargetCashierEmail: "",
    adminAccessReason: ""
  };

  const els = {};

  function init() {
    cacheDom();

    if (!global.POSApi || !global.POSAuth) {
      setFatalError("POSApi or POSAuth is not loaded. Check script order in index.html.");
      return;
    }

    bindEvents();
    applyApiConfig();
    bootstrap();
  }

  async function bootstrap() {
    setStatus(STATUS.loading);
    clearMessages();

    try {
      const emailInfo = await global.POSAuth.getCurrentUserEmail();
      if (!emailInfo || !emailInfo.ok || !emailInfo.email) {
        state.actorEmail = "";
        state.profile = null;
        state.permissions = null;
        setUnauthorized(emailInfo && emailInfo.message
          ? emailInfo.message
          : "Unable to determine current user email. Configure fallbackCurrentUserEmail in config.js.");
        return;
      }

      state.actorEmail = normalizeEmail(emailInfo.email);
      state.lastResolvedEmail = state.actorEmail;
      clearPinVerification();

      if (els.loginEmailInput) {
        els.loginEmailInput.value = state.actorEmail;
      }
      if (els.pinInput) {
        els.pinInput.value = "";
      }

      const authOutcome = await loadAuthProfileForEmail(state.actorEmail);
      if (!authOutcome.ok) {
        setUnauthorized(`Auth failed: ${authOutcome.message}`);
        return;
      }

      state.activeTab = "pos";
      if (getConfig().requirePinVerification === false) {
        state.pinVerified = true;
        state.pinVerifiedEmail = state.actorEmail;
        state.pinVerificationMessage = "PIN check bypassed by config";
        setStatus(STATUS.ready_to_start_session);
      } else {
        setStatus(STATUS.awaiting_pin);
      }
      render();
    } catch (err) {
      setFatalError(`Unexpected bootstrap error: ${err && err.message ? err.message : String(err)}`);
    }
  }

  async function loadAuthProfileForEmail(email) {
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail) {
      state.profile = null;
      state.permissions = null;
      resetSessionStartFormState({});
      return {
        ok: false,
        message: "Email is required."
      };
    }

    const authRes = await global.POSAuth.authenticateCurrentUser(cleanEmail);
    if (!authRes || !authRes.ok) {
      state.profile = null;
      state.permissions = null;
      resetSessionStartFormState({});
      return {
        ok: false,
        message: toErrorMessage(authRes)
      };
    }

    const data = isPlainObject(authRes.data) ? authRes.data : {};
    state.profile = isPlainObject(data.profile) ? data.profile : null;
    state.permissions = isPlainObject(data.permissions) ? data.permissions : null;

    if (state.permissions && state.permissions.can_start_session === false) {
      state.profile = null;
      state.permissions = null;
      resetSessionStartFormState({});
      return {
        ok: false,
        message: "You are authenticated but not allowed to start POS sessions."
      };
    }

    state.actorEmail = cleanEmail;
    state.lastResolvedEmail = cleanEmail;
    resetSessionStartFormState(data);

    return {
      ok: true,
      data: data,
      auth: authRes
    };
  }

  function resetSessionStartFormState(authData) {
    const directory = resolveCashierDirectory(authData, state.permissions);

    state.availableCashiers = directory.items;
    state.cashierSource = directory.source;
    state.startMode = "self";
    state.adminAccessReason = "";

    if (isAdminUser()) {
      const filtered = state.availableCashiers.filter(function (item) {
        return normalizeEmail(item.email) !== state.actorEmail;
      });

      state.availableCashiers = filtered;
      state.selectedTargetCashierEmail = filtered.length ? filtered[0].email : "";
    } else {
      state.selectedTargetCashierEmail = state.actorEmail;
    }
  }

  function resolveCashierDirectory(authData, permissions) {
    const candidateLists = [
      { source: "auth_me", list: authData && authData.cashiers },
      { source: "auth_me", list: authData && authData.available_cashiers },
      { source: "auth_me", list: authData && authData.cashier_directory },
      { source: "permissions", list: permissions && permissions.cashiers },
      { source: "permissions", list: permissions && permissions.available_cashiers }
    ];

    for (let i = 0; i < candidateLists.length; i++) {
      const normalized = normalizeCashierDirectory(candidateLists[i].list);
      if (normalized.length) {
        return { items: normalized, source: candidateLists[i].source };
      }
    }

    const fallback = normalizeCashierDirectory(getConfig().cashierDirectoryFallback);
    if (fallback.length) {
      return { items: fallback, source: "fallback_config" };
    }

    return { items: [], source: "none" };
  }

  function normalizeCashierDirectory(rawList) {
    if (!Array.isArray(rawList)) return [];

    const out = [];
    const seen = new Set();

    rawList.forEach(function (entry) {
      const normalized = normalizeCashierEntry(entry);
      if (!normalized || !normalized.email) return;
      if (seen.has(normalized.email)) return;

      seen.add(normalized.email);
      out.push(normalized);
    });

    return out;
  }

  function normalizeCashierEntry(entry) {
    let email = "";
    let displayName = "";
    let role = "";

    if (typeof entry === "string") {
      email = normalizeEmail(entry);
    } else if (isPlainObject(entry)) {
      email = normalizeEmail(
        entry.email ||
        entry.zoho_user_email ||
        entry.user_email ||
        entry.Zoho_User_Email ||
        ""
      );

      displayName = trim(
        entry.display_name ||
        entry.Display_Name ||
        entry.name ||
        ""
      );

      role = getNormalizedRole(
        entry.pos_role ||
        entry.POS_Role ||
        entry.role ||
        ""
      );
    }

    if (!email) return null;
    if (role && role !== "CASHIER") return null;

    return {
      email,
      display_name: displayName || email,
      pos_role: "CASHIER"
    };
  }

  function applyApiConfig() {
    const cfg = getConfig();
    const runtimeSettings = getRuntimeSettings();
    const terminalIdDefault = trim(runtimeSettings.terminalId) || (cfg.terminalDefaults && cfg.terminalDefaults.terminalId) || "";
    const terminalNameDefault = trim(runtimeSettings.terminalName) || (cfg.terminalDefaults && cfg.terminalDefaults.terminalName) || "";

    if (typeof global.POSApi.setConfig === "function") {
        global.POSApi.setConfig({
          baseUrl: cfg.apiBaseUrl,
          debug: !!cfg.apiDebug,
          timeoutMs: cfg.apiTimeoutMs,
          endpoints: {
            pinVerify: trim(cfg.pinVerifyEndpoint) || "/pos/auth/pin/verify",
            products: trim(cfg.productsEndpoint) || "/pos/products",
            clearCartOverride: trim(cfg.clearCartOverrideEndpoint) || "/pos/override/clear-cart/authorize",
            checkoutComplete: trim(cfg.checkoutCompleteEndpoint) || "/pos/checkout/complete"
          }
        });
      }

    if (els.baseUrlText) {
      els.baseUrlText.textContent = global.POSApi.config && global.POSApi.config.baseUrl
        ? global.POSApi.config.baseUrl
        : "(not set)";
    }

    if (els.heartbeatIntervalText) {
      const seconds = Math.floor(Number(cfg.heartbeatIntervalMs || 0) / 1000);
      els.heartbeatIntervalText.textContent = `${seconds}s`;
    }

    if (els.terminalIdInput && !els.terminalIdInput.value) {
      els.terminalIdInput.value = terminalIdDefault;
    }

    if (els.terminalNameInput && !els.terminalNameInput.value) {
      els.terminalNameInput.value = terminalNameDefault;
    }
  }

  function bindEvents() {
    if (els.verifyPinBtn) {
      els.verifyPinBtn.addEventListener("click", onVerifyPinClick);
    }
    if (els.loginEmailInput) {
      els.loginEmailInput.addEventListener("input", onCredentialsChanged);
    }
    if (els.pinInput) {
      els.pinInput.addEventListener("input", onCredentialsChanged);
      els.pinInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          onVerifyPinClick();
        }
      });
    }

    els.startSessionBtn.addEventListener("click", onStartSessionClick);
    els.endSessionBtn.addEventListener("click", onEndSessionClick);
    els.retryAuthBtn.addEventListener("click", bootstrap);
    els.retryErrorBtn.addEventListener("click", bootstrap);
    els.dismissErrorBtn.addEventListener("click", clearErrorBanner);
    els.dismissWarningBtn.addEventListener("click", clearWarningBanner);

    if (els.startForSelfOption) {
      els.startForSelfOption.addEventListener("change", onStartModeChange);
    }
    if (els.startForCashierOption) {
      els.startForCashierOption.addEventListener("change", onStartModeChange);
    }
    if (els.targetCashierSelect) {
      els.targetCashierSelect.addEventListener("change", onCashierSelectionChange);
    }
    if (els.adminAccessReasonInput) {
      els.adminAccessReasonInput.addEventListener("input", onAdminReasonInput);
    }

    els.navButtons.forEach(function (button) {
      button.addEventListener("click", onNavTabClick);
    });

    global.addEventListener("pos:settings-changed", onRuntimeSettingsChanged);
  }

  function onRuntimeSettingsChanged(event) {
    const detail = event && event.detail ? event.detail : {};
    const settings = detail.settings || getRuntimeSettings();
    if (state.session && state.session.session_id) return;

    if (els.terminalIdInput) {
      els.terminalIdInput.value = trim(settings.terminalId) || trim(els.terminalIdInput.value);
    }
    if (els.terminalNameInput) {
      els.terminalNameInput.value = trim(settings.terminalName) || trim(els.terminalNameInput.value);
    }
  }

  function onStartModeChange() {
    if (!isAdminUser()) return;

    state.startMode = els.startForCashierOption && els.startForCashierOption.checked
      ? "assisted"
      : "self";

    if (state.startMode !== "assisted") {
      state.adminAccessReason = "";
    }

    render();
  }

  function onCashierSelectionChange() {
    state.selectedTargetCashierEmail = normalizeEmail(els.targetCashierSelect.value);
    render();
  }

  function onAdminReasonInput() {
    state.adminAccessReason = trim(els.adminAccessReasonInput.value);
  }

  function onNavTabClick(event) {
    const button = event.currentTarget;
    const tab = trim(button && button.dataset ? button.dataset.tab : "");

    if (!TABS.includes(tab)) return;
    if (!isShellVisible()) return;

    state.activeTab = tab;
    render();
  }

  function onCredentialsChanged() {
    if (isShellVisible() || state.status === STATUS.starting_session || state.status === STATUS.ending_session) {
      return;
    }

    const inputEmail = normalizeEmail(els.loginEmailInput ? els.loginEmailInput.value : "");
    const changed = !state.pinVerified || inputEmail !== normalizeEmail(state.pinVerifiedEmail);

    if (changed) {
      clearPinVerification();
      if (state.status !== STATUS.loading && state.status !== STATUS.unauthorized) {
        setStatus(STATUS.awaiting_pin);
      }
    }

    render();
  }

  async function onVerifyPinClick() {
    if (state.isBusy) return;

    clearWarningBanner();
    clearErrorBanner();

    const email = normalizeEmail(els.loginEmailInput ? els.loginEmailInput.value : "");
    const pin = trim(els.pinInput ? els.pinInput.value : "");
    const cfg = getConfig();
    const pinMin = Number(cfg.pinMinLength || 4);
    const pinMax = Number(cfg.pinMaxLength || 12);

    if (!email) {
      showErrorBanner("Email is required for PIN verification.");
      clearPinVerification("PIN not verified");
      setStatus(STATUS.awaiting_pin);
      render();
      return;
    }

    if (!pin) {
      showErrorBanner("PIN is required.");
      clearPinVerification("PIN not verified");
      setStatus(STATUS.awaiting_pin);
      render();
      return;
    }

    if (Number.isFinite(pinMin) && pin.length < pinMin) {
      showErrorBanner(`PIN must contain at least ${pinMin} characters.`);
      clearPinVerification("PIN not verified");
      setStatus(STATUS.awaiting_pin);
      render();
      return;
    }

    if (Number.isFinite(pinMax) && pin.length > pinMax) {
      showErrorBanner(`PIN must not exceed ${pinMax} characters.`);
      clearPinVerification("PIN not verified");
      setStatus(STATUS.awaiting_pin);
      render();
      return;
    }

    state.isBusy = true;
    state.pinVerificationMessage = "Verifying PIN...";
    setStatus(STATUS.verifying_pin);
    render();

    try {
      const authOutcome = await loadAuthProfileForEmail(email);
      if (!authOutcome.ok) {
        state.isBusy = false;
        clearPinVerification("PIN not verified");
        setUnauthorized(`Auth failed: ${authOutcome.message}`);
        return;
      }

      const pinRes = await global.POSAuth.verifyCurrentUserPin({
        email: email,
        pin: pin
      });

      if (!pinRes || !pinRes.ok) {
        state.isBusy = false;
        state.pinVerified = false;
        state.pinVerifiedEmail = "";
        state.pinVerificationMessage = "PIN invalid";
        setStatus(STATUS.pin_invalid);
        showErrorBanner(`PIN verification failed: ${toErrorMessage(pinRes)}`);
        render();
        return;
      }

      state.isBusy = false;
      state.actorEmail = email;
      state.pinVerified = true;
      state.pinVerifiedEmail = email;
      state.pinVerificationMessage = "PIN verified";
      clearErrorBanner();
      clearWarningBanner();
      setStatus(STATUS.ready_to_start_session);

      if (els.pinInput) {
        els.pinInput.value = "";
      }

      render();
    } catch (err) {
      state.isBusy = false;
      clearPinVerification("PIN invalid");
      setStatus(STATUS.pin_invalid);
      showErrorBanner(`PIN verification failed: ${err && err.message ? err.message : String(err)}`);
      render();
    }
  }

  async function onStartSessionClick() {
    if (state.isBusy) return;

    clearWarningBanner();
    clearErrorBanner();

    const actorEmail = normalizeEmail(els.loginEmailInput ? els.loginEmailInput.value : state.actorEmail);
    if (!actorEmail) {
      showErrorBanner("Login email is required.");
      setStatus(STATUS.awaiting_pin);
      render();
      return;
    }

    const requiresPin = getConfig().requirePinVerification !== false;
    if (requiresPin) {
      if (!state.pinVerified || normalizeEmail(state.pinVerifiedEmail) !== actorEmail) {
        showErrorBanner("Verify PIN for this email before starting a session.");
        setStatus(state.status === STATUS.pin_invalid ? STATUS.pin_invalid : STATUS.awaiting_pin);
        render();
        return;
      }
    }

    const terminalId = trim(els.terminalIdInput.value);
    const terminalName = trim(els.terminalNameInput.value);

    if (!terminalId || !terminalName) {
      showErrorBanner("Terminal ID and Terminal Name are required before starting a session.");
      render();
      return;
    }

    const startSetup = buildStartSetup();
    if (!startSetup.ok) {
      showErrorBanner(startSetup.message);
      render();
      return;
    }

    state.isBusy = true;
    setStatus(STATUS.starting_session);
    render();

    try {
      const startRes = await global.POSAuth.startCurrentSession({
        actorEmail: actorEmail,
        targetCashierEmail: startSetup.targetCashierEmail,
        terminalId,
        terminalName,
        startMethod: startSetup.startMethod,
        adminAccessReason: startSetup.adminAccessReason,
        deviceInfo: getDeviceInfo()
      });

      if (!startRes || !startRes.ok) {
        state.isBusy = false;
        setStatus(STATUS.ready_to_start_session);
        showErrorBanner(`Start session failed: ${toErrorMessage(startRes)}`);
        render();
        return;
      }

      const session = startRes.session || global.POSAuth.extractSessionFromStart(startRes);
      if (!session || !session.session_id) {
        state.isBusy = false;
        setStatus(STATUS.ready_to_start_session);
        showErrorBanner("Session started but no usable session_id was returned.");
        render();
        return;
      }

      state.activeTab = "pos";
      state.actorEmail = actorEmail;
      state.session = enrichSessionDisplay(session, startSetup);
      state.lastHeartbeatAt = null;
      state.heartbeatStateText = "Starting heartbeat...";
      state.isBusy = false;
      setStatus(STATUS.session_active);
      render();

      startHeartbeatTimer();
      // Send first heartbeat immediately instead of waiting for interval tick.
      await runHeartbeat("initial");
    } catch (err) {
      state.isBusy = false;
      setStatus(STATUS.ready_to_start_session);
      showErrorBanner(`Unexpected start session error: ${err && err.message ? err.message : String(err)}`);
      render();
    }
  }

  function buildStartSetup() {
    const actorEmail = normalizeEmail(els.loginEmailInput ? els.loginEmailInput.value : state.actorEmail);
    const isAdmin = isAdminUser();
    const isAssisted = isAdmin && state.startMode === "assisted";

    if (!isAssisted) {
      return {
        ok: true,
        isAdminAssisted: false,
        startMethod: "SELF_LOGIN",
        targetCashierEmail: actorEmail,
        adminAccessReason: ""
      };
    }

    const targetCashierEmail = normalizeEmail(
      els.targetCashierSelect ? els.targetCashierSelect.value : state.selectedTargetCashierEmail
    );
    const reason = trim(
      els.adminAccessReasonInput ? els.adminAccessReasonInput.value : state.adminAccessReason
    );

    state.selectedTargetCashierEmail = targetCashierEmail;
    state.adminAccessReason = reason;

    if (!targetCashierEmail) {
      return {
        ok: false,
        message: "Select a cashier for admin-assisted access."
      };
    }

    if (targetCashierEmail === actorEmail) {
      return {
        ok: false,
        message: "Admin-assisted access requires selecting a cashier account different from the admin account."
      };
    }

    if (!reason) {
      return {
        ok: false,
        message: "Admin access reason is required for ADMIN_SUPPORT_ACCESS sessions."
      };
    }

    return {
      ok: true,
      isAdminAssisted: true,
      startMethod: "ADMIN_SUPPORT_ACCESS",
      targetCashierEmail,
      adminAccessReason: reason
    };
  }

  async function onEndSessionClick() {
    if (state.isBusy || !state.session || !state.session.session_id) return;

    clearWarningBanner();
    clearErrorBanner();

    if (getConfig().confirmBeforeEndSession) {
      const accepted = global.confirm("End the current POS session?");
      if (!accepted) return;
    }

    state.isBusy = true;
    setStatus(STATUS.ending_session);
    const hadHeartbeatTimer = !!state.heartbeatTimer;
    stopHeartbeatTimer();
    render();

    try {
      const endRes = await global.POSAuth.endCurrentSession({
        actorEmail: state.actorEmail,
        sessionId: state.session.session_id,
        endMethod: trim(els.endMethodInput.value) || getConfig().defaultEndMethod,
        notes: ""
      });

      if (!endRes || !endRes.ok) {
        state.isBusy = false;
        setStatus(STATUS.session_active);
        showErrorBanner(`End session failed: ${toErrorMessage(endRes)}`);
        if (hadHeartbeatTimer && !state.heartbeatTimer) {
          startHeartbeatTimer();
        }
        render();
        return;
      }

      state.activeTab = "pos";
      state.session = null;
      state.lastHeartbeatAt = null;
      state.heartbeatStateText = "Not started";
      state.isBusy = false;
      clearPinVerification("PIN required to start a new session");
      if (els.pinInput) {
        els.pinInput.value = "";
      }
      setStatus(getConfig().requirePinVerification === false ? STATUS.ready_to_start_session : STATUS.awaiting_pin);
      clearWarningBanner();
      clearErrorBanner();
      resetSessionStartFormState({});
      render();
    } catch (err) {
      state.isBusy = false;
      setStatus(STATUS.session_active);
      showErrorBanner(`Unexpected end session error: ${err && err.message ? err.message : String(err)}`);
      if (hadHeartbeatTimer && !state.heartbeatTimer) {
        startHeartbeatTimer();
      }
      render();
    }
  }

  function startHeartbeatTimer() {
    stopHeartbeatTimer();

    const everyMs = Number(getConfig().heartbeatIntervalMs || 60000);
    state.heartbeatTimer = global.setInterval(function () {
      runHeartbeat("timer");
    }, everyMs);
  }

  function stopHeartbeatTimer() {
    if (state.heartbeatTimer) {
      global.clearInterval(state.heartbeatTimer);
      state.heartbeatTimer = null;
    }
  }

  async function runHeartbeat(source) {
    if (!state.session || !state.session.session_id) return;
    if (state.heartbeatInFlight) return;

    state.heartbeatInFlight = true;
    state.heartbeatStateText = source === "initial" ? "Sending initial heartbeat..." : "Sending heartbeat...";
    render();

    try {
      const hbRes = await global.POSAuth.sendHeartbeat({
        actorEmail: state.actorEmail,
        sessionId: state.session.session_id,
        terminalId: state.session.terminal_id
      });

      if (hbRes && hbRes.ok) {
        const hbTime = getHeartbeatTimestamp(hbRes) || new Date().toISOString();
        state.lastHeartbeatAt = hbTime;
        state.heartbeatStateText = "Heartbeat OK";
        clearWarningBanner();
      } else {
        state.heartbeatStateText = "Heartbeat failed";
        showWarningBanner(`Heartbeat failed: ${toErrorMessage(hbRes)}`);
      }
    } catch (err) {
      state.heartbeatStateText = "Heartbeat failed";
      showWarningBanner(`Heartbeat failed: ${err && err.message ? err.message : String(err)}`);
    } finally {
      state.heartbeatInFlight = false;
      render();
    }
  }

  function render() {
    renderStatusCard();
    renderBanners();
    renderPanels();
    renderPreSessionPanel();
    renderShellPanel();
    renderButtons();
  }

  function renderStatusCard() {
    const inputEmail = normalizeEmail(els.loginEmailInput ? els.loginEmailInput.value : "");
    const displayEmail = isShellVisible() ? state.actorEmail : (inputEmail || state.actorEmail);
    els.statusValue.textContent = state.status;
    els.actorEmailValue.textContent = displayEmail || "-";
  }

  function renderBanners() {
    const errorText = trim(state.errorMessage);
    const warningText = trim(state.warningMessage);

    toggle(els.errorBanner, !!errorText);
    toggle(els.warningBanner, !!warningText);

    els.errorText.textContent = errorText;
    els.warningText.textContent = warningText;
    els.errorPanelMessage.textContent = errorText || "An unexpected error occurred.";
    els.unauthorizedMessage.textContent = errorText || "You are not authorized to use this POS widget.";
  }

  function renderPanels() {
    const showPreSession = (
      state.status === STATUS.awaiting_pin ||
      state.status === STATUS.verifying_pin ||
      state.status === STATUS.pin_invalid ||
      state.status === STATUS.ready_to_start_session ||
      state.status === STATUS.starting_session
    );

    toggle(els.loadingPanel, state.status === STATUS.loading);
    toggle(els.unauthorizedPanel, state.status === STATUS.unauthorized);
    toggle(els.preSessionPanel, showPreSession);
    toggle(els.sessionShellPanel, isShellVisible());
    toggle(els.errorPanel, state.status === STATUS.error);
  }

  function renderPreSessionPanel() {
    const profile = state.profile || {};
    const isAdmin = isAdminUser();
    const assisted = isAdmin && state.startMode === "assisted";
    const actorEmail = normalizeEmail(els.loginEmailInput ? els.loginEmailInput.value : state.actorEmail);
    const pinVerifiedForCurrentEmail = state.pinVerified && normalizeEmail(state.pinVerifiedEmail) === actorEmail;

    els.preUserName.textContent = profile.display_name || "-";
    els.preUserRole.textContent = getCurrentUserRole() || "-";
    els.preUserEmail.textContent = actorEmail || "-";
    els.preStartModeValue.textContent = assisted ? "ADMIN_SUPPORT_ACCESS" : "SELF_LOGIN";

    if (state.status === STATUS.verifying_pin) {
      els.preSessionHint.textContent = "Verifying PIN...";
    } else if (state.status === STATUS.pin_invalid) {
      els.preSessionHint.textContent = "PIN verification failed. Correct the PIN and verify again.";
    } else if (!pinVerifiedForCurrentEmail) {
      els.preSessionHint.textContent = "Verify PIN before starting a session.";
    } else if (isAdmin) {
      els.preSessionHint.textContent = state.status === STATUS.starting_session
        ? "Starting session..."
        : (assisted
          ? "Select cashier and provide reason for admin-assisted access."
          : "Start your own session or switch to cashier-assisted mode.");
    } else {
      els.preSessionHint.textContent = state.status === STATUS.starting_session
        ? "Starting session..."
        : "Start your cashier self-session.";
    }

    if (els.pinAuthHint) {
      els.pinAuthHint.textContent = pinVerifiedForCurrentEmail
        ? "PIN verified. You can start a POS session."
        : "Enter email and PIN, then verify before starting a session.";
    }

    if (els.pinVerificationState) {
      els.pinVerificationState.textContent = state.pinVerificationMessage || "PIN not verified";
      els.pinVerificationState.classList.toggle("is-verified", pinVerifiedForCurrentEmail);
      els.pinVerificationState.classList.toggle("is-invalid", state.status === STATUS.pin_invalid);
    }

    if (els.loginEmailInput && normalizeEmail(els.loginEmailInput.value) !== normalizeEmail(state.lastResolvedEmail)) {
      // Keep user-typed value; no overwrite here.
    } else if (els.loginEmailInput && !trim(els.loginEmailInput.value) && state.actorEmail) {
      els.loginEmailInput.value = state.actorEmail;
    }

    toggle(els.adminStartModePanel, isAdmin && pinVerifiedForCurrentEmail);
    if (els.startForSelfOption) {
      els.startForSelfOption.checked = state.startMode !== "assisted";
    }
    if (els.startForCashierOption) {
      els.startForCashierOption.checked = state.startMode === "assisted";
    }

    toggle(els.cashierSelectGroup, assisted && pinVerifiedForCurrentEmail);
    toggle(els.adminReasonGroup, assisted && pinVerifiedForCurrentEmail);

    if (assisted && pinVerifiedForCurrentEmail) {
      renderCashierSelect();
      els.adminAccessReasonInput.value = state.adminAccessReason;
    }
  }

  function renderCashierSelect() {
    if (!els.targetCashierSelect) return;

    const options = state.availableCashiers;
    const hasOptions = options.length > 0;

    if (!hasOptions) {
      els.targetCashierSelect.innerHTML = "<option value=''>No cashier available</option>";
      state.selectedTargetCashierEmail = "";
    } else {
      const selectedExists = options.some(function (item) {
        return item.email === state.selectedTargetCashierEmail;
      });

      if (!selectedExists) {
        state.selectedTargetCashierEmail = options[0].email;
      }

      els.targetCashierSelect.innerHTML = options.map(function (item) {
        const selected = item.email === state.selectedTargetCashierEmail ? " selected" : "";
        return `<option value="${escapeHtml(item.email)}"${selected}>${escapeHtml(item.display_name)} (${escapeHtml(item.email)})</option>`;
      }).join("");
    }

    if (els.cashierSourceHint) {
      if (state.cashierSource === "fallback_config") {
        els.cashierSourceHint.textContent = "Using temporary config fallback list. Replace with backend cashier directory in production.";
      } else if (state.cashierSource === "none") {
        els.cashierSourceHint.textContent = "No cashier list returned by backend or config fallback.";
      } else {
        els.cashierSourceHint.textContent = "Cashier list loaded from backend auth response.";
      }
    }
  }

  function renderShellPanel() {
    if (!isShellVisible()) return;

    const profile = state.profile || {};
    const session = state.session || {};
    const assisted = isAdminAssistedSession(session);
    const cashierName = firstNonEmpty([
      session.cashier_display_name,
      lookupCashierDisplayName(session.cashier_email),
      session.cashier_email
    ]) || "-";
    const actorName = firstNonEmpty([
      session.actual_actor_display_name,
      profile.display_name,
      session.actual_actor_email,
      state.actorEmail
    ]) || "-";

    els.shellOperatorName.textContent = assisted
      ? `Cashier Session: ${cashierName}`
      : `Operator: ${cashierName}`;

    els.shellOperatorEmail.textContent = assisted
      ? `Admin Actor: ${actorName}${session.actual_actor_email ? ` (${session.actual_actor_email})` : ""}`
      : (session.cashier_email || state.actorEmail || "-");

    els.shellSessionStatus.textContent = state.status;
    els.shellSessionMode.textContent = `Mode: ${assisted ? "Admin Assisted Access" : "Self Login"}`;
    els.shellCashierIdentity.textContent = `Cashier Session: ${cashierName}${session.cashier_email ? ` (${session.cashier_email})` : ""}`;
    els.shellActorIdentity.textContent = assisted
      ? `Admin Assisting: ${actorName}${session.actual_actor_email ? ` (${session.actual_actor_email})` : ""}`
      : "Admin Assisting: N/A (Self Login)";

    els.shellSessionCode.textContent = session.session_code
      ? `Session: ${session.session_code}`
      : "Session: -";
    els.shellTerminalInfo.textContent = session.terminal_id
      ? `Terminal: ${session.terminal_id}${session.terminal_name ? ` (${session.terminal_name})` : ""}`
      : "Terminal: -";

    const heartbeatText = state.lastHeartbeatAt
      ? formatTimestamp(state.lastHeartbeatAt)
      : state.heartbeatStateText || "Not started";
    els.shellHeartbeatInfo.textContent = `Heartbeat: ${heartbeatText}`;

    if (!trim(els.endMethodInput.value)) {
      els.endMethodInput.value = getConfig().defaultEndMethod || "USER_LOGOUT";
    }

    renderNav();
    renderActivePage();
  }

  function lookupCashierDisplayName(email) {
    const target = normalizeEmail(email);
    if (!target) return "";

    for (let i = 0; i < state.availableCashiers.length; i++) {
      const item = state.availableCashiers[i];
      if (normalizeEmail(item.email) === target) {
        return item.display_name || item.email;
      }
    }

    return target;
  }

  function renderNav() {
    const tab = TABS.includes(state.activeTab) ? state.activeTab : "pos";

    els.navButtons.forEach(function (button) {
      const thisTab = trim(button && button.dataset ? button.dataset.tab : "");
      button.classList.toggle("is-active", thisTab === tab);
    });
  }

  function renderActivePage() {
    const pages = {
      pos: els.pagePos,
      transactions: els.pageTransactions,
      reports: els.pageReports,
      settings: els.pageSettings
    };

    Object.keys(pages).forEach(function (key) {
      const element = pages[key];
      if (element) element.hidden = key !== state.activeTab;
    });

    const target = pages[state.activeTab] || pages.pos;
    if (!target) return;

    const vm = {
      actorEmail: state.actorEmail,
      profile: state.profile || {},
      permissions: state.permissions || {},
      session: state.session || {},
      heartbeat: {
        state: state.heartbeatStateText,
        lastAt: state.lastHeartbeatAt
      }
    };

    const registry = global.POSPages || {};
    const rendererMap = {
      pos: registry.renderPos,
      transactions: registry.renderTransactions,
      reports: registry.renderReports,
      settings: registry.renderSettings
    };

    const renderer = rendererMap[state.activeTab];

    if (typeof renderer === "function") {
      renderer(target, vm);
      return;
    }

    target.innerHTML = `<section class="page-placeholder"><h2>${state.activeTab}</h2><p>Page renderer is missing.</p></section>`;
  }

  function renderButtons() {
    const busy = state.isBusy;
    const actorEmail = normalizeEmail(els.loginEmailInput ? els.loginEmailInput.value : state.actorEmail);
    const pinVerifiedForCurrentEmail = state.pinVerified && normalizeEmail(state.pinVerifiedEmail) === actorEmail;
    const canStart = (
      state.status === STATUS.ready_to_start_session ||
      state.status === STATUS.starting_session
    );
    const canEnd = isShellVisible();
    const isAdmin = isAdminUser();
    const assisted = isAdmin && state.startMode === "assisted" && pinVerifiedForCurrentEmail;

    els.startSessionBtn.disabled = busy || state.status === STATUS.starting_session || !canStart || !pinVerifiedForCurrentEmail;
    els.endSessionBtn.disabled = busy || state.status === STATUS.ending_session || !canEnd;
    els.retryAuthBtn.disabled = busy;
    els.retryErrorBtn.disabled = busy;

    if (els.verifyPinBtn) {
      els.verifyPinBtn.disabled = busy || state.status === STATUS.starting_session || state.status === STATUS.ending_session || !actorEmail;
    }
    if (els.loginEmailInput) {
      els.loginEmailInput.disabled = busy || canEnd || getConfig().allowEmailEdit === false;
    }
    if (els.pinInput) {
      els.pinInput.disabled = busy || canEnd;
    }

    els.terminalIdInput.disabled = busy || state.status === STATUS.starting_session;
    els.terminalNameInput.disabled = busy || state.status === STATUS.starting_session;
    els.endMethodInput.disabled = busy || !canEnd || state.status === STATUS.ending_session;

    if (els.startForSelfOption) {
      els.startForSelfOption.disabled = busy || !isAdmin;
    }
    if (els.startForCashierOption) {
      els.startForCashierOption.disabled = busy || !isAdmin;
    }
    if (els.targetCashierSelect) {
      els.targetCashierSelect.disabled = busy || !assisted;
    }
    if (els.adminAccessReasonInput) {
      els.adminAccessReasonInput.disabled = busy || !assisted;
    }

    const disableNav = busy || !canEnd;
    els.navButtons.forEach(function (button) {
      button.disabled = disableNav;
    });
  }

  function enrichSessionDisplay(session, startSetup) {
    const enriched = Object.assign({}, session);

    if (!enriched.terminal_id) enriched.terminal_id = trim(els.terminalIdInput.value);
    if (!enriched.terminal_name) enriched.terminal_name = trim(els.terminalNameInput.value);

    enriched.actual_actor_email = normalizeEmail(firstNonEmpty([enriched.actual_actor_email, state.actorEmail]));
    enriched.cashier_email = normalizeEmail(firstNonEmpty([enriched.cashier_email, startSetup && startSetup.targetCashierEmail]));

    if (!enriched.actual_actor_display_name && state.profile && state.profile.display_name) {
      enriched.actual_actor_display_name = state.profile.display_name;
    }

    if (!enriched.cashier_display_name) {
      if (enriched.cashier_email === state.actorEmail && state.profile && state.profile.display_name) {
        enriched.cashier_display_name = state.profile.display_name;
      } else {
        enriched.cashier_display_name = lookupCashierDisplayName(enriched.cashier_email);
      }
    }

    const assisted = !!(startSetup && startSetup.isAdminAssisted) || isAdminAssistedSession(enriched);
    enriched.is_admin_assisted_access = assisted;

    if (!trim(enriched.session_start_method)) {
      enriched.session_start_method = assisted ? "ADMIN_SUPPORT_ACCESS" : "SELF_LOGIN";
    }

    if (assisted && !trim(enriched.admin_access_reason) && startSetup && startSetup.adminAccessReason) {
      enriched.admin_access_reason = startSetup.adminAccessReason;
    }

    return enriched;
  }

  function setUnauthorized(message) {
    stopHeartbeatTimer();
    state.status = STATUS.unauthorized;
    state.isBusy = false;
    state.session = null;
    clearPinVerification();
    state.lastHeartbeatAt = null;
    state.warningMessage = "";
    state.errorMessage = trim(message) || "You are not authorized to use this POS widget.";
    render();
  }

  function setFatalError(message) {
    stopHeartbeatTimer();
    state.status = STATUS.error;
    state.isBusy = false;
    state.session = null;
    clearPinVerification();
    state.errorMessage = trim(message) || "Unexpected application error";
    render();
  }

  function setStatus(nextStatus) {
    state.status = nextStatus;
  }

  function clearMessages() {
    state.errorMessage = "";
    state.warningMessage = "";
  }

  function clearPinVerification(message) {
    state.pinVerified = false;
    state.pinVerifiedEmail = "";
    state.pinVerificationMessage = trim(message) || "PIN not verified";
  }

  function clearErrorBanner() {
    state.errorMessage = "";
    render();
  }

  function clearWarningBanner() {
    state.warningMessage = "";
    render();
  }

  function showErrorBanner(message) {
    state.errorMessage = trim(message) || "Unknown error";
  }

  function showWarningBanner(message) {
    state.warningMessage = trim(message) || "Warning";
  }

  function isShellVisible() {
    return state.status === STATUS.session_active || state.status === STATUS.ending_session;
  }

  function getHeartbeatTimestamp(hbResult) {
    const data = hbResult && hbResult.data;
    if (!isPlainObject(data)) return "";

    const candidates = [
      data.last_heartbeat_at,
      data.last_activity_timestamp,
      data.heartbeat_at,
      data.updated_at
    ];

    for (let i = 0; i < candidates.length; i++) {
      const value = trim(candidates[i]);
      if (value) return value;
    }

    return "";
  }

  function toErrorMessage(res) {
    if (!res) return "Unknown error";

    const code = trim(res.code);
    const msg = trim(res.message);
    const debug = extractBackendDebugText(res);

    if (code && msg && debug) return `${code}: ${msg} (${debug})`;
    if (code && msg) return `${code}: ${msg}`;
    if (msg && debug) return `${msg} (${debug})`;
    return msg || debug || code || "Unknown error";
  }

  function extractBackendDebugText(res) {
    if (!res || !res.error || !res.error.details) return "";

    const response = res.error.details.response;
    if (!response || !response.data) return "";

    return trim(response.data.debug);
  }

  function getCurrentUserRole() {
    const role = state.profile && state.profile.pos_role ? state.profile.pos_role : "";
    return getNormalizedRole(role);
  }

  function getNormalizedRole(role) {
    if (global.POSAuth && typeof global.POSAuth.normalizePosRole === "function") {
      return global.POSAuth.normalizePosRole(role);
    }
    const text = trim(role).toUpperCase();
    if (text === "ADMINISTRATOR") return "ADMIN";
    return text;
  }

  function isAdminUser() {
    if (global.POSAuth && typeof global.POSAuth.isAdminRole === "function") {
      return global.POSAuth.isAdminRole(getCurrentUserRole());
    }
    return getCurrentUserRole() === "ADMIN";
  }

  function isAdminAssistedSession(session) {
    if (global.POSAuth && typeof global.POSAuth.isAdminAssistedSession === "function") {
      return global.POSAuth.isAdminAssistedSession(session);
    }
    return trim(session && session.session_start_method).toUpperCase() === "ADMIN_SUPPORT_ACCESS";
  }

  function cacheDom() {
    const $ = function (id) {
      return document.getElementById(id);
    };

    els.statusValue = $("statusValue");
    els.actorEmailValue = $("actorEmailValue");
    els.baseUrlText = $("baseUrlText");
    els.heartbeatIntervalText = $("heartbeatIntervalText");

    els.errorBanner = $("errorBanner");
    els.errorText = $("errorText");
    els.dismissErrorBtn = $("dismissErrorBtn");

    els.warningBanner = $("warningBanner");
    els.warningText = $("warningText");
    els.dismissWarningBtn = $("dismissWarningBtn");

    els.loadingPanel = $("loadingPanel");
    els.unauthorizedPanel = $("unauthorizedPanel");
    els.preSessionPanel = $("preSessionPanel");
    els.sessionShellPanel = $("sessionShellPanel");
    els.errorPanel = $("errorPanel");

    els.unauthorizedMessage = $("unauthorizedMessage");
    els.retryAuthBtn = $("retryAuthBtn");

    els.preUserName = $("preUserName");
    els.preUserRole = $("preUserRole");
    els.preUserEmail = $("preUserEmail");
    els.preSessionHint = $("preSessionHint");
    els.preStartModeValue = $("preStartModeValue");
    els.pinAuthHint = $("pinAuthHint");
    els.pinVerificationState = $("pinVerificationState");
    els.loginEmailInput = $("loginEmailInput");
    els.pinInput = $("pinInput");
    els.verifyPinBtn = $("verifyPinBtn");

    els.adminStartModePanel = $("adminStartModePanel");
    els.startForSelfOption = $("startForSelfOption");
    els.startForCashierOption = $("startForCashierOption");

    els.cashierSelectGroup = $("cashierSelectGroup");
    els.targetCashierSelect = $("targetCashierSelect");
    els.cashierSourceHint = $("cashierSourceHint");

    els.adminReasonGroup = $("adminReasonGroup");
    els.adminAccessReasonInput = $("adminAccessReasonInput");

    els.terminalIdInput = $("terminalIdInput");
    els.terminalNameInput = $("terminalNameInput");
    els.startSessionBtn = $("startSessionBtn");

    els.shellOperatorName = $("shellOperatorName");
    els.shellOperatorEmail = $("shellOperatorEmail");
    els.shellSessionStatus = $("shellSessionStatus");
    els.shellSessionMode = $("shellSessionMode");
    els.shellCashierIdentity = $("shellCashierIdentity");
    els.shellActorIdentity = $("shellActorIdentity");
    els.shellSessionCode = $("shellSessionCode");
    els.shellTerminalInfo = $("shellTerminalInfo");
    els.shellHeartbeatInfo = $("shellHeartbeatInfo");

    els.endMethodInput = $("endMethodInput");
    els.endSessionBtn = $("endSessionBtn");

    els.pagePos = $("page-pos");
    els.pageTransactions = $("page-transactions");
    els.pageReports = $("page-reports");
    els.pageSettings = $("page-settings");
    els.navButtons = Array.from(document.querySelectorAll(".nav-btn[data-tab]"));

    els.errorPanelMessage = $("errorPanelMessage");
    els.retryErrorBtn = $("retryErrorBtn");
  }

  function getConfig() {
    return global.POSWidgetConfig || {};
  }

  function getRuntimeSettings() {
    if (global.POSRuntime && typeof global.POSRuntime.loadSettings === "function") {
      return global.POSRuntime.loadSettings();
    }
    return {};
  }

  function getDeviceInfo() {
    try {
      const ua = typeof navigator !== "undefined" ? navigator.userAgent : "Unknown UA";
      const platform = typeof navigator !== "undefined" ? navigator.platform : "Unknown Platform";
      return `${platform} | ${ua}`;
    } catch (_) {
      return "Unknown Device";
    }
  }

  function toggle(element, shouldShow) {
    if (!element) return;
    element.hidden = !shouldShow;
  }

  function formatTimestamp(value) {
    const text = trim(value);
    if (!text) return "-";

    const date = new Date(text);
    if (Number.isNaN(date.getTime())) return text;
    return date.toLocaleString();
  }

  function firstNonEmpty(values) {
    for (let i = 0; i < values.length; i++) {
      const text = trim(values[i]);
      if (text) return text;
    }
    return "";
  }

  function normalizeEmail(value) {
    return trim(value).toLowerCase();
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function trim(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function isPlainObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  document.addEventListener("DOMContentLoaded", init);
})(typeof window !== "undefined" ? window : globalThis);
