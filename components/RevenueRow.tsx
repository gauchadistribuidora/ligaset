"use client";

import { useState, useTransition } from "react";
import EditarLancamento from "@/components/EditarLancamento";
import { brl, shortDate } from "@/lib/format";
import { deleteRevenue } from "@/app/actions/finance";

export default function RevenueRow({
  groupId,
  revenue,
  canManage,
  extras = [],
}: {
  groupId: string;
  revenue: any;
  canManage: boolean;
  // Categorias que o grupo cadastrou (para a correção).
  extras?: string[];
}) {
  const [pending, start] = useTransition();
  const [editando, setEditando] = useState(false);
  return (
    <div className="px-4 py-3">
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="break-words font-semibold text-slate-800">
          {revenue.description}
        </p>
        <p className="text-xs text-slate-400">
          {shortDate(revenue.revenue_date)}
          {revenue.category ? ` • ${revenue.category}` : ""}
          {revenue.lancador?.full_name
            ? ` • Lançado por ${revenue.lancador.full_name}`
            : ""}
        </p>
      </div>
      <span className="shrink-0 font-bold text-court-600">
        + {brl(Number(revenue.amount))}
      </span>
      {canManage && (
        <button
          onClick={() => setEditando((v) => !v)}
          className="rounded-lg px-2 py-1 text-xs text-slate-500"
          aria-label="Corrigir"
        >
          ✎
        </button>
      )}
      {canManage && (
        <button
          onClick={() => {
            if (confirm("Excluir esta receita?"))
              start(async () => {
                await deleteRevenue(groupId, revenue.id);
              });
          }}
          disabled={pending}
          className="rounded-lg px-2 py-1 text-xs text-rose-500"
          aria-label="Excluir"
        >
          ✕
        </button>
      )}
    </div>
      {canManage && editando && (
        <EditarLancamento
          groupId={groupId}
          tipo="receita"
          lancamento={revenue}
          extras={extras}
          onFechar={() => setEditando(false)}
        />
      )}
    </div>
  );
}
