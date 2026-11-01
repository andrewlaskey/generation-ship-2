import { describe, it, expect } from 'vitest';
import {
  cellToWorld,
  createSeededRandom,
  getPreviewPlacements,
  getTileGlyph,
  getTileVisualKey,
  worldToCell,
} from './ThreeBoardLayout';
import { Tile } from '../Tile';
import { TileBlock } from '../TileBlock';

describe('ThreeBoardLayout', () => {
  describe('cellToWorld / worldToCell', () => {
    it('centers the board on the origin', () => {
      expect(cellToWorld(0, 0, 9)).toEqual({ x: -4, z: -4 });
      expect(cellToWorld(4, 4, 9)).toEqual({ x: 0, z: 0 });
      expect(cellToWorld(8, 8, 9)).toEqual({ x: 4, z: 4 });
      expect(cellToWorld(0, 0, 4)).toEqual({ x: -1.5, z: -1.5 });
    });

    it('round trips every cell center', () => {
      const size = 9;

      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          const world = cellToWorld(x, y, size);
          expect(worldToCell(world.x, world.z, size)).toEqual({ x, y });
        }
      }
    });

    it('maps points near cell edges into the right cell', () => {
      expect(worldToCell(-4.49, -4.49, 9)).toEqual({ x: 0, y: 0 });
      expect(worldToCell(0.49, -0.49, 9)).toEqual({ x: 4, y: 4 });
      expect(worldToCell(0.51, 0.51, 9)).toEqual({ x: 5, y: 5 });
    });

    it('returns null outside the board', () => {
      expect(worldToCell(-4.51, 0, 9)).toBeNull();
      expect(worldToCell(0, 4.5, 9)).toBeNull();
      expect(worldToCell(100, 100, 9)).toBeNull();
    });
  });

  describe('getPreviewPlacements', () => {
    const tree = new Tile('tree', 1, 'neutral');
    const farm = new Tile('farm', 1, 'neutral');

    it('returns nothing without a selected cell or tile block', () => {
      const block = new TileBlock([tree, farm]);

      expect(getPreviewPlacements(null, block)).toEqual([]);
      expect(getPreviewPlacements({ x: 1, y: 1 }, null)).toEqual([]);
    });

    it('follows TileBlock.placeOnGrid for every rotation', () => {
      const block = new TileBlock([tree, farm]);
      const cell = { x: 4, y: 4 };

      // Each rotation should preview exactly what placeOnGrid would place
      for (let i = 0; i < 4; i++) {
        const placements = getPreviewPlacements(cell, block);
        const placed = new Map<string, Tile | null>();
        const fakeBoard = {
          size: 9,
          getSpace: (x: number, y: number) => ({
            placeTile: (t: Tile) => placed.set(`${x},${y}`, t),
            removeTile: () => placed.set(`${x},${y}`, null),
          }),
        };

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        block.placeOnGrid(cell.x, cell.y, fakeBoard as any);

        expect(placements).toHaveLength(2);
        placements.forEach(p => {
          expect(placed.get(`${p.x},${p.y}`)).toBe(p.tile);
        });

        block.rotate();
      }
    });
  });

  describe('getTileVisualKey', () => {
    it('ignores healthy / unhealthy state', () => {
      const healthy = new Tile('tree', 2, 'healthy');
      const unhealthy = new Tile('tree', 2, 'unhealthy');

      expect(getTileVisualKey(healthy)).toBe(getTileVisualKey(unhealthy));
    });

    it('changes on level, type and death', () => {
      expect(getTileVisualKey(new Tile('tree', 1, 'neutral'))).not.toBe(
        getTileVisualKey(new Tile('tree', 2, 'neutral'))
      );
      expect(getTileVisualKey(new Tile('farm', 1, 'neutral'))).not.toBe(
        getTileVisualKey(new Tile('tree', 1, 'neutral'))
      );
      expect(getTileVisualKey(new Tile('power', 1, 'neutral'))).not.toBe(
        getTileVisualKey(new Tile('power', 1, 'dead'))
      );
      expect(getTileVisualKey(null)).toBe('empty');
    });
  });

  describe('getTileGlyph', () => {
    it('matches the CSS board glyphs', () => {
      expect(getTileGlyph(new Tile('tree', 1, 'neutral')).char).toBe('ᚭ');
      expect(getTileGlyph(new Tile('tree', 2, 'neutral')).char).toBe('ᚨ');
      expect(getTileGlyph(new Tile('tree', 3, 'neutral')).char).toBe('ᚫ');
      expect(getTileGlyph(new Tile('people', 3, 'neutral')).char).toBe('ᕱ');
      expect(getTileGlyph(new Tile('farm', 1, 'neutral')).char).toBe('፡');
      expect(getTileGlyph(new Tile('power', 1, 'neutral')).char).toBe('ᚣ');
      expect(getTileGlyph(new Tile('power', 1, 'dead')).char).toBe('ᚢ');
      expect(getTileGlyph(new Tile('waste', 1, 'neutral')).char).toBe('░');
    });
  });

  describe('createSeededRandom', () => {
    it('is deterministic for the same seed', () => {
      const a = createSeededRandom(3, 5);
      const b = createSeededRandom(3, 5);

      for (let i = 0; i < 10; i++) {
        expect(a()).toBe(b());
      }
    });

    it('differs between seeds and stays in [0, 1)', () => {
      const a = createSeededRandom(3, 5);
      const b = createSeededRandom(5, 3);
      const aValues = Array.from({ length: 10 }, () => a());
      const bValues = Array.from({ length: 10 }, () => b());

      expect(aValues).not.toEqual(bValues);
      aValues.concat(bValues).forEach(v => {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
      });
    });
  });
});
