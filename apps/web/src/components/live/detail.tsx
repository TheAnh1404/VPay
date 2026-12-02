"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  Download,
  Lock,
  RefreshCw,
  Scale,
  ShieldCheck,
  Truck,
  Upload,
} from "lucide-react";
import { api, stellarService } from "@/services/stellar.service";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "./session";
import { walletForDeal } from "@/lib/wallet";
import { TermsDetails } from "./public";
import { inviteKey, TermsForm } from "./forms";
import { ReceiptRows } from "./user";
import {
  bodyOf,
  date,
  disputePhases,
  finalPhase,
  label,
  short,
  type Order,
} from "./model";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import {
  formatAssetFromBaseUnits,
  getUnixCountdownParts,
  parseAssetToBaseUnits,
} from "@/lib/formatters";
import {
  Events,
  Feedback,
  Field as Input,
  formValues,
  Loading,
  useRemote,
  useTask,
  type Values,
} from "./ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SharedTransactionTimeline } from "@/components/shared/SharedTransactionTimeline";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import { VPAY_ROUTES } from "@/lib/routes";

function Form({
  children,
  submitLabel,
  submit,
}: {
  children: ReactNode;
  submitLabel: string;
  submit: (v: Values) => void;
}) {
  return (
    <form className="space-y-3" onSubmit={(e) => submit(formValues(e))}>
      {children}
      <Button type="submit" variant="default" size="sm">
        {submitLabel}
      </Button>
    </form>
  );
}

