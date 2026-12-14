import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { toolbarIcons } from "@/src/components/navigation/toolbarIcons";
import { formatMoney } from "@/src/features/currencies/utils/money";
import { displayDebtTitle } from "@/src/features/debts/utils/debtDisplay";
import { Choice, DistributionFields } from "@/src/features/payments/components/DistributionFields";
import { PaymentDate } from "@/src/features/payments/components/PaymentDate";
import { PaymentReview } from "@/src/features/payments/components/PaymentReview";
import type { PaymentChange } from "@/src/features/payments/data/paymentMutations";
import { usePaymentForm } from "@/src/features/payments/hooks/usePaymentData";
import { usePaymentEditor } from "@/src/features/payments/hooks/usePaymentEditor";
import { usePaymentMutation } from "@/src/features/payments/hooks/usePaymentMutation";
import type { PaymentFormData, PaymentRoute } from "@/src/features/payments/operations/loadPaymentForm";
import { parseDateOnly, toDateString } from "@/src/lib/dates";
import { spacing, textStyles, useAppTheme } from "@/src/theme";

export function PaymentScreen() {
  const route = useLocalSearchParams<PaymentRoute>();
  const { colors } = useAppTheme();
  const { data, error } = usePaymentForm(route);
  return data ? <PaymentEditor form={data} /> :
    <Text style={{ color: colors.text, padding: spacing.lg }}>{error ?? "Loading payment…"}</Text>;
}

function PaymentEditor({ form }: { form: PaymentFormData }) {
  const { debt, member, payment, mode } = form;
  const { colors } = useAppTheme();
  const editor = usePaymentEditor(form);
  const { draft, result, update } = editor;
  const { commit, busy } = usePaymentMutation(form);
  const [review, setReview] = useState<"save" | "delete" | null>(null);
  const [showNote, setShowNote] = useState(!!payment?.note);
  const [currencies, showCurrencies] = useState(false);
  const input = useRef<TextInput>(null);
  const title = payment ? "Edit payment" : mode === "settle" ? "Settle up" : "Record payment";
  const label = draft.direction === "sent" ? `You paid ${member.displayName}` : `${member.displayName} paid you`;
  const field = [styles.field, { backgroundColor: colors.controlSurface, color: colors.text }];
  const flexible = !payment && !debt && mode !== "settle";

  useFocusEffect(useCallback(() => {
    if (review) return;
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [review]));

  async function save(change: PaymentChange) {
    try {
      await commit(change);
      router.back();
    } catch (error) {
      Alert.alert("Payment wasn’t saved", error instanceof Error ? error.message : "Try again.");
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: review ? "Review payment" : title }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon={review ? toolbarIcons.back : toolbarIcons.close}
          accessibilityLabel={review ? "Back to payment" : "Cancel payment"} disabled={busy}
          onPress={() => review ? setReview(null) : router.back()} />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        {!review && (Platform.OS === "ios" ? (
          <Stack.Toolbar.Button accessibilityLabel="Review payment" disabled={!result.preview} onPress={() => setReview("save")}>
            Review
          </Stack.Toolbar.Button>
        ) : (
          <Stack.Toolbar.Button icon={toolbarIcons.check} accessibilityLabel="Review payment"
            disabled={!result.preview} onPress={() => setReview("save")} />
        ))}
      </Stack.Toolbar>
      {review ? <PaymentReview form={form} result={result} removing={review === "delete"} busy={busy} save={save} /> : (
        <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag" contentContainerStyle={styles.content}>
          <Text numberOfLines={1} style={{ ...textStyles.headline, color: colors.text }}>{label}</Text>
          {flexible ? (
            <View style={styles.row}>
              {(["sent", "received"] as const).map(direction => (
                <Choice key={direction} label={direction === "sent" ? "I paid" : "I received"}
                  selected={draft.direction === direction}
                  onPress={() => update({ direction, plan: { method: "automatic" } })} />
              ))}
            </View>
          ) : debt && !payment && (
            <Text numberOfLines={1} style={{ ...textStyles.body, color: colors.secondaryText }}>
              {displayDebtTitle(debt.title)} · {formatMoney(form.ledger.remaining.get(debt.id)!)} outstanding
            </Text>
          )}
          <View style={[styles.row, ...field]}>
            <TextInput ref={input} accessibilityLabel="Payment amount" inputMode="decimal" selectTextOnFocus
              value={draft.amount} onChangeText={amount => update({ amount })} placeholder="0"
              placeholderTextColor={colors.secondaryText} style={{ flex: 1, fontSize: 28, fontWeight: "600", color: colors.text }} />
            <Pressable disabled={!flexible} onPress={() => showCurrencies(!currencies)} accessibilityRole="button">
              <Text style={{ ...textStyles.headline, color: colors.controlTint }}>{draft.currency.code}{flexible ? " ▾" : ""}</Text>
            </Pressable>
          </View>
          {currencies && <View style={styles.row}>{form.currencies.map(currency => (
            <Choice key={currency.code} selected={draft.currency.code === currency.code} label={currency.code}
              onPress={() => { update({ currency, plan: { method: "automatic" } }); showCurrencies(false); }} />
          ))}</View>}
          {!!result.error && <Text style={{ color: colors.danger }}>{result.error}</Text>}
          <View style={[styles.row, { justifyContent: "space-between" }]}>
            <PaymentDate date={parseDateOnly(draft.paidOn)!} onChange={date => update({ paidOn: toDateString(date) })} />
            {!showNote && <Pressable accessibilityRole="button" onPress={() => setShowNote(true)}>
              <Text style={{ ...textStyles.body, color: colors.controlTint }}>+ Private note</Text>
            </Pressable>}
          </View>
          {showNote && <TextInput accessibilityLabel="Private note" value={draft.note} onChangeText={note => update({ note })}
            placeholder="Private note (optional)" placeholderTextColor={colors.secondaryText} style={field} />}
          <DistributionFields {...editor} />
          {payment && (
            <Pressable accessibilityRole="button" onPress={() => setReview("delete")} style={styles.remove}>
              <Text style={{ ...textStyles.body, color: colors.danger }}>Delete payment</Text>
            </Pressable>
          )}
        </ScrollView>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.sm, paddingBottom: 52 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  field: { ...textStyles.body, padding: spacing.md, borderRadius: 14 },
  remove: { alignItems: "center", paddingVertical: spacing.sm },
});
