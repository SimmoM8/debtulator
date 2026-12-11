import { Stack } from "expo-router";

import { NavHeader } from "@/src/components/layout";

export default function DebtLayout() {
  return (
    <NavHeader>
      <Stack.Screen
        name="[debtId]"
        options={{
          title: "Debt",
          headerBackButtonDisplayMode: "minimal",
        }}
      />
    </NavHeader>
  );
}
