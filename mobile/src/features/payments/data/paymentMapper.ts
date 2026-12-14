import type { Payment } from "@/src/features/payments/model/Payment";

export function syncPayloadToPayment(value: Record<string, unknown>): Payment {
  function text(field: unknown) {
    if (typeof field !== "string") throw new Error("Invalid payment field.");
    return field;
  }
  const { direction, version, allocations } = value;
  if ((direction !== "sent" && direction !== "received") ||
      typeof version !== "number" || !Number.isSafeInteger(version) || version < 0 ||
      !Array.isArray(allocations)) throw new Error("Invalid payment payload.");
  const reverse = value.reverse as Record<string, unknown> | undefined;
  return {
    reverse: reverse ? { debtId: text(reverse.debtId), amount: text(reverse.amount) } : undefined,
    id: text(value.id), ownerUserId: text(value.ownerUserId), memberId: text(value.memberId),
    createdAt: text(value.createdAt), updatedAt: text(value.updatedAt),
    direction, version, note: text(value.note), paidOn: text(value.paidOn),
    money: { amount: text(value.amount), currencyCode: text(value.currency) },
    credit: text(value.credit),
    allocations: allocations.map((part) => ({ debtId: text(part.debtId), amount: text(part.amount) })),
  };
}
