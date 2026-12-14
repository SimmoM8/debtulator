import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { BackendClient } from "@/src/data/backend/BackendClient";
import { emitDataChanged } from "@/src/data/sqlite/dataChanges";
import { openDatabase } from "@/src/data/sqlite/openDatabase";
import { SqliteDebtRepository } from "@/src/features/debts/data/SqliteDebtRepository";
import { syncPayloadToDebt } from "@/src/features/debts/utils/debtMapper";
import { spacing, useAppTheme } from "@/src/theme";

import { BackendSyncGateway } from "./BackendSyncGateway";
import { PaymentConflictReview } from "./PaymentConflictReview";
import { dismissRecovery, isPaymentChange, recoveryNotes } from "./paymentRecoveryQueue";
import { SqliteSyncStore } from "./SqliteSyncStore";
import {
  canReviewDebtConflict,
  canWithdrawDebtDeletion,
  describeDebtValues,
  findServerDebt,
} from "./syncConflictResolution";
import type { SyncBootstrapItem, SyncMutation } from "./syncTypes";

type Props = {
  ownerUserId: string;
  backend: BackendClient | null;
  error: string | null;
  revision: number;
  onRetry: () => Promise<void>;
};

type QueueState = {
  pending: number;
  failedPending: number;
  blocked: SyncMutation[];
  notes: Awaited<ReturnType<typeof recoveryNotes>>;
};

const EMPTY_QUEUE: QueueState = { pending: 0, failedPending: 0, blocked: [], notes: [] };

function canCompare(mutation: SyncMutation) {
  return canReviewDebtConflict(mutation) || canWithdrawDebtDeletion(mutation);
}

