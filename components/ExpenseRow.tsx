"use client";

import { useState, useTransition } from "react";
import EditarLancamento from "@/components/EditarLancamento";
import { brl, shortDate } from "@/lib/format";
import { deleteExpense } from "@/app/actions/finance";

export default function ExpenseRow({
  groupId,
  expense,
  canManage,
  extras = [],
}: {
  groupId: string;
  expense: any;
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
          {expense.description}
        </p>
        <p className="text-xs text-slate-400">
          {shortDate(expense.expense_date)}
          {expense.category ? ` • ${expense.category}` : ""}
          {expense.lancador?.full_name
            ? ` • Lançado por ${expense.lancador.full_name}`
            : ""}
        </p>
      </div>
      <span className="shrink-0 font-bold text-rose-500">
        − {brl(Number(expense.amount))}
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
            if (confirm("Excluir esta despesa?"))
              start(() => deleteExpense(groupId, expense.id));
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
          tipo="despesa"
          lancamento={expense}
          extras={extras}
          onFechar={() => setEditando(false)}
        />
      )}
    </div>
  );
}
