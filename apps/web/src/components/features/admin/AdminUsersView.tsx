"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  RefreshCw,
  Search,
  Shield,
  Users,
  WalletCards,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { ConfirmActionDialog } from "@/components/shared/ConfirmActionDialog";
import { Pagination } from "@/components/shared/Pagination";
import { ResponsiveTable } from "@/components/shared/ResponsiveTable";
import { StateDisplay } from "@/components/shared/StateDisplay";
import { errorMessage, isFreshAuthError } from "@/lib/errors";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { api } from "@/services/stellar.service";
import { identityStatusLabels } from "@/components/features/auth/IdentityVerificationCard";
import { AccountTradingRestrictions } from "@/components/features/admin/AccountTradingRestrictions";
import type { AdminIdentityVerification, LiveAdminUser } from "@/types/vpay";

const PAGE_SIZE = 10;

export function AdminUsersView() {
  const session = useAccount();
  const { user: currentAdmin } = session;
  const { pushToast } = useToast();

  const [users, setUsers] = useState<LiveAdminUser[]>([]);
  const [identityChecks, setIdentityChecks] = useState<
    AdminIdentityVerification[]
  >([]);
  const [identityError, setIdentityError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"ALL" | "RESOLVER" | "DISABLED">(
    "ALL"
  );
  const [usersPage, setUsersPage] = useState(1);
  const [kycPage, setKycPage] = useState(1);

  // Edit permission modal
  const [editingUser, setEditingUser] = useState<LiveAdminUser | null>(null);
  const [permission, setPermission] = useState<"resolver" | "account">(
    "resolver"
  );
  const [enabled, setEnabled] = useState<boolean>(true);
  const [reason, setReason] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);

  const loadUsers = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    void api<AdminIdentityVerification[]>("admin/identity")
      .then((checks) => {
        setIdentityChecks(checks);
        setIdentityError("");
      })
      .catch((cause: unknown) => {
        setIdentityError(
          errorMessage(cause, "Không thể tải hồ sơ xác minh danh tính.")
        );
      });
    try {
      const list = await escrowService.admin.listUsers();
      setUsers(list);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Không thể tải danh sách người dùng."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter === "RESOLVER" && !u.resolver) return false;
      if (roleFilter === "DISABLED" && !u.disabled) return false;
      if (!q) return true;
      return (
        u.address.toLowerCase().includes(q) ||
        u.name.toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter]);

  useEffect(() => {
    setUsersPage(1);
  }, [search, roleFilter]);

  const usersPageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safeUsersPage = Math.min(usersPage, usersPageCount);
  const pagedUsers = filtered.slice(
    (safeUsersPage - 1) * PAGE_SIZE,
    safeUsersPage * PAGE_SIZE
  );

  const kycPageCount = Math.max(
    1,
    Math.ceil(identityChecks.length / PAGE_SIZE)
  );
  const safeKycPage = Math.min(kycPage, kycPageCount);
  const pagedIdentityChecks = identityChecks.slice(
    (safeKycPage - 1) * PAGE_SIZE,
    safeKycPage * PAGE_SIZE
  );

  const openModal = (target: LiveAdminUser) => {
    setEditingUser(target);
    setPermission("resolver");
    setEnabled(!target.resolver);
    setReason("");
    setSaveError(null);
    setNeedsReauth(false);
    setConfirmOpen(false);
  };

  const handlePermissionTypeChange = (value: "resolver" | "account") => {
    setPermission(value);
    if (editingUser) {
      setEnabled(
        value === "resolver"
          ? !editingUser.resolver
          : Boolean(editingUser.disabled)
      );
    }
  };

  const actionTitle =
    permission === "resolver"
      ? enabled
        ? "Cấp quyền Trọng tài viên"
        : "Thu hồi quyền Trọng tài viên"
      : enabled
        ? "Mở khóa tài khoản ví"
        : "Hạn chế tài khoản ví";

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    if (!reason.trim()) {
      setSaveError("Vui lòng nhập lý do thay đổi quyền.");
      return;
    }
    setSaveError(null);
    setNeedsReauth(false);
    setConfirmOpen(true);
  };

  const handleConfirmSave = async () => {
    if (!editingUser || !reason.trim()) return;
    setSaving(true);
    setSaveError(null);
    setNeedsReauth(false);
    try {
      await escrowService.admin.updateUserPermission({
        address: editingUser.address,
        permission,
        enabled,
        reason: reason.trim(),
      });
      const summary = `${actionTitle}: ${editingUser.name} (${truncateMiddle(
        editingUser.address,
        6,
        4
      )})`;
      setConfirmOpen(false);
      setEditingUser(null);
      pushToast({
        tone: "emerald",
        title: "Đã cập nhật quyền tài khoản",
        description: summary,
      });
      await loadUsers(true);
    } catch (err) {
      if (isFreshAuthError(err)) setNeedsReauth(true);
      setSaveError(errorMessage(err, "Không thể cập nhật quyền tài khoản."));
      setConfirmOpen(false);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <StateDisplay variant="loading" />;

  if (error) {
    return (
      <StateDisplay
        variant="error"
        description={error}
        onAction={() => void loadUsers()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <AccountTradingRestrictions />

      <Card>
        <CardHeader className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-4 w-4 text-vpay-emerald" />
              Quản lý tài khoản &amp; Quyền Trọng tài ({filtered.length})
            </CardTitle>
            <CardDescription>
              Cấp hoặc thu hồi quyền Trọng tài viên, hoặc hạn chế/mở khóa tài
              khoản ví (yêu cầu phiên Admin ≤ 10 phút).
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
              <Input
                aria-label="Tìm theo tên hoặc địa chỉ ví Stellar"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm tên hoặc ví G..."
                className="pl-9"
              />
            </div>

            <Select
              value={roleFilter}
              onValueChange={(v) =>
                setRoleFilter(v as "ALL" | "RESOLVER" | "DISABLED")
              }
            >
              <SelectTrigger
                className="w-full sm:w-44"
                aria-label="Lọc theo vai trò và trạng thái"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Tất cả</SelectItem>
                <SelectItem value="RESOLVER">Trọng tài viên</SelectItem>
                <SelectItem value="DISABLED">Đang hạn chế</SelectItem>
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Làm mới danh sách tài khoản ví"
              disabled={refreshing}
              onClick={() => void loadUsers(true)}
              className="min-h-9 min-w-9"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <ResponsiveTable<LiveAdminUser>
            rows={pagedUsers}
            getKey={(u) => u.address}
            empty={
              <StateDisplay
                variant="empty"
                compact
                title="Không có tài khoản phù hợp"
                description="Chưa có tài khoản ví nào khớp bộ lọc."
              />
            }
            columns={[
              {
                key: "name",
                header: "Tên hiển thị",
                cell: (u) => {
                  const isSelf = u.address === currentAdmin.address;
                  return (
                    <span className="font-medium text-vpay-ink">
                      {u.name}
                      {isSelf && (
                        <Badge variant="outline" className="ml-2 text-[11px]">
                          Bạn (Admin)
                        </Badge>
                      )}
                    </span>
                  );
                },
              },
              {
                key: "address",
                header: "Địa chỉ ví Stellar",
                cell: (u) => (
                  <span
                    className="font-mono-tabular text-xs text-vpay-muted"
                    title={u.address}
                  >
                    {truncateMiddle(u.address, 10, 8)}
                  </span>
                ),
              },
              {
                key: "status",
                header: "Trạng thái tài khoản",
                cell: (u) =>
                  u.disabled ? (
                    <Badge variant="destructive">Bị hạn chế</Badge>
                  ) : (
                    <Badge variant="emerald">Hoạt động</Badge>
                  ),
              },
              {
                key: "resolver",
                header: "Vai trò phân xử",
                cell: (u) =>
                  u.resolver ? (
                    <Badge variant="accent">Trọng tài viên</Badge>
                  ) : (
                    <Badge variant="secondary">Thành viên</Badge>
                  ),
              },
              {
                key: "actions",
                header: "Thao tác",
                className: "text-right",
                cell: (u) => {
                  const isSelf = u.address === currentAdmin.address;
                  return isSelf ? (
                    <span className="text-xs text-vpay-muted">
                      Cần tài khoản khác
                    </span>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openModal(u)}
                      className="min-h-9"
                    >
                      <Shield className="h-3.5 w-3.5" />
                      Cập nhật quyền
                    </Button>
                  );
                },
              },
            ]}
          />

          <Pagination
            page={safeUsersPage}
            pageCount={usersPageCount}
            onPageChange={setUsersPage}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Hồ sơ xác minh danh tính ({identityChecks.length})
          </CardTitle>
          <CardDescription>
            100 hồ sơ cập nhật gần nhất. Kết quả nhận từ đối tác xác minh.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {identityError ? (
            <Alert variant="destructive">
              <AlertDescription>{identityError}</AlertDescription>
            </Alert>
          ) : (
            <>
              <ResponsiveTable<AdminIdentityVerification>
                rows={pagedIdentityChecks}
                getKey={(check) => check.id}
                empty={
                  <p className="text-sm text-vpay-muted">
                    Chưa có hồ sơ xác minh.
                  </p>
                }
                columns={[
                  {
                    key: "name",
                    header: "Tài khoản",
                    cell: (check) => (
                      <span className="font-medium text-vpay-ink">
                        {check.name}
                      </span>
                    ),
                  },
                  {
                    key: "status",
                    header: "Trạng thái",
                    cell: (check) => (
                      <Badge
                        variant={
                          check.status === "VERIFIED"
                            ? "emerald"
                            : check.status === "REJECTED"
                              ? "destructive"
                              : check.status === "PENDING"
                                ? "warning"
                                : "secondary"
                        }
                      >
                        {identityStatusLabels[check.status]}
                      </Badge>
                    ),
                  },
                  {
                    key: "updatedAt",
                    header: "Cập nhật",
                    cell: (check) => (
                      <span className="font-mono-tabular text-xs text-vpay-muted">
                        {check.updatedAt
                          ? formatUnixTimestampVi(check.updatedAt)
                          : "—"}
                      </span>
                    ),
                  },
                ]}
              />
              <Pagination
                page={safeKycPage}
                pageCount={kycPageCount}
                onPageChange={setKycPage}
              />
            </>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(editingUser)}
        onOpenChange={(open) => {
          if (!open && !saving) setEditingUser(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cập nhật quyền tài khoản</DialogTitle>
            <DialogDescription className="break-all font-mono-tabular">
              {editingUser?.name} • {editingUser?.address}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleOpenConfirm} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="perm-type-select">Loại quyền</Label>
                <Select
                  value={permission}
                  onValueChange={(v) =>
                    handlePermissionTypeChange(v as "resolver" | "account")
                  }
                >
                  <SelectTrigger id="perm-type-select">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="resolver">
                      Quyền Trọng tài viên
                    </SelectItem>
                    <SelectItem value="account">
                      Trạng thái tài khoản
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="perm-action-select">Hành động</Label>
                <Select
                  value={enabled ? "yes" : "no"}
                  onValueChange={(v) => setEnabled(v === "yes")}
                >
                  <SelectTrigger id="perm-action-select">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="yes">
                      {permission === "resolver"
                        ? "Cấp quyền Trọng tài viên"
                        : "Mở khóa tài khoản"}
                    </SelectItem>
                    <SelectItem value="no">
                      {permission === "resolver"
                        ? "Thu hồi quyền Trọng tài viên"
                        : "Hạn chế tài khoản"}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {!enabled && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Thao tác hạn chế / thu hồi quyền</AlertTitle>
                <AlertDescription className="text-xs">
                  {permission === "resolver"
                    ? "Tài khoản này sẽ không thể tiếp nhận hoặc ký phân xử hồ sơ mới."
                    : "Tài khoản này sẽ bị khóa quyền thực hiện thao tác trên hệ thống."}
                </AlertDescription>
              </Alert>
            )}

            <div className="space-y-2">
              <Label htmlFor="perm-reason">Lý do thay đổi (bắt buộc)</Label>
              <Textarea
                id="perm-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ghi rõ lý do lưu vết nhật ký kiểm toán..."
                required
              />
            </div>

            {saveError && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Cập nhật thất bại</AlertTitle>
                <AlertDescription className="space-y-2">
                  <p>{saveError}</p>
                  {needsReauth && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-9"
                      onClick={() =>
                        void session
                          .connect()
                          .then(() => {
                            setNeedsReauth(false);
                            setSaveError(null);
                          })
                          .catch((err: unknown) =>
                            setSaveError(
                              errorMessage(err, "Không thể xác thực lại ví Admin.")
                            )
                          )
                      }
                    >
                      <WalletCards className="h-4 w-4" />
                      Xác thực lại ví Admin
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => setEditingUser(null)}
                className="min-h-10"
              >
                Đóng
              </Button>
              <Button
                type="submit"
                variant={enabled ? "accent" : "destructive"}
                disabled={saving}
                className="min-h-10"
              >
                {actionTitle}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Xác nhận: ${actionTitle}`}
        description="Thay đổi này được ghi trực tiếp vào nhật ký kiểm toán hệ thống."
        tone={enabled ? "default" : "destructive"}
        confirmLabel={actionTitle}
        busy={saving}
        onConfirm={handleConfirmSave}
      >
        {editingUser && (
          <div className="space-y-2 text-xs">
            <div>
              <span className="font-semibold text-vpay-muted">Tài khoản: </span>
              <span className="font-semibold text-vpay-ink">
                {editingUser.name}
              </span>
            </div>
            <div className="break-all font-mono-tabular text-vpay-muted">
              {editingUser.address}
            </div>
            <div>
              <span className="font-semibold text-vpay-muted">Thay đổi: </span>
              <span className="font-semibold text-vpay-ink">
                {permission === "resolver"
                  ? `${editingUser.resolver ? "Đang có quyền Trọng tài" : "Thành viên"} → ${
                      enabled ? "Cấp quyền Trọng tài viên" : "Thu hồi quyền Trọng tài viên"
                    }`
                  : `${editingUser.disabled ? "Đang bị hạn chế" : "Đang hoạt động"} → ${
                      enabled ? "Mở khóa tài khoản" : "Hạn chế tài khoản"
                    }`}
              </span>
            </div>
            <div className="rounded-lg border border-border bg-surface-lowest p-2.5">
              <span className="font-semibold text-vpay-muted">Lý do: </span>
              <span className="whitespace-pre-wrap break-words text-vpay-ink">
                {reason.trim()}
              </span>
            </div>
          </div>
        )}
      </ConfirmActionDialog>
    </div>
  );
}
