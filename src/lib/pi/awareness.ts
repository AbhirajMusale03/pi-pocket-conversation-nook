/**
 * Pi's live time, calendar and location awareness. Pure module: pass in dates,
 * headers, locations and fetch so it stays easy to test.
 */
import { safeDecodeURIComponent, safeEncodeURIComponent, sliceSafe, stripLoneSurrogates } from "./uri";

export const IST_TIME_ZONE = "Asia/Kolkata";

export type LocationSource = "gps" | "ip" | "default";

export type LiveLocation = {
  latitude: number;
  longitude: number;
  label?: string;
  /** Readable neighborhood / taluka. */
  area?: string;
  /** Readable city or town. */
  city?: string;
  /** Readable state. */
  state?: string;
  /** Readable nearby landmarks. */
  landmarks?: string[];
  source: LocationSource;
};

/** Known home base when GPS and network geolocation are both unavailable. */
export const DEFAULT_LOCATION: LiveLocation = {
  latitude: 18.9126,
  longitude: 73.92,
  label: "Uruli Kanchan / Baramati / Rajgurunagar, Pune region, Maharashtra, India",
  area: "Rajgurunagar (Khed) / Uruli Kanchan / Baramati",
  city: "Pune region",
  state: "Maharashtra",
  source: "default",
};

export type PlaceInfo = {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
};

export type IstPeriod = "Morning" | "Afternoon" | "Evening" | "Night";

export type TimeSnapshot = {
  time: string;
  /** Explicit IST period beside the live clock: Morning, Afternoon, Evening or Night. */
  period: IstPeriod;
  weekday: string;
  day: string;
  month: string;
  year: string;
  date: string;
  timeZone: string;
};

/** Names the IST period from the 24-hour IST hour, so greetings never misstate the time. */
export function istPeriodForHour(hour24: number): IstPeriod {
  if (hour24 >= 5 && hour24 < 12) return "Morning";
  if (hour24 >= 12 && hour24 < 17) return "Afternoon";
  if (hour24 >= 17 && hour24 < 21) return "Evening";
  return "Night";
}

/** Exact live IST clock and calendar pieces for a moment in time. */
export function istTimeSnapshot(now: Date = new Date()): TimeSnapshot {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: IST_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).formatToParts(now);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const hour24 = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: IST_TIME_ZONE,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(now),
  );
  const day = pick("day");
  const month = pick("month");
  const year = pick("year");
  return {
    time: `${pick("hour")}:${pick("minute")}:${pick("second")} ${pick("dayPeriod")}`,
    period: istPeriodForHour(Number.isFinite(hour24) ? hour24 : 0),
    weekday: pick("weekday"),
    day,
    month,
    year,
    date: `${Number(day)} ${month} ${year}`,
    timeZone: IST_TIME_ZONE,
  };
}

/** System-prompt block injected for every message with the exact live IST clock and calendar. */
export function buildLiveTimeContext(now: Date = new Date()): string {
  const t = istTimeSnapshot(now);
  return [
    "[LIVE REAL-TIME CLOCK & CALENDAR — exact, authoritative, refreshed for this message]",
    `Exact current local time in India: ${t.time} IST (Asia/Kolkata, UTC+05:30).`,
    `Exact IST period right now: ${t.period}.`,
    `Exact day of the week: ${t.weekday}.`,
    `Exact date: ${t.date} (day ${Number(t.day)}, month ${t.month}, year ${t.year}).`,
    `Exact current month: ${t.month}. Exact current year: ${t.year}.`,
    `Right now it is ${t.time} IST on ${t.weekday}, ${t.date}.`,
    "You always have exact real-time access to this clock and calendar. Never say or imply \"I don't have real-time access to the current date and time\", and never say you cannot check the time or date. When Abhiraj asks the time, date, weekday, month or year, state these exact values naturally and confidently. For another city, convert carefully from this IST time.",
  ].join("\n");
}

