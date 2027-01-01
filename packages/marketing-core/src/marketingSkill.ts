// The downloadable marketing skill (Admin → Marketing → Download skill): a zip that works in Claude (Skills) and
// ChatGPT (Skills → Upload). It is built on demand from the live brand kit, the playbook and the asset list, so it is
// never older than the moment it was downloaded. Nothing personal goes in it: the same rule as the kit.

import type { BrandKit } from './marketingBrain';
import { kitAsText } from './marketingBrain';
import type { Playbook } from './marketingPlaybook';
import { SKILL_TEMPLATE } from './marketingSkillSeed';
import { roleLabel, variantLabel } from './marketingAssets';

export const SKILL_MAX_DESCRIPTION = 1024;

const fill = (s: string, vars: Record<string, string>) => s.replace(/\{\{(\w+)\}\}/g, (_m, k) => vars[k] ?? '');
const plain = (s: string) => s.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();

export const skillSlug = (kit: BrandKit) => `${kit.app.id.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'app'}-marketing`;

/** The front matter description: under the limit, no angle brackets. */
export function skillDescription(kit: BrandKit): string {
  const d = `Plan and write ${plain(kit.app.name)} ads, promos and campaigns for any channel (social, digital, TV, radio, print, outdoor, email), including on-brand AI image prompts, with only current app features, compliance checks and an ROI plan. Use for any ${plain(kit.app.name)} marketing request.`;
  return d.slice(0, SKILL_MAX_DESCRIPTION - 1);
}

export function assetsAsText(kit: BrandKit): string {
  const assets = kit.assets || [];
  return [
    `# ${kit.app.name} brand assets (${kit.generatedAt.slice(0, 10)})`,
    '',
    'Public files. Use the exact addresses; never redraw, recolour or stretch a logo.',
    '',
    ...(assets.length ? assets.map(a => `- ${roleLabel(a.role)} · ${variantLabel(a.role, a.variant)} · ${a.format.toUpperCase()}${a.width && a.height ? ` · ${a.width}×${a.height}` : ''}: ${a.url}`) : ['None stored yet. Ask the team for the logo files.'])
  ].join('\n');
}

export function brandKitMarkdown(kit: BrandKit): string {
  return [
    `<!-- Generated ${kit.generatedAt} from the live app. This file is the only source of facts about ${kit.app.name}. -->`,
    kitAsText(kit)
  ].join('\n');
}

export function buildSkillMd(kit: BrandKit, playbook: Playbook): string {
  const date = kit.generatedAt.slice(0, 10);
  const vars = { name: plain(kit.app.name), tagline: plain(kit.app.tagline) || 'invoicing and bookkeeping', url: plain(kit.app.url) };
  let body = fill(SKILL_TEMPLATE, vars).trim();
  const fresh = [
    '## Where the facts come from',
    '',
    `\`references/brand-kit.md\` is the only source of facts about ${vars.name}: features, plans, prices, proof points and rules. It was generated on **${date}**.`,
    '',
    '- Claim only what it lists, in its words. Where another reference disagrees with it, the brand kit wins.',
    `- If today is more than 30 days after ${date}, or the user mentions a new feature, price or plan, say so and ask them to download a fresh skill from the ${vars.name} admin (Marketing → Download skill) before you write claims.`,
    '- `references/assets.md` lists the logo files and their public addresses.',
    ''
  ].join('\n');
  // Put it straight after the opening heading block.
  const i = body.indexOf('\n## ');
  body = i > 0 ? `${body.slice(0, i)}\n\n${fresh}${body.slice(i)}` : `${body}\n\n${fresh}`;
  const refs = [
    '', '## Reference files', '',
    '- `references/brand-kit.md`: the live facts (generated ' + date + ')',
    '- `references/assets.md`: logo and brand files',
    ...playbook.sections.filter(s => s.body.trim()).map(s => `- \`references/${s.id}.md\`: ${s.title}`)
  ].join('\n');
  const front = `---\nname: ${skillSlug(kit)}\ndescription: ${skillDescription(kit)}\n---\n`;
  return `${front}\n${body}\n${refs}\n`;
}

/** Every file in the skill zip, paths relative to the zip's root. */
export function buildSkillFiles(kit: BrandKit, playbook: Playbook): { path: string; text: string }[] {
  const root = skillSlug(kit);
  return [
    { path: `${root}/SKILL.md`, text: buildSkillMd(kit, playbook) },
    { path: `${root}/references/brand-kit.md`, text: brandKitMarkdown(kit) },
    { path: `${root}/references/assets.md`, text: assetsAsText(kit) },
    ...playbook.sections.filter(s => s.body.trim()).map(s => ({ path: `${root}/references/${s.id}.md`, text: `# ${s.title}\n\n${s.body}\n` }))
  ];
}
