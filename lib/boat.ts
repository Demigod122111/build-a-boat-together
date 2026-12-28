import {
  addInventoryItems,
  countInventoryItem,
  type InventoryRecipeIngredient,
  type PlayerInventory,
} from "./inventory";

export const BOAT_COMPONENT_CATEGORIES = [
  "hull",
  "steering",
  "propulsion",
  "safety",
] as const;

export type BoatComponentCategory =
  (typeof BOAT_COMPONENT_CATEGORIES)[number];

export interface BoatComponentRecipe {
  name: string;
  category: BoatComponentCategory;
  description: string;
  quality: number;
  ingredients: readonly InventoryRecipeIngredient[];
}

export const BOAT_COMPONENT_RECIPES = {
  log_raft: {
    name: "Lash a log raft",
    category: "hull",
    description: "A quick, buoyant frame lashed together from shore timber.",
    quality: 15,
    ingredients: [
      { itemId: "driftwood", quantity: 3 },
      { itemId: "rope", quantity: 1 },
    ],
  },
  plank_hull: {
    name: "Fit a plank hull",
    category: "hull",
    description: "A tighter, more dependable hull sealed with tree resin.",
    quality: 60,
    ingredients: [
      { itemId: "plank", quantity: 3 },
      { itemId: "resin", quantity: 1 },
    ],
  },
  keel_hull: {
    name: "Brace the keel",
    category: "hull",
    description: "A shaped keel steadies a hull of cut planks.",
    quality: 80,
    ingredients: [
      { itemId: "keel", quantity: 1 },
      { itemId: "plank", quantity: 2 },
      { itemId: "rope", quantity: 1 },
      { itemId: "tar", quantity: 1 },
    ],
  },
  reinforced_hull: {
    name: "Reinforce the keel",
    category: "hull",
    description: "A braced keel and sealed planks make a sturdy hull.",
    quality: 100,
    ingredients: [
      { itemId: "plank", quantity: 4 },
      { itemId: "keel", quantity: 1 },
      { itemId: "scrap_metal", quantity: 2 },
      { itemId: "tar", quantity: 1 },
    ],
  },
  paddle_steering: {
    name: "Lash on a tiller",
    category: "steering",
    description: "A simple hand tiller gives the crew basic control.",
    quality: 15,
    ingredients: [
      { itemId: "stick", quantity: 2 },
      { itemId: "vine", quantity: 1 },
    ],
  },
  rudder_steering: {
    name: "Fit a rudder",
    category: "steering",
    description: "A shaped rudder helps keep the boat on course.",
    quality: 65,
    ingredients: [
      { itemId: "rudder", quantity: 1 },
      { itemId: "rope", quantity: 1 },
    ],
  },
  braced_rudder: {
    name: "Brace the rudder",
    category: "steering",
    description: "A keel brace keeps the rudder firm in rough water.",
    quality: 85,
    ingredients: [
      { itemId: "rudder", quantity: 1 },
      { itemId: "keel", quantity: 1 },
      { itemId: "rope", quantity: 2 },
      { itemId: "resin", quantity: 1 },
    ],
  },
  compass_steering: {
    name: "Add compass bearings",
    category: "steering",
    description: "A working compass makes the rudder more useful offshore.",
    quality: 100,
    ingredients: [
      { itemId: "rudder", quantity: 1 },
      { itemId: "compass", quantity: 1 },
    ],
  },
  oar_propulsion: {
    name: "Rig a pair of oars",
    category: "propulsion",
    description: "A pair of oars can move the crew in calm water.",
    quality: 15,
    ingredients: [
      { itemId: "oar", quantity: 1 },
      { itemId: "stick", quantity: 1 },
    ],
  },
  twin_oar_propulsion: {
    name: "Fit twin oars",
    category: "propulsion",
    description: "A balanced pair gives the crew more drive.",
    quality: 45,
    ingredients: [
      { itemId: "oar", quantity: 2 },
      { itemId: "rope", quantity: 1 },
      { itemId: "plank", quantity: 1 },
    ],
  },
  patched_sail: {
    name: "Raise a patchwork sail",
    category: "propulsion",
    description: "A patched sail catches the trade wind when it cooperates.",
    quality: 65,
    ingredients: [
      { itemId: "sail", quantity: 1 },
      { itemId: "mast", quantity: 1 },
      { itemId: "rope", quantity: 1 },
    ],
  },
  reefed_sail: {
    name: "Rig a reefed sail",
    category: "propulsion",
    description: "Reinforced rigging helps the sail hold through strong gusts.",
    quality: 85,
    ingredients: [
      { itemId: "sail", quantity: 1 },
      { itemId: "mast", quantity: 1 },
      { itemId: "rope", quantity: 2 },
      { itemId: "resin", quantity: 1 },
    ],
  },
  motor_propulsion: {
    name: "Mount the outboard",
    category: "propulsion",
    description: "A salvaged motor and propeller provide powerful drive.",
    quality: 100,
    ingredients: [
      { itemId: "motor", quantity: 1 },
      { itemId: "propeller", quantity: 1 },
      { itemId: "scrap_metal", quantity: 1 },
    ],
  },
  lifeline_safety: {
    name: "Rig safety lifelines",
    category: "safety",
    description: "Lifelines help keep the crew aboard in rough water.",
    quality: 35,
    ingredients: [
      { itemId: "rope", quantity: 2 },
      { itemId: "sailcloth", quantity: 1 },
      { itemId: "shell_charm", quantity: 1 },
    ],
  },
  outrigger_safety: {
    name: "Fit outriggers",
    category: "safety",
    description: "Wide outriggers steady the boat against heavy swells.",
    quality: 65,
    ingredients: [
      { itemId: "plank", quantity: 2 },
      { itemId: "keel", quantity: 1 },
      { itemId: "rope", quantity: 2 },
      { itemId: "resin", quantity: 1 },
    ],
  },
  storm_bracing: {
    name: "Add storm bracing",
    category: "safety",
    description: "Braced lifelines and flotation keep the crew steady.",
    quality: 100,
    ingredients: [
      { itemId: "keel", quantity: 2 },
      { itemId: "tar", quantity: 2 },
      { itemId: "compass", quantity: 1 },
      { itemId: "shell_charm", quantity: 1 },
    ],
  },
} as const satisfies Record<string, BoatComponentRecipe>;

