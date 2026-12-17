import * as THREE from '../vendor/three.module.min.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { ROOMS } from './config.js';

// 生成程序化木地板纹理（零外部图片依赖，离线与首屏秒开）
function createWoodTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#9c7a56';
  ctx.fillRect(0, 0, 512, 512);

  const plankH = 64;
  const plankW = 256;
  for (let row = 0; row < 8; row++) {
    const offset = (row % 2) * 128;
    for (let col = -1; col < 3; col++) {
      const x = col * plankW + offset;
      const y = row * plankH;
      const shade = ((row * 7 + col * 13) % 5) * 4 - 8;
      ctx.fillStyle = `rgb(${156 + shade}, ${122 + shade}, ${86 + Math.round(shade * 0.7)})`;
      ctx.fillRect(x + 1, y + 1, plankW - 2, plankH - 2);

      // 微木纹线条
      ctx.strokeStyle = 'rgba(75, 50, 28, 0.10)';
      ctx.lineWidth = 1;
      for (let g = 8; g < plankH - 4; g += 11) {
        ctx.beginPath();
        ctx.moveTo(x + 4, y + g);
        ctx.lineTo(x + plankW - 4, y + g + ((g % 3) - 1) * 2);
        ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(55, 38, 22, 0.28)';
    ctx.fillRect(0, row * plankH, 512, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.2, 2.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 生成客餐厅柔光大砖纹理
function createTileTexture(baseRgb = [194, 192, 186], groutAlpha = 0.18, repeat = 3.2) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = `rgb(${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]})`;
  ctx.fillRect(0, 0, 256, 256);

  // 微石材肌理噪点
  for (let i = 0; i < 450; i++) {
    const x = (i * 73) % 256;
    const y = (i * 137) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.035)';
    ctx.fillRect(x, y, 6, 6);
  }

  ctx.strokeStyle = `rgba(60, 65, 75, ${groutAlpha})`;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 254, 254);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 生成地面暖光晕贴图
function createGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 214, 150, 0.55)');
  grad.addColorStop(0.45, 'rgba(255, 198, 120, 0.20)');
  grad.addColorStop(1, 'rgba(255, 190, 110, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class MiniHomeScene {
  constructor(container, overlayContainer, store, onSelectRoom) {
    this.container = container;
    this.overlayContainer = overlayContainer;
    this.store = store;
    this.onSelectRoom = onSelectRoom;

    this.wallHeight = 2.38;
    this.lightNodes = new Map();
    this.curtainNodes = new Map();
    this.acNodes = new Map();
    this.roomBadges = new Map();
    this.roomFloors = [];

    this.cameraTween = null;
    this._needsRenderFrames = 40;
    this._disposed = false;

    this._initEngine();
    this._initMaterials();
    this._buildApartment02();
    this._buildDevices();
    this._buildBadges();
    this._bindInteractions();

    this.syncFromStore('init');
    this._animate();
  }

  _initEngine() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0c1018');

    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.2, 60);
    this.camera.position.set(8.8, 12.2, 12.6);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    // 针对 2018 款 iPad (A10) 限制最大像素比为 2，兼顾清晰度与持久冷静不发烫
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(-0.3, 0.3, 0.2);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.minPolarAngle = 0.02;
    this.controls.minDistance = 4.2;
    this.controls.maxDistance = 24;
    this.controls.addEventListener('change', () => this.requestWake(6));
    this.drawerOpen = true;
    this._applyFrustumOffset();

    // 环境天光 + 主方向光（仅 1 张轻量阴影贴图，所有房间点光源零阴影开销）
    this.hemiLight = new THREE.HemisphereLight('#6f86b5', '#1d222e', 0.62);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight('#9ab4e8', 0.68);
    this.dirLight.position.set(7.5, 13.5, 9.5);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.width = 1024;
    this.dirLight.shadow.mapSize.height = 1024;
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 32;
    const d = 8.5;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.dirLight.shadow.bias = -0.0008;
    this.scene.add(this.dirLight);

    // 南向阳光（随主次卧窗帘开合与昼夜模式平滑变化）
    this.southSunFill = new THREE.DirectionalLight('#ffe4b8', 0.15);
    this.southSunFill.position.set(0, 6.5, 11.5);
    this.scene.add(this.southSunFill);

    this.root = new THREE.Group();
    this.scene.add(this.root);
  }

  _initMaterials() {
    const woodTex = createWoodTexture();
    const livingTileTex = createTileTexture([196, 193, 187], 0.16, 3.0);
    const bathTileTex = createTileTexture([152, 158, 166], 0.24, 3.8);
    this.glowTex = createGlowTexture();

    this.mats = {
      slab: new THREE.MeshStandardMaterial({ color: '#1b212d', roughness: 0.9, metalness: 0.05 }),
      plinth: new THREE.MeshStandardMaterial({ color: '#111620', roughness: 0.95 }),
      wall: new THREE.MeshStandardMaterial({ color: '#d8dce3', roughness: 0.84, metalness: 0.02 }),
      wallCap: new THREE.MeshStandardMaterial({ color: '#eef1f6', roughness: 0.55 }),
      woodFloor: new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.68, metalness: 0.04 }),
      livingTile: new THREE.MeshStandardMaterial({ map: livingTileTex, roughness: 0.52, metalness: 0.06 }),
      bathTile: new THREE.MeshStandardMaterial({ map: bathTileTex, roughness: 0.62, metalness: 0.05 }),
      doorWood: new THREE.MeshStandardMaterial({ color: '#6e5239', roughness: 0.65 }),
      doorFrame: new THREE.MeshStandardMaterial({ color: '#463527', roughness: 0.6 }),
      metalDark: new THREE.MeshStandardMaterial({ color: '#252a34', roughness: 0.4, metalness: 0.55 }),
      glass: new THREE.MeshPhysicalMaterial({
        color: '#9ec5e8',
        transparent: true,
        opacity: 0.30,
        roughness: 0.12,
        metalness: 0.05,
      }),
      frostedGlass: new THREE.MeshStandardMaterial({
        color: '#bfd4e6',
        transparent: true,
        opacity: 0.48,
        roughness: 0.45,
      }),
      sofaDark: new THREE.MeshStandardMaterial({ color: '#262932', roughness: 0.78 }),
      cushionWarm: new THREE.MeshStandardMaterial({ color: '#e0a958', roughness: 0.8 }),
      cushionLight: new THREE.MeshStandardMaterial({ color: '#d9d6ce', roughness: 0.82 }),
      walnut: new THREE.MeshStandardMaterial({ color: '#4a3525', roughness: 0.58 }),
      oakCabinet: new THREE.MeshStandardMaterial({ color: '#c4ae92', roughness: 0.68 }),
      whiteCabinet: new THREE.MeshStandardMaterial({ color: '#e6e5e0', roughness: 0.52 }),
      quartz: new THREE.MeshStandardMaterial({ color: '#f2f1ed', roughness: 0.32, metalness: 0.08 }),
      bedSheet: new THREE.MeshStandardMaterial({ color: '#eceae4', roughness: 0.85 }),
      duvetMaster: new THREE.MeshStandardMaterial({ color: '#8c7d70', roughness: 0.86 }),
      duvetSec: new THREE.MeshStandardMaterial({ color: '#788b84', roughness: 0.86 }),
      rug: new THREE.MeshStandardMaterial({ color: '#aca69b', roughness: 0.94 }),
      ceramic: new THREE.MeshStandardMaterial({ color: '#f4f6f8', roughness: 0.25, metalness: 0.05 }),
      plantLeaf: new THREE.MeshStandardMaterial({ color: '#3e7a4e', roughness: 0.68 }),
      curtainFabric: new THREE.MeshStandardMaterial({
        color: '#d8cfc2',
        roughness: 0.88,
        side: THREE.DoubleSide,
      }),
      curtainSheer: new THREE.MeshStandardMaterial({
        color: '#f5f3ee',
        transparent: true,
        opacity: 0.26,
        roughness: 0.7,
        side: THREE.DoubleSide,
      }),
      contactShadow: new THREE.MeshBasicMaterial({
        color: '#080a0f',
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      }),
    };
  }

  // 构建 10#楼 02户 完整建筑体块、门窗与各房间家具
  _buildApartment02() {
    // 1. 底部建筑托盘基座（按 02户 真实轮廓切割，东北角避让公共电梯井）
    this._addSlabBlock(-5.75, 2.45, -5.05, 3.75, 0.28); // 主体西+中轴
    this._addSlabBlock(2.45, 5.15, 0.05, 3.75, 0.28); // 南次卧（电梯井南侧）
    this._addSlabBlock(-1.62, 5.15, 3.75, 5.25, 0.28); // 南向双联大阳台
    this._addSlabBlock(-4.88, -2.02, 3.75, 4.35, 0.28); // 主卧南向飘窗底板

    // 2. 分房间地面铺装（可用于点击拾取房间）
    this._addFloor('master_bedroom', -5.6, -1.5, -0.2, 3.6, this.mats.woodFloor);
    this._addFloor('study', -5.6, -3.0, -4.9, -2.3, this.mats.woodFloor);
    this._addFloor('sec_bedroom', 2.1, 5.0, 0.2, 3.6, this.mats.woodFloor);

    this._addFloor('living', -1.5, 2.1, 0.2, 3.6, this.mats.livingTile);
    this._addFloor('dining', -1.5, 2.1, -2.6, 0.2, this.mats.livingTile);
    this._addFloor('dining', 0.9, 2.3, -4.7, -2.6, this.mats.livingTile); // 玄关归入客餐厅动线
    this._addFloor('living', -3.8, -1.5, -1.5, -0.2, this.mats.livingTile); // 西侧卧室小过道
    this._addFloor('living', -3.8, -3.0, -2.3, -1.5, this.mats.livingTile); // 书房门前短过道

    this._addFloor('kitchen', -1.5, 0.9, -4.9, -2.6, this.mats.livingTile);
    this._addFloor('bath', -5.6, -3.8, -2.3, -0.2, this.mats.bathTile); // 主卫
    this._addFloor('bath', -3.0, -1.5, -4.9, -1.5, this.mats.bathTile); // 客卫（干湿分离）
    this._addFloor('balcony', -1.5, 5.0, 3.6, 5.1, this.mats.bathTile); // 南向双联大阳台

    // 3. 外墙与内隔墙（含精准门洞、窗洞与顶面压条）
    const H = this.wallHeight;
    const T_EXT = 0.18;
    const T_INT = 0.12;

    // 西外墙（与03户分户剪力墙） X = -5.6, Z: [-4.9, 3.6]
    this._addWallZ(-5.6, -4.9, 3.6, H, T_EXT, [
      { z1: -1.65, z2: -0.95, y1: 1.25, y2: 2.05, type: 'frostedWindow' }, // 主卫高窗
    ]);

    // 北外墙：书房 + 客卫 + 厨房 Z = -4.9, X: [-5.6, 0.9]
    this._addWallX(-4.9, -5.6, 0.9, H, T_EXT, [
      { x1: -4.85, x2: -3.65, y1: 0.85, y2: 2.05, type: 'window' }, // 书房北窗
      { x1: -2.6, x2: -1.95, y1: 1.15, y2: 2.05, type: 'frostedWindow' }, // 客卫北窗
      { x1: -0.95, x2: 0.25, y1: 0.95, y2: 2.05, type: 'window' }, // 厨房北窗
    ]);

    // 玄关北墙与入户东墙
    this._addWallX(-4.7, 0.9, 2.3, H, T_EXT);
    this._addWallZ(0.9, -4.9, -4.7, H, T_EXT);
    this._addWallZ(2.3, -4.7, -2.6, H, T_EXT, [
      { z1: -4.15, z2: -3.15, y1: 0, y2: 2.08, type: 'entryDoor' }, // 东北角入户大门
    ]);
    this._addWallX(-2.6, 2.1, 2.3, H, T_EXT);

    // 客餐厅东侧靠电梯井墙 X = 2.1, Z: [-2.6, 0.2]
    this._addWallZ(2.1, -2.6, 0.2, H, T_EXT);
    // 南次卧北墙（电梯井南壁） Z = 0.2, X: [2.1, 5.0]
    this._addWallX(0.2, 2.1, 5.0, H, T_EXT);
    // 南次卧东墙（与01户分户墙） X = 5.0, Z: [0.2, 3.6]
    this._addWallZ(5.0, 0.2, 3.6, H, T_EXT);

    // 主卧南外墙 + 南向飘窗包厢
    this._addWallX(3.6, -5.6, -4.8, H, T_EXT);
    this._addWallX(3.6, -2.1, -1.5, H, T_EXT);
    // 飘窗三面矮墙+全景玻璃 (X: -4.8 ~ -2.1, Z: 3.6 ~ 4.25)
    this._addLowWallZ(-4.8, 3.6, 4.25, 0.48, 0.14);
    this._addLowWallZ(-2.1, 3.6, 4.25, 0.48, 0.14);
    this._addLowWallX(4.25, -4.8, -2.1, 0.48, 0.14);
    this._addWindowBandX(4.25, -4.75, -2.15, 0.48, 2.15);
    this._addWindowBandZ(-4.8, 3.62, 4.22, 0.48, 2.15);
    this._addWindowBandZ(-2.1, 3.62, 4.22, 0.48, 2.15);
    // 飘窗顶梁压边
    this._addBeamX(3.6, -4.8, -2.1, 2.15, H, T_EXT);

    // 客厅 + 南次卧通往南向双联阳台隔墙 Z = 3.6, X: [-1.5, 5.0]
    this._addWallX(3.6, -1.5, 5.0, H, T_INT, [
      { x1: -0.95, x2: 1.55, y1: 0, y2: 2.12, type: 'slidingGlass' }, // 客厅大推拉门
      { x1: 2.48, x2: 4.62, y1: 0, y2: 2.12, type: 'slidingGlass' }, // 次卧阳台落地推拉门
    ]);

    // 南向双联大阳台三面现代封窗护栏（高透景观视野）
    this._addLowWallZ(-1.5, 3.6, 5.1, 0.95, 0.12);
    this._addLowWallZ(5.0, 3.6, 5.1, 0.95, 0.12);
    this._addLowWallX(5.1, -1.5, 5.0, 0.45, 0.12);
    this._addBalconyRailX(5.1, -1.45, 4.95, 0.45, 1.25);

    // --- 室内分户隔墙与房门 ---
    // 厨房与玄关隔墙 X = 0.9, Z: [-4.7, -2.6]
    this._addWallZ(0.9, -4.7, -2.6, H, T_INT);
    // 厨房南墙（含黑框双扇玻璃推拉门） Z = -2.6, X: [-1.5, 0.9]
    this._addWallX(-2.6, -1.5, 0.9, H, T_INT, [
      { x1: -0.95, x2: 0.45, y1: 0, y2: 2.1, type: 'slidingGlass' },
    ]);

    // 客厅与南次卧隔墙 X = 2.1, Z: [0.2, 3.6]（西北角开次卧木门）
    this._addWallZ(2.1, 0.2, 3.6, H, T_INT, [
      { z1: 0.38, z2: 1.22, y1: 0, y2: 2.08, type: 'woodDoor' },
    ]);

    // 西侧静区与客餐厅主隔墙 X = -1.5（中间 [-1.45, -0.2] 为敞开过道垭口）
    this._addWallZ(-1.5, -4.9, -1.5, H, T_INT);
    this._addBeamZ(-1.5, -1.5, -0.2, 2.12, H, T_INT);
    this._addWallZ(-1.5, -0.2, 3.6, H, T_INT);

    // 主卧北墙 Z = -0.2, X: [-5.6, -1.5]（西段进主卫门，东段进主卧门）
    this._addWallX(-0.2, -5.6, -1.5, H, T_INT, [
      { x1: -4.55, x2: -3.88, y1: 0, y2: 2.05, type: 'frostedDoor' }, // 主卫门
      { x1: -2.68, x2: -1.82, y1: 0, y2: 2.08, type: 'woodDoor' }, // 主卧门
    ]);

    // 主卫东墙 X = -3.8, Z: [-2.3, -0.2]
    this._addWallZ(-3.8, -2.3, -0.2, H, T_INT);
    // 书房南墙 + 主卫北墙 Z = -2.3, X: [-5.6, -3.0]（东段进书房门）
    this._addWallX(-2.3, -5.6, -3.0, H, T_INT, [
      { x1: -3.76, x2: -3.04, y1: 0, y2: 2.08, type: 'woodDoor' }, // 书房门
    ]);

    // 书房与客卫隔墙 X = -3.0, Z: [-4.9, -1.5]
    this._addWallZ(-3.0, -4.9, -1.5, H, T_INT);
    // 客卫南墙（朝过道开口进干区洗手台） Z = -1.5, X: [-3.0, -1.5]
    this._addWallX(-1.5, -3.0, -1.5, H, T_INT, [
      { x1: -2.65, x2: -1.85, y1: 0, y2: 2.08, type: 'openArch' },
    ]);
    // 客卫干湿分离隔断 Z = -2.65, X: [-3.0, -1.5]
    this._addWallX(-2.65, -3.0, -1.5, H, 0.09, [
      { x1: -2.55, x2: -1.9, y1: 0, y2: 2.05, type: 'frostedDoor' },
    ]);

    // 4. 全屋精致微缩家具摆设
    this._furnishLivingAndDining();
    this._furnishKitchenAndFoyer();
    this._furnishMasterSuite();
    this._furnishSecondaryBedroom();
    this._furnishStudyAndGuestBath();
    this._furnishBalcony();
  }

  _addSlabBlock(x1, x2, z1, z2, thickness) {
    const w = x2 - x1;
    const d = z2 - z1;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w, thickness, d), this.mats.slab);
    slab.position.set((x1 + x2) / 2, -thickness / 2, (z1 + z2) / 2);
    slab.receiveShadow = true;
    this.root.add(slab);

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.2, w - 0.16), 0.14, Math.max(0.2, d - 0.16)),
      this.mats.plinth
    );
    plinth.position.set((x1 + x2) / 2, -thickness - 0.07, (z1 + z2) / 2);
    this.root.add(plinth);
  }

  _addFloor(roomId, x1, x2, z1, z2, mat) {
    const geo = new THREE.PlaneGeometry(x2 - x1, z2 - z1);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((x1 + x2) / 2, 0.005, (z1 + z2) / 2);
    mesh.receiveShadow = true;
    mesh.userData.roomId = roomId;
    this.root.add(mesh);
    this.roomFloors.push(mesh);
  }

  _addWallBox(cx, cy, cz, sx, sy, sz, withCap = true) {
    if (sx <= 0.005 || sy <= 0.005 || sz <= 0.005) return;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), this.mats.wall);
    wall.position.set(cx, cy, cz);
    wall.castShadow = true;
    wall.receiveShadow = true;
    this.root.add(wall);

    if (withCap && Math.abs(cy + sy / 2 - this.wallHeight) < 0.03) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(sx + 0.01, 0.025, sz + 0.01), this.mats.wallCap);
      cap.position.set(cx, this.wallHeight + 0.012, cz);
      this.root.add(cap);
    }
  }

  _addWallX(z, x1, x2, h, thickness, openings = []) {
    const sorted = [...openings].sort((a, b) => a.x1 - b.x1);
    let cursor = x1;
    for (const op of sorted) {
      if (op.x1 > cursor) {
        const w = op.x1 - cursor;
        this._addWallBox(cursor + w / 2, h / 2, z, w, h, thickness);
      }
      const ow = op.x2 - op.x1;
      const ocx = (op.x1 + op.x2) / 2;
      if (op.y1 > 0.01) {
        this._addWallBox(ocx, op.y1 / 2, z, ow, op.y1, thickness, false);
      }
      if (op.y2 < h - 0.01) {
        const topH = h - op.y2;
        this._addWallBox(ocx, op.y2 + topH / 2, z, ow, topH, thickness, true);
      }
      this._decorateOpeningX(z, op.x1, op.x2, op.y1, op.y2, thickness, op.type);
      cursor = op.x2;
    }
    if (cursor < x2) {
      const w = x2 - cursor;
      this._addWallBox(cursor + w / 2, h / 2, z, w, h, thickness);
    }
  }

  _addWallZ(x, z1, z2, h, thickness, openings = []) {
    const sorted = [...openings].sort((a, b) => a.z1 - b.z1);
    let cursor = z1;
    for (const op of sorted) {
      if (op.z1 > cursor) {
        const d = op.z1 - cursor;
        this._addWallBox(x, h / 2, cursor + d / 2, thickness, h, d);
      }
      const od = op.z2 - op.z1;
      const ocz = (op.z1 + op.z2) / 2;
      if (op.y1 > 0.01) {
        this._addWallBox(x, op.y1 / 2, ocz, thickness, op.y1, od, false);
      }
      if (op.y2 < h - 0.01) {
        const topH = h - op.y2;
        this._addWallBox(x, op.y2 + topH / 2, ocz, thickness, topH, od, true);
      }
      this._decorateOpeningZ(x, op.z1, op.z2, op.y1, op.y2, thickness, op.type);
      cursor = op.z2;
    }
    if (cursor < z2) {
      const d = z2 - cursor;
      this._addWallBox(x, h / 2, cursor + d / 2, thickness, h, d);
    }
  }

  _addLowWallX(z, x1, x2, h, t) {
    this._addWallBox((x1 + x2) / 2, h / 2, z, x2 - x1, h, t, false);
  }

  _addLowWallZ(x, z1, z2, h, t) {
    this._addWallBox(x, h / 2, (z1 + z2) / 2, t, h, z2 - z1, false);
  }

  _addBeamX(z, x1, x2, y1, y2, t) {
    this._addWallBox((x1 + x2) / 2, (y1 + y2) / 2, z, x2 - x1, y2 - y1, t, true);
  }

  _addBeamZ(x, z1, z2, y1, y2, t) {
    this._addWallBox(x, (y1 + y2) / 2, (z1 + z2) / 2, t, y2 - y1, z2 - z1, true);
  }

  _addWindowBandX(z, x1, x2, y1, y2) {
    const w = x2 - x1;
    const h = y2 - y1;
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.025), this.mats.glass);
    glass.position.set(cx, cy, z);
    this.root.add(glass);

    const topBar = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.04, 0.06), this.mats.metalDark);
    topBar.position.set(cx, y2, z);
    this.root.add(topBar);
  }

  _addWindowBandZ(x, z1, z2, y1, y2) {
    const d = z2 - z1;
    const h = y2 - y1;
    const cz = (z1 + z2) / 2;
    const cy = (y1 + y2) / 2;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.025, h, d), this.mats.glass);
    glass.position.set(x, cy, cz);
    this.root.add(glass);
  }

  _addBalconyRailX(z, x1, x2, y1, y2) {
    const w = x2 - x1;
    const cx = (x1 + x2) / 2;
    const h = y2 - y1;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.025), this.mats.glass);
    glass.position.set(cx, (y1 + y2) / 2, z);
    this.root.add(glass);

    const handrail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.045, 0.07), this.mats.metalDark);
    handrail.position.set(cx, y2, z);
    this.root.add(handrail);

    const posts = 5;
    for (let i = 0; i <= posts; i++) {
      const px = x1 + (w * i) / posts;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, h, 0.05), this.mats.metalDark);
      post.position.set(px, (y1 + y2) / 2, z);
      this.root.add(post);
    }
  }

  _decorateOpeningX(z, x1, x2, y1, y2, t, type) {
    const w = x2 - x1;
    const h = y2 - y1;
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    if (type === 'window' || type === 'frostedWindow') {
      const mat = type === 'frostedWindow' ? this.mats.frostedGlass : this.mats.glass;
      const pane = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), mat);
      pane.position.set(cx, cy, z);
      this.root.add(pane);
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.035, h, 0.06), this.mats.metalDark);
      mullion.position.set(cx, cy, z);
      this.root.add(mullion);
    } else if (type === 'slidingGlass') {
      const leftPane = new THREE.Mesh(new THREE.BoxGeometry(w * 0.52, h - 0.04, 0.025), this.mats.glass);
      leftPane.position.set(x1 + w * 0.26, cy, z - 0.015);
      this.root.add(leftPane);
      const rightPane = new THREE.Mesh(new THREE.BoxGeometry(w * 0.52, h - 0.04, 0.025), this.mats.glass);
      rightPane.position.set(x2 - w * 0.26, cy, z + 0.015);
      this.root.add(rightPane);
      const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.035, h, 0.05), this.mats.metalDark);
      midBar.position.set(cx, cy, z);
      this.root.add(midBar);
    } else if (type === 'woodDoor' || type === 'frostedDoor') {
      const leafMat = type === 'frostedDoor' ? this.mats.frostedGlass : this.mats.doorWood;
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, h - 0.04, 0.045), leafMat);
      // 半掩开启 22°，空间通透更有真实微缩感
      leaf.position.set(x1 + w * 0.43, cy, z + 0.14);
      leaf.rotation.y = -0.34;
      this.root.add(leaf);
    }
  }

  _decorateOpeningZ(x, z1, z2, y1, y2, t, type) {
    const d = z2 - z1;
    const h = y2 - y1;
    const cz = (z1 + z2) / 2;
    const cy = (y1 + y2) / 2;
    if (type === 'window' || type === 'frostedWindow') {
      const mat = type === 'frostedWindow' ? this.mats.frostedGlass : this.mats.glass;
      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.03, h, d), mat);
      pane.position.set(x, cy, cz);
      this.root.add(pane);
    } else if (type === 'woodDoor' || type === 'entryDoor') {
      const leaf = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, h - 0.04, d * 0.92),
        type === 'entryDoor' ? this.mats.metalDark : this.mats.doorWood
      );
      if (type === 'entryDoor') {
        leaf.position.set(x, cy, cz);
      } else {
        leaf.position.set(x + 0.15, cy, z1 + d * 0.44);
        leaf.rotation.y = 0.36;
      }
      this.root.add(leaf);
    }
  }

  _addShadowPad(x, z, w, d) {
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(w, d), this.mats.contactShadow);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(x, 0.012, z);
    this.root.add(pad);
  }

  _box(mat, w, h, d, x, y, z, shadow = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    if (shadow) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    this.root.add(m);
    return m;
  }

  // 客厅 + 餐厅微缩家具
  _furnishLivingAndDining() {
    // 客厅地毯
    this._box(this.mats.rug, 2.35, 0.018, 2.45, 0.15, 0.015, 1.95, false);

    // L型深灰现代沙发（靠西内墙 X = -1.42）
    this._addShadowPad(-0.82, 1.95, 1.05, 2.35);
    this._box(this.mats.sofaDark, 0.88, 0.36, 2.2, -0.95, 0.18, 1.85); // 主座垫
    this._box(this.mats.sofaDark, 0.18, 0.72, 2.2, -1.32, 0.36, 1.85); // 靠背
    this._box(this.mats.sofaDark, 0.88, 0.54, 0.16, -0.95, 0.27, 0.82); // 北扶手
    this._box(this.mats.sofaDark, 1.45, 0.36, 0.72, -0.66, 0.18, 2.68); // 贵妃榻南段
    // 抱枕点缀
    this._box(this.mats.cushionWarm, 0.16, 0.28, 0.34, -1.14, 0.48, 1.25);
    this._box(this.mats.cushionLight, 0.16, 0.28, 0.34, -1.14, 0.48, 2.15);

    // 茶几
    this._addShadowPad(0.18, 1.92, 0.72, 1.18);
    this._box(this.mats.walnut, 0.62, 0.32, 1.08, 0.18, 0.16, 1.92);
    this._box(this.mats.ceramic, 0.2, 0.06, 0.26, 0.18, 0.35, 1.82, false);

    // 地毯旁蜷卧的小黑猫彩蛋（致敬原视频沙发旁小黑猫）
    const catBody = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.085, 0.16, 6, 10),
      new THREE.MeshStandardMaterial({ color: '#14161c', roughness: 0.75 })
    );
    catBody.rotation.z = Math.PI / 2;
    catBody.rotation.y = 0.4;
    catBody.position.set(0.32, 0.09, 2.62);
    this.root.add(catBody);

    // 东墙电视柜 + 75寸壁挂电视 (X = 1.95)
    this._addShadowPad(1.78, 1.95, 0.48, 2.1);
    this._box(this.mats.oakCabinet, 0.38, 0.38, 2.0, 1.82, 0.22, 1.95);
    const tvScreen = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.88, 1.56),
      new THREE.MeshStandardMaterial({
        color: '#111622',
        emissive: '#182438',
        emissiveIntensity: 0.45,
        roughness: 0.2,
      })
    );
    tvScreen.position.set(1.98, 1.18, 1.95);
    this.root.add(tvScreen);

    // 餐厅圆角胡桃木餐桌 + 4把餐椅 (Z = -1.25)
    this._addShadowPad(0.15, -1.25, 1.55, 1.05);
    this._box(this.mats.walnut, 1.42, 0.06, 0.82, 0.15, 0.74, -1.25);
    this._box(this.mats.metalDark, 0.12, 0.72, 0.52, -0.32, 0.36, -1.25);
    this._box(this.mats.metalDark, 0.12, 0.72, 0.52, 0.62, 0.36, -1.25);
    // 餐桌花瓶
    const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.22, 12), this.mats.ceramic);
    vase.position.set(0.15, 0.88, -1.25);
    this.root.add(vase);

    const chairOffsets = [
      [-0.22, -1.78],
      [0.52, -1.78],
      [-0.22, -0.72],
      [0.52, -0.72],
    ];
    for (const [cx, cz] of chairOffsets) {
      this._box(this.mats.sofaDark, 0.42, 0.06, 0.42, cx, 0.45, cz);
      this._box(this.mats.metalDark, 0.36, 0.44, 0.36, cx, 0.22, cz, false);
      const backZ = cz < -1.25 ? cz - 0.18 : cz + 0.18;
      this._box(this.mats.sofaDark, 0.42, 0.36, 0.06, cx, 0.65, backZ);
    }

    // 餐厅东墙餐边柜 (X = 1.84, Z: -2.2 ~ -0.4)
    this._box(this.mats.whiteCabinet, 0.38, 2.15, 1.55, 1.84, 1.075, -1.35);
    const nicheGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.42, 1.42),
      new THREE.MeshStandardMaterial({
        color: '#5a432c',
        emissive: '#ffb866',
        emissiveIntensity: 0.35,
        roughness: 0.6,
      })
    );
    nicheGlow.position.set(1.82, 1.08, -1.35);
    this.root.add(nicheGlow);
  }

  // 厨房 + 入户玄关
  _furnishKitchenAndFoyer() {
    // 厨房 L 型橱柜 + 石英石台面 (北墙 Z = -4.55 & 西墙 X = -1.15)
    this._box(this.mats.whiteCabinet, 2.25, 0.85, 0.58, -0.3, 0.425, -4.54);
    this._box(this.mats.quartz, 2.27, 0.04, 0.6, -0.3, 0.86, -4.54);

    this._box(this.mats.whiteCabinet, 0.58, 0.85, 1.55, -1.14, 0.425, -3.5);
    this._box(this.mats.quartz, 0.6, 0.04, 1.57, -1.14, 0.86, -3.5);

    // 水槽（北窗下）与燃气灶（西侧台面）
    this._box(this.mats.metalDark, 0.62, 0.02, 0.38, -0.35, 0.885, -4.54, false);
    this._box(this.mats.metalDark, 0.42, 0.025, 0.68, -1.14, 0.885, -3.55, false);
    // 油烟机
    this._box(this.mats.metalDark, 0.46, 0.55, 0.72, -1.18, 1.82, -3.55);
    // 双开门冰箱（东侧靠隔墙）
    this._box(
      new THREE.MeshStandardMaterial({ color: '#8f96a2', roughness: 0.35, metalness: 0.45 }),
      0.66,
      1.82,
      0.68,
      0.48,
      0.91,
      -3.15
    );

    // 玄关鞋柜（靠厨房东隔墙 X = 1.15）+ 入户地垫
    this._box(this.mats.oakCabinet, 0.36, 2.15, 1.55, 1.16, 1.075, -3.65);
    this._box(this.mats.rug, 0.65, 0.015, 0.92, 1.9, 0.012, -3.65, false);
  }

  // 主卧套房（含南向飘窗软垫 + 独立主卫）
  _furnishMasterSuite() {
    // 主卧大床（床头靠西墙 X = -5.5）
    this._addShadowPad(-4.25, 1.75, 2.35, 2.15);
    this._box(this.mats.walnut, 0.14, 1.08, 2.05, -5.44, 0.54, 1.75); // 床头板
    this._box(this.mats.walnut, 2.1, 0.28, 1.92, -4.38, 0.14, 1.75); // 床架
    this._box(this.mats.bedSheet, 2.0, 0.22, 1.84, -4.38, 0.36, 1.75); // 床垫
    this._box(this.mats.duvetMaster, 1.42, 0.25, 1.88, -4.06, 0.38, 1.75); // 羽绒被
    this._box(this.mats.cushionLight, 0.34, 0.14, 0.68, -5.08, 0.52, 1.32); // 枕头1
    this._box(this.mats.cushionLight, 0.34, 0.14, 0.68, -5.08, 0.52, 2.18); // 枕头2

    // 两侧床头柜
    this._box(this.mats.walnut, 0.42, 0.44, 0.46, -5.25, 0.22, 0.48);
    this._box(this.mats.walnut, 0.42, 0.44, 0.46, -5.25, 0.22, 3.02);

    // 主卧整墙大衣柜（靠东墙 X = -1.72）
    this._box(this.mats.whiteCabinet, 0.56, 2.22, 2.55, -1.86, 1.11, 1.85);

    // 主卧南向飘窗榻榻米软垫 + 小茶盘
    this._box(this.mats.oakCabinet, 2.56, 0.46, 0.58, -3.45, 0.23, 3.92);
    this._box(this.mats.cushionLight, 2.48, 0.07, 0.54, -3.45, 0.49, 3.92, false);
    this._box(this.mats.cushionWarm, 0.32, 0.24, 0.16, -4.35, 0.62, 4.02, false);

    // 独立主卫（X: -5.6 ~ -3.8, Z: -2.3 ~ -0.2）
    this._box(this.mats.oakCabinet, 0.48, 0.55, 0.85, -4.08, 0.48, -1.65); // 浴室柜
    this._box(this.mats.ceramic, 0.5, 0.08, 0.87, -4.08, 0.78, -1.65); // 台盆
    // 智能马桶
    this._box(this.mats.ceramic, 0.42, 0.42, 0.58, -4.85, 0.21, -1.92);
    // 淋浴房玻璃隔断
    const showerGlass = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.95, 0.03), this.mats.frostedGlass);
    showerGlass.position.set(-5.05, 0.98, -1.05);
    this.root.add(showerGlass);
  }

  // 南次卧家具
  _furnishSecondaryBedroom() {
    // 1.5米双人床（床头靠东墙 X = 4.9）
    this._addShadowPad(3.85, 2.05, 2.1, 1.75);
    this._box(this.mats.walnut, 0.12, 1.0, 1.68, 4.86, 0.5, 2.05);
    this._box(this.mats.bedSheet, 1.95, 0.34, 1.56, 3.85, 0.19, 2.05);
    this._box(this.mats.duvetSec, 1.38, 0.37, 1.6, 3.55, 0.21, 2.05);
    this._box(this.mats.cushionLight, 0.32, 0.13, 0.58, 4.52, 0.42, 1.68);
    this._box(this.mats.cushionLight, 0.32, 0.13, 0.58, 4.52, 0.42, 2.42);

    // 床头柜 + 北墙衣柜
    this._box(this.mats.walnut, 0.4, 0.42, 0.42, 4.68, 0.21, 1.02);
    this._box(this.mats.whiteCabinet, 1.65, 2.2, 0.55, 3.82, 1.1, 0.55);
  }

  // 西北角书房 + 干湿分离客卫
  _furnishStudyAndGuestBath() {
    // 书房宽大办公桌（面朝北窗 Z = -4.48）
    this._addShadowPad(-4.35, -4.42, 1.7, 0.75);
    this._box(this.mats.walnut, 1.62, 0.05, 0.68, -4.35, 0.74, -4.46);
    this._box(this.mats.metalDark, 0.06, 0.72, 0.6, -5.08, 0.36, -4.46);
    this._box(this.mats.metalDark, 0.06, 0.72, 0.6, -3.62, 0.36, -4.46);

    // 带鱼屏显示器（微亮蓝紫桌面壁纸光）
    const monitor = new THREE.Mesh(
      new THREE.BoxGeometry(0.82, 0.36, 0.035),
      new THREE.MeshStandardMaterial({
        color: '#162033',
        emissive: '#3867b8',
        emissiveIntensity: 0.65,
        roughness: 0.25,
      })
    );
    monitor.position.set(-4.35, 1.02, -4.64);
    this.root.add(monitor);
    this._box(this.mats.metalDark, 0.14, 0.14, 0.14, -4.35, 0.82, -4.68, false);

    // 人体工学椅
    this._box(this.mats.sofaDark, 0.5, 0.07, 0.48, -4.35, 0.46, -3.78);
    this._box(this.mats.sofaDark, 0.48, 0.55, 0.07, -4.35, 0.76, -3.56);
    this._box(this.mats.metalDark, 0.1, 0.42, 0.1, -4.35, 0.22, -3.78, false);

    // 西墙整排书柜
    this._box(this.mats.oakCabinet, 0.34, 2.1, 1.65, -5.34, 1.05, -3.35);

    // 客卫：南侧干区洗手台 + 北侧湿区马桶与淋浴
    this._box(this.mats.oakCabinet, 0.48, 0.55, 0.76, -2.7, 0.48, -2.05);
    this._box(this.mats.ceramic, 0.5, 0.08, 0.78, -2.7, 0.78, -2.05);
    this._box(this.mats.ceramic, 0.42, 0.42, 0.56, -2.62, 0.21, -3.35);
    const guestShower = new THREE.Mesh(new THREE.BoxGeometry(1.38, 1.95, 0.03), this.mats.frostedGlass);
    guestShower.position.set(-2.25, 0.98, -4.05);
    this.root.add(guestShower);
  }

  // 南向 6.5m 双联大阳台（东端洗烘塔家政区 + 西端绿植休闲区）
  _furnishBalcony() {
    // 东端洗烘一体塔 + 阳台柜 (X = 4.55)
    this._box(this.mats.whiteCabinet, 0.64, 1.78, 0.64, 4.58, 0.89, 4.05);
    const drum1 = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.04, 18), this.mats.metalDark);
    drum1.rotation.z = Math.PI / 2;
    drum1.position.set(4.25, 0.52, 4.05);
    this.root.add(drum1);
    const drum2 = drum1.clone();
    drum2.position.set(4.25, 1.36, 4.05);
    this.root.add(drum2);

    // 西端绿植盆栽 + 休闲单椅
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.17, 0.36, 14), this.mats.ceramic);
    pot.position.set(-1.05, 0.18, 4.55);
    this.root.add(pot);
    const foliage1 = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), this.mats.plantLeaf);
    foliage1.position.set(-1.05, 0.72, 4.55);
    this.root.add(foliage1);
    const foliage2 = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), this.mats.plantLeaf);
    foliage2.position.set(-0.92, 0.98, 4.46);
    this.root.add(foliage2);

    this._box(this.mats.walnut, 0.62, 0.34, 0.62, -0.15, 0.22, 4.48);
    this._box(this.mats.cushionWarm, 0.56, 0.1, 0.56, -0.15, 0.42, 4.48, false);
  }

  // 构建 10 路全屋顶灯、2 幅双开电动窗帘与 4 路中央空调风口
  _buildDevices() {
    // 1. 10 路顶灯（真实 PointLight + 精致悬浮微缩吸顶灯盘 + 地面柔和暖光池）
    for (const item of this.store.lights) {
      const color = new THREE.Color(item.colorHex);
      const point = new THREE.PointLight(color, 0, item.range, 1.85);
      point.position.set(item.pos[0], 2.28, item.pos[2]);
      this.root.add(point);

      // 极简微缩发光珠点（不遮挡下方家具视线，与原视频无顶微缩沙盘一致）
      const fixtureMat = new THREE.MeshBasicMaterial({
        color: color,
        transparent: true,
        opacity: 0.12,
      });
      const fixtureGeo = new THREE.SphereGeometry(0.065, 14, 10);
      const fixture = new THREE.Mesh(fixtureGeo, fixtureMat);
      fixture.position.set(item.pos[0], 2.22, item.pos[2]);
      fixture.userData.lightId = item.id;
      this.root.add(fixture);

      // 地面柔光漫反射光斑
      const glowMat = new THREE.MeshBasicMaterial({
        map: this.glowTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const glowRadius = item.range * 0.85;
      const glowPlane = new THREE.Mesh(new THREE.PlaneGeometry(glowRadius, glowRadius), glowMat);
      glowPlane.rotation.x = -Math.PI / 2;
      glowPlane.position.set(item.pos[0], 0.018, item.pos[2]);
      this.root.add(glowPlane);

      this.lightNodes.set(item.id, {
        cfg: item,
        point,
        fixture,
        fixtureMat,
        glowMat,
        currentFactor: item.on ? item.brightness / 100 : 0,
        targetFactor: item.on ? item.brightness / 100 : 0,
      });
    }

    // 2. 2 幅双开电动窗帘（主卧飘窗内侧 + 南次卧阳台门内侧）
    for (const c of this.store.curtains) {
      const [x1, x2] = c.spanX;
      const totalW = x2 - x1;
      const cx = (x1 + x2) / 2;
      const h = 2.16;

      // 窗帘导轨
      const track = new THREE.Mesh(new THREE.BoxGeometry(totalW + 0.08, 0.035, 0.06), this.mats.metalDark);
      track.position.set(cx, h + 0.02, c.z);
      this.root.add(track);

      // 内层白纱帘
      const sheer = new THREE.Mesh(new THREE.PlaneGeometry(totalW, h), this.mats.curtainSheer);
      sheer.position.set(cx, h / 2, c.z + 0.015);
      this.root.add(sheer);

      // 左右双开遮光布艺帘（通过多褶皱几何体实现逼真收拢/展开效果）
      const leftPanel = this._createPleatedCurtainPanel(totalW / 2, h);
      const rightPanel = this._createPleatedCurtainPanel(totalW / 2, h);
      leftPanel.position.set(x1, h / 2, c.z - 0.015);
      rightPanel.position.set(x2, h / 2, c.z - 0.015);
      this.root.add(leftPanel);
      this.root.add(rightPanel);

      this.curtainNodes.set(c.id, {
        cfg: c,
        x1,
        x2,
        totalW,
        leftPanel,
        rightPanel,
        sheer,
        currentPos: c.position,
        targetPos: c.position,
      });
      this._applyCurtainGeometry(this.curtainNodes.get(c.id), c.position);
    }

    // 3. 4 路中央空调极简线性暗藏风口与微光状态条
    for (const ac of this.store.climates) {
      const isX = ac.ventAxis === 'x';
      const ventW = isX ? 0.86 : 0.05;
      const ventD = isX ? 0.05 : 0.86;

      const body = new THREE.Mesh(new THREE.BoxGeometry(ventW, 0.055, ventD), this.mats.metalDark);
      body.position.set(ac.ventPos[0], 2.18, ac.ventPos[2]);
      this.root.add(body);

      const glowMat = new THREE.MeshBasicMaterial({
        color: '#56ccf2',
        transparent: true,
        opacity: 0,
      });
      const stripW = isX ? 0.78 : 0.025;
      const stripD = isX ? 0.025 : 0.78;
      const airGlow = new THREE.Mesh(new THREE.BoxGeometry(stripW, 0.02, stripD), glowMat);
      airGlow.position.set(
        ac.ventPos[0] + (isX ? 0 : 0.032),
        2.165,
        ac.ventPos[2] + (isX ? 0.032 : 0)
      );
      this.root.add(airGlow);

      this.acNodes.set(ac.id, { cfg: ac, glowMat, airGlow });
    }
  }

  _createPleatedCurtainPanel(halfSpan, height) {
    const segs = 14;
    const geo = new THREE.PlaneGeometry(1, height, segs, 1);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const ix = i % (segs + 1);
      const zWave = (ix % 2 === 0 ? 1 : -1) * 0.032;
      pos.setZ(i, zWave);
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.mats.curtainFabric);
    mesh.castShadow = true;
    return mesh;
  }

  _applyCurtainGeometry(node, posPct) {
    // posPct: 100 = 全开（左右收拢至最小宽度 0.22m），0 = 全关（铺满半幅）
    const openRatio = Math.max(0, Math.min(1, posPct / 100));
    const minFold = 0.20;
    const maxHalf = node.totalW * 0.5;
    const panelW = maxHalf - (maxHalf - minFold) * openRatio;

    node.leftPanel.scale.x = panelW;
    node.leftPanel.position.x = node.x1 + panelW / 2;

    node.rightPanel.scale.x = panelW;
    node.rightPanel.position.x = node.x2 - panelW / 2;

    node.sheer.material.opacity = 0.10 + (1 - openRatio) * 0.22;
  }

  // 构建悬浮于 3D 房间上方的交互式毛玻璃胶囊标签（复刻原视频房间悬浮签）
  _buildBadges() {
    this.overlayContainer.innerHTML = '';
    for (const room of ROOMS) {
      if (room.id === 'all' || !room.labelPos) continue;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'room-3d-badge';
      el.dataset.room = room.id;
      el.innerHTML = `
        <span class="badge-dot"></span>
        <span class="badge-title">${room.name}</span>
        <span class="badge-meta"></span>
      `;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        // 点击 3D 胶囊直接开关该房间主顶灯，同时选中该房间面板
        const primaryLight = this.store.lights.find((l) => l.room === room.id);
        if (primaryLight) {
          this.store.toggleLight(primaryLight.id);
        }
        if (this.onSelectRoom) this.onSelectRoom(room.id, false);
      });
      this.overlayContainer.appendChild(el);
      this.roomBadges.set(room.id, {
        room,
        el,
        worldPos: new THREE.Vector3(...room.labelPos),
      });
    }
  }

  _bindInteractions() {
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPt = null;

    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      downPt = { x: e.clientX, y: e.clientY };
      this.requestWake(12);
    });

    this.renderer.domElement.addEventListener('pointerup', (e) => {
      if (!downPt) return;
      const dist = Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y);
      downPt = null;
      if (dist > 6) return; // 拖拽旋转视角时不触发点击

      const rect = this.renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, this.camera);

      // 优先检测是否点中吸顶灯具
      const fixtures = Array.from(this.lightNodes.values()).map((n) => n.fixture);
      const hitFix = raycaster.intersectObjects(fixtures, false);
      if (hitFix.length > 0) {
        const lid = hitFix[0].object.userData.lightId;
        if (lid) {
          this.store.toggleLight(lid);
          return;
        }
      }

      // 点击房间地面快速聚焦右侧控制栏到该房间
      const hitFloor = raycaster.intersectObjects(this.roomFloors, false);
      if (hitFloor.length > 0) {
        const rid = hitFloor[0].object.userData.roomId;
        if (rid && this.onSelectRoom) {
          this.onSelectRoom(rid, false);
        }
      }
    });

    this._onResize = () => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this._applyFrustumOffset();
      this.renderer.setSize(w, h);
      this.requestWake(10);
    };
    window.addEventListener('resize', this._onResize);
  }

  _applyFrustumOffset() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (this.drawerOpen && w >= 720) {
      // 右侧悬浮抽屉展开时，将 3D 光学中心精准左移至左侧可视区正中央
      this.camera.setViewOffset(w, h, 154, 0, w, h);
    } else {
      this.camera.clearViewOffset();
      this.camera.updateProjectionMatrix();
    }
  }

  setDrawerOpen(isOpen) {
    this.drawerOpen = !!isOpen;
    this._applyFrustumOffset();
    this.requestWake(12);
  }

  // 从状态仓库同步灯光、窗帘、空调、昼夜与悬浮标签
  syncFromStore() {
    const isDay = this.store.dayMode;
    this.scene.background.set(isDay ? '#182232' : '#0b0f17');
    this.hemiLight.intensity = isDay ? 1.25 : 0.56;
    this.hemiLight.color.set(isDay ? '#dce8ff' : '#6c84b5');
    this.dirLight.intensity = isDay ? 1.35 : 0.52;
    this.dirLight.color.set(isDay ? '#fff3dc' : '#8da8db');
    this.mats.wall.color.set(isDay ? '#e8eaee' : '#cfd5df');

    // 根据主次卧窗帘开合度调整南向自然采光
    const avgOpen =
      this.store.curtains.reduce((acc, c) => acc + c.position, 0) /
      Math.max(1, this.store.curtains.length * 100);
    this.southSunFill.intensity = (isDay ? 0.85 : 0.14) * (0.25 + 0.75 * avgOpen);

    for (const l of this.store.lights) {
      const node = this.lightNodes.get(l.id);
      if (node) {
        node.targetFactor = l.on ? l.brightness / 100 : 0;
      }
    }

    for (const c of this.store.curtains) {
      const node = this.curtainNodes.get(c.id);
      if (node) {
        node.targetPos = c.position;
      }
    }

    for (const ac of this.store.climates) {
      const node = this.acNodes.get(ac.id);
      if (!node) continue;
      if (!ac.on) {
        node.glowMat.opacity = 0;
      } else {
        const modeColors = {
          cool: '#4cd4ff',
          heat: '#ff9852',
          dry: '#54e3b6',
          fan_only: '#b8d0eb',
        };
        node.glowMat.color.set(modeColors[ac.mode] || '#4cd4ff');
        node.glowMat.opacity = 0.92;
      }
    }

    // 更新 3D 房间悬浮胶囊文案与高亮状态
    this.overlayContainer.style.display = this.store.showBadges ? 'block' : 'none';
    for (const [roomId, badge] of this.roomBadges.entries()) {
      const roomLights = this.store.lights.filter((l) => l.room === roomId);
      const anyOn = roomLights.some((l) => l.on);
      const roomAC = this.store.climates.find(
        (a) => a.room === roomId || (roomId === 'dining' && a.room === 'living')
      );
      const roomCurtain = this.store.curtains.find((c) => c.room === roomId);

      badge.el.classList.toggle('is-lit', anyOn);
      const parts = [];
      parts.push(anyOn ? '灯开' : '灯关');
      if (roomCurtain) parts.push(`帘${roomCurtain.position}%`);
      if (roomAC && roomAC.on) parts.push(`${roomAC.targetTemp}°C`);
      badge.el.querySelector('.badge-meta').textContent = parts.join(' · ');
    }

    this.requestWake(55);
  }

  flyToRoom(roomId) {
    const room = ROOMS.find((r) => r.id === roomId) || ROOMS[0];
    if (!room?.camera) return;
    this.cameraTween = {
      startPos: this.camera.position.clone(),
      endPos: new THREE.Vector3(...room.camera.pos),
      startTarget: this.controls.target.clone(),
      endTarget: new THREE.Vector3(...room.camera.target),
      progress: 0,
    };
    this.requestWake(75);
  }

  setTopDownView() {
    this.cameraTween = {
      startPos: this.camera.position.clone(),
      endPos: new THREE.Vector3(-0.2, 17.5, 1.1),
      startTarget: this.controls.target.clone(),
      endTarget: new THREE.Vector3(-0.2, 0, 0.2),
      progress: 0,
    };
    this.requestWake(75);
  }

  zoomBy(delta) {
    const dir = this.camera.position.clone().sub(this.controls.target);
    const len = THREE.MathUtils.clamp(dir.length() * delta, 4.5, 22);
    dir.setLength(len);
    this.camera.position.copy(this.controls.target).add(dir);
    this.requestWake(18);
  }

  requestWake(frames = 30) {
    this._needsRenderFrames = Math.max(this._needsRenderFrames, frames);
  }

  _updateBadgeScreenPositions() {
    if (!this.store.showBadges) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;

    const proj = new THREE.Vector3();
    for (const badge of this.roomBadges.values()) {
      proj.copy(badge.worldPos).project(this.camera);
      if (proj.z > 1) {
        badge.el.style.opacity = '0';
        continue;
      }
      const x = (proj.x * 0.5 + 0.5) * w;
      const y = (-proj.y * 0.5 + 0.5) * h;
      badge.el.style.opacity = '1';
      badge.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  }

  _animate() {
    if (this._disposed) return;
    requestAnimationFrame(() => this._animate());

    const now = performance.now();
    const dt = Math.min(0.12, Math.max(0.004, (now - (this._lastTime || now - 16)) / 1000));
    this._lastTime = now;

    let animating = false;

    // 1. 视角平滑飞行动画（基于真实时间 0.5s，兼容 60Hz/120Hz iPad）
    if (this.cameraTween) {
      this.cameraTween.progress = Math.min(1, this.cameraTween.progress + dt / 0.5);
      const t = 1 - Math.pow(1 - this.cameraTween.progress, 3);
      this.camera.position.lerpVectors(this.cameraTween.startPos, this.cameraTween.endPos, t);
      this.controls.target.lerpVectors(this.cameraTween.startTarget, this.cameraTween.endTarget, t);
      if (this.cameraTween.progress >= 1) this.cameraTween = null;
      animating = true;
    }

    // 2. 10 路顶灯光强丝滑呼吸过渡
    const lightLerp = 1 - Math.pow(0.001, dt);
    for (const node of this.lightNodes.values()) {
      const diff = node.targetFactor - node.currentFactor;
      if (Math.abs(diff) > 0.004) {
        node.currentFactor += diff * Math.min(1, lightLerp * 1.4);
        animating = true;
      } else {
        node.currentFactor = node.targetFactor;
      }
      const f = node.currentFactor;
      node.point.intensity = f * node.cfg.maxIntensity;
      node.fixtureMat.opacity = 0.08 + f * 0.82;
      node.glowMat.opacity = f * 0.72;
    }

    // 3. 主卧与次卧电动窗帘丝滑推拉动画
    const curtainLerp = 1 - Math.pow(0.002, dt);
    for (const cNode of this.curtainNodes.values()) {
      const diff = cNode.targetPos - cNode.currentPos;
      if (Math.abs(diff) > 0.25) {
        cNode.currentPos += diff * Math.min(1, curtainLerp);
        this._applyCurtainGeometry(cNode, cNode.currentPos);
        animating = true;
      } else if (cNode.currentPos !== cNode.targetPos) {
        cNode.currentPos = cNode.targetPos;
        this._applyCurtainGeometry(cNode, cNode.currentPos);
        animating = true;
      }
    }

    if (animating || this._needsRenderFrames > 0) {
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this._updateBadgeScreenPositions();
      if (!animating && this._needsRenderFrames > 0) {
        this._needsRenderFrames--;
      }
    }
  }
}
