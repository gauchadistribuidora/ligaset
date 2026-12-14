"use client";

import { useState, useTransition } from "react";
import { editarLancamento } from "@/app/actions/finance";
import CategoriaPicker, {
  CATEGORIAS_DESPESA,
  CATEGORIAS_RECEITA,
} from "@/components/CategoriaPicker";

// Correção de despesa ou receita: descrição, valor, data e categoria, sem
// precisar excluir e lançar de novo.
export default function EditarLancamento({
  groupId,
  tipo,
  lancamento,
  extras = [],
  onFechar,
}: {
  groupId: string;
  tipo: "despesa" | "receita";
  lancamento: any;
  extras?: string[];
  onFechar: () => void;
}) {
  const [pending, start] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const data = String(
    (tipo === "despesa" ? lancamento.expense_date : lancamento.revenue_date) ?? ""
  ).slice(0, 10);

  return (
    <form
      action={(fd) => {
        setErro(null);
        start(async () => {
          const res = await editarLancamento(groupId, tipo, lancamento.id, {
            descricao: String(fd.get("descricao") || ""),
            valor: String(fd.get("valor") || ""),
            data: String(fd.get("data") || ""),
            categoria: String(fd.get("categoria") || ""),
          });
          if (res?.error) setErro(res.error);
          else onFechar();
        });
      }}
      className="mt-3 space-y-2 border-t border-slate-100 pt-3"
    >
      <div>
        <label className="label !mb-1 text-xs">Descrição</label>
        <input
          name="descricao"
          defaultValue={lancamento.description ?? ""}
          maxLength={120}
          required
          className="input !py-2"
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label !mb-1 text-xs">Valor (R$)</label>
          <input
            name="valor"
            type="number"
            step="0.01"
            min="0.01"
            defaultValue={Number(lancamento.amount).toFixed(2)}
            required
            className="input !py-2"
          />
        </div>
        <div>
          <label className="label !mb-1 text-xs">Data</label>
          <input name="data" type="date" defaultValue={data} required className="input !py-2" />
        </div>
      </div>
      <CategoriaPicker
        name="categoria"
        opcoes={tipo === "despesa" ? CATEGORIAS_DESPESA : CATEGORIAS_RECEITA}
        extras={extras}
        valorInicial={lancamento.category ?? ""}
      />
      {erro && <p className="text-sm text-rose-500">{erro}</p>}
      <div className="flex gap-2">
        <button disabled={pending} className="btn-primary flex-1 !py-2 text-sm">
          {pending ? "Salvando..." : "Salvar"}
        </button>
        <button
          type="button"
          onClick={onFechar}
          className="btn-ghost flex-1 !py-2 text-sm"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
