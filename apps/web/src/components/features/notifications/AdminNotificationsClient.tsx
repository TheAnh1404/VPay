"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Bell, CheckCircle2, Mail, RefreshCw, Send } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { NotificationsClient } from "@/app/app/notifications/NotificationsClient";
import { formatUnixTimestampVi } from "@/lib/formatters";
import { escrowService } from "@/services/escrow.service";
import type { MailDeliveryOverview } from "@/types/vpay";

export function AdminNotificationsClient() {
  const [scope, setScope] = useState<"target" | "all">("target");
  const [target, setTarget] = useState("");
  const [category, setCategory] = useState("SYSTEM");
  const [priority, setPriority] = useState("NORMAL");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [href, setHref] = useState("/app/notifications");
  const [sendEmail, setSendEmail] = useState(false);

  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState("");
  const [sendError, setSendError] = useState("");

  const [deliveries, setDeliveries] = useState<MailDeliveryOverview | null>(null);
  const [loadingDeliveries, setLoadingDeliveries] = useState(false);
  const [deliveriesError, setDeliveriesError] = useState("");

  const loadDeliveries = useCallback(async () => {
    setLoadingDeliveries(true);
    setDeliveriesError("");
    try {
      setDeliveries(await escrowService.adminGetMailDeliveries());
    } catch (err) {
      setDeliveriesError(
        err instanceof Error ? err.message : "Không tải được nhật ký gửi email."
      );
    } finally {
      setLoadingDeliveries(false);
    }
  }, []);

  useEffect(() => {
    void loadDeliveries();
  }, [loadDeliveries]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setSendResult("");
    setSendError("");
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
      setSendResult(
        `Đã phát ${res.sentCount} thông báo trong ứng dụng${
          res.queuedEmails > 0 ? ` và xếp hàng ${res.queuedEmails} email` : ""
        }.`
      );
      setTitle("");
      setMessage("");
      void loadDeliveries();
    } catch (err) {
      setSendError(
        err instanceof Error ? err.message : "Không thể gửi thông báo."
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <Tabs defaultValue="inbox" className="space-y-6">
      <TabsList className="grid w-full max-w-xl grid-cols-3">
        <TabsTrigger value="inbox">Hộp thông báo</TabsTrigger>
        <TabsTrigger value="compose">Gửi thông báo</TabsTrigger>
        <TabsTrigger value="deliveries">Hàng đợi Email</TabsTrigger>
      </TabsList>

      <TabsContent value="inbox">
        <NotificationsClient hideSettingsLink />
      </TabsContent>

      <TabsContent value="compose">
        <Card>
          <CardHeader className="border-b border-border pb-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Send className="h-4 w-4 text-vpay-emerald" />
              Gửi thông báo tới người dùng
            </CardTitle>
            <CardDescription>
              Phát thông báo trong ứng dụng (real-time SSE) và tùy chọn xếp hàng gửi Email HTML cho tài khoản đã xác minh.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            <form onSubmit={(e) => void handleSend(e)} className="space-y-4">
              {sendError && (
                <Alert variant="destructive">
                  <AlertDescription className="text-xs">{sendError}</AlertDescription>
                </Alert>
              )}
              {sendResult && (
                <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
                  <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
                  <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
                    {sendResult}
                  </AlertDescription>
                </Alert>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Phạm vi nhận</Label>
                  <Select
                    value={scope}
                    onValueChange={(v) => setScope(v as "target" | "all")}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="target">Tài khoản / Ví cụ thể</SelectItem>
                      <SelectItem value="all">Toàn bộ tài khoản</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Danh mục</Label>
                  <Select value={category} onValueChange={setCategory}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="SYSTEM">Hệ thống</SelectItem>
                      <SelectItem value="SECURITY">Bảo mật</SelectItem>
                      <SelectItem value="ESCROW">Ký quỹ</SelectItem>
                      <SelectItem value="SHIPPING">Vận chuyển</SelectItem>
                      <SelectItem value="DISPUTE">Khiếu nại</SelectItem>
                      <SelectItem value="FINANCE">Tài chính</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>Mức độ ưu tiên</Label>
                  <Select value={priority} onValueChange={setPriority}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NORMAL">Thông thường</SelectItem>
                      <SelectItem value="HIGH">Quan trọng</SelectItem>
                      <SelectItem value="URGENT">Khẩn cấp (Bật Toast nổi)</SelectItem>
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

              <div className="flex items-center justify-between rounded-xl border border-border bg-surface-low/50 p-3.5">
                <div>
                  <div className="text-sm font-semibold text-vpay-ink">
                    Gửi kèm qua Email
                  </div>
                  <p className="text-xs text-vpay-muted">
                    Xếp hàng gửi Email HTML cho các tài khoản đã xác minh email (khi mail relay đã cấu hình).
                  </p>
                </div>
                <Switch
                  checked={sendEmail}
                  onCheckedChange={setSendEmail}
                  aria-label="Gửi kèm qua Email"
                />
              </div>

              <Button type="submit" disabled={sending}>
                <Bell className="h-4 w-4" />
                {sending ? "Đang gửi..." : "Phát thông báo ngay"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="deliveries">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-4">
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
                <AlertDescription className="text-xs">{deliveriesError}</AlertDescription>
              </Alert>
            )}

            {deliveries && (
              <>
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-vpay-muted">
                    Email giao dịch &amp; thông báo ({deliveries.transactionMail.length})
                  </div>
                  {deliveries.transactionMail.length === 0 ? (
                    <p className="text-xs text-vpay-muted">Hàng đợi trống.</p>
                  ) : (
                    <div className="divide-y divide-border rounded-xl border border-border">
                      {deliveries.transactionMail.map((row) => (
                        <div
                          key={row.id}
                          className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2 font-semibold text-vpay-ink">
                              <span>{row.subject || row.kind}</span>
                              <Badge variant={row.sent_at ? "emerald" : row.last_error ? "destructive" : "warning"}>
                                {row.sent_at ? "Đã gửi" : row.last_error ? "Lỗi / Thử lại" : "Đang chờ"}
                              </Badge>
                            </div>
                            <div className="text-vpay-muted">
                              Người nhận: {row.email || "—"} • Thử: {row.attempts} lần
                              {row.sent_at
                                ? ` • Gửi lúc ${formatUnixTimestampVi(row.sent_at)}`
                                : ` • Thử lại lúc ${formatUnixTimestampVi(row.next_attempt)}`}
                            </div>
                            {row.last_error && (
                              <div className="text-[11px] text-vpay-danger">
                                Lỗi: {row.last_error}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-vpay-muted">
                    Email xác minh &amp; mật khẩu ({deliveries.accountMail.length})
                  </div>
                  {deliveries.accountMail.length === 0 ? (
                    <p className="text-xs text-vpay-muted">Hàng đợi trống.</p>
                  ) : (
                    <div className="divide-y divide-border rounded-xl border border-border">
                      {deliveries.accountMail.map((row) => (
                        <div
                          key={row.id}
                          className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2 font-semibold text-vpay-ink">
                              <span>{row.purpose}</span>
                              <Badge variant={row.sent_at ? "emerald" : row.last_error ? "destructive" : "warning"}>
                                {row.sent_at ? "Đã gửi" : row.last_error ? "Lỗi / Thử lại" : "Đang chờ"}
                              </Badge>
                            </div>
                            <div className="text-vpay-muted">
                              Email: {row.email || "—"} • Thử: {row.attempts} lần
                            </div>
                            {row.last_error && (
                              <div className="text-[11px] text-vpay-danger">
                                Lỗi: {row.last_error}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
