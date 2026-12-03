
/* =========================
   NIKE FLUX ADMIN ORDERS
========================= */

const ADMIN_UID = "tfL2wmVk7fV3kPkb5D28fLlaOKV2";

// Elements
const adminEmail = document.getElementById("adminEmail");
const ordersMessage = document.getElementById("ordersMessage");
const ordersTableBody = document.getElementById("ordersTableBody");

const allOrdersCount = document.getElementById("allOrdersCount");
const pendingCount = document.getElementById("pendingCount");
const preparingCount = document.getElementById("preparingCount");
const completedCount = document.getElementById("completedCount");

const statusFilter = document.getElementById("statusFilter");
const orderSearch = document.getElementById("orderSearch");

const refreshOrdersButton = document.getElementById("refreshOrdersButton");
const logoutButton = document.getElementById("logoutButton");

const orderModal = document.getElementById("orderModal");
const orderDetailsContent = document.getElementById("orderDetailsContent");
const closeOrderModal = document.getElementById("closeOrderModal");

let orders = [];
let isAdminAuthorized = false;

/* =========================
   HELPERS
========================= */

function formatCurrency(amount) {
    return new Intl.NumberFormat("en-PH", {
        style: "currency",
        currency: "PHP"
    }).format(Number(amount) || 0);
}

function getDateValue(value) {
    if (!value) return null;

    if (value.toDate) return value.toDate();

    if (value instanceof Date) return value;

    const parsed = new Date(value);

    return isNaN(parsed.getTime()) ? null : parsed;
}

function formatDate(value) {
    const date = getDateValue(value);

    if (!date) return "N/A";

    return date.toLocaleString("en-PH", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit"
    });
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => {
        const entities = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        };

        return entities[character];
    });
}

function getCustomerName(order) {
    if (typeof order.customer === "string") {
        return order.customer;
    }

    return (
        order.customer?.name ||
        order.customer?.fullName ||
        order.customer?.full_name ||
        order.customerName ||
        "Customer"
    );
}

function getCustomerEmail(order) {
    if (typeof order.customer === "object" && order.customer) {
        return order.customer.email || order.email || "N/A";
    }

    return order.email || "N/A";
}

function getCustomerPhone(order) {
    if (typeof order.customer === "object" && order.customer) {
        return (
            order.customer.phone ||
            order.customer.contactNumber ||
            order.customer.contact ||
            "N/A"
        );
    }

    return order.phone || "N/A";
}

function getCustomerAddress(order) {
    if (typeof order.customer === "object" && order.customer) {
        return (
            order.customer.address ||
            order.customer.deliveryAddress ||
            order.deliveryAddress ||
            "N/A"
        );
    }

    return order.deliveryAddress || "N/A";
}

function getOrderItems(order) {
    return Array.isArray(order.items) ? order.items : [];
}

function getItemName(item) {
    return item.name || item.productName || item.title || "Item";
}

function getItemQuantity(item) {
    return Number(item.quantity) || 1;
}

function getItemPrice(item) {
    return Number(item.price) || 0;
}

function getStatusClass(status) {
    const normalized = String(status || "pending").toLowerCase();

    const allowed = [
        "pending",
        "preparing",
        "delivering",
        "completed",
        "cancelled"
    ];

    return allowed.includes(normalized) ? normalized : "default";
}

function showMessage(message, type = "") {
    ordersMessage.textContent = message;
    ordersMessage.className = "dashboard-message";

    if (type === "success") {
        ordersMessage.classList.add("orders-message-success");
    }

    if (type === "error") {
        ordersMessage.classList.add("orders-message-error");
    }
}

/* =========================
   LOAD ORDERS
========================= */

async function loadOrders() {
    if (!isAdminAuthorized) return;

    showMessage("Loading orders...");

    refreshOrdersButton.disabled = true;
    refreshOrdersButton.textContent = "Loading...";

    try {
        const snapshot = await db.collection("orders").get();

        orders = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        orders.sort((a, b) => {
            const dateA = getDateValue(a.date)?.getTime() || 0;
            const dateB = getDateValue(b.date)?.getTime() || 0;

            return dateB - dateA;
        });

        updateOrderCounts();
        displayOrders();

        showMessage("");

    } catch (error) {
        console.error("Loading orders failed:", error);

        showMessage(
            "Failed to load orders. Please check your connection and try again.",
            "error"
        );

    } finally {
        refreshOrdersButton.disabled = false;
        refreshOrdersButton.textContent = "↻ Refresh";
    }
}

/* =========================
   ORDER COUNTS
========================= */

