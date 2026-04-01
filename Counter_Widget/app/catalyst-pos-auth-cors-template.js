"use strict";

/**
 * Zoho Catalyst Advanced I/O template with strict CORS handling.
 *
 * How to use:
 * 1) Paste this into your existing Advanced I/O function entry file.
 * 2) Keep the CORS helpers at top-level.
 * 3) Move your existing route business logic into the marked route handlers.
 */

const STATIC_ALLOWED_ORIGINS = new Set([
  "http://127.0.0.1:5500",
  "http://localhost:5500",
  "http://192.168.56.1:5500",
  "http://192.168.68.69:5500"
  // Add Zoho Creator widget origins later once known.
  // Example: "https://creator.zoho.com"
]);

const ALLOWED_ORIGIN_PATTERNS = [
  /^http:\/\/localhost:\d+$/,
  /^http:\/\/127\.0\.0\.1:\d+$/,
  /^http:\/\/192\.168\.\d{1,3}\.\d{1,3}:\d+$/,
  /^http:\/\/10\.\d{1,3}\.\d{1,3}\.\d{1,3}:\d+$/
];

const ENV_ALLOWED_ORIGINS = new Set(
  String(process.env.CORS_ALLOWED_ORIGINS || "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean)
);

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (STATIC_ALLOWED_ORIGINS.has(origin)) return true;
  if (ENV_ALLOWED_ORIGINS.has(origin)) return true;
  return ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin));
}

function appendVary(res, value) {
  const current = res.getHeader("Vary");
  if (!current) {
    res.setHeader("Vary", value);
    return;
  }

  const tokens = String(current)
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);

  if (!tokens.includes(String(value).toLowerCase())) {
    res.setHeader("Vary", `${current}, ${value}`);
  }
}

function applyCors(req, res) {
  const origin = req.headers && req.headers.origin;
  const allowedOrigin = isAllowedOrigin(origin) ? origin : null;

  if (allowedOrigin) {
    res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
  }

  appendVary(res, "Origin");
  appendVary(res, "Access-Control-Request-Headers");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    (req.headers && req.headers["access-control-request-headers"]) || "Content-Type, Authorization"
  );
  res.setHeader("Access-Control-Max-Age", "600");

  // If you later use cookies/credentials across origins, uncomment both:
  // res.setHeader("Access-Control-Allow-Credentials", "true");
  // and ensure Access-Control-Allow-Origin is never '*'.

  return { origin, allowedOrigin };
}

function getPath(req) {
  const fromPath = typeof req.path === "string" ? req.path : "";
  const fromUrl = typeof req.url === "string" ? req.url : "";
  const raw = fromPath || fromUrl;
  return raw.split("?")[0].replace(/\/+$/, "") || "/";
}

function sendJson(res, status, body) {
  return res.status(status).json(body);
}

async function handleAuthMe(req, res) {
  // TODO: move your current GET /pos/auth/me logic here.
  const email = String((req.query && req.query.email) || "").trim().toLowerCase();

  if (!email) {
    return sendJson(res, 400, {
      success: false,
      code: "VALIDATION_ERROR",
      message: "Missing required query parameter: email"
    });
  }

  return sendJson(res, 200, {
    success: true,
    code: "AUTH_OK",
    message: "Replace this stub with your real authMe logic.",
    data: { email }
  });
}

async function handleSessionStart(req, res) {
  // TODO: move your current POST /pos/auth/session/start logic here.
  return sendJson(res, 200, {
    success: true,
    code: "SESSION_STARTED",
    message: "Replace this stub with your real startSession logic.",
    data: req.body || null
  });
}

async function handlePinVerify(req, res) {
  // TODO: move your current POST /pos/auth/pin/verify logic here.
  return sendJson(res, 200, {
    success: true,
    code: "PIN_VERIFIED",
    message: "Replace this stub with your real verifyPin logic.",
    data: null
  });
}

async function handleHeartbeat(req, res) {
  // TODO: move your current POST /pos/auth/heartbeat logic here.
  return sendJson(res, 200, {
    success: true,
    code: "HEARTBEAT_RECORDED",
    message: "Replace this stub with your real heartbeat logic.",
    data: req.body || null
  });
}

async function handleSessionEnd(req, res) {
  // TODO: move your current POST /pos/auth/session/end logic here.
  return sendJson(res, 200, {
    success: true,
    code: "SESSION_ENDED",
    message: "Replace this stub with your real endSession logic.",
    data: req.body || null
  });
}

module.exports = async (req, res) => {
  const { origin, allowedOrigin } = applyCors(req, res);

  // 1) Preflight: return immediately.
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  // Optional strict enforcement for browser requests.
  if (origin && !allowedOrigin) {
    return sendJson(res, 403, {
      success: false,
      code: "CORS_ORIGIN_NOT_ALLOWED",
      message: `Origin '${origin}' is not allowed`
    });
  }

  try {
    const path = getPath(req);

    if (req.method === "GET" && path === "/pos/auth/me") {
      return await handleAuthMe(req, res);
    }

    if (req.method === "POST" && path === "/pos/auth/session/start") {
      return await handleSessionStart(req, res);
    }

    if (req.method === "POST" && path === "/pos/auth/pin/verify") {
      return await handlePinVerify(req, res);
    }

    if (req.method === "POST" && path === "/pos/auth/heartbeat") {
      return await handleHeartbeat(req, res);
    }

    if (req.method === "POST" && path === "/pos/auth/session/end") {
      return await handleSessionEnd(req, res);
    }

    return sendJson(res, 404, {
      success: false,
      code: "ROUTE_NOT_FOUND",
      message: `No route for ${req.method} ${path}`
    });
  } catch (err) {
    console.error("POS handler error", err);
    return sendJson(res, 500, {
      success: false,
      code: "INTERNAL_ERROR",
      message: err && err.message ? err.message : "Unhandled server error"
    });
  }
};
