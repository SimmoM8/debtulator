import type { SQLiteDatabase } from "expo-sqlite";

import { SqliteCurrencyRepository } from "@/src/features/currencies/data/SqliteCurrencyRepository";
import { readMemberLedger } from "@/src/features/payments/data/SqlitePaymentRepository";
import { SqliteDebtRepository } from "@/src/features/debts/data/SqliteDebtRepository";

export type PaymentScope = { debtId?: string; memberId?: string };
export type PaymentRoute = PaymentScope & {
  paymentId?: string; mode: "record" | "edit" | "settle"; currency?: string;
};

export async function loadPaymentForm(db: SQLiteDatabase, owner: string, route: PaymentRoute) {
  const { debtId, paymentId } = route;
  const debt = debtId ? await new SqliteDebtRepository(db).getById(owner, debtId) : null;
  const memberId = debt?.memberId ?? route.memberId;
  if (!memberId || (debtId && !debt) || (route.mode === "edit") !== !!paymentId) {
    throw new Error("Payment unavailable.");
  }
  const data = await readMemberLedger(db, owner, memberId, paymentId);
  if (!data.enabled) throw new Error("Sync this account to enable payments.");
  const payment = data.payments.find(p => p.id === paymentId) ?? null;
  if (paymentId && (!payment || (debtId && !payment.allocations.some(a => a.debtId === debtId)))) {
    throw new Error("Payment unavailable.");
  }
  const currencies = (await new SqliteCurrencyRepository(db).getAll()).filter(c => c.enabled);
  const code = payment?.money.currencyCode ?? debt?.money.currencyCode ?? route.currency;
  const currency = currencies.find(c => c.code === code) ?? (!code ? currencies[0] : null);
  if (!currency) throw new Error("This currency is unavailable.");
  return { ...data, currency, currencies, debt, payment, mode: route.mode };
}

export type PaymentFormData = Awaited<ReturnType<typeof loadPaymentForm>>;