function updateOrderCounts() {
    allOrdersCount.textContent = orders.length;

    pendingCount.textContent = orders.filter(
        order => String(order.status || "pending").toLowerCase() === "pending"
    ).length;

    preparingCount.textContent = orders.filter(
        order => String(order.status || "").toLowerCase() === "preparing"
    ).length;

    completedCount.textContent = orders.filter(
        order => String(order.status || "").toLowerCase() === "completed"
    ).length;
}

/* =========================
   SEARCH + FILTER
========================= */

function getFilteredOrders() {
    const selectedStatus = statusFilter.value;
    const searchTerm = orderSearch.value.trim().toLowerCase();

    return orders.filter(order => {
        const status = String(order.status || "pending").toLowerCase();

        // Status filter
        const matchesStatus =
            selectedStatus === "all" || status === selectedStatus;

        // Search fields
        const orderNumber = String(order.orderNumber || order.id).toLowerCase();
        const orderId = String(order.id || "").toLowerCase();
        const customerName = getCustomerName(order).toLowerCase();
        const email = getCustomerEmail(order).toLowerCase();
        const phone = getCustomerPhone(order).toLowerCase();

        const matchesSearch =
            !searchTerm ||
            orderNumber.includes(searchTerm) ||
            orderId.includes(searchTerm) ||
            customerName.includes(searchTerm) ||
            email.includes(searchTerm) ||
            phone.includes(searchTerm);

        return matchesStatus && matchesSearch;
    });
}

/* =========================
   DISPLAY ORDERS
========================= */

function displayOrders() {
    const filteredOrders = getFilteredOrders();

    if (filteredOrders.length === 0) {
        ordersTableBody.innerHTML = `
            <tr>
                <td colspan="7" class="empty-table">
                    No orders match your search or filter.
                </td>
            </tr>
        `;
        return;
    }

    ordersTableBody.innerHTML = filteredOrders.map(order => {
        const orderNumber = order.orderNumber || order.id;
        const customer = getCustomerName(order);
        const items = getOrderItems(order);

        const itemCount = items.reduce(
            (sum, item) => sum + getItemQuantity(item),
            0
        );

        const total = formatCurrency(order.total);
        const date = formatDate(order.date);
        const status = String(order.status || "pending").toLowerCase();
        const statusClass = getStatusClass(status);

        return `
            <tr>
                <td>${escapeHTML(orderNumber)}</td>

                <td>${escapeHTML(customer)}</td>

                <td>${itemCount} item(s)</td>

                <td>${escapeHTML(total)}</td>

                <td>${escapeHTML(date)}</td>

                <td>
                    <select
                        class="status-select"
                        data-order-id="${escapeHTML(order.id)}"
                        aria-label="Change order status"
                    >
                        <option value="pending" ${status === "pending" ? "selected" : ""}>
                            Pending
                        </option>

                        <option value="preparing" ${status === "preparing" ? "selected" : ""}>
                            Preparing
                        </option>

                        <option value="delivering" ${status === "delivering" ? "selected" : ""}>
                            Delivering
                        </option>

                        <option value="completed" ${status === "completed" ? "selected" : ""}>
                            Completed
                        </option>

                        <option value="cancelled" ${status === "cancelled" ? "selected" : ""}>
                            Cancelled
                        </option>
                    </select>
                </td>

                <td>
                    <button
                        class="view-order-button"
                        data-order-id="${escapeHTML(order.id)}"
                    >
                        View
                    </button>
                </td>
            </tr>
        `;
    }).join("");

    // Status dropdown listeners
    document.querySelectorAll(".status-select").forEach(select => {
        select.addEventListener("change", async () => {
            await updateOrderStatus(
                select.dataset.orderId,
                select.value,
                select
            );
        });
    });

    // View order listeners
    document.querySelectorAll(".view-order-button").forEach(button => {
        button.addEventListener("click", () => {
            openOrderDetails(button.dataset.orderId);
        });
    });
}

/* =========================
   UPDATE ORDER STATUS
========================= */

async function updateOrderStatus(orderId, newStatus, selectElement) {
    const order = orders.find(item => item.id === orderId);

    if (!order) return;

    const previousStatus = String(order.status || "pending").toLowerCase();

    if (previousStatus === newStatus) return;

    selectElement.disabled = true;

    showMessage("Updating order status...");

    try {
        await db.collection("orders").doc(orderId).update({
            status: newStatus
        });

        order.status = newStatus;

        updateOrderCounts();
        displayOrders();

        showMessage(
            `Order ${order.orderNumber || orderId} updated to ${newStatus}.`,
            "success"
        );

    } catch (error) {
        console.error("Status update failed:", error);

        showMessage(
            "Failed to update status. Please try again.",
            "error"
        );

        selectElement.disabled = false;
        selectElement.value = previousStatus;
    }
}

/* =========================
   ORDER DETAILS
========================= */

