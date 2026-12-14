import { router, Stack, useLocalSearchParams } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { toolbarIcons } from "@/src/components/navigation/toolbarIcons";
import { formatMoney } from "@/src/features/currencies/utils/money";
import { usePayments } from "@/src/features/payments/hooks/usePaymentData";
import { openPayment } from "@/src/features/payments/operations/openPayment";
import { formatDate, parseDateOnly } from "@/src/lib/dates";
import { spacing, textStyles, useAppTheme } from "@/src/theme";

export function ManagePaymentsScreen() {
  const { debtId, memberId } = useLocalSearchParams<{ debtId?: string; memberId?: string }>();
  const { colors } = useAppTheme();
  const { data: rows, error } = usePayments({ debtId, memberId });
  const message = error ?? (!rows ? "Loading payments…" : rows.length
    ? "Select a payment to edit its full split or delete it." : "No payments yet.");

  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon={toolbarIcons.close} accessibilityLabel="Close payments" onPress={() => router.back()} />
      </Stack.Toolbar>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={{ ...textStyles.body, color: colors.secondaryText }}>{message}</Text>
        {rows?.map(payment => (
          <Pressable
            accessibilityRole="button"
            key={payment.id}
            onPress={() => openPayment({ debtId, memberId, mode: "edit", paymentId: payment.id })}
            style={({ pressed }) => [styles.row, { backgroundColor: colors.controlSurface, opacity: pressed ? 0.7 : 1 }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ ...textStyles.headline, color: colors.text }}>
                {payment.direction === "sent" ? "Paid" : "Received"} {formatMoney(payment.money)}
              </Text>
              <Text style={{ ...textStyles.caption, color: colors.secondaryText }}>
                {formatDate(parseDateOnly(payment.paidOn)!)}
              </Text>
              {!!payment.note && <Text numberOfLines={2} style={{ color: colors.text }}>{payment.note}</Text>}
            </View>
            <Text style={{ ...textStyles.body, color: colors.controlTint }}>Edit</Text>
          </Pressable>
        ))}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.lg, borderRadius: 18 },
});
