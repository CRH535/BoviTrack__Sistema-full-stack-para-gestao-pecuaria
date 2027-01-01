const { spawnSync } = require("node:child_process");
const path = require("node:path");

module.exports = function executarCasoBackend(caso) {
  const raiz = path.resolve(__dirname, "../../..");
  const resultado = spawnSync(process.execPath, ["scripts/test-isolated.cjs", "case", caso], {
    cwd: raiz, stdio: "inherit",
  });
  if (resultado.error) throw resultado.error;
  process.exitCode = resultado.status ?? 1;
};
