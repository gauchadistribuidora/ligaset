import { getGroupContext } from "@/lib/data";
import { financeSummary } from "@/lib/finance";
import { brl, CATEGORIA_LABEL, monthLabel, shortDate } from "@/lib/format";
import { PageHeader, Stat } from "@/components/ui";
import PdfButton from "@/components/PdfButton";
import { notFound } from "next/navigation";

export default async function FinanceReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, isAdmin } = await getGroupContext(id);
  if (!isAdmin) notFound();

  const s = await financeSummary(supabase, id);
  // Quanto entrou por categoria do membro. O banco soma (financeiro_por_categoria).
  const { data: porCategoria } = await supabase.rpc("financeiro_por_categoria", {
    p_group: id,
  });
  const cats = ((porCategoria ?? []) as any[]).map((c) => ({
    ...c,
    total: Number(c.mensalidade_recebido) + Number(c.jogo_recebido),
  }));
  const somaCats = cats.reduce((t, c) => t + c.total, 0);

  return (
    <div className="space-y-5">
      <div className="no-print">
        <PageHeader
          title="Relatório financeiro"
          subtitle={s.groupName}
          back={`/app/groups/${id}/payments`}
        />
      </div>

      <div className="print-area space-y-5">
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Arrecadado" value={brl(s.received)} valueClassName="text-sm leading-tight tabular-nums sm:text-lg" />
          <Stat label="Despesas" value={brl(s.totalExpenses)} valueClassName="text-sm leading-tight tabular-nums sm:text-lg" />
          <Stat
            label="Saldo"
            valueClassName="text-sm leading-tight tabular-nums sm:text-lg"
            value={
              <span className={s.saldo < 0 ? "text-rose-500" : "text-court-600"}>
                {brl(s.saldo)}
              </span>
            }
          />
        </div>

        <p className="px-1 text-sm text-slate-500">
          {s.pendingCount + s.overdueCount} mensalidade(s) pendente(s)/vencida(s) —{" "}
          {brl(s.pendingAmount)} a receber.
        </p>

        <section>
          <h3 className="mb-2 font-bold text-slate-800">Por categoria</h3>
          <div className="card !p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-400">
                <tr className="border-b border-slate-100">
                  <th className="py-2 pl-4 text-left font-medium">Categoria</th>
                  <th className="text-right font-medium">Mensalidade</th>
                  <th className="text-right font-medium">Jogos</th>
                  <th className="text-right font-medium">Este mês</th>
                  <th className="py-2 pr-4 text-right font-medium">A receber</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {cats.map((c) => (
                  <tr key={c.categoria} className="border-b border-slate-50 last:border-0">
                    <td className="py-2 pl-4 text-slate-700">
                      {CATEGORIA_LABEL[c.categoria] ?? c.categoria}
                      <span className="text-xs text-slate-400"> · {c.pessoas}</span>
                    </td>
                    <td className="text-right">{brl(Number(c.mensalidade_recebido))}</td>
                    <td className="text-right">{brl(Number(c.jogo_recebido))}</td>
                    <td className="text-right font-semibold text-court-600">
                      {brl(Number(c.recebido_no_mes))}
                    </td>
                    <td className="py-2 pr-4 text-right text-amber-600">
                      {brl(Number(c.a_receber))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 px-1 text-xs text-slate-400">
            Recebido em cobranças, sem o churrasco: {brl(somaCats)}. Vale a
            categoria ATUAL de cada pessoa — quem mudou de categoria leva o
            histórico junto.
          </p>
        </section>

        <section>
          <h3 className="mb-2 font-bold text-slate-800">
            Recebimentos de cobranças ({s.recebimentos.length})
          </h3>
          {s.recebimentos.length ? (
            <div className="card !p-0">
              <table className="w-full text-sm">
                <thead className="text-xs text-slate-400">
                  <tr className="border-b border-slate-100">
                    <th className="py-2 pl-4 text-left font-medium">Data</th>
                    <th className="text-left font-medium">Origem</th>
                    <th className="py-2 pr-4 text-right font-medium">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {s.recebimentos.map((p: any, i: number) => (
                    <tr key={i} className="border-b border-slate-50 last:border-0">
                      <td className="py-2 pl-4 text-slate-500">
                        {shortDate(p.paid_at ?? p.reference_month)}
                      </td>
                      <td className="text-slate-700">{origem(p)}</td>
                      <td className="py-2 pr-4 text-right font-semibold text-court-600">
                        {brl(Number(p.amount))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-1 text-sm text-slate-400">
              Nenhuma cobrança recebida ainda.
            </p>
          )}
        </section>

        <section>
          <h3 className="mb-2 font-bold text-slate-800">Despesas</h3>
          {s.expenses.length ? (
            <div className="card !p-0">
              <table className="w-full text-sm">
                <thead className="text-xs text-slate-400">
                  <tr className="border-b border-slate-100">
                    <th className="py-2 pl-4 text-left font-medium">Data</th>
                    <th className="text-left font-medium">Descrição</th>
                    <th className="py-2 pr-4 text-right font-medium">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {s.expenses.map((e: any, i: number) => (
                    <tr key={i} className="border-b border-slate-50 last:border-0">
                      <td className="py-2 pl-4 text-slate-500">{shortDate(e.expense_date)}</td>
                      <td className="text-slate-700">
                        {e.description}
                        {e.category ? (
                          <span className="text-slate-400"> ({e.category})</span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-4 text-right font-semibold text-rose-500">
                        − {brl(Number(e.amount))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-slate-400">Nenhuma despesa lançada.</p>
          )}
        </section>
      </div>

      <div className="no-print space-y-2">
        <PdfButton
          dados={{
            titulo: "Relatório financeiro",
            subtitulo: s.groupName,
            arquivo: `financeiro-${s.groupName}`,
            secoes: [
              {
                titulo: "Resumo",
                colunas: ["Item", "Valor"],
                linhas: [
                  ["Arrecadado (total)", brl(s.received)],
                  ["  de cobranças pagas", brl(s.totalMensalidades)],
                  ["  de receitas à mão", brl(s.totalRevenues)],
                  ["Despesas", brl(s.totalExpenses)],
                  ["Saldo", brl(s.saldo)],
                  [
                    "Pendentes / vencidas",
                    `${s.pendingCount + s.overdueCount} (${brl(
                      s.pendingAmount
                    )})`,
                  ],
                ],
              },
              {
                titulo: `Recebimentos de cobranças (${s.recebimentos.length})`,
                colunas: ["Data", "Origem", "Valor"],
                linhas: s.recebimentos.map((p: any) => [
                  shortDate(p.paid_at ?? p.reference_month),
                  origem(p),
                  brl(Number(p.amount)),
                ]),
              },
              {
                titulo: "Receitas lançadas à mão",
                colunas: ["Data", "Descrição", "Categoria", "Valor"],
                linhas: (s.revenues ?? []).map((r: any) => [
                  shortDate(r.revenue_date),
                  r.description,
                  r.category ?? "",
                  brl(Number(r.amount)),
                ]),
              },
              {
                titulo: "Despesas",
                colunas: ["Data", "Descrição", "Categoria", "Valor"],
                linhas: (s.expenses ?? []).map((e: any) => [
                  shortDate(e.expense_date),
                  e.description,
                  e.category ?? "",
                  brl(Number(e.amount)),
                ]),
              },
            ],
          }}
        />
      </div>
    </div>
  );
}

// Cobranca paga: de onde veio o dinheiro.
function origem(p: any) {
  const nome = p.member?.name || "Atleta";
  if (p.kind === "churrasco") return `${nome} — churrasco`;
  if (p.kind === "convidado") return `${nome} — quadra de convidado`;
  if (p.kind === "avulso") return `${nome} — jogo avulso`;
  return `${nome} — mensalidade ${monthLabel(p.reference_month)}`;
}
