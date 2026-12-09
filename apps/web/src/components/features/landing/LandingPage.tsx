import Link from "next/link";
import {
  ArrowDown,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CircleDot,
  FileCheck2,
  Fingerprint,
  ShieldCheck,
  Timer,
} from "lucide-react";
import { FaqAccordion, type FaqItem } from "@/components/features/public/FaqAccordion";
import { InviteEntry } from "@/components/features/public/InviteEntry";
import { VPAY_ROUTES } from "@/lib/routes";
import { HeroArtwork, InspectionDuration, LandingAccountLink } from "./LandingDetails";
import { EscrowStory } from "./EscrowStory";
import { EscrowDemo } from "./EscrowDemo";
import styles from "./landing.module.css";

const faqItems: FaqItem[] = [
  { id: "tien-ky-quy", question: "Tiền ký quỹ được giữ ở đâu?", answer: "Khi lệnh nạp được xác nhận, khoản ký quỹ được giữ trong hợp đồng Soroban trên Stellar Testnet. Hai bên có thể đối chiếu trạng thái qua biên nhận giao dịch." },
  { id: "vi-thu-nghiem", question: "Tôi cần gì để ký quỹ bằng USDC?", answer: "Khi hợp đồng USDC được kích hoạt, hai ví cần bật trustline Circle USDC trên Stellar Testnet. Người mua cũng cần có USDC để ký quỹ và XLM thử nghiệm để trả phí mạng." },
  { id: "sau-giao-hang", question: "Khi nào người bán nhận được tiền?", answer: "Khoản tiền được giải ngân theo điều khoản đã chấp nhận. Người mua có thể xác nhận sau khi kiểm tra hàng, hoặc hệ thống có thể giải ngân khi hết thời hạn hậu kiểm mà không có tranh chấp." },
  { id: "khi-co-tranh-chap", question: "Nếu hàng có vấn đề thì sao?", answer: "Người mua có thể mở tranh chấp trong thời hạn áp dụng. Khoản ký quỹ tiếp tục được giữ trong lúc hai bên gửi bằng chứng để xử lý." },
];

function Brand() {
  return (
    <Link href={VPAY_ROUTES.HOME} className={styles.brand} aria-label="VPay, trang chủ">
      <span className={styles.brandMark}><ShieldCheck size={21} strokeWidth={2.2} /></span>
      VPay<span className={styles.brandDot}>.</span>
    </Link>
  );
}

