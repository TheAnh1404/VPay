"use client";

import { useState } from "react";
import { ArrowUpRight, Check, CircleAlert, LockKeyhole, PackageCheck, ReceiptText } from "lucide-react";
import Link from "next/link";
import { VPAY_ROUTES } from "@/lib/routes";
import styles from "./landing.module.css";

export function EscrowDemo() {
  const [disputed, setDisputed] = useState(false);
  const OutcomeIcon = disputed ? CircleAlert : Check;
  const status = disputed ? "Đang phân xử" : "Đã giải ngân";

  return (
    <div className={styles.demoGrid} data-disputed={disputed}>
      <div className={styles.demoControls}>
        <div className={styles.scenarios} role="group" aria-label="Kết quả giao dịch mẫu">
          <button type="button" aria-pressed={!disputed} onClick={() => setDisputed(false)}>
            <span><Check size={18} /></span><span>Giao dịch hoàn tất</span>
          </button>
          <button type="button" aria-pressed={disputed} onClick={() => setDisputed(true)}>
            <span><CircleAlert size={18} /></span><span>Có tranh chấp</span>
          </button>
        </div>
        <ol className={styles.demoTimeline}>
          <li><LockKeyhole size={16} /><div><strong>Ký quỹ đã xác nhận</strong><p>Khoản tiền được khóa theo điều khoản.</p></div></li>
          <li><PackageCheck size={16} /><div><strong>Kiện hàng đã giao</strong><p>Bắt đầu thời gian hậu kiểm.</p></div></li>
          <li><OutcomeIcon size={16} /><div><strong>{disputed ? "Người mua gửi bằng chứng" : "Người mua xác nhận hàng"}</strong><p>{disputed ? "Khoản ký quỹ được giữ để chờ kết quả." : "Khoản ký quỹ được chuyển đến người bán."}</p></div></li>
        </ol>
      </div>
      <div className={styles.receipt}>
        <div className={styles.receiptHead}><span><ReceiptText size={18} /> Biên nhận giao dịch</span><span>Dữ liệu minh họa</span></div>
        <div className={styles.receiptAmount}><span>Giá trị ký quỹ</span><strong>125,00 <small>USDC</small></strong></div>
        <dl className={styles.receiptFacts}>
          <div><dt>Mặt hàng</dt><dd>Máy ảnh phim</dd></div>
          <div><dt>Mạng minh họa</dt><dd>Stellar Testnet</dd></div>
        </dl>
        <div aria-live="polite" className={styles.receiptStatus}><OutcomeIcon size={18} /><strong>{status}</strong></div>
        <Link href={disputed ? VPAY_ROUTES.POLICIES : VPAY_ROUTES.HOW_IT_WORKS} className={styles.inlineLink}>
          {disputed ? "Xem quy trình phân xử" : "Xem chi tiết quy trình"} <ArrowUpRight size={16} />
        </Link>
      </div>
    </div>
  );
}
