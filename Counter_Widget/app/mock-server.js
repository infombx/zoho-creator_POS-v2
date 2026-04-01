"use strict";

const http = require("http");
const { URL } = require("url");

const PORT = Number(process.env.MOCK_PORT || 8788);
const sessions = new Map();

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Requested-With");
  res.setHeader("Access-Control-Max-Age", "86400");
}

function sendJson(res, statusCode, payload) {
  setCorsHeaders(res);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function parseJson(text) {
  if (!text || !text.trim()) {
    return { ok: true, value: {} };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (err) {
    return { ok: false, error: err };
  }
}

function trim(value) {
  return typeof value === "string" ? value.trim() : "";
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trim(value));
}

function makeSessionId() {
  return "SES-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8).toUpperCase();
}

function makeSessionCode() {
  return "SC-" + Math.random().toString(36).slice(2, 10).toUpperCase();
}

function validationError(res, message, missing, invalid) {
  sendJson(res, 400, {
    ok: false,
    code: "VALIDATION_ERROR",
    message,
    data: null,
    error: {
      type: "validation_error",
      details: {
        missing: missing || [],
        invalid: invalid || []
      }
    }
  });
}

function getSessionOr404(res, sessionId) {
  const existing = sessions.get(sessionId);
  if (!existing) {
    sendJson(res, 404, {
      ok: false,
      code: "SESSION_NOT_FOUND",
      message: "No active session found for session_id.",
      data: null
    });
    return null;
  }
  return existing;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");

  if (req.method === "OPTIONS") {
    setCorsHeaders(res);
    res.statusCode = 204;
    res.end();
    return;
  }

  if (url.pathname === "/" || url.pathname === "/health") {
    sendJson(res, 200, {
      ok: true,
      code: "MOCK_READY",
      message: "POS mock server is running.",
      data: {
        routes: [
          "GET /pos/auth/me?email=...",
          "POST /pos/auth/session/start",
          "POST /pos/auth/heartbeat",
          "POST /pos/auth/session/end"
        ]
      }
    });
    return;
  }

  if (url.pathname === "/favicon.ico") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method === "GET" && url.pathname === "/pos/auth/me") {
    const email = trim(url.searchParams.get("email")).toLowerCase();

    if (!email) {
      validationError(res, "Email is required.", ["email"], []);
      return;
    }

    if (!isValidEmail(email)) {
      validationError(res, "Invalid email format.", [], [{ field: "email", reason: "Must be a valid email address." }]);
      return;
    }

    if (email.includes("blocked")) {
      sendJson(res, 403, {
        ok: false,
        code: "AUTH_DENIED",
        message: "User is blocked in mock policy.",
        data: {
          email
        }
      });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      code: "AUTH_OK",
      message: "User authenticated (mock).",
      data: {
        email,
        display_name: "Demo Cashier",
        role: "cashier",
        store_id: "STORE-001"
      }
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/pos/auth/session/start") {
    const bodyText = await readBody(req);
    const parsed = parseJson(bodyText);

    if (!parsed.ok) {
      sendJson(res, 400, {
        ok: false,
        code: "INVALID_JSON",
        message: "Request body must be valid JSON.",
        data: null
      });
      return;
    }

    const body = parsed.value || {};
    const required = ["actor_email", "target_cashier_email", "terminal_id", "terminal_name", "start_method"];
    const missing = required.filter((key) => !trim(body[key]));
    const invalid = [];

    if (trim(body.actor_email) && !isValidEmail(body.actor_email)) {
      invalid.push({ field: "actor_email", reason: "Must be a valid email address." });
    }
    if (trim(body.target_cashier_email) && !isValidEmail(body.target_cashier_email)) {
      invalid.push({ field: "target_cashier_email", reason: "Must be a valid email address." });
    }

    if (missing.length || invalid.length) {
      validationError(res, "Invalid session start payload.", missing, invalid);
      return;
    }

    const session_id = makeSessionId();
    const session_code = makeSessionCode();
    const started_at = new Date().toISOString();

    const record = {
      session_id,
      session_code,
      started_at,
      last_heartbeat_at: null,
      ended_at: null,
      status: "ACTIVE",
      actor_email: trim(body.actor_email).toLowerCase(),
      target_cashier_email: trim(body.target_cashier_email).toLowerCase(),
      terminal_id: trim(body.terminal_id),
      terminal_name: trim(body.terminal_name),
      start_method: trim(body.start_method),
      device_info: trim(body.device_info),
      admin_access_reason: trim(body.admin_access_reason)
    };

    sessions.set(session_id, record);

    sendJson(res, 200, {
      ok: true,
      code: "SESSION_STARTED",
      message: "Session started (mock).",
      data: record
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/pos/auth/heartbeat") {
    const bodyText = await readBody(req);
    const parsed = parseJson(bodyText);

    if (!parsed.ok) {
      sendJson(res, 400, {
        ok: false,
        code: "INVALID_JSON",
        message: "Request body must be valid JSON.",
        data: null
      });
      return;
    }

    const body = parsed.value || {};
    const actor_email = trim(body.actor_email).toLowerCase();
    const session_id = trim(body.session_id);

    const missing = [];
    const invalid = [];

    if (!actor_email) {
      missing.push("actor_email");
    } else if (!isValidEmail(actor_email)) {
      invalid.push({ field: "actor_email", reason: "Must be a valid email address." });
    }

    if (!session_id) {
      missing.push("session_id");
    }

    if (missing.length || invalid.length) {
      validationError(res, "Invalid heartbeat payload.", missing, invalid);
      return;
    }

    const existing = getSessionOr404(res, session_id);
    if (!existing) {
      return;
    }

    const timestamp = new Date().toISOString();
    existing.last_heartbeat_at = timestamp;

    sendJson(res, 200, {
      ok: true,
      code: "HEARTBEAT_RECORDED",
      message: "Heartbeat recorded (mock).",
      data: {
        session_id,
        status: existing.status,
        last_heartbeat_at: timestamp
      }
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/pos/auth/session/end") {
    const bodyText = await readBody(req);
    const parsed = parseJson(bodyText);

    if (!parsed.ok) {
      sendJson(res, 400, {
        ok: false,
        code: "INVALID_JSON",
        message: "Request body must be valid JSON.",
        data: null
      });
      return;
    }

    const body = parsed.value || {};
    const actor_email = trim(body.actor_email).toLowerCase();
    const session_id = trim(body.session_id);

    const missing = [];
    const invalid = [];

    if (!actor_email) {
      missing.push("actor_email");
    } else if (!isValidEmail(actor_email)) {
      invalid.push({ field: "actor_email", reason: "Must be a valid email address." });
    }

    if (!session_id) {
      missing.push("session_id");
    }

    if (missing.length || invalid.length) {
      validationError(res, "Invalid session end payload.", missing, invalid);
      return;
    }

    const existing = getSessionOr404(res, session_id);
    if (!existing) {
      return;
    }

    const ended_at = new Date().toISOString();
    existing.status = "ENDED";
    existing.ended_at = ended_at;
    existing.end_method = trim(body.end_method) || "MANUAL_END";

    sendJson(res, 200, {
      ok: true,
      code: "SESSION_ENDED",
      message: "Session ended (mock).",
      data: {
        session_id,
        status: existing.status,
        ended_at,
        end_method: existing.end_method
      }
    });
    return;
  }

  sendJson(res, 404, {
    ok: false,
    code: "ROUTE_NOT_FOUND",
    message: "Route not found on mock server.",
    data: {
      method: req.method,
      path: url.pathname
    }
  });
});

server.listen(PORT, () => {
  console.log("POS mock server listening on http://localhost:" + PORT);
});
