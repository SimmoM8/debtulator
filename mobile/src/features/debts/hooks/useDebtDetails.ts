import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";

import { subscribeToDataChanges } from "@/src/data/sqlite/dataChanges";
import { openDatabase } from "@/src/data/sqlite/openDatabase";
import { useAuth } from "@/src/features/auth/AuthProvider";
import {
  DebtMemberIntegrityError,
  SqliteDebtDetailsRepository,
} from "@/src/features/debts/data/SqliteDebtDetailsRepository";
import type { DebtDetails } from "@/src/features/debts/model/DebtDetails";

export type DebtDetailsLoadState =
  | { status: "loading" }
  | { status: "ready"; details: DebtDetails }
  | { status: "notFound" }
  | { status: "integrityError" }
  | { status: "error"; error: Error };

type QuerySnapshot = {
  ownerUserId: string | null;
  debtId: string | null;
  state: DebtDetailsLoadState;
};

/** Owns a single local read model; no independently loading member hook. */
export function useDebtDetails(debtId: string | null) {
  const ownerUserId = useAuth().session?.user.id ?? null;
  const [snapshot, setSnapshot] = useState<QuerySnapshot | null>(null);
  const requestVersion = useRef(0);

  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;

    if (!ownerUserId || !debtId) {
      setSnapshot({ ownerUserId, debtId, state: { status: "notFound" } });
      return;
    }

    setSnapshot({ ownerUserId, debtId, state: { status: "loading" } });

    try {
      const db = await openDatabase();
      const details = await new SqliteDebtDetailsRepository(db).getById(
        ownerUserId,
        debtId,
      );

      if (requestVersion.current === version) {
        setSnapshot({
          ownerUserId,
          debtId,
          state: details
            ? { status: "ready", details }
            : { status: "notFound" },
        });
      }
    } catch (cause) {
      if (requestVersion.current === version) {
        const state: DebtDetailsLoadState =
          cause instanceof DebtMemberIntegrityError
            ? { status: "integrityError" }
            : {
                status: "error",
                error: cause instanceof Error ? cause : new Error("Failed to load debt."),
              };

        setSnapshot({ ownerUserId, debtId, state });
      }
    }
  }, [debtId, ownerUserId]);

  useFocusEffect(
    useCallback(() => {
      void refresh();

      const unsubscribe = subscribeToDataChanges((resources) => {
        if (resources.has("debts") || resources.has("members")) {
          void refresh();
        }
      });

      return () => {
        unsubscribe();
        requestVersion.current += 1;
      };
    }, [refresh]),
  );

  const matchesCurrentIdentity =
    snapshot !== null &&
    snapshot.ownerUserId === ownerUserId &&
    snapshot.debtId === debtId;

  return {
    state: matchesCurrentIdentity ? snapshot.state : ({ status: "loading" } as const),
    refresh,
  };
}
