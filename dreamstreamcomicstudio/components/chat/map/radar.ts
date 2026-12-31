// Rain over a map: RainViewer's newest radar picture (free, with its name on the map). The list of pictures is read
// once a session. `import type`: the map that asks for it has already loaded Leaflet.
import type * as Leaflet from 'leaflet';

let newest: Promise<string | null> | null = null;
const newestPicture = (): Promise<string | null> => {
  newest ??= fetch('https://api.rainviewer.com/public/weather-maps.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      const past = d?.radar?.past;
      return Array.isArray(past) && past.length ? String(past[past.length - 1].path) : null;
    })
    .catch(() => null);
  return newest;
};

/** Puts the rain on the map; the returned function takes it off. */
export const addRadar = (map: Leaflet.Map): (() => void) => {
  let layer: Leaflet.TileLayer | null = null;
  let gone = false;
  void Promise.all([newestPicture(), import('leaflet')]).then(([path, L]) => {
    if (gone || !path) return;
    layer = L.tileLayer(`https://tilecache.rainviewer.com${path}/256/{z}/{x}/{y}/2/1_1.png`, { opacity: 0.7, attribution: '© RainViewer', maxNativeZoom: 7, updateWhenIdle: true }).addTo(map);
  });
  return () => {
    gone = true;
    layer?.remove();
  };
};
