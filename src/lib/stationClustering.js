const EARTH_RADIUS_METERS = 6371000;

export const DEFAULT_STATION_CLUSTER_DISTANCE_METERS = 100;

function toRadians(value) {
  return value * Math.PI / 180;
}

function stationDistanceMeters(first, second) {
  const [firstLat, firstLng] = first.map(toRadians);
  const [secondLat, secondLng] = second.map(toRadians);
  const deltaLat = secondLat - firstLat;
  const deltaLng = secondLng - firstLng;
  const haversine =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(firstLat) * Math.cos(secondLat) * Math.sin(deltaLng / 2) ** 2;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(haversine)));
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
  const clusterDistance = thresholdMeters !== null && thresholdMeters !== '' &&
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

  for (let first = 0; first < stations.length; first += 1) {
    for (let second = first + 1; second < stations.length; second += 1) {
      const stationsAreNearby = stationDistanceMeters(
        stations[first].position,
        stations[second].position,
      ) <= clusterDistance;

      if (stationsAreNearby) union(first, second);
    }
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
