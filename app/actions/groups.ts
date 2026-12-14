"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

export async function createGroup(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const name = String(formData.get("name") || "").trim();
  const description = String(formData.get("description") || "").trim() || null;
  const color = String(formData.get("color") || "#10b981");
  const modality = String(formData.get("modality") || "beach");
  if (!name) return;

  const { data, error } = await supabase
    .from("groups")
    .insert({ name, description, color, modality, owner_id: user.id })
    .select("id")
    .single();

  if (error) throw new Error(error.message);
  revalidatePath("/app/groups");
  redirect(`/app/groups/${data.id}`);
}

export async function updateGroup(groupId: string, formData: FormData) {
  const supabase = await createClient();
  const name = String(formData.get("name") || "").trim();
  const description = String(formData.get("description") || "").trim() || null;
  const color = String(formData.get("color") || "#10b981");
  const modality = String(formData.get("modality") || "beach");
  const { error } = await supabase
    .from("groups")
    .update({ name, description, color, modality })
    .eq("id", groupId);
  if (error) throw new Error(error.message);
  revalidatePath(`/app/groups/${groupId}`);
}

export async function updateSettings(groupId: string, formData: FormData) {
  const supabase = await createClient();
  const default_game_format = Number(formData.get("default_game_format") || 6);
  const tie_break = formData.get("tie_break") === "on";
  const monthly_fee = Number(formData.get("monthly_fee") || 0);
  const due_day = Number(formData.get("due_day") || 10);
  const pix_key = String(formData.get("pix_key") || "").trim() || null;
  const pix_key_type =
    String(formData.get("pix_key_type") || "").trim() || null;
  const pix_city = String(formData.get("pix_city") || "").trim() || null;
  const capacityRaw = String(formData.get("capacity") || "").trim();
  const capacity = capacityRaw ? Math.max(0, Number(capacityRaw)) || null : null;
  const guestRaw = String(formData.get("guest_fee") || "").trim();
  const guest_fee = guestRaw ? Number(guestRaw) || null : null;
  const avulsoRaw = String(formData.get("avulso_fee") || "").trim();
  const avulso_fee = avulsoRaw ? Number(avulsoRaw) || null : null;
  const players_can_score = formData.get("players_can_score") === "on";
  const pneu_enabled = formData.get("pneu_enabled") === "on";
  const confirmations_enabled = formData.get("confirmations_enabled") === "on";
  const { error } = await supabase
    .from("group_settings")
    .update({
      default_game_format,
      tie_break,
      monthly_fee,
      due_day,
      pix_key,
      pix_key_type,
      pix_city,
      capacity,
      guest_fee,
      avulso_fee,
      players_can_score,
      pneu_enabled,
      confirmations_enabled,
    })
    .eq("group_id", groupId);
  if (error) throw new Error(error.message);
  revalidatePath(`/app/groups/${groupId}`);
}

// ---------- link de convite ----------
// O administrador copia o link e manda no WhatsApp. Quem abre entra sozinho.
// Trocar o código invalida os links antigos.
async function requireGroupAdmin(groupId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: membership } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!membership || !["owner", "admin"].includes(membership.role)) return null;
  return supabase;
}

