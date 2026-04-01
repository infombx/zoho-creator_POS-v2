"use strict";

const http = require("http");
const https = require("https");
const { URL } = require("url");

const PORT = Number(process.env.PORT || 8787);
const TARGET_BASE_URL = process.env.TARGET_BASE_URL || "https://project-rainfall-915033634.development.catalystserverless.com";
const PROXY_DEBUG = String(process.env.PROXY_DEBUG || "true").toLowerCase() !== "false";

let targetBase;
try {
  targetBase = new URL(TARGET_BASE_URL);
} catch (err) {
  console.error("Invalid TARGET_BASE_URL:", TARGET_BASE_URL);
  process.exit(1);
}

const transport = targetBase.protocol === "http:" ? http : https;

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Requested-With");
  res.setHeader("Access-Control-Max-Age", "86400");
}

function writeJson(res, statusCode, payload) {
  setCorsHeaders(res);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function shouldForward(pathname) {
  return pathname.startsWith("/pos/");
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sanitizeHeaders(headers, bodyLength) {
  const out = {};
  Object.keys(headers || {}).forEach((key) => {
    const lower = key.toLowerCase();
    if (lower === "host" || lower === "content-length" || lower === "origin" || lower === "referer") {
      return;
    }
    out[key] = headers[key];
  });

  if (bodyLength > 0) {
    out["Content-Length"] = String(bodyLength);
  }

  return out;
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, "http://localhost");
  const startedAt = Date.now();

  if (req.method === "OPTIONS") {
    setCorsHeaders(res);
    res.statusCode = 204;
    res.end();
    return;
  }

  if (reqUrl.pathname === "/" || reqUrl.pathname === "/health") {
    writeJson(res, 200, {
      ok: true,
      message: "POS dev proxy is running",
      proxy_to: targetBase.origin,
      forwarded_paths: "/pos/*"
    });
    return;
  }

  if (reqUrl.pathname === "/favicon.ico") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (!shouldForward(reqUrl.pathname)) {
    writeJson(res, 404, {
      ok: false,
      code: "ROUTE_NOT_FOUND",
      message: "This proxy only forwards /pos/* routes."
    });
    return;
  }

  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    writeJson(res, 400, {
      ok: false,
      code: "READ_BODY_ERROR",
      message: "Failed reading request body.",
      error: { name: err.name, message: err.message }
    });
    return;
  }

  const forwardPath = reqUrl.pathname + reqUrl.search;
  const headers = sanitizeHeaders(req.headers, body.length);

  if (PROXY_DEBUG) {
    console.log(`[proxy:req] ${req.method} ${forwardPath}`);
  }

  const options = {
    protocol: targetBase.protocol,
    hostname: targetBase.hostname,
    port: targetBase.port || (targetBase.protocol === "https:" ? 443 : 80),
    method: req.method,
    path: forwardPath,
    headers
  };

  const upstreamReq = transport.request(options, (upstreamRes) => {
    setCorsHeaders(res);
    res.statusCode = upstreamRes.statusCode || 502;

    Object.keys(upstreamRes.headers || {}).forEach((key) => {
      const lower = key.toLowerCase();
      if (lower === "access-control-allow-origin" || lower === "content-length") {
        return;
      }
      const headerValue = upstreamRes.headers[key];
      if (headerValue !== undefined) {
        res.setHeader(key, headerValue);
      }
    });

    const chunks = [];
    upstreamRes.on("data", (chunk) => chunks.push(chunk));
    upstreamRes.on("end", () => {
      const payload = Buffer.concat(chunks);
      res.setHeader("Content-Length", String(payload.length));
      res.end(payload);

      if (PROXY_DEBUG) {
        const ms = Date.now() - startedAt;
        const status = upstreamRes.statusCode || 0;
        console.log(`[proxy:res] ${req.method} ${forwardPath} -> ${status} (${ms}ms)`);
        if (status >= 400) {
          const preview = payload.toString("utf8").slice(0, 500).replace(/\s+/g, " ");
          console.log(`[proxy:upstream-error] ${preview}`);
        }
      }
    });
  });

  upstreamReq.on("error", (err) => {
    writeJson(res, 502, {
      ok: false,
      code: "UPSTREAM_ERROR",
      message: "Proxy failed to reach upstream backend.",
      error: { name: err.name, message: err.message }
    });
  });

  if (body.length > 0) {
    upstreamReq.write(body);
  }

  upstreamReq.end();
});

server.listen(PORT, () => {
  console.log("POS dev proxy listening on http://localhost:" + PORT);
  console.log("Forwarding /pos/* to " + targetBase.origin);
});
