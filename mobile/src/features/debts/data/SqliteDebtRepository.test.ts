import { describe, expect, it, jest } from "@jest/globals";

import { SqliteDebtRepository } from "./SqliteDebtRepository";

describe("single debt lookup", () => {
  it("always filters by both the authenticated owner and debt id", async () => {
    const getFirstAsync = jest.fn(async (_sql: string, _params: string[]) => null);
    const repo = new SqliteDebtRepository({ getFirstAsync } as never);

    await expect(repo.getById("owner-1", "debt-2")).resolves.toBeNull();
    expect(getFirstAsync).toHaveBeenCalledTimes(1);
    expect(getFirstAsync.mock.calls[0][0]).toContain("owner_user_id = ?");
    expect(getFirstAsync.mock.calls[0][0]).toContain("id = ?");
    expect(getFirstAsync.mock.calls[0][1]).toEqual(["owner-1", "debt-2"]);
  });
});
