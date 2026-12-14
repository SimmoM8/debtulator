export type DebtRequestDirection = "incoming" | "outgoing";
export type DebtRequestStatus =
  | "pending"
  | "accepted"
  | "rejected"
  | "cancelled"
  | "superseded";

export type DebtRequestPayload = {
  memberId?: string;
  paidOn?: string;
  total?: string;
  outside?: string;
  allocations?: { title: string; collaborationId: string; amount: string }[];
  direction: "you_owe" | "they_owe";
  amount: string;
  currency: string;
  title: string;
  dueDate: string | null;
};

export type DebtRequest = {
  id: string;
  direction: DebtRequestDirection;
  userId: string;
  entityType: "debt" | "payment";
  entityId: string;
  entityVersion: number;
  action: "create" | "update" | "delete";
  payload: DebtRequestPayload;
  status: DebtRequestStatus;
  createdAt: string;
  resolvedAt: string | null;
};
