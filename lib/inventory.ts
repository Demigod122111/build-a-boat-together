import { isIslandLocationId, type IslandLocationId } from "./island-locations";

export const INVENTORY_SLOT_COUNT = 12;
export const INVENTORY_STACK_LIMIT = 99;
export const STARTING_COCONUT_QUANTITY = 10;
export const MAX_LOCATION_DROPS = 300;
export const MAX_DEATH_LOCATION_DROPS = MAX_LOCATION_DROPS * 2;

export const INVENTORY_RARITIES = {
  common: { label: "Common" },
  uncommon: { label: "Uncommon" },
  rare: { label: "Rare" },
  epic: { label: "Epic" },
  legendary: { label: "Legendary" },
} as const;

export type InventoryItemRarity = keyof typeof INVENTORY_RARITIES;

export const INVENTORY_ITEMS = {
  stick: {
    name: "Straight stick",
    description: "A sturdy branch, useful for making tools.",
    icon: "stick",
    rarity: "common",
  },
  driftwood: {
    name: "Driftwood",
    description: "Sun-dried timber gathered along the shore.",
    icon: "wood",
    rarity: "common",
  },
  stone: {
    name: "Stone",
    description: "A dense stone, useful for making tools.",
    icon: "stone",
    rarity: "common",
  },
  vine: {
    name: "Vine fiber",
    description: "Tough plant fiber that can be twisted into cord.",
    icon: "vine",
    rarity: "uncommon",
  },
  coconut: {
    name: "Coconut",
    description: "A fresh coconut; food and water in one shell.",
    icon: "coconut",
    rarity: "common",
  },
  shell: {
    name: "Sea shell",
    description: "A smooth shell left behind by the tide.",
    icon: "shell",
    rarity: "rare",
  },
  tideglass: {
    name: "Tideglass",
    description: "A sea-polished shard from the island's volcanic heart.",
    icon: "tideglass",
    rarity: "epic",
  },
  stormheart: {
    name: "Stormheart",
    description: "A rare mineral said to hold the sea's changing tides.",
    icon: "stormheart",
    rarity: "legendary",
  },
  fishing_rod: {
    name: "Fishing rod",
    description: "A hand-made rod for fishing along the shore.",
    icon: "fishing_rod",
    rarity: "uncommon",
  },
  fish: {
    name: "Fresh fish",
    description: "A fresh catch from the island's waters. Cook before eating.",
    icon: "fish",
    rarity: "common",
  },
  cooked_fish: {
    name: "Cooked fish",
    description: "A filling meal that restores health and stamina.",
    icon: "fish",
    rarity: "uncommon",
  },
  rope: {
    name: "Twisted rope",
    description: "Strong cord woven from island vines.",
    icon: "rope",
    rarity: "uncommon",
  },
  stone_axe: {
    name: "Stone axe",
    description: "A sturdy hand tool made from stone and vine.",
    icon: "stone_axe",
    rarity: "uncommon",
  },
  shell_charm: {
    name: "Shell charm",
    description: "A small keepsake tied together with vine fiber.",
    icon: "shell_charm",
    rarity: "rare",
  },
  driftwood_torch: {
    name: "Driftwood torch",
    description: "A simple torch bound together with vine.",
    icon: "driftwood_torch",
    rarity: "common",
  },
  palm_wood: {
    name: "Palm timber",
    description: "Light, sturdy timber salvaged from a fallen palm.",
    icon: "palm_wood",
    rarity: "common",
  },
  plank: {
    name: "Cut plank",
    description: "A straight plank ready to become part of a hull.",
    icon: "plank",
    rarity: "common",
  },
  palm_frond: {
    name: "Palm frond",
    description: "Broad leaves that can be woven into a rough covering.",
    icon: "palm_frond",
    rarity: "common",
  },
  sailcloth: {
    name: "Sailcloth",
    description: "Heavy cloth salvaged from the wreck and ready for patching.",
    icon: "sailcloth",
    rarity: "uncommon",
  },
  resin: {
    name: "Tree resin",
    description: "Sticky resin that helps seal seams against seawater.",
    icon: "resin",
    rarity: "uncommon",
  },
  bamboo: {
    name: "Bamboo pole",
    description: "A light, springy pole suited to a mast or brace.",
    icon: "bamboo",
    rarity: "common",
  },
  scrap_metal: {
    name: "Salvaged metal",
    description: "Bent but workable metal recovered from the wreck.",
    icon: "scrap_metal",
    rarity: "rare",
  },
  compass: {
    name: "Pocket compass",
    description: "A seaworthy compass with a needle that still settles north.",
    icon: "compass",
    rarity: "rare",
  },
  sail: {
    name: "Patchwork sail",
    description: "A hand-stitched sail pieced together from old canvas.",
    icon: "sail",
    rarity: "uncommon",
  },
  mast: {
    name: "Sail mast",
    description: "A straight mast pole, light enough to raise by hand.",
    icon: "mast",
    rarity: "uncommon",
  },
  rudder: {
    name: "Handmade rudder",
    description: "A shaped steering blade found among the wreckage.",
    icon: "rudder",
    rarity: "rare",
  },
  oar: {
    name: "Wooden oar",
    description: "A balanced oar for moving a small boat in calm water.",
    icon: "oar",
    rarity: "common",
  },
  keel: {
    name: "Shaped keel",
    description: "A reinforced keel that helps a boat track through waves.",
    icon: "keel",
    rarity: "epic",
  },
  motor: {
    name: "Outboard motor",
    description: "A rare working motor rescued from the wreck.",
    icon: "motor",
    rarity: "legendary",
  },
  propeller: {
    name: "Brass propeller",
    description: "A heavy propeller salvaged from a damaged engine mount.",
    icon: "propeller",
    rarity: "epic",
  },
  tar: {
    name: "Sealing tar",
    description: "A small tin of tar for waterproofing wooden seams.",
    icon: "tar",
    rarity: "uncommon",
  },
} as const satisfies Record<
  string,
  {
    name: string;
    description: string;
    icon: string;
    rarity: InventoryItemRarity;
  }
