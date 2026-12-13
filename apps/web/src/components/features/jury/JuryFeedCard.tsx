"use client";

import React from "react";
import Link from "next/link";
import {
  BellPlus,
  Bookmark,
  CheckCircle2,
  Clock,
  EyeOff,
  Gavel,
  Lock,
  Scale,
  ShieldCheck,
  ThumbsUp,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { VPAY_ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type {
  JuryEngagementKind,
  JuryFeedPostDTO,
  JuryFeedTab,
} from "@/types/vpay";
import {
  formatRelativeTimeVi,
  formatUsdcMinor,
  getAssignmentStatusMeta,
  getCountdownInfo,
  getJuryStatusMeta,
  getSideLabel,
} from "@/components/features/jury/jury-helpers";

interface JuryFeedCardProps {
  post: JuryFeedPostDTO;
  tab: JuryFeedTab;
  nowUnix: number;
  engagingKind: JuryEngagementKind | null;
  onEngage: (postId: string, kind: JuryEngagementKind) => void;
}

export function JuryFeedCard({
  post,
  tab,
  nowUnix,
  engagingKind,
  onEngage,
}: JuryFeedCardProps) {
  const statusMeta = getJuryStatusMeta(post.status);
  const assignmentMeta = post.myAssignmentStatus
    ? getAssignmentStatusMeta(post.myAssignmentStatus)
    : null;

  const activeDeadline =
    post.myAssignmentStatus === "INVITED"
      ? post.inviteExpiresAt
      : post.votingDeadline;
  const countdown = getCountdownInfo(activeDeadline, nowUnix);

  const isBookmarked = post.myEngagements.includes("BOOKMARK");
  const isHelpful = post.myEngagements.includes("HELPFUL");
  const isFollowing = post.myEngagements.includes("FOLLOW");

  const maskedCount = post.redactionMeta?.piiMaskedCount ?? 0;

  return (
    <Card
      className={cn(
        "overflow-hidden border transition-shadow hover:shadow-elevated",
        tab === "assigned"
          ? "border-vpay-emerald/40 bg-surface-lowest"
          : "border-border bg-surface-lowest"
      )}
    >
      <CardHeader className="pb-3">
        {/* Social Post Author / Metadata Strip */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-container text-vpay-ink">
              <Users className="h-4 w-4 text-vpay-emerald" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-vpay-ink">
                <span>{post.buyerAlias}</span>
                <span className="text-vpay-muted">•</span>
                <span>{post.sellerAlias}</span>
                <Badge variant="outline" className="ml-1 text-[10px]">
                  {post.amountBand}
                </Badge>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-vpay-muted">
                <span>{post.category}</span>
                <span>•</span>
                <span>{formatRelativeTimeVi(post.createdAt)}</span>
                {maskedCount > 0 && (
                  <>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1 text-vpay-emerald">
                      <EyeOff className="h-3 w-3" />
                      Đã ẩn {maskedCount} dữ liệu riêng tư
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {assignmentMeta && (
              <Badge variant={assignmentMeta.variant}>
                {assignmentMeta.label}
              </Badge>
            )}
            <Badge variant={statusMeta.badgeVariant}>{statusMeta.label}</Badge>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 pb-3">
        <div>
          <h3 className="text-base font-bold leading-snug text-vpay-ink">
            {post.redactedTitle}
          </h3>
          <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-vpay-muted">
            {post.redactedSummary}
          </p>
        </div>

        {/* Assigned Juror Specific Info (Anti-collusion: only shown for cases randomly assigned to THIS juror) */}
        {tab === "assigned" && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-vpay-emerald/25 bg-vpay-emerald/5 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              {post.fixedStakeMinor && (
                <span className="inline-flex items-center gap-1 font-medium text-vpay-ink">
                  <Lock className="h-3.5 w-3.5 text-vpay-emerald" />
                  Cược on-chain: {formatUsdcMinor(post.fixedStakeMinor)}
                </span>
              )}
              {post.estimatedFeeRewardMinor && (
                <span className="font-semibold text-vpay-emerald">
                  Thù lao dự kiến: +{formatUsdcMinor(post.estimatedFeeRewardMinor)}
                </span>
              )}
              {activeDeadline && (
                <span
                  className={cn(
                    "inline-flex items-center gap-1 font-mono-tabular font-semibold",
                    countdown.expired
                      ? "text-vpay-danger"
                      : countdown.urgent
                        ? "text-amber-700"
                        : "text-vpay-ink"
                  )}
                >
                  <Clock className="h-3.5 w-3.5" />
                  {countdown.expired ? "Đã hết hạn" : `Còn ${countdown.label}`}
                </span>
              )}
            </div>

            {post.myAssignmentStatus === "ACCEPTED" ||
            post.myAssignmentStatus === "COMMITTED" ||
            post.myAssignmentStatus === "SETTLED" ? (
              <Button size="sm" variant="accent" className="min-h-9" asChild>
                <Link href={VPAY_ROUTES.APP_JURY_CASE(post.caseId)}>
                  <Gavel className="h-3.5 w-3.5" />
                  {post.myAssignmentStatus === "ACCEPTED"
                    ? "Vào phòng xử án kín"
                    : "Xem phiếu đã niêm phong"}
                </Link>
              </Button>
            ) : null}
          </div>
        )}

        {/* Community Feed Privacy Notice (No self-picking, no live vote counts!) */}
        {tab === "community" && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-low/60 px-3 py-2 text-xs text-vpay-muted">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-vpay-emerald" />
              Hội đồng 9 thẩm phán được rút thăm ngẫu nhiên. Tỷ lệ phiếu bầu được
              giữ kín cho đến khi kết thúc.
            </span>
            <Link
              href={VPAY_ROUTES.APP_JURY_CASE(post.caseId)}
              className="font-semibold text-vpay-ink hover:text-vpay-emerald hover:underline"
            >
              Xem tiến trình vụ việc
            </Link>
          </div>
        )}

        {/* Resolved Case Study Outcome */}
        {post.status === "Resolved" && post.winnerSide && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-vpay-emerald/30 bg-vpay-emerald/5 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="emerald">
                <CheckCircle2 className="h-3 w-3" />
                {post.outcomeLabel || getSideLabel(post.winnerSide)}
              </Badge>
              {typeof post.buyerVotes === "number" &&
                typeof post.sellerVotes === "number" && (
                  <span className="font-mono-tabular font-semibold text-vpay-ink">
                    Tỷ số Hội đồng:{" "}
                    {post.winnerSide === "BUYER"
                      ? `${post.buyerVotes} - ${post.sellerVotes}`
                      : `${post.sellerVotes} - ${post.buyerVotes}`}
                  </span>
                )}
            </div>
            <Link
              href={VPAY_ROUTES.APP_JURY_CASE(post.caseId)}
              className="inline-flex items-center gap-1 font-semibold text-vpay-emerald-deep hover:underline"
            >
              <Scale className="h-3.5 w-3.5" />
              Xem chi tiết phán quyết
            </Link>
          </div>
        )}
      </CardContent>

      {/* Social Engagement Footer */}
      <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-surface-low/30 px-6 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={isHelpful}
            disabled={engagingKind !== null}
            onClick={() => onEngage(post.id, "HELPFUL")}
            className={cn(
              "h-9 gap-1.5 px-2.5 text-xs",
              isHelpful
                ? "bg-vpay-emerald/10 font-semibold text-vpay-emerald"
                : "text-vpay-muted"
            )}
          >
            <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
            Hữu ích ({post.helpfulCount})
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={isBookmarked}
            disabled={engagingKind !== null}
            onClick={() => onEngage(post.id, "BOOKMARK")}
            className={cn(
              "h-9 gap-1.5 px-2.5 text-xs",
              isBookmarked
                ? "bg-vpay-lime/40 font-semibold text-vpay-lime-ink"
                : "text-vpay-muted"
            )}
          >
            <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
            Lưu bài ({post.bookmarkCount})
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={isFollowing}
            disabled={engagingKind !== null}
            onClick={() => onEngage(post.id, "FOLLOW")}
            className={cn(
              "h-9 gap-1.5 px-2.5 text-xs",
              isFollowing
                ? "bg-surface-container font-semibold text-vpay-ink"
                : "text-vpay-muted"
            )}
          >
            <BellPlus className="h-3.5 w-3.5" aria-hidden="true" />
            {isFollowing ? "Đang theo dõi" : "Theo dõi tiến độ"}
          </Button>
        </div>

        <span className="text-[11px] text-vpay-muted">
          Hồ sơ #{post.caseId.slice(0, 8)}
        </span>
      </CardFooter>
    </Card>
  );
}
