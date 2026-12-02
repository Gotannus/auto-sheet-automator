// Relatório do Agente Gestor montado direto dos números do CRM (sem IA): o que
// vendeu, o que está pendente e o que fazer hoje. Puro, sem I/O.
import { brl } from "@/lib/business/model";

export type GestorInput = {
  today: string; // yyyy-mm-dd (São Paulo)
  sales7: { revenue: number; orders: number };
  salesPrev7: { revenue: number; orders: number };
  salesYesterday: { revenue: number; orders: number };
  salesToday: { revenue: number; orders: number };
  /** Calls e sessões de hoje, já no formato "10:00 Sessão · Nome". */
  agendaToday: string[];
  raioXMonth: { count: number; revenue: number };
  openApps: { count: number; oldestDays: number | null };
  activeMentorships: number;
  openRecoveries: { count: number; value: number };
  newContacts7: number;
  upcoming7: { calls: number; raioX: number; raioXUnpaid: number; sessions: number };
  topProduct: { name: string; revenue: number } | null;
};

const pct = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);

export function gestorReport(i: GestorInput): { title: string; summary: string[]; body: string } {
  const change = pct(i.sales7.revenue, i.salesPrev7.revenue);
  const trend = change === null ? "" : change >= 0 ? ` (${change}% acima dos 7 dias anteriores)` : ` (${Math.abs(change)}% abaixo dos 7 dias anteriores)`;
  const actions: string[] = [];
  if (i.openApps.count > 0)
    actions.push(`Responder ${i.openApps.count} ${i.openApps.count === 1 ? "aplicação aberta" : "aplicações abertas"} da mentoria${i.openApps.oldestDays !== null ? ` (a mais antiga espera há ${i.openApps.oldestDays} dias)` : ""}.`);
  if (i.upcoming7.raioXUnpaid > 0)
    actions.push(`Conferir o pagamento de ${i.upcoming7.raioXUnpaid} Raio X ${i.upcoming7.raioXUnpaid === 1 ? "agendado" : "agendados"} sem compra encontrada pelo e-mail.`);
  if (i.openRecoveries.count > 0)
    actions.push(`Chamar no WhatsApp ${i.openRecoveries.count} ${i.openRecoveries.count === 1 ? "pedido pendente" : "pedidos pendentes"} (${brl(i.openRecoveries.value)}), em Recuperação.`);
  if (change !== null && change <= -20) actions.push("A receita da semana caiu mais de 20%: olhar as campanhas e o grupo gratuito.");
  if (!actions.length) actions.push("Nada urgente hoje: seguir com conteúdo e grupo.");

  const vendas = (n: number) => (n === 1 ? "venda" : "vendas");
  const agenda = i.agendaToday.length ? i.agendaToday.join(", ") : "nada marcado";
  const summary = [
    `Hoje até agora: ${brl(i.salesToday.revenue)} em ${i.salesToday.orders} ${vendas(i.salesToday.orders)}. Últimos 7 dias: ${brl(i.sales7.revenue)} em ${i.sales7.orders} ${vendas(i.sales7.orders)}${trend}.`,
    `Agenda de hoje: ${agenda}. Próximos 7 dias: ${i.upcoming7.raioX} Raio X, ${i.upcoming7.calls} outras calls e ${i.upcoming7.sessions} sessões.`,
    actions[0],
  ];
  const body = [
    `## Hoje`,
    `- Vendas até agora: ${brl(i.salesToday.revenue)} em ${i.salesToday.orders} ${vendas(i.salesToday.orders)}.`,
    ...(i.agendaToday.length ? [`- Agenda:`, ...i.agendaToday.map((a) => `  - ${a}`)] : [`- Agenda: nada marcado.`]),
    ``,
    `## Vendas (produtos da mentoria)`,
    `- Ontem: ${brl(i.salesYesterday.revenue)} em ${i.salesYesterday.orders} ${i.salesYesterday.orders === 1 ? "venda" : "vendas"}.`,
    `- Últimos 7 dias: ${brl(i.sales7.revenue)} em ${i.sales7.orders} vendas${trend}.`,
    `- Raio X no mês: ${i.raioXMonth.count} (${brl(i.raioXMonth.revenue)}).`,
    i.topProduct ? `- Produto que mais vendeu na semana: ${i.topProduct.name} (${brl(i.topProduct.revenue)}).` : `- Nenhuma venda dos produtos da mentoria na semana.`,
    ``,
    `## Mentoria`,
    `- Mentorias ativas (no prazo ou com call nos últimos ou próximos 30 dias): ${i.activeMentorships}.`,
    `- Aplicações abertas: ${i.openApps.count}.`,
    `- Agenda dos próximos 7 dias: ${i.upcoming7.raioX} Raio X (${i.upcoming7.raioXUnpaid} sem pagamento encontrado), ${i.upcoming7.calls} outras calls, ${i.upcoming7.sessions} sessões.`,
    ``,
    `## Contatos e recuperação`,
    `- Contatos novos em 7 dias: ${i.newContacts7}.`,
    `- Pedidos pendentes para recuperar: ${i.openRecoveries.count} (${brl(i.openRecoveries.value)}).`,
    ``,
    `## O que fazer hoje`,
    ...actions.map((a) => `- ${a}`),
  ].join("\n");
  return { title: `Resumo do dia ${i.today.split("-").reverse().join("/")}`, summary, body };
}
