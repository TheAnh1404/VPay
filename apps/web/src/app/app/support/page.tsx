import { AppShell } from "@/components/layout/AppShell";
import { SupportRequestsView } from "@/components/features/support/SupportRequestsView";

export default function Page() {
  return <AppShell pageTitle="Hỗ trợ"><SupportRequestsView /></AppShell>;
}
