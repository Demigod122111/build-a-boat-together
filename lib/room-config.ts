import type { InventoryItemId } from "./inventory";
import type { IslandLocationId } from "./island-locations";

export const MAX_PLAYERS_PER_ROOM = 3;
export const MIN_PLAYERS_TO_START = 1;

export const SURVIVAL_CONFIG = {
    maxHealth: 3,
    maxStamina: 100,
    searchStaminaCost: 10,
    travelStaminaCost: 20,
    exhaustionDamage: 1,
    exhaustionDamageIntervalMs: 5_000,
    respawnDelayMs: 5_000,
    respawnHealth: 1,
    food: {
        coconut: { stamina: 25, health: 0 },
        cooked_fish: { stamina: 40, health: 1 },
    },
} as const;

export const EXHAUSTION_STAMINA_THRESHOLD = Math.min(
    SURVIVAL_CONFIG.searchStaminaCost,
    SURVIVAL_CONFIG.travelStaminaCost,
);

export const GAMEPLAY_CONFIG = {
    scavenging: {
        challengeDurationMs: 9_000,
        challengeLoopDurationMs: 3_000,
        challengeLoopCount: 3,
        challengeTargetMinOffsetMs: 700,
        challengeTargetRangeMs: 1_600,
        challengeWindowMs: 1_400,
        challengeBonusWindowMs: 600,
        challengePerfectWindowMs: 200,
        challengeStaminaCostPercent: {
            miss: 100,
            normal: 80,
            bonus: 40,
            perfect: 0,
        },
        challengeBonusQuantity: 1,
        challengePerfectQuantity: 2,
    },
    worldEvents: {
        cycleDurationMs: 120_000,
        activeDurationMs: 75_000,
        taskEscapeBonus: 2,
        maxTaskBonuses: 6,
    },
    crewProject: {
        requirements: {
            driftwood: 3,
            rope: 2,
            shell: 1,
        },
        escapeBonus: 8,
    },
    crewObjectives: {
        countPerRound: 2,
        escapeBonus: 3,
        maxCooperativeEscapeBonus: 10,
    },
    mermaid: {
        minEscapeBonus: 25,
        maxEscapeBonus: 50,
        discoveryChancePercent: {
            perfect: { min: 40, max: 60 },
            almostPerfect: { min: 5, max: 25 },
        },
    },
} as const;

export const CREW_OBJECTIVE_DEFINITIONS = {
    reef_chart: {
        title: "Chart the tide caves",
        description: "Scout the caves, then combine shoreline shells with inland rope.",
        locationId: "tide-caves",
        requirements: { shell: 2, rope: 1 },
    },
    cove_repairs: {
        title: "Patch the cove rigging",
        description: "Scout Driftwood Cove and bring timber together with forest vines.",
        locationId: "driftwood-cove",
        requirements: { driftwood: 2, vine: 2 },
    },
    spring_signal: {
        title: "Prepare a spring signal",
        description: "Scout the freshwater spring and gather fish with branches from the groves.",
        locationId: "freshwater-spring",
        requirements: { fish: 2, stick: 2 },
    },
} as const satisfies Record<
    string,
    {
        title: string;
        description: string;
        locationId: IslandLocationId;
        requirements: Partial<Record<InventoryItemId, number>>;
    }
>;

export type CrewObjectiveId = keyof typeof CREW_OBJECTIVE_DEFINITIONS;

export type ScavengeResultTier =
    keyof typeof GAMEPLAY_CONFIG.scavenging.challengeStaminaCostPercent;

export function getScavengeStaminaCost(tier: ScavengeResultTier): number {
    return Math.floor(
        (SURVIVAL_CONFIG.searchStaminaCost *
            GAMEPLAY_CONFIG.scavenging.challengeStaminaCostPercent[tier]) /
        100,
    );
}

export type SurvivalFoodId = keyof typeof SURVIVAL_CONFIG.food;

export function isSurvivalFood(value: unknown): value is SurvivalFoodId {
    return (
        typeof value === "string" &&
        Object.prototype.hasOwnProperty.call(SURVIVAL_CONFIG.food, value)
    );
}
