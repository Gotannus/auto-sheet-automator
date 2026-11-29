import { Fragment, useState } from "react";
import {
  createFileRoute,
  notFound,
  useRouter,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  ChevronDown,
  ChevronRight,
  Plus,
  Pencil,
  Trash2,
  TrendingUp,
  ArrowUpRight,
  ArrowDownRight,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableFooter,
} from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { EntryDialog } from "@/components/business/EntryDialog";
import { BusinessChart } from "@/components/business/BusinessChart";
import {
  BUSINESS_LINES,
  saoPauloDate,
  brl,
  type PeriodSearch,
  type ManualRevenue,
  type Acquisition,
} from "@/lib/business/model";
import {
  getBusiness,
  setBusinessLine,
  deleteBusinessEntry,
} from "@/lib/business/business.functions";

// Optional URL inputs keep navigation compatible with the shared sidebar.
const searchSchema = z.object({
  period: z.enum(["month", "quarter", "year", "custom"]).optional(),
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  start: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  end: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
const businessQuery = (search: PeriodSearch) =>
  queryOptions({
    queryKey: ["business-profit", search],
    queryFn: () => getBusiness({ data: search }),
  });
export const Route = createFileRoute("/_authenticated/$companySlug/negocio")({
  validateSearch: (search): PeriodSearch => searchSchema.parse(search),
  loaderDeps: ({ search }) => ({ search }),
  beforeLoad: ({ params }) => {
    if (params.companySlug !== "gotannus") throw notFound();
  },
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(businessQuery(deps.search)),
  head: () => ({
    meta: [
      { title: "Lucro do Negócio | Gotannus" },
      {
        name: "description",
        content:
          "Receitas, custos e lucro por linha da Gotannus, com retorno da captação do grupo gratuito.",
      },
      { property: "og:title", content: "Lucro do Negócio | Gotannus" },
      {
        property: "og:description",
        content: "Acompanhe o lucro das linhas de receita e o retorno do grupo gratuito.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BusinessPage,
  errorComponent: BusinessError,
  notFoundComponent: () => <div className="p-6">Página disponível somente na Gotannus.</div>,
});
function BusinessError({ error }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div role="alert" className="p-6 space-y-3">
      <p>{error instanceof Error ? error.message : "Não foi possível carregar o período."}</p>
      <Button onClick={() => router.invalidate()}>Tentar novamente</Button>
    </div>
  );
}
const dateLabel = (v: string) => v.split("-").reverse().join("/");
const profitClass = (v: number) => (v < 0 ? "text-destructive" : "text-business-profit");
function BusinessPage() {
  const search = Route.useSearch(),
    navigate = Route.useNavigate();
  const { data } = useSuspenseQuery(businessQuery(search));
  const { current: c, previous: p, periods } = data;
  const [expanded, setExpanded] = useState<string[]>([]);
  const [dialog, setDialog] = useState<{
    type: "revenue" | "acquisition";
    entry: ManualRevenue | Acquisition | null;
  } | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; type: "revenue" | "acquisition" } | null>(
    null,
  );
  const [customStart, setCustomStart] = useState(search.start ?? periods.current.start);
  const [customEnd, setCustomEnd] = useState(search.end ?? periods.current.end);
  const [filterError, setFilterError] = useState("");
  const qc = useQueryClient(),
    lineFn = useServerFn(setBusinessLine),
    deleteFn = useServerFn(deleteBusinessEntry);
  const refresh = () => qc.invalidateQueries({ queryKey: ["business-profit"] });
  const lineMutation = useMutation({
    mutationFn: (v: { id: string; line: (typeof BUSINESS_LINES)[number] | null }) =>
      lineFn({ data: v }),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  const deletion = useMutation({
    mutationFn: (v: { id: string; type: "revenue" | "acquisition" }) => deleteFn({ data: v }),
    onSuccess: async () => {
      await refresh();
      setDeleting(null);
      toast.success("Lançamento excluído.");
    },
    onError: (e) => toast.error(e.message),
  });
  const updateSearch = (patch: PeriodSearch) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }) });
  const metrics = [
    { label: "Receita total", now: c.revenue, before: p.revenue, format: brl },
    {
      label: "Investimento total",
      now: c.investment,
      before: p.investment,
      format: brl,
      help: "Captação do grupo + tráfego direto, com imposto de investimento de cada mês.",
      lower: true,
    },
    {
      label: "Outros custos",
      now: c.expenses,
      before: p.expenses,
      format: brl,
      help: "Despesas gerais lançadas no período.",
      lower: true,
    },
    { label: "Lucro", now: c.profit, before: p.profit, format: brl, profit: true },
    {
      label: "ROI do grupo",
      now: c.groupRoi,
      before: p.groupRoi,
      format: (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}×`,
      help: "Receita de Imersões, Mentorias, Raio X, Comunidade, Infoprodutos e Indicações ÷ gasto de captação antes do imposto.",
    },
    ...(c.members > 0
      ? [
          {
            label: "Custo por membro",
            now: c.costPerMember,
            before: p.costPerMember,
            format: brl,
            help: "Captação com imposto ÷ novos membros informados.",
            lower: true,
          },
          {
            label: "Receita por membro",
            now: c.revenuePerMember,
            before: p.revenuePerMember,
            format: brl,
            help: "Receita das seis linhas do grupo ÷ novos membros informados.",
          },
        ]
      : []),
  ];
  return (
    <TooltipProvider>
      <div className="p-4 md:p-6 space-y-6 max-w-screen-2xl mx-auto">
        <header className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
              <TrendingUp className="h-4 w-4" />
              Gotannus
            </div>
            <h1 className="text-2xl font-bold">Lucro do Negócio</h1>
            <p className="text-sm text-muted-foreground mt-1">
              {dateLabel(periods.current.start)} — {dateLabel(periods.current.end)}
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label>Período</Label>
              <Select
                value={search.period ?? "month"}
                onValueChange={(v) => {
                  if (v === "custom") {
                    setCustomStart(periods.current.start);
                    setCustomEnd(periods.current.end);
                  }
                  void updateSearch({ period: v as PeriodSearch["period"] });
                }}
              >
                <SelectTrigger aria-label="Período" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="month">Mês</SelectItem>
                  <SelectItem value="quarter">Últimos 3 meses</SelectItem>
                  <SelectItem value="year">Ano</SelectItem>
                  <SelectItem value="custom">Personalizado</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {(!search.period || search.period === "month" || search.period === "quarter") && (
              <div className="space-y-1">
                <Label htmlFor="business-month">Mês</Label>
                <Input
                  id="business-month"
                  type="month"
                  className="w-44"
                  value={search.month ?? saoPauloDate().slice(0, 7)}
                  onChange={(e) => {
                    if (e.target.value) void updateSearch({ month: e.target.value });
                  }}
                />
              </div>
            )}
            {search.period === "year" && (
              <div className="space-y-1">
                <Label htmlFor="business-year">Ano</Label>
                <Input
                  id="business-year"
                  className="w-28"
                  type="number"
                  min={2000}
                  max={2100}
                  value={search.year ?? Number(saoPauloDate().slice(0, 4))}
                  onChange={(e) => {
                    const year = Number(e.target.value);
                    if (year >= 2000 && year <= 2100) void updateSearch({ year });
                  }}
                />
              </div>
            )}
            {search.period === "custom" && (
              <>
                <div className="space-y-1">
                  <Label htmlFor="business-start">De</Label>
                  <Input
                    id="business-start"
                    type="date"
                    className="w-40"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="business-end">Até</Label>
                  <Input
                    id="business-end"
                    type="date"
                    className="w-40"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                  />
                </div>
                <Button
                  variant="outline"
                  onClick={() => {
                    if (!customStart || !customEnd || customEnd < customStart) {
                      setFilterError("Confira as datas do período.");
                      return;
                    }
                    setFilterError("");
                    void updateSearch({ start: customStart, end: customEnd });
                  }}
                >
                  Aplicar
                </Button>
              </>
            )}
          </div>
        </header>
        {filterError && (
          <p role="alert" className="text-destructive text-sm">
            {filterError}
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
          {metrics.map((m) => (
            <Card key={m.label} className="rounded-lg">
              <CardContent className="p-4">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div className="text-xs text-muted-foreground mb-2 w-fit">
                      {m.label}
                      {m.label === "Investimento total" && (
                        <span className="block">com imposto</span>
                      )}
                    </div>
                  </TooltipTrigger>
                  {m.help && <TooltipContent className="max-w-xs">{m.help}</TooltipContent>}
                </Tooltip>
                <div
                  className={`text-xl font-bold tabular-nums break-words ${m.profit ? profitClass(m.now ?? 0) : ""}`}
                >
                  {m.now === null ? "—" : m.format(m.now)}
                </div>
                <Comparison now={m.now} before={m.before} lower={m.lower ?? false} />
              </CardContent>
            </Card>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Comparação: {dateLabel(periods.previous.start)} — {dateLabel(periods.previous.end)}
        </p>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Lucro por linha</h2>
          <div className="border rounded-lg overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Linha</TableHead>
                  <TableHead className="text-right">
                    Vendas <span className="block text-xs font-normal">principais / OB</span>
                  </TableHead>
                  <TableHead className="text-right">Receita</TableHead>
                  <TableHead className="text-right">
                    Tráfego direto <span className="block text-xs font-normal">com imposto</span>
                  </TableHead>
                  <TableHead className="text-right">Lucro da linha</TableHead>
                  <TableHead className="text-right">% da receita</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {c.lines.map((l) => (
                  <Fragment key={l.line}>
                    <TableRow>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="px-0 gap-2 font-medium"
                          aria-expanded={expanded.includes(l.line)}
                          onClick={() =>
                            setExpanded((prev) =>
                              prev.includes(l.line)
                                ? prev.filter((v) => v !== l.line)
                                : [...prev, l.line],
                            )
                          }
                        >
                          {expanded.includes(l.line) ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                          {l.line}
                        </Button>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {l.principal} / {l.bumps}
                      </TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap">
                        {brl(l.revenue)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap">
                        {brl(l.direct)}
                      </TableCell>
                      <TableCell
                        className={`text-right font-semibold tabular-nums whitespace-nowrap ${profitClass(l.profit)}`}
                      >
                        {brl(l.profit)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {(c.revenue > 0 ? (l.revenue / c.revenue) * 100 : 0).toLocaleString(
                          "pt-BR",
                          { maximumFractionDigits: 1 },
                        )}
                        %
                      </TableCell>
                    </TableRow>
                    {expanded.includes(l.line) && (
                      <>
                        {l.products.map((product) => (
                          <TableRow key={product.id} className="bg-muted/30 text-sm">
                            <TableCell className="pl-10 max-w-64 whitespace-normal">
                              <div>{product.label}</div>
                              <div className="text-xs text-muted-foreground break-all">
                                {product.src}
                              </div>
                            </TableCell>
                            <TableCell className="text-right">
                              {product.principal} / {product.bumps}
                            </TableCell>
                            <TableCell className="text-right whitespace-nowrap">
                              {brl(product.revenue)}
                            </TableCell>
                            <TableCell className="text-right whitespace-nowrap">
                              {brl(product.direct)}
                            </TableCell>
                            <TableCell
                              className={`text-right whitespace-nowrap ${profitClass(product.revenue - product.direct)}`}
                            >
                              {brl(product.revenue - product.direct)}
                            </TableCell>
                            <TableCell />
                          </TableRow>
                        ))}
                        {l.manualRevenue > 0 && (
                          <TableRow className="bg-muted/30">
                            <TableCell className="pl-10">Receitas manuais</TableCell>
                            <TableCell className="text-right">—</TableCell>
                            <TableCell className="text-right whitespace-nowrap">
                              {brl(l.manualRevenue)}
                            </TableCell>
                            <TableCell className="text-right">—</TableCell>
                            <TableCell className="text-right text-business-profit whitespace-nowrap">
                              {brl(l.manualRevenue)}
                            </TableCell>
                            <TableCell />
                          </TableRow>
                        )}
                        {l.products.length === 0 && l.manualRevenue === 0 && (
                          <TableRow className="bg-muted/30">
                            <TableCell colSpan={6} className="pl-10 text-muted-foreground">
                              Sem lançamentos nesta linha.
                            </TableCell>
                          </TableRow>
                        )}
                      </>
                    )}
                  </Fragment>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell>Total das linhas</TableCell>
                  <TableCell className="text-right">
                    {c.lines.reduce((s, l) => s + l.principal, 0)} /{" "}
                    {c.lines.reduce((s, l) => s + l.bumps, 0)}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">{brl(c.revenue)}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">{brl(c.direct)}</TableCell>
                  <TableCell
                    className={`text-right whitespace-nowrap ${profitClass(c.revenue - c.direct)}`}
                  >
                    {brl(c.revenue - c.direct)}
                  </TableCell>
                  <TableCell className="text-right">{c.revenue > 0 ? "100%" : "0%"}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm border-b pb-4">
            <span>
              Captação com imposto: <strong>{brl(c.acquisitionTaxed)}</strong>
            </span>
            <span>
              Outros custos: <strong>{brl(c.expenses)}</strong>
            </span>
            <span>
              Lucro do negócio: <strong className={profitClass(c.profit)}>{brl(c.profit)}</strong>
            </span>
          </div>
        </section>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">
            Receita por mês{" "}
            <span className="text-sm font-normal text-muted-foreground">· últimos 6 meses</span>
          </h2>
          <BusinessChart data={data.chart} />
        </section>
        <section className="space-y-3">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <h2 className="text-lg font-semibold">Receitas manuais</h2>
            <Button onClick={() => setDialog({ type: "revenue", entry: null })}>
              <Plus className="h-4 w-4" />
              Adicionar receita
            </Button>
          </div>
          <div className="border rounded-lg overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Linha</TableHead>
                  <TableHead>Descrição</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {c.manual.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap">{dateLabel(r.date)}</TableCell>
                    <TableCell>{r.line}</TableCell>
                    <TableCell className="min-w-40 max-w-80 whitespace-normal break-words">
                      {r.description}
                      {r.notes && <p className="text-xs text-muted-foreground">{r.notes}</p>}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">{brl(r.amount)}</TableCell>
                    <TableCell>
                      <EntryActions
                        name={r.description}
                        edit={() => setDialog({ type: "revenue", entry: r })}
                        remove={() => setDeleting({ type: "revenue", id: r.id })}
                      />
                    </TableCell>
                  </TableRow>
                ))}
                {!c.manual.length && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">
                      Nenhuma receita manual no período.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </section>
        <section className="space-y-3">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <h2 className="text-lg font-semibold">Captação do grupo gratuito</h2>
            <Button
              variant="outline"
              onClick={() => setDialog({ type: "acquisition", entry: null })}
            >
              <Plus className="h-4 w-4" />
              Adicionar captação
            </Button>
          </div>
          <div className="border rounded-lg overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Canal</TableHead>
                  <TableHead className="text-right">Gasto sem imposto</TableHead>
                  <TableHead className="text-right">Novos membros</TableHead>
                  <TableHead>Observações</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {c.acquisition.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="whitespace-nowrap">{dateLabel(a.date)}</TableCell>
                    <TableCell>{a.channel}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">{brl(a.amount)}</TableCell>
                    <TableCell className="text-right">{a.new_members ?? "—"}</TableCell>
                    <TableCell className="min-w-32 max-w-80 whitespace-normal break-words">
                      {a.notes ?? "—"}
                    </TableCell>
                    <TableCell>
                      <EntryActions
                        name={`${a.channel} ${dateLabel(a.date)}`}
                        edit={() => setDialog({ type: "acquisition", entry: a })}
                        remove={() => setDeleting({ type: "acquisition", id: a.id })}
                      />
                    </TableCell>
                  </TableRow>
                ))}
                {!c.acquisition.length && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                      Nenhuma captação no período.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </section>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Produtos e linhas</h2>
          <div className="border rounded-lg overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Produto</TableHead>
                  <TableHead>SRC</TableHead>
                  <TableHead className="text-right">Receita</TableHead>
                  <TableHead>Linha</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {c.products.map((product) => (
                  <TableRow key={product.id}>
                    <TableCell className="min-w-48 max-w-96 whitespace-normal break-words">
                      {product.label}
                    </TableCell>
                    <TableCell className="max-w-64 whitespace-normal break-all text-muted-foreground">
                      {product.src}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {brl(product.revenue)}
                    </TableCell>
                    <TableCell>
                      <Select
                        value={product.business_line || "auto"}
                        disabled={lineMutation.isPending}
                        onValueChange={(v) =>
                          lineMutation.mutate({
                            id: product.id,
                            line: v === "auto" ? null : (v as (typeof BUSINESS_LINES)[number]),
                          })
                        }
                      >
                        <SelectTrigger className="w-48" aria-label={`Linha de ${product.label}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">Automático · {product.line}</SelectItem>
                          {BUSINESS_LINES.map((l) => (
                            <SelectItem key={l} value={l}>
                              {l}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                  </TableRow>
                ))}
                {!c.products.length && (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
                      Nenhum produto com venda no período.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </section>
        {dialog && (
          <EntryDialog
            key={`${dialog.type}-${dialog.entry?.id ?? "new"}`}
            {...dialog}
            close={() => setDialog(null)}
          />
        )}
        <AlertDialog
          open={!!deleting}
          onOpenChange={(open) => {
            if (!open && !deletion.isPending) setDeleting(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir lançamento?</AlertDialogTitle>
              <AlertDialogDescription>
                O valor será removido do lucro deste período.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deletion.isPending}>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                disabled={deletion.isPending}
                onClick={(e) => {
                  e.preventDefault();
                  if (deleting) deletion.mutate(deleting);
                }}
              >
                {deletion.isPending ? "Excluindo…" : "Excluir"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </TooltipProvider>
  );
}
function Comparison({
  now,
  before,
  lower,
}: {
  now: number | null;
  before: number | null;
  lower: boolean;
}) {
  if (now === null || before === null)
    return <div className="text-xs text-muted-foreground mt-2">Sem base de comparação</div>;
  const diff = now - before;
  if (before === 0)
    return (
      <div className="text-xs text-muted-foreground mt-2">
        {now === 0 ? "Sem variação" : "Sem base no período anterior"}
      </div>
    );
  const positive = lower ? diff < 0 : diff > 0;
  return (
    <div
      className={`flex gap-1 items-center text-xs mt-2 ${diff === 0 ? "text-muted-foreground" : positive ? "text-business-profit" : "text-destructive"}`}
    >
      {diff >= 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
      {Math.abs((diff / Math.abs(before)) * 100).toLocaleString("pt-BR", {
        maximumFractionDigits: 1,
      })}
      % vs. anterior
    </div>
  );
}
function EntryActions({
  name,
  edit,
  remove,
}: {
  name: string;
  edit: () => void;
  remove: () => void;
}) {
  return (
    <div className="flex justify-end gap-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="icon" variant="ghost" aria-label={`Editar ${name}`} onClick={edit}>
            <Pencil className="h-4 w-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Editar</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="icon" variant="ghost" aria-label={`Excluir ${name}`} onClick={remove}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Excluir</TooltipContent>
      </Tooltip>
    </div>
  );
}