function novoCodigo(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

export async function ensureInviteCode(groupId: string, rotate = false) {
  const supabase = await requireGroupAdmin(groupId);
  if (!supabase) {
    return { error: "Só o administrador do grupo pode gerar o convite." };
  }

  const { data: group } = await supabase
    .from("groups")
    .select("invite_code")
    .eq("id", groupId)
    .single();

  if (group?.invite_code && !rotate) return { ok: true, code: group.invite_code };

  const code = novoCodigo();
  const { error } = await supabase
    .from("groups")
    .update({ invite_code: code })
    .eq("id", groupId);
  if (error) return { error: error.message };

  revalidatePath(`/app/groups/${groupId}/members`);
  return { ok: true, code };
}

export async function addPlayer(groupId: string, formData: FormData) {
  const supabase = await createClient();
  const name = String(formData.get("name") || "").trim();
  const phone = String(formData.get("phone") || "").trim() || null;
  const email = String(formData.get("email") || "").trim().toLowerCase() || null;
  if (!name) return { error: "Informe ao menos o nome do jogador." };

  // Mesmo nome já no grupo? Não cria outro: é a origem dos membros repetidos.
  const chave = (t: string) =>
    t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();
  const { data: mesmos } = await supabase
    .from("group_members")
    .select("name, categoria")
    .eq("group_id", groupId);
  const igual = (mesmos ?? []).find((m: any) => chave(m.name ?? "") === chave(name));
  if (igual) {
    return {
      error: `Já existe "${igual.name}" no grupo (${igual.categoria ?? "jogador"}). Use a busca em Membros para editar o cadastro dele. Se for outra pessoa, escreva também o sobrenome.`,
    };
  }

  let userId: string | null = null;
  if (email) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("id")
      .ilike("email", email)
      .maybeSingle();
    userId = profile?.id ?? null;
  }

  const { error } = await supabase.from("group_members").insert({
    group_id: groupId,
    user_id: userId,
    name,
    phone,
    email,
    role: "player",
    status: "active",
  });
  if (error) {
    if (error.code === "23505")
      return { error: "Já existe um jogador com esse e-mail no grupo." };
    return { error: error.message };
  }
  revalidatePath(`/app/groups/${groupId}/members`);
  return { ok: true };
}

export async function updatePlayer(
  groupId: string,
  memberId: string,
  patch: { name?: string; phone?: string; email?: string }
) {
  const supabase = await createClient();
  const update: any = {};
  if (patch.name !== undefined) update.name = patch.name.trim() || null;
  if (patch.phone !== undefined) update.phone = patch.phone.trim() || null;
  if (patch.email !== undefined)
    update.email = patch.email.trim().toLowerCase() || null;

  // se adicionou um e-mail que já é de um usuário, vincula
  if (update.email) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("id")
      .ilike("email", update.email)
      .maybeSingle();
    if (profile) update.user_id = profile.id;
  }

  const { error } = await supabase
    .from("group_members")
    .update(update)
    .eq("id", memberId);
  if (error) {
    if (error.code === "23505")
      return { error: "Já existe um jogador com esse e-mail no grupo." };
    return { error: error.message };
  }
  revalidatePath(`/app/groups/${groupId}/members`);
  return { ok: true };
}

export async function invitePlayer(
  groupId: string,
  memberId: string,
  origin: string
) {
  const supabase = await createClient();
  const { data: member } = await supabase
    .from("group_members")
    .select("email")
    .eq("id", memberId)
    .single();

  if (!member?.email)
    return { error: "Cadastre o e-mail do jogador antes de convidar." };

  const { error } = await supabase.auth.signInWithOtp({
    email: member.email,
    options: { emailRedirectTo: `${origin}/auth/callback?next=/app/definir-senha` },
  });
  if (error) return { error: error.message };
  return { ok: true };
}

export async function setPlayerAvatar(
  groupId: string,
  memberId: string,
  url: string
) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("group_members")
    .update({ avatar_url: url })
    .eq("id", memberId);
  if (error) return { error: error.message };
  revalidatePath(`/app/groups/${groupId}/members`);
  return { ok: true };
}

export async function setGroupLogo(groupId: string, url: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("groups")
    .update({ logo_url: url })
    .eq("id", groupId);
  if (error) return { error: error.message };
  revalidatePath(`/app/groups/${groupId}`);
  return { ok: true };
}

export async function updateMember(
  groupId: string,
  memberId: string,
  patch: { role?: string; status?: string }
) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("group_members")
    .update(patch)
    .eq("id", memberId);
  if (error) throw new Error(error.message);
  revalidatePath(`/app/groups/${groupId}/members`);
}

