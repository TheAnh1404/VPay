"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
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
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { EscrowAmount } from "@/components/shared/EscrowAmount";
import { Pagination } from "@/components/shared/Pagination";
import {
  ResponsiveTable,
  type ResponsiveTableColumn,
} from "@/components/shared/ResponsiveTable";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import { errorMessage, isFreshAuthError } from "@/lib/errors";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { phaseLabel } from "@/lib/terminology";
import { ALL_ESCROW_PHASES } from "@/components/live/model";
import { escrowService } from "@/services/escrow.service";
import { useWalletAccount } from "@/components/live/session";
import type {
  EscrowPhase,
  LiveAdminUser,
  LiveOpsDeal,
  LiveOrder,
} from "@/types/vpay";

export type AdminDealsViewMode =
  | "transactions"
  | "shipping"
  | "stellar"
  | "arbitration";

interface AdminDealsViewProps {
  mode: AdminDealsViewMode;
}

const PAGE_SIZE = 10;

const MODE_META: Record<
  AdminDealsViewMode,
  { title: string; description: string; anchor?: string }
> = {
  transactions: {
    title: "Giao dịch toàn hệ thống",
    description: "Theo dõi toàn bộ hợp đồng ký quỹ và trạng thái Soroban.",
  },
  shipping: {
    title: "Giám sát giao nhận mô phỏng",
    description:
      "Các giao dịch đang ở giai đoạn đã ký quỹ, đang giao, hậu kiểm hoặc luồng hoàn hàng.",
    anchor: "#shipping",
  },
  stellar: {
    title: "Đối soát Sổ cái Stellar",
    description:
      "Các giao dịch đang xử lý đối soát hoặc đã ghi nhận revision trên hợp đồng Soroban.",
    anchor: "#receipts",
  },
  arbitration: {
    title: "Phân công Trọng tài viên",
    description:
      "Các hồ sơ Khiếu nại / Khiếu nại hàng hoàn cần gán hoặc phân công lại Trọng tài viên.",
  },
};

const MODE_ELIGIBLE_PHASES: Record<
  AdminDealsViewMode,
  readonly EscrowPhase[]
> = {
  transactions: ALL_ESCROW_PHASES,
  shipping: [
    "Funded",
    "Shipped",
    "Inspecting",
    "CancelPending",
    "ReturnRequired",
    "ReturnInspect",
    "ReturnDisputed",
  ],
  stellar: ALL_ESCROW_PHASES,
  arbitration: ["Disputed", "ReturnDisputed"],
};

const PROBLEM_INTENT_STATUSES = new Set([
  "Failed",
  "Expired",
  "RecoveryRequired",
  "Prepared",
  "Submitted",
]);

function matchesMode(deal: LiveOpsDeal, mode: AdminDealsViewMode): boolean {
  if (mode === "shipping") {
    return (MODE_ELIGIBLE_PHASES.shipping as readonly string[]).includes(
      deal.phase
    );
  }
  if (mode === "stellar") {
    return deal.phase === "Processing" || deal.revision > 0;
  }
  if (mode === "arbitration") {
    return (MODE_ELIGIBLE_PHASES.arbitration as readonly string[]).includes(
      deal.phase
    );
  }
  return true;
}

function formatSlaCountdown(
  dueUnix: number | null | undefined,
  nowSec: number
): { label: string; overdue: boolean; urgent: boolean } {
  if (!dueUnix || dueUnix <= 0) {
    return { label: "Chưa đặt hạn", overdue: false, urgent: false };
  }
  const diff = dueUnix - nowSec;
  if (diff <= 0) {
    const abs = Math.abs(diff);
    const hours = Math.floor(abs / 3600);
    const mins = Math.floor((abs % 3600) / 60);
    return {
      label:
        hours >= 24
          ? `Quá hạn ${Math.floor(hours / 24)} ngày`
          : hours > 0
            ? `Quá hạn ${hours}g ${mins}p`
            : `Quá hạn ${mins} phút`,
      overdue: true,
      urgent: true,
    };
  }
  const hours = Math.floor(diff / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return {
      label: `Còn ${days} ngày ${hours % 24}g`,
      overdue: false,
      urgent: false,
    };
  }
  return {
    label: hours > 0 ? `Còn ${hours}g ${mins}p` : `Còn ${mins} phút`,
    overdue: false,
    urgent: hours < 6,
  };
}

