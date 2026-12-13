"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Download } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResponsiveTable, type ResponsiveTableColumn } from "@/components/shared/ResponsiveTable";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { errorMessage } from "@/lib/errors";
import { formatAssetFromBaseUnits, formatDurationVi } from "@/lib/formatters";
import { VPAY_ROUTES } from "@/lib/routes";
import { TERMS } from "@/lib/terminology";
import { api } from "@/services/stellar.service";
import type { EscrowAsset } from "@/types/vpay";

interface TransactionReport {
  total: number;
  funded: number;
  completed: number;
  cancelled: number;
  disputed: number;
  unverifiedPayouts: number;
  averageSettlementSeconds: number | null;
  durationSamples: number;
  assets: {
    asset: EscrowAsset;
    issuer: string | null;
    lockedMinor: string;
    receivedMinor: string;
    unclaimedMinor: string;
  }[];
}

function vietnamDate(daysAgo: number) {
  return new Date(Date.now() + 7 * 3600000 - daysAgo * 86400000).toISOString().slice(0, 10);
}

function rangeQuery(from: string, to: string) {
  const fromMs = Date.parse(`${from}T00:00:00+07:00`);
  const toMs = Date.parse(`${to}T23:59:59+07:00`);
  const safeFrom = Number.isFinite(fromMs) ? Math.floor(fromMs / 1000) : 0;
  const safeTo = Number.isFinite(toMs) ? Math.max(safeFrom, Math.floor(toMs / 1000)) : safeFrom;
  return new URLSearchParams({
    from: String(safeFrom),
    to: String(safeTo),
  });
}

