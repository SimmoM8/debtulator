import type { Money } from "@/src/features/currencies/model/Money";

export const DEBT_DIRECTIONS = ["you_owe", "they_owe"] as const;

export type DebtDirection = (typeof DEBT_DIRECTIONS)[number];

export type DebtAgreementStatus = "private" | "pending" | "agreed" | "disagreed";

export type Debt = {
  id: string;
  ownerUserId: string;
  memberId: string;
  direction: DebtDirection;
  money: Money;
  /** Read-only balance on list projections. The original amount is always in money. */
  remaining?: Money;
  title: string;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  agreementStatus: DebtAgreementStatus;
  collaborationId: string | null;
  agreedRevision: number | null;
  version: number | null;
};
