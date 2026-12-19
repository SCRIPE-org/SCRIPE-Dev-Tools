// @ts-nocheck
/**
 * docs-sync-helpers.ts -- private utilities for docs-sync.ts
 * Covers: translation, hashing, slug map, section rendering,
 *         health scoring, file I/O, and README generation.
 *
 * NOTE: This file intentionally crosses the CLI/Frontend monorepo boundary.
 * It is excluded from tsc compilation (tsconfig.json) and runs via tsx at
 * runtime -- the same pattern as docs-sync.ts. The @ts-nocheck suppresses
 * rootDir IDE errors that are irrelevant for tsx-executed scripts.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { navigationData } from '../../../../SCRIPE-Docs-Portal/src/data/navigation';
import type {
  DocSection, HeadingSection, ParagraphSection, CodeSection,
  TabsSection, FlowchartSection, ApiTableSection, InfoSection,
  StepGuideSection, TableSection, ListSection, ImageSection,
  ComparisonSection, FeatureGridSection,
} from '../../../../SCRIPE-Docs-Portal/src/domain/entities/DocSection';
import type { DocPageData } from '../../../../SCRIPE-Docs-Portal/src/domain/entities/DocPage';
import type { DocNavItem, DocCategoryData } from '../../../../SCRIPE-Docs-Portal/src/domain/entities/DocCategory';

export function makeTranslator(locale: Record<string, any>) {
  return function t(key: string | undefined): string {
    if (!key) return '';
    const parts = key.split('.');
    let cur: any = locale;
    for (const p of parts) {
      if (cur && typeof cur === 'object') cur = cur[p];
      else return `[${key}]`;
    }
    return typeof cur === 'string' ? cur : `[${key}]`;
  };
}

export function md5(content: string): string {
  return crypto.createHash('md5').update(content).digest('hex');
}

export function buildSlugMap(): Map<string, string> {
  const map = new Map<string, string>();
  for (const cat of navigationData) {
    const isComm = cat.id.startsWith('commercial-');
    const prefix = isComm ? 'commercial-docs' : 'technical-docs';
    const orderStr = cat.order.toString().padStart(2, '0');
    const catId = cat.id.replace(/^commercial-/, '');
    const basePath = `${prefix}/${orderStr}-${catId}`;
    function walkItems(items: DocNavItem[], folder: string) {
      for (const item of items) {
        if (item.children?.length) {
          walkItems(item.children, `${folder}/${item.id.replace(/^(comm-mod-|mod-)/, '')}`);
        } else if (item.slug) {
          map.set(item.slug, folder);
        }
      }
    }
    walkItems(cat.items, basePath);
  }
  return map;
}

export function isLocaleKey(s: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9]*(?:\.[a-zA-Z][a-zA-Z0-9]*){2,}$/.test(s);
}

export function mermaidShape(label: string, nodeType?: string): string {
  switch (nodeType) {
    case 'primary': case 'success': case 'info': return `(["${label}"])`;
    case 'warning': return `{{"${label}"}}`;
    default: return `["${label}"]`;
  }
}

export function renderSection(section: DocSection, t: (k: string | undefined) => string): string {
  switch (section.type) {
    case 'heading': {
      const s = section as HeadingSection;
      return `${'#'.repeat(s.level)} ${t(s.titleKey)}\n\n`;
    }
    case 'paragraph': return `${t((section as ParagraphSection).contentKey)}\n\n`;
    case 'code': {
      const s = section as CodeSection;
      let md = '';
      if (s.filename) md += `<!-- ${s.filename} -->\n`;
      if (s.highlightLines?.length) md += `<!-- highlight lines: ${s.highlightLines.join(', ')} -->\n`;
      return md + `\`\`\`${s.language || 'text'}\n${s.code}\n\`\`\`\n\n`;
    }
    case 'tabs': {
      const s = section as TabsSection;
      return s.tabs.map(tab =>
        `#### ${tab.label}\n\n${tab.filename ? `<!-- ${tab.filename} -->\n` : ''}\`\`\`${tab.language || 'text'}\n${tab.code}\n\`\`\`\n\n`
      ).join('');
    }
    case 'flowchart': {
      const s = section as FlowchartSection;
      const resolvedTitle = s.title ? (isLocaleKey(s.title) ? t(s.title) : s.title) : '';
      let md = resolvedTitle ? `**${resolvedTitle}**\n\n` : '';
      md += `\`\`\`mermaid\ngraph ${s.direction === 'horizontal' ? 'LR' : 'TD'}\n`;
      for (const node of s.nodes) {
        const labelSrc = node.labelKey || node.label || '';
        const nodeLabel = isLocaleKey(labelSrc) ? t(labelSrc) : labelSrc;
        md += `    ${node.id}${mermaidShape(nodeLabel, node.type)}\n`;
        const descSrc = node.descriptionKey || node.description || '';
        if (descSrc) {
          const desc = isLocaleKey(descSrc) ? t(descSrc) : descSrc;
          md += `    %% ${node.id}: ${desc}\n`;
        }
      }
      for (const conn of s.connections) {
        const arrow = conn.style === 'dashed' ? '-.->' : '-->';
        const connLabelSrc = conn.labelKey || conn.label || '';
        const connLabel = connLabelSrc ? (isLocaleKey(connLabelSrc) ? t(connLabelSrc) : connLabelSrc) : '';
        md += `    ${conn.from} ${arrow}${connLabel ? `|"${connLabel}"|` : ''} ${conn.to}\n`;
      }
      return md + '```\n\n';
    }
    case 'api-table': {
      const s = section as ApiTableSection;
      let md = '| Method | Endpoint | Description | Auth | Permission |\n|--------|----------|-------------|------|------------|\n';
      for (const ep of s.endpoints) {
 md += `| \`${ep.method}\` | \`${ep.path}\` | ${t(ep.descriptionKey)} | ${ep.auth} | ${ep.permission ? `\`${ep.permission}\`` : '--'} |\n`;
      }
      return md + '\n';
    }
    case 'info': {
      const s = section as InfoSection;
      const typeMap: Record<string, string> = { note: 'NOTE', tip: 'TIP', warning: 'WARNING', danger: 'CAUTION' };
      let md = `> [!${typeMap[s.variant] || 'NOTE'}]\n`;
      if (s.titleKey) md += `> **${t(s.titleKey)}**\n> \n`;
      return md + `> ${t(s.contentKey)}\n\n`;
    }
    case 'step-guide': {
      const s = section as StepGuideSection;
      let md = '';
      s.steps.forEach((step: typeof s.steps[number], i: number) => {
        md += `### Step ${i + 1}: ${t(step.titleKey)}\n\n`;
        if (step.contentKey) md += `${t(step.contentKey)}\n\n`;
        if (step.code) {
          if (step.codeFilename) md += `<!-- ${step.codeFilename} -->\n`;
          md += `\`\`\`${step.codeLanguage || 'text'}\n${step.code}\n\`\`\`\n\n`;
        }
      });
      return md;
    }
    case 'table': {
      const s = section as TableSection;
      const headers = s.headers.map(h => isLocaleKey(h) ? t(h) : h);
      let md = `| ${headers.join(' | ')} |\n| ${headers.map(() => '---').join(' | ')} |\n`;
      for (const row of s.rows) md += `| ${row.map(c => isLocaleKey(c) ? t(c) : c).join(' | ')} |\n`;
      return md + '\n';
    }
    case 'list': {
      const s = section as ListSection;
      return s.items.map((item, i) => {
        const prefix = s.variant === 'ordered' ? `${i + 1}.` : '-';
        return `${prefix} ${isLocaleKey(item) ? t(item) : item}`;
      }).join('\n') + '\n\n';
    }
    case 'image': {
      const s = section as ImageSection;
      return `![${s.alt}](${s.src})\n${s.caption ? `*${s.caption}*\n` : ''}\n`;
    }
    case 'comparison': {
      const s = section as ComparisonSection;
 const variantIcon: Record<string, string> = { positive: '✅', negative: '❌', neutral: '' };
      const headers = s.columns.map((c: any) => t(c.titleKey));
      let md = `| ${headers.join(' | ')} |\n| ${headers.map(() => '---').join(' | ')} |\n`;
      const maxLen = Math.max(...s.columns.map((c: any) => c.items.length));
      for (let i = 0; i < maxLen; i++) {
        const cells = s.columns.map((c: any) => {
          if (i >= c.items.length) return '';
          return `${variantIcon[c.variant] || ''} ${isLocaleKey(c.items[i]) ? t(c.items[i]) : c.items[i]}`;
        });
        md += `| ${cells.join(' | ')} |\n`;
      }
      return md + '\n';
    }
    case 'feature-grid': {
      const s = section as FeatureGridSection;
 return s.items.map(item => `### ${item.icon || ''} ${t(item.titleKey)}\n\n${t(item.descriptionKey)}\n\n`).join('');
    }
    // ── Interactive / Simulation / Commercial blocks ───────────────────────
    case 'interactive-terminal': {
      const s = section as any;
      let md = s.titleKey ? `**${t(s.titleKey)}**\n\n` : '';
      if (Array.isArray(s.tabs)) {
        for (const tab of s.tabs) {
          const out = tab.outputKey ? t(tab.outputKey) : '';
          md += `#### ${tab.label || tab.tabId}\n\n\`\`\`bash\n$ ${tab.command}\n${out}\n\`\`\`\n\n`;
        }
      }
      return md;
    }
    case 'cli-simulator': {
      const s = section as any;
      return s.titleKey ? `**${t(s.titleKey)}**\n\n` : '';
    }
    case 'file-explorer': {
      const s = section as any;
      let md = s.moduleName ? `### ${s.moduleName} File Hierarchy\n\n` : '';
      if (Array.isArray(s.files)) {
        md += s.files.map((f: any) => `${'  '.repeat(f.depth || 0)}- \`${f.name || f.path}\` ${f.descriptionKey ? `*(${t(f.descriptionKey)})*` : ''}`).join('\n') + '\n\n';
      }
      return md;
    }
    case 'interactive-diagram': {
      const s = section as any;
      let md = s.titleKey ? `**${t(s.titleKey)}**\n\n` : '';
      if (Array.isArray(s.nodes)) {
        md += '```mermaid\ngraph TD\n';
        for (const n of s.nodes) {
          const l = n.labelKey ? t(n.labelKey) : (n.label || n.id);
          md += `    ${n.id}["${l}"]\n`;
        }
        if (Array.isArray(s.connections)) {
          for (const c of s.connections) {
            const l = c.labelKey ? t(c.labelKey) : (c.label || '');
            md += `    ${c.from} -->${l ? `|"${l}"|` : ''} ${c.to}\n`;
          }
        }
        md += '```\n\n';
      }
      return md;
    }
    case 'bilingual-glossary': {
      const s = section as any;
      let md = '| English | Arabic | Description |\n|---|---|---|\n';
      if (Array.isArray(s.terms)) {
        for (const term of s.terms) {
          md += `| ${term.termEn} | ${term.termAr} | ${term.descriptionKey ? t(term.descriptionKey) : ''} |\n`;
        }
      }
      return md + '\n';
    }
    case 'compatibility-matrix': {
      const s = section as any;
      let md = `| ${s.headers?.join(' | ') || ''} |\n| ${s.headers?.map(() => '---').join(' | ') || ''} |\n`;
      if (Array.isArray(s.rows)) {
        for (const r of s.rows) {
          const name = r.nameKey ? t(r.nameKey) : '';
          const cells = r.cells?.map((c: any) => c.value || c.status) || [];
          md += `| ${name} | ${cells.join(' | ')} |\n`;
        }
      }
      return md + '\n';
    }
    case 'schema-visualizer': {
      const s = section as any;
      let md = s.titleKey ? `**${t(s.titleKey)}**\n\n` : '';
      if (Array.isArray(s.tables)) {
        for (const tbl of s.tables) {
          md += `#### Table: \`${tbl.tableName}\`\n\n| Column | Type | PK | FK | Nullable | Notes |\n|---|---|---|---|---|---|\n`;
          for (const col of tbl.columns || []) {
            md += `| ${col.name} | ${col.type} | ${col.isPrimaryKey ? 'PK' : ''} | ${col.isForeignKey ? 'FK' : ''} | ${col.nullable ? 'Yes' : 'No'} | ${col.notesKey ? t(col.notesKey) : ''} |\n`;
          }
          md += '\n';
        }
      }
      return md;
    }
    case 'lifecycle-tracer': {
      const s = section as any;
      let md = s.titleKey ? `**${t(s.titleKey)}**\n\n` : '';
      if (Array.isArray(s.steps)) {
        for (const step of s.steps) {
          const l = step.labelKey ? t(step.labelKey) : step.id;
          const d = step.descriptionKey ? t(step.descriptionKey) : '';
          md += `- **[${step.actor || 'System'}]** ${l}: ${d}\n`;
        }
        md += '\n';
      }
      return md;
    }
    case 'pipeline-simulator':
    case 'config-builder':
    case 'landing-hero-block':
    case 'stats-strip-block':
    case 'persona-selector':
    case 'persona-selector-block':
    case 'value-props-block':
    case 'cta-block':
    case 'cta-banner-block':
    case 'marquee-block':
    case 'bento-grid-block':
    case 'timeline-block':
    case 'testimonial-block':
    case 'pricing-block':
      return ''; // intentionally skipped in sync/export
    default:
      return ''; // gracefully skip unknown blocks in export
  }
}

export function scoreHealth(page: DocPageData, t: (k: string | undefined) => string) {
  let score = 0;
  const suggestions: string[] = [];
  const isCommercial = page.category.startsWith('commercial');

  // ── Cast to any[]  DocSection is a large discriminated union; structural sub-types conflict with it ──
  const sections = page.sections as any[];
  const sectionTypes = new Set<string>(sections.map((s) => s.type as string));

  const desc = page.descriptionKey ? t(page.descriptionKey) : '';
  if (desc && !desc.startsWith('[')) { score += 10; } else { suggestions.push('Add a page description'); }

  const words = sections
    .filter((s) => s.type === 'paragraph')
    .map((s) => t(s.contentKey as string | undefined))
    .join(' ').split(/\s+/).length;
  const minWords = isCommercial ? 80 : 150;
 if (words >= minWords) { score += 15; } else { suggestions.push(`Expand content -- aim for ${minWords}+ words`); }

  if (isCommercial || sectionTypes.has('code') || sectionTypes.has('tabs')) { score += 15; } else { suggestions.push('Add code examples'); }

  const visualTypes = ['flowchart', 'feature-grid', 'comparison', 'table', 'api-table', 'step-guide',
    'landing-hero-block', 'stats-strip-block', 'persona-selector-block',
    'bento-grid-block', 'timeline-block', 'testimonial-block'];
  if (visualTypes.some(vt => sectionTypes.has(vt))) { score += 10; } else { suggestions.push('Add a visual element'); }

  if (sectionTypes.has('table') || sectionTypes.has('api-table')) {
    score += 10;
  } else if (isCommercial && (sectionTypes.has('feature-grid') || sectionTypes.has('comparison') || sectionTypes.has('list'))) {
    score += 10;
  } else {
    suggestions.push('Add a reference table');
  }

  if (page.relatedSlugs?.length) { score += 10; } else { suggestions.push('Add relatedSlugs links'); }

  if (page.lastUpdated) {
    const days = Math.floor((Date.now() - new Date(page.lastUpdated).getTime()) / 86400000);
    if (days <= 90) { score += 10; } else { suggestions.push(`Update lastUpdated (${days} days old)`); }
  } else { suggestions.push('Set lastUpdated date'); }

  if (sections.length >= 3) { score += 10; } else { suggestions.push('Add more sections for depth'); }
  if (sections.filter((s) => s.type === 'heading').length >= 2) { score += 5; } else { suggestions.push('Add heading structure'); }
  if (sectionTypes.has('info')) { score += 5; } else { suggestions.push('Add callouts or tips'); }

  const grade = score >= 90 ? 'Excellent' : score >= 70 ? 'Good' : score >= 50 ? 'Needs Work' : 'Poor';
 const emoji = score >= 90 ? '' : score >= 70 ? '' : score >= 50 ? '' : '';
  return { score, grade, emoji, suggestions };
}


export function writeIfChanged(filePath: string, content: string, force: boolean): 'created' | 'changed' | 'unchanged' {
  const exists = fs.existsSync(filePath);
  if (exists && !force && md5(fs.readFileSync(filePath, 'utf-8')) === md5(content)) return 'unchanged';
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      fs.writeFileSync(filePath, content, 'utf-8');
      break;
    } catch (err) {
      if (attempt === 4) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  return exists ? 'changed' : 'created';
}

export function countWords(md: string): number {
  return md.replace(/```[\s\S]*?```/g, '').replace(/[#*>`\[\]]/g, '').trim().split(/\s+/).length;
}

export function scanMdFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const r: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) r.push(...scanMdFiles(f));
    else if (e.name.endsWith('.md') && e.name !== 'README.md') r.push(f);
  }
  return r;
}

export function generateCategoryReadme(
  cat: DocCategoryData,
  t: (k: string | undefined) => string,
  pages: DocPageData[],
  slugMap?: Map<string, string>
): string {
  const isComm = cat.id.startsWith('commercial-');
  const prefix = isComm ? 'commercial-docs' : 'technical-docs';
  const catRoot = `${prefix}/${cat.order.toString().padStart(2, '0')}-${cat.id.replace(/^commercial-/, '')}`;

  let md = `# ${t(cat.titleKey) || cat.id}\n\n`;
  function collectItems(items: DocNavItem[], depth: number, relFolder: string) {
    for (const item of items) {
      const indent = '  '.repeat(depth);
      const label = t(item.titleKey) || item.id;
      if (item.children?.length) {
        md += `${indent}- **${label}**\n`;
        const childSeg = item.id.replace(/^(comm-mod-|mod-)/, '');
        const nextFolder = relFolder ? `${relFolder}/${childSeg}` : childSeg;
        collectItems(item.children, depth + 1, nextFolder);
      } else if (item.slug) {
        const p = pages.find(x => x.slug === item.slug);
        const order = (p?.order ?? item.order ?? 0).toString().padStart(2, '0');
        const mapped = slugMap?.get(item.slug);
        const folderRel =
          mapped && mapped.startsWith(`${catRoot}/`)
            ? mapped.slice(catRoot.length + 1)
            : relFolder;
        const fileName = `${order}-${item.slug.split('/').pop()}.md`;
        const relLink = folderRel ? `./${folderRel}/${fileName}` : `./${fileName}`;
        const desc = p?.descriptionKey ? t(p.descriptionKey) : '';
        md += `${indent}- [${label}](${relLink})`;
        if (desc && !desc.startsWith('[')) md += ` -- ${desc}`;
        md += '\n';
      }
    }
  }
  collectItems(cat.items, 0, '');
  return md + `\n---\n*Auto-generated by \`scripe docs sync\`. Do not edit manually.*\n`;
}

export function generateRootReadme(t: (k: string | undefined) => string): string {
  const tech = navigationData.filter((c: any) => !c.id.startsWith('commercial-')).sort((a: any, b: any) => a.order - b.order);
  const comm = navigationData.filter((c: any) => c.id.startsWith('commercial-')).sort((a: any, b: any) => a.order - b.order);
  let md = `# SCRIPE Documentation\n\n> Auto-generated. Run \`scripe docs sync\` to update.\n\n## Technical Documentation\n\n`;
  for (const c of tech) md += `- [${t(c.titleKey) || c.id}](./technical-docs/${c.order.toString().padStart(2, '0')}-${c.id}/README.md)\n`;
  md += `\n## Commercial Documentation\n\n`;
  for (const c of comm) {
    const id = c.id.replace(/^commercial-/, '');
    md += `- [${t(c.titleKey) || c.id}](./commercial-docs/${c.order.toString().padStart(2, '0')}-${id}/README.md)\n`;
  }
  return md + `\n---\n*Generated: ${new Date().toISOString()}*\n`;
}
