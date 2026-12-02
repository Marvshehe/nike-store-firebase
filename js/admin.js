import { storage, storageFiles } from "./firebase-client.js?v=firestore-products-1";

const adminContent = document.getElementById("admin-content");
const adminMessage = document.getElementById("admin-message");
const productForm = document.getElementById("admin-product-form");
const reportForm = document.getElementById("admin-report-form");
const reportExportButton = document.getElementById("admin-export-report");
let loadedAdminId = null;
let loadedReport = null;
let loadedReportFilters = null;
let productImagePreviewUrl = null;

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function peso(value) {
  return "₱" + Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formattedDate(value) {
  if (!value) return "—";
  const date = new Date(String(value).replace(" ", "T"));
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("en-PH");
}

function setMessage(text, isError) {
  adminMessage.textContent = text || "";
  adminMessage.classList.toggle("is-error", Boolean(isError));
}

async function adminRequest(action, data, params) {
  const options = { headers: await window.firebaseAuthHeaders() };
  if (data) {
    options.method = "POST";
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(data);
  }

  const query = new URLSearchParams(params || {}).toString();
  let response;
  try {
    response = await fetch(
      `${window.firebaseApiBase}/admin.php?action=${encodeURIComponent(action)}${query ? `&${query}` : ""}`,
      options
    );
  } catch (error) {
    console.error(`Admin request "${action}" could not reach the server:`, error);
    throw new Error("Could not reach the Firebase admin service. Check your connection.");
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The admin service returned an invalid response.");
  }
  if (!response.ok) {
    throw new Error(result.error || "The admin request failed.");
  }
  return result;
}

async function importDailySales(file) {
  const csv = await file.text();
  if (new TextEncoder().encode(csv).length > 2 * 1024 * 1024) {
    throw new Error("CSV files must be 2 MB or smaller.");
  }
  return adminRequest("daily-sales-import", { csv, filename: file.name });
}

function statusOptions(options, selected) {
  return options.map(([value, label]) => (
    `<option value="${value}" ${selected === value ? "selected" : ""}>${label}</option>`
  )).join("");
}

function renderOrderItems(order) {
  const items = Array.isArray(order.orderItems) ? order.orderItems : [];
  if (!items.length) return escapeHtml(order.items || "—");

  return `
    <div class="admin-order-items">
      ${items.map((item) => `
        <div class="admin-order-item">
          ${item.image
            ? `<img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}" loading="lazy">`
            : '<span class="admin-order-image-placeholder" aria-label="Image unavailable">—</span>'}
          <span class="admin-order-item-name">
            ${escapeHtml(item.name)}
            <small>Qty: ${escapeHtml(item.quantity)}</small>
          </span>
        </div>
      `).join("")}
    </div>
  `;
}

function renderOrders(orders) {
  const body = document.getElementById("admin-orders-body");
  if (!orders.length) {
    body.innerHTML = '<tr><td colspan="8">No orders yet.</td></tr>';
    return;
  }

  body.innerHTML = orders.map((order) => `
    <tr>
      <td><strong class="admin-order-number">${escapeHtml(order.orderNumber)}</strong></td>
      <td>${escapeHtml(order.customerName)}<small>${escapeHtml(order.customerEmail)}</small><small>Ship to: ${escapeHtml(order.shippingAddress)}</small></td>
      <td>${renderOrderItems(order)}</td>
      <td>${peso(order.total)}</td>
      <td>${escapeHtml(order.paymentMethod.toUpperCase())}<small>${escapeHtml(order.paymentStatus)}</small></td>
      <td>${escapeHtml(order.orderStatus)}</td>
      <td>${escapeHtml(order.createdAt)}</td>
      <td>
        <form class="admin-order-form" data-order-id="${escapeHtml(order.id)}">
          <label class="sr-only">Payment status</label>
          <select name="paymentStatus" aria-label="Payment status">
            ${statusOptions([["pending", "Pending payment"], ["paid", "Paid"], ["failed", "Failed"]], order.paymentStatus)}
          </select>
          <label class="sr-only">Order status</label>
          <select name="orderStatus" aria-label="Fulfillment status">
            ${statusOptions([["pending", "Pending"], ["processing", "Processing"], ["shipped", "Shipped"], ["completed", "Completed"], ["cancelled", "Cancelled"]], order.orderStatus)}
          </select>
          <button type="submit" class="admin-button admin-button-small">Save</button>
        </form>
      </td>
    </tr>
  `).join("");
}

function renderReports(report) {
  const summary = report.summary;
  document.getElementById("admin-report-order-count").textContent = summary.order_count;
  document.getElementById("admin-report-order-value").textContent = peso(summary.order_value);
  document.getElementById("admin-report-paid-revenue").textContent = peso(summary.paid_revenue);
  document.getElementById("admin-report-pending-total").textContent = peso(summary.pending_total);
  document.getElementById("admin-report-cancelled-count").textContent =
    `Cancelled orders: ${summary.cancelled_count}`;

  const body = document.getElementById("admin-reports-body");
  if (!report.orders.length) {
    body.innerHTML = '<tr><td colspan="9">No orders match this date range.</td></tr>';
    return;
  }

  body.innerHTML = report.orders.map((order) => `
    <tr>
      <td><strong class="admin-order-number">${escapeHtml(order.orderNumber)}</strong></td>
      <td>${escapeHtml(formattedDate(order.createdAt))}</td>
      <td>${escapeHtml(order.customerName)}<small>${escapeHtml(order.customerEmail)}</small><small>Ship to: ${escapeHtml(order.shippingAddress)}</small></td>
      <td>${renderOrderItems(order)}</td>
      <td>${peso(order.subtotal)}</td>
      <td>${peso(order.discount)}</td>
      <td>${peso(order.total)}</td>
      <td>${escapeHtml(order.paymentMethod.toUpperCase())}<small>${escapeHtml(order.paymentStatus)}</small></td>
      <td>${escapeHtml(order.orderStatus)}</td>
    </tr>
  `).join("");
}

async function refreshReports() {
  const from = reportForm.elements.namedItem("from").value;
  const to = reportForm.elements.namedItem("to").value;
  reportExportButton.disabled = true;
  if (from && to && from > to) {
    loadedReport = null;
    loadedReportFilters = null;
    setMessage("The start date must be on or before the end date.", true);
    return;
  }
  setMessage("Loading report…", false);

  try {
    const report = await adminRequest("reports", null, { from, to });
    renderReports(report);
    loadedReport = report;
    loadedReportFilters = { from, to };
    reportExportButton.disabled = false;
    setMessage("Report is up to date.", false);
  } catch (error) {
    loadedReport = null;
    loadedReportFilters = null;
    setMessage(error.message || "Could not load the report.", true);
  }
}

function csvField(value) {
  let text = String(value == null ? "" : value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return `"${text.replace(/"/g, '""')}"`;
}

function exportReport() {
  if (!loadedReport || !loadedReportFilters) return;

  const headings = [
    "Order ID",
    "Date",
    "Customer",
    "Email",
    "Shipping address",
    "Items",
    "Subtotal",
    "Discount",
    "Total",
    "Payment method",
    "Payment status",
    "Fulfillment status",
  ];
  const rows = loadedReport.orders.map((order) => [
    order.orderNumber,
    order.createdAt,
    order.customerName,
    order.customerEmail,
    order.shippingAddress,
    order.items || "",
    order.subtotal,
    order.discount,
    order.total,
    order.paymentMethod,
    order.paymentStatus,
    order.orderStatus,
  ]);
  const csv = [headings, ...rows]
    .map((row) => row.map(csvField).join(","))
    .join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `nike-orders-${loadedReportFilters.from || "all"}-to-${loadedReportFilters.to || "all"}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderProducts(products) {
  const body = document.getElementById("admin-products-body");
  if (!products.length) {
    body.innerHTML = '<tr><td colspan="5">No products found.</td></tr>';
    return;
  }

  body.innerHTML = products.map((product) => {
    const stockStatus = product.stockStatus === "out_of_stock" ? "out_of_stock" : "in_stock";
    const nextStockStatus = stockStatus === "in_stock" ? "out_of_stock" : "in_stock";
    const stockLabel = stockStatus === "in_stock" ? "In stock" : "Out of stock";
    return `
      <tr>
        <td><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.id)}</small></td>
        <td>${peso(product.price)}</td>
        <td>${escapeHtml(product.category)}</td>
        <td>${stockLabel}</td>
        <td class="admin-actions">
          <button type="button" class="admin-button admin-button-small" data-edit-product="${escapeHtml(product.id)}">Edit</button>
          <button type="button" class="admin-button admin-button-small admin-button-secondary" data-stock-id="${escapeHtml(product.id)}" data-stock-status="${nextStockStatus}">
            ${stockStatus === "in_stock" ? "Mark out of stock" : "Restock"}
          </button>
          <button type="button" class="admin-button admin-button-small admin-button-danger" data-delete-product="${escapeHtml(product.id)}">Delete</button>
        </td>
      </tr>
    `;
  }).join("");
}

function renderDailySales(sales) {
  document.getElementById("admin-imported-sales-total").textContent = peso(sales.summary.total);
  document.getElementById("admin-imported-sales-count").textContent = sales.summary.row_count;
  const body = document.getElementById("admin-daily-sales-body");
  if (!sales.rows.length) {
    body.innerHTML = '<tr><td colspan="6">No daily sales imported yet.</td></tr>';
    return;
  }

  body.innerHTML = sales.rows.map((sale) => `
    <tr>
      <td>${escapeHtml(sale.saleDate)}</td>
      <td>${escapeHtml(sale.productName)}<small>${escapeHtml(sale.productId)}</small></td>
      <td>${escapeHtml(sale.quantity)}</td>
      <td>${peso(sale.unitPrice)}</td>
      <td>${peso(sale.total)}</td>
      <td>${escapeHtml(sale.sourceName)}</td>
    </tr>
  `).join("");
}

function renderUsers(users) {
  const body = document.getElementById("admin-users-body");
  if (!users.length) {
    body.innerHTML = '<tr><td colspan="6">No customer accounts yet.</td></tr>';
    return;
  }

  body.innerHTML = users.map((user) => {
    const active = Boolean(user.isActive);
    const isCustomer = user.role === "customer";
    return `
      <tr>
        <td>${escapeHtml(user.name)}</td>
        <td>${escapeHtml(user.email)}</td>
        <td>${escapeHtml(user.role)}</td>
        <td>${active ? "Active" : "Suspended"}</td>
        <td>${formattedDate(user.createdAt)}</td>
        <td>
          ${isCustomer
            ? `<button type="button" class="admin-button admin-button-small ${active ? "admin-button-danger" : "admin-button-secondary"}" data-user-id="${escapeHtml(user.id)}" data-user-active="${active ? "false" : "true"}">${active ? "Suspend" : "Reactivate"}</button>`
            : "Managed by CLI"}
        </td>
      </tr>
    `;
  }).join("");
}

async function refreshDashboard() {
  setMessage("Loading dashboard…", false);
  try {
    const [dashboard, orderResult, productResult, userResult, salesResult] = await Promise.all([
      adminRequest("dashboard"),
      adminRequest("orders"),
      adminRequest("products"),
      adminRequest("users"),
      adminRequest("daily-sales"),
    ]);

    document.getElementById("admin-paid-revenue").textContent = peso(dashboard.summary.paid_revenue);
    document.getElementById("admin-pending-total").textContent = peso(dashboard.summary.pending_total);
    document.getElementById("admin-paid-orders").textContent = dashboard.summary.paid_order_count;
    document.getElementById("admin-order-count").textContent = dashboard.summary.order_count;
    renderOrders(orderResult.orders);
    renderProducts(productResult.products);
    renderUsers(userResult.users);
    renderDailySales(salesResult);
    document.getElementById("admin-customer-count").textContent = dashboard.summary.customer_count;
    document.getElementById("admin-product-count").textContent = dashboard.summary.product_count;
    setMessage("Dashboard is up to date.", false);
    return true;
  } catch (error) {
    setMessage(error.message || "Could not load the admin dashboard.", true);
    return false;
  }
}

function resetProductForm() {
  productForm.reset();
  productForm.hidden = true;
  productForm.dataset.editing = "false";
  document.getElementById("admin-product-id").readOnly = false;
  document.getElementById("admin-product-image-file").required = true;
  document.getElementById("admin-product-image-path").value = "img/products/upload-pending.jpg";
  clearProductImagePreview();
  document.getElementById("admin-product-form-title").textContent = "Add product";
}

function clearProductImagePreview() {
  const preview = document.getElementById("admin-product-image-preview");
  if (productImagePreviewUrl) {
    URL.revokeObjectURL(productImagePreviewUrl);
    productImagePreviewUrl = null;
  }
  preview.removeAttribute("src");
  preview.hidden = true;
}

function showProductImagePreview(source) {
  clearProductImagePreview();
  const preview = document.getElementById("admin-product-image-preview");
  preview.src = source;
  preview.hidden = false;
}

function editProduct(product) {
  productForm.hidden = false;
  productForm.dataset.editing = "true";
  document.getElementById("admin-product-image-file").value = "";
  productForm.elements.namedItem("id").value = product.id;
  productForm.elements.namedItem("id").readOnly = true;
  productForm.elements.namedItem("name").value = product.name;
  productForm.elements.namedItem("price").value = product.price;
  productForm.elements.namedItem("category").value = product.category;
  productForm.elements.namedItem("status").value = product.status || "";
  productForm.elements.namedItem("stockStatus").value = product.stockStatus;
  document.getElementById("admin-product-image-path").value = product.image;
  document.getElementById("admin-product-image-file").required = false;
  showProductImagePreview(product.image);
  productForm.elements.namedItem("description").value = product.description;
  document.getElementById("admin-product-form-title").textContent = "Edit product";
  productForm.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function initializeAdmin(user) {
  if (!user || user.role !== "admin") {
    loadedAdminId = null;
    adminContent.hidden = true;
    setMessage(user
      ? "Administrator access is required. This account does not have the admin role."
      : "Sign in with an administrator account to open this dashboard.", true);
    return;
  }

  adminContent.hidden = false;
  if (loadedAdminId === user.id) return;
  loadedAdminId = user.id;
  await refreshDashboard();
}

document.querySelectorAll("[data-admin-tab]").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll("[data-admin-tab]").forEach((item) => {
      item.classList.toggle("is-active", item === tab);
    });
    document.querySelectorAll("[data-admin-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.adminPanel !== tab.dataset.adminTab;
    });
    if (tab.dataset.adminTab === "reports") refreshReports();
  });
});

reportForm.addEventListener("submit", (event) => {
  event.preventDefault();
  refreshReports();
});

reportForm.addEventListener("input", () => {
  reportExportButton.disabled = true;
});

reportExportButton.addEventListener("click", exportReport);

document.getElementById("admin-sales-template").addEventListener("click", async () => {
  try {
    const result = await adminRequest("products");
    const product = result.products[0];
    if (!product) {
      setMessage("Add a product before downloading the sales template.", true);
      return;
    }
    const now = new Date();
    const localDate = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");
    const csv = [
      "date,product_id,quantity,unit_price",
      `${localDate},${csvField(product.id)},1,${Number(product.price).toFixed(2)}`,
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "nike-daily-sales-template.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    setMessage(error.message || "Could not download the sales template.", true);
  }
});

document.getElementById("admin-sales-import-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const file = form.elements.namedItem("file").files[0];
  if (!file) return;
  const submit = form.querySelector("button[type='submit']");
  submit.disabled = true;
  setMessage("Importing daily sales…", false);
  try {
    const result = await importDailySales(file);
    form.reset();
    const refreshed = await refreshDashboard();
    if (refreshed) {
      setMessage(`Imported ${result.rowCount} sales row${result.rowCount === 1 ? "" : "s"} totaling ${peso(result.total)}.`, false);
    }
  } catch (error) {
    setMessage(error.message || "Could not import daily sales.", true);
  } finally {
    submit.disabled = false;
  }
});

document.getElementById("admin-add-product").addEventListener("click", () => {
  resetProductForm();
  productForm.hidden = false;
  productForm.scrollIntoView({ behavior: "smooth", block: "start" });
});

document.getElementById("admin-cancel-product").addEventListener("click", resetProductForm);

document.getElementById("admin-product-image-file").addEventListener("change", (event) => {
  const [file] = event.currentTarget.files;
  if (!file) return;
  if (productImagePreviewUrl) URL.revokeObjectURL(productImagePreviewUrl);
  productImagePreviewUrl = URL.createObjectURL(file);
  const preview = document.getElementById("admin-product-image-preview");
  preview.src = productImagePreviewUrl;
  preview.hidden = false;
});

productForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!productForm.reportValidity()) return;
  const editing = productForm.dataset.editing === "true";
  const formValues = new FormData(productForm);
  const payload = Object.fromEntries(
    Array.from(formValues.entries()).filter(([key]) => key !== "imageFile")
  );
  const imageFile = document.getElementById("admin-product-image-file").files[0];
  if (imageFile && imageFile.size > 5 * 1024 * 1024) {
    setMessage("Product images must be 5 MB or smaller.", true);
    return;
  }
  const submit = productForm.querySelector("button[type='submit']");
  submit.disabled = true;
  try {
    if (imageFile) {
      const extension = imageFile.name.split(".").pop().toLowerCase();
      const imageRef = storageFiles.ref(
        storage,
        `products/${payload.id}-${crypto.randomUUID()}.${extension}`
      );
      await storageFiles.uploadBytes(imageRef, imageFile, { contentType: imageFile.type });
      payload.image = await storageFiles.getDownloadURL(imageRef);
    }
    await adminRequest(editing ? "product-update" : "product-create", payload);
    setMessage(editing ? "Product updated." : "Product added.", false);
    resetProductForm();
    loadedAdminId = null;
    await refreshDashboard();
  } catch (error) {
    setMessage(error.message || "Could not save product.", true);
  } finally {
    submit.disabled = false;
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target.closest(".admin-order-form");
  if (!form) return;
  event.preventDefault();
  const values = new FormData(form);
  const submit = form.querySelector("button[type='submit']");
  submit.disabled = true;
  try {
    const result = await adminRequest("order-update", {
      orderId: form.dataset.orderId,
      paymentStatus: values.get("paymentStatus"),
      orderStatus: values.get("orderStatus"),
    });
    await refreshDashboard();
    if (result.receiptEmailSent === true) {
      setMessage("Order updated. Receipt email sent.", false);
    } else if (result.receiptEmailSent === false) {
      setMessage("Order updated, but the receipt email could not be sent. Check Resend configuration and server logs.", true);
    }
  } catch (error) {
    setMessage(error.message || "Could not update order.", true);
  } finally {
    submit.disabled = false;
  }
});

document.addEventListener("click", async (event) => {
  const editButton = event.target.closest("[data-edit-product]");
  if (editButton) {
    editButton.disabled = true;
    try {
      const products = await adminRequest("products");
      const product = products.products.find((item) => item.id === editButton.dataset.editProduct);
      if (product) editProduct(product);
      else setMessage("Product not found. Refresh the dashboard and try again.", true);
    } catch (error) {
      setMessage(error.message || "Could not load product details.", true);
    } finally {
      editButton.disabled = false;
    }
    return;
  }

  const stockButton = event.target.closest("[data-stock-id]");
  if (stockButton) {
    stockButton.disabled = true;
    try {
      await adminRequest("product-stock", {
        id: stockButton.dataset.stockId,
        stockStatus: stockButton.dataset.stockStatus,
      });
      await refreshDashboard();
    } catch (error) {
      setMessage(error.message || "Could not update stock status.", true);
      stockButton.disabled = false;
    }
    return;
  }

  const deleteButton = event.target.closest("[data-delete-product]");
  if (deleteButton) {
    if (!window.confirm("Delete this product? Past order records will be retained.")) return;
    deleteButton.disabled = true;
    try {
      await adminRequest("product-delete", { id: deleteButton.dataset.deleteProduct });
      setMessage("Product deleted.", false);
      await refreshDashboard();
    } catch (error) {
      setMessage(error.message || "Could not delete product.", true);
      deleteButton.disabled = false;
    }
    return;
  }

  const userButton = event.target.closest("[data-user-id]");
  if (userButton) {
    const isActive = userButton.dataset.userActive === "true";
    if (!isActive && !window.confirm("Suspend this customer account? Their order history will be kept.")) return;
    userButton.disabled = true;
    try {
      await adminRequest("user-status", {
        userId: userButton.dataset.userId,
        isActive,
      });
      setMessage(isActive ? "Customer account reactivated." : "Customer account suspended.", false);
      await refreshDashboard();
    } catch (error) {
      setMessage(error.message || "Could not update customer account.", true);
      userButton.disabled = false;
    }
  }
});

window.addEventListener("auth:changed", (event) => {
  initializeAdmin(event.detail.user);
});

if (window.authReady) {
  window.authReady.then(() => initializeAdmin(window.currentUser));
} else {
  setMessage("The account service did not initialize.", true);
}
