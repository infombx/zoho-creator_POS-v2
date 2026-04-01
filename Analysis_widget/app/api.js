/* =========================================================
   POS Widget API Client (api.js)
   Step 2.1 - Frontend API contract for auth/session endpoints

   Exposes: window.POSApi
   Endpoints:
   - GET  /pos/auth/me
   - POST /pos/auth/pin/verify
   - POST /pos/auth/session/start
   - POST /pos/auth/heartbeat
   - POST /pos/auth/session/end
   - GET  /pos/products
========================================================= */

(function (global) {
  "use strict";

  const POSApi = {};

  // =========================
  // Config (EDIT THIS BASE URL)
  // =========================
  POSApi.config = {
    // Local browser-safe default. Run `node dev-proxy.js` to forward to Catalyst.
    // In production set this to your Catalyst API Gateway base URL.
    baseUrl: "http://localhost:8787",

    debug: true,
    timeoutMs: 15000,

    endpoints: {
      authMe: "/pos/auth/me",
      pinVerify: "/pos/auth/pin/verify",
      sessionStart: "/pos/auth/session/start",
      heartbeat: "/pos/auth/heartbeat",
      sessionEnd: "/pos/auth/session/end",
      products: "/pos/products",
      clearCartOverride: "/pos/override/clear-cart/authorize",
      checkoutComplete: "/pos/checkout/complete"
    }
  };

  // Allow runtime config override if needed
  POSApi.setConfig = function setConfig(partial) {
    if (!isPlainObject(partial)) return POSApi.config;
    POSApi.config = deepMerge(POSApi.config, partial);
    return POSApi.config;
  };

  // =========================
  // Public API (what UI should call)
  // =========================

  /**
   * GET /pos/auth/me?email=...
   * @param {string} email
   * @returns {Promise<NormalizedApiResult>}
   */
  POSApi.authMe = async function authMe(email) {
    const cleanEmail = normalizeEmail(email);

    if (!cleanEmail) {
      return localValidationError("VALIDATION_ERROR", "Email is required for authMe()", {
        field: "email"
      });
    }

    return request("GET", POSApi.config.endpoints.authMe, {
      query: { email: cleanEmail },
      debugLabel: "authMe"
    });
  };

  /**
   * POST /pos/auth/pin/verify
   * @param {string} email
   * @param {string} pin
   * @returns {Promise<NormalizedApiResult>}
   */
  POSApi.verifyPin = async function verifyPin(email, pin) {
    const cleanEmail = normalizeEmail(email);
    const cleanPin = trimString(pin);

    if (!cleanEmail) {
      return localValidationError("VALIDATION_ERROR", "Email is required for verifyPin()", {
        field: "email"
      });
    }

    if (!cleanPin) {
      return localValidationError("VALIDATION_ERROR", "PIN is required for verifyPin()", {
        field: "pin"
      });
    }

    return request("POST", POSApi.config.endpoints.pinVerify, {
      body: {
        email: cleanEmail,
        actor_email: cleanEmail,
        pin: cleanPin
      },
      debugLabel: "verifyPin",
      simpleCorsPost: true
    });
  };

  /**
   * POST /pos/override/clear-cart/authorize
   * @param {object} payload
   * @returns {Promise<NormalizedApiResult>}
   *
   * Expected payload:
   * {
   *   qr_value,
   *   action: "CLEAR_CART",
   *   session_id?,
   *   session_code?,
   *   cashier_email?,
   *   actor_email?,
   *   terminal_id?,
   *   terminal_name?
   * }
   */
  POSApi.authorizeClearCartOverride = async function authorizeClearCartOverride(payload) {
    if (!isPlainObject(payload)) {
      return localValidationError("VALIDATION_ERROR", "authorizeClearCartOverride payload must be an object", {
        field: "payload"
      });
    }

    const qrValue = trimString(payload.qr_value || payload.admin_qr_value || payload.qrValue);

    if (!qrValue) {
      return localValidationError("VALIDATION_ERROR", "Admin QR value is required", {
        field: "qr_value"
      });
    }

    const body = cleanPayload({
      qr_value: qrValue,
      action: trimString(payload.action) || "CLEAR_CART",
      session_id: trimString(payload.session_id),
      session_code: trimString(payload.session_code),
      cashier_email: normalizeEmail(payload.cashier_email),
      actor_email: normalizeEmail(payload.actor_email),
      terminal_id: trimString(payload.terminal_id),
      terminal_name: trimString(payload.terminal_name)
    });

    return request("POST", POSApi.config.endpoints.clearCartOverride, {
      body,
      debugLabel: "clearCartOverride",
      simpleCorsPost: true
    });
  };

  /**
   * POST /pos/checkout/complete
   * @param {object} payload
   * @returns {Promise<NormalizedApiResult>}
   *
   * Expected payload (minimum):
   * {
   *   session_id,
   *   session_code,
   *   payment_method, // CASH | CARD
   *   grand_total,
   *   lines: []
   * }
   */
  POSApi.completeCheckout = async function completeCheckout(payload) {
    if (!isPlainObject(payload)) {
      return localValidationError("VALIDATION_ERROR", "completeCheckout payload must be an object", {
        field: "payload"
      });
    }

    const lines = Array.isArray(payload.lines) ? payload.lines : [];
    const body = cleanPayload(Object.assign({}, payload, { lines: lines }));

    const missing = [];
    if (!trimString(body.session_id)) missing.push("session_id");
    if (!trimString(body.session_code)) missing.push("session_code");
    if (!trimString(body.payment_method)) missing.push("payment_method");
    if (!Number.isFinite(Number(body.grand_total))) missing.push("grand_total");
    if (!lines.length) missing.push("lines");

    if (missing.length) {
      return localValidationError(
        "VALIDATION_ERROR",
        "Missing required fields for completeCheckout(): " + missing.join(", "),
        { missing }
      );
    }

    return request("POST", POSApi.config.endpoints.checkoutComplete, {
      body,
      debugLabel: "checkoutComplete",
      simpleCorsPost: true
    });
  };

  /**
   * POST /pos/auth/session/start
   * @param {object} payload
   * @returns {Promise<NormalizedApiResult>}
   *
   * Expected payload (minimum):
   * {
   *   actor_email,
   *   target_cashier_email,
   *   terminal_id,
   *   terminal_name,
   *   start_method,          // use POS_START_BUTTON or ADMIN_SUPPORT_ACCESS
   *   device_info?,            // optional but recommended
   *   admin_access_reason?     // optional depending on method
   * }
   */
  POSApi.startSession = async function startSession(payload) {
    if (!isPlainObject(payload)) {
      return localValidationError("VALIDATION_ERROR", "startSession payload must be an object", {
        field: "payload"
      });
    }

    const body = cleanPayload({
      actor_email: normalizeEmail(payload.actor_email),
      target_cashier_email: normalizeEmail(payload.target_cashier_email),
      terminal_id: trimString(payload.terminal_id),
      terminal_name: trimString(payload.terminal_name),
      device_info: trimString(payload.device_info) || getDefaultDeviceInfo(),
      start_method: trimString(payload.start_method) || "POS_START_BUTTON",
      admin_access_reason: trimString(payload.admin_access_reason),
      notes: trimString(payload.notes) // optional; backend can ignore if unsupported
    });

    const missing = [];
    if (!body.actor_email) missing.push("actor_email");
    if (!body.target_cashier_email) missing.push("target_cashier_email");
    if (!body.terminal_id) missing.push("terminal_id");
    if (!body.terminal_name) missing.push("terminal_name");
    if (!body.start_method) missing.push("start_method");

    if (missing.length) {
      return localValidationError(
        "VALIDATION_ERROR",
        "Missing required fields for startSession(): " + missing.join(", "),
        { missing }
      );
    }

    return request("POST", POSApi.config.endpoints.sessionStart, {
      body,
      debugLabel: "startSession",
      simpleCorsPost: true
    });
  };

  /**
   * POST /pos/auth/heartbeat
   * @param {object} payload
   * @returns {Promise<NormalizedApiResult>}
   *
   * Expected payload:
   * {
   *   actor_email,
   *   session_id,
   *   terminal_id? // optional/recommended
   * }
   */
  POSApi.heartbeat = async function heartbeat(payload) {
    if (!isPlainObject(payload)) {
      return localValidationError("VALIDATION_ERROR", "heartbeat payload must be an object", {
        field: "payload"
      });
    }

    const body = cleanPayload({
      actor_email: normalizeEmail(payload.actor_email),
      session_id: trimString(payload.session_id),
      terminal_id: trimString(payload.terminal_id)
    });

    const missing = [];
    if (!body.actor_email) missing.push("actor_email");
    if (!body.session_id) missing.push("session_id");

    if (missing.length) {
      return localValidationError(
        "VALIDATION_ERROR",
        "Missing required fields for heartbeat(): " + missing.join(", "),
        { missing }
      );
    }

    return request("POST", POSApi.config.endpoints.heartbeat, {
      body,
      debugLabel: "heartbeat",
      simpleCorsPost: true
    });
  };

  /**
   * POST /pos/auth/session/end
   * @param {object} payload
   * @returns {Promise<NormalizedApiResult>}
   *
   * Expected payload:
   * {
   *   actor_email,
   *   session_id,
   *   end_method?, // optional
   *   notes?       // optional
   * }
   */
  POSApi.endSession = async function endSession(payload) {
    if (!isPlainObject(payload)) {
      return localValidationError("VALIDATION_ERROR", "endSession payload must be an object", {
        field: "payload"
      });
    }

    const body = cleanPayload({
      actor_email: normalizeEmail(payload.actor_email),
      session_id: trimString(payload.session_id),
      end_method: trimString(payload.end_method),
      notes: trimString(payload.notes)
    });

    const missing = [];
    if (!body.actor_email) missing.push("actor_email");
    if (!body.session_id) missing.push("session_id");

    if (missing.length) {
      return localValidationError(
        "VALIDATION_ERROR",
        "Missing required fields for endSession(): " + missing.join(", "),
        { missing }
      );
    }

    return request("POST", POSApi.config.endpoints.sessionEnd, {
      body,
      debugLabel: "endSession",
      simpleCorsPost: true
    });
  };

  /**
   * GET /pos/products
   * Retrieves product catalog from Creator read model (All_Products report).
   *
   * @param {object} [options]
   * @param {string} [options.report] report name; defaults to All_Products
   * @param {boolean} [options.includeDeleted] include Is_Deleted rows
   * @param {string} [options.query] optional backend-side search query
   * @param {number} [options.page]
   * @param {number} [options.limit]
   * @returns {Promise<NormalizedApiResult>}
   */
  POSApi.getProducts = async function getProducts(options) {
    const opts = isPlainObject(options) ? options : {};

    const query = cleanPayload({
      report: trimString(opts.report) || "All_Products",
      include_deleted: opts.includeDeleted === true ? "true" : "false",
      q: trimString(opts.query),
      page: Number.isFinite(opts.page) ? String(opts.page) : undefined,
      limit: Number.isFinite(opts.limit) ? String(opts.limit) : undefined
    });

    // Compatibility: try configured endpoint first, then common aliases if backend returns 404.
    const endpointCandidates = uniqueStringList([
      POSApi.config && POSApi.config.endpoints && POSApi.config.endpoints.products,
      "/pos/products",
      "/pos/catalog/products"
    ]);

    let lastResult = null;

    for (let i = 0; i < endpointCandidates.length; i++) {
      const endpoint = endpointCandidates[i];
      const result = await request("GET", endpoint, {
        query,
        debugLabel: "getProducts"
      });

      lastResult = result;
      const is404 = result && !result.ok && Number(result.status) === 404;
      if (is404 && i < endpointCandidates.length - 1) continue;
      return result;
    }

    return lastResult || normalizeResult({
      ok: false,
      status: 0,
      code: "PRODUCTS_ENDPOINT_MISSING",
      message: "Could not resolve a valid products endpoint",
      data: null,
      error: { type: "config_error" },
      raw: null
    });
  };

  // =========================
  // Core Request Layer
  // =========================

  /**
   * @typedef {Object} NormalizedApiResult
   * @property {boolean} ok
   * @property {number} status
   * @property {string|null} code
   * @property {string} message
   * @property {any|null} data
   * @property {{type:string, details?:any}|null} error
   * @property {any|null} raw
   */

  async function request(method, path, options) {
    const opts = options || {};
    const cfg = POSApi.config;
    const url = buildUrl(cfg.baseUrl, path, method === "GET" ? opts.query : null);
    const timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : cfg.timeoutMs;

    const headers = Object.assign({}, opts.headers || {});
    const fetchOptions = {
      method,
      headers
    };

    if (method !== "GET") {
      // CORS hardening for iframe runtimes:
      // when simpleCorsPost=true, remove custom headers and let the browser
      // send a safelisted body type without triggering preflight.
      if (opts.simpleCorsPost) {
        Object.keys(headers).forEach(function (headerName) {
          delete headers[headerName];
        });
        fetchOptions.body = JSON.stringify(isPlainObject(opts.body) ? opts.body : {});
      } else {
        headers["Content-Type"] = "application/json";
        fetchOptions.body = JSON.stringify(isPlainObject(opts.body) ? opts.body : {});
      }
    }

    // Abort timeout
    let controller = null;
    let timeoutId = null;
    if (typeof AbortController !== "undefined") {
      controller = new AbortController();
      fetchOptions.signal = controller.signal;
      timeoutId = setTimeout(function () {
        controller.abort();
      }, timeoutMs);
    }

    debugLog("REQ", {
      label: opts.debugLabel || "",
      method,
      url,
      headers,
      body: method === "GET" ? undefined : redactSensitive(opts.body)
    });

    let response;
    let responseText = "";
    let parsed = null;

    try {
      response = await fetch(url, fetchOptions);
      responseText = await response.text();

      const parsedResult = safeJsonParse(responseText);
      parsed = parsedResult.ok ? parsedResult.value : null;

      if (!parsedResult.ok && responseText && responseText.trim()) {
        // Non-JSON body (e.g., HTML error from gateway/proxy)
        const nonJsonResult = normalizeResult({
          ok: false,
          status: response.status,
          code: "NON_JSON_RESPONSE",
          message: "Backend returned a non-JSON response",
          data: null,
          error: {
            type: "parse_error",
            details: {
              reason: parsedResult.error && parsedResult.error.message,
              rawTextPreview: responseText.slice(0, 400)
            }
          },
          raw: responseText
        });

        debugLog("RES_ERR", nonJsonResult);
        return nonJsonResult;
      }

      // JSON or empty response
      const normalized = normalizeHttpAndBusinessResponse(response, parsed, responseText);
      debugLog(normalized.ok ? "RES_OK" : "RES_ERR", normalized);
      return normalized;
    } catch (err) {
      const isAbort = err && (err.name === "AbortError" || /aborted/i.test(String(err.message || "")));
      const networkResult = normalizeResult({
        ok: false,
        status: 0,
        code: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
        message: isAbort
          ? "Request timed out while contacting POS backend"
          : "Unable to reach POS backend",
        data: null,
        error: {
          type: isAbort ? "timeout_error" : "network_error",
          details: serializeError(err)
        },
        raw: null
      });

      debugLog("RES_ERR", networkResult);
      return networkResult;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  function normalizeHttpAndBusinessResponse(response, parsed, responseText) {
    const status = response && typeof response.status === "number" ? response.status : 0;
    const httpOk = !!(response && response.ok);

    // Empty body
    if (!responseText || !responseText.trim()) {
      if (httpOk) {
        return normalizeResult({
          ok: true,
          status,
          code: null,
          message: "Request successful (empty response body)",
          data: null,
          error: null,
          raw: null
        });
      }

      return normalizeResult({
        ok: false,
        status,
        code: "HTTP_ERROR",
        message: "HTTP error with empty response body",
        data: null,
        error: { type: "http_error" },
        raw: null
      });
    }

    // If JSON body is not an object (rare but possible)
    if (!isPlainObject(parsed)) {
      if (httpOk) {
        return normalizeResult({
          ok: true,
          status,
          code: null,
          message: "Request successful",
          data: parsed,
          error: null,
          raw: parsed
        });
      }

      return normalizeResult({
        ok: false,
        status,
        code: "HTTP_ERROR",
        message: "HTTP error",
        data: null,
        error: { type: "http_error", details: parsed },
        raw: parsed
      });
    }

    const backendSuccess = deriveBackendSuccess(parsed, httpOk);
    const code = pickCode(parsed, httpOk);
    const message = pickMessage(parsed, httpOk, backendSuccess);
    const data = extractData(parsed);

    // HTTP failed regardless of payload
    if (!httpOk) {
      return normalizeResult({
        ok: false,
        status,
        code: code || "HTTP_ERROR",
        message,
        data: null,
        error: {
          type: "http_error",
          details: {
            response: parsed
          }
        },
        raw: parsed
      });
    }

    // HTTP success but business failure (e.g. success:false, AUTH_FAILED, etc.)
    if (!backendSuccess) {
      return normalizeResult({
        ok: false,
        status,
        code: code || "API_ERROR",
        message,
        data: data,
        error: {
          type: "api_error",
          details: {
            response: parsed
          }
        },
        raw: parsed
      });
    }

    // Success
    return normalizeResult({
      ok: true,
      status,
      code: code,
      message,
      data,
      error: null,
      raw: parsed
    });
  }

  // =========================
  // Response Normalization Helpers
  // =========================

  function deriveBackendSuccess(parsed, fallbackHttpOk) {
    if (!isPlainObject(parsed)) return !!fallbackHttpOk;

    // Explicit success flag wins
    if (typeof parsed.success === "boolean") return parsed.success;
    if (typeof parsed.ok === "boolean") return parsed.ok;

    // Creator-like response inside debug/raw payload sometimes includes code 3000 for success
    // But your backend business response codes are also present (AUTH_OK, SESSION_STARTED, etc.)
    // We infer from known error patterns if success flag is absent.
    const code = String(parsed.code || "").toUpperCase();
    if (code) {
      if (
        code.includes("ERROR") ||
        code.includes("FAIL") ||
        code.includes("INVALID") ||
        code.includes("UNAUTHORIZED") ||
        code.includes("FORBIDDEN") ||
        code.includes("DENIED") ||
        code.includes("NOT_FOUND")
      ) {
        return false;
      }
    }

    // Fallback to HTTP result
    return !!fallbackHttpOk;
  }

  function pickCode(parsed, httpOk) {
    if (isPlainObject(parsed)) {
      if (typeof parsed.code === "string" && parsed.code.trim()) return parsed.code.trim();
      if (typeof parsed.status_code === "string" && parsed.status_code.trim()) return parsed.status_code.trim();
      if (typeof parsed.statusCode === "string" && parsed.statusCode.trim()) return parsed.statusCode.trim();
    }
    return httpOk ? null : "HTTP_ERROR";
  }

  function pickMessage(parsed, httpOk, success) {
    if (isPlainObject(parsed)) {
      const candidates = [
        parsed.message,
        parsed.msg,
        parsed.error_message,
        parsed.errorMessage,
        parsed.details
      ];

      for (let i = 0; i < candidates.length; i++) {
        const t = trimString(candidates[i]);
        if (t) return t;
      }

      // Sometimes Creator payloads include errors array
      if (Array.isArray(parsed.error) && parsed.error.length) {
        const first = parsed.error[0];
        if (first) {
          if (typeof first === "string") return first;
          if (isPlainObject(first)) {
            const t = trimString(first.message || first.msg || first.code);
            if (t) return t;
          }
        }
      }

      if (isPlainObject(parsed.error)) {
        const t = trimString(parsed.error.message || parsed.error.msg || parsed.error.code);
        if (t) return t;
      }
    }

    if (!httpOk) return "HTTP error while calling POS backend";
    return success ? "Request successful" : "POS backend returned an error";
  }

  function extractData(parsed) {
    if (!isPlainObject(parsed)) return parsed ?? null;

    // If backend already uses a data envelope, use it directly
    if ("data" in parsed && parsed.data !== undefined) {
      return parsed.data;
    }

    // Otherwise remove common meta keys and expose the rest as data
    const metaKeys = new Set([
      "success",
      "ok",
      "code",
      "message",
      "msg",
      "error",
      "error_message",
      "errorMessage",
      "status",
      "status_code",
      "statusCode"
    ]);

    const out = {};
    Object.keys(parsed).forEach(function (k) {
      if (!metaKeys.has(k)) out[k] = parsed[k];
    });

    return Object.keys(out).length ? out : null;
  }

  function normalizeResult(res) {
    return {
      ok: !!res.ok,
      status: typeof res.status === "number" ? res.status : 0,
      code: typeof res.code === "string" && res.code.trim() ? res.code.trim() : null,
      message: trimString(res.message) || (res.ok ? "Request successful" : "Request failed"),
      data: res.data === undefined ? null : res.data,
      error: res.error || null,
      raw: res.raw === undefined ? null : res.raw
    };
  }

  function localValidationError(code, message, details) {
    return Promise.resolve(
      normalizeResult({
        ok: false,
        status: 0,
        code: code || "VALIDATION_ERROR",
        message: message || "Validation error",
        data: null,
        error: {
          type: "validation_error",
          details: details || null
        },
        raw: null
      })
    );
  }

  // =========================
  // Utility Helpers
  // =========================

  function buildUrl(baseUrl, path, query) {
    const base = String(baseUrl || "").replace(/\/+$/, "");
    const p = String(path || "");
    const url = new URL(base + p);

    if (isPlainObject(query)) {
      Object.keys(query).forEach(function (key) {
        const value = query[key];
        if (value === undefined || value === null) return;
        const str = String(value).trim();
        if (str === "") return;
        url.searchParams.set(key, str);
      });
    }

    return url.toString();
  }

  function safeJsonParse(text) {
    try {
      return { ok: true, value: JSON.parse(text) };
    } catch (err) {
      return { ok: false, error: err };
    }
  }

  function cleanPayload(obj) {
    const out = {};
    Object.keys(obj || {}).forEach(function (k) {
      const v = obj[k];
      if (v === undefined || v === null) return;
      out[k] = v;
    });
    return out;
  }

  function normalizeEmail(value) {
    const t = trimString(value);
    return t ? t.toLowerCase() : "";
  }

  function trimString(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function isPlainObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function deepMerge(target, source) {
    const out = Object.assign({}, target);
    Object.keys(source || {}).forEach(function (key) {
      const a = out[key];
      const b = source[key];
      if (isPlainObject(a) && isPlainObject(b)) {
        out[key] = deepMerge(a, b);
      } else {
        out[key] = b;
      }
    });
    return out;
  }

  function uniqueStringList(values) {
    const out = [];
    const seen = new Set();

    (values || []).forEach(function (value) {
      const text = trimString(value);
      if (!text) return;
      if (seen.has(text)) return;
      seen.add(text);
      out.push(text);
    });

    return out;
  }

  function redactSensitive(value) {
    if (Array.isArray(value)) {
      return value.map(redactSensitive);
    }

    if (!isPlainObject(value)) return value;

    const out = {};
    Object.keys(value).forEach(function (key) {
      const lower = String(key).toLowerCase();
      if (
        lower === "pin" ||
        lower === "new_pin" ||
        lower === "old_pin" ||
        lower === "confirm_pin" ||
        lower.endsWith("_pin")
      ) {
        out[key] = "***";
      } else {
        out[key] = redactSensitive(value[key]);
      }
    });

    return out;
  }

  function serializeError(err) {
    if (!err) return null;
    return {
      name: err.name || "Error",
      message: err.message || String(err),
      stack: err.stack || null
    };
  }

  function debugLog(tag, payload) {
    if (!POSApi.config.debug) return;
    try {
      // Avoid noisy logs for huge raw payloads
      console.log("[POSApi][" + tag + "]", payload);
    } catch (_) {
      /* no-op */
    }
  }

  function getDefaultDeviceInfo() {
    try {
      const ua = typeof navigator !== "undefined" ? navigator.userAgent : "Unknown UA";
      const platform = typeof navigator !== "undefined" ? navigator.platform : "Unknown Platform";
      return (platform ? platform + " | " : "") + ua;
    } catch (_) {
      return "Unknown Device";
    }
  }

  // =========================
  // Optional helpers for quick manual console testing
  // =========================

  POSApi._test = {
    async authMe(email) {
      return POSApi.authMe(email);
    },
    async startSession(payload) {
      return POSApi.startSession(payload);
    },
    async verifyPin(email, pin) {
      return POSApi.verifyPin(email, pin);
    },
    async heartbeat(payload) {
      return POSApi.heartbeat(payload);
    },
    async endSession(payload) {
      return POSApi.endSession(payload);
    },
    async getProducts(options) {
      return POSApi.getProducts(options);
    },
    async authorizeClearCartOverride(payload) {
      return POSApi.authorizeClearCartOverride(payload);
    },
    async completeCheckout(payload) {
      return POSApi.completeCheckout(payload);
    }
  };

  // Expose to window
  global.POSApi = POSApi;

})(typeof window !== "undefined" ? window : globalThis);
