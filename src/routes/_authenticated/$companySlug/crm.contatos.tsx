import { useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { ArrowUpDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { brl } from "@/lib/business/model";
import { listCrmContacts } from "@/lib/crm/crm.functions";
import { ContactSheet, Empty, Initials, PageHeader, StageBadge, ago, fmtPhone } from "@/components/crm/CrmParts";

const schema = z.object({
  q: z.string().max(100).optional(),
  segment: z.enum(["todos", "compradores", "recompra", "quentes", "inativos"]).optional(),
  sort: z.enum(["name", "ltv", "purchases", "score", "last_activity_at"]).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
});
type S = z.infer<typeof schema>;
const contactsQuery = (s: S) => queryOptions({ queryKey: ["crm", "contacts", s], queryFn: () => listCrmContacts({ data: s }) });
export const Route = createFileRoute("/_authenticated/$companySlug/crm/contatos")({
  validateSearch: (s): S => schema.parse(s),
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(contactsQuery(deps.search)),
  head: () => ({ meta: [
    { title: "Contatos do CRM | Gotannus" },
    { name: "description", content: "Lista de contatos do funil Gotannus com segmentos e ficha completa." },
    { property: "og:title", content: "Contatos do CRM | Gotannus" },
    { property: "og:description", content: "Lista de contatos do funil Gotannus com segmentos e ficha completa." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  errorComponent: ({ error }) => <div className="p-6">{error instanceof Error ? error.message : "Erro ao carregar."}</div>,
  notFoundComponent: () => <div className="p-6">CRM disponível somente na Gotannus.</div>,
  beforeLoad: ({ params }) => { if (params.companySlug !== "gotannus") throw notFound(); },
  component: ContactsPage,
});
const SEG = [["todos", "Todos"], ["compradores", "Compradores"], ["recompra", "Recompraram"], ["quentes", "Quentes"], ["inativos", "Inativos 60d+"]] as const;
function ContactsPage() {
  const s = Route.useSearch(), navigate = Route.useNavigate();
  const { data } = useSuspenseQuery(contactsQuery(s));
  const [q, setQ] = useState(s.q ?? "");
  const [open, setOpen] = useState<string | null>(null);
  const pages = Math.max(1, Math.ceil(data.total / data.size));
  const sortBy = (k: NonNullable<S["sort"]>) => navigate({ search: { ...s, sort: k, dir: s.sort === k && s.dir !== "asc" ? "asc" : "desc", page: 1 } });
  const H = ({ k, children, right }: { k: NonNullable<S["sort"]>; children: string; right?: boolean }) => (
    <TableHead className={right ? "text-right" : ""}><button className="inline-flex items-center gap-1" onClick={() => sortBy(k)}>{children}<ArrowUpDown className="h-3 w-3" /></button></TableHead>
  );
  return (
    <div className="space-y-4 p-6">
      <PageHeader title="Contatos" subtitle={`${data.total.toLocaleString("pt-BR")} contatos`}>
        <form onSubmit={(e) => { e.preventDefault(); navigate({ search: { ...s, q: q || undefined, page: 1 } }); }} className="flex gap-2">
          <Input placeholder="Buscar nome, e-mail ou telefone" className="h-9 w-72" value={q} onChange={(e) => setQ(e.target.value)} />
          <Button size="sm" type="submit">Buscar</Button>
        </form>
      </PageHeader>
      <Tabs value={s.segment ?? "todos"} onValueChange={(v) => navigate({ search: { ...s, segment: v as S["segment"], page: 1 } })}>
        <TabsList>{SEG.map(([k, l]) => <TabsTrigger key={k} value={k}>{l}</TabsTrigger>)}</TabsList>
      </Tabs>
      {data.rows.length === 0 ? <Empty title="Nenhum contato encontrado">Os contatos vêm das vendas da Celetus e da Hotmart. Se ainda não sincronizou, use "Sincronizar agora" em Configurações do CRM.</Empty> : (
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader><TableRow><H k="name">Contato</H><TableHead>Telefone</TableHead><TableHead>Origem</TableHead><TableHead>Etapa</TableHead><H k="ltv" right>LTV</H><H k="purchases" right>Compras</H><H k="last_activity_at">Última atividade</H><H k="score" right>Score</H></TableRow></TableHeader>
            <TableBody>{data.rows.map((c) => (
              <TableRow key={c.id} className="cursor-pointer" onClick={() => setOpen(c.id)}>
                <TableCell><div className="flex items-center gap-2"><Initials name={c.name} /><div className="min-w-0"><div className="truncate font-medium">{c.name || "Sem nome"}</div><div className="truncate text-xs text-muted-foreground">{c.email}</div></div></div></TableCell>
                <TableCell className="whitespace-nowrap">{fmtPhone(c.phone)}</TableCell>
                <TableCell>{c.origin ?? "—"}</TableCell>
                <TableCell><StageBadge stage={c.stage} /></TableCell>
                <TableCell className="text-right tabular-nums">{brl(Number(c.ltv))}</TableCell>
                <TableCell className="text-right tabular-nums">{c.purchases}</TableCell>
                <TableCell>{ago(c.last_activity_at)}</TableCell>
                <TableCell className="text-right"><Badge variant={c.score >= 80 ? "default" : "secondary"}>{c.score}</Badge></TableCell>
              </TableRow>))}</TableBody>
          </Table>
          <div className="flex items-center justify-between border-t p-3 text-sm">
            <span className="text-muted-foreground">Página {data.page} de {pages}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={data.page <= 1} onClick={() => navigate({ search: { ...s, page: data.page - 1 } })}>Anterior</Button>
              <Button size="sm" variant="outline" disabled={data.page >= pages} onClick={() => navigate({ search: { ...s, page: data.page + 1 } })}>Próxima</Button>
            </div>
          </div>
        </div>
      )}
      <ContactSheet id={open} onClose={() => setOpen(null)} />
    </div>
  );
}
