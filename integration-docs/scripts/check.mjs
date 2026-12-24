import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { docMap, optionalMissingKeys } from '../src/doc-map.mjs';
import { countStepBlocks, findIntegrationUrlSpans, findPlaceholderErrors, findStepErrors, findTildeErrors } from './doc-conventions.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(packageRoot, '..');
const distRoot = path.join(packageRoot, 'dist');

const expectedKeys = Object.keys(docMap);
const forbiddenPatterns = [
  /<Steps\b/,
  /<Step\b/,
  /<Tabs\b/,
  /<Tab\b/,
  /<Accordion\b/,
  /<AccordionGroup\b/,
  /<Card\b/,
  /<CardGroup\b/,
  /<Columns\b/,
  /<Callout\b/,
  /<Note\b/,
  /<Tip\b/,
  /<Warning\b/,
  /<Video\b/,
  /{\s*\/\*/,
  /^:{3,}/m,
  /^---$/m,
  /class(?:Name)?=["'][^"']*\bhide\b[^"']*["']/,
  /]\(\/(?:zh|en)\//,
  /href=["']\/(?:zh|en)\//,
  /api\.flascat\.cloud/
];

async function loadDocs(locale) {
  const file = path.join(distRoot, 'esm', `${locale}.js`);
  if (!fs.existsSync(file)) {
    throw new Error(`Missing build output: ${file}`);
  }
  const mod = await import(`${pathToFileURL(file).href}?t=${Date.now()}`);
  return mod.default;
}

function getSourceDescription(locale, entry) {
  const absolute = path.resolve(repoRoot, locale, entry);
  if (!fs.existsSync(absolute)) return '';

  const raw = fs.readFileSync(absolute, 'utf8');
  const frontmatter = raw.match(/^---\n([\s\S]*?)\n---/);
  if (!frontmatter) return '';

  const match = frontmatter[1].match(/^description:\s*(?:"([^"]*)"|'([^']*)'|(.+?))\s*$/m);
  return (match?.[1] || match?.[2] || match?.[3] || '').trim();
}

function readSourceIfPresent(locale, entry) {
  const absolute = path.resolve(repoRoot, locale, entry);
  return fs.existsSync(absolute) ? fs.readFileSync(absolute, 'utf8') : '';
}

function getSourceAnchorIds(locale, entry) {
  const absolute = path.resolve(repoRoot, locale, entry);
  if (!fs.existsSync(absolute)) return [];

  const raw = fs.readFileSync(absolute, 'utf8');
  return [...raw.matchAll(/<span\b[^>]*\bid=["']([^"']+)["'][^>]*>/g)].map((match) => match[1]);
}

function findIndentedMarkdown(value) {
  const lines = value.split('\n');
  const offenders = [];
  let inFence = false;

  lines.forEach((line, index) => {
    if (line.trimStart().startsWith('```')) {
      inFence = !inFence;
      return;
    }
    if (!inFence && /^ {4,}\S/.test(line) && !/^ {2,}([-*+] |\d+\. )/.test(line)) {
      offenders.push(index + 1);
    }
  });

  return offenders;
}

function findFlattenedNestedLists(value) {
  const lines = value.split('\n');
  const offenders = [];
  let inFence = false;

  lines.forEach((line, index) => {
    if (line.trimStart().startsWith('```')) {
      inFence = !inFence;
      return;
    }

    const current = line.trim();
    const next = lines[index + 1] || '';
    if (!inFence && /^\d+\.\s+.*[：:]$/.test(current) && /^[-*+]\s+/.test(next)) {
      offenders.push(index + 2);
    }
  });

  return offenders;
}

function findMarkdownTables(value) {
  const lines = value.split('\n');
  const offenders = [];
  let inFence = false;

  lines.forEach((line, index) => {
    if (line.trimStart().startsWith('```')) {
      inFence = !inFence;
      return;
    }
    const next = lines[index + 1]?.trim() || '';
    if (!inFence && line.trim().includes('|') && /^(\|?\s*:?-+:?\s*){2,}\|?$/.test(next)) {
      offenders.push(index + 1);
    }
  });

  return offenders;
}

function findMalformedHtmlTables(value) {
  const errors = [];
  const tables = value.match(/<table>[\s\S]*?<\/table>/g) || [];
  tables.forEach((table, tableIndex) => {
    const headerColumns = (table.match(/<th>/g) || []).length;
    const rows = [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].slice(1);
    rows.forEach((row, rowIndex) => {
      const columns = (row[1].match(/<td>/g) || []).length;
      if (columns !== headerColumns) {
        errors.push(`table ${tableIndex + 1} row ${rowIndex + 1} has ${columns}/${headerColumns} columns`);
      }
    });
  });

  const openTables = (value.match(/<table>/g) || []).length;
  const closeTables = (value.match(/<\/table>/g) || []).length;
  if (openTables !== closeTables) {
    errors.push(`table open/close mismatch ${openTables}/${closeTables}`);
  }

  return errors;
}

function checkLocale(locale, docs) {
  const errors = [];
  const keys = Object.keys(docs);
  for (const key of expectedKeys) {
    if (!docs[key]) errors.push(`${locale}: missing key ${key}`);
  }
  for (const key of keys) {
    if (!expectedKeys.includes(key) && !optionalMissingKeys.includes(key)) {
      errors.push(`${locale}: unexpected key ${key}`);
    }
  }
  for (const [key, value] of Object.entries(docs)) {
    const firstLine = value.split('\n').find((line) => line.trim()) || '';
    if (getSourceDescription(locale, docMap[key]) && /^#{1,6}\s/.test(firstLine.trim())) {
      errors.push(`${locale}: ${key} starts with a heading before its description`);
    }

    for (const pattern of forbiddenPatterns) {
      if (pattern.test(value)) {
        errors.push(`${locale}: ${key} still contains ${pattern}`);
      }
    }
    const indentedLines = findIndentedMarkdown(value);
    if (indentedLines.length > 0) {
      errors.push(`${locale}: ${key} has indented Markdown outside code fences at lines ${indentedLines.slice(0, 5).join(', ')}`);
    }

    const flattenedListLines = findFlattenedNestedLists(value);
    if (flattenedListLines.length > 0) {
      errors.push(`${locale}: ${key} may have flattened nested lists at lines ${flattenedListLines.slice(0, 5).join(', ')}`);
    }

    const tableLines = findMarkdownTables(value);
    if (tableLines.length > 0) {
      errors.push(`${locale}: ${key} still has Markdown tables at lines ${tableLines.slice(0, 5).join(', ')}`);
    }

    const malformedTables = findMalformedHtmlTables(value);
    if (malformedTables.length > 0) {
      errors.push(`${locale}: ${key} has malformed HTML tables: ${malformedTables.slice(0, 5).join('; ')}`);
    }

    const stepErrors = findStepErrors(value, countStepBlocks(readSourceIfPresent(locale, docMap[key])));
    if (stepErrors.length > 0) {
      errors.push(`${locale}: ${key} has inconsistent steps: ${stepErrors.join('; ')}`);
    }

    const placeholderErrors = findPlaceholderErrors(value);
    if (placeholderErrors.length > 0) {
      errors.push(`${locale}: ${key} has non-canonical placeholders: ${placeholderErrors.slice(0, 5).join('; ')}`);
    }

    const tildeErrors = findTildeErrors(value);
    if (tildeErrors.length > 0) {
      errors.push(`${locale}: ${key} has strikethrough-prone tildes: ${tildeErrors.slice(0, 5).join('; ')}`);
    }

    const spanLines = findIntegrationUrlSpans(readSourceIfPresent(locale, docMap[key]));
    if (spanLines.length > 0) {
      errors.push(`${locale}: ${key} gives the push URL through an integration_url span (stripped by the build) at lines ${spanLines.slice(0, 5).join(', ')}; use {integration_url}`);
    }

    const missingAnchors = getSourceAnchorIds(locale, docMap[key]).filter((id) => !value.includes(`<a id="${id}"></a>`));
    if (missingAnchors.length > 0) {
      errors.push(`${locale}: ${key} is missing explicit anchors: ${missingAnchors.slice(0, 5).join(', ')}`);
    }
  }
  return errors;
}

const zh = await loadDocs('zh');
const en = await loadDocs('en');
const errors = [...checkLocale('zh', zh), ...checkLocale('en', en)];

if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exit(1);
}

console.log(`Compatibility check passed: ${expectedKeys.length} keys for zh/en.`);
