// TWIN-120, the 3D view, drawn with Cesium. This is the only file of the 3D view that imports Cesium; it is loaded when the person opens
// the view and not before. It draws a scene (domeScene.js) and applies a view (domeView.js) and keeps no state of its own about either.
//
// The terrain is the Hub's uniform-datum CUDEM, bound only when (1) the 3D source registry certifies it for runtime binding and (2) the
// GEOID18 grid has been read, so that its orthometric heights are put on the ellipsoid (h = H + N) where the scene's heights are. Without the
// geoid the terrain is not drawn at all: the scene would be offset from the ground by the local geoid separation (about -43 m here), and an
// aircraft would appear that far above or below the terrain it is over. No map imagery is requested: an imagery host would learn the place.
import {
  ArcType, Cartesian2, Cartesian3, Color, CustomDataSource, DirectionalLight, EllipsoidTerrainProvider, HeadingPitchRange,
  HorizontalOrigin, LabelStyle, Math as CesiumMath, Matrix4, PolylineDashMaterialProperty, VerticalOrigin, Viewer, buildModuleUrl,
} from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import { terrainSource } from '@/gis/advanced3dSourceRegistry';
import { CUDEM_PR } from '@/gis/cudem';
import { createCudemTerrainProvider } from '@/gis/cudemTerrainProvider';
import { GEOID18_PR, GEOID_NOT_APPLIED, geoidBinding, openGeoid } from '@/gis/geoid';

const SIGHT = Color.fromCssColorString('#facc15');
const CANDIDATE = Color.fromCssColorString('#22d3ee');
const AIRCRAFT = Color.fromCssColorString('#fb923c');
const SATELLITE = Color.fromCssColorString('#c084fc');
const DIRECTION = Color.fromCssColorString('#fde68a');

function cesiumBaseUrl() {
  const base = String(import.meta.env.BASE_URL || '/');
  return `${base.endsWith('/') ? base : `${base}/`}cesium/`;
}

const at = (p) => Cartesian3.fromArray(p);
const kilometres = (metres) => (metres / 1000).toFixed(metres >= 10_000 ? 0 : 1);

function label(text, color = Color.WHITE) {
  return {
    text, font: '12px sans-serif', fillColor: color, outlineColor: Color.BLACK, outlineWidth: 3, style: LabelStyle.FILL_AND_OUTLINE,
    horizontalOrigin: HorizontalOrigin.LEFT, verticalOrigin: VerticalOrigin.CENTER, pixelOffset: new Cartesian2(10, 0),
    // a dark plate behind the text, so a label reads on any ground colour
    showBackground: true, backgroundColor: Color.BLACK.withAlpha(0.55), backgroundPadding: new Cartesian2(5, 3),
  };
}

const line = (positions, color, width, dashed = false) => ({
  positions: positions.map(at), width, arcType: ArcType.NONE, clampToGround: false,
  material: dashed ? new PolylineDashMaterialProperty({ color, dashLength: 16 }) : color,
});

// Everything of one scene as entities of one data source (aircraft, satellites and directions by shape of label as well as by colour).
function fill(source, scene) {
  const add = (entity) => source.entities.add(entity);
  const observer = at(scene.observer.position);
  add({
    id: 'observer', name: 'Observer', position: observer,
    point: { pixelSize: 10, color: Color.WHITE, outlineColor: Color.BLACK, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY },
    label: { ...label('Observer'), disableDepthTestDistance: Number.POSITIVE_INFINITY },
  });
  add({ id: 'sightline', name: 'Sight line', polyline: line([scene.observer.position, scene.sightline.end], SIGHT, 3, true) });
  const rim = scene.sightline.cone?.rim ?? scene.sightline.frustum?.outline ?? [];
  if (rim.length) {
    add({ id: 'sightline-rim', name: scene.sightline.cone ? 'Tolerance cone' : 'Field of view', polyline: line([...rim, rim[0]], SIGHT.withAlpha(0.7), 1.5) });
    [0, 1, 2, 3].forEach((quarter) => {
      const corner = rim[Math.floor((rim.length * quarter) / 4)];
      add({ id: `sightline-spoke-${quarter}`, name: 'Sight line edge', polyline: line([scene.observer.position, corner], SIGHT.withAlpha(0.4), 1) });
    });
  }
  for (const a of scene.aircraft) {
    const color = a.candidate ? CANDIDATE : AIRCRAFT;
    a.segments.forEach((piece, i) => {
      if (piece.length > 1) add({ id: `trail:${a.id}:${i}`, name: `Track ${a.label}`, polyline: line(piece, color.withAlpha(0.8), 2) });
    });
    if (!a.position) continue;
    add({
      id: `aircraft:${a.id}`, name: a.label, position: at(a.position),
      point: { pixelSize: a.candidate ? 13 : 8, color, outlineColor: Color.WHITE, outlineWidth: a.candidate ? 3 : 1 },
      label: label(`${a.label}${a.candidate ? ' · candidate' : ''}\n${kilometres(a.rangeM)} km away, ${Math.round(a.heightM)} m above the ellipsoid`, color),
    });
  }
  for (const s of scene.satellites) {
    add({
      id: `satellite:${s.id}`, name: s.name, position: at(s.position),
      point: { pixelSize: 8, color: SATELLITE, outlineColor: Color.BLACK, outlineWidth: 1 },
      label: label(`▲ ${s.name}\n${kilometres(s.rangeM)} km away`, SATELLITE),
    });
  }
  for (const d of scene.directions) {
    add({
      id: `direction:${d.name}`, name: d.name, position: at(d.position),
      point: { pixelSize: 9, color: DIRECTION, outlineColor: Color.BLACK, outlineWidth: 1, disableDepthTestDistance: Number.POSITIVE_INFINITY },
      label: { ...label(`◆ ${d.name} (direction only)`, DIRECTION), disableDepthTestDistance: Number.POSITIVE_INFINITY },
    });
    add({ id: `direction-line:${d.name}`, name: `Direction of ${d.name}`, polyline: line([scene.observer.position, d.position], DIRECTION.withAlpha(0.3), 1) });
  }
}

