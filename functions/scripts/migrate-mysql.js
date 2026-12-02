"use strict";

const mysql = require("mysql2/promise");
const crypto = require("node:crypto");
const path = require("node:path");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldValue, Timestamp, getFirestore } = require("firebase-admin/firestore");

const projectId = "nike-store-marvshehe-2026";
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });
initializeApp({ projectId });
const db = getFirestore();
const auth = getAuth();

function asDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("The MySQL source contains an invalid date.");
  return date;
}

function price(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("The MySQL source contains an invalid price.");
  return Math.round(amount * 100) / 100;
}

async function commitWrites(writes) {
  for (let offset = 0; offset < writes.length; offset += 450) {
    const batch = db.batch();
    writes.slice(offset, offset + 450).forEach(({ ref, data }) => batch.set(ref, data));
    await batch.commit();
  }
}

async function existingUsers() {
  const users = new Map();
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const user of page.users) {
      if (user.email) users.set(user.email.toLowerCase(), user);
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log("Set DB_* connection variables, configure Firebase Admin credentials, then run npm run migrate-mysql -- --apply.");
    return;
  }
  if (!process.argv.includes("--apply")) {
    throw new Error("No data was written. Review the source and rerun with --apply to import MySQL records.");
  }

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    database: process.env.DB_DATABASE || "nike_shop",
    user: process.env.DB_USERNAME || "root",
    password: process.env.DB_PASSWORD || "",
  });
  try {
    const [[products], [users], [orders], [orderItems], [imports], [sales]] = await Promise.all([
      connection.query("SELECT id, sort_order, name, price, category, product_status, stock_status, image, description FROM products ORDER BY id"),
      connection.query("SELECT id, name, email, role, is_active, created_at FROM users ORDER BY id"),
      connection.query("SELECT id, order_number, user_id, customer_name, customer_email, customer_address, payment_method, payment_status, order_status, subtotal, discount, total, created_at, updated_at FROM orders ORDER BY id"),
      connection.query("SELECT order_id, product_id, product_name, product_image, quantity, unit_price FROM order_items ORDER BY id"),
      connection.query("SELECT id, file_hash, source_name, row_count, imported_at FROM daily_sales_imports ORDER BY id"),
      connection.query("SELECT import_id, import_row, sale_date, product_id, product_name, quantity, unit_price, total_amount FROM daily_sales ORDER BY import_id, import_row"),
    ]);

    const signature = crypto.createHash("sha256")
      .update(JSON.stringify([products, users, orders, orderItems, imports, sales]))
      .digest("hex");
    const marker = db.collection("_migrationMetadata").doc("mysql-v1");
    const previousMigration = await marker.get();
    if (previousMigration.exists) {
      const state = previousMigration.data();
      if (state.status === "complete") throw new Error("This MySQL migration was already applied.");
      if (state.signature !== signature) {
        throw new Error("The MySQL source changed during an incomplete migration. Restore the original source before resuming.");
      }
    } else {
      for (const collectionName of ["products", "users", "orders", "dailySalesImports"]) {
        const existing = await db.collection(collectionName).limit(1).get();
        if (!existing.empty) {
          throw new Error(`Firebase collection ${collectionName} is not empty; refusing to overwrite it.`);
        }
      }
      await marker.create({
        source: "MySQL",
        projectId,
        status: "in_progress",
        signature,
        startedAt: FieldValue.serverTimestamp(),
      });
    }

    console.log(`Found ${products.length} products, ${users.length} accounts, ${orders.length} orders, ${sales.length} imported sales rows.`);
    const authByEmail = await existingUsers();
    const uidByLegacyId = new Map();
    for (const user of users) {
      const email = String(user.email).trim().toLowerCase();
      let account = authByEmail.get(email);
      if (!account) {
        account = await auth.createUser({
          email,
          displayName: user.name,
          disabled: !Boolean(user.is_active),
        });
        authByEmail.set(email, account);
      }
      const isAdmin = user.role === "admin";
      const claims = { ...account.customClaims };
      if (isAdmin) claims.admin = true;
      else delete claims.admin;
      await auth.setCustomUserClaims(account.uid, claims);
      uidByLegacyId.set(String(user.id), account.uid);
    }

    const orderItemsByLegacyId = new Map();
    for (const item of orderItems) {
      const key = String(item.order_id);
      if (!orderItemsByLegacyId.has(key)) orderItemsByLegacyId.set(key, []);
      orderItemsByLegacyId.get(key).push({
        id: item.product_id || "",
        name: item.product_name,
        image: item.product_image || "",
        qty: Number(item.quantity),
        price: price(item.unit_price),
      });
    }

    const writes = [];
    for (const product of products) {
      writes.push({
        ref: db.collection("products").doc(String(product.id)),
        data: {
          id: String(product.id),
          sortOrder: Number(product.sort_order),
          name: product.name,
          price: price(product.price),
          category: product.category,
          status: product.product_status || "",
          stockStatus: product.stock_status || "in_stock",
          image: product.image || "",
          description: product.description || "",
        },
      });
    }
    for (const user of users) {
      const email = String(user.email).trim().toLowerCase();
      const account = authByEmail.get(email);
      writes.push({
        ref: db.collection("users").doc(account.uid),
        data: {
          name: user.name,
          email,
          role: user.role === "admin" ? "admin" : "customer",
          isActive: Boolean(user.is_active),
          createdAt: Timestamp.fromDate(asDate(user.created_at)),
        },
      });
    }
    for (const order of orders) {
      const id = String(order.id);
      writes.push({
        ref: db.collection("orders").doc(id),
        data: {
          orderNumber: order.order_number,
          userId: order.user_id == null ? "" : (uidByLegacyId.get(String(order.user_id)) || ""),
          customerName: order.customer_name,
          customerEmail: order.customer_email,
          shippingAddress: order.customer_address || "",
          paymentMethod: order.payment_method,
          paymentStatus: order.payment_status,
          orderStatus: order.order_status,
          subtotal: price(order.subtotal),
          discount: price(order.discount),
          total: price(order.total),
          items: orderItemsByLegacyId.get(id) || [],
          createdAt: Timestamp.fromDate(asDate(order.created_at)),
          updatedAt: Timestamp.fromDate(asDate(order.updated_at)),
        },
      });
    }

    const salesByImport = new Map();
    for (const sale of sales) {
      const key = String(sale.import_id);
      if (!salesByImport.has(key)) salesByImport.set(key, []);
      salesByImport.get(key).push(sale);
    }
    for (const imported of imports) {
      const importId = `mysql-${imported.id}`;
      writes.push({
        ref: db.collection("dailySalesImports").doc(importId),
        data: {
          fileHash: imported.file_hash,
          sourceName: imported.source_name,
          rowCount: Number(imported.row_count),
          importedAt: Timestamp.fromDate(asDate(imported.imported_at)),
        },
      });
      for (const sale of salesByImport.get(String(imported.id)) || []) {
        writes.push({
          ref: db.collection("dailySalesImports").doc(importId)
            .collection("rows").doc(String(sale.import_row).padStart(4, "0")),
          data: {
            saleDate: asDate(sale.sale_date).toISOString().slice(0, 10),
            productId: sale.product_id,
            productName: sale.product_name,
            quantity: Number(sale.quantity),
            unitPrice: price(sale.unit_price),
            total: price(sale.total_amount),
            importRow: Number(sale.import_row),
          },
        });
      }
    }

    await commitWrites(writes);
    await marker.set({
      status: "complete",
      recordCounts: {
        products: products.length,
        users: users.length,
        orders: orders.length,
        dailySalesImports: imports.length,
        dailySalesRows: sales.length,
      },
      completedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    console.log("MySQL records imported into Firestore. Existing passwords were not copied; customers must reset them.");
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error("MySQL migration failed:", error.message);
  process.exitCode = 1;
});
