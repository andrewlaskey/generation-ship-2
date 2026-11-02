import * as THREE from 'three';
import { Tile, TileState, TileType } from '../Tile';
import { ThreeModelLibrary } from './ThreeModelLibrary';
import { ThreeTextureLibrary } from './ThreeTextureLibrary';
import { createSeededRandom, getTileGlyph } from './ThreeBoardLayout';

// Builds the 3D contents of a single board cell. Content is built in cell-local
// space: the cell spans -0.5..0.5 on x/z and the board surface is y = 0.
export interface ThreeBoardContentFactory {
  build(tile: Tile, x: number, y: number, isPreview: boolean): THREE.Object3D;
  // Called once per frame
  update(elapsedSeconds: number, lightTint: THREE.Color): void;
  // Called when a built object is removed from the scene for good
  release(obj: THREE.Object3D): void;
  readonly castsShadows: boolean;
  readonly habitatMaterials: THREE.MeshStandardMaterial[];
  dispose(): void;
}

const PREVIEW_OPACITY = 0.55;

// The FPV world uses 8 world units per tile; the board uses 1.
const MODEL_SCALE = 1 / 8;
// Trees are sized for walking among them; on the board they need to read from above
const TREE_BOARD_SCALE = 1.8;

export class ThreeBoardModelFactory implements ThreeBoardContentFactory {
  public readonly castsShadows = true;
  public readonly habitatMaterials: THREE.MeshStandardMaterial[] = [];

  private models: ThreeModelLibrary;
  private textures: ThreeTextureLibrary;
  private geometries = new Map<string, THREE.BufferGeometry>();
  private materials = new Map<string, THREE.Material>();
  private previewMaterials = new Map<THREE.Material, THREE.Material>();

  constructor(models: ThreeModelLibrary, textures: ThreeTextureLibrary) {
    this.models = models;
    this.textures = textures;
    this.createMaterials();
  }

