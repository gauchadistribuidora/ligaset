"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Achado = { id: string; nome: string; situacao: "membro" | "convidado" | "inativo" };

const ROTULO: Record<Achado["situacao"], string> = {
  membro: "do grupo",
  convidado: "já veio como convidado",
  inativo: "inativo",
};

// Campo do nome do convidado na página do jogo. Ao digitar 2 letras, lista
// quem já tem cadastro no grupo, inativos inclusive ("Rafa" mostra todos os
// Rafael). Escolher da lista reaproveita o cadastro: nada de nome repetido.
//
// Dentro de um <form>: manda `name` com o nome e `${name}_escolhido` = "1"
// quando o nome veio da lista (aí não precisa perguntar "você quis dizer").
export default function CampoConvidado({
  code,
  name,
  placeholder = "Nome do convidado",
  className = "input",
}: {
  code: string;
  name: string;
  placeholder?: string;
  className?: string;
}) {
  const [valor, setValor] = useState("");
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [achados, setAchados] = useState<Achado[]>([]);
  const [aberto, setAberto] = useState(false);
  const pedido = useRef(0);

  useEffect(() => {
    const termo = valor.trim();
    if (termo.length < 2 || escolhido === valor) {
      setAchados([]);
      return;
    }
    const meu = ++pedido.current;
    const t = setTimeout(async () => {
      try {
        const { data } = await createClient().rpc("public_buscar_cadastros", {
          p_code: code,
          p_busca: termo,
        });
        if (meu === pedido.current) setAchados(((data as Achado[]) ?? []).filter((a) => a?.nome));
      } catch {
        // Sem a lista, o campo continua funcionando como texto normal.
      }
    }, 250);
    return () => clearTimeout(t);
  }, [valor, code, escolhido]);

  // O formulário limpa os campos depois de enviar: acompanha.
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const limpar = () => {
      setValor("");
      setEscolhido(null);
      setAchados([]);
    };
    form.addEventListener("reset", limpar);
    return () => form.removeEventListener("reset", limpar);
  }, []);

  return (
    <div className="relative min-w-0 flex-1">
      <input
        ref={ref}
        name={name}
        value={valor}
        onChange={(e) => {
          setValor(e.target.value);
          setEscolhido(null);
          setAberto(true);
        }}
        onFocus={() => setAberto(true)}
        onBlur={() => setTimeout(() => setAberto(false), 150)}
        placeholder={placeholder}
        maxLength={60}
        autoComplete="off"
        className={`${className} w-full`}
      />
      <input type="hidden" name={`${name}_escolhido`} value={escolhido && escolhido === valor ? "1" : ""} />
      {aberto && achados.length > 0 && (
        <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-auto rounded-xl bg-white py-1 shadow-lg ring-1 ring-slate-200">
          <li className="px-3 py-1 text-[11px] font-semibold text-slate-400">
            Já tem cadastro — toque para escolher
          </li>
          {achados.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setValor(a.nome);
                  setEscolhido(a.nome);
                  setAberto(false);
                }}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50"
              >
                <span className="break-words font-semibold text-slate-700">{a.nome}</span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    a.situacao === "inativo"
                      ? "bg-slate-100 text-slate-500"
                      : a.situacao === "convidado"
                      ? "bg-amber-50 text-amber-700"
                      : "bg-court-50 text-court-700"
                  }`}
                >
                  {ROTULO[a.situacao]}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
