"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  RefreshCw,
  Scale,
  Search,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  getErrorMessage,
  isFreshAuthError,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { escrowService } from "@/services/escrow.service";
import { useWalletAccount } from "@/components/live/session";
import type { LiveAdminUser, LiveOpsDeal } from "@/types/vpay";

export type AdminDealsViewMode =
  | "transactions"
  | "shipping"
  | "stellar"
  | "arbitration";

interface AdminDealsViewProps {
  mode: AdminDealsViewMode;
}

const MODE_META: Record<
  AdminDealsViewMode,
  { title: string; description: string; anchor?: string }
> = {
  transactions: {
    title: "Giao dịch toàn hệ thống",
    description: "Theo dõi toàn bộ hợp đồng ký quỹ và trạng thái Soroban",
  },
  shipping: {
    title: "Giám sát giao nhận mô phỏng",
    description:
      "Các giao dịch đang ở giai đoạn Funded, Shipped, Inspecting hoặc luồng hoàn hàng",
    anchor: "#shipping",
  },
  stellar: {
    title: "Đối soát Sổ cái Stellar",
    description:
      "Các giao dịch đang Processing hoặc đã ghi nhận revision on-chain (revision > 0)",
    anchor: "#receipts",
  },
  arbitration: {
    title: "Phân công Trọng tài viên",
    description:
      "Các hồ sơ Disputed / ReturnDisputed cần gán hoặc phân công lại người phân xử",
  },
};

