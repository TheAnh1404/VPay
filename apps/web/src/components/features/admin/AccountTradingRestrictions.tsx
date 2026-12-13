"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, RefreshCw, Search, WalletCards } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { useAccount } from "@/components/live/session";
import { errorMessage, isFreshAuthError } from "@/lib/errors";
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
  const { pushToast } = useToast();
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AccountRow | null>(null);
  const [reason, setReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reauth, setReauth] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const query = new URLSearchParams({
      q: search,
      offset: String(page * PAGE_SIZE),
      limit: String(PAGE_SIZE + 1),
    });
    api<AccountRow[]>(`admin/accounts?${query}`)
      .then((result) => {
        if (active) setAccounts(result);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setAccounts([]);
        setError(
          errorMessage(cause, "Chưa tải được danh sách tài khoản.")
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [search, page, refresh]);

  function handlePrepareConfirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    if (!reason.trim()) {
      setError("Vui lòng nhập lý do ghi vào nhật ký vận hành.");
      return;
    }
    setError("");
    setReauth(false);
    setConfirmOpen(true);
  }

  async function executeUpdate() {
    if (!selected || !reason.trim()) return;
    const nextRestricted = !selected.trading_restricted;
    setBusy(true);
    setError("");
    setReauth(false);
    try {
      await api(`admin/accounts/${encodeURIComponent(selected.id)}`, {
        restricted: nextRestricted,
        reason: reason.trim(),
      });
      pushToast({
        tone: "emerald",
        title: nextRestricted
          ? "Đã hạn chế giao dịch mới"
          : "Đã gỡ hạn chế giao dịch",
        description: `${selected.name} (${selected.email})`,
      });
      setConfirmOpen(false);
      setSelected(null);
      setReason("");
      setRefresh((value) => value + 1);
    } catch (cause) {
      setReauth(isFreshAuthError(cause));
      setError(errorMessage(cause, "Chưa cập nhật được trạng thái."));
      setConfirmOpen(false);
    } finally {
      setBusy(false);
    }
  }

  const isRestricting = selected ? !selected.trading_restricted : false;

  return (
    <Card>
      <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <CardTitle className="text-base">
            Tài khoản email và giao dịch mới
          </CardTitle>
          <CardDescription>
            Hạn chế áp dụng với tài khoản và mọi ví liên kết. Các giao dịch đã
            ký quỹ vẫn được xử lý theo điều khoản.
          </CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={loading}
          aria-label="Làm mới danh sách tài khoản email"
          onClick={() => setRefresh((v) => v + 1)}
          className="min-h-9 min-w-9 self-start sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(0);
            setSearch(input.trim());
            setSelected(null);
            setReason("");
          }}
        >
          <div className="min-w-48 flex-1 space-y-1">
            <Label htmlFor="email-account-search">Tìm theo tên hoặc email</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
              <Input
                id="email-account-search"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                maxLength={254}
                placeholder="Nhập tên hoặc địa chỉ email..."
                className="pl-9"
              />
            </div>
          </div>
          <Button type="submit" variant="outline" className="min-h-10">
            Tìm
          </Button>
        </form>

        {error && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription className="space-y-2 text-xs">
              <p>{error}</p>
              {reauth && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-9"
                  onClick={() => {
                    void connect()
                      .then(() => {
                        setReauth(false);
                        setError("");
                      })
                      .catch((cause: unknown) => {
                        setError(
                          errorMessage(
                            cause,
                            "Chưa xác thực lại được ví Admin."
                          )
                        );
                      });
                  }}
                >
                  <WalletCards className="h-4 w-4" />
                  Xác thực lại ví Admin
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}

        {loading && (
          <p role="status" className="text-sm text-vpay-muted">
            Đang tải tài khoản…
          </p>
        )}
        {!loading && accounts.length === 0 && !error && (
          <p className="text-sm text-vpay-muted">
            Không có tài khoản phù hợp.
          </p>
        )}

        {!loading &&
          accounts.slice(0, PAGE_SIZE).map((account) => (
            <div
              key={account.id}
              className="space-y-2 border-b border-border pb-3 last:border-b-0 last:pb-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 text-sm">
                  <p className="break-words font-medium text-vpay-ink">
                    {account.name} · {account.email}
                  </p>
                  <p className="text-xs text-vpay-muted">
                    {account.wallet_count} ví ·{" "}
                    {account.email_verified_at
                      ? "Email đã xác minh"
                      : "Email chưa xác minh"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {Boolean(account.trading_restricted) && (
                    <Badge variant="warning">Hạn chế giao dịch mới</Badge>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant={account.trading_restricted ? "outline" : "destructive"}
                    disabled={busy}
                    className="min-h-9"
                    onClick={() => {
                      setSelected(account);
                      setReason("");
                      setError("");
                      setReauth(false);
                    }}
                  >
                    {account.trading_restricted
                      ? "Gỡ hạn chế"
                      : "Hạn chế giao dịch"}
                  </Button>
                </div>
              </div>
              {selected?.id === account.id && (
                <form
                  className="space-y-2 rounded-xl border border-border bg-surface-low/50 p-3"
                  onSubmit={handlePrepareConfirm}
                >
                  <Label htmlFor="trading-restriction-reason">
                    Lý do ghi vào nhật ký vận hành
                  </Label>
                  <Textarea
                    id="trading-restriction-reason"
                    name="reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    maxLength={1000}
                    placeholder="Nhập lý do chi tiết..."
                    required
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      size="sm"
                      variant={isRestricting ? "destructive" : "default"}
                      disabled={busy}
                      className="min-h-9"
                    >
                      {isRestricting
                        ? "Tiếp tục hạn chế giao dịch"
                        : "Tiếp tục gỡ hạn chế"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      className="min-h-9"
                      onClick={() => {
                        setSelected(null);
                        setReason("");
                      }}
                    >
                      Đóng
                    </Button>
                  </div>
                </form>
              )}
            </div>
          ))}

        {(page > 0 || accounts.length > PAGE_SIZE) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <span className="font-mono-tabular text-xs text-vpay-muted">
              Trang {page + 1}
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loading || page === 0}
                onClick={() => setPage(page - 1)}
                className="min-h-9"
              >
                Trang trước
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loading || accounts.length <= PAGE_SIZE}
                onClick={() => setPage(page + 1)}
                className="min-h-9"
              >
                Trang sau
              </Button>
            </div>
          </div>
        )}
      </CardContent>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={
          isRestricting
            ? "Xác nhận hạn chế giao dịch mới"
            : "Xác nhận gỡ hạn chế giao dịch"
        }
        description={
          isRestricting
            ? "Tài khoản và mọi ví liên kết sẽ bị chặn tạo hoặc tham gia giao dịch ký quỹ mới."
            : "Tài khoản và các ví liên kết sẽ được phép giao dịch ký quỹ trở lại."
        }
        tone={isRestricting ? "destructive" : "default"}
        confirmLabel={
          isRestricting ? "Xác nhận hạn chế" : "Xác nhận gỡ hạn chế"
        }
        busy={busy}
        onConfirm={executeUpdate}
      >
        {selected && (
          <div className="space-y-2 text-xs">
            <div>
              <span className="font-semibold text-vpay-muted">Tài khoản: </span>
              <span className="font-semibold text-vpay-ink">
                {selected.name} ({selected.email})
              </span>
            </div>
            <div className="rounded-lg border border-border bg-surface-lowest p-2.5">
              <span className="font-semibold text-vpay-muted">Lý do: </span>
              <span className="whitespace-pre-wrap break-words text-vpay-ink">
                {reason.trim()}
              </span>
            </div>
          </div>
        )}
      </ConfirmActionDialog>
    </Card>
  );
}
