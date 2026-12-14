import { useFocusEffect } from "expo-router";
import type { SQLiteDatabase } from "expo-sqlite";
import { useCallback, useEffect, useReducer, useState } from "react";

import { subscribeToDataChanges } from "@/src/data/sqlite/dataChanges";
import { openDatabase } from "@/src/data/sqlite/openDatabase";
import { useAuth } from "@/src/features/auth/AuthProvider";
import { SqlitePaymentRepository, readMemberLedger } from "@/src/features/payments/data/SqlitePaymentRepository";
import {
  loadPaymentForm, type PaymentRoute, type PaymentScope,
} from "@/src/features/payments/operations/loadPaymentForm";

type Read<T> = (db: SQLiteDatabase, owner: string) => Promise<T>;

function usePaymentData<T>(read: Read<T>, live: boolean): { data?: T; error?: string; refresh: () => void } {
  const [revision, refreshData] = useReducer(value => value + 1, 0);
  const owner = useAuth().session?.user.id;
  const [snapshot, setSnapshot] = useState<{ revision: number; owner: string; read: Read<T>; data?: T; error?: string }>();

  const observe = useCallback(() => {
    if (!owner) return;
    let version = 0;
    async function refresh(user: string) {
      const current = ++version;
      try {
        const db = await openDatabase();
        let data: T | undefined;
        await db.withExclusiveTransactionAsync(async tx => { data = await read(tx, user); });
        if (version === current) setSnapshot({ revision, owner: user, read, data });
      } catch (error) {
        if (version === current) setSnapshot({ revision, owner: user, read,
          error: error instanceof Error ? error.message : "Couldn’t load payments." });
      }
    }
    void refresh(owner);
    const stop = live ? subscribeToDataChanges(resources => {
      if (resources.has("payments") || resources.has("debts") || resources.has("members")) void refresh(owner);
    }) : undefined;
    return () => { version++; stop?.(); };
  }, [live, owner, read, revision]);

  // A draft keeps its starting snapshot until review. Lists follow local and incoming changes.
  useEffect(() => live ? undefined : observe(), [live, observe]);
  useFocusEffect(useCallback(() => live ? observe() : undefined, [live, observe]));
  const current = snapshot?.revision === revision && snapshot.owner === owner && snapshot.read === read ? snapshot : undefined;
  return { data: current?.data, error: current?.error, refresh: refreshData };
}

export function usePaymentForm({ debtId, memberId, currency, paymentId, mode }: PaymentRoute) {
  return usePaymentData(useCallback((db, owner) =>
    loadPaymentForm(db, owner, { debtId, memberId, currency, paymentId, mode }),
  [debtId, memberId, currency, paymentId, mode]), false);
}

export function useMemberLedger(memberId: string) {
  return usePaymentData(useCallback((db, owner) => readMemberLedger(db, owner, memberId), [memberId]), true);
}

export function usePayments({ debtId, memberId }: PaymentScope) {
  return usePaymentData(useCallback(async (db, owner) => {
    const repo = new SqlitePaymentRepository(db);
    if (debtId) return repo.getForDebt(owner, debtId);
    if (memberId) return repo.getForMember(owner, memberId);
    throw new Error("Select a debt or member.");
  }, [debtId, memberId]), true);
}
