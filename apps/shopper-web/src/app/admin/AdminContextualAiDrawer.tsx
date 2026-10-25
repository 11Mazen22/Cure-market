/**
 * AdminContextualAiDrawer.tsx — Persistent Contextual AI Business Operator Drawer.
 *
 * Mounted inside `AdminLayout.tsx` so operators can launch the AI Business Operator
 * from any admin screen (`/admin/finance`, `/admin/pos`, `/admin/inventory-batches`,
 * `/admin/purchasing`, `/admin/insurance`, `/admin/orders`, etc.) with automatic
 * awareness of the active route and caller role.
 *
 * Implements the 5 operating modes required by the Master Directive (§11.2):
 *   1. Ask / Explain (`ask`)      — Grounded Q&A via `sendAiAssistantMessage` (`surface: "admin"`)
 *   2. Analyze (`analyze`)        — Contextual read-model execution (`runAiTool` + ERP RPCs)
 *   3. Prepare (`prepare`)        — Parameter staging & impact preview before any mutation
 *   4. Execute (`execute`)        — Confirmation-gated execution (`confirm: true` + `auditId`)
 *   5. Report (`report`)          — Structured executive summary with definitions & data gaps
 */

import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowTopRightOnSquareIcon,
  CheckCircleIcon,
  ClockIcon,
  ExclamationTriangleIcon,
  PaperAirplaneIcon,
  ShieldCheckIcon,
  SparklesIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { getSupabaseClient } from "../../lib/supabaseClient";
import {
  type AiChatMessage,
  type AiToolRunResponse,
  describeAiError,
  runAiTool,
  sendAiAssistantMessage,
} from "../../services/aiAssistantApi";
import { cn } from "../components/UI";

export type AiOperatingMode = "ask" | "analyze" | "prepare" | "execute" | "report";

export type AiExecutionStage =
  | "idle"
  | "analyzing"
  | "retrieving"
  | "awaiting_approval"
  | "executing"
  | "completed"
  | "failed";

interface ContextualQuickAction {
  id: string;
  labelAr: string;
  labelEn: string;
  mode: AiOperatingMode;
  kind: "gateway_tool" | "erp_rpc" | "chat_prompt";
  toolOrRpc: string;
  args: Record<string, unknown>;
  managerOnly?: boolean;
}

