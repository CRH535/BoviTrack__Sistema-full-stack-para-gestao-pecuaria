import axios from "axios";

const API_URL = (import.meta.env?.VITE_API_URL || "http://localhost:3000").replace(/\/+$/, "");
const CHAVES_AUTH_LEGADAS = ["bovitrack_token", "bovitrack_usuario", "agrocontrol_token", "agrocontrol_usuario"];

for (const chave of CHAVES_AUTH_LEGADAS) {
  try { localStorage.removeItem(chave); } catch { /* Armazenamento pode estar bloqueado. */ }
}

const api = axios.create({ baseURL: API_URL, allowAbsoluteUrls: false, timeout: 15000 });
let tokenAcesso = null;
let geracaoSessao = 0;
let usuarioSessaoId = null;
let marcadorSessao = Symbol();

// Apenas para descartar decisões de outra sessão na interface. A autorização é da API.
function idSessao(token) {
  try {
    const parte = token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    return JSON.parse(atob(parte)).session_id;
  } catch {
    return null;
  }
}

export function sessaoDaTentativa() {
  return marcadorSessao;
}

export function definirSessaoAcesso(sessao) {
  const usuarioId = sessao?.user.id ?? null;
  const novoToken = sessao?.access_token ?? null;
  if (novoToken !== tokenAcesso || usuarioId !== usuarioSessaoId) {
    const id = novoToken && idSessao(novoToken);
    if (!id || usuarioId !== usuarioSessaoId || id !== idSessao(tokenAcesso)) marcadorSessao = Symbol();
  }
  if (usuarioId !== usuarioSessaoId) geracaoSessao += 1;
  usuarioSessaoId = usuarioId;
  tokenAcesso = novoToken;
}

api.interceptors.request.use((config) => {
  config.geracaoSessao = geracaoSessao;
  if (tokenAcesso) config.headers.Authorization = `Bearer ${tokenAcesso}`;
  return config;
}, undefined, { synchronous: true });

api.interceptors.response.use(
  (response) => {
    if (response.config.geracaoSessao !== geracaoSessao) throw new axios.CanceledError("Resposta de sessão anterior");
    return response;
  },
  (erro) => {
    if (erro.config && erro.config.geracaoSessao !== geracaoSessao) {
      throw new axios.CanceledError("Resposta de sessão anterior");
    }
    throw erro;
  },
);

// Mantém as telas compatíveis com paginação server-side: cada resposta do
// backend permanece limitada e este helper reúne as páginas necessárias.
api.getAll = async function getAll(url, config = {}) {
  const geracao = geracaoSessao;
  const acumulado = [];
  let pagina = 1;
  let ultimaResposta;
  do {
    if (geracao !== geracaoSessao) throw new axios.CanceledError("A conta mudou durante a paginação");
    ultimaResposta = await api.get(url, { ...config, params: { ...config.params, page: pagina, limit: 100 } });
    if (geracao !== geracaoSessao) throw new axios.CanceledError("A conta mudou durante a paginação");
    const itens = Array.isArray(ultimaResposta.data) ? ultimaResposta.data : [];
    acumulado.push(...itens);
    pagina += 1;
  } while (ultimaResposta.headers["x-has-more"] === "true" && pagina <= 100);
  if (geracao !== geracaoSessao) throw new axios.CanceledError("A conta mudou durante a paginação");
  if (ultimaResposta.headers["x-has-more"] === "true") {
    throw new Error("Há mais de 10.000 registros. Refine os filtros para carregar a lista completa.");
  }
  return { ...ultimaResposta, data: acumulado };
};

api.getAllNested = async function getAllNested(url, campo, config = {}) {
  const geracao = geracaoSessao;
  let pagina = 1;
  let respostaCombinada;
  const itens = [];
  do {
    if (geracao !== geracaoSessao) throw new axios.CanceledError("A conta mudou durante a paginação");
    const resposta = await api.get(url, { ...config, params: { ...config.params, page: pagina, limit: 100 } });
    if (geracao !== geracaoSessao) throw new axios.CanceledError("A conta mudou durante a paginação");
    if (!respostaCombinada) respostaCombinada = { ...resposta, data: { ...resposta.data } };
    itens.push(...(Array.isArray(resposta.data?.[campo]) ? resposta.data[campo] : []));
    pagina += 1;
    if (resposta.headers["x-has-more"] !== "true") break;
    if (pagina > 100) throw new Error("Há mais de 10.000 registros. Refine os filtros para carregar o histórico completo.");
  } while (pagina <= 100);
  if (geracao !== geracaoSessao) throw new axios.CanceledError("A conta mudou durante a paginação");
  respostaCombinada.data[campo] = itens;
  return respostaCombinada;
};

export default api;
