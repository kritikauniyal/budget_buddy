import { readFileSync, writeFileSync } from 'node:fs';

const t = JSON.parse(readFileSync(new URL('../tokens/tokens.json', import.meta.url), 'utf8'));
const lines = (mode) => Object.entries(t.color).map(([k, v]) => `  --fm-${k}: ${v[mode]};`).join('\n');
const type = Object.entries(t.type)
  .map(([k, v]) => [
    `  --text-${k}: ${v.size / 16}rem;`,
    `  --text-${k}--line-height: ${v.line / 16}rem;`,
    `  --text-${k}--letter-spacing: ${v.tracking}em;`,
    `  --text-${k}--font-weight: ${v.weight};`,
  ].join('\n'))
  .join('\n');

const css = `:root {
  color-scheme: light;
${lines('light')}
}

[data-theme='dark'] {
  color-scheme: dark;
${lines('dark')}
}

@theme inline {
${Object.keys(t.color).map((k) => `  --color-${k}: var(--fm-${k});`).join('\n')}
}

@theme {
  --font-sans: 'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif;
${type}
${Object.entries(t.radius).map(([k, v]) => `  --radius-${k}: ${v / 16}rem;`).join('\n')}
  --ease-out: ${t.ease};
  --duration-fast: ${t.motion.fast.ms}ms;
  --duration-base: ${t.motion.base.ms}ms;
  --duration-sheet: ${t.motion.sheet.ms}ms;
}
`;
writeFileSync(new URL('../src/styles/tokens.css', import.meta.url), css);