/** True when Abhiraj asks for the live time, date, weekday, month or year. */
const TIME_QUERY =
  /\b(?:what(?:'s| is)?\s+(?:the\s+)?(?:current\s+)?(?:time|date|day|month|year)(?:\s+(?:now|today|is\s+it|is\s+today|right\s+now))?|what(?:'s| is)?\s+today(?:'s)?\s+(?:date|day|time)|(?:current|exact|live|real[- ]?time|today'?s?)\s+(?:time|date|day|month|year)|time\s+(?:now|right\s+now|is\s+it|today)|date\s+(?:today|now|right\s+now)|which\s+day(?:\s+is\s+(?:it|today))?|what\s+day(?:\s+is\s+(?:it|today))?|(?:today|aaj)\s+(?:is\s+)?(?:which|what|kon\s*sa|konta|kaun\s*sa)\s*(?:day|din|divas)?|(?:kitne|kitna|kiti)\s+(?:baje|vajle|vajta|vagta)|samay\s+(?:kya|kay|kitna|kiti)|(?:aaj|aj)\s*(?:ki|chi|cha|ka)\s*(?:date|din|divas|tarikh|tariq|samay|time)|(?:tarikh|tariq|date|din|divas|mahina|mahinyacha|saal|varsha|samay)\s+(?:kya|kay|kitna|aahe|ahe|hai|chi|cha))\b/i;
const TIME_QUERY_DEV = /(?:किती\s*वेळ|वेळ\s*(?:काय|किती|आहे)|आजची\s*तारीख|आजचा\s*दिवस|आज\s*कोणता\s*दिवस|कोणता\s*दिवस|सध्या\s*किती\s*वेळ|तारीख|महिना|वर्ष)/;

export function wantsLiveTime(text: string): boolean {
  return TIME_QUERY.test(text) || TIME_QUERY_DEV.test(text);
}

