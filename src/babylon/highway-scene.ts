/**
 * Babylon.js 三维场景服务:
 * 路线/地形/横断面渲染、视距遮挡可视化、驾驶员漫游(白天/夜间车灯/雾天)。
 * 引擎与场景懒加载, 组件卸载时 dispose 释放 WebGL 资源。
 */
import {
  ArcRotateCamera,
  Color3,
  Color4,
  Engine,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  PointLight,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexData,
} from 'babylonjs';
import type { Alignment3D } from '../core/alignment3d';
import type { CrossSectionModel } from '../core/cross-section';
import type { DEMModel } from '../core/dem';
import type { CheckRun, StationCheckResult } from '../types';
import { formatStation } from '../core/math-utils';

/** 测量坐标(x 东, y 北, z 高) -> Babylon 右手系(x, y=up, z) */
function toV3(x: number, y: number, z: number): Vector3 {
  return new Vector3(x, z, -y);
}

export class HighwayScene {
  readonly engine: Engine;
  readonly scene: Scene;
  private camera: ArcRotateCamera;
  private hemi: HemisphericLight;
  private headLight: PointLight;
  private root: TransformNode;
  private obstructionNode: TransformNode | null = null;
  private align: Alignment3D | null = null;
  private raf = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.78, 0.86, 0.92, 1);

    this.camera = new ArcRotateCamera('cam', -Math.PI / 2, Math.PI / 3, 600, Vector3.Zero(), this.scene);
    this.camera.attachControl(canvas, true);
    this.camera.wheelDeltaPercentage = 0.01;
    this.camera.minZ = 0.5;
    this.camera.maxZ = 20000;

    this.hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), this.scene);
    this.hemi.intensity = 0.95;

    // 夜间车灯(点光源, 跟随驾驶员)
    this.headLight = new PointLight('head', Vector3.Zero(), this.scene);
    this.headLight.intensity = 0;
    this.headLight.range = 120;

    this.root = new TransformNode('root', this.scene);
    this.engine.runRenderLoop(() => this.scene.render());
    this.raf = 1;
    const onResize = () => this.engine.resize();
    window.addEventListener('resize', onResize);
    this.cleanupResize = () => window.removeEventListener('resize', onResize);
  }
  private cleanupResize: () => void;

  /** 渲染路线中线、路面带状体与横断面地物 */
  renderAlignment(align: Alignment3D, xs: CrossSectionModel, dem: DEMModel | null): void {
    this.align = align;
    this.clearRoot();
    this.root = new TransformNode('alignRoot', this.scene);

    // 1) 中线(20m 采样)
    const frames = align.sampleFrames(20);
    const centerPts = frames.map((f) => toV3(f.x, f.y, f.z + 0.15));
    const centerLine = MeshBuilder.CreateLines('center', { points: centerPts }, this.scene);
    centerLine.color = new Color3(1, 0.9, 0.2);
    centerLine.parent = this.root;

    // 2) 路面: 左右车道边线带状三角网
    this.buildRoadRibbon(align, xs);

    // 3) 护栏/边坡地物: 沿轮廓中的 barrier/slope/green 点放样成线
    this.buildCrossFeatures(align, xs);

    // 4) DEM 地形
    if (dem) this.buildTerrain(dem);

    // 取景框定位到路线中部
    const mid = frames[Math.floor(frames.length / 2)];
    this.camera.target = toV3(mid.x, mid.y, mid.z);
    this.camera.radius = 800;
  }

  /** 路面三角带: 沿路线在左右半幅边缘取点 */
  private buildRoadRibbon(align: Alignment3D, xs: CrossSectionModel): void {
    const frames = align.sampleFrames(10);
    const left: Vector3[] = [];
    const right: Vector3[] = [];
    for (const f of frames) {
      const sec = xs.sectionAt(f.station);
      const lEdge = sec.find((p) => p.kind === 'road' && p.offset < 0) ?? sec[0];
      const rEdge = [...sec].reverse().find((p) => p.kind === 'road' && p.offset > 0) ?? sec[sec.length - 1];
      const wl = align.worldPoint(f, lEdge.offset, lEdge.dz);
      const wr = align.worldPoint(f, rEdge.offset, rEdge.dz);
      left.push(toV3(wl.x, wl.y, wl.z + 0.05));
      right.push(toV3(wr.x, wr.y, wr.z + 0.05));
    }
    const ribbon = MeshBuilder.CreateRibbon(
      'road',
      { pathArray: [left, right], closeArray: false, closePath: false },
      this.scene,
    );
    const mat = new StandardMaterial('roadMat', this.scene);
    mat.diffuseColor = new Color3(0.32, 0.33, 0.36);
    mat.specularColor = new Color3(0.05, 0.05, 0.05);
    ribbon.material = mat;
    ribbon.parent = this.root;
  }

  /** 横断面特征物放样: 护栏(红)、边坡(棕)、绿化(绿) */
  private buildCrossFeatures(align: Alignment3D, xs: CrossSectionModel): void {
    const frames = align.sampleFrames(15);
    const buckets: Record<string, Vector3[]> = {
      barrier: [],
      slope: [],
      green: [],
      'fill-slope': [],
    };
    for (const f of frames) {
      const profile = xs.profileWorldAt(align, f);
      for (const p of profile) {
        if (buckets[p.kind]) buckets[p.kind].push(toV3(p.x, p.y, p.z));
      }
    }
    const colors: Record<string, Color3> = {
      barrier: new Color3(0.85, 0.2, 0.2),
      slope: new Color3(0.55, 0.4, 0.25),
      green: new Color3(0.2, 0.65, 0.25),
      'fill-slope': new Color3(0.6, 0.5, 0.35),
    };
    for (const key of Object.keys(buckets)) {
      if (buckets[key].length < 2) continue;
      const lines = MeshBuilder.CreateLines(`feat-${key}`, { points: buckets[key] }, this.scene);
      lines.color = colors[key];
      lines.parent = this.root;
    }
  }

  /** DEM 地形网格(降采样以控制顶点数) */
  private buildTerrain(dem: DEMModel): void {
    const d = dem.data;
    const step = Math.max(1, Math.round(d.cellSize === 10 ? 2 : 1));
    const cols = Math.floor(d.cols / step);
    const rows = Math.floor(d.rows / step);
    const positions: number[] = [];
    const indices: number[] = [];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const gi = j * step * d.cols + i * step;
        const wx = d.originX + i * step * d.cellSize;
        const wy = d.originY + j * step * d.cellSize;
        const v = toV3(wx, wy, d.heights[gi]);
        positions.push(v.x, v.y, v.z);
      }
    }
    for (let j = 0; j < rows - 1; j++) {
      for (let i = 0; i < cols - 1; i++) {
        const a = j * cols + i;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const mesh = new Mesh('terrain', this.scene);
    const vertexData = new VertexData();
    vertexData.positions = positions;
    vertexData.indices = indices;
    vertexData.applyToMesh(mesh, false);
    const mat = new StandardMaterial('terrainMat', this.scene);
    mat.diffuseColor = new Color3(0.45, 0.55, 0.38);
    mat.backFaceCulling = false;
    mesh.material = mat;
    mesh.parent = this.root;
  }

  /** 叠加视距校核结果: 不合格桩号红色标记 + 遮挡点 + 视线 */
  renderCheckResult(run: CheckRun, align: Alignment3D): void {
    if (this.obstructionNode) {
      this.obstructionNode.dispose();
    }
    const node = new TransformNode('obstructions', this.scene);
    const red = new Color3(1, 0.1, 0.1);
    const green = new Color3(0.1, 0.8, 0.3);

    for (const r of run.results) {
      const f = align.frameAt(r.station);
      // 桩号标记小球
      const marker = MeshBuilder.CreateSphere(
        `m-${r.station}`,
        { diameter: r.pass ? 2.5 : 5, segments: 6 },
        this.scene,
      );
      const w = align.worldPoint(f, 0, 1.5);
      marker.position = toV3(w.x, w.y, w.z);
      const mm = new StandardMaterial(`mm-${r.station}`, this.scene);
      mm.diffuseColor = r.pass ? green : red;
      mm.emissiveColor = r.pass ? new Color3(0.05, 0.3, 0.1) : new Color3(0.5, 0.02, 0.02);
      marker.material = mm;
      marker.parent = node;

      // 不合格: 画视线(眼->遮挡点)与遮挡物警示体
      if (!r.pass && r.obstructionPoint && r.eyePoint) {
        const line = MeshBuilder.CreateLines(
          `sight-${r.station}`,
          {
            points: [
              toV3(r.eyePoint.x, r.eyePoint.y, r.eyePoint.z),
              toV3(r.obstructionPoint.x, r.obstructionPoint.y, r.obstructionPoint.z),
            ],
          },
          this.scene,
        );
        line.color = new Color3(1, 0.4, 0.1);
        line.parent = node;

        const warn = MeshBuilder.CreateBox(`warn-${r.station}`, { size: 6 }, this.scene);
        warn.position = toV3(r.obstructionPoint.x, r.obstructionPoint.y, r.obstructionPoint.z);
        const wm = new StandardMaterial(`wm-${r.station}`, this.scene);
        wm.diffuseColor = new Color3(1, 0.2, 0.2);
        wm.emissiveColor = new Color3(0.6, 0.05, 0.05);
        warn.material = wm;
        warn.parent = node;
      }
    }
    this.obstructionNode = node;
  }

  /** 驾驶员视角: 相机贴到指定桩号车道, 沿切线方向 */
  setDriveView(station: number, align: Alignment3D, eyeOffset = 3): void {
    const f = align.frameAt(station);
    const eye = align.worldPoint(f, eyeOffset, 1.2);
    const ahead = align.frameAt(Math.min(station + 30, align.length));
    const target = align.worldPoint(ahead, eyeOffset, 1.0);
    this.camera.position = toV3(eye.x, eye.y, eye.z);
    this.camera.setTarget(toV3(target.x, target.y, target.z));
    this.camera.detachControl();
    this.headLight.position = toV3(eye.x, eye.y, eye.z - 0.3);
  }

  /** 工况视觉: day/night/fog */
  applyCondition(condition: 'day' | 'night' | 'fog', fogVisibility = 100): void {
    if (condition === 'day') {
      this.scene.clearColor = new Color4(0.78, 0.86, 0.92, 1);
      this.hemi.intensity = 0.95;
      this.headLight.intensity = 0;
      this.scene.fogMode = Scene.FOGMODE_NONE;
    } else if (condition === 'night') {
      this.scene.clearColor = new Color4(0.02, 0.03, 0.07, 1);
      this.hemi.intensity = 0.12;
      this.headLight.intensity = 1.6;
      this.scene.fogMode = Scene.FOGMODE_EXP2;
      this.scene.fogDensity = 0.004;
      this.scene.fogColor = new Color3(0.05, 0.07, 0.12);
    } else {
      this.scene.clearColor = new Color4(0.82, 0.83, 0.85, 1);
      this.hemi.intensity = 0.7;
      this.headLight.intensity = 0;
      this.scene.fogMode = Scene.FOGMODE_EXP2;
      // 雾密度与能见度反推: density≈3.9/能见距离(能见度取透射率~2%阈值)
      this.scene.fogDensity = 3.9 / Math.max(20, fogVisibility);
      this.scene.fogColor = new Color3(0.8, 0.81, 0.83);
    }
  }

  /** 截图(dataURL), 用于报告 */
  screenshot(): string {
    this.scene.render();
    return this.engine.getRenderingCanvas()?.toDataURL('image/png') ?? '';
  }

  /** 清除视距标注图层 */
  clearObstructionLayer(): void {
    this.obstructionNode?.dispose();
    this.obstructionNode = null;
  }

  focusStation(station: number, align: Alignment3D): void {
    const f = align.frameAt(station);
    this.camera.attachControl(this.canvas, true);
    this.camera.target = toV3(f.x, f.y, f.z);
    this.camera.radius = 200;
  }

  private clearRoot(): void {
    this.obstructionNode?.dispose();
    this.obstructionNode = null;
    this.root.dispose(false, true);
  }

  dispose(): void {
    if (this.raf) this.engine.stopRenderLoop();
    this.cleanupResize();
    this.scene.dispose();
    this.engine.dispose();
  }
}

export function describeObstruction(r: StationCheckResult): string {
  const kindName: Record<string, string> = {
    'cut-slope': '挖方边坡',
    barrier: '护栏/挡墙',
    green: '中分带绿化',
    'crest-curve': '凸形竖曲线路面',
    terrain: '地形(DEM)',
    'fill-slope': '填方边坡',
  };
  const kind = r.obstructionKind ? kindName[r.obstructionKind] ?? r.obstructionKind : '无';
  return `${formatStation(r.station)} 被【${kind}】遮挡, 遮挡距离 ${r.obstructionDistance ?? '-'}m`;
}
