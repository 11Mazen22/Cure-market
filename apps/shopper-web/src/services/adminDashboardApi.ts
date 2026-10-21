import { getSupabaseClient } from "../lib/supabaseClient";
import { fetchDirectorySummary } from "./adminUsersApi";
import type {
  DashboardStats,
  DashboardSeriesPoint,
  StaffMember,
  StaffStatus,
} from "./googleSheetsApi";

type OrdersDashboardRow = {
  total_orders: number;
  total_sales:  number;
  orders_by_day: Array<{ day: string; orders: number; sales: number }> | null;
  realized_revenue?: number | null;
  net_revenue?: number | null;
  booked_order_value?: number;
  pipeline_value?: number;
  cancelled_value?: number;
  refunds_pending?: number;
  cogs_available?: boolean;
  revenue_visible?: boolean;
  data_gaps?: DashboardStats["dataGaps"];
};

async function getLowStockItemsCount(): Promise<number> {
  const { count, error } = await getSupabaseClient()
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("is_active", true)
    .gt("Stock", 0)
    .lte("Stock", 5);

  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function getSupabaseDashboardStats(): Promise<DashboardStats> {
  const supabase = getSupabaseClient();
  const [{ data, error }, customerSummaryResult, lowStockResult] = await Promise.all([
    supabase.rpc("get_orders_dashboard"),
    fetchDirectorySummary("customers"),
    getLowStockItemsCount(),
  ]);

  if (error) throw new Error(error.message);

  const row = (data ?? {}) as Partial<OrdersDashboardRow>;

  const ordersByDay: DashboardSeriesPoint[] = (row.orders_by_day ?? []).map((d) => ({
    day:    d.day,
    label:  d.day,
    orders: d.orders,
    sales:  d.sales,
  }));

  return {
    totalOrders:  row.total_orders  ?? 0,
    totalSales:   row.total_sales   ?? 0,
    newCustomers: customerSummaryResult.recentlyActive7d ?? 0,
    lowStockItems: lowStockResult,
    ordersByDay,
    realizedRevenue:   row.realized_revenue ?? null,
    netRevenue:        row.net_revenue ?? null,
    bookedOrderValue:  row.booked_order_value ?? 0,
    pipelineValue:     row.pipeline_value ?? 0,
    cancelledValue:    row.cancelled_value ?? 0,
    refundsPending:    row.refunds_pending ?? 0,
    cogsAvailable:     row.cogs_available ?? false,
    revenueVisible:    row.revenue_visible ?? true,
    dataGaps:          row.data_gaps ?? [],
  };
}

export async function getSupabaseStaff(): Promise<StaffMember[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, phone, role, status")
    .in("role", ["admin", "manager", "pharmacist", "driver"]);

  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => ({
    id:       row.id,
    fullName: row.full_name  || "",
    username: (row.email as string | null)?.split("@")[0] ?? "",
    role:     row.role       || "pharmacist",
    phone:    row.phone      || "",
    email:    row.email      || "",
    status:   (row.status as StaffStatus) || "Active",
  }));
}