  build(tile: Tile, x: number, y: number, isPreview: boolean): THREE.Object3D {
    const group = new THREE.Group();
    const random = createSeededRandom(x, y, tile.level);

    switch (tile.type) {
      case TileType.Tree:
        this.buildTrees(group, tile, random);
        break;
      case TileType.Farm:
        this.buildFarms(group, tile, random);
        break;
      case TileType.People:
        this.buildHouse(group, tile, random);
        break;
      case TileType.Power:
        this.addModel(
          group,
          'Power_3.glb',
          tile.state === TileState.Dead ? 'power-dead' : 'power',
          new THREE.Vector3(),
          0,
          1
        );
        break;
      case TileType.Waste:
        this.buildWaste(group, random);
        break;
    }

    group.traverse(child => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = !isPreview;
        child.receiveShadow = !isPreview;

        if (isPreview) {
          child.material = this.getPreviewMaterial(child.material as THREE.Material);
        }
      }
    });

    return group;
  }

  update(): void {}

  release(): void {}

  dispose(): void {
    this.materials.forEach(material => material.dispose());
    this.previewMaterials.forEach(material => material.dispose());
    this.materials.clear();
    this.previewMaterials.clear();
  }

  private createMaterials(): void {
    const tex = (name: string) => this.textures.get(name);

    this.materials.set(
      'power',
      new THREE.MeshStandardMaterial({
        map: tex('Power3.png'),
        emissive: 0x32dfe4,
        emissiveMap: tex('Power3_map.png'),
        emissiveIntensity: 1,
      })
    );
    // Dead power and waste are lifted from the FPV colours (0x1e2023 / 0x4a4645) so they
    // don't vanish against the black board
    this.materials.set('power-dead', new THREE.MeshStandardMaterial({ color: 0x4a4e55 }));
    this.materials.set(
      'farm',
      new THREE.MeshStandardMaterial({ color: 0xffd522, roughness: 0.9, metalness: 0 })
    );
    this.materials.set('Tree1.glb', new THREE.MeshStandardMaterial({ map: tex('tree1.png') }));
    this.materials.set('Tree2.glb', new THREE.MeshStandardMaterial({ map: tex('Tree2-alt.png') }));
    this.materials.set('Tree3.glb', new THREE.MeshStandardMaterial({ map: tex('Tree3-alt.png') }));
    this.materials.set(
      'waste',
      new THREE.MeshStandardMaterial({ color: 0x77706e, roughness: 0.9, metalness: 0 })
    );

    const houses: [string, string, string][] = [
      ['Smallhouse.glb', 'SmallHouse2.png', 'SmallHouse_emissive.png'],
      ['Midhouse.glb', 'MidHouse.png', 'MidHouse_emissive.png'],
      ['Bighouse.glb', 'BigHouse.png', 'BigHouse_emissive.png'],
    ];

    houses.forEach(([model, map, emissiveMap]) => {
      const material = new THREE.MeshStandardMaterial({
        map: tex(map),
        emissiveMap: tex(emissiveMap),
        emissiveIntensity: 0,
        emissive: new THREE.Color(0xffbb00),
      });

      this.materials.set(model, material);
      this.habitatMaterials.push(material);
    });
  }

  private getGeometry(modelName: string): THREE.BufferGeometry | null {
    if (!this.geometries.has(modelName)) {
      let geometry: THREE.BufferGeometry | null = null;

      // Same approach as ThreeTileHandler: these models are a single mesh
      this.models.get(modelName).traverse(child => {
        if (child instanceof THREE.Mesh) {
          geometry = child.geometry;
        }
      });

      if (!geometry) {
        return null;
      }

      this.geometries.set(modelName, geometry);
    }

    return this.geometries.get(modelName) ?? null;
  }

  private getPreviewMaterial(material: THREE.Material): THREE.Material {
    let preview = this.previewMaterials.get(material);

    if (!preview) {
      preview = material.clone();
      preview.transparent = true;
      preview.opacity = PREVIEW_OPACITY;
      preview.depthWrite = false;
      this.previewMaterials.set(material, preview);
    }

    return preview;
  }

  // position is in FPV world units relative to the cell center (a tile is 8 units wide)
  private addModel(
    group: THREE.Group,
    modelName: string,
    materialName: string,
    position: THREE.Vector3,
    rotationY: number,
    scale: number
  ): void {
    const geometry = this.getGeometry(modelName);
    const material = this.materials.get(materialName);

    if (!geometry || !material) {
      return;
    }

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position).multiplyScalar(MODEL_SCALE);
    mesh.rotation.y = rotationY;
    mesh.scale.setScalar(scale * MODEL_SCALE);
    group.add(mesh);
  }

  private countForLevel(level: number): number {
    if (level === 3) return 5;
    if (level === 2) return 3;
    return 1;
  }

  // A random point inside the tile, keeping `padding` units away from the edges
  private randomTilePoint(random: () => number, padding: number): THREE.Vector3 {
    const range = 8 - padding * 2;

    return new THREE.Vector3((random() - 0.5) * range, 0, (random() - 0.5) * range);
  }

  private buildTrees(group: THREE.Group, tile: Tile, random: () => number): void {
    const trees = ['Tree1.glb', 'Tree2.glb', 'Tree3.glb'];
    const [minScale, maxScale] =
      tile.level === 3 ? [1, 2.2] : tile.level === 2 ? [0.8, 1.5] : [0.6, 1];
    const count = this.countForLevel(tile.level);

    for (let i = 0; i < count; i++) {
      const tree = trees[Math.floor(random() * trees.length)];
      // A single tree sits in the middle of the cell; groves scatter
      const position = count === 1 ? new THREE.Vector3() : this.randomTilePoint(random, 1.5);
      const scale = (minScale + random() * (maxScale - minScale)) * TREE_BOARD_SCALE;

      this.addModel(group, tree, tree, position, random() * Math.PI * 2, scale);
    }
  }

  private buildFarms(group: THREE.Group, tile: Tile, random: () => number): void {
    const positions = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 2.5),
      new THREE.Vector3(0, 0, -2.5),
      new THREE.Vector3(2.5, 0, 0),
      new THREE.Vector3(-2.5, 0, 0),
    ];
    const count = this.countForLevel(tile.level);

    for (let i = 0; i < count; i++) {
      this.addModel(group, 'Farm.glb', 'farm', positions[i], random() * Math.PI * 2, 1);
    }
  }

  private buildHouse(group: THREE.Group, tile: Tile, random: () => number): void {
    const model =
      tile.level === 3 ? 'Bighouse.glb' : tile.level === 2 ? 'Midhouse.glb' : 'Smallhouse.glb';
    const rotation = THREE.MathUtils.degToRad(Math.floor(random() * 6) * 60);

    this.addModel(group, model, model, new THREE.Vector3(), rotation, 1);
  }

  private buildWaste(group: THREE.Group, random: () => number): void {
    ['Rock.obj', 'Rock 2.obj', 'Broken wall.obj'].forEach(model => {
      const position = this.randomTilePoint(random, 1.5);
      position.y = -random();

      this.addModel(group, model, 'waste', position, random() * Math.PI * 2, 1);
    });
  }
}

