import type { Lab } from "../lab";
import { takePayments } from "../payers";

/** The same customers and the same 96 connections, with the call inside a transaction and between two. */
export async function openTransaction(lab: Lab) {
  const results: Record<string, object> = {};
  for (const companyMs of [200, 1000]) {
    for (const call of ["between two transactions", "inside one transaction"] as const) {
      await lab.clear();
      results[`${companyMs} ms, ${call}`] = await takePayments(lab, {
        connections: 96,
        seconds: 15,
        perSecond: 500,
        companyMs,
        call,
      });
    }
  }
  return results;
}
