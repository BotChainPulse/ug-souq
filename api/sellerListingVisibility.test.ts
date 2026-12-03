import { DatabaseSync } from "node:sqlite";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { publicSellerListingSlot } from "./sellerListingVisibility";

describe("seller listing visibility at plan expiry", () => {
  let db: DatabaseSync;
  const dialect = new MySqlDialect();
  const predicate = dialect.sqlToQuery(publicSellerListingSlot());
  function visible(seller: number, onlyId?: number) {
    const query = `SELECT id FROM listings WHERE seller_id = ? AND status = 'approved'
      ${onlyId == null ? '' : 'AND id = ?'} AND ${predicate.sql} ORDER BY id`;
    return db.prepare(query).all(seller, ...(onlyId == null ? [] : [onlyId]), ...(predicate.params as number[])).map(row => row.id);
  }

  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE listings(id INTEGER PRIMARY KEY, seller_id INTEGER, status TEXT);
      CREATE TABLE seller_free_slot_choices(seller_id INTEGER, listing_id INTEGER, PRIMARY KEY(seller_id, listing_id));
      CREATE TABLE seller_subscriptions(seller_id INTEGER, tier TEXT, is_active INTEGER, expires_at TEXT);
      CREATE TABLE seller_partnerships(seller_id INTEGER, status TEXT, signed_at TEXT, document_hash TEXT,
        seller_signatory TEXT, platform_signatory TEXT, starts_at TEXT, ends_at TEXT, commission_rate REAL, listing_limit INTEGER);`);
    const insert = db.prepare("INSERT INTO listings VALUES(?, ?, ?)");
    for (let id = 1; id <= 52; id++) insert.run(id, 1, id === 2 ? "pending" : "approved");
    for (let id = 101; id <= 109; id++) insert.run(id, 2, "approved");
  });
  afterEach(() => db.close());

  it("shows only seven approved listings by default, including on direct product lookup", () => {
    expect(visible(1)).toEqual([1, 3, 4, 5, 6, 7, 8]);
    expect(visible(1, 9)).toEqual([]);
  });

  it("prioritises seller choices without admitting a different seller, pending item, or an eighth listing", () => {
    db.exec("INSERT INTO seller_free_slot_choices VALUES(1,9),(1,10),(1,2),(1,101)");
    expect(visible(1)).toEqual([1, 3, 4, 5, 6, 9, 10]);
    expect(visible(2)).toEqual([101, 102, 103, 104, 105, 106, 107]);
  });

  it("allows fifty while Pro is active and falls back to the same seven without deleting rows", () => {
    db.exec("INSERT INTO seller_free_slot_choices VALUES(1,52); INSERT INTO seller_subscriptions VALUES(1,'premium',TRUE,'2099-01-01')");
    expect(visible(1)).toHaveLength(50);
    expect(visible(1,52)).toEqual([52]);
    db.exec("UPDATE seller_subscriptions SET expires_at = CURRENT_TIMESTAMP");
    expect(visible(1)).toEqual([1, 3, 4, 5, 6, 7, 52]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM listings WHERE seller_id=1").get()?.n).toBe(52);
    db.exec("UPDATE seller_subscriptions SET expires_at = '2099-01-01'");
    expect(visible(1)).toHaveLength(50);
  });

  it("does not override an effective signed partnership; an unsigned or expired partnership does not bypass Free", () => {
    db.exec("INSERT INTO seller_partnerships VALUES (1,'active','2026-01-01','hash','Seller','Platform','2026-01-01','2099-01-01',.03,30)");
    expect(visible(1)).toHaveLength(51);
    db.exec("UPDATE seller_partnerships SET document_hash = NULL");
    expect(visible(1)).toHaveLength(7);
    db.exec("UPDATE seller_partnerships SET document_hash = 'hash', ends_at = CURRENT_TIMESTAMP");
    expect(visible(1)).toHaveLength(7);
  });
});
