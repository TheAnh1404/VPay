import { AdminShell } from "@/components/layout/AdminShell";
import { SupportRequestsView } from "@/components/features/support/SupportRequestsView";

export default function Page() {
  return <AdminShell pageTitle="Hỗ trợ khách hàng"><SupportRequestsView staff /></AdminShell>;
}
