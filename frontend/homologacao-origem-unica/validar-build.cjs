const { createHash } = require('node:crypto');
const alvo = require('./alvo-v3.json');

function falhar(codigo) {
  throw new Error(`HML_BUILD_${codigo}`);
}

function validarBuild(env = process.env, target = alvo) {
  if (env.VERCEL !== '1' || env.VERCEL_ENV !== 'preview' || env.VERCEL_TARGET_ENV !== 'preview') {
    falhar('AMBIENTE');
  }
  if (env.VERCEL_PROJECT_ID !== target.projetoVercel || env.VERCEL_GIT_COMMIT_REF !== target.branch) {
    falhar('PROJETO_BRANCH');
  }
  if (target.publicar !== true || target.urlSupabase !== 'https://jzbicpogafkoimjnhlrt.supabase.co') {
    falhar('ALVO');
  }
  if (env.SUPABASE_URL !== target.urlSupabase ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.SUPABASE_PUBLISHABLE_KEY ?? '') ||
    env.SUPABASE_PUBLISHABLE_KEY === 'sb_publishable_BOVITRACK_HML_SINTETICA' ||
    createHash('sha256').update(env.SUPABASE_PUBLISHABLE_KEY).digest('hex') !== target.sha256ChavePublicavel) {
    falhar('CONFIGURACAO_PUBLICA');
  }
}

module.exports = { validarBuild };

if (require.main === module) validarBuild();
