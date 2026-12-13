import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FileCheck2,
  Fingerprint,
  Gavel,
  Laptop,
  Lock,
  Package,
  Scale,
  ShieldCheck,
  ShoppingBag,
  Store,
  Users,
  XCircle,
} from "lucide-react";
import { PublicFrame } from "@/components/live/public";
import { FaqAccordion } from "@/components/features/public/FaqAccordion";
import { HeroEscrowPreview } from "@/components/features/public/HeroEscrowPreview";
import { InviteEntry } from "@/components/features/public/InviteEntry";
import { Tilt3DCard } from "@/components/features/landing/Cuboid3D";
import { EscrowFlowShowcase } from "@/components/features/landing/EscrowFlowShowcase";
import { TechDetails } from "@/components/shared/TechDetails";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { VPAY_ROUTES } from "@/lib/routes";

export function LandingPage() {
  return (
    <PublicFrame>
      <a
        href="#noi-dung"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-vpay-lime focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-vpay-lime-ink focus:shadow-elevated"
      >
        Đến nội dung chính
      </a>

      <main id="noi-dung">
        {/* Hero Section: Two-way trust + Above-the-fold Invite Entry + Interactive 3D Vault */}
        <section className="relative overflow-hidden bg-surface py-10 sm:py-14 lg:py-20">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-0 -z-10 h-96 w-[900px] -translate-x-1/2 rounded-full bg-vpay-lime/15 blur-3xl"
          />

          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-10">
              {/* Left Hero Copy + Above-the-fold Invite Entry */}
              <div className="space-y-6 lg:col-span-7">
                <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface-lowest px-3 py-1.5 shadow-card">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-vpay-emerald opacity-75 motion-reduce:animate-none" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-vpay-emerald" />
                  </span>
                  <span className="text-xs font-semibold text-vpay-ink">
                    Nền tảng bảo chứng giao dịch hai chiều
                  </span>
                </div>

                <div className="space-y-4">
                  <h1 className="text-3xl font-bold leading-[1.12] tracking-tight text-vpay-ink sm:text-5xl">
                    Mua bán an toàn, bảo chứng chỉ mở khóa{" "}
                    <span className="underline decoration-vpay-lime decoration-4 underline-offset-4">
                      khi bạn hài lòng.
                    </span>
                  </h1>
                  <p className="max-w-xl text-base leading-relaxed text-vpay-muted sm:text-lg">
                    VPay niêm phong giao dịch theo điều khoản bất biến, dành trọn cửa sổ hậu kiểm thực tế sau khi nhận hàng và bảo vệ công bằng cho cả người mua lẫn người bán.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="accent" size="lg" asChild className="w-full sm:w-auto">
                    <Link href={VPAY_ROUTES.APP_TX_NEW}>
                      Tạo giao dịch bảo chứng
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                  <Button variant="outline" size="lg" asChild className="w-full sm:w-auto">
                    <a href="#quy-trinh">Khám phá mô hình 3D</a>
                  </Button>
                </div>

                {/* Invite Code Entry Above the Fold */}
                <InviteEntry
                  compact
                  inputId="hero-invite-code"
                  title="Bạn nhận được mã mời từ người bán?"
                  subtitle="Dán mã 64 ký tự hoặc đường dẫn /join/... để xem điều khoản và tham gia ngay."
                  className="border-border/90"
                />

                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs font-medium text-vpay-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-vpay-emerald" />
                    Niêm phong trung lập trước khi gửi
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-4 w-4 text-vpay-emerald" />
                    Hậu kiểm mặc định 72 giờ
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Gavel className="h-4 w-4 text-vpay-emerald" />
                    Phân xử công bằng 2 cấp
                  </span>
                </div>
              </div>

              {/* Right: Interactive 3D Isometric Escrow Vault */}
              <div className="lg:col-span-5">
                <HeroEscrowPreview />
              </div>
            </div>
          </div>
        </section>

        {/* 4-Pillar Trust Assurances Strip */}
        <section className="border-y border-border bg-surface-lowest py-8">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  icon: Lock,
                  title: "Két bảo chứng trung lập",
                  desc: "Trạng thái giao dịch được niêm phong tự động, không bên nào có thể tự ý thay đổi trước hạn.",
                },
                {
                  icon: Clock,
                  title: "Hậu kiểm 72 giờ",
                  desc: "Người mua có đủ thời gian kiểm tra hàng thực tế tại nhà trước khi xác nhận hoàn tất.",
                },
                {
                  icon: FileCheck2,
                  title: "Điều khoản bất biến",
                  desc: "Mỗi giao dịch lưu phiên bản thỏa thuận cố định, chống chỉnh sửa lén sau khi đã đồng ý.",
                },
                {
                  icon: Gavel,
                  title: "Hội đồng & Trọng tài",
                  desc: "Khi phát sinh khiếu nại, Hội đồng Cộng đồng và Trọng tài viên xem xét bằng chứng phân xử minh bạch.",
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-low text-vpay-ink">
                      <Icon className="h-5 w-5 text-vpay-emerald" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-vpay-ink">{item.title}</h2>
                      <p className="mt-1 text-xs leading-relaxed text-vpay-muted">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Problem vs Solution Comparison (Interactive 3D Tilt Cards) */}
        <section className="bg-surface py-14 lg:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mb-10 max-w-2xl space-y-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald">
                Vì sao cần bảo chứng hai chiều?
              </span>
              <h2 className="text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
                Xây dựng niềm tin vững chắc cho mọi giao dịch ở xa
              </h2>
              <p className="text-sm leading-relaxed text-vpay-muted sm:text-base">
                Giao dịch tự do qua mạng xã hội thường bế tắc ở câu hỏi &ldquo;ai tin ai trước?&rdquo;. VPay đứng giữa giữ nhịp công bằng cho cả hai phía.
              </p>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Tilt3DCard maxTilt={4}>
                <Card className="h-full rounded-xl border-border bg-surface-lowest shadow-card">
                  <CardContent className="flex h-full flex-col justify-between space-y-6 p-6 sm:p-8">
                    <div className="space-y-5">
                      <div className="flex items-center gap-2 text-vpay-danger">
                        <XCircle className="h-5 w-5" />
                        <h3 className="text-sm font-bold uppercase tracking-wide">
                          Rủi ro khi giao dịch trực tiếp không bảo chứng
                        </h3>
                      </div>
                      <ul className="space-y-4">
                        {[
                          {
                            title: "Rủi ro mất liên lạc sau khi xác nhận trước",
                            desc: "Người mua gửi đi niềm tin nhưng không có cơ chế giữ lại quyền lợi nếu hàng không đúng cam kết.",
                          },
                          {
                            title: "Người bán thiếu xác thực chắc chắn trước khi gửi",
                            desc: "Đóng gói và bàn giao vận chuyển nhưng không có bảo đảm rõ ràng rằng đối tác đã sẵn sàng hoàn tất.",
                          },
                          {
                            title: "Tranh cãi kéo dài vì thiếu bên phân xử khách quan",
                            desc: "Khi phát sinh lỗi kỹ thuật hay sai khác mô tả, hai bên không có hồ sơ chứng cứ chuẩn để đối chiếu.",
                          },
                        ].map((risk) => (
                          <li key={risk.title} className="flex items-start gap-3">
                            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-vpay-danger-soft text-xs font-bold text-vpay-danger">
                              ✕
                            </span>
                            <div>
                              <p className="text-sm font-semibold text-vpay-ink">
                                {risk.title}
                              </p>
                              <p className="mt-0.5 text-xs leading-relaxed text-vpay-muted">
                                {risk.desc}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-lg bg-surface-low p-3.5 text-xs">
                      <span className="font-semibold uppercase tracking-wider text-vpay-danger">
                        Hệ quả:{" "}
                      </span>
                      <span className="text-vpay-ink">
                        Mất cơ hội giao dịch tốt, tốn thời gian đôi co, e ngại khi mua bán liên tỉnh.
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </Tilt3DCard>

              <Tilt3DCard maxTilt={4}>
                <Card className="relative h-full overflow-hidden rounded-xl border-primary bg-primary text-white shadow-elevated">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-vpay-lime/15 blur-2xl"
                  />
                  <CardContent className="relative z-10 flex h-full flex-col justify-between space-y-6 p-6 sm:p-8">
                    <div className="space-y-5">
                      <div className="flex items-center gap-2 text-vpay-lime">
                        <ShieldCheck className="h-5 w-5" />
                        <h3 className="text-sm font-bold uppercase tracking-wide">
                          Giải pháp bảo chứng VPay
                        </h3>
                      </div>
                      <ul className="space-y-4">
                        {[
                          {
                            title: "Két bảo chứng niêm phong trước khi giao hàng",
                            desc: "Người bán chỉ gửi hàng khi trạng thái bảo chứng đã khóa đủ; người mua biết chắc giao dịch chưa mở khóa khi chưa nhận đồ.",
                          },
                          {
                            title: "Cửa sổ hậu kiểm thực tế 72 giờ",
                            desc: "Đủ thời gian kiểm tra ngoại hình, sạc thử và test chức năng chuyên sâu thay vì kiểm vội vài phút khi nhận.",
                          },
                          {
                            title: "Phân xử minh bạch bằng chứng cứ toàn vẹn",
                            desc: "Lưu giữ ảnh/video đối chiếu chống chỉnh sửa, cho phép thương lượng trực tiếp hoặc nhờ Hội đồng & Trọng tài viên phân xử.",
                          },
                        ].map((benefit) => (
                          <li key={benefit.title} className="flex items-start gap-3">
                            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-vpay-lime text-xs font-bold text-vpay-lime-ink">
                              ✓
                            </span>
                            <div>
                              <p className="text-sm font-semibold text-white">
                                {benefit.title}
                              </p>
                              <p className="mt-0.5 text-xs leading-relaxed text-white/75">
                                {benefit.desc}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-lg border border-white/15 bg-white/10 p-3.5 text-xs">
                      <span className="font-semibold uppercase tracking-wider text-vpay-lime">
                        Cam kết:{" "}
                      </span>
                      <span className="text-white/90">
                        Quyền lợi chỉ được mở khóa đúng bên, đúng thời điểm theo điều khoản hai phía đã thống nhất.
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </Tilt3DCard>
            </div>
          </div>
        </section>

        {/* Interactive 3D Lifecycle Diorama Section */}
        <section id="quy-trinh" className="border-y border-border bg-surface-low py-14 lg:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto mb-10 max-w-2xl space-y-2 text-center">
              <span className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald">
                Mô hình tương tác 3D
              </span>
              <h2 className="text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
                Hành trình bảo chứng qua 4 giai đoạn minh bạch
              </h2>
              <p className="text-sm leading-relaxed text-vpay-muted sm:text-base">
                Chọn từng bước hoặc xoay góc nhìn 3D để quan sát kiện hàng và két bảo chứng song hành từ lúc chốt thỏa thuận đến khi hoàn tất.
              </p>
            </div>

            <EscrowFlowShowcase />
          </div>
        </section>

        {/* Dual Split: Buyer & Seller + 3D Tilt Use Cases */}
        <section className="bg-surface py-14 lg:py-20">
          <div className="mx-auto max-w-7xl space-y-12 px-4 sm:px-6 lg:px-8">
            <div className="grid gap-6 lg:grid-cols-2">
              <Tilt3DCard maxTilt={4}>
                <Card className="h-full rounded-xl border-border bg-surface-lowest shadow-card">
                  <CardContent className="flex h-full flex-col justify-between space-y-6 p-6 sm:p-8">
                    <div className="space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-surface-low text-vpay-ink">
                          <ShoppingBag className="h-5 w-5 text-vpay-emerald" />
                        </div>
                        <div>
                          <span className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald">
                            Quyền lợi
                          </span>
                          <h3 className="text-xl font-bold text-vpay-ink">
                            Dành cho Người mua
                          </h3>
                        </div>
                      </div>
                      <ul className="space-y-3 text-sm text-vpay-ink">
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
                          <span>
                            <strong>An tâm xác nhận từ xa:</strong> Quyền lợi giao dịch nằm trong két bảo chứng, chưa chuyển giao khi bạn chưa nhận hàng.
                          </span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
                          <span>
                            <strong>Hậu kiểm thực tế 72 giờ:</strong> Có đủ thời gian sạc thử, test linh kiện, đối chiếu cam kết ban đầu.
                          </span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
                          <span>
                            <strong>Khiếu nại &amp; bảo vệ nhanh:</strong> Gửi bằng chứng trực tiếp trên giao dịch để đóng băng trạng thái và phân xử công bằng.
                          </span>
                        </li>
                      </ul>
                    </div>
                    <div className="pt-2">
                      <Button variant="outline" asChild>
                        <Link href={VPAY_ROUTES.JOIN_ROOT}>
                          Tham gia bằng mã mời
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </Tilt3DCard>

              <Tilt3DCard maxTilt={4}>
                <Card className="h-full rounded-xl border-border bg-surface-lowest shadow-card">
                  <CardContent className="flex h-full flex-col justify-between space-y-6 p-6 sm:p-8">
                    <div className="space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-surface-low text-vpay-ink">
                          <Store className="h-5 w-5 text-vpay-emerald" />
                        </div>
                        <div>
                          <span className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald">
                            Quyền lợi
                          </span>
                          <h3 className="text-xl font-bold text-vpay-ink">
                            Dành cho Người bán
                          </h3>
                        </div>
                      </div>
                      <ul className="space-y-3 text-sm text-vpay-ink">
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
                          <span>
                            <strong>Xác thực chắc chắn trước khi gửi:</strong> Chỉ đóng gói bàn giao vận chuyển sau khi két bảo chứng đã được niêm phong.
                          </span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
                          <span>
                            <strong>Tăng uy tín chốt đơn:</strong> Chủ động gửi liên kết VPay giúp khách hàng mới tin tưởng giao dịch ngay lần đầu.
                          </span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
                          <span>
                            <strong>Hoàn tất đúng hẹn:</strong> Hết thời hạn hậu kiểm mà không có khiếu nại, giao dịch tự động đủ điều kiện hoàn tất.
                          </span>
                        </li>
                      </ul>
                    </div>
                    <div className="pt-2">
                      <Button variant="accent" asChild>
                        <Link href={VPAY_ROUTES.APP_TX_NEW}>
                          Tạo giao dịch mới
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </Tilt3DCard>
            </div>

            {/* Popular P2P Use Cases with 3D Tilt */}
            <div className="grid gap-5 md:grid-cols-3">
              {[
                {
                  icon: Laptop,
                  tag: "Phổ biến nhất",
                  title: "Đồ công nghệ & Điện tử qua tay",
                  desc: "Trao đổi điện thoại, laptop, máy ảnh, linh kiện qua hội nhóm mà không lo tráo hàng hoặc lỗi ẩn khó kiểm tra nhanh.",
                  highlight: "Hậu kiểm 72h để test hiệu năng & pin",
                },
                {
                  icon: Users,
                  tag: "Thương mại tự do",
                  title: "Mua bán qua Facebook & Zalo liên tỉnh",
                  desc: "Giao lưu đồ sưu tầm, phụ tùng, thời trang thiết kế giữa hai đầu Hà Nội — TP.HCM với mức bảo vệ công bằng.",
                  highlight: "Minh bạch từ lúc nhận hàng tới khi hoàn tất",
                },
                {
                  icon: Package,
                  tag: "Thỏa thuận riêng",
                  title: "Đặt hàng theo cam kết chi tiết",
                  desc: "Ghi rõ mô tả, số lượng, tình trạng và điều kiện hoàn trả để hai bên luôn đối chiếu trên cùng một văn bản bất biến.",
                  highlight: "Điều khoản lưu phiên bản chống sửa lén",
                },
              ].map((useCase) => {
                const Icon = useCase.icon;
                return (
                  <Tilt3DCard key={useCase.title} maxTilt={5}>
                    <Card className="h-full rounded-xl border-border bg-surface-lowest shadow-card">
                      <CardContent className="flex h-full flex-col justify-between space-y-4 p-6">
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-low text-vpay-ink">
                              <Icon className="h-5 w-5 text-vpay-emerald" />
                            </div>
                            <Badge variant="secondary">{useCase.tag}</Badge>
                          </div>
                          <h3 className="text-base font-bold text-vpay-ink">
                            {useCase.title}
                          </h3>
                          <p className="text-xs leading-relaxed text-vpay-muted">
                            {useCase.desc}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 border-t border-border pt-3 text-xs font-semibold text-vpay-emerald-deep">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
                          <span>{useCase.highlight}</span>
                        </div>
                      </CardContent>
                    </Card>
                  </Tilt3DCard>
                );
              })}
            </div>
          </div>
        </section>

        {/* Fair Resolution & Security Architecture (NO pricing/fee teaser) */}
        <section className="border-y border-border bg-surface-low py-14 lg:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
              <div className="space-y-5 lg:col-span-7">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald">
                  An toàn &amp; Phân xử công bằng
                </span>
                <h2 className="text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
                  Bảo vệ toàn diện từ lúc khóa niêm phong tới khi xử lý khiếu nại
                </h2>
                <p className="text-sm leading-relaxed text-vpay-muted sm:text-base">
                  Mọi bước giao nhận, hậu kiểm và giải quyết tranh chấp đều vận hành theo quy tắc minh bạch, có dấu vết kiểm chứng độc lập và không ai có thể giữ hộ khóa ví của bạn.
                </p>

                <div className="grid gap-3 sm:grid-cols-2">
                  {[
                    {
                      icon: Fingerprint,
                      title: "Không giữ khóa ví (Non-custodial)",
                      desc: "Bạn tự giữ toàn quyền kiểm soát ví Varial; VPay không bao giờ lưu cụm từ khôi phục của người dùng.",
                    },
                    {
                      icon: ShieldCheck,
                      title: "Bằng chứng toàn vẹn SHA-256",
                      desc: "Ảnh, video mở hộp và biên bản bàn giao đều gắn mã dấu vân tay dữ liệu để chống chỉnh sửa.",
                    },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={item.title}
                        className="rounded-xl border border-border bg-surface-lowest p-4 shadow-card"
                      >
                        <Icon className="h-5 w-5 text-vpay-emerald" />
                        <h3 className="mt-2 text-sm font-bold text-vpay-ink">
                          {item.title}
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-vpay-muted">
                          {item.desc}
                        </p>
                      </div>
                    );
                  })}
                </div>

                <TechDetails summary="Chi tiết kỹ thuật kiến trúc bảo chứng">
                  Giao thức bảo chứng VPay vận hành trên hợp đồng thông minh Soroban thuộc mạng lưới Stellar, xác thực chữ ký chuẩn SEP-53 và lưu trữ mã băm điều khoản bất biến để hai bên tự đối chiếu công khai.
                </TechDetails>
              </div>

              {/* Fair Resolution Architecture Card */}
              <div className="lg:col-span-5">
                <Tilt3DCard maxTilt={4}>
                  <Card className="rounded-xl border-primary bg-primary text-white shadow-elevated">
                    <CardContent className="space-y-5 p-6 sm:p-8">
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="accent">Quy trình phân xử 3 lớp</Badge>
                        <Scale className="h-5 w-5 text-vpay-lime" />
                      </div>

                      <div>
                        <h3 className="text-xl font-bold text-white">
                          Công bằng khi mọi việc suôn sẻ lẫn lúc có sự cố
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-white/75">
                          Hệ thống ưu tiên hai bên tự thương lượng nhanh trước khi chuyển sang Hội đồng Cộng đồng và Trọng tài viên độc lập.
                        </p>
                      </div>

                      <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/5 p-4 text-xs">
                        <div className="flex items-start gap-2.5">
                          <span className="font-mono-tabular flex h-5 w-5 shrink-0 items-center justify-center rounded bg-vpay-lime font-bold text-vpay-lime-ink">
                            1
                          </span>
                          <div>
                            <p className="font-semibold text-white">Thương lượng trực tiếp</p>
                            <p className="text-white/70">Hai bên gửi bằng chứng và đề xuất phương án xử lý ngay trên đơn.</p>
                          </div>
                        </div>
                        <div className="flex items-start gap-2.5">
                          <span className="font-mono-tabular flex h-5 w-5 shrink-0 items-center justify-center rounded bg-vpay-emerald font-bold text-white">
                            2
                          </span>
                          <div>
                            <p className="font-semibold text-white">Hội đồng Cộng đồng (9 thành viên)</p>
                            <p className="text-white/70">Đánh giá khách quan hồ sơ và bằng chứng toàn vẹn từ cả hai phía.</p>
                          </div>
                        </div>
                        <div className="flex items-start gap-2.5">
                          <span className="font-mono-tabular flex h-5 w-5 shrink-0 items-center justify-center rounded bg-white/20 font-bold text-white">
                            3
                          </span>
                          <div>
                            <p className="font-semibold text-white">Trọng tài viên xác nhận cuối</p>
                            <p className="text-white/70">Thực thi phán quyết công minh hoặc hướng dẫn trả hàng có giám sát.</p>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2.5 sm:flex-row">
                        <Button variant="accent" className="flex-1" asChild>
                          <Link href={VPAY_ROUTES.POLICIES}>
                            Xem quy chế bảo vệ
                            <ArrowRight className="h-4 w-4" />
                          </Link>
                        </Button>
                        <Button
                          variant="outline"
                          className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white"
                          asChild
                        >
                          <Link href={VPAY_ROUTES.HOW_IT_WORKS}>Tìm hiểu cơ chế</Link>
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </Tilt3DCard>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section id="cau-hoi" className="bg-surface py-14 lg:py-20">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
            <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="space-y-1.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-vpay-emerald">
                  Giải đáp nhanh
                </span>
                <h2 className="text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
                  Câu hỏi thường gặp
                </h2>
              </div>
              <Button variant="outline" size="sm" className="min-h-9" asChild>
                <Link href={VPAY_ROUTES.HELP}>
                  Mở Trung tâm trợ giúp
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>

            <FaqAccordion />
          </div>
        </section>

        {/* Final CTA Banner */}
        <section className="bg-surface pb-16 pt-4 lg:pb-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="relative overflow-hidden rounded-xl bg-primary p-8 text-center text-white shadow-elevated sm:p-12 lg:p-16">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-0 h-64 w-96 -translate-x-1/2 -translate-y-1/2 rounded-full bg-vpay-lime/25 blur-3xl"
              />
              <div className="relative z-10 mx-auto max-w-2xl space-y-5">
                <Badge variant="accent" className="mx-auto">
                  Sẵn sàng bảo vệ giao dịch của bạn
                </Badge>
                <h2 className="text-2xl font-bold leading-tight tracking-tight sm:text-4xl">
                  Tạo giao dịch bảo chứng hoặc tham gia bằng mã mời ngay hôm nay
                </h2>
                <p className="text-sm leading-relaxed text-white/75 sm:text-base">
                  Không giữ khóa bí mật, điều khoản rõ ràng ngay từ bước đầu, hậu kiểm đầy đủ trước khi hoàn tất.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <Button variant="accent" size="lg" asChild className="w-full sm:w-auto">
                    <Link href={VPAY_ROUTES.APP_TX_NEW}>
                      Tạo giao dịch mới
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    asChild
                    className="w-full border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white sm:w-auto"
                  >
                    <Link href={VPAY_ROUTES.JOIN_ROOT}>Nhập mã mời mua hàng</Link>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>
    </PublicFrame>
  );
}
