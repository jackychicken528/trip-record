import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Polyline, CircleMarker, Marker, useMap } from 'react-leaflet';
import L from 'leaflet';
import { MAP_STYLES, getCategoryColor, parseKML } from '../lib/tripHelpers';
import { isFlightTrip } from '../lib/locationLookup';
import { shouldFitAllTrips } from '../lib/mapFit';
import {
  clusterRouteStations,
  DEFAULT_STATION_CLUSTER_DISTANCE_METERS,
} from '../lib/stationClustering';
import 'leaflet/dist/leaflet.css';

const GREAT_CIRCLE_MIN_POINTS = 32;
const GREAT_CIRCLE_MAX_POINTS = 256;
const GREAT_CIRCLE_SEGMENT_KM = 250;
const EARTH_RADIUS_KM = 6371;

function toRadians(value) {
  return value * Math.PI / 180;
}

function toDegrees(value) {
  return value * 180 / Math.PI;
}

function normalizeLongitude(lng) {
  return ((lng + 540) % 360) - 180;
}

function parseCoordinatePair(latValue, lngValue) {
  const lat = parseFloat(latValue);
  const lng = parseFloat(lngValue);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return [lat, lng];
}

function unwrapLongitudes(coords) {
  if (coords.length < 2) return coords;
  const unwrapped = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const [lat, rawLng] = coords[i];
    const prevLng = unwrapped[i - 1][1];
    let lng = rawLng;
    while (lng - prevLng > 180) lng -= 360;
    while (lng - prevLng < -180) lng += 360;
    unwrapped.push([lat, lng]);
  }
  return unwrapped;
}

