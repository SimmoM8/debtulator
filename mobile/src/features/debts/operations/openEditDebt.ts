import { router } from "expo-router";

export function openEditDebt(debtId: string): void {
  router.push({ pathname: "/(main)/(modals)/debt/edit", params: { debtId } });
}
