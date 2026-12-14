"use client";

import { useState, useTransition } from "react";
import { juntarMembros } from "@/app/actions/groups";
import { CATEGORIA_LABEL, shortDate } from "@/lib/format";

type Cadastro = {
  id: string;
  name: string;
  categoria: string;
  status: string;
  phone: string | null;
  email: string | null;
  no_app: boolean;
  joined_at: string | null;
  presencas: number;
  pagamentos: number;
  sugerido: boolean;
};

export type GrupoRepetido = {
  chave: string;
  nome: string;
  obvio: boolean;
  membros: Cadastro[];
};

// Cadastros repetidos da mesma pessoa (mesmo nome, sem acento e sem
// maiúscula). O administrador escolhe qual fica e junta: o histórico todo
// passa para ele. "Óbvio" = nome com sobrenome; só o primeiro nome pede
// conferência, porque podem ser duas pessoas.
export default function JuntarRepetidos({
  groupId,
  grupos,
}: {
  groupId: string;
  grupos: GrupoRepetido[];
}) {
  const [aberto, setAberto] = useState(false);
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  // Por grupo: quem fica e quem entra na junção.
  const [fica, setFica] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      grupos.map((g) => [g.chave, (g.membros.find((m) => m.sugerido) ?? g.membros[0]).id])
    )
  );
  const [fora, setFora] = useState<Set<string>>(new Set());

  if (grupos.length === 0) return null;

  // Depois de juntar, a lista recarrega: grupo novo usa a sugestão do banco.
  const quemFica = (g: GrupoRepetido) =>
    g.membros.some((m) => m.id === fica[g.chave])
      ? fica[g.chave]
      : (g.membros.find((m) => m.sugerido) ?? g.membros[0]).id;

  const obvios = grupos.filter((g) => g.obvio);
  const extras = grupos.reduce((s, g) => s + g.membros.length - 1, 0);

  function juntarUm(g: GrupoRepetido) {
    const manter = quemFica(g);
    const juntar = g.membros.filter((m) => m.id !== manter && !fora.has(m.id)).map((m) => m.id);
    if (juntar.length === 0) {
      setAviso({ tipo: "erro", texto: "Marque ao menos um cadastro para juntar." });
      return;
    }
    const nomeFica = g.membros.find((m) => m.id === manter)?.name ?? g.nome;
    if (
      !confirm(
        `Juntar ${juntar.length + 1} cadastros de "${nomeFica}" em um só? Presenças, duplas e pneus passam para o cadastro que fica. Pagamentos não são alterados. Os outros somem da lista.`
      )
    )
      return;
    setAviso(null);
    start(async () => {
      const res = await juntarMembros(groupId, manter, juntar);
      if (res.error) setAviso({ tipo: "erro", texto: `${nomeFica}: ${res.error}` });
      else setAviso({ tipo: "ok", texto: `${nomeFica}: ${juntar.length + 1} cadastros viraram 1. ✓` });
    });
  }

  function juntarObvios() {
    if (
      !confirm(
        `Juntar os ${obvios.length} nomes completos repetidos, cada um no cadastro sugerido? Os ${
          grupos.length - obvios.length
        } que têm só o primeiro nome ficam para você conferir um por um.`
      )
    )
      return;
    setAviso(null);
    start(async () => {
      let ok = 0;
      const falhas: string[] = [];
      for (const g of obvios) {
        const manter = quemFica(g);
        const juntar = g.membros.filter((m) => m.id !== manter && !fora.has(m.id)).map((m) => m.id);
        if (!juntar.length) continue;
        const res = await juntarMembros(groupId, manter, juntar);
        if (res.error) falhas.push(`${g.nome}: ${res.error}`);
        else ok += 1;
      }
      setAviso(
        falhas.length
          ? { tipo: "erro", texto: `${ok} juntados. Não deu em: ${falhas.join(" · ")}` }
          : { tipo: "ok", texto: `${ok} nomes juntados. ✓` }
      );
    });
  }

  return (
    <div className="card space-y-3 !bg-violet-50 ring-1 ring-violet-200">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="flex w-full items-center justify-between text-left"
      >
        <span className="text-sm font-bold text-violet-800">
          🔁 {grupos.length} nomes repetidos · {extras} cadastros a mais
        </span>
        <span className="text-xs font-semibold text-violet-700">
          {aberto ? "fechar" : "juntar"}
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
          <p className="text-xs text-violet-700">
            A mesma pessoa cadastrada mais de uma vez. Escolha qual cadastro fica
            (●) e toque em Juntar: presenças, duplas, pneus e títulos
            passam para ele. Pagamentos, entradas e saídas não são alterados: o cadastro repetido que tem pagamento fica guardado com eles, do jeito que foram lançados. Desmarque quem for outra pessoa.
          </p>

          {obvios.length > 0 && (
            <button
              type="button"
              disabled={pending}
              onClick={juntarObvios}
              className="btn-primary w-full !py-2 text-sm"
            >
              {pending ? "Juntando..." : obvios.length === 1
                  ? "Juntar o nome completo repetido"
                  : `Juntar os ${obvios.length} nomes completos`}
            </button>
          )}

          <ul className="space-y-3">
            {grupos.map((g) => {
              const manter = quemFica(g);
              return (
                <li key={g.chave} className="rounded-xl bg-white p-3 ring-1 ring-violet-100">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="break-words font-bold text-slate-800">{g.nome}</span>
                    <span className="text-xs text-slate-400">{g.membros.length} cadastros</span>
                    {!g.obvio && (
                      <span className="chip bg-amber-100 text-amber-800">
                        só o primeiro nome · confira
                      </span>
                    )}
                  </div>
                  <ul className="space-y-1.5">
                    {g.membros.map((m) => {
                      const ehFica = m.id === manter;
                      return (
                        <li key={m.id} className="flex items-start gap-2 text-xs">
                          <input
                            type="radio"
                            name={`fica-${g.chave}`}
                            checked={ehFica}
                            onChange={() => {
                              setFica((f) => ({ ...f, [g.chave]: m.id }));
                              setFora((s) => {
                                const n = new Set(s);
                                n.delete(m.id);
                                return n;
                              });
                            }}
                            aria-label={`Fica o cadastro de ${shortDate(m.joined_at)}`}
                            className="mt-0.5 h-4 w-4 shrink-0 accent-violet-600"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="break-words font-semibold text-slate-700">
                              {m.name}
                              {ehFica && <span className="ml-1 text-violet-600">· fica</span>}
                            </p>
                            <p className="text-slate-400">
                              {CATEGORIA_LABEL[m.categoria] ?? m.categoria}
                              {m.status !== "active" && " (saiu)"} · desde {shortDate(m.joined_at)} ·{" "}
                              {m.presencas} presença(s) · {m.pagamentos} pagamento(s)
                              {m.phone ? ` · ${m.phone}` : ""}
                              {m.no_app ? " · no app" : ""}
                            </p>
                          </div>
                          {!ehFica && (
                            <label className="flex shrink-0 items-center gap-1 text-slate-500">
                              <input
                                type="checkbox"
                                checked={!fora.has(m.id)}
                                onChange={(e) =>
                                  setFora((s) => {
                                    const n = new Set(s);
                                    if (e.target.checked) n.delete(m.id);
                                    else n.add(m.id);
                                    return n;
                                  })
                                }
                                className="h-4 w-4 accent-violet-600"
                              />
                              juntar
                            </label>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => juntarUm(g)}
                    className="mt-2 w-full rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-bold text-white disabled:opacity-50"
                  >
                    {pending ? "..." : "Juntar"}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
