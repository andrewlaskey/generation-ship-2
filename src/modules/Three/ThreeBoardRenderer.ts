import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/Addons.js';
import { gsap } from 'gsap';
import { GameBoard } from '../GameBoard';
import { HandItem } from '../PlayerHand';
import { TileState } from '../Tile';
import { ThreeDayNightCycle } from './ThreeDayNightCycle';
import { ThreeBoardContentFactory } from './ThreeBoardContent';
import {
  BoardCell,
  cellToWorld,
  getPreviewPlacements,
  getTileVisualKey,
  worldToCell,
} from './ThreeBoardLayout';

export interface ThreeBoardCameraView {
  azimuth: number;
  polar: number;
  // Distance as a multiple of the "fit the whole board" distance
  zoom: number;
}

export interface ThreeBoardRendererOptions {
  boardSize: number;
  factory: ThreeBoardContentFactory;
  onCellClick: (x: number, y: number) => void;
  initialView?: ThreeBoardCameraView | null;
}

interface CellObjects {
  key: string;
  content: THREE.Object3D | null;
  stateOverlay: THREE.Mesh;
  highlight: THREE.Mesh;
}

interface PreviewObjects {
  key: string;
  content: THREE.Object3D | null;
  footprint: THREE.Mesh;
  outline: THREE.Mesh;
}

// Matches the CSS board: grid { transform: rotateX(30deg) } with the camera looking from "below" the grid
export const DEFAULT_BOARD_VIEW: ThreeBoardCameraView = {
  azimuth: 0,
  polar: THREE.MathUtils.degToRad(38),
  zoom: 1,
};

const COLORS = {
  board: 0x000000,
  boardEdge: 0xc3afaf, // --tile-edge-color
  gridLine: 0x505050,
  highlight: 0xffbb00, // --tile-hl-color
  healthy: '#175314', // --cell-healthy-color
  unhealthy: '#741518', // --cell-unhealthy-color
  invalid: 0xd03030,
};

const BOARD_THICKNESS = 0.18;
const CLICK_MOVE_TOLERANCE = 6; // px
const CAMERA_FOV = 40;

export class ThreeBoardRenderer {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;

  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;
  private factory: ThreeBoardContentFactory;
  private dayNight = new ThreeDayNightCycle();
  private size: number;
  private onCellClick: (x: number, y: number) => void;

  private boardGroup = new THREE.Group();
  private cells: CellObjects[] = [];
  private previews: PreviewObjects[] = [];
  private hoverOutline: THREE.Mesh;

  private ambientLight = new THREE.AmbientLight('#ffffff', 0.25);
  private sunLight = new THREE.DirectionalLight(0xfbebc4, 1);
  private lightTint = new THREE.Color();

  private disposables: { dispose: () => void }[] = [];
  private resizeObserver: ResizeObserver;
  private raycaster = new THREE.Raycaster();
  private boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private pointerDown: { x: number; y: number; id: number } | null = null;
  private activePointers = new Set<number>();
  private hasMultiTouched = false;
  private animationFrameId = 0;
  private clock = new THREE.Clock();
  private hasSynced = false;
  private hasView = false;
  private fitDistance = 1;
  private tweens = new Set<gsap.core.Tween>();

