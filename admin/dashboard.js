
/* =========================
   NIKE FLUX ADMIN DASHBOARD
========================= */

// IMPORTANT: Only this UID is allowed to access the admin dashboard.
const ADMIN_UID = "tfL2wmVk7fV3kPkb5D28fLlaOKV2";

// HTML Elements
const adminEmail = document.getElementById("adminEmail");
const totalOrdersElement = document.getElementById("totalOrders");
const totalSalesElement = document.getElementById("totalSales");
const pendingOrdersElement = document.getElementById("pendingOrders");
const completedOrdersElement = document.getElementById("completedOrders");
const ordersTableBody = document.getElementById("ordersTableBody");
const dashboardMessage = document.getElementById("dashboardMessage");
const refreshButton = document.getElementById("refreshButton");
const logoutButton = document.getElementById("logoutButton");

let allOrders = [];

/* =========================
   HELPERS
========================= */

function formatCurrency(amount) {
    return new Intl.NumberFormat("en-PH", {
        style: "currency",
        currency: "PHP"
    }).format(Number(amount) || 0);
}

function getDateValue(dateValue) {
    if (!dateValue) return null;

    if (dateValue.toDate) {
        return dateValue.toDate();
    }

    if (dateValue instanceof Date) {
        return dateValue;
    }

    const parsedDate = new Date(dateValue);

    return isNaN(parsedDate.getTime()) ? null : parsedDate;
}

function formatDate(dateValue) {
    const date = getDateValue(dateValue);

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
    return String(value ?? "").replace(/[&<>"']/g, (character) => {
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

function getStatusClass(status) {
    return String(status || "pending")
        .toLowerCase()
        .replace(/\s+/g, "-");
}

/* =========================
   LOAD ORDERS
========================= */

async function loadDashboard() {
    dashboardMessage.textContent = "Loading orders...";
    ordersTableBody.innerHTML = "";

    refreshButton.disabled = true;
    refreshButton.textContent = "Loading...";

    try {
        const snapshot = await db.collection("orders").get();

        allOrders = snapshot.docs.map((doc) => ({
            id: doc.id,
            ...doc.data()
        }));

        // Sort orders newest to oldest
        allOrders.sort((a, b) => {
            const dateA = getDateValue(a.date)?.getTime() || 0;
            const dateB = getDateValue(b.date)?.getTime() || 0;

            return dateB - dateA;
        });

        updateDashboardStats();
        displayRecentOrders();

        dashboardMessage.textContent = "";

        console.log("Dashboard orders loaded:", allOrders.length);

    } catch (error) {
        console.error("Dashboard loading error:", error);

        dashboardMessage.textContent =
            "Failed to load orders. Please refresh and try again.";
    } finally {
        refreshButton.disabled = false;
        refreshButton.textContent = "Refresh";
    }
}

/* =========================
   UPDATE DASHBOARD STATS
========================= */

function updateDashboardStats() {
    const totalOrders = allOrders.length;

    const pendingOrders = allOrders.filter(
        order => String(order.status || "").toLowerCase() === "pending"
    ).length;

    const completedOrders = allOrders.filter(
        order => String(order.status || "").toLowerCase() === "completed"
    ).length;

    // Total sales excludes cancelled orders
    const totalSales = allOrders
        .filter(order => String(order.status || "").toLowerCase() !== "cancelled")
        .reduce((sum, order) => sum + (Number(order.total) || 0), 0);

    totalOrdersElement.textContent = totalOrders;
    totalSalesElement.textContent = formatCurrency(totalSales);
    pendingOrdersElement.textContent = pendingOrders;
    completedOrdersElement.textContent = completedOrders;
}

/* =========================
   DISPLAY RECENT ORDERS
========================= */

function displayRecentOrders() {
    // Show only the 10 newest orders
    const recentOrders = allOrders.slice(0, 10);

    if (recentOrders.length === 0) {
        ordersTableBody.innerHTML = `
            <tr>
                <td colspan="5" class="empty-table">
                    No orders found yet.
                </td>
            </tr>
        `;
        return;
    }

    ordersTableBody.innerHTML = recentOrders.map(order => {
        const orderNumber = order.orderNumber || order.id;
        const customerName = getCustomerName(order);
        const total = formatCurrency(order.total);
        const status = order.status || "pending";
        const date = formatDate(order.date);
        const statusClass = getStatusClass(status);

        return `
            <tr>
                <td>${escapeHTML(orderNumber)}</td>
                <td>${escapeHTML(customerName)}</td>
                <td>${escapeHTML(total)}</td>
                <td>
                    <span class="status-badge status-${escapeHTML(statusClass)}">
                        ${escapeHTML(status)}
                    </span>
                </td>
                <td>${escapeHTML(date)}</td>
            </tr>
        `;
    }).join("");
}

/* =========================
   ADMIN AUTHENTICATION
========================= */

auth.onAuthStateChanged(async (user) => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }

    // Block accounts other than the designated admin
    if (user.uid !== ADMIN_UID) {
        alert("Unauthorized access. Please sign in with the admin account.");

        await auth.signOut();

        window.location.href = "login.html";
        return;
    }

    adminEmail.textContent = user.email || "Administrator";

    console.log("Admin dashboard access granted.");

    await loadDashboard();
});

/* =========================
   REFRESH BUTTON
========================= */

refreshButton.addEventListener("click", () => {
    loadDashboard();
});

/* =========================
   LOGOUT BUTTON
========================= */

logoutButton.addEventListener("click", async () => {
    const confirmed = confirm("Are you sure you want to log out?");

    if (!confirmed) return;

    try {
        await auth.signOut();

        window.location.href = "login.html";

    } catch (error) {
        console.error("Logout error:", error);
        alert("Logout failed. Please try again.");
    }
});

console.log("Admin dashboard script loaded!");
