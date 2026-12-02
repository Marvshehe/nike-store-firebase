"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { parseDailySalesCsv, productFields } = require("./validation");

test("daily sales accepts quoted IDs and computes cents exactly", () => {
  const rows = parseDailySalesCsv(
    "\uFEFFdate,product_id,quantity,unit_price\r\n2026-12-01,\"nike-ja-2\",2,7495.25\r\n"
  );
  assert.deepEqual(rows[0], {
    saleDate: "2026-12-01",
    productId: "nike-ja-2",
    quantity: 2,
    unitPrice: 7495.25,
    total: 14990.5,
    importRow: 2,
  });
});

test("daily sales rejects invalid dates, quantities, and unclosed quotes", () => {
  assert.throws(
    () => parseDailySalesCsv("date,product_id,quantity,unit_price\n2026-02-31,nike-ja-2,1,1"),
    /invalid date/i
  );
  assert.throws(
    () => parseDailySalesCsv("date,product_id,quantity,unit_price\n2026-12-01,nike-ja-2,0,1"),
    /quantity/i
  );
  assert.throws(
    () => parseDailySalesCsv('date,product_id,quantity,unit_price\n2026-12-01,"nike-ja-2,1,1'),
    /unclosed quoted/i
  );
});

test("product validation accepts supported image sources and rejects unsafe prices", () => {
  const product = productFields({
    id: "nike-ja-2",
    name: "Nike Ja 2",
    price: "7495.25",
    category: "basketball",
    status: "new",
    stockStatus: "in_stock",
    image: "https://firebasestorage.googleapis.com/v0/b/store/o/products%2Fja2.jpg",
    description: "A basketball shoe.",
  });
  assert.equal(product.price, 7495.25);
  assert.throws(
    () => productFields({
      id: "nike-ja-2",
      name: "Nike Ja 2",
      price: "-1",
      category: "basketball",
      status: "",
      stockStatus: "in_stock",
      image: "img/products/ja-2.jpg",
    }),
    /valid product price/i
  );
});
