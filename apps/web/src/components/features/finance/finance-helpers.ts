import {
  formatAssetFromBaseUnits,
  formatUnixTimestampVi,
  formatVndInteger,
} from "@/lib/formatters";
import { phaseLabel, TERMS } from "@/lib/terminology";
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
      return `${TERMS.RELEASE} cho người bán`;
    case "claim":
      return `${TERMS.CLAIM} chờ tại hợp đồng`;
    case "cancel":
      return `${TERMS.REFUND} khi hủy đơn`;
    case "decide":
      return "Quyết toán theo phán quyết";
    case "request_cancel":
      return "Yêu cầu hủy đơn";
    case "dispute":
      return `Mở ${TERMS.DISPUTE.toLowerCase()}`;
    case "assign":
      return `Phân công ${TERMS.ARBITRATOR}`;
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
      return { label: "Đã tạo lệnh ký — Chờ ký ví", tone: "warning" };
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
    `VPAY ESCROW — BIÊN NHẬN GIAO DỊCH KÝ QUY ${asset} STELLAR`,
    "=========================================================",
    `Mã giao dịch: ${order.id}`,
    `Tiêu đề: ${order.terms.title}`,
    `Trạng thái hiện tại: ${phaseLabel(order.phase)} (phiên bản xác nhận ${order.revision})`,
    `Thời gian tạo: ${formatUnixTimestampVi(order.created)}`,
    `Người bán: ${order.seller}`,
    `Người mua: ${order.buyer ?? "Chưa tham gia"}`,
    `Tài sản ký quỹ: ${asset}${order.escrowIssuer ? ` (Nhà phát hành: ${order.escrowIssuer})` : ""}`,
    `Giá trị hợp đồng: ${formatAssetFromBaseUnits(principalMinor, asset, { showUnit: true })}`,
    ...(vndInfo.vndAmount
      ? [
          `Giá trị quy đổi VND (${vndInfo.mode === "locked" ? "đã khóa tỷ giá" : "tham khảo"}): ${formatVndInteger(vndInfo.vndAmount)}`,
        ]
      : []),
    `Phí nền tảng VPay: 0 ${asset} (Phí mạng Stellar trả riêng bằng XLM)`,
    `Đang khóa trong ký quỹ: ${formatAssetFromBaseUnits(lockedMinor, asset, { showUnit: true })}`,
    `Đã giải ngân cho Người bán: ${formatAssetFromBaseUnits(paidSellerMinor, asset, { showUnit: true })}`,
    `Đã hoàn tiền cho Người mua: ${formatAssetFromBaseUnits(paidBuyerMinor, asset, { showUnit: true })}`,
    ...(["Released", "Refunded", "Split"].includes(order.phase)
      ? order.financial.payoutCheckedLedger == null
        ? ["Tiền vào ví: Đang đối soát với mạng Stellar."]
        : [
            `Chờ Người mua nhận: ${formatAssetFromBaseUnits(order.financial.buyerUnclaimedMinor ?? "0", asset, { showUnit: true })}`,
            `Chờ Người bán nhận: ${formatAssetFromBaseUnits(order.financial.sellerUnclaimedMinor ?? "0", asset, { showUnit: true })}`,
            `Số sổ cái đối soát tiền vào ví: #${order.financial.payoutCheckedLedger}`,
          ]
      : []),
    `Hợp đồng thông minh: ${order.contract ?? "Chưa triển khai"}`,
    `Mã băm điều khoản (v${order.version}): ${order.hash}`,
    "",
    "BIÊN NHẬN SỔ CÁI STELLAR:",
    ...(order.ledgerReceipts.length > 0
      ? order.ledgerReceipts.map(
          (lr) =>
            `- [v${lr.revision}] ${phaseLabel(lr.phase)} | Sổ cái #${lr.ledger} | ${formatUnixTimestampVi(lr.at)} | Mã Tx: ${lr.hash}`
        )
      : ["- Chưa có xác nhận trên sổ cái."]),
    "",
    "LỊCH SỬ LỆNH GIAO DỊCH:",
    ...(order.receipts.length > 0
      ? order.receipts.map(
          (r: LiveReceipt) =>
            `- ${getReceiptActionLabel(r.action)} (${getReceiptStatusSummary(r.status).label}) | ${formatUnixTimestampVi(r.created)} | Mã tham chiếu: ${r.hash}`
        )
      : ["- Chưa có lệnh nào."]),
    "",
    "LƯU Ý: Đây là chứng từ xác nhận trạng thái ký quỹ trên hệ thống VPay.",
  ];
  return lines.join("\n");
}
