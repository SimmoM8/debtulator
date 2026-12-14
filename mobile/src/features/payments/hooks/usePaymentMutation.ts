import { useCallback, useRef, useState } from "react";

import { openDatabase } from "@/src/data/sqlite/openDatabase";
import { useAuth } from "@/src/features/auth/AuthProvider";
import { commitPayment, type PaymentChange } from "@/src/features/payments/data/paymentMutations";
import type { PaymentFormData } from "@/src/features/payments/operations/loadPaymentForm";

export function usePaymentMutation(form: PaymentFormData) {
  const owner = useAuth().session?.user.id;
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  const commit = useCallback(async (change: PaymentChange) => {
    if (!owner || owner !== form.ledger.owner) throw new Error("Please reopen the original account.");
    if (saving.current) throw new Error("Already saving this payment.");
    saving.current = true;
    setBusy(true);
    try {
      return await commitPayment(await openDatabase(), owner, change, form);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }, [form, owner]);

  return { busy, commit };
}
