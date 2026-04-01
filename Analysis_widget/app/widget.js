"use strict";

(function (global) {
  const PERIOD_LABELS = {
    daily: "Daily",
    weekly: "Weekly",
    monthly: "Monthly"
  };

  const state = {
    initialized: false,
    creatorReady: false,
    loading: false,
    tab: "overview",
    period: "daily",
    profiles: [],
    cashiers: [],
    transactions: [],
    journalEntries: [],
    journalAvailable: true,
    journalError: "",
    selectedCashierId: "",
    editingUserId: "",
    lastRefreshAt: null,
    sessionContext: null
  };

  const dom = {};

  const AnalysisWidgetApp = {
    bootstrap: bootstrap,
    refresh: refreshData,
    setSessionContext: setSessionContext
  };

  document.addEventListener("DOMContentLoaded", init);

  function init() {
    if (state.initialized) return;
    state.initialized = true;

    cacheDom();
    bindEvents();
    initializeCreateUserDefaults();
    renderAll();
  }

  function cacheDom() {
    dom.page = document.getElementById("analysisPage");
    dom.status = document.getElementById("analysisStatus");
    dom.heroActor = document.getElementById("analysisHeroActor");
    dom.lastRefresh = document.getElementById("analysisLastRefresh");
    dom.refreshBtn = document.getElementById("analysisRefreshBtn");

    dom.kpiGrid = document.getElementById("analysisKpiGrid");
    dom.leaderboardBody = document.getElementById("analysisLeaderboardBody");
    dom.bars = document.getElementById("analysisBars");
    dom.cashierFocus = document.getElementById("analysisCashierFocus");
    dom.recentTransactionsBody = document.getElementById("analysisRecentTransactionsBody");
    dom.usersBody = document.getElementById("analysisUsersBody");
    dom.journalList = document.getElementById("analysisJournalList");
    dom.journalFilter = document.getElementById("journalFilterSelect");
    dom.journalSetupHint = document.getElementById("journalSetupHint");

    dom.tabButtons = Array.prototype.slice.call(document.querySelectorAll("[data-tab]"));
    dom.tabPanels = Array.prototype.slice.call(document.querySelectorAll("[data-tab-panel]"));
    dom.periodButtons = Array.prototype.slice.call(document.querySelectorAll("[data-period]"));

    dom.createUserForm = document.getElementById("analysisCreateUserForm");
    dom.userFormHeading = document.getElementById("userFormHeading");
    dom.userFormSubtitle = document.getElementById("userFormSubtitle");
    dom.createUserSubmitBtn = document.getElementById("createUserSubmitBtn");
    dom.createUserResetBtn = document.getElementById("createUserResetBtn");
    dom.createUserDisplayName = document.getElementById("createUserDisplayName");
    dom.createUserEmail = document.getElementById("createUserEmail");
    dom.createUserRole = document.getElementById("createUserRole");
    dom.createUserCurrency = document.getElementById("createUserCurrency");
    dom.createUserCreatedAt = document.getElementById("createUserCreatedAt");
    dom.createUserUpdatedAt = document.getElementById("createUserUpdatedAt");
    dom.createUserMaxDiscountWithoutOverride = document.getElementById("createUserMaxDiscountWithoutOverride");
    dom.createUserMaxDiscountPercent = document.getElementById("createUserMaxDiscountPercent");
    dom.createUserPinHash = document.getElementById("createUserPinHash");
    dom.createUserAdminQrValue = document.getElementById("createUserAdminQrValue");
    dom.createUserActive = document.getElementById("createUserActive");
    dom.createUserCanLogin = document.getElementById("createUserCanLogin");
    dom.createUserPinEnabled = document.getElementById("createUserPinEnabled");
    dom.createUserCanApplyDiscount = document.getElementById("createUserCanApplyDiscount");
    dom.createUserCanOverrideClearCart = document.getElementById("createUserCanOverrideClearCart");
    dom.createUserNotes = document.getElementById("createUserNotes");

    dom.journalForm = document.getElementById("analysisJournalForm");
    dom.journalResetBtn = document.getElementById("journalResetBtn");
    dom.journalTitle = document.getElementById("journalTitle");
    dom.journalEntryType = document.getElementById("journalEntryType");
    dom.journalPeriodType = document.getElementById("journalPeriodType");
    dom.journalCashierSelect = document.getElementById("journalCashierSelect");
    dom.journalNote = document.getElementById("journalNote");
  }

  function bindEvents() {
    if (dom.refreshBtn) {
      dom.refreshBtn.addEventListener("click", function () {
        refreshData();
      });
    }

    dom.tabButtons.forEach(function (button) {
      button.addEventListener("click", function () {
        setActiveTab(button.getAttribute("data-tab"));
      });
    });

    dom.periodButtons.forEach(function (button) {
      button.addEventListener("click", function () {
        setPeriod(button.getAttribute("data-period"));
      });
    });

    if (dom.leaderboardBody) {
      dom.leaderboardBody.addEventListener("click", function (event) {
        const row = event.target && event.target.closest ? event.target.closest("tr[data-cashier-id]") : null;
        if (!row) return;
        selectCashier(row.getAttribute("data-cashier-id"));
      });
    }

    if (dom.cashierFocus) {
      dom.cashierFocus.addEventListener("click", function (event) {
        const button = event.target && event.target.closest ? event.target.closest("button[data-focus-action]") : null;
        if (!button) return;
        if (button.getAttribute("data-focus-action") === "journal") {
          const cashierId = button.getAttribute("data-cashier-id") || "";
          if (cashierId && dom.journalCashierSelect) {
            dom.journalCashierSelect.value = cashierId;
          }
          setActiveTab("journal");
        }
      });
    }

    if (dom.usersBody) {
      dom.usersBody.addEventListener("click", function (event) {
        const button = event.target && event.target.closest ? event.target.closest("button[data-user-edit]") : null;
        if (!button) return;
        startEditUser(button.getAttribute("data-user-edit"));
      });
    }

    if (dom.createUserForm) {
      dom.createUserForm.addEventListener("submit", onCreateUserSubmit);
    }
    if (dom.createUserResetBtn) {
      dom.createUserResetBtn.addEventListener("click", function () {
        if (dom.createUserForm) dom.createUserForm.reset();
        initializeCreateUserDefaults();
        clearStatus();
      });
    }

    if (dom.createUserRole) {
      dom.createUserRole.addEventListener("change", function () {
        toggleCashierFields(normalizeRole(dom.createUserRole.value) === "CASHIER");
      });
    }

    if (dom.journalForm) {
      dom.journalForm.addEventListener("submit", onJournalSubmit);
    }
    if (dom.journalResetBtn) {
      dom.journalResetBtn.addEventListener("click", function () {
        if (dom.journalForm) dom.journalForm.reset();
        if (dom.journalFilter) dom.journalFilter.value = "all";
        renderJournalList();
        clearStatus();
      });
    }
    if (dom.journalFilter) {
      dom.journalFilter.addEventListener("change", renderJournalList);
    }
  }

  async function bootstrap(context) {
    init();
    setSessionContext(context || null);
    await refreshData(true);
  }

  function setSessionContext(context) {
    state.sessionContext = context || null;
    renderHero();
  }

  async function refreshData(isInitial) {
    if (state.loading) return;

    state.loading = true;
    setStatus(isInitial ? "Loading analysis data..." : "Refreshing analysis data...", "info");
    renderAll();

    try {
      await initCreatorOnce();

      const profilesPromise = fetchProfiles();
      const transactionsPromise = fetchTransactions();
      const journalPromise = fetchJournalEntriesSafe();

      const profiles = await profilesPromise;
      const profileIndex = buildProfileIndex(profiles);
      const transactions = await transactionsPromise;
      const journalResult = await journalPromise;

      state.profiles = profiles;
      state.cashiers = profiles.filter(function (profile) {
        return normalizeRole(profile.pos_role) === "CASHIER";
      });
      state.transactions = transactions
        .map(function (record) {
          return normalizeTransaction(record, profileIndex);
        })
        .filter(Boolean)
        .sort(function (a, b) {
          return getTimestamp(b) - getTimestamp(a);
        });
      state.journalEntries = journalResult.entries;
      state.journalAvailable = journalResult.available;
      state.journalError = journalResult.errorMessage;
      state.lastRefreshAt = new Date();

      ensureSelectedCashier();
      populateCashierSelect();
      renderAll();

      if (journalResult.available) {
        setStatus("Analysis data updated.", "success");
      } else {
        setStatus("Analysis data updated. Journal setup is still pending.", "info");
      }
    } catch (error) {
      console.error("Analysis widget refresh failed:", error);
      setStatus(error && error.message ? error.message : String(error), "error");
    } finally {
      state.loading = false;
      renderAll();
    }
  }
  async function initCreatorOnce() {
    if (state.creatorReady) return;
    if (!global.ZOHO || !global.ZOHO.CREATOR || !global.ZOHO.CREATOR.API) {
      throw new Error("ZOHO Creator Widget SDK is not available.");
    }
    if (!global.__creatorWidgetInitPromise) {
      global.__creatorWidgetInitPromise = Promise.resolve().then(function () {
        return global.ZOHO.CREATOR.init();
      });
    }
    await global.__creatorWidgetInitPromise;
    state.creatorReady = true;
  }

  function creatorBase() {
    const cfg = getConfig();
    return {
      ownerName: cfg.creatorOwnerName,
      appName: cfg.creatorAppName
    };
  }

  async function getAllRecords(reportName) {
    const cfg = getConfig();
    const pageSize = cfg.creatorPaging && cfg.creatorPaging.pageSize ? cfg.creatorPaging.pageSize : 200;
    const maxPages = cfg.creatorPaging && cfg.creatorPaging.maxPages ? cfg.creatorPaging.maxPages : 25;
    const rows = [];

    for (let page = 1; page <= maxPages; page += 1) {
      const response = await global.ZOHO.CREATOR.API.getAllRecords(Object.assign({}, creatorBase(), {
        reportName: reportName,
        page: page,
        pageSize: pageSize
      }));

      const batch = Array.isArray(response && response.data) ? response.data : [];
      rows.push.apply(rows, batch);
      if (batch.length < pageSize) break;
    }

    return rows;
  }

  async function addRecord(formName, fields) {
    return global.ZOHO.CREATOR.API.addRecord(Object.assign({}, creatorBase(), {
      formName: formName,
      data: { data: fields }
    }));
  }

  async function updateRecord(reportName, recordId, fields) {
    return global.ZOHO.CREATOR.API.updateRecord(Object.assign({}, creatorBase(), {
      reportName: reportName,
      id: String(recordId),
      data: { data: fields }
    }));
  }

  async function fetchProfiles() {
    const cfg = getConfig();
    const reportName = cfg.analysisReports && cfg.analysisReports.userProfiles;
    const rows = await getAllRecords(reportName);
    return rows.map(normalizeProfile).filter(Boolean).sort(compareProfiles);
  }

  async function fetchTransactions() {
    const cfg = getConfig();
    const reportName = cfg.analysisReports && cfg.analysisReports.transactions;
    return getAllRecords(reportName);
  }

  async function fetchJournalEntriesSafe() {
    const cfg = getConfig();
    const reportName = cfg.analysisReports && cfg.analysisReports.journal;

    try {
      const rows = await getAllRecords(reportName);
      return {
        available: true,
        errorMessage: "",
        entries: rows.map(normalizeJournalEntry).filter(Boolean).sort(function (a, b) {
          return getJournalTimestamp(b) - getJournalTimestamp(a);
        })
      };
    } catch (error) {
      return {
        available: false,
        errorMessage: error && error.message ? error.message : String(error),
        entries: []
      };
    }
  }

  function normalizeProfile(record) {
    if (!record || typeof record !== "object") return null;
    const cfg = getConfig();
    const fields = cfg.profileFields || {};

    return {
      id: extractRecordId(record),
      email: normalizeEmail(record[fields.email] || record.Zoho_User_Email),
      display_name: trim(record[fields.displayName] || record.Display_Name),
      pos_role: normalizeRole(record[fields.role] || record.POS_Role),
      is_active: toBooleanFlexible(record[fields.isActive] || record.Is_Active),
      can_login_pos: toBooleanFlexible(record[fields.canLogin] || record.Can_Login_POS),
      default_currency: trim(record[fields.defaultCurrency] || record.Default_Currency || "MUR"),
      created_at: trim(record[fields.createdAt] || record.Created_At),
      updated_at: trim(record[fields.updatedAt] || record.Updated_At),
      max_discount_without_override: normalizeOptionalNumber(record[fields.maxDiscountWithoutOverride] || record.Max_Discount_Without_Override),
      notes: trim(record[fields.notes] || record.Notes),
      pos_pin_hash: trim(record[fields.pinHash] || record.POS_PIN_Hash),
      pin_enabled: toBooleanFlexible(record[fields.pinEnabled] || record.PIN_Enabled),
      can_apply_discount: toBooleanFlexible(record[fields.canApplyDiscount] || record.Can_Apply_Discount),
      max_discount_percent: normalizeOptionalNumber(record[fields.maxDiscountPercent] || record.Max_Discount_Percent),
      can_override_clear_cart: toBooleanFlexible(record[fields.canOverrideClearCart] || record.Can_Override_Clear_Cart),
      admin_qr_value: trim(record[fields.adminQrValue] || record.Admin_QR_Value)
    };
  }

  function normalizeTransaction(record, profileIndex) {
    if (!record || typeof record !== "object") return null;
    const cfg = getConfig();
    const fields = cfg.transactionFields || {};

    const transactionStatus = normalizeStatus(record[fields.status] || record.Transaction_Status || "Completed");
    const paymentStatus = normalizeStatus(record[fields.paymentStatus] || record.Payment_Status || "Successful");
    if (["FAILED", "CANCELLED", "REFUNDED", "VOIDED"].indexOf(transactionStatus) >= 0) return null;
    if (["FAILED", "CANCELLED"].indexOf(paymentStatus) >= 0) return null;

    const cashierLookup = record[fields.cashierProfile] || record.Cashier_Profile;
    const cashierId = extractLookupId(cashierLookup);
    const cashierProfile = (cashierId && profileIndex.byId[cashierId]) || null;
    const cashierEmail = cashierProfile ? cashierProfile.email : normalizeEmail(extractLookupEmail(cashierLookup));
    const cashierName = cashierProfile ? cashierProfile.display_name : trim(extractLookupDisplay(cashierLookup));
    const cashierRole = cashierProfile ? cashierProfile.pos_role : "";

    return {
      id: extractRecordId(record),
      transaction_number: trim(record[fields.number] || record.Transaction_Number),
      business_date: trim(record[fields.businessDate] || record.Business_Date),
      business_date_key: formatDateKey(parseCreatorDate(record[fields.businessDate] || record.Business_Date)),
      created_at: trim(record[fields.dateTime] || record.Transaction_DateTime),
      created_date: parseCreatorDateTime(record[fields.dateTime] || record.Transaction_DateTime) || parseCreatorDate(record[fields.businessDate] || record.Business_Date),
      grand_total: roundCurrency(record[fields.grandTotal] || record.Grand_Total),
      payment_method: normalizePaymentMethod(record[fields.paymentMethod] || record.Payment_Method),
      cashier_profile_id: cashierId,
      cashier_email: cashierEmail,
      cashier_name: cashierName,
      cashier_role: normalizeRole(cashierRole),
      session_code: trim(record[fields.sessionCode] || record.Session_Code),
      raw: record
    };
  }

  function normalizeJournalEntry(record) {
    if (!record || typeof record !== "object") return null;
    const fields = getConfig().journalFields || {};

    return {
      id: extractRecordId(record),
      title: trim(record[fields.title] || record.Entry_Title),
      entry_date: trim(record[fields.date] || record.Entry_Date),
      entry_type: trim(record[fields.entryType] || record.Entry_Type),
      period_type: trim(record[fields.periodType] || record.Period_Type),
      cashier_email: normalizeEmail(record[fields.cashierEmail] || record.Cashier_Email),
      cashier_name: trim(record[fields.cashierName] || record.Cashier_Name),
      author_email: normalizeEmail(record[fields.authorEmail] || record.Author_Email),
      author_name: trim(record[fields.authorName] || record.Author_Name),
      note: trim(record[fields.note] || record.Note)
    };
  }

  function buildProfileIndex(profiles) {
    const byId = {};
    const byEmail = {};

    profiles.forEach(function (profile) {
      if (!profile) return;
      if (profile.id) byId[profile.id] = profile;
      if (profile.email) byEmail[profile.email] = profile;
    });

    return { byId: byId, byEmail: byEmail };
  }

  function compareProfiles(a, b) {
    const roleA = a.pos_role === "ADMIN" ? 0 : 1;
    const roleB = b.pos_role === "ADMIN" ? 0 : 1;
    if (roleA !== roleB) return roleA - roleB;
    return trim(a.display_name || a.email).localeCompare(trim(b.display_name || b.email));
  }

  function ensureSelectedCashier() {
    const existing = state.cashiers.some(function (cashier) {
      return cashier.id === state.selectedCashierId;
    });
    if (existing) return;
    state.selectedCashierId = state.cashiers.length ? state.cashiers[0].id : "";
  }

  function populateCashierSelect() {
    if (!dom.journalCashierSelect) return;
    const currentValue = dom.journalCashierSelect.value;
    const options = ['<option value="">No cashier selected</option>'];

    state.cashiers.forEach(function (cashier) {
      options.push(
        '<option value="' + escapeHtml(cashier.id) + '">' +
          escapeHtml(cashier.display_name || cashier.email || "Cashier") +
        '</option>'
      );
    });

    dom.journalCashierSelect.innerHTML = options.join("");
    if (state.cashiers.some(function (cashier) { return cashier.id === currentValue; })) {
      dom.journalCashierSelect.value = currentValue;
    }
  }

  function setActiveTab(tab) {
    state.tab = tab || "overview";
    renderTabs();
  }

  function setPeriod(period) {
    state.period = PERIOD_LABELS[period] ? period : "daily";
    renderOverview();
  }

  function selectCashier(cashierId) {
    state.selectedCashierId = cashierId || "";
    renderOverview();
  }
  async function onCreateUserSubmit(event) {
    event.preventDefault();
    clearStatus();

    const cfg = getConfig();
    const fields = cfg.profileFields || {};
    const email = normalizeEmail(valueOf(dom.createUserEmail));
    const displayName = trim(valueOf(dom.createUserDisplayName));
    const role = normalizeRole(valueOf(dom.createUserRole));

    if (!displayName || !email || !role) {
      setStatus("Display name, email, and role are required.", "error");
      return;
    }

    try {
      const payload = {};
      const choices = cfg.checkboxChoices || {};
      const isEditing = !!state.editingUserId;
      payload[fields.displayName] = displayName;
      payload[fields.email] = email;
      payload[fields.role] = role;
      payload[fields.defaultCurrency] = trim(valueOf(dom.createUserCurrency)) || "MUR";
      payload[fields.createdAt] = trim(valueOf(dom.createUserCreatedAt)) || formatCreatorDateTime(new Date());
      payload[fields.updatedAt] = trim(valueOf(dom.createUserUpdatedAt)) || formatCreatorDateTime(new Date());
      payload[fields.maxDiscountWithoutOverride] = normalizeOptionalNumber(valueOf(dom.createUserMaxDiscountWithoutOverride));
      payload[fields.maxDiscountPercent] = normalizeOptionalNumber(valueOf(dom.createUserMaxDiscountPercent));
      payload[fields.pinHash] = trim(valueOf(dom.createUserPinHash));
      payload[fields.adminQrValue] = trim(valueOf(dom.createUserAdminQrValue));
      payload[fields.notes] = trim(valueOf(dom.createUserNotes));
      payload[fields.isActive] = checkboxPayload(dom.createUserActive, choices.isActive || "Choice 1");
      payload[fields.canLogin] = checkboxPayload(dom.createUserCanLogin, choices.canLogin || "Choice 1");
      payload[fields.pinEnabled] = checkboxPayload(dom.createUserPinEnabled, choices.pinEnabled || "Enabled");
      payload[fields.canApplyDiscount] = checkboxPayload(dom.createUserCanApplyDiscount, choices.canApplyDiscount || "True");
      payload[fields.canOverrideClearCart] = checkboxPayload(dom.createUserCanOverrideClearCart, choices.canOverrideClearCart || "Enabled");

      if (isEditing) {
        await updateRecord(cfg.analysisReports.userProfiles, state.editingUserId, payload);
        setStatus("POS user updated successfully.", "success");
      } else {
        await addRecord(cfg.analysisForms.userProfiles, payload);
        setStatus("POS user created successfully.", "success");
      }
      if (dom.createUserForm) dom.createUserForm.reset();
      initializeCreateUserDefaults();
      await refreshData(false);
      setActiveTab("users");
    } catch (error) {
      setStatus(error && error.message ? error.message : String(error), "error");
    }
  }

  async function onJournalSubmit(event) {
    event.preventDefault();
    clearStatus();

    if (!state.journalAvailable) {
      setStatus("Journal form/report is not configured yet. Please complete the setup checklist first.", "error");
      return;
    }

    const title = trim(valueOf(dom.journalTitle));
    const note = trim(valueOf(dom.journalNote));
    const entryType = trim(valueOf(dom.journalEntryType)) || "Personal Journal";
    const periodType = trim(valueOf(dom.journalPeriodType)) || "General";
    const cashierId = trim(valueOf(dom.journalCashierSelect));
    const cashier = state.cashiers.find(function (profile) {
      return profile.id === cashierId;
    }) || null;

    if (!title || !note) {
      setStatus("Journal title and note are required.", "error");
      return;
    }

    try {
      const cfg = getConfig();
      const fields = cfg.journalFields || {};
      const sessionProfile = state.sessionContext && state.sessionContext.profile ? state.sessionContext.profile : null;
      const actorEmail = normalizeEmail(
        (state.sessionContext && state.sessionContext.actorEmail) ||
        (sessionProfile && sessionProfile.email) ||
        ""
      );
      const actorName = trim(
        (sessionProfile && sessionProfile.display_name) ||
        (state.sessionContext && state.sessionContext.actorDisplayName) ||
        actorEmail
      );

      const payload = {};
      payload[fields.title] = title;
      payload[fields.date] = formatCreatorDate(new Date());
      payload[fields.entryType] = entryType;
      payload[fields.periodType] = periodType;
      payload[fields.cashierEmail] = cashier ? cashier.email : "";
      payload[fields.cashierName] = cashier ? cashier.display_name : "";
      payload[fields.authorEmail] = actorEmail;
      payload[fields.authorName] = actorName;
      payload[fields.note] = note;

      await addRecord(cfg.analysisForms.journal, payload);
      setStatus("Journal entry saved.", "success");
      if (dom.journalForm) dom.journalForm.reset();
      if (dom.journalFilter) dom.journalFilter.value = "all";
      await refreshData(false);
      setActiveTab("journal");
    } catch (error) {
      setStatus(error && error.message ? error.message : String(error), "error");
    }
  }

  function startEditUser(userId) {
    const profile = state.profiles.find(function (item) {
      return item.id === userId;
    });

    if (!profile) {
      setStatus("That user could not be loaded for editing.", "error");
      return;
    }

    state.editingUserId = profile.id;
    populateCreateUserForm(profile);
    renderUserFormMeta();
    setActiveTab("users");
    setStatus("Editing " + (profile.display_name || profile.email || "user") + ".", "info");
  }

  function populateCreateUserForm(profile) {
    if (!profile) return;
    if (dom.createUserDisplayName) dom.createUserDisplayName.value = profile.display_name || "";
    if (dom.createUserEmail) dom.createUserEmail.value = profile.email || "";
    if (dom.createUserRole) dom.createUserRole.value = profile.pos_role || "CASHIER";
    if (dom.createUserCurrency) dom.createUserCurrency.value = profile.default_currency || "MUR";
    if (dom.createUserCreatedAt) dom.createUserCreatedAt.value = profile.created_at || "";
    if (dom.createUserUpdatedAt) dom.createUserUpdatedAt.value = profile.updated_at || formatCreatorDateTime(new Date());
    if (dom.createUserMaxDiscountWithoutOverride) dom.createUserMaxDiscountWithoutOverride.value = profile.max_discount_without_override;
    if (dom.createUserMaxDiscountPercent) dom.createUserMaxDiscountPercent.value = profile.max_discount_percent;
    if (dom.createUserPinHash) dom.createUserPinHash.value = profile.pos_pin_hash || "";
    if (dom.createUserAdminQrValue) dom.createUserAdminQrValue.value = profile.admin_qr_value || "";
    if (dom.createUserNotes) dom.createUserNotes.value = profile.notes || "";
    if (dom.createUserActive) dom.createUserActive.checked = !!profile.is_active;
    if (dom.createUserCanLogin) dom.createUserCanLogin.checked = !!profile.can_login_pos;
    if (dom.createUserPinEnabled) dom.createUserPinEnabled.checked = !!profile.pin_enabled;
    if (dom.createUserCanApplyDiscount) dom.createUserCanApplyDiscount.checked = !!profile.can_apply_discount;
    if (dom.createUserCanOverrideClearCart) dom.createUserCanOverrideClearCart.checked = !!profile.can_override_clear_cart;
    toggleCashierFields(normalizeRole(dom.createUserRole.value) === "CASHIER");
  }

  function renderAll() {
    renderHero();
    renderTabs();
    renderOverview();
    renderUserFormMeta();
    renderUsers();
    renderJournal();
  }

  function renderHero() {
    if (dom.heroActor) {
      const sessionProfile = state.sessionContext && state.sessionContext.profile ? state.sessionContext.profile : null;
      dom.heroActor.textContent = trim(
        (sessionProfile && sessionProfile.display_name) ||
        (state.sessionContext && state.sessionContext.actorEmail) ||
        "-"
      ) || "-";
    }
    if (dom.lastRefresh) {
      dom.lastRefresh.textContent = state.lastRefreshAt ? formatDateTime(state.lastRefreshAt) : "Waiting for data";
    }
  }

  function renderTabs() {
    dom.tabButtons.forEach(function (button) {
      const active = button.getAttribute("data-tab") === state.tab;
      button.classList.toggle("is-active", active);
    });

    dom.tabPanels.forEach(function (panel) {
      const active = panel.getAttribute("data-tab-panel") === state.tab;
      panel.hidden = !active;
      panel.classList.toggle("is-active", active);
    });

    dom.periodButtons.forEach(function (button) {
      const active = button.getAttribute("data-period") === state.period;
      button.classList.toggle("is-active", active);
    });
  }

  function renderOverview() {
    renderKpis();
    renderLeaderboard();
    renderBars();
    renderCashierFocus();
    renderRecentTransactions();
  }

  function renderKpis() {
    if (!dom.kpiGrid) return;
    const todayRows = getPeriodRows("daily");
    const weeklyRows = getPeriodRows("weekly");
    const monthlyRows = getPeriodRows("monthly");
    const currentRows = getPeriodRows(state.period);
    const activeToday = todayRows.filter(function (row) { return row.txCount > 0; }).length;
    const currentSales = sumBy(currentRows, "sales");
    const currentTx = sumBy(currentRows, "txCount");
    const averageTicket = currentTx ? roundCurrency(currentSales / currentTx) : 0;
    const topPerformer = currentRows.length ? currentRows[0].displayName : "-";

    dom.kpiGrid.innerHTML = [
      renderKpiCard("Total Cashiers", String(state.cashiers.length), "Configured cashier profiles"),
      renderKpiCard("Active Today", String(activeToday), "Cashiers with sales today"),
      renderKpiCard("Sales Today", formatCurrency(sumBy(todayRows, "sales")), "Completed cashier sales today"),
      renderKpiCard("Sales This Week", formatCurrency(sumBy(weeklyRows, "sales")), "Current week so far"),
      renderKpiCard("Sales This Month", formatCurrency(sumBy(monthlyRows, "sales")), "Current month so far"),
      renderKpiCard(PERIOD_LABELS[state.period] + " Avg Ticket", formatCurrency(averageTicket), "Top performer: " + topPerformer)
    ].join("");
  }

  function renderLeaderboard() {
    if (!dom.leaderboardBody) return;

    const rows = getPeriodRows(state.period);
    if (!rows.length) {
      dom.leaderboardBody.innerHTML = '<tr><td colspan="8"><div class="empty-state">No cashier data is available yet.</div></td></tr>';
      return;
    }

    dom.leaderboardBody.innerHTML = rows.map(function (row, index) {
      const isSelected = row.cashierId === state.selectedCashierId;
      return [
        '<tr data-cashier-id="' + escapeHtml(row.cashierId) + '" class="' + (isSelected ? "is-selected" : "") + '">',
        '  <td><span class="rank-pill">#' + String(index + 1) + '</span></td>',
        '  <td><strong>' + escapeHtml(row.displayName) + '</strong><br /><span class="mono">' + escapeHtml(row.email || "-") + '</span></td>',
        '  <td>' + String(row.txCount) + '</td>',
        '  <td>' + escapeHtml(formatCurrency(row.sales)) + '</td>',
        '  <td>' + escapeHtml(formatCurrency(row.averageTicket)) + '</td>',
        '  <td>' + escapeHtml(formatCurrency(row.cashSales)) + '</td>',
        '  <td>' + escapeHtml(formatCurrency(row.cardSales)) + '</td>',
        '  <td>' + escapeHtml(row.lastSaleLabel || "-") + '</td>',
        '</tr>'
      ].join('');
    }).join("");
  }

  function renderBars() {
    if (!dom.bars) return;

    const rows = getPeriodRows(state.period).slice(0, 5);
    if (!rows.length) {
      dom.bars.innerHTML = '<div class="empty-state">No cashier sales found for the current period.</div>';
      return;
    }

    const maxSales = rows.reduce(function (highest, row) {
      return Math.max(highest, row.sales);
    }, 0) || 1;

    dom.bars.innerHTML = rows.map(function (row) {
      const width = Math.max(8, Math.round((row.sales / maxSales) * 100));
      return [
        '<div class="bar-item">',
        '  <div class="bar-item__row"><span class="bar-label">' + escapeHtml(row.displayName) + '</span><strong>' + escapeHtml(formatCurrency(row.sales)) + '</strong></div>',
        '  <div class="bar-track"><div class="bar-fill" style="width:' + String(width) + '%"></div></div>',
        '  <div class="bar-item__row"><span>' + escapeHtml(String(row.txCount) + ' tx') + '</span><span>' + escapeHtml(formatCurrency(row.averageTicket)) + ' avg</span></div>',
        '</div>'
      ].join('');
    }).join("");
  }
  function renderCashierFocus() {
    if (!dom.cashierFocus) return;

    const cashier = state.cashiers.find(function (profile) {
      return profile.id === state.selectedCashierId;
    }) || null;

    if (!cashier) {
      dom.cashierFocus.innerHTML = '<div class="empty-state">Select a cashier from the leaderboard to inspect their performance.</div>';
      return;
    }

    const metrics = buildCashierMetrics(cashier);
    dom.cashierFocus.innerHTML = [
      '<div class="focus-copy">',
      '  <h3>' + escapeHtml(cashier.display_name || cashier.email || "Cashier") + '</h3>',
      '  <p>' + escapeHtml(cashier.email || "-") + ' · ' + escapeHtml(cashier.can_login_pos ? "Can login POS" : "Login disabled") + '</p>',
      '</div>',
      '<div class="focus-grid">',
      renderFocusMetric("Daily Sales", formatCurrency(metrics.daily.sales), String(metrics.daily.txCount) + ' tx'),
      renderFocusMetric("Weekly Sales", formatCurrency(metrics.weekly.sales), String(metrics.weekly.txCount) + ' tx'),
      renderFocusMetric("Monthly Sales", formatCurrency(metrics.monthly.sales), String(metrics.monthly.txCount) + ' tx'),
      '</div>',
      '<div class="callout note">',
      '  <strong>Current view:</strong> ' + escapeHtml(PERIOD_LABELS[state.period]) +
      ' · Cash ' + escapeHtml(formatCurrency(metrics.current.cashSales)) +
      ' · Card ' + escapeHtml(formatCurrency(metrics.current.cardSales)) +
      ' · Last sale ' + escapeHtml(metrics.current.lastSaleLabel || "-") +
      '</div>',
      '<div class="form-actions">',
      '  <button class="btn primary" type="button" data-focus-action="journal" data-cashier-id="' + escapeHtml(cashier.id) + '">Write Journal Note</button>',
      '</div>'
    ].join('');
  }

  function renderRecentTransactions() {
    if (!dom.recentTransactionsBody) return;

    const rows = state.transactions.filter(function (entry) {
      return normalizeRole(entry.cashier_role) === "CASHIER";
    }).slice(0, 8);

    if (!rows.length) {
      dom.recentTransactionsBody.innerHTML = '<tr><td colspan="5"><div class="empty-state">No successful cashier transactions have been recorded yet.</div></td></tr>';
      return;
    }

    dom.recentTransactionsBody.innerHTML = rows.map(function (row) {
      return [
        '<tr>',
        '  <td>' + escapeHtml(formatDateTime(row.created_date || parseCreatorDate(row.business_date))) + '</td>',
        '  <td>' + escapeHtml(row.cashier_name || row.cashier_email || "-") + '</td>',
        '  <td class="mono">' + escapeHtml(row.transaction_number || "-") + '</td>',
        '  <td>' + escapeHtml(row.payment_method || "-") + '</td>',
        '  <td>' + escapeHtml(formatCurrency(row.grand_total)) + '</td>',
        '</tr>'
      ].join('');
    }).join("");
  }

  function renderUsers() {
    if (!dom.usersBody) return;
    if (!state.profiles.length) {
      dom.usersBody.innerHTML = '<tr><td colspan="6"><div class="empty-state">No user profiles were returned by Creator.</div></td></tr>';
      return;
    }

    dom.usersBody.innerHTML = state.profiles.map(function (profile) {
      return [
        '<tr>',
        '  <td><strong>' + escapeHtml(profile.display_name || "-") + '</strong></td>',
        '  <td class="mono">' + escapeHtml(profile.email || "-") + '</td>',
        '  <td><span class="role-badge ' + (profile.pos_role === "ADMIN" ? "admin" : "cashier") + '">' + escapeHtml(profile.pos_role || "-") + '</span></td>',
        '  <td>' + escapeHtml(profile.is_active ? "Yes" : "No") + '</td>',
        '  <td>' + escapeHtml(profile.can_login_pos ? "Yes" : "No") + '</td>',
        '  <td class="actions-cell"><button class="btn small" type="button" data-user-edit="' + escapeHtml(profile.id) + '">Edit</button></td>',
        '</tr>'
      ].join('');
    }).join("");
  }

  function renderUserFormMeta() {
    const editing = !!state.editingUserId;
    const profile = editing ? state.profiles.find(function (item) { return item.id === state.editingUserId; }) : null;

    if (dom.userFormHeading) {
      dom.userFormHeading.textContent = editing ? "Edit POS User" : "Create POS User";
    }
    if (dom.userFormSubtitle) {
      dom.userFormSubtitle.textContent = editing
        ? "Update the selected POS user profile, then save your changes."
        : "Create a new admin or cashier profile directly from this widget.";
    }
    if (dom.createUserSubmitBtn) {
      dom.createUserSubmitBtn.textContent = editing ? "Save Changes" : "Create User";
    }
    if (dom.createUserResetBtn) {
      dom.createUserResetBtn.textContent = editing ? "Cancel Edit" : "Reset";
    }

    if (editing && profile && dom.createUserUpdatedAt && !trim(dom.createUserUpdatedAt.value)) {
      dom.createUserUpdatedAt.value = formatCreatorDateTime(new Date());
    }
  }

  function renderJournal() {
    if (dom.journalSetupHint) {
      dom.journalSetupHint.hidden = state.journalAvailable;
    }
    renderJournalList();
  }

  function renderJournalList() {
    if (!dom.journalList) return;

    if (!state.journalAvailable) {
      dom.journalList.innerHTML = [
        '<div class="empty-state">',
        '<strong>Journal setup is still pending.</strong><br />',
        'Create the <span class="mono">POS_Performance_Journal</span> form and <span class="mono">POS_Performance_Journal_Report</span> report, then refresh this widget.',
        '</div>'
      ].join('');
      return;
    }

    const filter = dom.journalFilter ? trim(dom.journalFilter.value) : "all";
    const rows = state.journalEntries.filter(function (entry) {
      return filter === "all" ? true : trim(entry.entry_type) === filter;
    }).slice(0, 12);

    if (!rows.length) {
      dom.journalList.innerHTML = '<div class="empty-state">No journal entries have been saved yet.</div>';
      return;
    }

    dom.journalList.innerHTML = rows.map(function (entry) {
      const badgeClass = trim(entry.entry_type) === "Cashier Review" ? "review" : "personal";
      const metaBits = [
        '<span class="type-badge ' + badgeClass + '">' + escapeHtml(entry.entry_type || "Entry") + '</span>',
        '<span class="rank-pill">' + escapeHtml(entry.period_type || "General") + '</span>',
        '<span class="mono">' + escapeHtml(entry.entry_date || "-") + '</span>'
      ];

      if (entry.cashier_name || entry.cashier_email) {
        metaBits.push('<span>' + escapeHtml(entry.cashier_name || entry.cashier_email) + '</span>');
      }
      if (entry.author_name || entry.author_email) {
        metaBits.push('<span>by ' + escapeHtml(entry.author_name || entry.author_email) + '</span>');
      }

      return [
        '<article class="journal-entry">',
        '  <div class="journal-entry__meta">' + metaBits.join('') + '</div>',
        '  <h3 class="journal-entry__title">' + escapeHtml(entry.title || "Untitled") + '</h3>',
        '  <p class="journal-entry__body">' + escapeHtml(entry.note || "-") + '</p>',
        '</article>'
      ].join('');
    }).join("");
  }

  function getPeriodRows(period) {
    const transactionsByCashier = {};
    const relevantTransactions = state.transactions.filter(function (entry) {
      return normalizeRole(entry.cashier_role) === "CASHIER" && isTransactionInPeriod(entry, period);
    });

    state.cashiers.forEach(function (cashier) {
      transactionsByCashier[cashier.id] = {
        cashierId: cashier.id,
        displayName: cashier.display_name || cashier.email || "Cashier",
        email: cashier.email,
        txCount: 0,
        sales: 0,
        cashSales: 0,
        cardSales: 0,
        lastSaleAt: null,
        lastSaleLabel: "",
        averageTicket: 0
      };
    });

    relevantTransactions.forEach(function (entry) {
      const cashierId = entry.cashier_profile_id;
      if (!cashierId || !transactionsByCashier[cashierId]) return;
      const target = transactionsByCashier[cashierId];
      target.txCount += 1;
      target.sales = roundCurrency(target.sales + entry.grand_total);
      if (entry.payment_method === "CARD") {
        target.cardSales = roundCurrency(target.cardSales + entry.grand_total);
      } else {
        target.cashSales = roundCurrency(target.cashSales + entry.grand_total);
      }
      if (!target.lastSaleAt || getTimestamp(entry) > getTimestamp(target.lastSaleAt)) {
        target.lastSaleAt = entry.created_date || parseCreatorDate(entry.business_date) || null;
        target.lastSaleLabel = target.lastSaleAt ? formatDateTime(target.lastSaleAt) : (entry.business_date || "-");
      }
    });

    return Object.keys(transactionsByCashier).map(function (cashierId) {
      const row = transactionsByCashier[cashierId];
      row.averageTicket = row.txCount ? roundCurrency(row.sales / row.txCount) : 0;
      return row;
    }).sort(function (a, b) {
      if (b.sales !== a.sales) return b.sales - a.sales;
      if (b.txCount !== a.txCount) return b.txCount - a.txCount;
      return a.displayName.localeCompare(b.displayName);
    });
  }

  function buildCashierMetrics(cashier) {
    const transactions = state.transactions.filter(function (entry) {
      return entry.cashier_profile_id === cashier.id;
    });

    return {
      daily: summarizeTransactions(transactions.filter(function (entry) { return isTransactionInPeriod(entry, "daily"); })),
      weekly: summarizeTransactions(transactions.filter(function (entry) { return isTransactionInPeriod(entry, "weekly"); })),
      monthly: summarizeTransactions(transactions.filter(function (entry) { return isTransactionInPeriod(entry, "monthly"); })),
      current: summarizeTransactions(transactions.filter(function (entry) { return isTransactionInPeriod(entry, state.period); }))
    };
  }

  function summarizeTransactions(transactions) {
    const summary = {
      sales: 0,
      txCount: 0,
      cashSales: 0,
      cardSales: 0,
      averageTicket: 0,
      lastSaleAt: null,
      lastSaleLabel: "-"
    };

    transactions.forEach(function (entry) {
      summary.txCount += 1;
      summary.sales = roundCurrency(summary.sales + entry.grand_total);
      if (entry.payment_method === "CARD") {
        summary.cardSales = roundCurrency(summary.cardSales + entry.grand_total);
      } else {
        summary.cashSales = roundCurrency(summary.cashSales + entry.grand_total);
      }
      if (!summary.lastSaleAt || getTimestamp(entry) > getTimestamp(summary.lastSaleAt)) {
        summary.lastSaleAt = entry.created_date || parseCreatorDate(entry.business_date) || null;
        summary.lastSaleLabel = summary.lastSaleAt ? formatDateTime(summary.lastSaleAt) : (entry.business_date || "-");
      }
    });

    summary.averageTicket = summary.txCount ? roundCurrency(summary.sales / summary.txCount) : 0;
    return summary;
  }
  function isTransactionInPeriod(entry, period) {
    const created = entry.created_date || parseCreatorDate(entry.business_date);
    if (!(created instanceof Date) || Number.isNaN(created.getTime())) return false;

    const now = new Date();
    const start = getPeriodStart(period, now);
    const end = getPeriodEnd(period, now);
    return created >= start && created <= end;
  }

  function getPeriodStart(period, now) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (period === "daily") return date;
    if (period === "weekly") {
      const day = date.getDay();
      const diff = day === 0 ? -6 : 1 - day;
      date.setDate(date.getDate() + diff);
      return date;
    }
    if (period === "monthly") {
      return new Date(now.getFullYear(), now.getMonth(), 1);
    }
    return date;
  }

  function getPeriodEnd(period, now) {
    if (period === "daily") {
      return endOfDay(now);
    }
    if (period === "weekly") {
      const start = getPeriodStart(period, now);
      const end = new Date(start);
      end.setDate(end.getDate() + 6);
      return endOfDay(end);
    }
    if (period === "monthly") {
      return endOfDay(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    }
    return endOfDay(now);
  }

  function renderKpiCard(label, value, subtitle) {
    return [
      '<article class="kpi-card">',
      '  <div class="kpi-label">' + escapeHtml(label) + '</div>',
      '  <div class="kpi-value">' + escapeHtml(value) + '</div>',
      '  <div class="kpi-sub">' + escapeHtml(subtitle) + '</div>',
      '</article>'
    ].join('');
  }

  function renderFocusMetric(label, value, subtitle) {
    return [
      '<div class="focus-metric">',
      '  <div class="focus-label">' + escapeHtml(label) + '</div>',
      '  <div class="focus-value">' + escapeHtml(value) + '</div>',
      '  <div class="kpi-sub">' + escapeHtml(subtitle) + '</div>',
      '</div>'
    ].join('');
  }

  function setStatus(message, tone) {
    if (!dom.status) return;
    if (!message) {
      clearStatus();
      return;
    }
    dom.status.hidden = false;
    dom.status.className = 'status-banner ' + (tone || 'info');
    dom.status.textContent = message;
  }

  function clearStatus() {
    if (!dom.status) return;
    dom.status.hidden = true;
    dom.status.className = 'status-banner';
    dom.status.textContent = '';
  }

  function getConfig() {
    return global.POSWidgetConfig || {};
  }

  function valueOf(element) {
    return element ? element.value : "";
  }

  function initializeCreateUserDefaults() {
    state.editingUserId = "";
    const nowText = formatCreatorDateTime(new Date());
    if (dom.createUserCurrency) dom.createUserCurrency.value = "MUR";
    if (dom.createUserCreatedAt) dom.createUserCreatedAt.value = nowText;
    if (dom.createUserUpdatedAt) dom.createUserUpdatedAt.value = nowText;
    if (dom.createUserMaxDiscountWithoutOverride) dom.createUserMaxDiscountWithoutOverride.value = "";
    if (dom.createUserMaxDiscountPercent) dom.createUserMaxDiscountPercent.value = "";
    if (dom.createUserPinHash) dom.createUserPinHash.value = "";
    if (dom.createUserAdminQrValue) dom.createUserAdminQrValue.value = "";
    if (dom.createUserNotes) dom.createUserNotes.value = "";
    if (dom.createUserActive) dom.createUserActive.checked = true;
    if (dom.createUserCanLogin) dom.createUserCanLogin.checked = true;
    if (dom.createUserPinEnabled) dom.createUserPinEnabled.checked = true;
    if (dom.createUserCanApplyDiscount) dom.createUserCanApplyDiscount.checked = false;
    if (dom.createUserCanOverrideClearCart) dom.createUserCanOverrideClearCart.checked = false;
    renderUserFormMeta();
    toggleCashierFields(dom.createUserRole && normalizeRole(dom.createUserRole.value) === "CASHIER");
  }

  function checkboxPayload(element, choiceLabel) {
    return element && element.checked ? [choiceLabel] : [];
  }

  function normalizeOptionalNumber(value) {
    const text = trim(value);
    return text ? roundCurrency(text) : "";
  }

  function endOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
  }

  function extractRecordId(record) {
    if (!record || typeof record !== "object") return "";
    return trim(record.ID || record.ID_string || record.row_id || record.record_id || record.id || "");
  }

  function extractLookupId(value) {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        const id = extractLookupId(value[i]);
        if (id) return id;
      }
      return "";
    }
    if (value && typeof value === "object") {
      return trim(value.ID || value.ID_string || value.row_id || value.record_id || value.id || value.value || "");
    }
    return trim(value);
  }

  function extractLookupEmail(value) {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        const email = extractLookupEmail(value[i]);
        if (email) return email;
      }
      return "";
    }
    if (value && typeof value === "object") {
      return normalizeEmail(value.Zoho_User_Email || value.zoho_user_email || value.email || "");
    }
    return normalizeEmail(value);
  }

  function extractLookupDisplay(value) {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        const display = extractLookupDisplay(value[i]);
        if (display) return display;
      }
      return "";
    }
    if (value && typeof value === "object") {
      return trim(value.display_value || value.zc_display_value || value.Display_Name || value.display_name || value.name || value.Name || "");
    }
    return trim(value);
  }

  function normalizeRole(value) {
    const role = trim(value).toUpperCase();
    return role === "ADMINISTRATOR" ? "ADMIN" : role;
  }

  function toggleCashierFields(disable) {
    const shouldDisable = !!disable;
    if (dom.createUserAdminQrValue) dom.createUserAdminQrValue.disabled = shouldDisable;
    if (dom.createUserCanOverrideClearCart) dom.createUserCanOverrideClearCart.disabled = shouldDisable;
  }

  function normalizeStatus(value) {
    return trim(value).toUpperCase();
  }

  function normalizePaymentMethod(value) {
    return trim(value).toUpperCase() === "CARD" ? "CARD" : "CASH";
  }

  function toBooleanFlexible(value) {
    if (Array.isArray(value)) return value.length > 0;
    if (value === true) return true;
    if (value === false || value == null) return false;
    const text = String(value).trim().toLowerCase();
    return text === "true" || text === "1" || text === "yes" || text === "choice 1" || text === "checked" || text === "enabled";
  }

  function toNumberFlexible(value) {
    if (Array.isArray(value)) return value.length ? toNumberFlexible(value[0]) : 0;
    if (value && typeof value === "object") {
      return toNumberFlexible(value.value || value.display_value || value.amount || value.Amount || 0);
    }
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    const cleaned = String(value || "").trim().replace(/,/g, "").replace(/[^0-9.-]/g, "");
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function roundCurrency(value) {
    return Math.round(toNumberFlexible(value) * 100) / 100;
  }

  function normalizeEmail(value) {
    return trim(value).toLowerCase();
  }

  function trim(value) {
    return typeof value === "string" ? value.trim() : String(value || "").trim();
  }

  function parseCreatorDate(value) {
    if (!value) return null;
    if (value instanceof Date) return value;

    const text = trim(value);
    if (!text) return null;
    if (text.indexOf("T") >= 0) {
      const isoDate = new Date(text);
      return Number.isNaN(isoDate.getTime()) ? null : isoDate;
    }

    const match = text.match(/^(\d{2})-([A-Za-z]{3})-(\d{4})$/);
    if (!match) return null;

    const month = monthIndex(match[2]);
    if (month < 0) return null;

    return new Date(Number(match[3]), month, Number(match[1]));
  }

  function parseCreatorDateTime(value) {
    if (!value) return null;
    if (value instanceof Date) return value;

    const text = trim(value);
    if (!text) return null;
    if (text.indexOf("T") >= 0) {
      const isoDate = new Date(text);
      return Number.isNaN(isoDate.getTime()) ? null : isoDate;
    }

    const match = text.match(/^(\d{2})-([A-Za-z]{3})-(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    if (!match) return parseCreatorDate(text);

    const month = monthIndex(match[2]);
    if (month < 0) return null;

    return new Date(
      Number(match[3]),
      month,
      Number(match[1]),
      Number(match[4] || 0),
      Number(match[5] || 0),
      Number(match[6] || 0)
    );
  }

  function monthIndex(shortName) {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return months.indexOf(shortName);
  }

  function formatCreatorDate(date) {
    const target = date instanceof Date ? date : new Date(date);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return String(target.getDate()).padStart(2, "0") + "-" + months[target.getMonth()] + "-" + String(target.getFullYear());
  }

  function formatCreatorDateTime(date) {
    const target = date instanceof Date ? date : new Date(date);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return (
      String(target.getDate()).padStart(2, "0") + "-" +
      months[target.getMonth()] + "-" +
      String(target.getFullYear()) + " " +
      String(target.getHours()).padStart(2, "0") + ":" +
      String(target.getMinutes()).padStart(2, "0") + ":" +
      String(target.getSeconds()).padStart(2, "0")
    );
  }

  function formatDateTime(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "-";
    return date.toLocaleString("en-GB", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatCurrency(value) {
    return new Intl.NumberFormat("en-MU", {
      style: "currency",
      currency: "MUR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(roundCurrency(value));
  }

  function formatDateKey(date) {
    const target = date instanceof Date ? date : null;
    if (!target || Number.isNaN(target.getTime())) return "";
    return [
      String(target.getFullYear()),
      String(target.getMonth() + 1).padStart(2, "0"),
      String(target.getDate()).padStart(2, "0")
    ].join("-");
  }

  function getTimestamp(value) {
    if (value && value.created_date instanceof Date && !Number.isNaN(value.created_date.getTime())) {
      return value.created_date.getTime();
    }
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return value.getTime();
    }
    return 0;
  }

  function getJournalTimestamp(entry) {
    return getTimestamp(parseCreatorDate(entry && entry.entry_date));
  }

  function sumBy(list, field) {
    return roundCurrency((Array.isArray(list) ? list : []).reduce(function (sum, item) {
      return sum + roundCurrency(item && item[field]);
    }, 0));
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  global.AnalysisWidgetApp = AnalysisWidgetApp;
})(typeof window !== "undefined" ? window : globalThis);
