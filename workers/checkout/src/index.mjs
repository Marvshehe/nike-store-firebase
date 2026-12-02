const MAX_ORDER_ITEMS = 50;
const MAX_ITEM_QUANTITY = 20;
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FIRESTORE_API = "https://firestore.googleapis.com/v1";
const IDENTITY_API = "https://identitytoolkit.googleapis.com/v1/accounts:lookup";
const RESEND_API = "https://api.resend.com/emails";

let cachedAccessToken = "";
let cachedAccessTokenExpiry = 0;
let cachedServiceAccountEmail = "";

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseOrderPayload(body) {
  const customerName = typeof body?.name === "string" ? body.name.trim() : "";
  const customerEmail = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const shippingAddress = typeof body?.shippingAddress === "string" ? body.shippingAddress.trim() : "";
  const coupon = typeof body?.coupon === "string" ? body.coupon.trim().toUpperCase() : "";

  if (customerName.length < 2 || customerName.length > 60) {
    throw new HttpError(400, "Enter a name between 2 and 60 characters.");
  }
  if (customerEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
    throw new HttpError(400, "Enter a valid email address for your receipt.");
  }
  if (shippingAddress.length < 8 || shippingAddress.length > 500) {
    throw new HttpError(400, "Enter a shipping address between 8 and 500 characters.");
  }
  if (body?.method !== "cod") {
    throw new HttpError(400, "Cash on Delivery is the only supported payment method.");
  }
  if (coupon && coupon !== "NIKE20") {
    throw new HttpError(400, "The coupon code is invalid.");
  }
  if (!Array.isArray(body?.items) || body.items.length < 1 || body.items.length > MAX_ORDER_ITEMS) {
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
    if (next > MAX_ITEM_QUANTITY) {
      throw new HttpError(400, "Each product is limited to 20 items per order.");
    }
    quantities.set(item.id, next);
  }

  return {
    customerName,
    customerEmail,
    shippingAddress,
    coupon,
    items: Array.from(quantities, ([id, qty]) => ({ id, qty })),
  };
}

export function calculateOrder(input, products, userId, orderNumber) {
  const items = input.items.map(({ id, qty }) => {
    const product = products.get(id);
    if (!product) throw new HttpError(409, "A product in your cart is no longer available.");
    if (typeof product.name !== "string" || !product.name.trim()) {
      throw new HttpError(409, "A product in your cart is no longer available.");
    }
    if (product.stockStatus !== "in_stock") throw new HttpError(409, `${product.name} is out of stock.`);
    const priceCents = Math.round(Number(product.price) * 100);
    if (!Number.isSafeInteger(priceCents) || priceCents < 0) {
      throw new HttpError(409, "A product in your cart has an invalid price.");
    }
    return {
      id,
      name: product.name,
      image: product.image || "",
      qty,
      price: priceCents / 100,
    };
  });
  const subtotalCents = items.reduce((total, item) => total + Math.round(item.price * 100) * item.qty, 0);
  if (!Number.isSafeInteger(subtotalCents)) {
    throw new HttpError(409, "The order total is invalid. Please contact the store.");
  }
  const discountCents = input.coupon === "NIKE20" ? Math.round(subtotalCents * 0.2) : 0;

  return {
    orderNumber,
    userId,
    customerName: input.customerName,
    customerEmail: input.customerEmail,
    shippingAddress: input.shippingAddress,
    paymentMethod: "cod",
    paymentStatus: "pending",
    orderStatus: "pending",
    subtotal: subtotalCents / 100,
    discount: discountCents / 100,
    total: Math.max(0, subtotalCents - discountCents) / 100,
    items,
  };
}

function base64Url(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function privateKeyBytes(pem) {
  const encoded = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  return Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
}

function serviceAccountFromEnv(env) {
  let serviceAccount;
  try {
    serviceAccount = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON || "");
  } catch {
    throw new HttpError(500, "Checkout service credentials are not configured.");
  }
  if (
    !serviceAccount ||
    serviceAccount.type !== "service_account" ||
    serviceAccount.project_id !== env.FIREBASE_PROJECT_ID ||
    !serviceAccount.client_email ||
    !serviceAccount.private_key
  ) {
    throw new HttpError(500, "Checkout service credentials are not configured correctly.");
  }
  return serviceAccount;
}

