import { Alert } from "react-native";

import { openDatabase } from "@/src/data/sqlite/openDatabase";
import { requestSyncAndWait } from "@/src/data/sync/syncSignal";
import { createMoney } from "@/src/features/currencies/utils/money";
import type { DebtRequest } from "@/src/features/debts/model/DebtRequest";
import { SqliteMemberRepository } from "@/src/features/members/data/SqliteMemberRepository";

import { readMemberLedger } from "@/src/features/payments/data/SqlitePaymentRepository";

// null cancels, undefined records a distinct transfer, an ID explicitly matches an existing one.
export async function reviewIncomingPayment(
  owner: string, request: DebtRequest,
): Promise<string | null | undefined> {
  if (!await requestSyncAndWait()) {
    Alert.alert("Sync needed", "Finish syncing before accepting this payment so we can check for duplicates.");
    return null;
  }
  const { payload } = request;
  if (request.action !== "create" || !payload.allocations?.length) return;
  const db = await openDatabase();
  const members = await new SqliteMemberRepository(db).getAllByOwner(owner);
  const member = members.find(m => m.linkedUserId === request.userId);
  if (!member) {
    Alert.alert("Member unavailable", "Check the account link before accepting this payment.");
    return null;
  }
  const { payments, ledger } = await readMemberLedger(db, owner, member.id);
  const amounts = new Map(payload.allocations.map(a => [a.collaborationId, a.amount]));
  const direction = payload.direction === "you_owe" ? "received" : "sent";
  const expected = (id: string) => amounts.get(ledger.eligible.get(id)?.collaborationId ?? "");
  const matches = payments.filter(p => p.direction === direction && p.paidOn === payload.paidOn &&
    p.money.currencyCode === payload.currency && [payload.amount, payload.total].includes(p.money.amount) &&
    p.allocations.some(a => expected(a.debtId)));
  if (!matches.length) return;
  const exact = matches.filter(p => p.money.amount === payload.amount && p.allocations.length === amounts.size &&
    p.allocations.every(a => expected(a.debtId) === createMoney(a.amount, payload.currency).amount));
  const match = exact.length === 1 ? exact[0] : null;
  return new Promise(resolve => {
    Alert.alert("Already recorded?", match
      ? "A payment on the same day has the same amount and split. Link it to avoid counting the transfer twice."
      : "A similar payment exists. Review the split in Manage payments before matching it, or confirm a separate transfer.",
    [
      { text: "Cancel", style: "cancel", onPress: () => resolve(null) },
      ...(match ? [{ text: "Link existing", onPress: () => resolve(match.id) }] : []),
      { text: "Separate payment", onPress: () => resolve(undefined) },
    ], { cancelable: false });
  });
}
