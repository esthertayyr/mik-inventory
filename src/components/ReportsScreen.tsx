import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Text } from "./AppTypography";
import { Ionicons } from "@expo/vector-icons";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { supabase } from "@/src/lib/supabase";
import { peso } from "@/src/lib/format";
import { IncentiveReport } from "./IncentiveReport";

const publicShopName = (value: string | null | undefined) =>
  value?.toLowerCase().includes("sebu") ? "Pixelbug" : value ?? "";

type Period = "daily" | "weekly" | "monthly" | "custom";
type SaleItem = {
  product_name: string;
  catalogue_design_id?: string | null;
  variant_name: string | null;
  selected_letters: string[] | null;
  quantity: number;
  unit_price: number;
  line_total: number;
};
type SaleRecord = {
  id: string;
  receipt_number: number;
  viae_receipt_number?: number | null;
  payment_method: "cash" | "gcash";
  payment_channel?:string|null;listed_total?:number|null;total_override_reason?:string|null;
  total: number;
  status: "completed" | "voided";
  created_at: string;
  voided_at: string | null;
  payment_confirmed_at: string | null;
  payment_reference: string | null;
  staff: { display_name: string } | null;
  sale_items: SaleItem[];
};
type DamageRecord = {
  quantity_change: number;
  created_at: string;
  note: string | null;
  products: { name: string } | null;
};

function bounds(period: Period, offset: number, exactDate: Date | null, customStart:Date, customEnd:Date) {
  const now = period === "daily" && exactDate ? exactDate : new Date();
  let start: Date;
  let end: Date;
  if(period==="custom") {
    start=new Date(customStart.getFullYear(),customStart.getMonth(),customStart.getDate());
    end=new Date(customEnd.getFullYear(),customEnd.getMonth(),customEnd.getDate()+1);
  } else if (period === "daily") {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    end = new Date(start);
    end.setDate(end.getDate() + 1);
  } else if (period === "weekly") {
    const monday = (now.getDay() + 6) % 7;
    start = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - monday + offset * 7,
    );
    end = new Date(start);
    end.setDate(end.getDate() + 7);
  } else {
    start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
  }
  return { start, end };
}

const dateText = (date: Date) =>
  `${String(date.getDate()).padStart(2,"0")}-${String(date.getMonth()+1).padStart(2,"0")}-${date.getFullYear()}`;
const dateTimeText = (value: string) => {
  const date = new Date(value);
  return `${dateText(date)} · ${date.toLocaleTimeString("en-PH", { hour: "2-digit", minute: "2-digit" })}`;
};
type ExpenseRecord={expense_date:string;description:string;category:string;amount:number;payment_method:string;payment_channel?:string|null;notes:string|null};
type OrderPaymentRecord={payment_date:string;amount:number;payment_method:string;payment_kind:string;payment_reference:string|null;order:{order_number:number;title:string}|null};
const localDateKey=(date:Date)=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
const csvCell = (value: unknown) =>
  `"${String(value ?? "").replace(/"/g, '""')}"`;

function CalendarPicker({
  month,
  selected,
  onMonth,
  onSelect,
}: {
  month: Date;
  selected: Date;
  onMonth: (date: Date) => void;
  onSelect: (date: Date) => void;
}) {
  const year = month.getFullYear(),
    monthIndex = month.getMonth();
  const first = new Date(year, monthIndex, 1);
  const leading = (first.getDay() + 6) % 7;
  const count = new Date(year, monthIndex + 1, 0).getDate();
  const cells: (Date | null)[] = [
    ...Array(leading).fill(null),
    ...Array.from(
      { length: count },
      (_, i) => new Date(year, monthIndex, i + 1),
    ),
  ];
  while (cells.length % 7) cells.push(null);
  const same = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  return (
    <View style={s.calendar}>
      <View style={s.calendarTop}>
        <Pressable
          accessibilityLabel="Previous month"
          style={s.calendarArrow}
          onPress={() => onMonth(new Date(year, monthIndex - 1, 1))}
        >
          <Ionicons name="chevron-back" size={22} color="#365D8C" />
        </Pressable>
        <Text style={s.calendarTitle}>
          {new Intl.DateTimeFormat("en-PH", {
            month: "long",
            year: "numeric",
          }).format(month)}
        </Text>
        <Pressable
          accessibilityLabel="Next month"
          style={s.calendarArrow}
          onPress={() => onMonth(new Date(year, monthIndex + 1, 1))}
        >
          <Ionicons name="chevron-forward" size={22} color="#365D8C" />
        </Pressable>
      </View>
      <View style={s.weekRow}>
        {["M", "T", "W", "T", "F", "S", "S"].map((day, i) => (
          <Text key={`${day}-${i}`} style={s.weekDay}>
            {day}
          </Text>
        ))}
      </View>
      <View style={s.calendarGrid}>
        {cells.map((date, i) =>
          date ? (
            <Pressable
              key={date.toISOString()}
              accessibilityLabel={dateText(date)}
              style={[s.day, same(date, selected) && s.dayOn]}
              onPress={() => onSelect(date)}
            >
              <Text style={[s.dayText, same(date, selected) && s.dayTextOn]}>
                {date.getDate()}
              </Text>
            </Pressable>
          ) : (
            <View key={`blank-${i}`} style={s.day} />
          ),
        )}
      </View>
    </View>
  );
}

