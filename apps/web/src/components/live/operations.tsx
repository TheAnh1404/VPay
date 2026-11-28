"use client";

import { AdminDashboardView } from "@/components/features/admin/AdminDashboardView";
import { AdminDealsView } from "@/components/features/admin/AdminDealsView";
import { AdminUsersView } from "@/components/features/admin/AdminUsersView";
import { AdminReconciliationView } from "@/components/features/admin/AdminReconciliationView";
import { AdminPolicyView } from "@/components/features/admin/AdminPolicyView";
import { AdminLogsView } from "@/components/features/admin/AdminLogsView";
import { ArbitrationCasesTableView } from "@/components/features/arb-ops/ArbitrationCasesTableView";
import { ArbitrationHistoryView } from "@/components/features/arb-ops/ArbitrationHistoryView";

export function CaseList({
  view,
}: {
  view: "transactions" | "assign" | "shipping" | "stellar" | "cases" | "history";
}) {
  if (view === "cases") return <ArbitrationCasesTableView />;
  if (view === "history") return <ArbitrationHistoryView />;
  const mode = view === "assign" ? "arbitration" : view;
  return <AdminDealsView mode={mode} />;
}

export function Operations() {
  return <AdminDashboardView />;
}

export function Users() {
  return <AdminUsersView />;
}

export function Alerts() {
  return <AdminReconciliationView />;
}

export function PolicyEditor() {
  return <AdminPolicyView />;
}

export function Audit() {
  return <AdminLogsView />;
}
