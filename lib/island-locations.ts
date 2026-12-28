export const ISLAND_AREA_SCALE = 10;
export const ISLAND_WORLD_SCALE = Math.sqrt(ISLAND_AREA_SCALE);

const MAX_TRAVEL_DISTANCE = 330;

export type IslandLocationFeature =
  | "forest"
  | "freshwater"
  | "rocky"
  | "shore"
  | "water"
  | "cave";

interface IslandLocationDefinition {
  id: string;
  name: string;
  description: string;
  features: readonly IslandLocationFeature[];
  x: number;
  y: number;
}

export const ISLAND_LOCATIONS = [
  {
    id: "northwestern-lookout",
    name: "Northwestern Lookout",
    description: "A high ledge facing the open ocean.",
    features: ["rocky", "shore"],
    x: 600,
    y: 500,
  },
  {
    id: "fern-ridge",
    name: "Fern Ridge",
    description: "A green ridge covered in soft ferns.",
    features: ["forest", "rocky"],
    x: 900,
    y: 500,
  },
  {
    id: "cloud-canopy",
    name: "Cloud Canopy",
    description: "A quiet rise beneath the tallest trees.",
    features: ["forest"],
    x: 1200,
    y: 500,
  },
  {
    id: "eagle-crag",
    name: "Eagle Crag",
    description: "A rugged lookout above the northern cliffs.",
    features: ["rocky", "shore"],
    x: 1500,
    y: 500,
  },
  {
    id: "misty-ridge",
    name: "Misty Ridge",
    description: "A cool highland trail often wrapped in mist.",
    features: ["forest", "rocky"],
    x: 1800,
    y: 500,
  },
  {
    id: "westwood",
    name: "Westwood",
    description: "A dense stand of old island trees.",
    features: ["forest"],
    x: 450,
    y: 730,
  },
  {
    id: "palm-grove",
    name: "Palm Grove",
    description: "A sheltered grove thick with palms and vines.",
    features: ["forest"],
    x: 750,
    y: 730,
  },
  {
    id: "orchid-meadow",
    name: "Orchid Meadow",
    description: "A bright clearing dotted with wild island flowers.",
    features: ["forest"],
    x: 1050,
    y: 730,
  },
  {
    id: "highland-lookout",
    name: "Highland Lookout",
    description: "A rocky rise with a view across the island.",
    features: ["rocky"],
    x: 1350,
    y: 730,
  },
  {
    id: "sunstone-arch",
    name: "Sunstone Arch",
    description: "A natural stone arch warmed by the afternoon sun.",
    features: ["rocky"],
    x: 1650,
    y: 730,
  },
  {
    id: "eastern-grove",
    name: "Eastern Grove",
    description: "A leafy grove near the island's eastern shore.",
    features: ["forest"],
    x: 1950,
    y: 730,
  },
  {
    id: "western-tidepool",
    name: "Western Tidepool",
    description: "Shallow pools left behind by the receding tide.",
    features: ["shore", "water"],
    x: 450,
    y: 960,
  },
  {
    id: "river-crossing",
    name: "River Crossing",
    description: "A rocky ford across a cool freshwater stream.",
    features: ["freshwater", "rocky"],
    x: 750,
    y: 960,
  },
  {
    id: "freshwater-spring",
    name: "Freshwater Spring",
    description: "A clear spring tucked among the island's low hills.",
    features: ["freshwater"],
    x: 1050,
    y: 960,
  },
  {
    id: "jungle-clearing",
    name: "Jungle Clearing",
    description: "A sunlit break in the thick central jungle.",
    features: ["forest"],
    x: 1350,
    y: 960,
  },
  {
    id: "basalt-garden",
    name: "Basalt Garden",
    description: "Dark volcanic stones scattered through the brush.",
    features: ["rocky"],
    x: 1650,
    y: 960,
  },
  {
    id: "tide-caves",
    name: "Tide Caves",
    description: "Sea caves carved into the island's eastern shore.",
    features: ["cave", "shore", "water"],
    x: 1950,
    y: 960,
  },
  {
    id: "wreck-shore",
    name: "Wreck Shore",
    description: "The beach where the crew washed ashore.",
    features: ["shore"],
    x: 600,
    y: 1190,
  },
  {
    id: "driftwood-cove",
    name: "Driftwood Cove",
    description: "A calm inlet where the current gathers driftwood.",
    features: ["shore", "water"],
    x: 900,
    y: 1190,
  },
  {
    id: "waterfall-foot",
    name: "Waterfall Foot",
    description: "A cool pool at the base of a forest waterfall.",
    features: ["forest", "freshwater"],
    x: 1200,
    y: 1190,
  },
  {
    id: "shellstrand",
    name: "Shellstrand",
    description: "A pale stretch of sand scattered with sea shells.",
    features: ["shore", "water"],
    x: 1500,
    y: 1190,
  },
  {
    id: "southern-cove",
    name: "Southern Cove",
    description: "A sheltered curve of coast below the jungle.",
    features: ["shore", "water"],
    x: 1800,
    y: 1190,
  },
  {
    id: "southwest-cliffs",
    name: "Southwest Cliffs",
    description: "A steep coastal path above the southern surf.",
    features: ["rocky", "shore"],
    x: 900,
    y: 1320,
  },
  {
    id: "southern-lagoon",
    name: "Southern Lagoon",
    description: "A still lagoon ringed by pale sand.",
    features: ["freshwater", "shore", "water"],
    x: 1200,
    y: 1320,
  },
  {
    id: "southeast-bluffs",
    name: "Southeast Bluffs",
    description: "Low bluffs overlooking the open water.",
    features: ["rocky", "shore"],
    x: 1500,
    y: 1320,
  },
] as const satisfies readonly IslandLocationDefinition[];

export type IslandLocation = (typeof ISLAND_LOCATIONS)[number];
export type IslandLocationId = IslandLocation["id"];

export interface IslandTravelTransition {
  clientId: string;
  fromLocationId: IslandLocationId;
  toLocationId: IslandLocationId;
  startedAt: number;
}

export const DEFAULT_ISLAND_LOCATION_ID: IslandLocationId = "wreck-shore";

export function getIslandLocation(
  locationId: IslandLocationId,
): IslandLocation {
  const location = ISLAND_LOCATIONS.find((entry) => entry.id === locationId);
  if (!location) {
    throw new RangeError("Choose a valid island location.");
  }
  return location;
}

export function getNearbyIslandLocations(
  locationId: IslandLocationId,
): IslandLocation[] {
  return ISLAND_LOCATIONS.filter(
    (location) =>
      location.id === locationId ||
      areIslandLocationsAdjacent(locationId, location.id),
  );
}

export function areIslandLocationsAdjacent(
  firstId: IslandLocationId,
  secondId: IslandLocationId,
): boolean {
  if (firstId === secondId) {
    return false;
  }

  const first = getIslandLocation(firstId);
  const second = getIslandLocation(secondId);
  return (
    Math.hypot(first.x - second.x, first.y - second.y) <=
    MAX_TRAVEL_DISTANCE
  );
}

export function isIslandLocationId(
  value: unknown,
): value is IslandLocationId {
  return (
    typeof value === "string" &&
    ISLAND_LOCATIONS.some((location) => location.id === value)
  );
}
