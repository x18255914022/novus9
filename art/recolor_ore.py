"""Перекраска иконок руды и усилителей под палитру «Sci-Fi Терминала».

Спрайты приезжают в репозиторий уже покрашенными по рампе из восьми ступеней:
у каждой группы своя рампа, у `black` — тёмная, у усилителей — свои (у `might`
верхние ступени уходят в оранжевый, у `precision` — в голубой, у `flow` — в мятный).

Скрипт не генерирует новый арт: он переносит существующую рампу на новый базовый
цвет. Пиксельная сетка, силуэты и прозрачность не меняются — меняются только цвета.

Запуск:  python art/recolor_ore.py [--check]
"""

from __future__ import annotations

import colorsys
import os
import sys
from collections import Counter

from PIL import Image

ASSETS = os.path.join('apps', 'client', 'src', 'assets')
OUT_SHEET = os.path.join('art', 'ore-recolor-compare.png')

# Группы иконок: имя -> шаблон файла с уровнем.
GROUPS: dict[str, str] = {
    'red': 'ore-red-%d.png',
    'blue': 'ore-blue-%d.png',
    'green': 'ore-green-%d.png',
    'black': 'ore-black-%d.png',
    'rare': 'ore-rare-%d.png',
    'might': 'enhancer-might-%d.png',
    'precision': 'enhancer-precision-%d.png',
    'flow': 'enhancer-flow-%d.png',
    'resonance': 'enhancer-resonance-%d.png',
}

# Базовый цвет, из которого построена рампа: старый (в репозитории) и новый (канон).
OLD_BASE: dict[str, str] = {
    'red': '#ff5a4f',
    'blue': '#4fa8ff',
    'green': '#4fe38a',
    'black': '#a9b4d0',
    'rare': '#ffd24f',
    'might': '#ff5a4f',
    'precision': '#4fa8ff',
    'flow': '#4fe38a',
    'resonance': '#b47cff',
}
NEW_BASE: dict[str, str] = {
    'red': '#E85D55',
    'blue': '#3CA7D6',
    'green': '#3CC68A',
    'black': '#B8CADF',
    'rare': '#E6B85C',
    'might': '#E85D55',
    'precision': '#3CA7D6',
    'flow': '#3CC68A',
    'resonance': '#7C5CE0',
}

# Рампа, запечённая в текущих PNG. Сверяется с фактической, чтобы скрипт нельзя
# было запустить дважды и испортить спрайты.
EXPECTED_RAMP: dict[str, list[str]] = {
    'red': ['#1F0B09', '#451815', '#6D2622', '#9F3831', '#D44B42', '#FF675D', '#FF9F98', '#FFDEDC'],
    'blue': ['#09141F', '#152D45', '#22486D', '#31699F', '#428CD4', '#5DAFFF', '#98CDFF', '#DCEEFF'],
    'green': ['#091B11', '#153D25', '#22613B', '#318D56', '#42BC72', '#5DE593', '#98EFBB', '#DCF9E8'],
    'black': ['#04060C', '#0A0D16', '#0F1421', '#1A2132', '#273047', '#404B66', '#6E7A97', '#C6D0E8'],
    'rare': ['#1F1909', '#453815', '#6D5A22', '#9F8331', '#D4AE42', '#FFD65D', '#FFE598', '#FFF6DC'],
    'might': ['#1C0504', '#320A08', '#480F0C', '#741D16', '#A83026', '#FC584D', '#FF9545', '#FFE0A8'],
    'precision': ['#04101F', '#071C33', '#0B2948', '#143D69', '#235A95', '#4DA5FB', '#5AD9FF', '#D8F5FF'],
    'flow': ['#04180C', '#082814', '#0D381C', '#155B2D', '#228746', '#4DDF87', '#90F2B6', '#E8FFF1'],
    'resonance': ['#0C0618', '#170B27', '#231036', '#381B59', '#573089', '#B079FA', '#D4AFFF', '#F6ECFF'],
}

# Формула рампы руды: базовый цвет умножается на коэффициент, затем смещается к белому.
ORE_MULT = [0.118, 0.268, 0.429, 0.622, 0.833]
ORE_WHITE = [0.079, 0.416, 0.800]


def hex_rgb(value: str) -> tuple[int, int, int]:
    value = value.lstrip('#')
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def rgb_hex(rgb: tuple[int, int, int]) -> str:
    return '#%02X%02X%02X' % rgb


def luminance(rgb: tuple[int, int, int]) -> float:
    r, g, b = rgb
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def to_hsl(rgb: tuple[int, int, int]) -> tuple[float, float, float]:
    r, g, b = (channel / 255 for channel in rgb)
    high, low = max(r, g, b), min(r, g, b)
    lightness = (high + low) / 2
    if high == low:
        return 0.0, 0.0, lightness
    delta = high - low
    saturation = delta / (2 - high - low) if lightness > 0.5 else delta / (high + low)
    if high == r:
        hue = ((g - b) / delta) % 6
    elif high == g:
        hue = (b - r) / delta + 2
    else:
        hue = (r - g) / delta + 4
    return hue * 60, saturation, lightness


