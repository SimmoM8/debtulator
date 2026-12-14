import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { createMoney, formatMoney } from "@/src/features/currencies/utils/money";
import { displayDebtTitle } from "@/src/features/debts/utils/debtDisplay";
import type { PaymentChange } from "@/src/features/payments/data/paymentMutations";
import type { PaymentEditorState } from "@/src/features/payments/hooks/usePaymentEditor";
import { disclosure } from "@/src/features/payments/model/sharing";
import type { PaymentFormData } from "@/src/features/payments/operations/loadPaymentForm";
import { formatDate, parseDateOnly } from "@/src/lib/dates";
import { spacing, textStyles, useAppTheme } from "@/src/theme";

import { Choice } from "./DistributionFields";

type Props = {
  form: PaymentFormData;
  result: PaymentEditorState["result"];
  removing: boolean;
  busy: boolean;
  save: (change: PaymentChange) => void;
};

export function PaymentReview({ form, result, removing, busy, save }: Props) {
  const { colors } = useAppTheme();
  const [distinct, setDistinct] = useState(false);
  const { payment, member, ledger } = form;
  const transfer = removing ? payment : result.preview;
  if (!transfer) return null;
  const parts = new Map((removing ? [] : result.preview?.allocations ?? []).map(a => [a.debtId, a]));
  const ids = new Set([...parts.keys(), ...(payment?.allocations ?? []).map(a => a.debtId)]);
  const { shared, outside, sharedIds } = disclosure(ledger, transfer, !!member.linkedUserId);
  const format = (amount: string) => formatMoney(createMoney(amount, transfer.money.currencyCode));
  const duplicate = !removing && result.duplicate;
  const heading = { ...textStyles.headline, color: colors.text };
  const body = { ...textStyles.body, color: colors.secondaryText };
  const disabled = busy || (!!duplicate && !distinct);

  function confirm() {
    if (removing && payment) save({ action: "delete", before: payment });
    else if (result.preview) save({ action: "save", before: payment, preview: result.preview });
  }

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: 52 }}>
      <Text style={heading}>{transfer.direction === "sent" ? "You paid " + member.displayName : member.displayName + " paid you"}
        {" "}{formatMoney(transfer.money)}</Text>
      <Text style={body}>{formatDate(parseDateOnly(transfer.paidOn)!)} · No money will move.</Text>
      {removing && <Text style={heading}>Delete this entire payment and reopen affected debts?</Text>}
      {[...ids].map(id => {
        const part = parts.get(id);
        const debt = ledger.eligible.get(id)!;
        return (
          <View key={id} style={{ backgroundColor: colors.controlSurface, borderRadius: 14, padding: spacing.md }}>
            <Text style={heading}>{displayDebtTitle(debt.title)} · {sharedIds.has(id) ? "Shared" : "Private"}</Text>
            <Text style={body}>{format(part?.amount ?? "0")} applied · {format(part?.remaining ?? ledger.remaining.get(id)!.amount)} remaining</Text>
          </View>
        );
      })}
      {payment && payment.credit !== "0" && (removing || payment.credit !== transfer.credit) &&
        <Text style={body}>Remove the previous credit of {format(payment.credit)}.</Text>}
      {payment?.reverse && (removing || !transfer.reverse) &&
        <Text style={body}>Remove the reverse debt of {format(payment.reverse.amount)}.</Text>}
      {!removing && transfer.credit !== "0" && <Text style={heading}>Keep {format(transfer.credit)} as private credit</Text>}
      {!removing && transfer.reverse && <Text style={heading}>Private reverse debt · {format(transfer.reverse.amount)}</Text>}
      <Text style={heading}>What {member.displayName} will see</Text>
      <Text style={body}>
        {member.linkedUserId && (removing || (!sharedIds.size && payment))
          ? "Pending proposals are withdrawn. Any previously agreed split requires approval for removal."
          : !sharedIds.size ? "Only your ledger changes."
          : `One request for ${formatMoney(shared)} across the shared debts above.` +
            (outside.amount === "0" ? "" : ` The full transfer of ${formatMoney(transfer.money)} and ${formatMoney(outside)} outside this request are visible.`)}
        {" "}Private debt details and notes stay private.
      </Text>
      {duplicate && <>
        <Text style={heading}>Possible duplicate</Text>
        <Text style={body}>A similar payment is already recorded. Go back to check it, or confirm these were separate transfers.</Text>
        <Choice selected={distinct} label="This was a separate payment" onPress={() => setDistinct(!distinct)} />
      </>}
      <Pressable disabled={disabled} accessibilityRole="button" onPress={confirm}
        style={{ padding: spacing.md, borderRadius: 22, alignItems: "center", opacity: disabled ? 0.45 : 1,
          backgroundColor: removing ? colors.danger : colors.controlTint }}>
        <Text style={{ ...heading, color: colors.appBackground }}>
          {busy ? "Saving…" : removing ? "Delete payment" : payment ? "Save correction" : "Record payment"}
        </Text>
      </Pressable>
    </ScrollView>
  );
}
