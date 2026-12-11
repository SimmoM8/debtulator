import { describe, expect, it } from "@jest/globals";

import {
  debtAgreementDescription,
  debtAgreementLabel,
  debtDueDateLabel,
  debtRelationshipLabel,
  debtTimestampLabel,
  displayDebtTitle,
} from "./debtDisplay";

describe("debt presentation", () => {
  it("keeps unnamed debts readable without changing the stored title", () => {
    expect(displayDebtTitle("")).toBe("Untitled debt");
    expect(displayDebtTitle("  ")).toBe("Untitled debt");
    expect(displayDebtTitle("  Lunch  ")).toBe("Lunch");
  });

  it("describes both debt directions consistently", () => {
    expect(debtRelationshipLabel("you_owe", "Alex")).toBe("You owe Alex");
    expect(debtRelationshipLabel("they_owe", "Alex")).toBe("Alex owes you");
  });

  it("presents the full set of agreement statuses", () => {
    expect(debtAgreementLabel("private")).toBe("Private");
    expect(debtAgreementLabel("pending")).toBe("Pending agreement");
    expect(debtAgreementLabel("agreed")).toBe("Agreed");
    expect(debtAgreementLabel("disagreed")).toBe("Not agreed");
    for (const status of ["private", "pending", "agreed", "disagreed"] as const) {
      expect(debtAgreementDescription(status)).toBeTruthy();
    }
  });

  it("handles optional due dates and malformed timestamps safely", () => {
    expect(debtDueDateLabel(null)).toBe("No due date");
    expect(debtDueDateLabel("invalid")).toBe("invalid");
    expect(debtDueDateLabel("2026-11-30")).toContain("2026");
    expect(debtTimestampLabel("invalid")).toBe("Unknown date");
  });
});
