import Phaser from 'phaser';
import {
  CANVAS_COLORS,
  FACTION_RGB,
  ORE_HEX,
  ORE_RGB,
  UI_COLORS,
  asteroidSeed,
  asteroidShape,
  type FactionId,
  type MegaVein,
  type TapDrop
} from '@novus/shared';
import {
  asteroidArtRect,
  coreRadius,
  haloRadius,
  holoView,
  megaGeometry,
  neighbourCoreBound,
  veinHitRadius,
  ASTEROID_ART_KEY,
  ASTEROID_ART_URL,
  ASTEROID_BIG_SCALE,
  ASTEROID_CORE_RATIO,
  ASTEROID_FRAME_FLATTEN,
  ASTEROID_HALO_GAP,
  ASTEROID_MEGA_PULSE_MAX,
  ASTEROID_MEGA_PULSE_MIN,
  ASTEROID_REGION_ALPHA,
  ASTEROID_REGION_FILL_ALPHA,
  type AsteroidHoloView,
  type AsteroidView
} from '../asteroid';
import { play } from '../audio';
import { serverNow } from '../clock';
import type { Platform } from '../platform';
import { getSettings, prefersReducedMotion } from '../settings';
import { store } from '../store';
import { freeArea } from '../ui/layout';
import { drawMineBackdrop } from './backdrop';
import { computeMineGeometry, layoutForHud, type MineGeometry } from './mineLayout';

/**
 * Поле шахты: астероид, жилы, мега-жила и всплывающие «+N».
 *
 * Оформление перенесено из прототипа: радиальный фон,
 * кольца сканера, жила — мягкий ореол вокруг плотного ядра, мега-жила — золотое
 * кольцо с литерой «М». Игровая механика продакшена сохранена целиком: мега-жила
 * с HP, авто-тап, авто-скан, квоты и фонтаны добычи считаются как раньше.
 */

/** Подпись на канвасе: тёмная обводка, чтобы читалась поверх астероида. */
const TEXT_STROKE = UI_COLORS.canvas;
/** Дисплейный шрифт сцены: Tektur из styles/fonts.css, как в каноне. */
const DISPLAY_FONT = '"Tektur", "Inter", system-ui, sans-serif';
const MEGA_DEPTH = 10;
/**
 * Кольцо мега-жилы лежит под ядрами жил: соседняя жила не должна тонуть в золоте,
 * а её тап не должен уходить в мегу.
 */
const MEGA_RING_DEPTH = 1.5;
/**
 * Пульсирующее кольцо мега-жилы лежит поверх самого кольца: это чистый визуальный
 * слой, без зоны нажатия.
 */
const MEGA_PULSE_DEPTH = MEGA_RING_DEPTH + 0.1;
/** Тело-голограмма лежит над фоном и сканером, под жилами и рамкой фракции. */
const BODY_DEPTH = -10;
/** Линии областей месторождений — поверх тела, под жилами. */
const REGION_DEPTH = -9;

/** Насколько ореол раздувается на пульсе. */
const HALO_PULSE = 1.18;
/** Кольца сканера вокруг астероида. */
const SCANNER_NEAR = 1.18;
const SCANNER_FAR = 1.38;
/** Прозрачность ореола на пульсе: от и почти до. */
const HALO_ALPHA_MIN = 0.28;
const HALO_ALPHA_MAX = 0.44;

/** Место жилы на астероиде: ореол, ядро, зона нажатия и подпись. */
interface SpotView {
  /** Ореол: мягкое свечение вокруг жилы. */
  halo: Phaser.GameObjects.Arc;
  /** Ядро: плотный диск с тёмной обводкой. */
  core: Phaser.GameObjects.Arc;
  /** Зона нажатия: почти невидимый диск, но именно он ловит тап. */
  hit: Phaser.GameObjects.Arc;
  /** Остаток тапов под жилой. */
  label: Phaser.GameObjects.Text;
  /** Пульс ореола; на пустом месте он остановлен. */
  pulse: Phaser.Tweens.Tween;
}

export class MineScene extends Phaser.Scene {
  /** Места жил на астероиде: пустые тусклые, найденные радаром яркие. */
  private readonly spots: SpotView[] = [];
  /** Тело астероида: голограмма и её экранная проекция с областями. */
  private asteroidView: AsteroidHoloView | null = null;
  private asteroid: Phaser.GameObjects.Image | null = null;
  /** Границы областей месторождений поверх голограммы. */
  private regionLines: Phaser.GameObjects.Graphics | null = null;
  /** Id игрока, чей астероид сейчас нарисован: сменился — тело перестраивается. */
  private asteroidPlayerId: string | null = null;
  /** Радиальный фон сцены. */
  private backdrop: Phaser.GameObjects.Image | null = null;
  /** Кольца сканера вокруг астероида. */
  private scanner: Phaser.GameObjects.Graphics | null = null;
  /** Контуры пустых мест: обводка Arc даёт грубый многоугольник, Graphics — окружность. */
  private spotRings: Phaser.GameObjects.Graphics | null = null;
  private factionRing: Phaser.GameObjects.Graphics | null = null;
  private faction: FactionId | null = null;
  private readonly onLayout = () => this.layout();
  /** Золотое кольцо мега-жилы: его радиус равен зоне нажатия. */
  private megaRing: Phaser.GameObjects.Arc | null = null;
  /** Пульсирующее кольцо мега-жилы: визуальный слой без зоны нажатия. */
  private megaPulse: Phaser.GameObjects.Arc | null = null;
  /** Текущий радиус кольца мега-жилы: подпись и «-1 HP» встают над ним. */
  private megaRadius = 0;
  /** Плотное ядро мега-жилы. */
  private megaCore: Phaser.GameObjects.Arc | null = null;
  /** Литера «М» в ядре мега-жилы. */
  private megaMark: Phaser.GameObjects.Text | null = null;
  private megaLabel: Phaser.GameObjects.Text | null = null;
  private megaId: string | null = null;
  private centerX = 0;
  private centerY = 0;
  private radius = 0;
  private veinRadius = 0;
  /** Размеры окна, под которые собрана сцена: по ним видно, что раскладка не изменилась. */
  private layoutWidth = -1;
  private layoutHeight = -1;
  private unsubscribe: (() => void) | null = null;
  /** Когда последний раз показывали подсказку о блокировке тапа: не чаще раза в секунду. */
  private blockedAt = -10_000;
  /** Когда последний раз показывали подсказку «здесь нет жилы»: не чаще раза в полторы секунды. */
  private emptyHintAt = -10_000;