  constructor(container: HTMLElement, options: ThreeBoardRendererOptions) {
    this.container = container;
    this.size = options.boardSize;
    this.factory = options.factory;
    this.onCellClick = options.onCellClick;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.shadowMap.enabled = this.factory.castsShadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 500);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0, 0);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.7;
    this.controls.minPolarAngle = THREE.MathUtils.degToRad(5);
    // Never let the camera dip below the board
    this.controls.maxPolarAngle = THREE.MathUtils.degToRad(78);

    this.createLights();
    this.createBoard();
    this.hoverOutline = this.createOutline(0xffffff, 0.35);
    this.hoverOutline.visible = false;
    this.boardGroup.add(this.hoverOutline);
    this.scene.add(this.boardGroup);

    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.classList.add('board-3d-canvas');

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.setView(options.initialView ?? DEFAULT_BOARD_VIEW);
    this.hasView = true;

    this.addPointerEvents();

    this.dayNight.addAmbientLight(this.ambientLight);
    this.dayNight.addSunLight(this.sunLight);
    this.dayNight.addHabitatMaterials(this.factory.habitatMaterials);
    this.dayNight.start();

    this.animate();
  }

  // Bring the scene in line with the game board. Cheap to call on every React render:
  // cells only rebuild when their tile visually changes.
  sync(gameBoard: GameBoard, selectedCell: BoardCell | null, selectedItem: HandItem | null): void {
    const placements = getPreviewPlacements(selectedCell, selectedItem);
    const previewCells = new Set(placements.map(p => `${p.x},${p.y}`));
    const isFirstSync = !this.hasSynced;
    const center = (this.size - 1) / 2;

    for (let x = 0; x < this.size; x++) {
      for (let y = 0; y < this.size; y++) {
        const cell = this.cells[this.cellIndex(x, y)];
        const space = gameBoard.getSpace(x, y);
        const tile = space?.tile ?? null;
        const key = getTileVisualKey(tile);

        if (key !== cell.key) {
          const hadContent = cell.content !== null;
          this.removeContent(cell.content);
          cell.content = null;
          cell.key = key;

          if (tile) {
            cell.content = this.factory.build(tile, x, y, false);
            this.placeInCell(cell.content, x, y);
            this.boardGroup.add(cell.content);

            // Initial load ripples out from the center; later changes pop in place
            const delay = isFirstSync ? Math.hypot(x - center, y - center) * 0.05 : 0;
            this.popIn(cell.content, delay, hadContent);
          }
        }

        // Preview replaces whatever is under it, so hide the current contents
        if (cell.content) {
          cell.content.visible = !previewCells.has(`${x},${y}`);
        }

        this.updateStateOverlay(cell, tile?.state);
        cell.highlight.visible = Boolean(space?.isHighlighted);
      }
    }

    this.syncPreview(placements);
    this.hasSynced = true;
  }

  getView(): ThreeBoardCameraView {
    return {
      azimuth: this.controls.getAzimuthalAngle(),
      polar: this.controls.getPolarAngle(),
      zoom: this.camera.position.distanceTo(this.controls.target) / this.fitDistance,
    };
  }

  setView(view: ThreeBoardCameraView): void {
    const distance = THREE.MathUtils.clamp(
      view.zoom * this.fitDistance,
      this.controls.minDistance,
      this.controls.maxDistance
    );
    const position = new THREE.Vector3().setFromSphericalCoords(distance, view.polar, view.azimuth);

    this.camera.position.copy(position);
    this.camera.lookAt(this.controls.target);
    this.controls.update();
  }

  resetView(): void {
    // getAzimuthalAngle() is in [-PI, PI] so tweening to 0 always takes the short way around
    const tweenState = this.getView();

    this.tween(tweenState, {
      azimuth: 0,
      polar: DEFAULT_BOARD_VIEW.polar,
      zoom: DEFAULT_BOARD_VIEW.zoom,
      duration: 0.6,
      ease: 'power2.inOut',
      onUpdate: () => this.setView(tweenState),
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.animationFrameId);
    this.resizeObserver.disconnect();
    this.dayNight.stop();
    this.controls.dispose();
    this.removePointerEvents();
    this.tweens.forEach(tween => tween.kill());
    this.tweens.clear();

    [...this.cells, ...this.previews].forEach(({ content }) => {
      if (content) {
        this.factory.release(content);
      }
    });
    this.factory.dispose();
    this.disposables.forEach(d => d.dispose());
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private tween(target: object, vars: gsap.TweenVars): void {
    const tween: gsap.core.Tween = gsap.to(target, {
      ...vars,
      onComplete: (...args) => {
        this.tweens.delete(tween);
        vars.onComplete?.(...args);
      },
      onInterrupt: () => {
        this.tweens.delete(tween);
      },
    });

    this.tweens.add(tween);
  }

  private cellIndex(x: number, y: number): number {
    return y * this.size + x;
  }

  private animate = (): void => {
    this.animationFrameId = requestAnimationFrame(this.animate);

    this.controls.update();
    this.updateLightTint();
    this.factory.update(this.clock.getElapsedTime(), this.lightTint);
    this.renderer.render(this.scene, this.camera);
  };

  private resize(): void {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;

    if (width === 0 || height === 0) {
      return;
    }

    const view = this.hasView ? this.getView() : null;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);

    this.fitDistance = this.computeFitDistance();
    this.controls.minDistance = this.fitDistance * 0.35;
    this.controls.maxDistance = this.fitDistance * 1.8;

    if (view) {
      this.setView(view);
    }
  }

  // Closest camera distance (from the default angle) at which the whole board, plus
  // a little headroom for tile contents, is on screen
  private computeFitDistance(): number {
    const half = this.size / 2;
    const corners: THREE.Vector3[] = [];
    [-half, half].forEach(x =>
      [-half, half].forEach(z => {
        corners.push(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, 0.8, z));
      })
    );

    const probe = this.camera.clone();
    const fits = (distance: number) => {
      probe.position.setFromSphericalCoords(
        distance,
        DEFAULT_BOARD_VIEW.polar,
        DEFAULT_BOARD_VIEW.azimuth
      );
      probe.lookAt(0, 0, 0);
      probe.updateMatrixWorld();

      return corners.every(corner => {
        const p = corner.clone().project(probe);
        return Math.abs(p.x) <= 0.94 && Math.abs(p.y) <= 0.94;
      });
    };

    let near = this.size * 0.5;
    let far = this.size * 20;

    for (let i = 0; i < 24; i++) {
      const mid = (near + far) / 2;
      if (fits(mid)) {
        far = mid;
      } else {
        near = mid;
      }
    }

    return far;
  }

  private createLights(): void {
    // Keeps the board readable at night when the sun is down
    const fill = new THREE.HemisphereLight(0xffffff, 0x303040, 0.6);
    this.scene.add(fill);
    this.scene.add(this.ambientLight);

    // The FPV view rotates the sun arc model; here an invisible pivot swings the sun
    // around the board so shadows sweep across it over the day.
    const sunPivot = new THREE.Group();
    this.sunLight.position.set(-this.size * 0.4, this.size * 1.1, 0);
    this.sunLight.castShadow = this.factory.castsShadows;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;

    const shadowCamera = this.sunLight.shadow.camera;
    const extent = this.size * 0.8;
    shadowCamera.left = -extent;
    shadowCamera.right = extent;
    shadowCamera.top = extent;
    shadowCamera.bottom = -extent;
    shadowCamera.near = 0.5;
    shadowCamera.far = this.size * 4;

    sunPivot.add(this.sunLight);
    this.scene.add(sunPivot);
    this.dayNight.addSunArc(sunPivot);
  }

  // Unlit glyphs pick up the time of day through a tint derived from the scene lights
  private updateLightTint(): void {
    const daylight = THREE.MathUtils.clamp(this.sunLight.intensity, 0, 1);

    this.lightTint
      .set(0xffffff)
      .lerp(this.ambientLight.color, 0.3)
      .lerp(this.sunLight.color, 0.2 * daylight)
      .multiplyScalar(0.72 + 0.28 * daylight);
  }

  private createBoard(): void {
    const size = this.size;

    // Slab: black top like the CSS grid, light edge like its border-bottom
    const slabGeometry = new THREE.BoxGeometry(size, BOARD_THICKNESS, size);
    const edgeMaterial = new THREE.MeshStandardMaterial({
      color: COLORS.boardEdge,
      roughness: 0.8,
    });
    const topMaterial = new THREE.MeshStandardMaterial({ color: COLORS.board, roughness: 1 });
    const slab = new THREE.Mesh(slabGeometry, [
      edgeMaterial,
      edgeMaterial,
      topMaterial,
      edgeMaterial,
      edgeMaterial,
      edgeMaterial,
    ]);
    slab.position.y = -BOARD_THICKNESS / 2;
    slab.receiveShadow = true;
    this.boardGroup.add(slab);
    this.disposables.push(slabGeometry, edgeMaterial, topMaterial);

    // Dashed grid lines (border: 1px dashed #505050)
    const points: THREE.Vector3[] = [];
    const half = size / 2;
    for (let i = 0; i <= size; i++) {
      const p = i - half;
      points.push(new THREE.Vector3(p, 0, -half), new THREE.Vector3(p, 0, half));
      points.push(new THREE.Vector3(-half, 0, p), new THREE.Vector3(half, 0, p));
    }
    const gridGeometry = new THREE.BufferGeometry().setFromPoints(points);
    const gridMaterial = new THREE.LineDashedMaterial({
      color: COLORS.gridLine,
      dashSize: 0.06,
      gapSize: 0.05,
    });
    const grid = new THREE.LineSegments(gridGeometry, gridMaterial);
    grid.computeLineDistances();
    grid.position.y = 0.002;
    this.boardGroup.add(grid);
    this.disposables.push(gridGeometry, gridMaterial);

    // Per-cell overlays
    const overlayGeometry = new THREE.PlaneGeometry(0.96, 0.96);
    overlayGeometry.rotateX(-Math.PI / 2);
    this.disposables.push(overlayGeometry);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const stateOverlay = new THREE.Mesh(overlayGeometry);
        stateOverlay.visible = false;
        stateOverlay.position.y = 0.001;
        this.placeInCell(stateOverlay, x, y);

        const highlight = this.createOutline(COLORS.highlight, 1);
        highlight.visible = false;
        this.placeInCell(highlight, x, y);

        this.boardGroup.add(stateOverlay, highlight);
        this.cells[this.cellIndex(x, y)] = { key: 'empty', content: null, stateOverlay, highlight };
      }
    }

    this.createStateMaterials();

    // Placement preview: up to two cells (a tile block)
    const footprintMaterial = new THREE.MeshBasicMaterial({
      color: COLORS.highlight,
      transparent: true,
      opacity: 0.15, // rgba(255, 187, 0, 0.15) from .preview-item-cell
      depthWrite: false,
    });
    this.disposables.push(footprintMaterial);

    for (let i = 0; i < 2; i++) {
      const footprint = new THREE.Mesh(overlayGeometry, footprintMaterial);
      footprint.position.y = 0.003;
      footprint.visible = false;
      const outline = this.createOutline(COLORS.highlight, 0.8);
      outline.visible = false;
      this.boardGroup.add(footprint, outline);
      this.previews.push({ key: '', content: null, footprint, outline });
    }
  }

  private stateMaterials = new Map<string, THREE.Material>();

  // Dotted background from .cell.healthy / .cell.unhealthy
  private createStateMaterials(): void {
    const dotsPerCell = 7;

    [TileState.Healthy, TileState.Unhealthy].forEach(state => {
      const canvas = document.createElement('canvas');
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.fillStyle = state === TileState.Healthy ? COLORS.healthy : COLORS.unhealthy;
        ctx.beginPath();
        ctx.arc(8, 8, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      const texture = new THREE.CanvasTexture(canvas);
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(dotsPerCell, dotsPerCell);
      texture.colorSpace = THREE.SRGBColorSpace;

      const material = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
      });

      this.stateMaterials.set(state, material);
      this.disposables.push(texture, material);
    });
  }

  private updateStateOverlay(cell: CellObjects, state: string | undefined): void {
    const material = state ? this.stateMaterials.get(state) : undefined;

    cell.stateOverlay.visible = Boolean(material);

    if (material) {
      cell.stateOverlay.material = material;
    }
  }

  // Square frame lying on the board, used for highlight / hover / preview outlines
  private outlineGeometry: THREE.ShapeGeometry | null = null;

  private createOutline(color: number, opacity: number): THREE.Mesh {
    if (!this.outlineGeometry) {
      const outer = 0.48;
      const inner = 0.42;
      const shape = new THREE.Shape();
      shape.moveTo(-outer, -outer);
      shape.lineTo(outer, -outer);
      shape.lineTo(outer, outer);
      shape.lineTo(-outer, outer);
      shape.closePath();
      const hole = new THREE.Path();
      hole.moveTo(-inner, -inner);
      hole.lineTo(-inner, inner);
      hole.lineTo(inner, inner);
      hole.lineTo(inner, -inner);
      hole.closePath();
      shape.holes.push(hole);

      this.outlineGeometry = new THREE.ShapeGeometry(shape);
      this.outlineGeometry.rotateX(-Math.PI / 2);
      this.disposables.push(this.outlineGeometry);
    }

    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      depthWrite: false,
    });
    this.disposables.push(material);

    const mesh = new THREE.Mesh(this.outlineGeometry, material);
    mesh.position.y = 0.005;
    mesh.renderOrder = 1;

    return mesh;
  }

  private placeInCell(obj: THREE.Object3D, x: number, y: number): void {
    const world = cellToWorld(x, y, this.size);
    obj.position.x = world.x;
    obj.position.z = world.z;
  }

  private syncPreview(placements: ReturnType<typeof getPreviewPlacements>): void {
    const isValid = placements.every(
      p => p.x >= 0 && p.x < this.size && p.y >= 0 && p.y < this.size
    );

    this.previews.forEach((preview, i) => {
      const placement = placements[i];
      const visible = Boolean(placement);

      preview.footprint.visible = visible;
      preview.outline.visible = visible;

      if (!placement) {
        this.removeContent(preview.content, false);
        preview.content = null;
        preview.key = '';
        return;
      }

      this.placeInCell(preview.footprint, placement.x, placement.y);
      this.placeInCell(preview.outline, placement.x, placement.y);
      (preview.footprint.material as THREE.MeshBasicMaterial).color.set(
        isValid ? COLORS.highlight : COLORS.invalid
      );
      (preview.outline.material as THREE.MeshBasicMaterial).color.set(
        isValid ? COLORS.highlight : COLORS.invalid
      );

      const key = `${placement.x},${placement.y}|${getTileVisualKey(placement.tile)}`;

      if (key !== preview.key) {
        this.removeContent(preview.content, false);
        preview.content = null;
        preview.key = key;

        if (placement.tile) {
          preview.content = this.factory.build(placement.tile, placement.x, placement.y, true);
          this.placeInCell(preview.content, placement.x, placement.y);
          this.boardGroup.add(preview.content);
          this.popIn(preview.content, 0, false, 0.15);
        }
      }
    });
  }

  private popIn(obj: THREE.Object3D, delay: number, isReplacing: boolean, duration = 0.5): void {
    obj.scale.setScalar(isReplacing ? 0.6 : 0.01);
    this.tween(obj.scale, {
      x: 1,
      y: 1,
      z: 1,
      delay,
      duration,
      ease: 'back.out(1.7)',
    });
  }

  private removeContent(obj: THREE.Object3D | null, animate = true): void {
    if (!obj) {
      return;
    }

    gsap.killTweensOf(obj.scale);

    const remove = () => {
      this.factory.release(obj);
      obj.removeFromParent();
    };

    if (!animate || !obj.visible) {
      remove();
      return;
    }

    this.tween(obj.scale, {
      x: 0.01,
      y: 0.01,
      z: 0.01,
      duration: 0.2,
      ease: 'back.in(1.7)',
      onComplete: remove,
    });
  }

  private getCellFromEvent(event: PointerEvent): BoardCell | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    const hit = new THREE.Vector3();

    this.raycaster.setFromCamera(pointer, this.camera);

    if (!this.raycaster.ray.intersectPlane(this.boardPlane, hit)) {
      return null;
    }

    return worldToCell(hit.x, hit.z, this.size);
  }

  private handlePointerDown = (event: PointerEvent): void => {
    this.activePointers.add(event.pointerId);

    if (this.activePointers.size > 1) {
      this.hasMultiTouched = true;
    }

    if (this.activePointers.size === 1) {
      this.hasMultiTouched = false;
      this.pointerDown = { x: event.clientX, y: event.clientY, id: event.pointerId };
    }
  };

  private handlePointerUp = (event: PointerEvent): void => {
    this.activePointers.delete(event.pointerId);
    const down = this.pointerDown;

    if (!down || down.id !== event.pointerId) {
      return;
    }

    this.pointerDown = null;

    // A tap, not the end of an orbit drag or pinch
    const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);

    if (moved > CLICK_MOVE_TOLERANCE || this.hasMultiTouched) {
      return;
    }

    const cell = this.getCellFromEvent(event);

    if (cell) {
      this.onCellClick(cell.x, cell.y);
    }
  };

  private handlePointerCancel = (event: PointerEvent): void => {
    this.activePointers.delete(event.pointerId);
    this.pointerDown = null;
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse') {
      return;
    }

    const cell = this.activePointers.size === 0 ? this.getCellFromEvent(event) : null;

    this.hoverOutline.visible = Boolean(cell);
    this.renderer.domElement.style.cursor = cell ? 'pointer' : 'grab';

    if (cell) {
      this.placeInCell(this.hoverOutline, cell.x, cell.y);
    }
  };

  private handlePointerLeave = (): void => {
    this.hoverOutline.visible = false;
  };

  private addPointerEvents(): void {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.handlePointerDown);
    el.addEventListener('pointerup', this.handlePointerUp);
    el.addEventListener('pointercancel', this.handlePointerCancel);
    el.addEventListener('pointermove', this.handlePointerMove);
    el.addEventListener('pointerleave', this.handlePointerLeave);
  }

  private removePointerEvents(): void {
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.handlePointerDown);
    el.removeEventListener('pointerup', this.handlePointerUp);
    el.removeEventListener('pointercancel', this.handlePointerCancel);
    el.removeEventListener('pointermove', this.handlePointerMove);
    el.removeEventListener('pointerleave', this.handlePointerLeave);
  }
}
