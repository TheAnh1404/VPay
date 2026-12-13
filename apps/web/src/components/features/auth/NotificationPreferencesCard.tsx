"use client";

import { useEffect, useState } from "react";
import { Bell, CheckCircle2, Mail, Send, Sparkles } from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/errors";
import { escrowService } from "@/services/escrow.service";
import type { NotificationPreferences } from "@/types/vpay";

const CATEGORY_ROWS: Array<{
  key: keyof NotificationPreferences["categories"];
  title: string;
  description: string;
}> = [
  {
    key: "escrow",
    title: "Giao dịch & Ký quỹ",
    description: "Khi có người giữ chỗ, xác nhận nạp ký quỹ, giải ngân hoặc hủy đơn.",
  },
  {
    key: "shipping",
    title: "Vận chuyển & Giao nhận",
    description: "Khi tạo mã vận đơn, bàn giao hãng vận chuyển, giao hàng hoặc sự cố.",
  },
  {
    key: "dispute",
    title: "Khiếu nại & Thỏa thuận",
    description: "Khi mở khiếu nại, có đề xuất thỏa thuận hoặc tài liệu chứng cứ mới.",
  },
  {
    key: "deadlines",
    title: "Nhắc thời hạn & Yêu cầu bằng chứng",
    description: "Nhắc trước hạn hậu kiểm, hạn gửi hàng hoàn hoặc yêu cầu bổ sung từ Trọng tài.",
  },
  {
    key: "security",
    title: "Bảo mật & Trạng thái tài khoản",
    description: "Cảnh báo thay đổi xác minh danh tính hoặc hạn chế giao dịch.",
  },
];

