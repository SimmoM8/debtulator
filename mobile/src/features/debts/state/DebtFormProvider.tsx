import type { PropsWithChildren } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";

import { useBaseCurrencyCode } from "@/src/features/currencies/hooks/useBaseCurrencyCode";
import {
  createMoney,
  isValidPositiveMoneyInput,
} from "@/src/features/currencies/utils/money";
import { useDebtMutation } from "@/src/features/debts/hooks/useDebtMutation";
import type { Debt, DebtDirection } from "@/src/features/debts/model/Debt";
import { parseDateOnly, startOfToday, toDateString } from "@/src/lib/dates";

type DebtFormContextValue = {
  memberId: string;
  direction: DebtDirection;
  title: string;
  amount: string;
  currency: string;
  hasDueDate: boolean;
  dueDate: Date;
  setMemberId: (memberId: string) => void;
  setDirection: (direction: DebtDirection) => void;
  setTitle: (title: string) => void;
  setAmount: (amount: string) => void;
  setCurrency: (currency: string) => void;
  setHasDueDate: (hasDueDate: boolean) => void;
  setDueDate: (dueDate: Date) => void;
  isSaving: boolean;
  canSave: boolean;
  original: Debt | null;
  beginEdit: (debt: Debt) => void;
  save: () => Promise<boolean>;
  reset: () => void;
};

const DebtFormContext = createContext<DebtFormContextValue | null>(null);

export function DebtFormProvider({ children }: PropsWithChildren) {
  const baseCurrencyCode = useBaseCurrencyCode();
  const [memberId, setMemberId] = useState("");
  const [direction, setDirection] = useState<DebtDirection>("you_owe");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [selectedCurrency, setSelectedCurrency] = useState<string | null>(null);
  const [hasDueDate, setHasDueDate] = useState(false);
  const [dueDate, setDueDate] = useState(startOfToday);
  const { commit, isSaving } = useDebtMutation();
  const [original, setOriginal] = useState<Debt | null>(null);

  const beginEdit = useCallback((debt: Debt) => {
    setOriginal(debt);
    setMemberId(debt.memberId);
    setTitle(debt.title);
    setDirection(debt.direction);
    setAmount(debt.money.amount);
    setSelectedCurrency(debt.money.currencyCode);
    setHasDueDate(debt.dueDate !== null);
    setDueDate((debt.dueDate && parseDateOnly(debt.dueDate)) || startOfToday());
  }, []);

  const currency = selectedCurrency ?? baseCurrencyCode;

  const due = hasDueDate ? toDateString(dueDate) : null;
  const canSave =
    !isSaving &&
    memberId !== "" &&
    isValidPositiveMoneyInput(amount) &&
    currency.length > 0 &&
    (!hasDueDate || dueDate >= startOfToday() || due === original?.dueDate) &&
    (!original || original.title !== title.trim() || original.memberId !== memberId ||
      original.direction !== direction || original.dueDate !== due ||
      original.money.currencyCode !== currency ||
      original.money.amount !== createMoney(amount, currency).amount);

  const save = useCallback(async () => {
    if (!canSave) throw new Error("Check the debt details before saving.");
    return commit({
      action: "save",
      before: original,
      fields: { memberId, direction, title, money: createMoney(amount, currency), dueDate: due },
    });
  }, [amount, canSave, commit, currency, direction, due, memberId, original, title]);

  const reset = useCallback(() => {
    setOriginal(null);
    setMemberId("");
    setDirection("you_owe");
    setTitle("");
    setAmount("");
    setSelectedCurrency(null);
    setHasDueDate(false);
    setDueDate(startOfToday());
  }, []);

  const value = useMemo<DebtFormContextValue>(
    () => ({
      memberId,
      direction,
      title,
      amount,
      currency,
      hasDueDate,
      dueDate,
      setMemberId,
      setDirection,
      setTitle,
      setAmount,
      setCurrency: setSelectedCurrency,
      setHasDueDate,
      setDueDate,
      canSave,
      isSaving,
      save,
      original,
      beginEdit,
      reset,
    }),
    [
      amount,
      canSave,
      save,
      original,
      beginEdit,
      currency,
      direction,
      dueDate,
      hasDueDate,
      isSaving,
      memberId,
      reset,
      title,
    ],
  );

  return (
    <DebtFormContext.Provider value={value}>{children}</DebtFormContext.Provider>
  );
}

export function useDebtForm() {
  const context = useContext(DebtFormContext);

  if (!context) {
    throw new Error("useDebtForm must be used inside DebtFormProvider.");
  }

  return context;
}
