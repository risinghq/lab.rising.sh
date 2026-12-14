/** The mean radius of the Earth. A sphere is off by up to about 0.5%. */
export const EARTH_RADIUS_M = 6_371_008.8;

const RADIANS = Math.PI / 180;

export interface Point {
  lat: number;
  lng: number;
}

/** West is never greater than east. */
export interface Rectangle {
  south: number;
  north: number;
  west: number;
  east: number;
}

/** Metres over the ground from one point to others. */
export function distanceFrom({ lat, lng }: Point) {
  const cosine = Math.cos(lat * RADIANS);
  return (toLat: number, toLng: number): number => {
    const halfLat = Math.sin(((toLat - lat) * RADIANS) / 2);
    const halfLng = Math.sin(((toLng - lng) * RADIANS) / 2);
    const h =
      halfLat * halfLat +
      cosine * Math.cos(toLat * RADIANS) * halfLng * halfLng;
    return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
  };
}

/** Rectangles that together contain the circle: two when it crosses the 180° line. */
export function rectanglesAround(
  { lat, lng }: Point,
  radius: number,
): Rectangle[] {
  const angle = radius / EARTH_RADIUS_M;
  const south = lat - angle / RADIANS;
  const north = lat + angle / RADIANS;
  // A circle around a pole touches every longitude.
  if (south <= -90 || north >= 90)
    return [
      {
        south: Math.max(south, -90),
        north: Math.min(north, 90),
        west: -180,
        east: 180,
      },
    ];

  const reach = Math.asin(Math.sin(angle) / Math.cos(lat * RADIANS)) / RADIANS;
  const west = lng - reach;
  const east = lng + reach;
  if (west < -180)
    return [
      { south, north, west: -180, east },
      { south, north, west: west + 360, east: 180 },
    ];
  if (east > 180)
    return [
      { south, north, west, east: 180 },
      { south, north, west: -180, east: east - 360 },
    ];
  return [{ south, north, west, east }];
}

/** Metres from a point to the nearest part of a rectangle. Zero inside it. */
export function distanceToRectangle(
  from: Point,
  { south, north, west, east }: Rectangle,
): number {
  const metres = distanceFrom(from);
  if (from.lng >= west && from.lng <= east)
    return metres(clamp(from.lat, south, north), from.lng);

  const side = turn(from.lng, west) < turn(from.lng, east) ? west : east;
  // The nearest point of a meridian is not at the same latitude, except on the equator.
  const nearest =
    Math.atan2(
      Math.sin(from.lat * RADIANS),
      Math.cos(from.lat * RADIANS) * Math.cos((side - from.lng) * RADIANS),
    ) / RADIANS;
  return metres(clamp(nearest, south, north), side);
}

/** Degrees between two longitudes, the short way round. */
function turn(a: number, b: number): number {
  const apart = Math.abs(a - b) % 360;
  return Math.min(apart, 360 - apart);
}

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), high);
