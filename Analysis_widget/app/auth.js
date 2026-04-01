"use strict";

(function (global) {
  const POSAuth = {
    getCurrentUserEmail,
    authenticateCurrentUser,
    verifyCurrentUserPin,
    startCurrentSession,
    sendHeartbeat,
    endCurrentSession,
    extractSessionFromStart,
    normalizePosRole,
    isAdminRole,
    isCashierRole,
    isAdminAssistedSession
  };

  async function getCurrentUserEmail() {
    const fromContext = await readEmailFromWidgetContext();
    if (fromContext) {
      return {
        ok: true,
        email: fromContext,
        source: "widget_context"
      };
    }

    const fallback = normalizeEmail(getConfig().fallbackCurrentUserEmail);
    if (fallback) {
      return {
        ok: true,
        email: fallback,
        source: "config_fallback"
      };
    }

    return {
      ok: false,
      email: "",
      source: "missing",
      message: "Unable to determine current user email from widget context or fallback config"
    };
  }

  async function authenticateCurrentUser(email) {
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail) {
      return localError("ACTOR_EMAIL_REQUIRED", "Current user email is required for auth", {
        field: "email"
      });
    }

    const api = getApi();
    return api.authMe(cleanEmail);
  }

  async function verifyCurrentUserPin(input) {
    const args = isPlainObject(input) ? input : {};
    const cleanEmail = normalizeEmail(args.email || args.actorEmail);
    const pin = trim(args.pin);

    if (!cleanEmail) {
      return localError("ACTOR_EMAIL_REQUIRED", "Email is required for PIN verification", {
        field: "email"
      });
    }

    if (!pin) {
      return localError("PIN_REQUIRED", "PIN is required for verification", {
        field: "pin"
      });
    }

    const api = getApi();
    return api.verifyPin(cleanEmail, pin);
  }

  async function startCurrentSession(input) {
    const args = isPlainObject(input) ? input : {};

    const actorEmail = normalizeEmail(args.actorEmail);
    const targetEmail = normalizeEmail(args.targetCashierEmail || actorEmail);
    const terminalId = trim(args.terminalId);
    const terminalName = trim(args.terminalName);
    const preferredStartMethod = trim(args.startMethod || getConfig().defaultStartMethod || "SELF_LOGIN");
    const deviceInfo = trim(args.deviceInfo);
    const adminAccessReason = trim(args.adminAccessReason);

    if (!actorEmail) {
      return localError("ACTOR_EMAIL_REQUIRED", "actorEmail is required", { field: "actorEmail" });
    }
    if (!terminalId) {
      return localError("TERMINAL_ID_REQUIRED", "terminalId is required", { field: "terminalId" });
    }
    if (!terminalName) {
      return localError("TERMINAL_NAME_REQUIRED", "terminalName is required", { field: "terminalName" });
    }
    if (preferredStartMethod === "ADMIN_SUPPORT_ACCESS" && !adminAccessReason) {
      return localError("ADMIN_REASON_REQUIRED", "adminAccessReason is required for ADMIN_SUPPORT_ACCESS", {
        field: "adminAccessReason"
      });
    }

    const api = getApi();
    const methodCandidates = buildStartMethodCandidates(preferredStartMethod);

    let lastResult = null;

    for (let i = 0; i < methodCandidates.length; i++) {
      const candidateMethod = methodCandidates[i];
      const payload = {
        actor_email: actorEmail,
        target_cashier_email: targetEmail,
        terminal_id: terminalId,
        terminal_name: terminalName,
        start_method: candidateMethod
      };

      if (deviceInfo) payload.device_info = deviceInfo;
      if (adminAccessReason) payload.admin_access_reason = adminAccessReason;

      const result = await api.startSession(payload);
      lastResult = result;

      if (!result || !result.ok) {
        const shouldRetry = i < methodCandidates.length - 1 && isStartMethodRetryableError(result, candidateMethod);
        if (shouldRetry) continue;
        return result;
      }

      const session = extractSessionFromStart(result);
      if (!session || !session.session_id) {
        return localError("SESSION_PARSE_ERROR", "Session was created but response session payload could not be parsed", {
          result
        });
      }

      return Object.assign({}, result, {
        session,
        requested_start_method: preferredStartMethod,
        used_start_method: candidateMethod
      });
    }

    return lastResult || localError("SESSION_START_FAILED", "Failed to start session");
  }

  function buildStartMethodCandidates(preferredStartMethod) {
    const method = trim(preferredStartMethod).toUpperCase();
    const out = [];

    pushUnique(out, method || "SELF_LOGIN");

    // Compatibility fallback: older backend/Creator setups may still only accept POS_START_BUTTON.
    if (method === "SELF_LOGIN") {
      pushUnique(out, "POS_START_BUTTON");
    }

    return out;
  }

  function isStartMethodRetryableError(result, attemptedMethod) {
    const debug = trim(
      result &&
      result.error &&
      result.error.details &&
      result.error.details.response &&
      result.error.details.response.data &&
      result.error.details.response.data.debug
    );

    const message = [
      trim(result && result.message),
      debug
    ].join(" ").toLowerCase();

    // If SELF_LOGIN fails, always try POS_START_BUTTON once for compatibility.
    if (trim(attemptedMethod).toUpperCase() === "SELF_LOGIN") {
      return true;
    }

    return (
      message.includes("session_start_method") ||
      message.includes("invalid column value") ||
      message.includes("start_method")
    );
  }

  function pushUnique(list, value) {
    if (!value) return;
    if (list.indexOf(value) >= 0) return;
    list.push(value);
  }

  async function sendHeartbeat(input) {
    const args = isPlainObject(input) ? input : {};

    const actorEmail = normalizeEmail(args.actorEmail);
    const sessionId = trim(args.sessionId);
    const terminalId = trim(args.terminalId);

    if (!actorEmail) {
      return localError("ACTOR_EMAIL_REQUIRED", "actorEmail is required", { field: "actorEmail" });
    }
    if (!sessionId) {
      return localError("SESSION_ID_REQUIRED", "sessionId is required", { field: "sessionId" });
    }

    const payload = {
      actor_email: actorEmail,
      session_id: sessionId
    };
    if (terminalId) payload.terminal_id = terminalId;

    const api = getApi();
    return api.heartbeat(payload);
  }

  async function endCurrentSession(input) {
    const args = isPlainObject(input) ? input : {};

    const actorEmail = normalizeEmail(args.actorEmail);
    const sessionId = trim(args.sessionId);
    const endMethod = trim(args.endMethod || getConfig().defaultEndMethod);
    const notes = trim(args.notes);

    if (!actorEmail) {
      return localError("ACTOR_EMAIL_REQUIRED", "actorEmail is required", { field: "actorEmail" });
    }
    if (!sessionId) {
      return localError("SESSION_ID_REQUIRED", "sessionId is required", { field: "sessionId" });
    }

    const payload = {
      actor_email: actorEmail,
      session_id: sessionId
    };

    if (endMethod) payload.end_method = endMethod;
    if (notes) payload.notes = notes;

    const api = getApi();
    return api.endSession(payload);
  }

  function extractSessionFromStart(result) {
    if (!result || !result.ok || !result.data) return null;

    const root = result.data;
    const data = isPlainObject(root.session)
      ? root.session
      : isPlainObject(root.data)
        ? root.data
        : root;

    if (!isPlainObject(data)) return null;

    const sessionId = firstNonEmpty([
      data.session_id,
      data.id,
      data.record_id,
      data.ID
    ]);

    if (!sessionId) return null;

    return {
      session_id: String(sessionId),
      session_code: firstNonEmpty([data.session_code, data.code]) || "",
      terminal_id: firstNonEmpty([data.terminal_id]) || "",
      terminal_name: firstNonEmpty([data.terminal_name]) || "",
      login_timestamp: firstNonEmpty([data.login_timestamp, data.started_at, data.created_at]) || "",
      cashier_display_name: firstNonEmpty([data.cashier_display_name, data.target_cashier_display_name]) || "",
      actual_actor_display_name: firstNonEmpty([data.actual_actor_display_name, data.actor_display_name]) || "",
      cashier_email: normalizeEmail(firstNonEmpty([data.cashier_email, data.target_cashier_email])),
      actual_actor_email: normalizeEmail(firstNonEmpty([data.actual_actor_email, data.actor_email])),
      is_admin_assisted_access: toBooleanFlexible(data.is_admin_assisted_access),
      session_start_method: firstNonEmpty([data.session_start_method, data.start_method]) || "",
      admin_access_reason: firstNonEmpty([data.admin_access_reason]) || "",
      raw: data
    };
  }

  function normalizePosRole(value) {
    const role = trim(value).toUpperCase();
    if (role === "ADMINISTRATOR") return "ADMIN";
    return role;
  }

  function isAdminRole(value) {
    return normalizePosRole(value) === "ADMIN";
  }

  function isCashierRole(value) {
    return normalizePosRole(value) === "CASHIER";
  }

  function isAdminAssistedSession(session) {
    if (!isPlainObject(session)) return false;
    if (toBooleanFlexible(session.is_admin_assisted_access)) return true;
    return trim(session.session_start_method).toUpperCase() === "ADMIN_SUPPORT_ACCESS";
  }

  async function readEmailFromWidgetContext() {
    const syncCandidates = [
      global.__POS_CURRENT_USER_EMAIL,
      global.currentUserEmail,
      global.ZOHO && global.ZOHO.CURRENT_USER && global.ZOHO.CURRENT_USER.email,
      global.ZOHO && global.ZOHO.CURRENTUSER && global.ZOHO.CURRENTUSER.email,
      global.ZOHO && global.ZOHO.creator && global.ZOHO.creator.currentUser && global.ZOHO.creator.currentUser.email,
      global.ZOHO && global.ZOHO.Creator && global.ZOHO.Creator.currentUser && global.ZOHO.Creator.currentUser.email
    ];

    for (let i = 0; i < syncCandidates.length; i++) {
      const email = normalizeEmail(syncCandidates[i]);
      if (email) return email;
    }

    try {
      await ensureCreatorWidgetSdkReady();
      const util = global.ZOHO && global.ZOHO.CREATOR && global.ZOHO.CREATOR.UTIL;
      if (util && typeof util.getInitParams === "function") {
        const params = await util.getInitParams();
        const asyncCandidates = [
          params && params.loginUser,
          params && params.login_user,
          params && params.loginuser,
          params && params.LOGIN_USER,
          params && params.userEmail,
          params && params.user_email,
          params && params.email,
          params && params.currentUserEmail,
          params && params.current_user_email,
          params && params.loggedInUser,
          params && params.logged_in_user,
          params && params.user && params.user.email,
          params && params.currentUser && params.currentUser.email
        ];

        for (let i = 0; i < asyncCandidates.length; i++) {
          const email = normalizeEmail(asyncCandidates[i]);
          if (email) return email;
        }
      }
    } catch (_) {
      // Non-fatal: fallback email path remains available.
    }

    return "";
  }

  async function ensureCreatorWidgetSdkReady() {
    const creator = global.ZOHO && global.ZOHO.CREATOR;
    if (!creator || typeof creator.init !== "function") {
      return;
    }

    if (global.__creatorWidgetInitPromise) {
      await global.__creatorWidgetInitPromise;
      return;
    }

    global.__creatorWidgetInitPromise = Promise.resolve()
      .then(function () {
        return creator.init();
      })
      .catch(function (error) {
        global.__creatorWidgetInitPromise = null;
        throw error;
      });

    await global.__creatorWidgetInitPromise;
  }

  function getApi() {
    if (!global.POSApi) {
      throw new Error("POSApi is not loaded. Ensure api.js is loaded before auth.js/app.js");
    }
    return global.POSApi;
  }

  function getConfig() {
    return global.POSWidgetConfig || {};
  }

  function localError(code, message, details) {
    return Promise.resolve({
      ok: false,
      status: 0,
      code: code || "LOCAL_ERROR",
      message: message || "Local error",
      data: null,
      error: {
        type: "local_error",
        details: details || null
      },
      raw: null
    });
  }

  function firstNonEmpty(values) {
    for (let i = 0; i < values.length; i++) {
      const v = trim(values[i]);
      if (v) return v;
    }
    return "";
  }

  function normalizeEmail(value) {
    const v = trim(value).toLowerCase();
    return v;
  }

  function toBooleanFlexible(value) {
    if (value === true) return true;
    if (value === false || value == null) return false;
    const text = String(value).trim().toLowerCase();
    return text === "true" || text === "1" || text === "yes" || text === "choice 1" || text === "checked";
  }

  function trim(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function isPlainObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  global.POSAuth = POSAuth;
})(typeof window !== "undefined" ? window : globalThis);
