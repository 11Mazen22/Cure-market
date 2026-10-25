/**
 * adminFormatting.ts — Unified localization, bidi-safe number/currency formatting,
 * error normalization, financial data-gap translation, AI capability localization,
 * and QA test-fixture detection across Cure Market Admin & Storefront.
 *
 * Enforces:
 *   • §2.1 Human-readable localized financial data-gap explanations (no raw codes as primary copy)
 *   • §2.3 Locale-aware EGP currency, number, percentage & date formatting (bidi-safe)
 *   • §2.6 Human-oriented AI capability & action labels (no raw RPC/tool IDs in normal UI)
 *   • §2.7 Centralized error normalization (never renders `[object Object]`)
 *   • §2.10 Deterministic detection & segregation of synthetic QA/E2E order fixtures
 */

export type SupportedLocale = "ar" | "en";

// ─── 1. Currency, Number, Percentage & Date Formatting ────────────────────────

export interface FormatEgpOptions {
  unavailableLabel?: string;
  unavailableText?: string;
  compact?: boolean;
  fractionDigits?: number;
  maximumFractionDigits?: number;
}

/**
 * Formats an EGP monetary amount consistently in Arabic or English.
 * Returns a human-readable unavailable label when `amount` is `null` or `undefined`
 * (preserving accounting honesty — never coercing `null` to `0`).
 *
 * Always uses clear digit grouping (`1,250.00 ج.م` in Arabic, `EGP 1,250.00` in English)
 * designed to be rendered inside `<bdi dir="ltr">` or a bidi-isolated container so
 * negative signs, decimals, and currency symbols never scramble in RTL layouts.
 */
export function formatEgp(
  amount: number | null | undefined,
  lang: SupportedLocale,
  opts?: FormatEgpOptions,
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return (
      opts?.unavailableLabel ??
      opts?.unavailableText ??
      (lang === "ar" ? "غير متاح" : "Not available")
    );
  }

  const fractionDigits =
    opts?.fractionDigits ??
    opts?.maximumFractionDigits ??
    (opts?.compact ? 1 : 2);
  const absAmount = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";

  if (opts?.compact && absAmount >= 1_000) {
    const compactNum = new Intl.NumberFormat("en-US", {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(absAmount);
    return lang === "ar" ? `${sign}${compactNum} ج.م` : `${sign}EGP ${compactNum}`;
  }

  const formattedNum = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(absAmount);

  return lang === "ar" ? `${sign}${formattedNum} ج.م` : `${sign}EGP ${formattedNum}`;
}

export function formatNumberBidi(
  value: number | null | undefined,
  lang: SupportedLocale,
  opts?: {
    unavailableLabel?: string;
    maximumFractionDigits?: number;
    compact?: boolean;
    notation?: "compact" | "standard";
  },
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return opts?.unavailableLabel ?? (lang === "ar" ? "غير متاح" : "Not available");
  }
  const isCompact = opts?.compact || opts?.notation === "compact";
  return new Intl.NumberFormat("en-US", {
    notation: isCompact ? "compact" : "standard",
    maximumFractionDigits: opts?.maximumFractionDigits ?? (isCompact ? 1 : 2),
  }).format(value);
}

