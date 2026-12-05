// Relatórios dos agentes Financeiro, Growth, Grupo e Marketing, montados direto dos números
// do Hub (sem IA), no mesmo molde do Agente Gestor. Puro, sem I/O. Sem nome de pessoa.
import { brl } from "@/lib/business/model";
import type { GroupHealth } from "./model";

export type Report = { title: string; summary: string[]; body: string };
type Money = { revenue: number; orders: number };

const pct = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);
const vs = (a: number, b: number, what: string) => {
  const c = pct(a, b);
  return c === null ? "" : c >= 0 ? ` (${c}% acima ${what})` : ` (${Math.abs(c)}% abaixo ${what})`;
};
const br = (d: string) => d.split("-").reverse().join("/");
const brShort = (d: string) => br(d).slice(0, 5);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const vendas = (n: number) => plural(n, "venda", "vendas");
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const finish = (title: string, first: string[], sections: string[], actions: string[]): Report => {
  const list = actions.length ? actions : ["Nada urgente aqui hoje."];
  return { title, summary: [...first, list[0]], body: [...sections, `## O que fazer`, ...list.map((a) => `- ${a}`)].join("\n") };
};

/**
 * Próximo horário já vencido de um agente (São Paulo, UTC-3 o ano todo): "todo dia às 07:30" ou
 * "segunda às 08:00". Se não há relatório depois desse momento, o agente roda.
 */
export function lastDue(now: Date, s: { hour: number; minute?: number; weekday?: number }) {
  const sp = new Date(now.getTime() - 3 * 3600_000);
  const d = new Date(Date.UTC(sp.getUTCFullYear(), sp.getUTCMonth(), sp.getUTCDate(), s.hour, s.minute ?? 0));
  if (s.weekday !== undefined) d.setUTCDate(d.getUTCDate() - ((sp.getUTCDay() - s.weekday + 7) % 7));
  if (d.getTime() > sp.getTime()) d.setUTCDate(d.getUTCDate() - (s.weekday !== undefined ? 7 : 1));
  return new Date(d.getTime() + 3 * 3600_000);
}

// ------------------------------------------------------------------ Financeiro
export type FinanceiroInput = {
  today: string; // yyyy-mm-dd (São Paulo)
  daysInMonth: number;
  yesterday: Money;
  month: Money; // do dia 1 até hoje
  prevMonthSame: Money; // mesmo pedaço do mês passado
  prevMonthTotal: number;
  lines: { line: string; revenue: number; prev: number }[]; // mês até hoje, por linha de negócio
  refunds7: { count: number; value: number };
  pending7: { count: number; value: number };
  invest: { month: number; lastDate: string | null };
  expenses: { month: number; count: number };
};

