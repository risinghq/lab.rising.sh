import type { SQL } from "bun";
import { Payments } from "../../src/payments";
import type { Lab } from "../lab";

const ORDERS = 1000;
const PRICE = { amount: 100, currency: "USD" };

/** Two presses of the button, and two refunds, at the same moment. */
export async function atOnce(lab: Lab) {
  return { twoPresses: await twoPresses(lab), twoRefunds: await twoRefunds(lab) };
}

async function twoPresses(lab: Lab) {
  const payments = new Payments(lab.sql);
  const doubled = () =>
    lab.count(lab.sql`SELECT count(*)::int AS n FROM (SELECT FROM payments GROUP BY order_id HAVING count(*) > 1) twice`);
  await lab.clear();
  await lab.sql`DROP INDEX one_payment_for_an_order`;
  await forEachOrder((order) => Promise.all([1, 2].map((press) => lookThenWrite(lab.sql, order, `${order} ${press}`))));
  const lookFirst = await doubled();
  await lab.clear();
  await lab.sql`CREATE UNIQUE INDEX one_payment_for_an_order ON payments (order_id) WHERE state <> 'refused'`;
  let fresh = 0;
  await forEachOrder(async (order) => {
    const presses = await Promise.all([1, 2].map((press) => payments.start(order, `${order} ${press}`, PRICE)));
    fresh += presses.filter((press) => press.fresh).length;
  });
  return { orders: ORDERS, twiceWhenItLooksFirst: lookFirst, twiceWithTheIndex: await doubled(), callsToTheCompany: fresh };
}

async function lookThenWrite(sql: SQL, order: number, key: string) {
  const [there] = await sql`SELECT id FROM payments WHERE order_id = ${order} AND state <> 'refused'`;
  if (there) return;
  await sql`
    INSERT INTO payments (order_id, request_key, amount, currency, ask_at)
    VALUES (${order}, ${key}, ${PRICE.amount}, ${PRICE.currency}, now())`;
}

/** Each asks for 60 of 100. */
async function twoRefunds(lab: Lab) {
  const payments = new Payments(lab.sql);
  const tooMuch = () =>
    lab.count(lab.sql`
      SELECT count(*)::int AS n FROM (SELECT FROM refunds GROUP BY payment_id HAVING sum(amount) > ${PRICE.amount}) over`);
  const twice = async (refund: (id: number, key: string) => Promise<unknown>) => {
    await lab.clear();
    await forEachOrder(async (order) => {
      const { payment } = await payments.start(order, `${order}`, PRICE);
      await payments.settle(payment.id, "paid");
      await Promise.all([1, 2].map((press) => refund(payment.id, `${order} ${press}`)));
    });
    return tooMuch();
  };
  return {
    payments: ORDERS,
    tooMuchWhenItLooksFirst: await twice((id, key) => sumThenWrite(lab.sql, id, key)),
    tooMuchWithTheLock: await twice((id, key) => payments.refund(id, key, 60)),
  };
}

/** A transaction, but no lock on the payment. */
function sumThenWrite(sql: SQL, id: number, key: string) {
  return sql.begin(async (tx) => {
    const [{ returned }] = await tx`SELECT coalesce(sum(amount), 0)::int AS returned FROM refunds WHERE payment_id = ${id}`;
    if (returned + 60 > PRICE.amount) return;
    await tx`INSERT INTO refunds (payment_id, request_key, amount, ask_at) VALUES (${id}, ${key}, 60, now())`;
  });
}

async function forEachOrder(work: (order: number) => Promise<unknown>) {
  for (let from = 0; from < ORDERS; from += 20)
    await Promise.all(Array.from({ length: 20 }, (_, i) => work(from + i + 1)));
}
