"use strict";

const crypto = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");
const { defineSecret } = require("firebase-functions/params");
const { onRequest } = require("firebase-functions/v2/https");
const { HttpError, parseDailySalesCsv, productFields, requiredString } = require("./validation");

initializeApp();

const db = getFirestore();
const RESEND_API_KEY = defineSecret("RESEND_API_KEY");
const PAYMONGO_SECRET_KEY = defineSecret("PAYMONGO_SECRET_KEY");
const MAX_ORDER_ITEMS = 50;
const MAX_ITEM_QUANTITY = 20;

function respond(res, status, data) {
  res.status(status).set("Cache-Control", "no-store").json(data);
}

function toDate(value) {
  if (value && typeof value.toDate === "function") return value.toDate();
  return value instanceof Date ? value : new Date(value);
}

function serializeDate(value) {
  const date = toDate(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function safeProduct(snapshot) {
  const value = snapshot.data();
  return {
    id: snapshot.id,
    sortOrder: Number(value.sortOrder || 0),
    name: value.name,
    price: Number(value.price),
    category: value.category,
    status: value.status || "",
    stockStatus: value.stockStatus || "in_stock",
    image: value.image || "",
    description: value.description || "",
  };
}

async function authContext(req, adminOnly = false) {
  const header = req.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) throw new HttpError(401, "Sign in is required.");

  let claims;
  try {
    claims = await getAuth().verifyIdToken(token);
  } catch {
    throw new HttpError(401, "Your sign-in has expired. Sign in again.");
  }

  const account = await getAuth().getUser(claims.uid);
  if (account.disabled) throw new HttpError(403, "This account is suspended.");
  const profile = await db.collection("users").doc(claims.uid).get();
  if (!profile.exists || profile.data().isActive !== true) {
    throw new HttpError(403, "This account is suspended or not fully set up.");
  }
  if (adminOnly && claims.admin !== true) {
    throw new HttpError(403, "Administrator access is required.");
  }

  return { uid: claims.uid, email: claims.email || "", admin: claims.admin === true };
}

async function sendReceipt(order) {
  const apiKey = RESEND_API_KEY.value();
  const fromEmail = process.env.RESEND_SENDER_EMAIL || "";
  const fromName = process.env.RESEND_SENDER_NAME || "";
  if (!apiKey || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail) || !fromName.trim()) {
    console.error("Receipt email is not configured.");
    return false;
  }

  const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
  const money = (amount) => `PHP ${Number(amount).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  const itemText = order.items.map((item) => `${item.name} x ${item.qty} - ${money(item.price * item.qty)}`);
  const itemHtml = order.items.map((item) =>
    `<li>${escape(item.name)} x ${Number(item.qty)} - ${money(item.price * item.qty)}</li>`
  );
  const message = {
    from: `${fromName.trim()} <${fromEmail}>`,
    to: [order.customerEmail],
    subject: `Your order receipt - ${order.orderNumber}`,
    text: `Hi ${order.customerName},\n\nThank you for your order.\n\nOrder ID: ${order.orderNumber}\n` +
      `Payment: ${order.paymentMethod === "cod" ? "Cash on Delivery" : "GCash via PayMongo (payment verified)"}\n\n` +
      `Items:\n${itemText.join("\n")}\n\nShipping address: ${order.shippingAddress}\n` +
      `Subtotal: ${money(order.subtotal)}\nDiscount: ${money(order.discount)}\nTotal: ${money(order.total)}`,
    html: `<h2>Thanks for your order, ${escape(order.customerName)}!</h2>` +
      `<p>Order ID: <strong>${escape(order.orderNumber)}</strong></p><h3>Items</h3><ul>${itemHtml.join("")}</ul>` +
      `<p>Shipping address: ${escape(order.shippingAddress)}<br>Subtotal: ${money(order.subtotal)}<br>` +
      `Discount: ${money(order.discount)}<br><strong>Total: ${money(order.total)}</strong></p>`,
  };

  let response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(message),
    });
  } catch (error) {
    console.error("Receipt email request failed:", error.message);
    return false;
  }
  if (!response.ok) {
    console.error("Receipt email service returned HTTP", response.status);
    return false;
  }
  return true;
}

async function createOrder(req, res) {
  if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
  const user = await authContext(req);
  const body = req.body || {};
  const customerName = requiredString(body.name, "Name", 60);
  const customerEmail = requiredString(body.email, "Email", 254).toLowerCase();
  const shippingAddress = requiredString(body.shippingAddress, "Shipping address", 500);
  const paymentMethod = body.method;
  const coupon = String(body.coupon || "").trim().toUpperCase();
  if (customerName.length < 2) throw new HttpError(400, "Enter a name between 2 and 60 characters.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) throw new HttpError(400, "Enter a valid email address for your receipt.");
  if (shippingAddress.length < 8) throw new HttpError(400, "Enter a shipping address between 8 and 500 characters.");
  if (!["cod", "gcash"].includes(paymentMethod)) throw new HttpError(400, "Choose a supported payment method.");
  if (coupon && coupon !== "NIKE20") throw new HttpError(400, "The coupon code is invalid.");
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > MAX_ORDER_ITEMS) {
    throw new HttpError(400, "Your cart is empty or contains too many items.");
  }

  const quantities = new Map();
  for (const item of body.items) {
    if (!item || typeof item.id !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(item.id)) {
      throw new HttpError(400, "A cart item or quantity is invalid.");
    }
    const quantity = Number(item.qty);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY) {
      throw new HttpError(400, "A cart item or quantity is invalid.");
    }
    const next = (quantities.get(item.id) || 0) + quantity;
    if (next > MAX_ITEM_QUANTITY) throw new HttpError(400, "Each product is limited to 20 items per order.");
    quantities.set(item.id, next);
  }

  const orderRef = db.collection("orders").doc();
  const productRefs = Array.from(quantities.keys(), (id) => db.collection("products").doc(id));
  const orderNumber = `NIKE-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
  let order;
  await db.runTransaction(async (transaction) => {
    const snapshots = [];
    for (const productRef of productRefs) snapshots.push(await transaction.get(productRef));
    const orderItems = [];
    let subtotalCents = 0;
    snapshots.forEach((snapshot, index) => {
      if (!snapshot.exists) throw new HttpError(409, "A product in your cart is no longer available.");
      const product = snapshot.data();
      if (product.stockStatus !== "in_stock") throw new HttpError(409, `${product.name} is out of stock.`);
      const quantity = quantities.get(productRefs[index].id);
      const unitCents = Math.round(Number(product.price) * 100);
      subtotalCents += unitCents * quantity;
      orderItems.push({
        id: snapshot.id,
        name: product.name,
        image: product.image || "",
        qty: quantity,
        price: unitCents / 100,
      });
    });

    const discountCents = coupon === "NIKE20" ? Math.round(subtotalCents * 0.2) : 0;
    order = {
      orderNumber,
      userId: user.uid,
      customerName,
      customerEmail,
      shippingAddress,
      paymentMethod,
      paymentStatus: "pending",
      orderStatus: "pending",
      subtotal: subtotalCents / 100,
      discount: discountCents / 100,
      total: Math.max(0, subtotalCents - discountCents) / 100,
      items: orderItems,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };
    transaction.create(orderRef, order);
  });

  const receiptEmailSent = paymentMethod === "cod" ? await sendReceipt(order) : null;
  respond(res, 201, {
    id: orderRef.id,
    orderNumber,
    name: customerName,
    email: customerEmail,
    shippingAddress,
    method: paymentMethod,
    items: order.items,
    sub: order.subtotal,
    discount: order.discount,
    total: order.total,
    paymentStatus: "pending",
    orderStatus: "pending",
    receiptEmailSent,
    date: Date.now(),
  });
}

