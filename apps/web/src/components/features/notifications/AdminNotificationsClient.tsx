"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Eye,
  Mail,
  RefreshCw,
  Send,
  WalletCards,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { Pagination } from "@/components/shared/Pagination";
import { ResponsiveTable } from "@/components/shared/ResponsiveTable";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { NotificationsClient } from "@/app/app/notifications/NotificationsClient";
import { useAccount } from "@/components/live/session";
import { errorMessage, isFreshAuthError } from "@/lib/errors";
import { formatUnixTimestampVi } from "@/lib/formatters";
import { escrowService } from "@/services/escrow.service";
import type { MailDeliveryOverview, MailDeliveryRow } from "@/types/vpay";

const CATEGORY_LABELS: Record<string, string> = {
  SYSTEM: "Hệ thống",
  SECURITY: "Bảo mật",
  ESCROW: "Ký quỹ",
  SHIPPING: "Vận chuyển",
  DISPUTE: "Khiếu nại",
  FINANCE: "Tài chính",
};

const PRIORITY_LABELS: Record<string, string> = {
  NORMAL: "Thông thường",
  HIGH: "Quan trọng",
  URGENT: "Khẩn cấp (Bật Toast nổi)",
};

const MAIL_PAGE_SIZE = 10;

export function AdminNotificationsClient() {
  const session = useAccount();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<"inbox" | "compose" | "deliveries">("inbox");

  const [scope, setScope] = useState<"target" | "all">("target");
  const [target, setTarget] = useState("");
  const [category, setCategory] = useState("SYSTEM");
  const [priority, setPriority] = useState("NORMAL");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [href, setHref] = useState("/app/notifications");
  const [sendEmail, setSendEmail] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState("");
  const [sendError, setSendError] = useState("");
  const [sendNeedsReauth, setSendNeedsReauth] = useState(false);

  const [deliveries, setDeliveries] = useState<MailDeliveryOverview | null>(null);
  const [loadingDeliveries, setLoadingDeliveries] = useState(false);
  const [deliveriesError, setDeliveriesError] = useState("");
  const [deliveriesNeedsReauth, setDeliveriesNeedsReauth] = useState(false);
  const [txMailPage, setTxMailPage] = useState(1);
  const [acctMailPage, setAcctMailPage] = useState(1);

  const loadDeliveries = useCallback(async () => {
    setLoadingDeliveries(true);
    setDeliveriesError("");
    setDeliveriesNeedsReauth(false);
    try {
      const data = await escrowService.adminGetMailDeliveries();
      setDeliveries(data);
      setTxMailPage(1);
      setAcctMailPage(1);
    } catch (err) {
      if (isFreshAuthError(err)) setDeliveriesNeedsReauth(true);
      setDeliveriesError(
        errorMessage(err, "Không tải được nhật ký gửi email.")
      );
    } finally {
      setLoadingDeliveries(false);
    }
  }, []);

  useEffect(() => {
    void loadDeliveries();
  }, [loadDeliveries]);

  const requiresConfirm =
    scope === "all" || priority === "URGENT" || sendEmail;

  const audienceSummary =
    scope === "all"
      ? "Toàn bộ tài khoản trên hệ thống VPay"
      : `Người nhận chỉ định: ${target.trim() || "Chưa nhập"}`;

  const channelsList = useMemo(() => {
    const list = ["Thông báo trong ứng dụng (SSE thời gian thực)"];
    if (priority === "URGENT") {
      list.push("Toast nổi khẩn cấp trên màn hình người dùng");
    }
    if (sendEmail) {
      list.push("Hàng đợi Email HTML (tới email đã xác minh)");
    }
    return list;
  }, [priority, sendEmail]);

  const executeSend = async () => {
    setSending(true);
    setSendResult("");
    setSendError("");
    setSendNeedsReauth(false);
    try {
      const res = await escrowService.adminSendNotification({
        scope,
        target: scope === "target" ? target.trim() : undefined,
        category,
        priority,
        title: title.trim(),
        message: message.trim(),
        href: href.trim() || "/app/notifications",
        sendEmail,
      });
      const summary = `Đã phát ${res.sentCount} thông báo trong ứng dụng${
        res.queuedEmails > 0 ? ` và xếp hàng ${res.queuedEmails} email` : ""
      }.`;
      setSendResult(summary);
      setTitle("");
      setMessage("");
      setConfirmOpen(false);
      pushToast({
        tone: "emerald",
        title: "Đã phát thông báo thành công",
        description: summary,
      });
      void loadDeliveries();
    } catch (err) {
      if (isFreshAuthError(err)) setSendNeedsReauth(true);
      setSendError(errorMessage(err, "Không thể gửi thông báo."));
      setConfirmOpen(false);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSendResult("");
    setSendError("");
    setSendNeedsReauth(false);

    if (scope === "target" && !target.trim()) {
      setSendError("Vui lòng nhập email, địa chỉ ví Stellar hoặc Account ID.");
      return;
    }
    if (!title.trim() || !message.trim()) {
      setSendError("Vui lòng nhập đầy đủ tiêu đề và nội dung thông báo.");
      return;
    }

    if (requiresConfirm) {
      setConfirmOpen(true);
      return;
    }

    void executeSend();
  };

  const handleReauth = (source: "send" | "deliveries") => {
    void session
      .connect()
      .then(() => {
        setSendNeedsReauth(false);
        setDeliveriesNeedsReauth(false);
        setSendError("");
        setDeliveriesError("");
        void loadDeliveries();
      })
      .catch((err: unknown) => {
        const msg = errorMessage(err, "Không thể xác thực lại ví Admin.");
        if (source === "deliveries") {
          setDeliveriesError(msg);
        } else {
          setSendError(msg);
        }
      });
  };

  const txMailRows = deliveries?.transactionMail ?? [];
  const txMailPageCount = Math.max(1, Math.ceil(txMailRows.length / MAIL_PAGE_SIZE));
  const pagedTxMail = txMailRows.slice(
    (txMailPage - 1) * MAIL_PAGE_SIZE,
    txMailPage * MAIL_PAGE_SIZE
  );

  const acctMailRows = deliveries?.accountMail ?? [];
  const acctMailPageCount = Math.max(1, Math.ceil(acctMailRows.length / MAIL_PAGE_SIZE));
  const pagedAcctMail = acctMailRows.slice(
    (acctMailPage - 1) * MAIL_PAGE_SIZE,
    acctMailPage * MAIL_PAGE_SIZE
  );

  return (
    <div className="space-y-6">
      <SegmentedTabs
        value={tab}
        onValueChange={setTab}
        ariaLabel="Khu vực thông báo quản trị"
        items={[
          { value: "inbox", label: "Hộp thông báo" },
          { value: "compose", label: "Gửi thông báo" },
          {
            value: "deliveries",
            label: "Hàng đợi Email",
            count: deliveries
              ? deliveries.transactionMail.length + deliveries.accountMail.length
              : undefined,
          },
        ]}
      />

      {tab === "inbox" && <NotificationsClient hideSettingsLink />}

      {tab === "compose" && (
        <div className="grid gap-6 lg:grid-cols-5">
          <Card className="lg:col-span-3">
            <CardHeader className="border-b border-border pb-4">
              <CardTitle className="flex items-center gap-2 text-base">
                <Send className="h-4 w-4 text-vpay-emerald" />
                Gửi thông báo tới người dùng
              </CardTitle>
              <CardDescription>
                Phát thông báo trong ứng dụng theo thời gian thực và tùy chọn xếp
                hàng gửi Email HTML cho tài khoản đã xác minh.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              <form onSubmit={handleSubmit} className="space-y-4">
                {sendError && (
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>Không thể gửi thông báo</AlertTitle>
                    <AlertDescription className="space-y-2 text-xs">
                      <p>{sendError}</p>
                      {sendNeedsReauth && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleReauth("send")}
                          className="min-h-9"
                        >
                          <WalletCards className="h-4 w-4" />
                          Xác thực lại ví Admin
                        </Button>
                      )}
                    </AlertDescription>
                  </Alert>
                )}

                {sendResult && (
                  <Alert variant="emerald">
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
                      {sendResult}
                    </AlertDescription>
                  </Alert>
                )}

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="admin-notif-scope">Phạm vi nhận</Label>
                    <Select
                      value={scope}
                      onValueChange={(v) => setScope(v as "target" | "all")}
                    >
                      <SelectTrigger id="admin-notif-scope">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="target">Tài khoản / Ví cụ thể</SelectItem>
                        <SelectItem value="all">Toàn bộ tài khoản</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="admin-notif-category">Danh mục</Label>
                    <Select value={category} onValueChange={setCategory}>
                      <SelectTrigger id="admin-notif-category">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                          <SelectItem key={k} value={k}>
                            {lbl}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="admin-notif-priority">Mức độ ưu tiên</Label>
                    <Select value={priority} onValueChange={setPriority}>
                      <SelectTrigger id="admin-notif-priority">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(PRIORITY_LABELS).map(([k, lbl]) => (
                          <SelectItem key={k} value={k}>
                            {lbl}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {scope === "target" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="admin-notif-target">
                      Email, địa chỉ ví Stellar (G...) hoặc Account ID
                    </Label>
                    <Input
                      id="admin-notif-target"
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                      placeholder="vd: buyer@example.com hoặc G..."
                      required
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="admin-notif-title">Tiêu đề thông báo</Label>
                    <Input
                      id="admin-notif-title"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      maxLength={120}
                      placeholder="vd: Bảo trì đối soát Testnet lúc 23:00"
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="admin-notif-href">Đường dẫn khi nhấn vào</Label>
                    <Input
                      id="admin-notif-href"
                      value={href}
                      onChange={(e) => setHref(e.target.value)}
                      placeholder="/app/notifications"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="admin-notif-message">Nội dung chi tiết</Label>
                  <Textarea
                    id="admin-notif-message"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    maxLength={1000}
                    rows={4}
                    placeholder="Nhập nội dung thông báo gửi tới người dùng..."
                    required
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-low/50 p-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-vpay-ink">
                      Gửi kèm qua Email
                    </div>
                    <p className="text-xs text-vpay-muted">
                      Xếp hàng gửi Email HTML cho các tài khoản đã xác minh email (khi
                      mail relay đã cấu hình).
                    </p>
                  </div>
                  <Switch
                    checked={sendEmail}
                    onCheckedChange={setSendEmail}
                    aria-label="Gửi kèm qua Email"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="text-xs text-vpay-muted">
                    {requiresConfirm
                      ? "Thao tác diện rộng / khẩn cấp / email sẽ mở hộp thoại xác nhận trước khi phát."
                      : "Gửi trực tiếp tới 1 người nhận trong ứng dụng."}
                  </span>
                  <Button type="submit" disabled={sending} className="min-h-10">
                    <Bell className="h-4 w-4" />
                    {sending
                      ? "Đang gửi..."
                      : requiresConfirm
                        ? "Xem trước & Xác nhận gửi"
                        : "Phát thông báo ngay"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Live Broadcast Preview */}
          <Card className="lg:col-span-2">
            <CardHeader className="border-b border-border pb-4">
              <CardTitle className="flex items-center gap-2 text-base">
                <Eye className="h-4 w-4 text-vpay-emerald" />
                Xem trước tin phát
              </CardTitle>
              <CardDescription>
                Mô phỏng thẻ thông báo và phạm vi kênh gửi trước khi xác nhận.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-5">
              <div className="space-y-2 rounded-xl border border-border bg-surface-low/50 p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-vpay-muted">Phạm vi:</span>
                  <Badge variant={scope === "all" ? "destructive" : "secondary"}>
                    {scope === "all" ? "Toàn bộ hệ thống" : "Cá nhân"}
                  </Badge>
                </div>
                <p className="break-words font-medium text-vpay-ink">
                  {audienceSummary}
                </p>
                <div className="border-t border-border/60 pt-2">
                  <span className="font-semibold text-vpay-muted">Kênh phát:</span>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-vpay-ink">
                    {channelsList.map((ch) => (
                      <li key={ch}>{ch}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-surface-lowest p-4 shadow-card">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">
                    {CATEGORY_LABELS[category] ?? category}
                  </Badge>
                  <Badge
                    variant={
                      priority === "URGENT"
                        ? "destructive"
                        : priority === "HIGH"
                          ? "warning"
                          : "secondary"
                    }
                  >
                    {priority === "URGENT"
                      ? "Khẩn cấp"
                      : priority === "HIGH"
                        ? "Quan trọng"
                        : "Thông thường"}
                  </Badge>
                  {sendEmail && (
                    <Badge variant="emerald">Kèm Email</Badge>
                  )}
                </div>

                <h3 className="mt-2.5 break-words text-sm font-bold text-vpay-ink">
                  {title.trim() || "Tiêu đề thông báo sẽ hiển thị tại đây"}
                </h3>
                <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-vpay-muted">
                  {message.trim() ||
                    "Nội dung chi tiết thông báo dành cho người nhận sẽ hiển thị tại đây."}
                </p>
                <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-vpay-muted">
                  <span className="font-mono-tabular truncate">
                    Đích: {href.trim() || "/app/notifications"}
                  </span>
                  <span className="font-semibold text-vpay-emerald">
                    Xem chi tiết →
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "deliveries" && (
        <Card>
          <CardHeader className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Mail className="h-4 w-4 text-vpay-emerald" />
                Trạng thái hàng đợi Email Relay
              </CardTitle>
              <CardDescription>
                50 tác vụ email giao dịch và 30 tác vụ email tài khoản gần nhất.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loadingDeliveries}
              onClick={() => void loadDeliveries()}
              className="min-h-9 self-start sm:self-auto"
            >
              <RefreshCw
                className={`h-4 w-4 ${loadingDeliveries ? "animate-spin" : ""}`}
              />
              Làm mới
            </Button>
          </CardHeader>
          <CardContent className="space-y-6 pt-5">
            {deliveriesError && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription className="space-y-2 text-xs">
                  <p>{deliveriesError}</p>
                  {deliveriesNeedsReauth && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleReauth("deliveries")}
                      className="min-h-9"
                    >
                      <WalletCards className="h-4 w-4" />
                      Xác thực lại ví Admin
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}

            {deliveries && (
              <>
                <div className="space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-vpay-muted">
                    Email giao dịch &amp; thông báo ({txMailRows.length})
                  </div>
                  <ResponsiveTable<MailDeliveryRow>
                    rows={pagedTxMail}
                    getKey={(row) => row.id}
                    empty={
                      <p className="text-xs text-vpay-muted">Hàng đợi trống.</p>
                    }
                    columns={[
                      {
                        key: "subject",
                        header: "Tiêu đề / Loại",
                        cell: (row) => (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-vpay-ink">
                              {row.subject || row.kind}
                            </div>
                            {row.last_error && (
                              <div className="text-xs text-vpay-danger">
                                Lỗi: {row.last_error}
                              </div>
                            )}
                          </div>
                        ),
                      },
                      {
                        key: "email",
                        header: "Người nhận",
                        cell: (row) => (
                          <span className="text-xs text-vpay-muted">
                            {row.email || "—"}
                          </span>
                        ),
                      },
                      {
                        key: "status",
                        header: "Trạng thái",
                        cell: (row) => (
                          <Badge
                            variant={
                              row.sent_at
                                ? "emerald"
                                : row.last_error
                                  ? "destructive"
                                  : "warning"
                            }
                          >
                            {row.sent_at
                              ? "Đã gửi"
                              : row.last_error
                                ? "Lỗi / Thử lại"
                                : "Đang chờ"}
                          </Badge>
                        ),
                      },
                      {
                        key: "attempts",
                        header: "Thử",
                        cell: (row) => (
                          <span className="font-mono-tabular text-xs">
                            {row.attempts} lần
                          </span>
                        ),
                      },
                      {
                        key: "time",
                        header: "Thời gian",
                        cell: (row) => (
                          <span className="font-mono-tabular text-xs text-vpay-muted">
                            {row.sent_at
                              ? `Gửi lúc ${formatUnixTimestampVi(row.sent_at)}`
                              : `Thử lại ${formatUnixTimestampVi(row.next_attempt)}`}
                          </span>
                        ),
                      },
                    ]}
                  />
                  <Pagination
                    page={txMailPage}
                    pageCount={txMailPageCount}
                    onPageChange={setTxMailPage}
                  />
                </div>

                <div className="space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-vpay-muted">
                    Email xác minh &amp; mật khẩu ({acctMailRows.length})
                  </div>
                  <ResponsiveTable<MailDeliveryRow>
                    rows={pagedAcctMail}
                    getKey={(row) => row.id}
                    empty={
                      <p className="text-xs text-vpay-muted">Hàng đợi trống.</p>
                    }
                    columns={[
                      {
                        key: "purpose",
                        header: "Mục đích",
                        cell: (row) => (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-vpay-ink">
                              {row.purpose}
                            </div>
                            {row.last_error && (
                              <div className="text-xs text-vpay-danger">
                                Lỗi: {row.last_error}
                              </div>
                            )}
                          </div>
                        ),
                      },
                      {
                        key: "email",
                        header: "Email",
                        cell: (row) => (
                          <span className="text-xs text-vpay-muted">
                            {row.email || "—"}
                          </span>
                        ),
                      },
                      {
                        key: "status",
                        header: "Trạng thái",
                        cell: (row) => (
                          <Badge
                            variant={
                              row.sent_at
                                ? "emerald"
                                : row.last_error
                                  ? "destructive"
                                  : "warning"
                            }
                          >
                            {row.sent_at
                              ? "Đã gửi"
                              : row.last_error
                                ? "Lỗi / Thử lại"
                                : "Đang chờ"}
                          </Badge>
                        ),
                      },
                      {
                        key: "attempts",
                        header: "Thử",
                        cell: (row) => (
                          <span className="font-mono-tabular text-xs">
                            {row.attempts} lần
                          </span>
                        ),
                      },
                    ]}
                  />
                  <Pagination
                    page={acctMailPage}
                    pageCount={acctMailPageCount}
                    onPageChange={setAcctMailPage}
                  />
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Xác nhận phát thông báo hệ thống"
        description="Vui lòng kiểm tra đối tượng nhận, kênh phát và nội dung trước khi xác nhận gửi."
        tone={scope === "all" || priority === "URGENT" ? "destructive" : "default"}
        confirmLabel="Xác nhận phát thông báo"
        busy={sending}
        acknowledgeLabel={
          scope === "all"
            ? "Tôi xác nhận phát thông báo này tới toàn bộ tài khoản trên hệ thống VPay."
            : undefined
        }
        onConfirm={executeSend}
      >
        <div className="space-y-2.5 text-xs">
          <div>
            <span className="font-semibold text-vpay-muted">Đối tượng nhận: </span>
            <span className="font-semibold text-vpay-ink">{audienceSummary}</span>
          </div>
          <div>
            <span className="font-semibold text-vpay-muted">Kênh phát: </span>
            <span className="font-medium text-vpay-ink">
              {channelsList.join(" + ")}
            </span>
          </div>
          <div>
            <span className="font-semibold text-vpay-muted">Mức ưu tiên: </span>
            <span className="font-semibold text-vpay-ink">
              {PRIORITY_LABELS[priority] ?? priority}
            </span>
          </div>
          <div className="rounded-lg border border-border bg-surface-lowest p-3">
            <div className="font-bold text-vpay-ink">{title.trim()}</div>
            <p className="mt-1 whitespace-pre-wrap break-words text-vpay-muted">
              {message.trim()}
            </p>
          </div>
        </div>
      </ConfirmActionDialog>
    </div>
  );
}
