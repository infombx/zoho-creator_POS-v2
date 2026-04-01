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

    if (protocol === "file:" || host === "localhost" || host === "127.0.0.1") {
      return LOCAL_API_BASE_URL;
    }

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
    apiBaseUrl: resolveApiBaseUrl(),
    apiDebug: true,
    apiTimeoutMs: 15000,
    heartbeatIntervalMs: 60000,
    confirmBeforeEndSession: true,
    defaultStartMethod: "SELF_LOGIN",
    defaultEndMethod: "USER_LOGOUT",
    requirePinVerification: true,
    pinMinLength: 4,
    pinMaxLength: 12,
    allowEmailEdit: true,
    fallbackCurrentUserEmail: "",

    creatorOwnerName: "demo2metabox",
    creatorAppName: "pos-v1-by-metabox-technology",

    analysisReports: {
      transactions: "POS_Transactions_Report",
      userProfiles: "POS_User_Profiles_Report",
      journal: "POS_Performance_Journal_Report"
    },

    analysisForms: {
      userProfiles: "POS_User_Profiles",
      journal: "POS_Performance_Journal"
    },

    profileFields: {
      email: "Zoho_User_Email",
      displayName: "Display_Name",
      role: "POS_Role",
      isActive: "Is_Active",
      canLogin: "Can_Login_POS",
      defaultCurrency: "Default_Currency",
      createdAt: "Created_At",
      updatedAt: "Updated_At",
      maxDiscountWithoutOverride: "Max_Discount_Without_Override",
      notes: "Notes",
      pinHash: "POS_PIN_Hash",
      pinEnabled: "PIN_Enabled",
      canApplyDiscount: "Can_Apply_Discount",
      maxDiscountPercent: "Max_Discount_Percent",
      canOverrideClearCart: "Can_Override_Clear_Cart",
      adminQrValue: "Admin_QR_Value"
    },

    checkboxChoices: {
      isActive: "Choice 1",
      canLogin: "Choice 1",
      pinEnabled: "Enabled",
      canApplyDiscount: "True",
      canOverrideClearCart: "Enabled"
    },

    transactionFields: {
      number: "Transaction_Number",
      dateTime: "Transaction_DateTime",
      businessDate: "Business_Date",
      status: "Transaction_Status",
      paymentMethod: "Payment_Method",
      paymentStatus: "Payment_Status",
      grandTotal: "Grand_Total",
      cashierProfile: "Cashier_Profile",
      actorProfile: "Actual_Actor_Profile",
      sessionCode: "Session_Code"
    },

    journalFields: {
      title: "Entry_Title",
      date: "Entry_Date",
      periodType: "Period_Type",
      entryType: "Entry_Type",
      cashierEmail: "Cashier_Email",
      cashierName: "Cashier_Name",
      authorEmail: "Author_Email",
      authorName: "Author_Name",
      note: "Note"
    },

    creatorPaging: {
      pageSize: 200,
      maxPages: 25
    },

    terminalDefaults: {
      terminalId: "ANA-TERM-001",
      terminalName: "Analysis Console"
    }
  };

  global.POSWidgetConfig = POSWidgetConfig;
})(typeof window !== "undefined" ? window : globalThis);
