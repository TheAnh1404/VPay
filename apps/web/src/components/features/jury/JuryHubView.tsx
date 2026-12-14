"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  PlusCircle,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { SegmentedTabs } from "@/components/shared/SegmentedTabs";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { escrowService } from "@/services/escrow.service";
import type {
  JurorProfileDTO,
  JuryEngagementKind,
  JuryFeedPostDTO,
  JuryFeedTab,
} from "@/types/vpay";
import { JurorProfileCard } from "@/components/features/jury/JurorProfileCard";
import { JuryFeedCard } from "@/components/features/jury/JuryFeedCard";
import { EscalateToJuryModal } from "@/components/features/jury/EscalateToJuryModal";
import { getJuryErrorMessage } from "@/components/features/jury/jury-helpers";
import { TERMS } from "@/lib/terminology";

const FEED_TABS: Array<{
  key: JuryFeedTab;
  label: string;
  emptyTitle: string;
  emptyDescription: string;
}> = [
  {
    key: "community",
    label: "Khiếu nại đang mở",
    emptyTitle: "Chưa có khiếu nại cộng đồng nào đang mở bỏ phiếu",
    emptyDescription:
      "Trừ người bán và người mua của giao dịch đó, mọi thành viên đều có thể xem các hồ sơ khiếu nại đã ẩn danh hóa và ký xác nhận hợp đồng để bỏ phiếu trong 3 ngày.",
  },
  {
    key: "voted",
    label: "Phiếu của tôi",
    emptyTitle: "Bạn chưa bỏ phiếu cho khiếu nại nào",
    emptyDescription:
      "Chọn một khiếu nại đang mở tại tab Khiếu nại đang mở để xem chứng cứ ẩn danh và ký hợp đồng xác nhận phiếu bầu của bạn.",
  },
  {
    key: "resolved",
    label: "Đã có phán quyết",
    emptyTitle: "Chưa có hồ sơ đã hoàn tất phán quyết",
    emptyDescription:
      "Các hồ sơ sau khi hết thời hạn bỏ phiếu 3 ngày và hoàn tất kiểm phiếu trên hợp đồng sẽ được lưu tại đây.",
  },
];