export function financeiroReport(i: FinanceiroInput): Report {
  const day = Number(i.today.slice(8, 10));
  const projection = day >= 3 ? (i.month.revenue / day) * i.daysInMonth : null;
  const top = [...i.lines].sort((a, b) => b.revenue - a.revenue)[0];
  const lastInvestAge = i.invest.lastDate ? daysBetween(i.invest.lastDate, i.today) : null;
  const profit = i.invest.month > 0 || i.expenses.month > 0 ? i.month.revenue - i.invest.month - i.expenses.month : null;

  const actions: string[] = [];
  if (lastInvestAge === null || lastInvestAge > 3)
    actions.push(`Lançar o investimento em anúncios no Dashboard (${i.invest.lastDate ? `o último lançamento é de ${br(i.invest.lastDate)}` : "nenhum lançamento ainda"}). Sem ele não dá para ver lucro nem ROAS.`);
  if (i.pending7.count > 0)
    actions.push(`Cobrar ${plural(i.pending7.count, "pix pendente", "pix pendentes")} dos últimos 7 dias (${brl(i.pending7.value)}) em Recuperação.`);
  if (i.refunds7.count > 0)
    actions.push(`Olhar ${plural(i.refunds7.count, "reembolso", "reembolsos")} dos últimos 7 dias (${brl(i.refunds7.value)}): qual produto e por quê.`);
  if (projection !== null && i.prevMonthTotal > 0 && projection < i.prevMonthTotal * 0.8) {
    const left = i.daysInMonth - day + 1;
    actions.push(`No ritmo atual o mês fecha perto de ${brl(projection)}, abaixo dos ${brl(i.prevMonthTotal)} do mês passado. Para empatar faltam ${brl(Math.max(0, i.prevMonthTotal - i.month.revenue) / left)} por dia.`);
  }
  if (!i.expenses.count) actions.push("Lançar as despesas do mês em Despesas, para o lucro ficar de verdade.");

  return finish(
    `Financeiro de ${br(i.today)}`,
    [
      `Mês até hoje: ${brl(i.month.revenue)} em ${vendas(i.month.orders)}${vs(i.month.revenue, i.prevMonthSame.revenue, "do mesmo período do mês passado")}.${projection !== null ? ` No ritmo atual, o mês fecha perto de ${brl(projection)}.` : ""}`,
      `Ontem: ${brl(i.yesterday.revenue)} em ${vendas(i.yesterday.orders)}.${top && top.revenue > 0 ? ` A linha que mais faturou no mês: ${top.line} (${brl(top.revenue)}).` : ""}`,
    ],
    [
      `## Faturamento (todas as linhas)`,
      `- Ontem: ${brl(i.yesterday.revenue)} em ${vendas(i.yesterday.orders)}.`,
      `- Mês até hoje: ${brl(i.month.revenue)} em ${vendas(i.month.orders)}${vs(i.month.revenue, i.prevMonthSame.revenue, "do mesmo período do mês passado")}.`,
      `- Mesmo período do mês passado: ${brl(i.prevMonthSame.revenue)}. Mês passado inteiro: ${brl(i.prevMonthTotal)}.`,
      projection !== null ? `- Projeção do mês no ritmo atual: ${brl(projection)}.` : `- Projeção do mês: a partir do dia 3.`,
      ``,
      `## Por linha de negócio (mês até hoje)`,
      ...(i.lines.some((l) => l.revenue || l.prev)
        ? [...i.lines].filter((l) => l.revenue || l.prev).sort((a, b) => b.revenue - a.revenue).map((l) => `- ${l.line}: ${brl(l.revenue)}${vs(l.revenue, l.prev, "do mesmo período do mês passado")}.`)
        : [`- Nenhuma venda no mês ainda.`]),
      ``,
      `## Reembolsos e pendências (últimos 7 dias)`,
      `- Reembolsos: ${i.refunds7.count} (${brl(i.refunds7.value)}).`,
      `- Pix pendentes: ${i.pending7.count} (${brl(i.pending7.value)}).`,
      ``,
      `## Investimento e lucro (mês até hoje)`,
      `- Investimento em anúncios lançado: ${brl(i.invest.month)}${i.invest.lastDate ? ` (último lançamento em ${br(i.invest.lastDate)})` : " (nenhum lançamento)"}.`,
      i.invest.month > 0 ? `- ROAS do mês: ${(i.month.revenue / i.invest.month).toFixed(2).replace(".", ",")}.` : `- ROAS: sem investimento lançado no mês.`,
      `- Despesas lançadas: ${brl(i.expenses.month)}${i.expenses.count ? ` em ${plural(i.expenses.count, "item", "itens")}` : " (nenhuma)"}.`,
      profit !== null ? `- Sobra (faturamento − anúncios − despesas): ${brl(profit)}.` : `- Sobra: lance investimento e despesas para calcular.`,
      ``,
    ],
    actions,
  );
}

// ------------------------------------------------------------------ Growth
type Pair = { cur: number; prev: number };
export type GrowthInput = {
  start: string; end: string; // semana analisada (7 dias até ontem)
  revenue: Pair; orders: Pair; newContacts: Pair; buyers: Pair;
  newBuyers: number; returningBuyers: number;
  entrada: Pair; raioX: Pair; mentoria: Pair; calls: Pair;
  conversion60: { entry: number; reachedRaioX: number };
  openLowTicket: number; // compraram entrada nos últimos 30 dias e não fizeram Raio X
  openRaioX: number; // fizeram Raio X nos últimos 45 dias e não aplicaram
  topProducts: { name: string; revenue: number; orders: number }[];
};

