import { getGroupContext } from "@/lib/data";
import AddMemberForm from "@/components/AddMemberForm";
import GroupNoticeForm from "@/components/GroupNoticeForm";
import InviteBox from "@/components/InviteBox";
import InviteLinkBox from "@/components/InviteLinkBox";
import PainelMembros from "@/components/PainelMembros";
import JuntarRepetidos from "@/components/JuntarRepetidos";
import HistoricoJuncoes from "@/components/HistoricoJuncoes";
import NomesParecidos from "@/components/NomesParecidos";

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
    // Repetido já juntado fica guardado (por causa dos pagamentos), fora da lista.
    .is("juntado_a", null)
    .order("name", { ascending: true });

  // Presenças e último jogo de cada um: o banco soma (a lista de presenças
  // passa de mil linhas e o Supabase corta nesse número).
  const { data: ultimos } = await supabase.rpc("membros_ultimo_jogo", { p_group: id });
  const visitas: Record<string, number> = {};
  const jogos: Record<string, { presencas: number; ultimo: string | null; proximo: string | null }> = {};
  for (const u of (ultimos ?? []) as any[]) {
    visitas[u.member_id] = u.presencas;
    jogos[u.member_id] = { presencas: u.presencas, ultimo: u.ultimo_jogo, proximo: u.proximo_jogo };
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

  // Mesma pessoa cadastrada mais de uma vez (o banco agrupa pelo nome).
  const { data: repetidos } = isAdmin
    ? await supabase.rpc("membros_repetidos", { p_group: id })
    : { data: [] as any[] };

  // Nomes escritos diferente que podem ser a mesma pessoa (só sugestão).
  const { data: parecidos } = isAdmin
    ? await supabase.rpc("membros_parecidos", { p_group: id })
    : { data: [] as any[] };

  // Quem juntou o quê e quando (só o administrador lê, pela RLS).
  const { data: juncoes } = isAdmin
    ? await supabase
        .from("membros_juncoes")
        .select("id, manter_nome, feito_por_nome, feito_em, juntados")
        .eq("group_id", id)
        .order("feito_em", { ascending: false })
        .limit(100)
    : { data: [] as any[] };

  return (
    <div className="space-y-4">
      {isAdmin && <GroupNoticeForm groupId={id} />}
      {isAdmin && (
        <InviteLinkBox groupId={id} initialCode={group.invite_code ?? null} />
      )}
      {isAdmin && <AddMemberForm groupId={id} />}
      {isAdmin && <InviteBox groupId={id} />}

      {isAdmin && <JuntarRepetidos groupId={id} grupos={(repetidos ?? []) as any[]} />}
      {isAdmin && <NomesParecidos groupId={id} pares={(parecidos ?? []) as any[]} />}
      {isAdmin && <HistoricoJuncoes juncoes={(juncoes ?? []) as any[]} />}

      <PainelMembros
        groupId={id}
        isAdmin={isAdmin}
        membros={ordenados}
        visitas={visitas}
        jogos={jogos}
        semJogar={(semJogar ?? []) as any[]}
        nomeGrupo={group.name ?? "Grupo"}
        mensalidade={Number((settings as any)?.monthly_fee ?? 0)}
        mensalidadeAvulso={Number((settings as any)?.avulso_fee ?? 0)}
      />
    </div>
  );
}
