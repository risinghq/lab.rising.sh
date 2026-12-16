import type { SQL } from "bun";

/** A product page as six reads, each waiting on the one before, as an app written one call at a time does. */
export async function pageOneByOne(sql: SQL, id: number) {
  const [product] = await sql`SELECT id, name, price, seller_id FROM products WHERE id = ${id}`;
  const [seller] = await sql`SELECT name FROM sellers WHERE id = ${product.seller_id}`;
  const reviews = await sql`SELECT stars, body FROM reviews WHERE product_id = ${id} ORDER BY number LIMIT 5`;
  const [rating] = await sql`SELECT count(*)::int AS count, avg(stars)::float AS stars FROM reviews WHERE product_id = ${id}`;
  const [stock] = await sql`SELECT units FROM stock WHERE item = ${id}`;
  const more = await sql`SELECT id, name FROM products WHERE seller_id = ${product.seller_id} AND id <> ${id} LIMIT 4`;
  return { product, seller, reviews, rating, units: stock?.units ?? 0, more };
}

/** The same page as one statement, so it costs one round trip. */
export async function pageAtOnce(sql: SQL, id: number) {
  const [page] = await sql`
    SELECT
      to_jsonb(p) AS product,
      (SELECT to_jsonb(s) FROM sellers s WHERE s.id = p.seller_id) AS seller,
      (SELECT jsonb_agg(r) FROM (SELECT stars, body FROM reviews WHERE product_id = p.id ORDER BY number LIMIT 5) r) AS reviews,
      (SELECT jsonb_build_object('count', count(*), 'stars', avg(stars)) FROM reviews WHERE product_id = p.id) AS rating,
      (SELECT units FROM stock WHERE item = p.id) AS units,
      (SELECT jsonb_agg(m) FROM (SELECT id, name FROM products WHERE seller_id = p.seller_id AND id <> p.id LIMIT 4) m) AS more
    FROM products p WHERE p.id = ${id}`;
  return page;
}

export async function placeOrder(sql: SQL, id: number, item: number, region: string): Promise<void> {
  await sql`INSERT INTO orders (id, item, region) VALUES (${id}, ${item}, ${region})`;
}

/** Takes one unit and records the order, or says the item is sold out. */
export async function buy(sql: SQL, id: number, item: number, region: string): Promise<boolean> {
  return sql.begin(async (tx) => {
    const taken = await tx`UPDATE stock SET units = units - 1 WHERE item = ${item} AND units > 0 RETURNING units`;
    if (!taken.length) return false;
    await tx`INSERT INTO orders (id, item, region) VALUES (${id}, ${item}, ${region})`;
    return true;
  });
}