export function NotificationPreferencesCard({
  hasEmail = true,
}: {
  hasEmail?: boolean;
}) {
  const { pushToast } = useToast();
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [busy, setBusy] = useState(false);
  const [testingMail, setTestingMail] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [browserPermission, setBrowserPermission] = useState<string>("default");

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setBrowserPermission(Notification.permission);
    }
    let active = true;
    escrowService
      .getNotificationPreferences()
      .then((result) => {
        if (active) setPreferences(result);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(errorMessage(cause, "Chưa tải được tùy chọn thông báo."));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const persist = async (next: NotificationPreferences) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const updated = await escrowService.updateNotificationPreferences({
        channels: next.channels,
        categories: next.categories,
      });
      setPreferences(updated);
      setNotice("Đã lưu tùy chọn thông báo.");
      pushToast({
        tone: "emerald",
        title: "Đã lưu tùy chọn thông báo",
      });
    } catch (cause) {
      const msg = errorMessage(cause, "Chưa lưu được tùy chọn thông báo.");
      setError(msg);
      pushToast({
        tone: "destructive",
        title: "Không thể lưu tùy chọn thông báo",
        description: msg,
      });
    } finally {
      setBusy(false);
    }
  };

  const toggleChannel = async (
    key: keyof NotificationPreferences["channels"],
    checked: boolean
  ) => {
    if (!preferences) return;
    if (
      key === "browserPush" &&
      checked &&
      typeof window !== "undefined" &&
      "Notification" in window
    ) {
      const perm = await Notification.requestPermission();
      setBrowserPermission(perm);
      if (perm !== "granted") {
        setError("Trình duyệt chưa cấp quyền hiển thị thông báo nổi.");
        return;
      }
    }
    const next: NotificationPreferences = {
      ...preferences,
      channels: {
        ...preferences.channels,
        [key]: checked,
      },
    };
    await persist(next);
  };

  const toggleCategory = async (
    key: keyof NotificationPreferences["categories"],
    checked: boolean
  ) => {
    if (!preferences) return;
    const next: NotificationPreferences = {
      ...preferences,
      categories: {
        ...preferences.categories,
        [key]: checked,
      },
    };
    await persist(next);
  };

  const handleTestEmail = async () => {
    setTestingMail(true);
    setError("");
    setNotice("");
    try {
      const res = await escrowService.sendTestNotificationEmail();
      const msg = `Đã gửi email kiểm tra tới ${res.to}. Vui lòng kiểm tra hộp thư.`;
      setNotice(msg);
      pushToast({
        tone: "emerald",
        title: "Đã gửi email kiểm tra",
        description: msg,
      });
    } catch (cause) {
      const msg = errorMessage(cause, "Chưa thể gửi email kiểm tra.");
      setError(msg);
      pushToast({
        tone: "destructive",
        title: "Gửi email kiểm tra thất bại",
        description: msg,
      });
    } finally {
      setTestingMail(false);
    }
  };

  const emailAvailable = Boolean(
    hasEmail && preferences?.emailVerified && preferences?.deliveryEnabled
  );

  return (
    <Card id="notifications" className="scroll-mt-20">
      <CardHeader className="border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bell className="h-4 w-4 text-vpay-emerald" />
              Kênh gửi &amp; Tùy chọn thông báo
            </CardTitle>
            <CardDescription className="mt-1">
              {hasEmail
                ? "Kiểm soát cách VPay gửi thông báo qua Email, thông báo nổi trong ứng dụng và trình duyệt."
                : "Kiểm soát thông báo nổi trong ứng dụng và trên trình duyệt cho tài khoản ví."}
            </CardDescription>
          </div>
          {preferences && (
            <Badge variant={emailAvailable ? "emerald" : "secondary"}>
              {!hasEmail
                ? "Thông báo ứng dụng & trình duyệt"
                : emailAvailable
                  ? "Email đã sẵn sàng"
                  : !preferences.deliveryEnabled
                    ? "Chưa cấu hình dịch vụ email"
                    : "Email chưa xác minh"}
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-6 pt-5 text-sm">
        {error && (
          <Alert variant="destructive">
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
        )}
        {notice && (
          <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
            <CheckCircle2 className="h-4 w-4 text-vpay-emerald" />
            <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
              {notice}
            </AlertDescription>
          </Alert>
        )}

        {preferences && (
          <>
            <div className="space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-vpay-muted">
                1. Kênh nhận thông báo
              </div>

              <div className="divide-y divide-border rounded-xl border border-border bg-surface-low/40">
                {hasEmail && (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-lowest text-vpay-ink shadow-sm">
                        <Mail className="h-4 w-4 text-vpay-emerald" />
                      </span>
                      <div>
                        <div className="font-semibold text-vpay-ink">
                          Thông báo qua Email
                        </div>
                        <p className="text-xs text-vpay-muted">
                          {!preferences.deliveryEnabled
                            ? "Hệ thống chưa bật dịch vụ gửi email tự động."
                            : !preferences.emailVerified
                              ? "Hãy xác minh địa chỉ email ở trên trước khi bật gửi email tự động."
                              : "Gửi email tóm tắt trạng thái giao dịch, vận đơn và nhắc thời hạn."}
                        </p>
                        {emailAvailable && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={testingMail}
                            onClick={() => void handleTestEmail()}
                            className="mt-2.5 min-h-9 text-xs"
                          >
                            <Send className="h-3.5 w-3.5" />
                            {testingMail ? "Đang gửi..." : "Gửi email kiểm tra"}
                          </Button>
                        )}
                      </div>
                    </div>
                    <Switch
                      checked={preferences.channels.email}
                      disabled={busy || (!emailAvailable && !preferences.channels.email)}
                      onCheckedChange={(checked) => void toggleChannel("email", checked)}
                      aria-label="Bật thông báo qua Email"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 p-4">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-lowest text-vpay-ink shadow-sm">
                      <Sparkles className="h-4 w-4 text-vpay-emerald" />
                    </span>
                    <div>
                      <div className="font-semibold text-vpay-ink">
                        Thông báo nổi trong ứng dụng
                      </div>
                      <p className="text-xs text-vpay-muted">
                        Hiện thẻ thông báo tức thì ở góc màn hình khi đang mở VPay.
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={preferences.channels.inAppToast}
                    disabled={busy}
                    onCheckedChange={(checked) => void toggleChannel("inAppToast", checked)}
                    aria-label="Bật thông báo nổi trong ứng dụng"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 p-4">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-lowest text-vpay-ink shadow-sm">
                      <Bell className="h-4 w-4 text-vpay-ink" />
                    </span>
                    <div>
                      <div className="font-semibold text-vpay-ink">
                        Thông báo trình duyệt khi chuyển tab
                      </div>
                      <p className="text-xs text-vpay-muted">
                        Trạng thái quyền trình duyệt:{" "}
                        <span className="font-mono-tabular font-semibold">
                          {browserPermission === "granted"
                            ? "Đã cấp quyền"
                            : browserPermission === "denied"
                              ? "Đã chặn"
                              : "Chưa cấp quyền"}
                        </span>
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={preferences.channels.browserPush}
                    disabled={busy}
                    onCheckedChange={(checked) => void toggleChannel("browserPush", checked)}
                    aria-label="Bật thông báo trình duyệt"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-vpay-muted">
                2. Danh mục sự kiện muốn nhận
              </div>

              <div className="divide-y divide-border rounded-xl border border-border">
                {CATEGORY_ROWS.map((row) => (
                  <div
                    key={row.key}
                    className="flex items-center justify-between gap-3 px-4 py-3.5"
                  >
                    <div>
                      <div className="text-sm font-medium text-vpay-ink">
                        {row.title}
                      </div>
                      <p className="text-xs text-vpay-muted">{row.description}</p>
                    </div>
                    <Switch
                      checked={preferences.categories[row.key]}
                      disabled={busy}
                      onCheckedChange={(checked) => void toggleCategory(row.key, checked)}
                      aria-label={row.title}
                    />
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
