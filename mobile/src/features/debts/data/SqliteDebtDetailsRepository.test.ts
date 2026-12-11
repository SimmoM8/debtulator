import { describe, expect, it, jest } from "@jest/globals";

import type { DebtSqlRow } from "./DebtSqlRow";
import {
  DebtMemberIntegrityError,
  SqliteDebtDetailsRepository,
} from "./SqliteDebtDetailsRepository";

const debtRow: DebtSqlRow = {
  id: "debt-1",
  owner_user_id: "alice",
  member_id: "member-1",
  direction: "you_owe",
  amount: "25.50",
  currency_code: "SEK",
  title: "",
  due_date: null,
  created_at: "2026-11-23T00:00:00.000Z",
  updated_at: "2026-11-23T00:00:00.000Z",
  agreement_status: "private",
  collaboration_id: null,
  agreed_revision: null,
  version: 1,
};

describe("debt details repository", () => {
  it("loads debt and member together with owner-scoped join", async () => {
    const getFirstAsync = jest.fn(async (_sql: string, _args: string[]) => ({
      ...debtRow,
      member_display_name: "Bob",
    }));
    const repository = new SqliteDebtDetailsRepository({ getFirstAsync } as never);

    const details = await repository.getById("alice", "debt-1");

    expect(getFirstAsync).toHaveBeenCalledTimes(1);
    const [sql, args] = getFirstAsync.mock.calls[0];
    expect(sql).toContain("LEFT JOIN members AS member");
    expect(sql).toContain("member.owner_user_id = debt.owner_user_id");
    expect(sql).toContain("member.id = debt.member_id");
    expect(sql).toContain("debt.owner_user_id = ?");
    expect(sql).toContain("debt.id = ?");
    expect(args).toEqual(["alice", "debt-1"]);
    expect(details).toMatchObject({
      debt: { id: "debt-1", ownerUserId: "alice", title: "" },
      memberName: "Bob",
    });
    expect(details?.debt.money.amount).toBe("25.5");
  });

  it("distinguishes missing debt from a missing member", async () => {
    const missingDebt = jest.fn(async () => null);
    const missingMember = jest.fn(async () => ({
      ...debtRow,
      member_display_name: null,
    }));

    await expect(
      new SqliteDebtDetailsRepository({ getFirstAsync: missingDebt } as never)
        .getById("alice", "not-found"),
    ).resolves.toBeNull();

    await expect(
      new SqliteDebtDetailsRepository({ getFirstAsync: missingMember } as never)
        .getById("alice", "debt-1"),
    ).rejects.toBeInstanceOf(DebtMemberIntegrityError);
  });
});
