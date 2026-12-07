import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Input, Switch, Modal, Tabs, Empty } from "antd";
import { toast } from "sonner";
import {
  ArrowLeft,
  UserCog,
  Mail,
  Phone,
  Save,
  KeyRound,
  Loader2,
  Building2,
  History,
  ShieldCheck,
  Power,
  Copy,
  CheckCircle2,
  AlertTriangle,
  Globe,
  Sparkles,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import {
  useStaffDetail,
  useUpdateStaff,
  useSetAssignedSellers,
  useSetPermissions,
  useResetStaffPassword,
} from "./queries";
import SellerPicker from "./components/SellerPicker";
import PermissionPicker from "./components/PermissionPicker";
import PresetCards from "./components/PresetCards";
import ActivityFeed from "./components/ActivityFeed";
import type { RolePreset } from "./types";
import { DESIGNATION_OPTIONS } from "./schemas";

function initialsOf(name: string | null, email: string | null): string {
  const source = (name || email || "?").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function TeamMemberDetailPage() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data, isLoading, isError } = useStaffDetail(id);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={20} className="animate-spin text-muted" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="py-16">
        <Empty description="Team member not found" />
        <div className="text-center mt-4">
          <Link
            to="/team-members"
            className="text-xs font-medium text-primary hover:text-primary/80"
          >
            Back to team members
          </Link>
        </div>
      </div>
    );
  }

  const { staff, assignedSellers } = data;
  const initials = initialsOf(staff.name, staff.email);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="space-y-5"
    >
      <Link
        to="/team-members"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-foreground transition-colors"
      >
        <ArrowLeft size={13} />
        Back to team members
      </Link>

      <PageHeader
        icon={UserCog}
        title={staff.name ?? "Unnamed team member"}
        subtitle={
          [staff.designation, staff.roleLabel ? `Role: ${staff.roleLabel}` : null]
            .filter(Boolean)
            .join(" · ") || "No designation set"
        }
        titleExtra={
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-background border border-border-light">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  staff.isActive ? "bg-success" : "bg-muted"
                }`}
              />
              <span className="text-xs font-medium text-foreground">
                {staff.isActive ? "Active" : "Inactive"}
              </span>
            </div>
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary to-accent text-white text-sm font-bold flex items-center justify-center">
              {initials}
            </div>
          </div>
        }
      />

      <Tabs
        defaultActiveKey="overview"
        items={[
          {
            key: "overview",
            label: "Overview",
            children: <OverviewTab staffId={staff.id} initial={{
              name: staff.name ?? "",
              phone: staff.phone ?? "",
              designation: staff.designation ?? "",
              isActive: staff.isActive,
              email: staff.email ?? "",
              lastLogin: staff.lastLogin,
            }} onDeactivated={() => navigate("/team-members")} />,
          },
          {
            key: "sellers",
            label: staff.canAccessAllSellers
              ? "Sellers (All)"
              : `Sellers (${staff.assignedSellerIds.length})`,
            children: (
              <SellersTab
                staffId={staff.id}
                initialIds={staff.assignedSellerIds}
                initialCanAccessAll={Boolean(staff.canAccessAllSellers)}
                assignedSellers={assignedSellers}
              />
            ),
          },
          {
            key: "permissions",
            label: `Permissions (${staff.permissions.length})`,
            children: (
              <PermissionsTab
                staffId={staff.id}
                initialPermissions={staff.permissions}
                initialRoleLabel={staff.roleLabel ?? ""}
              />
            ),
          },
          {
            key: "activity",
            label: (
              <span className="inline-flex items-center gap-1">
                <History size={13} />
                Activity
              </span>
            ),
            children: (
              <div className="bg-background-elevated rounded-2xl border border-border-light p-4 sm:p-5">
                <ActivityFeed staffId={staff.id} />
              </div>
            ),
          },
        ]}
      />
    </motion.div>
  );
}

// ── Overview tab ──────────────────────────────────────────────────────

function OverviewTab({
  staffId,
  initial,
  onDeactivated,
}: {
  staffId: string;
  initial: {
    name: string;
    phone: string;
    designation: string;
    isActive: boolean;
    email: string;
    lastLogin: string | null;
  };
  onDeactivated: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [phone, setPhone] = useState(initial.phone);
  const [designation, setDesignation] = useState(initial.designation);
  const [isActive, setIsActive] = useState(initial.isActive);
  const dirty =
    name !== initial.name ||
    phone !== initial.phone ||
    designation !== initial.designation ||
    isActive !== initial.isActive;

  const updateMutation = useUpdateStaff(staffId);
  const resetMutation = useResetStaffPassword(staffId);

  const [resetResult, setResetResult] = useState<string | null>(null);

  const handleSave = async () => {
    try {
      await updateMutation.mutateAsync({ name, phone, designation, isActive });
      toast.success("Profile updated");
      if (!isActive) onDeactivated();
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg ?? "Failed to update");
    }
  };

  const handleReset = () => {
    Modal.confirm({
      title: "Reset password?",
      content:
        "This will invalidate their current session and email them a new temporary password.",
      okText: "Reset password",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const res = await resetMutation.mutateAsync();
          setResetResult(res.tempPassword);
        } catch (err) {
          const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
          toast.error(msg ?? "Failed to reset password");
        }
      },
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 space-y-4">
        {/* Profile */}
        <section className="bg-background-elevated rounded-2xl border border-border-light p-4 sm:p-5">
          <h3 className="text-sm font-semibold text-foreground mb-4">Profile</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-muted block mb-1.5">Full name</label>
              <Input value={name} onChange={(e) => setName(e.target.value)} size="middle" />
            </div>
            <div>
              <label className="text-xs font-medium text-muted block mb-1.5">Email</label>
              <Input value={initial.email} disabled size="middle" prefix={<Mail size={13} />} />
              <p className="text-xs text-muted mt-1">Cannot be changed.</p>
            </div>
            <div>
              <label className="text-xs font-medium text-muted block mb-1.5">Mobile number</label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                size="middle"
                prefix={<Phone size={13} />}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-muted block mb-1.5">Designation</label>
              <Input
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                size="middle"
                placeholder="e.g. Operations Manager"
                list="designation-suggestions"
              />
              <datalist id="designation-suggestions">
                {DESIGNATION_OPTIONS.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between pt-4 border-t border-border-light">
            <div className="text-xs text-muted">
              Last login: {initial.lastLogin ? new Date(initial.lastLogin).toLocaleString("en-IN") : "Never"}
            </div>
            <button
              type="button"
              onClick={handleSave}
              disabled={!dirty || updateMutation.isPending}
              className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-sm font-semibold transition-all ${
                !dirty || updateMutation.isPending
                  ? "bg-border-light text-muted cursor-not-allowed"
                  : "bg-primary text-white hover:bg-primary/90"
              }`}
            >
              {updateMutation.isPending ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Save size={14} />
              )}
              Save changes
            </button>
          </div>
        </section>

        {/* Status & danger zone */}
        <section className="bg-background-elevated rounded-2xl border border-border-light p-4 sm:p-5">
          <h3 className="text-sm font-semibold text-foreground mb-4">Account status</h3>

          <div className="flex items-center justify-between p-3 rounded-xl bg-background border border-border-light mb-3">
            <div>
              <div className="flex items-center gap-2">
                <Power size={13} className="text-foreground" />
                <span className="text-xs font-semibold text-foreground">Active</span>
              </div>
              <p className="text-xs text-muted mt-0.5">
                Inactive accounts cannot sign in or take any action.
              </p>
            </div>
            <Switch checked={isActive} onChange={setIsActive} />
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-background border border-border-light">
            <div>
              <div className="flex items-center gap-2">
                <KeyRound size={13} className="text-foreground" />
                <span className="text-xs font-semibold text-foreground">Reset password</span>
              </div>
              <p className="text-xs text-muted mt-0.5">
                Issues a new temporary password and signs them out.
              </p>
            </div>
            <button
              type="button"
              onClick={handleReset}
              disabled={resetMutation.isPending}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-background-elevated border border-border-light text-xs font-medium text-foreground hover:bg-background transition-colors"
            >
              {resetMutation.isPending ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <KeyRound size={12} />
              )}
              Reset
            </button>
          </div>
        </section>
      </div>

      <div className="space-y-3">
        <section className="bg-background-elevated rounded-2xl border border-border-light p-4 sm:p-5">
          <h3 className="text-sm font-semibold text-foreground mb-3">Quick info</h3>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted">Status</span>
              <span className={`font-semibold ${isActive ? "text-success" : "text-muted"}`}>
                {isActive ? "Active" : "Inactive"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Last login</span>
              <span className="font-semibold text-foreground">
                {initial.lastLogin
                  ? new Date(initial.lastLogin).toLocaleDateString("en-IN")
                  : "Never"}
              </span>
            </div>
          </div>
        </section>
      </div>

      <Modal
        open={!!resetResult}
        onOk={() => setResetResult(null)}
        onCancel={() => setResetResult(null)}
        title={null}
        okText="Done"
        cancelButtonProps={{ style: { display: "none" } }}
        closable={false}
        maskClosable={false}
      >
        {resetResult && (
          <div className="py-2">
            <div className="flex items-center gap-2 mb-3">
              <CheckCircle2 size={20} className="text-success" />
              <h3 className="text-base font-semibold text-foreground">Password reset</h3>
            </div>
            <p className="text-sm text-muted mb-4">
              We've emailed the new temporary password. You can also share it directly:
            </p>
            <div className="flex items-center gap-2 p-3 rounded-lg bg-background border border-border-light">
              <code className="flex-1 text-sm font-mono text-foreground break-all">
                {resetResult}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(resetResult);
                  toast.success("Password copied");
                }}
                className="shrink-0 inline-flex items-center gap-1 h-8 px-3 rounded-md bg-primary text-white text-xs font-medium hover:bg-primary/90"
              >
                <Copy size={12} />
                Copy
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ── Sellers tab ───────────────────────────────────────────────────────

function SellersTab({
  staffId,
  initialIds,
  initialCanAccessAll,
  assignedSellers,
}: {
  staffId: string;
  initialIds: string[];
  initialCanAccessAll: boolean;
  assignedSellers: Array<{
    id: string;
    name: string | null;
    businessName: string | null;
    email: string | null;
    phone: string | null;
  }>;
}) {
  const [canAccessAll, setCanAccessAll] = useState<boolean>(initialCanAccessAll);
  const [ids, setIds] = useState<string[]>(initialIds);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);

  useEffect(() => {
    setCanAccessAll(initialCanAccessAll);
    setIds(initialIds);
  }, [initialIds, initialCanAccessAll]);

  const dirty = useMemo(() => {
    if (canAccessAll !== initialCanAccessAll) return true;
    if (canAccessAll) return false;
    if (ids.length !== initialIds.length) return true;
    const a = new Set(initialIds);
    return ids.some((id) => !a.has(id));
  }, [ids, initialIds, canAccessAll, initialCanAccessAll]);

  const setMutation = useSetAssignedSellers(staffId);

  const handleSave = async (overrideAll?: boolean) => {
    const isAll = overrideAll !== undefined ? overrideAll : canAccessAll;
    try {
      await setMutation.mutateAsync({
        canAccessAllSellers: isAll,
        sellerIds: isAll ? [] : ids,
      });
      toast.success(
        isAll
          ? "Granted access to all current and future sellers"
          : "Seller assignments updated",
      );
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg ?? "Failed to update");
    }
  };

  const handleConfirmGrantAll = async () => {
    setConfirmModalOpen(false);
    setCanAccessAll(true);
    await handleSave(true);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 space-y-4">
        {/* Banner when All Sellers is active */}
        {canAccessAll ? (
          <div className="rounded-2xl border border-purple-500/30 bg-purple-500/10 p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-500/20 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
                  <Sparkles size={18} />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-foreground">
                    All Sellers Access Active
                  </h4>
                  <p className="text-xs text-muted mt-0.5">
                    This staff member has full access to all existing sellers and any new sellers created in the future automatically.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCanAccessAll(false)}
                className="shrink-0 text-xs font-medium px-3 py-1.5 rounded-lg border border-purple-500/40 text-purple-600 dark:text-purple-400 hover:bg-purple-500/10 transition-colors"
              >
                Switch to Specific Sellers
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-border-light bg-background-elevated p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Globe size={18} />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-foreground">
                  Give Access to All Sellers
                </h4>
                <p className="text-xs text-muted mt-0.5">
                  Automatically include all existing sellers and any newly registered sellers in the future.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setConfirmModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-primary/10 text-primary hover:bg-primary hover:text-white transition-all shrink-0"
            >
              <Sparkles size={14} />
              Grant Access to All Sellers
            </button>
          </div>
        )}

        <section className={`bg-background-elevated rounded-2xl border border-border-light p-4 sm:p-5 transition-opacity ${canAccessAll ? "opacity-40 pointer-events-none" : ""}`}>
          <div className="flex items-center gap-2 mb-1">
            <Building2 size={15} className="text-primary" />
            <h3 className="text-sm font-semibold text-foreground">Assigned sellers</h3>
          </div>
          <p className="text-xs text-muted mb-4">
            Add or remove sellers this person can manage. Changes take effect immediately when saved.
          </p>
          <SellerPicker value={ids} onChange={setIds} />
        </section>
      </div>

      <div className="space-y-3">
        <section className="bg-background-elevated rounded-2xl border border-border-light p-4 sm:p-5 sticky top-4">
          <h3 className="text-sm font-semibold text-foreground mb-3">Access Mode</h3>
          <div className="bg-background rounded-xl border border-border-light p-3 mb-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted">Scope mode</span>
              <span className="text-xs font-semibold text-foreground">
                {canAccessAll ? (
                  <span className="inline-flex items-center gap-1 text-purple-600 dark:text-purple-400">
                    <Sparkles size={11} /> All Sellers (Auto)
                  </span>
                ) : (
                  "Specific Sellers"
                )}
              </span>
            </div>
            {!canAccessAll && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted">Currently assigned</span>
                  <span className="text-xs font-semibold text-foreground tabular-nums">
                    {initialIds.length}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted">After save</span>
                  <span
                    className={`text-xs font-semibold tabular-nums ${
                      dirty ? "text-primary" : "text-foreground"
                    }`}
                  >
                    {ids.length}
                  </span>
                </div>
              </>
            )}
          </div>
          {!canAccessAll && (
            <button
              type="button"
              onClick={() => handleSave()}
              disabled={!dirty || setMutation.isPending}
              className={`w-full flex items-center justify-center gap-2 h-10 rounded-xl text-sm font-semibold transition-all ${
                !dirty || setMutation.isPending
                  ? "bg-border-light text-muted cursor-not-allowed"
                  : "bg-primary text-white shadow-md hover:shadow-lg"
              }`}
            >
              {setMutation.isPending ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Save size={14} />
              )}
              Save assignments
            </button>
          )}

          {canAccessAll ? (
            <p className="text-xs text-muted text-center mt-2 leading-relaxed">
              Global seller access is currently enabled. No manual assignments needed.
            </p>
          ) : (
            assignedSellers.length > 0 &&
            !dirty && (
              <p className="text-xs text-muted text-center mt-2">
                Currently managing {assignedSellers.length} seller{assignedSellers.length === 1 ? "" : "s"}.
              </p>
            )
          )}
        </section>
      </div>

      {/* Confirmation Modal */}
      <Modal
        open={confirmModalOpen}
        onCancel={() => setConfirmModalOpen(false)}
        onOk={handleConfirmGrantAll}
        confirmLoading={setMutation.isPending}
        okText="Yes, Grant All Sellers Access"
        okButtonProps={{ className: "bg-primary" }}
        cancelText="Cancel"
        title={
          <div className="flex items-center gap-2 text-foreground font-semibold">
            <Globe className="text-primary" size={18} />
            Grant Access to All Sellers
          </div>
        }
      >
        <div className="space-y-3 py-2 text-sm text-foreground">
          <p>
            Are you sure you want to give this team member access to <strong>all sellers</strong>?
          </p>
          <div className="rounded-xl bg-purple-500/10 border border-purple-500/20 p-3 text-xs text-purple-700 dark:text-purple-300 space-y-1.5">
            <p className="font-semibold flex items-center gap-1.5">
              <Sparkles size={14} /> Automatic Future Access
            </p>
            <p className="text-xs leading-relaxed">
              This staff member will immediately be able to view and manage all current sellers and <strong>any new sellers registered in the future</strong> without you needing to manually assign them every day.
            </p>
          </div>
        </div>
      </Modal>
    </div>
  );
}

