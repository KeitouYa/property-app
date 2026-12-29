/**
 * Every alias, known value and limit used for cleaning. Change them here.
 * docs/RULES.md explains what happens when a value breaks a rule.
 */

export const LIMITS = {
  beds: { min: 0, max: 20 },
  baths: { min: 0, max: 20 },
  list_price: { min: 10_000, max: 5_000_000 },
  sqft: { min: 300, max: 10_000 },
  /** The latest year is the import year plus yearsAhead, for houses still being built. */
  year_built: { min: 1700, yearsAhead: 1 },
  /** List price divided by ARV. */
  priceToArv: { min: 0.2, max: 1.5 },
};

/** How many clear dates must agree before unclear ones follow the same pattern. */
export const MIN_CLEAR_DATES = 5;

/** Text that means "no value". Compared in lowercase. */
export const BLANK_WORDS = ["", "-", "n/a", "na", "none", "null", "unknown", "tbd"];

/** Known cities by state, each with the other spellings we accept (lowercase, no periods). */
export const CITIES: Record<string, Record<string, string[]>> = {
  GA: { Atlanta: [] },
  IN: { Indianapolis: [] },
  MO: { "Kansas City": ["kansas cty"] },
  TN: { Memphis: [] },
  TX: { Dallas: [], "Fort Worth": ["ft worth"], Houston: [] },
};

/** Known values, each with the other names we accept (lowercase, spaces instead of underscores). */
export const KNOWN_VALUES: Record<"property_type" | "status" | "source", Record<string, string[]>> = {
  property_type: { "Single Family": [], Duplex: [], Townhouse: [] },
  status: { New: [], Active: [], Pending: [] },
  source: {
    county_records: [],
    "Partner Feed": [],
    "agent spreadsheet": [],
    "Agent Listing": [],
    LEGACY: ["legacy system"],
    "manual entry": [],
  },
};

/** If a file doesn't have one of these columns, that is reported once, not on every row. */
export const OPTIONAL_COLUMNS = ["listed_date"];

/** Written after a number, such as "2,630 sqft". Compared in lowercase. */
export const SQFT_UNITS = ["sqft", "sq ft", "sf"];

export const UNIT_WORDS = ["unit", "apt", "apartment", "suite", "ste"];

export const DIRECTIONS: Record<string, string> = {
  north: "N", south: "S", east: "E", west: "W",
  northeast: "NE", northwest: "NW", southeast: "SE", southwest: "SW",
};

export const STREET_WORDS: Record<string, string> = {
  avenue: "Ave", av: "Ave", boulevard: "Blvd", circle: "Cir", court: "Ct", cove: "Cv",
  drive: "Dr", highway: "Hwy", lane: "Ln", parkway: "Pkwy", place: "Pl", plaza: "Plz",
  road: "Rd", square: "Sq", street: "St", terrace: "Ter", trail: "Trl",
};

/** State names and the first 3 digits of their ZIPs. */
export const STATES: Record<string, { name: string; zips: string }> = {
  AL: { name: "Alabama", zips: "350-369" },
  AK: { name: "Alaska", zips: "995-999" },
  AZ: { name: "Arizona", zips: "850-865" },
  AR: { name: "Arkansas", zips: "716-729 755" },
  CA: { name: "California", zips: "900-961" },
  CO: { name: "Colorado", zips: "800-816" },
  CT: { name: "Connecticut", zips: "060-069" },
  DE: { name: "Delaware", zips: "197-199" },
  DC: { name: "District of Columbia", zips: "200-205 569" },
  FL: { name: "Florida", zips: "320-349" },
  GA: { name: "Georgia", zips: "300-319 398-399" },
  HI: { name: "Hawaii", zips: "967-968" },
  ID: { name: "Idaho", zips: "832-838" },
  IL: { name: "Illinois", zips: "600-629" },
  IN: { name: "Indiana", zips: "460-479" },
  IA: { name: "Iowa", zips: "500-528" },
  KS: { name: "Kansas", zips: "660-679" },
  KY: { name: "Kentucky", zips: "400-427" },
  LA: { name: "Louisiana", zips: "700-714" },
  ME: { name: "Maine", zips: "039-049" },
  MD: { name: "Maryland", zips: "205-219" },
  MA: { name: "Massachusetts", zips: "010-027 055" },
  MI: { name: "Michigan", zips: "480-499" },
  MN: { name: "Minnesota", zips: "550-567" },
  MS: { name: "Mississippi", zips: "386-397" },
  MO: { name: "Missouri", zips: "630-658" },
  MT: { name: "Montana", zips: "590-599" },
  NE: { name: "Nebraska", zips: "680-693" },
  NV: { name: "Nevada", zips: "889-898" },
  NH: { name: "New Hampshire", zips: "030-038" },
  NJ: { name: "New Jersey", zips: "070-089" },
  NM: { name: "New Mexico", zips: "870-884" },
  NY: { name: "New York", zips: "005 063 100-149" },
  NC: { name: "North Carolina", zips: "270-289" },
  ND: { name: "North Dakota", zips: "580-588" },
  OH: { name: "Ohio", zips: "430-459" },
  OK: { name: "Oklahoma", zips: "730-749" },
  OR: { name: "Oregon", zips: "970-979" },
  PA: { name: "Pennsylvania", zips: "150-196" },
  RI: { name: "Rhode Island", zips: "028-029" },
  SC: { name: "South Carolina", zips: "290-299" },
  SD: { name: "South Dakota", zips: "570-577" },
  TN: { name: "Tennessee", zips: "370-385" },
  TX: { name: "Texas", zips: "733 739 750-799 885" },
  UT: { name: "Utah", zips: "840-847" },
  VT: { name: "Vermont", zips: "050-059" },
  VA: { name: "Virginia", zips: "201 205 220-246" },
  WA: { name: "Washington", zips: "980-994" },
  WV: { name: "West Virginia", zips: "247-268" },
  WI: { name: "Wisconsin", zips: "530-549" },
  WY: { name: "Wyoming", zips: "820-831 834" },
};
