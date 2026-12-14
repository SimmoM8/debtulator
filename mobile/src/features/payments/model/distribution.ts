import type { Currency } from "@/src/features/currencies/model/Currency";
import { createMoney, normalizeDecimal } from "@/src/features/currencies/utils/money";
import type { Debt } from "@/src/features/debts/model/Debt";

import type { Allocation, Payment } from "./Payment";
import type { memberLedger } from "./paymentLedger";

export type Ledger = ReturnType<typeof memberLedger>;
export type Method = "automatic" | "priority" | "proportional" | "custom";
export type Distribution = {
  method: Method;
  priority?: string;
  excluded?: string[];
  custom?: Record<string, string>;
};

export function candidates(ledger: Ledger, currency: string, direction: Payment["direction"]) {
  const eligible: Debt[] = [];
  for (const [id, debt] of ledger.eligible) {
    const balance = ledger.remaining.get(id)!;
    if (balance.currencyCode === currency && balance.amount !== "0" &&
        debt.direction === (direction === "sent" ? "you_owe" : "they_owe")) {
      eligible.push({ ...debt, remaining: balance });
    }
  }
  return eligible.sort((a, b) => Number(!a.dueDate) - Number(!b.dueDate) ||
    (a.dueDate ?? "").localeCompare(b.dueDate ?? "") ||
    Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
}

// Integer arithmetic keeps proportional shares exact even past Number.MAX_SAFE_INTEGER.
export function units(value: string, precision: number) {
  const amount = normalizeDecimal(value);
  const [whole, fraction = ""] = amount.split(".");
  if (amount.startsWith("-") || whole.length > 30 || fraction.length > precision) {
    throw new Error(`Enter a non-negative amount with up to ${precision} decimal places.`);
  }
  return BigInt(whole + fraction.padEnd(precision, "0"));
}

export function decimal(value: bigint, precision: number) {
  const digits = value.toString().padStart(precision + 1, "0");
  return precision ? normalizeDecimal(digits.slice(0, -precision) + "." + digits.slice(-precision)) : digits;
}

export function distribute(debts: Debt[], value: string, currency: Currency, plan: Distribution) {
  const scale = currency.decimalPlaces;
  const total = units(value, scale);
  const zero = BigInt(0);
  if (!total) throw new Error("Enter a positive payment.");
  const rows = debts.map(debt => ({
    id: debt.id, cap: units(debt.remaining!.amount, scale), applied: zero, remainder: zero,
  }));
  let left = total;
  if (plan.method === "proportional") {
    const chosen = rows.filter(row => !plan.excluded?.includes(row.id));
    if (!chosen.length && rows.length) throw new Error("Select at least one debt.");
    const capacity = chosen.reduce((sum, row) => sum + row.cap, zero);
    const pool = capacity < total ? capacity : total;
    let extra = pool;
    for (const row of chosen) {
      row.applied = pool * row.cap / capacity;
      row.remainder = pool * row.cap % capacity;
      extra -= row.applied;
    }
    chosen.sort((a, b) => a.remainder === b.remainder ? a.id.localeCompare(b.id)
      : a.remainder > b.remainder ? -1 : 1);
    for (const row of chosen) {
      if (!extra) break;
      row.applied++;
      extra--;
    }
    left -= pool;
  } else {
    if (plan.method === "priority") {
      if (!rows.some(row => row.id === plan.priority)) throw new Error("Choose a debt to pay first.");
      rows.sort((a, b) => Number(b.id === plan.priority) - Number(a.id === plan.priority));
    }
    for (const row of rows) {
      row.applied = plan.method === "custom" ? units(plan.custom?.[row.id] || "0", scale)
        : left < row.cap ? left : row.cap;
      if (row.applied > row.cap) throw new Error("A share exceeds the balance on that debt.");
      left -= row.applied;
      if (left < zero) throw new Error("The split exceeds the payment.");
    }
  }

  const allocations: Allocation[] = rows.filter(row => row.applied > zero)
    .map(row => ({ debtId: row.id, amount: decimal(row.applied, scale) }));
  const exact = rows.find(row => row.cap === total);
  return { allocations, exact: exact?.id, money: createMoney(decimal(total, scale), currency.code),
    excess: decimal(left, scale) };
}
