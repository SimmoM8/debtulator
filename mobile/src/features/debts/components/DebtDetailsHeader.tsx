import { SymbolView } from "expo-symbols";
import { StyleSheet, Text, View } from "react-native";

import { formatMoney } from "@/src/features/currencies/utils/money";
import type { Debt } from "@/src/features/debts/model/Debt";
import {
  debtRelationshipLabel,
  displayDebtTitle,
} from "@/src/features/debts/utils/debtDisplay";
import { MemberAvatar } from "@/src/features/members/components/MemberAvatar";
import { componentTokens, spacing, textStyles, useAppTheme } from "@/src/theme";

type DebtDetailsHeaderProps = {
  debt: Debt;
  memberName: string;
  remaining: Debt["money"];
};

export function DebtDetailsHeader({ debt, memberName, remaining }: DebtDetailsHeaderProps) {
  const theme = useAppTheme();
  const directionIcon = debt.direction === "you_owe"
    ? { ios: "arrow.up.right", android: "arrow_upward" } as const
    : { ios: "arrow.down.left", android: "arrow_downward" } as const;

  return (
    <View style={styles.header}>
      <Text style={[styles.title, { color: theme.colors.onHeroBackground }]}>
        {displayDebtTitle(debt.title)}
      </Text>

      <Text style={[styles.amount, { color: theme.colors.onHeroBackground }]}>
        {formatMoney(remaining)}
      </Text>

      {remaining.amount !== debt.money.amount && (
        <Text style={{ ...textStyles.caption, color: theme.colors.onBrandMuted }}>
          Original amount {formatMoney(debt.money)}
        </Text>
      )}

      <View style={styles.relationship}>
        <MemberAvatar
          displayName={memberName}
          size={componentTokens.avatar.listSize}
          variant="onBrand"
        />
        <SymbolView
          name={directionIcon}
          tintColor={theme.colors.onBrandMuted}
          size={textStyles.body.fontSize}
        />
        <Text
          style={[styles.relationshipText, { color: theme.colors.onBrandMuted }]}
          numberOfLines={2}
        >
          {remaining.amount === "0" ? `Paid in full · ${memberName}` : debtRelationshipLabel(debt.direction, memberName)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: "center",
    width: "100%",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.sm,
  },
  title: {
    ...textStyles.headline,
    textAlign: "center",
  },
  amount: {
    ...textStyles.largeTitle,
    marginTop: spacing.md,
    textAlign: "center",
  },
  relationship: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  relationshipText: {
    ...textStyles.body,
    flexShrink: 1,
  },
});
