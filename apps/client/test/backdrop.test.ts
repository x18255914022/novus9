import { describe, expect, it } from 'vitest';
import { backdropStars } from '../src/scenes/backdrop';

describe('звёздная пыль фона шахты', () => {
  it('детерминирована: перерисовка фона не переставляет звёзды', () => {
    expect(backdropStars()).toEqual(backdropStars());
  });

  it('все точки лежат внутри кадра', () => {
    for (const star of backdropStars()) {
      expect(star.x).toBeGreaterThanOrEqual(0);
      expect(star.x).toBeLessThanOrEqual(1);
      expect(star.y).toBeGreaterThanOrEqual(0);
      expect(star.y).toBeLessThanOrEqual(1);
    }
  });

  it('звёзды сдержанные: не ярче тусклого акцента и не спорят с жилами', () => {
    const stars = backdropStars();
    expect(stars).toHaveLength(90);
    for (const star of stars) {
      expect(star.alpha).toBeLessThan(0.6);
      expect(star.radius).toBeLessThanOrEqual(3);
    }
    // Большинство — тусклые точки, мягких пылинок и искр — меньшинство.
    const faint = stars.filter((star) => star.radius <= 1.2);
    expect(faint.length).toBeGreaterThan(stars.length * 0.7);
  });
});
