import * as Crypto from "expo-crypto";
import { useMemo, useState } from "react";

import { calculatePayment, initialEditor, type Editor } from "@/src/features/payments/model/paymentEditor";
import type { PaymentFormData } from "@/src/features/payments/operations/loadPaymentForm";
import { startOfToday, toDateString } from "@/src/lib/dates";

export function usePaymentEditor(form: PaymentFormData) {
  const [reverseId] = useState(() => form.payment?.reverse?.debtId ?? Crypto.randomUUID());
  const [draft, setDraft] = useState(() => initialEditor(form, toDateString(startOfToday())));
  const result = useMemo(() => calculatePayment(form, draft, reverseId), [form, draft, reverseId]);

  function update(patch: Partial<Editor>) {
    setDraft(current => ({ ...current, ...patch }));
  }

  function changeMethod(method: Editor["plan"]["method"]) {
    const custom = Object.fromEntries(result.split?.allocations.map(a => [a.debtId, a.amount]) ?? []);
    update({ plan: { method, custom, priority: draft.plan.priority ?? result.debts[0]?.id } });
  }

  return { draft, result, update, changeMethod };
}

export type PaymentEditorState = ReturnType<typeof usePaymentEditor>;
