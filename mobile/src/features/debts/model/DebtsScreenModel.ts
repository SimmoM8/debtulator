import { displayDebtTitle } from "@/src/features/debts/utils/debtDisplay";
import { isDueSoon } from "@/src/features/debts/utils/isDueSoon";
import type { Member } from "@/src/features/members/model/Member";

import type { Debt } from "./Debt";
import {
  buildDebtBalanceSummary,
  type DebtBalanceSummary,
} from "./DebtBalanceSummary";
import type { DebtListItem } from "./DebtListItem";

export type DebtsScreenModel = DebtBalanceSummary & {
  items: DebtListItem[];
};

export function buildDebtsScreenModel(
  debts: Debt[],
  members: Member[],
  baseCurrencyCode: string,
): DebtsScreenModel {
  return {
    ...buildDebtBalanceSummary(debts, baseCurrencyCode),
    items: buildDebtListItems(debts, members),
  };
}

export function buildDebtListItems(debts: Debt[], members: Member[]): DebtListItem[] {
  const memberNames = new Map(
    members.map((member) => [member.id, member.displayName]),
  );

  return debts.map((debt) => ({
    id: debt.id,
    title: displayDebtTitle(debt.title),
    person: memberNames.get(debt.memberId) ?? "Unknown member",
    money: debt.remaining ?? debt.money,
    direction: debt.direction,
    agreementStatus: debt.agreementStatus,
    date: debt.createdAt,
    dueDate: debt.dueDate,
    dueSoon: debt.remaining?.amount !== "0" && isDueSoon(debt.dueDate),
  }));
}