const GLYPH_CANVAS_SIZE = 160;
const GLYPH_FONT_SIZE = 112;
const GLYPH_PADDING = 12;
const GLYPH_FONT = `${GLYPH_FONT_SIZE}px 'VT323', 'Segoe UI Symbol', 'Noto Sans Runic', 'Noto Sans Ethiopic', 'Noto Sans Canadian Aboriginal', monospace`;
// Font sizes from Tiles.module.scss (1.8em / 2.2em / 2.5em) relative to a 3em cell
const GLYPH_LEVEL_SCALE = [0, 1.35, 1.6, 1.8];
// Farms and waste are ground cover, so they lie flat on the board instead of standing up
const FLAT_GLYPH_TYPES: string[] = [TileType.Farm, TileType.Waste];
const FLAT_GLYPH_SCALE = 0.8;

type GlyphAlign = 'bottom' | 'center';

interface SparkState {
  sprite: THREE.Sprite;
  baseY: number;
  offset: number;
}

export class ThreeBoardGlyphFactory implements ThreeBoardContentFactory {
  public readonly castsShadows = false;
  public readonly habitatMaterials: THREE.MeshStandardMaterial[] = [];

  private textures = new Map<string, THREE.CanvasTexture>();
  private materials = new Map<string, THREE.SpriteMaterial>();
  private flatMaterials = new Map<string, THREE.MeshBasicMaterial>();
  // Lies on the board with the top of the glyph pointing "up" the board (-z)
  private flatGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private glowMaterials = new Map<string, THREE.MeshBasicMaterial>();
  private glowTexture: THREE.CanvasTexture;
  private glowGeometry = new THREE.PlaneGeometry(0.9, 0.9);
  private sparks = new Map<THREE.Sprite, SparkState>();

  constructor() {
    this.glowTexture = this.createGlowTexture();
  }

  build(tile: Tile, x: number, y: number, isPreview: boolean): THREE.Object3D {
    const group = new THREE.Group();
    const glyph = getTileGlyph(tile);
    const scale = GLYPH_LEVEL_SCALE[tile.level] ?? 1;

    // Slight random offset keeps a full board from looking like a spreadsheet
    const random = createSeededRandom(x, y);
    const offsetX = (random() - 0.5) * 0.08;
    const offsetZ = (random() - 0.5) * 0.08;

    if (FLAT_GLYPH_TYPES.includes(tile.type)) {
      const flat = new THREE.Mesh(
        this.flatGeometry,
        this.getFlatMaterial(glyph.char, glyph.color, isPreview)
      );
      flat.scale.setScalar(scale * FLAT_GLYPH_SCALE);
      // Just above the glow and cell overlays, below the highlight outlines
      flat.position.set(offsetX, 0.0045, offsetZ);
      group.add(flat);
    } else {
      const sprite = new THREE.Sprite(this.getSpriteMaterial(glyph.char, glyph.color, isPreview));
      sprite.center.set(0.5, GLYPH_PADDING / GLYPH_CANVAS_SIZE);
      sprite.scale.setScalar(scale);
      sprite.position.set(offsetX, 0, offsetZ);
      group.add(sprite);
    }

    // A soft pool of the tile's colour under the glyph, like light spilling on the floor
    const glow = new THREE.Mesh(this.glowGeometry, this.getGlowMaterial(glyph.color, isPreview));
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.004;
    glow.renderOrder = -1;
    group.add(glow);

    if (tile.type === TileType.Power && tile.state !== TileState.Dead) {
      const spark = new THREE.Sprite(this.getSpriteMaterial('⚡', '#ffff00', isPreview, true));
      spark.center.set(0.5, 0.5);
      spark.scale.setScalar(0.32);
      spark.position.set(0.24, scale * 0.6, 0);
      group.add(spark);

      if (!isPreview) {
        this.sparks.set(spark, { sprite: spark, baseY: scale * 0.6, offset: random() });
      }
    }

    return group;
  }

