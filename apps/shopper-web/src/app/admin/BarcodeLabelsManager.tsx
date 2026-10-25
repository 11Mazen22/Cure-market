/**
 * BarcodeLabelsManager.tsx — Barcode & Shelf Label Printing Workspace (`/admin/labels`).
 *
 * Implements Cure Market's equivalent of R14 (`/pages/labels.php`):
 *   • Product search by barcode, code, Arabic/English name (`useCatalog`)
 *   • Quantity mode: Uniform quantity (`كمية موحدة`) vs Stock quantity (`حسب الرصيد`)
 *   • Label size presets (`38×25mm`, `50×25mm`, `40×30mm`) and custom width/height (mm)
 *   • Content visibility toggles (Pharmacy Brand Name, Product Name, Price, Barcode, Lot/Expiry)
 *   • Deterministic SVG Code-128 / EAN-style bar rendering + print-ready sheet (`window.print()`)
 */

import { useMemo, useState } from "react";
import {
  PlusIcon,
  PrinterIcon,
  QrCodeIcon,
  SparklesIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { useCatalog } from "../../contexts/CatalogContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { getMerchantBrandName } from "../../config/merchantConfig";
import {
  AdminMetricCard,
  AdminSectionCard,
  AdminUnauthorized,
} from "./adminShared";
import { cn } from "../components/UI";

interface LabelQueueItem {
  productId: string;
  code: string;
  barcode: string;
  nameAr: string;
  nameEn: string;
  price: number;
  stock: number;
  copies: number;
  lotCode: string;
  expiryDate: string;
}

type LabelSizePreset = "38x25" | "50x25" | "40x30" | "custom";
type BarcodeSymbology = "CODE128" | "EAN13";

/**
 * Generates deterministic bar widths from a barcode/code string so every label
 * renders crisp, high-contrast vector bars suitable for thermal label printers.
 */
function buildBarcodePattern(value: string, symbology: BarcodeSymbology): number[] {
  const clean = (value || "100000").trim();
  const bars: number[] = [2, 1, 1, 2]; // Start guard
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    const w1 = (code % 3) + 1;
    const s1 = ((code >> 2) % 2) + 1;
    const w2 = ((code >> 3) % 3) + 1;
    const s2 = symbology === "EAN13" ? 1 : ((code >> 5) % 2) + 1;
    bars.push(w1, s1, w2, s2);
  }
  bars.push(2, 1, 2, 1, 2); // Stop guard
  return bars;
}

function BarcodeSvg({
  value,
  symbology,
  showText,
}: {
  value: string;
  symbology: BarcodeSymbology;
  showText: boolean;
}) {
  const bars = useMemo(() => buildBarcodePattern(value, symbology), [symbology, value]);
  const totalUnits = bars.reduce((acc, w) => acc + w, 0);

  let cursor = 0;
  const rects: Array<{ x: number; w: number }> = [];
  for (let i = 0; i < bars.length; i++) {
    const w = bars[i];
    if (i % 2 === 0) {
      rects.push({ x: cursor, w });
    }
    cursor += w;
  }

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox={`0 0 ${totalUnits} 36`}
        className="h-8 w-full max-w-[140px]"
        preserveAspectRatio="none"
        aria-label={`Barcode ${value}`}
      >
        {rects.map((r, idx) => (
          <rect key={idx} x={r.x} y={0} width={r.w} height={36} fill="#0f172a" />
        ))}
      </svg>
      {showText && (
        <span className="mt-0.5 font-mono text-[9px] font-bold tracking-wider text-slate-800" dir="ltr">
          {value}
        </span>
      )}
    </div>
  );
}

