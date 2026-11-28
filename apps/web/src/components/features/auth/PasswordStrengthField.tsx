"use client";

import React, { useMemo, useState } from "react";
import { Check, Eye, EyeOff, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface PasswordStrengthFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  showStrength?: boolean;
  error?: string;
}

export function evaluatePasswordStrength(password: string) {
  const checks = [
    { id: "len", label: "Ít nhất 8 ký tự", passed: password.length >= 8 },
    {
      id: "case",
      label: "Có chữ hoa và chữ thường",
      passed: /[a-z]/.test(password) && /[A-Z]/.test(password),
    },
    { id: "num", label: "Có ít nhất 1 chữ số", passed: /\d/.test(password) },
    {
      id: "sym",
      label: "Có ký tự đặc biệt (!@#$...)",
      passed: /[^A-Za-z0-9]/.test(password),
    },
  ];
  const score = checks.filter((c) => c.passed).length;

  let label = "Chưa nhập";
  let barColor = "bg-surface-container";
  let textColor = "text-vpay-muted";

  if (password.length > 0) {
    if (score <= 1) {
      label = "Yếu";
      barColor = "bg-vpay-danger";
      textColor = "text-vpay-danger";
    } else if (score === 2) {
      label = "Trung bình";
      barColor = "bg-amber-500";
      textColor = "text-amber-700";
    } else if (score === 3) {
      label = "Mạnh";
      barColor = "bg-vpay-emerald";
      textColor = "text-vpay-emerald";
    } else {
      label = "Rất mạnh";
      barColor = "bg-vpay-emerald-deep";
      textColor = "text-vpay-emerald-deep";
    }
  }

  return { checks, score, label, barColor, textColor };
}

export function PasswordStrengthField({
  id,
  label,
  value,
  onChange,
  placeholder = "Nhập mật khẩu",
  showStrength = false,
  error,
}: PasswordStrengthFieldProps) {
  const [visible, setVisible] = useState(false);

  const strength = useMemo(() => evaluatePasswordStrength(value), [value]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        {showStrength && value.length > 0 && (
          <span className={cn("text-xs font-semibold", strength.textColor)}>
            Độ mạnh: {strength.label}
          </span>
        )}
      </div>

      <div className="relative">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={cn(
            "pr-10",
            error && "border-vpay-danger focus-visible:ring-vpay-danger"
          )}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-vpay-muted hover:bg-surface-low hover:text-vpay-ink"
          aria-label={visible ? "Ẩn mật khẩu" : "Hiển thị mật khẩu"}
        >
          {visible ? (
            <EyeOff className="h-4 w-4" />
          ) : (
            <Eye className="h-4 w-4" />
          )}
        </button>
      </div>

      {error && (
        <p className="text-xs font-medium text-vpay-danger">{error}</p>
      )}

      {showStrength && (
        <div className="space-y-2.5 pt-0.5">
          <div className="grid grid-cols-4 gap-1.5">
            {[1, 2, 3, 4].map((segment) => (
              <div
                key={segment}
                className={cn(
                  "h-1.5 rounded-full transition-colors duration-200",
                  value.length > 0 && strength.score >= segment
                    ? strength.barColor
                    : "bg-surface-container"
                )}
              />
            ))}
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            {strength.checks.map((item) => (
              <div
                key={item.id}
                className={cn(
                  "flex items-center gap-1.5 text-[11px]",
                  item.passed ? "text-vpay-emerald-deep" : "text-vpay-muted"
                )}
              >
                {item.passed ? (
                  <Check className="h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
                ) : (
                  <X className="h-3.5 w-3.5 shrink-0 text-vpay-outline" />
                )}
                <span>{item.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
