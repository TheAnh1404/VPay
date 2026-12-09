"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, FileText, LockKeyhole, PackageCheck, ReceiptText } from "lucide-react";
import { Cuboid } from "./Cuboid";
import styles from "./landing.module.css";

const chapters = [
  { id: "dieu-khoan", title: "Chốt điều khoản", description: "Người bán chia sẻ lời mời. Người mua xem giá, mô tả hàng và thời hạn hậu kiểm trước khi chấp nhận.", label: "Điều khoản đã thống nhất", Icon: FileText },
  { id: "ky-quy", title: "Khóa tiền ký quỹ", description: "Người mua ký nạp qua ví. Hợp đồng giữ khoản tiền và hai bên có thể kiểm tra trạng thái trước khi gửi hàng.", label: "Khoản tiền đã khóa", Icon: LockKeyhole },
  { id: "hau-kiem", title: "Giao hàng và hậu kiểm", description: "Kiện hàng đến người mua. Khoản ký quỹ tiếp tục được giữ trong thời gian hậu kiểm để người mua kiểm tra hàng.", label: "Đang hậu kiểm", Icon: PackageCheck },
  { id: "giai-ngan", title: "Giải ngân theo điều khoản", description: "Khi người mua xác nhận hoặc thời hạn hậu kiểm kết thúc mà không có tranh chấp, khoản ký quỹ được giải ngân theo điều khoản.", label: "Đủ điều kiện giải ngân", Icon: Check },
];

function ease(value: number) {
  const clamped = Math.max(0, Math.min(1, value));
  return clamped * clamped * (3 - 2 * clamped);
}

export function EscrowStory() {
  const steps = useRef<HTMLOListElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const Icon = chapters[active].Icon;

  useEffect(() => {
    const list = steps.current;
    const panel = stage.current;
    if (!list || !panel) return;
    const entries = Array.from(list.children);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let inView = false;

    function sync() {
      frame = 0;
      if (!inView || !panel) return;
      const baseline = window.innerWidth <= 680
        ? Math.min(window.innerHeight * 0.8, 100 + panel.clientHeight)
        : Math.min(window.innerHeight * 0.48, 430) + 20;
      const anchors = entries.map((entry) => entry.getBoundingClientRect().top);
      let progress = 0;
      for (let index = 0; index < anchors.length - 1; index++) {
        if (baseline < anchors[index]) break;
        progress = index + Math.min(1, (baseline - anchors[index]) / (anchors[index + 1] - anchors[index]));
      }
      const current = Math.round(progress);
      setActive(current);
      const position = reduceMotion.matches ? current : progress;
      panel.style.setProperty("--stage-progress", String(progress / (chapters.length - 1)));
      panel.style.setProperty("--parcel-x", `${-124 + ease(position - 1) * 248}px`);
      panel.style.setProperty("--token-x", `${124 - ease(position) * 124 - ease(position - 2) * 124}px`);
      panel.style.setProperty("--vault-open", `${ease(position - 2) * -22}px`);
      panel.style.setProperty("--vault-glow", String(0.25 + ease(position) * 0.75 - ease(position - 2) * 0.45));
      panel.style.setProperty("--camera-y", `${-34 + position * 3}deg`);
      panel.style.setProperty("--receipt-reveal", String(ease((position - 2.72) / 0.28)));
    }

    function schedule() {
      if (inView && !frame) frame = requestAnimationFrame(sync);
    }

    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      schedule();
    }, { rootMargin: "180px" });
    observer.observe(list);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    reduceMotion.addEventListener("change", schedule);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      reduceMotion.removeEventListener("change", schedule);
    };
  }, []);

  return (
    <div className={styles.storyGrid}>
      <div className={styles.stageSticky}>
        <div ref={stage} className={styles.stage}>
          <div className={styles.stageHead}>
            <span>Luồng ký quỹ</span>
            <span>Minh họa</span>
          </div>
          <div className={styles.space} aria-hidden="true">
            <div className={styles.stageWorld}>
              <Cuboid className={styles.platform} size={[374, 15, 192]} />
              <div className={styles.boardGrid} />
              <div className={styles.paymentTrack} />
              <div className={styles.parcelTrack} />
              <Cuboid className={styles.senderDock} size={[94, 8, 124]} />
              <Cuboid className={styles.receiverDock} size={[94, 8, 124]} />
              <Cuboid className={styles.vaultBase} size={[94, 9, 83]} />
              <Cuboid className={styles.vault} size={[80, 70, 68]} />
              <Cuboid className={styles.vaultLid} size={[84, 5, 72]} />
              <Cuboid className={styles.parcel} size={[44, 39, 39]} />
              <div className={styles.token3d}><span /><span /><span /></div>
            </div>
            <div className={styles.stageReceipt}>
              <ReceiptText size={21} />
              <span>Biên nhận ký quỹ</span>
              <strong>Đủ điều kiện giải ngân</strong>
              <span className={styles.stageReceiptLines} />
            </div>
          </div>
          <div className={styles.stageLegend}>
            <span><i className={styles.packageKey} /> Kiện hàng</span>
            <span><i className={styles.paymentKey} /> Khoản ký quỹ</span>
          </div>
          <div className={styles.stageStatus}>
            <span><Icon size={17} /> {chapters[active].label}</span>
            <nav aria-label="Các bước ký quỹ">
              {chapters.map((chapter, index) => (
                <a key={chapter.id} href={`#${chapter.id}`} aria-label={chapter.title} aria-current={active === index ? "step" : undefined}>
                  {String(index + 1).padStart(2, "0")}
                </a>
              ))}
            </nav>
          </div>
          <div className={styles.stageProgress} aria-hidden="true" />
        </div>
      </div>

      <ol ref={steps} className={styles.chapters}>
        {chapters.map(({ id, title, description, Icon: StepIcon }, index) => (
          <li key={id} id={id} data-current={index === active} className={styles.chapter}>
            <div className={styles.chapterIndex}><StepIcon size={18} /><span>0{index + 1}</span></div>
            <h3>{title}</h3>
            <p>{description}</p>
            {index === chapters.length - 1 && (
              <a className={styles.inlineLink} href="#demo">Xem giao dịch mẫu <ArrowUpRight size={16} /></a>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
