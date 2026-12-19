/* Real Three.js 3D Tabletop Engine for Desi Monopoly */
(function () {
  let THREE = null;
  let OrbitControls = null;
  let loadingPromise = null;

  async function ensureThree() {
    if (THREE && OrbitControls) return { THREE, OrbitControls };
    if (!loadingPromise) {
      loadingPromise = (async () => {
        const [threeMod, ctrlMod] = await Promise.all([
          import("three"),
          import("three/addons/controls/OrbitControls.js"),
        ]);
        THREE = threeMod;
        OrbitControls = ctrlMod.OrbitControls;
        return { THREE, OrbitControls };
      })();
    }
    return loadingPromise;
  }

  const GROUP_COLORS = {
    brown: "#7c4727",
    lightblue: "#38bdf8",
    pink: "#ec4899",
    orange: "#f97316",
    red: "#ef4444",
    yellow: "#eab308",
    green: "#22c55e",
    darkblue: "#2563eb",
    railroad: "#1e293b",
    utility: "#0d9488",
  };

  function gridPos(index) {
    if (index === 0) return { row: 10, col: 10 };
    if (index > 0 && index < 10) return { row: 10, col: 10 - index };
    if (index === 10) return { row: 10, col: 0 };
    if (index > 10 && index < 20) return { row: 10 - (index - 10), col: 0 };
    if (index === 20) return { row: 0, col: 0 };
    if (index > 20 && index < 30) return { row: 0, col: index - 20 };
    if (index === 30) return { row: 0, col: 10 };
    return { row: index - 30, col: 10 };
  }

  function tileWorldCenter(index) {
    const { row, col } = gridPos(index);
    const step = 1.0;
    return {
      x: (col - 5) * step,
      z: (row - 5) * step,
    };
  }

  function makeTileTexture(THREE, tile) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext("2d");

    ctx.fillStyle = "#f7f1df";
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = "#8a795d";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 250, 250);

    const barColor = GROUP_COLORS[tile.group];
    if (barColor) {
      ctx.fillStyle = barColor;
      ctx.fillRect(6, 6, 244, 52);
    }

    ctx.fillStyle = "#182426";
    ctx.textAlign = "center";

    if (tile.icon) {
      ctx.font = "44px sans-serif";
      ctx.fillText(tile.icon, 128, barColor ? 115 : 102);
    }

    ctx.font = "bold 22px system-ui, sans-serif";
    const words = String(tile.shortName || tile.name || "").replace(/\n/g, " ").split(/\s+/);
    let line1 = "";
    let line2 = "";
    for (const w of words) {
      if ((line1 + " " + w).trim().length <= 12) line1 = (line1 + " " + w).trim();
      else line2 = (line2 + " " + w).trim();
    }
    ctx.fillText(line1, 128, barColor ? 162 : 152);
    if (line2) ctx.fillText(line2.slice(0, 14), 128, barColor ? 188 : 178);

    if (tile.price) {
      ctx.fillStyle = "#0f5b63";
      ctx.font = "bold 22px system-ui, sans-serif";
      ctx.fillText(`₹${tile.price}`, 128, 228);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  // Dice faces: box material order is +x, -x, +y, -y, +z, -z
  const DIE_FACE_VALUES = [1, 6, 2, 5, 3, 4];
  const DIE_FACE_NORMALS = {
    1: [1, 0, 0],
    6: [-1, 0, 0],
    2: [0, 1, 0],
    5: [0, -1, 0],
    3: [0, 0, 1],
    4: [0, 0, -1],
  };
  const DIE_PIPS = {
    1: [[0.5, 0.5]],
    2: [[0.27, 0.27], [0.73, 0.73]],
    3: [[0.27, 0.27], [0.5, 0.5], [0.73, 0.73]],
    4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]],
    5: [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]],
    6: [[0.27, 0.24], [0.73, 0.24], [0.27, 0.5], [0.73, 0.5], [0.27, 0.76], [0.73, 0.76]],
  };
  const DIE_SPIN_MS = 800;
  const DIE_REST_Y = 0.32; // cube is 0.62 tall, felt sits at y=0.01

  function makeDieFaceTexture(THREE, value) {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fdf8ea";
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = "rgba(90, 70, 30, 0.35)";
    ctx.lineWidth = 5;
    ctx.strokeRect(3, 3, 122, 122);
    ctx.fillStyle = value === 1 ? "#b3241c" : "#182426";
    for (const [fx, fy] of DIE_PIPS[value]) {
      ctx.beginPath();
      ctx.arc(fx * 128, fy * 128, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  function makeCenterTexture(THREE) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext("2d");

    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 260);
    grad.addColorStop(0, "#fbf6e8");
    grad.addColorStop(1, "#e7dec4");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = "#d4a83b";
    ctx.lineWidth = 8;
    ctx.strokeRect(20, 20, 472, 472);

    ctx.fillStyle = "#0f4e54";
    ctx.textAlign = "center";
    ctx.font = "bold 24px system-ui, sans-serif";
    ctx.fillText("INDIAN EDITION", 256, 175);

    ctx.fillStyle = "#102326";
    ctx.font = "900 58px system-ui, sans-serif";
    ctx.fillText("DESI", 256, 250);
    ctx.fillText("MONOPOLY", 256, 312);

    ctx.fillStyle = "#b5811c";
    ctx.font = "bold 26px system-ui, sans-serif";
    ctx.fillText("₹ • 3D TABLETOP", 256, 365);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  class Board3DController {
    constructor(container, onTileTap, onFail) {
      this.container = container;
      this.onTileTap = onTileTap;
      this.onFail = onFail;
      this.ready = false;
      this.failed = false;
      this.panMode = false;
      this.disposed = false;
      this.tileMeshes = [];
      this.tokenMeshes = new Map();
      this.buildingGroup = null;
      this.diceMeshes = [];
      this.lastGame = null;
      this.lastBoard = null;
      this.animId = null;
      this.diceSpinUntil = 0;
    }

    async init(boardData) {
      if (this.ready || this.initializing) return;
      this.initializing = true;
      this.failed = false;
      this.container.innerHTML = '<div style="display:grid;place-items:center;height:100%;color:#f4c44e;font:600 13px system-ui,sans-serif;">Loading 3D tabletop...</div>';
      try {
        const { THREE: T, OrbitControls: OC } = await ensureThree();
        if (this.disposed) return;
        this._setupScene(T, OC, boardData);
      } catch (err) {
        console.error("3D init error:", err);
        this.initializing = false;
        this.container.innerHTML = '<div style="display:grid;place-items:center;height:100%;padding:16px;text-align:center;color:#fca5a5;font:600 12px system-ui,sans-serif;">3D mode unavailable on this device.<br/>Tap 3D to switch back.</div>';
      }
    }

    _setupScene(T, OC, boardData) {

      this.THREE = T;
      // Rebuilds (after a context loss) must start from clean references
      this.tileMeshes = [];
      this.tokenMeshes.clear();
      this.diceMeshes = [];
      this.diceSpinUntil = 0;
      const w = Math.max(280, this.container.clientWidth || 360);
      const h = Math.max(280, this.container.clientHeight || 360);

      this.scene = new T.Scene();
      this.scene.background = new T.Color("#072226");

      this.camera = new T.PerspectiveCamera(42, w / h, 0.1, 100);
      this.camera.position.set(0, 12.5, 11.5);

      this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = T.PCFSoftShadowMap;

      this.container.innerHTML = "";
      this.container.appendChild(this.renderer.domElement);

      this.controls = new OC(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.08;
      this.controls.maxPolarAngle = Math.PI * 0.47;
      this.controls.minDistance = 4.2;
      this.controls.maxDistance = 26;
      this.controls.enablePan = true;
      this.controls.screenSpacePanning = true;
      this.controls.rotateSpeed = 0.7;
      this.controls.panSpeed = 0.9;
      this.controls.zoomSpeed = 0.9;
      this.controls.target.set(0, 0, 0);
      this._applyPanMode(this.panMode);

      // Recover gracefully instead of leaving a black box if the GPU drops the context
      this.renderer.domElement.addEventListener(
        "webglcontextlost",
        (e) => {
          e.preventDefault();
          this._fail(new Error("WebGL context lost"));
        },
        false
      );

      // Lights
      const hemi = new T.HemisphereLight(0xfff7e6, 0x0a2e33, 1.15);
      this.scene.add(hemi);

      const dir = new T.DirectionalLight(0xffffff, 1.35);
      dir.position.set(7, 14, 9);
      dir.castShadow = true;
      dir.shadow.mapSize.set(1024, 1024);
      dir.shadow.camera.near = 2;
      dir.shadow.camera.far = 35;
      dir.shadow.camera.left = -8;
      dir.shadow.camera.right = 8;
      dir.shadow.camera.top = 8;
      dir.shadow.camera.bottom = -8;
      this.scene.add(dir);

      // Board base slab
      const baseGeo = new T.BoxGeometry(11.6, 0.45, 11.6);
      const baseMat = new T.MeshStandardMaterial({ color: "#0b373d", roughness: 0.55, metalness: 0.15 });
      const base = new T.Mesh(baseGeo, baseMat);
      base.position.y = -0.24;
      base.receiveShadow = true;
      this.scene.add(base);

      // Gold rim
      const rimGeo = new T.BoxGeometry(11.8, 0.18, 11.8);
      const rimMat = new T.MeshStandardMaterial({ color: "#d4a83b", roughness: 0.35, metalness: 0.65 });
      const rim = new T.Mesh(rimGeo, rimMat);
      rim.position.y = -0.32;
      this.scene.add(rim);

      // Center felt
      const centerGeo = new T.PlaneGeometry(8.95, 8.95);
      const centerMat = new T.MeshStandardMaterial({ map: makeCenterTexture(T), roughness: 0.85 });
      const center = new T.Mesh(centerGeo, centerMat);
      center.rotation.x = -Math.PI / 2;
      center.position.y = 0.01;
      center.receiveShadow = true;
      this.scene.add(center);

      // 40 3D Tiles
      const tileGeo = new T.BoxGeometry(0.96, 0.08, 0.96);
      this.tileMeshes = [];
      (boardData || []).forEach((tile) => {
        const { x, z } = tileWorldCenter(tile.index);
        const topMat = new T.MeshStandardMaterial({ map: makeTileTexture(T, tile), roughness: 0.7 });
        const sideMat = new T.MeshStandardMaterial({ color: "#d7ccb0", roughness: 0.8 });
        const mesh = new T.Mesh(tileGeo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
        mesh.position.set(x, 0.02, z);
        mesh.receiveShadow = true;
        mesh.userData.tileIndex = tile.index;
        this.scene.add(mesh);
        this.tileMeshes.push(mesh);
      });

      this.buildingGroup = new T.Group();
      this.scene.add(this.buildingGroup);

      // 3D Dice — real pip faces (box material order: +x, -x, +y, -y, +z, -z)
      const dieGeo = new T.BoxGeometry(0.62, 0.62, 0.62);
      for (let i = 0; i < 2; i++) {
        const mats = DIE_FACE_VALUES.map(
          (v) => new T.MeshStandardMaterial({ map: makeDieFaceTexture(T, v), roughness: 0.4 })
        );
        const die = new T.Mesh(dieGeo, mats);
        die.position.set(i === 0 ? -0.62 : 0.62, DIE_REST_Y, 1.6);
        die.castShadow = true;
        die.userData.value = null;
        die.userData.targetQuat = null;
        this.scene.add(die);
        this.diceMeshes.push(die);
      }
      this.setDice(this.lastDice || [1, 6]);

      // Tap / click raycaster for tiles
      this.raycaster = new T.Raycaster();
      this.pointerDownPos = null;
      this.renderer.domElement.addEventListener("pointerdown", (e) => {
        this.pointerDownPos = { x: e.clientX, y: e.clientY };
      });
      this.renderer.domElement.addEventListener("pointerup", (e) => {
        if (!this.pointerDownPos) return;
        const dx = e.clientX - this.pointerDownPos.x;
        const dy = e.clientY - this.pointerDownPos.y;
        this.pointerDownPos = null;
        if (Math.hypot(dx, dy) > 8) return;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const mouse = new T.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1
        );
        this.raycaster.setFromCamera(mouse, this.camera);
        const hits = this.raycaster.intersectObjects(this.tileMeshes, false);
        if (hits.length > 0 && this.onTileTap) {
          this.onTileTap(hits[0].object.userData.tileIndex);
        }
      });

      this.ready = true;
      this.resize();
      this.animate();
      if (this.lastGame && this.lastBoard) {
        this.sync(this.lastGame, this.lastBoard, this.lastTokens);
      }
    }

    resetCamera() {
      if (!this.camera || !this.controls) return;
      this.camera.position.set(0, 12.5, 11.5);
      this.controls.target.set(0, 0, 0);
      this.controls.update();
    }

    // Dolly toward / away from the target. factor < 1 = zoom in.
    zoomBy(factor) {
      const T = this.THREE;
      if (!T || !this.camera || !this.controls) return;
      const offset = this.camera.position.clone().sub(this.controls.target);
      const dist = T.MathUtils.clamp(
        offset.length() * factor,
        this.controls.minDistance,
        this.controls.maxDistance
      );
      offset.setLength(dist);
      this.camera.position.copy(this.controls.target).add(offset);
      this.controls.update();
    }

    // One-finger drag either orbits the board or slides it around.
    setPanMode(on) {
      this.panMode = Boolean(on);
      this._applyPanMode(this.panMode);
      return this.panMode;
    }

    _applyPanMode(on) {
      const T = this.THREE;
      if (!T || !this.controls) return;
      this.controls.mouseButtons = {
        LEFT: on ? T.MOUSE.PAN : T.MOUSE.ROTATE,
        MIDDLE: T.MOUSE.DOLLY,
        RIGHT: T.MOUSE.PAN,
      };
      this.controls.touches = {
        ONE: on ? T.TOUCH.PAN : T.TOUCH.ROTATE,
        TWO: T.TOUCH.DOLLY_PAN,
      };
    }

    _clampTarget() {
      const t = this.controls?.target;
      if (!t) return;
      const lim = 4.6;
      t.x = Math.min(lim, Math.max(-lim, t.x));
      t.z = Math.min(lim, Math.max(-lim, t.z));
      t.y = 0;
    }

    _fail(err) {
      if (this.failed || this.disposed) return;
      this.failed = true;
      this.ready = false;
      this.initializing = false;
      console.error("3D view stopped:", err);
      if (this.animId) cancelAnimationFrame(this.animId);
      this.animId = null;
      try {
        this.controls?.dispose?.();
        this.renderer?.dispose?.();
        this.renderer?.domElement?.remove?.();
      } catch {}
      this.controls = null;
      this.renderer = null;
      this.scene = null;
      this.camera = null;
      this.buildingGroup = null;
      this.tileMeshes = [];
      this.tokenMeshes.clear();
      try {
        this.onFail?.(err);
      } catch {}
    }

    setDie(index, value, spin = false) {
      const die = this.diceMeshes[index];
      if (!die || !this.THREE) return;
      const v = Math.max(1, Math.min(6, Math.round(Number(value)) || 1));
      if (!spin && die.userData.value === v) return;
      die.userData.value = v;
      const T = this.THREE;
      const up = new T.Vector3(0, 1, 0);
      const normal = new T.Vector3(...DIE_FACE_NORMALS[v]).normalize();
      // Rotate so the rolled face points at the ceiling, then add a random yaw.
      // The yaw must be applied in WORLD space (premultiply) — a local yaw would
      // tip a different face upward and rest the die on an edge.
      const q = new T.Quaternion().setFromUnitVectors(normal, up);
      q.premultiply(new T.Quaternion().setFromAxisAngle(up, Math.random() * Math.PI * 2));
      die.userData.targetQuat = q;
      die.userData.settled = false;
      if (spin) {
        this.diceSpinUntil = Math.max(this.diceSpinUntil, performance.now() + DIE_SPIN_MS);
      } else {
        die.quaternion.copy(q);
      }
    }

    setDice(values, spin = false) {
      const vals = Array.isArray(values) ? values.slice(0, 2) : [];
      this.lastDice = vals.length === 2 ? vals : null;
      vals.forEach((v, i) => this.setDie(i, v, spin));
    }

    spinDice() {
      this.diceSpinUntil = performance.now() + DIE_SPIN_MS;
    }

    sync(game, boardData, tokens) {
      this.lastGame = game;
      this.lastBoard = boardData;
      this.lastTokens = tokens;
      if (!this.ready || !game) return;
      const T = this.THREE;

      // Dice always mirror the server's last roll (also fixes the initial faces
      // when the scene finishes loading after the first state render)
      if (Array.isArray(game.lastDice) && game.lastDice.length === 2) {
        this.setDice(game.lastDice);
      }

      // Sync player tokens
      const players = game.players || [];
      const activeIds = new Set(players.filter((p) => !p.bankrupt).map((p) => String(p.id)));
      for (const [id, mesh] of this.tokenMeshes.entries()) {
        if (!activeIds.has(id)) {
          this.scene.remove(mesh);
          this.tokenMeshes.delete(id);
        }
      }

      const byPos = {};
      players.filter((p) => !p.bankrupt).forEach((p) => {
        (byPos[p.pos || 0] ||= []).push(p);
      });

      Object.entries(byPos).forEach(([posStr, list]) => {
        const center = tileWorldCenter(Number(posStr));
        list.forEach((p, idx) => {
          const id = String(p.id);
          let group = this.tokenMeshes.get(id);
          if (!group) {
            group = new T.Group();
            const tokColor = tokens?.find?.((t) => t.id === p.tokenId)?.color;
            const mat = new T.MeshStandardMaterial({
              color: tokColor || p.color || "#f4c44e",
              roughness: 0.25,
              metalness: 0.45,
            });
            const body = new T.Mesh(new T.CylinderGeometry(0.14, 0.2, 0.45, 16), mat);
            body.position.y = 0.22;
            body.castShadow = true;
            const head = new T.Mesh(new T.SphereGeometry(0.15, 16, 12), mat);
            head.position.y = 0.52;
            head.castShadow = true;
            group.add(body, head);

            const ring = new T.Mesh(
              new T.RingGeometry(0.22, 0.28, 24),
              new T.MeshBasicMaterial({ color: "#f4c44e", side: T.DoubleSide })
            );
            ring.rotation.x = -Math.PI / 2;
            ring.position.y = 0.02;
            ring.name = "activeRing";
            group.add(ring);

            this.scene.add(group);
            this.tokenMeshes.set(id, group);
          }

          const angle = (idx / Math.max(1, list.length)) * Math.PI * 2;
          const r = list.length > 1 ? 0.22 : 0;
          group.userData.targetX = center.x + Math.cos(angle) * r;
          group.userData.targetZ = center.z + Math.sin(angle) * r;
          if (group.position.y === 0 && group.position.x === 0 && group.position.z === 0) {
            group.position.set(group.userData.targetX, 0.06, group.userData.targetZ);
          }

          const ring = group.getObjectByName("activeRing");
          if (ring) ring.visible = game.currentPlayerId === p.id && game.status === "playing";
        });
      });

      // Sync 3D houses & hotels
      while (this.buildingGroup.children.length > 0) {
        this.buildingGroup.remove(this.buildingGroup.children[0]);
      }
      const houseMat = new T.MeshStandardMaterial({ color: "#16a34a", roughness: 0.45 });
      const hotelMat = new T.MeshStandardMaterial({ color: "#dc2626", roughness: 0.35 });
      const houseGeo = new T.BoxGeometry(0.16, 0.16, 0.16);
      const hotelGeo = new T.BoxGeometry(0.24, 0.34, 0.24);

      const tilesByIndex = new Map((boardData || []).map((t) => [t.index, t]));
      Object.entries(game.properties || {}).forEach(([idxStr, st]) => {
        const level = Number(st?.houses || 0);
        if (level <= 0) return;
        const idx = Number(idxStr);
        const tile = tilesByIndex.get(idx);
        const center = tileWorldCenter(idx);
        // Server uses `houses` for both: 1-4 = houses, 5+ = 4 houses + (level-4) hotels.
        const isProperty = tile?.type === "property";
        const houses = Math.min(level, 4);
        const hotels = isProperty && level >= 5 ? level - 4 : 0;
        for (let i = 0; i < hotels; i++) {
          const m = new T.Mesh(hotelGeo, hotelMat);
          m.position.set(center.x - 0.22 + i * 0.26, 0.23, center.z - 0.28);
          m.castShadow = true;
          this.buildingGroup.add(m);
        }
        for (let i = 0; i < houses; i++) {
          const m = new T.Mesh(houseGeo, houseMat);
          m.position.set(center.x - 0.28 + i * 0.18, 0.14, center.z + 0.28);
          m.castShadow = true;
          this.buildingGroup.add(m);
        }
      });
    }

    resize() {
      if (!this.ready || !this.renderer || !this.camera) return;
      const w = Math.max(280, this.container.clientWidth || 360);
      const h = Math.max(280, this.container.clientHeight || 360);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    }

    animate() {
      if (this.disposed || this.failed) return;
      this.animId = requestAnimationFrame(() => this.animate());

      try {
        // Smooth token glide
        for (const group of this.tokenMeshes.values()) {
          if (typeof group.userData.targetX === "number") {
            // Gentle glide so a token reads as walking, not teleporting
            group.position.x += (group.userData.targetX - group.position.x) * 0.1;
            group.position.z += (group.userData.targetZ - group.position.z) * 0.1;
          }
        }

        // Dice tumble, then settle onto the faces that were actually rolled
        const now = performance.now();
        const spinning = now < this.diceSpinUntil;
        this.diceMeshes.forEach((d, i) => {
          if (spinning) {
            d.rotation.x += 0.26 + i * 0.06;
            d.rotation.z += 0.2;
            const left = Math.max(0, (this.diceSpinUntil - now) / DIE_SPIN_MS);
            d.position.y = DIE_REST_Y + 0.55 * left * Math.abs(Math.sin(now / 65 + i));
          } else {
            d.position.y += (DIE_REST_Y - d.position.y) * 0.3;
            const target = d.userData.targetQuat;
            // Snap onto the felt exactly once the tumble ends: a face is flat
            // down, the base never rests on an edge or floats.
            if (target && !d.userData.settled) {
              d.quaternion.copy(target);
              d.userData.settled = true;
            }
          }
        });

        this.controls?.update();
        this._clampTarget();
        this.renderer?.render(this.scene, this.camera);
      } catch (err) {
        this._fail(err);
      }
    }
  }

  window.DesiBoard3D = Board3DController;
})();
