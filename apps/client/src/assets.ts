/// <reference types="vite/client" />

const files = import.meta.glob('./assets/*.png', { eager: true, query: '?inline', import: 'default' }) as Record<string, string>;

/** Ключи ассетов. Пустой манифест означает процедурную отрисовку. */
export const ASSETS: Record<string, string> = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.replace(/^.*\/assets\//, '').replace(/\.png$/, ''), url])
);

/** Иконка по ключу; пустая строка, если ассета нет — тогда остаётся текст. */
export function icon(key: string, size = 16): string {
  const src = ASSETS[key];
  return src ? `<img class="icon" src="${src}" width="${size}" height="${size}" alt="" aria-hidden="true">` : '';
}
