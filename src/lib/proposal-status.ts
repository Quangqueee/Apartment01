export type ProposalWorkflowStatus =
  | "sent"
  | "client_confirmed"
  | "scheduled"
  | "viewed"
  | "closed"
  | "archived";

export const PROPOSAL_WORKFLOW_STATUSES: {
  value: ProposalWorkflowStatus;
  label: string;
  badgeClass: string;
}[] = [
  {
    value: "sent",
    label: "Đã gửi khách",
    badgeClass: "border-stone-200 bg-stone-100 text-stone-700",
  },
  {
    value: "client_confirmed",
    label: "Khách đã chọn xem",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  {
    value: "scheduled",
    label: "Đã xếp lịch xem",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
  },
  {
    value: "viewed",
    label: "Đã dẫn đi xem",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
  },
  {
    value: "closed",
    label: "Đã chốt / Hoàn tất",
    badgeClass: "border-purple-200 bg-purple-50 text-purple-700",
  },
  {
    value: "archived",
    label: "Đã đóng link",
    badgeClass: "border-stone-300 bg-stone-200/80 text-stone-600",
  },
];

export function resolveProposalWorkflowStatus(item: {
  workflowStatus?: string;
  status?: string;
  clientSelectedIds?: string[];
  clientRespondedAt?: string | null;
}): ProposalWorkflowStatus {
  if (item.status === "archived" || item.workflowStatus === "archived") {
    return "archived";
  }
  const valid = PROPOSAL_WORKFLOW_STATUSES.find(
    (s) => s.value === item.workflowStatus,
  );
  if (valid) return valid.value;
  if (
    item.clientRespondedAt ||
    (Array.isArray(item.clientSelectedIds) && item.clientSelectedIds.length > 0)
  ) {
    return "client_confirmed";
  }
  return "sent";
}

export function getProposalStatusMeta(status: ProposalWorkflowStatus) {
  return (
    PROPOSAL_WORKFLOW_STATUSES.find((s) => s.value === status) ||
    PROPOSAL_WORKFLOW_STATUSES[0]
  );
}