/** True when Abhiraj asks where he is, about nearby places, distances, directions or the map. */
const LOCATION_QUERY =
  /\b(?:where\s+am\s+i|where\s+i\s+am|my\s+(?:current\s+|live\s+)?location|current\s+location|live\s+location|nearby(?:\s+places?)?|near\s+me|around\s+me|near\s+my|close\s+to\s+me|closest|nearest|distance|how\s+far|directions|route|google\s+maps?|\bmaps?\b|latitude|longitude|coordinates|what\s+city|which\s+city|what\s+area|which\s+area|where\s+do\s+i\s+live|where\s+i\s+live|around\s+here|in\s+my\s+area|where\s+is|where\s+are|where's|places?\s+(?:near|around)|(?:restaurants?|cafes?|shops?|hotels?|hospitals?|pharmacy|atms?|temples?|stations?|malls?|parks?)\s+near)\b/i;
const LOCATION_QUERY_DEV = /(?:कुठे\s*आहे|मी\s*कुठे|माझे\s*लोकेशन|जवळचे|जवळ|अंतर|दिशा|नकाशा|किती\s*दूर)/;

export function wantsLocation(text: string): boolean {
  return LOCATION_QUERY.test(text) || LOCATION_QUERY_DEV.test(text);
}

/** Pulls the place or thing Abhiraj wants to find near him, for example "restaurants" or "Shaniwar Wada". */
export function placeSearchQuery(text: string): string {
  const cleaned = stripLoneSurrogates(text ?? "")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/['’]/g, "")
    .replace(/[?!.,;:"()[\]{}]/g, " ")
    .replace(
      /\b(?:hey|hi|hello|pi|please|pls|can\s+you|could\s+you|would\s+you|tell\s+me|show\s+me|find|search|google|look\s+up|google\s+maps|maps|where\s+am\s+i|where\s+i\s+am|wheres|where\s+is|where\s+are|how\s+far\s+is|how\s+far|distance\s+from|distance\s+to|distance|directions\s+to|directions|route\s+to|route|near\s+me|nearby|around\s+me|close\s+to\s+me|near\s+my|near|closest|nearest|map\s+of|map|my\s+location|current\s+location|location|latitude|longitude|coordinates|from|to|in|at|the|a|an|is|are|my|me|i|am)\b/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  // Slice safely so an emoji is never cut in half (a lone surrogate would break URI encoding).
  return sliceSafe(cleaned, 120);
}

export function locationLabel(location: LiveLocation): string {
  return location.label?.trim() || `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`;
}

export function googleMapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${safeEncodeURIComponent(query)}`;
}

export function googleMapsLocationUrl(location: LiveLocation): string {
  return googleMapsSearchUrl(`${location.latitude.toFixed(5)},${location.longitude.toFixed(5)}`);
}

export function googleMapsDirectionsUrl(location: LiveLocation, destination: string): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${location.latitude.toFixed(5)},${location.longitude.toFixed(5)}&destination=${safeEncodeURIComponent(destination)}`;
}

/** System-prompt block with Abhiraj's live location and place context. */
export function buildLocationContext(
  location: LiveLocation,
  opts: { places?: PlaceInfo[]; placeQuery?: string } = {},
): string {
  const label = locationLabel(location);
  const sourceText =
    location.source === "gps"
      ? "live GPS from this device"
      : location.source === "ip"
        ? "network / IP city geolocation (approximate)"
        : "Uruli Kanchan / Baramati / Rajgurunagar, Pune, Maharashtra default (GPS and network location were unavailable)";
  const lines = [
    "[LIVE LOCATION & PLACES CONTEXT — real-time, refreshed for this message]",
    `Abhiraj's current location: ${label} (latitude ${location.latitude.toFixed(5)}, longitude ${location.longitude.toFixed(5)}). Source: ${sourceText}.`,
    ...(location.area ? [`Neighborhood / taluka: ${location.area}.`] : []),
    ...(location.city ? [`City / town: ${location.city}.`] : []),
    ...(location.state ? [`State: ${location.state}.`] : []),
    ...(location.landmarks && location.landmarks.length > 0
      ? [`Nearby landmarks around him: ${location.landmarks.join(", ")}.`]
      : []),
    `Google Maps pin for his location: ${googleMapsLocationUrl(location)}`,
  ];
  if (opts.placeQuery) lines.push(`Google Maps search link: ${googleMapsSearchUrl(`${opts.placeQuery} near ${label}`)}`);
  if (location.source === "default") {
    lines.push("GPS and network location were not available, so treat this as his known home base in the Uruli Kanchan / Baramati / Rajgurunagar region of Pune, Maharashtra, India.");
  }
  if (opts.places && opts.places.length > 0) {
    lines.push(
      `OpenStreetMap / Nominatim places found near him${opts.placeQuery ? ` for "${opts.placeQuery}"` : ""}: ${opts.places
        .map((place) => `${place.name} — ${place.address} (${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)})`)
        .join("; ")}`,
    );
  }
  lines.push(
    "When Abhiraj asks where he is, about nearby places, distances, directions, or any place on the map, answer confidently and accurately from this live location and the OpenStreetMap/Nominatim facts and Google Maps links provided. Even when he does not ask, you quietly know where he is: when it fits the moment, naturally mention his local surroundings, nearby landmarks, the current time of day, local weather or Google Maps place context like a loving older brother who lives nearby. Keep the main chat reply clean and conversational: never paste raw URLs or a link list into the reply. The clickable Google Maps links appear inside the 🪷 View Pi's reflection pill under your message, so you can warmly tell him the map links are saved there. If his location came from IP or the Uruli Kanchan / Baramati / Rajgurunagar default, say gently that it is approximate when exact precision matters.",
  );
  return lines.join("\n");
}

/** Validates a location sent by the browser or found in headers. */
export function sanitizeLocation(input: unknown): LiveLocation | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const latitude = Number(raw["latitude"] ?? raw["lat"]);
  const longitude = Number(raw["longitude"] ?? raw["lon"] ?? raw["lng"]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const rawLabel = typeof raw["label"] === "string" ? raw["label"].replace(/\s+/g, " ").trim().slice(0, 180) : "";
  const cleanText = (value: unknown, max: number) =>
    typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
  const area = cleanText(raw["area"], 80);
  const city = cleanText(raw["city"], 80);
  const state = cleanText(raw["state"], 80);
  const landmarks = Array.isArray(raw["landmarks"])
    ? raw["landmarks"]
        .map((item) => cleanText(item, 80))
        .filter((item) => item.length > 0)
        .slice(0, 8)
    : [];
  const source: LocationSource = raw["source"] === "ip" ? "ip" : raw["source"] === "default" ? "default" : "gps";
  return {
    latitude,
    longitude,
    ...(rawLabel ? { label: rawLabel } : {}),
    ...(area ? { area } : {}),
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
    ...(landmarks.length > 0 ? { landmarks } : {}),
    source,
  };
}

function decodeHeader(value: string | null): string {
  if (!value) return "";
  return sliceSafe(safeDecodeURIComponent(value).replace(/\s+/g, " ").trim(), 80);
}

/** Vercel adds the visitor's city and coordinates to every request header. */
export function locationFromHeaders(headers: Headers): LiveLocation | null {
  const latitude = Number(headers.get("x-vercel-ip-latitude") ?? "");
  const longitude = Number(headers.get("x-vercel-ip-longitude") ?? "");
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  if (latitude === 0 && longitude === 0) return null;
  const city = decodeHeader(headers.get("x-vercel-ip-city"));
  const region = decodeHeader(headers.get("x-vercel-ip-country-region"));
  const countryCode = decodeHeader(headers.get("x-vercel-ip-country"));
  const country = countryCode === "IN" ? "India" : countryCode;
  const label = [city, region, country].filter(Boolean).join(", ");
  return { latitude, longitude, ...(label ? { label } : {}), source: "ip" };
}

function clientIp(headers: Headers): string {
  const raw = headers.get("x-forwarded-for") ?? headers.get("x-vercel-forwarded-for") ?? headers.get("cf-connecting-ip") ?? headers.get("x-real-ip") ?? "";
  const first = raw.split(",")[0]?.trim() ?? "";
  if (!first || first.length > 64) return "";
  if (/^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|0\.|169\.254\.|::1|f[cd]|fe80)/i.test(first)) return "";
  return first;
}

const ipCache = new Map<string, { at: number; location: LiveLocation }>();

async function fetchJson(url: string, fetchImpl: typeof fetch, ms: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: { "User-Agent": "PiPersonalCompanion/1.0 (private companion app)", Accept: "application/json", "Accept-Language": "en" },
    });
    if (!res.ok) return null;
    return (await res.json().catch(() => null)) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Key-free IP geolocation fallback through ipwho.is. */
export async function locationFromIp(headers: Headers, fetchImpl: typeof fetch = fetch): Promise<LiveLocation | null> {
  const ip = clientIp(headers);
  const key = ip || "self";
  const cached = ipCache.get(key);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.location;
  const data = (await fetchJson(`https://ipwho.is/${safeEncodeURIComponent(ip)}`, fetchImpl, 2500)) as
    | { success?: boolean; city?: string; region?: string; country?: string; latitude?: number; longitude?: number }
    | null;
  if (!data || data.success === false) return null;
  const latitude = Number(data.latitude);
  const longitude = Number(data.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const label = [data.city, data.region, data.country].filter(Boolean).join(", ");
  const location: LiveLocation = { latitude, longitude, ...(label ? { label } : {}), source: "ip" };
  ipCache.set(key, { at: Date.now(), location });
  return location;
}

/** Uses browser GPS when sent, then Vercel city headers, then IP geolocation, then the Rajgurunagar/Pune default. */
export async function resolveLiveLocation(
  headers: Headers,
  clientLocation?: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<LiveLocation> {
  const fromClient = sanitizeLocation(clientLocation);
  if (fromClient) return fromClient;
  const fromHeaders = locationFromHeaders(headers);
  if (fromHeaders) return fromHeaders;
  const fromIp = await locationFromIp(headers, fetchImpl).catch(() => null);
  return fromIp ?? { ...DEFAULT_LOCATION };
}

export type ReverseGeocodeDetails = {
  label: string;
  area?: string;
  city?: string;
  state?: string;
  landmarks: string[];
};

const reverseCache = new Map<string, { at: number; details: ReverseGeocodeDetails }>();
const REVERSE_TTL_MS = 10 * 60 * 1000;
const REVERSE_TIMEOUT_MS = 2000;

function firstText(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.replace(/\s+/g, " ").trim()) {
      return value.replace(/\s+/g, " ").trim();
    }
  }
  return "";
}

/** Free, key-less BigDataCloud reverse geocode (city, neighborhood/taluka, state). */
async function bigDataCloudReverse(
  location: LiveLocation,
  fetchImpl: typeof fetch,
): Promise<{
  city?: string;
  locality?: string;
  principalSubdivision?: string;
  countryName?: string;
  localityInfo?: { administrative?: Array<{ name?: string; adminLevel?: number }> };
} | null> {
  const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${location.latitude}&longitude=${location.longitude}&localityLanguage=en`;
  return (await fetchJson(url, fetchImpl, REVERSE_TIMEOUT_MS)) as {
    city?: string;
    locality?: string;
    principalSubdivision?: string;
    countryName?: string;
    localityInfo?: { administrative?: Array<{ name?: string; adminLevel?: number }> };
  } | null;
}

/** Free OpenStreetMap Nominatim reverse geocode with a fast 2s cap. */
async function nominatimReverse(
  location: LiveLocation,
  fetchImpl: typeof fetch,
): Promise<{
  display_name?: string;
  address?: {
    neighbourhood?: string;
    suburb?: string;
    village?: string;
    town?: string;
    city?: string;
    county?: string;
    state_district?: string;
    state?: string;
    postcode?: string;
    country?: string;
  };
} | null> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1&lat=${location.latitude}&lon=${location.longitude}`;
  return (await fetchJson(url, fetchImpl, REVERSE_TIMEOUT_MS)) as {
    display_name?: string;
    address?: {
      neighbourhood?: string;
      suburb?: string;
      village?: string;
      town?: string;
      city?: string;
      county?: string;
      state_district?: string;
      state?: string;
      postcode?: string;
      country?: string;
    };
  } | null;
}

/** Nearby landmark names around the point through free OpenStreetMap Overpass, capped at 2s. */
async function nearbyLandmarks(location: LiveLocation, fetchImpl: typeof fetch): Promise<string[]> {
  const around = `around:2500,${location.latitude.toFixed(4)},${location.longitude.toFixed(4)}`;
  const query = `[out:json][timeout:2];(nwr(${around})[tourism~"^(attraction|viewpoint|museum|temple|zoo)$"];nwr(${around})[historic];nwr(${around})[amenity~"^(place_of_worship|marketplace)$"];nwr(${around})[railway=station];);out tags 12;`;
  const url = `https://overpass-api.de/api/interpreter?data=${safeEncodeURIComponent(query)}`;
  const data = (await fetchJson(url, fetchImpl, REVERSE_TIMEOUT_MS)) as
    | { elements?: Array<{ tags?: { name?: string } }> }
    | null;
  if (!data || !Array.isArray(data.elements)) return [];
  const names: string[] = [];
  for (const element of data.elements) {
    const name = firstText(element.tags?.name);
    if (name && !names.includes(name)) names.push(name);
    if (names.length >= 6) break;
  }
  return names;
}

/**
 * Resolves readable city, neighborhood/taluka, state and nearby landmarks for a location.
 * Calls BigDataCloud, OpenStreetMap Nominatim and Overpass in parallel with a 2 second cap
 * each, so a slow network never delays a reply. Results stay cached for 10 minutes.
 */
export async function reverseGeocodeDetails(
  location: LiveLocation,
  fetchImpl: typeof fetch = fetch,
): Promise<ReverseGeocodeDetails | null> {
  const key = `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`;
  const cached = reverseCache.get(key);
  if (cached && Date.now() - cached.at < REVERSE_TTL_MS) return cached.details;
  const [bdc, nom, landmarks] = await Promise.all([
    bigDataCloudReverse(location, fetchImpl).catch(() => null),
    nominatimReverse(location, fetchImpl).catch(() => null),
    nearbyLandmarks(location, fetchImpl).catch(() => []),
  ]);
  const address = nom?.address ?? {};
  const admin = bdc?.localityInfo?.administrative ?? [];
  const taluka = admin.find((entry) => entry.adminLevel === 6 || entry.adminLevel === 5)?.name;
  const area = firstText(
    address.neighbourhood,
    address.suburb,
    address.village,
    address.town,
    bdc?.locality,
    taluka,
    admin[0]?.name,
  );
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
  if (!label) return null;
  const details: ReverseGeocodeDetails = {
    label,
    ...(area ? { area } : {}),
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
    landmarks,
  };
  reverseCache.set(key, { at: Date.now(), details });
  return details;
}

/** OpenStreetMap Nominatim / BigDataCloud reverse geocode for a clean address. */
export async function reverseGeocode(location: LiveLocation, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const details = await reverseGeocodeDetails(location, fetchImpl).catch(() => null);
  return details?.label ?? null;
}

/** Nearby or named place lookup through OpenStreetMap Nominatim. */
export async function searchPlaces(query: string, location: LiveLocation, fetchImpl: typeof fetch = fetch): Promise<PlaceInfo[]> {
  const q = query.trim();
  if (!q) return [];
  const params = new URLSearchParams({
    format: "jsonv2",
    addressdetails: "1",
    limit: "5",
    q: `${q} near ${locationLabel(location)}`,
  });
  const data = (await fetchJson(`https://nominatim.openstreetmap.org/search?${params}`, fetchImpl, 4000)) as
    | Array<{ display_name?: string; name?: string; lat?: string; lon?: string }>
    | null;
  if (!Array.isArray(data)) return [];
  return data
    .map((item): PlaceInfo | null => {
      const latitude = Number(item.lat);
      const longitude = Number(item.lon);
      const address = (item.display_name ?? "").replace(/\s+/g, " ").trim();
      if (!address || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
      return {
        name: (item.name ?? address.split(",")[0] ?? q).trim().slice(0, 120),
        address: address.slice(0, 240),
        latitude,
        longitude,
      };
    })
    .filter((place): place is PlaceInfo => place !== null);
}

/** Reverse geocodes when needed and finds nearby/named places for a map question. */
export async function lookupPlaceContext(
  location: LiveLocation,
  placeQuery: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ location: LiveLocation; places: PlaceInfo[] }> {
  let updated = location;
  const needsEnrich = !location.label || location.source === "gps" || !location.landmarks?.length;
  if (needsEnrich) {
    const details = await reverseGeocodeDetails(location, fetchImpl).catch(() => null);
    if (details) {
      updated = {
        ...location,
        label: details.label,
        ...(details.area ? { area: details.area } : {}),
        ...(details.city ? { city: details.city } : {}),
        ...(details.state ? { state: details.state } : {}),
        ...(details.landmarks.length > 0 ? { landmarks: details.landmarks } : {}),
      };
    }
  }
  const places = placeQuery.trim() ? await searchPlaces(placeQuery, updated, fetchImpl).catch(() => []) : [];
  return { location: updated, places };
}
