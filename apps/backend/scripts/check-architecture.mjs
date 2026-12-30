// Validate source boundaries independently from the bundler. Features may call
// other domains, but application projects must interact via their public API.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

const apps = resolve(import.meta.dirname, '../..');
const failures = [];
const files = (root) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(
      (e) =>
        e.isFile() && /\.tsx?$/.test(e.name) && !/\.(spec|d)\.ts$/.test(e.name),
    )
    .map((e) => join(e.parentPath, e.name));
const normalize = (path) => path.split(sep).join('/');
const within = (base, target) => !relative(base, target).startsWith('..');
function verifyModules(root) {
  const app = readFileSync(join(root, 'app.module.ts'), 'utf8');
  for (const dir of readdirSync(join(root, 'features'))) {
    const file = 'features/' + dir + '/' + dir + '.module';
    if (
      !existsSync(join(root, file + '.ts')) ||
      !app.includes('./' + file + '.js')
    )
      failures.push('Missing feature registration for ' + dir);
  }
}
for (const app of ['backend', 'application', 'frontend', 'yesride']) {
  const root = join(apps, app, 'src');
  if (app === 'backend') verifyModules(root);
  const production = files(root);
  const domains = new Set();
  for (const file of production) {
    const path = normalize(relative(root, file));
    if (path.startsWith('features/')) domains.add(path.split('/')[1]);
    if (
      app === 'backend' &&
      path.includes('/') &&
      !path.startsWith('features/')
    )
      failures.push('Backend source outside a registered feature: ' + path);
    const src = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
    );
    function inspect(n) {
      let ref;
      if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n))
        ref = n.moduleSpecifier;
      else if (
        ts.isCallExpression(n) &&
        n.expression.kind === ts.SyntaxKind.ImportKeyword
      )
        ref = n.arguments[0];
      if (ref && ts.isStringLiteralLike(ref)) {
        const key = ref.text;
        const dest = key.startsWith('@/')
          ? resolve(root, key.slice(2))
          : key.startsWith('.')
            ? resolve(dirname(file), key)
            : null;
        if (dest) {
          const to = normalize(relative(root, dest));
          if (within(apps, dest) && !within(join(apps, app), dest))
            failures.push(
              app + '/' + path + ' reaches inside another application: ' + key,
            );
          if (
            path.startsWith('features/') &&
            (/^app\/.*(page|route|layout)$/.test(to) ||
              /^(app\.module|main|bootstrap)\.js$/.test(to))
          )
            failures.push(
              app + '/' + path + ' imports an application entry point: ' + key,
            );
        }
      }
      ts.forEachChild(n, inspect);
    }
    inspect(src);
  }
  console.log(
    app,
    production.length,
    'production source files;',
    domains.size,
    'features',
  );
}
if (failures.length) {
  console.error([...new Set(failures)].join('\n'));
  process.exitCode = 1;
}
