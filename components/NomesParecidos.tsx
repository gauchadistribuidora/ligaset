"use client";

import { useState, useTransition } from "react";
import { juntarMembros, marcarDiferentes } from "@/app/actions/groups";
import { CATEGORIA_LABEL, shortDate } from "@/lib/format";

type Cadastro = {
  id: string;
  name: string;
  categoria: string;
  status: string;
  phone: string | null;
  no_app: boolean;
  joined_at: string | null;
  presencas: number;
  pagamentos: number;
  ultimo_jogo: string | null;
  sugerido: boolean;
};

type Par = { chave: string; nome: string; motivo: string; membros: Cadastro[] };

// Nomes escritos diferente que podem ser a mesma pessoa: "Lucas de Lima" ×
// "Lucas Lima", "Erick" × "Erik", "Rafa Cardoso" × "Rafael Cardoso". O banco
// só sugere (nunca quem jogou o mesmo jogo); quem decide é o administrador:
// Juntar, ou "Não é a mesma pessoa", que tira o par da lista de vez.
export default function NomesParecidos({
  groupId,
  pares,
}: {
  groupId: string;
  pares: Par[];
}) {
  const [aberto, setAberto] = useState(false);
  const [verPrimeiroNome, setVerPrimeiroNome] = useState(false);
  const [fica, setFica] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);

  if (pares.length === 0) return null;

  const escrita = pares.filter((p) => p.motivo !== "só o primeiro nome");
  const primeiroNome = pares.filter((p) => p.motivo === "só o primeiro nome");

  const quemFica = (p: Par) =>
    p.membros.some((m) => m.id === fica[p.chave])
      ? fica[p.chave]
      : (p.membros.find((m) => m.sugerido) ?? p.membros[0]).id;

  function juntar(p: Par) {
    const manter = quemFica(p);
    const outro = p.membros.find((m) => m.id !== manter)!;
    const nomeFica = p.membros.find((m) => m.id === manter)?.name ?? "";
    if (
      !confirm(
        `Juntar "${outro.name}" em "${nomeFica}"? Presenças, duplas e pneus passam para "${nomeFica}". Pagamentos não são alterados.`
      )
    )
      return;
    setAviso(null);
    start(async () => {
      const res = await juntarMembros(groupId, manter, [outro.id]);
      setAviso(
        res.error
          ? { tipo: "erro", texto: `${nomeFica}: ${res.error}` }
          : { tipo: "ok", texto: `"${outro.name}" juntado em "${nomeFica}". ✓` }
      );
    });
  }

  function diferentes(p: Par) {
    setAviso(null);
    start(async () => {
      const res = await marcarDiferentes(groupId, p.membros[0].id, p.membros[1].id);
      setAviso(
        res.error
          ? { tipo: "erro", texto: res.error }
          : { tipo: "ok", texto: `Ok: ${p.nome} são pessoas diferentes. Não aparecem mais aqui.` }
      );
    });
  }

  const cartao = (p: Par) => {
    const manter = quemFica(p);
    return (
      <li key={p.chave} className="rounded-xl bg-white p-3 ring-1 ring-sky-100">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-sky-600">
          {p.motivo}
        </p>
        <ul className="space-y-1.5">
          {p.membros.map((m) => (
            <li key={m.id} className="flex items-start gap-2 text-xs">
              <input
                type="radio"
                name={`fica-${p.chave}`}
                checked={m.id === manter}
                onChange={() => setFica((f) => ({ ...f, [p.chave]: m.id }))}
                aria-label={`Fica ${m.name}`}
                className="mt-0.5 h-4 w-4 shrink-0 accent-sky-600"
              />
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold text-slate-700">
                  {m.name}
                  {m.id === manter && <span className="ml-1 text-sky-600">· fica</span>}
                </p>
                <p className="text-slate-400">
                  {CATEGORIA_LABEL[m.categoria] ?? m.categoria}
                  {m.status !== "active" && " (saiu)"} · {m.presencas} jogo(s)
                  {m.ultimo_jogo ? ` · último ${shortDate(m.ultimo_jogo)}` : ""} ·{" "}
                  {m.pagamentos} pagamento(s)
                  {m.phone ? ` · ${m.phone}` : ""}
                  {m.no_app ? " · no app" : ""}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() => juntar(p)}
            className="flex-1 rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-bold text-white disabled:opacity-50"
          >
            {pending ? "..." : "Juntar"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => diferentes(p)}
            className="flex-1 rounded-lg bg-white px-2 py-1.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200"
          >
            Não é a mesma pessoa
          </button>
        </div>
      </li>
    );
  };

  return (
    <div className="card space-y-3 !bg-sky-50 ring-1 ring-sky-200">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="flex w-full items-center justify-between text-left"
      >
        <span className="text-sm font-bold text-sky-800">
          🔎 {pares.length} {pares.length === 1 ? "nome parecido" : "nomes parecidos"} para conferir
        </span>
        <span className="text-xs font-semibold text-sky-700">{aberto ? "fechar" : "ver"}</span>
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
          <p className="text-xs text-sky-700">
            Nomes escritos de jeito diferente que podem ser a mesma pessoa. Quem
            jogou o mesmo jogo nunca aparece aqui. Escolha qual cadastro fica (●)
            e toque em Juntar, ou em &quot;Não é a mesma pessoa&quot; para tirar o par
            da lista. Pagamentos não são alterados. Para juntar outros nomes,
            marque-os na lista de membros e use 🔁 Juntar na barra de baixo.
          </p>

          {escrita.length > 0 && <ul className="space-y-3">{escrita.map(cartao)}</ul>}

          {primeiroNome.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setVerPrimeiroNome((v) => !v)}
                className="w-full rounded-lg bg-white px-3 py-2 text-left text-xs font-semibold text-sky-700 ring-1 ring-sky-100"
              >
                {verPrimeiroNome ? "▾" : "▸"} {primeiroNome.length} com só o primeiro nome
                (&quot;Luan&quot; × &quot;Luan Silva&quot;) — confira com cuidado
              </button>
              {verPrimeiroNome && <ul className="space-y-3">{primeiroNome.map(cartao)}</ul>}
            </>
          )}
        </>
      )}
    </div>
  );
}