export function growthReport(i: GrowthInput): Report {
  const arrow = (p: Pair) => `${p.cur} (semana anterior: ${p.prev})`;
  const rate = i.conversion60.entry ? Math.round((i.conversion60.reachedRaioX / i.conversion60.entry) * 100) : null;
  const actions: string[] = [];
  if (i.openLowTicket > 0)
    actions.push(`Oferecer o Raio X a ${plural(i.openLowTicket, "pessoa que comprou", "pessoas que compraram")} produto de entrada nos últimos 30 dias e ainda não ${i.openLowTicket === 1 ? "fez" : "fizeram"} (coluna Low ticket do Pipeline).`);
  if (i.openRaioX > 0)
    actions.push(`Chamar para a conversa da mentoria ${plural(i.openRaioX, "pessoa que fez", "pessoas que fizeram")} Raio X nos últimos 45 dias e ainda não ${i.openRaioX === 1 ? "aplicou" : "aplicaram"} (coluna Raio X do Pipeline).`);
  if (i.newContacts.prev > 0 && i.newContacts.cur < i.newContacts.prev * 0.8)
    actions.push("Entraram menos contatos que na semana anterior: reforçar a captação (conteúdo com chamada para o grupo e para o produto de entrada).");
  if (i.buyers.cur === 0) actions.push("Ninguém comprou os produtos da mentoria na semana: rever a oferta de entrada e a chamada no grupo.");

  return finish(
    `Growth da semana ${brShort(i.start)} a ${brShort(i.end)}`,
    [
      `Semana: ${brl(i.revenue.cur)} em ${vendas(i.orders.cur)}${vs(i.revenue.cur, i.revenue.prev, "da semana anterior")}, ${plural(i.buyers.cur, "comprador", "compradores")} (${i.newBuyers} de primeira vez, ${i.returningBuyers} voltando).`,
      `Avanço no funil: ${i.entrada.cur} compras de entrada, ${i.raioX.cur} Raio X, ${i.mentoria.cur} mentorias e ${plural(i.calls.cur, "call marcada", "calls marcadas")} por quem ainda não é mentorado.`,
    ],
    [
      `## Semana ${br(i.start)} a ${br(i.end)} (produtos da mentoria)`,
      `- Faturamento: ${brl(i.revenue.cur)}${vs(i.revenue.cur, i.revenue.prev, "da semana anterior")}.`,
      `- Vendas: ${arrow(i.orders)}.`,
      `- Contatos novos: ${arrow(i.newContacts)}.`,
      `- Compradores: ${arrow(i.buyers)}. De primeira vez: ${i.newBuyers}. Voltando a comprar: ${i.returningBuyers}.`,
      ``,
      `## Avanço no funil`,
      `- Compras de entrada (low ticket e imersões): ${arrow(i.entrada)}.`,
      `- Raio X comprados: ${arrow(i.raioX)}.`,
      `- Mentorias vendidas: ${arrow(i.mentoria)}.`,
      `- Calls marcadas por quem ainda não é mentorado: ${arrow(i.calls)}.`,
      rate !== null ? `- De quem comprou entrada nos últimos 60 dias, ${rate}% já fez o Raio X (${i.conversion60.reachedRaioX} de ${i.conversion60.entry}).` : `- Ninguém comprou entrada nos últimos 60 dias.`,
      ``,
      `## Oportunidades paradas`,
      `- Compraram entrada nos últimos 30 dias e não fizeram Raio X: ${i.openLowTicket}.`,
      `- Fizeram Raio X nos últimos 45 dias e não aplicaram para a mentoria: ${i.openRaioX}.`,
      ``,
      `## Produtos que mais venderam na semana`,
      ...(i.topProducts.length ? i.topProducts.slice(0, 5).map((p) => `- ${p.name}: ${brl(p.revenue)} em ${vendas(p.orders)}.`) : [`- Nenhuma venda dos produtos da mentoria.`]),
      ``,
    ],
    actions,
  );
}

