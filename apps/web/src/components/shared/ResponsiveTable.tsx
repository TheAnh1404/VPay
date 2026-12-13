"use client";

import React from "react";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { cn } from "@/lib/utils";

export interface ResponsiveTableColumn<T> {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  className?: string;
  mobileHidden?: boolean;
}

export interface ResponsiveTableProps<T> {
  rows: T[];
  getKey: (row: T) => string;
  columns: ResponsiveTableColumn<T>[];
  mobileCard?: (row: T) => React.ReactNode;
  onRowClick?: (row: T) => void;
  empty?: React.ReactNode;
  caption?: string;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest("a, button, input, select, textarea, [role='button']"));
}

export function ResponsiveTable<T>({
  rows,
  getKey,
  columns,
  mobileCard,
  onRowClick,
  empty,
  caption,
}: ResponsiveTableProps<T>): React.JSX.Element {
  if (rows.length === 0) {
    return <>{empty ?? <StateDisplay variant="empty" compact />}</>;
  }

  const mobileColumns = columns.filter((col) => !col.mobileHidden);

  const handleRowKeyDown = (
    e: React.KeyboardEvent<HTMLElement>,
    row: T
  ) => {
    if (!onRowClick || isInteractiveTarget(e.target)) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onRowClick(row);
    }
  };

  const handleRowClick = (
    e: React.MouseEvent<HTMLElement>,
    row: T
  ) => {
    if (!onRowClick || isInteractiveTarget(e.target)) return;
    onRowClick(row);
  };

  return (
    <>
      <div className="hidden md:block">
        <Table>
          {caption ? <TableCaption>{caption}</TableCaption> : null}
          <TableHeader>
            <TableRow>
              {columns.map((col) => (
                <TableHead key={col.key} className={col.className}>
                  {col.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow
                key={getKey(row)}
                tabIndex={onRowClick ? 0 : undefined}
                onClick={onRowClick ? (e) => handleRowClick(e, row) : undefined}
                onKeyDown={onRowClick ? (e) => handleRowKeyDown(e, row) : undefined}
                className={cn(
                  onRowClick &&
                    "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                )}
              >
                {columns.map((col) => (
                  <TableCell key={col.key} className={col.className}>
                    {col.cell(row)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="space-y-3 md:hidden">
        {caption ? (
          <p className="text-xs font-medium text-vpay-muted">{caption}</p>
        ) : null}
        {rows.map((row) => (
          <div
            key={getKey(row)}
            onClick={onRowClick ? (e) => handleRowClick(e, row) : undefined}
            className={cn(
              "rounded-xl border border-border bg-surface-lowest p-4 shadow-card transition-colors motion-reduce:transition-none",
              onRowClick && "cursor-pointer hover:bg-surface-low/50"
            )}
          >
            {mobileCard ? (
              mobileCard(row)
            ) : (
              <dl className="space-y-2.5">
                {mobileColumns.map((col) => (
                  <div
                    key={col.key}
                    className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border/50 pb-2 last:border-b-0 last:pb-0"
                  >
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-vpay-muted">
                      {col.header}
                    </dt>
                    <dd className="min-w-0 break-words text-right text-sm text-vpay-ink">
                      {col.cell(row)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
