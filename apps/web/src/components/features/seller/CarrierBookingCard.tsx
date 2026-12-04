"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatUnixTimestampVi, formatVndInteger } from "@/lib/formatters";
import { api } from "@/services/stellar.service";

interface Offer {
  id: string;
  carrier: string;
  service: string;
  priceVnd: string;
  expires: number;
}

interface Booking {
  state: "PENDING" | "BOOKED" | "REJECTED" | "NEEDS_REVIEW";
  tracking: string | null;
}

export function CarrierBookingCard({ deal, wallet, allowNew, onBooked }: {
  deal: string;
  wallet: string;
  allowNew: boolean;
  onBooked: () => Promise<void>;
}) {
  const route = `transactions/${encodeURIComponent(deal)}`;
  const [status, setStatus] = useState<{ enabled: boolean; booking: Booking | null }>();
  const [offers, setOffers] = useState<Offer[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showContact, setShowContact] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setStatus(await api<NonNullable<typeof status>>(`${route}/carrier-booking?walletAddress=${encodeURIComponent(wallet)}`));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chưa đọc được trạng thái tạo vận đơn.");
    }
  }, [route, wallet]);

  useEffect(() => { void refresh(); }, [refresh]);
  const bookingState = status?.booking?.state;
  useEffect(() => {
    if (bookingState === "BOOKED") void onBooked();
    if (bookingState !== "PENDING" && bookingState !== "NEEDS_REVIEW") return;
    const timer = setInterval(() => void refresh(), 7000);
    return () => clearInterval(timer);
  }, [bookingState, onBooked, refresh]);

  if (!status?.enabled && !status?.booking && !error) return null;
  const canQuote = status?.enabled && allowNew && (!bookingState || bookingState === "REJECTED");
  const booking = status?.booking;

  async function quote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const contact = (prefix: string) => ({
      name: fields.get(`${prefix}-name`), phone: fields.get(`${prefix}-phone`), address: fields.get(`${prefix}-address`),
    });
    setBusy(true);
    setError("");
    setOffers([]);
    try {
      const result = await api<{ offers: Offer[] }>(`${route}/carrier-quote`, {
        walletAddress: wallet,
        sender: contact("sender"),
        recipient: contact("recipient"),
        weightGrams: Number(fields.get("weight")),
        shareContact: fields.has("shareContact"),
      });
      setOffers(result.offers);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chưa lấy được báo giá.");
    } finally {
      setBusy(false);
    }
  }

  async function book(offer: Offer) {
    setBusy(true);
    setError("");
    try {
      const result = await api<Booking>(`${route}/carrier-booking`, {
        walletAddress: wallet, offerId: offer.id, confirm: true,
      });
      setStatus({ enabled: true, booking: result });
      setOffers([]);
      setShowContact(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chưa gửi được yêu cầu tạo vận đơn.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Tạo vận đơn qua đối tác</CardTitle>
        <CardDescription>Giá và dịch vụ do đối tác vận chuyển cung cấp. Phí vận chuyển được xử lý riêng với tiền ký quỹ.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {booking?.state === "PENDING" && <p role="status" className="text-sm">Đang chờ đối tác tạo vận đơn. Trạng thái sẽ được cập nhật tự động.</p>}
        {booking?.state === "NEEDS_REVIEW" && <p role="status" className="text-sm">Đang đối soát kết quả tạo vận đơn với đối tác.</p>}
        {booking?.state === "BOOKED" && <p role="status" className="text-sm font-medium">Đã tạo vận đơn {booking.tracking} · Chờ hãng xác nhận bàn giao.</p>}
        {booking?.state === "REJECTED" && <p role="status" className="text-sm">Yêu cầu trước đã kết thúc. Bạn có thể lấy báo giá mới nếu đơn còn chờ gửi.</p>}
        {canQuote && !showContact && <Button type="button" variant="outline" onClick={() => setShowContact(true)}>Nhập thông tin và xem giá</Button>}
        {canQuote && showContact && (
          <form className="space-y-3" onSubmit={(event) => void quote(event)}>
            <div className="grid gap-3 sm:grid-cols-2">
              <ContactFields prefix="sender" title="Người gửi" />
              <ContactFields prefix="recipient" title="Người nhận" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="booking-weight">Khối lượng (gam)</Label>
              <Input id="booking-weight" name="weight" type="number" min="1" max="100000" step="1" required />
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="shareContact" required className="mt-1" />
              Tôi đồng ý gửi thông tin giao nhận của kiện này cho đối tác để lấy báo giá.
            </label>
            <Button type="submit" size="sm" disabled={busy}>Lấy báo giá</Button>
          </form>
        )}
        {canQuote && offers.map((offer) => (
          <div key={offer.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
            <div>
              <p className="text-sm font-medium">{offer.carrier} · {offer.service} · {formatVndInteger(offer.priceVnd)}</p>
              <p className="text-xs text-vpay-muted">Hiệu lực đến {formatUnixTimestampVi(offer.expires)}</p>
            </div>
            <Button type="button" size="sm" variant="outline" disabled={busy || Date.now() >= offer.expires * 1000} onClick={() => void book(offer)}>
              Chọn và tạo vận đơn
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function ContactFields({ prefix, title }: { prefix: string; title: string }) {
  return (
    <fieldset className="space-y-2 rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-medium">{title}</legend>
      <div className="space-y-1"><Label htmlFor={`${prefix}-name`}>Họ tên</Label><Input id={`${prefix}-name`} name={`${prefix}-name`} maxLength={100} required /></div>
      <div className="space-y-1"><Label htmlFor={`${prefix}-phone`}>Số điện thoại</Label><Input id={`${prefix}-phone`} name={`${prefix}-phone`} type="tel" maxLength={30} required /></div>
      <div className="space-y-1"><Label htmlFor={`${prefix}-address`}>Địa chỉ giao nhận</Label><Input id={`${prefix}-address`} name={`${prefix}-address`} maxLength={300} required /></div>
    </fieldset>
  );
}
