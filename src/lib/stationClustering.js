const EARTH_RADIUS_METERS = 6371000;

export const DEFAULT_STATION_CLUSTER_DISTANCE_METERS = 100;

function toRadians(value) {
  return value * Math.PI / 180;
}

function toUnitVector(position) {
  const [lat, lng] = position.map(toRadians);
  const cosLat = Math.cos(lat);
  return [
    cosLat * Math.cos(lng),
    cosLat * Math.sin(lng),
    Math.sin(lat),
  ];
}

function chordDistanceSquared(first, second) {
  const dx = first[0] - second[0];
  const dy = first[1] - second[1];
  const dz = first[2] - second[2];
  return dx * dx + dy * dy + dz * dz;
}

function meanPosition(stations) {
  const anchorLng = stations[0].position[1];
  const totals = stations.reduce((sum, station) => {
    let lng = station.position[1];
    while (lng - anchorLng > 180) lng -= 360;
    while (lng - anchorLng < -180) lng += 360;
    return {
      lat: sum.lat + station.position[0],
      lng: sum.lng + lng,
    };
  }, { lat: 0, lng: 0 });

  let meanLng = totals.lng / stations.length;
  while (meanLng > 180) meanLng -= 360;
  while (meanLng < -180) meanLng += 360;

  return [
    totals.lat / stations.length,
    meanLng,
  ];
}

function isCoordinate(position) {
  return Array.isArray(position) &&
    position.length >= 2 &&
    Number.isFinite(position[0]) &&
    Number.isFinite(position[1]);
}

export function clusterRouteStations(routes, thresholdMeters = DEFAULT_STATION_CLUSTER_DISTANCE_METERS) {
  const stations = [];

  routes.forEach(({ tripId, coords }) => {
    if (!Array.isArray(coords) || coords.length === 0) return;
    const start = coords[0];
    const end = coords[coords.length - 1];
    if (isCoordinate(start)) {
      stations.push({ tripId, endpoint: 'start', position: start });
    }
    if (isCoordinate(end)) {
      stations.push({ tripId, endpoint: 'end', position: end });
    }
  });

  const parsedThreshold = Number(thresholdMeters);
  const clusterDistance = thresholdMeters !== null && thresholdMeters !== undefined && String(thresholdMeters) !== '' &&
    Number.isFinite(parsedThreshold) && parsedThreshold >= 0
    ? parsedThreshold
    : DEFAULT_STATION_CLUSTER_DISTANCE_METERS;
  const parents = stations.map((_, index) => index);
  const find = index => {
    let root = index;
    while (parents[root] !== root) root = parents[root];
    while (parents[index] !== index) {
      const parent = parents[index];
      parents[index] = root;
      index = parent;
    }
    return root;
  };
  const union = (first, second) => {
    const firstRoot = find(first);
    const secondRoot = find(second);
    if (firstRoot !== secondRoot) parents[secondRoot] = firstRoot;
  };

  if (clusterDistance === 0) {
    const exactPositions = new Map();
    stations.forEach((station, index) => {
      const key = `${station.position[0]},${station.position[1]}`;
      const previousIndex = exactPositions.get(key);
      if (previousIndex === undefined) exactPositions.set(key, index);
      else union(index, previousIndex);
    });
  } else {
    // Index unit-sphere coordinates in a small 3D grid. Unlike latitude /
    // longitude buckets, this also behaves correctly around the antimeridian
    // and near the poles. Only nearby cells need exact distance checks.
    const angularDistance = clusterDistance / EARTH_RADIUS_METERS;
    const chordThreshold = 2 * Math.sin(Math.min(Math.PI, angularDistance) / 2);
    const thresholdSquared = chordThreshold * chordThreshold;
    const cellSize = Math.max(chordThreshold, Number.EPSILON);
    const grid = new Map();
    const cellKey = (x, y, z) => `${x}:${y}:${z}`;

    stations.forEach((station, index) => {
      const vector = toUnitVector(station.position);
      const cell = vector.map(value => Math.floor((value + 1) / cellSize));
      for (let x = cell[0] - 1; x <= cell[0] + 1; x += 1) {
        for (let y = cell[1] - 1; y <= cell[1] + 1; y += 1) {
          for (let z = cell[2] - 1; z <= cell[2] + 1; z += 1) {
            const candidates = grid.get(cellKey(x, y, z));
            if (!candidates) continue;
            candidates.forEach(candidate => {
              if (chordDistanceSquared(vector, candidate.vector) <= thresholdSquared) {
                union(index, candidate.index);
              }
            });
          }
        }
      }

      const key = cellKey(cell[0], cell[1], cell[2]);
      const bucket = grid.get(key) || [];
      bucket.push({ index, vector });
      grid.set(key, bucket);
    });
  }

  const groupedStations = new Map();
  stations.forEach((station, index) => {
    const groupKey = find(index);
    const group = groupedStations.get(groupKey) || [];
    group.push(station);
    groupedStations.set(groupKey, group);
  });

  return [...groupedStations.values()].map((clusterStations, index) => ({
    id: `station-cluster-${index}`,
    position: meanPosition(clusterStations),
    stations: clusterStations,
  }));
}
