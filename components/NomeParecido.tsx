"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Opcao = { id: string; nome: string; igual: boolean };
type Pendente = { digitado: string; opcoes: Opcao[]; enviar: (nome: string) => void };

// Antes de criar alguém pelo convite, pergunta se não é quem já está no
// grupo com nome parecido: "Fernando Vilar" -> "Você quis dizer Fernando
// Villar?". Nome igual (sem acento/maiúscula) o banco já reaproveita sozinho,
// então só pergunta quando há escrita diferente.
//
// Uso:
//   const { conferir, caixa } = useNomeParecido(code);
//   conferir(nome, (n) => salvar(n));   // no lugar de salvar(nome)
//   {caixa}                              // em qualquer lugar da tela
export function useNomeParecido(code: string, voce = false) {
  const [pendente, setPendente] = useState<Pendente | null>(null);

  async function conferir(nome: string, enviar: (nome: string) => void) {
    const digitado = nome.trim();
    try {
      const supabase = createClient();
      const { data } = await supabase.rpc("nomes_parecidos", {
        p_code: code,
        p_nome: digitado,
      });
      const opcoes = ((data as Opcao[] | null) ?? []).filter((o) => o?.nome);
      if (!opcoes.some((o) => !o.igual)) {
        enviar(digitado);
        return;
      }
      setPendente({ digitado, opcoes, enviar });
    } catch {
      // Sem conseguir conferir, segue o convite: o banco ainda junta nome igual.
      enviar(digitado);
    }
  }

  function escolher(nome: string) {
    const p = pendente;
    setPendente(null);
    p?.enviar(nome);
  }

  const caixa = pendente ? (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center">
      <div className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-4 shadow-xl">
        <p className="text-base font-bold text-slate-800">
          {voce ? "Você é uma destas pessoas?" : "Você quis dizer…?"}
        </p>
        <p className="text-xs text-slate-500">
          Já tem alguém parecido com <strong>&quot;{pendente.digitado}&quot;</strong> no
          grupo. Escolher a pessoa certa evita cadastro repetido.
        </p>
        <div className="space-y-2">
          {pendente.opcoes.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => escolher(o.nome)}
              className="w-full rounded-xl bg-court-50 px-3 py-2.5 text-left text-sm font-bold text-court-700 ring-1 ring-court-200"
            >
              {voce ? `Sim, sou ${o.nome}` : `Sim, é ${o.nome}`}
            </button>
          ))}
          {/* Nome igual a um que existe seria reaproveitado pelo banco: para
              ser outra pessoa, precisa do sobrenome. */}
          {pendente.opcoes.some((o) => o.igual) ? (
            <button
              type="button"
              onClick={() => setPendente(null)}
              className="w-full rounded-xl bg-white px-3 py-2.5 text-left text-sm font-semibold text-slate-700 ring-1 ring-slate-200"
            >
              Não, é outra pessoa: vou escrever o sobrenome
            </button>
          ) : (
            <button
              type="button"
              onClick={() => escolher(pendente.digitado)}
              className="w-full rounded-xl bg-white px-3 py-2.5 text-left text-sm font-semibold text-slate-700 ring-1 ring-slate-200"
            >
              Não, é outra pessoa: {pendente.digitado}
            </button>
          )}
          <button
            type="button"
            onClick={() => setPendente(null)}
            className="w-full py-1 text-xs text-slate-400 underline"
          >
            Voltar e corrigir o nome
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return { conferir, caixa };
}