// Muda a categoria do membro (quem paga o quê). Convidado que passa a
// jogador, mensalista ou avulso vira membro fixo: sai da lista de convidados
// e passa a aparecer em todos os jogos. "Inativo" arquiva (o banco cuida de
// manter categoria e situação juntas).
const CATEGORIAS_VALIDAS = ["jogador", "mensalista", "avulso", "convidado", "inativo"];

export async function definirCategoria(
  groupId: string,
  memberId: string,
  categoria: string
) {
  if (!CATEGORIAS_VALIDAS.includes(categoria)) {
    return { error: "Categoria desconhecida. Atualize a página e tente de novo." };
  }
  const supabase = await createClient();
  const patch: Record<string, unknown> = { categoria };
  if (["jogador", "mensalista", "avulso"].includes(categoria)) {
    patch.is_guest = false;
  }
  const { data, error } = await supabase
    .from("group_members")
    .update(patch)
    .eq("id", memberId)
    .eq("group_id", groupId)
    .select("id");
  if (error) {
    return { error: `Não consegui salvar a categoria. Tente de novo. (${error.message})` };
  }
  if (!data?.length) {
    return { error: "Só o administrador do grupo pode mudar a categoria." };
  }
  revalidatePath(`/app/groups/${groupId}/members`);
  return { ok: true };
}

// A mesma troca de categoria para vários membros de uma vez (classificar o
// grupo inteiro um por um ninguém termina).
export async function definirCategoriaEmLote(
  groupId: string,
  memberIds: string[],
  categoria: string
) {
  if (!CATEGORIAS_VALIDAS.includes(categoria)) {
    return { error: "Categoria desconhecida. Atualize a página e tente de novo." };
  }
  const ids = Array.from(new Set(memberIds)).filter(Boolean);
  if (!ids.length) return { error: "Marque pelo menos um membro." };
  const supabase = await createClient();
  const patch: Record<string, unknown> = { categoria };
  if (["jogador", "mensalista", "avulso"].includes(categoria)) {
    patch.is_guest = false;
  }
  const { data, error } = await supabase
    .from("group_members")
    .update(patch)
    .in("id", ids)
    .eq("group_id", groupId)
    .neq("role", "owner")
    .select("id");
  if (error) {
    return { error: `Não consegui salvar as categorias. Tente de novo. (${error.message})` };
  }
  if (!data?.length) {
    return { error: "Só o administrador do grupo pode mudar a categoria." };
  }
  revalidatePath(`/app/groups/${groupId}/members`);
  return { ok: true, alterados: data.length, pulados: ids.length - data.length };
}

// Tirar alguem do grupo nunca pode mexer no que ja aconteceu: pagamento,
// presenca, pneu e jogo disputado valem por si. Quem tem historico e
// ARQUIVADO — some das listas, mas continua no caixa e nos relatorios. So quem
// nunca fez nada e apagado de vez, porque ai nao ha o que preservar.
export async function removeMember(groupId: string, memberId: string) {
  const supabase = await createClient();

  const [{ count: pagamentos }, { count: presencas }, { count: pneus }, { count: times }] =
    await Promise.all([
      supabase
        .from("payments")
        .select("id", { count: "exact", head: true })
        .eq("member_id", memberId),
      supabase
        .from("attendance")
        .select("id", { count: "exact", head: true })
        .eq("member_id", memberId),
      supabase
        .from("pneus")
        .select("id", { count: "exact", head: true })
        .eq("member_id", memberId),
      supabase
        .from("teams")
        .select("id", { count: "exact", head: true })
        .or(`player1_id.eq.${memberId},player2_id.eq.${memberId}`),
    ]);

  const temHistorico =
    (pagamentos ?? 0) > 0 ||
    (presencas ?? 0) > 0 ||
    (pneus ?? 0) > 0 ||
    (times ?? 0) > 0;

  if (temHistorico) {
    const { error } = await supabase
      .from("group_members")
      .update({ status: "inactive" })
      .eq("id", memberId)
      .eq("group_id", groupId);
    if (error) throw new Error(error.message);
    revalidatePath(`/app/groups/${groupId}/members`);
    return { ok: true, arquivado: true, pagamentos: pagamentos ?? 0 };
  }

  const { error } = await supabase
    .from("group_members")
    .delete()
    .eq("id", memberId)
    .eq("group_id", groupId);
  if (error) throw new Error(error.message);
  revalidatePath(`/app/groups/${groupId}/members`);
  return { ok: true, arquivado: false };
}

