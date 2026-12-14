"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import MemberRow from "@/components/MemberRow";
import { CATEGORIAS, CATEGORIA_LABEL, brl, shortDate } from "@/lib/format";
import { definirCategoriaEmLote, juntarMembros } from "@/app/actions/groups";

type SemJogar = {
  member_id: string;
  nome: string | null;
  categoria: string;
  ultima_presenca: string | null;
  dias_sem_jogar: number;
};

const CHAVE_FILTRO = "ligaset:membros:filtro";

// Ordem da lista: quem paga primeiro. Dentro de cada categoria, A–Z.
const ORDEM: Record<string, number> = {
  mensalista: 1,
  avulso: 2,
  jogador: 3,
  convidado: 4,
  inativo: 5,
};

// Plural do subtítulo e do texto do WhatsApp.
const PLURAL: Record<string, string> = {
  mensalista: "Mensalistas",
  avulso: "Avulsos",
  jogador: "Jogadores",
  convidado: "Convidados",
  inativo: "Inativos",
};

// Busca sem acento e sem maiúscula: "fabricio" acha "Fabrício".
const semAcento = (t: string) =>
  t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Lista de membros com filtro por categoria, seleção para mudar a categoria
// de vários de uma vez e a sugestão de quem parou de jogar.
export default function PainelMembros({
  groupId,
  isAdmin,
  membros,
  visitas,
  jogos = {},
  semJogar,
  nomeGrupo = "Grupo",
  mensalidade = 0,
  mensalidadeAvulso = 0,
}: {
  groupId: string;
  isAdmin: boolean;
  membros: any[];
  visitas: Record<string, number>;
  jogos?: Record<string, { presencas: number; ultimo: string | null; proximo: string | null }>;
  semJogar: SemJogar[];
  nomeGrupo?: string;
  mensalidade?: number;
  mensalidadeAvulso?: number;
}) {
  const [filtro, setFiltro] = useState<string>("todas");
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [destino, setDestino] = useState<string>("mensalista");
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [verSugestao, setVerSugestao] = useState(false);
  const [busca, setBusca] = useState("");
  const [copiado, setCopiado] = useState(false);
  // Juntar os marcados: abre a caixa para escolher qual cadastro fica.
  const [juntando, setJuntando] = useState(false);
  const [ficaLote, setFicaLote] = useState<string | null>(null);

  // O filtro escolhido vale até a pessoa trocar, mesmo saindo da tela.
  useEffect(() => {
    const salvo = localStorage.getItem(CHAVE_FILTRO);
    if (salvo && (salvo === "todas" || CATEGORIA_LABEL[salvo])) setFiltro(salvo);
  }, []);

  function trocarFiltro(v: string) {
    setFiltro(v);
    localStorage.setItem(CHAVE_FILTRO, v);
  }

  const cat = (m: any) => m.categoria ?? "jogador";
  const termo = semAcento(busca.trim());
  const visiveis = useMemo(
    () =>
      membros
        .filter((m) => filtro === "todas" || cat(m) === filtro)
        .filter(
          (m) =>
            !termo ||
            semAcento(
              `${m.name ?? ""} ${m.profile?.full_name ?? ""} ${m.phone ?? ""} ${m.email ?? ""}`
            ).includes(termo) ||
            (m.phone ?? "").replace(/\D/g, "").includes(termo.replace(/\D/g, "") || "~")
        )
        .sort(
          (a, b) =>
            (ORDEM[cat(a)] ?? 9) - (ORDEM[cat(b)] ?? 9) ||
            (a.name ?? "").localeCompare(b.name ?? "", "pt-BR")
        ),
    [membros, filtro, termo]
  );

  const fixos = visiveis.filter((m) => m.status === "active" && !m.is_guest);
  const convidados = visiveis.filter((m) => m.status === "active" && m.is_guest);
  const inativos = visiveis.filter((m) => m.status !== "active");

  // Quanto cada categoria rende por mês (mensalidade × pessoas).
  const valorMes = (c: string) =>
    c === "mensalista" || c === "jogador"
      ? mensalidade
      : c === "avulso"
      ? mensalidadeAvulso
      : 0;

  const nomeFiltro = CATEGORIA_LABEL[filtro] ?? filtro;

  // Lista para o WhatsApp: quem está ativo e aparece na tela (respeita filtro
  // e busca), separado por categoria. Telefone não vai: a lista é para o grupo.
  function textoDaLista() {
    const ativos = visiveis.filter((m) => m.status === "active");
    const linhas: string[] = [`*${nomeGrupo} — Membros (${ativos.length})*`];
    let atual = "";
    let n = 0;
    for (const m of ativos) {
      if (cat(m) !== atual) {
        atual = cat(m);
        n = 0;
        const total = ativos.filter((x) => cat(x) === atual).length;
        linhas.push("", `*${PLURAL[atual] ?? atual} (${total})*`);
      }
      n += 1;
      linhas.push(`${n}. ${m.name || m.profile?.full_name || "Sem nome"}`);
    }
    return linhas.join("\n");
  }

  async function copiarLista() {
    try {
      await navigator.clipboard.writeText(textoDaLista());
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      setAviso({
        tipo: "erro",
        texto: "O celular não deixou copiar. Use o botão do WhatsApp ao lado.",
      });
    }
  }

  // Subtítulos dentro da lista de membros: "Mensalistas (12)", "Avulsos (5)"...
  const comSubtitulos = (lista: any[]) => {
    const saida: React.ReactNode[] = [];
    let atual = "";
    for (const m of lista) {
      if (cat(m) !== atual) {
        atual = cat(m);
        const n = lista.filter((x) => cat(x) === atual).length;
        saida.push(
          <p
            key={`t-${atual}`}
            className="bg-slate-50 px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-slate-500"
          >
            {PLURAL[atual] ?? atual} ({n})
            {isAdmin && valorMes(atual) > 0 && (
              <span className="font-semibold normal-case text-slate-400">
                {" "}· {brl(valorMes(atual) * n)}/mês
              </span>
            )}
          </p>
        );
      }
      saida.push(linha(m));
    }
    return saida;
  };

  // Quem pode entrar no lote: o dono do grupo fica de fora (o banco também barra).
  const selecionaveis = visiveis.filter((m) => m.role !== "owner");
  const todosMarcados =
    selecionaveis.length > 0 && selecionaveis.every((m) => marcados.has(m.id));

  function marcar(id: string, sim: boolean) {
    setMarcados((atual) => {
      const novo = new Set(atual);
      if (sim) novo.add(id);
      else novo.delete(id);
      return novo;
    });
  }

  function marcarTodos(sim: boolean) {
    setMarcados((atual) => {
      const novo = new Set(atual);
      for (const m of selecionaveis) {
        if (sim) novo.add(m.id);
        else novo.delete(m.id);
      }
      return novo;
    });
  }

  function aplicar(ids: string[], categoria: string, depois?: () => void) {
    setAviso(null);
    start(async () => {
      const res = await definirCategoriaEmLote(groupId, ids, categoria);
      if (res?.error) {
        setAviso({ tipo: "erro", texto: res.error });
        return;
      }
      setAviso({
        tipo: "ok",
        texto: `${res.alterados} membro(s) agora são ${CATEGORIA_LABEL[categoria]}.${
          res.pulados ? ` ${res.pulados} ficaram como estavam (dono do grupo).` : ""
        }`,
      });
      depois?.();
    });
  }

  const marcadosLista = membros.filter((m) => marcados.has(m.id));

  function abrirJuntar() {
    // Sugestão de quem fica: quem tem conta no app, depois quem jogou mais.
    const sugerido = [...marcadosLista].sort(
      (a, b) =>
        Number(!!b.user_id) - Number(!!a.user_id) ||
        (visitas[b.id] ?? 0) - (visitas[a.id] ?? 0)
    )[0];
    setFicaLote(sugerido?.id ?? null);
    setJuntando(true);
  }

  function confirmarJuntar() {
    if (!ficaLote) return;
    const outros = marcadosLista.filter((m) => m.id !== ficaLote).map((m) => m.id);
    const nomeFica = marcadosLista.find((m) => m.id === ficaLote)?.name ?? "";
    setAviso(null);
    start(async () => {
      const res = await juntarMembros(groupId, ficaLote, outros);
      setJuntando(false);
      if (res.error) {
        setAviso({ tipo: "erro", texto: `Não juntei: ${res.error}` });
        return;
      }
      setMarcados(new Set());
      setAviso({
        tipo: "ok",
        texto: `${outros.length + 1} cadastros viraram "${nomeFica}". Pagamentos não foram alterados. ✓`,
      });
    });
  }

  const linha = (m: any) => (
    <MemberRow
      key={m.id}
      groupId={groupId}
      member={m}
      canManage={isAdmin}
      isOwnerRow={m.role === "owner"}
      visitas={visitas[m.id] ?? 0}
      jogos={jogos[m.id]}
      selecionado={marcados.has(m.id)}
      onSelecionar={isAdmin && m.role !== "owner" ? (s) => marcar(m.id, s) : undefined}
    />
  );

  return (
    <div className="space-y-4">
      {/* Busca: digitar parte do nome (ou do telefone) e já editar. */}
      <div className="relative">
        <input
          type="text"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="🔎 Buscar membro pelo nome ou telefone..."
          className="input pr-10"
          aria-label="Buscar membro"
        />
        {busca && (
          <button
            type="button"
            onClick={() => setBusca("")}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400"
            aria-label="Limpar busca"
          >
            ✕
          </button>
        )}
      </div>
      {termo && (
        <p className="-mt-2 px-1 text-xs text-slate-500">
          {visiveis.length} encontrado(s) para &quot;{busca.trim()}&quot;
          {filtro !== "todas" && ` em ${nomeFiltro}`}
        </p>
      )}

      {/* Resumo e filtro: cada etiqueta mostra só aquela categoria. */}
      <div className="card space-y-2">
        <p className="text-xs font-semibold text-slate-500">
          Categorias — toque para filtrar
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => trocarFiltro("todas")}
            className={`chip ${
              filtro === "todas"
                ? "bg-slate-800 text-white"
                : "bg-white text-slate-600 ring-1 ring-slate-200"
            }`}
          >
            Todas · {membros.length}
          </button>
          {CATEGORIAS.map((c) => {
            const total = membros.filter((m) => cat(m) === c.valor).length;
            return (
              <button
                key={c.valor}
                type="button"
                onClick={() => trocarFiltro(c.valor)}
                className={`chip ${c.cor} ${
                  filtro === c.valor ? "ring-2 ring-slate-800" : ""
                }`}
              >
                {c.rotulo} · {total}
              </button>
            );
          })}
        </div>
        {isAdmin && (
          <ul className="space-y-0.5 pt-1 text-xs text-slate-400">
            {CATEGORIAS.map((c) => (
              <li key={c.valor}>
                <strong className="text-slate-500">{c.rotulo}:</strong> {c.ajuda}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Sugestão de Inativo: quem não confirma presença há mais de 60 dias,
          nem para o próximo jogo. Só sugere; quem decide é o admin. */}
      {isAdmin && semJogar.length > 0 && (
        <div className="card space-y-2 !bg-amber-50 ring-1 ring-amber-200">
          <button
            type="button"
            onClick={() => setVerSugestao((v) => !v)}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="text-sm font-bold text-amber-800">
              💤 {semJogar.length} sem jogar há mais de 60 dias
            </span>
            <span className="text-xs font-semibold text-amber-700">
              {verSugestao ? "fechar" : "ver"}
            </span>
          </button>
          {verSugestao && (
            <>
              <p className="text-xs text-amber-700">
                Não confirmaram presença em nenhum jogo nos últimos 60 dias,
                nem no próximo. Marcar como Inativo tira das listas de jogo e da
                mensalidade; o histórico fica.
              </p>
              <ul className="divide-y divide-amber-100">
                {semJogar.map((s) => (
                  <li key={s.member_id} className="flex items-center gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-semibold text-slate-800">
                        {s.nome ?? "Sem nome"}
                      </p>
                      <p className="text-xs text-slate-500">
                        {s.ultima_presenca
                          ? `Último jogo: ${shortDate(s.ultima_presenca)} · ${s.dias_sem_jogar} dias`
                          : `Nunca confirmou presença · no grupo há ${s.dias_sem_jogar} dias`}
                        {" · "}
                        {CATEGORIA_LABEL[s.categoria] ?? "Jogador"}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => aplicar([s.member_id], "inativo")}
                      className="shrink-0 rounded-lg bg-white px-2 py-1.5 text-xs font-bold text-amber-800 ring-1 ring-amber-300"
                    >
                      Inativo
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (
                    !confirm(
                      `Marcar os ${semJogar.length} como Inativo? Eles saem das listas de jogo e da mensalidade. Dá para trazer de volta trocando a categoria.`
                    )
                  )
                    return;
                  aplicar(
                    semJogar.map((s) => s.member_id),
                    "inativo"
                  );
                }}
                className="btn-primary w-full !py-2 text-sm"
              >
                {pending ? "Salvando..." : `Marcar os ${semJogar.length} como Inativo`}
              </button>
            </>
          )}
        </div>
      )}

      {aviso && (
        <p
          className={`rounded-xl px-3 py-2 text-sm ${
            aviso.tipo === "ok"
              ? "bg-court-50 text-court-700"
              : "bg-rose-50 text-rose-600"
          }`}
        >
          {aviso.texto}
        </p>
      )}

      {isAdmin && selecionaveis.length > 0 && (
        <label className="flex items-center gap-2 px-1 text-sm text-slate-600">
          <input
            type="checkbox"
            checked={todosMarcados}
            onChange={(e) => marcarTodos(e.target.checked)}
            className="h-5 w-5 accent-court-600"
          />
          Selecionar {filtro === "todas" ? "todos" : `todos de ${nomeFiltro}`} ({selecionaveis.length})
        </label>
      )}

      {visiveis.length === 0 && (
        <p className="px-1 py-6 text-center text-sm text-slate-400">
          {termo
            ? "Ninguém com esse nome. Confira a grafia ou limpe o filtro de categoria."
            : `Ninguém na categoria ${nomeFiltro} ainda.`}
        </p>
      )}

      {visiveis.some((m) => m.status === "active") && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={copiarLista}
            className="btn-ghost flex-1 !py-2 text-sm"
          >
            {copiado ? "Copiado ✓" : "📋 Copiar lista"}
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(textoDaLista())}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary flex-1 !py-2 text-center text-sm"
          >
            Mandar no WhatsApp
          </a>
        </div>
      )}

      {fixos.length > 0 && (
        <>
          <h3 className="px-1 font-bold text-slate-800">👥 Membros ({fixos.length})</h3>
          <div className="card divide-y divide-slate-100 overflow-hidden !p-0">
            {comSubtitulos(fixos)}
          </div>
        </>
      )}

      {convidados.length > 0 && (
        <>
          <h3 className="!mt-6 px-1 font-bold text-slate-800">
            🙋 Membros convidados ({convidados.length})
          </h3>
          <p className="px-1 text-xs text-slate-400">
            Entraram pelo link de um jogo. Cada convite vale para aquele jogo:
            para voltar, precisam ser convidados de novo. Mudar para Jogador,
            Mensalista ou Avulso torna a pessoa membro fixo do grupo.
          </p>
          <div className="card divide-y divide-slate-100 !p-0">{convidados.map(linha)}</div>
        </>
      )}

      {isAdmin && inativos.length > 0 && (
        <>
          <h3 className="!mt-6 px-1 font-bold text-slate-800">
            💤 Inativos ({inativos.length})
          </h3>
          <p className="px-1 text-xs text-slate-400">
            Pararam de ir ou saíram do grupo. Não pagam mensalidade e não
            aparecem nas listas de jogo, mas o pagamento e o histórico continuam
            no caixa e nos relatórios. Para trazer de volta, toque em ↩ Reativar.
          </p>
          <div className="card divide-y divide-slate-100 !p-0">{inativos.map(linha)}</div>
        </>
      )}

      <p className="px-1 text-xs text-slate-400">
        Basta nome e telefone para cadastrar. Adicione um e-mail e use
        “Convidar” quando quiser dar acesso ao app.
      </p>

      {/* Barra do lote: fica presa acima do menu de baixo enquanto houver
          alguém marcado. Espaço extra embaixo para ela não cobrir a lista. */}
      {isAdmin && marcados.size > 0 && (
        <>
          <div className="h-24" />
          <div className="fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 px-4">
            <div className="mx-auto flex max-w-md flex-wrap items-center gap-2 rounded-2xl bg-slate-900 p-3 text-white shadow-lg">
              <span className="text-sm font-bold">{marcados.size} marcado(s)</span>
              <select
                value={destino}
                onChange={(e) => setDestino(e.target.value)}
                aria-label="Nova categoria"
                className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-sm text-slate-800"
              >
                {CATEGORIAS.map((c) => (
                  <option key={c.valor} value={c.valor}>
                    {c.rotulo}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  aplicar(Array.from(marcados), destino, () => setMarcados(new Set()))
                }
                className="rounded-lg bg-court-500 px-3 py-1.5 text-sm font-bold"
              >
                {pending ? "..." : "Aplicar"}
              </button>
              {marcados.size >= 2 && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={abrirJuntar}
                  className="rounded-lg bg-violet-500 px-3 py-1.5 text-sm font-bold"
                >
                  🔁 Juntar
                </button>
              )}
              <button
                type="button"
                onClick={() => setMarcados(new Set())}
                className="text-xs text-slate-300 underline"
              >
                limpar
              </button>
            </div>
          </div>
        </>
      )}
      {juntando && marcadosLista.length >= 2 && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center">
          <div className="max-h-[85vh] w-full max-w-sm space-y-3 overflow-auto rounded-2xl bg-white p-4 shadow-xl">
            <p className="text-base font-bold text-slate-800">
              🔁 Juntar {marcadosLista.length} cadastros em um só
            </p>
            <p className="text-xs text-slate-500">
              Use só se for a <strong>mesma pessoa</strong>. Escolha o nome que
              fica: presenças, duplas, pneus e títulos dos outros passam para ele.
              Pagamentos, entradas e saídas não são alterados.
            </p>
            <ul className="space-y-2">
              {marcadosLista.map((m) => (
                <li key={m.id}>
                  <label className="flex items-start gap-2 rounded-xl p-2 ring-1 ring-slate-200">
                    <input
                      type="radio"
                      name="fica-lote"
                      checked={ficaLote === m.id}
                      onChange={() => setFicaLote(m.id)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-violet-600"
                    />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block break-words font-semibold text-slate-800">
                        {m.name || m.profile?.full_name || "Sem nome"}
                        {ficaLote === m.id && (
                          <span className="ml-1 text-xs text-violet-600">· fica</span>
                        )}
                      </span>
                      <span className="block text-xs text-slate-400">
                        {CATEGORIA_LABEL[cat(m)] ?? cat(m)} · {visitas[m.id] ?? 0} jogo(s)
                        {jogos[m.id]?.ultimo ? ` · último ${shortDate(jogos[m.id]!.ultimo)}` : ""}
                        {m.user_id ? " · no app" : ""}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={pending || !ficaLote}
              onClick={confirmarJuntar}
              className="btn-primary w-full !py-2 text-sm"
            >
              {pending ? "Juntando..." : "Juntar"}
            </button>
            <button
              type="button"
              onClick={() => setJuntando(false)}
              className="w-full text-center text-xs text-slate-500 underline"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