function ShareInvite({ order, after }: { order: Order; after: () => void }) {
  const key = inviteKey(order.seller, order.id);
  const [token, setToken] = useState("");
  const t = useTask();

  useEffect(() => {
    try {
      setToken(sessionStorage.getItem(key) || "");
    } catch {
      setToken("");
    }
  }, [key]);

  const url =
    token && typeof window !== "undefined"
      ? window.location.origin + "/join/" + encodeURIComponent(token)
      : "";

  return (
    <Card id="invite">
      <CardHeader className="border-b border-border pb-3">
        <CardTitle className="text-base">Lời mời người mua</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pt-4">
        {url && (
          <label className="vp-field">
            Liên kết mời
            <input readOnly value={url} onFocus={(e) => e.target.select()} />
          </label>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {url && (
            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={() =>
                t.run(async () => {
                  await navigator.clipboard.writeText(url);
                  return "Đã sao chép liên kết.";
                })
              }
            >
              Sao chép
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={t.busy}
            onClick={() =>
              t.run(async () => {
                if (
                  !window.confirm(
                    "Tạo lời mời mới? Liên kết cũ và lượt giữ chỗ hiện tại sẽ hết hiệu lực."
                  )
                ) {
                  return;
                }
                const result = await api<{ invitation: string }>(
                  "transactions/" + encodeURIComponent(order.id) + "/invite",
                  {}
                );
                setToken(result.invitation);
                after();
                try {
                  sessionStorage.setItem(key, result.invitation);
                } catch {}
                return "Đã tạo liên kết mời mới.";
              })
            }
          >
            Đổi liên kết mời
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link
              href={
                token
                  ? `${VPAY_ROUTES.APP_TX_INVITE(order.id)}?token=${encodeURIComponent(token)}`
                  : VPAY_ROUTES.APP_TX_INVITE(order.id)
              }
            >
              Mở trang QR mời
            </Link>
          </Button>
        </div>
        <Feedback task={t} />
      </CardContent>
    </Card>
  );
}

function CaseNotes({ post }: { post: (op: string, body: unknown) => void }) {
  const [kind, setKind] = useState("InternalNote");
  return (
    <Form
      submitLabel="Lưu vào hồ sơ"
      submit={(b) =>
        post("notes", {
          ...b,
          kind,
          due: b.due ? Math.floor(new Date(b.due).getTime() / 1000) : undefined,
        })
      }
    >
      <label className="vp-field">
        Thao tác phân xử
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          {[
            "InternalNote",
            "AcceptAssignment",
            "DeclineAssignment",
            "EvidenceRequest",
            "DraftDecision",
          ].map((k) => (
            <option key={k} value={k}>
              {label(k)}
            </option>
          ))}
        </select>
      </label>
      {kind === "EvidenceRequest" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="vp-field">
            Bên cung cấp
            <select name="target">
              <option value="buyer">Người mua</option>
              <option value="seller">Người bán</option>
            </select>
          </label>
          <Input name="due" title="Hạn phản hồi" type="datetime-local" />
        </div>
      )}
      <Input name="content" title="Nội dung" multiline />
    </Form>
  );
}

export function Detail({ id }: { id: string }) {
  const { user: me } = useAccount();
  const router = useRouter();
  const remote = useRemote<Order>(
    "transactions/" + encodeURIComponent(id),
    12000
  );
  const task = useTask();
  const upload = useTask();
  const order = remote.data;
  const run = task.run;
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));

  const deadline =
    order?.phase === "Reserved" || order?.phase === "Processing"
      ? order.reserved_until
      : order?.deadline;

  useEffect(() => {
    if (!deadline || finalPhase(order?.phase ?? "")) return;
    const tick = () => setNow(Math.floor(Date.now() / 1000));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadline, order?.phase]);

  if (!order) return <Loading error={remote.error} retry={remote.refresh} />;

  const { phase } = order;
  const assetCode = getDealAsset(order);
  const principalMinor = getDealPrincipalMinor(order);
  const vndInfo = getDealVndInfo(order);
  const wallet = walletForDeal(me, order);
  const buyer = order.buyer === wallet;
  const seller = order.seller === wallet;
  const inCase = ["Disputed", "ReturnDisputed"].includes(phase);
  const editable = seller && ["AwaitingBuyer", "Reserved"].includes(phase);
  const pendingFund =
    phase === "Processing" ||
    order.receipts.some(
      (r) =>
        r.action === "fund" &&
        ["Prepared", "Submitted", "RecoveryRequired"].includes(r.status)
    );
  const assignedResolver =
    !!me.resolver && !me.disabled && !me.admin && order.assigned === me.address;
  const declined =
    assignedResolver &&
    order.history.some(
      (e) =>
        e.kind === "DeclineAssignment" &&
        e.actor === wallet &&
        bodyOf(e).revision === order.revision
    );
  const countdown = deadline ? getUnixCountdownParts(deadline) : null;
  const contractId = order.contract || stellarService.getContractAddress();

  const nextStep: Record<string, string> = {
    AwaitingBuyer: "Chia sẻ lời mời để người mua xem điều khoản.",
    Reserved: buyer
      ? "Kiểm tra số XLM và ký nạp bằng ví trước khi hết hạn giữ chỗ."
      : "Chờ người mua ký nạp và Stellar xác nhận.",
    Processing:
      "Kiểm tra lệnh nạp và theo dõi kết quả đối soát trước khi giao hàng.",
    Funded:
      "Người bán khai vận đơn và bàn giao kiện cho hãng vận chuyển mô phỏng.",
    CancelPending: "Chờ xác minh tình trạng bàn giao để xử lý yêu cầu hủy.",
    Shipped: "Theo dõi vận đơn đến khi hãng xác nhận đã giao.",
    Inspecting:
      "Người mua kiểm tra hàng và xác nhận hoặc khiếu nại trong hạn.",
    Disputed:
      "Các bên bổ sung chứng cứ. Người phân xử được giao hồ sơ xem xét kết luận.",
    ReturnRequired:
      "Người mua gửi trả theo kết luận và khai vận đơn hoàn.",
    ReturnInspect:
      "Người bán kiểm tra kiện hoàn và xác nhận hoặc khiếu nại trong hạn.",
    ReturnDisputed:
      "Người phân xử xem xét chứng cứ hàng hoàn trước khi quyết toán.",
    Released: "Đã giải ngân cho người bán. Xem biên nhận Stellar bên dưới.",
    Refunded: "Đã hoàn XLM cho người mua. Xem biên nhận Stellar bên dưới.",
    Split:
      "Đã phân chia XLM cho hai bên. Xem phân bổ và biên nhận bên dưới.",
    Cancelled: "Giao dịch đã hủy trước khi ký quỹ.",
  };

  const invoke = async (command: Record<string, unknown>) => {
    try {
      if (!wallet) throw new Error("Không tìm thấy ví của giao dịch.");
      const r = await stellarService.invoke(id, wallet, command);
      return label(r.status) + " · " + r.hash;
    } finally {
      remote.refresh();
    }
  };

  const sign = (command: Record<string, unknown>) =>
    run(() => invoke(command));

  const post = (op: string, body: unknown) =>
    run(async () => {
      await api("transactions/" + encodeURIComponent(id) + "/" + op, body);
      remote.refresh();
      return "Đã cập nhật giao dịch.";
    });

  return (
    <div className="space-y-6">
      {/* Header */}
      <Card>
        <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={phase} />
              <Badge variant="outline" className="font-mono-tabular">
                v{order.version} • rev {order.revision}
              </Badge>
              {order.assigned && (
                <Badge variant="secondary" className="font-mono-tabular">
                  Trọng tài: {short(order.assigned)}
                </Badge>
              )}
            </div>
            <h1 className="text-xl font-bold tracking-tight text-vpay-ink sm:text-2xl">
              {order.terms.title}
            </h1>
            <p className="font-mono-tabular text-xs text-vpay-muted">{id}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <EscrowAmount
              amount={principalMinor}
              asset={assetCode}
              vndAmount={vndInfo.vndAmount}
              vndLabelMode={vndInfo.mode}
              size="lg"
              showNetwork
            />
          </div>
        </CardContent>
      </Card>

      {/* Next step banner */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/5 p-4 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-vpay-emerald-deep">
            <ShieldCheck className="h-4 w-4" />
            Bước hiện tại
          </div>
          <p className="text-sm text-vpay-ink">{nextStep[phase]}</p>
        </div>
        {!!deadline && !finalPhase(phase) && countdown && (
          <div className="shrink-0 rounded-lg bg-primary px-3.5 py-2 text-right text-white">
            <div className="flex items-center justify-end gap-1 text-[11px] text-white/75">
              <Clock className="h-3 w-3" />
              {countdown.expired ? "Đã đến hạn xử lý" : countdown.label}
            </div>
            <div className="font-mono-tabular text-[11px] text-vpay-lime">
              {date(deadline)}
            </div>
          </div>
        )}
      </div>

      {/* Section Jump Bar */}
      <nav
        className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface-lowest px-4 py-2.5 text-xs font-semibold"
        aria-label="Trong giao dịch"
      >
        <a href="#actions" className="text-vpay-ink hover:text-vpay-emerald">
          Thao tác
        </a>
        <span className="text-vpay-muted">•</span>
        <a href="#terms" className="text-vpay-ink hover:text-vpay-emerald">
          Điều khoản
        </a>
        <span className="text-vpay-muted">•</span>
        <a href="#shipping" className="text-vpay-ink hover:text-vpay-emerald">
          Vận chuyển
        </a>
        <span className="text-vpay-muted">•</span>
        <a href="#evidence" className="text-vpay-ink hover:text-vpay-emerald">
          Chứng cứ ({order.evidence.length})
        </a>
        <span className="text-vpay-muted">•</span>
        <a href="#receipts" className="text-vpay-ink hover:text-vpay-emerald">
          Biên nhận
        </a>
        <span className="text-vpay-muted">•</span>
        <a href="#history" className="text-vpay-ink hover:text-vpay-emerald">
          Lịch sử ({order.history.length})
        </a>
      </nav>

      {/* Shared Lifecycle Map */}
      <SharedTransactionTimeline
        currentStatus={phase}
        txCode={short(id)}
        stellarContractId={contractId}
        defaultView="normal"
        compact
      />

      {/* Financial Snapshot */}
      <Card>
        <CardHeader className="border-b border-border pb-3">
          <CardTitle className="text-base">Trạng thái ký quỹ &amp; Các bên</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg bg-surface-low p-3 text-xs">
            <div className="text-vpay-muted">Người bán</div>
            <div className="mt-1 font-mono-tabular font-semibold text-vpay-ink" title={order.seller}>
              {short(order.seller)}
            </div>
          </div>
          <div className="rounded-lg bg-surface-low p-3 text-xs">
            <div className="text-vpay-muted">Người mua</div>
            <div className="mt-1 font-mono-tabular font-semibold text-vpay-ink" title={order.buyer ?? ""}>
              {order.buyer ? short(order.buyer) : "Chưa tham gia"}
            </div>
          </div>
          <div className="rounded-lg bg-surface-low p-3 text-xs">
            <div className="text-vpay-muted">Đang khóa trong escrow</div>
            <div className="mt-1 font-mono-tabular font-bold text-vpay-ink">
              {formatAssetFromBaseUnits(
                order.financial.lockedMinor || order.financial.lockedStroops,
                assetCode,
                { showUnit: true }
              )}
            </div>
          </div>
          <div className="rounded-lg bg-surface-low p-3 text-xs">
            <div className="text-vpay-muted">Đã giải ngân (Mua / Bán)</div>
            <div className="mt-1 font-mono-tabular font-semibold text-vpay-ink">
              {formatAssetFromBaseUnits(
                order.financial.paidBuyerMinor ||
                  order.financial.paidBuyerStroops,
                assetCode
              )}{" "}
              /{" "}
              {formatAssetFromBaseUnits(
                order.financial.paidSellerMinor ||
                  order.financial.paidSellerStroops,
                assetCode,
                { showUnit: true }
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {editable && <ShareInvite key={id} order={order} after={remote.refresh} />}

      {/* Terms */}
      <Card id="terms">
        <CardHeader className="border-b border-border pb-3">
          <CardTitle className="text-base">Điều khoản · v{order.version}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <TermsDetails t={order.terms} />
          {editable && (
            <details className="rounded-lg border border-border bg-surface-low p-3">
              <summary className="cursor-pointer text-xs font-semibold text-vpay-ink">
                Chỉnh sửa điều khoản (tạo phiên bản mới)
              </summary>
              <div className="mt-4">
                <TermsForm
                  key={order.version}
                  order={order}
                  after={remote.refresh}
                />
              </div>
            </details>
          )}
        </CardContent>
      </Card>

      {/* Actions */}
      <Card id="actions">
        <CardHeader className="border-b border-border pb-3">
          <CardTitle className="text-base">Xử lý giao dịch &amp; Ký Soroban</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5 pt-4">
          <fieldset className="space-y-4" disabled={task.busy}>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => post("reconcile", {})}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Đối soát Stellar
              </Button>

              {buyer &&
                !me.disabled &&
                !pendingFund &&
                order.reserved_until > now &&
                order.phase === "Reserved" && (
                  <Button
                    type="button"
                    variant="accent"
                    size="sm"
                    onClick={() =>
                      sign({
                        action: "fund",
                        version: order.version,
                        hash: order.hash,
                        ...(order.activeQuote ? { quoteId: order.activeQuote.id } : {}),
                      })
                    }
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Ký nạp{" "}
                    {formatAssetFromBaseUnits(principalMinor, assetCode, {
                      showUnit: true,
                    })}
                  </Button>
                )}

              {buyer && phase === "Funded" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => sign({ action: "request_cancel" })}
                >
                  Yêu cầu hủy
                </Button>
              )}

              {buyer && phase === "Reserved" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    run(async () => {
                      await api(
                        "transactions/" + encodeURIComponent(id) + "/leave",
                        {}
                      );
                      router.replace("/app/transactions");
                    })
                  }
                >
                  Rời giao dịch
                </Button>
              )}

              {seller && ["AwaitingBuyer", "Reserved"].includes(order.phase) && (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    if (window.confirm("Hủy giao dịch này?")) {
                      void post("cancel", {});
                    }
                  }}
                >
                  Hủy giao dịch
                </Button>
              )}

              {((buyer && phase === "Inspecting") ||
                (seller && phase === "ReturnInspect")) && (
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Xác nhận hàng đúng và quyết toán ngay? Chuyển tiền đã xác nhận trên Stellar là không thể đảo ngược."
                      )
                    ) {
                      void sign({ action: "release", confirm: true });
                    }
                  }}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Xác nhận hàng và quyết toán
                </Button>
              )}
            </div>

            <section id="shipping" className="space-y-3 rounded-xl border border-border bg-surface-low/50 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-vpay-ink">
                <Truck className="h-4 w-4 text-vpay-emerald" />
                Vận chuyển mô phỏng
              </div>
              {!order.shipments.length && (
                <p className="text-xs text-vpay-muted">Chưa có vận đơn.</p>
              )}
              {((seller &&
                phase === "Funded" &&
                !order.shipments.some((s) => s.leg === "outbound")) ||
                (buyer &&
                  phase === "ReturnRequired" &&
                  !order.shipments.some((s) => s.leg === "return"))) && (
                <Form
                  submitLabel="Khai báo vận đơn mô phỏng"
                  submit={(v) =>
                    post("shipment", {
                      tracking: v.tracking,
                      leg: seller ? "outbound" : "return",
                    })
                  }
                >
                  <Input name="tracking" title="Mã vận đơn" />
                </Form>
              )}
              {order.shipments.map((s) => (
                <div
                  key={s.leg}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-lowest px-3 py-2 text-xs"
                >
                  <span className="font-medium text-vpay-ink">
                    {s.leg === "return" ? "Hàng hoàn" : "Giao đi"} ·{" "}
                    <code className="font-mono-tabular">{s.tracking}</code>
                    {s.last_at ? ` · ${date(s.last_at)}` : ""}
                  </span>
                  <StatusBadge status={s.status} />
                </div>
              ))}
            </section>

            {(buyer || seller) &&
              (phase !== "ReturnInspect" || seller) &&
              (!["Inspecting", "ReturnInspect"].includes(order.phase) ||
                now < order.deadline) &&
              (phase !== "ReturnRequired" || now >= order.deadline) &&
              [
                "Funded",
                "Shipped",
                "CancelPending",
                "Inspecting",
                "ReturnRequired",
                "ReturnInspect",
              ].includes(order.phase) && (
                <details className="rounded-xl border border-border p-4">
                  <summary className="cursor-pointer text-xs font-semibold text-vpay-danger">
                    Mở khiếu nại on-chain
                  </summary>
                  <div className="mt-3">
                    <Form
                      submitLabel="Ký yêu cầu khóa quyết toán"
                      submit={(v) => sign({ action: "dispute", ...v })}
                    >
                      <Input name="reason" title="Lý do" />
                      <Input name="request" title="Yêu cầu xử lý" />
                    </Form>
                  </div>
                </details>
              )}

            {disputePhases.includes(phase) && (buyer || seller) && (
              <div className="rounded-xl border border-border p-4">
                <Form
                  submitLabel="Gửi phản hồi hồ sơ"
                  submit={(v) =>
                    post("notes", { kind: "Response", content: v.content })
                  }
                >
                  <Input name="content" title="Ý kiến hoặc giải trình" multiline />
                </Form>
              </div>
            )}

            {inCase && me.admin && !me.disabled && (
              <div className="rounded-xl border border-border bg-surface-low p-4">
                <div className="mb-2 text-xs font-bold uppercase text-vpay-ink">
                  Quản trị: Phân công Trọng tài viên
                </div>
                <Form
                  submitLabel="Ký phân công"
                  submit={(v) => sign({ action: "assign", ...v })}
                >
                  <Input
                    name="resolver"
                    title="Địa chỉ người phân xử đã cấp quyền"
                  />
                </Form>
              </div>
            )}

            {declined && (
              <p className="text-xs font-medium text-amber-700">
                Hồ sơ đang chờ phân công lại.
              </p>
            )}

            {inCase && assignedResolver && !declined && (
              <div className="rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/[0.04] p-4">
                <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase text-vpay-emerald-deep">
                  <Scale className="h-4 w-4" />
                  Trọng tài: Ký phán quyết Soroban
                </div>
                <Form
                  submitLabel="Ký quyết định"
                  submit={(v) =>
                    run(async () => {
                      const buyerShare = parseAssetToBaseUnits(
                        v.buyerShare,
                        assetCode
                      );
                      const sellerShare =
                        BigInt(principalMinor) - BigInt(buyerShare);
                      if (sellerShare < 0n) {
                        throw new Error("Khoản hoàn vượt quá tài sản ký quỹ.");
                      }
                      if (v.needsReturn && buyerShare === "0") {
                        throw new Error(
                          `Kết luận trả hàng cần ghi số ${assetCode} hoàn cho người mua.`
                        );
                      }
                      const when = v.needsReturn
                        ? "sau khi hoàn tất nghĩa vụ trả hàng"
                        : "ngay khi Stellar xác nhận";
                      if (
                        !window.confirm(
                          `Xác nhận phân bổ ${formatAssetFromBaseUnits(buyerShare, assetCode, { showUnit: true })} cho người mua và ${formatAssetFromBaseUnits(sellerShare, assetCode, { showUnit: true })} cho người bán ${when}?`
                        )
                      ) {
                        return;
                      }
                      return invoke({
                        action: "decide",
                        rationale: v.rationale,
                        buyerShare,
                        needsReturn: v.needsReturn === "on",
                        revision: order.revision,
                      });
                    })
                  }
                >
                  <Input name="rationale" title="Căn cứ kết luận" multiline />
                  <Input
                    name="buyerShare"
                    title={`Khoản hoàn người mua (${assetCode})`}
                    value="0"
                  />
                  {phase === "Disputed" && (
                    <label className="flex items-center gap-2 text-xs font-medium text-vpay-ink">
                      <input type="checkbox" name="needsReturn" /> Yêu cầu trả
                      hàng trước khi quyết toán
                    </label>
                  )}
                </Form>
              </div>
            )}

            {disputePhases.includes(phase) && assignedResolver && (
              <div className="rounded-xl border border-border p-4">
                <CaseNotes post={post} />
              </div>
            )}
          </fieldset>
          <Feedback task={task} />
        </CardContent>
      </Card>

      {/* Terms History */}
      <details className="rounded-xl border border-border bg-surface-lowest p-4 shadow-card">
        <summary className="cursor-pointer text-sm font-semibold text-vpay-ink">
          Phiên bản điều khoản ({order.termsHistory.length}) và lượt chấp nhận (
          {order.acceptances.length})
        </summary>
        <div className="mt-4 space-y-3">
          {order.termsHistory.map((v) => (
            <details
              key={v.version}
              className="rounded-lg border border-border bg-surface-low p-3"
            >
              <summary className="cursor-pointer text-xs font-semibold text-vpay-ink">
                Phiên bản v{v.version}
              </summary>
              <div className="mt-2 space-y-2">
                <TermsDetails t={JSON.parse(v.body)} />
                <p className="break-all font-mono-tabular text-[11px] text-vpay-muted">
                  Hash: {v.hash}
                </p>
              </div>
            </details>
          ))}
          {order.acceptances.map((a, i) => (
            <p
              key={i}
              className="break-all font-mono-tabular text-xs text-vpay-muted"
            >
              {a.buyer} · v{a.version} · {date(a.accepted)}
            </p>
          ))}
        </div>
      </details>

      {/* Receipts */}
      <Card id="receipts">
        <CardHeader className="border-b border-border pb-3">
          <CardTitle className="text-base">Biên nhận Stellar</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 pt-4">
          <ReceiptRows rows={order.receipts} />
          {order.ledgerReceipts.map((r) => (
            <div
              key={r.revision}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-low p-3 text-xs"
            >
              <div>
                <strong className="text-vpay-ink">{label(r.phase)}</strong>
                <div className="font-mono-tabular text-[11px] text-vpay-muted">
                  Ledger {r.ledger} · v{r.revision} · {date(r.at)}
                </div>
              </div>
              {r.hash && <StellarTxBadge hash={r.hash} label="Tx" />}
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Evidence */}
      <Card id="evidence">
        <CardHeader className="border-b border-border pb-3">
          <CardTitle className="text-base">Chứng cứ ({order.evidence.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 pt-4">
          {order.evidence.map((e) => (
            <div
              key={e.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-low p-3 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="font-semibold text-vpay-ink">{e.name}</div>
                <div className="font-mono-tabular text-[11px] text-vpay-muted">
                  {short(e.actor)} · {date(e.at)}
                </div>
                <div className="break-all font-mono-tabular text-[10px] text-vpay-muted">
                  SHA-256: {e.hash}
                </div>
              </div>
              <Button asChild variant="outline" size="sm">
                <a href={escrowService.getEvidenceDownloadUrl(id, e.id)}>
                  <Download className="h-3.5 w-3.5" />
                  Tải về
                </a>
              </Button>
            </div>
          ))}
          <fieldset disabled={upload.busy}>
            {(seller || (buyer && order.revision > 0)) &&
              !finalPhase(order.phase) && (
                <label className="flex cursor-pointer flex-col gap-2 rounded-lg border border-dashed border-border p-3 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-vpay-ink">
                    <Upload className="h-4 w-4 text-vpay-emerald" />
                    Nộp chứng cứ (PNG, JPEG, PDF, WebM · tối đa 5 MiB)
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,application/pdf,video/webm"
                    className="block w-full"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (!f) return;
                      void upload.run(async () => {
                        if (f.size > 5242880) throw new Error("Tệp quá lớn");
                        const base64 = await new Promise<string>(
                          (resolve, reject) => {
                            const reader = new FileReader();
                            reader.onload = () =>
                              resolve(String(reader.result).split(",")[1]);
                            reader.onerror = reject;
                            reader.readAsDataURL(f);
                          }
                        );
                        await api(
                          "transactions/" +
                            encodeURIComponent(id) +
                            "/evidence",
                          {
                            base64,
                            type: f.type,
                            name: f.name,
                          }
                        );
                        remote.refresh();
                        return "Đã nộp chứng cứ.";
                      });
                    }}
                  />
                </label>
              )}
          </fieldset>
          <Feedback task={upload} />
        </CardContent>
      </Card>

      {/* History */}
      <Card id="history">
        <CardHeader className="border-b border-border pb-3">
          <CardTitle className="text-base">Lịch sử giao dịch</CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          <Events rows={order.history} />
        </CardContent>
      </Card>
    </div>
  );
}
