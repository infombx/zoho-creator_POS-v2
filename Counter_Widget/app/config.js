"use strict";

(function (global) {
  const LOCAL_API_BASE_URL = "http://localhost:8787";
  const CREATOR_API_BASE_URL = "https://project-rainfall-915033634.development.catalystserverless.com";

  function resolveApiBaseUrl() {
    const explicitGlobal = trim(global.__POS_API_BASE_URL);
    if (explicitGlobal) return explicitGlobal;

    const explicitQuery = readQueryParam("posApiBaseUrl");
    if (explicitQuery) return explicitQuery;

    const protocol = trim(global.location && global.location.protocol).toLowerCase();
    const host = trim(global.location && global.location.hostname).toLowerCase();

    // Local/dev only: keep localhost proxy.
    if (protocol === "file:" || host === "localhost" || host === "127.0.0.1") {
      return LOCAL_API_BASE_URL;
    }

    // Any hosted runtime (Creator iframe hosts included) should use deployed backend.
    if (isCreatorRuntime() || host) {
      return CREATOR_API_BASE_URL;
    }

    return LOCAL_API_BASE_URL;
  }

  function isCreatorRuntime() {
    const host = trim(global.location && global.location.hostname).toLowerCase();
    return (
      host.endsWith("creatorapp.zoho.com") ||
      host.endsWith("creator.zoho.com") ||
      host.endsWith("zappsusercontent.com") ||
      host.endsWith("zntrlusercontent.com") ||
      host.endsWith("sigmausercontent.com")
    );
  }

  function readQueryParam(name) {
    try {
      const search = global.location && global.location.search ? global.location.search : "";
      const params = new URLSearchParams(search);
      return trim(params.get(name));
    } catch (_) {
      return "";
    }
  }

  function trim(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  const POSWidgetConfig = {
    // Real backend base URL used by POSApi.setConfig().
    // Auto-switch:
    // - local file/dev: http://localhost:8787 (dev-proxy)
    // - Zoho Creator runtime: deployed Catalyst URL
    apiBaseUrl: resolveApiBaseUrl(),

    // API client behavior
    apiDebug: true,
    apiTimeoutMs: 15000,
    pinVerifyEndpoint: "/pos/auth/pin/verify",
    clearCartOverrideEndpoint: "/pos/override/clear-cart/authorize",
    checkoutCompleteEndpoint: "/pos/checkout/complete",
    // Product catalog endpoint exposed by Catalyst API gateway/Advanced I/O
    // Expected to read from Creator report All_Products.
    productsEndpoint: "/pos/products",
    productsReportName: "All_Products",
    // Creator widget getAllRecords allows max 200 per request.
    productsPageSize: 200,
    // Optional explicit Creator context for widget-side product fallback.
    // Keep in sync with your Creator app URL.
    creatorOwnerName: "demo2metabox",
    creatorAppName: "pos-v1-by-metabox-technology",

    // Session lifecycle behavior
    heartbeatIntervalMs: 60000,
    confirmBeforeEndSession: true,
    defaultStartMethod: "SELF_LOGIN",
    defaultEndMethod: "USER_LOGOUT",
    requirePinVerification: true,
    pinMinLength: 4,
    pinMaxLength: 12,
    allowEmailEdit: true,

    // Default terminal values for pre-session panel
    terminalDefaults: {
      terminalId: "POS-TERM-001",
      terminalName: "Front Desk POS"
    },

    // TEMPORARY FALLBACK:
    // Replace this when Zoho Creator widget user context is wired in production.
    fallbackCurrentUserEmail: "tialamarie2004@gmail.com",

    // TEMPORARY CASHIER DIRECTORY FALLBACK:
    // Used only when authMe response does not return a cashier list.
    // Replace with real backend-provided cashier directory later.
    cashierDirectoryFallback: [
      {
        email: "trish@09gmail.com",
        display_name: "Trisha Mohun",
        pos_role: "CASHIER"
      }
    ]
  };

  global.POSWidgetConfig = POSWidgetConfig;
})(typeof window !== "undefined" ? window : globalThis);
