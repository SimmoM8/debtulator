import { router } from "expo-router";

/** Opens the same detail screen from any tab without changing tab context. */
export function openDebtDetails(debtId: string): void {
  if (!debtId) {
    return;
  }

  router.push({
    pathname: "/(main)/debt/[debtId]",
    params: { debtId },
  });
}
