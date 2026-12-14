import Phaser from 'phaser';
import type { TapDrop } from '@novus/shared';
import { ASSETS } from '../assets';
import type { Platform } from '../platform';
import { store } from '../store';

const ORE_COLORS = { red: 0xff5a4f, blue: 0x4fa8ff, green: 0x4fe38a, black: 0x8b97b8, rare: 0xffd24f };

export class MineScene extends Phaser.Scene {
  private readonly veins: Phaser.GameObjects.Arc[] = [];

  constructor(private readonly platform: Platform) {
    super('mine');
  }

  preload(): void {
    for (const [key, url] of Object.entries(ASSETS)) this.load.image(key, url);
  }

  create(): void {
    const { width, height } = this.scale;
    if (this.textures.exists('asteroid')) {
      this.add.image(width / 2, height * 0.45, 'asteroid').setDisplaySize(width * 0.9, width * 0.9);
    } else {
      this.drawAsteroid(width / 2, height * 0.45, width * 0.36);
    }
    const spots = [
      [0.38, 0.36], [0.6, 0.32], [0.5, 0.47], [0.33, 0.55], [0.66, 0.54], [0.45, 0.64], [0.58, 0.66]
    ];
    for (const [fx, fy] of spots) {
      const vein = this.add.circle(width * fx, height * fy, width * 0.045, 0x1b2440).setInteractive({ useHandCursor: true });
      vein.setStrokeStyle(2, 0x5ce1ff, 0.7);
      vein.on('pointerdown', (pointer: Phaser.Input.Pointer) => this.hit(vein, pointer));
      this.veins.push(vein);
    }
  }

  private drawAsteroid(x: number, y: number, radius: number): void {
    const graphics = this.add.graphics();
    graphics.fillStyle(0x2a3350, 1);
    graphics.fillCircle(x, y, radius);
    graphics.fillStyle(0x1b2238, 1);
    graphics.fillCircle(x - radius * 0.2, y + radius * 0.15, radius * 0.55);
    graphics.lineStyle(3, 0x3d4a70, 1);
    graphics.strokeCircle(x, y, radius);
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