export type BoatComponentRecipeId = keyof typeof BOAT_COMPONENT_RECIPES;

export interface InstalledBoatComponent {
  recipeId: BoatComponentRecipeId;
  installedBy: string;
}

export interface BoatState {
  revision: number;
  components: Partial<
    Record<BoatComponentCategory, InstalledBoatComponent>
  >;
}

export interface BoatAssessment {
  seaworthiness: number;
  escapeChance: number;
  completedCategories: number;
}

export function createInitialBoatState(): BoatState {
  return { revision: 0, components: {} };
}

export function isBoatComponentCategory(
  value: unknown,
): value is BoatComponentCategory {
  return (
    typeof value === "string" &&
    BOAT_COMPONENT_CATEGORIES.some((category) => category === value)
  );
}

export function isBoatComponentRecipeId(
  value: unknown,
): value is BoatComponentRecipeId {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(BOAT_COMPONENT_RECIPES, value)
  );
}

export function isBoatState(value: unknown): value is BoatState {
  if (
    typeof value !== "object" ||
    value === null ||
    !("revision" in value) ||
    typeof value.revision !== "number" ||
    !Number.isInteger(value.revision) ||
    value.revision < 0 ||
    !("components" in value) ||
    !isRecord(value.components)
  ) {
    return false;
  }

  const components = value.components;
  return Object.entries(components).every(([category, component]) => {
    if (!isBoatComponentCategory(category)) {
      return false;
    }

    if (
      !isRecord(component) ||
      !("recipeId" in component) ||
      !isBoatComponentRecipeId(component.recipeId) ||
      BOAT_COMPONENT_RECIPES[component.recipeId].category !== category ||
      !("installedBy" in component) ||
      typeof component.installedBy !== "string" ||
      component.installedBy.length === 0
    ) {
      return false;
    }
    return Array.from(component.installedBy).length <= 20;
  });
}

export function calculateBoatAssessment(boat: BoatState): BoatAssessment {
  const coreCategories = ["hull", "steering", "propulsion"] as const;
  const coreQuality = coreCategories.reduce(
    (total, category) =>
      total +
      (boat.components[category]
        ? BOAT_COMPONENT_RECIPES[boat.components[category].recipeId].quality
        : 0),
    0,
  );
  const safetyQuality = boat.components.safety
    ? BOAT_COMPONENT_RECIPES[boat.components.safety.recipeId].quality
    : 0;
  const safetyBonus = Math.round(safetyQuality * 0.15);
  const seaworthiness = Math.min(
    100,
    Math.round(coreQuality / coreCategories.length) + safetyBonus,
  );
  const escapeChance = Math.max(
    15,
    Math.min(
      95,
      Math.round(15 + ((seaworthiness - 15) * 80) / 85),
    ),
  );

  return {
    seaworthiness,
    escapeChance,
    completedCategories: BOAT_COMPONENT_CATEGORIES.filter(
      (category) => boat.components[category],
    ).length,
  };
}

export function countBoatRecipeIngredients(
  inventory: PlayerInventory,
  ingredients: readonly InventoryRecipeIngredient[],
): boolean {
  return ingredients.every(
    (ingredient) =>
      countInventoryItem(inventory, ingredient.itemId) >= ingredient.quantity,
  );
}

export function refundBoatComponentMaterials(
  inventory: PlayerInventory,
  recipeId: BoatComponentRecipeId,
): PlayerInventory | null {
  let refundedInventory = inventory;
  for (const ingredient of BOAT_COMPONENT_RECIPES[recipeId].ingredients) {
    const addition = addInventoryItems(
      refundedInventory,
      ingredient.itemId,
      ingredient.quantity,
    );
    if (addition.remaining > 0) {
      return null;
    }
    refundedInventory = addition.inventory;
  }
  return refundedInventory;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}