function openOrderDetails(orderId) {
    const order = orders.find(item => item.id === orderId);

    if (!order) return;

    const items = getOrderItems(order);

    const itemsHTML = items.map(item => {
        const name = getItemName(item);
        const quantity = getItemQuantity(item);
        const price = getItemPrice(item);
        const lineTotal = Number(item.subtotal) || (price * quantity);

        return `
            <div class="order-detail-item">
                <h4>${escapeHTML(name)}</h4>
                <p>Quantity: ${quantity}</p>
                <p>Price per item: ${escapeHTML(formatCurrency(price))}</p>
                <p>Subtotal: ${escapeHTML(formatCurrency(lineTotal))}</p>
            </div>
        `;
    }).join("");

    const orderNumber = order.orderNumber || order.id;
    const status = String(order.status || "pending").toLowerCase();
    const statusClass = getStatusClass(status);

    orderDetailsContent.innerHTML = `
        <div class="order-detail-section">

            <h3>Order Information</h3>

            <div class="order-detail-row">
                <span>Order Number</span>
                <span>${escapeHTML(orderNumber)}</span>
            </div>

            <div class="order-detail-row">
                <span>Date</span>
                <span>${escapeHTML(formatDate(order.date))}</span>
            </div>

            <div class="order-detail-row">
                <span>Status</span>
                <span>
                    <span class="status-badge status-${escapeHTML(statusClass)}">
                        ${escapeHTML(status)}
                    </span>
                </span>
            </div>

        </div>

        <div class="order-detail-section">

            <h3>Customer Information</h3>

            <div class="order-detail-row">
                <span>Name</span>
                <span>${escapeHTML(getCustomerName(order))}</span>
            </div>

            <div class="order-detail-row">
                <span>Email</span>
                <span>${escapeHTML(getCustomerEmail(order))}</span>
            </div>

            <div class="order-detail-row">
                <span>Phone</span>
                <span>${escapeHTML(getCustomerPhone(order))}</span>
            </div>

            <div class="order-detail-row">
                <span>Address</span>
                <span>${escapeHTML(getCustomerAddress(order))}</span>
            </div>

        </div>

        <div class="order-detail-section">

            <h3>Shoes in This Order</h3>

            ${itemsHTML || "<p>No items recorded.</p>"}

        </div>

        <div class="order-detail-section">

            <h3>Payment & Total</h3>

            <div class="order-detail-row">
                <span>Payment</span>
                <span>${escapeHTML(order.payment || "N/A")}</span>
            </div>

            <div class="order-detail-row">
                <span>Subtotal</span>
                <span>${escapeHTML(formatCurrency(order.subtotal))}</span>
            </div>

            <div class="order-detail-row">
                <span>Delivery</span>
                <span>${escapeHTML(formatCurrency(order.delivery))}</span>
            </div>

            <div class="order-detail-row">
                <span>Total</span>
                <span class="order-detail-total">
                    ${escapeHTML(formatCurrency(order.total))}
                </span>
            </div>

        </div>
    `;

    orderModal.classList.add("show");
}

/* =========================
   MODAL CONTROLS
========================= */

closeOrderModal.addEventListener("click", () => {
    orderModal.classList.remove("show");
});

orderModal.addEventListener("click", event => {
    if (event.target === orderModal) {
        orderModal.classList.remove("show");
    }
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        orderModal.classList.remove("show");
    }
});

/* =========================
   SEARCH + FILTER EVENTS
========================= */

if (statusFilter) {
    statusFilter.addEventListener("change", displayOrders);
}

if (orderSearch) {
    orderSearch.addEventListener("input", displayOrders);
}

/* =========================
   REFRESH
========================= */

refreshOrdersButton.addEventListener("click", loadOrders);

/* =========================
   LOGOUT
========================= */

logoutButton.addEventListener("click", async () => {
    const confirmed = confirm("Are you sure you want to log out?");

    if (!confirmed) return;

    try {
        await auth.signOut();

        window.location.href = "login.html";

    } catch (error) {
        console.error("Logout failed:", error);
        showMessage("Logout failed.", "error");
    }
});

/* =========================
   AUTHENTICATION GUARD
========================= */

auth.onAuthStateChanged(async user => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }

    console.log("Logged-in UID:", JSON.stringify(user.uid));
    console.log("Expected Admin UID:", JSON.stringify(ADMIN_UID));
    console.log("UID match:", user.uid === ADMIN_UID);
    console.log("Logged-in UID length:", user.uid.length);
    console.log("Expected UID length:", ADMIN_UID.length);

    if (user.uid !== ADMIN_UID) {
        alert("Unauthorized account.");

        await auth.signOut();

        window.location.href = "login.html";
        return;
    }

    isAdminAuthorized = true;

    adminEmail.textContent = user.email || "Administrator";

    await loadOrders();
});

console.log("NIKE FLUX Orders script loaded!");
