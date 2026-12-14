import type { Debt } from "./Debt";

/** A debt with its required member, read together from one local snapshot. */
export type DebtDetails = {
  debt: Debt;
  memberName: string;
  linked: boolean;
  remaining: Debt["money"];
  paymentsEnabled: boolean;
};
