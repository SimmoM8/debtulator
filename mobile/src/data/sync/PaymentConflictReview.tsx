import { useEffect, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";

import type { BackendClient } from "@/src/data/backend/BackendClient";
import { openDatabase } from "@/src/data/sqlite/openDatabase";
import { spacing, useAppTheme } from "@/src/theme";

import { BackendSyncGateway } from "./BackendSyncGateway";
import { type PaymentConflict, resolvePaymentConflict, reviewPaymentConflict } from "./paymentConflict";

type Props = {
  owner: string; id: string; backend: BackendClient; onResolved: () => Promise<void>;
};

function message(error: unknown) {
  return error instanceof Error ? error.message : "Could not verify these payments. Try again.";
}

export function PaymentConflictReview({ owner, id, backend, onResolved }: Props) {
  const { colors } = useAppTheme();
  const [review, setReview] = useState<PaymentConflict>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const label = { color: colors.text };
  const button = { backgroundColor: colors.controlSurface, borderRadius: 12, padding: spacing.md };

  useEffect(() => {
    let active = true;
    openDatabase().then(db => reviewPaymentConflict(db, new BackendSyncGateway(backend), owner, id))
      .then(data => { if (active) setReview(data); })
      .catch(reason => { if (active) setError(message(reason)); });
    return () => { active = false; };
  }, [backend, owner, id, attempt]);

  async function resolve(action: "restore" | "retry") {
    if (!review || busy) return;
    setBusy(true);
    try {
      await resolvePaymentConflict(await openDatabase(), new BackendSyncGateway(backend), review, action);
      await onResolved();
    } catch (reason) {
      setError(message(reason));
      setBusy(false);
    }
  }

  function confirm(action: "restore" | "retry") {
    const restore = action === "restore";
    Alert.alert(restore ? "Use server records?" : "Send this split?",
      restore
        ? "The unsent changes shown here will be set aside on this device. After sync, check the saved details and re-enter any real transfer that’s missing."
        : "This sends the same amounts against the updated balances. Shared lines may request approval. Check that you haven’t recorded this transfer twice.",
      [{ text: "Cancel", style: "cancel" },
        { text: restore ? "Set aside" : "Send", onPress: () => { void resolve(action); } }]);
  }

  if (error) return (
    <Pressable accessibilityRole="button" style={button} onPress={() => {
      setReview(undefined); setError(undefined); setAttempt(value => value + 1);
    }}>
      <Text style={label}>{error} Tap to reload.</Text>
    </Pressable>
  );
  if (!review || review.owner !== owner || review.id !== id) return <Text style={label}>Checking balances…</Text>;
  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={[label, { fontWeight: "700" }]}>On this device · {review.count} unsent {review.count === 1 ? "change" : "changes"}</Text>
      <Text selectable style={label}>{review.summary}</Text>
      <Text style={[label, { fontWeight: "700" }]}>On the server</Text>
      <Text selectable style={label}>{review.server}</Text>
      {review.retry ? <>
        <Text style={label}>With your split applied{"\n"}{review.retry.summary}</Text>
        <Pressable accessibilityRole="button" style={button} disabled={busy} onPress={() => confirm("retry")}>
          <Text style={label}>Send reviewed split</Text>
        </Pressable>
      </> : <Text style={label}>Review these changes again in the payment or debt form after restoring.</Text>}
      <Pressable accessibilityRole="button" style={button} disabled={busy} onPress={() => confirm("restore")}>
        <Text style={label}>Set aside changes and use server records</Text>
      </Pressable>
    </View>
  );
}
