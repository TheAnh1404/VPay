import type { ReactNode } from "react";
import { Portal } from "@/components/live/session";

export default function Layout({ children }: { children: ReactNode }) {
  return <Portal area="resolver">{children}</Portal>;
}