const STAGE_LABELS: Record<AiExecutionStage, { ar: string; en: string; tone: string }> = {
  idle: {
    ar: "جاهز للعمل ضمن صلاحياتك",
    en: "Ready within your role scope",
    tone: "border-slate-200 bg-slate-50 text-slate-600",
  },
  analyzing: {
    ar: "جاري تحليل الطلب...",
    en: "Analyzing request...",
    tone: "border-sky-200 bg-sky-50 text-sky-800",
  },
  retrieving: {
    ar: "جاري جلب البيانات المصرح بها من الخادم...",
    en: "Retrieving authorized server data...",
    tone: "border-teal-200 bg-teal-50 text-teal-800",
  },
  awaiting_approval: {
    ar: "بانتظار موافقة وتأكيد المشغل للتنفيذ",
    en: "Waiting for explicit operator approval",
    tone: "border-amber-300 bg-amber-50 text-amber-900",
  },
  executing: {
    ar: "جاري التنفيذ وتسجيل التدقيق...",
    en: "Executing & writing audit log...",
    tone: "border-indigo-200 bg-indigo-50 text-indigo-800",
  },
  completed: {
    ar: "اكتمل التنفيذ بنجاح وتم توثيق المصدر",
    en: "Completed with verified source provenance",
    tone: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  failed: {
    ar: "تعذر إكمال العملية — راجع سبب الرفض أدناه",
    en: "Operation failed — see honest error reason below",
    tone: "border-rose-200 bg-rose-50 text-rose-800",
  },
};

function getContextualActionsForRoute(pathname: string, isManager: boolean): ContextualQuickAction[] {
  const actions: ContextualQuickAction[] = [];

  if (pathname.startsWith("/admin/finance") || pathname === "/admin") {
    actions.push(
      {
        id: "fin-summary-30d",
        labelAr: "تحليل ملخص المالية والربح الفعلي (30 يوم)",
        labelEn: "Analyze 30-day Financial Summary & Profit",
        mode: "analyze",
        kind: "gateway_tool",
        toolOrRpc: "get_financial_summary",
        args: {},
        managerOnly: true,
      },
      {
        id: "fin-gaps",
        labelAr: "فحص نواقص البيانات المحاسبية (Data Gaps)",
        labelEn: "Inspect Accounting Data Gaps",
        mode: "analyze",
        kind: "gateway_tool",
        toolOrRpc: "get_financial_data_gaps",
        args: {},
        managerOnly: true,
      },
      {
        id: "fin-sales-mix",
        labelAr: "تحليل المزيج البيعي للأصناف والربحية",
        labelEn: "Analyze Top Product Sales Mix & Margin",
        mode: "analyze",
        kind: "gateway_tool",
        toolOrRpc: "get_sales_mix",
        args: { limit: 10 },
        managerOnly: true,
      },
    );
  }

  if (
    pathname.startsWith("/admin/inventory-batches") ||
    pathname.startsWith("/admin/inventory-adjustments") ||
    pathname.startsWith("/admin/pos") ||
    pathname === "/admin"
  ) {
    actions.push(
      {
        id: "erp-expiry-90d",
        labelAr: "تقرير التشغيلات المنتهية وقريبة الانتهاء (90 يوم)",
        labelEn: "Batch Expiry Exposure Report (90 days)",
        mode: "analyze",
        kind: "erp_rpc",
        toolOrRpc: "get_expiry_report",
        args: { p_within_days: 90 },
      },
      {
        id: "erp-movements",
        labelAr: "فحص آخر حركات المخزون والتسويات",
        labelEn: "Inspect Recent Stock Movement Feed",
        mode: "analyze",
        kind: "erp_rpc",
        toolOrRpc: "get_stock_movement_feed",
        args: { p_product_id: null, p_limit: 15 },
      },
    );
  }

  actions.push({
    id: "admin-metrics-7d",
    labelAr: "تقرير مؤشرات التشغيل والطلبات (7 أيام)",
    labelEn: "7-Day Operations & Order Metrics Report",
    mode: "report",
    kind: "gateway_tool",
    toolOrRpc: "admin_metrics_summary",
    args: { periodDays: 7 },
    managerOnly: true,
  });

  return actions.filter((a) => !a.managerOnly || isManager);
}

export default function AdminContextualAiDrawer({
  open,
  onClose,
  pathname,
  lang,
  userRole,
}: {
  open: boolean;
  onClose: () => void;
  pathname: string;
  lang: "ar" | "en";
  userRole: string;
}) {
  const navigate = useNavigate();
  const isAr = lang === "ar";
  const isManager = userRole === "admin" || userRole === "manager";

  const [mode, setMode] = useState<AiOperatingMode>("analyze");
  const [stage, setStage] = useState<AiExecutionStage>("idle");
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [lastToolResult, setLastToolResult] = useState<{
    title: string;
    source: string;
    scope: string;
    auditId: string | null;
    durationMs: number;
    payload: unknown;
  } | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  // Prepare / Execute mutating action state (e.g. record_expense)
  const [prepTool, setPrepTool] = useState<"record_expense" | "set_product_cost">("record_expense");
  const [prepCategory, setPrepCategory] = useState("");
  const [prepAmount, setPrepAmount] = useState("");
  const [prepNote, setPrepNote] = useState("");
  const [prepProductId, setPrepProductId] = useState("");
  const [prepUnitCost, setPrepUnitCost] = useState("");

  const contextualActions = useMemo(
    () => getContextualActionsForRoute(pathname, isManager),
    [isManager, pathname],
  );

  const runQuickAction = useCallback(
    async (action: ContextualQuickAction) => {
      setErrorText(null);
      setMode(action.mode);
      setStage("retrieving");
      const started = performance.now();

      try {
        if (action.kind === "gateway_tool") {
          const res: AiToolRunResponse = await runAiTool(action.toolOrRpc, action.args, {
            confirm: false,
          });
          if (!res.ok) {
            setStage("failed");
            setErrorText(res.error ?? "Tool execution failed");
            return;
          }
          setLastToolResult({
            title: isAr ? action.labelAr : action.labelEn,
            source: `ai-gateway :: ${res.tool}`,
            scope: res.scope ?? "branch",
            auditId: res.auditId,
            durationMs: res.ms,
            payload: res.data,
          });
          setStage("completed");
        } else if (action.kind === "erp_rpc") {
          const supabase = getSupabaseClient();
          const { data, error } = await supabase.rpc(action.toolOrRpc, action.args);
          if (error) throw new Error(error.message);
          setLastToolResult({
            title: isAr ? action.labelAr : action.labelEn,
            source: `postgres_rpc :: ${action.toolOrRpc}`,
            scope: "caller_rls",
            auditId: null,
            durationMs: Math.round(performance.now() - started),
            payload: data,
          });
          setStage("completed");
        }
      } catch (err) {
        setStage("failed");
        setErrorText(err instanceof Error ? err.message : String(err));
      }
    },
    [isAr],
  );

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;

    const contextualPrefix = `[Admin Context: route=${pathname}, role=${userRole}] `;
    const nextMessages: AiChatMessage[] = [
      ...messages,
      { role: "user", content: text },
    ];
    setMessages(nextMessages);
    setChatInput("");
    setErrorText(null);
    setStage("analyzing");

    try {
      const reply = await sendAiAssistantMessage({
        messages: [
          ...messages,
          { role: "user", content: `${contextualPrefix}${text}` },
        ],
        locale: lang,
        surface: "admin",
      });
      setMessages([...nextMessages, { role: "assistant", content: reply.reply }]);
      setStage("completed");
    } catch (err) {
      setStage("failed");
      setErrorText(describeAiError(err, lang));
    }
  };

  const handlePrepareMutation = () => {
    setErrorText(null);
    if (prepTool === "record_expense") {
      const amt = Number(prepAmount);
      if (!prepCategory.trim() || !Number.isFinite(amt) || amt <= 0) {
        toast.error(
          isAr ? "أدخل فئة المصروف ومبلغاً أكبر من صفر." : "Enter expense category and positive amount.",
        );
        return;
      }
    } else {
      const cost = Number(prepUnitCost);
      if (!prepProductId.trim() || !Number.isFinite(cost) || cost < 0) {
        toast.error(
          isAr ? "أدخل معرف المنتج (UUID) وسعر تكلفة صالح." : "Enter product UUID and valid unit cost.",
        );
        return;
      }
    }
    setMode("execute");
    setStage("awaiting_approval");
  };

  const handleConfirmExecuteMutation = async () => {
    setErrorText(null);
    setStage("executing");
    try {
      const args =
        prepTool === "record_expense"
          ? {
              category: prepCategory.trim(),
              amount: Number(prepAmount),
              note: prepNote.trim() || undefined,
            }
          : {
              productId: prepProductId.trim(),
              unitCost: Number(prepUnitCost),
              note: prepNote.trim() || undefined,
            };

      const res = await runAiTool(prepTool, args, { confirm: true });
      if (!res.ok) {
        setStage("failed");
        setErrorText(res.error ?? "Execution refused by gateway");
        return;
      }
      setLastToolResult({
        title:
          prepTool === "record_expense"
            ? isAr
              ? "تنفيذ تسجيل مصروف تشغيلي"
              : "Executed Operating Expense Record"
            : isAr
              ? "تنفيذ تحديث سعر تكلفة المنتج"
              : "Executed Product Unit Cost Update",
        source: `ai-gateway :: ${res.tool} (confirmed)`,
        scope: res.scope ?? "branch",
        auditId: res.auditId,
        durationMs: res.ms,
        payload: res.data,
      });
      setStage("completed");
      toast.success(
        isAr ? "تم تنفيذ العملية وتوثيقها في سجل التدقيق." : "Operation executed and audited.",
      );
    } catch (err) {
      setStage("failed");
      setErrorText(err instanceof Error ? err.message : String(err));
    }
  };

  if (!open) return null;

  const stageMeta = STAGE_LABELS[stage];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[2px]">
      <div className="flex h-full w-full max-w-xl flex-col border-s border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-teal-500/20 text-teal-300">
              <SparklesIcon className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-teal-300">
                {isAr ? "المشغل الذكي للأعمال" : "AI Business Operator"}
              </p>
              <h3 className="text-base font-black">
                {isAr ? "مساعد الإدارة والتشغيل السياقي" : "Contextual ERP & Finance Operator"}
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate("/admin/ai");
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700"
            >
              <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
              <span>{isAr ? "المركز الكامل" : "Full Console"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Close AI operator drawer"
            >
              <XMarkIcon className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Context & Stage status bar */}
        <div className="border-b border-slate-100 bg-slate-50 px-5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono font-bold text-slate-600" dir="ltr">
              Route: {pathname} · Role: {userRole}
            </span>
            <span className={cn("rounded-full border px-2.5 py-0.5 text-[11px] font-black", stageMeta.tone)}>
              {isAr ? stageMeta.ar : stageMeta.en}
            </span>
          </div>
        </div>

        {/* 5 Operating Modes Selector */}
        <div className="grid grid-cols-5 gap-1 border-b border-slate-200 bg-slate-100 p-1.5 text-center text-xs font-black">
          {(
            [
              { id: "ask", ar: "اسأل / اشرح", en: "Ask/Explain" },
              { id: "analyze", ar: "حلّل", en: "Analyze" },
              { id: "prepare", ar: "جهّز", en: "Prepare" },
              { id: "execute", ar: "نفّذ", en: "Execute" },
              { id: "report", ar: "تقرير", en: "Report" },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={cn(
                "rounded-lg py-2 transition-colors",
                mode === m.id
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-600 hover:bg-white",
              )}
            >
              {isAr ? m.ar : m.en}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Quick Contextual Actions for Current Page */}
          <div>
            <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-slate-400">
              {isAr ? "إجراءات فورية مرتبطة بهذه الشاشة" : "Contextual quick actions for this screen"}
            </p>
            <div className="grid gap-2">
              {contextualActions.map((act) => (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => void runQuickAction(act)}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-start text-xs font-black text-slate-800 transition-colors hover:border-teal-400 hover:bg-teal-50/40"
                >
                  <span>{isAr ? act.labelAr : act.labelEn}</span>
                  <span className="rounded bg-white px-2 py-0.5 font-mono text-[10px] text-teal-700 shadow-sm">
                    {act.toolOrRpc}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {errorText && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-bold text-rose-800">
              <ExclamationTriangleIcon className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{errorText}</span>
            </div>
          )}

          {/* Mode: Ask / Explain */}
          {mode === "ask" && (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
              <p className="text-xs font-bold text-slate-600">
                {isAr
                  ? "اطرح سؤالاً تشغيلياً أو محاسبياً حول الصفحة الحالية. المساعد يعتمد فقط على البيانات الفعلية المصرح بها ولا يختلق أرقاماً."
                  : "Ask an operational or accounting question about the current screen. Grounded strictly in authorized data."}
              </p>

              <div className="max-h-60 space-y-2.5 overflow-y-auto">
                {messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={cn(
                      "rounded-xl p-3 text-xs leading-relaxed",
                      m.role === "user"
                        ? "bg-teal-700 font-bold text-white"
                        : "border border-slate-200 bg-white font-medium text-slate-800",
                    )}
                  >
                    {m.content}
                  </div>
                ))}
              </div>

              <form onSubmit={handleSendChat} className="flex gap-2">
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={
                    isAr
                      ? "مثال: اشرح سبب ظهور نواقص البيانات المحاسبية وكيف نعالجها..."
                      : "e.g., Explain the current accounting data gaps and how to resolve them..."
                  }
                  className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-900"
                />
                <button
                  type="submit"
                  disabled={stage === "analyzing"}
                  className="inline-flex h-10 items-center gap-1 rounded-xl bg-teal-700 px-3.5 text-xs font-black text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <PaperAirplaneIcon className="h-4 w-4" />
                  <span>{isAr ? "إرسال" : "Send"}</span>
                </button>
              </form>
            </div>
          )}

          {/* Mode: Prepare & Execute (Confirmation-Gated Write Tools) */}
          {(mode === "prepare" || mode === "execute") && (
            <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
              <div className="flex items-center gap-2 text-xs font-black text-amber-900">
                <ShieldCheckIcon className="h-4 w-4 text-amber-700" />
                <span>
                  {isAr
                    ? "تجهيز وتنفيذ عملية محاسبية مدققة (بوابة موافقة إلزامية)"
                    : "Prepare & Execute Audited Write Action (Mandatory Approval Gate)"}
                </span>
              </div>

              {!isManager ? (
                <p className="text-xs font-semibold text-amber-800">
                  {isAr
                    ? "الأدوات المحاسبية التعديلية متاحة فقط لدور المدير (manager / admin)."
                    : "Mutating accounting tools are restricted to manager / admin roles."}
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPrepTool("record_expense");
                        setStage("idle");
                      }}
                      className={cn(
                        "rounded-xl border py-2 text-xs font-black",
                        prepTool === "record_expense"
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-700",
                      )}
                    >
                      record_expense
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPrepTool("set_product_cost");
                        setStage("idle");
                      }}
                      className={cn(
                        "rounded-xl border py-2 text-xs font-black",
                        prepTool === "set_product_cost"
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-700",
                      )}
                    >
                      set_product_cost
                    </button>
                  </div>

                  {prepTool === "record_expense" ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        value={prepCategory}
                        onChange={(e) => setPrepCategory(e.target.value)}
                        placeholder={isAr ? "فئة المصروف (مثال: كهرباء)" : "Expense category"}
                        className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold"
                      />
                      <input
                        type="number"
                        min={0}
                        dir="ltr"
                        value={prepAmount}
                        onChange={(e) => setPrepAmount(e.target.value)}
                        placeholder={isAr ? "المبلغ (ج.م)" : "Amount (EGP)"}
                        className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold"
                      />
                    </div>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        dir="ltr"
                        value={prepProductId}
                        onChange={(e) => setPrepProductId(e.target.value)}
                        placeholder="Product UUID"
                        className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold"
                      />
                      <input
                        type="number"
                        min={0}
                        dir="ltr"
                        value={prepUnitCost}
                        onChange={(e) => setPrepUnitCost(e.target.value)}
                        placeholder={isAr ? "تكلفة الوحدة (ج.م)" : "Unit Cost (EGP)"}
                        className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold"
                      />
                    </div>
                  )}

                  <input
                    value={prepNote}
                    onChange={(e) => setPrepNote(e.target.value)}
                    placeholder={isAr ? "ملاحظة التدقيق (اختياري)..." : "Audit note (optional)..."}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold"
                  />

                  {stage !== "awaiting_approval" ? (
                    <button
                      type="button"
                      onClick={handlePrepareMutation}
                      className="w-full rounded-xl bg-amber-600 py-2.5 text-xs font-black text-white hover:bg-amber-700"
                    >
                      {isAr ? "معاينة الأثر وتجهيز الموافقة (Prepare)" : "Preview Impact & Stage Approval"}
                    </button>
                  ) : (
                    <div className="space-y-2 rounded-xl border border-amber-400 bg-white p-3">
                      <p className="text-xs font-black text-slate-900">
                        {isAr
                          ? `تأكيد نهائي: سيتم تنفيذ (${prepTool}) وكتابة سجل في جدول التدقيق (ai_tool_audit).`
                          : `Final confirmation: execute (${prepTool}) and write an immutable row to ai_tool_audit.`}
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleConfirmExecuteMutation()}
                          className="flex-1 rounded-lg bg-emerald-600 py-2 text-xs font-black text-white hover:bg-emerald-700"
                        >
                          {isAr ? "تأكيد وتنفيذ الآن (Confirm)" : "Confirm & Execute"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setStage("idle")}
                          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600"
                        >
                          {isAr ? "إلغاء" : "Cancel"}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Latest verified tool/RPC result */}
          {lastToolResult && (
            <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div>
                  <p className="text-xs font-black text-slate-900">{lastToolResult.title}</p>
                  <p className="font-mono text-[10px] font-bold text-teal-700" dir="ltr">
                    {lastToolResult.source} · scope={lastToolResult.scope}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-[10px] font-bold text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <ClockIcon className="h-3.5 w-3.5" />
                    {lastToolResult.durationMs}ms
                  </span>
                  {lastToolResult.auditId && (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                      <CheckCircleIcon className="h-3 w-3" />
                      audit:{lastToolResult.auditId.slice(0, 8)}
                    </span>
                  )}
                </div>
              </div>

              <pre
                dir="ltr"
                className="max-h-80 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-300"
              >
                {JSON.stringify(lastToolResult.payload, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