function greatCircleDistanceRadians(start, end) {
  const [startLat, startLng] = start.map(toRadians);
  const [endLat, endLng] = end.map(toRadians);
  const dLat = endLat - startLat;
  const dLng = endLng - startLng;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(startLat) * Math.cos(endLat) * Math.sin(dLng / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function createGreatCircleCoords(start, end) {
  const distanceRadians = greatCircleDistanceRadians(start, end);
  if (!Number.isFinite(distanceRadians) || distanceRadians === 0) return [start, end];

  const distanceKm = distanceRadians * EARTH_RADIUS_KM;
  const steps = Math.min(
    GREAT_CIRCLE_MAX_POINTS,
    Math.max(GREAT_CIRCLE_MIN_POINTS, Math.ceil(distanceKm / GREAT_CIRCLE_SEGMENT_KM)),
  );

  const [startLat, startLng] = start.map(toRadians);
  const [endLat, endLng] = end.map(toRadians);
  const sinDistance = Math.sin(distanceRadians);
  const coords = [];

  for (let i = 0; i <= steps; i++) {
    const fraction = i / steps;
    const a = Math.sin((1 - fraction) * distanceRadians) / sinDistance;
    const b = Math.sin(fraction * distanceRadians) / sinDistance;
    const x =
      a * Math.cos(startLat) * Math.cos(startLng) +
      b * Math.cos(endLat) * Math.cos(endLng);
    const y =
      a * Math.cos(startLat) * Math.sin(startLng) +
      b * Math.cos(endLat) * Math.sin(endLng);
    const z = a * Math.sin(startLat) + b * Math.sin(endLat);
    const lat = toDegrees(Math.atan2(z, Math.sqrt(x * x + y * y)));
    const lng = normalizeLongitude(toDegrees(Math.atan2(y, x)));
    coords.push([lat, lng]);
  }

  return unwrapLongitudes(coords);
}

function createCoordinateRoute(trip) {
  const start = parseCoordinatePair(trip.departure_lat, trip.departure_lng);
  const end = parseCoordinatePair(trip.arrival_lat, trip.arrival_lng);
  if (!start || !end) return null;
  return isFlightTrip({ category: trip.category }) ? createGreatCircleCoords(start, end) : [start, end];
}

function parseGeoJSON(text) {
  const gj = JSON.parse(text);
  const coords = [];
  const features = gj.type === 'FeatureCollection' ? gj.features
    : gj.type === 'Feature' ? [gj]
    : [{ geometry: gj }];
  features.forEach(f => {
    const geo = f.geometry;
    if (!geo) return;
    if (geo.type === 'LineString') {
      geo.coordinates.forEach(([lng, lat]) => coords.push([lat, lng]));
    } else if (geo.type === 'MultiLineString') {
      geo.coordinates.forEach(line => line.forEach(([lng, lat]) => coords.push([lat, lng])));
    } else if (geo.type === 'Point') {
      coords.push([geo.coordinates[1], geo.coordinates[0]]);
    }
  });
  return coords;
}

function useTripCoords(trip) {
  const [coords, setCoords] = useState(null);
  useEffect(() => {
    if (trip.kml_url) {
      let cancelled = false;
      setCoords(null);
      fetch(trip.kml_url)
        .then(r => r.text())
        .then(text => {
          if (cancelled) return;
          const isGeoJson = trip.kml_url.toLowerCase().includes('.geojson') || text.trimStart().startsWith('{');
          const parsed = isGeoJson ? parseGeoJSON(text) : parseKML(text);
          setCoords(parsed.length > 0 ? parsed : null);
        })
        .catch(() => {
          if (!cancelled) setCoords(null);
        });
      return () => { cancelled = true; };
    } else {
      setCoords(createCoordinateRoute(trip));
    }
  }, [trip.kml_url, trip.category, trip.departure_lat, trip.departure_lng, trip.arrival_lat, trip.arrival_lng]);
  return coords;
}

const SPECIAL_CATEGORIES = ['住宿', '觀光'];

function SpecialMarker({ trip, settings, onTripClick }) {
  const lat = parseFloat(trip.departure_lat);
  const lng = parseFloat(trip.departure_lng);
  const color = getCategoryColor(trip.category, settings);
  const sz = settings?.special_icon_size || 28;
  if (!lat || !lng) return null;

  const isHotel = trip.category === '住宿';
  const pane = isHotel ? 'hotelMarkers' : 'attractionMarkers';
  const svgPath = isHotel
    ? '<path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/>'
    : '<path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/>';

  const icon = L.divIcon({
    html: `<div style="width:${sz}px;height:${sz}px;background:${color};border-radius:6px;border:2px solid rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.5)">
      <svg viewBox="0 0 24 24" width="${Math.round(sz * 0.57)}" height="${Math.round(sz * 0.57)}" fill="white">${svgPath}</svg>
    </div>`,
    className: '',
    iconSize: [sz, sz],
    iconAnchor: [sz / 2, sz / 2],
  });

  return (
    <Marker
      position={[lat, lng]}
      icon={icon}
      pane={pane}
      eventHandlers={onTripClick ? { click: () => onTripClick(trip) } : undefined}
    />
  );
}

// Creates custom Leaflet panes with explicit z-indexes
function CreatePanes() {
  const map = useMap();
  useEffect(() => {
    if (!map.getPane('tripLines')) {
      const linesPane = map.createPane('tripLines');
      linesPane.style.zIndex = 400;
    }
    if (!map.getPane('tripMarkers')) {
      const markersPane = map.createPane('tripMarkers');
      markersPane.style.zIndex = 650;
    }
    if (!map.getPane('attractionMarkers')) {
      const ap = map.createPane('attractionMarkers');
      ap.style.zIndex = 700;
    }
    if (!map.getPane('hotelMarkers')) {
      const hp = map.createPane('hotelMarkers');
      hp.style.zIndex = 750;
    }
  }, [map]);
  return null;
}

function TripLine({ trip, coords, settings, onTripClick }) {
  const color = getCategoryColor(trip.category, settings);
  const lineWidth = settings?.line_width || 3;
  const edgeWidth = settings?.line_edge_width ?? 1;
  if (!coords || coords.length === 0) return null;
  const clickHandlers = onTripClick ? { click: () => onTripClick(trip) } : undefined;
  return (
    <>
      {edgeWidth > 0 && (
        <Polyline
          positions={coords}
          pathOptions={{ color: '#000000', weight: lineWidth + edgeWidth * 2, opacity: 0.7 }}
          pane="tripLines"
          eventHandlers={clickHandlers}
        />
      )}
      <Polyline
        positions={coords}
        pathOptions={{ color, weight: lineWidth, opacity: 1 }}
        pane="tripLines"
        eventHandlers={clickHandlers}
      />
    </>
  );
}

function TripRoute({ trip, settings, onTripClick, onCoordsChange }) {
  const coords = useTripCoords(trip);
  useEffect(() => {
    onCoordsChange(trip.id, coords);
  }, [coords, onCoordsChange, trip.id]);

  return <TripLine trip={trip} coords={coords} settings={settings} onTripClick={onTripClick} />;
}

function positionsMatch(first, second) {
  const lngDifference = Math.abs(first[1] - second[1]);
  return Math.abs(first[0] - second[0]) < 1e-12 &&
    Math.min(lngDifference, 360 - lngDifference) < 1e-12;
}

function StationClusters({ clusters, tripsById, settings, onTripClick }) {
  const pointSize = settings?.point_size || 5;
  const lineWidth = settings?.line_width || 3;
  const edgeWidth = settings?.line_edge_width ?? 1;

  return clusters.map(cluster => {
    const markerTrip = tripsById.get(cluster.stations[0]?.tripId);
    const markerHandlers = onTripClick && markerTrip
      ? { click: () => onTripClick(markerTrip) }
      : undefined;

    return (
      <Fragment key={cluster.id}>
        {cluster.stations.map(station => {
          if (positionsMatch(station.position, cluster.position)) return null;
          const trip = tripsById.get(station.tripId);
          if (!trip) return null;
          const color = getCategoryColor(trip.category, settings);
          const clickHandlers = onTripClick ? { click: () => onTripClick(trip) } : undefined;
          const key = `${cluster.id}-${station.tripId}-${station.endpoint}`;
          return (
            <Fragment key={key}>
              {edgeWidth > 0 && (
                <Polyline
                  positions={[station.position, cluster.position]}
                  pathOptions={{ color: '#000000', weight: lineWidth + edgeWidth * 2, opacity: 0.7 }}
                  pane="tripLines"
                  eventHandlers={clickHandlers}
                />
              )}
              <Polyline
                positions={[station.position, cluster.position]}
                pathOptions={{ color, weight: lineWidth, opacity: 1 }}
                pane="tripLines"
                eventHandlers={clickHandlers}
              />
            </Fragment>
          );
        })}
        <CircleMarker
          center={cluster.position}
          radius={pointSize}
          pane="tripMarkers"
          pathOptions={{ fillColor: 'white', color: '#0f172a', weight: 2, fillOpacity: 1 }}
          eventHandlers={markerHandlers}
        />
      </Fragment>
    );
  });
}

function MapTileUpdater({ tileUrl }) {
  return <TileLayer key={tileUrl} url={tileUrl} attribution="" />;
}

function getTripBoundsKey(trips) {
  const points = [];
  trips.forEach(t => {
    createCoordinateRoute(t)?.forEach(([lat, lng]) => {
      points.push(`${lat},${lng}`);
    });
  });

  return points.sort().join('|');
}

function FitBounds({ boundsKey, focusedTrip, resetSignal }) {
  const map = useMap();
  const previousFocusedTripId = useRef(null);
  const previousResetSignal = useRef(resetSignal);

  useEffect(() => {
    const nextFocusedTripId = focusedTrip?.id || null;
    const resetSignalChanged = resetSignal !== previousResetSignal.current;
    const shouldFit = shouldFitAllTrips({
      focusedTrip,
      previousFocusedTripId: previousFocusedTripId.current,
      resetSignalChanged,
    });

    previousFocusedTripId.current = nextFocusedTripId;
    previousResetSignal.current = resetSignal;

    if (!shouldFit) return; // focused trips are handled by FocusTrip
    const points = boundsKey
      ? boundsKey.split('|').map(point => point.split(',').map(Number))
      : [];
    if (points.length >= 2) map.fitBounds(points, { padding: [50, 50] });
    else if (points.length === 1) map.setView(points[0], 6);
  }, [boundsKey, focusedTrip, map, resetSignal]);
  return null;
}

function FocusTrip({ trip, coords }) {
  const map = useMap();
  useEffect(() => {
    if (!trip) return;
    if (coords && coords.length >= 2) {
      map.fitBounds(coords, { padding: [60, 60] });
    } else {
      const pts = [];
      if (trip.departure_lat && trip.departure_lng) pts.push([trip.departure_lat, trip.departure_lng]);
      if (trip.arrival_lat && trip.arrival_lng) pts.push([trip.arrival_lat, trip.arrival_lng]);
      if (pts.length >= 2) map.fitBounds(pts, { padding: [60, 60] });
      else if (pts.length === 1) map.setView(pts[0], 12);
    }
  }, [trip, coords, map]);
  return null;
}

export default function TripMap({ trips, settings, mapStyle = 'dark', focusedTrip = null, resetSignal = 0, onTripClick }) {
  const tileUrl = MAP_STYLES[mapStyle] || MAP_STYLES.dark;
  const displayTrips = focusedTrip ? trips.filter(t => t.id === focusedTrip.id) : trips;
  const boundsKey = useMemo(() => getTripBoundsKey(trips), [trips]);
  const [coordsByTripId, setCoordsByTripId] = useState(() => new Map());
  const onCoordsChange = useCallback((tripId, coords) => {
    setCoordsByTripId(previous => {
      if (previous.get(tripId) === coords) return previous;
      const next = new Map(previous);
      next.set(tripId, coords);
      return next;
    });
  }, []);
  const tripsById = useMemo(
    () => new Map(displayTrips.map(trip => [trip.id, trip])),
    [displayTrips],
  );
  const configuredClusterDistance = Number(settings?.station_cluster_distance_m);
  const stationClusterDistance = settings?.station_cluster_distance_m !== null &&
    settings?.station_cluster_distance_m !== '' &&
    Number.isFinite(configuredClusterDistance) && configuredClusterDistance >= 0
    ? configuredClusterDistance
    : DEFAULT_STATION_CLUSTER_DISTANCE_METERS;
  const stationClusters = useMemo(() => clusterRouteStations(
    displayTrips
      .filter(trip => !SPECIAL_CATEGORIES.includes(trip.category))
      .map(trip => ({
        tripId: trip.id,
        coords: coordsByTripId.get(trip.id),
      })),
    stationClusterDistance,
  ), [coordsByTripId, displayTrips, stationClusterDistance]);
  const focusedCoords = focusedTrip ? coordsByTripId.get(focusedTrip.id) : null;
  return (
    <MapContainer center={[30, 120]} zoom={4} className="w-full h-full" style={{ background: '#0f172a' }} zoomControl={false}>
      <MapTileUpdater tileUrl={tileUrl} />
      <CreatePanes />
      <FitBounds boundsKey={boundsKey} focusedTrip={focusedTrip} resetSignal={resetSignal} />
      {focusedTrip && <FocusTrip trip={focusedTrip} coords={focusedCoords} />}
      {displayTrips.filter(t => !SPECIAL_CATEGORIES.includes(t.category)).map(trip => (
        <TripRoute
          key={`route-${trip.id}`}
          trip={trip}
          settings={settings}
          onTripClick={onTripClick}
          onCoordsChange={onCoordsChange}
        />
      ))}
      <StationClusters
        clusters={stationClusters}
        tripsById={tripsById}
        settings={settings}
        onTripClick={onTripClick}
      />
      {displayTrips.filter(t => SPECIAL_CATEGORIES.includes(t.category)).map(trip => (
        <SpecialMarker key={`special-${trip.id}`} trip={trip} settings={settings} onTripClick={onTripClick} />
      ))}
    </MapContainer>
  );
}
