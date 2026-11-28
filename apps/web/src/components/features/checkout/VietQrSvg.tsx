import React from "react";
import { cn } from "@/lib/utils";

interface VietQrSvgProps {
  id?: string;
  className?: string;
}

/**
 * Clean geometric Stellar Escrow shield matrix graphic (no bank/VietQR mock branding).
 */
export function VietQrSvg({ id = "vpay-stellar-qr-svg", className }: VietQrSvgProps) {
  return (
    <svg
      id={id}
      className={cn("h-44 w-44 sm:h-52 sm:w-52", className)}
      fill="none"
      viewBox="0 0 240 240"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Biểu tượng xác thực hợp đồng Soroban VPay"
    >
      <rect width="240" height="240" rx="12" fill="#FFFFFF" />
      <rect x="12" y="12" width="56" height="56" rx="8" fill="#161C24" />
      <rect x="22" y="22" width="36" height="36" rx="4" fill="#FFFFFF" />
      <rect x="30" y="30" width="20" height="20" rx="2" fill="#16865B" />

      <rect x="172" y="12" width="56" height="56" rx="8" fill="#161C24" />
      <rect x="182" y="22" width="36" height="36" rx="4" fill="#FFFFFF" />
      <rect x="190" y="30" width="20" height="20" rx="2" fill="#16865B" />

      <rect x="12" y="172" width="56" height="56" rx="8" fill="#161C24" />
      <rect x="22" y="182" width="36" height="36" rx="4" fill="#FFFFFF" />
      <rect x="30" y="190" width="20" height="20" rx="2" fill="#16865B" />

      <g fill="#161C24">
        <rect x="84" y="20" width="16" height="12" rx="2" />
        <rect x="112" y="20" width="24" height="12" rx="2" />
        <rect x="146" y="20" width="14" height="24" rx="2" />
        <rect x="84" y="48" width="28" height="12" rx="2" />
        <rect x="20" y="84" width="12" height="24" rx="2" />
        <rect x="44" y="84" width="16" height="16" rx="2" />
        <rect x="20" y="124" width="24" height="14" rx="2" />
        <rect x="184" y="84" width="24" height="16" rx="2" />
        <rect x="176" y="116" width="16" height="24" rx="2" />
        <rect x="204" y="116" width="20" height="14" rx="2" />
        <rect x="84" y="182" width="22" height="14" rx="2" />
        <rect x="120" y="182" width="18" height="24" rx="2" />
        <rect x="84" y="208" width="24" height="12" rx="2" />
        <rect x="176" y="182" width="20" height="20" rx="3" />
        <rect x="206" y="192" width="16" height="28" rx="2" />
      </g>

      <circle cx="120" cy="120" r="24" fill="#FFFFFF" />
      <circle cx="120" cy="120" r="20" fill="#161C24" />
      <path
        d="M120 109L130 114V121C130 127.2 125.7 132.8 120 134.2C114.3 132.8 110 127.2 110 121V114L120 109Z"
        fill="#E5EF43"
      />
      <path
        d="M116.5 121.5L119 124L124 118.5"
        stroke="#161C24"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
