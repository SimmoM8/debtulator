import { Pressable, StyleSheet, Text, View } from "react-native";

import type { DebtDetails } from "@/src/features/debts/model/DebtDetails";
import { openManagePayments, openPayment } from "@/src/features/payments/operations/openPayment";
import { componentTokens, spacing, textStyles, useAppTheme } from "@/src/theme";

export function DebtPaymentActions({ details }: { details: DebtDetails }) {
  const { colors } = useAppTheme();
  const { debt, remaining } = details;
  const settled = remaining.amount === "0";

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        onPress={() => settled ? openManagePayments({ debtId: debt.id }) : openPayment({ debtId: debt.id, mode: "record" })}
        style={({ pressed }) => [styles.action, {
          backgroundColor: colors.onHeroBackground, opacity: pressed ? 0.75 : 1,
        }]}
      >
        <Text style={{ ...textStyles.headline, color: colors.mainBackground }}>
          {settled ? "Manage payments" : "Record payment"}
        </Text>
      </Pressable>
      {!settled && (
        <Pressable
          accessibilityRole="button"
          onPress={() => openPayment({ debtId: debt.id, mode: "settle" })}
          style={({ pressed }) => [styles.action, {
            flex: 0, borderColor: colors.onBrandMuted, borderWidth: 1, opacity: pressed ? 0.75 : 1,
          }]}
        >
          <Text style={{ ...textStyles.headline, color: colors.onHeroBackground }}>Settle</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, marginTop: spacing.md },
  action: {
    flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.lg,
    minHeight: componentTokens.button.height, borderRadius: componentTokens.button.radius,
  },
});