>;

export type InventoryItemId = keyof typeof INVENTORY_ITEMS;

export interface InventoryRecipeIngredient {
  itemId: InventoryItemId;
  quantity: number;
}

export interface InventoryRecipe {
  name: string;
  description: string;
  ingredients: readonly InventoryRecipeIngredient[];
  result: InventoryRecipeIngredient;
}

export const INVENTORY_RECIPES = {
  fishing_rod: {
    name: "Fishing rod",
    description: "Makes fishing available at water-side locations.",
    ingredients: [
      { itemId: "stick", quantity: 2 },
      { itemId: "vine", quantity: 3 },
    ],
    result: { itemId: "fishing_rod", quantity: 1 },
  },
  cook_fish: {
    name: "Cook fish",
    description: "Cook a fresh fish over a driftwood fire.",
    ingredients: [
      { itemId: "fish", quantity: 1 },
      { itemId: "driftwood", quantity: 1 },
    ],
    result: { itemId: "cooked_fish", quantity: 1 },
  },
  rope: {
    name: "Twisted rope",
    description: "Turns loose vine fiber into strong cord.",
    ingredients: [{ itemId: "vine", quantity: 3 }],
    result: { itemId: "rope", quantity: 1 },
  },
  stone_axe: {
    name: "Stone axe",
    description: "A useful tool for working with the island's timber.",
    ingredients: [
      { itemId: "stick", quantity: 2 },
      { itemId: "stone", quantity: 2 },
      { itemId: "vine", quantity: 1 },
    ],
    result: { itemId: "stone_axe", quantity: 1 },
  },
  shell_charm: {
    name: "Shell charm",
    description: "A small keepsake woven from shells and vine.",
    ingredients: [
      { itemId: "shell", quantity: 2 },
      { itemId: "vine", quantity: 1 },
    ],
    result: { itemId: "shell_charm", quantity: 1 },
  },
  driftwood_torch: {
    name: "Driftwood torch",
    description: "A simple light made from driftwood and vine.",
    ingredients: [
      { itemId: "driftwood", quantity: 2 },
      { itemId: "stick", quantity: 1 },
      { itemId: "vine", quantity: 1 },
    ],
    result: { itemId: "driftwood_torch", quantity: 1 },
  },
  palm_planks: {
    name: "Cut palm planks",
    description: "Turn salvaged timber into straight hull boards.",
    ingredients: [
      { itemId: "palm_wood", quantity: 2 },
      { itemId: "stone_axe", quantity: 1 },
    ],
    result: { itemId: "plank", quantity: 3 },
  },
  patchwork_sail: {
    name: "Patchwork sail",
    description: "Stitch loose sailcloth into a wind-catching sail.",
    ingredients: [
      { itemId: "sailcloth", quantity: 2 },
      { itemId: "vine", quantity: 2 },
    ],
    result: { itemId: "sail", quantity: 1 },
  },
  bamboo_mast: {
    name: "Straight bamboo mast",
    description: "Bind a sturdy bamboo pole into a mast.",
    ingredients: [
      { itemId: "bamboo", quantity: 2 },
      { itemId: "vine", quantity: 1 },
    ],
    result: { itemId: "mast", quantity: 1 },
  },
  shaped_keel: {
    name: "Shape a reinforced keel",
    description: "Join cut planks into a reinforced keel.",
    ingredients: [
      { itemId: "plank", quantity: 3 },
      { itemId: "rope", quantity: 1 },
      { itemId: "resin", quantity: 1 },
    ],
    result: { itemId: "keel", quantity: 1 },
  },
  carved_rudder: {
    name: "Carve a rudder",
    description: "Shape planks into a steerable blade.",
    ingredients: [
      { itemId: "plank", quantity: 2 },
      { itemId: "rope", quantity: 1 },
      { itemId: "stone_axe", quantity: 1 },
    ],
    result: { itemId: "rudder", quantity: 1 },
  },
  metal_propeller: {
    name: "Forge a propeller",
    description: "Shape salvaged metal into a drive propeller.",
    ingredients: [
      { itemId: "scrap_metal", quantity: 3 },
      { itemId: "stone", quantity: 1 },
      { itemId: "tar", quantity: 1 },
    ],
    result: { itemId: "propeller", quantity: 1 },
  },
} as const satisfies Record<string, InventoryRecipe>;