async function getGoogleAccessToken(serviceAccount) {
  if (
    cachedAccessToken &&
    cachedServiceAccountEmail === serviceAccount.client_email &&
    cachedAccessTokenExpiry > Date.now() + 60_000
  ) {
    return cachedAccessToken;
  }

  const now = Math.floor(Date.now() / 1000);
  const assertionHeader = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const assertionPayload = base64Url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/datastore",
    aud: GOOGLE_TOKEN_URL,
    iat: now,
    exp: now + 3600,
  }));
  const unsignedAssertion = `${assertionHeader}.${assertionPayload}`;
  let signingKey;
  try {
    signingKey = await crypto.subtle.importKey(
      "pkcs8",
      privateKeyBytes(serviceAccount.private_key),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"]
    );
  } catch {
    throw new HttpError(500, "Checkout service credentials are invalid.");
  }
  const signature = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", signingKey, new TextEncoder().encode(unsignedAssertion))
  );
  const assertion = `${unsignedAssertion}.${base64Url(signature)}`;
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) throw new HttpError(502, "Could not connect to the order database.");
  const tokenResult = await response.json();
  cachedAccessToken = tokenResult.access_token;
  cachedAccessTokenExpiry = Date.now() + Number(tokenResult.expires_in || 3600) * 1000;
  cachedServiceAccountEmail = serviceAccount.client_email;
  return cachedAccessToken;
}

function firestoreDocumentUrl(projectId, path) {
  return `${FIRESTORE_API}/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${path}`;
}

async function getFirestoreDocument(projectId, token, collectionName, documentId) {
  const url = firestoreDocumentUrl(
    projectId,
    `${collectionName}/${encodeURIComponent(documentId)}`
  );
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new HttpError(502, "Could not read checkout data from the order database.");
  return response.json();
}

function parseJsonStream(text) {
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    const results = [];
    let start = -1;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];
      if (start < 0) {
        if (character === "{") {
          start = index;
          depth = 1;
        }
        continue;
      }
      if (inString) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') inString = true;
      else if (character === "{") depth += 1;
      else if (character === "}") {
        depth -= 1;
        if (depth === 0) {
          results.push(JSON.parse(text.slice(start, index + 1)));
          start = -1;
        }
      }
    }
    if (depth !== 0 || !results.length) {
      throw new HttpError(502, "Could not read products from the order database.");
    }
    return results;
  }
}

async function getFirestoreDocuments(projectId, token, collectionName, documentIds) {
  const documentNames = documentIds.map(
    (id) => `projects/${projectId}/databases/(default)/documents/${collectionName}/${id}`
  );
  const response = await fetch(
    `${FIRESTORE_API}/projects/${encodeURIComponent(projectId)}/databases/(default)/documents:batchGet`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ documents: documentNames }),
    }
  );
  if (!response.ok) throw new HttpError(502, "Could not read products from the order database.");
  const results = parseJsonStream(await response.text());
  const documents = new Map();
  for (const result of results) {
    const name = result.found?.name || result.missing || "";
    const id = name.split("/").pop();
    if (id) documents.set(id, result.found || null);
  }
  return documents;
}

function firestoreValue(fields, name) {
  const value = fields?.[name];
  if (!value) return undefined;
  if (Object.prototype.hasOwnProperty.call(value, "stringValue")) return value.stringValue;
  if (Object.prototype.hasOwnProperty.call(value, "doubleValue")) return Number(value.doubleValue);
  if (Object.prototype.hasOwnProperty.call(value, "integerValue")) return Number(value.integerValue);
  if (Object.prototype.hasOwnProperty.call(value, "booleanValue")) return value.booleanValue;
  return undefined;
}

