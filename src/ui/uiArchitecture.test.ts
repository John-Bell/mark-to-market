import { describe, expect, it } from 'vitest';

const tsxSources = import.meta.glob<string>(
  ['../**/*.tsx', '!../**/*.test.tsx'],
  {
    query: '?raw',
    import: 'default',
    eager: true,
  },
);

describe('UI Architectural & Thinness Guardrails', () => {
  it('loads all production .tsx modules', () => {
    const files = Object.keys(tsxSources);
    expect(files.length).toBeGreaterThanOrEqual(8);
  });

  it('forbids direct imports from src/domain/accounting/ledger inside .tsx files', () => {
    const violations: string[] = [];

    for (const [filePath, source] of Object.entries(tsxSources)) {
      if (
        /from\s+['"][^'"]*domain\/accounting(?:\/ledger)?['"]/.test(source)
      ) {
        violations.push(
          `${filePath}: .tsx component must not import from domain/accounting or ledger directly`,
        );
      }
    }

    expect(violations).toEqual([]);
  });

  it('forbids packId equality branching and hardcoded £ or / 52 literals in production .tsx files', () => {
    const violations: string[] = [];

    for (const [filePath, source] of Object.entries(tsxSources)) {
      if (/\bpackId\s*(?:===|!==|==|!=)/.test(source)) {
        violations.push(`${filePath}: forbidden packId === branching`);
      }
      if (/£/.test(source)) {
        violations.push(`${filePath}: hardcoded £ currency symbol in .tsx`);
      }
      if (/Week\s+[^\n]*\/\s*52/.test(source)) {
        violations.push(`${filePath}: hardcoded Week X / 52 string in .tsx`);
      }
    }

    expect(violations).toEqual([]);
  });
});
