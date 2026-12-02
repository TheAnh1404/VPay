"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/services/stellar.service";
import { useAccount } from "./session";
import { type Order, type Policy } from "./model";
import {
  formatBaseUnitsInput,
  parseAssetToBaseUnits,
  parseVndInteger,
} from "@/lib/formatters";
import {
  getDealAsset,
  getDealPrincipalMinor,
  saveInviteToken,
} from "@/components/features/transactions/transaction-helpers";
import type { EscrowAsset, PricingMode } from "@/types/vpay";
import {
  Feedback,
  Field,
  formValues,
  Heading,
  Loading,
  Panel,
  useRemote,
  useTask,
  type Values,
} from "./ui";
import { VPAY_ROUTES } from "@/lib/routes";

export const inviteKey = (address: string, id: string) =>
  "vpay:invite:" + address + ":" + id;

export function TermsForm({
  order,
  policy,
  after,
}: {
  order?: Order;
  policy?: Policy;
  after?: () => void;
}) {
  const t = useTask();
  const { user, connect } = useAccount();
  const router = useRouter();
  const key = useRef<{ body: string; id: string } | null>(null);
  const v = order?.terms;
  const defaultAsset: EscrowAsset = order
    ? getDealAsset(order)
    : policy?.asset === "USDC"
      ? "USDC"
      : "XLM";
  const defaultMode: PricingMode = order
    ? ((order.pricingMode || order.terms.pricingMode || (defaultAsset === "USDC" ? "USDC_FIXED" : "XLM_FIXED")) as PricingMode)
    : defaultAsset === "USDC"
      ? "VND_QUOTED"
      : "XLM_FIXED";
  const [pricingMode, setPricingMode] = useState<PricingMode>(defaultMode);
  const escrowAsset: EscrowAsset =
    pricingMode === "XLM_FIXED" ? "XLM" : "USDC";

  async function save(b: Values) {
    const isVndMode = pricingMode === "VND_QUOTED";
    const parsedVal = isVndMode
      ? parseVndInteger(b.amount)
      : parseAssetToBaseUnits(b.amount, escrowAsset);
    if (!isVndMode && BigInt(parsedVal) === 0n) {
      throw new Error(`Tổng giá phải lớn hơn 0 ${escrowAsset}.`);
    }
    const body = {
      title: b.title,
      quantity: Number(b.quantity),
      description: b.description,
      condition: b.condition,
      commitments: b.commitments,
      returnTerms: b.returnTerms,
      pricingMode,
      escrowAsset,
      ...(isVndMode ? { amountVnd: parsedVal } : { amount: parsedVal }),
      inspection: Number(b.inspection),
      ship_window: Number(b.ship_window),
    };
    if (order) {
      if (
        !window.confirm(
          "Lưu phiên bản mới và yêu cầu người mua chấp nhận lại điều khoản?"
        )
      ) {
        return;
      }
      await api("transactions/" + encodeURIComponent(order.id) + "/terms", {
        ...body,
        version: order.version,
      });
      after?.();
      return "Đã tạo phiên bản điều khoản mới.";
    }
    const walletAddress = user.email ? await connect() : user.address;
    if (!walletAddress) throw new Error("Hãy chọn ví nhận tiền trong Varial.");
    const text = JSON.stringify({ ...body, walletAddress });
    if (key.current?.body !== text) {
      key.current = { body: text, id: crypto.randomUUID() };
    }
    const r = await api<{ id: string; invitation: string }>("transactions", {
      ...body,
      walletAddress,
      requestId: key.current.id,
    });
    saveInviteToken(walletAddress, r.id, r.invitation);
    router.push(
      `${VPAY_ROUTES.APP_TX_INVITE(r.id)}?token=${encodeURIComponent(r.invitation)}`
    );
  }

  const price = order
    ? pricingMode === "VND_QUOTED"
      ? order.quotedVnd || v?.amountVnd || ""
      : formatBaseUnitsInput(getDealPrincipalMinor(order))
    : "";

  return (
    <form
      className="vp-form"
      onSubmit={(e) => {
        const b = formValues(e);
        void t.run(() => save(b));
      }}
    >
      <fieldset disabled={t.busy} className="space-y-4">
        <Field
          name="title"
          title="Tên hàng hóa"
          value={v?.title}
          maxLength={160}
        />
        <label className="vp-field">
          Chế độ định giá
          <select
            value={pricingMode}
            onChange={(e) => setPricingMode(e.target.value as PricingMode)}
          >
            <option value="VND_QUOTED">VND (Khóa tỷ giá USDC khi ký quỹ)</option>
            <option value="USDC_FIXED">Cố định Circle USDC</option>
            <option value="XLM_FIXED">Cố định XLM (Legacy)</option>
          </select>
        </label>
        <div className="vp-pair">
          <Field
            name="amount"
            title={
              pricingMode === "VND_QUOTED"
                ? "Tổng giá giao dịch (VND)"
                : `Tổng giá giao dịch (${escrowAsset})`
            }
            value={price}
          />
          <Field
            name="quantity"
            title="Số lượng"
            type="number"
            min={1}
            value={String(v?.quantity ?? 1)}
          />
        </div>
        <Field
          name="description"
          title="Mô tả sản phẩm"
          multiline
          value={v?.description}
        />
        <Field name="condition" title="Tình trạng hàng" value={v?.condition} />
        <Field
          name="commitments"
          title="Cam kết của người bán"
          multiline
          value={v?.commitments}
        />
        <Field
          name="returnTerms"
          title="Điều kiện và phí trả hàng"
          multiline
          value={v?.returnTerms}
        />
        <div className="vp-pair">
          <Field
            name="inspection"
            type="number"
            min={1}
            title="Thời gian hậu kiểm (giây)"
            value={String(v?.inspection ?? policy?.inspection)}
          />
          <Field
            name="ship_window"
            type="number"
            min={1}
            title="Hạn gửi hàng (giây)"
            value={String(v?.ship_window ?? policy?.ship_window)}
          />
        </div>
        <button className="vp-btn primary">
          {order ? "Lưu phiên bản mới" : "Tạo giao dịch và lời mời"}
        </button>
      </fieldset>
      <Feedback task={t} />
    </form>
  );
}

export function Create() {
  const p = useRemote<Policy>("policy");
  const { user } = useAccount();
  return (
    <>
      <Heading
        title="Tạo giao dịch"
        sub="Ghi điều khoản để người mua xem và chấp nhận trước khi ký quỹ."
      />
      <Panel title="Hàng hóa và điều khoản">
        {user.disabled ? (
          <p>Tài khoản đang bị hạn chế tạo giao dịch.</p>
        ) : p.data ? (
          <TermsForm policy={p.data} />
        ) : (
          <Loading error={p.error} retry={p.refresh} />
        )}
      </Panel>
    </>
  );
}
