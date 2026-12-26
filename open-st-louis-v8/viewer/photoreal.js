// Optional layer: Google Photorealistic 3D Tiles (real building shapes and textures).
// Not open data. Needs the visitor's own Google Maps Platform key; nothing from it
// may be saved into this project. Loaded only when someone turns it on.
import * as T from 'three';

export async function startPhotoreal({ key, camera, renderer, lat, lon, height, onError }) {
  const { TilesRenderer } = await import('3d-tiles-renderer');
  const P = await import('3d-tiles-renderer/plugins');
  const { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js');

  const tiles = new TilesRenderer();
  tiles.registerPlugin(new P.GoogleCloudAuthPlugin({ apiToken: key, autoRefreshToken: true }));
  const draco = new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
  tiles.registerPlugin(new P.GLTFExtensionsPlugin({ dracoLoader: draco }));
  tiles.registerPlugin(new P.TileCompressionPlugin());
  tiles.registerPlugin(new P.UnloadTilesPlugin());
  tiles.registerPlugin(new P.TilesFadePlugin());
  tiles.registerPlugin(new P.ReorientationPlugin({ lat: lat * Math.PI / 180, lon: lon * Math.PI / 180, height, recenter: true }));
  tiles.setCamera(camera);
  tiles.setResolutionFromRenderer(camera, renderer);
  tiles.addEventListener('load-model', ({ scene }) => scene.traverse(o => { if (o.material) o.material.toneMapped = false; }));
  let reported = false;
  tiles.addEventListener('load-error', e => { if (!reported) { reported = true; onError?.(e.error || e); } });

  // The plugin puts west on +X and north on +Z; the rest of the viewer uses east +X, north -Z.
  const holder = new T.Group();
  holder.rotation.y = Math.PI;
  holder.add(tiles.group);

  const ray = new T.Raycaster(); ray.firstHitOnly = true;
  return {
    group: holder,
    update() { camera.updateMatrixWorld(); tiles.update(); },
    groundAt(x, z, from = 600) {
      ray.set(new T.Vector3(x, from, z), new T.Vector3(0, -1, 0));
      const hit = ray.intersectObject(holder, true)[0];
      return hit ? hit.point.y : null;
    },
    credits() {
      return tiles.getAttributions().filter(a => a.type === 'string').map(a => a.value).join(' ');
    },
    dispose() { tiles.dispose(); holder.removeFromParent(); },
  };
}
