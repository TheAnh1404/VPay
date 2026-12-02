"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  PackageOpen,
  Scale,
  WalletCards,
} from "lucide-react";
import { api } from "@/services/stellar.service";
import { useAccount } from "./session";
import { walletForDeal } from "@/lib/wallet";
import {
  date,
  dealPath,
  disputePhases,
  label,
  phases,
  short,
  type Activity,
  type Portfolio,
  type Receipt,
  type Summary,
} from "./model";
import {
  Empty,
  Events,
  Feedback,
  Field,
  formValues,
  Heading,
  LinkButton,
  Loading,
  Panel,
  useRemote,
  useTask,
} from "./ui";
import { InviteEntry } from "./public";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { StellarTxBadge } from "@/components/shared/StellarTxBadge";
import {
  getDealAsset,
  getDealPrincipalMinor,
} from "@/components/features/transactions/transaction-helpers";
import { formatAssetFromBaseUnits } from "@/lib/formatters";
import type { LiveUser, LiveWalletOverview } from "@/types/vpay";

export function OrderRows({
  items,
  user,
}: {
  items: Summary[];
  user: LiveUser;
}) {
  return items.length ? (
    <div className="divide-y divide-border rounded-xl border border-border bg-surface-lowest">
      {items.map((d) => (
        <Link
          key={d.id}
          className="flex flex-wrap items-center justify-between gap-3 p-4 transition-colors hover:bg-surface-low/50"
          href={dealPath(d.id)}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-low text-vpay-ink">
              {d.seller === walletForDeal(user, d) ? (
                <ArrowUpRight className="h-4 w-4" />
              ) : (
                <ArrowDownLeft className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-vpay-ink">
                {d.terms.title}
              </div>
              <div className="font-mono-tabular text-xs text-vpay-muted">
                {d.seller === walletForDeal(user, d) ? "Bạn bán" : "Bạn mua"} · {date(d.created)}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <StatusBadge status={d.phase} />
            <span className="font-mono-tabular text-sm font-bold text-vpay-ink">
              {formatAssetFromBaseUnits(
                getDealPrincipalMinor(d),
                getDealAsset(d),
                { showUnit: true }
              )}
            </span>
            <ArrowRight size={16} className="text-vpay-muted" />
          </div>
        </Link>
      ))}
    </div>
  ) : (
    <Empty>Chưa có giao dịch phù hợp.</Empty>
  );
}

export function Dashboard() {
  const { user } = useAccount();
  const p = useRemote<Portfolio>("dashboard", 20000);
  const r = useRemote<Summary[]>("transactions?limit=5", 20000);

  return (
    <div className="space-y-6">
      <Heading title="Tổng quan" sub={user.name}>
        <LinkButton href="/app/transactions/new" primary>
          Tạo giao dịch
        </LinkButton>
      </Heading>
      {p.data ? (
        <div className="vp-metrics">
          {(() => {
            const usdc = p.data.totalsByAsset?.USDC;
            const asset = usdc ? "USDC" : "XLM";
            const locked = usdc?.buyerLockedMinor ?? p.data.buyerLockedStroops;
            return (
              <div className="vp-metric featured">
                <WalletCards />
                <span>{asset} của bạn đang ký quỹ</span>
                <b>
                  {formatAssetFromBaseUnits(locked, asset)} <small>{asset}</small>
                </b>
              </div>
            );
          })()}
          <div className="vp-metric">
            <PackageOpen />
            <span>Giao dịch đang hoạt động</span>
            <b>{p.data.active}</b>
            <small>
              {p.data.buying} giao dịch mua · {p.data.selling} giao dịch bán
            </small>
          </div>
          <div className="vp-metric">
            <Scale />
            <span>Hồ sơ đang xử lý</span>
            <b>{p.data.disputes}</b>
            <Link href="/app/disputes">Xem khiếu nại →</Link>
          </div>
        </div>
      ) : (
        <Loading error={p.error} retry={p.refresh} />
      )}
      <Panel
        title="Giao dịch gần đây"
        action={
          <Link className="vp-link" href="/app/transactions">
            Xem tất cả →
          </Link>
        }
      >
        {r.data ? (
          <OrderRows items={r.data} user={user} />
        ) : (
          <Loading error={r.error} retry={r.refresh} />
        )}
      </Panel>
      <Panel>
        <InviteEntry />
      </Panel>
    </div>
  );
}

export function Transactions({
  initialRole = "",
  onlyCases = false,
}: {
  initialRole?: string;
  onlyCases?: boolean;
}) {
  const { user } = useAccount();
  const [role, setRole] = useState(initialRole);
  const [phase, setPhase] = useState("");
  const [id, setId] = useState("");
  const [dates, setDates] = useState<{ from?: number; to?: number }>({});
  const [page, setPage] = useState(0);

  const q = new URLSearchParams({
    role,
    phase,
    id,
    limit: "25",
    offset: String(page * 25),
  });
  if (onlyCases) q.set("cases", "1");
  if (dates.from !== undefined) q.set("from", String(dates.from));
  if (dates.to !== undefined) q.set("to", String(dates.to));
  const r = useRemote<Summary[]>("transactions?" + q);

  return (
    <div className="space-y-6">
      <Heading
        title={onlyCases ? "Khiếu nại và trả hàng" : "Giao dịch của bạn"}
      >
        <LinkButton primary href="/app/transactions/new">
          Tạo giao dịch
        </LinkButton>
      </Heading>
      <Panel>
        <div className="vp-toolbar">
          <div className="vp-tabs">
            {[
              ["", "Tất cả"],
              ["buying", "Đang mua"],
              ["selling", "Đang bán"],
            ].map(([k, n]) => (
              <button
                key={n}
                aria-pressed={role === k}
                onClick={() => {
                  setRole(k);
                  setPage(0);
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <select
            aria-label="Lọc trạng thái"
            value={phase}
            onChange={(e) => {
              setPhase(e.target.value);
              setPage(0);
            }}
          >
            <option value="">Mọi trạng thái</option>
            {(onlyCases
              ? [...disputePhases, "Released", "Refunded", "Split"]
              : Object.keys(phases)
            ).map((k) => (
              <option key={k} value={k}>
                {label(k)}
              </option>
            ))}
          </select>
        </div>
        <form
          className="vp-search"
          onSubmit={(e) => {
            const fields = formValues(e);
            const from = fields.from
              ? new Date(fields.from + "T00:00:00").getTime() / 1000
              : undefined;
            const to = fields.to
              ? new Date(fields.to + "T23:59:59").getTime() / 1000
              : undefined;
            const endInput = e.currentTarget.elements.namedItem(
              "to"
            ) as HTMLInputElement;
            endInput.setCustomValidity(
              from !== undefined && to !== undefined && from > to
                ? "Ngày kết thúc phải sau hoặc trùng ngày bắt đầu."
                : ""
            );
            if (!e.currentTarget.reportValidity()) return;
            setDates({ from, to });
            setId(fields.id.trim());
            setPage(0);
          }}
        >
          <input
            name="id"
            aria-label="Mã giao dịch"
            placeholder="Tìm theo mã giao dịch đầy đủ"
          />
          <label className="vp-field">
            Từ ngày
            <input
              type="date"
              name="from"
              onChange={(e) =>
                (
                  e.target.form!.elements.namedItem("to") as HTMLInputElement
                ).setCustomValidity("")
              }
            />
          </label>
          <label className="vp-field">
            Đến ngày
            <input
              type="date"
              name="to"
              onChange={(e) => e.target.setCustomValidity("")}
            />
          </label>
          <button className="vp-btn">Tìm kiếm</button>
        </form>
        {r.data ? (
          <>
            <OrderRows items={r.data} user={user} />
            <div className="vp-pagination">
              <button disabled={!page} onClick={() => setPage(page - 1)}>
                Trang trước
              </button>
              <span>Trang {page + 1}</span>
              <button
                disabled={r.data.length < 25}
                onClick={() => setPage(page + 1)}
              >
                Trang sau
              </button>
            </div>
          </>
        ) : (
          <Loading error={r.error} retry={r.refresh} />
        )}
      </Panel>
    </div>
  );
}

export function ReceiptRows({ rows }: { rows: Receipt[] }) {
  return rows.length ? (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-low p-3 text-xs"
          key={r.hash}
        >
          <div>
            <strong className="text-vpay-ink">{label(r.action)}</strong>
            <div className="font-mono-tabular text-[11px] text-vpay-muted">
              {date(r.created)}
              {r.deal && (
                <>
                  {" "}
                  ·{" "}
                  <Link
                    className="font-semibold text-vpay-emerald hover:underline"
                    href={dealPath(r.deal)}
                  >
                    Giao dịch {short(r.deal)}
                  </Link>
                </>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={r.status} />
            <StellarTxBadge hash={r.hash} label="Tx" />
          </div>
        </div>
      ))}
    </div>
  ) : (
    <Empty>Chưa có lệnh tài chính.</Empty>
  );
}

export function Wallet() {
  const r = useRemote<LiveWalletOverview>("wallet");
  const h = useRemote<Receipt[]>("wallet/history", 20000);

  return (
    <div className="space-y-6">
      <Heading title="Ví và biên nhận" />
      {r.data ? (
        <div className="vp-metrics">
          {[
            [
              "Số dư USDC Circle",
              r.data.walletBalanceUsdc ?? "0",
              "USDC",
            ],
            [
              "Số dư XLM (phí & dự trữ)",
              r.data.walletBalanceXlm,
              "XLM",
            ],
            [
              "Đang ký quỹ",
              formatAssetFromBaseUnits(
                r.data.balancesByAsset?.USDC?.buyerLockedMinor ??
                  r.data.buyerLockedStroops,
                r.data.balancesByAsset?.USDC ? "USDC" : "XLM"
              ),
              r.data.balancesByAsset?.USDC ? "USDC" : "XLM",
            ],
            [
              "Dự kiến nhận khi bán",
              formatAssetFromBaseUnits(
                r.data.balancesByAsset?.USDC?.sellerExpectedMinor ??
                  r.data.sellerExpectedStroops,
                r.data.balancesByAsset?.USDC ? "USDC" : "XLM"
              ),
              r.data.balancesByAsset?.USDC ? "USDC" : "XLM",
            ],
          ].map(([k, v, unit], i) => (
            <div key={k} className={"vp-metric " + (!i ? "featured" : "")}>
              <WalletCards />
              <span>{k}</span>
              <b>
                {v} <small>{unit}</small>
              </b>
            </div>
          ))}
        </div>
      ) : (
        <Loading error={r.error} retry={r.refresh} />
      )}
      <Panel title="Lịch sử lệnh tài chính">
        {h.data ? (
          <ReceiptRows rows={h.data} />
        ) : (
          <Loading error={h.error} retry={h.refresh} />
        )}
      </Panel>
    </div>
  );
}

export function Notifications() {
  const r = useRemote<Activity[]>("notifications", 20000);
  return (
    <div className="space-y-6">
      <Heading title="Thông báo" />
      <Panel>
        {r.data ? (
          <Events rows={r.data} links />
        ) : (
          <Loading error={r.error} retry={r.refresh} />
        )}
      </Panel>
    </div>
  );
}

export function Settings() {
  const s = useAccount();
  const t = useTask();
  return (
    <div className="space-y-6">
      <Heading title="Tài khoản" />
      <Panel title="Hồ sơ">
        <p className="mono vp-break">{s.user.address}</p>
        <form
          className="vp-form"
          onSubmit={(e) => {
            const b = formValues(e);
            void t.run(async () => {
              await api("me", { name: b.name });
              await s.load();
              return "Đã lưu tên hiển thị.";
            });
          }}
        >
          <Field
            name="name"
            title="Tên hiển thị"
            value={s.user.name}
            maxLength={80}
          />
          <button className="vp-btn" disabled={t.busy}>
            Lưu thay đổi
          </button>
        </form>
      </Panel>
      <Panel title="Phiên đăng nhập">
        <div className="vp-actions">
          <button
            className="vp-btn"
            disabled={t.busy}
            onClick={() =>
              t.run(async () => {
                await s.connect();
                return "Đã xác thực lại bằng ví.";
              })
            }
          >
            Xác thực lại bằng Varial
          </button>
          <button
            className="vp-btn danger"
            disabled={t.busy}
            onClick={() =>
              t.run(async () => {
                if (!window.confirm("Đăng xuất tất cả thiết bị của ví này?")) {
                  return;
                }
                await api("auth/logout-all", {});
                s.clear();
              })
            }
          >
            Đăng xuất mọi thiết bị
          </button>
        </div>
      </Panel>
      <Feedback task={t} />
    </div>
  );
}
