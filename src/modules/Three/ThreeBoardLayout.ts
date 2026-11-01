import { Tile, TileState, TileType } from '../Tile';
import { HandItem } from '../PlayerHand';
import { TileBlock } from '../TileBlock';

export interface BoardCell {
  x: number;
  y: number;
}

export interface PreviewPlacement extends BoardCell {
  tile: Tile | null;
}

export interface TileGlyph {
  char: string;
  color: string;
}

// Board space is centered on the origin. One grid cell is one world unit wide.
// Grid x maps to world x and grid y maps to world z, so row 0 is "far" from the
// default camera position, matching the top-to-bottom reading order of the CSS grid.
export function cellToWorld(x: number, y: number, size: number): { x: number; z: number } {
  const offset = (size - 1) / 2;

  return { x: x - offset, z: y - offset };
}

export function worldToCell(worldX: number, worldZ: number, size: number): BoardCell | null {
  const half = size / 2;
  const x = Math.floor(worldX + half);
  const y = Math.floor(worldZ + half);

  if (x < 0 || x >= size || y < 0 || y >= size) {
    return null;
  }

  return { x, y };
}

// Mirrors the preview logic of GameBoardGrid / GameBoardCell and TileBlock.placeOnGrid:
// the selected cell shows the block's "primary" tile and the neighbouring cell
// (depending on rotation) shows the other one.
export function getPreviewPlacements(
  selectedCell: BoardCell | null | undefined,
  item: HandItem | null | undefined
): PreviewPlacement[] {
  if (!selectedCell || !(item instanceof TileBlock)) {
    return [];
  }

  const { tiles } = item.getLayout();
  const rotation = item.getRotation();
  const isReversed = rotation === 180 || rotation === 270;
  let shiftX = 0;
  let shiftY = 0;

  switch (rotation) {
    case 90:
      shiftY = 1;
      break;
    case 180:
      shiftX = -1;
      break;
    case 270:
      shiftY = -1;
      break;
    default:
      shiftX = 1;
      break;
  }

  return [
    { x: selectedCell.x, y: selectedCell.y, tile: isReversed ? tiles[1] : tiles[0] },
    {
      x: selectedCell.x + shiftX,
      y: selectedCell.y + shiftY,
      tile: isReversed ? tiles[0] : tiles[1],
    },
  ];
}

// Only the properties that change what a tile looks like. Healthy/unhealthy is drawn
// on the cell floor instead, so it is left out to avoid rebuilding (and re-animating)
// every tile on every turn.
export function getTileVisualKey(tile: Tile | null): string {
  if (!tile) {
    return 'empty';
  }

  const isDead = tile.state === TileState.Dead ? ':dead' : '';

  return `${tile.type}:${tile.level}${isDead}`;
}

// Glyphs and colours match the React Tile components and Tiles.module.scss.
export function getTileGlyph(tile: Tile): TileGlyph {
  const isMax = tile.level === tile.maxLevel;
  const isMin = tile.level === tile.minLevel;

  switch (tile.type) {
    case TileType.Tree:
      return { char: isMax ? 'ᚫ' : isMin ? 'ᚭ' : 'ᚨ', color: '#1b9416' };
    case TileType.People:
      return { char: isMax ? 'ᕱ' : isMin ? 'ᕄ' : 'ᕬ', color: '#7c4e10' };
    case TileType.Farm:
      return { char: isMax ? '፨' : isMin ? '፡' : '፠', color: '#ffd522' };
    case TileType.Power:
      return tile.state === TileState.Dead
        ? { char: 'ᚢ', color: '#9b9e9e' }
        : { char: 'ᚣ', color: '#00f1ff' };
    case TileType.Waste:
    default:
      return { char: '░', color: '#9b9e9e' };
  }
}

// Small deterministic PRNG (mulberry32) so a cell's models land in the same spots
// every time the board is rebuilt instead of jumping around each turn.
export function createSeededRandom(...parts: number[]): () => number {
  let seed = 0x9e3779b9;

  for (const part of parts) {
    seed = Math.imul(seed ^ part, 0x85ebca6b);
    seed ^= seed >>> 13;
  }

  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
