"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

async function souAdmin(supabase: any, groupId: string) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: eu } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", user.id)
    .maybeSingle();

  return ["owner", "admin"].includes(eu?.role ?? "") ? user : null;
}

// Lê o formulário do mural (cadastrar e editar usam o mesmo). O campeão pode
// ser membro do grupo (vira link para o perfil) ou um nome escrito à mão, de
// quem jogou antes do app existir.
function lerCampeao(formData: FormData) {
  const texto = (chave: string) =>
    String(formData.get(chave) || "").trim() || null;
  const membro = (chave: string) => {
    const v = String(formData.get(chave) || "").trim();
    return v && v !== "__livre__" ? v : null;
  };

  const titulo = texto("titulo");
  if (!titulo) return { error: "Diga qual foi o torneio." } as const;

  const edicaoTxt = texto("edicao");
  const edicao = edicaoTxt ? Number(edicaoTxt.replace(/\D/g, "")) : null;
  if (edicaoTxt && (!edicao || edicao < 1 || edicao > 999)) {
    return { error: "A edição é um número, por exemplo 8 para o 8º torneio." } as const;
  }

  const member1_id = membro("member1_id");
  const nome1 = member1_id ? null : texto("nome1");
  if (!member1_id && !nome1) {
    return { error: "Diga quem foi o campeão." } as const;
  }

  const member2_id = membro("member2_id");
  const nome2 = member2_id ? null : texto("nome2");

  return {
    dados: {
      titulo,
      edicao,
      event_date: texto("event_date"),
      categoria: texto("categoria"),
      member1_id,
      nome1,
      member2_id,
      nome2,
      observacao: texto("observacao"),
    },
  } as const;
}

export async function adicionarCampeao(groupId: string, formData: FormData) {
  const supabase = await createClient();
  const user = await souAdmin(supabase, groupId);
  if (!user) {
    return { error: "Só o dono ou um administrador pode mexer no mural." };
  }

  const lido = lerCampeao(formData);
  if ("error" in lido) return { error: lido.error };

  const { error } = await supabase.from("champions").insert({
    group_id: groupId,
    ...lido.dados,
    created_by: user.id,
  });
  if (error) return { error: `Não consegui salvar. Tente de novo. (${error.message})` };

  revalidatePath(`/app/groups/${groupId}/campeoes`);
  return { ok: true };
}

export async function editarCampeao(
  groupId: string,
  id: string,
  formData: FormData
) {
  const supabase = await createClient();
  const user = await souAdmin(supabase, groupId);
  if (!user) {
    return { error: "Só o dono ou um administrador pode mexer no mural." };
  }

  const lido = lerCampeao(formData);
  if ("error" in lido) return { error: lido.error };

  const { data, error } = await supabase
    .from("champions")
    .update(lido.dados)
    .eq("id", id)
    .eq("group_id", groupId)
    .select("id");
  if (error) return { error: `Não consegui salvar. Tente de novo. (${error.message})` };
  if (!data?.length) {
    return { error: "Esse título não existe mais. Atualize a página." };
  }

  revalidatePath(`/app/groups/${groupId}/campeoes`);
  return { ok: true };
}

export async function excluirCampeao(groupId: string, id: string) {
  const supabase = await createClient();
  const user = await souAdmin(supabase, groupId);
  if (!user) {
    return { error: "Só o dono ou um administrador pode mexer no mural." };
  }

  const { error } = await supabase
    .from("champions")
    .delete()
    .eq("id", id)
    .eq("group_id", groupId);
  if (error) return { error: error.message };

  revalidatePath(`/app/groups/${groupId}/campeoes`);
  return { ok: true };
}
