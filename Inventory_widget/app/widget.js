// ====== CONFIG (update these to match your app link names / field names) ======
const CONFIG = {
  ownerName: "demo2metabox",
  appLinkName: "pos-v1-by-metabox-technology",
  reportLinkName: "All_Products",
  formLinkName: "Products",

  // ===== Supplier delivery forms (YOU MUST VERIFY THESE) =====
  supplierDeliveriesFormLinkName: "Supplier_Deliveries",
  supplierDeliveriesReportLinkName: "Supplier_Deliveries_Report", // <-- verify actual report link name
  supplierDeliveryItemsFormLinkName: "Supplier_Delivery_Items",

  // File/Image field used by your WorkDrive upload workflow (recommended: File Upload field)
  supplierDeliveryBillFileFieldLinkName: "Bill_Photo", // <-- change to Bill_Photo only if your workflow uses Bill_Photo

  // Header field link names in Supplier_Deliveries (match your actual form)
  supplierDeliveryHeaderFields: {
    supplierName: "Supplier_Name",
    supplierEmail: "Supplier_Email",
    deliveryDate: "Delivery_Date",                  // Date field
    billPhotoCapturedAt: "Bill_Photo_Captured_At",  // Date-Time field
    confirmedBy: "Confirmed_By",
    notes: "Notes",
    workDriveFileId: "WorkDrive_File_ID",
    workDriveFileUrl: "WorkDrive_File_URL"
  },

  // Detail field link names in Supplier_Delivery_Items (match your actual form)
  supplierDeliveryItemFields: {
    deliveryLookup: "Delivery_ID", // Lookup -> Supplier_Deliveries
    productRecordId: "Product_Record_ID",
    productName: "Product_Name",
    sku: "SKU",
    qtyReceived: "Qty_Received",
    stockBefore: "Stock_Before",
    stockAfter: "Stock_After",
    reorderAtReceipt: "Reorder_Level_At_Receipt",
    receivedDate: "Received_Date" // optional; if not in your form, code safely skips if missing
  }
};

let currentRecordId = null;
let allProducts = [];
let creatorInited = false;
let inventoryAppBootstrapped = false;
let externalLogoutHandler = null;

let viewMode = "inventory"; // inventory | recycle | analysis | supplier
const selectedIds = new Set();
let selectedSupplierKey = null;

// Delivery modal state
let deliveryModalState = {
  isOpen: false,
  supplierKey: null,
  supplierSnapshot: null,
  confirmedBy: "",
  deliveryDate: "",
  capturedAt: ""
};

// ====== Category options ======
const CATEGORY_OPTIONS = [
  "Computing",
  "Mobile Devices",
  "Audio",
  "Visual/Display Devices",
  "Home Appliances",
  "Networking",
  "Storage",
  "Gaming",
  "Power",
  "Security"
];

// ====== Helpers ======
function $(id) { return document.getElementById(id); }

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function intNum(v) {
  return Math.floor(num(v));
}

function formatMoney(v) {
  const n = Number(v);
  return `$${(Number.isFinite(n) ? n : 0).toFixed(2)}`;
}

function textVal(v) {
  if (v == null) return "";
  if (typeof v === "object") {
    return String(v.display_value ?? v.value ?? v.text ?? "");
  }
  return String(v);
}

function safeTrim(v, fallback = "") {
  const s = textVal(v).trim();
  return s || fallback;
}

function extractId(rec) {
  if (!rec || typeof rec !== "object") return null;
  return rec.ID ?? rec.Id ?? rec.id ?? null;
}

function debounce(fn, ms = 250) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function setText(id, value) {
  const el = $(id);
  if (el) el.textContent = value;
}

function appendCell(tr, value, className = "") {
  const td = document.createElement("td");
  if (className) td.className = className;
  td.textContent = value;
  tr.appendChild(td);
  return td;
}

function appendEmptyRow(tbody, colSpan, message) {
  if (!tbody) return;
  tbody.innerHTML = "";
  const tr = document.createElement("tr");
  const td = document.createElement("td");
  td.colSpan = colSpan;
  td.className = "empty-cell";
  td.textContent = message;
  tr.appendChild(td);
  tbody.appendChild(tr);
}

function setPanelOpen(open) {
  const panel = $("sidePanel");
  const content = $("mainContent");
  if (panel) panel.style.display = open ? "block" : "none";
  if (content) content.classList.toggle("panel-hidden", !open);
}

function formatCreatorDate(d = new Date()) {
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const dd = String(d.getDate()).padStart(2, "0");
  const mmm = months[d.getMonth()];
  const yyyy = d.getFullYear();
  return `${dd}-${mmm}-${yyyy}`;
}