// `onStatus` hears what the terrain is and how it is going: { terrain, geoid, reason, tilesRead, error, terrainLabel, geoidModel }.
export async function createDomeRenderer(container, { onStatus = null } = {}) {
  buildModuleUrl.setBaseUrl(cesiumBaseUrl());
  const status = {
    terrain: 'ellipsoid', geoid: 'not-applied', reason: '', tilesRead: 0, error: null, terrainLabel: CUDEM_PR.label, geoidModel: GEOID18_PR.model,
  };
  const tiles = new Set();
  const notify = () => onStatus?.({ ...status });

  const source = terrainSource(CUDEM_PR.sourceId);
  const binding = geoidBinding(source);
  let terrainProvider = new EllipsoidTerrainProvider();
  if (binding.status !== 'BOUND') {
    status.reason = `No terrain is drawn: ${binding.reason}.`;
  } else {
    let grid = null;
    try {
      grid = await openGeoid();
    } catch (error) {
      status.reason = `No terrain is drawn: the ${GEOID18_PR.model} grid could not be read (${error.message}). ${GEOID_NOT_APPLIED.caveat}`;
    }
    if (grid) {
      terrainProvider = createCudemTerrainProvider({
        geoid: grid,
        onTiles: (names) => { for (const name of names) tiles.add(name); status.tilesRead = tiles.size; notify(); },
        onError: (error) => { status.error = error?.message ?? String(error); notify(); },
      });
      status.terrain = CUDEM_PR.sourceId;
      status.geoid = 'applied';
    }
  }

  const viewer = new Viewer(container, {
    animation: false, baseLayer: false, baseLayerPicker: false, fullscreenButton: false, geocoder: false, homeButton: false, infoBox: false,
    navigationHelpButton: false, sceneModePicker: false, selectionIndicator: false, timeline: false, shouldAnimate: false,
    skyBox: false, skyAtmosphere: false, requestRenderMode: true, maximumRenderTimeChange: Infinity, terrainProvider,
  });
  const { scene, camera } = viewer;
  // The pointer, the wheel and the keys are handled by the page through the camera model, so the engine's own controller is off.
  scene.screenSpaceCameraController.enableInputs = false;
  scene.globe.depthTestAgainstTerrain = true;
  scene.globe.enableLighting = true;
  scene.globe.showGroundAtmosphere = false;
  scene.globe.baseColor = Color.fromCssColorString('#4a5a4e');
  scene.backgroundColor = Color.fromCssColorString('#0b1020');
  scene.fog.enabled = false;
  // Lit from the camera, not by the Sun: the relief shows whatever the hour, and the Sun is drawn as a direction marker only.
  scene.light = new DirectionalLight({ direction: Cartesian3.clone(camera.directionWC) });
  scene.preRender.addEventListener(() => { Cartesian3.clone(camera.directionWC, scene.light.direction); });

  const data = new CustomDataSource('sky-dome');
  viewer.dataSources.add(data);
  notify();

  return {
    status: () => ({ ...status }),
    entityCount: () => data.entities.values.length,
    setScene(next) {
      data.entities.suspendEvents();
      data.entities.removeAll();
      fill(data, next);
      data.entities.resumeEvents();
      scene.requestRender();
    },
    // Applies a view of domeView.js; answers with what the camera reads back, in degrees.
    setView(view) {
      if (view.mode === 'eye') {
        camera.setView({ destination: at(view.target), orientation: { heading: CesiumMath.toRadians(view.heading), pitch: CesiumMath.toRadians(view.pitch), roll: 0 } });
      } else {
        camera.lookAt(at(view.target), new HeadingPitchRange(CesiumMath.toRadians(view.heading), CesiumMath.toRadians(view.pitch), view.range));
        camera.lookAtTransform(Matrix4.IDENTITY);
      }
      if ('fov' in camera.frustum) camera.frustum.fov = CesiumMath.toRadians(view.fov);
      scene.requestRender();
      return { heading: CesiumMath.toDegrees(camera.heading), pitch: CesiumMath.toDegrees(camera.pitch) };
    },
    destroy() {
      if (!viewer.isDestroyed()) viewer.destroy();
    },
  };
}
