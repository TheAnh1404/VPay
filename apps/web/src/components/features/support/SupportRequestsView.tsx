"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatUnixTimestampVi } from "@/lib/formatters";
import { api } from "@/services/stellar.service";

const statuses = { OPEN: "Mới", IN_PROGRESS: "Đang xử lý", RESOLVED: "Đã giải quyết" };
const categories = { ACCOUNT: "Tài khoản", TRANSACTION: "Giao dịch", RISK: "Báo cáo rủi ro" };

interface SupportRequest {
  id: string;
  deal: string | null;
  subject: string;
  category: keyof typeof categories;
  description: string;
  status: keyof typeof statuses;
  updated: number;
  updates: { id: string; message: string; status: keyof typeof statuses; at: number }[];
}

export function SupportRequestsView({ staff = false }: { staff?: boolean }) {
  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const pendingId = useRef<string | null>(null);
  const endpoint = staff ? "admin/support" : "support";
  const load = useCallback(async () => {
    try {
      setRequests(await api<SupportRequest[]>(endpoint));
      setLoaded(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không tải được yêu cầu hỗ trợ.");
    }
  }, [endpoint]);

  useEffect(() => { void load(); }, [load]);

  async function submit(event: FormEvent<HTMLFormElement>, id?: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (id) {
        await api(`admin/support/${encodeURIComponent(id)}`, data);
        setMessage("Đã cập nhật tiến độ hỗ trợ.");
      } else {
        pendingId.current ??= crypto.randomUUID();
        await api("support", { ...data, requestId: pendingId.current });
        pendingId.current = null;
        setMessage("Đã gửi yêu cầu hỗ trợ.");
      }
      form.reset();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chưa xử lý được yêu cầu.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {message && <Alert><AlertDescription>{message}</AlertDescription></Alert>}
      {!staff && (
        <Card>
          <CardHeader><CardTitle>Gửi yêu cầu hỗ trợ</CardTitle></CardHeader>
          <CardContent>
            <form className="space-y-3" onSubmit={(event) => void submit(event)}>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="support-category">Loại yêu cầu</Label>
                  <select id="support-category" name="category" className="block w-full rounded-lg border border-input bg-background p-2 text-sm">
                    {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </div>
                <div className="space-y-1"><Label htmlFor="support-deal">Mã giao dịch (nếu có)</Label><Input id="support-deal" name="deal" maxLength={64} /></div>
              </div>
              <div className="space-y-1"><Label htmlFor="support-subject">Tiêu đề</Label><Input id="support-subject" name="subject" maxLength={120} required /></div>
              <div className="space-y-1"><Label htmlFor="support-description">Nội dung cần hỗ trợ</Label><Textarea id="support-description" name="description" maxLength={2000} required /></div>
              <Button type="submit" disabled={busy}>Gửi yêu cầu</Button>
            </form>
          </CardContent>
        </Card>
      )}
      <div className="flex justify-between gap-2">
        <h2 className="text-base font-semibold">Yêu cầu hỗ trợ</h2>
        <Button type="button" size="sm" variant="outline" onClick={() => { setError(""); void load(); }}>Tải lại</Button>
      </div>
      {loaded && requests.length === 0 && <p className="text-sm text-vpay-muted">Chưa có yêu cầu hỗ trợ.</p>}
      {!loaded && !error && <p role="status" className="text-sm text-vpay-muted">Đang tải…</p>}
      {requests.map((request) => (
        <Card key={request.id}>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{categories[request.category]}</Badge>
              <Badge>{statuses[request.status]}</Badge>
            </div>
            <CardTitle className="break-words text-base">{request.subject}</CardTitle>
            <p className="break-all text-xs text-vpay-muted">
              {formatUnixTimestampVi(request.updated)}{request.deal && ` · Giao dịch ${request.deal}`}
            </p>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p className="whitespace-pre-wrap break-words">{request.description}</p>
            {request.updates.map((update) => (
              <div key={update.id} className="rounded-lg border border-border p-3">
                <p className="text-xs font-medium">{statuses[update.status]} · {formatUnixTimestampVi(update.at)}</p>
                <p className="mt-1 whitespace-pre-wrap break-words">{update.message}</p>
              </div>
            ))}
            {staff && request.status !== "RESOLVED" && (
              <form className="space-y-2" onSubmit={(event) => void submit(event, request.id)}>
                <Label htmlFor={`support-status-${request.id}`}>Trạng thái</Label>
                <select id={`support-status-${request.id}`} name="status" className="block w-full rounded-lg border border-input bg-background p-2">
                  <option value="IN_PROGRESS">Tiếp nhận / Đang xử lý</option>
                  <option value="RESOLVED">Đã giải quyết</option>
                </select>
                <Label htmlFor={`support-update-${request.id}`}>Nội dung gửi người yêu cầu</Label>
                <Textarea id={`support-update-${request.id}`} name="message" maxLength={2000} required />
                <Button type="submit" disabled={busy}>Cập nhật yêu cầu</Button>
              </form>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
