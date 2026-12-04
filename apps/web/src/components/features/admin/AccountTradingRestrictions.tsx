"use client";

import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAccount } from "@/components/live/session";
import { isFreshAuthError } from "@/components/features/returns/dispute-flow-helpers";
import { api } from "@/services/stellar.service";

interface AccountRow {
  id: string;
  name: string;
  email: string;
  email_verified_at: number | null;
  trading_restricted: number;
  wallet_count: number;
}

const PAGE_SIZE = 20;

export function AccountTradingRestrictions() {
  const { connect } = useAccount();
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AccountRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [reauth, setReauth] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const query = new URLSearchParams({
      q: search, offset: String(page * PAGE_SIZE), limit: String(PAGE_SIZE + 1),
    });
    api<AccountRow[]>(`admin/accounts?${query}`)
      .then((result) => { if (active) setAccounts(result); })
      .catch((cause: unknown) => {
        if (!active) return;
        setAccounts([]);
        setError(cause instanceof Error ? cause.message : "Chưa tải được danh sách tài khoản.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [search, page, refresh]);

  async function update(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const reason = new FormData(event.currentTarget).get("reason");
    setBusy(true);
    setError("");
    setReauth(false);
    try {
      await api(`admin/accounts/${encodeURIComponent(selected.id)}`, {
        restricted: !selected.trading_restricted,
        reason,
      });
      setSelected(null);
      setRefresh((value) => value + 1);
    } catch (cause) {
      setReauth(isFreshAuthError(cause));
      setError(cause instanceof Error ? cause.message : "Chưa cập nhật được trạng thái.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Tài khoản email và giao dịch mới</CardTitle>
        <CardDescription>Hạn chế áp dụng với tài khoản và mọi ví liên kết. Các giao dịch đã ký quỹ vẫn được xử lý theo điều khoản.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          setPage(0);
          setSearch(input.trim());
          setSelected(null);
        }}>
          <div className="min-w-48 flex-1 space-y-1">
            <Label htmlFor="email-account-search">Tìm theo tên hoặc email</Label>
            <Input id="email-account-search" value={input} onChange={(event) => setInput(event.target.value)} maxLength={254} />
          </div>
          <Button type="submit" variant="outline">Tìm</Button>
        </form>
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {loading && <p role="status" className="text-sm text-vpay-muted">Đang tải tài khoản…</p>}
        {!loading && accounts.length === 0 && !error && <p className="text-sm text-vpay-muted">Không có tài khoản phù hợp.</p>}
        {!loading && accounts.slice(0, PAGE_SIZE).map((account) => (
          <div key={account.id} className="space-y-2 border-b border-border pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 text-sm">
                <p className="break-words font-medium">{account.name} · {account.email}</p>
                <p className="text-xs text-vpay-muted">{account.wallet_count} ví · {account.email_verified_at ? "Email đã xác minh" : "Email chưa xác minh"}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {Boolean(account.trading_restricted) && <Badge variant="warning">Hạn chế giao dịch mới</Badge>}
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => {
                  setSelected(account);
                  setError("");
                  setReauth(false);
                }}>
                  {account.trading_restricted ? "Gỡ hạn chế" : "Hạn chế giao dịch"}
                </Button>
              </div>
            </div>
            {selected?.id === account.id && (
              <form className="space-y-2" onSubmit={(event) => void update(event)}>
                <Label htmlFor="trading-restriction-reason">Lý do ghi vào nhật ký vận hành</Label>
                <Textarea id="trading-restriction-reason" name="reason" maxLength={1000} required />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" size="sm" disabled={busy}>Xác nhận thay đổi</Button>
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setSelected(null)}>Đóng</Button>
                  {reauth && <Button type="button" size="sm" variant="outline" onClick={() => {
                    void connect().then(() => setReauth(false)).catch((cause: unknown) => {
                      setError(cause instanceof Error ? cause.message : "Chưa xác thực lại được ví Admin.");
                    });
                  }}>Xác thực lại ví</Button>}
                </div>
              </form>
            )}
          </div>
        ))}
        {(page > 0 || accounts.length > PAGE_SIZE) && (
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" disabled={loading || page === 0} onClick={() => setPage(page - 1)}>Trang trước</Button>
            <Button type="button" size="sm" variant="outline" disabled={loading || accounts.length <= PAGE_SIZE} onClick={() => setPage(page + 1)}>Trang sau</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
