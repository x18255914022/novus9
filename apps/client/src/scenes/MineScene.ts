import Phaser from 'phaser';
import type { TapDrop } from '@novus/shared';
import { ASSETS } from '../assets';
import type { Platform } from '../platform';
import { store } from '../store';
import { freeArea } from '../ui/layout';

const ORE_COLORS = { red: 0xff5a4f, blue: 0x4fa8ff, green: 0x4fe38a, black: 0x8b97b8, rare: 0xffd24f };

/** Жилы относительно центра и радиуса астероида: [x, y] в долях радиуса. */
const SPOTS = [
  [-0.33, -0.54], [0.28, -0.74], [0, 0], [-0.47, 0.39], [0.44, 0.35], [-0.14, 0.84], [0.22, 0.94]
];

export class MineScene extends Phaser.Scene {
  private readonly veins: Phaser.GameObjects.Arc[] = [];
  private asteroid: Phaser.GameObjects.Graphics | Phaser.GameObjects.Image | null = null;
  private readonly onLayout = () => this.layout();

  constructor(private readonly platform: Platform) {
    super('mine');
  }

  preload(): void {
    if (ASSETS.asteroid) this.load.image('asteroid', ASSETS.asteroid);
  }

  create(): void {
    this.layout();
    document.addEventListener('novus:layout', this.onLayout);
    this.scale.on('resize', this.onLayout);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      document.removeEventListener('novus:layout', this.onLayout);
      this.scale.off('resize', this.onLayout);
    });
  }

  /**
   * Поле рисуется в свободной области между чипами и панелью квоты. Высота панели
   * меняется (кнопка «Принять бур», предупреждение о полном хранилище), поэтому раскладка
   * пересчитывается по событию novus:layout и при изменении размера окна.
   */
  private layout(): void {
    const { width } = this.scale;
    const { top, bottom } = freeArea();
    const veinRadius = width * 0.045;
    const radius = Math.max(width * 0.2, Math.min(width * 0.36, (bottom - top) / 2 - veinRadius - 6));
    const centerX = width / 2;
    const centerY = (top + bottom) / 2;

    this.asteroid?.destroy();
    this.asteroid = null;
    for (const vein of this.veins) vein.destroy();
    this.veins.length = 0;

    if (this.textures.exists('asteroid')) {
      this.asteroid = this.add.image(centerX, centerY, 'asteroid').setDisplaySize(radius * 2, radius * 2);
    } else {
      this.asteroid = this.drawAsteroid(centerX, centerY, radius);
    }
    for (const [sx, sy] of SPOTS) {
      const vein = this.add.circle(centerX + sx * radius, centerY + sy * radius, veinRadius, 0x1b2440).setInteractive({ useHandCursor: true });
      vein.setStrokeStyle(2, 0x5ce1ff, 0.7);
      vein.on('pointerdown', (pointer: Phaser.Input.Pointer) => this.hit(vein, pointer));
      this.veins.push(vein);
    }
    // Координаты жил для браузерных проверок: e2e убеждается, что панель квоты их не перекрывает.
    this.game.canvas.dataset.veins = JSON.stringify(this.veins.map((vein) => [Math.round(vein.x), Math.round(vein.y)]));
  }

  private drawAsteroid(x: number, y: number, radius: number): Phaser.GameObjects.Graphics {
    const graphics = this.add.graphics();
    graphics.fillStyle(0x2a3350, 1);
    graphics.fillCircle(x, y, radius);
    graphics.fillStyle(0x1b2238, 1);
    graphics.fillCircle(x - radius * 0.2, y + radius * 0.15, radius * 0.55);
    graphics.lineStyle(3, 0x3d4a70, 1);
    graphics.strokeCircle(x, y, radius);
    return graphics;
  }

  private hit(vein: Phaser.GameObjects.Arc, pointer: Phaser.Input.Pointer): void {
    this.platform.haptic();
    this.tweens.add({ targets: vein, scale: 0.86, duration: 60, yoyo: true });
    this.cameras.main.shake(60, 0.002);
    this.spawnSparks(pointer.x, pointer.y, 0x5ce1ff);
    store.tap();
    this.showDrops(store.drops.slice(-1));
  }

  private spawnSparks(x: number, y: number, color: number): void {
    for (let i = 0; i < 5; i++) {
      const spark = this.add.rectangle(x, y, 4, 4, color);
      const angle = Math.random() * Math.PI * 2;
      this.tweens.add({
        targets: spark,
        x: x + Math.cos(angle) * 40,
        y: y + Math.sin(angle) * 40,
        alpha: 0,
        duration: 320,
        onComplete: () => spark.destroy()
      });
    }
  }

  /** Показывает добычу всплывающими надписями над жилами. */
  showDrops(drops: TapDrop[]): void {
    drops.forEach((drop, index) => {
      const vein = this.veins[(this.veins.length - 1 - index) % this.veins.length];
      const label = this.add
        .text(vein.x, vein.y - 20, `+${drop.amount}`, {
          fontFamily: 'monospace',
          fontSize: '18px',
          color: `#${ORE_COLORS[drop.color].toString(16).padStart(6, '0')}`
        })
        .setOrigin(0.5);
      this.tweens.add({ targets: label, y: label.y - 46, alpha: 0, duration: 650, onComplete: () => label.destroy() });
    });
  }
}
