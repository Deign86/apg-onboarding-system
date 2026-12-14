import { Buffer } from 'buffer';
import { CertificateTemplates, type TemplateSource } from '../../../../certify/src/templates.ts';

// Certify's certificate designs (certify/certificate-templates), carried in the desktop app: each file is an asset of
// the build, fetched once when Certify starts. The templates are read from them as from the folder on the office
// computer (templates.ts › TemplateSource).

// The designs' template.json files come as text in the code; their artwork and fonts are fetched as files of the build.
const DESIGNS = import.meta.glob('../../../../certify/certificate-templates/*/template.json', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>;
const FILES = import.meta.glob('../../../../certify/certificate-templates/**/*.{jpg,jpeg,png,ttf,otf}', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const PREFIX = '../../../../certify/certificate-templates';
export const TEMPLATES_ROOT = '/certificate-templates';

export async function bundledTemplates(): Promise<CertificateTemplates> {
  const bytes = new Map<string, Buffer>();
  for (const [key, text] of Object.entries(DESIGNS)) bytes.set(TEMPLATES_ROOT + key.slice(PREFIX.length), Buffer.from(text, 'utf8'));
  await Promise.all(
    Object.entries(FILES).map(async ([key, url]) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Couldn't open the certificate design file ${key.slice(PREFIX.length)}.`);
      bytes.set(TEMPLATES_ROOT + key.slice(PREFIX.length), Buffer.from(await response.arrayBuffer()));
    }),
  );
  const source: TemplateSource = {
    folders: (root) => {
      const names = new Set<string>();
      for (const file of bytes.keys()) {
        if (!file.startsWith(`${root}/`)) continue;
        const parts = file.slice(root.length + 1).split('/');
        if (parts.length > 1) names.add(parts[0]);
      }
      return [...names].sort();
    },
    read: (file) => bytes.get(file) ?? null,
  };
  return CertificateTemplates.load(TEMPLATES_ROOT, source);
}
