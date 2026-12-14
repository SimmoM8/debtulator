import type { Money } from "@/src/features/currencies/model/Money";

export type Allocation = {
  debtId: string;
  amount: string;
};

export type PaymentDraft = {
  memberId: string;
  direction: "sent" | "received";
  money: Money;
  paidOn: string;
  note: string;
  allocations: readonly Allocation[];
  // Explicit so an incomplete split can't silently become an advance.
  credit: string;
  reverse?: Allocation;
};

export type Payment = PaymentDraft & {
  id: string;
  ownerUserId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};
