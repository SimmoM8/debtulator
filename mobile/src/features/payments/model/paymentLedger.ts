import type { Currency } from "@/src/features/currencies/model/Currency";
import type { Money } from "@/src/features/currencies/model/Money";
import {
  addMoney, compareMoney, createMoney, hasAllowedDecimalPlaces,
  hasAllowedIntegerDigits, isNegativeMoney, isPositiveMoney, subtractMoney, zeroMoney,
} from "@/src/features/currencies/utils/money";
import type { Debt } from "@/src/features/debts/model/Debt";
import { parseDateOnly } from "@/src/lib/dates";

import type { Payment, PaymentDraft } from "./Payment";

export function validatePayment(draft: PaymentDraft, currency: Currency) {
  function amount(value: string) {
    if (typeof value !== "string" || !/^\d{1,30}(?:\.\d{1,8})?$/.test(value)) {
      throw new Error("Invalid payment amount.");
    }
    const money = createMoney(value, draft.money.currencyCode);
    if (!hasAllowedIntegerDigits(money) || !hasAllowedDecimalPlaces(money, currency)) {
      throw new Error("Invalid currency or precision.");
    }
    return money;
  }

  if (!draft.memberId || !["sent", "received"].includes(draft.direction) ||
      !parseDateOnly(draft.paidOn) || typeof draft.note !== "string") {
    throw new Error("Invalid payment details.");
  }
  const transfer = amount(draft.money.amount);
  if (!isPositiveMoney(transfer)) throw new Error("Enter a positive payment.");
  let total = amount(draft.credit);
  if (draft.reverse) {
    total = amount(draft.reverse.amount);
    if (!draft.reverse.debtId || !isPositiveMoney(total) || draft.credit !== "0") {
      throw new Error("Choose either credit or a reverse debt for the excess.");
    }
  }
  const seen = new Set<string>();
  for (const part of draft.allocations) {
    const applied = amount(part.amount);
    if (!part.debtId || part.debtId === draft.reverse?.debtId || seen.has(part.debtId) || !isPositiveMoney(applied)) {
      throw new Error("Each debt needs one positive allocation.");
    }
    seen.add(part.debtId);
    total = addMoney(total, applied);
  }
  if (compareMoney(total, transfer) !== 0) {
    throw new Error("Allocations and credit must equal the actual transfer.");
  }
}

// Build the same balances for a single preview or a full incoming sync page.
// Each split also checks that the payment and debt have the same owner.
export function outstandingAmounts(debts: readonly Debt[], payments: readonly Payment[]) {
  const remaining = new Map<string, Money>();
  const eligible = new Map<string, Debt>();
  for (const debt of debts) {
    remaining.set(debt.id, debt.money);
    eligible.set(debt.id, debt);
  }
  for (const payment of payments) {
    applySplit(payment.ownerUserId, payment, eligible, remaining);
  }
  return { remaining, eligible };
}

// Exclude the whole payment being edited so its old split is available again.
export function memberLedger(
  owner: string, member: string, debts: readonly Debt[], payments: readonly Payment[],
  excludePaymentId?: string,
) {
  const active = payments.filter(p =>
    p.ownerUserId === owner && p.memberId === member && p.id !== excludePaymentId);
  const { remaining, eligible } = outstandingAmounts(
    debts.filter(d => d.ownerUserId === owner && d.memberId === member), active,
  );
  const net = new Map<string, Money>();
  function include(money: Money, positive: boolean) {
    const code = money.currencyCode;
    const current = net.get(code) ?? zeroMoney(code);
    net.set(code, positive ? addMoney(current, money) : subtractMoney(current, money));
  }
  for (const payment of active) {
    include(createMoney(payment.credit, payment.money.currencyCode), payment.direction === "sent");
  }
  for (const [id, balance] of remaining) {
    include(balance, eligible.get(id)?.direction === "they_owe");
  }
  // Positive means they owe you. Net zero never closes individual debts.
  return { owner, member, remaining, net, eligible };
}

export function applyAmount(balance: Money, amount: string) {
  const after = subtractMoney(balance, createMoney(amount, balance.currencyCode));
  if (isNegativeMoney(after)) throw new Error("Allocation exceeds the outstanding amount.");
  return after;
}

function applySplit(
  owner: string, draft: PaymentDraft, eligible: Map<string, Debt>, remaining: Map<string, Money>,
) {
  const direction = draft.direction === "sent" ? "you_owe" : "they_owe";
  for (const part of draft.allocations) {
    const debt = eligible.get(part.debtId);
    const available = remaining.get(part.debtId);
    if (!debt || !available || debt.ownerUserId !== owner ||
        debt.direction !== direction || debt.memberId !== draft.memberId ||
        debt.money.currencyCode !== draft.money.currencyCode) {
      throw new Error("This debt does not match the payment.");
    }
    remaining.set(part.debtId, applyAmount(available, part.amount));
  }
}

export function previewPayment(
  ledger: ReturnType<typeof memberLedger>, draft: PaymentDraft, currency: Currency,
) {
  validatePayment(draft, currency);
  if (draft.memberId !== ledger.member) throw new Error("Review the selected member.");
  const after = new Map(ledger.remaining);
  applySplit(ledger.owner, draft, ledger.eligible, after);
  const allocations = draft.allocations.map(({ debtId, amount }) => ({
    debtId, amount,
    available: ledger.remaining.get(debtId)!.amount,
    remaining: after.get(debtId)!.amount,
  }));
  return {
    owner: ledger.owner, memberId: ledger.member, direction: draft.direction,
    money: { ...draft.money }, credit: draft.credit, reverse: draft.reverse,
    paidOn: draft.paidOn, note: draft.note, allocations,
  };
}
