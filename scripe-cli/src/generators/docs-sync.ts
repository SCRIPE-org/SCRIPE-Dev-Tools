import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import {
  makeTranslator, md5, buildSlugMap, isLocaleKey,
  renderSection, scoreHealth, writeIfChanged,
  countWords, scanMdFiles, generateCategoryReadme, generateRootReadme,
} from './docs-sync-helpers.js';
import { readStudioEngineToken } from './docs-sync-studio-client.js';

// ESM __dirname polyfill (tsx also provides this natively)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ── Import docs portal source (paths relative to tools/scripe-cli/src/generators/) ──
import { allDocsEn } from '../../../../SCRIPE-Docs-Portal/src/locales/docs-registry/en';
import { allDocsAr } from '../../../../SCRIPE-Docs-Portal/src/locales/docs-registry/ar';
import { allDocsFr } from '../../../../SCRIPE-Docs-Portal/src/locales/docs-registry/fr';
import { allDocsRu } from '../../../../SCRIPE-Docs-Portal/src/locales/docs-registry/ru';
import { allDocsZh } from '../../../../SCRIPE-Docs-Portal/src/locales/docs-registry/zh';
import { allDocsEs } from '../../../../SCRIPE-Docs-Portal/src/locales/docs-registry/es';
import { allDocsDe } from '../../../../SCRIPE-Docs-Portal/src/locales/docs-registry/de';
import '../../../../SCRIPE-Docs-Portal/src/data/content/registry';
import { DocsRepository } from '../../../../SCRIPE-Docs-Portal/src/data/repositories/DocsRepository';
import { navigationData } from '../../../../SCRIPE-Docs-Portal/src/data/navigation';
import type {
  DocSection, HeadingSection, ParagraphSection, CodeSection,
  TabsSection, FlowchartSection, ApiTableSection, InfoSection,
  StepGuideSection, TableSection, ListSection, ImageSection,
  ComparisonSection, FeatureGridSection, FlowNode, FlowConnection,
} from '../../../../SCRIPE-Docs-Portal/src/domain/entities/DocSection';
import type { DocPageData } from '../../../../SCRIPE-Docs-Portal/src/domain/entities/DocPage';
import type { DocNavItem, DocCategoryData } from '../../../../SCRIPE-Docs-Portal/src/domain/entities/DocCategory';

// ── Parse CLI args ──
const args = process.argv.slice(2);
const hasFlag = (f: string) => args.includes(f);
const getArg = (f: string): string | undefined => {
  const i = args.indexOf(f);
  return i !== -1 && args[i + 1] ? args[i + 1] : undefined;
};

const OPT_CLEAN     = hasFlag('--clean');
const OPT_DRY_RUN   = hasFlag('--dry-run');
const OPT_JSON      = hasFlag('--json');
const OPT_NO_README = hasFlag('--no-readme');
const OPT_FORCE     = hasFlag('--force');
const OPT_VERBOSE   = hasFlag('--verbose');
const OPT_QUIET     = hasFlag('--quiet');
const OPT_NO_HEALTH = hasFlag('--no-health');
const OPT_VALIDATE  = hasFlag('--validate');
const OPT_SYNC      = hasFlag('--sync');
const OPT_STRICT    = hasFlag('--strict');
const OPT_CI        = hasFlag('--ci');
const OPT_COVERAGE  = hasFlag('--coverage');
const OPT_HEALTH    = hasFlag('--health');
const OPT_LIST      = hasFlag('--list');
const OPT_DIFF      = hasFlag('--diff');
const OPT_FAIL_ON_DRIFT    = OPT_CI && !hasFlag('--no-fail-on-drift');
const OPT_FAIL_ON_ORPHANS  = hasFlag('--fail-on-orphans');
const OPT_FAIL_ON_COVERAGE = hasFlag('--fail-on-coverage');
const OPT_FAIL_ON_HEALTH   = getArg('--fail-on-health');
const OPT_CATEGORY  = getArg('--category');
const OPT_SCOPE     = getArg('--scope') || 'both';  // tech|comm|both
const OPT_LANG      = getArg('--lang') || 'en';
const OPT_OUT       = getArg('--out');

