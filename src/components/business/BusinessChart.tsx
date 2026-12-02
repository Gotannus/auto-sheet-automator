import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BUSINESS_LINES, brl } from "@/lib/business/model";

// Uma cor fixa por linha de negócio (paleta categórica validada para daltonismo),
// sempre na mesma ordem: a cor acompanha a linha, nunca a posição no gráfico.
const LINE_COLOR: Record<(typeof BUSINESS_LINES)[number], string> = {
  Imersões: "#2a78d6",
  Mentorias: "#eb6834",
  "Raio X": "#1baf7a",
  Comunidade: "#eda100",
  Infoprodutos: "#e87ba4",
  Indicações: "#008300",
  YouTube: "#6250d6",
  Outros: "#8a8a85",
};
const INVEST_LABEL = "Investimento em anúncios (com imposto)";
type Row = { month: string; acquisition: number; [key: string]: string | number };

const monthShort = (m: string) =>
  new Date(`${m}-01T12:00:00Z`).toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
const monthLong = (m: string) =>
  new Date(`${m}-01T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

export function BusinessChart({ data }: { data: Row[] }) {
  // Só as linhas que tiveram receita nos meses mostrados entram no gráfico e na legenda.
  const lines = BUSINESS_LINES.filter((l) => data.some((d) => Number(d[l] ?? 0) > 0));
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Cada barra é a receita do mês, dividida por linha de negócio. A linha tracejada é quanto foi
        investido em anúncios no mês.
      </p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs" aria-label="Legenda">
        {lines.map((l) => (
          <li key={l} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: LINE_COLOR[l] }} aria-hidden />
            {l}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed border-foreground" aria-hidden />
          {INVEST_LABEL}
        </li>
      </ul>
      <div
        className="h-80 w-full min-w-0"
        role="img"
        aria-label="Receita por linha de negócio e investimento em anúncios nos últimos seis meses"
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 12, right: 16, left: 12, bottom: 8 }}>
            <CartesianGrid stroke="var(--border)" strokeOpacity={0.6} vertical={false} />
            <XAxis
              dataKey="month"
              tickFormatter={monthShort}
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              width={65}
              tickFormatter={(v) => `${Number(v / 1000).toLocaleString("pt-BR")} mil`}
              tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.5 }}
              content={({ active, payload, label }) => {
                const row = payload?.[0]?.payload as Row | undefined;
                if (!active || !row) return null;
                const total = lines.reduce((s, l) => s + Number(row[l] ?? 0), 0);
                return (
                  <div className="min-w-48 rounded-md border bg-popover p-2.5 text-xs text-popover-foreground shadow">
                    <div className="mb-1.5 font-medium capitalize">{monthLong(String(label))}</div>
                    {[...lines].reverse().filter((l) => Number(row[l] ?? 0) > 0).map((l) => (
                      <div key={l} className="flex items-center justify-between gap-4">
                        <span className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-sm" style={{ background: LINE_COLOR[l] }} aria-hidden />
                          {l}
                        </span>
                        <span className="tabular-nums">{brl(Number(row[l]))}</span>
                      </div>
                    ))}
                    <div className="mt-1.5 flex justify-between gap-4 border-t pt-1.5 font-medium">
                      <span>Receita total</span>
                      <span className="tabular-nums">{brl(total)}</span>
                    </div>
                    <div className="flex justify-between gap-4 text-muted-foreground">
                      <span>Anúncios</span>
                      <span className="tabular-nums">{brl(Number(row.acquisition ?? 0))}</span>
                    </div>
                  </div>
                );
              }}
            />
            {lines.map((line, i) => (
              <Bar
                key={line}
                dataKey={line}
                stackId="revenue"
                fill={LINE_COLOR[line]}
                stroke="var(--background)"
                strokeWidth={2}
                maxBarSize={56}
                radius={i === lines.length - 1 ? [4, 4, 0, 0] : 0}
              />
            ))}
            <Line
              type="monotone"
              dataKey="acquisition"
              name={INVEST_LABEL}
              stroke="var(--foreground)"
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={{ r: 4, fill: "var(--background)", strokeWidth: 2 }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