export function TransactionReportView({ staff = false }: { staff?: boolean }) {
  const [from, setFrom] = useState(() => vietnamDate(29));
  const [to, setTo] = useState(() => vietnamDate(0));
  const [range, setRange] = useState(() => ({ from: vietnamDate(29), to: vietnamDate(0) }));
  const [rangeError, setRangeError] = useState("");
  const [report, setReport] = useState<TransactionReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const route = staff ? "admin/report" : "seller/report";

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await api<TransactionReport>(`${route}?${rangeQuery(range.from, range.to)}`);
      setReport(result);
    } catch (cause) {
      setReport(null);
      setError(errorMessage(cause, "Chưa tải được báo cáo."));
    } finally {
      setLoading(false);
    }
  }, [range, route]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const disputeRate = report?.funded
    ? new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 }).format(report.disputed / report.funded)
    : "—";

  function download() {
    if (!report) return;
    const header = ["Từ ngày", "Đến ngày", "Tạo mới", "Đã ký quỹ", "Đã quyết toán", "Đã hủy trước ký quỹ", "Từng tranh chấp", "Chờ đối soát khoản trả", "Số mẫu thời gian", "Trung bình tới quyết toán (giây)"];
    const counts = [range.from, range.to, report.total, report.funded, report.completed, report.cancelled, report.disputed,
      report.unverifiedPayouts, report.durationSamples, report.averageSettlementSeconds ?? ""];
    const assets = ["Tài sản", "Nhà phát hành", "Đang ký quỹ", "Người bán đã nhận", "Người bán chờ nhận"];
    const rows = report.assets.map((row) => [
      row.asset,
      row.issuer ?? "",
      formatAssetFromBaseUnits(row.lockedMinor, row.asset, { showUnit: true }),
      formatAssetFromBaseUnits(row.receivedMinor, row.asset, { showUnit: true }),
      formatAssetFromBaseUnits(row.unclaimedMinor, row.asset, { showUnit: true }),
    ]);
    const csv = [header, counts, [], assets, ...rows].map((row) =>
      row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","),
    ).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `vpay-${staff ? "van-hanh" : "ban-hang"}-${range.from}-${range.to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  type AssetRow = TransactionReport["assets"][number];
  const assetColumns: ResponsiveTableColumn<AssetRow>[] = useMemo(
    () => [
      {
        key: "asset",
        header: "Tài sản",
        className: "font-semibold text-vpay-ink",
        cell: (row) => (
          <span title={row.issuer ?? undefined}>{row.asset}</span>
        ),
      },
      {
        key: "locked",
        header: "Đang ký quỹ",
        className: "font-mono-tabular",
        cell: (row) => formatAssetFromBaseUnits(row.lockedMinor, row.asset, { showUnit: true }),
      },
      {
        key: "received",
        header: "Người bán đã nhận",
        className: "font-mono-tabular",
        cell: (row) => formatAssetFromBaseUnits(row.receivedMinor, row.asset, { showUnit: true }),
      },
      {
        key: "unclaimed",
        header: "Người bán chờ nhận",
        className: "font-mono-tabular",
        cell: (row) => formatAssetFromBaseUnits(row.unclaimedMinor, row.asset, { showUnit: true }),
      },
    ],
    []
  );

  return (
    <div className="space-y-5">
      {!staff && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-vpay-muted">
          <Link href={VPAY_ROUTES.APP_DASHBOARD} className="hover:text-vpay-ink">
            Tổng quan
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link href={VPAY_ROUTES.APP_TRANSACTIONS("selling")} className="hover:text-vpay-ink">
            {TERMS.SELLER_ORDER}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-semibold text-vpay-ink">Báo cáo bán hàng</span>
        </div>
      )}

      <Card>
        <CardContent className="pt-5">
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!from || !to) {
                setRangeError("Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc.");
                return;
              }
              if (from > to) {
                setRangeError("Ngày bắt đầu không được lớn hơn ngày kết thúc.");
                return;
              }
              setRangeError("");
              setRange({ from, to });
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="report-from">Ngày tạo từ</Label>
              <Input
                id="report-from"
                type="date"
                value={from}
                max={to || undefined}
                onChange={(event) => {
                  const nextFrom = event.target.value;
                  setFrom(nextFrom);
                  if (to && nextFrom > to) setTo(nextFrom);
                  setRangeError("");
                }}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="report-to">Ngày tạo đến</Label>
              <Input
                id="report-to"
                type="date"
                value={to}
                min={from || undefined}
                onChange={(event) => {
                  setTo(event.target.value);
                  setRangeError("");
                }}
                required
              />
            </div>
            <Button type="submit" disabled={loading}>Xem báo cáo</Button>
            <Button type="button" variant="outline" disabled={loading || !report} onClick={download}>
              <Download className="h-4 w-4" />
              Tải CSV
            </Button>
          </form>
          {rangeError && (
            <Alert variant="destructive" className="mt-3">
              <AlertDescription className="text-xs">{rangeError}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {loading ? (
        <StateDisplay variant="loading" />
      ) : error ? (
        <StateDisplay
          variant="error"
          title="Không thể tải báo cáo"
          description={error}
          onAction={() => void loadReport()}
        />
      ) : report ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric title="Giao dịch tạo mới" value={report.total} detail={`${report.funded} đã ký quỹ · ${report.cancelled} hủy trước ký quỹ`} />
            <Metric title="Đã quyết toán" value={report.completed} detail={`${report.unverifiedPayouts} đơn còn chờ đối soát khoản trả`} />
            <Metric title={`Tỷ lệ ${TERMS.DISPUTE.toLowerCase()}`} value={disputeRate} detail={`${report.disputed} đơn từng khiếu nại trên ${report.funded} đơn đã ký quỹ`} />
            <Metric title="Thời gian đến quyết toán" value={report.averageSettlementSeconds == null ? "—" : formatDurationVi(report.averageSettlementSeconds)} detail={`Trung bình theo ${report.durationSamples} đơn có đủ mốc sổ cái`} />
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Tài sản theo sổ cái</CardTitle>
            </CardHeader>
            <CardContent>
              {report.assets.length === 0 ? (
                <StateDisplay
                  variant="empty"
                  compact
                  title="Chưa có dữ liệu tài sản trong khoảng thời gian này"
                  description="Thử mở rộng khoảng ngày để xem tổng hợp dòng tiền ký quỹ."
                />
              ) : (
                <ResponsiveTable
                  rows={report.assets}
                  getKey={(row) => `${row.asset}:${row.issuer ?? ""}`}
                  columns={assetColumns}
                />
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

function Metric({ title, value, detail }: { title: string; value: string | number; detail: string }) {
  return (
    <Card>
      <CardContent className="space-y-1 pt-5">
        <p className="text-sm font-medium text-vpay-muted">{title}</p>
        <p className="font-mono-tabular text-xl font-semibold text-vpay-ink">{value}</p>
        <p className="text-xs text-vpay-muted">{detail}</p>
      </CardContent>
    </Card>
  );
}
