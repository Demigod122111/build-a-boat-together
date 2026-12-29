import type { InventoryItemId } from "./inventory";
import type { IslandLocationId } from "./island-locations";

export interface WeightedLoot {
  itemId: InventoryItemId;
  weight: number;
}

export const LOCATION_SEARCH_LOOT = {
  "northwestern-lookout": [
    { itemId: "stone", weight: 3 },
    { itemId: "shell", weight: 2 },
    { itemId: "driftwood", weight: 1 },
    { itemId: "compass", weight: 0.08 },
  ],
  "fern-ridge": [
    { itemId: "stick", weight: 4 },
    { itemId: "vine", weight: 3 },
    { itemId: "stone", weight: 1 },
    { itemId: "bamboo", weight: 1 },
  ],
  "cloud-canopy": [
    { itemId: "stick", weight: 3 },
    { itemId: "vine", weight: 2 },
    { itemId: "coconut", weight: 1 },
    { itemId: "palm_frond", weight: 1 },
  ],
  "eagle-crag": [
    { itemId: "stone", weight: 5 },
    { itemId: "shell", weight: 2 },
    { itemId: "tideglass", weight: 0.2 },
    { itemId: "scrap_metal", weight: 0.1 },
  ],
  "misty-ridge": [
    { itemId: "vine", weight: 4 },
    { itemId: "stick", weight: 2 },
    { itemId: "stone", weight: 1 },
  ],
  westwood: [
    { itemId: "stick", weight: 5 },
    { itemId: "vine", weight: 3 },
    { itemId: "palm_wood", weight: 2 },
    { itemId: "resin", weight: 1 },
  ],
  "palm-grove": [
    { itemId: "coconut", weight: 4 },
    { itemId: "vine", weight: 2 },
    { itemId: "stick", weight: 1 },
    { itemId: "palm_frond", weight: 2 },
  ],
  "orchid-meadow": [
    { itemId: "vine", weight: 4 },
    { itemId: "stick", weight: 2 },
    { itemId: "resin", weight: 0.5 },
  ],
  "highland-lookout": [
    { itemId: "stone", weight: 5 },
    { itemId: "stick", weight: 1 },
    { itemId: "tideglass", weight: 0.15 },
    { itemId: "compass", weight: 0.1 },
  ],
  "sunstone-arch": [
    { itemId: "stone", weight: 5 },
    { itemId: "tideglass", weight: 0.35 },
    { itemId: "scrap_metal", weight: 0.1 },
  ],
  "eastern-grove": [
    { itemId: "vine", weight: 3 },
    { itemId: "stick", weight: 2 },
    { itemId: "coconut", weight: 2 },
    { itemId: "bamboo", weight: 1 },
  ],
  "western-tidepool": [
    { itemId: "shell", weight: 5 },
    { itemId: "fish", weight: 1 },
    { itemId: "driftwood", weight: 1 },
    { itemId: "sailcloth", weight: 0.2 },
  ],
  "river-crossing": [
    { itemId: "fish", weight: 3 },
    { itemId: "stone", weight: 3 },
    { itemId: "vine", weight: 1 },
  ],
  "freshwater-spring": [
    { itemId: "fish", weight: 4 },
    { itemId: "vine", weight: 1 },
    { itemId: "stone", weight: 1 },
  ],
  "jungle-clearing": [
    { itemId: "vine", weight: 4 },
    { itemId: "stick", weight: 3 },
    { itemId: "coconut", weight: 1 },
    { itemId: "bamboo", weight: 1 },
    { itemId: "resin", weight: 0.5 },
  ],
  "basalt-garden": [
    { itemId: "stone", weight: 6 },
    { itemId: "tideglass", weight: 0.5 },
  ],
  "tide-caves": [
    { itemId: "stone", weight: 4 },
    { itemId: "shell", weight: 2 },
    { itemId: "tideglass", weight: 1 },
    { itemId: "stormheart", weight: 0.08 },
    { itemId: "scrap_metal", weight: 0.3 },
    { itemId: "propeller", weight: 0.03 },
  ],
  "wreck-shore": [
    { itemId: "shell", weight: 4 },
    { itemId: "driftwood", weight: 4 },
    { itemId: "coconut", weight: 1 },
    { itemId: "plank", weight: 0.8 },
    { itemId: "sailcloth", weight: 0.5 },
    { itemId: "scrap_metal", weight: 0.3 },
    { itemId: "tar", weight: 0.2 },
    { itemId: "rudder", weight: 0.08 },
    { itemId: "keel", weight: 0.04 },
    { itemId: "motor", weight: 0.01 },
  ],
  "driftwood-cove": [
    { itemId: "driftwood", weight: 5 },
    { itemId: "shell", weight: 2 },
    { itemId: "coconut", weight: 1 },
    { itemId: "palm_wood", weight: 2 },
    { itemId: "plank", weight: 0.6 },
  ],
  "waterfall-foot": [
    { itemId: "fish", weight: 3 },
    { itemId: "vine", weight: 2 },
    { itemId: "stick", weight: 1 },
    { itemId: "stone", weight: 1 },
    { itemId: "bamboo", weight: 0.8 },
  ],
  shellstrand: [
    { itemId: "shell", weight: 6 },
    { itemId: "driftwood", weight: 2 },
    { itemId: "coconut", weight: 1 },
  ],
  "southern-cove": [
    { itemId: "shell", weight: 3 },
    { itemId: "driftwood", weight: 2 },
    { itemId: "fish", weight: 1 },
    { itemId: "coconut", weight: 1 },
    { itemId: "oar", weight: 0.25 },
    { itemId: "sailcloth", weight: 0.1 },
  ],
  "southwest-cliffs": [
    { itemId: "stone", weight: 4 },
    { itemId: "shell", weight: 2 },
    { itemId: "driftwood", weight: 1 },
    { itemId: "scrap_metal", weight: 0.1 },
  ],
  "southern-lagoon": [
    { itemId: "fish", weight: 4 },
    { itemId: "vine", weight: 1 },
    { itemId: "coconut", weight: 1 },
  ],
  "southeast-bluffs": [
    { itemId: "stone", weight: 4 },
    { itemId: "shell", weight: 1 },
    { itemId: "tideglass", weight: 0.15 },
    { itemId: "compass", weight: 0.08 },
  ],
} satisfies Record<IslandLocationId, readonly WeightedLoot[]>;

export const FISHING_LOOT = [
  { itemId: "fish", weight: 8 },
  { itemId: "shell", weight: 2 },
  { itemId: "driftwood", weight: 1 },
  { itemId: "tideglass", weight: 0.15 },
] as const satisfies readonly WeightedLoot[];
