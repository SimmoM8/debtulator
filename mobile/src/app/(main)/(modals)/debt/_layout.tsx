import { router, Stack } from "expo-router";

import { SolidNavHeader } from "@/src/components/layout/SolidNavHeader";
import {
  DebtFormProvider,
  useDebtForm,
} from "@/src/features/debts/state/DebtFormProvider";
import { NewMemberProvider } from "@/src/features/members/state/NewMemberProvider";

export default function DebtModalLayout() {
  return (
    <DebtFormProvider>
      <DebtModalFlow />
    </DebtFormProvider>
  );
}

function DebtModalFlow() {
  const debtDraft = useDebtForm();

  return (
    <NewMemberProvider
      onCancel={() => {
        router.back();
      }}
      onCreated={(member) => {
        debtDraft.setMemberId(member.id);

        if (debtDraft.original) {
          router.dismiss(2);
        } else {
          router.dismissTo("/(main)/(modals)/debt/new");
        }
      }}
    >
      <DebtModalNavigator />
    </NewMemberProvider>
  );
}

function DebtModalNavigator() {
  return (
    <SolidNavHeader>
      <Stack.Screen
        name="new"
        options={{
          title: "New Debt",
          animation:
            process.env.EXPO_OS === "android" ? "slide_from_left" : "default",
          animationTypeForReplace: "pop",
        }}
      />

      <Stack.Screen name="payment" options={{ title: "Record payment" }} />
      <Stack.Screen name="payments" options={{ title: "Manage payments" }} />
      <Stack.Screen name="edit" options={{ title: "Edit Debt" }} />

      <Stack.Screen
        name="select-member"
        options={{
          title: "Select Member",
        }}
      />

      <Stack.Screen
        name="new-member"
        options={{
          title: "New Member",
        }}
      />
    </SolidNavHeader>
  );
}
