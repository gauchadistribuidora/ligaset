import { getGroupContext } from "@/lib/data";
import { Stat, EmptyState } from "@/components/ui";
import { brl, monthLabel } from "@/lib/format";
import GenerateChargesForm from "@/components/GenerateChargesForm";
import AddPaymentForm from "@/components/AddPaymentForm";
import ListaMensalidades from "@/components/ListaMensalidades";
import RelatorioMensalidades from "@/components/RelatorioMensalidades";
import ExpenseForm from "@/components/ExpenseForm";
import ExpenseRow from "@/components/ExpenseRow";
import RevenueForm from "@/components/RevenueForm";
import RevenueRow from "@/components/RevenueRow";
import PixQR from "@/components/PixQR";
import CobrancaPorLink from "@/components/CobrancaPorLink";
import PainelMensalista from "@/components/PainelMensalista";
import FechamentoDoMes from "@/components/FechamentoDoMes";
import GerenciarCategorias from "@/components/GerenciarCategorias";
import ClassificarLancamentos from "@/components/ClassificarLancamentos";
import { buscarTudo } from "@/lib/supabase/buscar-tudo";

export const dynamic = "force-dynamic";

// Mês anterior a "2026-12" -> "2026-11".
const mesAnterior = (m: string) => {
  const [a, n] = m.split("-").map(Number);
  return n === 1 ? `${a - 1}-12` : `${a}-${String(n - 1).padStart(2, "0")}`;
};
// Hoje no horário de Brasília ("2026-12-14").
const hojeBR = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

