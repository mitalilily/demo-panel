import { useEffect, useRef } from "react";
import * as THREE from "three";

// An authored, texture-free miniature. No downloaded models, tracking or remote assets.
const land: number[][][] = [
  [[-168,66],[-132,72],[-110,70],[-78,55],[-55,50],[-65,25],[-90,10],[-108,24],[-124,40],[-150,55]],
  [[-80,12],[-50,5],[-35,-7],[-42,-23],[-60,-55],[-72,-40],[-78,-12]],
  [[-18,35],[10,38],[35,30],[50,12],[40,-15],[20,-35],[8,-28],[-4,5]],
  [[-10,36],[-8,60],[25,72],[70,75],[125,65],[170,52],[140,33],[120,22],[105,0],[95,8],[75,25],[50,40],[25,36]],
  [[112,-12],[140,-10],[154,-28],[135,-40],[115,-32]],
  [[45,-12],[50,-16],[48,-25],[44,-22]],
  [[-50,60],[-20,65],[-25,80],[-50,82]],
];
function inside(x: number, y: number, polygon: number[][]) {
  let value = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) value = !value;
  }
  return value;
}
function location(lat: number, lon: number, radius = 1.72) {
  const p = THREE.MathUtils.degToRad(lat), t = THREE.MathUtils.degToRad(lon);
  return new THREE.Vector3(Math.cos(p) * Math.sin(t), Math.sin(p), Math.cos(p) * Math.cos(t)).multiplyScalar(radius);
}

