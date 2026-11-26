import { describe, expect, it } from 'vitest';
import { PART_FACTORIES } from '@sim/project';
import { PART_DOCS } from './part-docs';
import { PART_DOCS_EN } from './part-docs-en';

describe('part docs', () => {
  it('every part type has documentation', () => {
    const missing = Object.keys(PART_FACTORIES).filter((t) => !PART_DOCS[t]);
    expect(missing).toEqual([]);
  });

  it('every doc has purpose and sample code', () => {
    for (const [type, doc] of Object.entries(PART_DOCS)) {
      expect(doc.purpose.length, type).toBeGreaterThan(10);
      expect(doc.code.length, type).toBeGreaterThan(10);
    }
  });

  it('English docs cover exactly the same parts and keep the sample code', () => {
    expect(Object.keys(PART_DOCS_EN).sort()).toEqual(Object.keys(PART_DOCS).sort());
    for (const [type, doc] of Object.entries(PART_DOCS_EN)) {
      expect(doc.purpose.length, type).toBeGreaterThan(10);
      expect(doc.code.length, type).toBeGreaterThan(10);
    }
  });
});
