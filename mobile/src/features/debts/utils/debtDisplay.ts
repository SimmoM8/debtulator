import type { DebtAgreementStatus, DebtDirection } from "@/src/features/debts/model/Debt";
import { formatDate, parseDateOnly } from "@/src/lib/dates";

export function displayDebtTitle(title: string): string {
  return title.trim() || "Untitled debt";
}

export function debtRelationshipLabel(
  direction: DebtDirection,
  memberName: string,
): string {
  return direction === "you_owe"
    ? `You owe ${memberName}`
    : `${memberName} owes you`;
}

export function debtAgreementLabel(status: DebtAgreementStatus): string {
  switch (status) {
    case "private":
      return "Private";
    case "pending":
      return "Pending agreement";
    case "agreed":
      return "Agreed";
    case "disagreed":
      return "Not agreed";
  }
}

export function debtAgreementDescription(status: DebtAgreementStatus): string {
  switch (status) {
    case "private":
      return "This debt is recorded privately.";
    case "pending":
      return "Waiting for the linked member to respond.";
    case "agreed":
      return "Both people have accepted this debt.";
    case "disagreed":
      return "This debt is not mutually agreed.";
  }
}

export function debtDueDateLabel(dueDate: string | null): string {
  if (dueDate === null) {
    return "No due date";
  }

  const parsed = parseDateOnly(dueDate);
  return parsed ? formatDate(parsed) : dueDate;
}

export function debtTimestampLabel(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  return Number.isNaN(parsed.getTime()) ? "Unknown date" : formatDate(parsed);
}
