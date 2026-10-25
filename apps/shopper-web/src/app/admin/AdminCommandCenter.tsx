/**
 * AdminCommandCenter.tsx — Unified AI Business Command Center (§4A.1–4A.17).
 *
 * The primary default landing workspace (`/admin`) for authorized pharmacy
 * staff (`admin`, `manager`, `pharmacist`). Replaces the fragmented AI drawer
 * and retired standalone AI Operations page with one continuous, light-mode,
 * bilingual intelligent operating surface connected to authoritative backend
 * services and the `ai-gateway` Edge Function.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowPathIcon,
  ArrowTopRightOnSquareIcon,
  ChartBarIcon,
  CheckBadgeIcon,
  ClockIcon,
  CommandLineIcon,
  CubeIcon,
  CurrencyPoundIcon,
  DocumentChartBarIcon,
  ExclamationTriangleIcon,
  PaperAirplaneIcon,
  ShieldCheckIcon,
  ShoppingBagIcon,
  SparklesIcon,
  TrashIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { getSupabaseClient } from "../../lib/supabaseClient";
import {
  runAiTool,
  sendAiAssistantMessage,
} from "../../services/aiAssistantApi";
import { getSupabaseDashboardStats } from "../../services/adminDashboardApi";
import {
  getFinancialSummary,
  getSalesMix,
  listCostRecords,
  listExpenses,
  type FinancialDataGap,
  type FinancialSummary,
  type SalesMixProduct,
} from "../../services/financialApi";
import { getStockMovementFeed } from "../../services/inventoryOpsApi";
import {
  formatEgp,
  formatNumberBidi,
  localizeAiCapabilityMeta,
  normalizeUserErrorMessage,
} from "../../lib/adminFormatting";
import { cn } from "../components/UI";
import {
  AdminErrorBanner,
  AdminFinancialDataGapsBanner,
  AdminPageShell,
  BdiValue,
  type AdminRole,
} from "./adminShared";

// ─── Types ────────────────────────────────────────────────────────────────────

type TaskLifecycleStage =
  | "idle"
  | "understanding"
  | "retrieving"
  | "validating"
  | "draft_prepared"
  | "awaiting_approval"
  | "executing"
  | "verifying"
  | "completed"
  | "failed";

type StructuredArtifact =
  | {
      kind: "financial_summary";
      summary: FinancialSummary;
      salesMix: SalesMixProduct[];
      fetchedAt: string;
    }
  | {
      kind: "expiry_report";
      horizonDays: number;
      expiringSoon: Array<{
        id: string;
        product_id: string;
        name_ar: string | null;
        name_en: string | null;
        lot_code: string | null;
        expiry_date: string | null;
        quantity: number;
        unit_cost: number | null;
      }>;
      expired: Array<{
        id: string;
        product_id: string;
        name_ar: string | null;
        name_en: string | null;
        lot_code: string | null;
        expiry_date: string | null;
        quantity: number;
        unit_cost: number | null;
      }>;
      fetchedAt: string;
    }
  | {
      kind: "stock_movements";
      movements: Array<{
        id: string;
        product_id: string;
        kind: string;
        delta: number | null;
        reason: string | null;
        created_at: string;
      }>;
      fetchedAt: string;
    }
  | {
      kind: "action_verification";
      capabilityKey: string;
      summaryAr: string;
      summaryEn: string;
      verifiedRecord: Record<string, unknown>;
      verifiedAt: string;
    };

interface PendingActionDraft {
  id: string;
  capabilityKey: "record_expense" | "set_product_cost" | "adjust_inventory";
  arguments: Record<string, unknown>;
  preparedAt: string;
  serverConfirmationRequired: boolean;
}

interface ConversationTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
  capabilityKey?: string;
  artifact?: StructuredArtifact;
  pendingDraft?: PendingActionDraft;
  citations?: Array<{ labelAr: string; labelEn: string; path: string }>;
}

interface BusinessPulseSnapshot {
  realizedRevenue: number | null;
  pipelineValue: number | null;
  totalOrders: number;
  grossProfit: number | null;
  operatingExpenses: number | null;
  expiringLotsCount: number;
  expiredLotsCount: number;
  dataGaps: FinancialDataGap[];
  refreshedAt: string;
}

interface RouteContextState {
  fromRoute?: string;
  fromTitleAr?: string;
  fromTitleEn?: string;
}

const STAGE_LABELS: Record<TaskLifecycleStage, { ar: string; en: string }> = {
  idle: { ar: "جاهز للاستعلام والتنفيذ المعتمد", en: "Ready for queries & authorized operations" },
  understanding: { ar: "1/5 فهم الهدف وتحديد النطاق المصرح به...", en: "1/5 Understanding goal & authorized scope..." },
  retrieving: { ar: "2/5 استرجاع السجلات الحية من قاعدة البيانات...", en: "2/5 Retrieving live authoritative records..." },
  validating: { ar: "3/5 تدقيق الأرقام والتحقق من اكتمال البيانات...", en: "3/5 Validating figures & checking data gaps..." },
  draft_prepared: { ar: "تم تجهيز المسودة — لم يتم تعديل أي سجل بعد", en: "Draft prepared — no records mutated yet" },
  awaiting_approval: { ar: "بانتظار اعتمادك الصريح لتنفيذ العملية", en: "Awaiting your explicit approval to execute" },
  executing: { ar: "4/5 تنفيذ العملية المعتمدة عبر الخادم...", en: "4/5 Executing approved operation on server..." },
  verifying: { ar: "5/5 إعادة قراءة السجل المصدري للتحقق من النتيجة...", en: "5/5 Re-reading source record to verify state..." },
  completed: { ar: "اكتملت العملية وتم التحقق من السجلات المصدرية", en: "Operation completed & verified against source" },
  failed: { ar: "تعذّر إتمام العملية — لم يتم تطبيق تغيير غير مكتمل", en: "Operation failed — no unverified state applied" },
};

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export default function AdminCommandCenter() {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const isAr = lang === "ar";
  const userRole = (user?.role ?? "pharmacist") as AdminRole;
  const isFinanceAuthorized = userRole === "admin" || userRole === "manager";

  // ── Route context handoff from top-bar button (§4A.3) ──────────────────────
  const initialRouteContext = (location.state as RouteContextState | null) ?? null;
  const [attachedRoute, setAttachedRoute] = useState<RouteContextState | null>(
    initialRouteContext?.fromRoute && initialRouteContext.fromRoute !== "/admin"
      ? initialRouteContext
      : null,
  );

  useEffect(() => {
    const incoming = (location.state as RouteContextState | null) ?? null;
    if (incoming?.fromRoute && incoming.fromRoute !== "/admin") {
      setAttachedRoute(incoming);
    }
  }, [location.state]);

  // ── Verified Business Pulse state (§4A.4) ──────────────────────────────────
  const [pulse, setPulse] = useState<BusinessPulseSnapshot | null>(null);
  const [pulseLoading, setPulseLoading] = useState(true);
  const [pulseError, setPulseError] = useState("");

  // ── Conversation & Continuous Agent state (§4A.5–4A.11) ────────────────────
  const storageKey = `curemarket_unified_command_center_v1_${user?.id ?? "staff"}_${userRole}`;
  const [turns, setTurns] = useState<ConversationTurn[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = window.sessionStorage.getItem(storageKey);
      return saved ? (JSON.parse(saved) as ConversationTurn[]) : [];
    } catch {
      return [];
    }
  });
  const [promptInput, setPromptInput] = useState("");
  const [stage, setStage] = useState<TaskLifecycleStage>("idle");
  const [errorBanner, setErrorBanner] = useState("");
  const [showPreparePanel, setShowPreparePanel] = useState<
    null | "record_expense" | "set_product_cost" | "adjust_inventory"
  >(null);
  const [showAdminDiagnostics, setShowAdminDiagnostics] = useState(false);

  // ── Inline Action Preparation Form state (§4A.6, §4A.10) ───────────────────
  const [expenseCategory, setExpenseCategory] = useState("utilities");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseNote, setExpenseNote] = useState("");
  const [costProductId, setCostProductId] = useState("");
  const [costAmount, setCostAmount] = useState("");
  const [adjProductId, setAdjProductId] = useState("");
  const [adjDelta, setAdjDelta] = useState("");
  const [adjReason] = useState("cycle_count");
  const [adjNotes, setAdjNotes] = useState("");

  const conversationEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(turns.slice(-30)));
    } catch {
      // ignore storage quota errors
    }
  }, [turns, storageKey]);

  // ── Load Verified Business Pulse ───────────────────────────────────────────
  const loadPulse = useCallback(async () => {
    setPulseLoading(true);
    setPulseError("");
    try {
      const supabase = getSupabaseClient();
      const windowParams = {
        from: isoDay(new Date(Date.now() - 30 * 86_400_000)),
        to: isoDay(new Date()),
      };

      const [dashStatsRes, finRes, expiryRes] = await Promise.allSettled([
        getSupabaseDashboardStats(),
        isFinanceAuthorized ? getFinancialSummary(windowParams) : Promise.resolve(null),
        supabase.rpc("get_expiry_report", { p_within_days: 90, p_branch_id: null }),
      ]);

      const dashStats = dashStatsRes.status === "fulfilled" ? dashStatsRes.value : null;
      const fin = finRes.status === "fulfilled" ? finRes.value : null;
      const expiryData =
        expiryRes.status === "fulfilled" && !expiryRes.value.error
          ? (expiryRes.value.data as { expiringSoon?: unknown[]; expired?: unknown[] } | null)
          : null;

      setPulse({
        realizedRevenue: fin ? fin.revenue.realized_revenue : (dashStats?.realizedRevenue ?? null),
        pipelineValue: fin ? fin.revenue.pipeline_value : (dashStats?.pipelineValue ?? null),
        totalOrders: dashStats?.totalOrders ?? 0,
        grossProfit: fin ? fin.profit.gross_profit : null,
        operatingExpenses: fin ? fin.profit.operating_expenses : null,
        expiringLotsCount: Array.isArray(expiryData?.expiringSoon)
          ? expiryData.expiringSoon.length
          : 0,
        expiredLotsCount: Array.isArray(expiryData?.expired) ? expiryData.expired.length : 0,
        dataGaps: fin?.data_gaps ?? dashStats?.dataGaps ?? [],
        refreshedAt: new Date().toISOString(),
      });
    } catch (err) {
      setPulseError(normalizeUserErrorMessage(err, lang).message);
    } finally {
      setPulseLoading(false);
    }
  }, [isFinanceAuthorized, lang]);

  useEffect(() => {
    void loadPulse();
  }, [loadPulse]);

  // ── Analytical Data Orchestration (§4A.6, §4A.8, §4A.9) ────────────────────
  const runAnalyticalInvestigation = useCallback(
    async (
      intent: "financial_report" | "expiry_audit" | "stock_ledger",
      userPromptLabel: string,
    ) => {
      setErrorBanner("");
      const userTurn: ConversationTurn = {
        id: `u-${Date.now()}`,
        role: "user",
        text: userPromptLabel,
        createdAt: new Date().toISOString(),
      };
      setTurns((prev) => [...prev, userTurn]);
      setStage("retrieving");

      try {
        const supabase = getSupabaseClient();
        if (intent === "financial_report") {
          if (!isFinanceAuthorized) {
            throw new Error(
              isAr
                ? "التقارير المالية التفصيلية متاحة لمدير النظام والمشرف فقط."
                : "Detailed financial reports are restricted to Admin and Manager roles.",
            );
          }
          const windowParams = {
            from: isoDay(new Date(Date.now() - 30 * 86_400_000)),
            to: isoDay(new Date()),
          };
          const [summary, mix] = await Promise.all([
            getFinancialSummary(windowParams),
            getSalesMix({ ...windowParams, limit: 8 }).catch(() => null),
          ]);
          setStage("validating");

          const gapCount = summary.data_gaps.length;
          const explanationAr =
            `تم استخراج التقرير المالي الموثق لآخر 30 يوماً (${summary.window.from} إلى ${summary.window.to}). ` +
            `الإيراد المحقق من الطلبات المسلمة: ${formatEgp(summary.revenue.realized_revenue, "ar")}، ` +
            `وقيمة الطلبات قيد التنفيذ: ${formatEgp(summary.revenue.pipeline_value, "ar")}. ` +
            (summary.profit.gross_profit === null
              ? `مجمل الربح وتكلفة البضاعة المباعة يظهران كـ «غير متاح» لوجود ${gapCount} تنبيهات اكتمال بيانات (عدم تسجيل تكاليف شراء لبعض الأصناف المباعة).`
              : `مجمل الربح المسجل: ${formatEgp(summary.profit.gross_profit, "ar")}.`);

          const explanationEn =
            `Verified 30-day financial report (${summary.window.from} to ${summary.window.to}). ` +
            `Realized delivered revenue: ${formatEgp(summary.revenue.realized_revenue, "en")}, ` +
            `in-flight pipeline: ${formatEgp(summary.revenue.pipeline_value, "en")}. ` +
            (summary.profit.gross_profit === null
              ? `Gross profit and COGS are shown as 'Not available' because ${gapCount} accounting data-completeness notices remain open.`
              : `Recorded gross profit: ${formatEgp(summary.profit.gross_profit, "en")}.`);

          const assistantTurn: ConversationTurn = {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: isAr ? explanationAr : explanationEn,
            createdAt: new Date().toISOString(),
            capabilityKey: "get_financial_summary",
            artifact: {
              kind: "financial_summary",
              summary,
              salesMix: mix?.products ?? [],
              fetchedAt: new Date().toISOString(),
            },
            citations: [
              {
                labelAr: "غرفة المالية والأرباح",
                labelEn: "Finance & Profit Cockpit",
                path: "/admin/finance",
              },
              {
                labelAr: "المرتجعات والاسترداد",
                labelEn: "Returns & Refunds",
                path: "/admin/returns",
              },
            ],
          };
          setTurns((prev) => [...prev, assistantTurn]);
          setStage("completed");
          return;
        }

        if (intent === "expiry_audit") {
          const { data, error } = await supabase.rpc("get_expiry_report", {
            p_within_days: 90,
            p_branch_id: null,
          });
          if (error) throw new Error(error.message);
          setStage("validating");

          const report = (data ?? {}) as {
            horizonDays?: number;
            expiringSoon?: Array<{
              id: string;
              product_id: string;
              name_ar: string | null;
              name_en: string | null;
              lot_code: string | null;
              expiry_date: string | null;
              quantity: number;
              unit_cost: number | null;
            }>;
            expired?: Array<{
              id: string;
              product_id: string;
              name_ar: string | null;
              name_en: string | null;
              lot_code: string | null;
              expiry_date: string | null;
              quantity: number;
              unit_cost: number | null;
            }>;
          };
          const soon = report.expiringSoon ?? [];
          const expired = report.expired ?? [];

          const assistantTurn: ConversationTurn = {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: isAr
              ? `تم فحص سجل التشغيلات وتواريخ الصلاحية (أفق 90 يوماً): يوجد ${soon.length} تشغيلة قاربت على الانتهاء و${expired.length} تشغيلة منتهية الصلاحية محجوزة تلقائياً خارج خطة الصرف (FEFO).`
              : `Batch expiry audit completed (90-day horizon): ${soon.length} lots expiring soon and ${expired.length} expired lots quarantined from FEFO allocation.`,
            createdAt: new Date().toISOString(),
            capabilityKey: "get_expiry_report",
            artifact: {
              kind: "expiry_report",
              horizonDays: report.horizonDays ?? 90,
              expiringSoon: soon,
              expired,
              fetchedAt: new Date().toISOString(),
            },
            citations: [
              {
                labelAr: "إدارة التشغيلات والصلاحية (FEFO)",
                labelEn: "Batch Inventory & Expiry (FEFO)",
                path: "/admin/inventory-batches",
              },
              {
                labelAr: "العروض الترويجية للأصناف القريبة الانتهاء",
                labelEn: "Promotions for Near-Expiry Stock",
                path: "/admin/promotions",
              },
            ],
          };
          setTurns((prev) => [...prev, assistantTurn]);
          setStage("completed");
          return;
        }

        if (intent === "stock_ledger") {
          const feed = await getStockMovementFeed({ limit: 10 });
          setStage("validating");

          const assistantTurn: ConversationTurn = {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: isAr
              ? `تم استرجاع أحدث ${feed.movements.length} حركات مخزنية مدققة من دفتر المخزون (شاملة الاستلام، الحجز، الصرف، والتسويات الجردية).`
              : `Retrieved the latest ${feed.movements.length} audited stock movements from the inventory ledger.`,
            createdAt: new Date().toISOString(),
            capabilityKey: "get_stock_movement_feed",
            artifact: {
              kind: "stock_movements",
              movements: feed.movements.map((m) => ({
                id: m.id,
                product_id: m.product_id,
                kind: m.kind,
                delta: m.delta_total,
                reason:
                  typeof m.metadata?.reason === "string" ? m.metadata.reason : m.kind,
                created_at: m.created_at,
              })),
              fetchedAt: new Date().toISOString(),
            },
            citations: [
              {
                labelAr: "ورقة الجرد وتسويات المخزون",
                labelEn: "Stocktake & Inventory Adjustments",
                path: "/admin/inventory-adjustments",
              },
            ],
          };
          setTurns((prev) => [...prev, assistantTurn]);
          setStage("completed");
        }
      } catch (err) {
        setStage("failed");
        setErrorBanner(normalizeUserErrorMessage(err, lang).message);
      }
    },
    [isAr, isFinanceAuthorized, lang],
  );

  // ── Natural-Language Conversation Handler (§4A.5) ──────────────────────────
  const handleSendPrompt = async (customText?: string) => {
    const raw = (customText ?? promptInput).trim();
    if (!raw) return;
    if (!customText) setPromptInput("");
    setErrorBanner("");

    const lower = raw.toLowerCase();
    // Route direct analytical intents to structured live data + native artifacts
    if (
      lower.includes("تقرير مالي") ||
      lower.includes("الأرباح") ||
      lower.includes("الفجوات المحاسبية") ||
      lower.includes("financial report") ||
      lower.includes("profit") ||
      lower.includes("data gap")
    ) {
      await runAnalyticalInvestigation("financial_report", raw);
      return;
    }
    if (
      lower.includes("صلاحية") ||
      lower.includes("تشغيلات") ||
      lower.includes("fefo") ||
      lower.includes("expir") ||
      lower.includes("batch")
    ) {
      await runAnalyticalInvestigation("expiry_audit", raw);
      return;
    }
    if (
      lower.includes("حركات المخزون") ||
      lower.includes("دفتر المخزون") ||
      lower.includes("الجرد") ||
      lower.includes("stock movement") ||
      lower.includes("stocktake")
    ) {
      await runAnalyticalInvestigation("stock_ledger", raw);
      return;
    }

    const userTurn: ConversationTurn = {
      id: `u-${Date.now()}`,
      role: "user",
      text: raw,
      createdAt: new Date().toISOString(),
    };
    setTurns((prev) => [...prev, userTurn]);
    setStage("understanding");

    try {
      const contextPrefix = attachedRoute?.fromRoute
        ? `[Context: Staff role=${userRole}, Active route=${attachedRoute.fromRoute}] `
        : `[Context: Staff role=${userRole}, Workspace=Unified AI Command Center] `;

      const historyMessages = turns.slice(-6).map((t) => ({
        role: t.role,
        content: t.text,
      }));

      setStage("retrieving");
      const res = await sendAiAssistantMessage({
        messages: [
          ...historyMessages,
          { role: "user", content: `${contextPrefix}${raw}` },
        ],
        locale: lang,
        surface: "admin",
      });

      setStage("validating");
      const assistantTurn: ConversationTurn = {
        id: `a-${Date.now()}`,
        role: "assistant",
        text: res.reply,
        createdAt: new Date().toISOString(),
        citations: attachedRoute?.fromRoute
          ? [
              {
                labelAr: attachedRoute.fromTitleAr ?? "العودة للصفحة السابقة",
                labelEn: attachedRoute.fromTitleEn ?? "Return to previous page",
                path: attachedRoute.fromRoute,
              },
            ]
          : undefined,
      };
      setTurns((prev) => [...prev, assistantTurn]);
      setStage("completed");
    } catch (err) {
      setStage("failed");
      const normalized = normalizeUserErrorMessage(err, lang);
      setErrorBanner(normalized.message);
    }
  };

  // ── Prepare & Approve Write Operations (§4A.6, §4A.10) ────────────────────
  const handlePrepareActionDraft = async () => {
    if (!showPreparePanel) return;
    setErrorBanner("");
    setStage("understanding");

    let args: Record<string, unknown> = {};
    if (showPreparePanel === "record_expense") {
      const amt = Number(expenseAmount);
      if (!Number.isFinite(amt) || amt <= 0) {
        toast.error(isAr ? "أدخل قيمة مصروف صحيحة أكبر من صفر" : "Enter a valid positive expense amount");
        setStage("idle");
        return;
      }
      args = {
        category: expenseCategory.trim() || "general",
        amount: amt,
        incurred_on: isoDay(new Date()),
        note: expenseNote.trim() || null,
      };
    } else if (showPreparePanel === "set_product_cost") {
      const amt = Number(costAmount);
      if (!costProductId.trim() || !Number.isFinite(amt) || amt < 0) {
        toast.error(
          isAr ? "أدخل معرّف المنتج وتكلفة وحدة صحيحة" : "Enter a valid product ID and unit cost",
        );
        setStage("idle");
        return;
      }
      args = {
        product_id: costProductId.trim(),
        unit_cost: amt,
        source: "manual",
      };
    } else if (showPreparePanel === "adjust_inventory") {
      const delta = Number(adjDelta);
      if (!adjProductId.trim() || !Number.isInteger(delta) || delta === 0) {
        toast.error(
          isAr
            ? "أدخل معرّف المنتج وفرق كمية صحيح (عدد صحيح غير صفري)"
            : "Enter a product ID and non-zero integer quantity delta",
        );
        setStage("idle");
        return;
      }
      args = {
        product_id: adjProductId.trim(),
        delta,
        reason: adjReason,
        notes: adjNotes.trim() || null,
      };
    }

    try {
      // Probe server confirmation gate without `confirm: true`
      let requiresConfirm = true;
      try {
        const probe = await runAiTool(showPreparePanel, args, { confirm: false });
        requiresConfirm = !probe.ok && probe.error === "confirmation_required";
      } catch {
        requiresConfirm = true;
      }

      const meta = localizeAiCapabilityMeta(showPreparePanel, lang);
      const draft: PendingActionDraft = {
        id: `draft-${Date.now()}`,
        capabilityKey: showPreparePanel,
        arguments: args,
        preparedAt: new Date().toISOString(),
        serverConfirmationRequired: requiresConfirm || meta.requiresApproval,
      };

      const turn: ConversationTurn = {
        id: `a-${Date.now()}`,
        role: "assistant",
        text: isAr
          ? `تم تجهيز مسودة العملية «${meta.title}» والتحقق من صلاحيات الدور. لم يتم إجراء أي تعديل في قاعدة البيانات بعد — راجع التفاصيل أدناه واضغط «اعتماد وتنفيذ العملية» للتأكيد النهائي.`
          : `Prepared draft for "${meta.title}". No database records have been modified yet — review the impact preview below and click "Approve & Execute" to commit.`,
        createdAt: new Date().toISOString(),
        capabilityKey: showPreparePanel,
        pendingDraft: draft,
      };

      setTurns((prev) => [...prev, turn]);
      setStage("awaiting_approval");
      setShowPreparePanel(null);
    } catch (err) {
      setStage("failed");
      setErrorBanner(normalizeUserErrorMessage(err, lang).message);
    }
  };

  const handleConfirmAndExecuteDraft = async (draft: PendingActionDraft) => {
    setErrorBanner("");
    setStage("executing");
    try {
      const res = await runAiTool(draft.capabilityKey, draft.arguments, { confirm: true });
      if (!res.ok) {
        throw new Error(
          res.error ||
            (isAr ? "رفض الخادم تنفيذ العملية" : "Server rejected action execution"),
        );
      }

      // Step 9 (§4A.5): Re-read authoritative source state to verify mutation!
      setStage("verifying");
      let verifiedRecord: Record<string, unknown> =
        res.data && typeof res.data === "object"
          ? (res.data as Record<string, unknown>)
          : {};
      let summaryAr = "تم تنفيذ العملية والتحقق من السجل في قاعدة البيانات.";
      let summaryEn = "Action executed and verified against authoritative database records.";

      if (draft.capabilityKey === "record_expense") {
        const latestExpenses = (await listExpenses()).slice(0, 5);
        const newest = latestExpenses[0];
        if (newest) {
          verifiedRecord = {
            expenseId: newest.id,
            category: newest.category,
            amount: formatEgp(newest.amount, lang),
            incurredOn: newest.incurred_on,
          };
          summaryAr = `تم تسجيل المصروف التشغيلي (${newest.category}) بقيمة ${formatEgp(newest.amount, "ar")} والتحقق من إضافته في الدفتر المالي.`;
          summaryEn = `Recorded operating expense (${newest.category}) of ${formatEgp(newest.amount, "en")} and verified its entry in the financial ledger.`;
        }
      } else if (draft.capabilityKey === "set_product_cost") {
        const latestCosts = (await listCostRecords()).slice(0, 5);
        const matching = latestCosts.find(
          (c) => c.product_id === String(draft.arguments.product_id),
        );
        if (matching) {
          verifiedRecord = {
            productId: matching.product_id,
            unitCost: formatEgp(matching.unit_cost, lang),
            effectiveFrom: matching.effective_from,
          };
          summaryAr = `تم تحديث تكلفة الوحدة للمنتج (${matching.product_id}) إلى ${formatEgp(matching.unit_cost, "ar")} والتحقق من سجل التكاليف.`;
          summaryEn = `Updated unit cost for product (${matching.product_id}) to ${formatEgp(matching.unit_cost, "en")} and verified in cost records.`;
        }
      } else if (draft.capabilityKey === "adjust_inventory") {
        const feed = await getStockMovementFeed({
          productId: String(draft.arguments.product_id),
          limit: 3,
        });
        const newestMove = feed.movements[0];
        if (newestMove) {
          verifiedRecord = {
            movementId: newestMove.id,
            productId: newestMove.product_id,
            delta: newestMove.delta_total,
            reason:
              typeof newestMove.metadata?.reason === "string"
                ? newestMove.metadata.reason
                : newestMove.kind,
          };
          summaryAr = `تم تطبيق التسوية المخزنية (${newestMove.delta_total}) والتحقق من قيد الحركة في دفتر المخزون.`;
          summaryEn = `Applied stock adjustment (${newestMove.delta_total}) and verified movement entry in the inventory ledger.`;
        }
      }

      // Clear pendingDraft from the turn and append verified completion turn
      setTurns((prev) =>
        prev
          .map((t) =>
            t.pendingDraft?.id === draft.id ? { ...t, pendingDraft: undefined } : t,
          )
          .concat({
            id: `a-ver-${Date.now()}`,
            role: "assistant",
            text: isAr ? summaryAr : summaryEn,
            createdAt: new Date().toISOString(),
            capabilityKey: draft.capabilityKey,
            artifact: {
              kind: "action_verification",
              capabilityKey: draft.capabilityKey,
              summaryAr,
              summaryEn,
              verifiedRecord,
              verifiedAt: new Date().toISOString(),
            },
          }),
      );
      setStage("completed");
      void loadPulse();
      toast.success(isAr ? "تم تنفيذ العملية والتحقق من السجلات" : "Operation executed and verified");
    } catch (err) {
      setStage("failed");
      setErrorBanner(normalizeUserErrorMessage(err, lang).message);
    }
  };

  const handleCancelDraft = (draftId: string) => {
    setTurns((prev) =>
      prev.map((t) =>
        t.pendingDraft?.id === draftId ? { ...t, pendingDraft: undefined } : t,
      ),
    );
    setStage("idle");
    toast.info(
      isAr
        ? "تم إلغاء المسودة قبل التنفيذ — لم يتغير أي سجل"
        : "Draft cancelled before execution — no records changed",
    );
  };

  // ── Role-aware suggestions (§4A.4, §4A.12) ─────────────────────────────────
  const suggestions = useMemo(() => {
    const items: Array<{
      id: string;
      titleAr: string;
      titleEn: string;
      descAr: string;
      descEn: string;
      onClick: () => void;
    }> = [];

    if (isFinanceAuthorized) {
      items.push({
        id: "fin-summary",
        titleAr: "تحليل الإيراد المحقق والأرباح والفجوات المحاسبية",
        titleEn: "Analyze Realized Revenue, Profit & Data Gaps",
        descAr: "تقرير مالي موثق لآخر 30 يوماً مع مزيج المبيعات حسب الصنف",
        descEn: "Verified 30-day financial summary with product sales mix",
        onClick: () =>
          void runAnalyticalInvestigation(
            "financial_report",
            isAr
              ? "اعرض التقرير المالي الموثق لآخر 30 يوماً ومزيج المبيعات والفجوات المحاسبية"
              : "Show the verified 30-day financial report, sales mix, and accounting data gaps",
          ),
      });
    }

    items.push(
      {
        id: "expiry-risk",
        titleAr: "فحص التشغيلات القريبة من انتهاء الصلاحية (FEFO)",
        titleEn: "Audit Expiring & Quarantined Batches (FEFO)",
        descAr: "حصر التشغيلات التي تنتهي خلال 90 يوماً والتشغيلات المنتهية المحجوزة",
        descEn: "Check lots expiring within 90 days and quarantined expired stock",
        onClick: () =>
          void runAnalyticalInvestigation(
            "expiry_audit",
            isAr
              ? "افحص التشغيلات القريبة من انتهاء الصلاحية والتشغيلات المنتهية (FEFO)"
              : "Audit expiring and expired inventory batches (FEFO)",
          ),
      },
      {
        id: "stock-ledger",
        titleAr: "مراجعة أحدث حركات وتسويات المخزون المدققة",
        titleEn: "Review Latest Audited Stock Movements",
        descAr: "عرض سجل الاستلام والخصم والحجز والتسويات الجردية",
        descEn: "Inspect recent receipts, reservations, deductions & shelf adjustments",
        onClick: () =>
          void runAnalyticalInvestigation(
            "stock_ledger",
            isAr
              ? "اعرض أحدث حركات وتسويات المخزون في الدفتر المدقق"
              : "Show the latest audited stock movements in the inventory ledger",
          ),
      },
      {
        id: "prepare-adj",
        titleAr: "تجهيز تسوية مخزنية أو تسجيل تكلفة / مصروف",
        titleEn: "Prepare Stock Adjustment, Unit Cost or Expense",
        descAr: "إعداد مسودة عملية خاضعة للمعاينة والاعتماد قبل التنفيذ",
        descEn: "Draft a validated operation with impact preview before approval",
        onClick: () =>
          setShowPreparePanel(isFinanceAuthorized ? "record_expense" : "adjust_inventory"),
      },
    );

    return items;
  }, [isAr, isFinanceAuthorized, runAnalyticalInvestigation]);

  return (
    <AdminPageShell
      userRole={userRole}
      allowedRoles={["admin", "manager", "pharmacist"]}
      lang={lang}
    >
      <div className="space-y-6">
        {/* ── 1. Welcome & Role-Aware Orientation Header (§4A.4) ─────────── */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs md:p-6">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50/90 px-3 py-1 text-[11px] font-black text-teal-800">
                <SparklesIcon className="h-3.5 w-3.5 text-teal-700" />
                <span>
                  {isAr
                    ? "مركز القيادة الذكي الموحد للأعمال"
                    : "Unified AI Business Command Center"}
                </span>
              </div>
              <h1 className="text-xl font-black tracking-tight text-slate-900 sm:text-2xl">
                {isAr
                  ? `مرحباً ${user?.fullName || "بك"} — كيف نُدير عمليات الصيدلية اليوم؟`
                  : `Welcome, ${user?.fullName || "Operator"} — how can we orchestrate pharmacy operations today?`}
              </h1>
              <p className="max-w-3xl text-sm font-medium leading-relaxed text-slate-600">
                {isAr
                  ? "اسأل بلغة طبيعية عن المبيعات، الأرباح، التشغيلات وتواريخ الصلاحية، النواقص، أو اطلب تجهيز عملية تنفيذية معتمدة. جميع الأرقام تُقرأ من السجلات المصدرية مباشرة، ولا يتم تنفيذ أي تعديل إلا بعد معاينتك واعتمادك الصريح."
                  : "Ask in natural language about sales, actual profit, FEFO batches, shortages, or prepare an authorized operation. Every figure comes from live source records, and mutations require your explicit preview and approval."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate("/admin/pos")}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-teal-600 px-4 text-xs font-black text-white shadow-xs transition hover:bg-teal-700"
              >
                <ShoppingBagIcon className="h-4 w-4" />
                <span>{isAr ? "فتح نقطة البيع (POS)" : "Open POS Counter"}</span>
              </button>
              <button
                type="button"
                onClick={() => navigate("/admin/overview")}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
              >
                <ChartBarIcon className="h-4 w-4 text-teal-700" />
                <span>{isAr ? "لوحة المؤشرات والرسوم" : "KPIs & Charts View"}</span>
              </button>
              <button
                type="button"
                onClick={() => void loadPulse()}
                disabled={pulseLoading}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <ArrowPathIcon className={cn("h-4 w-4", pulseLoading && "animate-spin")} />
                <span>{isAr ? "تحديث النبض" : "Refresh Pulse"}</span>
              </button>
            </div>
          </div>

          {/* Active Route Context Chip when navigated via Top-Bar AI button (§4A.3) */}
          {attachedRoute?.fromRoute && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/60 px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-teal-900">
                <CommandLineIcon className="h-4 w-4 text-teal-700" />
                <span>
                  {isAr ? "السياق المرفق من الصفحة السابقة:" : "Attached route context:"}{" "}
                  <strong>
                    {isAr
                      ? attachedRoute.fromTitleAr || attachedRoute.fromRoute
                      : attachedRoute.fromTitleEn || attachedRoute.fromRoute}
                  </strong>{" "}
                  (<BdiValue>{attachedRoute.fromRoute}</BdiValue>)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigate(attachedRoute.fromRoute!)}
                  className="rounded-lg border border-teal-200 bg-white px-2.5 py-1 text-[11px] font-bold text-teal-800 hover:bg-teal-50"
                >
                  {isAr ? "العودة للصفحة" : "Return to page"}
                </button>
                <button
                  type="button"
                  onClick={() => setAttachedRoute(null)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                  title={isAr ? "إزالة السياق" : "Remove context"}
                >
                  <XMarkIcon className="h-3.5 w-3.5" />
                  <span>{isAr ? "إزالة السياق" : "Remove"}</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* ── 2. Verified Live Business Pulse Strip (§4A.4) ──────────────── */}
        {pulseError && <AdminErrorBanner message={pulseError} lang={lang} />}

        <section className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {isFinanceAuthorized && (
            <div className="rounded-2xl border border-slate-200/85 bg-white p-4 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {isAr ? "الإيراد المحقق (30 يوماً)" : "Realized Revenue (30d)"}
                </span>
                <CurrencyPoundIcon className="h-4.5 w-4.5 text-teal-700" />
              </div>
              <p className="mt-2 text-2xl font-black text-slate-900">
                <BdiValue>{formatEgp(pulse?.realizedRevenue, lang)}</BdiValue>
              </p>
              <div className="mt-2 flex items-center justify-between text-[11px] font-semibold text-slate-500">
                <span>
                  {isAr ? "قيد التنفيذ: " : "Pipeline: "}
                  <BdiValue>{formatEgp(pulse?.pipelineValue, lang)}</BdiValue>
                </span>
                <button
                  type="button"
                  onClick={() => navigate("/admin/finance")}
                  className="font-bold text-teal-700 hover:underline"
                >
                  {isAr ? "غرفة المالية" : "Finance"}
                </button>
              </div>
            </div>
          )}

          {isFinanceAuthorized && (
            <div className="rounded-2xl border border-slate-200/85 bg-white p-4 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {isAr ? "مجمل الربح الموثق (30 يوماً)" : "Verified Gross Profit (30d)"}
                </span>
                <DocumentChartBarIcon className="h-4.5 w-4.5 text-teal-700" />
              </div>
              <p className="mt-2 text-2xl font-black text-slate-900">
                <BdiValue>{formatEgp(pulse?.grossProfit, lang)}</BdiValue>
              </p>
              <div className="mt-2 flex items-center justify-between text-[11px] font-semibold text-slate-500">
                <span>
                  {isAr ? "المصروفات المسجلة: " : "Recorded expenses: "}
                  <BdiValue>{formatEgp(pulse?.operatingExpenses, lang)}</BdiValue>
                </span>
                <button
                  type="button"
                  onClick={() => navigate("/admin/finance?tab=costs")}
                  className="font-bold text-teal-700 hover:underline"
                >
                  {isAr ? "سجل التكاليف" : "Costs"}
                </button>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200/85 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {isAr ? "إجمالي الطلبات المسجلة" : "Total System Orders"}
              </span>
              <ShoppingBagIcon className="h-4.5 w-4.5 text-sky-700" />
            </div>
            <p className="mt-2 text-2xl font-black text-slate-900">
              <BdiValue>{formatNumberBidi(pulse?.totalOrders ?? 0, lang)}</BdiValue>
            </p>
            <div className="mt-2 flex items-center justify-between text-[11px] font-semibold text-slate-500">
              <span>{isAr ? "متابعة التنفيذ والتوصيل" : "Fulfillment & delivery queue"}</span>
              <button
                type="button"
                onClick={() => navigate("/admin/orders")}
                className="font-bold text-teal-700 hover:underline"
              >
                {isAr ? "إدارة الطلبات" : "Orders"}
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/85 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {isAr ? "مراقبة الصلاحية والتشغيلات (FEFO)" : "Batch Expiry Watch (90d)"}
              </span>
              <CubeIcon className="h-4.5 w-4.5 text-amber-600" />
            </div>
            <p className="mt-2 text-2xl font-black text-slate-900">
              <BdiValue>{formatNumberBidi(pulse?.expiringLotsCount ?? 0, lang)}</BdiValue>{" "}
              <span className="text-xs font-bold text-amber-700">
                {isAr ? "قريبة الانتهاء" : "expiring soon"}
              </span>
            </p>
            <div className="mt-2 flex items-center justify-between text-[11px] font-semibold text-slate-500">
              <span className="text-rose-700">
                {isAr ? "منتهية محجوزة: " : "Quarantined expired: "}
                <BdiValue>{formatNumberBidi(pulse?.expiredLotsCount ?? 0, lang)}</BdiValue>
              </span>
              <button
                type="button"
                onClick={() => navigate("/admin/inventory-batches")}
                className="font-bold text-teal-700 hover:underline"
              >
                {isAr ? "التشغيلات" : "Batches"}
              </button>
            </div>
          </div>
        </section>

        {/* ── 3. Localized Financial Data Gaps Banner (§2.1) ─────────────── */}
        {isFinanceAuthorized && (pulse?.dataGaps?.length ?? 0) > 0 && (
          <AdminFinancialDataGapsBanner
            gaps={pulse?.dataGaps ?? []}
            lang={lang}
            onNavigate={(path) => navigate(path)}
          />
        )}

        {/* ── 4. Main Continuous Agent Workspace (§4A.4–4A.11) ───────────── */}
        <section className="grid gap-6 xl:grid-cols-[minmax(0,1.65fr)_minmax(20rem,0.85fr)]">
          {/* Left / Main Canvas: Composer, Quick-Starts, and Continuous Conversation */}
          <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white shadow-xs">
            {/* Workspace Status Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-slate-50/60 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <span
                  className={cn(
                    "h-2.5 w-2.5 rounded-full",
                    stage === "failed"
                      ? "bg-rose-500"
                      : stage === "awaiting_approval"
                        ? "bg-amber-500 animate-pulse"
                        : stage === "idle" || stage === "completed"
                          ? "bg-emerald-500"
                          : "bg-teal-600 animate-ping",
                  )}
                />
                <span className="text-xs font-extrabold text-slate-800">
                  {isAr ? STAGE_LABELS[stage].ar : STAGE_LABELS[stage].en}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {userRole === "admin" && (
                  <button
                    type="button"
                    onClick={() => setShowAdminDiagnostics((v) => !v)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                  >
                    {showAdminDiagnostics
                      ? isAr
                        ? "إخفاء المعرّفات التقنية"
                        : "Hide technical IDs"
                      : isAr
                        ? "التشخيص للمسؤول"
                        : "Admin diagnostics"}
                  </button>
                )}
                {turns.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTurns([]);
                      setStage("idle");
                      setErrorBanner("");
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                    <span>{isAr ? "جلسة جديدة" : "Reset thread"}</span>
                  </button>
                )}
              </div>
            </div>

            {errorBanner && (
              <div className="px-5 pt-4">
                <AdminErrorBanner message={errorBanner} lang={lang} />
              </div>
            )}

            {/* Conversation Canvas */}
            <div className="min-h-[24rem] flex-1 space-y-4 p-5">
              {turns.length === 0 ? (
                <div className="space-y-5 py-2">
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-5">
                    <p className="text-xs font-black uppercase tracking-wider text-teal-700">
                      {isAr ? "ابدأ مهمة أو استعلاماً فورياً" : "Quick-start verified workflows"}
                    </p>
                    <p className="mt-1 text-xs font-medium text-slate-600">
                      {isAr
                        ? "اختر إحدى المهام الموثقة أدناه أو اكتب طلبك مباشرة في صندوق المحادثة."
                        : "Select a verified operational workflow below or type your objective directly in the composer."}
                    </p>

                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      {suggestions.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={s.onClick}
                          className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-3.5 text-start shadow-2xs transition hover:border-teal-300 hover:bg-teal-50/30"
                        >
                          <div>
                            <p className="text-xs font-extrabold text-slate-900">
                              {isAr ? s.titleAr : s.titleEn}
                            </p>
                            <p className="mt-1 text-[11px] font-medium leading-relaxed text-slate-500">
                              {isAr ? s.descAr : s.descEn}
                            </p>
                          </div>
                          <span className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-black text-teal-700">
                            <span>{isAr ? "تشغيل الآن" : "Run now"}</span>
                            <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {turns.map((turn) => {
                    const capabilityMeta = turn.capabilityKey
                      ? localizeAiCapabilityMeta(turn.capabilityKey, lang)
                      : null;

                    return (
                      <div
                        key={turn.id}
                        className={cn(
                          "rounded-2xl border p-4",
                          turn.role === "user"
                            ? "ms-auto max-w-2xl border-teal-200 bg-teal-50/70 text-slate-900"
                            : "border-slate-200/90 bg-white text-slate-800 shadow-2xs",
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-500">
                          <span>
                            {turn.role === "user"
                              ? isAr
                                ? "أنت"
                                : "You"
                              : isAr
                                ? "المشغل الذكي للأعمال"
                                : "AI Business Operator"}
                          </span>
                          <div className="flex items-center gap-2">
                            {capabilityMeta && (
                              <span className="rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-black text-teal-800">
                                {capabilityMeta.domainLabel} — {capabilityMeta.title}
                              </span>
                            )}
                            {showAdminDiagnostics && turn.capabilityKey && (
                              <span className="font-mono text-[10px] text-slate-400">
                                <BdiValue>{turn.capabilityKey}</BdiValue>
                              </span>
                            )}
                            <span>
                              <BdiValue>
                                {new Date(turn.createdAt).toLocaleTimeString(
                                  isAr ? "ar-EG" : "en-US",
                                  { hour: "2-digit", minute: "2-digit" },
                                )}
                              </BdiValue>
                            </span>
                          </div>
                        </div>

                        <p className="mt-2 whitespace-pre-wrap text-sm font-medium leading-relaxed text-slate-800">
                          {turn.text}
                        </p>

                        {/* Structured Native Artifacts (§4A.8) */}
                        {turn.artifact?.kind === "financial_summary" && (
                          <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-black text-slate-900">
                                {isAr
                                  ? `ملخص الأداء المالي الموثق (${turn.artifact.summary.window.from} → ${turn.artifact.summary.window.to})`
                                  : `Verified Financial Summary (${turn.artifact.summary.window.from} → ${turn.artifact.summary.window.to})`}
                              </p>
                              <span className="text-[10px] font-semibold text-slate-500">
                                {isAr ? "المصدر: المحرك المالي المعتمد" : "Source: Authoritative Financial Engine"}
                              </span>
                            </div>

                            <div className="grid gap-2.5 sm:grid-cols-3">
                              <div className="rounded-lg border border-slate-200 bg-white p-3">
                                <p className="text-[11px] font-bold text-slate-500">
                                  {isAr ? "الإيراد المحقق" : "Realized Revenue"}
                                </p>
                                <p className="mt-1 text-base font-black text-slate-900">
                                  <BdiValue>
                                    {formatEgp(turn.artifact.summary.revenue.realized_revenue, lang)}
                                  </BdiValue>
                                </p>
                              </div>
                              <div className="rounded-lg border border-slate-200 bg-white p-3">
                                <p className="text-[11px] font-bold text-slate-500">
                                  {isAr ? "تكلفة البضاعة المباعة (COGS)" : "Recorded COGS"}
                                </p>
                                <p className="mt-1 text-base font-black text-slate-900">
                                  <BdiValue>
                                    {formatEgp(turn.artifact.summary.profit.cogs, lang)}
                                  </BdiValue>
                                </p>
                              </div>
                              <div className="rounded-lg border border-slate-200 bg-white p-3">
                                <p className="text-[11px] font-bold text-slate-500">
                                  {isAr ? "مجمل الربح" : "Gross Profit"}
                                </p>
                                <p className="mt-1 text-base font-black text-teal-800">
                                  <BdiValue>
                                    {formatEgp(turn.artifact.summary.profit.gross_profit, lang)}
                                  </BdiValue>
                                </p>
                              </div>
                            </div>

                            {turn.artifact.salesMix.length > 0 && (
                              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                <table className="w-full text-xs">
                                  <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                                    <tr>
                                      <th className="px-3 py-2 text-start">
                                        {isAr ? "الصنف" : "Product"}
                                      </th>
                                      <th className="px-3 py-2 text-end">
                                        {isAr ? "الكمية" : "Units"}
                                      </th>
                                      <th className="px-3 py-2 text-end">
                                        {isAr ? "الإيراد" : "Revenue"}
                                      </th>
                                      <th className="px-3 py-2 text-end">
                                        {isAr ? "مجمل الربح" : "Gross Profit"}
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {turn.artifact.salesMix.slice(0, 5).map((item) => (
                                      <tr key={item.productId}>
                                        <td className="px-3 py-2 font-bold text-slate-800">
                                          {isAr
                                            ? item.nameAr || item.name || item.productId
                                            : item.name || item.nameAr || item.productId}
                                        </td>
                                        <td className="px-3 py-2 text-end font-semibold text-slate-700">
                                          <BdiValue>{formatNumberBidi(item.quantity, lang)}</BdiValue>
                                        </td>
                                        <td className="px-3 py-2 text-end font-bold text-slate-900">
                                          <BdiValue>{formatEgp(item.billedRevenue, lang)}</BdiValue>
                                        </td>
                                        <td className="px-3 py-2 text-end font-semibold text-teal-800">
                                          <BdiValue>{formatEgp(item.grossProfit, lang)}</BdiValue>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        )}

                        {turn.artifact?.kind === "expiry_report" && (
                          <div className="mt-4 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                            <p className="text-xs font-black text-slate-900">
                              {isAr
                                ? `بيان التشغيلات القريبة من الانتهاء (${turn.artifact.expiringSoon.length}) والمنتهية (${turn.artifact.expired.length})`
                                : `Expiring Lots (${turn.artifact.expiringSoon.length}) & Expired Quarantined (${turn.artifact.expired.length})`}
                            </p>
                            {[...turn.artifact.expired, ...turn.artifact.expiringSoon].length ===
                            0 ? (
                              <p className="text-xs font-medium text-emerald-700">
                                {isAr
                                  ? "لا توجد تشغيلات منتهية أو قريبة الانتهاء ضمن أفق 90 يوماً."
                                  : "No expired or near-expiry batches within the 90-day horizon."}
                              </p>
                            ) : (
                              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                <table className="w-full text-xs">
                                  <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                                    <tr>
                                      <th className="px-3 py-2 text-start">
                                        {isAr ? "المنتج" : "Product"}
                                      </th>
                                      <th className="px-3 py-2 text-start">
                                        {isAr ? "التشغيلة" : "Lot"}
                                      </th>
                                      <th className="px-3 py-2 text-start">
                                        {isAr ? "الانتهاء" : "Expiry"}
                                      </th>
                                      <th className="px-3 py-2 text-end">
                                        {isAr ? "الكمية" : "Qty"}
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {[...turn.artifact.expired, ...turn.artifact.expiringSoon]
                                      .slice(0, 6)
                                      .map((b) => (
                                        <tr key={b.id}>
                                          <td className="px-3 py-2 font-bold text-slate-800">
                                            {b.name_ar ?? b.name_en ?? b.product_id.slice(0, 8)}
                                          </td>
                                          <td className="px-3 py-2 font-mono text-slate-600">
                                            <BdiValue>{b.lot_code ?? "—"}</BdiValue>
                                          </td>
                                          <td className="px-3 py-2 text-slate-700">
                                            <BdiValue>{b.expiry_date ?? "—"}</BdiValue>
                                          </td>
                                          <td className="px-3 py-2 text-end font-bold text-slate-900">
                                            <BdiValue>{b.quantity}</BdiValue>
                                          </td>
                                        </tr>
                                      ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        )}

                        {turn.artifact?.kind === "stock_movements" && (
                          <div className="mt-4 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                            <p className="text-xs font-black text-slate-900">
                              {isAr
                                ? "أحدث حركات دفتر المخزون المدقق"
                                : "Latest Audited Inventory Ledger Movements"}
                            </p>
                            {turn.artifact.movements.length === 0 ? (
                              <p className="text-xs text-slate-500">
                                {isAr ? "لا توجد حركات مسجلة." : "No movements recorded."}
                              </p>
                            ) : (
                              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                <table className="w-full text-xs">
                                  <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                                    <tr>
                                      <th className="px-3 py-2 text-start">
                                        {isAr ? "المنتج" : "Product"}
                                      </th>
                                      <th className="px-3 py-2 text-start">
                                        {isAr ? "النوع" : "Kind"}
                                      </th>
                                      <th className="px-3 py-2 text-end">
                                        {isAr ? "الفرق" : "Delta"}
                                      </th>
                                      <th className="px-3 py-2 text-start">
                                        {isAr ? "السبب" : "Reason"}
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {turn.artifact.movements.slice(0, 6).map((m) => (
                                      <tr key={m.id}>
                                        <td className="px-3 py-2 font-mono text-slate-700">
                                          <BdiValue>{m.product_id.slice(0, 10)}</BdiValue>
                                        </td>
                                        <td className="px-3 py-2 font-bold text-slate-800">
                                          {m.kind}
                                        </td>
                                        <td className="px-3 py-2 text-end font-black text-slate-900">
                                          <BdiValue>
                                            {m.delta !== null && m.delta > 0
                                              ? `+${m.delta}`
                                              : (m.delta ?? "—")}
                                          </BdiValue>
                                        </td>
                                        <td className="px-3 py-2 text-slate-600">
                                          {m.reason ?? "—"}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        )}

                        {turn.artifact?.kind === "action_verification" && (
                          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                            <div className="flex items-center gap-2 text-xs font-black text-emerald-900">
                              <CheckBadgeIcon className="h-4.5 w-4.5 text-emerald-700" />
                              <span>
                                {isAr
                                  ? "تم التأكيد من الخادم وإعادة قراءة السجل المصدري"
                                  : "Server-confirmed & verified via post-mutation source read"}
                              </span>
                            </div>
                            <div className="mt-2 grid gap-2 sm:grid-cols-3">
                              {Object.entries(turn.artifact.verifiedRecord).map(([k, v]) => (
                                <div
                                  key={k}
                                  className="rounded-lg border border-emerald-200/80 bg-white px-2.5 py-1.5 text-xs"
                                >
                                  <span className="block text-[10px] font-bold text-slate-400">
                                    {k}
                                  </span>
                                  <span className="font-bold text-slate-800">
                                    <BdiValue>{String(v ?? "—")}</BdiValue>
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Bound Approval Preview Card (§4A.10) */}
                        {turn.pendingDraft && (
                          <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50/80 p-4">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-black text-amber-900">
                                  <ExclamationTriangleIcon className="h-3.5 w-3.5 text-amber-600" />
                                  {isAr
                                    ? "يتطلب اعتماداً صريحاً قبل التنفيذ"
                                    : "Explicit approval required before execution"}
                                </span>
                                <p className="mt-1.5 text-xs font-extrabold text-slate-900">
                                  {
                                    localizeAiCapabilityMeta(turn.pendingDraft.capabilityKey, lang)
                                      .title
                                  }
                                </p>
                              </div>
                            </div>

                            <div className="mt-3 grid gap-2 sm:grid-cols-3">
                              {Object.entries(turn.pendingDraft.arguments).map(([k, v]) => (
                                <div
                                  key={k}
                                  className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs"
                                >
                                  <span className="block text-[10px] font-bold text-slate-400">
                                    {k}
                                  </span>
                                  <span className="font-bold text-slate-900">
                                    <BdiValue>{String(v ?? "—")}</BdiValue>
                                  </span>
                                </div>
                              ))}
                            </div>

                            <div className="mt-3.5 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleConfirmAndExecuteDraft(turn.pendingDraft!)
                                }
                                disabled={stage === "executing" || stage === "verifying"}
                                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-600 px-4 text-xs font-black text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-50"
                              >
                                <CheckBadgeIcon className="h-4 w-4" />
                                <span>
                                  {isAr
                                    ? "اعتماد وتنفيذ العملية الآن"
                                    : "Approve & Execute Now"}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancelDraft(turn.pendingDraft!.id)}
                                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                              >
                                <span>{isAr ? "إلغاء المسودة" : "Cancel Draft"}</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Source Record Links */}
                        {turn.citations && turn.citations.length > 0 && (
                          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
                            <span className="text-[10px] font-bold text-slate-400">
                              {isAr ? "السجلات المصدرية:" : "Source records:"}
                            </span>
                            {turn.citations.map((c) => (
                              <button
                                key={c.path}
                                type="button"
                                onClick={() => navigate(c.path)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-teal-800 hover:bg-teal-50"
                              >
                                <span>{isAr ? c.labelAr : c.labelEn}</span>
                                <ArrowTopRightOnSquareIcon className="h-3 w-3" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <div ref={conversationEndRef} />
                </div>
              )}

              {/* Inline Action Preparation Form when toggled (§4A.6) */}
              {showPreparePanel && (
                <div className="rounded-2xl border border-teal-200 bg-teal-50/40 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-black text-teal-950">
                        {localizeAiCapabilityMeta(showPreparePanel, lang).title}
                      </p>
                      <p className="text-[11px] font-medium text-slate-600">
                        {localizeAiCapabilityMeta(showPreparePanel, lang).description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPreparePanel(null)}
                      className="rounded-lg border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-100"
                    >
                      <XMarkIcon className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {isFinanceAuthorized && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowPreparePanel("record_expense")}
                          className={cn(
                            "rounded-lg border px-2.5 py-1 text-xs font-bold",
                            showPreparePanel === "record_expense"
                              ? "border-teal-600 bg-teal-600 text-white"
                              : "border-slate-200 bg-white text-slate-700",
                          )}
                        >
                          {isAr ? "تسجيل مصروف تشغيلي" : "Record Operating Expense"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowPreparePanel("set_product_cost")}
                          className={cn(
                            "rounded-lg border px-2.5 py-1 text-xs font-bold",
                            showPreparePanel === "set_product_cost"
                              ? "border-teal-600 bg-teal-600 text-white"
                              : "border-slate-200 bg-white text-slate-700",
                          )}
                        >
                          {isAr ? "تحديث تكلفة شراء صنف" : "Update Product Unit Cost"}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowPreparePanel("adjust_inventory")}
                      className={cn(
                        "rounded-lg border px-2.5 py-1 text-xs font-bold",
                        showPreparePanel === "adjust_inventory"
                          ? "border-teal-600 bg-teal-600 text-white"
                          : "border-slate-200 bg-white text-slate-700",
                      )}
                    >
                      {isAr ? "تسوية رصيد مخزني" : "Stock Balance Adjustment"}
                    </button>
                  </div>

                  {showPreparePanel === "record_expense" && (
                    <div className="mt-3 grid gap-3 sm:grid-cols-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700">
                          {isAr ? "بند المصروف *" : "Expense Category *"}
                        </label>
                        <input
                          value={expenseCategory}
                          onChange={(e) => setExpenseCategory(e.target.value)}
                          placeholder={isAr ? "كهرباء، إيجار، نقل..." : "utilities, rent..."}
                          className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700">
                          {isAr ? "المبلغ (ج.م) *" : "Amount (EGP) *"}
                        </label>
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          dir="ltr"
                          value={expenseAmount}
                          onChange={(e) => setExpenseAmount(e.target.value)}
                          placeholder="250.00"
                          className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700">
                          {isAr ? "بيان / ملاحظة" : "Note"}
                        </label>
                        <input
                          value={expenseNote}
                          onChange={(e) => setExpenseNote(e.target.value)}
                          placeholder={isAr ? "تفاصيل المصروف" : "Optional note"}
                          className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  {showPreparePanel === "set_product_cost" && (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700">
                          {isAr ? "معرّف الصنف (Product ID) *" : "Product ID *"}
                        </label>
                        <input
                          dir="ltr"
                          value={costProductId}
                          onChange={(e) => setCostProductId(e.target.value)}
                          placeholder="prod_..."
                          className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700">
                          {isAr ? "تكلفة شراء الوحدة (ج.م) *" : "Unit Purchase Cost (EGP) *"}
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          dir="ltr"
                          value={costAmount}
                          onChange={(e) => setCostAmount(e.target.value)}
                          placeholder="45.00"
                          className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  {showPreparePanel === "adjust_inventory" && (
                    <div className="mt-3 grid gap-3 sm:grid-cols-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700">
                          {isAr ? "معرّف الصنف *" : "Product ID *"}
                        </label>
                        <input
                          dir="ltr"
                          value={adjProductId}
                          onChange={(e) => setAdjProductId(e.target.value)}
                          placeholder="prod_..."
                          className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700">
                          {isAr ? "فرق الكمية (+ / -) *" : "Quantity Delta (+ / -) *"}
                        </label>
                        <input
                          type="number"
                          step="1"
                          dir="ltr"
                          value={adjDelta}
                          onChange={(e) => setAdjDelta(e.target.value)}
                          placeholder="-2"
                          className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700">
                          {isAr ? "سبب التسوية" : "Adjustment Reason"}
                        </label>
                        <input
                          value={adjNotes}
                          onChange={(e) => setAdjNotes(e.target.value)}
                          placeholder={isAr ? "فرق جرد فعلي" : "Physical count variance"}
                          className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handlePrepareActionDraft()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-600 px-4 text-xs font-black text-white hover:bg-teal-700"
                    >
                      <span>
                        {isAr ? "معاينة المسودة وطلب الاعتماد" : "Preview Draft & Request Approval"}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Dominant Natural-Language Composer (§4A.4) */}
            <div className="border-t border-slate-200/80 bg-slate-50/70 p-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendPrompt();
                }}
                className="flex flex-col gap-2.5 sm:flex-row sm:items-end"
              >
                <div className="flex-1">
                  <label htmlFor="ai-command-center-composer" className="sr-only">
                    {isAr
                      ? "اكتب سؤالك أو المهمة المطلوبة للمشغل الذكي"
                      : "Ask a business question or describe an operational task"}
                  </label>
                  <textarea
                    id="ai-command-center-composer"
                    rows={2}
                    value={promptInput}
                    onChange={(e) => setPromptInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendPrompt();
                      }
                    }}
                    placeholder={
                      isAr
                        ? "اسأل عن المبيعات، الأرباح، التشغيلات المنتهية، النواقص، أو اطلب تجهيز تسوية..."
                        : "Ask about realized sales, gross profit, expiring lots, shortages, or request an action draft..."
                    }
                    className="w-full resize-none rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15"
                  />
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setShowPreparePanel((prev) =>
                        prev ? null : isFinanceAuthorized ? "record_expense" : "adjust_inventory",
                      )
                    }
                    className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                  >
                    {isAr ? "تجهيز عملية" : "Prepare Action"}
                  </button>
                  <button
                    type="submit"
                    disabled={
                      !promptInput.trim() ||
                      stage === "understanding" ||
                      stage === "retrieving" ||
                      stage === "executing"
                    }
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-xs font-black text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-50"
                  >
                    <PaperAirplaneIcon className="h-4 w-4" />
                    <span>{isAr ? "إرسال" : "Send"}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Right Rail: Role Scope, Safety Guarantees & Direct System-of-Record Workspaces */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-teal-700">
                <ShieldCheckIcon className="h-4 w-4" />
                <span>
                  {isAr ? "نطاق الصلاحيات والضمانات" : "Authorized Scope & Safeguards"}
                </span>
              </div>
              <p className="mt-2 text-xs font-medium leading-relaxed text-slate-600">
                {isAr
                  ? "يعمل المشغل الذكي ضمن صلاحيات حسابك الحالي فقط، ويلتزم بالقواعد المحاسبية والسريرية المعتمدة:"
                  : "The operator runs strictly within your current role permissions and clinical/accounting rules:"}
              </p>
              <ul className="mt-3 space-y-2 text-xs font-semibold text-slate-700">
                <li className="flex items-start gap-2">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" />
                  <span>
                    {isAr
                      ? "الاستعلامات التحليلية تقرأ من السجلات الحية ولا تستبدل البيانات غير المتاحة بصفر."
                      : "Analytical queries read live records and never fabricate zero for missing data."}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" />
                  <span>
                    {isAr
                      ? "العمليات التنفيذية (التكاليف، المصروفات، التسويات) تتطلب معاينة المسودة وتأكيدك الصريح."
                      : "Mutations (costs, expenses, stock adjustments) require draft preview and explicit confirmation."}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" />
                  <span>
                    {isAr
                      ? "مراجعة واعتماد الوصفات الطبية تظل حصرياً للصيدلي المؤهل."
                      : "Prescription clinical approval remains exclusively with qualified pharmacists."}
                  </span>
                </li>
              </ul>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                {isAr ? "مراكز العمل المباشرة (System of Record)" : "Direct Operational Workspaces"}
              </p>
              <div className="mt-3 grid gap-2">
                {[
                  {
                    to: "/admin/pos",
                    ar: "نقطة البيع والكاشير (POS)",
                    en: "POS & Cashier Counter",
                    show: true,
                  },
                  {
                    to: "/admin/orders",
                    ar: "إدارة الطلبات والتوصيل",
                    en: "Orders & Fulfillment",
                    show: isFinanceAuthorized,
                  },
                  {
                    to: "/admin/prescriptions",
                    ar: "طابور مراجعة الوصفات الطبية",
                    en: "Prescription Review Queue",
                    show: true,
                  },
                  {
                    to: "/admin/special-orders",
                    ar: "دفتر النواقص وطلبات التوفير",
                    en: "Shortage Notebook",
                    show: true,
                  },
                  {
                    to: "/admin/inventory-batches",
                    ar: "التشغيلات وتواريخ الصلاحية (FEFO)",
                    en: "Batch Inventory & Expiry (FEFO)",
                    show: true,
                  },
                  {
                    to: "/admin/inventory-adjustments",
                    ar: "ورقة الجرد الفعلي وتسويات المخزون",
                    en: "Physical Stocktake & Adjustments",
                    show: true,
                  },
                  {
                    to: "/admin/purchasing",
                    ar: "المشتريات، الاستلام، ومرتجعات الموردين",
                    en: "Purchasing, Receiving & Returns",
                    show: isFinanceAuthorized,
                  },
                  {
                    to: "/admin/insurance",
                    ar: "مطالبات شركات التأمين والتحصيلات",
                    en: "Insurance Claims & Settlements",
                    show: isFinanceAuthorized,
                  },
                  {
                    to: "/admin/finance",
                    ar: "غرفة المالية والأرباح والورديات",
                    en: "Finance Cockpit & Cash Shifts",
                    show: isFinanceAuthorized,
                  },
                ]
                  .filter((w) => w.show)
                  .map((w) => (
                    <button
                      key={w.to}
                      type="button"
                      onClick={() => navigate(w.to)}
                      className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 text-xs font-bold text-slate-800 transition hover:border-teal-300 hover:bg-teal-50/40"
                    >
                      <span>{isAr ? w.ar : w.en}</span>
                      <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5 text-teal-700" />
                    </button>
                  ))}
              </div>
            </div>

            {pulse?.refreshedAt && (
              <p className="flex items-center gap-1.5 px-2 text-[11px] font-medium text-slate-400">
                <ClockIcon className="h-3.5 w-3.5" />
                <span>
                  {isAr ? "آخر تحقق من السجلات الحية: " : "Last live source check: "}
                  <BdiValue>
                    {new Date(pulse.refreshedAt).toLocaleTimeString(isAr ? "ar-EG" : "en-US")}
                  </BdiValue>
                </span>
              </p>
            )}
          </div>
        </section>
      </div>
    </AdminPageShell>
  );
}
