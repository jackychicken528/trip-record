import { readFile } from 'node:fs/promises';

// Substitute Vite's compile-time environment while running the real adapter in
// Node. Its storage and network implementation is otherwise left intact.
export async function loadLocalDb(env = {}) {
  const file = new URL('../src/api/localDb.js', import.meta.url);
  let source = await readFile(file, 'utf8');
  source = source.replaceAll('import.meta.env', `(${JSON.stringify(env)})`);
  source = source.replace(/from '(\.\.?\/[^']+)'/g, (_, specifier) => {
    const target = new URL(specifier.endsWith('.js') ? specifier : `${specifier}.js`, file);
    return `from '${target.href}'`;
  });
  source = source.replace(/import\('(\.\.?\/[^']+)'\)/g, (_, specifier) => `import('${new URL(specifier, file).href}')`);
  return (await import(`data:text/javascript;base64,${Buffer.from(source + `\n// ${crypto.randomUUID()}`).toString('base64')}`)).default;
}