  update(elapsedSeconds: number, lightTint: THREE.Color): void {
    this.materials.forEach((material, key) => {
      // Sparks are a light source of their own; don't darken them at night
      if (!key.startsWith('⚡')) {
        material.color.copy(lightTint);
      }
    });
    this.flatMaterials.forEach(material => material.color.copy(lightTint));

    // Recreates the CSS power-flash keyframes: fade in while rising, 800ms loop
    this.sparks.forEach(state => {
      const t = (elapsedSeconds / 0.8 + state.offset) % 1;
      const material = state.sprite.material;

      state.sprite.position.y = state.baseY + (t < 0.7 ? t / 0.7 : 1) * 0.2 - 0.06;
      material.opacity = t < 0.7 ? (t / 0.7) * 0.7 : 0.7 + ((t - 0.7) / 0.3) * 0.3;
    });
  }

  release(obj: THREE.Object3D): void {
    obj.traverse(child => {
      if (child instanceof THREE.Sprite) {
        this.sparks.delete(child);
      }
    });
  }

  dispose(): void {
    this.textures.forEach(texture => texture.dispose());
    this.materials.forEach(material => material.dispose());
    this.flatMaterials.forEach(material => material.dispose());
    this.flatGeometry.dispose();
    this.glowMaterials.forEach(material => material.dispose());
    this.glowTexture.dispose();
    this.glowGeometry.dispose();
    this.sparks.clear();
  }

  private getSpriteMaterial(
    char: string,
    color: string,
    isPreview: boolean,
    isUnique = false
  ): THREE.SpriteMaterial {
    // Sparks animate their opacity, so each one needs its own material
    const key = `${char}|${color}|${isPreview ? 'preview' : 'solid'}`;
    let material = isUnique ? undefined : this.materials.get(key);

    if (!material) {
      material = new THREE.SpriteMaterial({
        map: this.getGlyphTexture(char, color),
        transparent: true,
        opacity: isPreview ? PREVIEW_OPACITY : 1,
        depthWrite: false,
      });

      if (!isUnique) {
        this.materials.set(key, material);
      }
    }

    return material;
  }

  private getFlatMaterial(
    char: string,
    color: string,
    isPreview: boolean
  ): THREE.MeshBasicMaterial {
    const key = `${char}|${color}|${isPreview ? 'preview' : 'solid'}`;
    let material = this.flatMaterials.get(key);

    if (!material) {
      material = new THREE.MeshBasicMaterial({
        map: this.getGlyphTexture(char, color, 'center'),
        transparent: true,
        opacity: isPreview ? PREVIEW_OPACITY : 1,
        depthWrite: false,
      });
      this.flatMaterials.set(key, material);
    }

    return material;
  }

  private getGlowMaterial(color: string, isPreview: boolean): THREE.MeshBasicMaterial {
    const key = `${color}|${isPreview}`;
    let material = this.glowMaterials.get(key);

    if (!material) {
      material = new THREE.MeshBasicMaterial({
        map: this.glowTexture,
        color,
        transparent: true,
        opacity: isPreview ? 0.12 : 0.22,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.glowMaterials.set(key, material);
    }

    return material;
  }

  private getGlyphTexture(
    char: string,
    color: string,
    align: GlyphAlign = 'bottom'
  ): THREE.CanvasTexture {
    const key = `${char}|${color}|${align}`;
    let texture = this.textures.get(key);

    if (!texture) {
      const canvas = document.createElement('canvas');
      canvas.width = GLYPH_CANVAS_SIZE;
      canvas.height = GLYPH_CANVAS_SIZE;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.font = GLYPH_FONT;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';

        const metrics = ctx.measureText(char);
        const ascent = metrics.actualBoundingBoxAscent || 0;
        const descent = metrics.actualBoundingBoxDescent || 0;
        // Standing glyphs sit on the bottom of the canvas so they stand on the board;
        // flat glyphs are centered so they sit in the middle of their cell
        const baseline =
          align === 'center'
            ? (GLYPH_CANVAS_SIZE + ascent - descent) / 2
            : GLYPH_CANVAS_SIZE - GLYPH_PADDING - descent;

        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
        ctx.fillStyle = color;
        ctx.fillText(char, GLYPH_CANVAS_SIZE / 2, baseline);
        // Second pass without blur keeps the glyph crisp on top of its glow
        ctx.shadowBlur = 0;
        ctx.fillText(char, GLYPH_CANVAS_SIZE / 2, baseline);
      }

      texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      this.textures.set(key, texture);
    }

    return texture;
  }

  private createGlowTexture(): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    if (ctx) {
      const gradient = ctx.createRadialGradient(
        size / 2,
        size / 2,
        0,
        size / 2,
        size / 2,
        size / 2
      );
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
    }

    return new THREE.CanvasTexture(canvas);
  }
}
