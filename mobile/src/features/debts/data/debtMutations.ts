import * as Crypto from "expo-crypto";
import type { SQLiteDatabase } from "expo-sqlite";

import { SqliteSyncStore } from "@/src/data/sync/SqliteSyncStore";
import { SqliteCurrencyRepository } from "@/src/features/currencies/data/SqliteCurrencyRepository";
import {
  createMoney, hasAllowedDecimalPlaces, hasAllowedIntegerDigits, isPositiveMoney,
} from "@/src/features/currencies/utils/money";
import type { Debt } from "@/src/features/debts/model/Debt";
import {
  type DebtFields, hasApprovedMember, nextAgreementStatus, sameTerms,
} from "@/src/features/debts/model/debtEdit";
import {
  debtToCreateSyncPayload, debtToUpdateSyncPayload,
} from "@/src/features/debts/utils/debtMapper";
import { correctPayments, type Correction } from "@/src/features/payments/operations/debtCorrection";
import { SqliteMemberRepository } from "@/src/features/members/data/SqliteMemberRepository";

import { SqliteDebtRepository } from "./SqliteDebtRepository";

async function requireCurrent(repository: SqliteDebtRepository, owner: string, before: Debt) {
  const debt = await repository.getById(owner, before.id);
  if (!debt || before.ownerUserId !== owner || debt.version !== before.version ||
      debt.updatedAt !== before.updatedAt || debt.agreedRevision !== before.agreedRevision ||
      debt.agreementStatus !== before.agreementStatus ||
      debt.title !== before.title || !sameTerms(before, debt)) {
    throw new Error("This debt has changed. Reopen it to review the latest details.");
  }
}

export async function saveDebt(
  db: SQLiteDatabase,
  ownerUserId: string,
  input: DebtFields,
  before: Debt | null,
  review?: Correction,
): Promise<void> {
  const money = createMoney(input.money.amount, input.money.currencyCode);
  if (!isPositiveMoney(money)) throw new Error("Debt amount must be greater than zero.");
  if (!hasAllowedIntegerDigits(money, 30)) {
    throw new Error("Debt amount may contain at most 30 integer digits.");
  }

  await db.withExclusiveTransactionAsync(async (tx) => {
    const repository = new SqliteDebtRepository(tx);
    if (before) {
      await requireCurrent(repository, ownerUserId, before);
      if (hasApprovedMember(before) && before.memberId !== input.memberId) {
        throw new Error("An approved debt cannot move to another member.");
      }
    }
    const member = await new SqliteMemberRepository(tx).getById(ownerUserId, input.memberId);
    if (!member) throw new Error("The selected member does not exist.");
    const currency = await new SqliteCurrencyRepository(tx).getByCode(money.currencyCode);
    if (!currency || (!currency.enabled && before?.money.currencyCode !== currency.code)) {
      throw new Error("The selected currency is not available.");
    }
    if (!hasAllowedDecimalPlaces(money, currency)) {
      throw new Error(`${currency.code} supports at most ${currency.decimalPlaces} decimal places.`);
    }

    const now = new Date().toISOString();
    const fields = { ...input, title: input.title.trim(), money };
    const debt: Debt = {
      ...fields,
      id: before?.id ?? Crypto.randomUUID(),
      ownerUserId,
      createdAt: before?.createdAt ?? now,
      updatedAt: now,
      version: before?.version ?? null,
      collaborationId: before?.collaborationId ?? null,
      agreedRevision: before?.agreedRevision ?? null,
      agreementStatus: nextAgreementStatus(before, fields, member.linkedUserId !== null),
    };

    const corrections = before ? await correctPayments(tx, ownerUserId, before, fields, review, now) : [];
    await repository.save(debt);
    await new SqliteSyncStore(tx).enqueue({
      id: Crypto.randomUUID(), ownerUserId, entityType: "debt", entityId: debt.id,
      operation: "upsert", baseVersion: debt.version,
      payload: before ? { ...debtToUpdateSyncPayload(debt),
        ...(corrections.length && { paymentCorrections: corrections }) } : debtToCreateSyncPayload(debt),
      createdAt: now,
    });
  });
}

export async function deleteDebt(db: SQLiteDatabase, ownerUserId: string, before: Debt, review?: Correction) {
  await db.withExclusiveTransactionAsync(async (tx) => {
    const repository = new SqliteDebtRepository(tx);
    await requireCurrent(repository, ownerUserId, before);
    const now = new Date().toISOString();
    const corrections = await correctPayments(tx, ownerUserId, before, null, review, now);
    await repository.delete(ownerUserId, before.id);
    await new SqliteSyncStore(tx).enqueue({
      id: Crypto.randomUUID(), ownerUserId, entityType: "debt", entityId: before.id,
      operation: corrections.length ? "upsert" : "delete", baseVersion: before.version,
      payload: corrections.length ? { paymentCorrections: corrections, removeDebt: true } : null,
      createdAt: now,
    });
  });
}
