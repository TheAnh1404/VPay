import { redirect } from "next/navigation";
import { VPAY_ROUTES } from "@/lib/routes";

export default function Page() {
  redirect(VPAY_ROUTES.APP_TRANSACTIONS("selling"));
}
