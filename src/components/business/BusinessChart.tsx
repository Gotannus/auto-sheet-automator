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
import { BUSINESS_LINES, brl } from "@/lib/business/model";
const COLORS = [
  "var(--chart-2)",
  "var(--chart-1)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--business-referral)",
  "var(--business-youtube)",
  "var(--business-other)",
];
export function BusinessChart({
  data,
}: {
  data: { month: string; acquisition: number; [key: string]: string | number }[];
}) {
  return (
    <div
      className="h-80 w-full min-w-0"
      role="img"
      aria-label="Receita por linha e investimento em captação nos últimos seis meses"
    >
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 12, right: 16, left: 12, bottom: 8 }}>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis
            dataKey="month"
            tickFormatter={(m) =>
              new Date(`${m}-01T12:00:00Z`).toLocaleDateString("pt-BR", {
                month: "short",
                year: "2-digit",
              })
            }
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          />
          <YAxis
            width={65}
            tickFormatter={(v) => `${Number(v / 1000).toLocaleString("pt-BR")} mil`}
            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
          />
          <Tooltip
            formatter={(value) => brl(Number(value))}
            labelFormatter={(m) =>
              new Date(`${m}-01T12:00:00Z`).toLocaleDateString("pt-BR", {
                month: "long",
                year: "numeric",
              })
            }
            contentStyle={{
              background: "var(--popover)",
              color: "var(--popover-foreground)",
              borderColor: "var(--border)",
              borderRadius: 8,
            }}
          />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          {BUSINESS_LINES.map((line, i) => (
            <Bar key={line} dataKey={line} stackId="revenue" fill={COLORS[i]} maxBarSize={56} />
          ))}
          <Line
            type="monotone"
            dataKey="acquisition"
            name="Captação com imposto"
            stroke="var(--foreground)"
            strokeWidth={2.5}
            dot={{ r: 3 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
