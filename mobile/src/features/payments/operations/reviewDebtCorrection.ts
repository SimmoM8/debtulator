import { Alert } from "react-native";

import { openDatabase } from "@/src/data/sqlite/openDatabase";
import type { Debt } from "@/src/features/debts/model/Debt";
import type { DebtFields } from "@/src/features/debts/model/debtEdit";

import { planCorrection, type Correction, type Resolution } from "./debtCorrection";
import { openManagePayments } from "./openPayment";

export async function reviewDebtCorrection(debt: Debt, next: DebtFields | null): Promise<Correction | null | undefined> {
  const db = await openDatabase();
  const read = (resolution: Resolution) => planCorrection(db, debt.ownerUserId, debt, next, resolution);
  const credit = await read("credit");
  if (!credit) return;
  const automatic = await read("redistribute");
  if (!automatic) throw new Error("The balance changed. Review the debt again.");
  return new Promise(resolve => {
    function confirm(resolution: Resolution, plan: NonNullable<typeof credit>) {
      Alert.alert("Review affected payments", [
        ...plan.lines, "The original transfer totals stay the same. Previously agreed payments may require approval for removal.",
      ].join("\n"), [
        { text: "Cancel", style: "cancel", onPress: () => resolve(null) },
        { text: next ? "Save changes" : "Delete debt", onPress: () => resolve({ resolution, signature: plan.signature }) },
      ], { cancelable: false });
    }
    function choose() {
      Alert.alert("Where should the released money go?", "Only the affected amounts will move. Review the split before saving.", [
        { text: "Cancel", style: "cancel", onPress: () => resolve(null) },
        { text: "Keep excess", onPress: () => confirm("credit", credit!) },
        { text: "Redistribute", onPress: () => confirm("redistribute", automatic!) },
      ], { cancelable: false });
    }
    Alert.alert("This debt has payments", "Keep the transfers and redistribute the released amounts, or correct a mistaken payment first.", [
      { text: "Cancel", style: "cancel", onPress: () => resolve(null) },
      { text: "Manage payments", onPress: () => { resolve(null); openManagePayments({ debtId: debt.id }); } },
      { text: "Keep transfers", onPress: choose },
    ], { cancelable: false });
  });
}