function formatCreatorDateTime(d = new Date()) {
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const dd = String(d.getDate()).padStart(2, "0");
  const mmm = months[d.getMonth()];
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${dd}-${mmm}-${yyyy} ${hh}:${mm}:${ss}`;
}

function isSoftDeleted(rec) {
  const raw = rec?.Is_Deleted ?? rec?.["Is_Deleted"];
  const v = textVal(raw).trim().toLowerCase();
  return v === "true" || v === "yes" || v === "1";
}

function isLowStock(rec) {
  const stock = num(rec?.Stock);
  const reorder = num(rec?.Reorder_Level);
  return reorder > 0 && stock <= reorder;
}

function supplierDisplayName(s) {
  return safeTrim(s?.name, "Unknown Supplier");
}

function supplierEmailOrDash(s) {
  return safeTrim(s?.email, "—");
}

function setStatus(msg = "", type = "") {
  const el = $("deliveryStatusText");
  if (!el) return;
  el.textContent = msg;
  el.className = "delivery-status";
  if (type) el.classList.add(type);
}

// ====== Creator SDK ======
async function initCreatorOnce() {
  if (creatorInited) return;
  if (!window.ZOHO || !ZOHO.CREATOR || !ZOHO.CREATOR.API) {
    throw new Error("ZOHO Creator Widget SDK not available.");
  }
  if (!window.__creatorWidgetInitPromise) {
    window.__creatorWidgetInitPromise = Promise.resolve().then(() => ZOHO.CREATOR.init());
  }
  await window.__creatorWidgetInitPromise;
  creatorInited = true;
}

function base() {
  return { ownerName: CONFIG.ownerName, appName: CONFIG.appLinkName };
}

async function getCurrentUserNameSafe() {
  try {
    if (ZOHO?.CREATOR?.getUserInfo) {
      const info = await ZOHO.CREATOR.getUserInfo();
      const name = info?.user?.display_name || info?.user?.name || info?.display_name || info?.name;
      if (name) return String(name);
    }
  } catch (_) {}
  return "Widget User";
}

// ====== API - Products ======
async function loadProducts() {
  await initCreatorOnce();

  const pageSize = 200;
  const maxPages = 25; // up to 5000 rows
  let page = 1;
  let all = [];

  while (page <= maxPages) {
    const resp = await ZOHO.CREATOR.API.getAllRecords({
      ...base(),
      reportName: CONFIG.reportLinkName,
      page,
      pageSize
    });

    const chunk = Array.isArray(resp?.data) ? resp.data : [];
    all = all.concat(chunk);

    if (chunk.length < pageSize) break;
    page += 1;
  }

  allProducts = all;

  buildFilterCategoryOptions();
  buildFilterSupplierOptions();

  selectedIds.clear();
  updateDeleteRestoreButtonUI();

  if (viewMode === "analysis") renderAnalysis();
  else if (viewMode === "supplier") renderSupplierPage();
  else applyFiltersAndSearch();

  updateAnalyticsCards();
  updateModeUI();
}

async function addProduct(fields) {
  await initCreatorOnce();
  return ZOHO.CREATOR.API.addRecord({
    ...base(),
    formName: CONFIG.formLinkName,
    data: { data: fields }
  });
}

async function updateProduct(recordId, fields) {
  await initCreatorOnce();
  return ZOHO.CREATOR.API.updateRecord({
    ...base(),
    reportName: CONFIG.reportLinkName,
    id: String(recordId),
    data: { data: fields }
  });
}

// ====== API - Supplier Deliveries / Delivery Items ======
async function addSupplierDelivery(fields) {
  await initCreatorOnce();
  return ZOHO.CREATOR.API.addRecord({
    ...base(),
    formName: CONFIG.supplierDeliveriesFormLinkName,
    data: { data: fields }
  });
}

async function updateSupplierDelivery(recordId, fields) {
  await initCreatorOnce();
  return ZOHO.CREATOR.API.updateRecord({
    ...base(),
    reportName: CONFIG.supplierDeliveriesReportLinkName,
    id: String(recordId),
    data: { data: fields }
  });
}

async function addSupplierDeliveryItem(fields) {
  await initCreatorOnce();
  return ZOHO.CREATOR.API.addRecord({
    ...base(),
    formName: CONFIG.supplierDeliveryItemsFormLinkName,
    data: { data: fields }
  });
}

function extractAddedRecordId(addResp) {
  // Try common response shapes
  const candidates = [
    addResp?.data?.ID,
    addResp?.data?.Id,
    addResp?.data?.id,
    addResp?.data?.result?.ID,
    addResp?.result?.ID,
    addResp?.ID,
    addResp?.id
  ];

  for (const c of candidates) {
    if (c != null && `${c}`.trim() !== "") return c;
  }

  // Some Creator responses return first record inside data array
  if (Array.isArray(addResp?.data) && addResp.data.length) {
    const rec = addResp.data[0];
    const id = extractId(rec);
    if (id != null) return id;
  }

  console.warn("Could not extract record ID from addRecord response:", addResp);
  return null;
}

/**
 * Uploads the bill file/image to the Supplier_Deliveries record.
 * IMPORTANT: If your SDK method signature differs, adjust only this function.
 */
async function uploadDeliveryBillFileToCreator(deliveryRecordId, fileObj) {
  if (!fileObj) return null;

  await initCreatorOnce();

  if (!ZOHO?.CREATOR?.API?.uploadFile) {
    throw new Error(
      "ZOHO.CREATOR.API.uploadFile is not available in this widget SDK. " +
      "Please adjust uploadDeliveryBillFileToCreator() for your SDK version."
    );
  }

  // Attempt common signature (may vary by SDK version)
  return ZOHO.CREATOR.API.uploadFile({
    ...base(),
    reportName: CONFIG.supplierDeliveriesReportLinkName, // verify this report link name
    id: String(deliveryRecordId),
    fieldName: CONFIG.supplierDeliveryBillFileFieldLinkName, // e.g. Bill_File
    file: fileObj
  });
}

// ====== Category dropdown (form) ======
function initCategoryDropdown() {
  const el = $("Category");
  if (!el) return;

  el.innerHTML = "";
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Select a category...";
  el.appendChild(placeholder);

  CATEGORY_OPTIONS.forEach((opt) => {
    const o = document.createElement("option");
    o.value = opt;
    o.textContent = opt;
    el.appendChild(o);
  });
}

function buildFilterCategoryOptions() {
  const el = $("filterCategory");
  if (!el) return;

  const current = el.value || "";
  el.innerHTML = "";

  const allOpt = document.createElement("option");
  allOpt.value = "";
  allOpt.textContent = "All categories";
  el.appendChild(allOpt);

  CATEGORY_OPTIONS.forEach((c) => {
    const o = document.createElement("option");
    o.value = c;
    o.textContent = c;
    el.appendChild(o);
  });

  el.value = current;
}

function buildFilterSupplierOptions() {
  const el = $("filterSupplier");
  if (!el) return;

  const current = el.value || "";
  el.innerHTML = "";

  const allOpt = document.createElement("option");
  allOpt.value = "";
  allOpt.textContent = "All suppliers";
  el.appendChild(allOpt);

  const suppliers = Array.from(new Set(
    (allProducts || [])
      .map((p) => safeTrim(p.Supplier))
      .filter(Boolean)
  )).sort((a, b) => a.localeCompare(b));

  suppliers.forEach((s) => {
    const o = document.createElement("option");
    o.value = s;
    o.textContent = s;
    el.appendChild(o);
  });

  el.value = current;
}

// ====== Product form ======
function clearForm() {
  currentRecordId = null;
  setText("panelTitle", "Add/Edit Product");

  $("Product_Name").value = "";
  $("Description").value = "";
  $("SKU").value = "";
  $("Supplier").value = "";
  $("Category").value = "";
  $("Email").value = "";
  $("Cost_Price").value = "";
  $("Profit_Margin_Percent").value = "";
  $("Selling_Price").value = "";
  $("Stock").value = "";
  $("Reorder_Level").value = "";
  $("Auto_Calc_Prie").checked = false;
  $("Books_Last_Response").value = "";
  $("Books_Items_ID").value = "";

  updateSellingPriceUX();
}

function updateSellingPriceUX() {
  const auto = $("Auto_Calc_Prie").checked;
  const sell = $("Selling_Price");
  const sellHint = $("sellHint");

  if (auto) {
    sell.disabled = true;
    sellHint.textContent = "Auto-calculated from Cost Price and Profit Margin.";

    const cp = num($("Cost_Price").value);
    const margin = num($("Profit_Margin_Percent").value);

    if (cp > 0 && margin >= 0) {
      sell.value = (cp * (1 + margin / 100)).toFixed(2);
    } else {
      sell.value = "";
    }
  } else {
    sell.disabled = false;
    sellHint.textContent = "";
  }
}

function getFormData() {
  return {
    Product_Name: $("Product_Name").value.trim(),
    Description: $("Description").value.trim(),
    SKU: $("SKU").value.trim(),
    Supplier: $("Supplier").value.trim(),
    Category: $("Category").value.trim(),
    Email: $("Email").value.trim(),

    Cost_Price: num($("Cost_Price").value),
    Profit_Margin_Percent: num($("Profit_Margin_Percent").value),
    Selling_Price: num($("Selling_Price").value),
    Stock: intNum($("Stock").value),
    Reorder_Level: intNum($("Reorder_Level").value),
    Auto_Calc_Prie: $("Auto_Calc_Prie").checked,

    Is_Deleted: "false"
  };
}

function fillFormFromRecord(rec) {
  currentRecordId = extractId(rec);
  if (!currentRecordId) {
    alert("Cannot edit: record ID not found.");
    return;
  }

  setText("panelTitle", "Edit Product");

  $("Product_Name").value = textVal(rec.Product_Name);
  $("Description").value = textVal(rec.Description);
  $("SKU").value = textVal(rec.SKU);
  $("Supplier").value = textVal(rec.Supplier);
  $("Category").value = textVal(rec.Category);
  $("Email").value = textVal(rec.Email);

  $("Cost_Price").value = rec.Cost_Price ?? "";
  $("Profit_Margin_Percent").value = rec.Profit_Margin_Percent ?? "";
  $("Selling_Price").value = rec.Selling_Price ?? "";
  $("Stock").value = rec.Stock ?? "";
  $("Reorder_Level").value = rec.Reorder_Level ?? "";

  const autoRaw = rec.Auto_Calc_Prie;
  $("Auto_Calc_Prie").checked = (autoRaw === true || String(autoRaw).toLowerCase() === "true");

  $("Books_Last_Response").value = textVal(rec.Books_Last_Response);
  $("Books_Items_ID").value = textVal(rec.Books_Items_ID);

  updateSellingPriceUX();
  setPanelOpen(true);
}

// ====== View modes ======
function setViewMode(mode) {
  if (["inventory", "recycle", "analysis", "supplier"].includes(mode)) viewMode = mode;
  else viewMode = "inventory";

  selectedIds.clear();
  updateDeleteRestoreButtonUI();
  updateModeUI();

  if (viewMode === "analysis") {
    setPanelOpen(false);
    renderAnalysis();
    return;
  }

  if (viewMode === "supplier") {
    setPanelOpen(false);
    renderSupplierPage();
    return;
  }

  if (viewMode === "recycle") setPanelOpen(false);
  applyFiltersAndSearch();
}

function updateModeUI() {
  const inventoryWrap = $("inventoryWrap");
  const analysisWrap = $("analysisWrap");
  const supplierWrap = $("supplierWrap");
  const kpiWrap = $("kpiWrap");

  const isInventory = viewMode === "inventory";
  const isRecycle = viewMode === "recycle";
  const isAnalysis = viewMode === "analysis";
  const isSupplier = viewMode === "supplier";

  if ($("btnBackToInventory")) $("btnBackToInventory").style.display = isInventory ? "none" : "inline-flex";
  if ($("btnAddNew")) $("btnAddNew").style.display = isInventory ? "inline-flex" : "none";

  if (inventoryWrap) inventoryWrap.style.display = (isInventory || isRecycle) ? "block" : "none";
  if (analysisWrap) analysisWrap.style.display = isAnalysis ? "block" : "none";
  if (supplierWrap) supplierWrap.style.display = isSupplier ? "block" : "none";

  if (kpiWrap) kpiWrap.style.display = isSupplier ? "none" : "grid";

  if (isInventory) {
    setText("pageTitle", "Inventory");
    setText("modeBadge", "Inventory");
    updateDeleteRestoreButtonUI();
  } else if (isRecycle) {
    setText("pageTitle", "Recycle Bin");
    setText("modeBadge", "Recycle Bin");
    updateDeleteRestoreButtonUI();
  } else if (isAnalysis) {
    setText("pageTitle", "Analysis");
    setText("modeBadge", "Analysis");
    if ($("btnDeleteSelected")) $("btnDeleteSelected").style.display = "none";
  } else {
    setText("pageTitle", "Supplier");
    setText("modeBadge", "Supplier");
    if ($("btnDeleteSelected")) $("btnDeleteSelected").style.display = "none";
  }
}

function getCurrentModeList() {
  const list = allProducts.slice();
  if (viewMode === "recycle") return list.filter((p) => isSoftDeleted(p));
  return list.filter((p) => !isSoftDeleted(p));
}

// ====== Inventory Table ======
function renderTable(list) {
  const tbody = $("productsTbody");
  if (!tbody) return;
  tbody.innerHTML = "";

  if (!list.length) {
    appendEmptyRow(tbody, 7, viewMode === "recycle" ? "No deleted items found." : "No products found.");
    return;
  }

  list.forEach((p) => {
    const rid = extractId(p);
    const ridStr = rid != null ? String(rid) : "";

    const tr = document.createElement("tr");

    const tdChk = document.createElement("td");
    tdChk.className = "checkbox-cell";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.dataset.id = ridStr;
    if (ridStr && selectedIds.has(ridStr)) checkbox.checked = true;
    tdChk.appendChild(checkbox);
    tr.appendChild(tdChk);

    checkbox.addEventListener("change", () => {
      if (!ridStr) return;
      if (checkbox.checked) selectedIds.add(ridStr);
      else selectedIds.delete(ridStr);
      updateDeleteRestoreButtonUI();
    });

    appendCell(tr, safeTrim(p.Product_Name, "—"));
    appendCell(tr, safeTrim(p.SKU, "—"));
    appendCell(tr, formatMoney(num(p.Selling_Price)));
    appendCell(tr, formatMoney(num(p.Cost_Price)));
    appendCell(tr, String(intNum(p.Stock)));
    appendCell(tr, safeTrim(p.Supplier, "—"));

    tr.addEventListener("click", (e) => {
      if (e.target && e.target.tagName === "INPUT") return;
      if (viewMode !== "inventory") return;
      fillFormFromRecord(p);
    });

    tbody.appendChild(tr);
  });
}

function applyFiltersAndSearch() {
  if (viewMode !== "inventory" && viewMode !== "recycle") return;

  const q = ($("searchInput")?.value || "").trim().toLowerCase();
  const cat = ($("filterCategory")?.value || "").trim().toLowerCase();
  const sup = ($("filterSupplier")?.value || "").trim().toLowerCase();

  let list = getCurrentModeList();

  if (cat) list = list.filter((p) => safeTrim(p.Category).toLowerCase() === cat);
  if (sup) list = list.filter((p) => safeTrim(p.Supplier).toLowerCase() === sup);

  if (q) {
    list = list.filter((p) => {
      const fields = [
        safeTrim(p.Product_Name),
        safeTrim(p.SKU),
        safeTrim(p.Supplier),
        safeTrim(p.Category),
        safeTrim(p.Email)
      ].map((s) => s.toLowerCase());
      return fields.some((s) => s.includes(q));
    });
  }

  renderTable(list);

  const totalModeCount = getCurrentModeList().length;
  const label = (viewMode === "recycle") ? "deleted item(s)" : "item(s)";
  setText("tableFooter", `Showing ${list.length} of ${totalModeCount} ${label}`);
}

// ====== Soft Delete / Restore ======
function updateDeleteRestoreButtonUI() {
  const btn = $("btnDeleteSelected");
  if (!btn) return;

  if (viewMode !== "inventory" && viewMode !== "recycle") {
    btn.style.display = "none";
    return;
  }
  if (selectedIds.size === 0) {
    btn.style.display = "none";
    return;
  }

  btn.style.display = "inline-flex";
  btn.textContent = (viewMode === "recycle") ? "Restore" : "Delete";
}

async function onDeleteOrRestoreSelected() {
  if (selectedIds.size === 0) return;

  const isDeleting = (viewMode !== "recycle");
  const msg = isDeleting ? "Move selected products to Recycle Bin?" : "Restore selected products back to Inventory?";
  if (!confirm(msg)) return;

  try {
    const deletedBy = await getCurrentUserNameSafe();
    const deletedAt = formatCreatorDateTime(new Date());

    for (const id of selectedIds) {
      const payload = isDeleting
        ? { Is_Deleted: "true", Deleted_At: deletedAt, Deleted_By: deletedBy }
        : { Is_Deleted: "false", Deleted_At: null, Deleted_By: "" };

      await updateProduct(id, payload);
    }

    selectedIds.clear();
    updateDeleteRestoreButtonUI();
    await loadProducts();
  } catch (err) {
    console.error("Delete/Restore failed:", err);
    alert("Delete/Restore failed. Check console.");
  }
}

// ====== KPI ======
function updateAnalyticsCards() {
  const active = allProducts.filter((p) => !isSoftDeleted(p));

  setText("totalProductsValue", String(active.length));

  const costValue = active.reduce((sum, p) => sum + (num(p.Cost_Price) * num(p.Stock)), 0);
  setText("inventoryValue", formatMoney(costValue));

  const profitPotential = active.reduce((sum, p) => sum + ((num(p.Selling_Price) - num(p.Cost_Price)) * num(p.Stock)), 0);
  setText("profitPotentialValue", formatMoney(profitPotential));

  const lowStockCount = active.filter((p) => isLowStock(p)).length;
  setText("lowStockValue", String(lowStockCount));
}

// ====== Analysis page ======
function renderAnalysis() {
  const active = allProducts.filter((p) => !isSoftDeleted(p));

  const costValue = active.reduce((s, p) => s + (num(p.Cost_Price) * num(p.Stock)), 0);
  const retailValue = active.reduce((s, p) => s + (num(p.Selling_Price) * num(p.Stock)), 0);
  const profit = active.reduce((s, p) => s + ((num(p.Selling_Price) - num(p.Cost_Price)) * num(p.Stock)), 0);
  const margin = retailValue > 0 ? (profit / retailValue) * 100 : 0;

  setText("bdCostValue", formatMoney(costValue));
  setText("bdRetailValue", formatMoney(retailValue));
  setText("bdProfit", formatMoney(profit));
  setText("bdMargin", `${margin.toFixed(1)}%`);

  const byCategory = {};
  for (const p of active) {
    const cat = safeTrim(p.Category, "Uncategorized");
    const stock = num(p.Stock);
    const cost = num(p.Cost_Price);
    const sell = num(p.Selling_Price);

    if (!byCategory[cat]) byCategory[cat] = { products: 0, stock: 0, costValue: 0, retailValue: 0, profit: 0 };
    byCategory[cat].products += 1;
    byCategory[cat].stock += stock;
    byCategory[cat].costValue += cost * stock;
    byCategory[cat].retailValue += sell * stock;
    byCategory[cat].profit += (sell - cost) * stock;
  }

  const catRows = Object.entries(byCategory)
    .map(([cat, v]) => ({ cat, ...v }))
    .sort((a, b) => b.costValue - a.costValue);

  const catTbody = $("catAnalyticsTbody");
  if (!catRows.length) appendEmptyRow(catTbody, 6, "No active inventory data to analyze.");
  else {
    catTbody.innerHTML = "";
    catRows.forEach((r) => {
      const tr = document.createElement("tr");
      appendCell(tr, r.cat);
      appendCell(tr, String(r.products));
      appendCell(tr, String(r.stock));
      appendCell(tr, formatMoney(r.costValue));
      appendCell(tr, formatMoney(r.retailValue));
      appendCell(tr, formatMoney(r.profit));
      catTbody.appendChild(tr);
    });
  }

  const top5 = active.map((p) => {
    const stock = num(p.Stock), cost = num(p.Cost_Price), sell = num(p.Selling_Price);
    return {
      name: safeTrim(p.Product_Name, "—"),
      sku: safeTrim(p.SKU, "—"),
      supplier: safeTrim(p.Supplier, "—"),
      stock, costValue: cost * stock, retailValue: sell * stock, profit: (sell - cost) * stock
    };
  }).sort((a, b) => b.costValue - a.costValue).slice(0, 5);

  const topTbody = $("top5Tbody");
  if (!top5.length) appendEmptyRow(topTbody, 8, "No active products to rank.");
  else {
    topTbody.innerHTML = "";
    top5.forEach((r, idx) => {
      const tr = document.createElement("tr");
      appendCell(tr, String(idx + 1));
      appendCell(tr, r.name);
      appendCell(tr, r.sku);
      appendCell(tr, r.supplier);
      appendCell(tr, String(r.stock));
      appendCell(tr, formatMoney(r.costValue));
      appendCell(tr, formatMoney(r.retailValue));
      appendCell(tr, formatMoney(r.profit));
      topTbody.appendChild(tr);
    });
  }

  drawCategoryChart(catRows);
  setText("chartNote", catRows.length ? `Top category by cost value: ${catRows[0].cat}` : "No active inventory data to chart.");
}

function drawCategoryChart(catRows) {
  const canvas = $("catChart");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (!Array.isArray(catRows) || !catRows.length) {
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.font = "14px Arial";
    ctx.fillText("No category data", 20, 40);
    return;
  }

  const w = canvas.width, h = canvas.height, padding = 40;
  const rows = catRows.slice(0, 8);
  const values = rows.map((r) => r.costValue);
  const maxV = Math.max(1, ...values);

  ctx.strokeStyle = "rgba(0,0,0,0.15)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padding, h - padding);
  ctx.lineTo(w - 10, h - padding);
  ctx.stroke();

  const gap = 12;
  const count = rows.length;
  const avail = (w - padding - 20) - ((count - 1) * gap);
  const barW = Math.max(18, avail / count);
  let x = padding;

  rows.forEach((r) => {
    const barH = ((r.costValue / maxV) * (h - padding - 30));
    const y = (h - padding) - barH;

    ctx.fillStyle = "rgba(75,137,220,0.85)";
    ctx.fillRect(x, y, barW, barH);

    ctx.fillStyle = "rgba(0,0,0,0.75)";
    ctx.font = "12px Arial";
    const label = r.cat.length > 10 ? `${r.cat.slice(0, 10)}…` : r.cat;
    ctx.fillText(label, x, h - padding + 16);

    x += barW + gap;
  });

  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.font = "12px Arial";
  ctx.fillText("Cost Value", 10, 18);
}

// ====== Supplier data + render ======
function getActiveProducts() {
  return allProducts.filter((p) => !isSoftDeleted(p));
}

function buildSupplierDataset() {
  const active = getActiveProducts();
  const map = new Map();

  active.forEach((p) => {
    const supplierName = safeTrim(p.Supplier, "Unknown Supplier");
    const email = safeTrim(p.Email);
    const key = `${supplierName.toLowerCase()}|${email.toLowerCase() || "-"}`;

    if (!map.has(key)) {
      map.set(key, {
        key,
        name: supplierName,
        email,
        products: [],
        productCount: 0,
        totalStock: 0,
        costValue: 0,
        retailValue: 0,
        profit: 0,
        lowStockCount: 0,
        lowStockUnitsNeeded: 0
      });
    }

    const s = map.get(key);
    const stock = num(p.Stock);
    const reorder = num(p.Reorder_Level);
    const cost = num(p.Cost_Price);
    const sell = num(p.Selling_Price);
    const low = isLowStock(p);
    const unitsNeeded = low ? Math.max(0, reorder - stock) : 0;

    const prod = {
      record: p,
      id: extractId(p),
      name: safeTrim(p.Product_Name, "—"),
      sku: safeTrim(p.SKU, "—"),
      category: safeTrim(p.Category, "Uncategorized"),
      stock,
      reorder,
      cost,
      sell,
      email: safeTrim(p.Email),
      lowStock: low,
      unitsNeeded,
      costValue: cost * stock,
      retailValue: sell * stock,
      profit: (sell - cost) * stock
    };

    s.products.push(prod);
    s.productCount += 1;
    s.totalStock += stock;
    s.costValue += prod.costValue;
    s.retailValue += prod.retailValue;
    s.profit += prod.profit;
    if (low) {
      s.lowStockCount += 1;
      s.lowStockUnitsNeeded += unitsNeeded;
    }
    if (!s.email && prod.email) s.email = prod.email;
  });

  const arr = Array.from(map.values()).sort((a, b) => b.costValue - a.costValue);
  arr.forEach((s) => {
    s.products.sort((a, b) => b.costValue - a.costValue);
    s.lowStockItems = s.products.filter((p) => p.lowStock);
  });

  return arr;
}

function supplierMatchesSearch(supplier, q) {
  if (!q) return true;
  const ql = q.toLowerCase();
  if (supplier.name.toLowerCase().includes(ql)) return true;
  if ((supplier.email || "").toLowerCase().includes(ql)) return true;
  return supplier.products.some((p) =>
    [p.name, p.sku, p.category].some((v) => (v || "").toLowerCase().includes(ql))
  );
}

function buildSupplierMailto(supplier) {
  if (!supplier?.email) return null;

  const lowItems = (supplier.lowStockItems || []);
  const subject = `Reorder Request - ${supplierDisplayName(supplier)}`;

  let body = `Hello ${supplierDisplayName(supplier)},%0D%0A%0D%0A`;
  body += `We would like to request stock replenishment for the following item(s):%0D%0A`;

  if (lowItems.length) {
    lowItems.forEach((item, idx) => {
      const needed = 30; // fixed reorder quantity (per your preference)
      body += `${idx + 1}. ${item.name} (SKU: ${item.sku || "-"}) - Current: ${item.stock}, Reorder Level: ${item.reorder}, Requested Qty: ${needed}%0D%0A`;
    });
  } else {
    body += `- Please share updated stock availability / price list.%0D%0A`;
  }

  body += `%0D%0AThank you.%0D%0A`;
  return `mailto:${encodeURIComponent(supplier.email)}?subject=${encodeURIComponent(subject)}&body=${body}`;
}

function renderSupplierPage() {
  const allSuppliers = buildSupplierDataset();
  const q = ($("supplierSearchInput")?.value || "").trim();
  const suppliers = allSuppliers.filter((s) => supplierMatchesSearch(s, q));

  const totalLowSuppliers = allSuppliers.filter((s) => s.lowStockCount > 0).length;
  const totalLowItems = allSuppliers.reduce((sum, s) => sum + s.lowStockCount, 0);
  const totalCostValue = allSuppliers.reduce((sum, s) => sum + s.costValue, 0);

  setText("supTotalSuppliersValue", String(allSuppliers.length));
  setText("supCostValue", formatMoney(totalCostValue));
  setText("supLowSupplierCount", String(totalLowSuppliers));
  setText("supLowItemCount", String(totalLowItems));

  if (!selectedSupplierKey || !suppliers.some((s) => s.key === selectedSupplierKey)) {
    selectedSupplierKey = suppliers[0]?.key || null;
  }
  const selectedSupplier = suppliers.find((s) => s.key === selectedSupplierKey) || null;

  renderSupplierSummaryTable(suppliers, allSuppliers.length);
  renderSupplierDetail(selectedSupplier);
  renderSupplierAnalyticsTables(suppliers.length ? suppliers : allSuppliers);
  updateSupplierActionButtons(selectedSupplier);
}

function renderSupplierSummaryTable(suppliers, totalSuppliersCount) {
  const tbody = $("supplierTbody");
  if (!tbody) return;

  if (!suppliers.length) {
    appendEmptyRow(tbody, 9, "No suppliers match your search.");
  } else {
    tbody.innerHTML = "";
    suppliers.forEach((s) => {
      const tr = document.createElement("tr");
      if (selectedSupplierKey === s.key) tr.classList.add("row-selected");

      appendCell(tr, supplierDisplayName(s));
      appendCell(tr, supplierEmailOrDash(s));
      appendCell(tr, String(s.productCount));
      appendCell(tr, String(s.totalStock));
      appendCell(tr, formatMoney(s.costValue));
      appendCell(tr, formatMoney(s.retailValue));
      appendCell(tr, formatMoney(s.profit));
      appendCell(tr, String(s.lowStockCount));

      const tdAction = document.createElement("td");
      const actionWrap = document.createElement("div");
      actionWrap.className = "row-actions";

      const btnOpen = document.createElement("button");
      btnOpen.type = "button";
      btnOpen.className = "btn small";
      btnOpen.textContent = "Open";
      btnOpen.addEventListener("click", (e) => {
        e.stopPropagation();
        selectedSupplierKey = s.key;
        renderSupplierPage();
      });
      actionWrap.appendChild(btnOpen);

      const btnConfirm = document.createElement("button");
      btnConfirm.type = "button";
      btnConfirm.className = "btn small";
      btnConfirm.textContent = "Confirm";
      btnConfirm.disabled = s.lowStockCount === 0;
      btnConfirm.addEventListener("click", (e) => {
        e.stopPropagation();
        openDeliveryModalForSupplier(s.key);
      });
      actionWrap.appendChild(btnConfirm);

      const btnEmail = document.createElement("button");
      btnEmail.type = "button";
      btnEmail.className = "btn small primary";
      btnEmail.textContent = "Email";
      btnEmail.disabled = !s.email;
      btnEmail.addEventListener("click", (e) => {
        e.stopPropagation();
        openSupplierEmail(s);
      });
      actionWrap.appendChild(btnEmail);

      tdAction.appendChild(actionWrap);
      tr.appendChild(tdAction);

      tr.addEventListener("click", () => {
        selectedSupplierKey = s.key;
        renderSupplierPage();
      });

      tbody.appendChild(tr);
    });
  }

  setText("supplierTableFooter", `Showing ${suppliers.length} of ${totalSuppliersCount} supplier(s)`);
}

function renderSupplierDetail(supplier) {
  setText("supplierDetailTitle", supplier ? supplierDisplayName(supplier) : "Supplier Details");
  setText("supplierDetailSub", supplier ? `Email: ${supplierEmailOrDash(supplier)}` : "Select a supplier to view details.");

  const meta = $("supplierDetailMeta");
  if (meta) {
    meta.innerHTML = "";
    if (!supplier) {
      const row = document.createElement("div");
      row.className = "meta-row";
      const l = document.createElement("div");
      l.className = "meta-label"; l.textContent = "Status";
      const v = document.createElement("div");
      v.className = "meta-value"; v.textContent = "No supplier selected";
      row.appendChild(l); row.appendChild(v);
      meta.appendChild(row);
    } else {
      const rows = [
        ["Products", String(supplier.productCount)],
        ["Stock Units", String(supplier.totalStock)],
        ["Cost Valuation", formatMoney(supplier.costValue)],
        ["Retail Valuation", formatMoney(supplier.retailValue)],
        ["Profit Potential", formatMoney(supplier.profit)],
        ["Low-Stock Items", String(supplier.lowStockCount)]
      ];
      rows.forEach(([label, value]) => {
        const row = document.createElement("div");
        row.className = "meta-row";
        const l = document.createElement("div");
        l.className = "meta-label"; l.textContent = label;
        const v = document.createElement("div");
        v.className = "meta-value"; v.textContent = value;
        row.appendChild(l); row.appendChild(v);
        meta.appendChild(row);
      });
    }
  }

  const lowTbody = $("supplierLowStockTbody");
  if (!supplier) appendEmptyRow(lowTbody, 5, "Select a supplier first.");
  else if (!supplier.lowStockItems.length) appendEmptyRow(lowTbody, 5, "No low-stock items for this supplier.");
  else {
    lowTbody.innerHTML = "";
    supplier.lowStockItems.forEach((p) => {
      const tr = document.createElement("tr");
      appendCell(tr, p.name);
      appendCell(tr, p.sku || "—");
      appendCell(tr, String(p.stock));
      appendCell(tr, String(p.reorder));
      appendCell(tr, String(Math.max(0, p.reorder - p.stock)));
      lowTbody.appendChild(tr);
    });
  }

  const prodTbody = $("supplierProductsTbody");
  if (!supplier) appendEmptyRow(prodTbody, 5, "Select a supplier first.");
  else if (!supplier.products.length) appendEmptyRow(prodTbody, 5, "No products for this supplier.");
  else {
    prodTbody.innerHTML = "";
    supplier.products.slice(0, 10).forEach((p) => {
      const tr = document.createElement("tr");
      appendCell(tr, p.name);
      appendCell(tr, p.sku || "—");
      appendCell(tr, p.category || "Uncategorized");
      appendCell(tr, String(p.stock));
      appendCell(tr, formatMoney(p.costValue));
      prodTbody.appendChild(tr);
    });
  }
}

function renderSupplierAnalyticsTables(suppliersForView) {
  const topBody = $("supplierTopValueTbody");
  const topSuppliers = [...suppliersForView].sort((a, b) => b.costValue - a.costValue).slice(0, 5);

  if (!topSuppliers.length) appendEmptyRow(topBody, 6, "No supplier analytics data.");
  else {
    topBody.innerHTML = "";
    topSuppliers.forEach((s, idx) => {
      const tr = document.createElement("tr");
      appendCell(tr, String(idx + 1));
      appendCell(tr, supplierDisplayName(s));
      appendCell(tr, String(s.productCount));
      appendCell(tr, String(s.totalStock));
      appendCell(tr, formatMoney(s.costValue));
      appendCell(tr, formatMoney(s.retailValue));
      topBody.appendChild(tr);
    });
  }

  const lowBody = $("supplierLowStockBySupplierTbody");
  const lowSuppliers = [...suppliersForView]
    .filter((s) => s.lowStockCount > 0)
    .sort((a, b) => b.lowStockCount - a.lowStockCount || b.lowStockUnitsNeeded - a.lowStockUnitsNeeded);

  if (!lowSuppliers.length) appendEmptyRow(lowBody, 5, "No suppliers currently have low-stock items.");
  else {
    lowBody.innerHTML = "";
    lowSuppliers.forEach((s) => {
      const tr = document.createElement("tr");
      appendCell(tr, supplierDisplayName(s));
      appendCell(tr, String(s.lowStockCount));
      appendCell(tr, String(s.lowStockUnitsNeeded));
      appendCell(tr, s.email || "—");

      const tdAct = document.createElement("td");
      const wrap = document.createElement("div");
      wrap.className = "row-actions";

      const btnConfirm = document.createElement("button");
      btnConfirm.type = "button";
      btnConfirm.className = "btn small";
      btnConfirm.textContent = "Confirm";
      btnConfirm.addEventListener("click", (e) => {
        e.stopPropagation();
        openDeliveryModalForSupplier(s.key);
      });
      wrap.appendChild(btnConfirm);

      const btnEmail = document.createElement("button");
      btnEmail.type = "button";
      btnEmail.className = "btn small primary";
      btnEmail.textContent = "Email";
      btnEmail.disabled = !s.email;
      btnEmail.addEventListener("click", (e) => {
        e.stopPropagation();
        openSupplierEmail(s);
      });
      wrap.appendChild(btnEmail);

      tdAct.appendChild(wrap);
      tr.appendChild(tdAct);

      tr.addEventListener("click", () => {
        selectedSupplierKey = s.key;
        renderSupplierPage();
      });

      lowBody.appendChild(tr);
    });
  }
}

function updateSupplierActionButtons(selectedSupplier) {
  const btnEmail = $("btnEmailSelectedSupplier");
  if (btnEmail) btnEmail.disabled = !selectedSupplier || !selectedSupplier.email;

  const btnConfirm = $("btnConfirmSelectedSupplierDelivery");
  if (btnConfirm) btnConfirm.disabled = !selectedSupplier || !selectedSupplier.lowStockItems || selectedSupplier.lowStockItems.length === 0;
}

function openSupplierEmail(supplier) {
  const mailto = buildSupplierMailto(supplier);
  if (!mailto) {
    alert("This supplier does not have an email address.");
    return;
  }
  window.location.href = mailto;
}

function emailAllLowStockSuppliers() {
  const suppliers = buildSupplierDataset().filter((s) => s.lowStockCount > 0 && s.email);
  if (!suppliers.length) {
    alert("No low-stock suppliers with an email address found.");
    return;
  }
  openSupplierEmail(suppliers[0]);
  alert(`Opened email for ${supplierDisplayName(suppliers[0])}. Use other row buttons for remaining suppliers.`);
}

// ====== Delivery Modal ======
async function openDeliveryModalForSupplier(supplierKey) {
  const supplier = buildSupplierDataset().find((s) => s.key === supplierKey);
  if (!supplier) return alert("Supplier not found.");
  if (!supplier.lowStockItems || supplier.lowStockItems.length === 0) return alert("This supplier has no low-stock items to confirm.");

  const now = new Date();
  const confirmedBy = await getCurrentUserNameSafe();

  deliveryModalState = {
    isOpen: true,
    supplierKey: supplier.key,
    supplierSnapshot: JSON.parse(JSON.stringify(supplier)),
    confirmedBy,
    deliveryDate: formatCreatorDate(now),
    capturedAt: formatCreatorDateTime(now)
  };

  $("deliverySupplierName").value = supplierDisplayName(supplier);
  $("deliverySupplierEmail").value = supplierEmailOrDash(supplier) === "—" ? "" : supplier.email;
  $("deliveryDateDisplay").value = deliveryModalState.deliveryDate;
  $("deliveryCapturedAtDisplay").value = deliveryModalState.capturedAt;
  $("deliveryConfirmedBy").value = confirmedBy;
  $("deliveryNotes").value = "";
  $("deliveryBillFile").value = "";
  setStatus("");

  renderDeliveryModalItemsTable();
  $("deliveryModalOverlay").style.display = "grid";
}

function closeDeliveryModal() {
  deliveryModalState = {
    isOpen: false,
    supplierKey: null,
    supplierSnapshot: null,
    confirmedBy: "",
    deliveryDate: "",
    capturedAt: ""
  };
  $("deliveryModalOverlay").style.display = "none";
  setStatus("");
}

function renderDeliveryModalItemsTable() {
  const tbody = $("deliveryItemsTbody");
  const supplier = deliveryModalState.supplierSnapshot;
  if (!tbody) return;

  if (!supplier || !supplier.lowStockItems || !supplier.lowStockItems.length) {
    appendEmptyRow(tbody, 7, "No low-stock items for this supplier.");
    return;
  }

  tbody.innerHTML = "";

  supplier.lowStockItems.forEach((item, idx) => {
    const tr = document.createElement("tr");
    tr.dataset.index = String(idx);

    appendCell(tr, item.name);
    appendCell(tr, item.sku || "—");
    appendCell(tr, String(item.stock));
    appendCell(tr, String(item.reorder));
    appendCell(tr, String(Math.max(0, item.reorder - item.stock)));

    const tdQty = document.createElement("td");
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.step = "1";
    input.value = "0";
    input.className = "qty-input";
    input.dataset.index = String(idx);
    tdQty.appendChild(input);
    tr.appendChild(tdQty);

    const tdPreview = document.createElement("td");
    tdPreview.className = "new-stock-preview";
    tdPreview.textContent = String(item.stock);
    tdPreview.dataset.previewFor = String(idx);
    tr.appendChild(tdPreview);

    input.addEventListener("input", () => {
      const qty = Math.max(0, intNum(input.value));
      input.value = String(qty);
      tdPreview.textContent = String(item.stock + qty);
    });

    tbody.appendChild(tr);
  });
}

function fillAllDeliveryQty30() {
  const tbody = $("deliveryItemsTbody");
  if (!tbody) return;
  tbody.querySelectorAll("input.qty-input").forEach((input) => {
    input.value = "30";
    input.dispatchEvent(new Event("input"));
  });
}

function getDeliveryModalReceivedItems() {
  const supplier = deliveryModalState.supplierSnapshot;
  if (!supplier || !supplier.lowStockItems) return [];

  const rows = [];
  const inputs = Array.from(document.querySelectorAll("#deliveryItemsTbody input.qty-input"));

  inputs.forEach((input) => {
    const idx = Number(input.dataset.index);
    const source = supplier.lowStockItems[idx];
    if (!source) return;

    const qtyReceived = Math.max(0, intNum(input.value));
    if (qtyReceived <= 0) return;

    rows.push({
      source,
      qtyReceived,
      stockBefore: intNum(source.stock),
      stockAfter: intNum(source.stock) + qtyReceived
    });
  });

  return rows;
}

async function onSaveDeliveryConfirmation() {
  const supplier = deliveryModalState.supplierSnapshot;
  if (!supplier) return alert("No supplier selected.");

  const receivedItems = getDeliveryModalReceivedItems();
  if (!receivedItems.length) return alert("Enter at least one Qty Received greater than 0.");

  const billFileInput = $("deliveryBillFile");
  const billFile = billFileInput?.files?.[0] || null;
  if (!billFile) return alert("Please attach a bill/invoice photo.");

  const btnSave = $("btnSaveDeliveryConfirmation");
  btnSave.disabled = true;
  setStatus("Saving delivery confirmation...", "");

  try {
    // 1) Create Supplier_Deliveries header record (without WorkDrive fields)
    const hf = CONFIG.supplierDeliveryHeaderFields;
    const headerPayload = {};
    headerPayload[hf.supplierName] = supplierDisplayName(supplier);
    headerPayload[hf.supplierEmail] = supplier.email || "";
    headerPayload[hf.deliveryDate] = deliveryModalState.deliveryDate;          // Date field
    headerPayload[hf.billPhotoCapturedAt] = deliveryModalState.capturedAt;     // Date-Time field
    headerPayload[hf.confirmedBy] = deliveryModalState.confirmedBy || "Widget User";
    if (hf.notes) headerPayload[hf.notes] = ($("deliveryNotes").value || "").trim();

    const headerResp = await addSupplierDelivery(headerPayload);
    const deliveryId = extractAddedRecordId(headerResp);
    if (deliveryId == null) {
      console.error("Header add response:", headerResp);
      throw new Error("Could not get Supplier_Deliveries record ID after save.");
    }

    setStatus("Header saved. Uploading bill file to Creator...", "");

    // 2) Upload file to the header record file field used by WorkDrive workflow
    await uploadDeliveryBillFileToCreator(deliveryId, billFile);

    // 2b) Touch update to trigger Supplier_Deliveries 'Edited' workflow
    //     (important: some uploadFile API flows do NOT trigger form submission workflows)
    setStatus("Triggering WorkDrive upload workflow...", "");
    const touchPayload = {};
    if (hf.billPhotoCapturedAt) {
      touchPayload[hf.billPhotoCapturedAt] = formatCreatorDateTime(new Date());
    } else if (hf.notes) {
      touchPayload[hf.notes] = (($("deliveryNotes").value || "").trim() + " ");
    } else if (hf.confirmedBy) {
      touchPayload[hf.confirmedBy] = deliveryModalState.confirmedBy || "Widget User";
    }

    if (Object.keys(touchPayload).length > 0) {
      await updateSupplierDelivery(deliveryId, touchPayload);
    }

    // Small delay gives backend workflow a moment to start (helps consistency)
    await sleep(400);

    // 3) Create Supplier_Delivery_Items rows + 4) update Products stock
    setStatus("Saving delivery items and updating stock...", "");

    const df = CONFIG.supplierDeliveryItemFields;

    for (const row of receivedItems) {
      const src = row.source;

      const itemPayload = {};
      itemPayload[df.deliveryLookup] = String(deliveryId); // Lookup (Creator usually accepts record ID)
      if (df.productRecordId) itemPayload[df.productRecordId] = String(src.id ?? "");
      itemPayload[df.productName] = src.name || "";
      if (df.sku) itemPayload[df.sku] = src.sku || "";
      itemPayload[df.qtyReceived] = row.qtyReceived;
      itemPayload[df.stockBefore] = row.stockBefore;
      itemPayload[df.stockAfter] = row.stockAfter;
      if (df.reorderAtReceipt) itemPayload[df.reorderAtReceipt] = intNum(src.reorder);
      if (df.receivedDate) itemPayload[df.receivedDate] = deliveryModalState.capturedAt;

      await addSupplierDeliveryItem(itemPayload);

      // Update product stock in Products
      if (src.id != null) {
        await updateProduct(src.id, { Stock: row.stockAfter });
      }
    }

    setStatus("Delivery confirmation saved successfully.", "success");

    // Reload products so supplier page and KPIs refresh
    await loadProducts();

    setTimeout(() => {
      closeDeliveryModal();
      alert(
        "Delivery confirmed and stock updated successfully.\n\n" +
        "If WorkDrive_File_ID is still blank immediately, refresh the Supplier_Deliveries report after a few seconds."
      );
    }, 350);

  } catch (err) {
    console.error("Delivery confirmation failed:", err);
    setStatus(`Error: ${err.message || err}`, "error");
    alert(
      "Delivery confirmation failed.\n\n" +
      "Check these settings in widget.js:\n" +
      "- supplierDeliveriesReportLinkName\n" +
      "- supplierDeliveryBillFileFieldLinkName (Bill_File)\n" +
      "- Supplier_Delivery_Items field link names\n" +
      "- uploadDeliveryBillFileToCreator() SDK signature\n\n" +
      "Open browser console for details."
    );
  } finally {
    btnSave.disabled = false;
  }
}

// ====== Save Product ======
async function onSave() {
  const fields = getFormData();

  if (!fields.Product_Name) return alert("Product Name is required.");
  if (fields.Cost_Price <= 0) return alert("Cost Price must be greater than 0.");
  if (!fields.Category) return alert("Please select a Category.");
  if (fields.Profit_Margin_Percent < 0) return alert("Profit Margin % cannot be negative.");
  if (fields.Stock < 0) return alert("Stock cannot be negative.");
  if (fields.Reorder_Level < 0) return alert("Reorder Level cannot be negative.");

  if (fields.Email && !/^\S+@\S+\.\S+$/.test(fields.Email)) {
    return alert("Please enter a valid email address.");
  }

  if (fields.Auto_Calc_Prie) {
    const sp = fields.Cost_Price * (1 + (fields.Profit_Margin_Percent / 100));
    fields.Selling_Price = Number.isFinite(sp) ? Number(sp.toFixed(2)) : 0;
    if (fields.Selling_Price <= 0) return alert("Auto-calculated Selling Price must be greater than 0.");
  } else {
    if (fields.Selling_Price <= 0) return alert("Selling Price must be greater than 0 when Auto Calc is OFF.");
  }

  try {
    if (!currentRecordId) {
      await addProduct(fields);
      alert("Product added.");
    } else {
      await updateProduct(currentRecordId, fields);
      alert("Product updated.");
    }

    await loadProducts();
    clearForm();
    if (viewMode === "inventory") setPanelOpen(false);
  } catch (err) {
    console.error("Save failed:", err);
    alert("Save failed. Check console.");
  }
}

// ====== Menu ======
function initHamburgerMenu() {
  const menuBtn = $("menuBtn");
  const sideMenu = $("sideMenu");
  const overlay = $("menuOverlay");
  if (!menuBtn || !sideMenu || !overlay) return;

  function openMenu() {
    sideMenu.classList.add("open");
    overlay.classList.add("open");
  }
  function closeMenu() {
    sideMenu.classList.remove("open");
    overlay.classList.remove("open");
  }

  menuBtn.addEventListener("click", () => sideMenu.classList.contains("open") ? closeMenu() : openMenu());
  overlay.addEventListener("click", closeMenu);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });

  document.querySelectorAll(".menu-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.action;
      closeMenu();

      if (action === "logout") {
        if (typeof externalLogoutHandler === "function") {
          externalLogoutHandler();
        } else {
          alert("Logout action is not available yet.");
        }
      }
      else if (action === "recycle") setViewMode("recycle");
      else if (action === "analysis") setViewMode("analysis");
      else if (action === "supplier") setViewMode("supplier");
    });
  });
}

// ====== Events ======
function bindEvents() {
  $("btnAddNew").addEventListener("click", () => { clearForm(); setPanelOpen(true); });
  $("btnBackToInventory").addEventListener("click", () => setViewMode("inventory"));
  $("btnClosePanel").addEventListener("click", () => setPanelOpen(false));
  $("btnClear").addEventListener("click", clearForm);
  $("btnSave").addEventListener("click", onSave);
  $("btnDeleteSelected").addEventListener("click", onDeleteOrRestoreSelected);

  $("searchInput").addEventListener("input", debounce(() => {
    if (viewMode === "inventory" || viewMode === "recycle") applyFiltersAndSearch();
  }, 200));

  $("filterCategory").addEventListener("change", () => {
    if (viewMode === "inventory" || viewMode === "recycle") applyFiltersAndSearch();
  });
  $("filterSupplier").addEventListener("change", () => {
    if (viewMode === "inventory" || viewMode === "recycle") applyFiltersAndSearch();
  });

  $("supplierSearchInput").addEventListener("input", debounce(() => {
    if (viewMode === "supplier") renderSupplierPage();
  }, 200));

  $("btnEmailAllLowStock").addEventListener("click", emailAllLowStockSuppliers);

  $("btnEmailSelectedSupplier").addEventListener("click", () => {
    const suppliers = buildSupplierDataset();
    const selected = suppliers.find((s) => s.key === selectedSupplierKey);
    if (!selected) return alert("Select a supplier first.");
    openSupplierEmail(selected);
  });

  $("btnConfirmSelectedSupplierDelivery").addEventListener("click", () => {
    if (!selectedSupplierKey) return alert("Select a supplier first.");
    openDeliveryModalForSupplier(selectedSupplierKey);
  });

  $("Auto_Calc_Prie").addEventListener("change", updateSellingPriceUX);
  $("Cost_Price").addEventListener("input", updateSellingPriceUX);
  $("Profit_Margin_Percent").addEventListener("input", updateSellingPriceUX);

  // Delivery modal events
  $("btnCloseDeliveryModal").addEventListener("click", closeDeliveryModal);
  $("btnCancelDeliveryModal").addEventListener("click", closeDeliveryModal);
  $("btnSaveDeliveryConfirmation").addEventListener("click", onSaveDeliveryConfirmation);
  $("btnFillAllQty30").addEventListener("click", fillAllDeliveryQty30);

  $("deliveryModalOverlay").addEventListener("click", (e) => {
    if (e.target === $("deliveryModalOverlay")) closeDeliveryModal();
  });
}

// ====== Bootstrap ======
async function bootstrapInventoryApp() {
  if (inventoryAppBootstrapped) {
    await loadProducts();
    return;
  }

  initHamburgerMenu();
  bindEvents();
  initCategoryDropdown();
  buildFilterCategoryOptions();

  setPanelOpen(true);
  clearForm();
  setViewMode("inventory");

  try {
    await loadProducts();
    inventoryAppBootstrapped = true;
  } catch (e) {
    console.error("Load products failed:", e);
    throw e;
  }
}

function setLogoutHandler(handler) {
  externalLogoutHandler = typeof handler === "function" ? handler : null;
}

window.InventoryWidgetApp = {
  bootstrap: bootstrapInventoryApp,
  refresh: loadProducts,
  setLogoutHandler: setLogoutHandler
};
