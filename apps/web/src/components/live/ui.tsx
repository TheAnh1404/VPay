"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Inbox,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { api } from "@/services/stellar.service";
import { bodyOf, date, dealPath, label, short, type Activity } from "./model";

export function useRemote<T>(path: string | null, poll = 0) {
  const [record, set] = useState<{ key: string; data?: T; error?: string }>({
    key: "",
  });
  const [generation, reload] = useState(0);
  useEffect(() => {
    if (!path) return;
    let active = true;
    let pending = false;
    async function read() {
      if (pending || !path) return;
      pending = true;
      try {
        const data = await api<T>(path);
        if (active) set({ key: path, data });
      } catch (e) {
        if (active) {
          set({
            key: path,
            error: e instanceof Error ? e.message : "Không tải được dữ liệu.",
          });
        }
      } finally {
        pending = false;
      }
    }
    void read();
    const timer = poll ? setInterval(read, poll) : null;
    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
  }, [path, poll, generation]);
  const refresh = useCallback(() => reload((n) => n + 1), []);
  return { ...(path && record.key === path ? record : {}), refresh };
}

export function useTask() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function run(fn: () => Promise<string | void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const message = await fn();
      if (message) setNotice(message);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Không thực hiện được yêu cầu."
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, error, notice, run };
}

export type Task = ReturnType<typeof useTask>;

export function Feedback({ task }: { task: Task }) {
  return (
    <div className="space-y-2 empty:hidden">
      {task.busy && (
        <Alert variant="info" role="status">
          <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" />
          <AlertDescription className="text-xs font-medium">
            Đang xử lý…
          </AlertDescription>
        </Alert>
      )}
      {task.error && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs font-medium">
            {task.error}
          </AlertDescription>
        </Alert>
      )}
      {task.notice && (
        <Alert variant="emerald" role="status">
          <CheckCircle2 className="h-4 w-4" />
          <AlertDescription className="text-xs font-medium">
            {task.notice}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}

export function Loading({
  error,
  retry,
}: {
  error?: string;
  retry?: () => void;
}) {
  if (error) {
    return (
      <StateDisplay
        variant="error"
        compact
        description={error}
        actionLabel={retry ? "Thử lại" : undefined}
        onAction={retry}
      />
    );
  }
  return <StateDisplay variant="loading" compact />;
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-border bg-surface-low/50 px-4 py-8 text-center text-sm text-vpay-muted">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface-lowest text-vpay-muted shadow-card">
        <Inbox className="h-5 w-5" />
      </div>
      <span>{children}</span>
    </div>
  );
}

export function Brand() {
  return (
    <Link
      href="/"
      className="inline-flex items-center gap-2.5 rounded-lg font-extrabold tracking-tight text-vpay-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      aria-label="VPay · Trang chủ"
    >
      <span
        className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-xs font-black text-vpay-lime shadow-sm"
        aria-hidden="true"
      >
        V
      </span>
      <span className="text-base">VPay</span>
    </Link>
  );
}

export function Network() {
  return (
    <Badge variant="emerald" className="gap-1.5 font-medium">
      <span
        className="h-2 w-2 rounded-full bg-vpay-emerald"
        aria-hidden="true"
      />
      Stellar Testnet
    </Badge>
  );
}

export function Tag({ value }: { value: string }) {
  return <StatusBadge status={value} showIcon={false} />;
}

export function Panel({
  title,
  children,
  id,
  action,
}: {
  title?: string;
  children: ReactNode;
  id?: string;
  action?: ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-20 rounded-xl border border-border bg-surface-lowest p-5 shadow-card sm:p-6"
    >
      {title && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <h2 className="text-base font-bold tracking-tight text-vpay-ink">
            {title}
          </h2>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Heading({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-vpay-ink sm:text-3xl">
          {title}
        </h1>
        {sub && <p className="text-sm text-vpay-muted">{sub}</p>}
      </div>
      {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </div>
  );
}

export function LinkButton({
  href,
  children,
  primary = false,
}: {
  href: string;
  children: ReactNode;
  primary?: boolean;
}) {
  return (
    <Button asChild variant={primary ? "accent" : "outline"}>
      <Link href={href}>
        {children}
        <ArrowRight className="h-4 w-4" />
      </Link>
    </Button>
  );
}

export function Field({
  name,
  title,
  value,
  type = "text",
  multiline = false,
  required = true,
  maxLength,
  min,
  step,
}: {
  name: string;
  title: string;
  value?: string;
  type?: string;
  multiline?: boolean;
  required?: boolean;
  maxLength?: number;
  min?: number;
  step?: string;
}) {
  const fieldId = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={fieldId}>{title}</Label>
      {multiline ? (
        <Textarea
          id={fieldId}
          name={name}
          defaultValue={value}
          required={required}
          maxLength={maxLength}
          rows={3}
        />
      ) : (
        <Input
          id={fieldId}
          name={name}
          type={type}
          defaultValue={value}
          required={required}
          maxLength={maxLength}
          min={min}
          step={step}
        />
      )}
    </div>
  );
}

export type Values = Record<string, string>;
export function formValues(e: FormEvent<HTMLFormElement>): Values {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Values;
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([k, v]) => (
        <div
          key={k}
          className="rounded-lg border border-border bg-surface-low/60 p-3"
        >
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-vpay-muted">
            {k}
          </dt>
          <dd className="mt-1 break-words text-sm font-semibold text-vpay-ink">
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Events({
  rows,
  links = false,
}: {
  rows: Activity[];
  links?: boolean;
}) {
  return rows.length ? (
    <ol className="space-y-3">
      {rows.map((r) => {
        const b = bodyOf(r);
        const summary = [b.phase, b.action, b.kind, b.status]
          .filter((v): v is string => typeof v === "string")
          .map(label)
          .join(" · ");
        return (
          <li
            key={r.id}
            className="flex items-start gap-3 rounded-xl border border-border bg-surface-lowest p-3.5 shadow-card"
          >
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-vpay-emerald/10 text-vpay-emerald">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong className="text-sm font-semibold text-vpay-ink">
                  {label(r.kind)}
                </strong>
                <small className="font-mono-tabular text-xs text-vpay-muted">
                  {date(r.at)} · {short(r.actor)}
                </small>
              </div>
              {summary && (
                <p className="text-xs font-medium text-vpay-muted">{summary}</p>
              )}
              {["content", "rationale", "reason", "request", "tracking"].map(
                (k) =>
                  typeof b[k] === "string" ? (
                    <p key={k} className="break-words text-xs text-vpay-ink">
                      {String(b[k])}
                    </p>
                  ) : null
              )}
              {b.target === "buyer" || b.target === "seller" ? (
                <p className="text-xs text-vpay-muted">
                  Bên cần phản hồi ·{" "}
                  {b.target === "buyer" ? "Người mua" : "Người bán"}
                </p>
              ) : null}
              {typeof b.due === "number" && (
                <p className="font-mono-tabular text-xs text-vpay-muted">
                  Hạn phản hồi · {date(b.due)}
                </p>
              )}
              {links && r.deal && (
                <Link
                  className="inline-flex items-center text-xs font-semibold text-vpay-emerald hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                  href={dealPath(r.deal)}
                >
                  Mở giao dịch {short(r.deal)}
                </Link>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  ) : (
    <Empty>Chưa có hoạt động.</Empty>
  );
}
