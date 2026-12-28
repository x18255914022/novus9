import { describe, expect, it } from 'vitest';
import { FACTIONS, FACTION_NAMES } from '@novus/shared';
import { FACTION_EPITHETS, factionMark } from '../src/ui/factions';

describe('фракционные эмблемы и девизы', () => {
  it('у каждой фракции своя эмблема с data-faction и без цветовых литералов', () => {
    const marks = FACTIONS.map((faction) => factionMark(faction, 24));
    for (const [index, faction] of FACTIONS.entries()) {
      expect(marks[index]).toContain('class="faction-mark"');
      expect(marks[index]).toContain(`data-faction="${faction}"`);
      expect(marks[index]).toContain('viewBox="0 0 48 48"');
      expect(marks[index]).toContain('aria-hidden="true"');
      expect(marks[index]).not.toContain('#');
    }
    expect(new Set(marks).size).toBe(FACTIONS.length);
  });

  it('размер эмблемы задаётся атрибутами width и height', () => {
    const mark = factionMark('shadow', 44);
    expect(mark).toContain('width="44"');
    expect(mark).toContain('height="44"');
  });

  it('у каждой фракции есть непустой уникальный девиз', () => {
    const epithets = FACTIONS.map((faction) => FACTION_EPITHETS[faction]);
    for (const faction of FACTIONS) {
      expect(FACTION_EPITHETS[faction].trim().length).toBeGreaterThan(0);
      expect(FACTION_NAMES[faction]).toBeTruthy();
    }
    expect(new Set(epithets).size).toBe(FACTIONS.length);
  });
});
