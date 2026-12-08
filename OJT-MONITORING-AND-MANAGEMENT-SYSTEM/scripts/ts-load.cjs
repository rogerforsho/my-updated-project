// Loads a .ts file for a plain-Node test: transpiles it, resolves extensionless relative imports and @ojt/shared.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.join(__dirname, '..');

function loadTs(file, mocks = {}) {
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  const resolve = spec => {
    if (Object.hasOwn(mocks, spec)) return mocks[spec];
    if (spec === '@ojt/shared') return loadTs(path.join(root, 'shared', 'index.ts'), mocks);
    if (spec.startsWith('.')) {
      const target = path.resolve(path.dirname(file), spec);
      return loadTs(path.extname(target) ? target : `${target}.ts`, mocks);
    }
    // pdf-lib and other packages live in the web app's node_modules.
    return require(require.resolve(spec, { paths: [path.join(root, 'apps/web'), root] }));
  };
  new Function('exports', 'require', 'module', js)(module.exports, resolve, module);
  return module.exports;
}

module.exports = { loadTs, loadShared: name => loadTs(path.join(root, 'shared', `${name}.ts`)) };
