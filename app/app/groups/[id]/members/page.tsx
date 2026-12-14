import { getGroupContext } from "@/lib/data";
import AddMemberForm from "@/components/AddMemberForm";
import GroupNoticeForm from "@/components/GroupNoticeForm";
import InviteBox from "@/components/InviteBox";
import InviteLinkBox from "@/components/InviteLinkBox";
import MemberRow from "@/components/MemberRow";
import { CATEGORIAS } from "@/lib/format";

export default async function MembersPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, isAdmin, group } = await getGroupContext(id);

  const { data: members } = await supabase
    .from("group_members")
    .select(
      "id, role, status, categoria, name, phone, email, user_id, avatar_url, is_guest, profile:profiles(id, full_name, email, avatar_url)"
    )
    .eq("group_id", id)
    .order("name", { ascending: true });

  // Quantas vezes cada um já confirmou presença (conta as vindas do convidado).
  const { data: presencas } = await supabase
    .from("attendance")
    .select("member_id")
    .eq("group_id", id)
    .eq("status", "yes");
  const visitas: Record<string, number> = {};
  for (const a of presencas ?? []) {
    visitas[a.member_id] = (visitas[a.member_id] ?? 0) + 1;
  }

  // Ordem alfabética de verdade: localeCompare respeita acento.
  const ordenados = [...(members ?? [])].sort((a: any, b: any) =>
    (a.name ?? "").localeCompare(b.name ?? "", "pt-BR")
  );

  // Quem foi tirado do grupo fica arquivado para preservar pagamento e
  // historico — mas nao pode continuar na lista, senao parece que o botao de
  // excluir nao funcionou.
  const naLista = ordenados.filter((m: any) => m.status === "active");
  const arquivados = ordenados.filter((m: any) => m.status !== "active");

  // Duas listas separadas: quem o grupo cadastrou e quem entrou como convidado
  // de um jogo. Misturados, os convidados escondiam os mensalistas no meio.
  const fixos = naLista.filter((m: any) => !m.is_guest);
  const convidados = naLista.filter((m: any) => m.is_guest);

  // Quantos há em cada categoria: mostra o que falta classificar.
  const porCategoria = CATEGORIAS.map((c) => ({
    ...c,
    total: ordenados.filter((m: any) => (m.categoria ?? "jogador") === c.valor)
      .length,
  }));

  return (
    <div className="space-y-4">
      {isAdmin && <GroupNoticeForm groupId={id} />}
      {isAdmin && (
        <InviteLinkBox groupId={id} initialCode={group.invite_code ?? null} />
      )}
      {isAdmin && <AddMemberForm groupId={id} />}
      {isAdmin && <InviteBox groupId={id} />}

      <div className="card space-y-2">
        <p className="text-xs font-semibold text-slate-500">
          Categorias {isAdmin && "— toque na etiqueta de cada membro para mudar"}
        </p>
        <div className="flex flex-wrap gap-2">
          {porCategoria.map((c) => (
            <span key={c.valor} className={`chip ${c.cor}`}>
              {c.rotulo} · {c.total}
            </span>
          ))}
        </div>
        {isAdmin && (
          <ul className="space-y-0.5 text-xs text-slate-400">
            {CATEGORIAS.map((c) => (
              <li key={c.valor}>
                <strong className="text-slate-500">{c.rotulo}:</strong> {c.ajuda}
              </li>
            ))}
          </ul>
        )}
      </div>

      <h3 className="px-1 font-bold text-slate-800">
        👥 Membros ({fixos.length})
      </h3>
      <div className="card divide-y divide-slate-100 !p-0">
        {fixos.map((m: any) => (
          <MemberRow
            key={m.id}
            groupId={id}
            member={m}
            canManage={isAdmin}
            isOwnerRow={m.role === "owner"}
            visitas={visitas[m.id] ?? 0}
          />
        ))}
      </div>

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
          <div className="card divide-y divide-slate-100 !p-0">
            {convidados.map((m: any) => (
              <MemberRow
                key={m.id}
                groupId={id}
                member={m}
                canManage={isAdmin}
                isOwnerRow={false}
                visitas={visitas[m.id] ?? 0}
              />
            ))}
          </div>
        </>
      )}

      {isAdmin && arquivados.length > 0 && (
        <details className="px-1">
          <summary className="cursor-pointer text-xs font-semibold text-slate-400">
            💤 {arquivados.length} inativo(s) — clique para ver
          </summary>
          <p className="mt-2 text-xs text-slate-400">
            Pararam de ir ou saíram do grupo. Não pagam mensalidade e não
            aparecem nas listas de jogo, mas o pagamento e o histórico continuam
            no caixa e nos relatórios. Para trazer de volta, troque a categoria.
          </p>
          <div className="card mt-2 divide-y divide-slate-100 !p-0">
            {arquivados.map((m: any) => (
              <MemberRow
                key={m.id}
                groupId={id}
                member={m}
                canManage={isAdmin}
                isOwnerRow={m.role === "owner"}
                visitas={visitas[m.id] ?? 0}
              />
            ))}
          </div>
        </details>
      )}

      <p className="px-1 text-xs text-slate-400">
        {fixos.length} membro(s) e {convidados.length} convidado(s). Basta nome e telefone para
        cadastrar. Adicione um e-mail e use “Convidar” quando quiser dar acesso
        ao app.
      </p>
    </div>
  );
}
