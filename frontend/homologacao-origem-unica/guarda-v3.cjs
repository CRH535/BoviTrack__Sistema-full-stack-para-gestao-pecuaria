const { createHash, X509Certificate } = require('node:crypto');

const REF = 'jzbicpogafkoimjnhlrt';
const SUPABASE = `https://${REF}.supabase.co`;
const PROJETO = 'prj_zymSeKZ3qH06rcUcjT2rTcFxh2Vm';
const BRANCH = 'hml/origem-unica';

function exigir(ok, codigo) {
  if (!ok) throw new Error(`HML_${codigo}`);
}

function urlOuNulo(valor) {
  try { return new URL(valor); } catch { return null; }
}

function caValida(base64) {
  if (!base64 || base64.length > 16384 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return false;
  try {
    const bytes = Buffer.from(base64, 'base64');
    if (createHash('sha256').update(bytes).digest('hex') !== '700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7') return false;
    const pem = bytes.toString('ascii');
    return /^\s*-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/.test(pem) && new X509Certificate(pem).ca;
  } catch { return false; }
}

function validarAmbiente(env, alvo) {
  exigir(alvo?.publicar === true, 'ARTEFATO_SINTETICO');
  exigir(alvo.projetoVercel === PROJETO && alvo.branch === BRANCH && alvo.urlSupabase === SUPABASE, 'ALVO_ARTEFATO');
  exigir(env.VERCEL === '1' && env.VERCEL_ENV === 'preview' && env.VERCEL_TARGET_ENV === 'preview' &&
    env.NODE_ENV === 'production' && /^dpl_[A-Za-z0-9]+$/.test(env.VERCEL_DEPLOYMENT_ID ?? ''), 'AMBIENTE');
  exigir(env.VERCEL_PROJECT_ID === PROJETO && env.VERCEL_GIT_COMMIT_REF === BRANCH, 'PROJETO_BRANCH');

  const host = env.VERCEL_BRANCH_URL;
  const hostEsperado = 'bovitrack-git-hml-origem-unica-crh535.vercel.app';
  const producao = env.VERCEL_PROJECT_PRODUCTION_URL;
  const frontend = env.FRONTEND_URL;
  const falhasOrigem = [
    [!host, 'BRANCH_URL_AUSENTE'],
    [Boolean(host) && host !== hostEsperado, 'BRANCH_URL_DIVERGENTE'],
    [!producao, 'PRODUCTION_URL_AUSENTE'],
    [Boolean(host) && (host === 'bovitrack-xi.vercel.app' || host === producao), 'HOST_DE_PRODUCAO'],
    [!frontend, 'FRONTEND_URL_AUSENTE'],
    [Boolean(host && frontend) && frontend !== `https://${host}`, 'FRONTEND_URL_DIVERGENTE'],
    [env.CORS_ALLOW_LOCALHOST !== 'false', 'CORS_LOCALHOST_CONFIGURACAO'],
  ].filter(([falhou]) => falhou).map(([, codigo]) => codigo);
  exigir(falhasOrigem.length === 0, `ORIGEM:${falhasOrigem.join(',')}`);

  exigir(env.SUPABASE_URL === SUPABASE && /^sb_publishable_[A-Za-z0-9_-]+$/.test(env.SUPABASE_PUBLISHABLE_KEY ?? '') &&
    env.SUPABASE_PUBLISHABLE_KEY !== 'sb_publishable_BOVITRACK_HML_SINTETICA' &&
    createHash('sha256').update(env.SUPABASE_PUBLISHABLE_KEY).digest('hex') === alvo.sha256ChavePublicavel &&
    /^sb_secret_[A-Za-z0-9_-]+$/.test(env.SUPABASE_SECRET_KEY ?? ''), 'SUPABASE');

  const pooler = env.BOVITRACK_HML_POOLER_HOST;
  const banco = urlOuNulo(env.DATABASE_URL);
  exigir(pooler === 'aws-1-us-east-2.pooler.supabase.com' && banco?.protocol === 'postgresql:' &&
    banco.hostname === pooler && banco.port === '5432' && banco.pathname === '/postgres' && Boolean(banco.password) &&
    banco.username === `bovitrack_hml_runtime.${REF}` && !/[?#]/.test(env.DATABASE_URL), 'BANCO');
  exigir(env.DB_SSL === 'verify-full' && caValida(env.DB_SSL_CA_BASE64) && !env.DB_SSL_CA_PATH &&
    !env.NODE_TLS_REJECT_UNAUTHORIZED && !env.PGSSLMODE && !env.PGSSLROOTCERT && !env.PGSERVICE &&
    !env.DATABASE_AUTH_URL && !env.DB_RLS_CONTEXT_KEY, 'TLS');

  const confirmacao = env.CONFIRMACAO_IMPORTACAO_CHAVE;
  const evento = env.CONFIRMACAO_EVENTO_CHAVE;
  exigir(/^[a-f0-9]{64}$/.test(confirmacao ?? '') && /^[a-f0-9]{64}$/.test(evento ?? '') && confirmacao !== evento, 'CONFIRMACAO');
  exigir(!env.JSON_BODY_LIMIT || env.JSON_BODY_LIMIT === '100kb', 'LIMITE_JSON');
}

function criarEntradaApi(express, api) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    if (/^\/api(?:\/|\?|$)/.test(req.url)) return next();
    return res.status(404).json({ mensagem: 'Rota não encontrada' });
  });
  app.use('/api', api);
  return app;
}

module.exports = { validarAmbiente, criarEntradaApi };