def from_hsl(hue: float, saturation: float, lightness: float) -> tuple[int, int, int]:
    hue = hue % 360
    chroma = (1 - abs(2 * lightness - 1)) * saturation
    second = chroma * (1 - abs((hue / 60) % 2 - 1))
    match = lightness - chroma / 2
    if hue < 60:
        raw = (chroma, second, 0.0)
    elif hue < 120:
        raw = (second, chroma, 0.0)
    elif hue < 180:
        raw = (0.0, chroma, second)
    elif hue < 240:
        raw = (0.0, second, chroma)
    elif hue < 300:
        raw = (second, 0.0, chroma)
    else:
        raw = (chroma, 0.0, second)
    return tuple(int(round((value + match) * 255)) for value in raw)


def retint(stop: tuple[int, int, int], old_base: tuple[int, int, int], new_base: tuple[int, int, int]) -> tuple[int, int, int]:
    """Переносит ступень рампы на новый базовый цвет, сохраняя характер рампы.

    Оттенок сохраняет сдвиг относительно базового цвета, поэтому тёплые и холодные
    подсветки усилителей остаются такими же. Светлота ниже базовой цвета тянется
    пропорционально, выше — к белому. Насыщенность масштабируется вместе с базой.
    """
    hue, saturation, lightness = to_hsl(stop)
    old_hue, old_saturation, old_lightness = to_hsl(old_base)
    new_hue, new_saturation, new_lightness = to_hsl(new_base)
    new_stop_hue = new_hue + (hue - old_hue)
    if lightness <= old_lightness:
        new_lightness_stop = lightness * (new_lightness / old_lightness) if old_lightness else lightness
    else:
        span = (lightness - old_lightness) / (1 - old_lightness)
        new_lightness_stop = new_lightness + (1 - new_lightness) * span
    new_saturation_stop = saturation * (new_saturation / old_saturation) if old_saturation else saturation
    return from_hsl(new_stop_hue, min(1.0, max(0.0, new_saturation_stop)), min(1.0, max(0.0, new_lightness_stop)))


def recover_ramp(files: list[str]) -> list[tuple[int, int, int]]:
    colors: set[tuple[int, int, int]] = set()
    for name in files:
        image = Image.open(os.path.join(ASSETS, name)).convert('RGBA')
        for pixel, _ in Counter(image.getdata()).items():
            if pixel[3] > 0:
                colors.add(pixel[:3])
    return sorted(colors, key=luminance)


def formula_ramp(base: str) -> list[tuple[int, int, int]]:
    r, g, b = hex_rgb(base)
    stops = [(int(round(r * k)), int(round(g * k)), int(round(b * k))) for k in ORE_MULT]
    for t in ORE_WHITE:
        stops.append((int(round(r + (255 - r) * t)), int(round(g + (255 - g) * t)), int(round(b + (255 - b) * t))))
    return stops


def main(check_only: bool) -> int:
    failures: list[str] = []
    for group, pattern in GROUPS.items():
        files = [pattern % level for level in range(1, 6)]
        ramp = recover_ramp(files)
        expected = [hex_rgb(value) for value in EXPECTED_RAMP[group]]
        if ramp != expected:
            failures.append(f'{group}: рампа в файлах не совпадает с эталонной')
            continue
        # Сверка формулы: для руды рампа обязана быть построена от ORE_HEX.
        if group in ('red', 'blue', 'green', 'rare'):
            formula = formula_ramp(OLD_BASE[group])
            error = max(max(abs(a - b) for a, b in zip(left, right)) for left, right in zip(ramp, formula))
            print(f'  {group}: отклонение от формулы рампы — {error}/255 по каналу')
            if error > 2:
                failures.append(f'{group}: рампа не соответствует формуле (отклонение {error})')
        # Перенос рампы на новый базовый цвет.
        old_base = hex_rgb(OLD_BASE[group])
        new_base = hex_rgb(NEW_BASE[group])
        mapping = {stop: retint(stop, old_base, new_base) for stop in ramp}
        # Round-trip: перенос со старым базовым цветом обязан вернуть исходные цвета.
        for stop in ramp:
            back = retint(stop, old_base, old_base)
            if max(abs(a - b) for a, b in zip(stop, back)) > 1:
                failures.append(f'{group}: round-trip не воспроизводит ступень {rgb_hex(stop)}')
                break
        print(f'  {group}: {OLD_BASE[group]} -> {NEW_BASE[group]}')
        for stop, fresh in mapping.items():
            print(f'      {rgb_hex(stop)} -> {rgb_hex(fresh)}')
        if check_only:
            continue
        for name in files:
            path = os.path.join(ASSETS, name)
            image = Image.open(path).convert('RGBA')
            pixels = list(image.getdata())
            out = []
            for pixel in pixels:
                if pixel[3] == 0:
                    out.append(pixel)
                    continue
                rgb = pixel[:3]
                if rgb not in mapping:
                    nearest = min(mapping, key=lambda stop: sum((a - b) ** 2 for a, b in zip(stop, rgb)))
                    rgb = mapping[nearest]
                out.append((rgb[0], rgb[1], rgb[2], pixel[3]))
            image.putdata(out)
            image.save(path)
    if failures:
        print('ОШИБКИ:')
        for failure in failures:
            print('  ' + failure)
        return 1
    print('Готово.' if not check_only else 'Проверка пройдена.')
    return 0


if __name__ == '__main__':
    sys.exit(main('--check' in sys.argv))