// ------------------------------------------------------------------ Grupo
export type GrupoInput = {
  today: string;
  groups: {
    name: string; members: number; talkers30: number; msgs30: number; perDay: number; status: GroupHealth; trend: number | null;
    lastImportAt: string | null; joined7: number; left7: number; buyers: number; quiet60: number;
  }[];
};

export function grupoReport(i: GrupoInput): Report {
  const title = `Grupos em ${br(i.today)}`;
  if (!i.groups.length)
    return finish(title, ["Nenhum grupo do WhatsApp importado ainda."], [`## Grupos`, `- Nenhum grupo no Hub.`, ``], [
      "Exportar a conversa do grupo no WhatsApp (Mais > Exportar conversa > Sem mídia) e importar em Grupos.",
    ]);
  const actions: string[] = [];
  const sections: string[] = [];
  for (const g of i.groups) {
    const imported = g.lastImportAt ? g.lastImportAt.slice(0, 10) : null;
    const age = imported ? daysBetween(imported, i.today) : null;
    sections.push(`## ${g.name}`);
    if (!g.members) {
      sections.push(`- Sem membros nem mensagens no Hub${imported ? ` (importado em ${br(imported)})` : ""}.`, ``);
      actions.push(`O grupo ${g.name} entrou no Hub sem membros e sem mensagens: exportar a conversa de novo no WhatsApp (Mais > Exportar conversa > Sem mídia) e importar em Grupos.`);
      continue;
    }
    const trend = g.trend === null ? "" : ` (${g.trend >= 0 ? "+" : "−"}${Math.round(Math.abs(g.trend) * 100)}% vs 30 dias antes)`;
    sections.push(
      `- Saúde: ${g.status}. ${plural(g.talkers30, "pessoa falou", "pessoas falaram")} em 30 dias, de ${g.members} membros.`,
      `- Mensagens: ${g.msgs30} em 30 dias, ${g.perDay.toFixed(1).replace(".", ",")} por dia${trend}.`,
      `- Entraram ${g.joined7} e saíram ${g.left7} nos últimos 7 dias.`,
      `- Membros que já compraram: ${g.buyers}. Sem falar há 60 dias e sem compra: ${g.quiet60}.`,
      `- Dados da importação de ${imported ? br(imported) : "data desconhecida"}.`,
      ``,
    );
    if (g.status !== "Saudável")
      actions.push(`O grupo ${g.name} está ${g.status === "Parado" ? "parado" : "pedindo atenção"} (${g.perDay.toFixed(1).replace(".", ",")} mensagens por dia, ${plural(g.talkers30, "pessoa falando", "pessoas falando")}): puxar conversa amanhã com uma pergunta ou um desafio do dia.`);
    if (g.quiet60 > 0) actions.push(`${plural(g.quiet60, "membro", "membros")} do ${g.name} sem falar há 60 dias e sem compra: ver a lista de limpeza em Grupos.`);
    if (age !== null && age > 2) actions.push(`Os números do ${g.name} são de ${br(imported!)}: exportar e importar a conversa de novo para o relatório enxergar os últimos dias.`);
  }
  const first = i.groups[0];
  const lead = first.members
    ? `${first.name}: ${first.status}, ${plural(first.talkers30, "pessoa falando", "pessoas falando")} e ${first.perDay.toFixed(1).replace(".", ",")} mensagens por dia em 30 dias.`
    : `${first.name}: sem membros nem mensagens no Hub.`;
  return finish(title, [lead], sections, actions);
}

// ------------------------------------------------------------------ Marketing
export type MarketingInput = {
  start: string; end: string;
  revenue: Pair;
  origins: { label: string; product?: string; orders: number; revenue: number; buyers: number; advanced: number }[]; // semana
  invest: { week: number; lastDate: string | null };
  content: { generated: number; oldestGeneratedDays: number | null; posted7: number; postedTotal: number; good: number };
};

