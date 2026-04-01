"use strict";

(function (global) {
  const state = {
    detectedCreatorEmail: "",
    actorEmail: "",
    profile: null,
    permissions: null,
    authPayload: null,
    pinVerified: false,
    pinVerifiedEmail: "",
    session: null,
    isBusy: false,
    heartbeatTimer: null,
    heartbeatInFlight: false,
    heartbeatText: "Not started"
  };

  const els = {};

  document.addEventListener("DOMContentLoaded", init);

  function init() {
    cacheDom();

    if (!global.POSApi || !global.POSAuth) {
      setFatalError("POS API/session libraries are missing. Please check the inventory widget script order.");
      return;
    }

    applyApiConfig();
    bindEvents();
    applyTerminalDefaults();

    if (global.InventoryWidgetApp && typeof global.InventoryWidgetApp.setLogoutHandler === "function") {
      global.InventoryWidgetApp.setLogoutHandler(function () {
        onEndSessionClick();
      });
    }

    bootstrap();
  }

  function cacheDom() {
    els.accessGate = document.getElementById("inventoryAccessGate");
    els.page = document.getElementById("inventoryPage");
    els.sessionBar = document.getElementById("inventorySessionBar");
    els.menuBtn = document.getElementById("menuBtn");
    els.menuOverlay = document.getElementById("menuOverlay");
    els.sideMenu = document.getElementById("sideMenu");

    els.gateTitle = document.getElementById("inventoryGateTitle");
    els.gateSubtitle = document.getElementById("inventoryGateSubtitle");
    els.gateMessage = document.getElementById("inventoryGateMessage");
    els.userName = document.getElementById("inventoryUserName");
    els.userRole = document.getElementById("inventoryUserRole");
    els.userEmail = document.getElementById("inventoryUserEmail");
    els.loginEmailInput = document.getElementById("inventoryLoginEmailInput");
    els.pinInput = document.getElementById("inventoryPinInput");
    els.verifyPinBtn = document.getElementById("inventoryVerifyPinBtn");
    els.pinState = document.getElementById("inventoryPinState");
    els.terminalIdInput = document.getElementById("inventoryTerminalIdInput");
    els.terminalNameInput = document.getElementById("inventoryTerminalNameInput");
    els.startSessionBtn = document.getElementById("inventoryStartSessionBtn");
    els.retryBtn = document.getElementById("inventoryRetryBtn");

    els.sessionActor = document.getElementById("inventorySessionActor");
    els.sessionCode = document.getElementById("inventorySessionCode");
    els.sessionTerminal = document.getElementById("inventorySessionTerminal");
    els.sessionLogin = document.getElementById("inventorySessionLogin");
    els.sessionHeartbeat = document.getElementById("inventorySessionHeartbeat");
    els.endSessionBtn = document.getElementById("inventoryEndSessionBtn");
  }

  function bindEvents() {
    if (els.loginEmailInput) {
      els.loginEmailInput.addEventListener("input", onLoginEmailChanged);
      els.loginEmailInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          onVerifyPinClick();
        }
      });
    }
    if (els.verifyPinBtn) {
      els.verifyPinBtn.addEventListener("click", onVerifyPinClick);
    }
    if (els.pinInput) {
      els.pinInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          onVerifyPinClick();
        }
      });
    }
    if (els.startSessionBtn) {
      els.startSessionBtn.addEventListener("click", onStartSessionClick);
    }
    if (els.retryBtn) {
      els.retryBtn.addEventListener("click", bootstrap);
    }
    if (els.endSessionBtn) {
      els.endSessionBtn.addEventListener("click", onEndSessionClick);
    }
  }

  function applyApiConfig() {
    const cfg = getConfig();
    global.POSApi.setConfig({
      baseUrl: cfg.apiBaseUrl,
      debug: cfg.apiDebug !== false,
      timeoutMs: cfg.apiTimeoutMs || 15000,
      endpoints: {
        authMe: cfg.authMeEndpoint || "/pos/auth/me",
        pinVerify: cfg.pinVerifyEndpoint || "/pos/auth/pin/verify",
        sessionStart: cfg.sessionStartEndpoint || "/pos/auth/session/start",
        heartbeat: cfg.heartbeatEndpoint || "/pos/auth/heartbeat",
        sessionEnd: cfg.sessionEndEndpoint || "/pos/auth/session/end",
        products: cfg.productsEndpoint || "/pos/products",
        clearCartOverride: cfg.clearCartOverrideEndpoint || "/pos/override/clear-cart/authorize",
        checkoutComplete: cfg.checkoutCompleteEndpoint || "/pos/checkout/complete"
      }
    });
  }

  function applyTerminalDefaults() {
    const defaults = getConfig().terminalDefaults || {};
    if (els.terminalIdInput) {
      els.terminalIdInput.value = trim(defaults.terminalId) || "INV-TERM-001";
    }
    if (els.terminalNameInput) {
      els.terminalNameInput.value = trim(defaults.terminalName) || "Inventory Console";
    }
  }

  async function bootstrap() {
    clearHeartbeatTimer();
    state.detectedCreatorEmail = "";
    state.actorEmail = "";
    state.profile = null;
    state.permissions = null;
    state.authPayload = null;
    state.session = null;
    state.pinVerified = false;
    state.pinVerifiedEmail = "";
    state.heartbeatText = "Not started";

    setBusy(true);
    showGate();
    setGateState("Ready To Start", "Enter a POS admin email and PIN, then start the inventory session.", "info");
    renderIdentity();
    renderSessionBar();

    try {
      const emailInfo = await global.POSAuth.getCurrentUserEmail();
      if (emailInfo && emailInfo.ok && emailInfo.email) {
        state.detectedCreatorEmail = normalizeEmail(emailInfo.email);
        if (els.loginEmailInput && !trim(els.loginEmailInput.value)) {
          els.loginEmailInput.value = state.detectedCreatorEmail;
        }
      }

      setGateState(
        "Ready To Start",
        "Use a POS admin email and PIN. Cashier accounts are blocked from inventory access.",
        "success"
      );
      updatePinState("PIN not verified", "muted");
      render();
    } catch (error) {
      console.error("Inventory auth bootstrap failed:", error);
      setFatalError(error && error.message ? error.message : String(error));
      return;
    } finally {
      setBusy(false);
      render();
    }
  }

  async function onVerifyPinClick() {
    if (state.isBusy) return;

    const email = getEnteredEmail();
    const pin = trim(els.pinInput && els.pinInput.value);

    if (!email) {
      setGateMessage("Enter a POS user email before verifying PIN.", "error");
      return;
    }

    if (!pin) {
      setGateMessage("Enter your POS PIN before verifying.", "error");
      updatePinState("PIN required", "error");
      return;
    }

    setBusy(true);
    setGateMessage("Verifying PIN...", "info");
    updatePinState("Verifying PIN...", "info");
    render();

    try {
      const authRes = await global.POSAuth.authenticateCurrentUser(email);
      if (!authRes || !authRes.ok) {
        state.actorEmail = email;
        state.profile = null;
        state.permissions = null;
        state.authPayload = null;
        state.pinVerified = false;
        state.pinVerifiedEmail = "";
        setGateMessage(toErrorMessage(authRes) || "That POS user could not be authenticated.", "error");
        updatePinState("PIN not verified", "error");
        render();
        return;
      }

      const authData = isPlainObject(authRes.data) ? authRes.data : {};
      state.actorEmail = email;
      state.authPayload = authData;
      state.profile = isPlainObject(authData.profile) ? authData.profile : authData;
      state.permissions = isPlainObject(authData.permissions) ? authData.permissions : {};

      if (!isAdminUser()) {
        state.pinVerified = false;
        state.pinVerifiedEmail = "";
        setGateMessage("Only users with the ADMIN role are allowed to access the inventory widget.", "error");
        updatePinState("Admin only", "error");
        render();
        return;
      }

      if (state.permissions && state.permissions.can_start_session === false) {
        state.pinVerified = false;
        state.pinVerifiedEmail = "";
        setGateMessage("This admin account is authenticated, but not allowed to start inventory sessions.", "error");
        updatePinState("PIN not verified", "error");
        render();
        return;
      }

      const pinRes = await global.POSAuth.verifyCurrentUserPin({
        email: email,
        pin: pin
      });

      if (!pinRes || !pinRes.ok) {
        state.pinVerified = false;
        state.pinVerifiedEmail = "";
        setGateMessage(toErrorMessage(pinRes) || "PIN verification failed.", "error");
        updatePinState("PIN not verified", "error");
        return;
      }

      state.pinVerified = true;
      state.pinVerifiedEmail = email;
      setGateMessage("PIN verified. You can start your inventory session now.", "success");
      updatePinState("PIN verified", "success");
      if (els.pinInput) els.pinInput.value = "";

      const existingSession = extractExistingSession(state.authPayload);
      if (existingSession && existingSession.session_id) {
        await activateSession(existingSession, true);
      }
    } catch (error) {
      console.error("Inventory PIN verification failed:", error);
      state.pinVerified = false;
      state.pinVerifiedEmail = "";
      setGateMessage(error && error.message ? error.message : String(error), "error");
      updatePinState("PIN not verified", "error");
    } finally {
      setBusy(false);
      render();
    }
  }

  async function onStartSessionClick() {
    if (state.isBusy) return;

    const cfg = getConfig();
    if (cfg.requirePinVerification !== false) {
      const enteredEmail = getEnteredEmail();
      const verifiedForCurrentUser = state.pinVerified && normalizeEmail(state.pinVerifiedEmail) === enteredEmail;
      if (!verifiedForCurrentUser) {
        setGateMessage("Verify your PIN before starting the inventory session.", "error");
        updatePinState("PIN not verified", "error");
        render();
        return;
      }
    }

    const terminalId = trim(els.terminalIdInput && els.terminalIdInput.value);
    const terminalName = trim(els.terminalNameInput && els.terminalNameInput.value);

    if (!terminalId || !terminalName) {
      setGateMessage("Terminal ID and Terminal Name are required.", "error");
      render();
      return;
    }

    setBusy(true);
    setGateMessage("Starting inventory session...", "info");
    render();

    try {
      state.actorEmail = getEnteredEmail();
      const startRes = await global.POSAuth.startCurrentSession({
        actorEmail: state.actorEmail,
        targetCashierEmail: state.actorEmail,
        terminalId: terminalId,
        terminalName: terminalName,
        startMethod: (cfg.defaultStartMethod || "SELF_LOGIN"),
        deviceInfo: getDeviceInfo()
      });

      if (!startRes || !startRes.ok) {
        setGateMessage(toErrorMessage(startRes) || "Inventory session start failed.", "error");
        return;
      }

      const session = startRes.session || global.POSAuth.extractSessionFromStart(startRes);
      if (!session || !session.session_id) {
        setGateMessage("The backend started a session, but no usable session_id was returned.", "error");
        return;
      }

      await activateSession(session, false);
    } catch (error) {
      console.error("Inventory session start failed:", error);
      setGateMessage(error && error.message ? error.message : String(error), "error");
    } finally {
      setBusy(false);
      render();
    }
  }

  async function activateSession(session, isRecoveredSession) {
    state.session = normalizeSession(session);
    state.heartbeatText = "Starting...";
    renderSessionBar();
    hideGate();
    showPage();

    try {
      await ensureInventoryAppStarted(isRecoveredSession);
      setGateMessage(isRecoveredSession ? "Recovered active session." : "Inventory session started.", "success");
      startHeartbeatTimer();
      await sendHeartbeatOnce();
    } catch (error) {
      console.error("Inventory app bootstrap failed after session start:", error);
      showGate();
      hidePage();
      setFatalError(
        "Inventory session started, but the widget failed to load products. " +
        (error && error.message ? error.message : String(error))
      );
    }
  }

  async function ensureInventoryAppStarted(isRecoveredSession) {
    if (!global.InventoryWidgetApp || typeof global.InventoryWidgetApp.bootstrap !== "function") {
      throw new Error("Inventory widget app bootstrap function is missing.");
    }

    if (isRecoveredSession && typeof global.InventoryWidgetApp.refresh === "function") {
      await global.InventoryWidgetApp.bootstrap();
      return;
    }

    await global.InventoryWidgetApp.bootstrap();
  }

  async function onEndSessionClick() {
    if (state.isBusy || !state.session || !state.session.session_id) return;

    const cfg = getConfig();
    if (cfg.confirmBeforeEndSession !== false) {
      const confirmed = global.confirm("End the current inventory session?");
      if (!confirmed) return;
    }

    setBusy(true);
    if (els.sessionHeartbeat) {
      els.sessionHeartbeat.textContent = "Ending session...";
    }

    try {
      const endRes = await global.POSAuth.endCurrentSession({
        actorEmail: state.actorEmail,
        sessionId: state.session.session_id,
        endMethod: cfg.defaultEndMethod || "USER_LOGOUT",
        notes: "Inventory widget logout"
      });

      if (!endRes || !endRes.ok) {
        setGateMessage(toErrorMessage(endRes) || "Failed to end the inventory session.", "error");
        return;
      }

      clearHeartbeatTimer();
      state.session = null;
      state.pinVerified = false;
      state.pinVerifiedEmail = "";
      state.heartbeatText = "Not started";
      showGate();
      hidePage();
      renderSessionBar();
      setGateState("Session Ended", "Your inventory session has been closed. Verify PIN to start again.", "success");
      updatePinState("PIN not verified", "muted");
    } catch (error) {
      console.error("Inventory session end failed:", error);
      setGateMessage(error && error.message ? error.message : String(error), "error");
    } finally {
      setBusy(false);
      render();
    }
  }

  function startHeartbeatTimer() {
    clearHeartbeatTimer();
    const everyMs = Number(getConfig().heartbeatIntervalMs) || 60000;
    state.heartbeatTimer = global.setInterval(function () {
      sendHeartbeatOnce();
    }, everyMs);
  }

  function clearHeartbeatTimer() {
    if (state.heartbeatTimer) {
      global.clearInterval(state.heartbeatTimer);
      state.heartbeatTimer = null;
    }
    state.heartbeatInFlight = false;
  }

  async function sendHeartbeatOnce() {
    if (!state.session || !state.session.session_id || state.heartbeatInFlight) return;

    state.heartbeatInFlight = true;
    state.heartbeatText = "Syncing...";
    renderSessionBar();

    try {
      const hbRes = await global.POSAuth.sendHeartbeat({
        actorEmail: state.actorEmail,
        sessionId: state.session.session_id,
        terminalId: state.session.terminal_id
      });

      if (hbRes && hbRes.ok) {
        state.heartbeatText = "Heartbeat OK";
      } else {
        state.heartbeatText = toErrorMessage(hbRes) || "Heartbeat failed";
      }
    } catch (error) {
      console.error("Inventory heartbeat failed:", error);
      state.heartbeatText = error && error.message ? error.message : String(error);
    } finally {
      state.heartbeatInFlight = false;
      renderSessionBar();
    }
  }

  function render() {
    renderIdentity();
    renderSessionBar();

    const enteredEmail = getEnteredEmail();
    const verifiedForCurrentUser = state.pinVerified && normalizeEmail(state.pinVerifiedEmail) === enteredEmail;
    const canStart = !state.isBusy && !!enteredEmail && (!getConfig().requirePinVerification || verifiedForCurrentUser);

    if (els.verifyPinBtn) {
      els.verifyPinBtn.disabled = state.isBusy || !enteredEmail;
    }
    if (els.loginEmailInput) {
      els.loginEmailInput.disabled = state.isBusy || !!state.session;
    }
    if (els.pinInput) {
      els.pinInput.disabled = state.isBusy || !!state.session;
    }
    if (els.startSessionBtn) {
      els.startSessionBtn.disabled = !canStart || !!state.session;
    }
    if (els.retryBtn) {
      els.retryBtn.disabled = state.isBusy;
    }
    if (els.endSessionBtn) {
      els.endSessionBtn.disabled = state.isBusy || !state.session;
    }
    if (els.terminalIdInput) {
      els.terminalIdInput.disabled = state.isBusy || !!state.session;
    }
    if (els.terminalNameInput) {
      els.terminalNameInput.disabled = state.isBusy || !!state.session;
    }
  }

  function renderIdentity() {
    const profile = state.profile || {};
    if (els.userName) els.userName.textContent = trim(profile.display_name) || "-";
    if (els.userRole) els.userRole.textContent = trim(profile.pos_role) || trim(profile.role) || "-";
    if (els.userEmail) {
      els.userEmail.textContent = state.actorEmail || getEnteredEmail() || state.detectedCreatorEmail || "-";
    }
  }

  function renderSessionBar() {
    if (!els.sessionBar) return;

    if (!state.session || !state.session.session_id) {
      els.sessionBar.hidden = true;
      return;
    }

    els.sessionBar.hidden = false;
    if (els.sessionActor) {
      els.sessionActor.textContent = firstNonEmpty([
        state.session.actual_actor_display_name,
        state.session.cashier_display_name,
        trim(state.profile && state.profile.display_name),
        state.actorEmail,
        "-"
      ]);
    }
    if (els.sessionCode) {
      els.sessionCode.textContent = state.session.session_code || state.session.session_id || "-";
    }
    if (els.sessionTerminal) {
      els.sessionTerminal.textContent = firstNonEmpty([
        state.session.terminal_name,
        state.session.terminal_id,
        "-"
      ]);
    }
    if (els.sessionLogin) {
      els.sessionLogin.textContent = state.session.login_timestamp || "-";
    }
    if (els.sessionHeartbeat) {
      els.sessionHeartbeat.textContent = state.heartbeatText || "Not started";
    }
  }

  function setGateState(title, subtitle, tone) {
    if (els.gateTitle) els.gateTitle.textContent = title || "Inventory Access";
    if (els.gateSubtitle) els.gateSubtitle.textContent = subtitle || "";
    setGateMessage(subtitle || "", tone || "info");
  }

  function setGateMessage(message, tone) {
    if (!els.gateMessage) return;
    els.gateMessage.textContent = trim(message) || "";
    els.gateMessage.className = "gate-message";
    if (tone) els.gateMessage.classList.add("is-" + tone);
  }

  function updatePinState(text, tone) {
    if (!els.pinState) return;
    els.pinState.textContent = text || "PIN not verified";
    els.pinState.className = "gate-pill";
    if (tone) els.pinState.classList.add("is-" + tone);
  }

  function setUnauthorized(message) {
    showGate();
    hidePage();
    setGateState("Unauthorized", message || "You are not allowed to use the inventory widget.", "error");
    updatePinState("PIN not verified", "muted");
    setBusy(false);
    render();
  }

  function setFatalError(message) {
    showGate();
    hidePage();
    setGateState("Inventory Unavailable", message || "The inventory widget could not be initialized.", "error");
    updatePinState("Unavailable", "error");
    setBusy(false);
    render();
  }

  function showGate() {
    if (els.accessGate) els.accessGate.hidden = false;
  }

  function hideGate() {
    if (els.accessGate) els.accessGate.hidden = true;
  }

  function showPage() {
    if (els.page) els.page.classList.remove("is-hidden");
    if (els.menuBtn) els.menuBtn.hidden = false;
  }

  function hidePage() {
    if (els.page) els.page.classList.add("is-hidden");
    if (els.menuBtn) els.menuBtn.hidden = true;
    if (els.menuOverlay) els.menuOverlay.classList.remove("open");
    if (els.sideMenu) els.sideMenu.classList.remove("open");
  }

  function setBusy(value) {
    state.isBusy = !!value;
  }

  function onLoginEmailChanged() {
    const enteredEmail = getEnteredEmail();
    if (normalizeEmail(state.pinVerifiedEmail) !== enteredEmail) {
      state.pinVerified = false;
      state.pinVerifiedEmail = "";
      state.actorEmail = "";
      state.profile = null;
      state.permissions = null;
      state.authPayload = null;
      updatePinState("PIN not verified", "muted");
      render();
    }
  }

  function extractExistingSession(authData) {
    const candidates = [
      authData && authData.active_session,
      authData && authData.activeSession,
      authData && authData.current_session,
      authData && authData.currentSession,
      authData && authData.session
    ];

    for (let i = 0; i < candidates.length; i++) {
      const session = normalizeSession(candidates[i]);
      if (session && session.session_id) {
        return session;
      }
    }

    return null;
  }

  function normalizeSession(candidate) {
    if (!candidate) return null;

    if (global.POSAuth && typeof global.POSAuth.extractSessionFromStart === "function") {
      const extracted = global.POSAuth.extractSessionFromStart({
        ok: true,
        data: { session: candidate }
      });
      if (extracted && extracted.session_id) return extracted;
    }

    if (!isPlainObject(candidate)) return null;

    const sessionId = firstNonEmpty([
      candidate.session_id,
      candidate.record_id,
      candidate.id,
      candidate.ID
    ]);

    if (!sessionId) return null;

    return {
      session_id: String(sessionId),
      session_code: firstNonEmpty([candidate.session_code, candidate.code]),
      terminal_id: firstNonEmpty([candidate.terminal_id]),
      terminal_name: firstNonEmpty([candidate.terminal_name]),
      login_timestamp: firstNonEmpty([candidate.login_timestamp, candidate.started_at, candidate.created_at]),
      cashier_display_name: firstNonEmpty([candidate.cashier_display_name]),
      actual_actor_display_name: firstNonEmpty([candidate.actual_actor_display_name, candidate.actor_display_name]),
      cashier_email: normalizeEmail(firstNonEmpty([candidate.cashier_email])),
      actual_actor_email: normalizeEmail(firstNonEmpty([candidate.actual_actor_email, candidate.actor_email])),
      raw: candidate
    };
  }

  function getConfig() {
    return global.POSWidgetConfig || {};
  }

  function getEnteredEmail() {
    return normalizeEmail(els.loginEmailInput && els.loginEmailInput.value);
  }

  function isAdminUser() {
    const role = trim((state.profile && (state.profile.pos_role || state.profile.role)) || "");
    if (global.POSAuth && typeof global.POSAuth.isAdminRole === "function") {
      return global.POSAuth.isAdminRole(role);
    }
    return role.toUpperCase() === "ADMIN" || role.toUpperCase() === "ADMINISTRATOR";
  }

  function toErrorMessage(result) {
    if (!result) return "Unexpected error";
    if (trim(result.message)) return trim(result.message);
    if (result.error && result.error.details && trim(result.error.details.message)) {
      return trim(result.error.details.message);
    }
    return "Unexpected error";
  }

  function getDeviceInfo() {
    try {
      const ua = global.navigator && global.navigator.userAgent ? global.navigator.userAgent : "Unknown UA";
      const platform = global.navigator && global.navigator.platform ? global.navigator.platform : "Unknown Platform";
      return platform + " | " + ua + " | Inventory Widget";
    } catch (_) {
      return "Inventory Widget";
    }
  }

  function firstNonEmpty(values) {
    for (let i = 0; i < values.length; i++) {
      const value = trim(values[i]);
      if (value) return value;
    }
    return "";
  }

  function normalizeEmail(value) {
    return trim(value).toLowerCase();
  }

  function trim(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function isPlainObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  global.InventorySessionShell = {
    bootstrap: bootstrap,
    endSession: onEndSessionClick
  };
})(typeof window !== "undefined" ? window : globalThis);