export function LandingPage() {
  return (
    <div className={styles.page}>
      <a className={styles.skip} href="#noi-dung">Đến nội dung chính</a>
      <header className={styles.header}>
        <div className={`${styles.shell} ${styles.navbar}`}>
          <Brand />
          <nav aria-label="Điều hướng trang chủ" className={styles.navLinks}>
            <a href="#quy-trinh">Cách hoạt động</a>
            <Link href={VPAY_ROUTES.PRICING}>Biểu phí</Link>
            <a href="#cau-hoi">Câu hỏi thường gặp</a>
          </nav>
          <LandingAccountLink />
        </div>
      </header>

      <main id="noi-dung">
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={`${styles.shell} ${styles.heroInner}`}>
            <div className={styles.heroCopy}>
              <p className={styles.eyebrow}><span className={styles.liveDot} /> Ký quỹ hàng hóa <span className={styles.eyebrowDivider} /> Stellar Testnet</p>
              <h1 id="hero-title">Ký quỹ trước.<br /><em>Giải ngân<br className={styles.heroBreak} /> đúng điều kiện.</em></h1>
              <p className={styles.heroBody}>Người mua ký quỹ, người bán gửi hàng. VPay lưu điều khoản và theo dõi khoản tiền từ lúc khóa đến khi giải ngân.</p>
              <div className={styles.actions}>
                <a className={styles.primary} href="#demo">Xem giao dịch mẫu <ArrowDownRight size={19} /></a>
                <a className={styles.textAction} href="#loi-moi">Nhập mã mời <ArrowRight size={16} /></a>
              </div>
            </div>
            <HeroArtwork />
          </div>
          <div className={`${styles.shell} ${styles.heroRail}`}>
            <a className={styles.scrollCue} href="#quy-trinh"><span><ArrowDown size={16} /></span> Khám phá quy trình</a>
            <ul className={styles.facts}>
              <li><FileCheck2 size={18} /><span><small>Điều khoản</small><strong>Có phiên bản</strong></span></li>
              <li><Timer size={18} /><InspectionDuration /></li>
              <li><CircleDot size={18} /><span><small>Phí mạng</small><strong>Trả bằng XLM</strong></span></li>
            </ul>
          </div>
        </section>

        <section id="quy-trinh" className={styles.storySection} aria-labelledby="story-title">
          <div className={styles.shell}>
            <div className={styles.sectionHead}>
              <div>
                <p className={styles.sectionLabel}><span /> Cách VPay hoạt động</p>
                <h2 id="story-title">Một kiện hàng,<br /> hai hành trình.</h2>
              </div>
              <p>Theo dõi kiện hàng và khoản ký quỹ qua bốn bước. Mỗi bước cho hai bên biết giao dịch đang ở đâu.</p>
            </div>
            <EscrowStory />
          </div>
        </section>

        <section id="demo" className={styles.demoSection} aria-labelledby="demo-title">
          <div className={styles.shell}>
            <div className={styles.sectionHead}>
              <div>
                <p className={styles.sectionLabel}><span /> Giao dịch mẫu</p>
                <h2 id="demo-title">Một đơn hàng.<br />Hai kết quả có thể xảy ra.</h2>
              </div>
              <p>Chọn một tình huống để xem khoản ký quỹ được giải ngân hoặc tiếp tục giữ trong lúc phân xử.</p>
            </div>
            <EscrowDemo />
          </div>
        </section>

        <section className={styles.trustSection} aria-labelledby="trust-title">
          <div className={`${styles.shell} ${styles.trustGrid}`}>
            <div>
              <p className={styles.sectionLabel}><span /> Quyền lợi hai bên</p>
              <h2 id="trust-title">Mỗi bên đều biết tiền đang ở đâu.</h2>
              <Link href={VPAY_ROUTES.POLICIES} className={styles.inlineLink}>Xem chính sách ký quỹ <ArrowUpRight size={16} /></Link>
            </div>
            <div className={styles.trustList}>
              <div><Timer size={22} /><div><h3>Người mua có thời gian hậu kiểm</h3><p>Kiểm tra hàng theo điều khoản đã chấp nhận. Nếu có vấn đề, mở tranh chấp và gửi bằng chứng trong thời hạn áp dụng.</p></div></div>
              <div><ShieldCheck size={22} /><div><h3>Người bán kiểm tra ký quỹ trước khi gửi</h3><p>Trạng thái giao dịch cho biết tiền đã được khóa và khi nào đủ điều kiện giải ngân.</p></div></div>
              <div><Fingerprint size={22} /><div><h3>Đối chiếu giao dịch trên Stellar</h3><p>Biên nhận đã xác nhận có mã giao dịch để hai bên đối chiếu trên sổ cái.</p></div></div>
            </div>
          </div>
        </section>

        <section id="cau-hoi" className={styles.faqSection} aria-labelledby="faq-title">
          <div className={`${styles.shell} ${styles.faqGrid}`}>
            <div>
              <p className={styles.sectionLabel}><span /> Trợ giúp</p>
              <h2 id="faq-title">Câu hỏi<br /> thường gặp.</h2>
              <Link href={VPAY_ROUTES.HELP} className={styles.inlineLink}>Trung tâm trợ giúp <ArrowUpRight size={16} /></Link>
            </div>
            <FaqAccordion items={faqItems} />
          </div>
        </section>

        <section id="loi-moi" className={styles.joinSection} aria-labelledby="join-title">
          <div className={`${styles.shell} ${styles.joinGrid}`}>
            <div>
              <p className={styles.sectionLabel}><span /> Tham gia giao dịch</p>
              <h2 id="join-title">Đã có lời mời?</h2>
              <p>Mở giao dịch để xem điều khoản trước khi ký quỹ.</p>
              <Link href="/testnet" className={styles.textAction}>Chuẩn bị ví Testnet <ArrowUpRight size={17} /></Link>
            </div>
            <InviteEntry title="Mã mời hoặc liên kết giao dịch" subtitle="Dùng mã hoặc liên kết người bán đã gửi." />
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.shell} ${styles.footerInner}`}>
          <Brand />
          <nav aria-label="Liên kết cuối trang">
            <Link href={VPAY_ROUTES.HOW_IT_WORKS}>Cơ chế ký quỹ</Link>
            <Link href={VPAY_ROUTES.PRICING}>Biểu phí</Link>
            <Link href={VPAY_ROUTES.POLICIES}>Chính sách</Link>
          </nav>
          <p>VPay · Stellar Testnet</p>
        </div>
      </footer>
    </div>
  );
}
