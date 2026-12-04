"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { StateDisplay } from "@/components/shared/StateDisplay";
import {
  getErrorMessage,
  isFreshAuthError,
} from "@/components/features/returns/dispute-flow-helpers";
import { formatUnixTimestampVi, truncateMiddle } from "@/lib/formatters";
import { escrowService } from "@/services/escrow.service";
import { useAccount } from "@/components/live/session";
import { api } from "@/services/stellar.service";
import { identityStatusLabels } from "@/components/features/auth/IdentityVerificationCard";
import { AccountTradingRestrictions } from "@/components/features/admin/AccountTradingRestrictions";
import type { AdminIdentityVerification, LiveAdminUser } from "@/types/vpay";

export function AdminUsersView() {
  const session = useAccount();
  const { user: currentAdmin } = session;

  const [users, setUsers] = useState<LiveAdminUser[]>([]);
  const [identityChecks, setIdentityChecks] = useState<AdminIdentityVerification[]>([]);
  const [identityError, setIdentityError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"ALL" | "RESOLVER" | "DISABLED">(
    "ALL"
  );

  // Edit permission modal
  const [editingUser, setEditingUser] = useState<LiveAdminUser | null>(null);
  const [permission, setPermission] = useState<"resolver" | "account">(
    "resolver"
  );
  const [enabled, setEnabled] = useState<boolean>(true);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    void api<AdminIdentityVerification[]>("admin/identity").then((checks) => {
      setIdentityChecks(checks);
      setIdentityError("");
    }).catch((cause: unknown) => {
      setIdentityError(getErrorMessage(cause, "Không thể tải hồ sơ xác minh."));
    });
    try {
      const list = await escrowService.admin.listUsers();
      setUsers(list);
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, "Không thể tải danh sách người dùng."));
    } finally {
      setLoading(false);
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

  const openModal = (target: LiveAdminUser) => {
    setEditingUser(target);
    setPermission("resolver");
    setEnabled(!target.resolver);
    setReason("");
    setSaveError(null);
    setSaveSuccess(null);
    setNeedsReauth(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    if (!reason.trim()) {
      setSaveError("Vui lòng nhập lý do thay đổi quyền.");
      return;
    }

    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    setNeedsReauth(false);
    try {
      await escrowService.admin.updateUserPermission({
        address: editingUser.address,
        permission,
        enabled,
        reason: reason.trim(),
      });
      setSaveSuccess("Đã cập nhật quyền tài khoản.");
      await loadUsers();
    } catch (err) {
      if (isFreshAuthError(err)) setNeedsReauth(true);
      setSaveError(getErrorMessage(err, "Không thể cập nhật quyền tài khoản."));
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
              Quản lý tài khoản & Quyền Trọng tài ({filtered.length})
            </CardTitle>
            <CardDescription>
              Cấp/thu hồi quyền <code className="font-mono-tabular">resolver</code> hoặc
              khóa/mở khóa <code className="font-mono-tabular">account</code> (yêu cầu
              phiên Admin ≤ 10 phút).
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-vpay-muted" />
              <Input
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
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Tất cả</SelectItem>
                <SelectItem value="RESOLVER">Người phân xử</SelectItem>
                <SelectItem value="DISABLED">Đang hạn chế</SelectItem>
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadUsers()}
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          {filtered.length === 0 ? (
            <StateDisplay
              variant="empty"
              compact
              title="Không có tài khoản phù hợp"
              description="Chưa có tài khoản nào khớp bộ lọc."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tên hiển thị</TableHead>
                    <TableHead>Địa chỉ ví Stellar</TableHead>
                    <TableHead>Trạng thái tài khoản</TableHead>
                    <TableHead>Vai trò phân xử</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((u) => {
                    const isSelf = u.address === currentAdmin.address;
                    return (
                      <TableRow key={u.address}>
                        <TableCell className="font-medium text-vpay-ink">
                          {u.name}
                          {isSelf && (
                            <Badge variant="outline" className="ml-2 text-[10px]">
                              Bạn (Admin)
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="font-mono-tabular text-xs text-vpay-muted">
                          <span title={u.address}>
                            {truncateMiddle(u.address, 10, 8)}
                          </span>
                        </TableCell>
                        <TableCell>
                          {u.disabled ? (
                            <Badge variant="destructive">Bị hạn chế</Badge>
                          ) : (
                            <Badge variant="emerald">Hoạt động</Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          {u.resolver ? (
                            <Badge variant="accent">Người phân xử</Badge>
                          ) : (
                            <Badge variant="secondary">Thành viên</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {isSelf ? (
                            <span className="text-xs text-vpay-muted">
                              Cần tài khoản khác
                            </span>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openModal(u)}
                            >
                              <Shield className="h-3.5 w-3.5" />
                              Cập nhật quyền
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Hồ sơ xác minh danh tính</CardTitle>
          <CardDescription>100 hồ sơ cập nhật gần nhất. Kết quả nhận từ đối tác xác minh.</CardDescription>
        </CardHeader>
        <CardContent>
          {identityError ? <Alert variant="destructive"><AlertDescription>{identityError}</AlertDescription></Alert>
            : identityChecks.length === 0 ? <p className="text-sm text-vpay-muted">Chưa có hồ sơ xác minh.</p>
              : (
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Tài khoản</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead>Cập nhật</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {identityChecks.map((check) => (
                      <TableRow key={check.id}>
                        <TableCell>{check.name}</TableCell>
                        <TableCell>{identityStatusLabels[check.status]}</TableCell>
                        <TableCell>{formatUnixTimestampVi(check.updatedAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(editingUser)}
        onOpenChange={(open) => !open && setEditingUser(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cập nhật quyền tài khoản</DialogTitle>
            <DialogDescription className="font-mono-tabular">
              {editingUser?.name} • {editingUser?.address}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Loại quyền</Label>
                <Select
                  value={permission}
                  onValueChange={(v) =>
                    setPermission(v as "resolver" | "account")
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="resolver">Quyền phân xử (resolver)</SelectItem>
                    <SelectItem value="account">Hoạt động tài khoản (account)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Hành động</Label>
                <Select
                  value={enabled ? "yes" : "no"}
                  onValueChange={(v) => setEnabled(v === "yes")}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="yes">
                      {permission === "resolver"
                        ? "Cấp quyền resolver"
                        : "Mở khóa tài khoản"}
                    </SelectItem>
                    <SelectItem value="no">
                      {permission === "resolver"
                        ? "Thu hồi quyền resolver"
                        : "Hạn chế tài khoản"}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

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
                      onClick={() =>
                        void session.connect().then(() => setNeedsReauth(false))
                      }
                    >
                      <WalletCards className="h-4 w-4" />
                      Xác thực lại ví Admin
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}

            {saveSuccess && (
              <Alert variant="emerald">
                <CheckCircle2 className="h-4 w-4" />
                <AlertTitle>{saveSuccess}</AlertTitle>
              </Alert>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingUser(null)}
              >
                Đóng
              </Button>
              <Button type="submit" variant="accent" disabled={saving}>
                {saving ? "Đang lưu..." : "Lưu thay đổi"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
