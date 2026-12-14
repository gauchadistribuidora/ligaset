"use client";

import { useState } from "react";
import { CATEGORIA_LABEL, shortDate } from "@/lib/format";

export type Juncao = {
  id: string;
  manter_nome: string;
  feito_por_nome: string | null;
  feito_em: string;
  juntados: {
    nome: string;
    categoria?: string;
    telefone?: string | null;
    desde?: string | null;
    presencas?: number;
    pagamentos?: number;
    arquivado?: boolean;
  }[];
};

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });

// Quem juntou o quê e quando: para responder "cadê o cadastro do Fulano?"
// sem depender de memória. Só o administrador do grupo enxerga (RLS).
export default function HistoricoJuncoes({ juncoes }: { juncoes: Juncao[] }) {
  const [aberto, setAberto] = useState(false);
  if (juncoes.length === 0) return null;

  return (
    <div className="card space-y-2">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="flex w-full items-center justify-between text-left"
      >
        <span className="text-sm font-bold text-slate-700">
          📜 Histórico de junções ({juncoes.length})
        </span>
        <span className="text-xs font-semibold text-slate-500">
          {aberto ? "fechar" : "ver"}
        </span>
      </button>

      {aberto && (
        <ul className="divide-y divide-slate-100">
          {juncoes.map((j) => (
            <li key={j.id} className="space-y-1 py-2 text-xs">
              <p className="break-words text-sm font-semibold text-slate-800">
                {j.manter_nome}{" "}
                <span className="font-normal text-slate-400">
                  ← {j.juntados.length} cadastro(s)
                </span>
              </p>
              <p className="text-slate-500">
                {quando(j.feito_em)} · {j.feito_por_nome ?? "Administrador"}
              </p>
              <ul className="space-y-0.5 pl-3 text-slate-400">
                {j.juntados.map((c, i) => (
                  <li key={i} className="break-words">
                    • {c.nome}
                    {c.categoria ? ` · ${CATEGORIA_LABEL[c.categoria] ?? c.categoria}` : ""}
                    {c.desde ? ` · desde ${shortDate(c.desde)}` : ""}
                    {typeof c.presencas === "number" ? ` · ${c.presencas} presença(s)` : ""}
                    {typeof c.pagamentos === "number" ? ` · ${c.pagamentos} pagamento(s)` : ""}
                    {c.arquivado
                      ? " · guardado com os pagamentos"
                      : " · apagado (não tinha pagamento)"}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