async function verifyCustomer(idToken, env, token) {
  const response = await fetch(`${IDENTITY_API}?key=${encodeURIComponent(env.FIREBASE_API_KEY || "")}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  if (response.status === 400 || response.status === 401) {
    throw new HttpError(401, "Your sign-in has expired. Sign in again.");
  }
  if (!response.ok) throw new HttpError(502, "Could not verify your customer account.");
  const result = await response.json();
  const account = result.users?.[0];
  if (!account?.localId || account.disabled === true) {
    throw new HttpError(401, "Your sign-in has expired. Sign in again.");
  }

  const profile = await getFirestoreDocument(env.FIREBASE_PROJECT_ID, token, "users", account.localId);
  if (firestoreValue(profile?.fields, "isActive") !== true) {
    throw new HttpError(403, "Your customer account is not active. Contact the store.");
  }
  return account.localId;
}

function randomHex(bytes) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (value) => value.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

function firestoreOrderFields(order) {
  return {
    orderNumber: { stringValue: order.orderNumber },
    userId: { stringValue: order.userId },
    customerName: { stringValue: order.customerName },
    customerEmail: { stringValue: order.customerEmail },
    shippingAddress: { stringValue: order.shippingAddress },
    paymentMethod: { stringValue: order.paymentMethod },
    paymentStatus: { stringValue: order.paymentStatus },
    orderStatus: { stringValue: order.orderStatus },
    subtotal: { doubleValue: order.subtotal },
    discount: { doubleValue: order.discount },
    total: { doubleValue: order.total },
    items: {
      arrayValue: {
        values: order.items.map((item) => ({
          mapValue: {
            fields: {
              id: { stringValue: item.id },
              name: { stringValue: item.name },
              image: { stringValue: item.image },
              qty: { integerValue: String(item.qty) },
              price: { doubleValue: item.price },
            },
          },
        })),
      },
    },
  };
}

async function createOrderDocument(projectId, token, orderId, order) {
  const documentName =
    `projects/${projectId}/databases/(default)/documents/orders/${orderId}`;
  const response = await fetch(
    `${FIRESTORE_API}/projects/${encodeURIComponent(projectId)}/databases/(default)/documents:commit`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        writes: [{
          update: { name: documentName, fields: firestoreOrderFields(order) },
          updateTransforms: [
            { fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" },
            { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" },
          ],
          currentDocument: { exists: false },
        }],
      }),
    }
  );
  if (!response.ok) throw new HttpError(502, "Could not save your order. Please try again.");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function money(amount) {
  return `PHP ${Number(amount).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

async function sendReceipt(order, env) {
  const senderEmail = env.RESEND_SENDER_EMAIL || "";
  const senderName = (env.RESEND_SENDER_NAME || "").trim();
  const apiKey = env.RESEND_API_KEY || "";
  if (
    !apiKey ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail) ||
    !senderName ||
    /[\r\n<>]/.test(senderName)
  ) {
    console.error("Receipt email is not configured.");
    return false;
  }

  const itemText = order.items.map((item) => `${item.name} x ${item.qty} - ${money(item.price * item.qty)}`);
  const itemHtml = order.items.map((item) =>
    `<li>${escapeHtml(item.name)} x ${item.qty} - ${money(item.price * item.qty)}</li>`
  );
  const message = {
    from: `${senderName} <${senderEmail}>`,
    to: [order.customerEmail],
    subject: `Your order receipt - ${order.orderNumber}`,
    text: `Hi ${order.customerName},\n\nThank you for your order.\n\nOrder ID: ${order.orderNumber}\n` +
      "Payment: Cash on Delivery\n\n" +
      `Items:\n${itemText.join("\n")}\n\nShipping address: ${order.shippingAddress}\n` +
      `Subtotal: ${money(order.subtotal)}\nDiscount: ${money(order.discount)}\nTotal: ${money(order.total)}`,
    html: `<h2>Thanks for your order, ${escapeHtml(order.customerName)}!</h2>` +
      `<p>Order ID: <strong>${escapeHtml(order.orderNumber)}</strong></p><h3>Items</h3><ul>${itemHtml.join("")}</ul>` +
      `<p>Shipping address: ${escapeHtml(order.shippingAddress)}<br>Subtotal: ${money(order.subtotal)}<br>` +
      `Discount: ${money(order.discount)}<br><strong>Total: ${money(order.total)}</strong></p>`,
  };

  try {
    const response = await fetch(RESEND_API, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(message),
    });
    if (!response.ok) {
      console.error("Receipt email service returned HTTP", response.status);
      return false;
    }
    return true;
  } catch {
    console.error("Receipt email request failed.");
    return false;
  }
}

async function submitOrder(request, env, body) {
  const authorization = request.headers.get("Authorization") || "";
  const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!idToken) throw new HttpError(401, "Sign in is required.");

  const serviceAccount = serviceAccountFromEnv(env);
  const accessToken = await getGoogleAccessToken(serviceAccount);
  const userId = await verifyCustomer(idToken, env, accessToken);
  const input = parseOrderPayload(body);
  const productSnapshots = await getFirestoreDocuments(
    env.FIREBASE_PROJECT_ID,
    accessToken,
    "products",
    input.items.map(({ id }) => id)
  );
  const products = new Map(input.items.map(({ id }) => {
    const snapshot = productSnapshots.get(id);
    if (!snapshot) return [id, null];
    const fields = snapshot.fields || {};
    return [id, {
      name: firestoreValue(fields, "name"),
      image: firestoreValue(fields, "image") || "",
      price: firestoreValue(fields, "price"),
      stockStatus: firestoreValue(fields, "stockStatus"),
    }];
  }));

  const orderNumber = `NIKE-${randomHex(6)}`;
  const orderId = crypto.randomUUID().replace(/-/g, "");
  const order = calculateOrder(input, products, userId, orderNumber);
  await createOrderDocument(env.FIREBASE_PROJECT_ID, accessToken, orderId, order);
  const receiptEmailSent = await sendReceipt(order, env);

  return {
    id: orderId,
    orderNumber,
    name: order.customerName,
    email: order.customerEmail,
    shippingAddress: order.shippingAddress,
    method: order.paymentMethod,
    items: order.items,
    sub: order.subtotal,
    discount: order.discount,
    total: order.total,
    paymentStatus: order.paymentStatus,
    orderStatus: order.orderStatus,
    receiptEmailSent,
    date: Date.now(),
  };
}