export function ReportsScreen({
  viae=false,
  locationId,
  hideTitle = false,
  correctionMode = false,
  onBack,
}: {
  locationId: string;
  viae?:boolean;
  hideTitle?: boolean;
  correctionMode?: boolean;
  onBack?: () => void;
}) {
  const { width } = useWindowDimensions();
  const mobile = width < 600;
  const [period, setPeriod] = useState<Period>("daily");
  const [offset, setOffset] = useState(0);
  const [exactDate, setExactDate] = useState<Date | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [customStart,setCustomStart]=useState(()=>new Date());
  const [customEnd,setCustomEnd]=useState(()=>new Date());
  const [rangePicking,setRangePicking]=useState<"start"|"end">("start");
  const [calendarMonth, setCalendarMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [damage, setDamage] = useState<DamageRecord[]>([]);
  const [expenses,setExpenses]=useState<ExpenseRecord[]>([]);
  const [orderPayments,setOrderPayments]=useState<OrderPaymentRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [voidTarget, setVoidTarget] = useState<SaleRecord | null>(null);
  const [voiding, setVoiding] = useState(false);
  const range = useMemo(
    () => bounds(period, offset, exactDate,customStart,customEnd),
    [period, offset, exactDate,customStart,customEnd],
  );
  const load = useCallback(async () => {
    if (!locationId) return;
    setLoading(true);
    setError("");
    const start = range.start.toISOString(),
      end = range.end.toISOString();
    const [
      { data: saleData, error: saleError },
      { data: damageData, error: damageError },
      { data: expenseData, error: expenseError },
      { data: orderPaymentData, error: orderPaymentError },
    ] = await Promise.all([
      supabase
        .from("sales")
        .select(
          "id,receipt_number,viae_receipt_number,payment_method,payment_channel,listed_total,total_override_reason,total,status,created_at,voided_at,payment_confirmed_at,payment_reference,staff:profiles!sales_created_by_fkey(display_name),sale_items(catalogue_design_id,product_name,variant_name,selected_letters,quantity,unit_price,line_total)",
        )
        .eq("location_id", locationId)
        .is("archived_at",null)
        .gte("created_at", start)
        .lt("created_at", end)
        .order("created_at", { ascending: false }),
      supabase
        .from("inventory_movements")
        .select("quantity_change,created_at,note,products(name)")
        .eq("location_id", locationId)
        .eq("movement_type", "damage")
        .gte("created_at", start)
        .lt("created_at", end)
        .order("created_at", { ascending: false }),
      supabase.from("expenses").select("expense_date,description,category,amount,payment_method,payment_channel,notes").eq("location_id",locationId).gte("expense_date",localDateKey(range.start)).lt("expense_date",localDateKey(range.end)).order("expense_date",{ascending:false}),
      supabase.from("order_payments").select("payment_date,amount,payment_method,payment_kind,payment_reference,order:external_orders(order_number,title)").eq("location_id",locationId).gte("payment_date",localDateKey(range.start)).lt("payment_date",localDateKey(range.end)).order("payment_date",{ascending:false}),
    ]);
    if (saleError || damageError || expenseError || orderPaymentError)
      setError(
        saleError?.message ??
          damageError?.message ?? expenseError?.message ?? orderPaymentError?.message ??
          "Report could not be loaded",
      );
    setSales((saleData ?? []) as unknown as SaleRecord[]);
    setDamage((damageData ?? []) as unknown as DamageRecord[]);
    setExpenses((expenseData??[]) as ExpenseRecord[]);
    setOrderPayments((orderPaymentData??[]) as unknown as OrderPaymentRecord[]);
    setLoading(false);
  }, [locationId, range.start.getTime(), range.end.getTime()]);
  useEffect(() => {
    load();
  }, [load]);

  const completed = sales.filter((s) => s.status === "completed");
  const total = completed.reduce((n, s) => n + Number(s.total), 0);
  const cash = completed
    .filter((s) => s.payment_method === "cash")
    .reduce((n, s) => n + Number(s.total), 0);
  const gcash = completed
    .filter((s) => s.payment_method === "gcash")
    .reduce((n, s) => n + Number(s.total), 0);
  const itemsSold = completed.reduce(
    (n, s) => n + s.sale_items.reduce((a, i) => a + Number(i.quantity), 0),
    0,
  );
  const damaged = Math.abs(
    damage.reduce((n, m) => n + Number(m.quantity_change), 0),
  );
  const cancelled = sales.filter((s) => s.status === "voided").length;
  const average = completed.length ? total / completed.length : 0;
  const expenseTotal=expenses.reduce((sum,x)=>sum+Number(x.amount),0);
  const orderPaymentTotal=orderPayments.reduce((sum,x)=>sum+Number(x.amount),0);
  const moneyReceived=total+orderPaymentTotal;
  const afterExpenses=moneyReceived-expenseTotal;
  const paymentBalances = (() => {
    const map = new Map<string,{received:number;spent:number}>();
    const add=(name:string,received:number,spent:number)=>{const row=map.get(name)??{received:0,spent:0};row.received+=received;row.spent+=spent;map.set(name,row)};
    const label=(method:string)=>({cash:'Cash',gcash:'GCash',bank:'Bank transfer',other:'Other'}[method]??method);
    completed.forEach(x=>add(x.payment_channel||label(x.payment_method),Number(x.total),0));
    orderPayments.forEach(x=>add(label(x.payment_method),Number(x.amount),0));
    expenses.forEach(x=>add(x.payment_channel||label(x.payment_method),0,Number(x.amount)));
    return ['Maya','PayPal'].map(name=>({name,...(map.get(name)??{received:0,spent:0})}));
  })();

  const products = useMemo(() => {
    const map = new Map<
      string,
      { name: string; units: number; revenue: number }
    >();
    completed
      .flatMap((s) => s.sale_items)
      .forEach((i) => {
        const displayName = i.variant_name
          ? `${i.product_name} · ${i.variant_name}`
          : i.selected_letters?.length
            ? `${i.product_name} · ${i.selected_letters.join("")}`
            : i.product_name;
        const productKey = viae && i.catalogue_design_id ? `${i.catalogue_design_id}:${i.variant_name ?? ""}` : displayName;
        const old = map.get(productKey) ?? {
          name: displayName,
          units: 0,
          revenue: 0,
        };
        old.units += Number(i.quantity);
        old.revenue += Number(i.line_total);
        map.set(productKey, old);
      });
    return [...map.values()].sort(
      (a, b) => b.units - a.units || b.revenue - a.revenue,
    );
  }, [completed, viae]);
  const popularLetters = useMemo(() => {
    const map = new Map<string, number>();
    completed.flatMap((sale) => sale.sale_items).forEach((item) => {
      item.selected_letters?.forEach((letter) =>
        map.set(letter, (map.get(letter) ?? 0) + Number(item.quantity)),
      );
    });
    return [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [completed]);
  const daily = useMemo(() => {
    const rows = [];
    for (
      let d = new Date(range.start);
      d < range.end;
      d.setDate(d.getDate() + 1)
    ) {
      const key = d.toLocaleDateString("en-CA");
      const matches = completed.filter(
        (s) => new Date(s.created_at).toLocaleDateString("en-CA") === key,
      );
      rows.push({
        label: new Intl.DateTimeFormat("en-PH", { weekday: "long" }).format(d),
        total: matches.reduce((n, s) => n + Number(s.total), 0),
        transactions: matches.length,
      });
    }
    return rows;
  }, [completed, range.start.getTime(), range.end.getTime()]);
  const title =
    period === "daily"
      ? dateText(range.start)
      : period === "weekly"
        ? `${dateText(range.start)} – ${dateText(new Date(range.end.getTime() - 1))}`
        : period === "custom"
          ? `${dateText(range.start)} – ${dateText(new Date(range.end.getTime()-1))}`
          : new Intl.DateTimeFormat("en-PH", {
            month: "long",
            year: "numeric",
          }).format(range.start);

  const exportCsv = async () => {
    try {
      const summary = [
        ["MIK SALES REPORT"],
        ["Period", title],
        ["Shop Sales", total],
        ["Order Payments Received",orderPaymentTotal],
        ["Total Money Received",moneyReceived],
        ["Total Expenses",expenseTotal],
        ["Money Received Minus Expenses",afterExpenses],
        ["Cash", cash],
        [viae?"Electronic payments":"GCash", gcash],
        ["Transactions", completed.length],
        ["Items Sold", itemsSold],
        ["Damaged Items", damaged],
        ["Cancelled Sales", cancelled],
        ["Average Transaction", average],
        [],["ORDER PAYMENTS"],["Payment date","Order","What was ordered","Payment type","Amount","Payment method","Reference"],
        ...orderPayments.map(x=>[x.payment_date,x.order?`ORD-${x.order.order_number}`:"",x.order?.title??"",x.payment_kind,x.amount,x.payment_method.toUpperCase(),x.payment_reference??""]),
        [],["EXPENSES"],["Date","What was spent on","Category","Amount","Payment method","Notes"],
        ...expenses.map(x=>[x.expense_date,x.description,x.category,x.amount,x.payment_method.toUpperCase(),x.notes??""]),
        [],
        [
          "Receipt",
          "Date",
          "Time",
          "Staff",
          "Product",
          "Variant",
          "Selected Letters",
          "Quantity",
          "Unit Price",
          "Line Total",
          "Sale Total",
          "Payment",
          "Payment Confirmed",
          "GCash Reference",
          "Status",
        ],
      ];
      const details = sales.flatMap((s) =>
        s.sale_items.length
          ? s.sale_items.map((i) => [
              `SALE-${(s.viae_receipt_number != null ? String(s.viae_receipt_number).padStart(3, "0") : s.receipt_number)}`,
              dateText(new Date(s.created_at)),
              new Date(s.created_at).toLocaleTimeString("en-PH", {
                hour: "2-digit",
                minute: "2-digit",
              }),
              publicShopName(s.staff?.display_name),
              i.product_name,
              i.variant_name ?? "",
              i.selected_letters?.join("") ?? "",
              i.quantity,
              i.unit_price,
              i.line_total,
              s.total,
              (s.payment_channel||s.payment_method).toUpperCase(),
              s.payment_confirmed_at ? "YES" : "",
              s.payment_reference ?? "",
              s.status.toUpperCase(),
            ])
          : [
              [
                `SALE-${(s.viae_receipt_number != null ? String(s.viae_receipt_number).padStart(3, "0") : s.receipt_number)}`,
                dateText(new Date(s.created_at)),
                new Date(s.created_at).toLocaleTimeString("en-PH", {
                  hour: "2-digit",
                  minute: "2-digit",
                }),
                publicShopName(s.staff?.display_name),
                "",
                "",
                "",
                0,
                0,
                0,
                s.total,
                (s.payment_channel||s.payment_method).toUpperCase(),
                s.payment_confirmed_at ? "YES" : "",
                s.payment_reference ?? "",
                s.status.toUpperCase(),
              ],
            ],
      );
      const csv =
        "\uFEFF" +
        [...summary, ...details]
          .map((row) => row.map(csvCell).join(","))
          .join("\n");
      const filename = `mik-${period}-sales-${dateText(range.start)}.csv`;
      if (Platform.OS === "web") {
        const url = URL.createObjectURL(
          new Blob([csv], { type: "text/csv;charset=utf-8" }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        link.click();
        URL.revokeObjectURL(url);
        return;
      }
      const file = new File(Paths.cache, filename);
      file.create();
      file.write(csv);
      await Sharing.shareAsync(file.uri);
    } catch {
      Alert.alert(
        "Export not created",
        "Please try again. If the problem continues, check that file sharing is allowed on this device.",
      );
    }
  };
  const confirmVoid = async () => {
    if (!voidTarget) return;
    setVoiding(true);
    const { error: voidError } = await supabase.rpc("void_sale", {
      p_sale_id: voidTarget.id,
    });
    setVoiding(false);
    if (voidError) return Alert.alert("Sale not corrected", voidError.message);
    setVoidTarget(null);
    await load();
    Alert.alert("Sale removed from totals", "The original entry remains in the history as cancelled and its stock was restored.");
  };

  return (
    <ScrollView contentContainerStyle={s.page}>
      {correctionMode ? (
        <>
          {onBack ? <Pressable style={s.correctionBack} onPress={onBack}><Ionicons name="arrow-back" size={22} color="#101318" /><Text style={s.correctionBackText}>Fix sales records</Text></Pressable> : null}
          <Text style={s.title}>Cancel wrong sale</Text>
          <View style={s.correctionGuide}>
            <Ionicons name="return-up-back" size={26} color="#FFF" />
            <View style={s.correctionGuideText}>
              <Text style={s.correctionGuideTitle}>Choose the wrong sale below</Text>
              <Text style={s.correctionGuideHelp}>Tap “Remove / correct”, then confirm. The change remains in the activity history. Stock is restored for stocked products only.</Text>
            </View>
          </View>
        </>
      ) : hideTitle ? null : <Text style={s.title}>Sales Reports</Text>}
      {correctionMode ? null : <View style={s.tabs}>
        {(["daily", "weekly", "monthly", "custom"] as Period[]).map((p) => (
          <Pressable
            key={p}
            style={[s.tab, mobile && s.tabMobile, period === p && s.tabOn]}
            onPress={() => {
              setPeriod(p);
              setOffset(0);
              setCalendarOpen(false);
            }}
          >
            <Text style={[s.tabText, period === p && s.tabTextOn]}>
              {p==="custom"?"DATE RANGE":p.toUpperCase()}
            </Text>
          </Pressable>
        ))}
      </View>}
      {period === "daily" ? (
        <View style={s.dateTools}>
          <Pressable
            style={s.chooseDate}
            onPress={() => {
              setCalendarMonth(
                new Date(range.start.getFullYear(), range.start.getMonth(), 1),
              );
              setCalendarOpen((v) => !v);
            }}
          >
            <Ionicons name="calendar-outline" size={21} color="#365D8C" />
            <Text style={s.chooseDateText}>Choose exact date</Text>
          </Pressable>
          <Pressable
            style={s.todayButton}
            onPress={() => {
              setExactDate(null);
              setOffset(0);
              setCalendarOpen(false);
            }}
          >
            <Text style={s.todayText}>Today</Text>
          </Pressable>
        </View>
      ) : null}
      {period === "daily" && calendarOpen ? (
        <CalendarPicker
          month={calendarMonth}
          selected={range.start}
          onMonth={setCalendarMonth}
          onSelect={(date) => {
            setExactDate(date);
            setOffset(0);
            setCalendarOpen(false);
          }}
        />
      ) : null}
      {period === "custom" ? <>
        <View style={[s.dateTools,mobile&&s.dateToolsMobile]}>
          <Pressable style={[s.chooseDate,mobile&&s.chooseDateMobile]} onPress={()=>{setRangePicking("start");setCalendarMonth(new Date(customStart.getFullYear(),customStart.getMonth(),1));setCalendarOpen(true);}}><Ionicons name="calendar-outline" size={21} color="#294B73"/><Text style={s.chooseDateText}>From {dateText(customStart)}</Text></Pressable>
          <Pressable style={[s.chooseDate,mobile&&s.chooseDateMobile]} onPress={()=>{setRangePicking("end");setCalendarMonth(new Date(customEnd.getFullYear(),customEnd.getMonth(),1));setCalendarOpen(true);}}><Ionicons name="calendar-outline" size={21} color="#294B73"/><Text style={s.chooseDateText}>To {dateText(customEnd)}</Text></Pressable>
        </View>
        {calendarOpen?<CalendarPicker month={calendarMonth} selected={rangePicking==="start"?customStart:customEnd} onMonth={setCalendarMonth} onSelect={(date)=>{if(rangePicking==="start"){setCustomStart(date);if(date>customEnd)setCustomEnd(date);}else if(date<customStart){Alert.alert("Check date range","The To date must be on or after the From date.");return;}else setCustomEnd(date);setCalendarOpen(false);}}/>:null}
      </> : null}
      <View style={s.periodNav}>
        {period!=="custom"?<Pressable
          accessibilityRole="button"
          accessibilityLabel={`Previous ${period} report`}
          style={s.arrow}
          onPress={() => setOffset((v) => v - 1)}
        >
          <Ionicons name="chevron-back" size={25} color="#365D8C" />
        </Pressable>:<View style={s.arrow}/>} 
        <View style={s.periodCenter}>
          <Ionicons name="calendar-outline" size={19} color="#365D8C" />
          <Text style={s.periodTitle}>{title}</Text>
        </View>
        {period!=="custom"?<Pressable
          accessibilityRole="button"
          accessibilityLabel={`Next ${period} report`}
          style={s.arrow}
          onPress={() => setOffset((v) => v + 1)}
        >
          <Ionicons name="chevron-forward" size={25} color="#365D8C" />
        </Pressable>:<View style={s.arrow}/>} 
      </View>
      {loading ? (
        <ActivityIndicator size="large" color="#365D8C" />
      ) : error ? (
        <Text style={s.error}>{error}</Text>
      ) : (
        <>
          {correctionMode ? null : <>
          <View style={s.hero}>
            <Text style={s.heroLabel}>MONEY LEFT AFTER EXPENSES</Text>
            <Text style={s.heroValue}>{peso(afterExpenses)}</Text>
            <Text style={s.heroHelp}>{peso(moneyReceived)} received · {peso(expenseTotal)} spent</Text>
          </View>
          <Text style={s.groupLabel}>MONEY</Text>
          <View style={s.grid}>
            <Stat label="Shop sales" value={peso(total)} mobile={mobile} />
            <Stat label="Order payments" value={peso(orderPaymentTotal)} mobile={mobile} />
            <Stat label="Expenses" value={peso(expenseTotal)} mobile={mobile} />
          </View>
          {viae ? <><Text style={s.groupLabel}>PAYMENT METHOD BALANCES</Text><Text style={s.empty}>For selected dates: money received minus expenses. Excludes opening balances, fees and unrecorded transfers.</Text>{paymentBalances.map(x=><View key={x.name} style={s.row}><Text style={s.rowName}>{x.name}</Text><Text style={s.rowSmall}>{peso(x.received)} received · {peso(x.spent)} spent</Text><Text style={s.rowValue}>{peso(x.received-x.spent)}</Text></View>)}</> : <><Text style={s.groupLabel}>PAYMENT METHODS</Text><View style={s.grid}><Stat label="Cash" value={peso(cash)} mobile={mobile}/><Stat label="GCash" value={peso(gcash)} mobile={mobile}/></View></>}
          <Text style={s.groupLabel}>SALES ACTIVITY</Text>
          <View style={s.grid}>
            <Stat label="Transactions" value={String(completed.length)} mobile={mobile} />
            <Stat label="Items sold" value={String(itemsSold)} mobile={mobile} />
            <Stat label="Damaged" value={String(damaged)} mobile={mobile} />
            <Stat label="Cancelled" value={String(cancelled)} mobile={mobile} />
            <Stat label="Average sale" value={peso(average)} mobile={mobile} />
          </View>
          {orderPayments.length?<><Text style={s.section}>Order payments received</Text>{orderPayments.map((payment,index)=><View key={`${payment.payment_date}-${payment.order?.order_number}-${index}`} style={s.row}><Text style={s.rowName}>{payment.order?`ORD-${payment.order.order_number} · ${payment.order.title}`:"Customer order"}</Text><Text style={s.rowSmall}>{dateText(new Date(`${payment.payment_date}T12:00:00`))} · {payment.payment_method.toUpperCase()}</Text><Text style={s.rowValue}>{peso(Number(payment.amount))}</Text></View>)}</>:null}
          {expenses.length?<><Text style={s.section}>Expense breakdown</Text>{expenses.map((expense,index)=><View key={`${expense.expense_date}-${expense.description}-${index}`} style={s.row}><Text style={s.rowName}>{expense.description}</Text><Text style={s.rowSmall}>{expense.category} · {(expense.payment_channel||expense.payment_method).toUpperCase()}</Text><Text style={s.rowValue}>{peso(Number(expense.amount))}</Text></View>)}</>:null}
          {period === "weekly" ? (
            <>
              <Text style={s.section}>Sales by day</Text>
              {daily.map((d) => (
                <View key={d.label} style={s.row}>
                  <Text style={s.rowName}>{d.label}</Text>
                  <Text style={s.rowSmall}>
                    {d.transactions} sale{d.transactions === 1 ? "" : "s"}
                  </Text>
                  <Text style={s.rowValue}>{peso(d.total)}</Text>
                </View>
              ))}
            </>
          ) : null}
          <Text style={s.section}>Best-selling products</Text>
          {products.length ? (
            products.slice(0, 10).map((p, i) => (
              <View key={p.name} style={s.row}>
                <Text style={s.rank}>{i + 1}</Text>
                <Text style={s.rowName}>{p.name}</Text>
                <Text style={s.rowSmall}>{p.units} sold</Text>
                {!viae && <Text style={s.rowValue}>{peso(p.revenue)}</Text>}
              </View>
            ))
          ) : (
            <Text style={s.empty}>No product sales in this period.</Text>
          )}
          {popularLetters.length ? (
            <>
              <Text style={s.section}>Letters to make more of</Text>
              {popularLetters.slice(0, 10).map(([letter, units], index) => (
                <View key={letter} style={s.row}>
                  <Text style={s.rank}>{index + 1}</Text>
                  <Text style={s.rowName}>Letter {letter}</Text>
                  <Text style={s.rowValue}>{units} used</Text>
                </View>
              ))}
            </>
          ) : null}
          <Pressable style={s.export} onPress={exportCsv}>
            <Ionicons name="download-outline" size={23} color="#FFF" />
            <Text style={s.exportText}>Export for Excel</Text>
          </Pressable>
          </>}
          <Text style={s.section}>{correctionMode ? "Choose a sale" : "Sales list"}</Text>
          {sales.length ? (
            sales.map((sale) => (
              <View key={sale.id} style={s.sale}>
                <View style={s.saleMain}>
                  <Text style={s.saleName}>SALE-{(sale.viae_receipt_number != null ? String(sale.viae_receipt_number).padStart(3, "0") : sale.receipt_number)}</Text>
                  <SaleReceipt kind="sale" recordId={sale.id} />
                  {sale.total_override_reason?<Text style={s.rowSmall}>Product total {peso(Number(sale.listed_total))} · Final {peso(Number(sale.total))} · {sale.total_override_reason}</Text>:null}
                  <Text style={s.rowSmall}>
                    {dateTimeText(sale.created_at)} ·{" "}
                    {publicShopName(sale.staff?.display_name) || "Staff"}
                  </Text>
                  <Text style={s.rowSmall}>
                    {sale.sale_items
                      .map(
                        (i) =>
                          `${i.product_name}${i.variant_name ? ` · ${i.variant_name}` : ""}${i.selected_letters?.length ? ` · ${i.selected_letters.join("")}` : ""} × ${i.quantity}`,
                      )
                      .join(", ")}
                  </Text>
                </View>
                <View style={s.saleRight}>
                  <Text style={s.rowValue}>{peso(Number(sale.total))}</Text>
                  <Text style={s.rowSmall}>
                    {(sale.payment_channel||sale.payment_method).toUpperCase()} ·{" "}
                    {sale.status.toUpperCase()}
                  </Text>
                  {sale.status === "completed" ? (
                    <Pressable style={s.voidButton} onPress={() => setVoidTarget(sale)}>
                      <Ionicons name="create-outline" size={17} color="#B84457" />
                      <Text style={s.voidText}>{correctionMode ? "Cancel this sale" : "Cancel wrong sale"}</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ))
          ) : (
            <Text style={s.empty}>{correctionMode ? "No sales found on this date. Choose another date above." : "No sales in this period."}</Text>
          )}
        </>
      )}
      <Modal visible={!!voidTarget} transparent animationType="fade" onRequestClose={() => setVoidTarget(null)}>
        <View style={s.modalShade}>
          <View style={s.modalCard}>
            <Text style={s.modalTitle}>Correct this sale?</Text>
            <Text style={s.modalHelp}>SALE-{(voidTarget?.viae_receipt_number != null ? String(voidTarget.viae_receipt_number).padStart(3, "0") : voidTarget?.receipt_number)} will be marked cancelled, removed from totals, and any tracked stock restored. It will not be permanently deleted.</Text>
            <Pressable style={s.confirmVoid} onPress={confirmVoid} disabled={voiding}><Text style={s.confirmVoidText}>{voiding ? "Correcting…" : "Confirm correction"}</Text></Pressable>
            <Pressable style={s.cancelVoid} onPress={() => setVoidTarget(null)}><Text style={s.cancelVoidText}>Keep sale</Text></Pressable>
          </View>
        </View>
      </Modal>
      {!viae && <IncentiveReport locationId={locationId} start={range.start.toISOString()} end={range.end.toISOString()} expenses={expenses}/>}
    </ScrollView>
  );
}

function Stat({ label, value, mobile }: { label: string; value: string; mobile: boolean }) {
  return (
    <View style={[s.stat,mobile&&s.statMobile]}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={s.statValue}>{value}</Text>
    </View>
  );
}
const s = StyleSheet.create({
  correctionBack: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 },
  correctionBackText: { color: "#101318", fontSize: 17, fontWeight: "700" },
  page: { paddingBottom: 32 },
  title: { fontSize: 28, lineHeight:35, fontWeight: "700", color: "#11151A", marginTop: 12 },
  correctionGuide: { marginTop: 12, padding: 16, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, backgroundColor: "#65243A" },
  correctionGuideText: { flex: 1 },
  correctionGuideTitle: { color: "#FFF", fontSize: 17, fontWeight: "700" },
  correctionGuideHelp: { marginTop: 4, color: "#FFF", fontSize: 13, lineHeight: 18, fontWeight: "600" },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  tab: {
    flex: 1,
    minWidth: 88,
    minHeight: 44,
    justifyContent: "center",
    borderRadius: 12,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#D5E0EB",
    backgroundColor: "#EFF3F8",
  },
  tabOn: { backgroundColor: "#294B73" },
  tabMobile: { minWidth: 0, flexBasis: "46%" },
  tabText: { fontSize: 14, fontWeight: "700", color: "#294B73" },
  tabTextOn: { color: "#FFF" },
  voidButton: { marginTop: 8, minHeight: 38, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 9, borderWidth: 1, borderColor: "#65243A", backgroundColor: "#FFF" },
  voidText: { color: "#65243A", fontSize: 12, fontWeight: "700" },
  modalShade: { flex: 1, padding: 20, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(24,35,52,0.48)" },
  modalCard: { width: "100%", maxWidth: 420, padding: 22, borderWidth: 1, borderColor: "#E0E3E7", borderRadius: 12, backgroundColor: "#FFF" },
  modalTitle: { color: "#11151A", fontSize: 23, fontWeight: "700" },
  modalHelp: { marginTop: 7, color: "#697582", fontSize: 15, lineHeight: 22 },
  confirmVoid: { minHeight: 54, marginTop: 12, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#65243A" },
  confirmVoidText: { color: "#FFF", fontSize: 16, fontWeight: "700" },
  cancelVoid: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  cancelVoidText: { color: "#697582", fontSize: 15, fontWeight: "700" },
  dateTools: { marginTop: 10, flexDirection: "row", gap: 8 },
  dateToolsMobile: { flexWrap: "wrap" },
  chooseDateMobile: { minWidth: 160 },
  chooseDate: {
    flex: 1,
    minHeight: 50,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "#DDE2E5",
    borderRadius: 9,
    backgroundColor: "#FFF",
  },
  chooseDateText: { color: "#16283A", fontSize: 14, fontWeight: "700" },
  todayButton: {
    minWidth: 78,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#294B73",
    backgroundColor: "#FFF",
  },
  todayText: { color: "#294B73", fontSize: 14, fontWeight: "700" },
  calendar: {
    marginTop: 10,
    padding: 13,
    borderWidth: 1,
    borderColor: "#DDE2E5",
    borderRadius: 14,
    backgroundColor: "#FFF",
  },
  calendarTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  calendarArrow: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: "#EFF3F8",
  },
  calendarTitle: { color: "#16283A", fontSize: 16, fontWeight: "700" },
  weekRow: { marginTop: 9, flexDirection: "row" },
  weekDay: {
    width: "14.2857%",
    textAlign: "center",
    color: "#697582",
    fontSize: 12,
    fontWeight: "700",
  },
  calendarGrid: { marginTop: 4, flexDirection: "row", flexWrap: "wrap" },
  day: {
    width: "14.2857%",
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
  },
  dayOn: { backgroundColor: "#294B73" },
  dayText: { color: "#16283A", fontSize: 14, fontWeight: "700" },
  dayTextOn: { color: "#FFF" },
  periodNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginVertical: 11,
  },
  arrow: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#FFF",
    borderWidth: 1,
    borderColor: "#E0E3E7",
    alignItems: "center",
    justifyContent: "center",
  },
  periodCenter: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  periodTitle: {
    textAlign: "center",
    fontSize: 15,
    fontWeight: "700",
    color: "#16283A",
  },
  hero: { padding: 18, borderRadius: 14, backgroundColor: "#294B73" },
  heroLabel: { color: "#E7EEF6", fontSize:13, letterSpacing:.6, fontWeight: "700" },
  heroValue: { color: "#FFF", fontSize: 30, lineHeight:36, fontWeight: "700", marginTop: 4 },
  heroHelp: { color: "#EDF3F8", fontSize: 14, lineHeight:20, fontWeight: "600", marginTop: 5 },
  groupLabel: { marginTop: 20, marginBottom: 6, color: "#294B73", fontSize: 14, lineHeight: 19, fontWeight: "800", letterSpacing: .6 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  stat: {
    minWidth: 210,
    flexGrow: 1,
    flexBasis: 210,
    padding: 12,
    borderRadius: 12,
    backgroundColor: "#F4F7FA",
    borderWidth: 1,
    borderColor: "#D5E0EB",
  },
  statMobile: { minWidth: 0, flexBasis: "46%", minHeight: 76 },
  statLabel: { fontSize: 13, lineHeight:18, color: "#5F6F80", fontWeight: "700" },
  statValue: {
    fontSize: 20,
    lineHeight: 26,
    color: "#16283A",
    fontWeight: "700",
    marginTop: 5,
  },
  section: {
    fontSize: 17,
    fontWeight: "700",
    color: "#16283A",
    marginTop: 18,
    marginBottom: 7,
  },
  row: {
    minHeight: 54,
    marginBottom: 8,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    padding: 12,
    backgroundColor: "#FFF",
    borderWidth: 1,
    borderColor: "#E0E3E7",
    borderRadius: 14,
  },
  rank: { width: 22, fontWeight: "700", color: "#294B73" },
  rowName: { flex: 1, fontSize: 15, fontWeight: "700", color: "#16283A" },
  rowSmall: { fontSize: 12, color: "#697582" },
  rowValue: { fontWeight: "700", color: "#294B73" },
  empty: { padding: 14, color: "#697582", backgroundColor: "#FFF" },
  export: {
    minHeight: 60,
    marginTop: 20,
    justifyContent: "center",
    flexDirection: "row",
    gap: 9,
    borderRadius: 12,
    backgroundColor: "#294B73",
    alignItems: "center",
  },
  exportText: { color: "#FFF", fontSize: 15, fontWeight: "700" },
  sale: {
    width: "100%",
    minHeight: 104,
    padding: 13,
    backgroundColor: "#FFF",
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#E0E3E7",
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  saleMain: { flex: 1, minWidth: 0, paddingRight: 6 },
  saleName: { fontSize: 15, fontWeight: "700", color: "#16283A" },
  saleRight: {
    minWidth: 112,
    maxWidth: "38%",
    alignItems: "flex-end",
    justifyContent: "center",
  },
  error: {
    padding: 14,
    color: "#8E3049",
    backgroundColor: "#FFE8EC",
    borderRadius: 17,
  },
});
import { SaleReceipt } from './SaleReceipt';