// ── Permissions tab ───────────────────────────────────────────────────

function PermissionsTab({
  staffId,
  initialPermissions,
  initialRoleLabel,
}: {
  staffId: string;
  initialPermissions: string[];
  initialRoleLabel: string;
}) {
  const [permissions, setPermissions] = useState<string[]>(initialPermissions);
  const [roleLabel, setRoleLabel] = useState(initialRoleLabel);
  useEffect(() => setPermissions(initialPermissions), [initialPermissions]);
  useEffect(() => setRoleLabel(initialRoleLabel), [initialRoleLabel]);

  const dirty = useMemo(() => {
    if (roleLabel !== initialRoleLabel) return true;
    if (permissions.length !== initialPermissions.length) return true;
    const a = new Set(initialPermissions);
    return permissions.some((p) => !a.has(p));
  }, [permissions, initialPermissions, roleLabel, initialRoleLabel]);

  const setMutation = useSetPermissions(staffId);

  const handleApplyPreset = (preset: RolePreset) => {
    setPermissions(preset.permissions);
    setRoleLabel(preset.name);
  };

  const handleSave = async () => {
    try {
      await setMutation.mutateAsync({ permissions, roleLabel: roleLabel || undefined });
      toast.success("Permissions updated");
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg ?? "Failed to update");
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 space-y-4">
        <PresetCards permissions={permissions} onApply={handleApplyPreset} />

        <section className="bg-background-elevated rounded-2xl border border-border-light p-4 sm:p-5">
          <div className="flex items-center gap-2 mb-1">
            <ShieldCheck size={15} className="text-primary" />
            <h3 className="text-sm font-semibold text-foreground">Fine-tune permissions</h3>
          </div>
          <p className="text-xs text-muted mb-4">
            Toggle individual permissions. Items marked{" "}
            <AlertTriangle
              size={10}
              className="inline align-baseline text-amber-600"
              strokeWidth={2.5}
            />{" "}
            are sensitive — financial impact, irreversible, or PII.
          </p>
          <PermissionPicker value={permissions} onChange={setPermissions} />
        </section>
      </div>

      <div className="space-y-3">
        <section className="bg-background-elevated rounded-2xl border border-border-light p-4 sm:p-5 sticky top-4">
          <h3 className="text-sm font-semibold text-foreground mb-3">Save changes</h3>
          <div className="mb-3">
            <label className="text-xs font-medium text-muted block mb-1.5">
              Role label (optional)
            </label>
            <Input
              value={roleLabel}
              onChange={(e) => setRoleLabel(e.target.value)}
              placeholder="e.g. Operations"
              size="middle"
            />
            <p className="text-xs text-muted mt-1">
              Shown to the team member as their role.
            </p>
          </div>
          <div className="bg-background rounded-xl border border-border-light p-3 mb-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted">Currently granted</span>
              <span className="text-xs font-semibold tabular-nums text-foreground">
                {initialPermissions.length}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted">After save</span>
              <span
                className={`text-xs font-semibold tabular-nums ${
                  dirty ? "text-primary" : "text-foreground"
                }`}
              >
                {permissions.length}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSave}
            disabled={!dirty || setMutation.isPending}
            className={`w-full flex items-center justify-center gap-2 h-10 rounded-xl text-sm font-semibold transition-all ${
              !dirty || setMutation.isPending
                ? "bg-border-light text-muted cursor-not-allowed"
                : "bg-primary text-white shadow-md hover:shadow-lg"
            }`}
          >
            {setMutation.isPending ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Save size={14} />
            )}
            Save permissions
          </button>
        </section>
      </div>
    </div>
  );
}
