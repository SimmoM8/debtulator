import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { createMoney, formatMoney } from "@/src/features/currencies/utils/money";
import { displayDebtTitle } from "@/src/features/debts/utils/debtDisplay";
import type { PaymentEditorState } from "@/src/features/payments/hooks/usePaymentEditor";
import type { Method } from "@/src/features/payments/model/distribution";
import { spacing, textStyles, useAppTheme } from "@/src/theme";

const methods: [Method, string][] = [
  ["automatic", "Automatic"], ["priority", "Prioritise"], ["proportional", "Proportional"], ["custom", "Custom"],
];

export function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useAppTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
      style={[styles.chip, { backgroundColor: selected ? colors.controlTint : colors.controlSurface }]}>
      <Text style={{ ...textStyles.body, color: selected ? colors.appBackground : colors.text }}>{label}</Text>
    </Pressable>
  );
}

export function DistributionFields({ draft, result, update, changeMethod }: PaymentEditorState) {
  const { colors } = useAppTheme();
  const [choosing, setChoosing] = useState(false);
  const { plan, currency, overflow, direction } = draft;
  const { debts, split, preview } = result;
  const format = (amount: string) => formatMoney(createMoney(amount, currency.code));
  const parts = new Map(preview?.allocations.map(a => [a.debtId, a]));
  const priority = (id: string) => update({ plan: { method: "priority", priority: id } });
  const excluded = plan.excluded ?? [];

  return (
    <View style={{ gap: spacing.sm }}>
      {!!debts.length && (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: choosing }}
          onPress={() => setChoosing(!choosing)} style={styles.method}>
          <Text style={{ ...textStyles.headline, color: colors.text }}>Apply to</Text>
          <Text style={{ ...textStyles.body, color: colors.controlTint }}>
            {methods.find(([key]) => key === plan.method)?.[1]} {choosing ? "▴" : "▾"}
          </Text>
        </Pressable>
      )}
      {choosing && (
        <View style={styles.choices}>
          {methods.map(([key, label]) => <Choice key={key} label={label} selected={plan.method === key}
            onPress={() => { changeMethod(key); setChoosing(false); }} />)}
        </View>
      )}
      {debts.map(debt => {
        const name = displayDebtTitle(debt.title);
        const part = parts.get(debt.id);
        const selected = plan.method === "priority" ? plan.priority === debt.id : !excluded.includes(debt.id);
        const exact = split?.exact === debt.id && part?.amount !== split.money.amount;
        const selectable = plan.method === "priority" || plan.method === "proportional";
        return (
          <View key={debt.id} style={[styles.row, { backgroundColor: colors.controlSurface }]}>
            <Pressable disabled={!selectable && !exact} style={{ flex: 1 }} accessibilityRole="button"
              accessibilityState={{ selected: selectable && selected }}
              onPress={() => plan.method === "proportional"
                ? update({ plan: { ...plan, excluded: selected ? [...excluded, debt.id] : excluded.filter(id => id !== debt.id) } })
                : priority(debt.id)}>
              <Text numberOfLines={1} style={{ ...textStyles.headline, color: colors.text }}>
                {selectable && selected ? "✓ " : ""}{name}
              </Text>
              <Text style={{ ...textStyles.caption, color: colors.secondaryText }}>
                {format(part?.remaining ?? debt.remaining!.amount)} remaining
              </Text>
            </Pressable>
            {plan.method === "custom" ? (
              <TextInput accessibilityLabel={`Amount for ${name}`} inputMode="decimal" selectTextOnFocus
                placeholder="0" value={plan.custom?.[debt.id] ?? ""}
                onChangeText={value => update({ plan: { ...plan, custom: { ...plan.custom, [debt.id]: value } } })}
                style={[styles.input, { color: colors.text, backgroundColor: colors.appBackground }]} />
            ) : <Text style={{ ...textStyles.body, color: colors.text }}>{format(part?.amount ?? "0")}</Text>}
            {exact && <Pressable accessibilityRole="button" onPress={() => priority(debt.id)}>
              <Text style={{ color: colors.controlTint }}>Exact match</Text>
            </Pressable>}
          </View>
        );
      })}
      {split && split.excess !== "0" && (
        <>
          <Text style={{ ...textStyles.headline, color: colors.text }}>{format(split.excess)} unallocated</Text>
          <View style={styles.choices}>
            <Choice label="Keep as credit" selected={overflow === "credit"} onPress={() => update({ overflow: "credit" })} />
            <Choice label={direction === "sent" ? "They owe me" : "I owe them"} selected={overflow === "reverse"}
              onPress={() => update({ overflow: "reverse" })} />
          </View>
          <Text style={{ ...textStyles.caption, color: colors.secondaryText }}>
            {overflow === "reverse" ? "Creates a private debt in the opposite direction." : "Credit stays separate from future payments."}
            {" "}You can also adjust the amount above.
          </Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  method: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 34 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: 14 },
  chip: { paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: 20, minHeight: 38 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  input: { ...textStyles.body, minWidth: 84, textAlign: "right", padding: spacing.sm, borderRadius: 10 },
});
