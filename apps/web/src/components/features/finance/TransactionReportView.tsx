"use client";

import { useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatAssetFromBaseUnits, formatDurationVi } from "@/lib/formatters";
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
  return new URLSearchParams({
    from: String(Date.parse(`${from}T00:00:00+07:00`) / 1000),
    to: String(Date.parse(`${to}T23:59:59+07:00`) / 1000),
  });
}

export function TransactionReportView({ staff = false }: { staff?: boolean }) {
  const [from, setFrom] = useState(() => vietnamDate(29));
  const [to, setTo] = useState(() => vietnamDate(0));
  const [range, setRange] = useState(() => ({ from: vietnamDate(29), to: vietnamDate(0) }));
  const [report, setReport] = useState<TransactionReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const route = staff ? "admin/report" : "seller/report";

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    api<TransactionReport>(`${route}?${rangeQuery(range.from, range.to)}`)
      .then((result) => { if (active) setReport(result); })
      .catch((cause: unknown) => {
        if (!active) return;
        setReport(null);
        setError(cause instanceof Error ? cause.message : "Chưa tải được báo cáo.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [range, route]);

  const disputeRate = report?.funded
    ? new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 }).format(report.disputed / report.funded)
    : "—";

  function download() {
    if (!report) return;
    const header = ["Từ ngày", "Đến ngày", "Tạo mới", "Đã ký quỹ", "Đã quyết toán", "Đã hủy trước ký quỹ", "Từng tranh chấp", "Chờ đối soát khoản trả", "Số mẫu thời gian", "Trung bình tới quyết toán (giây)"];
    const counts = [range.from, range.to, report.total, report.funded, report.completed, report.cancelled, report.disputed,
      report.unverifiedPayouts, report.durationSamples, report.averageSettlementSeconds ?? ""];
    const assets = ["Tài sản", "Issuer", "Đang ký quỹ (đơn vị nhỏ nhất)", "Seller đã nhận (đơn vị nhỏ nhất)", "Seller chờ nhận (đơn vị nhỏ nhất)"];
    const rows = report.assets.map((row) => [row.asset, row.issuer ?? "", row.lockedMinor, row.receivedMinor, row.unclaimedMinor]);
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

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="pt-5">
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); setRange({ from, to }); }}>
            <div className="space-y-1"><Label htmlFor="report-from">Ngày tạo từ</Label><Input id="report-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} required /></div>
            <div className="space-y-1"><Label htmlFor="report-to">Ngày tạo đến</Label><Input id="report-to" type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} required /></div>
            <Button type="submit" disabled={loading}>Xem báo cáo</Button>
            <Button type="button" variant="outline" disabled={loading || !report} onClick={download}>Tải CSV</Button>
          </form>
        </CardContent>
      </Card>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {loading && <p role="status" className="text-sm text-vpay-muted">Đang tải báo cáo…</p>}
      {!loading && report && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric title="Giao dịch tạo mới" value={report.total} detail={`${report.funded} đã ký quỹ · ${report.cancelled} hủy trước ký quỹ`} />
            <Metric title="Đã quyết toán" value={report.completed} detail={`${report.unverifiedPayouts} đơn còn chờ đối soát khoản trả`} />
            <Metric title="Tỷ lệ tranh chấp" value={disputeRate} detail={`${report.disputed} đơn từng tranh chấp trên ${report.funded} đơn đã ký quỹ`} />
            <Metric title="Thời gian đến quyết toán" value={report.averageSettlementSeconds == null ? "—" : formatDurationVi(report.averageSettlementSeconds)} detail={`Trung bình theo ${report.durationSamples} đơn có đủ mốc sổ cái`} />
          </div>
          <Card>
            <CardHeader><CardTitle className="text-base">Tài sản theo sổ cái</CardTitle></CardHeader>
            <CardContent>
              {report.assets.length === 0 ? <p className="text-sm text-vpay-muted">Chưa có giao dịch đã ký quỹ trong khoảng đã chọn.</p> : (
                <Table>
                  <TableHeader><TableRow><TableHead>Tài sản</TableHead><TableHead>Đang ký quỹ</TableHead><TableHead>Seller đã nhận</TableHead><TableHead>Seller chờ nhận</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {report.assets.map((row) => (
                      <TableRow key={`${row.asset}:${row.issuer ?? ""}`}>
                        <TableCell title={row.issuer ?? undefined}>{row.asset}</TableCell>
                        {[row.lockedMinor, row.receivedMinor, row.unclaimedMinor].map((amount, index) => (
                          <TableCell key={index}>{formatAssetFromBaseUnits(amount, row.asset)}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function Metric({ title, value, detail }: { title: string; value: string | number; detail: string }) {
  return (
    <Card>
      <CardContent className="space-y-1 pt-5">
        <p className="text-sm font-medium text-vpay-muted">{title}</p>
        <p className="text-xl font-semibold">{value}</p>
        <p className="text-xs text-vpay-muted">{detail}</p>
      </CardContent>
    </Card>
  );
}
