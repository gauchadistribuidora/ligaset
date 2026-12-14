"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import CampoConvidado from "@/components/CampoConvidado";
import { useNomeParecido } from "@/components/NomeParecido";

type Membro = {
  id: string;
  name: string | null;
  status: "yes" | "no" | null;
  updated_at: string | null;
  partner_id?: string | null;
  partner_name?: string | null;
  is_guest?: boolean | null;
  churrasco?: boolean | null;
};

const porNome = (a: Membro, b: Membro) =>
  (a.name ?? "").localeCompare(b.name ?? "", "pt-BR");

const CHAVE_VISTA = "ligaset:presenca:vista";

// Confirmação sem login: a pessoa acha o próprio nome na lista e responde.
export default function PublicAttendance({
  code,
  membros,
  capacity,
  churrasco,
  titulo = "Lista de presença",
  subtitulo,
}: {
  titulo?: string;
  subtitulo?: string;
  code: string;
  membros: Membro[];
  capacity: number | null;
  churrasco: boolean;
}) {
  const [lista, setLista] = useState(() => [...membros].sort(porNome));
  // "Fernando Vilar" -> "Você quis dizer Fernando Villar?" antes de convidar.
  const { conferir, caixa: caixaNomeParecido } = useNomeParecido(code);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [escolhendo, setEscolhendo] = useState<string | null>(null);
  // "lista" = uma linha por pessoa, com os botões. "duplas" = uma linha por
  // dupla, só para conferir (na lista cada dupla aparece duas vezes).
  const [vista, setVista] = useState<"lista" | "duplas">("lista");
  const [copiado, setCopiado] = useState(false);
  // Endereço da página só existe no navegador; lido depois de montar para o
  // texto do servidor e o do celular serem iguais na primeira pintura.
  const [endereco, setEndereco] = useState("");
  useEffect(() => {
    setEndereco(window.location.href.split("?")[0]);
  }, []);

  useEffect(() => {
    if (localStorage.getItem(CHAVE_VISTA) === "duplas") setVista("duplas");
  }, []);

  function trocarVista(v: "lista" | "duplas") {
    setVista(v);
    localStorage.setItem(CHAVE_VISTA, v);
  }

  // Recarrega do banco: dupla e churrasco mexem em mais de uma pessoa, então
  // atualizar só a linha tocada deixaria o resto desatualizado.
  async function recarregar() {
    const supabase = createClient();
    const { data } = await supabase.rpc("public_attendance_list", {
      p_code: code,
    });
    const payload = data as any;
    if (payload?.members) setLista([...payload.members].sort(porNome));
  }

  // Recarrega sozinha enquanto a página está à vista. Na véspera do jogo várias
  // pessoas mexem ao mesmo tempo; sem isso, duas escolhem a mesma dupla e uma
  // leva erro.
  const recarregarRef = useRef(recarregar);
  recarregarRef.current = recarregar;

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") recarregarRef.current();
    };
    const id = setInterval(tick, 12000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  function chamar(fn: string, args: Record<string, unknown>) {
    setError(null);
    start(async () => {
      const supabase = createClient();
      const { data, error: err } = await supabase.rpc(fn, args);
      if (err || (data as any)?.error) {
        setError((data as any)?.error ?? "Não consegui salvar. Tente de novo.");
        return;
      }
      setEscolhendo(null);
      await recarregar();
    });
  }

  const responder = (memberId: string, status: "yes" | "no") =>
    chamar("public_attendance_set", {
      p_code: code,
      p_member: memberId,
      p_status: status,
    });

  const definirDupla = (memberId: string, partnerId: string | null) =>
    chamar("public_set_partner", {
      p_code: code,
      p_member: memberId,
      p_partner: partnerId,
    });

  // `direto`: o nome veio da lista de cadastros, não precisa perguntar
  // "você quis dizer".
  const seguir = (nome: string, direto: boolean, enviar: (n: string) => void) =>
    direto ? enviar(nome) : conferir(nome, enviar);

  const convidarDeFora = (memberId: string, nome: string, direto = false) =>
    seguir(nome, direto, (n) =>
      chamar("public_add_guest_partner", {
        p_code: code,
        p_member: memberId,
        p_nome: n,
      })
    );

  const convidar = (nome: string, host: string, direto = false) =>
    seguir(nome, direto, (n) =>
      chamar("public_add_guest", {
        p_code: code,
        p_nome: n,
        p_host: host,
      })
    );

  const marcarChurrasco = (memberId: string, sim: boolean) =>
    chamar("public_set_churrasco", {
      p_code: code,
      p_member: memberId,
      p_sim: sim,
    });

  // A vaga é de quem confirmou primeiro, então a espera usa a hora da resposta.
  const confirmados = lista
    .filter((m) => m.status === "yes")
    .sort((a, b) => (a.updated_at ?? "").localeCompare(b.updated_at ?? ""));
  const dentro = capacity ? confirmados.slice(0, capacity) : confirmados;
  const espera = capacity ? confirmados.slice(capacity) : [];
  const lotado = !!capacity && dentro.length >= capacity;

  const naChurrasqueira = lista.filter((m) => m.churrasco).length;
  const duplasFormadas = Math.floor(
    lista.filter((m) => m.partner_id).length / 2
  );

  // Quem pode ser escolhido como dupla: do grupo e ainda sem par.
  const livres = (paraQuem: string) =>
    lista.filter((m) => m.id !== paraQuem && !m.partner_id).sort(porNome);

  const filtro = busca.trim().toLowerCase();
  const visivel = (m: Membro) =>
    !filtro || (m.name ?? "").toLowerCase().includes(filtro);

  // Uma entrada por dupla: o par é guardado nas duas pessoas, então junta
  // pelo id menor para não contar duas vezes.
  const porId = new Map(lista.map((m) => [m.id, m]));
  const pares: { a: Membro; b: Membro | null; nomeB: string }[] = [];
  for (const m of lista) {
    if (m.status !== "yes" || !m.partner_id) continue;
    const outro = porId.get(m.partner_id) ?? null;
    if (outro && outro.partner_id === m.id && outro.id < m.id) continue;
    const [a, b] =
      outro && porNome(outro, m) < 0 ? [outro, m] : [m, outro];
    pares.push({
      a,
      b,
      nomeB: (b === m ? m.name : outro?.name ?? m.partner_name) ?? "Atleta",
    });
  }
  pares.sort((x, y) => porNome(x.a, y.a));
  const naEspera = (m: Membro | null) =>
    !!m && espera.some((x) => x.id === m.id);
  const paresVisiveis = pares.filter(
    (p) =>
      visivel(p.a) || p.nomeB.toLowerCase().includes(filtro) || !filtro
  );
  const semDupla = lista
    .filter((m) => m.status === "yes" && !m.partner_id)
    .sort(porNome);

  // Texto pronto para o grupo do WhatsApp: duplas numeradas e, embaixo, quem
  // ainda procura parceiro. O *negrito* é o do WhatsApp.
  function textoDasDuplas() {
    const linhas = [`*${titulo}*`];
    if (subtitulo) linhas.push(subtitulo);
    linhas.push("", `*Duplas (${pares.length})*`);
    pares.forEach((p, i) =>
      linhas.push(`${i + 1}. ${p.a.name ?? "Atleta"} + ${p.nomeB}`)
    );
    if (semDupla.length) {
      linhas.push("", `*Sem dupla (${semDupla.length})*`);
      semDupla.forEach((m) => linhas.push(`• ${m.name ?? "Atleta"}`));
    }
    if (endereco) {
      linhas.push("", `Confirme e escolha sua dupla: ${endereco}`);
    }
    return linhas.join("\n");
  }

  async function copiarDuplas() {
    const texto = textoDasDuplas();
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      setError("Não consegui copiar. Use o botão do WhatsApp ao lado.");
    }
  }

  // Da visão de duplas, tocar em quem está sem par leva direto à linha dele
  // já com o seletor de dupla aberto.
  function irEscolherDupla(m: Membro) {
    trocarVista("lista");
    setBusca(m.name ?? "");
    setEscolhendo(m.id);
  }

  // A ordem pedida: quem já resolveu a dupla aparece primeiro.
  const secoes = [
    {
      titulo: "Confirmados com dupla",
      gente: lista
        .filter((m) => m.status === "yes" && m.partner_id)
        .sort(porNome),
      forte: true,
    },
    {
      titulo: "Confirmados sem dupla",
      gente: lista
        .filter((m) => m.status === "yes" && !m.partner_id)
        .sort(porNome),
      forte: true,
    },
    {
      titulo: "Falta confirmar",
      gente: lista.filter((m) => !m.status).sort(porNome),
      forte: false,
    },
    {
      titulo: "Estão fora",
      gente: lista.filter((m) => m.status === "no").sort(porNome),
      forte: false,
    },
  ];

  return (
    <div className="space-y-4">
      {caixaNomeParecido}
      {lotado && (
        <div className="rounded-xl bg-amber-50 p-3 text-center ring-1 ring-amber-200">
          <p className="text-sm font-bold text-amber-800">
            Quadra lotada ({capacity} de {capacity})
          </p>
          <p className="text-xs text-amber-700">
            Você ainda pode marcar &quot;Vou&quot; — entra na lista de espera e
            sobe se alguém desistir.
          </p>
        </div>
      )}

      <div
        className={`grid gap-2 text-center ${
          churrasco ? "grid-cols-3" : "grid-cols-2"
        }`}
      >
        <div className="rounded-xl bg-court-50 p-3">
          <p className="text-2xl font-black text-court-700">{dentro.length}</p>
          <p className="text-xs font-semibold text-slate-500">
            {capacity ? `de ${capacity} vagas` : "confirmados"}
          </p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="text-2xl font-black text-slate-700">{duplasFormadas}</p>
          <p className="text-xs font-semibold text-slate-500">
            {capacity && capacity >= 2
              ? `de ${Math.floor(capacity / 2)} duplas`
              : "dupla(s)"}
          </p>
        </div>
        {churrasco && (
          <div className="rounded-xl bg-amber-50 p-3">
            <p className="text-2xl font-black text-amber-700">
              {naChurrasqueira}
            </p>
            <p className="text-xs font-semibold text-slate-500">no churrasco</p>
          </div>
        )}
      </div>

      <input
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        placeholder="Buscar seu nome..."
        className="input"
      />

      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-sm font-bold">
        {(
          [
            ["lista", "Lista"],
            ["duplas", `Duplas (${pares.length})`],
          ] as const
        ).map(([v, rotulo]) => (
          <button
            key={v}
            type="button"
            onClick={() => trocarVista(v)}
            className={`rounded-lg py-2 transition ${
              vista === v
                ? "bg-white text-court-700 shadow-sm"
                : "text-slate-500"
            }`}
          >
            {rotulo}
          </button>
        ))}
      </div>

      {vista === "duplas" && (
        <div className="space-y-4">
          {pares.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={copiarDuplas}
                className="btn-ghost !py-2 text-sm"
              >
                {copiado ? "Copiado! ✓" : "📋 Copiar duplas"}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(textoDasDuplas())}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary !py-2 text-center text-sm"
              >
                Mandar no WhatsApp
              </a>
            </div>
          )}
          {pares.length === 0 ? (
            <p className="py-4 text-center text-sm text-slate-400">
              Nenhuma dupla formada ainda.
            </p>
          ) : paresVisiveis.length === 0 ? (
            <p className="py-4 text-center text-sm text-slate-400">
              Nenhuma dupla com esse nome.
            </p>
          ) : (
            <ol className="divide-y divide-slate-100">
              {paresVisiveis.map((p) => (
                <li key={p.a.id} className="flex items-start gap-3 py-2">
                  <span className="w-6 shrink-0 pt-0.5 text-right text-xs font-black text-court-600">
                    {pares.indexOf(p) + 1}.
                  </span>
                  <div className="min-w-0 flex-1 text-sm font-semibold text-slate-800">
                    <p className="break-words">
                      {p.a.name ?? "Atleta"}
                      {p.a.is_guest && (
                        <span className="ml-1 text-[11px] font-semibold uppercase text-slate-400">
                          convidado
                        </span>
                      )}
                    </p>
                    <p className="break-words">
                      <span className="text-court-600">+ </span>
                      {p.nomeB}
                      {p.b?.is_guest && (
                        <span className="ml-1 text-[11px] font-semibold uppercase text-slate-400">
                          convidado
                        </span>
                      )}
                    </p>
                    {(naEspera(p.a) || naEspera(p.b)) && (
                      <p className="text-xs font-semibold text-amber-600">
                        Lista de espera
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}

          {semDupla.length > 0 && (
            <section>
              <p className="mb-1 text-xs font-bold text-court-700">
                Confirmados sem dupla ({semDupla.length})
              </p>
              <div className="flex flex-wrap gap-2">
                {semDupla.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => irEscolherDupla(m)}
                    className="rounded-full bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-600 ring-1 ring-slate-200"
                  >
                    {m.name ?? "Sem nome"}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Toque no nome para escolher a dupla.
              </p>
            </section>
          )}
        </div>
      )}

      {vista === "lista" && secoes.map((s) => {
        const gente = s.gente.filter(visivel);
        if (!gente.length) return null;
        return (
          <section key={s.titulo}>
            <p
              className={`mb-1 text-xs font-bold ${
                s.forte ? "text-court-700" : "text-slate-400"
              }`}
            >
              {s.titulo} ({s.gente.length})
            </p>
            <div className="divide-y divide-slate-100">
              {gente.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center gap-2 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className={`break-words text-sm ${
                        m.status === "yes"
                          ? "font-semibold text-slate-800"
                          : "text-slate-500"
                      }`}
                    >
                      {m.name ?? "Sem nome"}
                    </p>
                    {m.is_guest && (
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        convidado
                      </p>
                    )}
                    {m.partner_name ? (
                      <p className="break-words text-xs font-semibold text-court-600">
                        🤝 com {m.partner_name}
                      </p>
                    ) : m.status === "yes" ? (
                      <button
                        disabled={pending}
                        onClick={() =>
                          setEscolhendo((v) => (v === m.id ? null : m.id))
                        }
                        className="text-xs font-semibold text-slate-400 underline"
                      >
                        escolher dupla
                      </button>
                    ) : null}
                    {espera.some((x) => x.id === m.id) && (
                      <p className="text-xs font-semibold text-amber-600">
                        Lista de espera
                      </p>
                    )}
                  </div>

                  {m.partner_id && (
                    <button
                      disabled={pending}
                      onClick={() => definirDupla(m.id, null)}
                      title="Desfazer a dupla"
                      className="rounded-lg px-2 py-1.5 text-xs font-bold text-slate-400 ring-1 ring-slate-200"
                    >
                      ✕
                    </button>
                  )}

                  <button
                    disabled={pending}
                    onClick={() => responder(m.id, "yes")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      m.status === "yes"
                        ? "bg-court-500 text-white"
                        : "bg-white text-slate-500 ring-1 ring-slate-200"
                    }`}
                  >
                    {m.status === "yes" ? "Confirmado" : "Vou"}
                  </button>
                  <button
                    disabled={pending}
                    onClick={() => responder(m.id, "no")}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      m.status === "no"
                        ? "bg-rose-500 text-white"
                        : "bg-white text-slate-500 ring-1 ring-slate-200"
                    }`}
                  >
                    Não
                  </button>

                  {/* Churrasco é independente do jogo: quem não joga também come. */}
                  {churrasco && (
                    <button
                      disabled={pending}
                      onClick={() => marcarChurrasco(m.id, !m.churrasco)}
                      title={
                        m.churrasco
                          ? "Sai do churrasco"
                          : "Fica para o churrasco"
                      }
                      className={`rounded-lg px-2 py-1.5 text-sm transition ${
                        m.churrasco
                          ? "bg-amber-100 ring-1 ring-amber-300"
                          : "bg-white opacity-40 ring-1 ring-slate-200"
                      }`}
                    >
                      🍖
                    </button>
                  )}

                  {escolhendo === m.id && (
                    <div className="basis-full pt-2">
                      <select
                        defaultValue=""
                        disabled={pending}
                        onChange={(e) =>
                          e.target.value && definirDupla(m.id, e.target.value)
                        }
                        className="input"
                      >
                        <option value="" disabled>
                          Vou jogar com...
                        </option>
                        {livres(m.id).map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name ?? "Sem nome"}
                          </option>
                        ))}
                      </select>

                      <p className="pt-2 text-xs text-slate-400">
                        ou vai levar alguém de fora?
                      </p>
                      <form
                        action={(fd) => {
                          const nome = String(fd.get("convidado") || "").trim();
                          if (!nome) {
                            setError("Escreva o nome do convidado.");
                            return;
                          }
                          convidarDeFora(m.id, nome, fd.get("convidado_escolhido") === "1");
                        }}
                        className="flex gap-2 pt-1"
                      >
                        <CampoConvidado code={code} name="convidado" />
                        <button
                          disabled={pending}
                          className="btn-primary shrink-0 !px-3 !py-2 text-xs"
                        >
                          Convidar
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        );
      })}

      {/* Bloco proprio: antes so dava para convidar de dentro do seletor de
          dupla, o que exigia o anfitriao estar sem par. */}
      <form
        action={(fd) => {
          const nome = String(fd.get("convidado") || "").trim();
          const host = String(fd.get("host") || "");
          if (!nome) {
            setError("Escreva o nome do convidado.");
            return;
          }
          if (!host) {
            setError("Diga quem está trazendo o convidado.");
            return;
          }
          convidar(nome, host, fd.get("convidado_escolhido") === "1");
        }}
        className="rounded-xl bg-court-50 p-3"
      >
        <p className="text-xs font-semibold text-slate-600">
          🙋 Vai levar um convidado?
        </p>
        <div className="mt-2 space-y-2">
          <CampoConvidado code={code} name="convidado" />
          <select name="host" defaultValue="" className="input">
            <option value="" disabled>
              Quem está trazendo?
            </option>
            {lista
              .filter((m) => !m.is_guest)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name ?? "Atleta"}
                </option>
              ))}
          </select>
          <button
            disabled={pending}
            className="btn-primary w-full !py-2 text-sm"
          >
            {pending ? "Adicionando..." : "Adicionar à lista"}
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-400">
          Ele entra já confirmado. A dupla dá para escolher depois, na linha
          dele.
        </p>
      </form>

      {churrasco && (
        <form
          action={(fd) => {
            const nome = String(fd.get("churrasqueiro") || "").trim();
            if (!nome) {
              setError("Escreva o nome de quem vai ao churrasco.");
              return;
            }
            conferir(nome, (n) =>
              chamar("public_add_churrasco_guest", { p_code: code, p_nome: n })
            );
          }}
          className="rounded-xl bg-amber-50 p-3"
        >
          <p className="text-xs font-semibold text-slate-600">
            🍖 Alguém que vai só ao churrasco?
          </p>
          <div className="mt-2 flex gap-2">
            <input
              name="churrasqueiro"
              placeholder="Nome"
              maxLength={60}
              className="input flex-1"
            />
            <button
              disabled={pending}
              className="btn-primary shrink-0 !px-3 !py-2 text-xs"
            >
              Adicionar
            </button>
          </div>
        </form>
      )}

      {error && <p className="text-sm text-rose-500">{error}</p>}

      <p className="text-center text-xs text-slate-400">
        Ache o seu nome e toque em Vou ou Não. Depois, se já souber, escolha sua
        dupla. Não precisa de senha.
      </p>
    </div>
  );
}
