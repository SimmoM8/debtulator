import { addMoney, createMoney, subtractMoney, zeroMoney } from "@/src/features/currencies/utils/money";
import type { Debt } from "@/src/features/debts/model/Debt";

import type { Ledger } from "./distribution";
import type { Payment, PaymentDraft } from "./Payment";

export type Share = { collaborationId: string; agreedRevision: number };

export function agreement(debt: Debt | undefined): Share | null {
  return debt?.agreementStatus === "agreed" && debt.collaborationId && debt.agreedRevision
    ? { collaborationId: debt.collaborationId, agreedRevision: debt.agreedRevision } : null;
}

export function disclosure(ledger: Ledger, payment: PaymentDraft, linked: boolean) {
  let shared = zeroMoney(payment.money.currencyCode);
  const shares: Share[] = [];
  const sharedIds = new Set<string>();
  if (linked) for (const part of payment.allocations) {
    const share = agreement(ledger.eligible.get(part.debtId));
    if (!share) continue;
    shares.push(share);
    sharedIds.add(part.debtId);
    shared = addMoney(shared, createMoney(part.amount, shared.currencyCode));
  }
  return { shares, sharedIds, shared, outside: subtractMoney(payment.money, shared) };
}

export function possibleDuplicate(payments: Payment[], draft: PaymentDraft, editing?: string) {
  const debts = new Set(draft.allocations.map(part => part.debtId));
  return payments.find(p => p.id !== editing && p.memberId === draft.memberId &&
    p.direction === draft.direction && p.money.currencyCode === draft.money.currencyCode &&
    p.money.amount === draft.money.amount && p.paidOn === draft.paidOn &&
    (!debts.size || p.allocations.some(part => debts.has(part.debtId))));
}
