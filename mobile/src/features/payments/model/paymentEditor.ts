import type { Currency } from "@/src/features/currencies/model/Currency";
import { absoluteMoney, isPositiveMoney } from "@/src/features/currencies/utils/money";
import type { PaymentFormData } from "@/src/features/payments/operations/loadPaymentForm";

import { candidates, distribute, type Distribution } from "./distribution";
import type { Payment } from "./Payment";
import { previewPayment } from "./paymentLedger";
import { disclosure, possibleDuplicate } from "./sharing";

export type Editor = {
  direction: Payment["direction"];
  currency: Currency;
  amount: string;
  note: string;
  paidOn: string;
  plan: Distribution;
  overflow: "credit" | "reverse";
};

export function initialEditor(form: PaymentFormData, today: string): Editor {
  const { payment, currency, debt, ledger, mode } = form;
  const net = ledger.net.get(currency.code);
  const receiving = debt ? debt.direction === "they_owe" : net && isPositiveMoney(net);
  const settlement = debt ? ledger.remaining.get(debt.id) : net && absoluteMoney(net);
  const plan: Distribution = payment
    ? { method: "custom", custom: Object.fromEntries(payment.allocations.map(p => [p.debtId, p.amount])) }
    : debt ? { method: "priority", priority: debt.id } : { method: "automatic" };
  return {
    currency, plan, direction: payment?.direction ?? (receiving ? "received" : "sent"),
    amount: payment?.money.amount ?? (mode === "settle" ? settlement?.amount ?? "" : ""),
    note: payment?.note ?? "", paidOn: payment?.paidOn ?? today, overflow: payment?.reverse ? "reverse" : "credit",
  };
}

export function calculatePayment(form: PaymentFormData, editor: Editor, reverseId: string) {
  const { ledger, member, payment, payments } = form;
  const { direction, currency, amount, paidOn, note, plan, overflow } = editor;
  const debts = candidates(ledger, currency.code, direction);
  if (!amount.trim()) return { debts, error: "" };
  try {
    const split = distribute(debts, amount, currency, plan);
    const reverse = overflow === "reverse" && split.excess !== "0"
      ? { debtId: reverseId, amount: split.excess } : undefined;
    const preview = previewPayment(ledger, {
      memberId: member.id, direction, paidOn, note: note.trim(), money: split.money,
      allocations: split.allocations, credit: reverse ? "0" : split.excess, reverse,
    }, currency);
    const sharing = disclosure(ledger, preview, !!member.linkedUserId);
    const duplicate = possibleDuplicate(payments, preview, payment?.id);
    return { debts, split, preview, sharing, duplicate };
  } catch (error) {
    return { debts, error: error instanceof Error ? error.message : "Check the payment." };
  }
}
