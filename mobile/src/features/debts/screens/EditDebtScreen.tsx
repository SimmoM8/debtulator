import { useLocalSearchParams } from "expo-router";
import { useEffect } from "react";

import { ListState } from "@/src/components/states/ListState";
import { useDebtDetails } from "@/src/features/debts/hooks/useDebtDetails";
import { useDebtForm } from "@/src/features/debts/state/DebtFormProvider";

import { DebtFormScreen } from "./DebtFormScreen";

export function EditDebtScreen() {
  const { debtId } = useLocalSearchParams<{ debtId: string }>();
  const { original, beginEdit } = useDebtForm();
  const ready = !!original && original.id === debtId;
  // Seed the draft once. Refreshes and trips to the member picker must
  // never replace unsaved input. The write transaction rechecks the row.
  const { state, refresh } = useDebtDetails(ready ? null : debtId);
  useEffect(() => {
    if (!ready && state.status === "ready") beginEdit(state.details.debt);
  }, [beginEdit, ready, state]);

  if (ready) return <DebtFormScreen />;
  return (
    <ListState
      loading={state.status === "loading" || state.status === "ready"}
      error={state.status === "error" ? state.error.message : null}
      totalCount={0}
      visibleCount={0}
      emptyState={{ title: "Debt unavailable" }}
      errorState={{ title: "Couldn’t open debt" }}
      onRetry={refresh}
    />
  );
}