export function formatPercentBidi(
  value: number | null | undefined,
  lang: SupportedLocale,
  opts?: { signed?: boolean; unavailableLabel?: string; fractionDigits?: number },
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return opts?.unavailableLabel ?? (lang === "ar" ? "غير متاح" : "Not available");
  }
  const digits = opts?.fractionDigits ?? 1;
  const prefix = opts?.signed && value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(digits)}%`;
}

// ─── 2. Centralized Error Normalization (§2.7, §9.7) ──────────────────────────

export interface NormalizedUserError {
  message: string;
  code: string | null;
  isPermissionDenied: boolean;
  isNetworkError: boolean;
  isSchemaError: boolean;
  diagnosticDetail: string | null;
}

/**
 * Normalizes any thrown value (`Error`, Supabase `PostgrestError` plain object,
 * string, or unknown) into a safe, localized human-readable message.
 * Guarantees that `"[object Object]"` can NEVER appear in the UI.
 */
export function normalizeUserErrorMessage(
  cause: unknown,
  lang: SupportedLocale,
  fallbackAr = "تعذّر إتمام العملية المطلوبة حالياً. يرجى المحاولة مرة أخرى.",
  fallbackEn = "Unable to complete the requested operation right now. Please try again.",
): NormalizedUserError {
  const isAr = lang === "ar";
  let rawMessage = "";
  let code: string | null = null;
  let hint = "";

  if (cause instanceof Error) {
    rawMessage = cause.message || "";
    const anyErr = cause as unknown as Record<string, unknown>;
    if (typeof anyErr.code === "string") code = anyErr.code;
  } else if (typeof cause === "string") {
    rawMessage = cause.trim();
  } else if (cause && typeof cause === "object") {
    const obj = cause as Record<string, unknown>;
    if (typeof obj.code === "string") code = obj.code;
    if (typeof obj.message === "string") rawMessage = obj.message;
    else if (typeof obj.error_description === "string") rawMessage = obj.error_description;
    else if (typeof obj.error === "string") rawMessage = obj.error;
    else if (typeof obj.details === "string") rawMessage = obj.details;
    if (typeof obj.hint === "string") hint = obj.hint;
  }

  // Strip any accidental "[object Object]"
  if (rawMessage.includes("[object Object]")) {
    rawMessage = rawMessage.replace(/\[object Object\]/g, "").replace(/[:\-–—]\s*$/, "").trim();
  }

  const lower = rawMessage.toLowerCase();
  const isPermissionDenied =
    code === "42501" ||
    code === "PGRST301" ||
    lower.includes("permission denied") ||
    lower.includes("row-level security") ||
    lower.includes("unauthorized") ||
    lower.includes("forbidden");

  const isNetworkError =
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("network request failed") ||
    lower.includes("load failed");

  const isSchemaError =
    code === "42703" ||
    code === "42P01" ||
    code === "PGRST204" ||
    lower.includes("does not exist") ||
    lower.includes("could not find the table") ||
    lower.includes("schema cache");

  const diagnosticDetail = [code ? `code=${code}` : null, rawMessage || null, hint || null]
    .filter(Boolean)
    .join(" | ") || null;

  if (isPermissionDenied) {
    return {
      message: isAr
        ? "ليس لديك الصلاحية الكافية لتنفيذ هذا الإجراء أو عرض هذه السجلات."
        : "You do not have permission to perform this action or view these records.",
      code,
      isPermissionDenied: true,
      isNetworkError: false,
      isSchemaError: false,
      diagnosticDetail,
    };
  }

  if (isNetworkError) {
    return {
      message: isAr
        ? "تعذّر الاتصال بالخادم. يرجى التحقق من اتصال الإنترنت ثم إعادة المحاولة."
        : "Network connection error. Please check your internet connection and try again.",
      code,
      isPermissionDenied: false,
      isNetworkError: true,
      isSchemaError: false,
      diagnosticDetail,
    };
  }

  if (isSchemaError) {
    return {
      message: isAr
        ? "بعض حقول السجل قيد التحديث في قاعدة البيانات. تم التحويل للوضع المتوافق تلقائياً."
        : "A database schema field is being synchronized. Please refresh or contact the system administrator.",
      code,
      isPermissionDenied: false,
      isNetworkError: false,
      isSchemaError: true,
      diagnosticDetail,
    };
  }

  if (!rawMessage) {
    return {
      message: isAr ? fallbackAr : fallbackEn,
      code,
      isPermissionDenied: false,
      isNetworkError: false,
      isSchemaError: false,
      diagnosticDetail,
    };
  }

  return {
    message: rawMessage,
    code,
    isPermissionDenied: false,
    isNetworkError: false,
    isSchemaError: false,
    diagnosticDetail,
  };
}

// ─── 3. Centralized Finance Data-Gap Localization (§2.1) ──────────────────────

export interface LocalizedFinancialDataGap {
  diagnosticCode: string;
  severity: "high" | "medium" | "low" | "info";
  severityLabel: string;
  title: string;
  explanation: string;
  impact: string;
  actionLabel: string;
  actionPath: string;
}

const DATA_GAP_CATALOG: Record<
  string,
  {
    severity: "high" | "medium" | "low" | "info";
    titleAr: string;
    titleEn: string;
    explanationAr: string;
    explanationEn: string;
    impactAr: string;
    impactEn: string;
    actionLabelAr: string;
    actionLabelEn: string;
    actionPath: string;
  }
> = {
  no_product_costs: {
    severity: "high",
    titleAr: "لم يتم تسجيل تكلفة الشراء للأصناف المباعة",
    titleEn: "Missing unit purchase costs for sold items",
    explanationAr:
      "لا توجد أسعار تكلفة شراء مسجلة للأصناف التي تم بيعها خلال هذه الفترة.",
    explanationEn:
      "No historical purchase unit costs are recorded for the products sold in this period.",
    impactAr:
      "لا يمكن احتساب تكلفة البضاعة المباعة (COGS) أو مجمل الربح أو هامش الربح بدقة؛ تظهر هذه القيم كـ «غير متاح» بدلاً من الصفر لحماية دقة التقارير.",
    impactEn:
      "COGS, gross profit, and gross margin cannot be computed and remain 'Not available' rather than a fabricated zero.",
    actionLabelAr: "تسجيل تكاليف الأصناف",
    actionLabelEn: "Record Product Costs",
    actionPath: "/admin/finance?tab=costs",
  },
  partial_product_costs: {
    severity: "medium",
    titleAr: "تغطية جزئية لتكاليف شراء الأصناف",
    titleEn: "Partial product cost coverage",
    explanationAr:
      "بعض الأصناف المباعة في هذه الفترة ليس لها سعر تكلفة مسجل في سجل التكاليف.",
    explanationEn:
      "Some products sold in this period do not yet have a recorded purchase unit cost.",
    impactAr:
      "يتم عرض مجمل الربح كقيمة غير مكتملة حتى استكمال تكاليف باقي الأصناف المباعة.",
    impactEn:
      "Gross profit and margin require complete cost coverage across sold items.",
    actionLabelAr: "استكمال تكاليف الأصناف",
    actionLabelEn: "Complete Product Costs",
    actionPath: "/admin/finance?tab=costs",
  },
  no_expense_records: {
    severity: "medium",
    titleAr: "لا توجد مصروفات تشغيلية مسجلة في هذه الفترة",
    titleEn: "No operating expenses recorded for this period",
    explanationAr:
      "لم يتم إدخال أي مصروفات تشغيلية (إيجار، مرافق، رواتب، نقل) ضمن الفترة المحددة.",
    explanationEn:
      "No operating expense entries (rent, utilities, payroll, logistics) have been logged in the selected window.",
    impactAr:
      "صافي الربح التشغيلي بعد المصروفات يعتمد على تسجيل المصروفات الفعلية للفرع.",
    impactEn:
      "Contribution and net operating profit depend on logging actual operating expenses.",
    actionLabelAr: "تسجيل مصروف تشغيلي",
    actionLabelEn: "Record Operating Expense",
    actionPath: "/admin/finance?tab=expenses",
  },
  pending_refunds_not_settled: {
    severity: "medium",
    titleAr: "توجد طلبات استرداد ومرتجعات قيد المراجعة لم تُسوَّ مالياً بعد",
    titleEn: "Pending customer refunds awaiting settlement",
    explanationAr:
      "هناك مرتجعات معتمدة أو قيد الفحص لم يتم إغلاق حركتها المالية النهائية بعد.",
    explanationEn:
      "Approved or in-inspection return requests have not yet completed final refund settlement.",
    impactAr:
      "يتم عرض قيمة المرتجعات المعلقة بشكل مستقل ولا تُخصم مرتين من صافي الإيراد المحقق.",
    impactEn:
      "Pending refunds are tracked separately and never double-deducted from realized revenue.",
    actionLabelAr: "مراجعة المرتجعات والاسترداد",
    actionLabelEn: "Review Returns & Refunds",
    actionPath: "/admin/returns",
  },
  no_recognized_sales: {
    severity: "info",
    titleAr: "لا توجد مبيعات مسلَّمة ومحققة خلال الفترة المختارة",
    titleEn: "No delivered realized sales in the selected period",
    explanationAr:
      "لم تكتمل طلبات بحالة «تم التسليم» ضمن نطاق التاريخ المحدد.",
    explanationEn:
      "No orders reached the 'Delivered' realized state during the selected date window.",
    impactAr:
      "الطلبات قيد التجهيز أو التوصيل تظهر في «قيمة قيد التنفيذ» ولا تُحتسب كإيراد محقق إلا بعد التسليم.",
    impactEn:
      "In-flight orders remain in Pipeline Value and count toward Realized Revenue only upon delivery.",
    actionLabelAr: "متابعة الطلبات الجارية",
    actionLabelEn: "View Active Orders",
    actionPath: "/admin/orders",
  },
};

export function localizeFinancialDataGap(
  gap: { code: string; severity?: string; message?: string; count?: number },
  lang: SupportedLocale,
): LocalizedFinancialDataGap {
  const isAr = lang === "ar";
  const normalizedCode = (gap.code || "unknown_gap").trim().toLowerCase();
  const known = DATA_GAP_CATALOG[normalizedCode];

  const severity = (
    known?.severity ??
    (gap.severity === "high" || gap.severity === "medium" || gap.severity === "low" || gap.severity === "info"
      ? gap.severity
      : "medium")
  ) as "high" | "medium" | "low" | "info";

  const severityLabels: Record<"high" | "medium" | "low" | "info", { ar: string; en: string }> = {
    high: { ar: "أولوية قصوى", en: "High Priority" },
    medium: { ar: "تنبيه محاسبي", en: "Accounting Notice" },
    low: { ar: "ملاحظة", en: "Low Priority" },
    info: { ar: "معلومة", en: "Info" },
  };

  if (known) {
    return {
      diagnosticCode: gap.code,
      severity,
      severityLabel: isAr ? severityLabels[severity].ar : severityLabels[severity].en,
      title: isAr ? known.titleAr : known.titleEn,
      explanation: isAr ? known.explanationAr : known.explanationEn,
      impact: isAr ? known.impactAr : known.impactEn,
      actionLabel: isAr ? known.actionLabelAr : known.actionLabelEn,
      actionPath: known.actionPath,
    };
  }

  return {
    diagnosticCode: gap.code,
    severity,
    severityLabel: isAr ? severityLabels[severity].ar : severityLabels[severity].en,
    title: isAr ? "ملاحظة حول اكتمال البيانات المحاسبية" : "Financial data completeness notice",
    explanation: isAr
      ? "بعض السجلات المساندة لهذه الفترة لم تكتمل بعد في الدفاتر التشغيلية."
      : gap.message || "Some supporting records for this period are not yet complete.",
    impact: isAr
      ? "قد تظهر بعض المؤشرات المشتقة كـ «غير متاح» لحين استكمال السجلات المصدرية."
      : "Derived metrics may remain 'Not available' until source records are completed.",
    actionLabel: isAr ? "فتح غرفة المالية" : "Open Finance Cockpit",
    actionPath: "/admin/finance",
  };
}

// ─── 4. Human-Friendly AI Capability & Action Localization (§2.6, §4A) ────────

export interface LocalizedAiCapabilityMeta {
  title: string;
  domainLabel: string;
  description: string;
  riskLabel: string;
  requiresApproval: boolean;
}

const AI_CAPABILITY_CATALOG: Record<
  string,
  {
    titleAr: string;
    titleEn: string;
    domainAr: string;
    domainEn: string;
    descAr: string;
    descEn: string;
    requiresApproval: boolean;
  }
> = {
  admin_metrics_summary: {
    titleAr: "تحليل المؤشرات التشغيلية والطلبات الحية",
    titleEn: "Operational KPIs & Live Orders Analysis",
    domainAr: "العمليات والطلبات",
    domainEn: "Operations & Orders",
    descAr: "قراءة ملخص الطلبات، المبيعات المحققة، وحالة التنفيذ من قاعدة البيانات المعتمدة.",
    descEn: "Reads live order counts, realized sales, and fulfillment pipeline from authoritative records.",
    requiresApproval: false,
  },
  get_financial_summary: {
    titleAr: "تقرير الأداء المالي ومجمل الربح والمصروفات",
    titleEn: "Financial Summary, Gross Profit & Expenses Report",
    domainAr: "الإدارة المالية",
    domainEn: "Finance & Accounting",
    descAr: "تحليل الإيراد المحقق، تكلفة البضاعة المباعة، المصروفات، والفجوات المحاسبية.",
    descEn: "Analyzes realized revenue, COGS, operating expenses, and accounting data gaps.",
    requiresApproval: false,
  },
  get_sales_mix: {
    titleAr: "تحليل مزيج المبيعات والأصناف الأعلى إيراداً",
    titleEn: "Product Sales Mix & Top Revenue Contributors",
    domainAr: "المبيعات والأصناف",
    domainEn: "Sales & Catalog",
    descAr: "ترتيب الأصناف المباعة حسب الإيراد والكمية ومساهمة الربح.",
    descEn: "Ranks sold products by realized revenue, units sold, and gross profit contribution.",
    requiresApproval: false,
  },
  get_expiry_report: {
    titleAr: "فحص التشغيلات القريبة من انتهاء الصلاحية والمنتهية",
    titleEn: "Batch Expiry Risk & Quarantine Report",
    domainAr: "التشغيلات والصلاحية (FEFO)",
    domainEn: "Batches & Expiry (FEFO)",
    descAr: "حصر التشغيلات التي قاربت على الانتهاء أو انتهت صلاحيتها وقيمتها المالية.",
    descEn: "Identifies expiring and expired inventory lots and their cost exposure.",
    requiresApproval: false,
  },
  get_stock_movement_feed: {
    titleAr: "مراجعة دفتر حركات وتسويات المخزون",
    titleEn: "Stock Movement & Adjustments Audit Ledger",
    domainAr: "حركة المخزون",
    domainEn: "Inventory Ledger",
    descAr: "استعراض آخر حركات الإضافة والخصم والحجز والتسوية المخزنية.",
    descEn: "Reviews recent stock receipts, deductions, reservations, and shelf adjustments.",
    requiresApproval: false,
  },
  allocate_batches_fefo: {
    titleAr: "محاكاة خطة الصرف حسب الأقرب انتهاءً (FEFO)",
    titleEn: "FEFO Batch Allocation Simulation",
    domainAr: "تخصيص التشغيلات",
    domainEn: "FEFO Allocation",
    descAr: "معاينة التشغيلات التي سيتم السحب منها أولاً دون تحريك الرصيد الفعلي.",
    descEn: "Simulates which earliest-expiry lots will be picked first without mutating stock.",
    requiresApproval: false,
  },
  set_product_cost: {
    titleAr: "تحديث تكلفة الشراء المعيارية لصنف",
    titleEn: "Update Product Purchase Unit Cost",
    domainAr: "تكاليف الأصناف",
    domainEn: "Product Costing",
    descAr: "تسجيل أو تعديل تكلفة الوحدة للصنف لحساب تكلفة البضاعة المباعة ومجمل الربح.",
    descEn: "Updates the authoritative unit cost of a product for COGS and margin calculation.",
    requiresApproval: true,
  },
  record_expense: {
    titleAr: "تسجيل قيد مصروف تشغيلي جديد",
    titleEn: "Record Operating Expense Entry",
    domainAr: "المصروفات التشغيلية",
    domainEn: "Operating Expenses",
    descAr: "إضافة مصروف تشغيلي موثق (إيجار، مرافق، رواتب، توريدات) في الدفتر المالي.",
    descEn: "Logs an audited operating expense entry in the financial ledger.",
    requiresApproval: true,
  },
  adjust_inventory: {
    titleAr: "تنفيذ تسوية مخزنية مدققة للرصيد الفعلي",
    titleEn: "Execute Audited Stock Balance Adjustment",
    domainAr: "تسويات المخزون",
    domainEn: "Stock Adjustments",
    descAr: "تعديل رصيد الصنف بالزيادة أو العجز مع تسجيل السبب في سجل الحركات.",
    descEn: "Applies a signed stock quantity adjustment with mandatory reason in the movement ledger.",
    requiresApproval: true,
  },
};

export function localizeAiCapabilityMeta(
  capabilityKey: string,
  lang: SupportedLocale,
): LocalizedAiCapabilityMeta {
  const isAr = lang === "ar";
  const cleanKey = (capabilityKey || "").trim().toLowerCase();
  const item = AI_CAPABILITY_CATALOG[cleanKey];

  if (item) {
    return {
      title: isAr ? item.titleAr : item.titleEn,
      domainLabel: isAr ? item.domainAr : item.domainEn,
      description: isAr ? item.descAr : item.descEn,
      riskLabel: item.requiresApproval
        ? isAr
          ? "إجراء تنفيذي — يتطلب معاينة وتأكيد"
          : "Write Action — Preview & Approval Required"
        : isAr
          ? "استعلام تحليلي آمن (قراءة فقط)"
          : "Safe Analytical Query (Read-Only)",
      requiresApproval: item.requiresApproval,
    };
  }

  return {
    title: isAr ? "عملية تحليلية وتشغيلية موحدة" : "Unified Business Operation",
    domainLabel: isAr ? "عمليات الصيدلية" : "Pharmacy Operations",
    description: isAr
      ? "استعلام أو إجراء تشغيلي خاضع لصلاحيات الدور الحالي وسجل التدقيق."
      : "Role-scoped operational query or action governed by audit policy.",
    riskLabel: isAr ? "خاضع لسياسة الصلاحيات" : "Role-Governed",
    requiresApproval: false,
  };
}

// ─── 5. QA / Synthetic Test Fixture Detection (§2.10) ─────────────────────────

const QA_FIXTURE_PATTERNS = [
  /\bqa\b/i,
  /workflow\s*test/i,
  /release\s*gate/i,
  /test\s*only/i,
  /staging[-\s]*harness/i,
  /synthetic[-\s]*fixture/i,
  /smoke[-\s]*test/i,
  /e2e[-\s]*test/i,
];

/**
 * Returns `true` if an order record matches known synthetic QA / Release-Gate
 * test fixture markers so operational views can segregate test fixtures from
 * real customer orders by default without deleting database records.
 */
export function isSyntheticQaOrder(order: {
  id?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  note?: string | null;
  address?: string | null;
}): boolean {
  const fields = [
    order.customerName ?? "",
    order.note ?? "",
    order.address ?? "",
  ];
  return fields.some((field) => QA_FIXTURE_PATTERNS.some((re) => re.test(field)));
}
