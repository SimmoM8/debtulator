import { router } from "expo-router";

import type { PaymentRoute, PaymentScope } from "./loadPaymentForm";

export function openPayment(params: PaymentRoute) {
  router.push({ pathname: "/(main)/(modals)/debt/payment", params });
}

export function openManagePayments(params: PaymentScope) {
  router.push({ pathname: "/(main)/(modals)/debt/payments", params });
}
