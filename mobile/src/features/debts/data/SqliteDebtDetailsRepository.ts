import type { SQLiteDatabase } from "expo-sqlite";

import { applyAmount } from "@/src/features/payments/model/paymentLedger";
import type { DebtSqlRow } from "@/src/features/debts/data/DebtSqlRow";
import type { DebtDetails } from "@/src/features/debts/model/DebtDetails";
import { mapDebtRow } from "@/src/features/debts/utils/debtMapper";

type DebtDetailsSqlRow = DebtSqlRow & {
  member_display_name: string | null;
  linked_user_id: string | null;
  payments_enabled: number | null;
  applied: string;
};

/** Signals broken local referential integrity, not an absent debt. */
export class DebtMemberIntegrityError extends Error {
  constructor() {
    super("A debt references a member missing from the local ledger.");
    this.name = "DebtMemberIntegrityError";
  }
}

/** Reads a debt and its required member atomically, scoped to the signed-in owner. */
export class SqliteDebtDetailsRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async getById(ownerUserId: string, debtId: string): Promise<DebtDetails | null> {
    const row = await this.db.getFirstAsync<DebtDetailsSqlRow>(
      `
        SELECT
          debt.id,
          debt.owner_user_id,
          debt.member_id,
          debt.direction,
          debt.amount,
          debt.currency_code,
          debt.title,
          debt.due_date,
          debt.created_at,
          debt.updated_at,
          debt.agreement_status,
          debt.collaboration_id,
          debt.agreed_revision,
          debt.version,
          member.display_name AS member_display_name,
          member.linked_user_id,
          (SELECT payments_enabled FROM sync_state WHERE owner_user_id = debt.owner_user_id) AS payments_enabled,
          (SELECT json_group_array(amount) FROM payment_allocations
           WHERE owner_user_id = debt.owner_user_id AND debt_id = debt.id) AS applied
        FROM debts AS debt
        LEFT JOIN members AS member
          ON member.owner_user_id = debt.owner_user_id
          AND member.id = debt.member_id
        WHERE debt.owner_user_id = ?
          AND debt.id = ? AND debt.deleted_at IS NULL
        LIMIT 1
      `,
      [ownerUserId, debtId],
    );

    if (row === null) {
      return null;
    }

    if (row.member_display_name === null) {
      throw new DebtMemberIntegrityError();
    }

    const debt = mapDebtRow(row);
    // Keep decimal strings intact. SQLite SUM would use floating point.
    const applied: string[] = JSON.parse(row.applied ?? "[]");
    return {
      debt,
      remaining: applied.reduce(applyAmount, debt.money),
      paymentsEnabled: row.payments_enabled === 1,
      linked: !!row.linked_user_id,
      memberName: row.member_display_name,
    };
  }
}