export function marketingReport(i: MarketingInput): Report {
  const total = i.origins.reduce((a, o) => a + o.revenue, 0);
  const unknown = i.origins.find((o) => o.label === "sem origem");
  const known = i.origins.filter((o) => o.label !== "sem origem");
  const best = [...known].filter((o) => o.advanced > 0).sort((a, b) => b.advanced - a.advanced || b.revenue - a.revenue)[0];
  const investAge = i.invest.lastDate ? daysBetween(i.invest.lastDate, i.end) : null;
  const name = (o: { label: string; product?: string }) => (o.product ? `${o.label} (${o.product})` : o.label);
  const actions: string[] = [];
  if (i.content.generated > 0)
    actions.push(`Postar os ${plural(i.content.generated, "carrossel que está", "carrosséis que estão")} em Gerados, em Conteúdos${i.content.oldestGeneratedDays ? ` (o mais antigo espera há ${plural(i.content.oldestGeneratedDays, "dia", "dias")})` : ""}.`);
  if (i.content.postedTotal > 0 && i.content.good === 0)
    actions.push("Marcar em Conteúdos os carrosséis que deram bom, para o gerador repetir o que funciona.");
  if (best) actions.push(`A origem que mais levou gente ao Raio X ou à mentoria foi ${name(best)}: ${plural(best.advanced, "pessoa", "pessoas")}. Colocar mais esforço nela.`);
  if (unknown && total > 0 && unknown.revenue / total >= 0.3)
    actions.push(`${Math.round((unknown.revenue / total) * 100)}% do faturamento da semana veio sem origem marcada: usar link com src ou utm em cada canal.`);
  if (investAge === null || investAge > 3)
    actions.push(`Lançar o investimento em anúncios no Dashboard (${i.invest.lastDate ? `último lançamento em ${br(i.invest.lastDate)}` : "nenhum lançamento"}), para comparar origem paga e orgânica.`);

  return finish(
    `Marketing da semana ${brShort(i.start)} a ${brShort(i.end)}`,
    [
      `Semana: ${brl(i.revenue.cur)}${vs(i.revenue.cur, i.revenue.prev, "da semana anterior")} vindo de ${plural(known.length, "origem marcada", "origens marcadas")}${known[0] ? `; a maior foi ${name(known[0])}, com ${brl(known[0].revenue)}` : ""}.`,
      `Conteúdo: ${plural(i.content.generated, "carrossel esperando", "carrosséis esperando")} para postar, ${i.content.posted7} postados na semana, ${i.content.good} marcados como deram bom.`,
    ],
    [
      `## De onde vieram as vendas (${br(i.start)} a ${br(i.end)}, produtos da mentoria)`,
      ...(i.origins.length
        ? i.origins.slice(0, 8).map((o) => `- ${name(o)}: ${brl(o.revenue)} em ${vendas(o.orders)}, ${plural(o.buyers, "comprador", "compradores")}, ${o.advanced} já no Raio X ou na mentoria.`)
        : [`- Nenhuma venda na semana.`]),
      ``,
      `## Anúncios`,
      `- Investimento lançado na semana: ${brl(i.invest.week)}${i.invest.week > 0 ? `, ROAS ${(i.revenue.cur / i.invest.week).toFixed(2).replace(".", ",")}` : ""}.`,
      `- Último lançamento de investimento: ${i.invest.lastDate ? br(i.invest.lastDate) : "nenhum"}.`,
      ``,
      `## Conteúdo`,
      `- Gerados esperando post: ${i.content.generated}.`,
      `- Postados na semana: ${i.content.posted7} (no total: ${i.content.postedTotal}).`,
      `- Deram bom: ${i.content.good}.`,
      ``,
    ],
    actions,
  );
}

/** Origem de uma venda: campanha do Meta (pelo id numérico), utm_source, src do link ou "sem origem". */
export function saleOrigin(s: { campaign_id: string | null; utm_source: string | null; src: string | null }) {
  const camp = s.campaign_id?.match(/\d{12,}/)?.[0];
  if (camp) return `campanha Meta …${camp.slice(-6)}`;
  if (s.utm_source?.trim()) return `utm ${s.utm_source.trim().toLowerCase()}`;
  if (s.src?.trim()) return `link ${s.src.trim()}`;
  return "sem origem";
}
