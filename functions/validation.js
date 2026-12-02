"use strict";

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function requiredString(value, label, maxLength) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw new HttpError(400, `${label} is invalid.`);
  }
  return value.trim();
}

function productFields(body) {
  const id = requiredString(body.id, "Product ID", 64);
  const name = requiredString(body.name, "Product name", 160);
  const category = requiredString(body.category, "Product category", 40);
  const status = body.status || "";
  const stockStatus = body.stockStatus;
  const price = Number(body.price);
  const image = requiredString(body.image, "Product image", 2048);
  const description = String(body.description || "").trim();

  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) {
    throw new HttpError(400, "Product ID must contain lowercase letters, numbers, and hyphens.");
  }
  if (name.length < 2) throw new HttpError(400, "Enter a product name between 2 and 160 characters.");
  if (body.price == null || body.price === "" || !Number.isFinite(price) || price < 0 || price > 99999999.99) {
    throw new HttpError(400, "Enter a valid product price.");
  }
  if (!/^[a-z0-9-]{1,40}$/.test(category)) throw new HttpError(400, "Enter a valid product category.");
  if (!["", "new", "popular", "sale"].includes(status)) throw new HttpError(400, "Choose a valid product badge.");
  if (!["in_stock", "out_of_stock"].includes(stockStatus)) {
    throw new HttpError(400, "Choose a valid stock status.");
  }
  if (
    !image.startsWith("img/products/") &&
    !image.startsWith("https://firebasestorage.googleapis.com/")
  ) {
    throw new HttpError(400, "Product images must be a local product path or Firebase Storage image.");
  }
  if (image.includes("..") || description.length > 5000) {
    throw new HttpError(400, "Product image path or description is invalid.");
  }

  return {
    id,
    name,
    price: Math.round(price * 100) / 100,
    category,
    status,
    stockStatus,
    image,
    description,
  };
}

function parseDailySalesCsv(csv) {
  const rows = [];
  let fields = [];
  let field = "";
  let quoted = false;
  const text = csv.replace(/^\uFEFF/, "");
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field === "") {
      quoted = true;
    } else if (character === ",") {
      fields.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      fields.push(field);
      if (fields.some((value) => value.trim() !== "")) rows.push(fields);
      fields = [];
      field = "";
    } else {
      field += character;
    }
  }
  if (quoted) throw new HttpError(400, "The sales CSV has an unclosed quoted field.");
  if (field !== "" || fields.length) {
    fields.push(field);
    if (fields.some((value) => value.trim() !== "")) rows.push(fields);
  }
  const headers = (rows.shift() || []).map((value) => value.trim().toLowerCase());
  if (headers.join(",") !== "date,product_id,quantity,unit_price") {
    throw new HttpError(400, "CSV columns must be date, product_id, quantity, unit_price in that order.");
  }
  if (!rows.length) throw new HttpError(400, "The sales CSV has no sales rows.");
  if (rows.length > 1000) throw new HttpError(400, "A CSV import may contain no more than 1,000 sales rows.");

  return rows.map((values, index) => {
    values = values.map((value) => value.trim());
    if (values.length !== 4) {
      throw new HttpError(400, `CSV row ${index + 2} must contain exactly four columns.`);
    }
    const [date, productId, quantityText, priceText] = values;
    const quantity = Number(quantityText);
    const unitPrice = Number(priceText);
    const parsedDate = new Date(`${date}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date
    ) {
      throw new HttpError(400, `CSV row ${index + 2} has an invalid date. Use YYYY-MM-DD.`);
    }
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(productId)) {
      throw new HttpError(400, `CSV row ${index + 2} has an invalid product ID.`);
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
      throw new HttpError(400, `CSV row ${index + 2} quantity must be between 1 and 10,000.`);
    }
    if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(priceText) || !Number.isFinite(unitPrice)) {
      throw new HttpError(400, `CSV row ${index + 2} has an invalid unit price.`);
    }
    return {
      saleDate: date,
      productId,
      quantity,
      unitPrice: Math.round(unitPrice * 100) / 100,
      total: Math.round(unitPrice * quantity * 100) / 100,
      importRow: index + 2,
    };
  });
}

module.exports = { HttpError, parseDailySalesCsv, productFields, requiredString };