async function createPaymongoIntent(req, res) {
  if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
  const user = await authContext(req);
  const orderId = requiredString((req.body || {}).orderId, "Order ID", 128);
  const snapshot = await db.collection("orders").doc(orderId).get();
  if (!snapshot.exists || snapshot.data().userId !== user.uid) {
    throw new HttpError(404, "Order not found.");
  }
  const order = snapshot.data();
  if (order.paymentMethod !== "gcash" || order.paymentStatus !== "pending") {
    throw new HttpError(409, "This order is not awaiting GCash payment.");
  }
  const key = PAYMONGO_SECRET_KEY.value();
  if (!key) throw new HttpError(503, "PayMongo payments are not configured on the server.");
  if (Math.round(Number(order.total) * 100) < 100) {
    throw new HttpError(400, "The order total must be at least PHP 1.00 for GCash payment.");
  }

  const response = await fetch("https://api.paymongo.com/v1/payment_intents", {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      data: {
        attributes: {
          amount: Math.round(order.total * 100),
          currency: "PHP",
          payment_method_allowed: ["qrph"],
          capture_type: "automatic",
          description: `Nike store order ${order.orderNumber}`,
        },
      },
    }),
  });
  const result = await response.json();
  const intentId = result.data && result.data.id;
  const clientKey = result.data && result.data.attributes && result.data.attributes.client_key;
  if (!response.ok || typeof intentId !== "string" || typeof clientKey !== "string") {
    console.error("PayMongo could not create a payment intent.", response.status);
    throw new HttpError(502, "PayMongo could not create the payment.");
  }

  await snapshot.ref.update({ paymentIntentId: intentId, updatedAt: FieldValue.serverTimestamp() });
  respond(res, 200, { paymentIntentId: intentId, clientKey });
}

