// Cities Attio lists without coordinates (or under another name), keyed by lower-case name.
// Attio's own coordinates are used for every other city; see attioInvestors.ts.
export const CITY_ALIASES: Record<string, string> = {
  "greater los angeles": "Los Angeles", "los angeles metropolitan area": "Los Angeles", "century city": "Los Angeles",
  "new york city": "New York", "new york city metropolitan area": "New York", "greater new york city area": "New York", manhattan: "New York",
  "san fransico": "San Francisco", "san francisco bay area": "San Francisco", "city of baltimore": "Baltimore",
  "abu dhabi emirate": "Abu Dhabi", "zã¼rich": "Zurich", zürich: "Zurich", "city of london": "London", "greater london": "London",
};
export const CITY_COORDS: Record<string, [lat: number, lng: number, country: string]> = {
  "new york": [40.71, -74.01, "US"], "los angeles": [34.05, -118.24, "US"], "san francisco": [37.77, -122.42, "US"],
  "salt lake city": [40.76, -111.89, "US"], berkeley: [37.87, -122.27, "US"], baltimore: [39.29, -76.61, "US"],
  "wesley chapel": [28.24, -82.33, "US"], "simi valley": [34.27, -118.78, "US"], monterey: [36.6, -121.89, "US"],
  flushing: [40.77, -73.82, "US"], "new rochelle": [40.91, -73.78, "US"], "manhattan beach": [33.88, -118.41, "US"],
  "rocky mount": [35.94, -77.79, "US"], "brownstown twp": [42.12, -83.26, "US"], belleville: [38.52, -89.98, "US"],
  okatie: [32.31, -80.93, "US"], pocasset: [41.69, -70.62, "US"], tukwila: [47.47, -122.26, "US"], pocatello: [42.87, -112.45, "US"],
  "san marino": [34.12, -118.11, "US"], millbrae: [37.6, -122.39, "US"], carlsbad: [33.16, -117.35, "US"],
  "capistrano beach": [33.46, -117.67, "US"], "seal beach": [33.74, -118.1, "US"], davie: [26.08, -80.25, "US"],
  litchfield: [44.15, -69.95, "US"], marlboro: [40.32, -74.25, "US"], allentown: [40.6, -75.47, "US"], "west jordan": [40.61, -111.94, "US"],
  zurich: [47.37, 8.54, "CH"], "abu dhabi": [24.45, 54.38, "AE"], "mexico city": [19.43, -99.13, "MX"], toronto: [43.65, -79.38, "CA"],
  singapore: [1.35, 103.82, "SG"], monaco: [43.74, 7.42, "MC"], "hong kong": [22.32, 114.17, "HK"], london: [51.51, -0.13, "GB"],
};
// Countries that are one city, so a country alone is enough to place someone.
export const CITY_STATES: Record<string, string> = { SG: "Singapore", HK: "Hong Kong", MC: "Monaco" };
// Same, for city names that exist in several states or that need one: "city|region|country".
export const PLACE_COORDS: Record<string, [lat: number, lng: number]> = {
  "vernon|california|US": [34, -118.23], "encino|california|US": [34.16, -118.5], "van nuys|california|US": [34.19, -118.45],
  "la jolla|california|US": [32.83, -117.27], "walnut|california|US": [34.02, -117.87], "laguna beach|california|US": [33.54, -117.78],
  "redmond|washington|US": [47.67, -122.12], "desoto|texas|US": [32.59, -96.86], "tyler|texas|US": [32.35, -95.3],
  "boynton beach|florida|US": [26.53, -80.07], "saint cloud|florida|US": [28.25, -81.28], "cocoa beach|florida|US": [28.32, -80.61],
  "mount airy|maryland|US": [39.38, -77.15], "severn|maryland|US": [39.14, -76.7], "chesapeake|virginia|US": [36.77, -76.29],
  "brooklyn|new york|US": [40.68, -73.94], "mount carmel|pennsylvania|US": [40.8, -76.41], "lawrence|kansas|US": [38.97, -95.24],
  "rio de janeiro||BR": [-22.91, -43.17], "dubai||AE": [25.2, 55.27], "montreal||CA": [45.5, -73.57],
  "austin|texas|US": [30.27, -97.74], "dallas|texas|US": [32.78, -96.8],
};
export const STATE_NAMES: Record<string, string> = {
  CA: "California", CO: "Colorado", CT: "Connecticut", FL: "Florida", GA: "Georgia", IL: "Illinois", MA: "Massachusetts",
  NJ: "New Jersey", NY: "New York", PA: "Pennsylvania", TX: "Texas", UT: "Utah", VA: "Virginia", WA: "Washington",
};
// Cities looked for in Attio notes ("a Dallas investment firm"): name -> [region, country]
export const NOTE_CITIES: Record<string, [region: string | null, country: string]> = {
  Singapore: [null, "SG"], "Hong Kong": [null, "HK"], Monaco: [null, "MC"], London: [null, "GB"], Dubai: [null, "AE"],
  "Abu Dhabi": [null, "AE"], Montreal: [null, "CA"], Toronto: [null, "CA"], Zurich: [null, "CH"], "New York": ["New York", "US"],
  "Los Angeles": ["California", "US"], "San Francisco": ["California", "US"], Austin: ["Texas", "US"], Dallas: ["Texas", "US"],
};
