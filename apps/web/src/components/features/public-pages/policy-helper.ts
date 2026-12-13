"use client";

import { useCallback, useEffect, useState } from "react";
import { escrowService } from "@/services/escrow.service";
import type { LivePolicy } from "@/types/vpay";

export const FALLBACK_POLICY: LivePolicy = {
  network: "TESTNET",
  asset: "USDC",
  fee: "0",
  demo: true,
  version: 1,
  inspection: 259200, // 72h
  ship_window: 172800, // 48h
  return_window: 259200, // 72h
  reserve: 900, // 15m
  invite: 604800, // 7d
  review: 86400, // 24h
};

export function useLivePolicy() {
  const [policy, setPolicy] = useState<LivePolicy>(FALLBACK_POLICY);
  const [live, setLive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await escrowService.getPolicy();
      setPolicy({ ...FALLBACK_POLICY, ...data });
      setLive(true);
    } catch (err) {
      setLive(false);
      setError(
        err instanceof Error
          ? err.message
          : "Không tải được chính sách trực tiếp, đang hiển thị tham số mặc định."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { policy, live, loading, error, reload };
}