export function SyncStatusPanel({ ownerUserId, backend, error, revision, onRetry }: Props) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const [queue, setQueue] = useState<QueueState>(EMPTY_QUEUE);
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<SyncMutation | null>(null);
  const [serverDebt, setServerDebt] = useState<SyncBootstrapItem | null>(null);
  const [loadingReview, setLoadingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const db = await openDatabase();
    const [counts, blocked, notes] = await Promise.all([
      db.getFirstAsync<{ pending: number; failed_pending: number }>(
        `SELECT
           COUNT(*) AS pending,
           COALESCE(SUM(CASE WHEN attempt_count > 0 THEN 1 ELSE 0 END), 0) AS failed_pending
         FROM sync_outbox WHERE owner_user_id = ? AND status = 'pending'`,
        [ownerUserId],
      ),
      new SqliteSyncStore(db).getBlockingFailures(ownerUserId),
      recoveryNotes(db, ownerUserId),
    ]);
    setQueue({
      pending: counts?.pending ?? 0,
      failedPending: counts?.failed_pending ?? 0,
      blocked, notes,
    });
  }, [ownerUserId]);

  useEffect(() => {
    const refreshTimer = setTimeout(() => {
      void refresh().catch((failure: unknown) => {
        console.warn("Could not read the local sync queue", failure);
      });
    }, 0);

    return () => clearTimeout(refreshTimer);
  }, [refresh, revision]);

  async function review(mutation: SyncMutation) {
    setSelected(mutation);
    setServerDebt(null);
    setReviewError(null);
    if (!backend || !canCompare(mutation)) return;

    setLoadingReview(true);
    try {
      const remote = await findServerDebt(new BackendSyncGateway(backend), mutation.entityId);
      if (!remote || remote.payload.ownerUserId !== ownerUserId) {
        setReviewError("The server record is unavailable. Your local change is preserved; do not retry it automatically.");
        return;
      }
      setServerDebt(remote);
    } catch {
      setReviewError("Could not load the server version. Check your connection and review again.");
    } finally {
      setLoadingReview(false);
    }
  }

  async function resolveReviewedChange() {
    if (!selected || !serverDebt || !backend || !canCompare(selected)) return;

    setLoadingReview(true);
    try {
      // Re-read immediately before enabling the retry. A concurrent server edit
      // invalidates the review; the backend still enforces optimistic concurrency.
      const current = await findServerDebt(new BackendSyncGateway(backend), selected.entityId);
      if (!current || current.version !== serverDebt.version ||
          JSON.stringify(current.payload) !== JSON.stringify(serverDebt.payload)) {
        setReviewError("The server debt changed during review. Compare both versions again before deciding.");
        setServerDebt(null);
        return;
      }
      const db = await openDatabase();
      const resolution = { applied: false };
      await db.withExclusiveTransactionAsync(async (tx) => {
        const store = new SqliteSyncStore(tx);
        if (canWithdrawDebtDeletion(selected)) {
          const debt = syncPayloadToDebt(current.payload);
          if (debt.id !== selected.entityId || debt.ownerUserId !== ownerUserId ||
              debt.version !== current.version) return;
          resolution.applied = await store.withdrawStaleDeletion(ownerUserId, debt.id, selected.id);
          if (resolution.applied) await new SqliteDebtRepository(tx).save(debt);
          return;
        }
        resolution.applied = await store.requeueReviewedDebtConflict(
          ownerUserId,
          selected.id,
          current.version,
        );
      });
      if (!resolution.applied) {
        setReviewError("This change is no longer eligible for retry. Refresh and review the latest state.");
        return;
      }
      if (canWithdrawDebtDeletion(selected)) emitDataChanged("debts");
      setSelected(null);
      await onRetry();
      await refresh();
    } catch {
      setReviewError("Could not retry the reviewed change. It remains saved locally.");
    } finally {
      setLoadingReview(false);
    }
  }

  function confirmResolution() {
    if (selected && canWithdrawDebtDeletion(selected)) {
      Alert.alert(
        "Keep the updated debt?",
        "This cancels your unsent deletion and restores the server version shown here. You can review it again before deleting.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Keep debt", onPress: () => { void resolveReviewedChange(); } },
        ],
      );
      return;
    }
    Alert.alert(
      "Use your local debt values?",
      "This will propose your local amount and details against the latest server version. It can replace a newer server edit in your private ledger. Linked members must still accept the new proposal. Continue only after comparing both versions.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Use my values", onPress: () => { void resolveReviewedChange(); } },
      ],
    );
  }

  const blockedCount = queue.blocked.length;
  const show = queue.notes.length > 0 || error !== null || queue.pending > 0 || blockedCount > 0;
  if (!show) return null;

  const status = blockedCount > 0
    ? `${blockedCount} ${blockedCount === 1 ? "change needs" : "changes need"} review`
    : error
      ? "Sync failed — changes may not be shared"
      : queue.notes.length ? "Payment changes set aside"
      : `${queue.pending} change${queue.pending === 1 ? "" : "s"} not yet synced`;

  return (
    <View style={[styles.container, { bottom: insets.bottom + 70 }]} pointerEvents="box-none">
      {expanded ? (
        <View style={[styles.details, { backgroundColor: theme.colors.surfaceContainer, borderColor: theme.colors.outline }]}>
          <ScrollView key={selected?.id ?? "status"} style={styles.scroll} contentContainerStyle={styles.scrollContent}>
            {selected && backend && isPaymentChange(selected) ? (
              <PaymentConflictReview owner={ownerUserId} id={selected.id} backend={backend}
                onResolved={async () => { setSelected(null); await onRetry(); await refresh(); }} />
            ) : selected ? (
              <View style={[styles.review, { borderColor: theme.colors.outline }]}>
                <Text style={[styles.itemTitle, { color: theme.colors.text }]}>Saved locally (not sent)</Text>
                <Text selectable style={{ color: theme.colors.text }}>
                  {selected.entityType === "debt" && selected.payloadJson
                    ? describeSavedDebt(selected.payloadJson)
                    : canWithdrawDebtDeletion(selected)
                      ? "You deleted this debt, but its details changed on another device."
                      : selected.lastError ?? "This change requires attention."}
                </Text>
                {loadingReview ? <Text style={{ color: theme.colors.secondaryText }}>Checking server version…</Text> : null}
                {serverDebt ? (
                  <>
                    <Text style={[styles.itemTitle, { color: theme.colors.text }]}>Currently on server</Text>
                    <Text selectable style={{ color: theme.colors.text }}>
                      {describeDebtValues(serverDebt.payload)}
                    </Text>
                  </>
                ) : null}
                {reviewError ? <Text style={{ color: theme.colors.text }}>{reviewError}</Text> : null}
                {serverDebt && canCompare(selected) && !loadingReview ? (
                  <Pressable accessibilityRole="button" onPress={confirmResolution} style={styles.item}>
                    <Text style={{ color: theme.colors.text }}>{canWithdrawDebtDeletion(selected) ? "Keep updated debt and cancel deletion" : "Use my local values after review"}</Text>
                  </Pressable>
                ) : null}
                {!serverDebt && canCompare(selected) && !loadingReview ? (
                  <Pressable accessibilityRole="button" onPress={() => { void review(selected); }} style={styles.item}>
                    <Text style={{ color: theme.colors.text }}>Reload server version</Text>
                  </Pressable>
                ) : null}
                <Text style={{ color: theme.colors.secondaryText }}>
                  Other conflicts and rejected changes stay preserved for manual correction. Nothing is discarded automatically.
                </Text>
              </View>
            ) : (
              <>
                <Text style={[styles.heading, { color: theme.colors.text }]}>Sync status</Text>
                <Text style={{ color: theme.colors.secondaryText }}>
                  Unsent changes are stored on this device. Keep the app and its data until sync finishes.
                </Text>
                {error && !blockedCount ? <Text style={[styles.note, { color: theme.colors.text }]}>{error}</Text> : null}
                {queue.failedPending > 0 ? (
                  <Text style={{ color: theme.colors.text }}>
                    {queue.failedPending} queued change(s) had a failed attempt and will retry.
                  </Text>
                ) : null}
                {queue.notes.map(note => (
                  <View key={note.id} style={styles.item}>
                    <Text style={[styles.itemTitle, { color: theme.colors.text }]}>
                      {note.restored ? "Set aside · check before re-entering" : "Restoring balances · finish sync before editing these records"}
                    </Text>
                    <Text selectable style={{ color: theme.colors.text }}>{note.summary}</Text>
                    {note.restored ? <Pressable accessibilityRole="button" onPress={async () => {
                      await dismissRecovery(await openDatabase(), ownerUserId, note.id);
                      await refresh();
                    }}><Text style={{ color: theme.colors.text }}>Dismiss saved details</Text></Pressable> : null}
                  </View>
                ))}
                {queue.blocked.map((item) => (
                  <Pressable key={item.id} accessibilityRole="button" style={styles.item} onPress={() => { void review(item); }}>
                    <Text style={[styles.itemTitle, { color: theme.colors.text }]}>
                      {item.entityType === "payment" ? "Payment" : item.entityType === "debt" ? "Debt" : "Member"} · {item.status}
                    </Text>
                    <Text style={{ color: theme.colors.secondaryText }}>
                      {item.lastError ?? "The server could not accept this change."}
                    </Text>
                    <Text style={{ color: theme.colors.text }}>Review saved change</Text>
                  </Pressable>
                ))}
              </>
            )}
          </ScrollView>
        </View>
      ) : null}
      <View style={[styles.banner, { backgroundColor: theme.colors.surfaceContainer, borderColor: theme.colors.outline }]}>
        <Text accessibilityRole="alert" style={[styles.bannerText, { color: theme.colors.text }]}>{status}</Text>
        <Pressable accessibilityRole="button" onPress={() => { setExpanded(!expanded); setSelected(null); }}>
          <Text style={{ color: theme.colors.text }}>{expanded ? "Close" : "Review"}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => { if (selected) setSelected(null); else void onRetry(); }}>
          <Text style={{ color: theme.colors.text }}>{selected ? "Back" : "Retry"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function describeSavedDebt(payloadJson: string): string {
  try {
    const payload = JSON.parse(payloadJson) as unknown;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return "The saved change cannot be displayed. It has not been discarded.";
    }
    return describeDebtValues(payload as Record<string, unknown>);
  } catch {
    return "The saved change cannot be displayed. It has not been discarded.";
  }
}

const styles = StyleSheet.create({
  container: { position: "absolute", left: spacing.sm, right: spacing.sm, zIndex: 100 },
  banner: { borderWidth: 1, borderRadius: 12, padding: spacing.md, flexDirection: "row", alignItems: "center", gap: spacing.md },
  bannerText: { flex: 1, fontWeight: "600" },
  details: { borderWidth: 1, borderRadius: 12, marginBottom: spacing.sm, maxHeight: 360 },
  scroll: { flexGrow: 0 },
  scrollContent: { padding: spacing.md, gap: spacing.md },
  heading: { fontSize: 18, fontWeight: "700" },
  note: { fontWeight: "600" },
  item: { padding: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, gap: spacing.xs },
  itemTitle: { fontWeight: "700" },
  review: { borderTopWidth: 1, paddingTop: spacing.md, gap: spacing.md },
});