export default function WorldCanvas({ paused, angle }: { paused: boolean; angle: number }) {
  const host = useRef<HTMLDivElement>(null);
  const controls = useRef({ paused, angle });
  controls.current = { paused, angle };
  const invalidate = useRef<() => void>(() => {});
  useEffect(() => { invalidate.current(); }, [paused, angle]);

  useEffect(() => {
    const target = host.current;
    if (!target) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" }); }
    catch { return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    target.appendChild(renderer.domElement);
    target.parentElement?.classList.add("is-world-ready");
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 40);
    camera.position.set(0, 2.4, 8.9);
    camera.lookAt(0, 0.12, 0);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x74938e, 2.6));
    const sun = new THREE.DirectionalLight(0xfff4df, 3.1);
    sun.position.set(-3, 6, 5); scene.add(sun);
    const rim = new THREE.DirectionalLight(0xa8e9ef, 1.5);
    rim.position.set(4, 1, -3); scene.add(rim);
    const world = new THREE.Group(); world.rotation.z = -0.12; scene.add(world);
    const materials = new Map<string, THREE.MeshStandardMaterial>();
    const material = (color: string) => {
      if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({ color, roughness: .78, metalness: .03 }));
      return materials.get(color)!;
    };
    const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
    const box = (parent: THREE.Object3D, size: number[], position: number[], color: string) => {
      const mesh = new THREE.Mesh(boxGeometry, material(color));
      mesh.scale.set(size[0], size[1], size[2]); mesh.position.set(position[0], position[1], position[2]); parent.add(mesh); return mesh;
    };
    const globeGeometry = new THREE.SphereGeometry(1.7, 96, 64);
    const vertices = globeGeometry.getAttribute("position");
    const colors: number[] = [], ocean = new THREE.Color("#67bac5"), coast = new THREE.Color("#a9cf99"), innerLand = new THREE.Color("#7cb77e");
    for (let i = 0; i < vertices.count; i++) {
      const x = vertices.getX(i), y = vertices.getY(i), z = vertices.getZ(i);
      const lat = Math.asin(y / 1.7) * 180 / Math.PI, lon = Math.atan2(x, z) * 180 / Math.PI;
      const isLand = land.some(p => inside(lon, lat, p));
      const color = isLand ? coast.clone().lerp(innerLand, (Math.sin(lon * .1) * Math.cos(lat * .1) + 1) * .35) : ocean;
      colors.push(color.r, color.g, color.b);
    }
    globeGeometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    const globeMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92, metalness: .02 });
    world.add(new THREE.Mesh(globeGeometry, globeMaterial));

    function anchor(lat: number, lon: number, radius = 1.72) {
      const group = new THREE.Group(), position = location(lat, lon, radius);
      group.position.copy(position); group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), position.clone().normalize()); world.add(group); return group;
    }
    const roofGeometry = new THREE.CylinderGeometry(.34, .34, .57, 3, 1);
    function warehouse(lat: number, lon: number, color: string, size = 1) {
      const group = anchor(lat, lon); group.scale.setScalar(size);
      box(group, [.85, .045, .62], [0, .02, 0], "#e7e9e0");
      box(group, [.62, .36, .45], [0, .2, 0], "#fff9e9");
      const roof = new THREE.Mesh(roofGeometry, material(color)); roof.rotation.set(0, 0, Math.PI / 2); roof.position.y = .41; group.add(roof);
      box(group, [.18, .23, .015], [-.15, .14, .23], "#2b5260");
      box(group, [.2, .15, .018], [.15, .22, .23], "#9dd6df");
      for (let n = -1; n <= 1; n++) box(group, [.025, .14, .025], [.15 + n * .07, .22, .243], "#f1f6eb");
    }
    warehouse(25, 78, "#dc7835", 1.12);
    warehouse(48, 10, "#297d91", .8);
    warehouse(35, -100, "#d6aa54", .8);
    const trunkGeometry = new THREE.CylinderGeometry(.015, .022, .14, 5);
    const crownGeometry = new THREE.IcosahedronGeometry(.105, 0);
    const trees = [[35,65],[30,60],[45,55],[50,70],[43,88],[40,110],[50,105],[18,20],[5,30],[-12,22],[-18,-55],[-7,-60],[40,-110],[50,-100],[-20,135]];
    trees.forEach(([lat, lon], index) => {
      const group = anchor(lat, lon); group.scale.setScalar(.85 + (index % 3) * .13);
      const trunk = new THREE.Mesh(trunkGeometry, material("#7c674e")); trunk.position.y = .07; group.add(trunk);
      const crown = new THREE.Mesh(crownGeometry, material(index % 2 ? "#378d63" : "#5ba773")); crown.position.y = .18; crown.scale.y = 1.5; group.add(crown);
    });
    const wheelGeometry = new THREE.CylinderGeometry(.045, .045, .035, 10);
    function truck(lat: number, lon: number, color: string) {
      const group = anchor(lat, lon, 1.76);
      box(group, [.24, .14, .15], [-.04, .12, 0], "#fffaf0");
      box(group, [.12, .12, .145], [.14, .1, 0], color);
      box(group, [.035, .06, .15], [.19, .13, 0], "#32647b");
      for (const x of [-.1, .13]) for (const z of [-.08, .08]) { const w = new THREE.Mesh(wheelGeometry, material("#29404b")); w.rotation.x = Math.PI / 2; w.position.set(x, .04, z); group.add(w); }
      group.rotation.y += .6; return group;
    }
    truck(12, 88, "#dc7835"); truck(40, -20, "#168594");
    const curve = new THREE.EllipseCurve(0, 0, 2.35, 2.1, 0, 2 * Math.PI, false, 0);
    const routeGeometry = new THREE.BufferGeometry().setFromPoints(curve.getPoints(100).map(p => new THREE.Vector3(p.x, 0, p.y)));
    const routeMaterial = new THREE.LineDashedMaterial({ color: "#d09a64", dashSize: .055, gapSize: .07, transparent: true, opacity: .75 });
    const route = new THREE.LineLoop(routeGeometry, routeMaterial); route.rotation.x = .45; route.rotation.z = -.2; route.computeLineDistances(); scene.add(route);
    const flight = new THREE.Group();
    box(flight, [.07, .075, .44], [0, 0, 0], "#fffaf0");
    const wings = box(flight, [.43, .027, .12], [0, 0, -.04], "#f5f7ed"); wings.rotation.y = .18;
    box(flight, [.2, .025, .07], [0, .025, -.18], "#168594");
    box(flight, [.025, .11, .08], [0, .065, -.18], "#dc7835");
    const nose = new THREE.Mesh(new THREE.ConeGeometry(.044, .12, 12), material("#fffaf0")); nose.rotation.x = Math.PI / 2; nose.position.z = .26; flight.add(nose); scene.add(flight);
    const cloudGeometry = new THREE.SphereGeometry(1, 12, 8);
    [[56, -35],[-6,95],[10,-120],[55,140]].forEach(([lat, lon]) => {
      const cloud = anchor(lat, lon, 2.02);
      for (let i = 0; i < 3; i++) { const puff = new THREE.Mesh(cloudGeometry, material("#fffef5")); puff.scale.set(.15 + i * .012, .065 + (i % 2) * .025, .09); puff.position.x = (i - 1) * .16; cloud.add(puff); }
    });
    let frame = 0, previous = 0, rotation = 0, disposed = false;
    const render = (time: number) => {
      if (disposed) return;
      const delta = previous ? Math.min((time - previous) / 1000, .05) : 0; previous = time;
      if (!controls.current.paused) rotation += delta * .075;
      world.rotation.y = -.95 + rotation + controls.current.angle;
      const a = rotation * 2.5 + .4;
      flight.position.set(Math.sin(a) * 2.35, Math.cos(a) * .4 + .52, Math.cos(a) * 2.1);
      flight.rotation.y = a + Math.PI / 2; flight.rotation.z = -.1;
      renderer.render(scene, camera);
      frame = 0;
      if (!controls.current.paused && !document.hidden) frame = requestAnimationFrame(render);
    };
    const wake = () => { if (!frame && !document.hidden && !disposed) { previous = 0; frame = requestAnimationFrame(render); } };
    invalidate.current = wake;
    const resize = () => { const width = target.clientWidth, height = target.clientHeight; if (!width || !height) return; renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix(); wake(); };
    const observer = new ResizeObserver(resize); observer.observe(target); resize();
    const visibility = () => { if (document.hidden) { cancelAnimationFrame(frame); frame = 0; } else wake(); };
    document.addEventListener("visibilitychange", visibility);
    const contextLost = (event: Event) => { event.preventDefault(); disposed = true; cancelAnimationFrame(frame); frame = 0; target.parentElement?.classList.remove("is-world-ready"); };
    renderer.domElement.addEventListener("webglcontextlost", contextLost);
    wake();
    return () => {
      disposed = true; invalidate.current = () => {}; cancelAnimationFrame(frame); observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
      renderer.domElement.removeEventListener("webglcontextlost", contextLost);
      const geometries = new Set<THREE.BufferGeometry>(), allMaterials = new Set<THREE.Material>();
      scene.traverse(o => { if (o instanceof THREE.Mesh || o instanceof THREE.Line) { geometries.add(o.geometry); const m = o.material; (Array.isArray(m) ? m : [m]).forEach(item => allMaterials.add(item)); } });
      geometries.forEach(g => g.dispose()); allMaterials.forEach(m => m.dispose()); renderer.dispose(); renderer.domElement.remove();
      target.parentElement?.classList.remove("is-world-ready");
    };
  }, []);
  return <div ref={host} className="world-renderer" aria-hidden="true" />;
}