function allowedOrigins(env) {
  return new Set((env.ALLOWED_ORIGINS || "").split(",").map((origin) => origin.trim()).filter(Boolean));
}

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
}

function jsonResponse(status, data, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const headers = corsHeaders(origin);
    if (!allowedOrigins(env).has(origin)) {
      return jsonResponse(403, { error: "This checkout origin is not allowed." }, {});
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (url.pathname !== "/api/orders") {
      return jsonResponse(404, { error: "Route not found." }, headers);
    }
    if (request.method !== "POST") {
      return jsonResponse(405, { error: "Method not allowed." }, headers);
    }
    if (!(request.headers.get("Content-Type") || "").toLowerCase().includes("application/json")) {
      return jsonResponse(415, { error: "Send checkout data as JSON." }, headers);
    }
    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > 64 * 1024) {
      return jsonResponse(413, { error: "The checkout request is too large." }, headers);
    }

    try {
      const body = await request.text();
      if (new TextEncoder().encode(body).byteLength > 64 * 1024) {
        throw new HttpError(413, "The checkout request is too large.");
      }
      let payload;
      try {
        payload = JSON.parse(body);
      } catch {
        throw new HttpError(400, "Checkout data must be valid JSON.");
      }
      const data = await submitOrder(request, env, payload);
      return jsonResponse(201, data, headers);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof HttpError ? error.message : "Could not save your order. Please try again.";
      if (!(error instanceof HttpError)) console.error("Unexpected checkout error.");
      return jsonResponse(status, { error: message }, headers);
    }
  },
};
