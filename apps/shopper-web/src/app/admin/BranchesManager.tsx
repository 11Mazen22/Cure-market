/**
 * BranchesManager — read-only network overview for pharmacies and branches.
 *
 * Data comes from the Prisma-managed `public."Branch"` and
 * `public."DeliveryZone"` tables (the same records checkout uses via
 * `resolve_delivery_zone`) plus branch assignments on `public.profiles` and
 * trailing order volume from `public.orders.branch_id`.
 *
 * Branch *writes* are intentionally not implemented here: branch records are
 * platform-managed (Prisma migrations / operations console). The design and
 * the branch-scoped inventory gap are documented in
 * `docs/BRANCH_AND_INVENTORY_ARCHITECTURE.md`.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowPathIcon } from "@heroicons/react/24/outline";
import { useLanguage } from "../../contexts/LanguageContext";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminMetricCard,
  AdminSectionCard,
  AdminTableSkeleton,
} from "./adminShared";
import { cn } from "../components/UI";
import { getSupabaseClient } from "../../lib/supabaseClient";

type BranchRow = {
  id: string;
  nameAr: string;
  nameEn: string;
  governorate: string;
  area: string;
  address: string | null;
  lat: number;
  lng: number;
  loadFactor: number | null;
  isActive: boolean;
  phone: string | null;
};

type ZoneRow = {
  id: string;
  branchId: string;
  name: string;
  baseFee: number;
  freeAboveSubtotal: number | null;
  surgeStartHour: number | null;
  surgeEndHour: number | null;
  surgeMultiplier: number | null;
};

type StaffRow = {
  id: string;
  full_name: string | null;
  role: string;
  branch_id: string | null;
};

interface BranchOverview {
  branch: BranchRow;
  zones: ZoneRow[];
  staff: StaffRow[];
  ordersLast30Days: number;
}

const ROLE_LABELS: Record<string, [string, string]> = {
  admin: ["مدير النظام", "Admin"],
  manager: ["مدير", "Manager"],
  pharmacist: ["صيدلي", "Pharmacist"],
  driver: ["سائق", "Driver"],
};

export default function BranchesManager() {
  const { lang } = useLanguage();
  const isArabic = lang === "ar";

  const [overview, setOverview] = useState<BranchOverview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const client = getSupabaseClient();

      const [branchesResult, zonesResult, staffResult] = await Promise.all([
        client
          .from("Branch")
          .select("id,nameAr,nameEn,governorate,area,address,lat,lng,loadFactor,isActive,phone")
          .order("nameEn", { ascending: true }),
        client
          .from("DeliveryZone")
          .select("id,branchId,name,baseFee,freeAboveSubtotal,surgeStartHour,surgeEndHour,surgeMultiplier"),
        client
          .from("profiles")
          .select("id,full_name,role,branch_id")
          .not("branch_id", "is", null),
      ]);

      if (branchesResult.error) throw new Error(branchesResult.error.message);
      if (zonesResult.error) throw new Error(zonesResult.error.message);
      if (staffResult.error) throw new Error(staffResult.error.message);

      const branches = (branchesResult.data ?? []) as unknown as BranchRow[];
      const zones = (zonesResult.data ?? []) as unknown as ZoneRow[];
      const staff = (staffResult.data ?? []) as unknown as StaffRow[];

      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const counts = await Promise.all(
        branches.map(async (branch) => {
          const { count, error: countError } = await client
            .from("orders")
            .select("id", { count: "exact", head: true })
            .eq("branch_id", branch.id)
            .gte("created_at", since);
          if (countError) return 0;
          return count ?? 0;
        }),
      );

      setOverview(
        branches.map((branch, index) => ({
          branch,
          zones: zones.filter((zone) => zone.branchId === branch.id),
          staff: staff.filter((member) => member.branch_id === branch.id),
          ordersLast30Days: counts[index] ?? 0,
        })),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the branch network.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const stats = useMemo(() => {
    const active = overview.filter((item) => item.branch.isActive).length;
    const zoneCount = overview.reduce((sum, item) => sum + item.zones.length, 0);
    const staffCount = overview.reduce((sum, item) => sum + item.staff.length, 0);
    return { total: overview.length, active, zoneCount, staffCount };
  }, [overview]);

  return (
    <div className="space-y-5">
      <AdminSectionCard
        eyebrow={isArabic ? "الشبكة" : "Network"}
        title={isArabic ? "الصيدليات والفروع" : "Pharmacies & branches"}
        description={isArabic
          ? "نظرة شاملة على الفروع ومناطق التوصيل والموظفين المرتبطين بها وحجم الطلبات الأخيرة. سجلات الفروع تُدار مركزياً (راجع وثيقة معمارية الفروع والمخزون)."
          : "An overview of branches, delivery zones, assigned staff, and recent order volume. Branch records are platform-managed (see the branch & inventory architecture doc)."}
        accent="sky"
        actions={
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
          >
            <ArrowPathIcon className="h-3.5 w-3.5" />
            {isArabic ? "تحديث" : "Refresh"}
          </button>
        }
      >
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <AdminMetricCard label={isArabic ? "إجمالي الفروع" : "Total branches"} value={String(stats.total)} tone="sky" />
            <AdminMetricCard label={isArabic ? "فروع نشطة" : "Active branches"} value={String(stats.active)} tone="teal" />
            <AdminMetricCard label={isArabic ? "مناطق التوصيل" : "Delivery zones"} value={String(stats.zoneCount)} tone="violet" />
            <AdminMetricCard label={isArabic ? "الموظفون المرتبطون" : "Assigned staff"} value={String(stats.staffCount)} tone="amber" />
          </div>

          {error ? <AdminErrorBanner message={error} /> : null}
          {loading ? <AdminTableSkeleton rows={4} /> : null}

          {!loading && !error && overview.length === 0 ? (
            <AdminEmptyState
              title={isArabic ? "لا توجد فروع مسجّلة" : "No branches registered"}
              description={isArabic
                ? "تأكد من تهيئة جدول الفروع في قاعدة البيانات."
                : "Check that the branches table is seeded in the database."}
            />
          ) : null}

          {!loading && overview.length > 0 ? (
            <div className="grid gap-4 xl:grid-cols-2">
              {overview.map(({ branch, zones, staff, ordersLast30Days }) => (
                <div key={branch.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-black text-slate-900" dir="auto">
                        {isArabic ? branch.nameAr : branch.nameEn}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500" dir="auto">
                        {branch.area} · {branch.governorate}
                      </p>
                    </div>
                    <span className={cn(
                      "rounded-full border px-2.5 py-1 text-[11px] font-bold",
                      branch.isActive
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-slate-200 bg-slate-100 text-slate-500",
                    )}>
                      {branch.isActive ? (isArabic ? "نشط" : "Active") : (isArabic ? "متوقف" : "Inactive")}
                    </span>
                  </div>

                  {branch.address ? (
                    <p className="mt-2 text-xs text-slate-600" dir="auto">{branch.address}</p>
                  ) : null}
                  <p className="mt-1 text-[11px] text-slate-400" dir="ltr">
                    {branch.lat.toFixed(5)}, {branch.lng.toFixed(5)}
                    {branch.phone ? ` · ${branch.phone}` : ""}
                    {typeof branch.loadFactor === "number" ? ` · load ×${branch.loadFactor.toFixed(1)}` : ""}
                  </p>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-2">
                      <p className="text-[10px] font-black uppercase tracking-wide text-slate-400">
                        {isArabic ? "طلبات ٣٠ يوماً" : "Orders · 30d"}
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-slate-800">{ordersLast30Days}</p>
                    </div>
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-2">
                      <p className="text-[10px] font-black uppercase tracking-wide text-slate-400">
                        {isArabic ? "الموظفون" : "Staff"}
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-slate-800">{staff.length}</p>
                    </div>
                  </div>

                  {zones.length > 0 ? (
                    <div className="mt-3">
                      <p className="text-[10px] font-black uppercase tracking-wide text-slate-400">
                        {isArabic ? "مناطق التوصيل" : "Delivery zones"}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {zones.map((zone) => (
                          <span key={zone.id} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600">
                            {zone.name} · {zone.baseFee}
                            {zone.freeAboveSubtotal ? ` · ${isArabic ? "مجاناً فوق" : "free >"} ${zone.freeAboveSubtotal}` : ""}
                            {zone.surgeMultiplier && zone.surgeStartHour != null && zone.surgeEndHour != null
                              ? ` · ×${zone.surgeMultiplier} (${zone.surgeStartHour}–${zone.surgeEndHour})`
                              : ""}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {staff.length > 0 ? (
                    <div className="mt-3">
                      <p className="text-[10px] font-black uppercase tracking-wide text-slate-400">
                        {isArabic ? "الموظفون المرتبطون" : "Assigned staff"}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {staff.slice(0, 8).map((member) => (
                          <span key={member.id} className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600" dir="auto">
                            {member.full_name || "—"} · {(ROLE_LABELS[member.role] ?? [member.role, member.role] as [string, string])[isArabic ? 0 : 1]}
                          </span>
                        ))}
                        {staff.length > 8 ? (
                          <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-400">
                            +{staff.length - 8}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          <p className="rounded-xl border border-sky-100 bg-sky-50/70 p-3 text-xs leading-6 text-slate-600">
            {isArabic
              ? "ملاحظة: تعديل بيانات الفروع (إضافة/إيقاف/مناطق) يتم مركزياً من قِبل مالك المنصة حالياً، وينتقل إلى وحدة تحكم مخصّصة بعد اكتمال نموذج المخزون المرتبط بالفرع (المسار الموثّق في BRANCH_AND_INVENTORY_ARCHITECTURE.md)."
              : "Note: branch record changes (create, deactivate, zones) are currently performed centrally by the platform owner and will move into a dedicated console once the branch-scoped inventory model lands (path documented in BRANCH_AND_INVENTORY_ARCHITECTURE.md)."}
          </p>
        </div>
      </AdminSectionCard>
    </div>
  );
}
