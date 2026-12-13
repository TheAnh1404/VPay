"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, RefreshCw, Search, WalletCards } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { useOptionalAccount } from "@/components/live/session";
import { Pagination } from "@/components/shared/Pagination";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { errorMessage, isFreshAuthError } from "@/lib/errors";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";
import { api } from "@/services/stellar.service";

const statuses = {
  OPEN: "Mới",
  IN_PROGRESS: "Đang xử lý",
  RESOLVED: "Đã giải quyết",
} as const;

const categories = {
  ACCOUNT: "Tài khoản",
  TRANSACTION: "Giao dịch",
  RISK: "Báo cáo rủi ro",
} as const;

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

type StatusFilter = "ALL" | keyof typeof statuses;
const PAGE_SIZE = 10;

export function SupportRequestsView({ staff = false }: { staff?: boolean }) {
  const session = useOptionalAccount();
  const { pushToast } = useToast();

  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reauthing, setReauthing] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [needsReauth, setNeedsReauth] = useState(false);

  // Create form controlled fields
  const [newCategory, setNewCategory] = useState<keyof typeof categories>("ACCOUNT");
  // Staff reply status per request id
  const [replyStatuses, setReplyStatuses] = useState<Record<string, "IN_PROGRESS" | "RESOLVED">>({});

  // Filters & Pagination
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);

  const pendingId = useRef<string | null>(null);
  const endpoint = staff ? "admin/support" : "support";

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setNeedsReauth(false);
    try {
      setRequests(await api<SupportRequest[]>(endpoint));
    } catch (cause) {
      if (isFreshAuthError(cause)) setNeedsReauth(true);
      setError(errorMessage(cause, "Không tải được yêu cầu hỗ trợ."));
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReauth = async () => {
    if (!session) return;
    setReauthing(true);
    try {
      await session.connect(session.user?.address ?? undefined, { forcePrompt: true });
      setNeedsReauth(false);
      setError("");
      pushToast({
        title: "Đã xác thực lại phiên làm việc",
        tone: "emerald",
      });
      await load();
    } catch (cause) {
      const msg = errorMessage(cause, `Không thể xác thực lại ${TERMS.VARIAL_WALLET}.`);
      setError(msg);
      pushToast({ title: "Xác thực thất bại", description: msg, tone: "destructive" });
    } finally {
      setReauthing(false);
    }
  };

  async function submit(event: FormEvent<HTMLFormElement>, id?: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const data = Object.fromEntries(formData);
    setBusy(true);
    setError("");
    setMessage("");
    setNeedsReauth(false);
    try {
      if (id) {
        const nextStatus = replyStatuses[id] ?? "IN_PROGRESS";
        await api(`admin/support/${encodeURIComponent(id)}`, {
          ...data,
          status: nextStatus,
        });
        const msg = "Đã cập nhật tiến độ hỗ trợ.";
        setMessage(msg);
        pushToast({ title: "Đã cập nhật hỗ trợ", description: msg, tone: "emerald" });
      } else {
        pendingId.current ??= crypto.randomUUID();
        await api("support", {
          ...data,
          category: newCategory,
          requestId: pendingId.current,
        });
        pendingId.current = null;
        const msg = "Đã gửi yêu cầu hỗ trợ thành công.";
        setMessage(msg);
        pushToast({ title: "Đã gửi yêu cầu", description: msg, tone: "emerald" });
      }
      form.reset();
      await load();
    } catch (cause) {
      if (isFreshAuthError(cause)) setNeedsReauth(true);
      const msg = errorMessage(cause, "Chưa xử lý được yêu cầu.");
      setError(msg);
      pushToast({ title: "Thao tác thất bại", description: msg, tone: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  const counts = useMemo(
    () => ({
      ALL: requests.length,
      OPEN: requests.filter((r) => r.status === "OPEN").length,
      IN_PROGRESS: requests.filter((r) => r.status === "IN_PROGRESS").length,
      RESOLVED: requests.filter((r) => r.status === "RESOLVED").length,
    }),
    [requests]
  );

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (q) {
        const hay = [r.id, r.subject, r.description, r.deal ?? "", categories[r.category]]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [requests, statusFilter, searchQuery]);

  const pageCount = Math.max(1, Math.ceil(filteredRequests.length / PAGE_SIZE));
  const pagedRequests = useMemo(
    () => filteredRequests.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredRequests, page]
  );

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {!staff && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-vpay-muted">
          <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
            Tổng quan
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-semibold text-vpay-ink">Hỗ trợ</span>
        </div>
      )}

      {needsReauth && (
        <Alert variant="warning">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <span>Phiên xác thực đã hết hạn. Vui lòng xác thực lại ví để tiếp tục.</span>
            {session && (
              <Button
                type="button"
                size="sm"
                variant="accent"
                className="min-h-9"
                disabled={reauthing}
                onClick={() => void handleReauth()}
              >
                <WalletCards className="h-3.5 w-3.5" />
                {reauthing ? "Đang xác thực..." : "Xác thực lại ví"}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      )}
      {message && (
        <Alert className="border-vpay-emerald/30 bg-vpay-emerald/5">
          <AlertDescription className="text-xs font-medium text-vpay-emerald-deep">
            {message}
          </AlertDescription>
        </Alert>
      )}

      {!staff && (
        <Card>
          <CardHeader>
            <CardTitle>Gửi yêu cầu hỗ trợ</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="space-y-3" onSubmit={(event) => void submit(event)}>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="support-category">Loại yêu cầu</Label>
                  <Select
                    value={newCategory}
                    onValueChange={(v) => setNewCategory(v as keyof typeof categories)}
                  >
                    <SelectTrigger id="support-category" aria-label="Loại yêu cầu">
                      <SelectValue placeholder="Chọn loại yêu cầu" />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(categories).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="support-deal">Mã giao dịch (nếu có)</Label>
                  <Input id="support-deal" name="deal" maxLength={64} placeholder="VD: deal_..." />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="support-subject">Tiêu đề</Label>
                <Input id="support-subject" name="subject" maxLength={120} required />
              </div>
              <div className="space-y-1">
                <Label htmlFor="support-description">Nội dung cần hỗ trợ</Label>
                <Textarea id="support-description" name="description" maxLength={2000} required />
              </div>
              <Button type="submit" disabled={busy}>
                {busy ? "Đang gửi..." : "Gửi yêu cầu"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">
            Danh sách yêu cầu hỗ trợ ({filteredRequests.length})
          </h2>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-9"
            disabled={loading}
            onClick={() => void load()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Tải lại
          </Button>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SegmentedTabs<StatusFilter>
            ariaLabel="Lọc yêu cầu hỗ trợ theo trạng thái"
            value={statusFilter}
            onValueChange={(v) => {
              setStatusFilter(v);
              setPage(1);
            }}
            size="sm"
            items={[
              { value: "ALL", label: "Tất cả", count: counts.ALL },
              { value: "OPEN", label: "Mới", count: counts.OPEN },
              { value: "IN_PROGRESS", label: "Đang xử lý", count: counts.IN_PROGRESS },
              { value: "RESOLVED", label: "Đã giải quyết", count: counts.RESOLVED },
            ]}
          />

          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-vpay-muted" />
            <Input
              aria-label="Tìm kiếm yêu cầu hỗ trợ"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm tiêu đề, nội dung, mã giao dịch..."
              className="pl-9"
            />
          </div>
        </div>
      </div>

      {loading ? (
        <StateDisplay variant="loading" />
      ) : error && requests.length === 0 ? (
        <StateDisplay
          variant="error"
          title="Không thể tải danh sách yêu cầu hỗ trợ"
          description={error}
          onAction={() => void load()}
        />
      ) : filteredRequests.length === 0 ? (
        <StateDisplay
          variant="empty"
          compact
          title="Chưa có yêu cầu hỗ trợ nào phù hợp"
          description={
            requests.length > 0
              ? "Thử xóa bộ lọc trạng thái hoặc từ khóa tìm kiếm."
              : "Bạn chưa gửi yêu cầu hỗ trợ nào."
          }
          actionLabel={requests.length > 0 ? "Xem tất cả" : undefined}
          onAction={
            requests.length > 0
              ? () => {
                  setStatusFilter("ALL");
                  setSearchQuery("");
                  setPage(1);
                }
              : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {pagedRequests.map((request) => {
            const selectedStatus = replyStatuses[request.id] ?? "IN_PROGRESS";
            const dealHref = request.deal
              ? staff
                ? VPAY_ROUTES.ADMIN_TX_DETAIL(request.deal)
                : VPAY_ROUTES.APP_TX_DETAIL(request.deal)
              : null;

            return (
              <Card key={request.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{categories[request.category]}</Badge>
                    <Badge
                      variant={
                        request.status === "RESOLVED"
                          ? "emerald"
                          : request.status === "IN_PROGRESS"
                            ? "info"
                            : "warning"
                      }
                    >
                      {statuses[request.status]}
                    </Badge>
                  </div>
                  <CardTitle className="break-words text-base">{request.subject}</CardTitle>
                  <div className="flex flex-wrap items-center gap-2 break-all text-xs text-vpay-muted">
                    <span>{formatUnixTimestampVi(request.updated)}</span>
                    {request.deal && dealHref && (
                      <>
                        <span>·</span>
                        <Link
                          href={dealHref}
                          className="font-mono-tabular font-semibold text-vpay-emerald hover:underline"
                        >
                          {TERMS.DEAL} #{truncateMiddle(request.deal, 7, 5)}
                        </Link>
                      </>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 text-sm">
                  <p className="whitespace-pre-wrap break-words">{request.description}</p>
                  {request.updates.map((update) => (
                    <div key={update.id} className="rounded-lg border border-border bg-surface-low/50 p-3">
                      <p className="text-xs font-medium">
                        {statuses[update.status]} · {formatUnixTimestampVi(update.at)}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words">{update.message}</p>
                    </div>
                  ))}
                  {staff && request.status !== "RESOLVED" && (
                    <form className="space-y-2 border-t border-border pt-3" onSubmit={(event) => void submit(event, request.id)}>
                      <div className="space-y-1">
                        <Label htmlFor={`support-status-${request.id}`}>Cập nhật trạng thái</Label>
                        <Select
                          value={selectedStatus}
                          onValueChange={(v) =>
                            setReplyStatuses((prev) => ({
                              ...prev,
                              [request.id]: v as "IN_PROGRESS" | "RESOLVED",
                            }))
                          }
                        >
                          <SelectTrigger id={`support-status-${request.id}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="IN_PROGRESS">Tiếp nhận / Đang xử lý</SelectItem>
                            <SelectItem value="RESOLVED">Đã giải quyết</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`support-update-${request.id}`}>Nội dung gửi người yêu cầu</Label>
                        <Textarea id={`support-update-${request.id}`} name="message" maxLength={2000} required />
                      </div>
                      <Button type="submit" disabled={busy}>
                        {busy ? "Đang cập nhật..." : "Cập nhật yêu cầu"}
                      </Button>
                    </form>
                  )}
                </CardContent>
              </Card>
            );
          })}

          <Pagination
            page={page}
            pageCount={pageCount}
            onPageChange={setPage}
          />
        </div>
      )}
    </div>
  );
}