export function AdminDealsView({ mode }: AdminDealsViewProps) {
  const session = useWalletAccount();
  const { user } = session;

  const [deals, setDeals] = useState<LiveOpsDeal[]>([]);
  const [resolvers, setResolvers] = useState<LiveAdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [phaseFilter, setPhaseFilter] = useState("ALL");

  // Assign modal state
  const [assignDeal, setAssignDeal] = useState<LiveOpsDeal | null>(null);
  const [selectedResolver, setSelectedResolver] = useState("");
  const [assignBusy, setAssignBusy] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [assignOk, setAssignOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [txList, userList] = await Promise.all([
        escrowService.admin.listTransactions(),
        mode === "arbitration"
          ? escrowService.admin.listUsers()
          : Promise.resolve<LiveAdminUser[]>([]),
      ]);
      setDeals(txList);
      setResolvers(userList.filter((u) => Boolean(u.resolver) && !u.disabled));
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, "Không thể tải danh sách giao dịch quản trị."));
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    setLoading(true);
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => clearInterval(timer);
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deals.filter((d) => {
      if (
        mode === "shipping" &&
        ![
          "Funded",
          "Shipped",
          "Inspecting",
          "CancelPending",
          "ReturnRequired",
          "ReturnInspect",
          "ReturnDisputed",
        ].includes(d.phase)
      ) {
        return false;
      }
      if (mode === "stellar" && !(d.phase === "Processing" || d.revision > 0)) {
        return false;
      }
      if (
        mode === "arbitration" &&
        !["Disputed", "ReturnDisputed"].includes(d.phase)
      ) {
        return false;
      }
      if (phaseFilter !== "ALL" && d.phase !== phaseFilter) return false;
      if (!q) return true;
      return (
        d.id.toLowerCase().includes(q) ||
        (d.assigned ?? "").toLowerCase().includes(q) ||
        d.phase.toLowerCase().includes(q)
      );
    });
  }, [deals, mode, search, phaseFilter]);

  const uniquePhases = useMemo(
    () => Array.from(new Set(deals.map((d) => d.phase))),
    [deals]
  );

  const handleOpenAssign = (deal: LiveOpsDeal) => {
    setAssignDeal(deal);
    setSelectedResolver(deal.assigned ?? resolvers[0]?.address ?? "");
    setAssignError(null);
    setNeedsReauth(false);
    setAssignOk(null);
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignDeal || !selectedResolver.trim()) return;
    setAssignBusy(true);
    setAssignError(null);
    setNeedsReauth(false);
    setAssignOk(null);
    try {
      const res = await escrowService.invokeAction(assignDeal.id, user.address, {
        action: "assign",
        resolver: selectedResolver.trim(),
      });
      setAssignOk(`Đã ký lệnh phân công (${res.hash}).`);
      await load();
    } catch (err) {
      if (isFreshAuthError(err)) setNeedsReauth(true);
      setAssignError(getErrorMessage(err, "Không thể phân công trọng tài."));
    } finally {
      setAssignBusy(false);
    }
  };

  if (loading) return <StateDisplay variant="loading" />;

  if (error) {
    return (
      <StateDisplay
        variant="error"
        description={error}
        onAction={() => void load()}
      />
    );
  }

  const meta = MODE_META[mode];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="text-base">
              {meta.title} ({filtered.length})
            </CardTitle>
            <CardDescription>{meta.description}</CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm mã deal / ví..."
                className="pl-9"
              />
            </div>

            <Select value={phaseFilter} onValueChange={setPhaseFilter}>
              <SelectTrigger className="w-44">
                <SelectValue placeholder="Tất cả pha" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Tất cả pha</SelectItem>
                {uniquePhases.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void load()}
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          {filtered.length === 0 ? (
            <StateDisplay
              variant="empty"
              compact
              title="Không có giao dịch phù hợp"
              description="Chưa có giao dịch nào khớp với bộ lọc hiện tại."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mã giao dịch</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead>Revision</TableHead>
                    <TableHead>Trọng tài được gán</TableHead>
                    <TableHead>Hạn xử lý</TableHead>
                    <TableHead>Kiểm tra gần nhất</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell>
                        <Link
                          href={
                            VPAY_ROUTES.ADMIN_TX_DETAIL(d.id) +
                            (meta.anchor ?? "")
                          }
                          className="font-mono-tabular font-semibold text-vpay-ink hover:text-vpay-emerald hover:underline"
                        >
                          {truncateMiddle(d.id, 6, 4)}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={d.phase} />
                      </TableCell>
                      <TableCell className="font-mono-tabular text-xs">
                        Rev #{d.revision}
                      </TableCell>
                      <TableCell className="font-mono-tabular text-xs text-vpay-muted">
                        {d.assigned ? truncateMiddle(d.assigned, 6, 4) : "—"}
                      </TableCell>
                      <TableCell className="font-mono-tabular text-xs text-vpay-muted">
                        {formatUnixTimestampVi(d.deadline)}
                      </TableCell>
                      <TableCell className="font-mono-tabular text-xs text-vpay-muted">
                        {formatUnixTimestampVi(d.checked)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-2">
                          {mode === "arbitration" && (
                            <Button
                              type="button"
                              variant="accent"
                              size="sm"
                              onClick={() => handleOpenAssign(d)}
                            >
                              <Scale className="h-3.5 w-3.5" />
                              Phân công
                            </Button>
                          )}
                          <Button variant="outline" size="sm" asChild>
                            <Link
                              href={
                                VPAY_ROUTES.ADMIN_TX_DETAIL(d.id) +
                                (meta.anchor ?? "")
                              }
                            >
                              Chi tiết
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Assign Resolver Dialog */}
      <Dialog
        open={Boolean(assignDeal)}
        onOpenChange={(open) => !open && setAssignDeal(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Phân công Trọng tài viên (Soroban assign)</DialogTitle>
            <DialogDescription>
              Giao dịch:{" "}
              <code className="font-mono-tabular">
                {assignDeal?.id ?? ""}
              </code>{" "}
              • Yêu cầu phiên đăng nhập Admin ≤ 10 phút.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAssignSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label>Chọn Trọng tài viên đang hoạt động</Label>
              {resolvers.length > 0 ? (
                <Select
                  value={selectedResolver}
                  onValueChange={setSelectedResolver}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn tài khoản resolver..." />
                  </SelectTrigger>
                  <SelectContent>
                    {resolvers.map((r) => (
                      <SelectItem key={r.address} value={r.address}>
                        {r.name} ({truncateMiddle(r.address, 6, 4)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-xs text-vpay-muted">
                  Chưa có người phân xử nào được cấp quyền resolver. Hãy cấp quyền
                  tại mục Người dùng hoặc nhập địa chỉ ví Stellar bên dưới.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="assign-resolver-addr">Địa chỉ ví Resolver</Label>
              <Input
                id="assign-resolver-addr"
                value={selectedResolver}
                onChange={(e) => setSelectedResolver(e.target.value)}
                placeholder="G..."
                className="font-mono-tabular"
                required
              />
            </div>

            {assignError && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Phân công thất bại</AlertTitle>
                <AlertDescription className="space-y-2">
                  <p>{assignError}</p>
                  {needsReauth && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void session.connect().then(() => setNeedsReauth(false))
                      }
                    >
                      <WalletCards className="h-4 w-4" />
                      Xác thực lại ví Admin
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}

            {assignOk && (
              <Alert variant="emerald">
                <CheckCircle2 className="h-4 w-4" />
                <AlertTitle>{assignOk}</AlertTitle>
              </Alert>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAssignDeal(null)}
              >
                Đóng
              </Button>
              <Button type="submit" variant="accent" disabled={assignBusy}>
                {assignBusy ? "Đang ký Varial..." : "Ký phân công assign"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
