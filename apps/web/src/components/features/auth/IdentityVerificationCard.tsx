"use client";

import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/errors";
import { api } from "@/services/stellar.service";
import type { IdentityVerification } from "@/types/vpay";

export const identityStatusLabels: Record<IdentityVerification["status"], string> = {
  NOT_STARTED: "Chưa bắt đầu",
  PENDING: "Đang chờ xác minh",
  VERIFIED: "Đã xác minh",
  REJECTED: "Cần gửi lại hồ sơ",
};

export function IdentityVerificationCard({ emailVerified }: { emailVerified: boolean }) {
  const { pushToast } = useToast();
  const [check, setCheck] = useState<IdentityVerification | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api<IdentityVerification>("identity")
      .then((result) => {
        if (active) setCheck(result);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(errorMessage(cause, "Chưa đọc được trạng thái xác minh."));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function update(action: "start" | "refresh") {
    setBusy(true);
    setError("");
    try {
      const next = await api<IdentityVerification>(`identity/${action}`, {});
      setCheck(next);
      if (action === "refresh") {
        pushToast({
          tone: next.status === "VERIFIED" ? "emerald" : "default",
          title: `Trạng thái xác minh: ${identityStatusLabels[next.status]}`,
        });
      }
    } catch (cause) {
      const msg = errorMessage(cause, "Chưa cập nhật được hồ sơ xác minh.");
      setError(msg);
      pushToast({
        tone: "destructive",
        title: "Không thể cập nhật xác minh",
        description: msg,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Xác minh danh tính và địa chỉ</CardTitle>
        <CardDescription>Giấy tờ được nộp trực tiếp trên cổng của đối tác xác minh.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {error && (
          <Alert variant="destructive">
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
        )}
        {check && (
          <Badge variant={check.status === "VERIFIED" ? "emerald" : "outline"}>
            {identityStatusLabels[check.status]}
          </Badge>
        )}
        {check && !check.enabled && <p className="text-vpay-muted">Dịch vụ xác minh danh tính chưa được cấu hình.</p>}
        {check?.enabled && !emailVerified && <p className="text-vpay-muted">Hãy xác minh email để bắt đầu.</p>}
        {check?.enabled && emailVerified && check.status !== "VERIFIED" && (
          <div className="flex flex-wrap gap-2">
            {check.url ? (
              <Button asChild className="min-h-9">
                <a href={check.url} rel="noreferrer">
                  Mở cổng xác minh
                </a>
              </Button>
            ) : (
              <Button
                type="button"
                disabled={busy}
                onClick={() => void update("start")}
                className="min-h-9"
              >
                {check.status === "PENDING"
                  ? "Tiếp tục xác minh"
                  : check.status === "REJECTED"
                    ? "Gửi lại hồ sơ"
                    : "Bắt đầu xác minh"}
              </Button>
            )}
            {check.status === "PENDING" && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void update("refresh")}
                className="min-h-9"
              >
                Cập nhật kết quả
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