const IS_READ_ONLY =
  OPT_DRY_RUN ||
  (OPT_VALIDATE && !OPT_SYNC) ||
  OPT_CI ||
  OPT_COVERAGE ||
  OPT_HEALTH ||
  OPT_LIST ||
  OPT_DIFF;

// ── Language map ──
const LOCALE_MAP: Record<string, Record<string, any>> = {
  en: allDocsEn,
  ar: allDocsAr,
  fr: allDocsFr,
  ru: allDocsRu,
  zh: allDocsZh,
  es: allDocsEs,
  de: allDocsDe,
};

const ALL_LANGS = ['en', 'ar', 'fr', 'ru', 'zh', 'es', 'de'];

// -- All private helpers are in ./docs-sync-helpers.ts --

// -- Main sync --
async function main() {
  const startTime = Date.now();
  const LANGS = OPT_LANG === 'all' ? ['en','ar','fr','ru','zh','es','de'] : [OPT_LANG];

  if (!OPT_JSON && !OPT_QUIET) console.log(`\n SCRIPE Docs Sync -- ${LANGS.join(', ').toUpperCase()}\n`);

  const result = {
    created:[] as any[], changed:[] as any[], unchanged:[] as string[],
    orphaned:[] as string[], coverage:[] as any[], stalePages:[] as any[],
    brokenLinks:[] as any[], healthScores:[] as any[],
    warnings:[] as string[], errors:[] as string[],
    stats:{ totalPages:0, totalWords:0, totalCategories:navigationData.length,
      totalFlowcharts:0, totalApiTables:0, totalCodeBlocks:0,
      avgReadingTimeMin:0, avgHealthScore:0, languagesGenerated:LANGS,
      generatedAt: new Date().toISOString(), duration_ms:0 },
  };

  const repo = new DocsRepository();
  const slugMap = buildSlugMap();
  const slugs = repo.getAllSlugs();
  const allPages = slugs.map((s: string) => repo.getPage(s)?.data).filter(Boolean) as any[];

  for (const lang of LANGS) {
    const locale = LOCALE_MAP[lang];
    const t = makeTranslator(locale);
    const rootOut = OPT_OUT
      ? path.resolve(OPT_OUT, lang)
      : path.resolve(__dirname, '../../../../docs', lang);

    if (OPT_CLEAN && !IS_READ_ONLY && fs.existsSync(rootOut)) fs.rmSync(rootOut, { recursive: true, force: true });
    const existingFiles = new Set(scanMdFiles(rootOut));
    const generatedFiles = new Set<string>();

    for (const slug of slugs) {
      if (OPT_CATEGORY && !slug.startsWith(OPT_CATEGORY)) continue;
      if (OPT_SCOPE !== 'both') {
        const folder = slugMap.get(slug) || '';
        const isComm = folder.startsWith('commercial-docs') || slug.includes('commercial');
        if (OPT_SCOPE === 'tech' && isComm) continue;
        if (OPT_SCOPE === 'comm' && !isComm) continue;
      }
      const pageObj = repo.getPage(slug);
      if (!pageObj) { result.errors.push(`No content for: ${slug}`); continue; }
      const page = pageObj.data;
      const folderPath = slugMap.get(slug);
      if (!folderPath) { result.errors.push(`No nav mapping for: ${slug}`); continue; }

      const outDir = path.join(rootOut, folderPath);
      const fileName = `${page.order.toString().padStart(2,'0')}-${slug.split('/').pop()}.md`;
      const outPath = path.join(outDir, fileName);
      generatedFiles.add(outPath);

      if (page.lastUpdated) {
        const days = Math.floor((Date.now() - new Date(page.lastUpdated).getTime()) / 86400000);
        if (days > 90) result.stalePages.push({ slug, lastUpdated: page.lastUpdated, daysSince: days });
      }
      for (const rel of (page.relatedSlugs || [])) {
        if (!slugs.includes(rel)) result.brokenLinks.push({ page: slug, missingSlug: rel });
      }

      const health = OPT_NO_HEALTH ? { score:0, grade:'--', emoji:'', suggestions:[] } : scoreHealth(page, t);
      result.healthScores.push({ slug, ...health });

      let md = `# ${t(page.titleKey)}\n\n`;
      const descText = page.descriptionKey ? t(page.descriptionKey) : '';
      if (descText && !descText.startsWith('[')) md += `${descText}\n\n`;

      for (const section of page.sections) {
        if (section.type === 'flowchart') result.stats.totalFlowcharts++;
        if (section.type === 'api-table') result.stats.totalApiTables++;
        if (section.type === 'code' || section.type === 'tabs') result.stats.totalCodeBlocks++;
        md += renderSection(section, t);
      }
      if (page.relatedSlugs?.length) {
        md += `---\n\n## See Also\n\n`;
        for (const rel of page.relatedSlugs) {
          const rp = repo.getPage(rel);
          md += `- [${rp ? t(rp.data.titleKey) : rel}](../../${slugMap.get(rel)||rel})\n`;
        }
        md += '\n';
      }
      const words = countWords(md);
      result.stats.totalWords += words;

      if (IS_READ_ONLY) {
        const entry = { path: outPath, words, sections: page.sections.length, health: health.score };
        if (!fs.existsSync(outPath)) {
          result.created.push(entry);
        } else if (fs.readFileSync(outPath, 'utf-8').replace(/\r\n/g, '\n') !== md.replace(/\r\n/g, '\n')) {
          result.changed.push(entry);
        } else {
          result.unchanged.push(outPath);
        }
        if (OPT_VERBOSE && !OPT_JSON) console.log(`  READ-ONLY ${outPath}`);
      } else {
        const status = writeIfChanged(outPath, md, OPT_FORCE);
        const entry = { path: outPath, words, sections: page.sections.length, health: health.score };
        if (status === 'created') result.created.push(entry);
        else if (status === 'changed') result.changed.push(entry);
        else result.unchanged.push(outPath);
        if (OPT_VERBOSE && !OPT_JSON) console.log(`  ${status.toUpperCase().padEnd(9)} ${outPath}`);
      }
    }

    for (const f of existingFiles) {
      if (OPT_SCOPE !== 'both') {
        const relOut = path.relative(rootOut, f).replace(/\\/g, '/');
        const isCommFile = relOut.startsWith('commercial-docs/') || relOut.includes('commercial');
        if (OPT_SCOPE === 'tech' && isCommFile) continue;
        if (OPT_SCOPE === 'comm' && !isCommFile) continue;
      }
      if (!generatedFiles.has(f)) result.orphaned.push(f);
    }

    if (!OPT_NO_README) {
      const checkOrWriteReadme = (readmePath: string, content: string) => {
        if (IS_READ_ONLY) {
          const entry = { path: readmePath, words: countWords(content), sections: 0, health: 0 };
          if (!fs.existsSync(readmePath)) {
            result.created.push(entry);
          } else if (fs.readFileSync(readmePath, 'utf-8').replace(/\r\n/g, '\n') !== content.replace(/\r\n/g, '\n')) {
            result.changed.push(entry);
          } else {
            result.unchanged.push(readmePath);
          }
        } else {
          writeIfChanged(readmePath, content, true);
        }
      };
      if (!IS_READ_ONLY || (!OPT_CATEGORY && OPT_SCOPE === 'both')) {
        checkOrWriteReadme(path.join(rootOut, 'README.md'), generateRootReadme(t));
      }
      for (const cat of navigationData) {
        const isComm = cat.id.startsWith('commercial-');
        if (OPT_SCOPE === 'tech' && isComm) continue;
        if (OPT_SCOPE === 'comm' && !isComm) continue;
        if (OPT_CATEGORY && !cat.id.startsWith(OPT_CATEGORY) && !OPT_CATEGORY.startsWith(cat.id)) continue;
        const prefix = isComm ? 'commercial-docs' : 'technical-docs';
        const catId = cat.id.replace(/^commercial-/,'');
        const catDir = path.join(rootOut, `${prefix}/${cat.order.toString().padStart(2,'0')}-${catId}`);
        checkOrWriteReadme(path.join(catDir, 'README.md'), generateCategoryReadme(cat, t, allPages, slugMap));
      }
    }
  }

  for (const cat of navigationData) {
    function check(items: DocNavItem[]) {
      for (const item of items) {
        if (item.children) { check(item.children); continue; }
        if (item.slug) result.coverage.push({ navItem: item.slug, hasContent: !!repo.getPage(item.slug) });
      }
    }
    check(cat.items);
  }

  result.stats.totalPages = result.created.length + result.changed.length + result.unchanged.length;
  result.stats.avgHealthScore = result.healthScores.length > 0
    ? Math.round(result.healthScores.reduce((s,h)=>s+h.score,0) / result.healthScores.length) : 0;
  result.stats.avgReadingTimeMin = result.stats.totalPages > 0
    ? Math.round(result.stats.totalWords / 200 / result.stats.totalPages * 10) / 10 : 0;
  result.stats.duration_ms = Date.now() - startTime;

  if (OPT_JSON) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!OPT_QUIET) {
    const avg = result.stats.avgHealthScore;
    console.log(`\n  Created:   ${result.created.length}`);
    console.log(`  Changed:   ${result.changed.length}`);
    console.log(`  Unchanged: ${result.unchanged.length}`);
    if (result.orphaned.length) console.log(`  Orphaned:  ${result.orphaned.length}`);
    if (result.stalePages.length) console.log(`  Stale:     ${result.stalePages.length}`);
    if (result.brokenLinks.length) console.log(`  Broken:    ${result.brokenLinks.length}`);
    console.log(`  Health:    ${avg}`);
    console.log(`  Duration: ${result.stats.duration_ms}ms\n`);
    result.errors.forEach(e => console.error(`  ERROR: ${e}`));
    result.warnings.forEach(w => console.warn(`  WARN:  ${w}`));
    console.log(`Done!\n`);
  }

  if (!IS_READ_ONLY && !OPT_OUT) {
    try {
      const pages = result.healthScores.map((h: any) => {
        const pageObj = repo.getPage(h.slug);
        const page = pageObj?.data;
        const entry = [...result.created, ...result.changed].find((e: any) => e.path?.includes(h.slug.split('/').pop()));
        return {
          slug: h.slug,
          title: page ? makeTranslator(LOCALE_MAP[LANGS[0]])(page.titleKey) : h.slug,
          description: page?.descriptionKey ? makeTranslator(LOCALE_MAP[LANGS[0]])(page.descriptionKey) : null,
          category: page?.category || '',
          order: page?.order || 0,
          filePath: entry?.path || '',
          words: entry?.words || 0,
          sections: entry?.sections || 0,
          health: h.score,
          healthGrade: h.grade,
          lastUpdated: page?.lastUpdated || null,
        };
      });
      await Promise.allSettled(LANGS.map(lang => {
        const body = JSON.stringify({ pages, lang });
        const scripeRoot = process.env.SCRIPE_ROOT
          ? path.resolve(process.env.SCRIPE_ROOT)
          : path.resolve(__dirname, '../../../..');
        const token = readStudioEngineToken(scripeRoot);
        const portText = process.env.STUDIO_ENGINE_PORT ?? '4201';
        if (!/^\d{1,5}$/.test(portText) || Number(portText) < 1 || Number(portText) > 65535) return;
        const studioEngineUrl = `http://127.0.0.1:${portText}`;
        return fetch(`${studioEngineUrl}/api/docs/ingest`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body,
          signal: AbortSignal.timeout(5000),
        }).then(response => {
          if (!response.ok) return;
          if (!OPT_QUIET && !OPT_JSON) console.log(`  Ingested ${pages.length} pages -> Studio (${lang})`);
        }).catch(() => {});
      }));
    } catch { /* Studio not running -- ignore */ }
  }

  let shouldFail = result.errors.length > 0;
  if (OPT_VALIDATE && OPT_STRICT && result.warnings.length > 0) {
    shouldFail = true;
  }
  if (OPT_CI) {
    if (OPT_FAIL_ON_DRIFT && (result.created.length > 0 || result.changed.length > 0)) {
      shouldFail = true;
    }
    if (OPT_FAIL_ON_ORPHANS && result.orphaned.length > 0) {
      shouldFail = true;
    }
    if (OPT_FAIL_ON_COVERAGE && result.coverage.some(c => !c.hasContent)) {
      shouldFail = true;
    }
    if (OPT_FAIL_ON_HEALTH) {
      const minHealth = Number(OPT_FAIL_ON_HEALTH);
      if (Number.isFinite(minHealth) && result.stats.avgHealthScore < minHealth) {
        shouldFail = true;
      }
    }
  }

  process.exit(shouldFail ? 1 : 0);
}

main().catch(err => { console.error(err); process.exit(1); });
