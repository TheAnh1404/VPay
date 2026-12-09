"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, LockKeyhole, Pause, Play } from "lucide-react";
import { useLivePolicy } from "@/components/features/public-pages/policy-helper";
import { useSession } from "@/components/live/session";
import { formatDurationVi } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { Cuboid } from "./Cuboid";
import styles from "./landing.module.css";

export function HeroArtwork() {
  const [paused, setPaused] = useState(false);
  const controlLabel = paused ? "Tiếp tục xoay mô hình" : "Tạm dừng xoay mô hình";

  return (
    <figure className={styles.artwork}>
      <picture className={styles.heroPicture}>
        <source media="(max-width: 720px)" srcSet="/images/escrow-vault-mobile.avif" />
        <img
          src="/images/escrow-vault.avif"
          alt="Kiện hàng trong khối kính xanh, bên trên khoản tiền đang được giữ ký quỹ"
          width="1440"
          height="960"
          fetchPriority="high"
        />
      </picture>
      <div className={styles.heroScene} aria-hidden="true">
        <div className={styles.heroFloor} />
        <div className={styles.heroTilt}>
          <div className={styles.heroRotor} data-paused={paused}>
            <Cuboid className={styles.heroBase} size={[306, 28, 240]} />
            <Cuboid className={styles.heroDeck} size={[282, 8, 218]} />
            <Cuboid className={styles.heroVault} size={[204, 191, 181]} />
            <Cuboid className={styles.heroParcel} size={[114, 66, 88]} />
            <div className={styles.heroCoin}><span /><span /><span /></div>
          </div>
        </div>
      </div>
      <button type="button" className={styles.rotationControl} aria-label={controlLabel} title={controlLabel} onClick={() => setPaused((value) => !value)}>
        {paused ? <Play size={16} /> : <Pause size={16} />}
      </button>
      <figcaption className={styles.artLabel}>
        <span className={styles.artIcon}><LockKeyhole size={17} /></span>
        <span><span>Minh họa ký quỹ</span><strong>Khoản tiền đang được giữ</strong></span>
      </figcaption>
    </figure>
  );
}

export function InspectionDuration() {
  const { policy } = useLivePolicy();
  return <span><small>Hậu kiểm mặc định</small><strong>{formatDurationVi(policy.inspection)}</strong></span>;
}

export function LandingAccountLink() {
  const { user } = useSession();
  return (
    <Link className={styles.login} href={user ? VPAY_ROUTES.APP_DASHBOARD : VPAY_ROUTES.LOGIN}>
      {user ? "Bảng điều khiển" : "Đăng nhập"} <ArrowUpRight size={16} />
    </Link>
  );
}
