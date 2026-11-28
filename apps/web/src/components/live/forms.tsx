"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/services/stellar.service";
import { useAccount } from "./session";
import { stroops, type Order, type Policy } from "./model";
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
import { saveInviteToken } from "@/components/features/transactions/transaction-helpers";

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
  const { user } = useAccount();
  const router = useRouter();
  const key = useRef<{ body: string; id: string } | null>(null);
  const v = order?.terms;

  async function save(b: Values) {
    const body = {
      title: b.title,
      quantity: Number(b.quantity),
      description: b.description,
      condition: b.condition,
      commitments: b.commitments,
      returnTerms: b.returnTerms,
      amount: stroops(b.amount),
      inspection: Number(b.inspection),
      ship_window: Number(b.ship_window),
    };
    if (BigInt(body.amount) === 0n) {
      throw new Error("Tổng giá phải lớn hơn 0 XLM.");
    }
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
    const text = JSON.stringify(body);
    if (key.current?.body !== text) {
      key.current = { body: text, id: crypto.randomUUID() };
    }
    const r = await api<{ id: string; invitation: string }>("transactions", {
      ...body,
      requestId: key.current.id,
    });
    saveInviteToken(user.address, r.id, r.invitation);
    router.push(
      `${VPAY_ROUTES.APP_TX_INVITE(r.id)}?token=${encodeURIComponent(r.invitation)}`
    );
  }

  const price = v
    ? String(BigInt(v.amount) / 10000000n) +
      "." +
      (BigInt(v.amount) % 10000000n).toString().padStart(7, "0")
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
        <div className="vp-pair">
          <Field name="amount" title="Tổng giá giao dịch (XLM)" value={price} />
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
