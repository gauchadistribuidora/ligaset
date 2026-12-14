"use client";

import { useState } from "react";

// Copia o mural por edição pronto para colar no grupo do WhatsApp.
export default function CopiarCampeoes({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function copiar() {
    setErro(null);
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      setErro("Não consegui copiar. Use o botão do WhatsApp ao lado.");
    }
  }

  return (
    <div className="space-y-1">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={copiar} className="btn-ghost !py-2 text-sm">
          {copiado ? "Copiado! ✓" : "📋 Copiar"}
        </button>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(texto)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-primary !py-2 text-center text-sm"
        >
          Mandar no WhatsApp
        </a>
      </div>
      {erro && <p className="text-xs text-rose-500">{erro}</p>}
    </div>
  );
}
