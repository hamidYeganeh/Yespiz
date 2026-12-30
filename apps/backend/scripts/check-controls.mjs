// Check the shipping React surfaces. The template's demo routes are outside features/.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import ts from 'typescript';

const repo = resolve(import.meta.dirname, '../../..');
const roots = [
  'apps/application/src',
  'apps/frontend/src/features',
  'apps/yesride/src',
  'packages/ui/src/ride-kit.tsx',
];
const nativeControls = new Set([
  'button',
  'a',
  'input',
  'select',
  'textarea',
  'form',
]);
const report = {};
const errors = [];
for (const root of roots) {
  const base = resolve(repo, root);
  const paths = base.endsWith('.tsx')
    ? [base]
    : readdirSync(base, { recursive: true })
        .filter((p) => p.endsWith('.tsx'))
        .map((p) => resolve(base, p));
  let imports = 0;
  let controls = 0;
  const dialogs = [];
  for (const path of paths) {
    const file = ts.createSourceFile(
      path,
      readFileSync(path, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const names = new Set();
    for (const node of file.statements) {
      if (!ts.isImportDeclaration(node)) continue;
      const specifier = node.moduleSpecifier.text;
      if (specifier.startsWith('@/components/ui/') && root.includes('frontend'))
        errors.push(relative(repo, path) + ' imports ' + specifier);
      if (specifier !== '@heroui/react') continue;
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings))
        for (const binding of bindings.elements) names.add(binding.name.text);
    }
    if (names.size) imports++;
    function inspect(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(file);
        if (nativeControls.has(tag))
          errors.push(
            relative(repo, path) +
              ':' +
              (file.getLineAndCharacterOfPosition(node.getStart(file)).line +
                1) +
              ' <' +
              tag +
              '>',
          );
        if (tag === 'dialog') dialogs.push(relative(repo, path));
        if (names.has(tag.split('.')[0])) controls++;
      }
      ts.forEachChild(node, inspect);
    }
    inspect(file);
  }
  report[root] = {
    files: paths.length,
    filesImportingHeroUI: imports,
    directHeroUIElements: controls,
    nativeDialogHosts: dialogs,
  };
}
console.log(JSON.stringify({ report, errors }, null, 2));
if (errors.length) process.exitCode = 1;
