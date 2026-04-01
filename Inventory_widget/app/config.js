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
    // Shared Catalyst backend used by both POS and Inventory widgets.
    apiBaseUrl: resolveApiBaseUrl(),

    // API client behavior
    apiDebug: true,
    apiTimeoutMs: 15000,
    pinVerifyEndpoint: "/pos/auth/pin/verify",
    clearCartOverrideEndpoint: "/pos/override/clear-cart/authorize",
    checkoutCompleteEndpoint: "/pos/checkout/complete",
    productsEndpoint: "/pos/products",
    productsReportName: "All_Products",
    productsPageSize: 200,
    creatorOwnerName: "demo2metabox",
    creatorAppName: "pos-v1-by-metabox-technology",

    // Session lifecycle behavior for inventory access.
    heartbeatIntervalMs: 60000,
    confirmBeforeEndSession: true,
    defaultStartMethod: "SELF_LOGIN",
    defaultEndMethod: "USER_LOGOUT",
    requirePinVerification: true,
    pinMinLength: 4,
    pinMaxLength: 12,
    allowEmailEdit: false,

    // Inventory-specific terminal defaults.
    terminalDefaults: {
      terminalId: "INV-TERM-001",
      terminalName: "Inventory Console"
    },

    // Leave blank so the widget always uses the actual logged-in Creator user.
    fallbackCurrentUserEmail: "",

    // Not used by the inventory shell directly, but kept for compatibility.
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
