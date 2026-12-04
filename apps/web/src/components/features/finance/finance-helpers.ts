import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  formatVndInteger,
} from "@/lib/formatters";
import {
  getDealAsset,
  getDealPrincipalMinor,
  getDealVndInfo,
} from "@/components/features/transactions/transaction-helpers";
import type { LiveOrder, LiveReceipt } from "@/types/vpay";

export function getReceiptActionLabel(action: string): string {
  switch (action) {
    case "fund":
      return "Nạp ký quỹ";
    case "release":
      return "Giải ngân cho người bán";
    case "claim":
      return "Nhận khoản tiền chờ tại hợp đồng";
    case "cancel":
      return "Hoàn ký quỹ khi hủy đơn";
    case "decide":
      return "Quyết toán theo phán quyết";
    case "request_cancel":
      return "Yêu cầu hủy đơn";
    case "dispute":
      return "Mở khiếu nại on-chain";
    case "assign":
      return "Phân công Trọng tài viên";
    default:
      return action;
  }
}

export function getReceiptStatusSummary(status: string): {
  label: string;
  tone: "emerald" | "warning" | "info" | "destructive" | "secondary";
} {
  switch (status) {
    case "Confirmed":
      return { label: "Đã xác nhận trên Stellar", tone: "emerald" };
    case "Submitted":
      return { label: "Đang chờ Stellar xác nhận", tone: "info" };
    case "Prepared":
      return { label: "Đã tạo XDR — Chờ ký ví", tone: "warning" };
    case "RecoveryRequired":
      return { label: "Cần đối soát sổ cái", tone: "warning" };
    case "Failed":
      return { label: "Giao dịch thất bại", tone: "destructive" };
    case "Expired":
      return { label: "Đã hết hạn lệnh", tone: "secondary" };
    default:
      return { label: status, tone: "secondary" };
  }
}

export function getFinancialSettlementSummary(order: LiveOrder) {
  const asset = getDealAsset(order);
  const totalStroops = BigInt(getDealPrincipalMinor(order));
  const lockedStroops = BigInt(
    order.financial.lockedMinor || order.financial.lockedStroops || "0"
  );
  const paidBuyerStroops = BigInt(
    order.financial.paidBuyerMinor || order.financial.paidBuyerStroops || "0"
  );
  const paidSellerStroops = BigInt(
    order.financial.paidSellerMinor || order.financial.paidSellerStroops || "0"
  );
  const expectedSellerStroops = BigInt(
    order.financial.expectedSellerMinor ||
      order.financial.expectedSellerStroops ||
      "0"
  );

  const buyerPercent =
    totalStroops > 0n
      ? Number((paidBuyerStroops * 100n) / totalStroops)
      : 0;
  const sellerPercent =
    totalStroops > 0n
      ? Number((paidSellerStroops * 100n) / totalStroops)
      : 0;

  return {
    asset,
    totalStroops: String(totalStroops),
    lockedStroops: String(lockedStroops),
    paidBuyerStroops: String(paidBuyerStroops),
    paidSellerStroops: String(paidSellerStroops),
    expectedSellerStroops: String(expectedSellerStroops),
    buyerPercent,
    sellerPercent,
  };
}

export function buildTextReceiptContent(order: LiveOrder): string {
  const asset = getDealAsset(order);
  const principalMinor = getDealPrincipalMinor(order);
  const vndInfo = getDealVndInfo(order);
  const lockedMinor =
    order.financial.lockedMinor || order.financial.lockedStroops;
  const paidSellerMinor =
    order.financial.paidSellerMinor || order.financial.paidSellerStroops;
  const paidBuyerMinor =
    order.financial.paidBuyerMinor || order.financial.paidBuyerStroops;

  const lines = [
    `VPAY ESCROW - BIEN NHAN GIAO DICH KY QUY ${asset} STELLAR`,
    "=========================================================",
    `Ma giao dich: ${order.id}`,
    `Tieu de: ${order.terms.title}`,
    `Trang thai hien tai: ${order.phase} (revision v${order.revision})`,
    `Thoi gian tao: ${formatUnixTimestampVi(order.created)}`,
    `Nguoi ban (Seller): ${order.seller}`,
    `Nguoi mua (Buyer): ${order.buyer ?? "Chua tham gia"}`,
    `Tai san ky quy: ${asset}${order.escrowIssuer ? ` (Issuer: ${order.escrowIssuer})` : ""}`,
    `Gia tri hop dong: ${formatAssetFromBaseUnits(principalMinor, asset, { showUnit: true })}`,
    ...(vndInfo.vndAmount
      ? [
          `Gia tri quy doi VND (${vndInfo.mode === "locked" ? "khoa ty gia" : "tham khao"}): ${formatVndInteger(vndInfo.vndAmount)}`,
        ]
      : []),
    `Phi nen tang VPay: 0 ${asset} (Phi gas mang Stellar tra bang XLM)`,
    `Dang khoa trong Escrow: ${formatAssetFromBaseUnits(lockedMinor, asset, { showUnit: true })}`,
    `Da giai ngan Nguoi ban: ${formatAssetFromBaseUnits(paidSellerMinor, asset, { showUnit: true })}`,
    `Da hoan tra Nguoi mua: ${formatAssetFromBaseUnits(paidBuyerMinor, asset, { showUnit: true })}`,
    ...(["Released", "Refunded", "Split"].includes(order.phase)
      ? order.financial.payoutCheckedLedger == null
        ? ["Tien vao vi: Dang doi soat voi Stellar."]
        : [
            `Cho Nguoi mua nhan: ${formatAssetFromBaseUnits(order.financial.buyerUnclaimedMinor ?? "0", asset, { showUnit: true })}`,
            `Cho Nguoi ban nhan: ${formatAssetFromBaseUnits(order.financial.sellerUnclaimedMinor ?? "0", asset, { showUnit: true })}`,
            `Ledger doi soat tien vao vi: ${order.financial.payoutCheckedLedger}`,
          ]
      : []),
    `Hop dong Soroban: ${order.contract ?? "Chua trien khai"}`,
    `Hash dieu khoan v${order.version}: ${order.hash}`,
    "",
    "BIEN NHAN SO CAI STELLAR (LEDGER RECEIPTS):",
    ...(order.ledgerReceipts.length > 0
      ? order.ledgerReceipts.map(
          (lr) =>
            `- [v${lr.revision}] ${lr.phase} | Ledger #${lr.ledger} | ${formatUnixTimestampVi(lr.at)} | Tx: ${lr.hash}`
        )
      : ["- Chua co xac nhan on-chain."]),
    "",
    "LENH GIAO DICH (INTENTS):",
    ...(order.receipts.length > 0
      ? order.receipts.map(
          (r: LiveReceipt) =>
            `- ${r.action} (${r.status}) | ${formatUnixTimestampVi(r.created)} | Hash: ${r.hash}`
        )
      : ["- Chua co lenh nao."]),
    "",
    "LUU Y: Day la chung tu xac nhan trang thai ky quy Stellar Testnet tren he thong VPay.",
  ];
  return lines.join("\n");
}
