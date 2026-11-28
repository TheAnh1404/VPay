"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Inbox, LoaderCircle, ShieldCheck } from "lucide-react";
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
    <>
      {task.busy && (
        <p className="vp-feedback" role="status">
          <LoaderCircle size={16} className="vp-spin" /> Đang xử lý…
        </p>
      )}
      {task.error && (
        <p className="vp-feedback bad" role="alert">
          {task.error}
        </p>
      )}
      {task.notice && (
        <p className="vp-feedback good" role="status">
          {task.notice}
        </p>
      )}
    </>
  );
}

export function Loading({
  error,
  retry,
}: {
  error?: string;
  retry?: () => void;
}) {
  return error ? (
    <div role="alert" className="vp-feedback bad">
      {error}{" "}
      {retry && (
        <button type="button" className="vp-link" onClick={retry}>
          Thử lại
        </button>
      )}
    </div>
  ) : (
    <p role="status" className="vp-loading">
      <LoaderCircle size={17} className="vp-spin" /> Đang tải…
    </p>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="vp-empty">
      <Inbox size={26} />
      <span>{children}</span>
    </div>
  );
}

export function Brand() {
  return (
    <Link href="/" className="vp-brand" aria-label="VPay · Trang chủ">
      <span className="vp-mark" aria-hidden="true">
        <i />
        <b />
      </span>
      VPay
    </Link>
  );
}

export function Network() {
  return (
    <span className="vp-network">
      <i /> Stellar Testnet
    </span>
  );
}

export function Tag({ value }: { value: string }) {
  return (
    <span className="vp-tag" data-status={value}>
      {label(value)}
    </span>
  );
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
    <section className="vp-panel" id={id}>
      {title && (
        <header>
          <h2>{title}</h2>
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
    <div className="vp-heading">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children}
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
    <Link href={href} className={"vp-btn " + (primary ? "primary" : "")}>
      {children}
      <ArrowRight size={16} />
    </Link>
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
  return (
    <label className="vp-field">
      {title}
      {multiline ? (
        <textarea
          name={name}
          defaultValue={value}
          required={required}
          maxLength={maxLength}
          rows={3}
        />
      ) : (
        <input
          name={name}
          type={type}
          defaultValue={value}
          required={required}
          maxLength={maxLength}
          min={min}
          step={step}
        />
      )}
    </label>
  );
}

export type Values = Record<string, string>;
export function formValues(e: FormEvent<HTMLFormElement>): Values {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Values;
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="vp-facts">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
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
    <ol className="vp-events">
      {rows.map((r) => {
        const b = bodyOf(r);
        const summary = [b.phase, b.action, b.kind, b.status]
          .filter((v): v is string => typeof v === "string")
          .map(label)
          .join(" · ");
        return (
          <li key={r.id}>
            <ShieldCheck size={17} />
            <div>
              <strong>{label(r.kind)}</strong>
              <small>
                {date(r.at)} · {short(r.actor)}
              </small>
              {summary && <p>{summary}</p>}
              {["content", "rationale", "reason", "request", "tracking"].map(
                (k) =>
                  typeof b[k] === "string" ? (
                    <p key={k}>{String(b[k])}</p>
                  ) : null
              )}
              {b.target === "buyer" || b.target === "seller" ? (
                <p>
                  Bên cần phản hồi ·{" "}
                  {b.target === "buyer" ? "Người mua" : "Người bán"}
                </p>
              ) : null}
              {typeof b.due === "number" && (
                <p>Hạn phản hồi · {date(b.due)}</p>
              )}
              {links && r.deal && (
                <Link className="vp-link" href={dealPath(r.deal)}>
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
