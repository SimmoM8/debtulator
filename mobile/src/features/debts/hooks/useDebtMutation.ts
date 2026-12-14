import { useCallback, useRef, useState } from "react";

import { emitDataChanged } from "@/src/data/sqlite/dataChanges";
import { openDatabase } from "@/src/data/sqlite/openDatabase";
import { requestSync } from "@/src/data/sync/syncSignal";
import { reviewDebtCorrection } from "@/src/features/payments/operations/reviewDebtCorrection";
import { useAuth } from "@/src/features/auth/AuthProvider";
import { deleteDebt, saveDebt } from "@/src/features/debts/data/debtMutations";
import type { Debt } from "@/src/features/debts/model/Debt";
import type { DebtFields } from "@/src/features/debts/model/debtEdit";

type Change =
  | { action: "save"; before: Debt | null; fields: DebtFields }
  | { action: "delete"; before: Debt };

export function useDebtMutation() {
  const owner = useAuth().session?.user.id;
  const [isSaving, setSaving] = useState(false);
  const busy = useRef(false);

  const commit = useCallback(async (change: Change) => {
    if (!owner) throw new Error("Cannot change debts while signed out.");
    if (busy.current) throw new Error("Already saving this debt.");
    busy.current = true;
    setSaving(true);
    try {
      const review = change.before
        ? await reviewDebtCorrection(change.before, change.action === "save" ? change.fields : null) : undefined;
      if (review === null) return false;
      const db = await openDatabase();
      if (change.action === "delete") {
        await deleteDebt(db, owner, change.before, review);
      } else {
        await saveDebt(db, owner, change.fields, change.before, review);
      }
      emitDataChanged("debts", "payments", "members");
      requestSync();
      return true;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }, [owner]);

  return { commit, isSaving };
}