// Desfaz o arquivamento. Sem isso, tirar alguem por engano era caminho sem
// volta pela tela — foi o que aconteceu com um convidado que precisava estar
// na lista do jogo.
export async function reactivateMember(groupId: string, memberId: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("group_members")
    .update({ status: "active" })
    .eq("id", memberId)
    .eq("group_id", groupId);
  if (error) throw new Error(error.message);
  revalidatePath(`/app/groups/${groupId}/members`);
  return { ok: true };
}

export async function inviteEmails(
  groupId: string,
  origin: string,
  formData: FormData
) {
  const supabase = await createClient();
  const raw = String(formData.get("emails") || "");
  const emails = Array.from(
    new Set(
      raw
        .split(/[\s,;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))
    )
  );
  if (emails.length === 0)
    return { error: "Informe ao menos um e-mail válido." };

  let sent = 0;
  const failed: string[] = [];

  for (const email of emails) {
    // cria o jogador no grupo se ainda não existir
    const { data: existing } = await supabase
      .from("group_members")
      .select("id")
      .eq("group_id", groupId)
      .ilike("email", email)
      .maybeSingle();

    if (!existing) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("id")
        .ilike("email", email)
        .maybeSingle();
      await supabase.from("group_members").insert({
        group_id: groupId,
        user_id: profile?.id ?? null,
        name: email.split("@")[0],
        email,
        role: "player",
        status: "active",
      });
    }

    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: `${origin}/auth/callback?next=/app/definir-senha`,
      },
    });
    if (error) failed.push(email);
    else sent++;
  }

  revalidatePath(`/app/groups/${groupId}/members`);
  if (sent === 0)
    return {
      error:
        "Não foi possível enviar os convites. Verifique o limite de e-mails ou a configuração de SMTP no Supabase.",
    };
  return { ok: true, sent, failed };
}

// Junta cadastros repetidos da mesma pessoa: presenças, duplas, pneus,
// campeões e votos passam para "manter". Pagamentos NUNCA são alterados: o
// repetido que tem pagamento fica arquivado (juntado_a) com eles; sem
// pagamento, é apagado.
// Quem confere permissão e trata os conflitos é o banco (juntar_membros).
export async function juntarMembros(groupId: string, manter: string, juntar: string[]) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("juntar_membros", {
    p_group: groupId,
    p_manter: manter,
    p_juntar: juntar,
  });
  if (error) {
    return { error: `Não consegui juntar os cadastros. Nada foi alterado. (${error.message})` };
  }
  const res = data as { ok?: boolean; error?: string; juntados?: number };
  if (res?.error) return { error: res.error };
  revalidatePath(`/app/groups/${groupId}/members`);
  return { ok: true, juntados: res?.juntados ?? 0 };
}

// "Não é a mesma pessoa": o par sai da lista de nomes parecidos para sempre.
export async function marcarDiferentes(groupId: string, a: string, b: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("membros_marcar_diferentes", {
    p_group: groupId,
    p_a: a,
    p_b: b,
  });
  if (error) return { error: `Não consegui guardar. Tente de novo. (${error.message})` };
  const res = data as { ok?: boolean; error?: string };
  if (res?.error) return { error: res.error };
  revalidatePath(`/app/groups/${groupId}/members`);
  return { ok: true };
}
