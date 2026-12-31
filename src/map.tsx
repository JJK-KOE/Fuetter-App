import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import type { Light } from './logic';
import type { Loc } from './types';

export type Pin = { id: string; name: string; loc: Loc; light: Light; sign: string };
/** Herbern, falls noch keine Tonne einen Standort hat */
const HOME: L.LatLngTuple = [51.738, 7.664];

const layers = () => ({
  air: L.tileLayer.wms('https://www.wms.nrw.de/geobasis/wms_nw_dop', { layers: 'nw_dop_rgb', format: 'image/jpeg', version: '1.3.0', maxZoom: 20, attribution: 'Luftbild: Geobasis NRW' }),
  road: L.tileLayer('https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/{z}/{y}/{x}.png', { maxZoom: 20, maxNativeZoom: 18, attribution: '© basemap.de / BKG, CC BY 4.0' }),
});
type Kind = 'air' | 'road';

function pinIcon(p: Pin) {
  const e = document.createElement('div'), dot = document.createElement('b'), t = document.createElement('span');
  dot.className = p.light; dot.textContent = p.sign; t.textContent = p.name; e.append(dot, t);
  return L.divIcon({ html: e, className: 'pin', iconSize: [44, 44], iconAnchor: [22, 22] });
}

/** Zeigt alle Tonnen. Mit onPick lässt sich stattdessen ein einzelner Standort setzen. */
export function RevierMap({ pins, onOpen, pick, onPick }: { pins: Pin[]; onOpen?: (id: string) => void; pick?: Loc | null; onPick?: (l: Loc) => void }) {
  const box = useRef<HTMLDivElement>(null), map = useRef<L.Map>(null), group = useRef<L.LayerGroup>(null), tiles = useRef<ReturnType<typeof layers>>(null), mark = useRef<L.Marker>(null), here = useRef<L.LayerGroup>(null);
  const [kind, setKind] = useState<Kind>('air'), [bad, setBad] = useState(false), [gps, setGps] = useState('');
  const cb = useRef({ onOpen, onPick }); cb.current = { onOpen, onPick };

  useEffect(() => {
    const m = map.current = L.map(box.current!, { zoomControl: false, attributionControl: true });
    m.attributionControl.setPrefix(false);
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Vergrößern', zoomOutTitle: 'Verkleinern' }).addTo(m);
    tiles.current = layers(); group.current = L.layerGroup().addTo(m); here.current = L.layerGroup().addTo(m);
    const all = pins.map(p => [p.loc.lat, p.loc.lng] as L.LatLngTuple);
    if (pick) m.setView([pick.lat, pick.lng], 17);
    else if (all.length) m.fitBounds(L.latLngBounds(all).pad(0.25), { maxZoom: 16 });
    else m.setView(HOME, 14);
    if (onPick) m.on('click', e => cb.current.onPick?.({ lat: e.latlng.lat, lng: e.latlng.lng, accuracy: null }));
    return () => { m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current, t = tiles.current?.[kind];
    if (!m || !t) return;
    let ok = 0, fail = 0;
    setBad(false);
    const load = () => { ok++; setBad(false); }, err = () => { if (++fail >= 3 && !ok) setBad(true); };
    t.on('tileload', load).on('tileerror', err).addTo(m);
    return () => { t.off('tileload', load).off('tileerror', err).remove(); };
  }, [kind]);

  const sig = JSON.stringify(pins);
  useEffect(() => {
    group.current?.clearLayers();
    for (const p of pins) L.marker([p.loc.lat, p.loc.lng], { icon: pinIcon(p), title: p.name, alt: p.name, interactive: !onPick, opacity: onPick ? 0.6 : 1 }).on('click', () => cb.current.onOpen?.(p.id)).addTo(group.current!);
  }, [sig]);

  useEffect(() => {
    const m = map.current;
    if (!m || !onPick) return;
    if (!pick) { mark.current?.remove(); mark.current = null; return; }
    if (mark.current) mark.current.setLatLng([pick.lat, pick.lng]);
    else {
      mark.current = L.marker([pick.lat, pick.lng], { draggable: true, icon: L.divIcon({ className: 'pin set', html: '<b></b>', iconSize: [44, 44], iconAnchor: [22, 22] }), title: 'Standort der Tonne', alt: 'Standort der Tonne' }).addTo(m);
      mark.current.on('dragend', () => { const l = mark.current!.getLatLng(); cb.current.onPick?.({ lat: l.lat, lng: l.lng, accuracy: null }); });
    }
    if (!m.getBounds().contains([pick.lat, pick.lng])) m.setView([pick.lat, pick.lng], 17);
  }, [pick?.lat, pick?.lng]);

  const locate = () => {
    if (!navigator.geolocation) return setGps('Dieses Gerät kann den Standort nicht bestimmen.');
    setGps('Standort wird bestimmt.');
    navigator.geolocation.getCurrentPosition(p => {
      const at: L.LatLngTuple = [p.coords.latitude, p.coords.longitude];
      here.current?.clearLayers();
      L.circle(at, { radius: p.coords.accuracy, color: '#2467b8', weight: 1, interactive: false }).addTo(here.current!);
      L.circleMarker(at, { radius: 9, color: '#fff', weight: 3, fillColor: '#2467b8', fillOpacity: 1, interactive: false }).addTo(here.current!);
      map.current?.setView(at, Math.max(map.current.getZoom(), 16)); setGps('');
    }, e => setGps(e.code === 1 ? 'Der Standort ist für diese App nicht freigegeben.' : 'Der Standort wurde nicht gefunden.'), { enableHighAccuracy: true, timeout: 20_000 });
  };
  return (
    <div className={onPick ? 'mapwrap small' : 'mapwrap'}>
      <div ref={box} className="map" />
      <div className="mapbar"><button type="button" aria-pressed={kind === 'air'} onClick={() => setKind('air')}>Luftbild</button><button type="button" aria-pressed={kind === 'road'} onClick={() => setKind('road')}>Karte</button><button type="button" onClick={locate}>Wo bin ich?</button></div>
      {(bad || gps) && <p className="mapnote" role="status">{gps || (kind === 'air' ? 'Das Luftbild lädt gerade nicht. Die Standorte stimmen trotzdem.' : 'Die Karte lädt gerade nicht. Die Standorte stimmen trotzdem.')}</p>}
    </div>);
}