export default async function PaymentsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, user, group, isAdmin, settings } = await getGroupContext(id);

  // Listas: de mil em mil (o Supabase corta em 1.000 sem avisar).
  const payments = await buscarTudo(() =>
    supabase
      .from("payments")
      .select(
        "*, member:group_members(id, name, profile:profiles(full_name, avatar_url)), lancador:profiles!payments_approved_by_fkey(full_name)"
      )
      .eq("group_id", id)
      .order("reference_month", { ascending: false })
      .order("id")
  );
  const umSo = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
  const rows = ((payments ?? []) as any[]).map((p) => ({
    ...p,
    lancador: umSo(p.lancador),
  }));

  const expenses = await buscarTudo(() =>
    supabase
      .from("expenses")
      .select("*, lancador:profiles!expenses_created_by_fkey(full_name)")
      .eq("group_id", id)
      .order("expense_date", { ascending: false })
      .order("id")
  );
  const expenseRows = ((expenses ?? []) as any[]).map((e) => ({
    ...e,
    lancador: umSo(e.lancador),
  }));

  const revenues = await buscarTudo(() =>
    supabase
      .from("revenues")
      .select("*, lancador:profiles!revenues_created_by_fkey(full_name)")
      .eq("group_id", id)
      .order("revenue_date", { ascending: false })
      .order("id")
  );
  const revenueRows = ((revenues ?? []) as any[]).map((r) => ({
    ...r,
    lancador: umSo(r.lancador),
  }));

  // jogadores do grupo (para a cobrança avulsa)
  const { data: members } = isAdmin
    ? await supabase
        .from("group_members")
        .select("id, name")
        .eq("group_id", id)
        .eq("status", "active")
        .order("name")
    : { data: [] as any[] };

  // O que EU devo. A cobranca do churrasco carrega o Pix de quem comprou a
  // carne; o resto vai para a chave do grupo.
  const { data: euMembro } = await supabase
    .from("group_members")
    .select("id")
    .eq("group_id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  const minhasAbertas = rows.filter(
    (p) =>
      p.member_id === euMembro?.id &&
      (p.status === "pending" || p.status === "overdue")
  );

  // Totais: quem soma é o banco (financeiro_resumo). "Vencida" é a cobrança
  // pendente com vencimento passado, calculada na leitura (nada é regravado).
  const mesAtual = hojeBR().slice(0, 7);
  const { data: resumo } = await supabase.rpc("financeiro_resumo", { p_group: id });
  const r = (resumo ?? {}) as Record<string, any>;
  const num = (v: any) => Number(v ?? 0);
  const received = num(r.recebido_cobrancas);
  const totalRevenues = num(r.receitas);
  const totalExpenses = num(r.despesas);
  const saldo = num(r.saldo);
  const pending = num(r.pendentes_qtd);
  const overdue = num(r.vencidas_qtd);
  const saldoInicial = num(r.saldo_inicial);
  const entradasMes = num(r.entradas_mes);
  const saidasMes = num(r.saidas_mes);
  const saldoFinal = saldoInicial + entradasMes - saidasMes;
  const hoje = hojeBR();
  const vencida = (p: any) =>
    (p.status === "pending" || p.status === "overdue") &&
    !!p.due_date &&
    p.due_date < hoje;

  // O fechamento é do mês que já terminou: fechar o mês corrente congelava
  // zeros (novembro foi fechado assim).
  const mesFechar = mesAnterior(mesAtual);
  const { data: resumoFechar } = isAdmin
    ? await supabase.rpc("financeiro_resumo", { p_group: id, p_mes: `${mesFechar}-01` })
    : { data: null };
  const rf = (resumoFechar ?? {}) as Record<string, any>;

  // Situacao de cada mensalista: quanto esta em aberto e desde quando.
  const { data: todosMembros } = isAdmin
    ? await supabase
        .from("group_members")
        .select("id, name")
        .eq("group_id", id)
        .eq("status", "active")
        .eq("is_guest", false)
        .order("name")
    : { data: [] as any[] };

  const painel = (todosMembros ?? []).map((m: any) => {
    const minhas = rows.filter(
      (p) =>
        p.member_id === m.id &&
        (p.status === "pending" || p.status === "overdue")
    );
    const pagas = rows
      .filter((p) => p.member_id === m.id && p.status === "paid")
      .map((p) => p.paid_at ?? p.reference_month)
      .sort();
    const meses = minhas.map((p) => p.reference_month).sort();
    return {
      id: m.id,
      nome: m.name || "Sem nome",
      emAberto: minhas.reduce((s, p) => s + Number(p.amount), 0),
      vencidas: minhas.filter(vencida).length,
      pendentes: minhas.filter((p) => !vencida(p)).length,
      desdeQuando: meses[0] ?? null,
      ultimoPagamento: pagas[pagas.length - 1] ?? null,
    };
  });
  const totalAberto = painel.reduce((s: number, l: any) => s + l.emAberto, 0);

  const { data: fechamentos } = isAdmin
    ? await supabase
        .from("month_closings")
        .select("*")
        .eq("group_id", id)
        .order("reference_month", { ascending: false })
    : { data: [] as any[] };

  // Números de hoje de cada mês fechado: se mudaram, o fechamento avisa.
  const atuaisDosFechados: Record<string, { entradas: number; saidas: number }> = {};
  for (const f of ((fechamentos ?? []) as any[]).slice(0, 12)) {
    const { data } = await supabase.rpc("financeiro_resumo", {
      p_group: id,
      p_mes: f.reference_month,
    });
    const d = (data ?? {}) as Record<string, any>;
    atuaisDosFechados[f.id] = { entradas: num(d.entradas_mes), saidas: num(d.saidas_mes) };
  }

  // Lançamentos sem tipo/categoria, para o administrador classificar.
  const { data: semClassificacao } = isAdmin
    ? await supabase.rpc("financeiro_sem_classificacao", { p_group: id })
    : { data: null };

  const { data: categorias } = await supabase
    .from("finance_categories")
    .select("id, kind, name")
    .eq("group_id", id)
    .order("name");
  const catReceita = (categorias ?? [])
    .filter((c: any) => c.kind === "receita")
    .map((c: any) => c.name);
  const catDespesa = (categorias ?? [])
    .filter((c: any) => c.kind === "despesa")
    .map((c: any) => c.name);

  const byMonth: Record<string, any[]> = {};
  for (const p of rows) {
    (byMonth[p.reference_month] ??= []).push(p);
  }
  const months = Object.keys(byMonth).sort().reverse();

  return (
    <div className="space-y-5">
      {/* O que eu devo, com o Pix pronto. Vem antes de tudo: e o que a pessoa
          abriu a tela para resolver. */}
      {minhasAbertas.length > 0 && settings?.pix_key && (
        <div className="card space-y-3">
          <p className="text-sm font-semibold text-slate-700">
            💸 Você tem {minhasAbertas.length} cobrança(s) em aberto
          </p>
          {minhasAbertas.map((p: any) => (
            <PixQR
              key={p.id}
              chave={p.pix_key || settings.pix_key}
              tipo={p.pix_key ? null : settings.pix_key_type ?? null}
              nome={group.name}
              cidade={settings.pix_city ?? null}
              valor={Number(p.amount)}
              descricao={
                p.kind === "churrasco"
                  ? "Churrasco"
                  : p.kind === "convidado"
                  ? "Convidado"
                  : p.kind === "avulso"
                  ? "Jogo avulso"
                  : monthLabel(p.reference_month)
              }
              titulo={
                p.kind === "churrasco"
                  ? "🍖 Churrasco — pagar com Pix"
                  : p.kind === "convidado"
                  ? "🙋 Quadra do convidado — pagar com Pix"
                  : p.kind === "avulso"
                  ? "🎾 Jogo avulso — pagar com Pix"
                  : `Mensalidade ${monthLabel(p.reference_month)}`
              }
            />
          ))}
          <p className="text-xs text-slate-400">
            Depois de pagar, o administrador confirma o recebimento e a
            cobrança sai daqui.
          </p>
        </div>
      )}

      {isAdmin && (
        <PainelMensalista linhas={painel} totalAberto={totalAberto} />
      )}

      {isAdmin && (
        <FechamentoDoMes
          groupId={id}
          mesAtual={mesFechar}
          previa={{
            saldoInicial: num(rf.saldo_inicial),
            entradas: num(rf.entradas_mes),
            saidas: num(rf.saidas_mes),
            saldoFinal: num(rf.saldo_inicial) + num(rf.entradas_mes) - num(rf.saidas_mes),
          }}
          fechamentos={(fechamentos ?? []) as any[]}
          atuais={atuaisDosFechados}
        />
      )}

      {isAdmin && semClassificacao && (
        <ClassificarLancamentos
          groupId={id}
          cobrancas={((semClassificacao as any).cobrancas ?? []) as any[]}
          despesas={((semClassificacao as any).despesas ?? []) as any[]}
          categoriasDespesa={catDespesa}
        />
      )}

      {isAdmin && (
        <GerenciarCategorias
          groupId={id}
          categorias={(categorias ?? []) as any[]}
        />
      )}

      {isAdmin && <CobrancaPorLink groupId={id} />}

      <div className="grid grid-cols-3 gap-3">
        <Stat
          label="Arrecadado"
          value={brl(received + totalRevenues)}
          valueClassName="text-sm leading-tight tabular-nums sm:text-lg"
        />
        <Stat
          label="Despesas"
          value={brl(totalExpenses)}
          valueClassName="text-sm leading-tight tabular-nums sm:text-lg"
        />
        <Stat
          label="Saldo"
          valueClassName="text-sm leading-tight tabular-nums sm:text-lg"
          value={
            <span className={saldo < 0 ? "text-rose-500" : "text-court-600"}>
              {brl(saldo)}
            </span>
          }
        />
      </div>

      {/* Resumo do mês — o que entrou, o que saiu e como o caixa terminou */}
      <section className="card">
        <h3 className="mb-3 font-bold capitalize text-slate-800">
          📊 Resumo de {monthLabel(mesAtual + "-01")}
        </h3>
        <div className="divide-y divide-slate-100 text-sm">
          <div className="flex items-center justify-between py-2">
            <span className="text-slate-500">Saldo inicial</span>
            <span className="font-semibold tabular-nums text-slate-700">
              {brl(saldoInicial)}
            </span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-slate-500">Entradas</span>
            <span className="font-semibold tabular-nums text-court-600">
              + {brl(entradasMes)}
            </span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-slate-500">Saídas</span>
            <span className="font-semibold tabular-nums text-rose-500">
              − {brl(saidasMes)}
            </span>
          </div>
          <div className="flex items-center justify-between pt-3">
            <span className="font-bold text-slate-800">Saldo final</span>
            <span
              className={`text-lg font-black tabular-nums ${
                saldoFinal < 0 ? "text-rose-500" : "text-court-600"
              }`}
            >
              {brl(saldoFinal)}
            </span>
          </div>
        </div>
      </section>

      {isAdmin && (
        <>
          <p className="px-1 text-xs text-slate-400">
            {pending} pendente(s) • {overdue} vencida(s)
            {overdue > 0 ? ` (${brl(num(r.vencidas_valor))})` : ""}.
            {settings && Number(settings.monthly_fee) > 0
              ? ` Mensalidade: ${brl(Number(settings.monthly_fee))} • vence dia ${settings.due_day}.`
              : " Defina o valor da mensalidade nas configurações ⚙️."}
          </p>

          <div className="space-y-2">
            <GenerateChargesForm groupId={id} />
            <AddPaymentForm groupId={id} members={members ?? []} />
            <a
              href={`/app/groups/${id}/financeiro/relatorio`}
              className="btn-ghost block w-full text-center"
            >
              📄 Relatório financeiro
            </a>
          </div>
        </>
      )}

      <section>
        <h3 className="mb-2 font-bold text-slate-800">💰 Receitas</h3>
        {isAdmin && <RevenueForm groupId={id} extras={catReceita} />}
        {revenueRows.length ? (
          <div className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-card">
            {revenueRows.map((r) => (
              <RevenueRow
                key={r.id}
                groupId={id}
                revenue={r}
                canManage={isAdmin}
                extras={catReceita}
              />
            ))}
          </div>
        ) : (
          <p className="px-1 py-2 text-sm text-slate-400">
            Nenhuma receita lançada à mão. Mensalidades e cobranças entram
            sozinhas.
          </p>
        )}

        <h3 className="!mt-6 mb-2 font-bold text-slate-800">💸 Despesas</h3>
        {isAdmin && <ExpenseForm groupId={id} extras={catDespesa} />}
        {expenseRows.length > 0 ? (
          <div className="card mt-2 divide-y divide-slate-100 !p-0">
            {expenseRows.map((e) => (
              <ExpenseRow
                key={e.id}
                groupId={id}
                expense={e}
                canManage={isAdmin}
                extras={catDespesa}
              />
            ))}
          </div>
        ) : (
          <p className="px-1 text-sm text-slate-400">
            Nenhuma despesa lançada.
          </p>
        )}
      </section>

      {months.length > 0 && (
        <h3 className="!mt-6 px-1 font-bold text-slate-800">🧾 Mensalidades</h3>
      )}

      {isAdmin && months.length > 0 && (
        <RelatorioMensalidades
          groupId={id}
          grupo={group.name}
          meses={months}
          porMes={byMonth}
          pix={settings?.pix_key ?? null}
        />
      )}

      {months.length ? (
        <ListaMensalidades
          groupId={id}
          meses={months}
          porMes={byMonth}
          canManage={isAdmin}
        />
      ) : (
        <EmptyState
          icon="💰"
          title="Sem mensalidades"
          desc={
            isAdmin
              ? "Gere as cobranças do mês ou adicione uma cobrança avulsa para começar."
              : "Ainda não há mensalidades registradas neste grupo."
          }
        />
      )}
    </div>
  );
}
