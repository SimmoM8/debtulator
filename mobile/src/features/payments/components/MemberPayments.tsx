import { Pressable, StyleSheet, Text, View } from "react-native";

import { BalanceSummaryCard } from "@/src/components/cards/BalanceSummaryCard";
import { useBaseCurrencyCode } from "@/src/features/currencies/hooks/useBaseCurrencyCode";
import { formatMoney, zeroMoney } from "@/src/features/currencies/utils/money";
import type { MemberLedgerData } from "@/src/features/payments/data/SqlitePaymentRepository";
import { openPayment } from "@/src/features/payments/operations/openPayment";
import { spacing, textStyles, useAppTheme } from "@/src/theme";

export function MemberPayments({ data }: { data: MemberLedgerData }) {
  const { colors } = useAppTheme();
  const base = useBaseCurrencyCode();
  const { member, ledger, enabled, payments } = data;
  const balances = [...ledger.net.values()];
  if (!balances.length) balances.push(zeroMoney(base));
  return (
    <View style={{ gap: spacing.md }}>
      {balances.map(net => {
        const currency = net.currencyCode;
        const count = [...ledger.remaining.values()].filter(b => b.currencyCode === currency && b.amount !== "0").length;
        return (
          <View key={currency} style={{ gap: spacing.sm }}>
            <BalanceSummaryCard memberName={member.displayName} netBalance={net} debtCount={count} />
            {payments.filter(p => p.money.currencyCode === currency && p.credit !== "0").map(p => (
              <Text key={p.id} style={{ ...textStyles.body, color: colors.onBrandMuted }}>
                {p.direction === "sent" ? "Your credit" : "Their credit"} · {formatMoney({ amount: p.credit, currencyCode: currency })}
              </Text>
            ))}
            {enabled && (
              <View style={styles.row}>
                {(["record", "settle"] as const).map(mode => mode === "settle" && net.amount === "0" ? null : (
                  <Pressable key={mode} accessibilityRole="button"
                    onPress={() => openPayment({ memberId: member.id, currency, mode })}
                    style={[styles.action, { borderColor: colors.onBrandMuted,
                      backgroundColor: mode === "record" ? colors.onHeroBackground : "transparent" }]}>
                    <Text style={{ ...textStyles.headline, color: mode === "record" ? colors.mainBackground : colors.onHeroBackground }}>
                      {mode === "record" ? "Record payment" : "Settle up"}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  action: { flexGrow: 1, borderRadius: 16, padding: spacing.md, borderWidth: 1, alignItems: "center" },
});
