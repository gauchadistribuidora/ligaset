"use client";

import { useState, useTransition } from "react";
import { classificarLancamentos } from "@/app/actions/finance";
import { CATEGORIAS_DESPESA } from "@/lib/categorias";
import { brl, CATEGORIA_LABEL, monthLabel, shortDate } from "@/lib/format";

type Cobranca = {
  id: string;
  nome: string | null;
  categoria: string | null;
  valor: number;
  mes: string | null;
  pago_em: string | null;
  status: string;
  jogo: string | null;
  jogo_data: string | null;
  sugestao: string;
};
type Despesa = { id: string; descricao: string; valor: number; data: string };

const TIPOS = [
  { valor: "mensalidade", rotulo: "Mensalidade" },
  { valor: "convidado", rotulo: "Convidado" },
  { valor: "avulso", rotulo: "Jogo avulso" },
  { valor: "churrasco", rotulo: "Churrasco" },
];

// Cobranças sem tipo e despesas sem categoria deixam os relatórios errados
// ("quanto gastamos com quadra?"). Aqui o administrador classifica: a cobrança
// já vem com a sugestão do tipo, a despesa pede a categoria. Só o rótulo muda;
// valor, data e quem pagou ficam como foram lançados.
export default function ClassificarLancamentos({
  groupId,
  cobrancas,
  despesas,
  categoriasDespesa = [],
}: {
  groupId: string;
  cobrancas: Cobranca[];
  despesas: Despesa[];
  categoriasDespesa?: string[];
}) {
  const [aberto, setAberto] = useState(false);
  const [tipos, setTipos] = useState<Record<string, string>>(() =>
    Object.fromEntries(cobrancas.map((c) => [c.id, c.sugestao]))
  );
  const [cats, setCats] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);

  const total = cobrancas.length + despesas.length;
  if (total === 0) return null;

  const opcoesDespesa = Array.from(new Set([...CATEGORIAS_DESPESA, ...categoriasDespesa]));
  const despesasProntas = despesas.filter((d) => (cats[d.id] ?? "").trim());

  function salvar() {
    setAviso(null);
    start(async () => {
      const res = await classificarLancamentos(
        groupId,
        cobrancas.map((c) => ({ id: c.id, tipo: tipos[c.id] ?? c.sugestao })),
        despesasProntas.map((d) => ({ id: d.id, categoria: cats[d.id].trim() }))
      );
      if (res.error) {
        setAviso({ tipo: "erro", texto: res.error });
        return;
      }
      const faltam = despesas.length - despesasProntas.length;
      setAviso({
        tipo: "ok",
        texto: `Classificados: ${res.cobrancas} cobrança(s) e ${res.despesas} despesa(s). ✓${
          faltam ? ` Faltam ${faltam} despesa(s) sem categoria.` : ""
        }`,
      });
    });
  }

  return (
    <div className="card space-y-3 !bg-amber-50 ring-1 ring-amber-200">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="flex w-full items-center justify-between text-left"
      >
        <span className="text-sm font-bold text-amber-800">
          🏷️ {total} {total === 1 ? "lançamento" : "lançamentos"} sem classificação
        </span>
        <span className="text-xs font-semibold text-amber-700">
          {aberto ? "fechar" : "classificar"}
        </span>
      </button>

      {aviso && (
        <p
          className={`rounded-xl px-3 py-2 text-sm ${
            aviso.tipo === "ok" ? "bg-court-50 text-court-700" : "bg-rose-50 text-rose-600"
          }`}
        >
          {aviso.texto}
        </p>
      )}

      {aberto && (
        <>
          <p className="text-xs text-amber-800">
            Sem tipo ou categoria, os relatórios não sabem onde somar. Confira a
            sugestão de cada cobrança e escolha a categoria de cada despesa. Só a
            classificação muda: valor, data e quem pagou ficam como foram
            lançados.
          </p>

          {despesas.length > 0 && (
            <section className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-amber-700">
                Despesas sem categoria ({despesas.length})
              </p>
              <ul className="space-y-2">
                {despesas.map((d) => (
                  <li key={d.id} className="rounded-xl bg-white p-3 ring-1 ring-amber-100">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-slate-800">
                          {d.descricao}
                        </p>
                        <p className="text-xs text-slate-400">{shortDate(d.data)}</p>
                      </div>
                      <span className="shrink-0 text-sm font-bold tabular-nums text-rose-500">
                        − {brl(Number(d.valor))}
                      </span>
                    </div>
                    <input
                      list={`cats-${groupId}`}
                      value={cats[d.id] ?? ""}
                      onChange={(e) => setCats((c) => ({ ...c, [d.id]: e.target.value }))}
                      placeholder="Categoria (escolha ou escreva)"
                      maxLength={40}
                      className="input mt-2 !py-2 text-sm"
                    />
                  </li>
                ))}
              </ul>
              <datalist id={`cats-${groupId}`}>
                {opcoesDespesa.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            </section>
          )}

          {cobrancas.length > 0 && (
            <section className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-amber-700">
                Cobranças sem tipo ({cobrancas.length}) — já com a sugestão
              </p>
              <ul className="max-h-[60vh] divide-y divide-amber-100 overflow-auto rounded-xl bg-white ring-1 ring-amber-100">
                {cobrancas.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-semibold text-slate-800">
                        {c.nome ?? "Sem nome"}{" "}
                        <span className="font-bold tabular-nums text-slate-600">
                          {brl(Number(c.valor))}
                        </span>
                      </p>
                      <p className="text-xs text-slate-400">
                        {c.jogo
                          ? `Jogo ${c.jogo_data ? shortDate(c.jogo_data) : c.jogo}`
                          : c.mes
                          ? monthLabel(c.mes)
                          : "sem mês"}
                        {c.categoria ? ` · hoje é ${CATEGORIA_LABEL[c.categoria] ?? c.categoria}` : ""}
                        {c.status === "paid" ? " · pago" : " · em aberto"}
                      </p>
                    </div>
                    <select
                      value={tipos[c.id] ?? c.sugestao}
                      onChange={(e) => setTipos((t) => ({ ...t, [c.id]: e.target.value }))}
                      aria-label={`Tipo da cobrança de ${c.nome ?? "sem nome"}`}
                      className="shrink-0 rounded-lg border-0 bg-slate-100 px-2 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      {TIPOS.map((t) => (
                        <option key={t.valor} value={t.valor}>
                          {t.rotulo}
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <button
            type="button"
            disabled={pending}
            onClick={salvar}
            className="btn-primary w-full !py-2 text-sm"
          >
            {pending
              ? "Salvando..."
              : `Salvar classificação (${cobrancas.length} cobrança(s)${
                  despesasProntas.length ? ` e ${despesasProntas.length} despesa(s)` : ""
                })`}
          </button>
        </>
      )}
    </div>
  );
}