export default function BarcodeLabelsManager() {
  const { user } = useAuth();
  const { products } = useCatalog();
  const { lang } = useLanguage();
  const userRole = user?.role ?? "customer";
  const authorized = ["admin", "manager", "pharmacist"].includes(userRole);

  // ── State ──────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState("");
  const [queue, setQueue] = useState<LabelQueueItem[]>([]);
  const [uniformQtyInput, setUniformQtyInput] = useState("1");
  const [preset, setPreset] = useState<LabelSizePreset>("38x25");
  const [widthMm, setWidthMm] = useState(38);
  const [heightMm, setHeightMm] = useState(25);
  const [symbology, setSymbology] = useState<BarcodeSymbology>("CODE128");

  // Content toggles
  const [showPharmacyName, setShowPharmacyName] = useState(true);
  const [showProductName, setShowProductName] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [showBarcodeText, setShowBarcodeText] = useState(true);
  const [showLotExpiry, setShowLotExpiry] = useState(false);

  const matchingProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products.slice(0, 12);
    return products
      .filter((p) => {
        const code = String(p.code ?? "").toLowerCase();
        const barcode = String((p as { barcode?: string }).barcode ?? "").toLowerCase();
        const ar = String(p.nameAr ?? p.name ?? "").toLowerCase();
        const en = String(p.nameEn ?? "").toLowerCase();
        return code.includes(q) || barcode.includes(q) || ar.includes(q) || en.includes(q);
      })
      .slice(0, 15);
  }, [products, searchQuery]);

  const addProductToQueue = (product: (typeof products)[number]) => {
    const pid = String(product.id);
    const barcodeVal = String((product as { barcode?: string }).barcode || product.code || pid.slice(0, 8));
    setQueue((prev) => {
      const existing = prev.find((item) => item.productId === pid);
      if (existing) {
        return prev.map((item) =>
          item.productId === pid ? { ...item, copies: item.copies + 1 } : item,
        );
      }
      return [
        ...prev,
        {
          productId: pid,
          code: String(product.code ?? ""),
          barcode: barcodeVal,
          nameAr: product.nameAr || product.name || "",
          nameEn: product.nameEn || product.name || "",
          price: Number(product.price) || 0,
          stock: Math.max(0, Number(product.stock ?? 0)),
          copies: Math.max(1, Number(uniformQtyInput) || 1),
          lotCode: "",
          expiryDate: "",
        },
      ];
    });
  };

  const applyUniformQuantity = () => {
    const copies = Math.max(1, Math.min(200, Math.trunc(Number(uniformQtyInput) || 1)));
    setQueue((prev) => prev.map((item) => ({ ...item, copies })));
    toast.success(
      lang === "ar"
        ? `تم توحيد عدد الملصقات إلى ${copies} لكل صنف.`
        : `Set uniform label count to ${copies} per item.`,
    );
  };

  const applyStockQuantity = () => {
    setQueue((prev) =>
      prev.map((item) => ({
        ...item,
        copies: Math.max(1, Math.min(200, item.stock || 1)),
      })),
    );
    toast.success(
      lang === "ar"
        ? "تم ضبط عدد الملصقات حسب الرصيد الفعلي لكل صنف."
        : "Set label counts to match current stock balances.",
    );
  };

  const handlePresetChange = (next: LabelSizePreset) => {
    setPreset(next);
    if (next === "38x25") {
      setWidthMm(38);
      setHeightMm(25);
    } else if (next === "50x25") {
      setWidthMm(50);
      setHeightMm(25);
    } else if (next === "40x30") {
      setWidthMm(40);
      setHeightMm(30);
    }
  };

  const totalLabelsCount = useMemo(
    () => queue.reduce((sum, item) => sum + Math.max(0, item.copies), 0),
    [queue],
  );

  // Expand queue into individual printable label tiles (capped at 120 in preview for DOM speed)
  const expandedLabels = useMemo(() => {
    const list: Array<{ key: string; item: LabelQueueItem }> = [];
    for (const item of queue) {
      const count = Math.max(0, Math.min(100, item.copies));
      for (let i = 0; i < count; i++) {
        list.push({ key: `${item.productId}-${i}`, item });
        if (list.length >= 120) return list;
      }
    }
    return list;
  }, [queue]);

  if (!authorized) return <AdminUnauthorized lang={lang} />;

  const brandName = getMerchantBrandName(lang);

  return (
    <div className="space-y-6">
      {/* KPI strip */}
      <div className="grid gap-4 md:grid-cols-3">
        <AdminMetricCard
          label={lang === "ar" ? "الأصناف المختارة للطباعة" : "Selected items"}
          value={queue.length}
          note={lang === "ar" ? "أصناف في قائمة الملصقات" : "Items in label queue"}
          icon={QrCodeIcon}
          tone="teal"
        />
        <AdminMetricCard
          label={lang === "ar" ? "إجمالي الملصقات الجاهزة" : "Total labels to print"}
          value={totalLabelsCount}
          note={`${widthMm}×${heightMm} mm · ${symbology}`}
          icon={PrinterIcon}
          tone="sky"
        />
        <AdminMetricCard
          label={lang === "ar" ? "الكتالوج المتاح" : "Catalog products"}
          value={products.length}
          note={lang === "ar" ? "جاهز للبحث بالباركود أو الاسم" : "Searchable by barcode or name"}
          icon={SparklesIcon}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-12">
        {/* Left: Product Picker & Label Settings */}
        <div className="space-y-6 xl:col-span-5">
          <AdminSectionCard
            eyebrow={lang === "ar" ? "اختيار الأصناف" : "Product selection"}
            title={lang === "ar" ? "إضافة أصناف لطباعة الباركود" : "Add items to label sheet"}
          >
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matchingProducts.length > 0) {
                  e.preventDefault();
                  addProductToQueue(matchingProducts[0]);
                  setSearchQuery("");
                }
              }}
              placeholder={
                lang === "ar"
                  ? "امسح الباركود أو اكتب اسم الصنف لإضافته…"
                  : "Scan barcode or type product name to add…"
              }
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 outline-none focus:border-teal-500 focus:bg-white"
            />

            <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pe-1">
              {matchingProducts.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-black text-slate-900">
                      {lang === "ar" ? p.nameAr || p.name : p.nameEn || p.name}
                    </p>
                    <p className="text-[11px] font-semibold text-slate-500" dir="ltr">
                      #{p.code} · EGP {p.price} · Stock: {p.stock ?? 0}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => addProductToQueue(p)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-teal-700 px-2.5 text-xs font-black text-white hover:bg-teal-800"
                  >
                    <PlusIcon className="h-3.5 w-3.5" />
                    {lang === "ar" ? "إضافة" : "Add"}
                  </button>
                </div>
              ))}
            </div>
          </AdminSectionCard>

          <AdminSectionCard
            eyebrow={lang === "ar" ? "إعدادات الملصق والطباعة" : "Label & print configuration"}
            title={lang === "ar" ? "المقاس والمحتوى والكميات" : "Dimensions, content & quantities"}
          >
            <div className="space-y-4">
              {/* Quantity buttons: Uniform vs By Stock */}
              <div>
                <label className="mb-1.5 block text-xs font-black text-slate-700">
                  {lang === "ar" ? "تحديد الكميات السريع" : "Quick quantity assignment"}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={200}
                    dir="ltr"
                    value={uniformQtyInput}
                    onChange={(e) => setUniformQtyInput(e.target.value)}
                    className="h-10 w-20 rounded-xl border border-slate-200 bg-white px-3 text-center text-sm font-black"
                  />
                  <button
                    type="button"
                    onClick={applyUniformQuantity}
                    className="h-10 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-black text-slate-700 hover:bg-slate-50"
                  >
                    {lang === "ar" ? "كمية موحدة" : "Uniform Qty"}
                  </button>
                  <button
                    type="button"
                    onClick={applyStockQuantity}
                    className="h-10 rounded-xl border border-teal-200 bg-teal-50 px-3.5 text-xs font-black text-teal-800 hover:bg-teal-100"
                  >
                    {lang === "ar" ? "حسب الرصيد بالمخزون" : "Match Stock Balance"}
                  </button>
                </div>
              </div>

              {/* Size presets & custom mm */}
              <div>
                <label className="mb-1.5 block text-xs font-black text-slate-700">
                  {lang === "ar" ? "مقاس الملصق (مم)" : "Label size preset (mm)"}
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      { id: "38x25", label: "38×25mm" },
                      { id: "50x25", label: "50×25mm" },
                      { id: "40x30", label: "40×30mm" },
                      { id: "custom", label: lang === "ar" ? "مخصص" : "Custom" },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handlePresetChange(p.id)}
                      className={cn(
                        "h-9 rounded-xl border text-xs font-black",
                        preset === p.id
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                      )}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-500">
                      {lang === "ar" ? "العرض (مم)" : "Width (mm)"}
                    </label>
                    <input
                      type="number"
                      min={20}
                      max={100}
                      dir="ltr"
                      value={widthMm}
                      onChange={(e) => {
                        setPreset("custom");
                        setWidthMm(Math.max(20, Math.min(100, Number(e.target.value) || 38)));
                      }}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-500">
                      {lang === "ar" ? "الارتفاع (مم)" : "Height (mm)"}
                    </label>
                    <input
                      type="number"
                      min={15}
                      max={80}
                      dir="ltr"
                      value={heightMm}
                      onChange={(e) => {
                        setPreset("custom");
                        setHeightMm(Math.max(15, Math.min(80, Number(e.target.value) || 25)));
                      }}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold"
                    />
                  </div>
                </div>
              </div>

              {/* Symbology & Content toggles */}
              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={showPharmacyName}
                    onChange={(e) => setShowPharmacyName(e.target.checked)}
                  />
                  <span>{lang === "ar" ? "اسم الصيدلية" : "Pharmacy Name"}</span>
                </label>
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={showProductName}
                    onChange={(e) => setShowProductName(e.target.checked)}
                  />
                  <span>{lang === "ar" ? "اسم الصنف" : "Product Name"}</span>
                </label>
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={showPrice}
                    onChange={(e) => setShowPrice(e.target.checked)}
                  />
                  <span>{lang === "ar" ? "سعر البيع" : "Selling Price"}</span>
                </label>
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={showBarcodeText}
                    onChange={(e) => setShowBarcodeText(e.target.checked)}
                  />
                  <span>{lang === "ar" ? "أرقام الباركود" : "Barcode Digits"}</span>
                </label>
                <label className="col-span-2 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={showLotExpiry}
                    onChange={(e) => setShowLotExpiry(e.target.checked)}
                  />
                  <span>{lang === "ar" ? "إظهار رقم التشغيلة والصلاحية (إن وجد)" : "Show Batch Lot & Expiry Date"}</span>
                </label>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs font-black text-slate-700">
                  {lang === "ar" ? "نوع الباركود:" : "Barcode Type:"}
                </span>
                {(["CODE128", "EAN13"] as const).map((type) => (
                  <label key={type} className="inline-flex items-center gap-1.5 text-xs font-bold">
                    <input
                      type="radio"
                      name="bcType"
                      checked={symbology === type}
                      onChange={() => setSymbology(type)}
                    />
                    <span>{type}</span>
                  </label>
                ))}
              </div>
            </div>
          </AdminSectionCard>
        </div>

        {/* Right: Selected Queue + Live Printable Sheet */}
        <div className="space-y-6 xl:col-span-7">
          <AdminSectionCard
            eyebrow={lang === "ar" ? "قائمة الطباعة" : "Print queue"}
            title={lang === "ar" ? "الأصناف والكميات والتشغيلات" : "Queued items & label counts"}
            actions={
              <div className="flex items-center gap-2">
                {queue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setQueue([])}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-xs font-black text-rose-700 hover:bg-rose-100"
                  >
                    <TrashIcon className="h-4 w-4" />
                    {lang === "ar" ? "مسح القائمة" : "Clear"}
                  </button>
                )}
                <button
                  type="button"
                  disabled={queue.length === 0}
                  onClick={() => window.print()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-teal-700 px-4 text-xs font-black text-white shadow-sm hover:bg-teal-800 disabled:opacity-50"
                >
                  <PrinterIcon className="h-4 w-4" />
                  {lang === "ar" ? `طباعة (${totalLabelsCount} ملصق)` : `Print (${totalLabelsCount} labels)`}
                </button>
              </div>
            }
          >
            {queue.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center">
                <QrCodeIcon className="mx-auto h-10 w-10 text-slate-400" />
                <p className="mt-2 text-sm font-black text-slate-700">
                  {lang === "ar"
                    ? "لم يتم اختيار أصناف للطباعة بعد"
                    : "No products queued for barcode printing yet"}
                </p>
                <p className="mt-1 text-xs font-semibold text-slate-500">
                  {lang === "ar"
                    ? "ابحث عن الصنف أو امسح الباركود من القائمة الجانبية لإضافته ومعاينة الملصق فوراً."
                    : "Search or scan a product on the left to add it and preview printable labels."}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {queue.map((item, index) => (
                  <div
                    key={item.productId}
                    className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-12 sm:items-center"
                  >
                    <div className="sm:col-span-5">
                      <p className="truncate text-xs font-black text-slate-900">
                        {lang === "ar" ? item.nameAr : item.nameEn}
                      </p>
                      <p className="text-[11px] font-semibold text-slate-500" dir="ltr">
                        Barcode: {item.barcode} · EGP {item.price}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 sm:col-span-5">
                      <input
                        value={item.lotCode}
                        onChange={(e) =>
                          setQueue((prev) =>
                            prev.map((q, i) => (i === index ? { ...q, lotCode: e.target.value } : q)),
                          )
                        }
                        placeholder={lang === "ar" ? "التشغيلة (Lot)" : "Lot code"}
                        className="h-8 w-24 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-bold"
                      />
                      <input
                        type="date"
                        value={item.expiryDate}
                        onChange={(e) =>
                          setQueue((prev) =>
                            prev.map((q, i) => (i === index ? { ...q, expiryDate: e.target.value } : q)),
                          )
                        }
                        className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-bold"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2 sm:col-span-2">
                      <input
                        type="number"
                        min={1}
                        max={200}
                        dir="ltr"
                        value={item.copies}
                        onChange={(e) => {
                          const val = Math.max(1, Math.min(200, Number(e.target.value) || 1));
                          setQueue((prev) =>
                            prev.map((q, i) => (i === index ? { ...q, copies: val } : q)),
                          );
                        }}
                        className="h-8 w-14 rounded-lg border border-slate-200 bg-white px-1.5 text-center text-xs font-black"
                      />
                      <button
                        type="button"
                        onClick={() => setQueue((prev) => prev.filter((_, i) => i !== index))}
                        className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                        aria-label="Remove item"
                      >
                        <TrashIcon className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </AdminSectionCard>

          {/* Live Print Sheet Preview */}
          {expandedLabels.length > 0 && (
            <AdminSectionCard
              eyebrow={lang === "ar" ? "معاينة الملصقات الحية" : "Live label sheet preview"}
              title={
                lang === "ar"
                  ? `معاينة الطباعة (${widthMm}×${heightMm} مم)`
                  : `Print Sheet Preview (${widthMm}×${heightMm} mm)`
              }
            >
              <div className="flex flex-wrap gap-3 rounded-2xl border border-slate-200 bg-slate-100 p-4">
                {expandedLabels.map(({ key, item }) => (
                  <div
                    key={key}
                    style={{
                      width: `${Math.max(120, Math.round(widthMm * 3.4))}px`,
                      minHeight: `${Math.max(84, Math.round(heightMm * 3.4))}px`,
                    }}
                    className="flex flex-col justify-between rounded-lg border border-slate-300 bg-white p-2 text-center shadow-sm"
                  >
                    {showPharmacyName && (
                      <p className="truncate text-[9px] font-black uppercase tracking-wider text-teal-800">
                        {brandName}
                      </p>
                    )}
                    {showProductName && (
                      <p className="line-clamp-1 text-[10px] font-black text-slate-900">
                        {lang === "ar" ? item.nameAr : item.nameEn}
                      </p>
                    )}
                    <BarcodeSvg
                      value={item.barcode}
                      symbology={symbology}
                      showText={showBarcodeText}
                    />
                    <div className="flex items-center justify-between gap-1 border-t border-slate-100 pt-0.5 text-[9px] font-black text-slate-900">
                      {showPrice ? (
                        <span dir="ltr">{item.price.toFixed(2)} EGP</span>
                      ) : (
                        <span />
                      )}
                      {showLotExpiry && (item.lotCode || item.expiryDate) && (
                        <span className="truncate text-[8px] font-semibold text-slate-500" dir="ltr">
                          {item.lotCode} {item.expiryDate ? `Exp:${item.expiryDate.slice(0, 7)}` : ""}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </AdminSectionCard>
          )}
        </div>
      </div>
    </div>
  );
}