export type InventoryRecipeId = keyof typeof INVENTORY_RECIPES;

export interface LocationItemDrop {
  dropId: string;
  locationId: IslandLocationId;
  itemId: InventoryItemId;
  quantity: number;
  droppedBy: string;
}

export interface InventoryStack {
  itemId: InventoryItemId;
  quantity: number;
}

export type InventorySlot = InventoryStack | null;

export interface PlayerInventory {
  revision: number;
  slots: InventorySlot[];
}

export interface InventoryStateMessage {
  type: "inventory_state";
  inventory: PlayerInventory;
}

export interface InventoryAddition {
  inventory: PlayerInventory;
  added: number;
  remaining: number;
}

export function createInitialPlayerInventory(): PlayerInventory {
  return {
    revision: 0,
    slots: Array.from({ length: INVENTORY_SLOT_COUNT }, () => null),
  };
}

export function createStartingPlayerInventory(): PlayerInventory {
  const inventory = createInitialPlayerInventory();
  inventory.slots[0] = {
    itemId: "coconut",
    quantity: STARTING_COCONUT_QUANTITY,
  };
  return inventory;
}

export function isInventoryItemId(value: unknown): value is InventoryItemId {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(INVENTORY_ITEMS, value)
  );
}

export function isInventoryRecipeId(
  value: unknown,
): value is InventoryRecipeId {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(INVENTORY_RECIPES, value)
  );
}

export function isLocationItemDrop(value: unknown): value is LocationItemDrop {
  return (
    typeof value === "object" &&
    value !== null &&
    "dropId" in value &&
    typeof value.dropId === "string" &&
    value.dropId.length > 0 &&
    "locationId" in value &&
    isIslandLocationId(value.locationId) &&
    "itemId" in value &&
    isInventoryItemId(value.itemId) &&
    "quantity" in value &&
    typeof value.quantity === "number" &&
    Number.isInteger(value.quantity) &&
    value.quantity > 0 &&
    value.quantity <= INVENTORY_STACK_LIMIT &&
    "droppedBy" in value &&
    typeof value.droppedBy === "string" &&
    value.droppedBy.length > 0 &&
    Array.from(value.droppedBy).length <= 20
  );
}

export function isPlayerInventory(value: unknown): value is PlayerInventory {
  if (
    typeof value !== "object" ||
    value === null ||
    !("revision" in value) ||
    typeof value.revision !== "number" ||
    !Number.isInteger(value.revision) ||
    value.revision < 0 ||
    !("slots" in value) ||
    !Array.isArray(value.slots) ||
    value.slots.length !== INVENTORY_SLOT_COUNT
  ) {
    return false;
  }

  return value.slots.every((slot) => {
    if (slot === null) {
      return true;
    }
    return (
      typeof slot === "object" &&
      slot !== null &&
      "itemId" in slot &&
      isInventoryItemId(slot.itemId) &&
      "quantity" in slot &&
      typeof slot.quantity === "number" &&
      Number.isInteger(slot.quantity) &&
      slot.quantity > 0 &&
      slot.quantity <= INVENTORY_STACK_LIMIT
    );
  });
}

export function countInventoryItem(
  inventory: PlayerInventory,
  itemId: InventoryItemId,
): number {
  return inventory.slots.reduce(
    (quantity, slot) =>
      slot?.itemId === itemId ? quantity + slot.quantity : quantity,
    0,
  );
}

