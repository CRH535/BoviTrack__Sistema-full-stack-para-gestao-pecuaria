function texto(valor) {
  return typeof valor === "string" ? valor.trim().slice(0, 120) : "";
}

export function nomeConta(conta) {
  const dados = conta.user_metadata;
  return texto(dados?.nome) || texto(dados?.full_name) || texto(dados?.name) || conta.email || "Conta BoviTrack";
}

export function nomeGooglePendente(conta) {
  const dados = conta?.user_metadata;
  const provedores = conta?.app_metadata;
  if (texto(dados?.nome) || !(provedores?.provider === "google" || provedores?.providers?.includes("google"))) return "";
  return texto(dados?.full_name) || texto(dados?.name);
}

export async function completarNome(auth, id, cancelado) {
  try {
    // A sessão local pode estar desatualizada em relação a uma edição em outra aba.
    const { data, error } = await auth.getUser();
    if (cancelado() || error || data.user?.id !== id) return;
    const nome = nomeGooglePendente(data.user);
    if (nome) await auth.updateUser({ data: { nome } });
  } catch {
    // A apresentação do nome não depende da gravação no perfil.
  }
}
