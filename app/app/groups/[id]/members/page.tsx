import { getGroupContext } from "@/lib/data";
import AddMemberForm from "@/components/AddMemberForm";
import GroupNoticeForm from "@/components/GroupNoticeForm";
import InviteBox from "@/components/InviteBox";
import InviteLinkBox from "@/components/InviteLinkBox";
import PainelMembros from "@/components/PainelMembros";

export default async function MembersPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, isAdmin, group, settings } = await getGroupContext(id);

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


  // Candidatos a Inativo: membros fixos sem confirmar presença há mais de
  // 60 dias. O banco calcula (membros_sem_jogar); a tela só sugere.
  const { data: semJogar } = isAdmin
    ? await supabase.rpc("membros_sem_jogar", { p_group: id, p_dias: 60 })
    : { data: [] as any[] };

  return (
    <div className="space-y-4">
      {isAdmin && <GroupNoticeForm groupId={id} />}
      {isAdmin && (
        <InviteLinkBox groupId={id} initialCode={group.invite_code ?? null} />
      )}
      {isAdmin && <AddMemberForm groupId={id} />}
      {isAdmin && <InviteBox groupId={id} />}

      <PainelMembros
        groupId={id}
        isAdmin={isAdmin}
        membros={ordenados}
        visitas={visitas}
        semJogar={(semJogar ?? []) as any[]}
        nomeGrupo={group.name ?? "Grupo"}
        mensalidade={Number((settings as any)?.monthly_fee ?? 0)}
        mensalidadeAvulso={Number((settings as any)?.avulso_fee ?? 0)}
      />
    </div>
  );
}
