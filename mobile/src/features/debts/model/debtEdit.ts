import type { Debt } from "./Debt";

export type DebtFields = Pick<Debt, "memberId" | "direction" | "money" | "title" | "dueDate">;

export function hasApprovedMember(debt: Debt): boolean {
  return debt.collaborationId !== null || debt.agreedRevision !== null;
}

export function sameTerms(before: Debt, after: DebtFields): boolean {
  return before.memberId === after.memberId &&
    before.direction === after.direction &&
    before.money.amount === after.money.amount &&
    before.money.currencyCode === after.money.currencyCode &&
    before.dueDate === after.dueDate;
}

export function nextAgreementStatus(
  before: Debt | null,
  fields: DebtFields,
  linked: boolean,
): Debt["agreementStatus"] {
  if (before && sameTerms(before, fields)) return before.agreementStatus;
  if (before?.agreementStatus === "private" && before.memberId === fields.memberId) {
    return "private";
  }
  if (linked) return "pending";
  return before && hasApprovedMember(before) ? "disagreed" : "private";
}
