export const MAX_PLAYERS_PER_ROOM = 3;
export const MIN_PLAYERS_TO_START = 1;

export const SURVIVAL_CONFIG = {
  maxHealth: 3,
  maxStamina: 100,
  searchStaminaCost: 20,
  travelStaminaCost: 30,
  exhaustionDamage: 1,
  exhaustionDamageIntervalMs: 5_000,
  respawnDelayMs: 5_000,
  respawnHealth: 1,
  food: {
    coconut: { stamina: 25, health: 0 },
    cooked_fish: { stamina: 40, health: 1 },
  },
} as const;

export type SurvivalFoodId = keyof typeof SURVIVAL_CONFIG.food;

export function isSurvivalFood(value: unknown): value is SurvivalFoodId {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(SURVIVAL_CONFIG.food, value)
  );
}
