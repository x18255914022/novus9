import type { FactionId } from '@novus/shared';

/** Короткий девиз фракции в духе оригинальной RF Online. */
export const FACTION_EPITHETS: Record<FactionId, string> = {
  crystal: 'Машинная империя · сталь и порядок',
  vortex: 'Торговый союз · магия и технологии',
  shadow: 'Священный орден · культ Дайсона'
};

/**
 * Эмблемы фракций: векторные знаки в духе RF Online — шестерня Империи Акретия,
 * крылатый щит Федерации Беллато и священная октаграмма Альянса Кора. Графика
 * наследует currentColor, поэтому окрашивается фракционными CSS-переменными.
 */
const MARKS: Record<FactionId, string> = {
  crystal: `<g fill="none" stroke="currentColor">
  <circle cx="24" cy="24" r="14.5" stroke-width="3" />
  <circle cx="24" cy="24" r="9.5" stroke-width="1.4" stroke-opacity="0.5" />
</g>
<g stroke="currentColor" stroke-width="4" stroke-linecap="butt">
  <path d="M24 2.5v5.4M24 40.1v5.6M2.5 24h5.4M40.1 24h5.6M8.8 8.8l3.8 3.8M35.4 35.4l3.8 3.8M39.2 8.8l-3.8 3.8M12.6 35.4l-3.8 3.8" />
</g>
<path d="M24 14.6l8.1 4.7v9.4L24 33.4l-8.1-4.7v-9.4z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
<path d="M24 19l4.7 2.7v4.6L24 29l-4.7-2.7v-4.6z" fill="currentColor" />`,
  vortex: `<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
  <path d="M20.6 8.8L24 5.8l3.4 3" />
  <path d="M24 11.5l7.8 5.4v10.4c0 5.2-3.2 8.6-7.8 10.6-4.6-2-7.8-5.4-7.8-10.6V16.9z" fill="currentColor" fill-opacity="0.16" />
</g>
<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
  <path d="M15.8 20.6L4 15.2c2.5 4 6 6.4 11.8 7.7" />
  <path d="M15.8 25.9L4.8 22.2c2.3 3.6 5.7 5.7 11 6.5" />
  <path d="M15.8 31.2L7.4 29.8c1.9 2.6 4.6 4.3 8.4 4.9" />
</g>
<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" transform="matrix(-1 0 0 1 48 0)">
  <path d="M15.8 20.6L4 15.2c2.5 4 6 6.4 11.8 7.7" />
  <path d="M15.8 25.9L4.8 22.2c2.3 3.6 5.7 5.7 11 6.5" />
  <path d="M15.8 31.2L7.4 29.8c1.9 2.6 4.6 4.3 8.4 4.9" />
</g>
<path d="M24 16.4l2.5 5.1 5.1 2.5-5.1 2.5L24 31.6l-2.5-5.1L16.4 24l5.1-2.5z" fill="currentColor" fill-opacity="0.92" />`,
  shadow: `<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
  <circle cx="24" cy="24" r="19" stroke-opacity="0.35" />
  <rect x="11.8" y="11.8" width="24.4" height="24.4" rx="2.4" />
  <rect x="11.8" y="11.8" width="24.4" height="24.4" rx="2.4" transform="rotate(45 24 24)" />
</g>
<path d="M24 5.4a19 19 0 0 1 14.4 6.6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
<path d="M24 17.2l2.3 4.5 4.5 2.3-4.5 2.3L24 30.8l-2.3-4.5L17.2 24l4.5-2.3z" fill="currentColor" fill-opacity="0.95" />`
};

/** Инлайн-SVG эмблемы фракции; размер задаётся атрибутами width/height. */
export function factionMark(faction: FactionId, size = 24): string {
  return `<svg class="faction-mark" data-faction="${faction}" viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true" focusable="false">${MARKS[faction]}</svg>`;
}