export function addInventoryItems(
  inventory: PlayerInventory,
  itemId: InventoryItemId,
  quantity: number,
): InventoryAddition {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new RangeError("Choose a positive item quantity.");
  }

  const slots = inventory.slots.map((slot) => (slot ? { ...slot } : null));
  let remaining = quantity;

  for (let index = 0; index < slots.length && remaining > 0; index += 1) {
    const slot = slots[index];
    if (!slot || slot.itemId !== itemId) {
      continue;
    }

    const added = Math.min(INVENTORY_STACK_LIMIT - slot.quantity, remaining);
    slots[index] = { ...slot, quantity: slot.quantity + added };
    remaining -= added;
  }

  for (let index = 0; index < slots.length && remaining > 0; index += 1) {
    if (slots[index] !== null) {
      continue;
    }

    const added = Math.min(INVENTORY_STACK_LIMIT, remaining);
    slots[index] = { itemId, quantity: added };
    remaining -= added;
  }

  const added = quantity - remaining;
  return {
    inventory:
      added === 0
        ? inventory
        : { revision: inventory.revision + 1, slots },
    added,
    remaining,
  };
}

export function consumeInventoryItems(
  inventory: PlayerInventory,
  ingredients: readonly InventoryRecipeIngredient[],
): PlayerInventory | null {
  const requiredByItem = new Map<InventoryItemId, number>();
  for (const ingredient of ingredients) {
    if (!Number.isInteger(ingredient.quantity) || ingredient.quantity <= 0) {
      return null;
    }

    requiredByItem.set(
      ingredient.itemId,
      (requiredByItem.get(ingredient.itemId) ?? 0) + ingredient.quantity,
    );
  }

  if (
    Array.from(requiredByItem).some(
      ([itemId, quantity]) => countInventoryItem(inventory, itemId) < quantity,
    )
  ) {
    return null;
  }

  const slots = inventory.slots.map((slot) => (slot ? { ...slot } : null));
  for (const [itemId, quantity] of requiredByItem) {
    let remaining = quantity;
    for (let index = 0; index < slots.length && remaining > 0; index += 1) {
      const slot = slots[index];
      if (!slot || slot.itemId !== itemId) {
        continue;
      }

      const consumed = Math.min(slot.quantity, remaining);
      slots[index] =
        slot.quantity === consumed
          ? null
          : { ...slot, quantity: slot.quantity - consumed };
      remaining -= consumed;
    }
  }

  return { revision: inventory.revision + 1, slots };
}

export function removeInventorySlotQuantity(
  inventory: PlayerInventory,
  slotIndex: number,
  quantity: number,
): PlayerInventory | null {
  if (
    !Number.isInteger(slotIndex) ||
    slotIndex < 0 ||
    slotIndex >= INVENTORY_SLOT_COUNT ||
    !Number.isInteger(quantity) ||
    quantity <= 0
  ) {
    return null;
  }

  const slot = inventory.slots[slotIndex];
  if (!slot || quantity > slot.quantity) {
    return null;
  }

  const slots = [...inventory.slots];
  slots[slotIndex] =
    slot.quantity === quantity
      ? null
      : { ...slot, quantity: slot.quantity - quantity };
  return { revision: inventory.revision + 1, slots };
}

export function moveInventorySlots(
  inventory: PlayerInventory,
  fromSlot: number,
  toSlot: number,
): PlayerInventory {
  if (
    !Number.isInteger(fromSlot) ||
    !Number.isInteger(toSlot) ||
    fromSlot < 0 ||
    fromSlot >= INVENTORY_SLOT_COUNT ||
    toSlot < 0 ||
    toSlot >= INVENTORY_SLOT_COUNT
  ) {
    throw new RangeError("Choose valid inventory slots.");
  }

  const source = inventory.slots[fromSlot];
  if (fromSlot === toSlot || !source) {
    return inventory;
  }

  const destination = inventory.slots[toSlot];
  const slots = [...inventory.slots];
  if (
    destination?.itemId === source.itemId &&
    destination.quantity + source.quantity <= INVENTORY_STACK_LIMIT
  ) {
    slots[toSlot] = {
      itemId: source.itemId,
      quantity: destination.quantity + source.quantity,
    };
    slots[fromSlot] = null;
  } else {
    slots[fromSlot] = destination;
    slots[toSlot] = source;
  }

  return { revision: inventory.revision + 1, slots };
}

export function isInventoryStateMessage(
  value: unknown,
): value is InventoryStateMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "inventory_state" &&
    "inventory" in value &&
    isPlayerInventory(value.inventory)
  );
}
