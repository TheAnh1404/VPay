"use client";

import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/services/stellar.service";

interface Preferences {
  updates: boolean;
  deadlines: boolean;
  emailVerified: boolean;
  deliveryEnabled: boolean;
}

export function NotificationPreferencesCard() {
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    api<Preferences>("notification-preferences")
      .then((result) => { if (active) setPreferences(result); })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Chưa tải được tùy chọn thông báo.");
      });
    return () => { active = false; };
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preferences) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      setPreferences(await api<Preferences>("notification-preferences", {
        updates: data.has("updates"),
        deadlines: data.has("deadlines"),
      }));
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chưa lưu được tùy chọn thông báo.");
    } finally {
      setBusy(false);
    }
  }

  const available = preferences?.emailVerified && preferences.deliveryEnabled;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Thông báo qua email</CardTitle>
        <CardDescription>Các thông báo nghiệp vụ cũng có trong mục Thông báo của VPay.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {saved && <p role="status" className="text-vpay-emerald">Đã lưu tùy chọn thông báo.</p>}
        {preferences && !preferences.deliveryEnabled && <p>Dịch vụ email chưa được cấu hình.</p>}
        {preferences?.deliveryEnabled && !preferences.emailVerified && <p>Hãy xác minh email để bật thông báo.</p>}
        {preferences && (
          <form className="space-y-3" onSubmit={(event) => void save(event)} onChange={() => setSaved(false)}>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="updates" defaultChecked={preferences.updates} disabled={!available && !preferences.updates} />
              Cập nhật trạng thái giao dịch
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="deadlines" defaultChecked={preferences.deadlines} disabled={!available && !preferences.deadlines} />
              Nhắc thời hạn và yêu cầu bổ sung bằng chứng
            </label>
            <Button type="submit" disabled={busy || (!available && !preferences.updates && !preferences.deadlines)} variant="outline">
              Lưu tùy chọn
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