export function AdminDealsView({ mode }: AdminDealsViewProps) {
  const session = useWalletAccount();
  const { user } = session;
  const { pushToast } = useToast();

  const [deals, setDeals] = useState<LiveOpsDeal[]>([]);
  const [detailsMap, setDetailsMap] = useState<Record<string, LiveOrder | null>>(
    {}
  );
  const [resolvers, setResolvers] = useState<LiveAdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [phaseFilter, setPhaseFilter] = useState("ALL");
  const [sortOrder, setSortOrder] = useState<
    "default" | "deadline_asc" | "deadline_desc"
  >(mode === "arbitration" ? "deadline_asc" : "default");
  const [page, setPage] = useState(1);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  // Assign modal + confirmation state
  const [assignDeal, setAssignDeal] = useState<LiveOpsDeal | null>(null);
  const [selectedResolver, setSelectedResolver] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [assignBusy, setAssignBusy] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      try {
        const [txList, userList] = await Promise.all([
          escrowService.admin.listTransactions(),
          mode === "arbitration"
            ? escrowService.admin.listUsers()
            : Promise.resolve<LiveAdminUser[]>([]),
        ]);
        setDeals(txList);
        setResolvers(userList.filter((u) => Boolean(u.resolver) && !u.disabled));
        setNowSec(Math.floor(Date.now() / 1000));
        setError(null);
      } catch (err) {
        setError(
          errorMessage(err, "Không thể tải danh sách giao dịch quản trị.")
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [mode]
  );

  useEffect(() => {
    setPhaseFilter("ALL");
    setSortOrder(mode === "arbitration" ? "deadline_asc" : "default");
    setPage(1);
    setLoading(true);
    void load();
    const timer = setInterval(() => void load(true), 15000);
    return () => clearInterval(timer);
  }, [load, mode]);

  useEffect(() => {
    const tick = setInterval(
      () => setNowSec(Math.floor(Date.now() / 1000)),
      30000
    );
    return () => clearInterval(tick);
  }, []);

  const modeDeals = useMemo(
    () => deals.filter((d) => matchesMode(d, mode)),
    [deals, mode]
  );

  const eligiblePhases = useMemo(() => {
    const allowed = MODE_ELIGIBLE_PHASES[mode];
    if (mode === "arbitration" || mode === "shipping") {
      return allowed;
    }
    const present = new Set(modeDeals.map((d) => d.phase));
    return allowed.filter((p) => present.has(p));
  }, [mode, modeDeals]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = modeDeals.filter((d) => {
      if (phaseFilter !== "ALL" && d.phase !== phaseFilter) return false;
      if (!q) return true;
      const detail = detailsMap[d.id];
      const latestShip = detail?.shipments[detail.shipments.length - 1];
      const latestLedger =
        detail?.ledgerReceipts[detail.ledgerReceipts.length - 1];
      return (
        d.id.toLowerCase().includes(q) ||
        (d.assigned ?? "").toLowerCase().includes(q) ||
        d.phase.toLowerCase().includes(q) ||
        phaseLabel(d.phase).toLowerCase().includes(q) ||
        (detail?.terms.title ?? "").toLowerCase().includes(q) ||
        (detail?.buyer ?? "").toLowerCase().includes(q) ||
        (detail?.seller ?? "").toLowerCase().includes(q) ||
        (detail?.contract ?? "").toLowerCase().includes(q) ||
        (latestShip?.tracking ?? "").toLowerCase().includes(q) ||
        (latestLedger?.hash ?? "").toLowerCase().includes(q)
      );
    });

    if (sortOrder === "default") return list;

    return [...list].sort((a, b) => {
      const dueA = a.reviewDue ?? a.deadline ?? 0;
      const dueB = b.reviewDue ?? b.deadline ?? 0;
      if (dueA === 0 && dueB === 0) return 0;
      if (dueA === 0) return 1;
      if (dueB === 0) return -1;
      return sortOrder === "deadline_asc" ? dueA - dueB : dueB - dueA;
    });
  }, [modeDeals, phaseFilter, search, sortOrder, detailsMap]);

  useEffect(() => {
    setPage(1);
  }, [search, phaseFilter, sortOrder, mode]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pagedDeals = useMemo(
    () =>
      filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
  );

  // Hydrate rich order details for current page (and small mode sets) so mode columns + search work cleanly
  const idsToHydrate = useMemo(() => {
    const base =
      mode !== "transactions" && modeDeals.length <= 40
        ? modeDeals
        : pagedDeals;
    return base
      .map((d) => d.id)
      .filter((id) => !(id in detailsMap));
  }, [mode, modeDeals, pagedDeals, detailsMap]);

  useEffect(() => {
    if (idsToHydrate.length === 0) return;
    let active = true;
    void Promise.all(
      idsToHydrate.map(async (id) => {
        const order = await escrowService.getDeal(id).catch(() => null);
        return [id, order] as const;
      })
    ).then((entries) => {
      if (!active) return;
      setDetailsMap((prev) => {
        const next = { ...prev };
        for (const [id, order] of entries) {
          next[id] = order;
        }
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [idsToHydrate]);

  const handleOpenAssign = useCallback(
    (deal: LiveOpsDeal) => {
      setAssignDeal(deal);
      setSelectedResolver(deal.assigned ?? resolvers[0]?.address ?? "");
      setAssignError(null);
      setNeedsReauth(false);
      setConfirmOpen(false);
    },
    [resolvers]
  );

  const handlePrepareAssignConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignDeal) return;
    const addr = selectedResolver.trim();
    if (!addr) {
      setAssignError("Vui lòng chọn hoặc nhập địa chỉ ví Trọng tài viên.");
      return;
    }
    if (!/^G[A-Z2-7]{55}$/.test(addr)) {
      setAssignError(
        "Địa chỉ ví Stellar của Trọng tài viên phải bắt đầu bằng G và đủ 56 ký tự."
      );
      return;
    }
    setAssignError(null);
    setNeedsReauth(false);
    setConfirmOpen(true);
  };

  const handleConfirmAssign = async () => {
    if (!assignDeal || assignBusy) return;
    const addr = selectedResolver.trim();
    if (!addr) return;

    setAssignBusy(true);
    setAssignError(null);
    setNeedsReauth(false);
    try {
      const res = await escrowService.invokeAction(assignDeal.id, user.address, {
        action: "assign",
        resolver: addr,
      });
      const assignedDealId = assignDeal.id;
      setConfirmOpen(false);
      setAssignDeal(null);
      pushToast({
        tone: "emerald",
        title: "Đã phân công Trọng tài viên",
        description: `Giao dịch ${truncateMiddle(assignedDealId, 6, 4)} • ${truncateMiddle(addr, 6, 4)} (${truncateMiddle(res.hash, 6, 4)})`,
      });
      await load(true);
    } catch (err) {
      if (isFreshAuthError(err)) setNeedsReauth(true);
      setAssignError(errorMessage(err, "Không thể phân công Trọng tài viên."));
      setConfirmOpen(false);
    } finally {
      setAssignBusy(false);
    }
  };

  const meta = MODE_META[mode];

  const columns = useMemo<ResponsiveTableColumn<LiveOpsDeal>[]>(() => {
    const dealIdColumn: ResponsiveTableColumn<LiveOpsDeal> = {
      key: "id",
      header: "Giao dịch",
      cell: (d) => {
        const detail = detailsMap[d.id];
        return (
          <div className="space-y-0.5">
            <Link
              href={VPAY_ROUTES.ADMIN_TX_DETAIL(d.id) + (meta.anchor ?? "")}
              className="font-mono-tabular font-semibold text-vpay-ink hover:text-vpay-emerald hover:underline"
            >
              {truncateMiddle(d.id, 6, 4)}
            </Link>
            {detail?.terms.title && (
              <div className="max-w-[200px] truncate text-xs text-vpay-muted">
                {detail.terms.title}
              </div>
            )}
          </div>
        );
      },
    };

    const phaseColumn: ResponsiveTableColumn<LiveOpsDeal> = {
      key: "phase",
      header: "Trạng thái",
      cell: (d) => <StatusBadge status={d.phase} />,
    };

    const actionColumn: ResponsiveTableColumn<LiveOpsDeal> = {
      key: "actions",
      header: "Thao tác",
      className: "text-right",
      cell: (d) => (
        <div className="inline-flex flex-wrap items-center justify-end gap-2">
          {mode === "arbitration" && (
            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={() => handleOpenAssign(d)}
              className="min-h-9"
            >
              <Scale className="h-3.5 w-3.5" />
              {d.assigned ? "Đổi phân công" : "Phân công"}
            </Button>
          )}
          <Button variant="outline" size="sm" asChild className="min-h-9">
            <Link
              href={VPAY_ROUTES.ADMIN_TX_DETAIL(d.id) + (meta.anchor ?? "")}
            >
              Chi tiết
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      ),
    };

    if (mode === "shipping") {
      return [
        dealIdColumn,
        phaseColumn,
        {
          key: "carrier",
          header: "Hãng vận chuyển",
          cell: (d) => {
            const detail = detailsMap[d.id];
            if (detail === undefined) {
              return <span className="text-xs text-vpay-muted">Đang tải...</span>;
            }
            const ship = detail?.shipments[detail.shipments.length - 1];
            if (!ship) return <span className="text-xs text-vpay-muted">—</span>;
            return (
              <Badge variant="outline">
                {ship.provider === "relay" ? "Cầu nối hãng" : "Hãng mô phỏng"}
              </Badge>
            );
          },
        },
        {
          key: "tracking",
          header: "Mã vận đơn",
          cell: (d) => {
            const detail = detailsMap[d.id];
            const ship = detail?.shipments[detail.shipments.length - 1];
            return ship?.tracking ? (
              <span className="break-all font-mono-tabular text-xs font-medium text-vpay-ink">
                {ship.tracking}
              </span>
            ) : (
              <span className="text-xs text-vpay-muted">Chưa khai báo</span>
            );
          },
        },
        {
          key: "leg",
          header: "Chiều",
          cell: (d) => {
            const detail = detailsMap[d.id];
            const ship = detail?.shipments[detail.shipments.length - 1];
            if (!ship) return <span className="text-xs text-vpay-muted">—</span>;
            return (
              <Badge variant={ship.leg === "return" ? "warning" : "secondary"}>
                {ship.leg === "return" ? "Chiều hoàn" : "Chiều đi"}
              </Badge>
            );
          },
        },
        {
          key: "legStatus",
          header: "Trạng thái chặng",
          cell: (d) => {
            const detail = detailsMap[d.id];
            const ship = detail?.shipments[detail.shipments.length - 1];
            if (!ship) return <span className="text-xs text-vpay-muted">—</span>;
            return (
              <div className="space-y-0.5">
                <StatusBadge status={ship.status} />
                <div className="font-mono-tabular text-[11px] text-vpay-muted">
                  {formatUnixTimestampVi(ship.last_at)}
                </div>
              </div>
            );
          },
        },
        actionColumn,
      ];
    }

    if (mode === "stellar") {
      return [
        dealIdColumn,
        phaseColumn,
        {
          key: "contract",
          header: "Hợp đồng",
          cell: (d) => {
            const detail = detailsMap[d.id];
            if (detail === undefined) {
              return <span className="text-xs text-vpay-muted">Đang tải...</span>;
            }
            return detail?.contract ? (
              <span
                title={detail.contract}
                className="font-mono-tabular text-xs text-vpay-ink"
              >
                {truncateMiddle(detail.contract, 6, 4)}
              </span>
            ) : (
              <span className="text-xs text-vpay-muted">—</span>
            );
          },
        },
        {
          key: "txHash",
          header: "Tx Hash gần nhất",
          cell: (d) => {
            const detail = detailsMap[d.id];
            if (detail === undefined) {
              return <span className="text-xs text-vpay-muted">Đang tải...</span>;
            }
            const latestLedger =
              detail?.ledgerReceipts[detail.ledgerReceipts.length - 1];
            const latestReceipt = detail?.receipts[detail.receipts.length - 1];
            const hash = latestLedger?.hash || latestReceipt?.hash;
            return hash ? (
              <StellarTxBadge hash={hash} />
            ) : (
              <span className="text-xs text-vpay-muted">Chưa có</span>
            );
          },
        },
        {
          key: "intentIssues",
          header: "Vấn đề Intent",
          cell: (d) => {
            const detail = detailsMap[d.id];
            if (detail === undefined) {
              return <span className="text-xs text-vpay-muted">Đang tải...</span>;
            }
            const receipts = detail?.receipts ?? [];
            const failed = receipts.filter((r) =>
              ["Failed", "Expired", "RecoveryRequired"].includes(r.status)
            ).length;
            const pending = receipts.filter((r) =>
              PROBLEM_INTENT_STATUSES.has(r.status) &&
              ["Prepared", "Submitted"].includes(r.status)
            ).length;
            if (failed > 0) {
              return <Badge variant="destructive">{failed} lỗi / cần đối soát</Badge>;
            }
            if (pending > 0) {
              return <Badge variant="warning">{pending} đang chờ xác nhận</Badge>;
            }
            return <Badge variant="emerald">Ổn định</Badge>;
          },
        },
        {
          key: "revision",
          header: "Revision",
          cell: (d) => (
            <span className="font-mono-tabular text-xs">Rev #{d.revision}</span>
          ),
        },
        {
          key: "checked",
          header: "Kiểm tra gần nhất",
          cell: (d) => (
            <span className="font-mono-tabular text-xs text-vpay-muted">
              {formatUnixTimestampVi(d.checked)}
            </span>
          ),
        },
        actionColumn,
      ];
    }

    if (mode === "arbitration") {
      return [
        dealIdColumn,
        phaseColumn,
        {
          key: "lockedAmount",
          header: "Giá trị khóa",
          cell: (d) => {
            const detail = detailsMap[d.id];
            if (detail === undefined) {
              return <span className="text-xs text-vpay-muted">Đang tải...</span>;
            }
            if (!detail) {
              return <span className="text-xs text-vpay-muted">—</span>;
            }
            const vnd = getDealVndInfo(detail);
            return (
              <EscrowAmount
                amount={getDealPrincipalMinor(detail)}
                asset={getDealAsset(detail)}
                vndAmount={vnd.vndAmount}
                vndLabelMode={vnd.mode}
                indicativeFxRate={detail.indicativeFx?.vndPerUsdc}
                size="sm"
              />
            );
          },
        },
        {
          key: "parties",
          header: "Hai bên",
          cell: (d) => {
            const detail = detailsMap[d.id];
            if (detail === undefined) {
              return <span className="text-xs text-vpay-muted">Đang tải...</span>;
            }
            if (!detail) {
              return <span className="text-xs text-vpay-muted">—</span>;
            }
            return (
              <div className="space-y-0.5 font-mono-tabular text-xs text-vpay-muted">
                <div>Bán: {truncateMiddle(detail.seller, 5, 4)}</div>
                <div>
                  Mua:{" "}
                  {detail.buyer
                    ? truncateMiddle(detail.buyer, 5, 4)
                    : "Chưa có"}
                </div>
              </div>
            );
          },
        },
        {
          key: "sla",
          header: "Đếm ngược SLA",
          cell: (d) => {
            const sla = formatSlaCountdown(d.reviewDue ?? d.deadline, nowSec);
            return (
              <div className="space-y-0.5">
                <Badge
                  variant={
                    sla.overdue
                      ? "destructive"
                      : sla.urgent
                        ? "warning"
                        : "outline"
                  }
                  className="font-mono-tabular"
                >
                  <Clock className="mr-1 h-3 w-3" />
                  {sla.label}
                </Badge>
                <div className="font-mono-tabular text-[11px] text-vpay-muted">
                  {formatUnixTimestampVi(d.reviewDue ?? d.deadline)}
                </div>
              </div>
            );
          },
        },
        {
          key: "evidenceCount",
          header: "Bằng chứng",
          cell: (d) => {
            const detail = detailsMap[d.id];
            if (detail === undefined) {
              return <span className="text-xs text-vpay-muted">...</span>;
            }
            return (
              <Badge variant="secondary" className="font-mono-tabular">
                {detail?.evidence.length ?? 0} tệp
              </Badge>
            );
          },
        },
        {
          key: "assigned",
          header: "Trọng tài",
          cell: (d) => (
            <span className="font-mono-tabular text-xs text-vpay-muted">
              {d.assigned ? truncateMiddle(d.assigned, 6, 4) : "Chưa phân công"}
            </span>
          ),
        },
        actionColumn,
      ];
    }

    // Default "transactions" mode
    return [
      dealIdColumn,
      phaseColumn,
      {
        key: "amount",
        header: "Giá trị",
        cell: (d) => {
          const detail = detailsMap[d.id];
          if (detail === undefined) {
            return <span className="text-xs text-vpay-muted">Đang tải...</span>;
          }
          if (!detail) return <span className="text-xs text-vpay-muted">—</span>;
          const vnd = getDealVndInfo(detail);
          return (
            <EscrowAmount
              amount={getDealPrincipalMinor(detail)}
              asset={getDealAsset(detail)}
              vndAmount={vnd.vndAmount}
              vndLabelMode={vnd.mode}
              indicativeFxRate={detail.indicativeFx?.vndPerUsdc}
              size="sm"
            />
          );
        },
      },
      {
        key: "revision",
        header: "Revision",
        cell: (d) => (
          <span className="font-mono-tabular text-xs">Rev #{d.revision}</span>
        ),
      },
      {
        key: "assigned",
        header: "Trọng tài được gán",
        cell: (d) => (
          <span className="font-mono-tabular text-xs text-vpay-muted">
            {d.assigned ? truncateMiddle(d.assigned, 6, 4) : "—"}
          </span>
        ),
      },
      {
        key: "deadline",
        header: "Hạn xử lý",
        cell: (d) => (
          <span className="font-mono-tabular text-xs text-vpay-muted">
            {formatUnixTimestampVi(d.reviewDue ?? d.deadline)}
          </span>
        ),
      },
      {
        key: "checked",
        header: "Kiểm tra gần nhất",
        mobileHidden: true,
        cell: (d) => (
          <span className="font-mono-tabular text-xs text-vpay-muted">
            {formatUnixTimestampVi(d.checked)}
          </span>
        ),
      },
      actionColumn,
    ];
  }, [detailsMap, handleOpenAssign, meta.anchor, mode, nowSec]);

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

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <CardTitle className="text-base">
              {meta.title} ({filtered.length})
            </CardTitle>
            <CardDescription>{meta.description}</CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
              <Input
                aria-label="Tìm theo mã giao dịch, tên, ví hoặc vận đơn"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm mã deal, tên, ví..."
                className="pl-9"
              />
            </div>

            <Select value={phaseFilter} onValueChange={setPhaseFilter}>
              <SelectTrigger
                className="w-full sm:w-44"
                aria-label="Lọc theo trạng thái giao dịch"
              >
                <SelectValue placeholder="Tất cả trạng thái" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Tất cả trạng thái</SelectItem>
                {eligiblePhases.map((p) => (
                  <SelectItem key={p} value={p}>
                    {phaseLabel(p)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={sortOrder}
              onValueChange={(v) =>
                setSortOrder(v as "default" | "deadline_asc" | "deadline_desc")
              }
            >
              <SelectTrigger
                className="w-full sm:w-44"
                aria-label="Sắp xếp theo thời hạn"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">Mới tạo gần nhất</SelectItem>
                <SelectItem value="deadline_asc">Hạn gần / Quá hạn trước</SelectItem>
                <SelectItem value="deadline_desc">Hạn xa nhất trước</SelectItem>
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Làm mới danh sách giao dịch"
              disabled={refreshing}
              onClick={() => void load(true)}
              className="min-h-9 min-w-9"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <ResponsiveTable<LiveOpsDeal>
            rows={pagedDeals}
            getKey={(d) => d.id}
            columns={columns}
            empty={
              <StateDisplay
                variant="empty"
                compact
                title="Không có giao dịch phù hợp"
                description="Chưa có giao dịch nào khớp với bộ lọc hiện tại."
              />
            }
          />

          <Pagination
            page={safePage}
            pageCount={pageCount}
            onPageChange={setPage}
          />
        </CardContent>
      </Card>

      {/* Assign Resolver Dialog */}
      <Dialog
        open={Boolean(assignDeal)}
        onOpenChange={(open) => {
          if (!open && !assignBusy) setAssignDeal(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Phân công Trọng tài viên</DialogTitle>
            <DialogDescription className="break-all">
              Giao dịch:{" "}
              <code className="font-mono-tabular">
                {assignDeal?.id ?? ""}
              </code>{" "}
              • Yêu cầu phiên đăng nhập Admin ≤ 10 phút.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handlePrepareAssignConfirm} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="assign-resolver-select">
                Chọn Trọng tài viên đang hoạt động
              </Label>
              {resolvers.length > 0 ? (
                <Select
                  value={
                    resolvers.some((r) => r.address === selectedResolver)
                      ? selectedResolver
                      : ""
                  }
                  onValueChange={setSelectedResolver}
                >
                  <SelectTrigger id="assign-resolver-select">
                    <SelectValue placeholder="Chọn tài khoản Trọng tài viên..." />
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
                  Chưa có người phân xử nào được cấp quyền Trọng tài viên. Hãy
                  cấp quyền tại mục Người dùng hoặc nhập địa chỉ ví Stellar bên
                  dưới.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="assign-resolver-addr">
                Địa chỉ ví Trọng tài viên
              </Label>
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
                      className="min-h-9"
                      onClick={() =>
                        void session
                          .connect()
                          .then(() => {
                            setNeedsReauth(false);
                            setAssignError(null);
                          })
                          .catch((err: unknown) =>
                            setAssignError(
                              errorMessage(
                                err,
                                "Không thể xác thực lại ví Admin."
                              )
                            )
                          )
                      }
                    >
                      <WalletCards className="h-4 w-4" />
                      Xác thực lại ví Admin
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={assignBusy}
                onClick={() => setAssignDeal(null)}
                className="min-h-10"
              >
                Đóng
              </Button>
              <Button
                type="submit"
                variant="accent"
                disabled={assignBusy}
                className="min-h-10"
              >
                Tiếp tục xác nhận
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Xác nhận ký lệnh phân công Trọng tài viên"
        description="Lệnh phân công sẽ được ghi nhận lên hợp đồng Soroban và thông báo tới Trọng tài viên được chỉ định."
        tone="financial"
        confirmLabel="Ký lệnh phân công"
        busy={assignBusy}
        onConfirm={handleConfirmAssign}
      >
        {assignDeal && (
          <div className="space-y-2 text-xs">
            <div>
              <span className="font-semibold text-vpay-muted">Giao dịch: </span>
              <span className="break-all font-mono-tabular font-semibold text-vpay-ink">
                {assignDeal.id}
              </span>
            </div>
            <div>
              <span className="font-semibold text-vpay-muted">
                Trọng tài viên mới:{" "}
              </span>
              <span className="break-all font-mono-tabular font-semibold text-vpay-ink">
                {selectedResolver.trim()}
              </span>
            </div>
            {assignDeal.assigned && (
              <div>
                <span className="font-semibold text-vpay-muted">
                  Trọng tài trước đó:{" "}
                </span>
                <span className="font-mono-tabular text-vpay-muted">
                  {truncateMiddle(assignDeal.assigned, 6, 4)}
                </span>
              </div>
            )}
          </div>
        )}
      </ConfirmActionDialog>
    </div>
  );
}
