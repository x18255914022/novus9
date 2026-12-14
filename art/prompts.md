# Промпты для арта

Стиль всех генераций: crisp pixel art, limited palette, dark space sci-fi, no text, transparent background.
Все запросы — на английском, ровно в той форме, в которой уходят в `connector__matrix__generate_image`.
JSON-файлы рядом (`art/requests/<name>.json`) содержат те же промпты и параметры: по ним генерацию
можно повторить.

| Файл | aspect_ratio | Запрос |
|---|---|---|
| `asteroid.png` | 1:1 | A single rocky asteroid with glowing mineral veins, top-down view, centered, crisp pixel art, dark space sci-fi, limited palette, transparent background, no text |
| `ore.png` | 3:1 | A horizontal strip of 5 separate ore chunk icons in a row, equal spacing: red, blue, green, dark grey, golden rare; crisp pixel art, limited palette, transparent background, no text, no frames |
| `enhancers.png` | 3:1 | A horizontal strip of 4 separate glowing crystal socket icons in a row: red power, blue precision, green flow, dark resonance; crisp pixel art, transparent background, no text |
| `structures.png` | 3:1 | A horizontal strip of 4 separate small base building icons in a row: storage silo, energy reactor, antenna station, teleporter pad; crisp pixel art, transparent background, no text |
| `drills.png` | 3:1 | A horizontal strip of 5 separate mining drill icons in a row, equal spacing, each icon centered inside its own equal-width fifth of the canvas with clear gaps between icons and clear margins at both ends, from simple to advanced (pickaxe, hand drill, drill rig, tracked drill, advanced drill); crisp pixel art, transparent background, no text |
| `weapons-crystal.png` | 3:1 | A horizontal strip of 3 separate sci-fi weapon icons in a row: blade, rifle, heavy cannon; equal spacing, each icon centered inside its own equal-width third of the canvas with clear gaps and clear margins at both ends; red industrial style; crisp pixel art, transparent background, no text |
| `weapons-vortex.png` | 3:1 | A horizontal strip of 3 separate sci-fi weapon icons in a row: blade, rifle, heavy cannon; blue sleek style; crisp pixel art, transparent background, no text |
| `weapons-shadow.png` | 3:1 | A horizontal strip of 3 separate sci-fi weapon icons in a row: blade, rifle, heavy cannon; green shadowy style; crisp pixel art, transparent background, no text |
| `base-crystal.png` | 9:16 | Interior of a small asteroid base hall, red industrial faction style, dark, low contrast background, crisp pixel art, limited palette, no text, no characters |
| `base-vortex.png` | 9:16 | Interior of a small asteroid base hall, blue sleek faction style, dark, low contrast background, crisp pixel art, limited palette, no text, no characters |
| `base-shadow.png` | 9:16 | Interior of a small asteroid base hall, green shadowy faction style, dark, low contrast background, crisp pixel art, limited palette, no text, no characters |

Астероид и фоны баз уменьшаются без нарезки (256×256 и 360×640), полосы делятся на кадры 32×32
скриптом `normalize_sprite_strip.py` из плагина game-studio.

## Перегенерации

Первые полосы `drills.png` и `weapons-crystal.png` нарезались по краям кадров: иконки не
попадали в равные доли картинки, поэтому на стыке слотов у кадра срезалась часть силуэта
(у буров — рукоять кирки в первом кадре и обрезок во втором). Обе полосы перегенерированы один
раз с явным требованием «each icon centered inside its own equal-width cell» и проверены по
bbox содержимого в каждом слоте: после перегенерации ни один кадр не касается границы слота.
Остальные полосы приняты с первой попытки.

## Прозрачность

Модель рисует «шахматку» прозрачности пикселями, а не отдаёт альфа-канал (в сырых файлах
`alpha = 255` по всей площади). Поэтому каждая полоса и астероид дополнительно прошли
`connector__matrix__remove_image_background` (отдельный инструмент из того же коннектора):
`art/raw/<name>.png` — сырая генерация, `art/raw/<name>-cut.png` — она же с настоящей альфой.
Фоны баз вырезать не нужно, они непрозрачные по замыслу.

## Отличие от брифа

Бриф задаёт для полос 5:1 и 4:1, но `connector__matrix__generate_image` принимает `aspect_ratio`
только в диапазоне от 1:3 до 3:1. Полосы сгенерированы в 3:1: кадры всё равно нарезаются по числу
слотов, поэтому 5 иконок в полосе дают более узкие ячейки, а не другой результат.

Из тех же ограничений схемы в каждый запрос добавлены `output_format: png` (по умолчанию модель
отдаёт jpeg, а прозрачность нужна для иконок) и `area: 2K` (хватает для иконок 32×32 и фонов
360×640).
