import { createMoney } from "@/src/features/currencies/utils/money";
import type { PaymentDraft } from "@/src/features/payments/model/Payment";

export const now = "2026-12-14T10:00:00.000Z";
export const sek = { code: "SEK", name: "Krona", symbol: "kr", decimalPlaces: 2, enabled: true, displayOrder: 1 };
export const member = {
  id: "sarah", ownerUserId: "bob", displayName: "Sarah", linkedUserId: "linked",
  createdAt: now, updatedAt: now, version: 0,
};
export const hotel = {
  id: "hotel", ownerUserId: "bob", memberId: "sarah", title: "Hotel", direction: "you_owe",
  amount: "500", currency: "SEK", dueDate: null, version: 0, createdAt: now, updatedAt: now,
};
export const draft: PaymentDraft = {
  memberId: "sarah", money: createMoney("200", "SEK"), direction: "sent", paidOn: "2026-12-14",
  note: "Dinner", credit: "0", allocations: [{ debtId: "hotel", amount: "200" }],
};
export const remote = {
  getCurrencyCatalogue: async () => [sek],
  getProfile: async () => ({
    userId: "bob", username: "bob", name: "Bob", phoneNumber: null, baseCurrencyCode: "SEK",
  }),
  getLinkedAccountSummaries: async () => [],
  getChangesAfter: async () => ({ changes: [], nextCursor: "10", hasMore: false }),
};
export const snapshot = {
  ...draft, id: "one", ownerUserId: "bob", version: 0, currency: "SEK", amount: "200",
  createdAt: now, updatedAt: now,
};
