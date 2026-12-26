// Loads a .ts/.tsx file for a plain-Node test: transpiles it, resolves extensionless relative imports and @ojt/shared.
// mocks: keyed by import specifier or absolute file path. opts.jsx: transpile JSX. opts.globals: run in a fresh vm
// context with these globals (e.g. a sandboxed process.env) instead of this realm. opts.strict: an unmocked package
// import throws instead of loading the real package. '@/...' resolves to apps/web/...; 'server-only' is a no-op.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.join(__dirname, '..');

function resolveFile(target) {
  if (path.extname(target) && fs.existsSync(target)) return target;
  for (const candidate of [`${target}.ts`, `${target}.tsx`, path.join(target, 'index.ts')]) if (fs.existsSync(candidate)) return candidate;
  return target;
}

function loadTs(file, mocks = {}, opts = {}) {
  const cache = opts.cache || (opts.cache = new Map());
  file = resolveFile(path.resolve(root, file));
  if (Object.hasOwn(mocks, file)) return mocks[file];
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} };
  cache.set(file, module);
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, ...(opts.jsx ? { jsx: ts.JsxEmit.ReactJSX } : {}) },
    fileName: file,
  }).outputText;
  const resolve = spec => {
    if (Object.hasOwn(mocks, spec)) return mocks[spec];
    if (spec === '@ojt/shared') return loadTs(path.join(root, 'shared', 'index.ts'), mocks, opts);
    if (spec.startsWith('.')) return loadTs(path.resolve(path.dirname(file), spec), mocks, opts);
    if (spec.startsWith('@/')) return loadTs(path.join(root, 'apps/web', spec.slice(2)), mocks, opts);
    if (spec === 'server-only') return {};
    if (opts.strict) throw new Error(`unmocked import ${spec}`);
    // pdf-lib and other packages live in the web app's node_modules.
    return require(require.resolve(spec, { paths: [path.join(root, 'apps/web'), root] }));
  };
  if (opts.globals) vm.runInNewContext(js, { console, ...opts.globals, exports: module.exports, require: resolve, module }, { filename: file });
  else new Function('exports', 'require', 'module', js)(module.exports, resolve, module);
  return module.exports;
}

module.exports = { loadTs, loadShared: name => loadTs(path.join(root, 'shared', `${name}.ts`)) };
