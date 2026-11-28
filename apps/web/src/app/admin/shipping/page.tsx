import { AdminShell } from "@/components/layout/AdminShell";
import { AdminDealsView } from "@/components/features/admin/AdminDealsView";

export default function Page() {
  return (
    <AdminShell
      pageTitle="Giám sát giao nhận mô phỏng"
      pageSubtitle="Theo dõi chiều giao đi và chiều hoàn trả của các hợp đồng đang vận chuyển"
    >
      <AdminDealsView mode="shipping" />
    </AdminShell>
  );
}
