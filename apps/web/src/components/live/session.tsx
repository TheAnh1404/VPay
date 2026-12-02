"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { WalletCards, ChevronRight } from "lucide-react";
import { api, ApiFailure, stellarService } from "@/services/stellar.service";
import { authHref, VPAY_ROUTES } from "@/lib/routes";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { Button } from "@/components/ui/button";
import { Feedback, useTask } from "./ui";
import type { LiveIdentity, LiveUser } from "@/types/vpay";

function useIdentity(enabled = true) {
  const [identity, set] = useState<LiveIdentity | null | undefined>(
    enabled ? undefined : null
  );
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const u = await api<LiveIdentity>("me");
      set(u);
      return u;
    } catch (e) {
      if (e instanceof ApiFailure && e.status === 401) {
        set(null);
        return null;
      }
      setError(
        e instanceof Error ? e.message : "Chưa đọc được phiên đăng nhập"
      );
      set(undefined);
      return null;
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void load();
  }, [enabled, load]);

  const connect = useCallback(async () => {
    await stellarService.connectWallet("FREIGHTER", Boolean(identity?.email));
    const u = await load();
    if (!u?.address) throw new Error("Vui lòng kiểm tra lại phiên đăng nhập.");
    return u;
  }, [identity?.email, load]);

  const disconnect = useCallback(async () => {
    await stellarService.disconnectWallet();
    set(null);
  }, []);

  return {
    user: identity?.address ? identity : identity === undefined ? undefined : null,
    identity,
    error,
    load,
    connect,
    disconnect,
    clear: () => set(null),
  };
}

export const usePublicIdentity = useIdentity;
export type Session = ReturnType<typeof useIdentity>;
const Context = createContext<Session | null>(null);

export function SessionProvider({
  value,
  children,
}: {
  value: Session;
  children: ReactNode;
}) {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSession(): Session {
  const existing = useContext(Context);
  const local = useIdentity(!existing);
  return existing ?? local;
}

export function useOptionalAccount(): Session | null {
  return useContext(Context);
}

export function useAccount() {
  const c = useContext(Context);
  if (!c?.user) throw new Error("Thiếu phiên đăng nhập");
  return { ...c, user: c.user };
}

export function hasPortalAccess(
  user: LiveUser | null | undefined,
  area: "user" | "admin" | "resolver"
): boolean {
  if (!user) return false;
  if (area === "user") return true;
  if (user.disabled) return false;
  if (area === "admin") return Boolean(user.admin);
  return Boolean(user.resolver) && !user.admin;
}

export function WalletGate({
  connect,
  disconnect,
  linking = false,
  title = "Đăng nhập bằng ví Stellar",
}: {
  connect: () => Promise<unknown>;
  disconnect?: () => Promise<void>;
  linking?: boolean;
  title?: string;
}) {
  const t = useTask();
  return (
    <section className="mx-auto my-10 grid max-w-xl justify-items-start gap-3 rounded-xl border border-border bg-surface-lowest p-6 shadow-card sm:p-8">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-vpay-emerald/10 text-vpay-emerald">
        <WalletCards size={28} />
      </div>
      <h1 className="text-2xl font-bold tracking-tight text-vpay-ink">
        {linking ? "Liên kết ví để bắt đầu giao dịch" : title}
      </h1>
      <p className="text-sm leading-relaxed text-vpay-muted">
        {linking
          ? "Mở Varial và chọn Stellar Testnet. Ký một lần để liên kết ví với tài khoản VPay và dùng cùng ví khi mua hoặc bán."
          : "Mở Varial (Freighter), chọn Stellar Testnet và ký thông điệp SEP-53 để xác nhận địa chỉ ví."}
      </p>
      <button
        type="button"
        className="inline-flex items-center gap-2 rounded-lg bg-vpay-lime px-5 py-2.5 text-sm font-semibold text-vpay-lime-ink transition-opacity hover:opacity-90 disabled:opacity-50"
        disabled={t.busy}
        onClick={() =>
          t.run(async () => {
            await connect();
          })
        }
      >
        {t.busy ? "Đang xử lý…" : linking ? "Liên kết ví Varial" : "Kết nối Varial"} <ChevronRight size={16} />
      </button>
      <Feedback task={t} />
      <div className="flex flex-wrap items-center gap-4 text-sm font-semibold">
        <Link className="text-vpay-emerald underline underline-offset-4" href={VPAY_ROUTES.RECOVERY}>
          Trợ giúp về ví
        </Link>
        {linking && (
          <Link className="text-vpay-emerald underline underline-offset-4" href={VPAY_ROUTES.JOIN_ROOT}>
            Tôi có mã mời
          </Link>
        )}
        {disconnect && (
          <Button variant="ghost" disabled={t.busy} onClick={() => t.run(disconnect)}>
            Đăng xuất
          </Button>
        )}
      </div>
    </section>
  );
}

export function UserSignInGate({ session }: { session: Session }) {
  const router = useRouter();
  useEffect(() => {
    if (session.identity !== null) return;
    const { pathname, search } = window.location;
    router.replace(authHref(VPAY_ROUTES.LOGIN, pathname + search));
  }, [router, session.identity]);
  if (session.identity) {
    return <WalletGate connect={session.connect} disconnect={session.disconnect} linking />;
  }
  return (
    <StateDisplay
      variant="loading"
      title="Đang mở trang đăng nhập…"
      description="VPay sẽ đưa bạn trở lại giao dịch sau khi đăng nhập."
    />
  );
}

/**
 * Portal session & role-gating provider for `/app/**`, `/arbitration/**`, and `/admin/**`
 * layouts. Visual chrome (header, sidebar, mobile nav) is owned by the Stitch shells
 * (`AppShell`, `ArbitrationShell`, `AdminShell`) inside each page/view.
 */
export function Portal({
  children,
  area = "user",
}: {
  children: ReactNode;
  area?: "user" | "admin" | "resolver";
}) {
  const s = useIdentity(true);
  const permitted = hasPortalAccess(s.user, area);
  const staffSignIn = area !== "user" && (!s.user || s.identity?.email);

  const gateTitle =
    area === "admin"
      ? "Đăng nhập ví Quản trị viên VPay"
      : area === "resolver"
        ? "Đăng nhập ví Trọng tài viên"
        : "Đăng nhập bằng ví Stellar";

  return (
    <Context.Provider value={s}>
      {s.user === undefined ? (
        <div className="mx-auto max-w-3xl px-4 py-12">
          {s.error ? (
            <StateDisplay
              variant="error"
              description={s.error}
              onAction={() => void s.load()}
            />
          ) : (
            <StateDisplay variant="loading" />
          )}
        </div>
      ) : staffSignIn ? (
        <div className="min-h-screen bg-surface px-4 py-12">
          <WalletGate connect={async () => {
            await stellarService.connectWallet();
            await s.load();
          }} title={gateTitle} />
        </div>
      ) : !s.user ? (
        <div className="min-h-screen bg-surface px-4 py-12">
          <UserSignInGate session={s} />
        </div>
      ) : !permitted ? (
        <div className="mx-auto max-w-3xl px-4 py-12">
          <StateDisplay
            variant="forbidden"
            description={
              area === "admin"
                ? "Ví hiện tại không có quyền Quản trị viên hoặc đang bị vô hiệu hóa."
                : "Ví hiện tại chưa được cấp quyền Trọng tài viên hoặc là tài khoản Quản trị viên."
            }
          />
        </div>
      ) : (
        <div key={s.user.address}>{children}</div>
      )}
    </Context.Provider>
  );
}
