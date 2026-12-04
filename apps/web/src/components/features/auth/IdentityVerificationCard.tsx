"use client";

import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/services/stellar.service";
import type { IdentityVerification } from "@/types/vpay";

export const identityStatusLabels: Record<IdentityVerification["status"], string> = {
  NOT_STARTED: "Chưa bắt đầu",
  PENDING: "Đang chờ xác minh",
  VERIFIED: "Đã xác minh",
  REJECTED: "Cần gửi lại hồ sơ",
};

export function IdentityVerificationCard({ emailVerified }: { emailVerified: boolean }) {
  const [check, setCheck] = useState<IdentityVerification | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api<IdentityVerification>("identity")
      .then((result) => { if (active) setCheck(result); })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Chưa đọc được trạng thái xác minh.");
      });
    return () => { active = false; };
  }, []);

  async function update(action: "start" | "refresh") {
    setBusy(true);
    setError("");
    try {
      setCheck(await api<IdentityVerification>(`identity/${action}`, {}));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chưa cập nhật được hồ sơ xác minh.");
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
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {check && <Badge variant={check.status === "VERIFIED" ? "emerald" : "outline"}>{identityStatusLabels[check.status]}</Badge>}
        {check && !check.enabled && <p>Dịch vụ xác minh danh tính chưa được cấu hình.</p>}
        {check?.enabled && !emailVerified && <p>Hãy xác minh email để bắt đầu.</p>}
        {check?.enabled && emailVerified && check.status !== "VERIFIED" && (
          <div className="flex flex-wrap gap-2">
            {check.url ? (
              <Button asChild><a href={check.url} rel="noreferrer">Mở cổng xác minh</a></Button>
            ) : (
              <Button type="button" disabled={busy} onClick={() => void update("start")}>
                {check.status === "PENDING" ? "Tiếp tục xác minh" : check.status === "REJECTED" ? "Gửi lại hồ sơ" : "Bắt đầu xác minh"}
              </Button>
            )}
            {check.status === "PENDING" && (
              <Button type="button" variant="outline" disabled={busy} onClick={() => void update("refresh")}>
                Cập nhật kết quả
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
