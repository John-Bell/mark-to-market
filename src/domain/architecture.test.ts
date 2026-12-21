import { describe, expect, it } from 'vitest';

const ALLOWED_EXTERNAL_PACKAGES = new Set<string>(['zod']);

const domainSources = import.meta.glob<string>(
  ['./**/*.ts', '!./**/*.test.ts', '!./__tests__/**'],
  {
    query: '?raw',
    import: 'default',
    eager: true,
  },
);

/**
 * Strips comments while preserving string/template literals and newlines
 * so line-anchored import/export extraction sees real specifiers only.
 */
function stripComments(source: string): string {
  let out = '';
  let i = 0;
  const len = source.length;
  const templateBraceDepths: number[] = [];

  while (i < len) {
    const ch = source[i]!;
    const next = source[i + 1];

    // Line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < len) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < len) {
        const c = source[i]!;
        out += c;
        i += 1;
        if (c === '\\' && i < len) {
          out += source[i]!;
          i += 1;
        } else if (c === quote) {
          break;
        }
      }
      continue;
    }

    // Template literal start or resume after closing `}` of `${...}`
    if (ch === '`') {
      out += ch;
      i += 1;
      while (i < len) {
        const c = source[i]!;
        if (c === '\\' && i + 1 < len) {
          out += c + source[i + 1]!;
          i += 2;
          continue;
        }
        if (c === '$' && source[i + 1] === '{') {
          out += '${';
          i += 2;
          templateBraceDepths.push(1);
          break;
        }
        out += c;
        i += 1;
        if (c === '`') {
          break;
        }
      }
      continue;
    }

    if (templateBraceDepths.length > 0) {
      if (ch === '{') {
        templateBraceDepths[templateBraceDepths.length - 1]! += 1;
      } else if (ch === '}') {
        templateBraceDepths[templateBraceDepths.length - 1]! -= 1;
        if (templateBraceDepths[templateBraceDepths.length - 1] === 0) {
          templateBraceDepths.pop();
          out += '}';
          i += 1;
          // Continue scanning the enclosing template literal
          while (i < len) {
            const c = source[i]!;
            if (c === '\\' && i + 1 < len) {
              out += c + source[i + 1]!;
              i += 2;
              continue;
            }
            if (c === '$' && source[i + 1] === '{') {
              out += '${';
              i += 2;
              templateBraceDepths.push(1);
              break;
            }
            out += c;
            i += 1;
            if (c === '`') {
              break;
            }
          }
          continue;
        }
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Strips comments and string/template literal text contents (while keeping
 * `${...}` template expressions intact) so English prose inside error messages
 * never triggers false positives on global or identifier checks.
 */
function stripCommentsAndStrings(source: string): string {
  let out = '';
  let i = 0;
  const len = source.length;
  const templateBraceDepths: number[] = [];

  const scanTemplateBody = () => {
    while (i < len) {
      const c = source[i]!;
      if (c === '\\' && i + 1 < len) {
        out += '  ';
        i += 2;
        continue;
      }
      if (c === '$' && source[i + 1] === '{') {
        out += '${';
        i += 2;
        templateBraceDepths.push(1);
        return;
      }
      if (c === '`') {
        out += '`';
        i += 1;
        return;
      }
      out += c === '\n' ? '\n' : ' ';
      i += 1;
    }
  };

  while (i < len) {
    const ch = source[i]!;
    const next = source[i + 1];

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < len) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += quote;
      i += 1;
      while (i < len) {
        const c = source[i]!;
        i += 1;
        if (c === '\\' && i < len) {
          out += '  ';
          i += 1;
        } else if (c === quote) {
          out += quote;
          break;
        } else {
          out += c === '\n' ? '\n' : ' ';
        }
      }
      continue;
    }

    if (ch === '`') {
      out += '`';
      i += 1;
      scanTemplateBody();
      continue;
    }

    if (templateBraceDepths.length > 0) {
      if (ch === '{') {
        templateBraceDepths[templateBraceDepths.length - 1]! += 1;
      } else if (ch === '}') {
        templateBraceDepths[templateBraceDepths.length - 1]! -= 1;
        if (templateBraceDepths[templateBraceDepths.length - 1] === 0) {
          templateBraceDepths.pop();
          out += '}';
          i += 1;
          scanTemplateBody();
          continue;
        }
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

function extractModuleSpecifiers(source: string): string[] {
  const withoutComments = stripComments(source);
  const specifiers: string[] = [];

  const patterns: readonly RegExp[] = [
    /^[ \t]*import(?:\s+type)?\s+[^;]*?\s+from\s+['"]([^'"]+)['"]/gm,
    /^[ \t]*import\s+['"]([^'"]+)['"]/gm,
    /^[ \t]*export(?:\s+type)?\s+[^;]*?\s+from\s+['"]([^'"]+)['"]/gm,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];

  for (const pattern of patterns) {
    for (const match of withoutComments.matchAll(pattern)) {
      const spec = match[1];
      if (spec) {
        specifiers.push(spec);
      }
    }
  }

  return specifiers;
}

function resolvesInsideDomain(
  filePath: string,
  relativeSpecifier: string,
): boolean {
  const normalizedFile = filePath.replace(/^\.\//, '');
  const dirParts = normalizedFile.split('/').slice(0, -1);
  const stack = [...dirParts];

  for (const segment of relativeSpecifier.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      if (stack.length === 0) {
        return false;
      }
      stack.pop();
    } else {
      stack.push(segment);
    }
  }

  return true;
}

function extractPackageName(specifier: string): string {
  if (specifier.startsWith('@')) {
    const [scope, pkg] = specifier.split('/');
    return pkg ? `${scope}/${pkg}` : specifier;
  }
  return specifier.split('/')[0] ?? specifier;
}

interface ForbiddenRule {
  readonly label: string;
  readonly pattern: RegExp;
}

const FORBIDDEN_RUNTIME_RULES: readonly ForbiddenRule[] = [
  { label: 'Math.random()', pattern: /\bMath\s*\.\s*random\s*\(/ },
  { label: 'Date.now()', pattern: /\bDate\s*\.\s*now\s*\(/ },
  { label: 'new Date()', pattern: /\bnew\s+Date\s*\(/ },
  { label: 'performance.now()', pattern: /\bperformance\s*\.\s*now\s*\(/ },
  {
    label: 'crypto.getRandomValues / crypto.randomUUID',
    pattern: /\bcrypto\s*\.\s*(?:getRandomValues|randomUUID)\s*\(/,
  },
  { label: 'window property access', pattern: /\bwindow\s*\./ },
  { label: 'typeof window', pattern: /\btypeof\s+window\b/ },
  { label: 'document property access', pattern: /\bdocument\s*\./ },
  { label: 'typeof document', pattern: /\btypeof\s+document\b/ },
  { label: 'localStorage', pattern: /\blocalStorage\b/ },
  { label: 'sessionStorage', pattern: /\bsessionStorage\b/ },
  { label: 'indexedDB', pattern: /\bindexedDB\b/ },
  { label: 'navigator property access', pattern: /\bnavigator\s*\./ },
  { label: 'typeof navigator', pattern: /\btypeof\s+navigator\b/ },
  {
    label: 'packId conditional/switch branching',
    pattern: /\b(?:if|while|switch)\s*\([^)]*\bpackId\b/,
  },
  {
    label: 'packId equality comparison (left-hand)',
    pattern: /\bpackId\s*(?:===|!==|==|!=)/,
  },
  {
    label: 'packId equality comparison (right-hand)',
    pattern: /(?:===|!==|==|!=)\s*(?:[A-Za-z_$][\w$]*\s*\.\s*)*packId\b/,
  },
  {
    label: 'packId string inspection',
    pattern:
      /\bpackId\s*\.\s*(?:startsWith|endsWith|includes|match|test|indexOf|toLowerCase|toUpperCase)\s*\(/,
  },
  {
    label: 'packId ternary branching',
    pattern: /\bpackId\b[^;,\n]*\?(?![.:])/,
  },
  {
    label: 'CommonJS require()',
    pattern: /\brequire\s*\(/,
  },
];

function auditDomainModule(filePath: string, source: string): string[] {
  const violations: string[] = [];

  for (const specifier of extractModuleSpecifiers(source)) {
    if (specifier.startsWith('.')) {
      if (!resolvesInsideDomain(filePath, specifier)) {
        violations.push(
          `${filePath}: relative import "${specifier}" escapes src/domain/`,
        );
      }
    } else if (
      specifier.startsWith('/') ||
      specifier.startsWith('~/') ||
      specifier.startsWith('@/')
    ) {
      violations.push(
        `${filePath}: non-relative path import "${specifier}" is not allowed inside src/domain/`,
      );
    } else {
      const pkg = extractPackageName(specifier);
      if (!ALLOWED_EXTERNAL_PACKAGES.has(pkg)) {
        violations.push(
          `${filePath}: external package "${specifier}" is not in the domain allowlist (${[...ALLOWED_EXTERNAL_PACKAGES].join(', ')})`,
        );
      }
    }
  }

  const codeOnly = stripCommentsAndStrings(source);
  for (const rule of FORBIDDEN_RUNTIME_RULES) {
    if (rule.pattern.test(codeOnly)) {
      violations.push(`${filePath}: forbidden ${rule.label}`);
    }
  }

  return violations;
}

describe('Domain Architectural & Purity Guardrails', () => {
  it('loads all production domain modules via import.meta.glob', () => {
    const files = Object.keys(domainSources).sort();
    expect(files.length).toBeGreaterThanOrEqual(12);
    expect(files).toContain('./rng.ts');
    expect(files).toContain('./accounting/ledger.ts');
    expect(files).toContain('./engine/advanceTurn.ts');
    expect(files).toContain('./market/generator.ts');
    expect(files).toContain('./market/catalysts.ts');
    expect(files).toContain('./schema/scenarioPack.ts');
  });

  it('enforces strict import boundaries, determinism, and zero packId branching across src/domain/', () => {
    const allViolations: string[] = [];

    for (const [filePath, source] of Object.entries(domainSources)) {
      allViolations.push(...auditDomainModule(filePath, source));
    }

    expect(allViolations).toEqual([]);
  });

  it('catches real violations while avoiding false positives on strings, comments, and multiline imports', () => {
    const cleanSnippet = `
      import {
        foo,
        bar,
      } from './localHelper';
      import { z } from 'zod';

      // Mentioning window.location, Math.random(), Date.now(), or packId === 'x' in a comment is harmless.
      export function validateWindow(packId: string) {
        const msg = "windowWeeks must stay within the allowed window; do not call Math.random() or localStorage";
        const tpl = \`window error for \${packId}: document.body is just text\`;
        return { packId, msg, tpl };
      }
    `;
    expect(auditDomainModule('./engine/sample.ts', cleanSnippet)).toEqual([]);

    const escapingImport = `import { db } from '../../db/db';`;
    expect(auditDomainModule('./engine/bad.ts', escapingImport)).toHaveLength(1);

    const disallowedPkg = `import Dexie from 'dexie';`;
    expect(auditDomainModule('./engine/bad.ts', disallowedPkg)).toHaveLength(1);

    const nonDeterministic = `
      const a = Math.random();
      const b = Date.now();
      const c = new Date();
      const d = performance.now();
      const e = crypto.randomUUID();
      const f = window.location.href;
      const g = document.title;
      const h = localStorage.getItem('k');
      const i = sessionStorage.getItem('k');
      const j = indexedDB.open('db');
      const k = navigator.userAgent;
      if (pack.packId === 'desk01-going-short') { console.log(a,b,c,d,e,f,g,h,i,j,k); }
    `;
    const found = auditDomainModule('./engine/bad.ts', nonDeterministic);
    expect(found.length).toBeGreaterThanOrEqual(12);
  });
});