function FeedLoadingSkeleton() {
  return (
    <div className="space-y-4">
      {[1, 2, 3].map((item) => (
        <Card key={item} className="overflow-hidden">
          <CardContent className="space-y-3 pt-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Skeleton className="h-9 w-9 rounded-full" />
                <div className="space-y-1.5">
                  <Skeleton className="h-3.5 w-48" />
                  <Skeleton className="h-3 w-32" />
                </div>
              </div>
              <Skeleton className="h-5 w-28 rounded-md" />
            </div>
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-14 w-full" />
            <div className="flex items-center gap-2 pt-1">
              <Skeleton className="h-7 w-24 rounded-md" />
              <Skeleton className="h-7 w-24 rounded-md" />
              <Skeleton className="h-7 w-28 rounded-md" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function JuryHubView() {
  const { pushToast } = useToast();
  const [activeTab, setActiveTab] = useState<JuryFeedTab>("community");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const [profile, setProfile] = useState<JurorProfileDTO | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [posts, setPosts] = useState<JuryFeedPostDTO[]>([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [engagingPostId, setEngagingPostId] = useState<string | null>(null);
  const [engagingKind, setEngagingKind] = useState<JuryEngagementKind | null>(
    null
  );

  const [escalateOpen, setEscalateOpen] = useState(false);
  const [nowUnix, setNowUnix] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(searchInput.trim()), 250);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowUnix(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadSidebarData = useCallback(async () => {
    setProfileError(null);
    try {
      const prof = await escrowService.jury.getProfile();
      setProfile(prof);
    } catch (err) {
      setProfileError(
        getJuryErrorMessage(err, "Không thể tải hồ sơ Trọng tài của bạn.")
      );
    } finally {
      setProfileLoading(false);
    }
  }, []);

  const loadFeed = useCallback(async () => {
    setFeedError(null);
    setFeedLoading(true);
    try {
      const res = await escrowService.jury.getFeed({
        tab: activeTab,
        q: debouncedQuery || undefined,
        limit: 30,
        offset: 0,
      });
      setPosts(res.items);
    } catch (err) {
      setFeedError(
        getJuryErrorMessage(err, "Không thể tải bảng tin khiếu nại cộng đồng.")
      );
    } finally {
      setFeedLoading(false);
    }
  }, [activeTab, debouncedQuery]);

  useEffect(() => {
    void loadSidebarData();
  }, [loadSidebarData]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  const handleRefreshAll = () => {
    setProfileLoading(true);
    void loadSidebarData();
    void loadFeed();
  };

  const handleEngage = async (postId: string, kind: JuryEngagementKind) => {
    setEngagingPostId(postId);
    setEngagingKind(kind);
    try {
      const res = await escrowService.jury.engagePost(postId, kind);
      setPosts((prev) =>
        prev.map((post) => {
          if (post.id !== postId) return post;
          const had = post.myEngagements.includes(kind);
          const nextEngagements =
            res.myEngagements ??
            (had
              ? post.myEngagements.filter((k) => k !== kind)
              : [...post.myEngagements, kind]);
          return {
            ...post,
            myEngagements: nextEngagements,
            bookmarkCount:
              typeof res.bookmarkCount === "number"
                ? res.bookmarkCount
                : kind === "BOOKMARK"
                  ? Math.max(0, post.bookmarkCount + (had ? -1 : 1))
                  : post.bookmarkCount,
            helpfulCount:
              typeof res.helpfulCount === "number"
                ? res.helpfulCount
                : kind === "HELPFUL"
                  ? Math.max(0, post.helpfulCount + (had ? -1 : 1))
                  : post.helpfulCount,
            followCount:
              typeof res.followCount === "number"
                ? res.followCount
                : post.followCount,
          };
        })
      );
    } catch (err) {
      pushToast({
        tone: "destructive",
        title: "Không thể cập nhật tương tác",
        description: getJuryErrorMessage(
          err,
          "Vui lòng đăng nhập và thử lại sau."
        ),
      });
    } finally {
      setEngagingPostId(null);
      setEngagingKind(null);
    }
  };

  const currentTabMeta = useMemo(
    () => FEED_TABS.find((t) => t.key === activeTab) ?? FEED_TABS[0],
    [activeTab]
  );

  return (
    <div className="space-y-6">
      {/* Top Hero Strip */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface-lowest p-5 shadow-card lg:flex-row lg:items-center">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-vpay-charcoal text-vpay-lime">
              <Users className="h-3.5 w-3.5" />
              Trọng tài Cộng đồng Không Giới Hạn
            </Badge>
            <Badge variant="emerald">
              <ShieldCheck className="h-3.5 w-3.5" />
              Ký hợp đồng bỏ phiếu • 0 USDC cược • Ẩn số lượng vote (3 ngày)
            </Badge>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-vpay-ink sm:text-2xl">
            Bảng tin {TERMS.DISPUTE} &amp; Bỏ phiếu Hợp đồng
          </h2>
          <p className="max-w-2xl text-sm text-vpay-muted">
            Trừ người bán và người mua của giao dịch đó, mọi thành viên đều có thể
            xem khiếu nại đã ẩn danh hóa và ký xác nhận hợp đồng Soroban để bỏ
            phiếu trong 3 ngày mà không cần cược tiền. Số lượng phiếu được ẩn
            hoàn toàn trong lúc bỏ phiếu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={handleRefreshAll}>
            <RefreshCw className="h-4 w-4" />
            Làm mới
          </Button>
          <Button
            type="button"
            variant="accent"
            onClick={() => setEscalateOpen(true)}
          >
            <PlusCircle className="h-4 w-4" />
            Gửi khiếu nại lên Hội đồng
          </Button>
        </div>
      </div>

      {/* Main 2-Column Social Feed + Arbitrator Center Layout */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left/Main Column: Open Dispute Feed */}
        <div className="space-y-4 lg:col-span-8">
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface-lowest p-3.5 shadow-card sm:flex-row sm:items-center sm:justify-between">
            <SegmentedTabs
              value={activeTab}
              onValueChange={setActiveTab}
              ariaLabel={`Danh mục bảng tin ${TERMS.JURY}`}
              size="sm"
              items={[
                { value: "community", label: "Khiếu nại đang mở" },
                { value: "voted", label: "Phiếu của tôi" },
                { value: "resolved", label: "Đã có phán quyết" },
              ]}
            />

            <div className="relative w-full sm:w-64">
              <Label htmlFor="jury-hub-search" className="sr-only">
                Tìm kiếm hồ sơ trên bảng tin
              </Label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted"
                aria-hidden="true"
              />
              <Input
                id="jury-hub-search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Tìm theo nội dung, danh mục..."
                className="pl-9 text-sm"
              />
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-vpay-emerald/25 bg-vpay-emerald/5 px-4 py-3 text-xs text-vpay-emerald-deep">
            <Scale className="mt-0.5 h-4 w-4 shrink-0 text-vpay-emerald" />
            <div>
              <span className="font-semibold">Cơ chế bỏ phiếu công tâm:</span>{" "}
              Người mua và người bán không thể thấy khiếu nại của chính mình tại
              đây. Số lượng trọng tài không giới hạn, mặc định mở bỏ phiếu{" "}
              <strong>3 ngày</strong>, không cược tiền và luôn{" "}
              <strong>ẩn số lượng phiếu</strong> trong suốt thời gian vote.
            </div>
          </div>

          {/* 4 UI States for Feed */}
          {feedLoading ? (
            <FeedLoadingSkeleton />
          ) : feedError ? (
            <StateDisplay
              variant="error"
              title="Không thể tải bảng tin khiếu nại"
              description={feedError}
              onAction={() => void loadFeed()}
            />
          ) : posts.length === 0 ? (
            <StateDisplay
              variant="empty"
              title={
                debouncedQuery
                  ? "Không tìm thấy bài khiếu nại khớp từ khóa"
                  : currentTabMeta.emptyTitle
              }
              description={
                debouncedQuery
                  ? "Thử xóa bộ lọc tìm kiếm hoặc chuyển sang tab khác để xem các hồ sơ minh bạch."
                  : currentTabMeta.emptyDescription
              }
              actionLabel={
                debouncedQuery
                  ? "Xóa từ khóa tìm kiếm"
                  : activeTab === "voted"
                    ? "Xem Khiếu nại đang mở"
                    : "Gửi khiếu nại lên Hội đồng"
              }
              actionHref={undefined}
              onAction={() => {
                if (debouncedQuery) {
                  setSearchInput("");
                } else if (activeTab === "voted") {
                  setActiveTab("community");
                } else {
                  setEscalateOpen(true);
                }
              }}
            />
          ) : (
            <div className="space-y-4">
              {posts.map((post) => (
                <JuryFeedCard
                  key={post.id}
                  post={post}
                  tab={activeTab}
                  nowUnix={nowUnix}
                  engagingKind={
                    engagingPostId === post.id ? engagingKind : null
                  }
                  onEngage={(id, kind) => void handleEngage(id, kind)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Right Column: Arbitrator Center */}
        <aside className="space-y-4 lg:col-span-4">
          <JurorProfileCard
            profile={profile}
            loading={profileLoading}
            error={profileError}
            onRetry={() => {
              setProfileLoading(true);
              void loadSidebarData();
            }}
            onProfileUpdated={(next) => setProfile(next)}
          />

          <Card className="border-border bg-surface-low/60">
            <CardContent className="space-y-2 pt-4 text-xs text-vpay-muted">
              <div className="flex items-center gap-1.5 font-semibold text-vpay-ink">
                <Sparkles className="h-3.5 w-3.5 text-vpay-emerald" />
                Quy tắc bỏ phiếu ký xác nhận hợp đồng
              </div>
              <p>
                • <strong>Không giới hạn trọng tài:</strong> Trừ người bán và người
                mua của giao dịch, bất kỳ thành viên nào đều có thể xem khiếu nại
                và tham gia bỏ phiếu.
              </p>
              <p>
                • <strong>Không cược tiền (0 USDC):</strong> Chỉ cần ký xác nhận
                giao dịch trên hợp đồng Soroban bằng ví Stellar liên kết.
              </p>
              <p>
                • <strong>Mặc định 3 ngày &amp; ẩn số lượng vote:</strong> Trong suốt
                3 ngày bỏ phiếu, số lượng vote của mỗi bên và tổng số vote đều bị
                ẩn tuyệt đối cho đến khi chốt kết quả.
              </p>
            </CardContent>
          </Card>
        </aside>
      </div>

      <EscalateToJuryModal
        open={escalateOpen}
        onOpenChange={setEscalateOpen}
      />
    </div>
  );
}
