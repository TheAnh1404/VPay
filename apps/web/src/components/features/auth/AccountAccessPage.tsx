import Link from "next/link";
import { ArrowLeft, ArrowUpRight, ShieldCheck } from "lucide-react";
import { authDestination, VPAY_ROUTES } from "@/lib/routes";
import { LoginClient } from "./LoginClient";
import styles from "./account-access.module.css";

export type AccountAccessPageProps = {
  searchParams: Promise<{ next?: string | string[] }>;
};

export async function AccountAccessPage({
  searchParams,
  registering = false,
}: AccountAccessPageProps & { registering?: boolean }) {
  const { next } = await searchParams;
  const destination = authDestination((Array.isArray(next) ? next[0] : next) ?? null);

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <Link href={VPAY_ROUTES.HOME} className={styles.brand} aria-label="VPay, trang chủ">
          <span className={styles.mark}><ShieldCheck size={21} strokeWidth={2.2} aria-hidden="true" /></span>
          VPay<span className={styles.brandDot}>.</span>
        </Link>
        <nav className={styles.navActions} aria-label="Điều hướng tài khoản">
          <Link href={VPAY_ROUTES.HOME} className={styles.back}>
            <ArrowLeft size={15} aria-hidden="true" /> Về trang chủ
          </Link>
          <Link href={VPAY_ROUTES.HELP} className={styles.help}>
            Trợ giúp <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </nav>
      </header>

      <main className={styles.content} aria-labelledby="auth-title">
        <LoginClient destination={destination} registering={registering} />
      </main>

      <footer className={styles.footer}>
        <span>Stellar Testnet</span>
        <nav aria-label="Liên kết hỗ trợ">
          <Link href={VPAY_ROUTES.ONBOARDING}>Thiết lập ví</Link>
          <Link href={VPAY_ROUTES.POLICIES}>Chính sách</Link>
        </nav>
      </footer>
    </div>
  );
}
