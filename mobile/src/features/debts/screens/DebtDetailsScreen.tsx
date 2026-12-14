import { router, Stack, useLocalSearchParams } from "expo-router";
import { Alert, StyleSheet, Text, View } from "react-native";

import { SolidScreen } from "@/src/components/layout";
import {
  GroupedList,
  GroupedListRow,
  GroupedListSection,
} from "@/src/components/lists/GroupedList";
import { toolbarIcons } from "@/src/components/navigation/toolbarIcons";
import { ListState } from "@/src/components/states/ListState";
import { DebtDetailsHeader } from "@/src/features/debts/components/DebtDetailsHeader";
import { useDebtDetails } from "@/src/features/debts/hooks/useDebtDetails";
import { useDebtMutation } from "@/src/features/debts/hooks/useDebtMutation";
import { hasApprovedMember } from "@/src/features/debts/model/debtEdit";
import { openEditDebt } from "@/src/features/debts/operations/openEditDebt";
import type { DebtDetails } from "@/src/features/debts/model/DebtDetails";
import {
  debtAgreementDescription,
  debtAgreementLabel,
  debtDueDateLabel,
  debtTimestampLabel,
  displayDebtTitle,
} from "@/src/features/debts/utils/debtDisplay";
import { DebtPaymentActions } from "@/src/features/payments/components/DebtPaymentActions";
import { openManagePayments } from "@/src/features/payments/operations/openPayment";
import { spacing, textStyles, useAppTheme } from "@/src/theme";

export function DebtDetailsScreen() {
  const params = useLocalSearchParams<{ debtId?: string }>();
  const debtId = typeof params.debtId === "string" ? params.debtId : null;
  const { state, refresh } = useDebtDetails(debtId);
  const { commit, isSaving } = useDebtMutation();

  function confirmDelete({ debt, memberName }: DebtDetails) {
    const effect = hasApprovedMember(debt)
      ? `If still linked, ${memberName} will receive a cancellation request. Their debt stays until they accept.`
      : debt.agreementStatus === "pending"
        ? "The pending request will be withdrawn."
        : "This removes the debt from your ledger.";
    Alert.alert(
      `Delete “${displayDebtTitle(debt.title)}”?`,
      `${effect} No payment will be recorded.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete", style: "destructive",
          onPress: async () => {
            try {
              if (!await commit({ action: "delete", before: debt })) return;
              if (router.canGoBack()) router.back();
              else router.replace("/(main)/(tabs)/debts");
            } catch (error) {
              Alert.alert("Couldn’t delete debt",
                error instanceof Error ? error.message : "Try again.");
            }
          },
        },
      ],
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: state.status === "ready" ? displayDebtTitle(state.details.debt.title) : "Debt",
        }}
      />

      {state.status === "ready" && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Menu icon={toolbarIcons.ellipsis}>
            <Stack.Toolbar.MenuAction
              disabled={isSaving}
              onPress={() => openEditDebt(state.details.debt.id)}
            >
              Edit debt
            </Stack.Toolbar.MenuAction>
            {state.details.paymentsEnabled && (
              <Stack.Toolbar.MenuAction onPress={() => openManagePayments({ debtId: state.details.debt.id })}>
                Manage payments
              </Stack.Toolbar.MenuAction>
            )}
            <Stack.Toolbar.MenuAction
              destructive
              disabled={isSaving}
              onPress={() => confirmDelete(state.details)}
            >
              Delete debt
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      )}

      <SolidScreen>
        {state.status === "ready" ? (
          <DebtDetailsContent details={state.details} />
        ) : (
          <ListState
            loading={state.status === "loading"}
            error={
              state.status === "integrityError"
                ? "Debt member integrity error"
                : state.status === "error"
                  ? state.error.message
                  : null
            }
            totalCount={0}
            visibleCount={0}
            loadingState={{ title: "Loading debt…" }}
            emptyState={{
              title: "Debt not found",
              message: "This debt is no longer available.",
            }}
            errorState={
              state.status === "integrityError"
                ? {
                    title: "Debt data is inconsistent",
                    message: "The member required by this debt is missing from the local ledger.",
                  }
                : {
                    title: "Couldn’t load debt",
                    message: "Your saved debt details couldn’t be loaded. Try again.",
                  }
            }
            onRetry={refresh}
            variant="onBrand"
          />
        )}
      </SolidScreen>
    </>
  );
}

/** This component can only render a complete debt-and-member read model. */
function DebtDetailsContent({ details }: { details: DebtDetails }) {
  const theme = useAppTheme();
  const { debt, memberName } = details;

  return (
    <>
      <DebtDetailsHeader debt={debt} remaining={details.remaining} memberName={memberName} />
      {details.paymentsEnabled && <DebtPaymentActions details={details} />}

      <View style={styles.details}>
        <GroupedList>
          <GroupedListSection title="Details">
            <GroupedListRow label="Member" value={memberName} />
            <GroupedListRow
              label="Direction"
              value={debt.direction === "you_owe" ? "You owe" : "They owe"}
            />
            <GroupedListRow
              label="Due date"
              value={debtDueDateLabel(debt.dueDate)}
            />
          </GroupedListSection>

          <GroupedListSection title="Agreement">
            <GroupedListRow
              label="Status"
              value={debtAgreementLabel(debt.agreementStatus)}
            />
          </GroupedListSection>
        </GroupedList>

        <Text
          style={[styles.statusDescription, { color: theme.colors.onBrandMuted }]}
        >
          {debtAgreementDescription(debt.agreementStatus)}
        </Text>

        <View style={styles.record}>
          <GroupedList>
            <GroupedListSection title="Record">
              <GroupedListRow
                label="Created"
                value={debtTimestampLabel(debt.createdAt)}
              />
              <GroupedListRow
                label="Last updated"
                value={debtTimestampLabel(debt.updatedAt)}
              />
            </GroupedListSection>
          </GroupedList>
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  details: {
    width: "100%",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
  },
  statusDescription: {
    ...textStyles.caption,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  record: {
    marginTop: spacing.lg,
  },
});
