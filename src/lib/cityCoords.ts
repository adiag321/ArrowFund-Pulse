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
  singapore: [1.35, 103.82, "SG"], "hong kong": [22.32, 114.17, "HK"], london: [51.51, -0.13, "GB"],
};
// Countries that are one city, so a country alone is enough to place someone.
export const CITY_STATES: Record<string, string> = { SG: "Singapore", HK: "Hong Kong" };