  constructor(private readonly platform: Platform) {
    super('mine');
  }

  /** Изображение голограммы грузится до создания сцены: тело рисуется сразу. */
  preload(): void {
    this.load.image(ASTEROID_ART_KEY, ASTEROID_ART_URL);
  }

  create(): void {
    this.layout();
    // Мега-жилу выдаёт сервер: сцена рисует её, как только та пришла в состоянии игрока.
    this.unsubscribe = store.subscribe(() => {
      this.syncAsteroid();
      this.syncFactionRing();
      this.syncVeins();
      this.syncMegaVein();
    });
    document.addEventListener('novus:layout', this.onLayout);
    this.scale.on('resize', this.onLayout);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.unsubscribe?.();
      document.removeEventListener('novus:layout', this.onLayout);
      this.scale.off('resize', this.onLayout);
    });
  }

  /**
   * Обратный отсчёт мега-жилы идёт кадр за кадром: состояние с сервера приходит
   * раз в несколько секунд, а игрок видит, сколько осталось ждать.
   */
  update(): void {
    this.syncMegaLabel();
  }

  /**
   * Поле рисуется в свободной области между чипами и панелью квоты. Размер окна
   * сменился — раскладка собирается заново под новую свободную область.
   *
   * HUD меняет высоту по ходу игры (гаснет подсказка, появляется «Принять бур» или
   * «Хранилище полно»). Пересобирать из-за этого поле целиком нельзя: жилы уезжают
   * из-под пальца, и тап по привычной точке промахивается. Поэтому при изменении
   * одного только HUD сцена поле не трогает, пока центры активных жил остаются в
   * свободной области, а если HUD накрыл жилу — сдвигает поле ровно на нахлёст
   * (радиус и масштаб прежние). Решение принимает layoutForHud.
   *
   * Если геометрия не изменилась, сцена не трогает ни одного объекта: игрок не должен
   * видеть мигания, а тап, попавший в момент перестроения, не должен терять цель.
   */
  private layout(force = false): void {
    const { width, height } = this.scale;
    const area = freeArea();
    const resized = width !== this.layoutWidth || height !== this.layoutHeight;
    if (!force && !resized && this.asteroidView) {
      const decision = layoutForHud(this.currentGeometry(), area, this.activeVeinYs());
      if (decision.kind === 'keep') return;
      if (decision.kind === 'nudge') {
        this.applyLayout({ ...this.currentGeometry(), centerY: decision.centerY });
        return;
      }
      // Сдвигом не уместиться — раскладка считается заново, как при смене окна.
    }
    const next = computeMineGeometry(width, height, area);
    const same =
      !force &&
      next.width === this.layoutWidth &&
      next.height === this.layoutHeight &&
      next.veinRadius === this.veinRadius &&
      next.radius === this.radius &&
      next.centerX === this.centerX &&
      next.centerY === this.centerY;
    if (same) return;
    this.applyLayout(next);
  }

  /** Текущая геометрия поля — то, что сцена рисует сейчас. */
  private currentGeometry(): MineGeometry {
    return {
      width: this.layoutWidth,
      height: this.layoutHeight,
      veinRadius: this.veinRadius,
      radius: this.radius,
      centerX: this.centerX,
      centerY: this.centerY
    };
  }

  /** Вертикали центров активных жил на экране: по ним видно, не накрыл ли их HUD. */
  private activeVeinYs(): number[] {
    const view = this.asteroidView;
    if (!view) return [];
    return (store.player?.veins ?? [])
      .map((vein) => view.nodes[vein.spot]?.y)
      .filter((y): y is number => typeof y === 'number');
  }

  /**
   * Перестраивает поле под новую геометрию.
   *
   * Объекты не уничтожаются и не создаются заново: текстура тела перерисовывается,
   * места жил переставляются и пересчитываются, рамки обновляются на месте.
   */
  private applyLayout(next: MineGeometry): void {
    this.layoutWidth = next.width;
    this.layoutHeight = next.height;
    this.veinRadius = next.veinRadius;
    this.radius = next.radius;
    this.centerX = next.centerX;
    this.centerY = next.centerY;

    this.drawBackdrop(next.width, next.height);
    this.drawScanner();
    this.drawAsteroid();
    if (!this.spotRings) this.spotRings = this.add.graphics().setDepth(3);
    this.syncSpots();
    this.syncFactionRing(true);
    this.syncVeins();
    this.syncMegaVein();
  }

  /**
   * Фон сцены: световая среда вокруг астероида — дымка ключевого света,
   * ореол за силуэтом, звёздная пыль и виньетка. Рисуется в Canvas-текстуру
   * модулем scenes/backdrop.ts и перерисовывается только при смене раскладки.
   */
  private drawBackdrop(width: number, height: number): void {
    const key = 'mine-backdrop';
    const existing = this.textures.exists(key) ? (this.textures.get(key) as Phaser.Textures.CanvasTexture) : null;
    const texture = existing ?? this.textures.createCanvas(key, width, height);
    if (!texture) return;
    // Текстура переиспользуется: меняется только её размер, содержимое перерисовывается.
    if (existing && (texture.width !== width || texture.height !== height)) texture.setSize(width, height);
    const ctx = texture.context;
    drawMineBackdrop(ctx, { width, height, centerX: this.centerX, centerY: this.centerY, radius: this.radius });
    texture.refresh();
    // Картинка фона — та же самая: пересоздавать её при каждой раскладке незачем.
    if (!this.backdrop) {
      this.backdrop = this.add.image(0, 0, key).setOrigin(0, 0).setDepth(-30);
    } else {
      this.backdrop.setPosition(0, 0).setOrigin(0, 0).setDepth(-30);
    }
  }

  /**
   * Кольца сканера вокруг астероида: сдержанная техническая рамка, как в каноне.
   * В 2.5D кольца — эллипсы, а пунктир Phaser не умеет, поэтому дальнее кольцо
   * собирается из хорд.
   */
  private drawScanner(): void {
    // Кольца сканера — тот же объект: раскладка приходит часто, а пересоздание
    // графики заново выглядит как мигание.
    const graphics = this.scanner ?? this.add.graphics().setDepth(-20);
    this.scanner = graphics;
    graphics.clear();
    const nearX = this.radius * SCANNER_NEAR;
    const nearY = nearX * ASTEROID_FRAME_FLATTEN;
    graphics.lineStyle(1, CANVAS_COLORS.primary, 0.13);
    graphics.strokeEllipse(this.centerX, this.centerY, nearX * 2, nearY * 2);
    graphics.lineStyle(1, CANVAS_COLORS.primary, 0.09);
    const segments = 48;
    const step = (Math.PI * 2) / segments;
    const farX = this.radius * SCANNER_FAR;
    const farY = farX * ASTEROID_FRAME_FLATTEN;
    for (let index = 0; index < segments; index++) {
      const from = index * step;
      const to = from + step * 0.55;
      graphics.lineBetween(
        this.centerX + Math.cos(from) * farX,
        this.centerY + Math.sin(from) * farY,
        this.centerX + Math.cos(to) * farX,
        this.centerY + Math.sin(to) * farY
      );
    }
  }

  /**
   * Тело астероида: голограмма из изображения, сплющенная под 2.5D-грань.
   * Живые объекты (жилы, мега-жила) остаются объектами Phaser поверх.
   */
  private drawAsteroid(): void {
    // Без игрока тела нет: поле пустое, пока не пришло состояние.
    const playerId = store.player?.id ?? null;
    // Запоминаем, чьё тело нарисовано: иначе первый же ответ сервера примет
    // уже нарисованное поле за чужое и принудительно перестроит его.
    this.asteroidPlayerId = playerId;
    if (!playerId) {
      this.asteroid?.destroy();
      this.asteroid = null;
      this.asteroidView = null;
      this.regionLines?.clear();
      return;
    }
    const shape = asteroidShape(asteroidSeed(playerId));
    const view = holoView(shape, this.centerX, this.centerY, this.radius);
    this.asteroidView = view;
    const rect = asteroidArtRect(this.centerX, this.centerY, this.radius);
    // Картинка тела — та же: пересоздавать её значило бы мигать на экране.
    if (!this.asteroid) {
      this.asteroid = this.add.image(rect.x, rect.y, ASTEROID_ART_KEY).setOrigin(0, 0).setDepth(BODY_DEPTH);
    }
    // Изображение ложится телом радиуса radius: центр тела совпадает с центром поля.
    this.asteroid.setPosition(rect.x, rect.y).setDisplaySize(rect.width, rect.height);
    this.drawRegions(view);
  }

  /**
   * Области месторождений: границы ячеек Вороного, разбивающих тело по кратерам.
   * Соседние области различаются шахматной заливкой, границы рисуются светлыми
   * линиями: на яркой голограмме обычный циан теряется. Каждый кратер — центр
   * своей области.
   */
  private drawRegions(view: AsteroidHoloView): void {
    if (!this.regionLines) this.regionLines = this.add.graphics().setDepth(REGION_DEPTH);
    const lines = this.regionLines;
    lines.clear();
    // Шахматная заливка: каждая вторая область чуть темнее — мозаика участков видна.
    lines.fillStyle(CANVAS_COLORS.canvas, ASTEROID_REGION_FILL_ALPHA);
    view.regions.forEach((region, index) => {
      if (index % 2 !== 0 || region.length < 3) return;
      lines.beginPath();
      lines.moveTo(region[0].x, region[0].y);
      for (let point = 1; point < region.length; point++) lines.lineTo(region[point].x, region[point].y);
      lines.closePath();
      lines.fillPath();
    });
    // Границы областей: светлые линии поверх голограммы.
    lines.lineStyle(1, CANVAS_COLORS.ink, ASTEROID_REGION_ALPHA);
    for (const region of view.regions) {
      if (region.length < 2) continue;
      lines.beginPath();
      lines.moveTo(region[0].x, region[0].y);
      for (let index = 1; index < region.length; index++) lines.lineTo(region[index].x, region[index].y);
      lines.closePath();
      lines.strokePath();
    }
  }

  /**
   * Астероид принадлежит игроку: сменился id — тело и места жил перестраиваются.
   * Пустой id означает, что состояние ещё не пришло: тогда поля нет вовсе.
   */
  private syncAsteroid(): void {
    const playerId = store.player?.id ?? null;
    if (playerId === this.asteroidPlayerId) return;
    // Сменился игрок — сид другой, узлы другие: перестраиваем поле принудительно.
    this.layout(true);
  }

  /**
   * Места жил: при смене сида их число меняется, иначе — только перестановка.
   *
   * Объекты не пересоздаются: игрок не должен видеть мигания, а зоны нажатия
   * должны остаться теми же.
   */
  private syncSpots(): void {
    const view = this.asteroidView;
    const nodes = view?.nodes ?? [];
    if (nodes.length !== this.spots.length) {
      // Число мест изменилось: прежние объекты больше не нужны.
      for (const spot of this.spots) {
        spot.pulse.stop();
        spot.halo.destroy();
        spot.core.destroy();
        spot.hit.destroy();
        spot.label.destroy();
      }
      this.spots.length = 0;
      if (view) nodes.forEach((node, index) => this.spots.push(this.createSpot(view, node.x, node.y, index)));
      return;
    }
    // Число мест то же — двигаем объекты, а не пересоздаём их.
    nodes.forEach((node, index) => {
      const spot = this.spots[index];
      spot.halo.setPosition(node.x, node.y);
      spot.core.setPosition(node.x, node.y);
      spot.hit.setPosition(node.x, node.y);
      spot.label.setPosition(node.x, node.y);
    });
  }

  /** Место жилы: ореол, ядро, зона нажатия и подпись с остатком тапов. */
  private createSpot(view: AsteroidView, x: number, y: number, index: number): SpotView {
    const bound = neighbourCoreBound(view, this.veinRadius);
    const halo = this.add
      .circle(x, y, haloRadius(view, index, this.veinRadius, 1, bound), CANVAS_COLORS.asteroidShade, HALO_ALPHA_MIN)
      .setDepth(1);
    const core = this.add
      .circle(x, y, coreRadius(view, index, this.veinRadius, 1, bound), CANVAS_COLORS.veinFill, 1)
      .setStrokeStyle(2, CANVAS_COLORS.canvas, 1)
      .setDepth(2);
    // Зона нажатия невидима и лежит под ядром: она ловит тап, но не перекрывает жилу.
    // Зона круглая: квадрат дотягивался бы углами до соседней жилы.
    const hitRadius = veinHitRadius(view, this.veinRadius);
    const hit = this.add
      .circle(x, y, hitRadius, CANVAS_COLORS.veinFill, 0.02)
      .setDepth(0)
      .setInteractive(new Phaser.Geom.Circle(hitRadius, hitRadius, hitRadius), Phaser.Geom.Circle.Contains);
    hit.on('pointerdown', (pointer: Phaser.Input.Pointer) => this.hit(index, pointer));
    const label = this.add
      .text(x, y + this.veinRadius + 10, '', {
        fontFamily: DISPLAY_FONT,
        fontSize: '12px',
        color: UI_COLORS.ink,
        stroke: TEXT_STROKE,
        strokeThickness: 3
      })
      .setOrigin(0.5)
      .setDepth(4);
    const pulse = this.tweens.add({
      targets: halo,
      scale: HALO_PULSE,
      duration: 900,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
      paused: true,
      // Прозрачность ореола дышит вместе с размером: жила выглядит живой.
      onUpdate: () => {
        const grow = (halo.scaleX - 1) / (HALO_PULSE - 1);
        halo.setAlpha(HALO_ALPHA_MIN + grow * (HALO_ALPHA_MAX - HALO_ALPHA_MIN));
      }
    });
    return { halo, core, hit, label, pulse };
  }

  /**
   * Цвет фракции в шахте — рамка 1px вокруг астероида, как остальные рамки системы.
   * Идентичность не подменяет циановый цвет действия и остаётся на канвасе: в DOM красный
   * и зелёный закреплены за ошибкой и успехом.
   */
  private syncFactionRing(force = false): void {
    const faction = store.player?.faction ?? null;
    if (!force && faction === this.faction && this.factionRing) return;
    this.faction = faction;
    // Рамка — тот же объект: при смене раскладки меняется её геометрия, а не сам объект.
    if (!this.factionRing) this.factionRing = this.add.graphics();
    else this.factionRing.clear();
    if (!faction) return;
    // Кольцо сплющивается по всей высоте тела: иначе рамка режет камень пополам.
    // Рисунок рамки свой у каждой фракции в духе RF Online: шестерня-ретикула
    // Империи Акретия, двойная шкала Федерации Беллато, священная звезда Кора.
    const g = this.factionRing;
    const color = FACTION_RGB[faction];
    const cx = this.centerX;
    const cy = this.centerY;
    const flat = ASTEROID_FRAME_FLATTEN;
    const ring = this.radius + 4;
    g.lineStyle(1.2, color, 0.85).strokeEllipse(cx, cy, ring * 2, ring * 2 * flat);
    if (faction === 'crystal') {
      g.lineStyle(1, color, 0.35).strokeEllipse(cx, cy, (ring - 4) * 2, (ring - 4) * 2 * flat);
      g.lineStyle(2, color, 0.9);
      const rim = ring + 6;
      for (const angle of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
        g.lineBetween(
          cx + Math.cos(angle) * ring,
          cy + Math.sin(angle) * ring * flat,
          cx + Math.cos(angle) * rim,
          cy + Math.sin(angle) * rim * flat
        );
      }
    } else if (faction === 'vortex') {
      const outer = ring + 6;
      g.lineStyle(1, color, 0.35).strokeEllipse(cx, cy, outer * 2, outer * 2 * flat);
      g.lineStyle(1.4, color, 0.7);
      for (let i = 0; i < 12; i++) {
        const angle = (i / 12) * Math.PI * 2;
        g.lineBetween(
          cx + Math.cos(angle) * (ring + 1),
          cy + Math.sin(angle) * (ring + 1) * flat,
          cx + Math.cos(angle) * outer,
          cy + Math.sin(angle) * outer * flat
        );
      }
    } else {
      const outer = ring + 9;
      g.lineStyle(1, color, 0.3).strokeEllipse(cx, cy, outer * 2, outer * 2 * flat);
      g.lineStyle(1.4, color, 0.8);
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
        g.lineBetween(
          cx + Math.cos(angle) * (ring + 2),
          cy + Math.sin(angle) * (ring + 2) * flat,
          cx + Math.cos(angle) * outer,
          cy + Math.sin(angle) * outer * flat
        );
      }
    }
  }

  /**
   * Найденные жилы яркие и с остатком тапов, пустые места — тусклые. Места не удаляются:
   * игрок видит, куда может прийти новая жила после радара.
   */
  private syncVeins(): void {
    const veins = store.player?.veins ?? [];
    const active = new Map(veins.map((vein) => [vein.spot, vein]));
    const view = this.asteroidView;
    // Предел ядра соседней жилы: ореол места не должен накрывать это ядро.
    const bound = view ? neighbourCoreBound(view, this.veinRadius) : 0;
    // Контуры пустых мест рисуются заново: набор мест меняется вместе с состоянием.
    this.spotRings?.clear();
    this.spotRings?.lineStyle(1.2, CANVAS_COLORS.ink, 0.55);
    this.spots.forEach((spot, index) => {
      const vein = active.get(index);
      // Большая жила крупнее обычной: ядро и ореол растут вместе. Обводка ядра
      // у всех жил одна — большую жилу отмечают золотая подпись и размер.
      const scale = vein?.big ? ASTEROID_BIG_SCALE : 1;
      // Зона нажатия — половина минимальной дистанции между узлами: зоны
      // соседних жил не накладываются, и тап уходит нужной жиле.
      const hitRadius = view ? veinHitRadius(view, this.veinRadius, scale) : this.veinRadius;
      // Ореол и ядро — от общего предела места: ореол большой жилы не может
      // выйти меньше обычного, а ореол не накрывает ядро соседа.
      const halo = view ? haloRadius(view, index, this.veinRadius, scale, bound) : this.veinRadius + ASTEROID_HALO_GAP;
      const core = view ? coreRadius(view, index, this.veinRadius, scale, bound) : this.veinRadius * ASTEROID_CORE_RATIO;
      spot.core.setRadius(core);
      spot.halo.setRadius(halo);
      spot.hit.setRadius(hitRadius);
      // Зона нажатия — круг по размеру зоны: тап по краю не должен промахиваться.
      const hitArea = spot.hit.input?.hitArea as Phaser.Geom.Circle | undefined;
      if (hitArea?.setTo) hitArea.setTo(hitRadius, hitRadius, hitRadius);
      spot.label.setY(spot.hit.y + halo + 10);

      if (vein) spot.core.setStrokeStyle(2, CANVAS_COLORS.canvas, 1);
      if (vein?.color) {
        // Цветная жила выделяется цветом руды: видно, для какого элемента базы она подходит.
        const hue = ORE_RGB[vein.color];
        spot.core.setFillStyle(hue, 1);
        spot.halo.setFillStyle(hue, 1);
      } else if (vein) {
        // Обычная жила: тактический циан, как в каноне.
        spot.core.setFillStyle(CANVAS_COLORS.primary, 1);
        spot.halo.setFillStyle(CANVAS_COLORS.primary, 1);
      } else {
        // Пустое место: узел с ореолом и светлым контуром — видно, где может
        // появиться жила. Кратер — вмятина с подсвеченным верхним краем, а место
        // — кольцо на ореоле: на голограмме тёмный контур сливался с сеткой.
        spot.core.setFillStyle(CANVAS_COLORS.canvas, 0.5);
        // Тёмная обводка ядра — грубый многоугольник: у пустого места её быть не должно.
        spot.core.setStrokeStyle();
        // Контур места — окружность из Graphics: обводка Arc выглядит многоугольником.
        this.spotRings?.strokeCircle(spot.core.x, spot.core.y, spot.core.radius);
        spot.halo.setFillStyle(CANVAS_COLORS.asteroidShade, 1);
        spot.halo.setAlpha(HALO_ALPHA_MIN * 0.9);
        spot.halo.setScale(1);
        spot.pulse.pause();
      }
      if (vein) {
        spot.halo.setAlpha(HALO_ALPHA_MIN);
        spot.pulse.resume();
      }
      const label = spot.label;
      if (vein) {
        label.setText(String(vein.tapsLeft));
        label.setColor(vein.big ? UI_COLORS.warning : vein.color ? ORE_HEX[vein.color] : UI_COLORS.ink);
        label.setFontSize(vein.big ? 14 : 12);
      } else {
        label.setText('');
      }
    });
    // Координаты активных жил для браузерных проверок: e2e убеждается, что панель квоты их не перекрывает.
    this.game.canvas.dataset.veins = JSON.stringify(
      this.spots.filter((_, index) => active.has(index)).map((spot) => [Math.round(spot.hit.x), Math.round(spot.hit.y)])
    );
  }

  private hit(index: number, pointer: Phaser.Input.Pointer): void {
    const vein = store.player?.veins.find((v) => v.spot === index) ?? null;
    // Пустое место или кончившаяся жила: тап ничего не даёт. Молчать нельзя —
    // игрок решит, что клики не работают, и показываем, где искать жилу.
    if (!vein) {
      this.showEmptyHint(pointer.x, pointer.y, 'Здесь нет жилы');
      return;
    }
    if (vein.tapsLeft <= 0) {
      this.showEmptyHint(pointer.x, pointer.y, 'Жила кончилась');
      return;
    }
    const outcome = store.tap(false, index);
    // Хранилище полно или очередь тапов переполнена: руда не начислена, поэтому ни искр,
    // ни тряски, ни «+N» — иначе игрок видит добычу, которой нет.
    if (outcome.blocked || outcome.overflow) {
      play('blocked');
      this.showBlocked(pointer.x, pointer.y, outcome.overflow ? 'Очередь тапов переполнена' : 'Хранилище полно');
      if (outcome.missed) this.showMiss();
      return;
    }
    this.haptic();
    play('tap');
    // Обычный тап обходится без тряски: при нескольких тапах в секунду она превращается в шум.
    const spot = this.spots[index];
    if (spot) this.tweens.add({ targets: spot.core, scale: 0.86, duration: 60, yoyo: true });
    this.spawnSparks(pointer.x, pointer.y, outcome.drops);
    this.showDrops(pointer.x, pointer.y, outcome.drops);
    // Тап мимо мега-жилы отнимает у неё HP — показываем это рядом с ней.
    if (outcome.missed) this.showMiss();
  }

  /** Удар по мега-жиле: гарантированная добыча всех базовых руд; по истёкшей жиле тап инертный. */
  private hitMega(pointer: Phaser.Input.Pointer): void {
    const outcome = store.tap(true);
    // Истёкшая мега-жила ещё видна до ближайшего опроса: не играем звук, вибрацию,
    // тряску и искры, иначе игрок видит успех без добычи.
    if (outcome.expired) return;
    if (outcome.blocked || outcome.overflow) {
      play('blocked');
      this.showBlocked(pointer.x, pointer.y, outcome.overflow ? 'Очередь тапов переполнена' : 'Хранилище полно');
      return;
    }
    this.haptic();
    play('mega');
    // Мега-жила — событие редкое и значимое: здесь тряска уместна.
    this.shake(80, 0.003);
    this.spawnSparks(pointer.x, pointer.y, outcome.drops);
    this.showDrops(pointer.x, pointer.y, outcome.drops);
  }

  /** Вибрация с учётом настройки: платформа может её не поддерживать. */
  private haptic(): void {
    if (getSettings().haptics) this.platform.haptic();
  }

  /** Тряска камеры с учётом настроек: своей и системной просьбы уменьшить движение. */
  private shake(duration: number, intensity: number): void {
    if (getSettings().shake && !prefersReducedMotion()) this.cameras.main.shake(duration, intensity);
  }

  /** Подсказка о блокировке тапа (полное хранилище или переполненная очередь): не чаще раза в секунду. */
  private showBlocked(x: number, y: number, text = 'Хранилище полно'): void {
    const now = this.time.now;
    if (now - this.blockedAt < 1000) return;
    this.blockedAt = now;
    const label = this.add
      .text(x, y - 16, text, {
        fontFamily: DISPLAY_FONT,
        fontSize: '12px',
        color: UI_COLORS.warning,
        stroke: TEXT_STROKE,
        strokeThickness: 4
      })
      .setOrigin(0.5)
      .setDepth(MEGA_DEPTH + 2);
    this.floatUp(label, 26, 900);
  }

  /**
   * Подсказка на тап по пустому месту: клик должен что-то значить.
   *
   * Тон приглушённый — подсказка это объяснение, а не ошибка. И не чаще раза в
   * полторы секунды: иначе подсказки сыпятся и только мешают.
   */
  private showEmptyHint(x: number, y: number, text: string): void {
    const now = this.time.now;
    if (now - this.emptyHintAt < 1500) return;
    this.emptyHintAt = now;
    const label = this.add
      .text(x, y - 16, text, {
        fontFamily: DISPLAY_FONT,
        fontSize: '12px',
        color: UI_COLORS.muted,
        stroke: TEXT_STROKE,
        strokeThickness: 4
      })
      .setOrigin(0.5)
      .setDepth(MEGA_DEPTH + 2);
    this.floatUp(label, 26, 900);
  }

  /**
   * Искры в цвет выпавшей руды: редкость читается в момент тапа, а не только в подписи «+N».
   * Под prefers-reduced-motion частицы не разлетаются — встают венцом вокруг точки и гаснут.
   */
  private spawnSparks(x: number, y: number, drops: TapDrop[]): void {
    const palette = drops.length ? [...new Set(drops.map((drop) => ORE_RGB[drop.color]))] : [CANVAS_COLORS.primary];
    const still = prefersReducedMotion();
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2;
      const spark = this.add
        .rectangle(x + Math.cos(angle) * 10, y + Math.sin(angle) * 10, 4, 4, palette[i % palette.length])
        // Выше мега-жилы: её диск залит цветом и лежит на MEGA_DEPTH, иначе искры тапа по ней не видны.
        .setDepth(MEGA_DEPTH + 2);
      this.tweens.add({
        targets: spark,
        ...(still ? {} : { x: x + Math.cos(angle) * 40, y: y + Math.sin(angle) * 40 }),
        alpha: 0,
        duration: still ? 200 : 320,
        onComplete: () => spark.destroy()
      });
    }
  }

  /**
   * Всплывающая подпись: уходит вверх и гаснет. Под prefers-reduced-motion остаётся на месте —
   * смысл сообщения важнее движения, поэтому гаснет только прозрачность.
   */
  private floatUp(label: Phaser.GameObjects.Text, rise: number, duration: number): void {
    this.tweens.add({
      targets: label,
      ...(prefersReducedMotion() ? {} : { y: label.y - rise }),
      alpha: 0,
      duration,
      onComplete: () => label.destroy()
    });
  }

  /**
   * Показывает добычу всплывающими надписями в точке тапа: «+N» появляется там, где
   * игрок коснулся экрана, и уходит вверх. Редкая руда встаёт строкой выше обычной,
   * четыре цвета мега-жилы разлетаются веером.
   */
  showDrops(x: number, y: number, drops: TapDrop[]): void {
    // Координаты последней надписи — для браузерных проверок: «+N» должна встать в точку тапа.
    this.game.canvas.dataset.drop = JSON.stringify({ x, y, amount: drops[0]?.amount ?? 0 });
    const burst = drops.length > 2;
    drops.forEach((drop, index) => {
      const dx = burst ? (index % 2 === 0 ? -24 : 24) : 0;
      const dy = burst ? -12 - Math.floor(index / 2) * 24 : -16 - index * 26;
      const label = this.add
        .text(x + dx, y + dy, `+${drop.amount}`, {
          fontFamily: DISPLAY_FONT,
          fontSize: '16px',
          color: ORE_HEX[drop.color],
          stroke: TEXT_STROKE,
          strokeThickness: 4
        })
        .setOrigin(0.5)
        // Подпись добычи тоже должна читаться поверх мега-жилы, а не прятаться под её заливкой.
        .setDepth(MEGA_DEPTH + 2);
      this.floatUp(label, 34, 750);
    });
  }

  /** Промах мимо мега-жилы: минус один HP рядом с ней. */
  private showMiss(): void {
    const vein = this.megaRing;
    if (!vein) return;
    const label = this.add
      .text(vein.x, vein.y - this.megaRadius - 30, '-1 HP', {
        fontFamily: DISPLAY_FONT,
        fontSize: '12px',
        color: UI_COLORS.danger,
        stroke: TEXT_STROKE,
        strokeThickness: 4
      })
      .setOrigin(0.5)
      .setDepth(MEGA_DEPTH + 1);
    this.floatUp(label, 22, 600);
  }

  /**
   * Показывает мега-жилу, если сервер её выдал: золотое кольцо с пульсом, плотное ядро
   * с литерой «М» и счётчики HP, тапов и обратного отсчёта. Позиция — номер жилы на
   * астероиде, выбранный сервером.
   */
  private syncMegaVein(): void {
    const vein = store.player?.megaVein ?? null;
    const id = vein?.id ?? null;
    if (id !== this.megaId) {
      if (this.megaRing) {
        this.tweens.killTweensOf(this.megaRing);
        this.megaRing.destroy();
      }
      if (this.megaPulse) {
        this.tweens.killTweensOf(this.megaPulse);
        this.megaPulse.destroy();
      }
      this.megaCore?.destroy();
      this.megaMark?.destroy();
      this.megaLabel?.destroy();
      this.megaRing = null;
      this.megaPulse = null;
      this.megaCore = null;
      this.megaMark = null;
      this.megaLabel = null;
      this.megaId = id;
      if (vein) this.createMegaVein(vein);
    }
    if (!vein || !this.megaRing) return;
    const node = this.asteroidView?.nodes[vein.spot];
    if (!node) return;
    const x = node.x;
    const y = node.y;
    // Геометрия меги зависит от раскладки: при её смене пересчитываем и кольцо,
    // и зону нажатия, и ядро. Кольцо и зона — одна величина, поэтому тап по любой
    // видимой точке кольца попадает в мегу.
    const geometry = this.asteroidView ? megaGeometry(this.asteroidView, vein.spot, this.veinRadius) : null;
    const r = geometry?.ring ?? this.veinRadius;
    this.megaRadius = r;
    this.megaRing.setRadius(r);
    this.megaPulse?.setRadius(r);
    this.megaCore?.setRadius(geometry?.core ?? this.veinRadius * 0.72);
    // Зона нажатия живёт в системе координат кадра: у Arc её начало — левый
    // верхний угол, поэтому круг ставится в центр кадра, а не в ноль.
    const hitArea = this.megaRing.input?.hitArea as Phaser.Geom.Circle | undefined;
    if (hitArea?.setTo) hitArea.setTo(r, r, r);
    this.megaRing.setPosition(x, y);
    this.megaPulse?.setPosition(x, y);
    this.megaCore?.setPosition(x, y);
    this.megaMark?.setPosition(x, y);
    // Подпись встаёт над кольцом.
    this.megaLabel?.setPosition(x, y - r - 12);
    this.syncMegaLabel();
    // Координаты мега-жилы — для браузерных проверок.
    this.game.canvas.dataset.megaVein = JSON.stringify({ x, y, spot: vein.spot, hp: vein.hp, tapsLeft: vein.tapsLeft });
  }

  /** Подпись мега-жилы: HP, остаток тапов и обратный отсчёт до исчезновения. */
  private syncMegaLabel(): void {
    const vein = store.player?.megaVein ?? null;
    if (!vein || !this.megaLabel) return;
    const seconds = Math.max(0, Math.ceil((vein.expiresAt - serverNow()) / 1000));
    this.megaLabel.setText(`HP ${vein.hp}/${vein.maxHp} · тапов ${vein.tapsLeft} · ${seconds}с`);
  }

  private createMegaVein(vein: MegaVein): void {
    const node = this.asteroidView?.nodes[vein.spot];
    if (!node) return;
    const x = node.x;
    const y = node.y;
    // Видимое кольцо и зона нажатия — одна величина: игрок целится в золотое
    // кольцо и должен попасть в мегу. Раньше кольцо было втрое больше зоны,
    // и тап по нему пропадал.
    const geometry = this.asteroidView ? megaGeometry(this.asteroidView, vein.spot, this.veinRadius) : null;
    const r = geometry?.ring ?? this.veinRadius;
    this.megaRadius = r;
    // Кольцо мега-жилы: золотое, полупрозрачное, с ним связана зона нажатия.
    const ring = this.add
      .circle(x, y, r, CANVAS_COLORS.megaVein, 0.14)
      .setStrokeStyle(3, CANVAS_COLORS.megaVein, 0.95)
      .setDepth(MEGA_RING_DEPTH);
    // Зона нажатия — круг того же размера, что и кольцо.
    ring.setInteractive(new Phaser.Geom.Circle(r, r, r), Phaser.Geom.Circle.Contains);
    ring.on('pointerdown', (pointer: Phaser.Input.Pointer) => this.hitMega(pointer));
    // Пульсирующее кольцо — отдельный визуальный объект без зоны нажатия:
    // Phaser масштабирует hit-area вместе с объектом, поэтому пульс на кольце
    // с зоной расширял бы её и перехватывал бы тапы соседних жил.
    const pulse = this.add
      .circle(x, y, r, CANVAS_COLORS.megaVein, 0)
      .setStrokeStyle(2, CANVAS_COLORS.megaVein, 0.5)
      .setDepth(MEGA_PULSE_DEPTH);
    // Плотное ядро с литерой «М» — как в каноне. Диск целиком в зоне нажатия.
    const core = this.add
      .circle(x, y, geometry?.core ?? this.veinRadius * 0.72, CANVAS_COLORS.megaVein, 1)
      .setDepth(MEGA_DEPTH + 1);
    const mark = this.add
      .text(x, y, 'М', {
        fontFamily: DISPLAY_FONT,
        fontSize: '13px',
        color: UI_COLORS['on-primary']
      })
      .setOrigin(0.5)
      .setDepth(MEGA_DEPTH + 2);
    const label = this.add
      .text(x, y - r - 12, '', {
        fontFamily: DISPLAY_FONT,
        fontSize: '11px',
        color: UI_COLORS.warning,
        stroke: TEXT_STROKE,
        strokeThickness: 4
      })
      .setOrigin(0.5)
      .setDepth(MEGA_DEPTH + 2);
    // Пульс — единственный бесконечный твин в сцене: под prefers-reduced-motion его нет,
    // жила остаётся узнаваемой по золотому кольцу и подписи HP. Кольцо дышит внутри
    // зоны нажатия: верхняя граница пульса — единица, поэтому видимая часть меги
    // никогда не выходит за зону.
    if (!prefersReducedMotion()) {
      this.tweens.add({
        targets: pulse,
        scale: { from: ASTEROID_MEGA_PULSE_MIN, to: ASTEROID_MEGA_PULSE_MAX },
        alpha: { from: 0.2, to: 0.6 },
        duration: 700,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });
    }
    this.megaRing = ring;
    this.megaPulse = pulse;
    this.megaCore = core;
    this.megaMark = mark;
    this.megaLabel = label;
  }
}
