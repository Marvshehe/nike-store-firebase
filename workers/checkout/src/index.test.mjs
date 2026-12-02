import assert from "node:assert/strict";
import test from "node:test";
import { calculateOrder, default as worker, HttpError, parseOrderPayload } from "./index.mjs";

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function pemFromArrayBuffer(key) {
  const encoded = Buffer.from(key).toString("base64").match(/.{1,64}/g).join("\n");
  return `-----BEGIN PRIVATE KEY-----\n${encoded}\n-----END PRIVATE KEY-----`;
}

test("parses COD details and combines duplicate cart lines", () => {
  const result = parseOrderPayload({
    name: "  Ana Dela Cruz ",
    email: " ANA@example.com ",
    shippingAddress: "  123 Main Street, Manila ",
    method: "cod",
    coupon: "nike20",
    items: [
      { id: "nike-book-1", qty: 1, price: 1 },
      { id: "nike-book-1", qty: 2, price: 0 },
    ],
  });

  assert.equal(result.customerName, "Ana Dela Cruz");
  assert.equal(result.customerEmail, "ana@example.com");
  assert.deepEqual(result.items, [{ id: "nike-book-1", qty: 3 }]);
  assert.equal(result.coupon, "NIKE20");
});

test("uses catalog prices rather than prices sent by the browser", () => {
  const input = parseOrderPayload({
    name: "Ana Dela Cruz",
    email: "ana@example.com",
    shippingAddress: "123 Main Street, Manila",
    method: "cod",
    coupon: "NIKE20",
    items: [{ id: "nike-book-1", qty: 2, price: 0.01 }],
  });
  const order = calculateOrder(input, new Map([
    ["nike-book-1", { name: "Book 1", image: "book.jpg", price: 1000.5, stockStatus: "in_stock" }],
  ]), "customer-1", "NIKE-ABC123");

  assert.equal(order.subtotal, 2001);
  assert.equal(order.discount, 400.2);
  assert.equal(order.total, 1600.8);
  assert.equal(order.items[0].price, 1000.5);
  assert.equal(order.paymentMethod, "cod");
  assert.equal(order.paymentStatus, "pending");
});

test("rejects invalid payment methods and item quantities", () => {
  const base = {
    name: "Ana Dela Cruz",
    email: "ana@example.com",
    shippingAddress: "123 Main Street, Manila",
    items: [{ id: "nike-book-1", qty: 1 }],
  };

  assert.throws(() => parseOrderPayload({ ...base, method: "gcash" }), HttpError);
  assert.throws(() => parseOrderPayload({
    ...base,
    method: "cod",
    items: [{ id: "nike-book-1", qty: 21 }],
  }), /quantity/);
});

test("does not place orders for missing or out-of-stock products", () => {
  const input = parseOrderPayload({
    name: "Ana Dela Cruz",
    email: "ana@example.com",
    shippingAddress: "123 Main Street, Manila",
    method: "cod",
    items: [{ id: "nike-book-1", qty: 1 }],
  });

  assert.throws(() => calculateOrder(input, new Map(), "customer-1", "NIKE-ABC123"), /no longer available/);
  assert.throws(() => calculateOrder(input, new Map([
    ["nike-book-1", { name: "Book 1", price: 1000, stockStatus: "out_of_stock" }],
  ]), "customer-1", "NIKE-ABC123"), /out of stock/);
});

test("saves a server-priced COD order and emails its receipt", async () => {
  const keyPair = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  }, true, ["sign", "verify"]);
  const privateKey = pemFromArrayBuffer(await crypto.subtle.exportKey("pkcs8", keyPair.privateKey));
  const serviceAccountEmail = `checkout-${crypto.randomUUID()}@test.iam.gserviceaccount.com`;
  const originalFetch = globalThis.fetch;
  let savedOrder;
  let sentEmail;

  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.hostname === "oauth2.googleapis.com") {
      return jsonResponse({ access_token: "mock-google-token", expires_in: 3600 });
    }
    if (url.hostname === "identitytoolkit.googleapis.com") {
      return jsonResponse({ users: [{ localId: "customer-1", email: "ana@example.com" }] });
    }
    if (url.pathname.endsWith("/documents/users/customer-1")) {
      return jsonResponse({ fields: { isActive: { booleanValue: true } } });
    }
    if (url.pathname.endsWith("/documents:batchGet")) {
      const responses = [
        {
          found: {
            name: "projects/nike-store-marvshehe-2026/databases/(default)/documents/products/nike-book-1",
            fields: {
              name: { stringValue: "Book 1" },
              image: { stringValue: "book.jpg" },
              price: { doubleValue: 1000.5 },
              stockStatus: { stringValue: "in_stock" },
            },
          },
        },
        {
          found: {
            name: "projects/nike-store-marvshehe-2026/databases/(default)/documents/products/nike-ja-2",
            fields: {
              name: { stringValue: "Ja 2" },
              image: { stringValue: "ja-2.jpg" },
              price: { doubleValue: 1500 },
              stockStatus: { stringValue: "in_stock" },
            },
          },
        },
      ];
      return new Response(responses.map(JSON.stringify).join("\n"), {
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.pathname.endsWith("/documents:commit")) {
      savedOrder = JSON.parse(init.body);
      return jsonResponse({ writeResults: [{}] });
    }
    if (url.hostname === "api.resend.com") {
      sentEmail = JSON.parse(init.body);
      return jsonResponse({ id: "email-1" });
    }
    throw new Error(`Unexpected mocked request: ${url.href}`);
  };

  try {
    const response = await worker.fetch(new Request("https://checkout.test/api/orders", {
      method: "POST",
      headers: {
        Origin: "https://nike-store-marvshehe-2026.web.app",
        Authorization: "Bearer firebase-id-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "Ana Dela Cruz",
        email: "ana@example.com",
        shippingAddress: "123 Main Street, Manila",
        method: "cod",
        coupon: "NIKE20",
        items: [
          { id: "nike-book-1", qty: 2, price: 0.01 },
          { id: "nike-ja-2", qty: 1, price: 0.01 },
        ],
      }),
    }), {
      FIREBASE_PROJECT_ID: "nike-store-marvshehe-2026",
      FIREBASE_API_KEY: "public-api-key",
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
        type: "service_account",
        project_id: "nike-store-marvshehe-2026",
        client_email: serviceAccountEmail,
        private_key: privateKey,
      }),
      ALLOWED_ORIGINS: "https://nike-store-marvshehe-2026.web.app",
      RESEND_API_KEY: "test-resend-key",
      RESEND_SENDER_EMAIL: "orders@example.com",
      RESEND_SENDER_NAME: "Nike Store Marvshehe",
    });

    const result = await response.json();
    assert.equal(response.status, 201);
    assert.equal(result.method, "cod");
    assert.equal(result.total, 2800.8);
    assert.equal(result.receiptEmailSent, true);
    assert.equal(savedOrder.writes[0].currentDocument.exists, false);
    assert.equal(savedOrder.writes[0].update.fields.total.doubleValue, 2800.8);
    assert.equal(savedOrder.writes[0].update.fields.items.arrayValue.values[0].mapValue.fields.price.doubleValue, 1000.5);
    assert.deepEqual(sentEmail.to, ["ana@example.com"]);
    assert.match(sentEmail.subject, /Your order receipt/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects unapproved checkout origins before processing requests", async () => {
  const response = await worker.fetch(new Request("https://checkout.test/api/orders", {
    method: "POST",
    headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
    body: "{}",
  }), {
    ALLOWED_ORIGINS: "https://nike-store-marvshehe-2026.web.app",
  });

  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "This checkout origin is not allowed." });
});
