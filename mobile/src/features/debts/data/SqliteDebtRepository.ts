import type { SQLiteDatabase } from "expo-sqlite";

import type { Debt } from "@/src/features/debts/model/Debt";
import { mapDebtRow } from "@/src/features/debts/utils/debtMapper";

import type { DebtRepository } from "./DebtRepository";
import type { DebtSqlRow } from "./DebtSqlRow";

export class SqliteDebtRepository implements DebtRepository {
  constructor(private readonly db: SQLiteDatabase) {}

  async getAllByOwner(ownerUserId: string, memberId?: string): Promise<Debt[]> {
    const rows = await this.db.getAllAsync<DebtSqlRow>(
      `
        SELECT
          id,
          owner_user_id,
          member_id,
          direction,
          amount,
          currency_code,
          title,
          due_date,
          created_at,
          updated_at,
          agreement_status,
          collaboration_id,
          agreed_revision,
          version
        FROM debts
        WHERE owner_user_id = ? AND deleted_at IS NULL
          ${memberId ? "AND member_id = ?" : ""}
        ORDER BY created_at DESC, id
      `,
      memberId ? [ownerUserId, memberId] : [ownerUserId],
    );

    return rows.map(mapDebtRow);
  }

  async getById(ownerUserId: string, debtId: string): Promise<Debt | null> {
    const row = await this.db.getFirstAsync<DebtSqlRow>(
      `
        SELECT
          id,
          owner_user_id,
          member_id,
          direction,
          amount,
          currency_code,
          title,
          due_date,
          created_at,
          updated_at,
          agreement_status,
          collaboration_id,
          agreed_revision,
          version
        FROM debts
        WHERE owner_user_id = ? AND deleted_at IS NULL
          AND id = ?
        LIMIT 1
      `,
      [ownerUserId, debtId],
    );

    return row ? mapDebtRow(row) : null;
  }

  async save(debt: Debt): Promise<void> {
    const result = await this.db.runAsync(
      `
        INSERT INTO debts (
          id,
          owner_user_id,
          member_id,
          direction,
          amount,
          currency_code,
          title,
          due_date,
          created_at,
          updated_at,
          agreement_status,
          collaboration_id,
          agreed_revision,
          version
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)

        ON CONFLICT(id) DO UPDATE SET
          deleted_at = NULL,
          member_id = excluded.member_id,
          direction = excluded.direction,
          amount = excluded.amount,
          currency_code = excluded.currency_code,
          title = excluded.title,
          due_date = excluded.due_date,
          updated_at = excluded.updated_at,
          agreement_status = excluded.agreement_status,
          collaboration_id = excluded.collaboration_id,
          agreed_revision = excluded.agreed_revision,
          version = excluded.version

        WHERE debts.owner_user_id = excluded.owner_user_id
      `,
      [
        debt.id,
        debt.ownerUserId,
        debt.memberId,
        debt.direction,
        debt.money.amount,
        debt.money.currencyCode,
        debt.title,
        debt.dueDate,
        debt.createdAt,
        debt.updatedAt,
        debt.agreementStatus,
        debt.collaborationId,
        debt.agreedRevision,
        debt.version,
      ],
    );

    if (result.changes === 0) {
      const existing = await this.db.getFirstAsync<{ owner_user_id: string }>(
        `SELECT owner_user_id FROM debts WHERE id = ? LIMIT 1`,
        [debt.id],
      );

      if (existing && existing.owner_user_id !== debt.ownerUserId) {
        throw new Error("Cannot change the owner of an existing debt.");
      }
    }
  }

  async delete(ownerUserId: string, debtId: string): Promise<void> {
    await this.db.runAsync(
      `UPDATE debts SET deleted_at = ? WHERE owner_user_id = ? AND id = ? AND deleted_at IS NULL`,
      [new Date().toISOString(), ownerUserId, debtId],
    );
  }
}
