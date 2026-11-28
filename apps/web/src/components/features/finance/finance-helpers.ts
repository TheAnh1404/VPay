import { formatUnixTimestampVi, formatXlmFromStroops } from "@/lib/formatters";
import type { LiveOrder, LiveReceipt } from "@/types/vpay";

export function getReceiptActionLabel(action: string): string {
  switch (action) {
    case "fund":
      return "Nạp ký quỹ XLM";
    case "release":
      return "Giải ngân cho người bán";
    case "cancel":
      return "Hoàn XLM khi hủy đơn";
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
  const totalStroops = BigInt(order.terms.amount || "0");
  const lockedStroops = BigInt(order.financial.lockedStroops || "0");
  const paidBuyerStroops = BigInt(order.financial.paidBuyerStroops || "0");
  const paidSellerStroops = BigInt(order.financial.paidSellerStroops || "0");
  const expectedSellerStroops = BigInt(
    order.financial.expectedSellerStroops || "0"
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
  const lines = [
    "VPAY ESCROW - BIEN NHAN GIAO DICH KY QUY STELLAR TESTNET",
    "=========================================================",
    `Ma giao dich: ${order.id}`,
    `Tieu de: ${order.terms.title}`,
    `Trang thai hien tai: ${order.phase} (revision v${order.revision})`,
    `Thoi gian tao: ${formatUnixTimestampVi(order.created)}`,
    `Nguoi ban (Seller): ${order.seller}`,
    `Nguoi mua (Buyer): ${order.buyer ?? "Chua tham gia"}`,
    `Gia tri hop dong: ${formatXlmFromStroops(order.terms.amount, { showUnit: true })}`,
    `Phi nen tang VPay: 0 XLM`,
    `Dang khoa trong Escrow: ${formatXlmFromStroops(order.financial.lockedStroops, { showUnit: true })}`,
    `Da giai ngan Nguoi ban: ${formatXlmFromStroops(order.financial.paidSellerStroops, { showUnit: true })}`,
    `Da hoan tra Nguoi mua: ${formatXlmFromStroops(order.financial.paidBuyerStroops, { showUnit: true })}`,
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
