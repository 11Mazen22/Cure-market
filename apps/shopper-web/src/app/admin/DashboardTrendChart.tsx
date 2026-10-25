/**
 * DashboardTrendChart.tsx
 * Responsive ComposedChart (bar + line) for the dashboard overview with
 * explicit dual-axis unit labels, bidi-safe currency/number formatting,
 * and an accessible tabular view toggle (§2.2, §2.3).
 */

import { memo, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatEgp, formatNumberBidi } from "../../lib/adminFormatting";

type DataPoint = {
  day: string;
  label: string;
  orders: number;
  sales: number;
};

type DashboardTrendChartProps = {
  data: DataPoint[];
  lang: "ar" | "en";
  formatCompactNumber: (value: number, lang: "ar" | "en") => string;
};

// ─── Custom Tooltip ───────────────────────────────────────────────────────────

function ChartTooltip({
  active,
  payload,
  label,
  lang,
}: {
  active?: boolean;
  payload?: Array<{ name: string; dataKey?: string; value: number; color: string }>;
  label?: string;
  lang: "ar" | "en";
}) {
  if (!active || !payload?.length) return null;

  return (
    <div className="min-w-[12rem] rounded-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur-sm">
      <p className="mb-2 text-xs font-black uppercase tracking-wider text-slate-500">
        {label}
      </p>
      <div className="space-y-1.5">
        {payload.map((entry) => {
          const isRevenue =
            entry.dataKey === "sales" ||
            entry.name.includes("الإيراد") ||
            entry.name.includes("Revenue");
          return (
            <div key={entry.name} className="flex items-center justify-between gap-6">
              <div className="flex items-center gap-1.5">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: entry.color }}
                />
                <span className="text-xs font-semibold text-slate-600">{entry.name}</span>
              </div>
              <bdi dir="ltr" className="font-mono text-xs font-black tabular-nums text-slate-900">
                {isRevenue
                  ? formatEgp(entry.value, lang, { maximumFractionDigits: 0 })
                  : formatNumberBidi(entry.value, lang)}
              </bdi>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Custom Legend ────────────────────────────────────────────────────────────

function ChartLegend({
  payload,
}: {
  payload?: Array<{ value: string; color: string }>;
}) {
  if (!payload?.length) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-5 pt-3">
      {payload.map((entry) => (
        <div key={entry.value} className="flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-2.5 rounded-sm"
            style={{ backgroundColor: entry.color }}
          />
          <span className="text-xs font-bold text-slate-600">{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

function DashboardTrendChartComponent({
  data,
  lang,
  formatCompactNumber,
}: DashboardTrendChartProps) {
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");

  const ordersLabel = lang === "ar" ? "عدد الطلبات (طلب)" : "Orders (count)";
  const revenueLabel = lang === "ar" ? "الإيراد (ج.م)" : "Revenue (EGP)";

  return (
    <div className="space-y-3">
      {/* Dual-axis unit legend + accessible table toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2">
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-teal-600" />
            {lang === "ar" ? "المحور الأيسر: عدد الطلبات" : "Left Axis: Orders Count"}
          </span>
          <span className="text-slate-300">|</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-900" />
            {lang === "ar" ? "المحور الأيمن: الإيراد (ج.م)" : "Right Axis: Revenue (EGP)"}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setViewMode((prev) => (prev === "chart" ? "table" : "chart"))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 shadow-xs transition hover:bg-slate-50"
        >
          {viewMode === "chart"
            ? lang === "ar"
              ? "عرض الجدول الرقمي"
              : "Tabular View"
            : lang === "ar"
              ? "العرض البياني"
              : "Chart View"}
        </button>
      </div>

      {viewMode === "table" ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 text-start font-bold">
                  {lang === "ar" ? "اليوم" : "Day"}
                </th>
                <th className="px-4 py-2.5 text-end font-bold">
                  {ordersLabel}
                </th>
                <th className="px-4 py-2.5 text-end font-bold">
                  {revenueLabel}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((row) => (
                <tr key={row.day || row.label} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-semibold text-slate-800">
                    {row.label}{" "}
                    {row.day && row.day !== row.label ? (
                      <bdi dir="ltr" className="ms-1 text-[11px] text-slate-400">
                        ({row.day})
                      </bdi>
                    ) : null}
                  </td>
                  <td className="px-4 py-2.5 text-end">
                    <bdi dir="ltr" className="font-mono font-bold tabular-nums text-teal-700">
                      {formatNumberBidi(row.orders, lang)}
                    </bdi>
                  </td>
                  <td className="px-4 py-2.5 text-end">
                    <bdi dir="ltr" className="font-mono font-bold tabular-nums text-slate-900">
                      {formatEgp(row.sales, lang, { maximumFractionDigits: 0 })}
                    </bdi>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="h-[20rem] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={data}
              margin={{ top: 12, right: 12, left: -4, bottom: 0 }}
            >
              <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" />

              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={false}
                tickMargin={10}
                interval={0}
                tick={{ fontSize: 11, fontWeight: 700, fill: "#64748b" }}
              />

              {/* Left Y axis – orders (integer count) */}
              <YAxis
                yAxisId="orders"
                allowDecimals={false}
                tickLine={false}
                axisLine={false}
                width={32}
                tick={{ fontSize: 11, fontWeight: 700, fill: "#0d9488" }}
              />

              {/* Right Y axis – revenue (EGP) */}
              <YAxis
                yAxisId="sales"
                orientation="right"
                tickLine={false}
                axisLine={false}
                width={56}
                tick={{ fontSize: 11, fontWeight: 700, fill: "#334155" }}
                tickFormatter={(v) => formatCompactNumber(Number(v), lang)}
              />

              <Tooltip
                content={({ active, payload, label }) => (
                  <ChartTooltip
                    active={active}
                    payload={
                      payload as Array<{
                        name: string;
                        dataKey?: string;
                        value: number;
                        color: string;
                      }>
                    }
                    label={label as string}
                    lang={lang}
                  />
                )}
              />

              <Legend
                content={({ payload }) =>
                  ChartLegend({
                    payload: payload as Array<{ value: string; color: string }>,
                  })
                }
              />

              <Bar
                yAxisId="orders"
                dataKey="orders"
                name={ordersLabel}
                fill="#0d9488"
                radius={[8, 8, 3, 3]}
                maxBarSize={42}
                fillOpacity={0.9}
              />

              <Line
                yAxisId="sales"
                type="monotone"
                dataKey="sales"
                name={revenueLabel}
                stroke="#0f172a"
                strokeWidth={2.5}
                dot={{ r: 4, fill: "#0f172a", strokeWidth: 0 }}
                activeDot={{ r: 6, fill: "#0d9488", strokeWidth: 0 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

export default memo(DashboardTrendChartComponent);
