/**
 * Nike shoes – products, cart + checkout
 * Products and checkout use Firebase services; cart data stays in localStorage.
 */
(function () {
  "use strict";

  const firebaseClientReady = new Promise((resolve) => {
    if (window.firebaseApiBase) {
      resolve();
      return;
    }
    window.addEventListener("firebase:ready", resolve, { once: true });
  });

  const CART_KEY = "nike_cart";
  const COUPON_KEY = "nike_coupon";
  const MAX_PRODUCT_QUANTITY = 20;
  const PRODUCT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

  let PRODUCTS = [];
  window.SHOP_PRODUCTS = PRODUCTS;

  /* ---------- helpers ---------- */
  function normalizeCartItem(item) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const name = typeof item.name === "string" ? item.name.trim() : "";
    const hasPrice = typeof item.price === "number" ||
      (typeof item.price === "string" && item.price.trim() !== "");
    const hasQuantity = typeof item.qty === "number" ||
      (typeof item.qty === "string" && item.qty.trim() !== "");
    const price = Number(item.price);
    const qty = Number(item.qty);
    if (
      !PRODUCT_ID_PATTERN.test(id) ||
      !name ||
      name.length > 160 ||
      !hasPrice ||
      !Number.isFinite(price) ||
      price < 0 ||
      !hasQuantity ||
      !Number.isInteger(qty) ||
      qty < 1 ||
      qty > MAX_PRODUCT_QUANTITY ||
      (item.stockStatus != null && !["in_stock", "out_of_stock"].includes(item.stockStatus)) ||
      (item.image != null && typeof item.image !== "string") ||
      (typeof item.image === "string" && item.image.length > 255)
    ) {
      return null;
    }

    return {
      id,
      name,
      price,
      image: typeof item.image === "string" ? item.image : "",
      stockStatus: item.stockStatus === "out_of_stock" ? "out_of_stock" : "in_stock",
      qty,
    };
  }

  function getCart() {
    let stored;
    try {
      stored = localStorage.getItem(CART_KEY);
    } catch (error) {
      console.error("Could not read the saved cart:", error);
      showToast("Could not access your saved cart. Check your browser storage settings.");
      return [];
    }
    if (!stored) return [];

    let parsed;
    try {
      parsed = JSON.parse(stored);
    } catch (error) {
      console.error("Saved cart data is invalid:", error);
      try {
        localStorage.removeItem(CART_KEY);
        showToast("Your saved cart was invalid and has been cleared.");
      } catch (storageError) {
        console.error("Could not clear invalid cart data:", storageError);
        showToast("Your saved cart is invalid and could not be cleared. Check browser storage settings.");
      }
      return [];
    }
    if (!Array.isArray(parsed)) {
      console.error("Saved cart data is not a list.");
      try {
        localStorage.removeItem(CART_KEY);
        showToast("Your saved cart was invalid and has been cleared.");
      } catch (error) {
        console.error("Could not clear invalid cart data:", error);
        showToast("Your saved cart is invalid and could not be cleared. Check browser storage settings.");
      }
      return [];
    }

    const quantities = new Map();
    const cart = [];
    parsed.forEach((value) => {
      const item = normalizeCartItem(value);
      if (!item) return;
      const total = (quantities.get(item.id) || 0) + item.qty;
      if (total > MAX_PRODUCT_QUANTITY) return;
      quantities.set(item.id, total);
      cart.push(item);
    });
    if (cart.length !== parsed.length) {
      console.error("Invalid items were found in the saved cart.");
      try {
        localStorage.setItem(CART_KEY, JSON.stringify(cart));
        showToast("Invalid items were removed from your saved cart.");
      } catch (error) {
        console.error("Could not repair the saved cart:", error);
        showToast("Invalid cart items could not be saved. Check browser storage settings.");
      }
    }
    return cart;
  }

  function saveCart(cart) {
    const normalized = Array.isArray(cart) ? cart.map(normalizeCartItem) : [];
    if (!Array.isArray(cart) || normalized.some((item) => item === null)) {
      console.error("Refusing to save invalid cart data.");
      showToast("Could not save your cart because an item is invalid.");
      return false;
    }
    const quantities = new Map();
    for (const item of normalized) {
      const total = (quantities.get(item.id) || 0) + item.qty;
      if (total > MAX_PRODUCT_QUANTITY) {
        showToast(`You can add up to ${MAX_PRODUCT_QUANTITY} of each product per order.`);
        return false;
      }
      quantities.set(item.id, total);
    }
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(normalized));
    } catch (error) {
      console.error("Could not save the cart:", error);
      showToast("Could not save your cart. Check your browser storage settings.");
      return false;
    }
    updateCartCount();
    return true;
  }

  function clearCart() {
    try {
      localStorage.removeItem(CART_KEY);
      localStorage.removeItem(COUPON_KEY);
    } catch (error) {
      console.error("Could not clear the cart:", error);
      showToast("Could not clear your cart. Check your browser storage settings.");
      return false;
    }
    updateCartCount();
    return true;
  }

  function formatPeso(n) {
    return "₱" + Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function cartSubtotal(cart) {
    return cart.reduce((s, i) => s + i.price * i.qty, 0);
  }

  function updateCartCount() {
    const cart = getCart();
    const count = cart.reduce((s, i) => s + i.qty, 0);
    document.querySelectorAll(".cart-count").forEach((el) => {
      el.textContent = count;
    });
  }

  function showToast(msg) {
    let t = document.querySelector(".shop-toast");
    if (!t) {
      t = document.createElement("div");
      t.className = "shop-toast";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add("is-visible");
    setTimeout(() => t.classList.remove("is-visible"), 2500);
  }

  function isValidEmail(email) {
    return typeof email === "string" &&
      email.length <= 254 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function clearFieldErrors(form) {
    form.querySelectorAll(".field-error").forEach((error) => error.remove());
    form.querySelectorAll(".is-invalid").forEach((input) => input.classList.remove("is-invalid"));
  }

  function showFieldError(input, message) {
    if (!input) return;
    input.classList.add("is-invalid");
    const error = document.createElement("span");
    error.className = "field-error";
    error.setAttribute("role", "alert");
    error.textContent = message;
    input.insertAdjacentElement("afterend", error);
  }

  function clearInputError(input) {
    if (!input) return;
    input.classList.remove("is-invalid");
    const error = input.nextElementSibling;
    if (error && error.classList.contains("field-error")) error.remove();
  }

  function setCheckoutError(message) {
    const error = document.getElementById("checkout-error");
    if (!error) return;
    error.textContent = message || "";
    error.hidden = !message;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showCatalogError() {
    const message = "Could not load products. Check the Firebase configuration and try again.";
    ["shop-product-list", "product-list", "related-product-list"].forEach((id) => {
      const list = document.getElementById(id);
      if (list) list.innerHTML = `<div class="col-12"><p class="empty-cart">${message}</p></div>`;
    });
    const detail = document.querySelector("#product-detail-page .product-content");
    if (detail) detail.innerHTML = `<p class="empty-cart">${message}</p>`;
  }

  async function loadProducts() {
    try {
      await firebaseClientReady;
      const response = await fetch(`${window.firebaseApiBase}/products.php`, {
        headers: { Accept: "application/json" },
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "The product API returned an error.");
      }
      if (!Array.isArray(result.products)) {
        throw new Error("The product API returned an invalid catalog.");
      }

      PRODUCTS = result.products;
      window.SHOP_PRODUCTS = PRODUCTS;
      renderShopPage();
      renderHomeProducts();
      renderProductDetail();
      renderRelatedProducts();
    } catch (error) {
      console.error("Product catalog failed to load:", error);
      showCatalogError();
    }
  }

  /* ---------- cart page ---------- */
  function renderCartPage() {
    const body = document.getElementById("cart-table-body");
    if (!body) return;

    const cart = getCart();
    if (!cart.length) {
      body.innerHTML = `<tr><td colspan="5" class="empty-cart">Your cart is empty. <a href="categories.html">Shop now</a></td></tr>`;
      setTotals(0, 0, 0);
      return;
    }

    body.innerHTML = cart
      .map(
        (item, idx) => `
      <tr data-idx="${idx}">
        <td class="product-col">
          <img src="${escapeHtml(item.image || "img/products/product-1.jpg")}" alt="">
          <div class="p-title">
            <h5>${escapeHtml(item.name)}</h5>
          </div>
        </td>
        <td>${formatPeso(item.price)}</td>
        <td class="quan">
          <input type="number" min="1" max="20" step="1" required value="${item.qty}" class="cart-qty" data-idx="${idx}">
        </td>
        <td>${formatPeso(item.price * item.qty)}</td>
        <td><a href="#" class="remove-item" data-idx="${idx}">×</a></td>
      </tr>`
      )
      .join("");

    const sub = cartSubtotal(cart);
    const discount = getDiscount(sub);
    setTotals(sub, 0, discount);

    body.querySelectorAll(".cart-qty").forEach((inp) => {
      inp.addEventListener("change", () => {
        const cart = getCart();
        const i = +inp.dataset.idx;
        if (!cart[i]) {
          renderCartPage();
          return;
        }
        const quantity = Number(inp.value);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PRODUCT_QUANTITY) {
          inp.value = String(cart[i].qty);
          showToast(`Quantity must be a whole number from 1 to ${MAX_PRODUCT_QUANTITY}.`);
          return;
        }
        cart[i].qty = quantity;
        if (!saveCart(cart)) return;
        renderCartPage();
      });
    });

    body.querySelectorAll(".remove-item").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        const cart = getCart();
        cart.splice(+btn.dataset.idx, 1);
        if (!saveCart(cart)) return;
        renderCartPage();
        showToast("Item removed");
      });
    });
  }

  function getDiscount(sub) {
    const code = getCouponCode();
    if (code === "NIKE20") return Math.round(sub * 0.2 * 100) / 100;
    return 0;
  }

  function getCouponCode() {
    try {
      const code = (localStorage.getItem(COUPON_KEY) || "").toUpperCase();
      if (!code || code === "NIKE20") return code;
      console.error("An invalid saved coupon code was found.");
      localStorage.removeItem(COUPON_KEY);
      showToast("An invalid saved coupon was removed.");
      return "";
    } catch (error) {
      console.error("Could not read the saved coupon:", error);
      showToast("Could not access your saved coupon.");
      return "";
    }
  }

  function setTotals(sub, ship, disc) {
    const total = Math.max(0, sub + ship - disc);
    const el = (id, v) => {
      const n = document.getElementById(id);
      if (n) n.textContent = formatPeso(v);
    };
    el("cart-subtotal", sub);
    el("cart-shipping", ship);
    el("cart-discount", disc);
    el("cart-total", total);
  }

  /* ---------- checkout summary ---------- */
  function renderCheckoutSummary() {
    const box = document.getElementById("checkout-summary");
    if (!box) return;

    const cart = getCart();
    if (!cart.length) {
      box.innerHTML = `<p class="empty-cart">Cart is empty</p>`;
      return;
    }

    const sub = cartSubtotal(cart);
    const disc = getDiscount(sub);
    const total = Math.max(0, sub - disc);

    let html = cart
      .map(
        (i) => `
      <div class="cart-item">
        <span class="product-name">${escapeHtml(i.name)} × ${i.qty}</span>
        <p>${formatPeso(i.price * i.qty)}</p>
      </div>`
      )
      .join("");

    html += `
      <div class="cart-total">
        <span>Total</span>
        <p>${formatPeso(total)}</p>
      </div>`;
    box.innerHTML = html;
  }

  /* ---------- payment UI toggle ---------- */
  function setupPaymentToggle() {
    const gcashRadio = document.getElementById("pay-gcash");
    const codRadio = document.getElementById("pay-cod");
    const gcashNote = document.getElementById("gcash-note");
    const codNote = document.getElementById("cod-note");

    if (!gcashRadio || !codRadio) return;

    function sync() {
      const isGcash = gcashRadio.checked;
      if (gcashNote) gcashNote.hidden = !isGcash;
      if (codNote) codNote.hidden = isGcash;
    }

    gcashRadio.addEventListener("change", sync);
    codRadio.addEventListener("change", sync);
    sync();
  }

  /* ---------- PayMongo QR (GCash scan) ---------- */
  const PENDING_PAY_KEY = "nike_bb_pending_paymongo";
  let paymongoPoll = null;
  let orderFinished = false;

  function setPaymentStatus(state, message) {
    const el = document.getElementById("payment-status");
    if (!el) return;
    el.className = "payment-status status-" + state;
    const text = el.querySelector(".status-text");
    if (!text) return;
    if (message) text.textContent = message;
    else if (state === "pending") text.textContent = "Connecting to PayMongo…";
    else if (state === "processing") text.textContent = "Waiting for GCash scan…";
    else if (state === "success") text.textContent = "Payment successful ✓";
    else if (state === "failed") text.textContent = "Payment failed";
  }

  function stopPaymongoPoll() {
    if (paymongoPoll) {
      clearInterval(paymongoPoll);
      paymongoPoll = null;
    }
  }

  function openPaymongoOverlay(name, email, amount) {
    const overlay = document.getElementById("paymongo-overlay");
    if (!overlay) return;

    const customer = overlay.querySelector(".paymongo-customer");
    const amountEl = overlay.querySelector(".paymongo-amount");
    const qrImg = document.getElementById("gcash-qr");

    if (customer) customer.textContent = name + " · " + email;
    if (amountEl) amountEl.textContent = formatPeso(amount);
    if (qrImg) {
      qrImg.removeAttribute("src");
      qrImg.alt = "PayMongo QR code";
    }

    setPaymentStatus("pending", "Connecting to PayMongo…");
    overlay.classList.add("is-open");
    overlay.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
  }

  function closeGcashQR() {
    stopPaymongoPoll();
    const overlay = document.getElementById("paymongo-overlay");
    if (!overlay) return;
    overlay.classList.remove("is-open");
    overlay.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
  }

  function buildOrderSnapshot(name, email, method, extras) {
    const extra = extras || {};
    const cart = extra.items || getCart();
    const sub = extra.sub != null ? extra.sub : cartSubtotal(cart);
    const discount = extra.discount != null ? extra.discount : getDiscount(sub);
    const total = extra.total != null ? extra.total : Math.max(0, sub - discount);
    return {
      id: extra.id != null ? extra.id : null,
      orderNumber: extra.orderNumber || "",
      name: name || extra.name || "Customer",
      email: email || extra.email || "",
      shippingAddress: extra.shippingAddress || "",
      method: method || extra.method || "gcash",
      items: cart.map((i) => ({
        id: i.id,
        name: i.name,
        image: i.image || "",
        qty: i.qty,
        price: i.price,
      })),
      sub,
      discount,
      total,
      paymentIntentId: extra.paymentIntentId || "",
      clientKey: extra.clientKey || "",
      date: extra.date || Date.now(),
    };
  }

  function finishOrder(order) {
    if (orderFinished) return;
    orderFinished = true;
    const name = order.name;
    const method = order.method;
    stopPaymongoPoll();
    const cartCleared = clearCart();
    try {
      sessionStorage.removeItem(PENDING_PAY_KEY);
    } catch (error) {
      console.error("Could not clear pending payment data:", error);
    }
    closeGcashQR();

    const form = document.getElementById("checkout-form");
    const success = document.getElementById("order-success");
    if (form) form.hidden = true;
    if (success) {
      success.hidden = false;
      const heading = success.querySelector("h3");
      if (heading) heading.textContent = method === "cod" ? "Order placed" : "Payment successful";
      const copy = success.querySelector(".order-success-copy");
      if (copy) {
        copy.textContent =
          method === "cod"
            ? `Thanks ${name}! Your order is placed. Pay cash on delivery.`
            : `Thanks ${name}! Your payment was received through PayMongo.`;
      }
      const orderNumber = success.querySelector("[data-order-number]");
      if (orderNumber) {
        orderNumber.textContent = order.orderNumber || (order.id != null ? `#${order.id}` : "Unavailable");
      }
      const receiptStatus = success.querySelector(".order-receipt-status");
      if (receiptStatus) {
        if (method === "cod") {
          receiptStatus.textContent = order.receiptEmailSent
            ? "Your receipt was emailed to " + order.email + "."
            : "Your order is saved, but we couldn't email the receipt. Please contact the store.";
        } else {
          receiptStatus.textContent =
            "Your receipt will be emailed after the store verifies your GCash payment.";
        }
      }
    }
    showToast(cartCleared ? "Order placed — cart cleared" : "Order placed, but the cart could not be cleared.");
  }

  function storePendingPayment(order) {
    try {
      sessionStorage.setItem(PENDING_PAY_KEY, JSON.stringify(order));
      return true;
    } catch (error) {
      console.error("Could not save pending payment details:", error);
      return false;
    }
  }

  function startStatusPoll(order) {
    stopPaymongoPoll();
    paymongoPoll = setInterval(async () => {
      try {
        const data = await window.PaymongoGcash.getStatus(order.paymentIntentId, order.clientKey);
        if (!data || typeof data.status !== "string") {
          throw new Error("PayMongo returned an invalid payment status.");
        }
        if (data.status === "succeeded") {
          setPaymentStatus("success");
          finishOrder(order);
        } else if (data.status === "processing") {
          setPaymentStatus("processing", "Processing payment…");
        } else if (data.status === "awaiting_next_action") {
          setPaymentStatus("processing", "Waiting for GCash scan…");
        } else if (
          data.status === "failed" ||
          data.status === "cancelled" ||
          data.status === "canceled" ||
          data.status === "requires_payment_method"
        ) {
          stopPaymongoPoll();
          setPaymentStatus("failed", "Payment was not completed. You can try again.");
        } else {
          throw new Error("PayMongo returned an unsupported payment status.");
        }
      } catch (error) {
        console.error("Could not check PayMongo payment status:", error);
        setPaymentStatus("processing", "Could not check payment status. Retrying…");
      }
    }, 3000);
  }

  async function saveOrder(order, cart) {
    let response;
    try {
      const headers = await window.firebaseAuthHeaders();
      response = await fetch(`${window.firebaseApiBase}/orders.php`, {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: order.name,
          email: order.email,
          shippingAddress: order.shippingAddress,
          method: order.method,
          coupon: getCouponCode(),
          items: cart.map((item) => ({ id: item.id, qty: item.qty })),
        }),
      });
    } catch (error) {
      console.error("Could not reach the order service:", error);
      throw new Error("Could not connect to the order service. Check your Firebase configuration and connection.");
    }

    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error("The order service returned an invalid response.");
    }
    if (!response.ok) {
      throw new Error(result.error || "Could not save your order.");
    }
    if (!result || typeof result.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(result.id) ||
      !/^NIKE-[A-F0-9]{12}$/.test(result.orderNumber || "")) {
      throw new Error("The order service returned incomplete order details.");
    }
    return result;
  }

  async function startPaymongoGcash(order) {
    const name = order.name;
    const email = order.email;
    const amount = order.total;
    orderFinished = false;
    openPaymongoOverlay(name, email, amount);
    if (!storePendingPayment(order)) {
      setPaymentStatus("failed", "Could not save payment recovery details. Your order is pending; contact the store before retrying.");
      showToast("Could not save payment recovery details.");
      return;
    }

    if (!window.PaymongoGcash) {
      setPaymentStatus("failed", "PayMongo script did not load. Refresh check-out.html.");
      return;
    }

    let data;
    try {
      data = await window.PaymongoGcash.startCheckout({ name, email, amount, orderId: order.id });
    } catch (err) {
      const msg = (err && err.message) || "PayMongo could not create a QR code";
      setPaymentStatus("failed", msg);
      showToast(msg);
      return;
    }

    const qrImg = document.getElementById("gcash-qr");
    if (
      !data ||
      typeof data.qrImageUrl !== "string" ||
      !data.qrImageUrl ||
      typeof data.paymentIntentId !== "string" ||
      !data.paymentIntentId ||
      typeof data.clientKey !== "string" ||
      !data.clientKey ||
      !qrImg
    ) {
      setPaymentStatus("failed", "PayMongo did not return a QR code. Enable QR Ph in your PayMongo dashboard.");
      return;
    }

    qrImg.src = data.qrImageUrl;
    qrImg.style.imageRendering = "pixelated";
    order.paymentIntentId = data.paymentIntentId;
    order.clientKey = data.clientKey;
    const recoverySaved = storePendingPayment(order);
    setPaymentStatus("processing", "Waiting for GCash scan…");
    if (!recoverySaved) {
      setPaymentStatus("processing", "Keep this page open: payment recovery details could not be saved.");
      showToast("Payment is active, but recovery details could not be saved.");
    }
    startStatusPoll(order);
  }

  async function maybeCompletePaymongoReturn() {
    if (!document.getElementById("checkout-form")) return;

    const params = new URLSearchParams(window.location.search);
    const intentId =
      params.get("payment_intent_id") ||
      params.get("paymentIntentId") ||
      "";
    const clientKeyFromUrl = params.get("client_key") || params.get("clientKey") || "";
    if (!intentId) return;

    let pending;
    try {
      const stored = sessionStorage.getItem(PENDING_PAY_KEY);
      pending = stored ? JSON.parse(stored) : null;
    } catch (error) {
      console.error("Could not restore pending payment details:", error);
      setPaymentStatus("failed", "Could not restore payment details. Contact the store before retrying.");
      setCheckoutError("Could not restore payment details. Contact the store before retrying.");
      showToast("Could not restore payment details.");
      return;
    }
    if (
      !pending ||
      typeof pending !== "object" ||
      !pending.email ||
      !pending.name ||
      pending.paymentIntentId !== intentId
    ) {
      setPaymentStatus("failed", "Payment details are missing. Contact the store before retrying.");
      setCheckoutError("Payment details are missing. Contact the store before retrying.");
      showToast("Payment details are missing.");
      return;
    }

    const name = pending.name || "Customer";
    const order = buildOrderSnapshot(name, pending.email || "", "gcash", pending);
    openPaymongoOverlay(name, order.email, order.total || pending.amount || 0);
    setPaymentStatus("processing", "Confirming payment…");

    try {
      const data = await window.PaymongoGcash.getStatus(
        intentId,
        clientKeyFromUrl || pending.clientKey || ""
      );
      if (data.status === "succeeded") {
        setPaymentStatus("success");
        finishOrder(order);
        window.history.replaceState({}, "", "check-out.html");
        return;
      }
      if (data.status === "processing" || data.status === "awaiting_next_action") {
        setPaymentStatus("processing", "Payment is still processing. Keep this page open.");
        order.paymentIntentId = intentId;
        order.clientKey = clientKeyFromUrl || pending.clientKey || "";
        if (order.clientKey) startStatusPoll(order);
        else setPaymentStatus("failed", "The payment verification key is missing. Contact the store.");
        return;
      }
      setPaymentStatus("failed", "Payment was not completed. You can try again.");
    } catch (err) {
      setPaymentStatus(
        "failed",
        (err && err.message) || "Could not confirm payment with PayMongo."
      );
    }
  }

  function setupCheckoutForm() {
    const form = document.getElementById("checkout-form");
    if (!form) return;

    form.querySelectorAll("input, textarea").forEach((field) => {
      field.addEventListener("input", () => clearInputError(field));
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();

      const name = (document.getElementById("order-name") || {}).value?.trim() || "";
      const email = (document.getElementById("order-email") || {}).value?.trim() || "";
      const shippingAddress = (document.getElementById("order-address") || {}).value?.trim() || "";
      const selectedPayment = document.querySelector('input[name="payment"]:checked');
      const method = selectedPayment ? selectedPayment.value : "";

      clearFieldErrors(form);
      setCheckoutError("");
      let ok = true;
      let validationMessage = "";

      if (name.length < 2 || name.length > 60) {
        showFieldError(document.getElementById("order-name"), "Enter a name between 2 and 60 characters.");
        ok = false;
      }
      if (!isValidEmail(email)) {
        showFieldError(document.getElementById("order-email"), "Enter a valid email address (up to 254 characters).");
        ok = false;
      }
      if (shippingAddress.length < 8 || shippingAddress.length > 500) {
        showFieldError(document.getElementById("order-address"), "Enter a shipping address between 8 and 500 characters.");
        ok = false;
      }
      if (!["cod", "gcash"].includes(method)) {
        validationMessage = "Choose a valid payment method.";
        ok = false;
      }

      const cart = getCart();
      if (!cart.length) {
        setCheckoutError("Your cart is empty. Add an in-stock product before checking out.");
        showToast("Cart is empty");
        return;
      }

      if (!ok) {
        setCheckoutError(validationMessage || "Please correct the highlighted fields and try again.");
        return;
      }

      const sub = cartSubtotal(cart);
      const discount = getDiscount(sub);
      const total = Math.max(0, sub - discount);
      const order = buildOrderSnapshot(name, email, method, {
        items: cart,
        sub,
        discount,
        total,
        shippingAddress,
      });
      orderFinished = false;

      const submit = form.querySelector("button[type='submit']");
      if (submit) submit.disabled = true;
      try {
        Object.assign(order, await saveOrder(order, cart));
        if (method === "cod") {
          finishOrder(order);
          return;
        }

        await startPaymongoGcash(order);
      } catch (error) {
        const message = error.message || "Could not save your order. Please try again.";
        setCheckoutError(message);
        showToast(message);
      } finally {
        if (submit) submit.disabled = false;
      }
    });

    const overlay = document.getElementById("paymongo-overlay");
    if (overlay) {
      overlay.querySelector("[data-cancel-pay]")?.addEventListener("click", closeGcashQR);
    }
  }

  /* ---------- cart page buttons ---------- */
  function setupCartButtons() {
    document.querySelector(".clear-btn")?.addEventListener("click", () => {
      if (!clearCart()) return;
      renderCartPage();
      showToast("Cart cleared");
    });

    document.querySelector(".update-btn")?.addEventListener("click", () => {
      renderCartPage();
      showToast("Cart updated");
    });

    const couponInput = document.getElementById("coupon-code");
    if (couponInput) {
      couponInput.addEventListener("change", () => {
        const code = couponInput.value.trim().toUpperCase();
        try {
          if (code === "NIKE20") {
            localStorage.setItem(COUPON_KEY, code);
            showToast("Coupon NIKE20 applied (−20%)");
          } else {
            localStorage.removeItem(COUPON_KEY);
            if (code) showToast("Invalid coupon");
          }
        } catch (error) {
          console.error("Could not save coupon selection:", error);
          showToast("Could not save the coupon. Check your browser storage settings.");
        }
        renderCartPage();
      });
    }
  }

  /* ---------- public: add to cart (for product pages) ---------- */
  window.addToCart = async function (product) {
    const currentProduct = product && typeof product.id === "string"
      ? findProduct(product.id)
      : null;
    if (!currentProduct) {
      showToast("Product is unavailable. Refresh the catalog and try again.");
      return;
    }
    if (currentProduct.stockStatus === "out_of_stock") {
      showToast("This product is out of stock.");
      return;
    }
    const quantity = product.qty == null || product.qty === "" ? 1 : Number(product.qty);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PRODUCT_QUANTITY) {
      showToast(`Choose a whole-number quantity from 1 to ${MAX_PRODUCT_QUANTITY}.`);
      return;
    }

    let user;
    try {
      user = await window.requireAuth();
    } catch (error) {
      console.error("Could not verify the current user:", error);
      showToast("Could not verify your account. Try again.");
      return;
    }

    if (!user) {
      if (typeof window.openAuthModal === "function") {
        window.openAuthModal("login", {
          message: "Sign in or create an account before adding products to your cart.",
          onSuccess: () => window.addToCart(product),
        });
      } else {
        const next = window.location.pathname.split("/").pop() + window.location.search;
        window.location.href = "login.html?next=" + encodeURIComponent(next);
      }
      return;
    }

    const cart = getCart();
    const existing = cart.find((item) => item.id === currentProduct.id);
    if (existing && existing.qty + quantity > MAX_PRODUCT_QUANTITY) {
      showToast(`You can add up to ${MAX_PRODUCT_QUANTITY} of this product per order.`);
      return;
    }
    if (existing) existing.qty += quantity;
    else cart.push({ ...currentProduct, qty: quantity });
    if (!saveCart(cart)) return;
    showToast("Added to cart");
  };

  function findProduct(id) {
    return PRODUCTS.find((p) => p.id === id);
  }

  function addProductById(id, qty) {
    const product = findProduct(id);
    if (!product) {
      showToast("Product is not available. Load the catalog first.");
      return;
    }
    return window.addToCart({ id: product.id, qty });
  }

  function productCardHtml(p) {
    const outOfStock = p.stockStatus === "out_of_stock";
    const badge = outOfStock
      ? `<div class="p-status out-of-stock">Out of stock</div>`
      : p.status
      ? `<div class="p-status ${escapeHtml(p.status)}">${escapeHtml(p.status)}</div>`
      : "";
    return `
      <div class="col-lg-3 col-sm-6 mix ${escapeHtml(p.category)}">
        <div class="single-product-item">
          <figure>
            <a href="product-page.html?id=${encodeURIComponent(p.id)}" class="product-image-btn">
              <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}">
            </a>
            ${badge}
          </figure>
          <div class="product-text">
            <a href="product-page.html?id=${encodeURIComponent(p.id)}"><h6>${escapeHtml(p.name)}</h6></a>
            <p>${formatPeso(p.price)}</p>
            <button type="button" class="add-to-cart-btn" data-add-id="${escapeHtml(p.id)}" ${outOfStock ? "disabled" : ""}>${outOfStock ? "Out of stock" : "Add to cart"}</button>
          </div>
        </div>
      </div>`;
  }

  function sortedProducts(list, sort) {
    const items = list.slice();
    if (sort === "price" || sort === "price-asc") items.sort((a, b) => a.price - b.price);
    else if (sort === "price-desc") items.sort((a, b) => b.price - a.price);
    else if (sort === "newest") items.reverse();
    return items;
  }

  function bindAddButtons(root) {
    (root || document).querySelectorAll("[data-add-id]").forEach((btn) => {
      if (btn.dataset.bound === "1") return;
      btn.dataset.bound = "1";
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        const qtyInput = document.getElementById("product-qty");
        const qty = qtyInput ? qtyInput.value : 1;
        const quantity = qty === "" ? NaN : Number(qty);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PRODUCT_QUANTITY) {
          showToast(`Choose a whole-number quantity from 1 to ${MAX_PRODUCT_QUANTITY}.`);
          if (qtyInput) qtyInput.focus();
          return;
        }
        btn.disabled = true;
        Promise.resolve(addProductById(btn.getAttribute("data-add-id"), quantity))
          .catch((error) => {
            console.error("Could not add the product to the cart:", error);
            showToast("Could not add this product. Please try again.");
          })
          .finally(() => {
            btn.disabled = false;
          });
      });
    });
  }

  function renderProductGrid(container, products) {
    if (!container) return;
    if (!products.length) {
      container.innerHTML = `<div class="col-12"><p class="empty-cart">No products found.</p></div>`;
      return;
    }
    container.innerHTML = products.map(productCardHtml).join("");
    bindAddButtons(container);
  }

  function renderShopPage() {
    const list = document.getElementById("shop-product-list");
    if (!list) return;

    const countEl = document.querySelector(".categories-filter .cf-right span");
    const sortEl = document.querySelector(".categories-filter select.sort");

    function paint() {
      const sort = (sortEl && sortEl.value) || "";
      const items = sortedProducts(PRODUCTS, sort);
      renderProductGrid(list, items);
      if (countEl) countEl.textContent = items.length + " Products";
    }

    if (sortEl) {
      sortEl.addEventListener("change", paint);
    }
    paint();
  }

  function renderHomeProducts() {
    const list = document.getElementById("product-list");
    if (!list) return;
    renderProductGrid(list, PRODUCTS);
    if (window.mixitup && !list.dataset.mixitup) {
      window.mixitup(list);
      list.dataset.mixitup = "1";
    }
  }

  function renderRelatedProducts() {
    const list = document.getElementById("related-product-list");
    if (!list) return;
    const params = new URLSearchParams(window.location.search);
    const currentId = params.get("id") || "nike-gt-cut-3";
    const related = PRODUCTS.filter((p) => p.id !== currentId).slice(0, 8);
    renderProductGrid(list, related);
  }

  function renderProductDetail() {
    const page = document.getElementById("product-detail-page");
    if (!page) return;

    const params = new URLSearchParams(window.location.search);
    if (!PRODUCTS.length) return;
    const requestedId = params.get("id");
    const product = requestedId ? findProduct(requestedId) : PRODUCTS[0];
    if (!product) {
      const content = page.querySelector(".product-content");
      if (content) {
        content.innerHTML = '<p class="empty-cart">Product not found. <a href="categories.html">Browse products</a></p>';
      }
      page.querySelectorAll(".product-img img").forEach((img) => {
        img.hidden = true;
      });
      return;
    }

    const title = page.querySelector(".product-content h2");
    const price = page.querySelector(".pc-meta h5");
    const desc = page.querySelector(".product-content > p");
    const addBtn = page.querySelector("[data-add-id]");
    page.querySelectorAll(".product-img img").forEach((img) => {
      img.src = product.image;
      img.alt = product.name;
    });
    if (title) title.textContent = product.name;
    if (price) price.textContent = formatPeso(product.price);
    if (desc) desc.textContent = product.description;
    page.querySelectorAll(".product-img .p-status").forEach((badge) => {
      if (product.stockStatus === "out_of_stock") {
        badge.className = "p-status out-of-stock";
        badge.textContent = "Out of stock";
        badge.hidden = false;
      } else if (product.status) {
        badge.className = "p-status " + product.status;
        badge.textContent = product.status;
        badge.hidden = false;
      } else {
        badge.hidden = true;
      }
    });
    if (addBtn) {
      const outOfStock = product.stockStatus === "out_of_stock";
      addBtn.setAttribute("data-add-id", product.id);
      addBtn.disabled = outOfStock;
      addBtn.setAttribute("aria-disabled", String(outOfStock));
      addBtn.textContent = outOfStock ? "Out of stock" : "Add to cart";
    }

    const crumb = document.querySelector(".page-breadcrumb .active");
    if (crumb) crumb.textContent = product.name;
  }

  /* ---------- init ---------- */
  document.addEventListener("DOMContentLoaded", () => {
    updateCartCount();
    maybeCompletePaymongoReturn();
    renderShopPage();
    renderHomeProducts();
    renderProductDetail();
    renderRelatedProducts();
    renderCartPage();
    renderCheckoutSummary();
    setupPaymentToggle();
    setupCheckoutForm();
    setupCartButtons();
    bindAddButtons(document);
    loadProducts();
  });
})();