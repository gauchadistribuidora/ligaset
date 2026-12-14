"use client";

import Link from "next/link";

import { useEffect, useState, useTransition } from "react";
import { Avatar } from "@/components/ui";
import ImageUpload from "@/components/ImageUpload";
import { CATEGORIAS, CATEGORIA_LABEL } from "@/lib/format";
import {
  definirCategoria,
  updateMember,
  removeMember,
  invitePlayer,
  updatePlayer,
  setPlayerAvatar,
} from "@/app/actions/groups";

export default function MemberRow({
  groupId,
  member,
  canManage,
  isOwnerRow,
  visitas = 0,
  jogos,
  selecionado,
  onSelecionar,
}: {
  groupId: string;
  member: any;
  canManage: boolean;
  isOwnerRow: boolean;
  // Quantas vezes o convidado já confirmou presença — ajuda a decidir se vale
  // chamar para membro.
  visitas?: number;
  // Último jogo (data em que confirmou presença) e quantos jogos no total.
  jogos?: { presencas: number; ultimo: string | null; proximo: string | null };
  // Seleção para mudar a categoria em lote (só aparece quando informada).
  selecionado?: boolean;
  onSelecionar?: (marcado: boolean) => void;
}) {
  const [pending, start] = useTransition();
  const [invited, setInvited] = useState(false);
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [name, setName] = useState(member.name || "");
  const [phone, setPhone] = useState(member.phone || "");
  const [email, setEmail] = useState(member.email || "");
  const [categoria, setCategoria] = useState<string>(member.categoria || "jogador");
  const [admin, setAdmin] = useState(member.role === "admin");

  // Depois de uma troca em lote a página recarrega os dados: a etiqueta
  // acompanha o que veio do banco.
  useEffect(() => {
    setCategoria(member.categoria || "jogador");
  }, [member.categoria]);

  const corCategoria =
    CATEGORIAS.find((c) => c.valor === categoria)?.cor ?? "bg-slate-100 text-slate-600";

  function mudarCategoria(nova: string) {
    const antes = categoria;
    setCategoria(nova);
    setMsg(null);
    start(async () => {
      const res = await definirCategoria(groupId, member.id, nova);
      if (res?.error) {
        setCategoria(antes);
        setMsg(res.error);
      }
    });
  }

  function mudarAdmin(sim: boolean) {
    setAdmin(sim);
    setMsg(null);
    start(async () => {
      try {
        await updateMember(groupId, member.id, { role: sim ? "admin" : "player" });
      } catch (e: any) {
        setAdmin(!sim);
        setMsg(`Não consegui mudar o administrador. Tente de novo. (${e?.message ?? e})`);
      }
    });
  }

  const displayName = member.name || member.profile?.full_name || "Jogador";

  // Telefone vira link do WhatsApp. Número brasileiro sem DDI ganha o 55.
  const digitos = (member.phone ?? "").replace(/\D/g, "");
  const whats =
    digitos.length >= 10
      ? `https://wa.me/${digitos.length <= 11 ? `55${digitos}` : digitos}`
      : null;
  const linked = !!member.user_id;

  function invite() {
    setMsg(null);
    start(async () => {
      const res = await invitePlayer(groupId, member.id, window.location.origin);
      if (res?.ok) setInvited(true);
      else setMsg(res?.error || "Erro ao convidar.");
    });
  }

  function saveEdit() {
    setMsg(null);
    start(async () => {
      const res = await updatePlayer(groupId, member.id, { name, phone, email });
      if (res?.ok) setEditing(false);
      else setMsg(res?.error || "Erro ao salvar.");
    });
  }

  // Recuo da segunda linha (botões, convite): alinha com o nome, depois da
  // caixa de seleção e da foto.
  const recuo = onSelecionar ? "pl-[84px]" : "pl-[52px]";

  return (
    <div className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {onSelecionar && (
          <input
            type="checkbox"
            checked={!!selecionado}
            onChange={(e) => onSelecionar(e.target.checked)}
            aria-label={`Selecionar ${member.name || "membro"}`}
            className="h-5 w-5 shrink-0 accent-court-600"
          />
        )}
        <Avatar
          name={displayName}
          url={member.avatar_url || member.profile?.avatar_url}
          size={40}
        />
        <div className="min-w-0 flex-1">
          {/* O nome leva ao perfil: presença, pneus, parcerias e financeiro. */}
          <Link
            href={`/app/groups/${groupId}/atleta/${member.id}`}
            className="block break-words font-semibold leading-tight hover:text-court-600"
          >
            {displayName}
          </Link>
          <p className="break-words text-xs text-slate-400">
            {whats ? (
              <a
                href={whats}
                target="_blank"
                rel="noopener noreferrer"
                className="text-court-600 underline-offset-2 hover:underline"
                aria-label={`Chamar ${displayName} no WhatsApp`}
              >
                💬 {member.phone}
              </a>
            ) : (
              member.phone || member.email || "sem contato"
            )}
            {linked && " · no app"}
            {canManage && member.role === "owner" && " · Dono"}
            {canManage && admin && member.role !== "owner" && " · Admin"}
          </p>
          {/* Letras miúdas: ajuda a decidir quem marcar como Inativo. */}
          <p className="text-[11px] leading-tight text-slate-400">
            {textoUltimoJogo(jogos)}
          </p>
        </div>

        {canManage ? (
          // Botões numa linha própria, embaixo do nome: lado a lado com ele,
          // o nome era cortado no celular ("Fabrício El...").
          <div className={`flex basis-full items-center gap-1 ${recuo}`}>
            {/* Categoria = quem paga o quê. Admin virou uma marcação à parte
                (no lápis), porque o admin também é mensalista, avulso etc. */}
            <select
              value={categoria}
              disabled={pending}
              onChange={(e) => mudarCategoria(e.target.value)}
              aria-label="Categoria do membro"
              className={`rounded-lg border-0 px-2 py-1 text-xs font-semibold ${corCategoria}`}
            >
              {CATEGORIAS.map((c) => (
                <option key={c.valor} value={c.valor}>
                  {c.rotulo}
                </option>
              ))}
            </select>
            {categoria === "inativo" && (
              <button
                type="button"
                disabled={pending}
                onClick={() => mudarCategoria("jogador")}
                className="whitespace-nowrap rounded-lg bg-court-50 px-2 py-1 text-xs font-bold text-court-700"
              >
                ↩ Reativar
              </button>
            )}
            <span className="flex-1" />
            <button
              onClick={() => setEditing((v) => !v)}
              className="rounded-lg px-2 py-1 text-xs text-slate-500"
              aria-label="Editar"
            >
              ✎
            </button>
            {!isOwnerRow && (
            <button
              disabled={pending}
              onClick={() => {
                if (
                  !confirm(
                    "Tirar este jogador do grupo? Se ele já tem histórico — pagamento, presença, pneu ou jogo —, fica arquivado: some das listas, mas o que já aconteceu continua no caixa e nos relatórios."
                  )
                )
                  return;
                start(async () => {
                  await removeMember(groupId, member.id);
                });
              }}
              className="rounded-lg px-2 py-1 text-xs text-rose-500"
            >
              ✕
            </button>
            )}
          </div>
        ) : (
          <span className={`chip ${corCategoria}`}>
            {CATEGORIA_LABEL[categoria] ?? "Jogador"}
            {categoria === "convidado" && visitas ? ` · ${visitas}` : ""}
            {member.role === "owner"
              ? " · Dono"
              : member.role === "admin"
              ? " · Admin"
              : ""}
          </span>
        )}
      </div>

      {canManage && editing && (
        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
          <ImageUpload
            bucket="avatars"
            path={`${groupId}/${member.id}`}
            currentUrl={member.avatar_url || member.profile?.avatar_url}
            name={displayName}
            size={56}
            label="Foto do jogador"
            onSave={setPlayerAvatar.bind(null, groupId, member.id)}
          />
          {!isOwnerRow && (
            <label className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={admin}
                disabled={pending}
                onChange={(e) => mudarAdmin(e.target.checked)}
              />
              <span>
                <strong>Administrador do grupo</strong>
                <span className="block text-xs text-slate-400">
                  Pode lançar placar, cobrar e mudar membros.
                </span>
              </span>
            </label>
          )}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome"
            className="input !py-2"
          />
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Telefone"
            className="input !py-2"
          />
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            type="email"
            placeholder="E-mail (para convidar)"
            className="input !py-2"
          />
          <div className="flex gap-2">
            <button onClick={saveEdit} disabled={pending} className="btn-primary flex-1 !py-2 text-sm">
              {pending ? "Salvando..." : "Salvar"}
            </button>
            <button onClick={() => setEditing(false)} className="btn-ghost !py-2 text-sm">
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Convite só aparece para quem já tem e-mail. O aviso "Sem e-mail"
          em todas as linhas poluía a lista: o e-mail entra pelo lápis ✎. */}
      {canManage && !editing && !linked && member.email && (
        <div className={`mt-2 flex items-center gap-2 ${recuo}`}>
          {invited ? (
              <span className="text-xs text-court-600">Convite enviado ✓</span>
            ) : (
              <button
                onClick={invite}
                disabled={pending}
                className="text-xs font-semibold text-court-600"
              >
                {pending ? "Enviando..." : "✉️ Convidar por e-mail"}
              </button>
          )}
        </div>
      )}

      {msg && <p className="mt-2 px-1 text-xs text-rose-500">{msg}</p>}
    </div>
  );
}

// "Último jogo 10/dez · há 4 dias · 13 jogos" / "Confirmado para 17/dez" /
// "Nunca jogou".
function textoUltimoJogo(
  j?: { presencas: number; ultimo: string | null; proximo: string | null }
) {
  if (!j || (!j.ultimo && !j.proximo)) return "Nunca jogou";
  const partes: string[] = [];
  if (j.ultimo) {
    const d = new Date(j.ultimo + "T00:00:00");
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const dias = Math.round((hoje.getTime() - d.getTime()) / 86400000);
    const data = d.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "short",
      ...(d.getFullYear() !== hoje.getFullYear() ? { year: "numeric" } : {}),
    });
    partes.push(
      `Último jogo ${data} · ${
        dias === 0 ? "hoje" : dias === 1 ? "ontem" : `há ${dias} dias`
      }`
    );
  }
  if (j.proximo) {
    const d = new Date(j.proximo + "T00:00:00");
    partes.push(
      `confirmado ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })}`
    );
  }
  partes.push(`${j.presencas} ${j.presencas === 1 ? "jogo" : "jogos"}`);
  return partes.join(" · ");
}
