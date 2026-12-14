"use client";

import { useState } from "react";
import NovoCampeao, { type CampeaoInicial } from "@/components/NovoCampeao";

type Atleta = { id: string; name: string | null };

// Botão ✎ no cartão do campeão: abre o mesmo formulário do cadastro, já
// preenchido, logo abaixo do cartão.
export default function EditarCampeao({
  groupId,
  atletas,
  campeao,
}: {
  groupId: string;
  atletas: Atleta[];
  campeao: CampeaoInicial;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 ring-1 ring-slate-200"
      >
        ✎ Editar
      </button>
      {aberto && (
        <div className="basis-full pt-3">
          <NovoCampeao
            groupId={groupId}
            atletas={atletas}
            inicial={campeao}
            onFechar={() => setAberto(false)}
          />
        </div>
      )}
    </>
  );
}