async function adminRequest(req, res, action) {
  const adminUser = await authContext(req, true);
  const body = req.body || {};

  if (req.method === "GET") {
    if (action === "products") {
      const result = await db.collection("products").orderBy("sortOrder").get();
      return respond(res, 200, { products: result.docs.map(safeProduct) });
    }
    if (action === "orders") {
      const result = await db.collection("orders").orderBy("createdAt", "desc").limit(500).get();
      return respond(res, 200, {
        orders: result.docs.map((snapshot) => ({
          id: snapshot.id,
          ...snapshot.data(),
          createdAt: serializeDate(snapshot.data().createdAt),
          orderItems: snapshot.data().items.map((item) => ({
            name: item.name,
            image: item.image,
            quantity: item.qty,
          })),
          items: snapshot.data().items.map((item) => `${item.name} × ${item.qty}`).join(", "),
        })),
      });
    }
    if (action === "users") {
      const result = await db.collection("users").orderBy("createdAt", "desc").limit(500).get();
      return respond(res, 200, {
        users: result.docs.map((snapshot) => ({
          id: snapshot.id,
          ...snapshot.data(),
          createdAt: serializeDate(snapshot.data().createdAt),
        })),
      });
    }
    if (action === "dashboard") {
      const [orders, products, users] = await Promise.all([
        db.collection("orders").get(),
        db.collection("products").get(),
        db.collection("users").get(),
      ]);
      const allOrders = orders.docs.map((snapshot) => snapshot.data());
      const activeOrders = allOrders.filter((order) => order.orderStatus !== "cancelled");
      return respond(res, 200, {
        summary: {
          order_count: allOrders.length,
          paid_order_count: activeOrders.filter((order) => order.paymentStatus === "paid").length,
          paid_revenue: activeOrders
            .filter((order) => order.paymentStatus === "paid")
            .reduce((sum, order) => sum + Number(order.total), 0),
          pending_total: activeOrders
            .filter((order) => order.paymentStatus === "pending")
            .reduce((sum, order) => sum + Number(order.total), 0),
          product_count: products.size,
          customer_count: users.docs.filter((snapshot) => snapshot.data().role === "customer").length,
        },
      });
    }
    if (action === "reports") {
      const from = req.query.from || "";
      const to = req.query.to || "";
      const validDate = (value) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        const date = new Date(`${value}T00:00:00Z`);
        return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
      };
      if ((from && !validDate(from)) || (to && !validDate(to))) {
        throw new HttpError(400, "Enter dates in YYYY-MM-DD format.");
      }
      if (from && to && from > to) throw new HttpError(400, "The start date must be on or before the end date.");
      const result = await db.collection("orders").orderBy("createdAt", "desc").get();
      const orders = result.docs
        .map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }))
        .filter((order) => {
          const date = toDate(order.createdAt).toISOString().slice(0, 10);
          return (!from || date >= from) && (!to || date <= to);
        });
      const active = orders.filter((order) => order.orderStatus !== "cancelled");
      return respond(res, 200, {
        from,
        to,
        summary: {
          order_count: orders.length,
          order_value: active.reduce((sum, order) => sum + Number(order.total), 0),
          paid_revenue: active
            .filter((order) => order.paymentStatus === "paid")
            .reduce((sum, order) => sum + Number(order.total), 0),
          pending_total: active
            .filter((order) => order.paymentStatus === "pending")
            .reduce((sum, order) => sum + Number(order.total), 0),
          cancelled_count: orders.filter((order) => order.orderStatus === "cancelled").length,
        },
        orders: orders.map((order) => ({
          ...order,
          createdAt: serializeDate(order.createdAt),
          orderItems: order.items.map((item) => ({
            name: item.name,
            image: item.image,
            quantity: item.qty,
          })),
          items: order.items.map((item) => `${item.name} × ${item.qty}`).join(", "),
        })),
      });
    }
    if (action === "daily-sales") {
      const imports = await db.collection("dailySalesImports").orderBy("importedAt", "desc").get();
      const rows = [];
      let total = 0;
      for (const importSnapshot of imports.docs) {
        const importData = importSnapshot.data();
        const sales = await importSnapshot.ref.collection("rows").orderBy("saleDate", "desc").get();
        for (const sale of sales.docs) {
          const value = sale.data();
          total += Number(value.total);
          if (rows.length < 200) {
            rows.push({
              saleDate: value.saleDate,
              productId: value.productId,
              productName: value.productName,
              quantity: Number(value.quantity),
              unitPrice: Number(value.unitPrice),
              total: Number(value.total),
              sourceName: importData.sourceName,
            });
          }
        }
      }
      const countSnapshots = await Promise.all(imports.docs.map((snapshot) =>
        snapshot.ref.collection("rows").count().get()
      ));
      const rowCount = countSnapshots.reduce((sum, snapshot) => sum + snapshot.data().count, 0);
      rows.sort((left, right) => right.saleDate.localeCompare(left.saleDate));
      return respond(res, 200, {
        summary: { row_count: rowCount, total: Math.round(total * 100) / 100 },
        rows: rows.slice(0, 200),
      });
    }
    throw new HttpError(404, "Unknown admin view.");
  }

  if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
  if (action === "daily-sales-import") {
    const csv = typeof body.csv === "string" ? body.csv : "";
    if (!csv || Buffer.byteLength(csv) > 2 * 1024 * 1024) {
      throw new HttpError(csv ? 413 : 400, csv ? "CSV files must be 2 MB or smaller." : "Choose a non-empty sales CSV file.");
    }
    const rows = parseDailySalesCsv(csv);
    const productIds = Array.from(new Set(rows.map((row) => row.productId)));
    const productSnapshots = await Promise.all(productIds.map((id) => db.collection("products").doc(id).get()));
    const products = new Map(productSnapshots.filter((snapshot) => snapshot.exists)
      .map((snapshot) => [snapshot.id, snapshot.data().name]));
    for (const row of rows) {
      if (!products.has(row.productId)) throw new HttpError(400, `CSV row ${row.importRow} references an unknown product ID.`);
      row.productName = products.get(row.productId);
    }
    const fileHash = crypto.createHash("sha256").update(JSON.stringify(rows.map((row) => [
      row.saleDate, row.productId, row.quantity, row.unitPrice,
    ]))).digest("hex");
    const importRef = db.collection("dailySalesImports").doc(fileHash);
    const existing = await importRef.get();
    if (existing.exists) throw new HttpError(409, "This exact CSV has already been imported.");
    const sourceName = String(body.filename || "sales.csv").split(/[\\/]/).pop().slice(0, 255) || "sales.csv";
    for (let offset = 0; offset < rows.length; offset += 450) {
      const batch = db.batch();
      rows.slice(offset, offset + 450).forEach((row, index) => {
        const rowNumber = offset + index + 1;
        batch.set(importRef.collection("rows").doc(String(rowNumber).padStart(4, "0")), row);
      });
      await batch.commit();
    }
    try {
      await importRef.create({
        fileHash,
        sourceName,
        rowCount: rows.length,
        importedAt: FieldValue.serverTimestamp(),
      });
    } catch (error) {
      if (error.code === 6 || error.code === "already-exists") {
        throw new HttpError(409, "This exact CSV has already been imported.");
      }
      throw error;
    }
    return respond(res, 201, {
      ok: true,
      rowCount: rows.length,
      total: Math.round(rows.reduce((sum, row) => sum + row.total, 0) * 100) / 100,
    });
  }

  if (action === "product-create" || action === "product-update") {
    const product = productFields(body);
    const productRef = db.collection("products").doc(product.id);
    if (action === "product-create") {
      const existing = await productRef.get();
      if (existing.exists) throw new HttpError(409, "A product with that ID already exists.");
      const products = await db.collection("products").orderBy("sortOrder", "desc").limit(1).get();
      product.sortOrder = products.empty ? 1 : Number(products.docs[0].data().sortOrder || 0) + 1;
      await productRef.create({ ...product, createdAt: FieldValue.serverTimestamp() });
      return respond(res, 201, { ok: true });
    }
    const existing = await productRef.get();
    if (!existing.exists) throw new HttpError(404, "Product not found.");
    await productRef.update({ ...product, updatedAt: FieldValue.serverTimestamp() });
    return respond(res, 200, { ok: true });
  }

  if (action === "product-delete") {
    const id = requiredString(body.id, "Product ID", 64);
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) throw new HttpError(400, "Invalid product ID.");
    const productRef = db.collection("products").doc(id);
    const existing = await productRef.get();
    if (!existing.exists) throw new HttpError(404, "Product not found.");
    await productRef.delete();
    return respond(res, 200, { ok: true });
  }

  if (action === "product-stock") {
    const id = requiredString(body.id, "Product ID", 64);
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id) || !["in_stock", "out_of_stock"].includes(body.stockStatus)) {
      throw new HttpError(400, "Invalid product stock update.");
    }
    const productRef = db.collection("products").doc(id);
    const existing = await productRef.get();
    if (!existing.exists) throw new HttpError(404, "Product not found.");
    await productRef.update({ stockStatus: body.stockStatus, updatedAt: FieldValue.serverTimestamp() });
    return respond(res, 200, { ok: true });
  }

  if (action === "user-status") {
    const userId = requiredString(body.userId, "Customer ID", 128);
    if (userId === adminUser.uid || typeof body.isActive !== "boolean") {
      throw new HttpError(400, "Invalid account status update.");
    }
    const profileRef = db.collection("users").doc(userId);
    const profile = await profileRef.get();
    if (!profile.exists || profile.data().role !== "customer") throw new HttpError(404, "Customer account not found.");
    const account = await getAuth().getUser(userId);
    await getAuth().updateUser(userId, { disabled: !body.isActive });
    try {
      await profileRef.update({ isActive: body.isActive });
    } catch (error) {
      await getAuth().updateUser(userId, { disabled: account.disabled });
      throw error;
    }
    return respond(res, 200, { ok: true });
  }

  if (action === "order-update") {
    const orderId = requiredString(body.orderId, "Order ID", 128);
    const paymentStatus = body.paymentStatus;
    const orderStatus = body.orderStatus;
    if (
      !["pending", "paid", "failed"].includes(paymentStatus) ||
      !["pending", "processing", "shipped", "completed", "cancelled"].includes(orderStatus)
    ) {
      throw new HttpError(400, "Invalid order update.");
    }
    const orderRef = db.collection("orders").doc(orderId);
    const snapshot = await orderRef.get();
    if (!snapshot.exists) throw new HttpError(404, "Order not found.");
    const previous = snapshot.data();
    await orderRef.update({
      paymentStatus,
      orderStatus,
      updatedAt: FieldValue.serverTimestamp(),
    });
    let receiptEmailSent = null;
    if (
      paymentStatus === "paid" &&
      previous.paymentStatus !== "paid" &&
      previous.paymentMethod === "gcash" &&
      orderStatus !== "cancelled"
    ) {
      receiptEmailSent = await sendReceipt(previous);
    }
    return respond(res, 200, { ok: true, receiptEmailSent });
  }
  throw new HttpError(404, "Unknown admin action.");
}

exports.api = onRequest(
  {
    region: "asia-southeast1",
    cors: true,
    maxInstances: 10,
    secrets: [RESEND_API_KEY, PAYMONGO_SECRET_KEY],
  },
  async (req, res) => {
    try {
      const pathname = (req.path || "").replace(/\/+$/, "");
      if (pathname.endsWith("/products.php") && req.method === "GET") {
        const result = await db.collection("products").orderBy("sortOrder").get();
        return respond(res, 200, { products: result.docs.map(safeProduct) });
      }
      if (pathname.endsWith("/orders.php")) return await createOrder(req, res);
      if (pathname.endsWith("/paymongo.php") && req.query.action === "create-intent") {
        return await createPaymongoIntent(req, res);
      }
      if (pathname.endsWith("/admin.php")) {
        return await adminRequest(req, res, String(req.query.action || ""));
      }
      throw new HttpError(404, "Unknown API route.");
    } catch (error) {
      if (error instanceof HttpError) return respond(res, error.status, { error: error.message });
      console.error("Firebase API request failed:", error);
      return respond(res, 500, { error: "The request could not be completed. Try again." });
    }
  }
);
