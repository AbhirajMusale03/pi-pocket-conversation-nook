/**
 * Client-side live location: gently asks the browser/WebView for GPS, then turns the
 * coordinates into a readable place through free BigDataCloud and OpenStreetMap Nominatim
 * reverse geocoding with a fast 2 second timeout. When GPS is denied or unavailable it
 * falls back cleanly to the Uruli Kanchan / Baramati / Rajgurunagar home base.
 */
import { DEFAULT_LOCATION, type LiveLocation } from "./awareness";

const GPS_TIMEOUT_MS = 8000;
const GPS_MAX_AGE_MS = 10 * 60 * 1000;
const LOOKUP_TIMEOUT_MS = 2000;

function firstText(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.replace(/\s+/g, " ").trim()) {
      return value.replace(/\s+/g, " ").trim();
    }
  }
  return "";
}

async function fetchJsonWithTimeout(url: string, ms: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return (await res.json().catch(() => null)) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type BigDataCloudReply = {
  city?: string;
  locality?: string;
  principalSubdivision?: string;
  countryName?: string;
  localityInfo?: { administrative?: Array<{ name?: string; adminLevel?: number }> };
};

type NominatimReply = {
  display_name?: string;
  address?: {
    neighbourhood?: string;
    suburb?: string;
    village?: string;
    town?: string;
    city?: string;
    county?: string;
    state?: string;
    country?: string;
  };
};

/** Reads city, neighborhood/taluka and state from free BigDataCloud + Nominatim in parallel. */
export async function reverseGeocodeInBrowser(
  latitude: number,
  longitude: number,
): Promise<Pick<LiveLocation, "label" | "area" | "city" | "state">> {
  const [bdc, nom] = await Promise.all([
    fetchJsonWithTimeout(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`,
      LOOKUP_TIMEOUT_MS,
    ) as Promise<BigDataCloudReply | null>,
    fetchJsonWithTimeout(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1&lat=${latitude}&lon=${longitude}`,
      LOOKUP_TIMEOUT_MS,
    ) as Promise<NominatimReply | null>,
  ]);
  const address = nom?.address ?? {};
  const admin = bdc?.localityInfo?.administrative ?? [];
  const taluka = admin.find((entry) => entry.adminLevel === 6 || entry.adminLevel === 5)?.name;
  const area = firstText(address.neighbourhood, address.suburb, address.village, address.town, bdc?.locality, taluka, admin[0]?.name);
  const city = firstText(address.city, address.town, address.village, bdc?.city, bdc?.locality);
  const state = firstText(address.state, bdc?.principalSubdivision);
  const country = firstText(address.country, bdc?.countryName);
  const parts = [
    area,
    city && city !== area ? city : "",
    address.county && address.county !== city ? address.county : "",
    state,
    country === "India" || !country ? "India" : country,
  ].filter((part): part is string => Boolean(part));
  const label = ([...new Set(parts)].join(", ") || nom?.display_name?.trim() || "").slice(0, 220);
  return {
    ...(label ? { label } : {}),
    ...(area ? { area } : {}),
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
  };
}

function readPosition(): Promise<GeolocationPosition | null> {
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => resolve(position),
        () => resolve(null),
        { enableHighAccuracy: false, timeout: GPS_TIMEOUT_MS, maximumAge: GPS_MAX_AGE_MS },
      );
    } catch {
      resolve(null);
    }
  });
}

/** True when the browser already refused location, so we do not ask again. */
async function locationDenied(): Promise<boolean> {
  try {
    const permissions = navigator.permissions;
    if (!permissions?.query) return false;
    const result = await permissions.query({ name: "geolocation" as PermissionName });
    return result.state === "denied";
  } catch {
    return false;
  }
}

/**
 * Gently requests live location. Always resolves: GPS + readable place when allowed,
 * otherwise the Baramati / Rajgurunagar / Uruli Kanchan fallback.
 */
export async function requestLiveLocation(): Promise<LiveLocation> {
  if (await locationDenied()) return { ...DEFAULT_LOCATION };
  const position = await readPosition();
  if (!position) return { ...DEFAULT_LOCATION };
  const latitude = position.coords.latitude;
  const longitude = position.coords.longitude;
  const place = await reverseGeocodeInBrowser(latitude, longitude).catch(() => ({}));
  return { latitude, longitude, ...place, source: "gps" };
}
