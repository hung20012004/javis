import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  animateBulletTrainGroup,
  applyObjectVisualState,
  buildHolographicMeshGroup,
  disposeObject3D,
  getObjectMeshSignature,
  updateObjectDissection,
} from '../../engine/three/hologramBuilder';
import { detect3DFormat } from '../../engine/three/modelImportRegistry';
import { unregisterObjectParts } from '../../engine/three/partRegistry';
import { subscribeGestureFrames } from '../../hooks/useHandTrackingLoop';
import { liveTrackingRef, useTrackingStore } from '../../stores/useTrackingStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { GestureFrame } from '../../types/gesture';
import { hologramAudio } from '../../utils/hologramAudio';
import { clamp, degToRad } from '../../utils/math';

// Pre-allocated math helpers outside render loop (zero per-frame GC)
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _dragPlane = new THREE.Plane();
const _planeNormal = new THREE.Vector3();
const _hitPoint = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _targetScale = new THREE.Vector3();
const _dummy = new THREE.Object3D();

/** Shortest-path exponential angular damping (prevents 359° -> 1° reverse whip-around!) */
function dampAngleRad(current: number, target: number, lambda: number, dt: number): number {
  const twoPi = Math.PI * 2;
  const diff = ((((target - current + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const Workspace3D: React.FC = () => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [contextLost, setContextLost] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const threeRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    objectMap: Map<string, THREE.Group>;
    maxAnisotropy: number;
    handGrabbedId: string | null;
    handGrabOffset: THREE.Vector3;
    lastPointId: string | null;
    pointHoverStart: number;
  } | null>(null);

  // Initialize Three.js Scene once in isolated ref container
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#020912');
    scene.fog = new THREE.FogExp2('#020912', 0.042);

    const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 120);
    camera.position.set(0, 3.4, 7.6);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    // Mandatory studio environment reflections via RoomEnvironment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmremGenerator.dispose();

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    // Luxury Industrial Showroom + Sci-Fi Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight('#bae6fd', '#051529', 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff8ee', 1.85);
    keyLight.position.set(6.5, 11, 6.5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.left = -8;
      keyLight.shadow.camera.right = 8;
      keyLight.shadow.camera.top = 8;
      keyLight.shadow.camera.bottom = -8;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#00E5FF', 1.45);
    rimLight.position.set(-7.5, 4.5, -6.5);
    scene.add(rimLight);

    const warmFill = new THREE.DirectionalLight('#fde68a', 0.45);
    warmFill.position.set(-5, 2.5, 7);
    scene.add(warmFill);

    const accentPoint = new THREE.PointLight('#1677FF', 2.2, 18);
    accentPoint.position.set(0, 3.0, 2.6);
    scene.add(accentPoint);

    // Overhead elongated Showroom Softboxes for crisp automotive/train clearcoat reflections!
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const overheadSoftbox = new THREE.RectAreaLight('#e8f7ff', 3.4, 9.5, 2.2);
      overheadSoftbox.position.set(0, 6.4, 1.4);
      overheadSoftbox.lookAt(0, 0.8, 0);
      scene.add(overheadSoftbox);

      const sideSoftbox = new THREE.RectAreaLight('#fff6e8', 2.2, 6.2, 1.8);
      sideSoftbox.position.set(4.8, 3.2, 4.5);
      sideSoftbox.lookAt(0, 0.8, 0);
      scene.add(sideSoftbox);
    }

    // Holographic Floor Grid & Concentric Radar Rings
    const gridHelper = new THREE.GridHelper(28, 28, 0x00e5ff, 0x0a2b4a);
    gridHelper.position.y = 0;
    (gridHelper.material as THREE.Material).transparent = true;
    (gridHelper.material as THREE.Material).opacity = 0.48;
    scene.add(gridHelper);

    const floorRingMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const ring1 = new THREE.Mesh(new THREE.RingGeometry(2.8, 2.84, 64), floorRingMat);
    ring1.rotation.x = -Math.PI * 0.5;
    ring1.position.y = 0.02;
    scene.add(ring1);

    const ring2 = new THREE.Mesh(new THREE.RingGeometry(5.2, 5.25, 64), floorRingMat);
    ring2.rotation.x = -Math.PI * 0.5;
    ring2.position.y = 0.025;
    scene.add(ring2);

    // Grounded soft glow disc beneath origin
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 128;
    glowCanvas.height = 128;
    const gCtx = glowCanvas.getContext('2d')!;
    const grad = gCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0, 229, 255, 0.35)');
    grad.addColorStop(0.5, 'rgba(22, 119, 255, 0.12)');
    grad.addColorStop(1, 'rgba(2, 9, 18, 0)');
    gCtx.fillStyle = grad;
    gCtx.fillRect(0, 0, 128, 128);
    const glowTex = new THREE.CanvasTexture(glowCanvas);
    glowTex.colorSpace = THREE.SRGBColorSpace;
    const contactPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({
        map: glowTex,
        transparent: true,
        depthWrite: false,
      })
    );
    contactPlane.rotation.x = -Math.PI * 0.5;
    contactPlane.position.y = 0.01;
    scene.add(contactPlane);

    // Instanced floating holographic particles (single draw call)
    const particleCount = 90;
    const pGeo = new THREE.OctahedronGeometry(0.035, 0);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      transparent: true,
      opacity: 0.55,
    });
    const instancedParticles = new THREE.InstancedMesh(pGeo, pMat, particleCount);
    instancedParticles.frustumCulled = false;
    const particleSeeds = Array.from({ length: particleCount }, () => ({
      angle: Math.random() * Math.PI * 2,
      radius: 1.5 + Math.random() * 8,
      y: 0.2 + Math.random() * 5,
      speed: 0.12 + Math.random() * 0.25,
    }));
    scene.add(instancedParticles);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 2.4;
    controls.maxDistance = 24;
    controls.target.set(0, 1.1, 0);
    controls.update();

    const objectMap = new Map<string, THREE.Group>();
    const dynamicRoot = new THREE.Group();
    scene.add(dynamicRoot);

    threeRef.current = {
      scene,
      camera,
      renderer,
      controls,
      objectMap,
      maxAnisotropy,
      handGrabbedId: null,
      handGrabOffset: new THREE.Vector3(),
      lastPointId: null,
      pointHoverStart: 0,
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // WebGL context loss safety
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    // ResizeObserver
    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      liveTrackingRef.workspaceBounds = container.getBoundingClientRect();
    });
    ro.observe(container);

    // Mouse Click Raycast Selection
    let pointerDownPos = { x: 0, y: 0 };
    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
      if (useTrackingStore.getState().demoMode) {
        liveTrackingRef.demoPointerDown = true;
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (useTrackingStore.getState().demoMode) {
        const rect = canvas.getBoundingClientRect();
        liveTrackingRef.demoCursorX = clamp((e.clientX - rect.left) / rect.width, 0.03, 0.97);
        liveTrackingRef.demoCursorY = clamp((e.clientY - rect.top) / rect.height, 0.03, 0.97);
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      liveTrackingRef.demoPointerDown = false;
      if (useTrackingStore.getState().demoMode) return;
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moved > 6) return; // Was an orbit drag

      const rect = canvas.getBoundingClientRect();
      _ndc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      _raycaster.setFromCamera(_ndc, camera);
      const hits = _raycaster.intersectObjects(dynamicRoot.children, true);
      const wStore = useWorkspaceStore.getState();

      if (hits.length > 0) {
        let hitId: string | null = null;
        let hitPartKey: string | null = null;
        for (const h of hits) {
          if (h.object.userData?.sceneObjectId) {
            hitId = h.object.userData.sceneObjectId;
            hitPartKey = (h.object.userData.partKey as string | undefined) ?? null;
            break;
          }
        }
        if (hitId) {
          // If child belongs to a group, select parent group
          const obj = wStore.objects.find((o) => o.id === hitId);
          const resolvedId = obj?.parentId ?? hitId;
          const alreadyPrimarySelected =
            !e.shiftKey &&
            wStore.selectedIds.length === 1 &&
            wStore.selectedIds[0] === resolvedId &&
            !obj?.parentId;

          if (e.shiftKey) {
            wStore.toggleSelectId(resolvedId);
          } else if ((alreadyPrimarySelected || e.altKey) && hitPartKey) {
            if (!alreadyPrimarySelected) {
              wStore.selectIds([resolvedId]);
            }
            wStore.setSelectedPartKey(
              wStore.selectedPartKey === hitPartKey ? null : hitPartKey
            );
          } else {
            wStore.selectIds([resolvedId]);
          }
          hologramAudio.playSelect();
          return;
        }
      }
      if (!e.shiftKey) {
        wStore.clearSelection();
      }
    };
    const onWheel = (e: WheelEvent) => {
      if (useTrackingStore.getState().demoMode) {
        e.preventDefault();
        if (e.shiftKey || liveTrackingRef.demoPose === 'TWO_HAND_ROTATE') {
          liveTrackingRef.demoAngleRad += e.deltaY * 0.0022;
        } else {
          liveTrackingRef.demoSpread = clamp(
            liveTrackingRef.demoSpread - e.deltaY * 0.0005,
            0.06,
            0.44
          );
        }
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    // Export PNG handler
    const onExport = () => {
      if (useWorkspaceStore.getState().mode !== '3D') return;
      renderer.render(scene, camera);
      const url = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `${useWorkspaceStore.getState().projectName.replace(/\s+/g, '_')}_3D.png`;
      link.href = url;
      link.click();
    };
    window.addEventListener('jarvis:export-png', onExport);

    // Sync Zustand 3D objects into Three.js Scene Graph cleanly
    const syncSceneObjects = (delta: number, elapsed: number) => {
      const wStore = useWorkspaceStore.getState();
      const layerVis = new Map(wStore.layers.map((l) => [l.id, l.visible]));
      const objects3D = wStore.objects.filter((o) => o.space === '3D');
      const activeIds = new Set(objects3D.map((o) => o.id));
      const selectedSet = new Set(wStore.selectedIds);

      // Remove deleted meshes
      for (const [id, meshGroup] of objectMap.entries()) {
        if (!activeIds.has(id)) {
          meshGroup.parent?.remove(meshGroup);
          disposeObject3D(meshGroup);
          unregisterObjectParts(id);
          objectMap.delete(id);
        }
      }

      // Create or update meshes
      for (const obj of objects3D) {
        const expectedSig = getObjectMeshSignature(obj);
        let group = objectMap.get(obj.id);
        if (group && group.userData.signature !== expectedSig) {
          group.parent?.remove(group);
          disposeObject3D(group);
          unregisterObjectParts(obj.id);
          objectMap.delete(obj.id);
          group = undefined;
        }
        if (!group) {
          group = buildHolographicMeshGroup(obj, maxAnisotropy);
          group.position.set(obj.position.x, obj.position.y, obj.position.z);
          group.scale.set(obj.scale.x, obj.scale.y, obj.scale.z);
          objectMap.set(obj.id, group);
          dynamicRoot.add(group);
        }

        // Visibility (layer + object)
        const layerVisible = layerVis.get(obj.layerId) ?? true;
        group.visible = obj.visible && layerVisible;

        // Smooth exponential damping toward target transforms
        const dampLambda = 14;
        _targetPos.set(obj.position.x, obj.position.y, obj.position.z);
        _targetScale.set(obj.scale.x, obj.scale.y, obj.scale.z);

        const alpha = 1 - Math.exp(-dampLambda * delta);
        group.position.lerp(_targetPos, alpha);
        group.scale.lerp(_targetScale, alpha);
        group.rotation.x = dampAngleRad(group.rotation.x, degToRad(obj.rotation.x), dampLambda, delta);
        group.rotation.y = dampAngleRad(group.rotation.y, degToRad(obj.rotation.y), dampLambda, delta);
        group.rotation.z = dampAngleRad(group.rotation.z, degToRad(obj.rotation.z), dampLambda, delta);

        // Apply smooth Exploded View damping, per-part colors/finishes, native GLB tint & selection highlight
        const isSel = selectedSet.has(obj.id) || (obj.parentId !== null && selectedSet.has(obj.parentId));
        const isHover = wStore.hoveredId === obj.id;
        const activePartKey =
          wStore.selectedIds.length === 1 && wStore.selectedIds[0] === obj.id
            ? wStore.selectedPartKey
            : null;
        applyObjectVisualState(group, obj, delta, isSel, isHover, activePartKey);
        if (obj.kind === 'bulletTrain') {
          animateBulletTrainGroup(group, obj, delta, elapsed);
        }
        updateObjectDissection(group, obj, delta, elapsed, maxAnisotropy);
      }

      // Attach parent/child hierarchy properly
      for (const obj of objects3D) {
        const group = objectMap.get(obj.id);
        if (!group) continue;
        const desiredParent = obj.parentId
          ? objectMap.get(obj.parentId) ?? dynamicRoot
          : dynamicRoot;
        if (group.parent !== desiredParent) {
          desiredParent.add(group);
        }
      }
    };

    // Camera reset watcher
    let lastResetCounter = useWorkspaceStore.getState().camera3DResetCounter;

    // Frame loop with Software WebGL afterDraw pacing
    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.08);
      const elapsed = clock.getElapsedTime();
      const settings = useTrackingStore.getState().settings;
      const wStore = useWorkspaceStore.getState();

      if (wStore.camera3DResetCounter !== lastResetCounter) {
        lastResetCounter = wStore.camera3DResetCounter;
        camera.position.set(0, 3.4, 7.6);
        controls.target.set(0, 1.1, 0);
        controls.update();
      }

      syncSceneObjects(delta, elapsed);

      // Animate floating ambient particles & floor rings
      instancedParticles.visible = settings.showParticles;
      if (settings.showParticles) {
        for (let i = 0; i < particleCount; i++) {
          const s = particleSeeds[i];
          const a = s.angle + elapsed * s.speed * 0.25;
          _dummy.position.set(
            Math.cos(a) * s.radius,
            s.y + Math.sin(elapsed * 1.1 + i) * 0.16,
            Math.sin(a) * s.radius
          );
          _dummy.rotation.set(elapsed * 0.5, elapsed * 0.7, 0);
          _dummy.updateMatrix();
          instancedParticles.setMatrixAt(i, _dummy.matrix);
        }
        instancedParticles.instanceMatrix.needsUpdate = true;
      }

      ring1.visible = settings.showRadar;
      ring2.visible = settings.showRadar;
      ring1.rotation.z = elapsed * 0.15;
      ring2.rotation.z = -elapsed * 0.1;

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      window.removeEventListener('jarvis:export-png', onExport);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);

      controls.dispose();
      envRT.dispose();
      glowTex.dispose();
      disposeObject3D(scene);
      renderer.dispose();
      if (canvas.parentNode === container) {
        container.removeChild(canvas);
      }
      threeRef.current = null;
    };
  }, []);

  // Subscribe to real-time hand gesture frames for 3D manipulation
  useEffect(() => {
    const unsub = subscribeGestureFrames((frame: GestureFrame) => {
      const t = threeRef.current;
      const wStore = useWorkspaceStore.getState();
      if (!t || wStore.mode !== '3D') return;

      // Release grab if no longer pinching
      if (frame.gesture !== 'PINCH' && t.handGrabbedId) {
        t.handGrabbedId = null;
      }

      if (!frame.primaryCursor) {
        wStore.setHoveredId(null);
        return;
      }

      // Convert normalized cursor to NDC (-1..1)
      _ndc.set(frame.primaryCursor.x * 2 - 1, -(frame.primaryCursor.y * 2 - 1));
      _raycaster.setFromCamera(_ndc, t.camera);

      const raycastTargetId = (): { id: string; point: THREE.Vector3 } | null => {
        const meshes = Array.from(t.objectMap.values());
        const hits = _raycaster.intersectObjects(meshes, true);
        for (const h of hits) {
          if (h.object.userData?.sceneObjectId) {
            const rawId = h.object.userData.sceneObjectId as string;
            const obj = wStore.objects.find((o) => o.id === rawId);
            return { id: obj?.parentId ?? rawId, point: h.point };
          }
        }
        return null;
      };

      // POINT -> hover & dwell-select 3D object
      if (frame.gesture === 'POINT') {
        const hit = raycastTargetId();
        wStore.setHoveredId(hit?.id ?? null);
        if (hit) {
          if (t.lastPointId !== hit.id) {
            t.lastPointId = hit.id;
            t.pointHoverStart = frame.timestamp;
          } else if (
            frame.timestamp - t.pointHoverStart > 420 &&
            !wStore.selectedIds.includes(hit.id)
          ) {
            wStore.selectIds([hit.id]);
            hologramAudio.playSelect();
            wStore.triggerEffect({
              type: 'select',
              x: frame.primaryCursor.x,
              y: frame.primaryCursor.y,
              color: '#00E5FF',
            });
          }
        } else {
          t.lastPointId = null;
        }
        return;
      } else {
        t.lastPointId = null;
      }

      // PINCH -> grab & move 3D object on camera-facing plane
      if (frame.gesture === 'PINCH') {
        if (!t.handGrabbedId) {
          const hit = raycastTargetId();
          if (hit) {
            const obj = wStore.objects.find((o) => o.id === hit.id);
            if (obj && !obj.locked) {
              wStore.commitHistorySnapshot();
              t.handGrabbedId = obj.id;
              if (!wStore.selectedIds.includes(obj.id)) {
                wStore.selectIds([obj.id]);
              }
              t.camera.getWorldDirection(_planeNormal).negate();
              _dragPlane.setFromNormalAndCoplanarPoint(_planeNormal, hit.point);
              t.handGrabOffset.set(
                obj.position.x - hit.point.x,
                obj.position.y - hit.point.y,
                obj.position.z - hit.point.z
              );
              hologramAudio.playPinch();
            }
          }
        } else {
          const obj = wStore.objects.find((o) => o.id === t.handGrabbedId);
          if (obj && !obj.locked && _raycaster.ray.intersectPlane(_dragPlane, _hitPoint)) {
            wStore.updateObject(obj.id, {
              position: {
                x: Number(clamp(_hitPoint.x + t.handGrabOffset.x, -8, 8).toFixed(2)),
                y: Number(clamp(_hitPoint.y + t.handGrabOffset.y, 0.35, 6.5).toFixed(2)),
                z: Number(clamp(_hitPoint.z + t.handGrabOffset.z, -8, 8).toFixed(2)),
              },
            });
          }
        }
        return;
      }

      // FIST -> Effortless 1-Hand 360° Rotation (spins selected 3D object, or orbits camera if nothing selected!)
      if (frame.gesture === 'FIST') {
        const dx = frame.handRotateDelta.x;
        const dy = frame.handRotateDelta.y;
        if (Math.abs(dx) > 0.0004 || Math.abs(dy) > 0.0004) {
          if (wStore.selectedIds.length > 0) {
            for (const sid of wStore.selectedIds) {
              const obj = wStore.objects.find((o) => o.id === sid);
              if (!obj || obj.locked) continue;
              const nextY = (obj.rotation.y + dx * 320 + 360) % 360;
              const nextX = clamp(obj.rotation.x + dy * 175, -75, 75);
              wStore.updateObject(sid, {
                rotation: {
                  ...obj.rotation,
                  x: Number(nextX.toFixed(1)),
                  y: Number(nextY.toFixed(1)),
                },
              });
            }
          } else {
            const offset = t.camera.position.clone().sub(t.controls.target);
            const spherical = new THREE.Spherical().setFromVector3(offset);
            spherical.theta -= dx * 3.8;
            spherical.phi = clamp(spherical.phi - dy * 2.4, 0.2, Math.PI * 0.47);
            offset.setFromSpherical(spherical);
            t.camera.position.copy(t.controls.target).add(offset);
            t.camera.lookAt(t.controls.target);
          }
        }
        return;
      }

      // TWO_HAND_ZOOM -> scale selected 3D object or zoom camera
      if (frame.gesture === 'TWO_HAND_ZOOM' && Math.abs(frame.scaleFactor - 1) > 0.002) {
        if (wStore.selectedIds.length > 0) {
          for (const sid of wStore.selectedIds) {
            const obj = wStore.objects.find((o) => o.id === sid);
            if (!obj || obj.locked) continue;
            wStore.updateObject(sid, {
              scale: {
                x: Number(clamp(obj.scale.x * frame.scaleFactor, 0.25, 4.5).toFixed(2)),
                y: Number(clamp(obj.scale.y * frame.scaleFactor, 0.25, 4.5).toFixed(2)),
                z: Number(clamp(obj.scale.z * frame.scaleFactor, 0.25, 4.5).toFixed(2)),
              },
            });
          }
        } else {
          const offset = t.camera.position.clone().sub(t.controls.target);
          const dist = clamp(offset.length() / frame.scaleFactor, 2.5, 22);
          offset.setLength(dist);
          t.camera.position.copy(t.controls.target).add(offset);
        }
        return;
      }

      // TWO_HAND_ROTATE -> rotate selected 3D object/group smoothly
      if (
        frame.gesture === 'TWO_HAND_ROTATE' &&
        Math.abs(frame.rotationDeltaDeg) > 0.05 &&
        wStore.selectedIds.length > 0
      ) {
        for (const sid of wStore.selectedIds) {
          const obj = wStore.objects.find((o) => o.id === sid);
          if (!obj || obj.locked) continue;
          wStore.updateObject(sid, {
            rotation: {
              ...obj.rotation,
              y: Number(((obj.rotation.y + frame.rotationDeltaDeg * 1.4) % 360).toFixed(1)),
              z: Number(((obj.rotation.z + frame.rotationDeltaDeg * 0.4) % 360).toFixed(1)),
            },
          });
        }
        return;
      }

      // TWO_HAND_MOVE -> orbit/pan the entire 3D workspace
      if (frame.gesture === 'TWO_HAND_MOVE') {
        if (Math.abs(frame.panDelta.x) > 0.0005 || Math.abs(frame.panDelta.y) > 0.0005) {
          const offset = t.camera.position.clone().sub(t.controls.target);
          const spherical = new THREE.Spherical().setFromVector3(offset);
          spherical.theta -= frame.panDelta.x * 3.2;
          spherical.phi = clamp(spherical.phi - frame.panDelta.y * 2.2, 0.2, Math.PI * 0.47);
          offset.setFromSpherical(spherical);
          t.camera.position.copy(t.controls.target).add(offset);
          t.camera.lookAt(t.controls.target);
        }
      }
    });

    return unsub;
  }, []);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!dragOver) setDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setDragOver(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    const modelFile = files.find((f) => detect3DFormat(f.name) !== null);
    if (!modelFile) {
      setDropError('Chỉ hỗ trợ kéo thả file 3D định dạng .GLB, .GLTF, .OBJ hoặc .STL.');
      window.setTimeout(() => setDropError(null), 3500);
      return;
    }
    try {
      setDropError(null);
      await useWorkspaceStore.getState().import3DFile(modelFile);
    } catch (err) {
      setDropError(err instanceof Error ? err.message : 'Không thể nạp file 3D.');
      window.setTimeout(() => setDropError(null), 4000);
    }
  };

  return (
    <div
      className="relative w-full h-full overflow-hidden"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div ref={mountRef} className="w-full h-full" />

      {dragOver && (
        <div className="pointer-events-none absolute inset-6 z-20 rounded-xl border-2 border-dashed border-[#00E5FF] bg-[#020912]/70 flex items-center justify-center">
          <div className="holo-panel holo-brackets rounded-lg px-6 py-4 text-center">
            <div className="font-[var(--font-display)] text-sm font-semibold tracking-wider text-[#00E5FF]">
              DROP 3D MODEL HERE
            </div>
            <div className="mt-1 text-xs text-slate-300">
              Hỗ trợ .GLB · .GLTF · .OBJ · .STL
            </div>
          </div>
        </div>
      )}

      {dropError && (
        <div className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 z-40 holo-hud border-[#FF4D6D]/50 text-[#FFB3C1] text-xs px-4 py-2 rounded-md">
          {dropError}
        </div>
      )}

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#020912]/90 text-center p-6">
          <div className="holo-panel rounded-xl px-6 py-5 max-w-sm">
            <h3 className="font-[var(--font-display)] text-base font-semibold text-[#00E5FF]">
              3D WebGL Context Interrupted
            </h3>
            <p className="mt-2 text-xs text-slate-300">
              Switch to 2D Canvas or reload to restore the 3D Holographic viewport.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
