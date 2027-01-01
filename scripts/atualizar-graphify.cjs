// Manutenção local do mapa; não executa aplicação, SQL ou acesso a serviços.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const git = (...args) => cp.execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const digest = p => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, p))).digest('hex');
const run = (...args) => {
  const result = cp.spawnSync('graphify', args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error('Graphify falhou: ' + args.join(' '));
};
const tracked = git('ls-files', '-z').split('\0').filter(Boolean);
const untracked = git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean);
const sources = [...new Set([...tracked, ...untracked])].filter(p => !p.startsWith('graphify-out/') && fs.existsSync(path.join(root, p)));
const before = Object.fromEntries(sources.map(p => [p, digest(p)]));
const originals = ['graph.json', 'manifest.json', 'GRAPH_REPORT.md', 'graph.html', '.graphify_labels.json', '.graphify_labels.json.sig'];
const backup = path.join(root, 'outputs', 'graphify-' + new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(backup, { recursive: true });
for (const p of originals) if (fs.existsSync(path.join(root, 'graphify-out', p))) fs.copyFileSync(path.join(root, 'graphify-out', p), path.join(backup, p));
console.log('Backup local: ' + path.relative(root, backup));
run('update', '.');
let g = JSON.parse(read('graphify-out/graph.json'));
const fixes = [];
// O extrator encontra import() dentro de uma string enviada a node -e. Nesse
// teste o cwd é a raiz, não scripts/. Não alteramos o teste para contornar isso.
const wrong = g.nodes.find(n => n.source_file === 'scripts/frontend/playwright.config.js');
if (wrong) {
  const test = read('scripts/test-isolation.cjs');
  if (!test.includes('cwd: root') || !test.includes("await import('./frontend/playwright.config.js')")) throw Error('Rever a correção de caminho: o teste mudou.');
  const correct = g.nodes.find(n => n.source_file === 'frontend/playwright.config.js' && n.source_location === 'L1');
  if (!correct) throw Error('Não foi encontrado o nó de arquivo da configuração Playwright.');
  for (const e of g.links) {
    if (e.source === wrong.id) e.source = correct.id;
    if (e.target === wrong.id) e.target = correct.id;
  }
  g.nodes = g.nodes.filter(n => n.id !== wrong.id);
  fixes.push('Import em node -e resolvido contra o cwd raiz: frontend/playwright.config.js.');
}
// Descrições semânticas decorativas herdadas de assets antigos não são relações
// de código. Preserve-as no backup e substitua apenas a identidade confirmada.
const obsoleteVisual = new Set(g.nodes.filter(n => n._origin === 'semantic' && ['frontend/public/favicon.svg', 'frontend/src/assets/bovitrack-login-hero.png'].includes(n.source_file)).map(n => n.id));
if (obsoleteVisual.size) {
  g.nodes = g.nodes.filter(n => !obsoleteVisual.has(n.id));
  g.links = g.links.filter(e => !obsoleteVisual.has(e.source) && !obsoleteVisual.has(e.target));
  fixes.push(obsoleteVisual.size + ' descrições visuais herdadas retiradas; assets preservados.');
}
if (!g.nodes.some(n => n.id === 'bovitrack_favicon_atual')) g.nodes.push({ id: 'bovitrack_favicon_atual', label: 'Favicon BoviTrack — cabeça bovina', source_file: 'frontend/public/favicon.svg', source_location: 'L1', file_type: 'asset', _origin: 'project_review', confidence: 'EXTRACTED', review_note: 'Identidade atual conferida no SVG e referenciada por frontend/index.html.' });
const sourceSet = new Set(sources);
const externalPackages = new Set(['frontend/package.json', 'backend/package.json'].flatMap(file => {
  const { dependencies, devDependencies } = JSON.parse(read(file));
  return Object.keys({ ...dependencies, ...devDependencies });
}));
const isExternalPackage = node => node.file_type === 'code' && externalPackages.has(node.source_file);
for (const node of g.nodes) {
  const file = node.source_file;
  if (node.file_type === 'code' && file?.startsWith('/src/') && sourceSet.has(`frontend${file}`)) {
    node.source_file = `frontend${file}`;
    fixes.push(`Import absoluto do Vite resolvido na raiz do frontend: ${node.source_file}.`);
  }
}
const dependencyMap = new Map();
function resolveImport(p, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(p), spec));
  return [base, ...['.js', '.jsx', '.cjs', '.json', '/index.js', '/index.jsx'].map(ext => base + ext)].find(p => sourceSet.has(p));
}
function reachable(entry) {
  const seen = new Set(), queue = [entry];
  while (queue.length) {
    const p = queue.pop();
    if (seen.has(p) || !sourceSet.has(p)) continue;
    seen.add(p);
    if (!/\.(js|jsx|cjs)$/.test(p)) continue;
    const deps = [...read(p).matchAll(/(?:\bfrom\s*|\brequire\(\s*|\bimport\(\s*|\bimport\s*)["']([^"']+)["']/g)].map(m => resolveImport(p, m[1])).filter(Boolean);
    dependencyMap.set(p, deps);
    queue.push(...deps);
  }
  return seen;
}
const front = reachable('frontend/src/main.jsx');
const back = reachable('backend/app.js');
const legacy = new Set(['backend/routes/authRoutes.js', 'backend/routes/verificacaoEmailRoutes.js', 'frontend/src/pages/VerificarEmail.jsx']);
for (const p of legacy) if (front.has(p) || back.has(p)) throw Error('Um arquivo marcado como legado voltou ao runtime: ' + p);
function usage(p) {
  if (front.has(p)) return 'frontend_ativo';
  if (back.has(p)) return 'backend_ativo';
  if (legacy.has(p)) return 'legado_fora_do_runtime_principal';
  if (/\/rollback\//.test(p)) return 'sql_rollback_manual';
  if (['backend/database/supabase/recriar-bovitrack-auth.sql', 'backend/database/supabase/conectar-api-auth.sql'].includes(p)) return 'sql_instalacao_supabase_auth';
  if (/\.sql$/.test(p)) return 'sql_migracao_ou_historico';
  if (/(^|\/)tests\//.test(p) || /playwright.*config/.test(p)) return 'teste';
  if (/^(scripts\/|backend\/scripts\/|release\/)/.test(p)) return 'operacional';
  if (/\.md$/.test(p)) return 'documentacao';
  return 'fora_dos_entrypoints_mapeados';
}
for (const n of g.nodes) {
  n.usage_status = isExternalPackage(n) ? 'dependencia_npm_externa' : usage(n.source_file || '');
  if (n.source_file === 'backend/database/contextoRls.js' && n.label === 'comAtor()') n.usage_status = 'compatibilidade_legada';
}
fs.writeFileSync(path.join(root, 'graphify-out/graph.json'), JSON.stringify(g, null, 2) + '\n');
if (g.nodes.length > 5000) console.log('Aviso: grafo acima de 5.000 nós; a visualização pode ser agregada por comunidades.');
// Rótulos por hubs ou rótulos anteriores compatíveis, sem chamar LLM.
run('cluster-only', '.');
g = JSON.parse(read('graphify-out/graph.json'));
const ids = new Set(g.nodes.map(n => n.id));
const graphFiles = new Set(g.nodes.map(n => n.source_file));
const sql = sources.filter(p => p.endsWith('.sql'));
const code = sources.filter(p => /^(frontend\/src|backend|scripts)\//.test(p) && /\.(js|jsx|cjs)$/.test(p));
const missing = g.nodes.filter(n => n.source_file && !isExternalPackage(n) && !fs.existsSync(path.join(root, n.source_file)));
const broken = g.links.filter(e => !ids.has(e.source) || !ids.has(e.target));
const sqlMissing = sql.filter(p => !graphFiles.has(p));
const codeMissing = code.filter(p => !graphFiles.has(p));
if (missing.length || broken.length || sqlMissing.length || codeMissing.length) throw Error(JSON.stringify({ missing, broken, sqlMissing, codeMissing }));
const after = Object.fromEntries(sources.map(p => [p, digest(p)]));
if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('Um arquivo externo ao grafo mudou durante a execução.');
const counts = g.nodes.reduce((a, n) => (a[n.usage_status || 'sem_classificacao'] = (a[n.usage_status || 'sem_classificacao'] || 0) + 1, a), {});
if (counts.sem_classificacao) throw Error('A classificação não foi preservada na exportação.');
const sha = git('rev-parse', 'HEAD');
const report = { generated_at: new Date().toISOString(), branch: git('branch', '--show-current'), base_commit: sha, dirty_sources: git('status', '--porcelain=v1', '--untracked-files=all').split('\n').filter(line => line && !line.slice(3).startsWith('graphify-out/')), nodes: g.nodes.length, edges: g.links.length, sql_total: sql.length, sql_covered: sql.length - sqlMissing.length, code_total: code.length, code_covered: code.length - codeMissing.length, missing_source_paths: missing.length, broken_edges: broken.length, usage_counts: counts, fixes, preserved_source_files: sources.length, source_sha256: after, backup: path.relative(root, backup).replace(/\\/g, '/') };
fs.writeFileSync(path.join(root, 'graphify-out/project-audit.json'), JSON.stringify(report, null, 2) + '\n');
const summary = `# Estado do mapa do BoviTrack\n\nBase: ${sha}; branch ${report.branch}. Atualizado em ${report.generated_at}. Há alterações locais descritas em project-audit.json; o SHA é a base, não um commit dessas alterações.\n\n## Cobertura verificada\n\n- ${report.nodes} nós e ${report.edges} relações.\n- ${report.code_covered}/${report.code_total} arquivos JavaScript/React cobertos.\n- ${report.sql_covered}/${report.sql_total} arquivos SQL cobertos.\n- ${missing.length} caminhos de origem ausentes; ${broken.length} arestas quebradas.\n\n## Correções\n\n${fixes.map(f => '- ' + f).join('\n') || '- Correções anteriores preservadas.'}\n\n## Classificação de uso\n\n${Object.entries(counts).map(([k,v]) => '- ' + k + ': ' + v + ' nós.').join('\n')}\n\nfrontend_ativo e backend_ativo indicam alcance estático a partir de frontend/src/main.jsx e backend/app.js por imports relativos. Isso não prova execução em produção. fora_dos_entrypoints_mapeados não significa código morto. comAtor permanece como compatibilidade legada, inclusive para testes. SQL de instalação, migrations e rollback são caminhos diferentes: não executar todos em sequência.\n\n## Limites\n\nA cobertura SQL confirma extração estática e presença das fontes; não prova extração de toda regra, grant, política ou corpo PL/pgSQL. Relações INFERRED continuam sendo hipóteses. Nenhum banco foi consultado ou alterado.\n\n## Atualização reproduzível\n\nExecute na raiz: node scripts/atualizar-graphify.cjs. Exige Graphify e tree-sitter-sql no ambiente da ferramenta. O comando mantém backup local e não altera a aplicação. Após sua conclusão, atualize o vault separadamente.\n`;
fs.writeFileSync(path.join(root, 'graphify-out/ESTADO_DO_PROJETO.md'), summary);
fs.appendFileSync(path.join(root, 'graphify-out/GRAPH_REPORT.md'), '\n## Estado do projeto e cobertura\n\nConsulte [ESTADO_DO_PROJETO.md](ESTADO_DO_PROJETO.md) para cobertura, classificações, correções e limites.\n');
// O exportador Python usa CRLF no Windows; mantenha o relatório sem espaços finais.
fs.writeFileSync(path.join(root, 'graphify-out/GRAPH_REPORT.md'), read('graphify-out/GRAPH_REPORT.md').replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, ''));
console.log(JSON.stringify({ ...report, source_sha256: undefined }, null, 2));
