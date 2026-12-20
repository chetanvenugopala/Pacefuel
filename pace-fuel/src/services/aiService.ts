import { GoogleGenAI, Type } from "@google/genai";
import { getConfiguredGeminiApiKey } from '../lib/runtimeConfig';
import type { MealType } from '../lib/mealTypes';

const FAST_AI_TIMEOUT_MS = 8000;
const FAST_AI_RETRY_ATTEMPTS = 1;
const AI_SUCCESS_CACHE_TTL_MS = 15 * 60 * 1000;
const AI_FALLBACK_CACHE_TTL_MS = 45 * 1000;
const AI_CACHE_STORAGE_KEY = 'pacefuel_ai_cache_v1';
const AI_CACHE_LIMIT = 40;

type AiCacheEntry<T = unknown> = {
  value: T;
  expiresAt: number;
  updatedAt: number;
};

const aiMemoryCache = new Map<string, AiCacheEntry>();
const aiInFlight = new Map<string, Promise<unknown>>();
let aiPersistentCacheLoaded = false;
let aiPersistentCache: Record<string, AiCacheEntry> = {};

function getAiClient() {
  const apiKey = getConfiguredGeminiApiKey();
  return apiKey ? new GoogleGenAI({ apiKey }) : null;
}

function buildFastAiConfig(config: Record<string, any> = {}, options: { maxOutputTokens?: number; timeout?: number; temperature?: number } = {}) {
  const nextTimeout = options.timeout ?? FAST_AI_TIMEOUT_MS;

  return {
    temperature: options.temperature ?? 0.25,
    maxOutputTokens: options.maxOutputTokens ?? 320,
    ...config,
    thinkingConfig: {
      thinkingBudget: 0,
      ...(config.thinkingConfig || {}),
    },
    httpOptions: {
      timeout: nextTimeout,
      retryOptions: { attempts: FAST_AI_RETRY_ATTEMPTS },
      ...(config.httpOptions || {}),
    },
  };
}

function generateFastContent(ai: GoogleGenAI, params: Record<string, any>, options: { maxOutputTokens?: number; timeout?: number; temperature?: number } = {}) {
  return ai.models.generateContent({
    ...params,
    config: buildFastAiConfig(params.config, options),
  } as any);
}

function normalizeCachePayload(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(normalizeCachePayload);
  }

  if (value && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = normalizeCachePayload((value as Record<string, unknown>)[key]);
        return acc;
      }, {});
  }

  return value;
}

function getAiCacheKey(scope: string, payload: unknown) {
  return `${scope}:${JSON.stringify(normalizeCachePayload(payload))}`;
}

function canUsePersistentAiCache() {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function loadPersistentAiCache() {
  if (aiPersistentCacheLoaded || !canUsePersistentAiCache()) {
    return;
  }

  aiPersistentCacheLoaded = true;

  try {
    const rawCache = window.localStorage.getItem(AI_CACHE_STORAGE_KEY);
    aiPersistentCache = rawCache ? JSON.parse(rawCache) as Record<string, AiCacheEntry> : {};
  } catch {
    aiPersistentCache = {};
  }

  const now = Date.now();
  aiPersistentCache = Object.fromEntries(
    Object.entries(aiPersistentCache).filter(([, entry]) => entry.expiresAt > now),
  );
}

function persistAiCache() {
  if (!canUsePersistentAiCache()) {
    return;
  }

  loadPersistentAiCache();

  const prunedEntries = Object.entries(aiPersistentCache)
    .filter(([, entry]) => entry.expiresAt > Date.now())
    .sort(([, left], [, right]) => right.updatedAt - left.updatedAt)
    .slice(0, AI_CACHE_LIMIT);

  aiPersistentCache = Object.fromEntries(prunedEntries);

  try {
    window.localStorage.setItem(AI_CACHE_STORAGE_KEY, JSON.stringify(aiPersistentCache));
  } catch {
    // Ignore storage errors on constrained devices.
  }
}

function getCachedAiValue<T>(cacheKey: string): T | undefined {
  const inMemory = aiMemoryCache.get(cacheKey);
  if (inMemory && inMemory.expiresAt > Date.now()) {
    return inMemory.value as T;
  }

  if (inMemory) {
    aiMemoryCache.delete(cacheKey);
  }

  loadPersistentAiCache();
  const persisted = aiPersistentCache[cacheKey];
  if (persisted && persisted.expiresAt > Date.now()) {
    aiMemoryCache.set(cacheKey, persisted);
    return persisted.value as T;
  }

  if (persisted) {
    delete aiPersistentCache[cacheKey];
    persistAiCache();
  }

  return undefined;
}

function setCachedAiValue<T>(cacheKey: string, value: T, ttlMs: number) {
  const entry: AiCacheEntry<T> = {
    value,
    expiresAt: Date.now() + ttlMs,
    updatedAt: Date.now(),
  };

  aiMemoryCache.set(cacheKey, entry);
  loadPersistentAiCache();
  aiPersistentCache[cacheKey] = entry;
  persistAiCache();
}

async function withAiCache<T>(
  cacheKey: string,
  loader: () => Promise<T>,
  options: {
    successTtlMs?: number;
    fallbackValue?: T;
    fallbackTtlMs?: number;
    cacheFallback?: boolean;
    shouldCacheSuccess?: (value: T) => boolean;
  } = {},
) {
  const cachedValue = getCachedAiValue<T>(cacheKey);
  if (cachedValue !== undefined) {
    return cachedValue;
  }

  const inFlightRequest = aiInFlight.get(cacheKey) as Promise<T> | undefined;
  if (inFlightRequest) {
    return inFlightRequest;
  }

  const request = loader()
    .then((value) => {
      const shouldCache = options.shouldCacheSuccess?.(value) ?? true;
      if (shouldCache) {
        setCachedAiValue(cacheKey, value, options.successTtlMs ?? AI_SUCCESS_CACHE_TTL_MS);
      }
      return value;
    })
    .catch((error) => {
      if (options.fallbackValue !== undefined) {
        if (options.cacheFallback) {
          setCachedAiValue(
            cacheKey,
            options.fallbackValue,
            options.fallbackTtlMs ?? AI_FALLBACK_CACHE_TTL_MS,
          );
        }
        return options.fallbackValue;
      }

      throw error;
    })
    .finally(() => {
      aiInFlight.delete(cacheKey);
    });

  aiInFlight.set(cacheKey, request as Promise<unknown>);
  return request;
}

type ProfileLike = {
  displayName?: string;
  gender?: string;
  age?: number | string;
  height?: number | string;
  weight?: number | string;
  athleteType?: string;
  goal?: string;
  activityLevel?: string;
  dietPreference?: string;
  equipment?: string[];
  dailyCalorieGoal?: number;
  dailyProteinGoal?: number;
  dailyCarbsGoal?: number;
  dailyFatsGoal?: number;
  dailyStepGoal?: number;
  dailyWaterGoal?: number;
  trainingFrequency?: number;
  trainingFocus?: string[];
};

type CoachHistoryEntry = { role: "user" | "model"; parts: { text: string }[] };

type FoodRecommendationOptions = {
  mealType?: MealType;
  excludeNames?: string[];
};

export interface FoodAnalysis {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  description: string;
}

export interface ExercisePlan {
  title: string;
  exercises: {
    name: string;
    duration: string;
    intensity: string;
    description: string;
    targetMuscles: string[];
    sets?: number;
    reps?: number;
    weightSuggestion?: string;
  }[];
  summary: string;
}

export interface FoodRecommendation {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  description: string;
  dietType: string;
}

export interface OptimalNutrition {
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  reasoning: string;
}

export interface OptimalTraining {
  frequency: number;
  focusAreas: string[];
  reasoning: string;
}

type LocalFoodEntry = FoodRecommendation & {
  tags: string[];
  compatibleDiets: string[];
  preferredGoals: string[];
};

type LocalExerciseEntry = {
  name: string;
  duration: string;
  intensity: string;
  description: string;
  targetMuscles: string[];
  requiredEquipment: string[];
  athleteTypes: string[];
};

const LOCAL_FOOD_LIBRARY: LocalFoodEntry[] = [
  {
    name: "Idli Sambar",
    calories: 280,
    protein: 10,
    carbs: 52,
    fats: 4,
    description: "Light South Indian meal with steady carbs that works well before training.",
    dietType: "Vegan",
    tags: ["idli", "sambar", "south indian", "breakfast", "pre workout", "rice"],
    compatibleDiets: ["vegan", "vegetarian", "eggetarian", "non-vegetarian", "south-indian"],
    preferredGoals: ["performance", "maintenance", "weight-loss"],
  },
  {
    name: "Masala Dosa",
    calories: 420,
    protein: 9,
    carbs: 58,
    fats: 15,
    description: "Higher-carb South Indian classic that suits longer training days.",
    dietType: "Vegan",
    tags: ["dosa", "south indian", "potato", "rice", "breakfast"],
    compatibleDiets: ["vegan", "vegetarian", "eggetarian", "non-vegetarian", "south-indian"],
    preferredGoals: ["performance", "maintenance"],
  },
  {
    name: "Poha with Peanuts",
    calories: 310,
    protein: 9,
    carbs: 48,
    fats: 9,
    description: "Easy-to-digest carb source with a little fat for a balanced breakfast.",
    dietType: "Vegan",
    tags: ["poha", "breakfast", "light", "pre workout", "north indian"],
    compatibleDiets: ["vegan", "vegetarian", "eggetarian", "non-vegetarian", "north-indian"],
    preferredGoals: ["performance", "maintenance", "weight-loss"],
  },
  {
    name: "Paneer Bhurji with Roti",
    calories: 410,
    protein: 24,
    carbs: 28,
    fats: 20,
    description: "High-protein vegetarian meal that supports recovery and strength work.",
    dietType: "Veg",
    tags: ["paneer", "roti", "north indian", "protein", "recovery"],
    compatibleDiets: ["vegetarian", "eggetarian", "non-vegetarian", "north-indian"],
    preferredGoals: ["muscle-gain", "performance", "maintenance"],
  },
  {
    name: "Dal Tadka with Rice",
    calories: 390,
    protein: 16,
    carbs: 58,
    fats: 9,
    description: "Balanced Indian staple with useful carbs and plant protein.",
    dietType: "Veg",
    tags: ["dal", "rice", "north indian", "lentils", "lunch"],
    compatibleDiets: ["vegetarian", "eggetarian", "non-vegetarian", "north-indian"],
    preferredGoals: ["maintenance", "performance", "weight-loss"],
  },
  {
    name: "Rajma Chawal",
    calories: 430,
    protein: 17,
    carbs: 67,
    fats: 8,
    description: "Carb-focused recovery meal with fiber and plant protein.",
    dietType: "Veg",
    tags: ["rajma", "rice", "north indian", "beans", "recovery"],
    compatibleDiets: ["vegetarian", "eggetarian", "non-vegetarian", "north-indian"],
    preferredGoals: ["performance", "maintenance"],
  },
  {
    name: "Chana Salad",
    calories: 260,
    protein: 14,
    carbs: 32,
    fats: 8,
    description: "High-fiber plant-protein option that works well during fat-loss phases.",
    dietType: "Vegan",
    tags: ["chana", "salad", "vegan", "high fiber", "snack"],
    compatibleDiets: ["vegan", "vegetarian", "eggetarian", "non-vegetarian"],
    preferredGoals: ["weight-loss", "maintenance"],
  },
  {
    name: "Tofu Stir Fry",
    calories: 350,
    protein: 24,
    carbs: 20,
    fats: 18,
    description: "Protein-rich vegan option with lower carbs and solid satiety.",
    dietType: "Vegan",
    tags: ["tofu", "vegan", "protein", "dinner", "stir fry"],
    compatibleDiets: ["vegan", "vegetarian", "eggetarian", "non-vegetarian"],
    preferredGoals: ["muscle-gain", "weight-loss", "maintenance"],
  },
  {
    name: "Egg Bhurji Wrap",
    calories: 330,
    protein: 22,
    carbs: 26,
    fats: 14,
    description: "Portable protein-heavy meal that works well after training.",
    dietType: "Eggetarian",
    tags: ["egg", "wrap", "protein", "post workout", "breakfast"],
    compatibleDiets: ["eggetarian", "non-vegetarian"],
    preferredGoals: ["muscle-gain", "performance", "maintenance"],
  },
  {
    name: "Greek Yogurt Fruit Bowl",
    calories: 240,
    protein: 18,
    carbs: 28,
    fats: 5,
    description: "Fast, high-protein snack with enough carbs for recovery.",
    dietType: "Veg",
    tags: ["yogurt", "fruit", "snack", "protein", "recovery"],
    compatibleDiets: ["vegetarian", "eggetarian", "non-vegetarian"],
    preferredGoals: ["muscle-gain", "maintenance", "weight-loss"],
  },
  {
    name: "Protein Shake",
    calories: 180,
    protein: 30,
    carbs: 6,
    fats: 3,
    description: "Convenient protein top-up for recovery or hitting daily targets.",
    dietType: "Veg",
    tags: ["shake", "protein", "post workout", "whey", "quick"],
    compatibleDiets: ["vegetarian", "eggetarian", "non-vegetarian"],
    preferredGoals: ["muscle-gain", "performance", "weight-loss", "maintenance"],
  },
  {
    name: "Chicken Rice Bowl",
    calories: 460,
    protein: 38,
    carbs: 42,
    fats: 11,
    description: "Lean protein plus moderate carbs for performance and muscle recovery.",
    dietType: "Non-Veg",
    tags: ["chicken", "rice", "protein", "recovery", "lunch"],
    compatibleDiets: ["non-vegetarian"],
    preferredGoals: ["muscle-gain", "performance", "maintenance", "weight-loss"],
  },
  {
    name: "Chicken Biryani",
    calories: 520,
    protein: 28,
    carbs: 58,
    fats: 18,
    description: "Dense carb-and-protein meal best suited for heavy training days.",
    dietType: "Non-Veg",
    tags: ["biryani", "chicken", "rice", "north indian", "performance"],
    compatibleDiets: ["non-vegetarian", "north-indian"],
    preferredGoals: ["performance", "muscle-gain"],
  },
  {
    name: "Fish Curry with Rice",
    calories: 430,
    protein: 32,
    carbs: 40,
    fats: 12,
    description: "Lean protein meal with moderate carbs and useful omega-3 fats.",
    dietType: "Non-Veg",
    tags: ["fish", "curry", "rice", "south indian", "omega 3"],
    compatibleDiets: ["non-vegetarian", "south-indian"],
    preferredGoals: ["performance", "maintenance", "weight-loss"],
  },
  {
    name: "Peanut Butter Banana Toast",
    calories: 290,
    protein: 11,
    carbs: 30,
    fats: 14,
    description: "Simple pre-training snack with quick carbs and a bit of fat.",
    dietType: "Veg",
    tags: ["toast", "banana", "pre workout", "quick", "snack"],
    compatibleDiets: ["vegetarian", "eggetarian", "non-vegetarian"],
    preferredGoals: ["performance", "maintenance"],
  },
];

const LOCAL_EXERCISE_LIBRARY: LocalExerciseEntry[] = [
  {
    name: "Push Ups",
    duration: "12 min",
    intensity: "Moderate",
    description: "Bodyweight pressing movement for chest, shoulders, and triceps.",
    targetMuscles: ["chest", "triceps", "shoulders", "arms"],
    requiredEquipment: ["none"],
    athleteTypes: ["general", "hybrid", "strength"],
  },
  {
    name: "Bodyweight Squats",
    duration: "12 min",
    intensity: "Moderate",
    description: "Accessible lower-body movement for quads and glutes.",
    targetMuscles: ["quads", "glutes", "hamstrings"],
    requiredEquipment: ["none"],
    athleteTypes: ["general", "hybrid", "endurance"],
  },
  {
    name: "Walking Lunges",
    duration: "10 min",
    intensity: "Moderate",
    description: "Single-leg movement that builds control and lower-body endurance.",
    targetMuscles: ["quads", "glutes", "hamstrings", "calves"],
    requiredEquipment: ["none"],
    athleteTypes: ["general", "hybrid", "endurance"],
  },
  {
    name: "Plank Hold",
    duration: "8 min",
    intensity: "Low",
    description: "Core stability drill that supports posture and force transfer.",
    targetMuscles: ["abs", "core"],
    requiredEquipment: ["none"],
    athleteTypes: ["general", "hybrid", "endurance", "strength"],
  },
  {
    name: "Mountain Climbers",
    duration: "10 min",
    intensity: "High",
    description: "Conditioning-focused core movement that raises heart rate quickly.",
    targetMuscles: ["abs", "shoulders", "quads"],
    requiredEquipment: ["none"],
    athleteTypes: ["general", "hybrid", "endurance"],
  },
  {
    name: "Dumbbell Bench Press",
    duration: "14 min",
    intensity: "Moderate",
    description: "Pressing exercise for upper-body strength and hypertrophy.",
    targetMuscles: ["chest", "triceps", "shoulders"],
    requiredEquipment: ["dumbbells", "bench"],
    athleteTypes: ["strength", "hybrid"],
  },
  {
    name: "Goblet Squat",
    duration: "14 min",
    intensity: "Moderate",
    description: "Front-loaded squat variation that trains legs and trunk stiffness.",
    targetMuscles: ["quads", "glutes", "abs"],
    requiredEquipment: ["dumbbells"],
    athleteTypes: ["strength", "hybrid", "general"],
  },
  {
    name: "Romanian Deadlift",
    duration: "14 min",
    intensity: "Moderate",
    description: "Posterior-chain hinge for hamstrings, glutes, and lower back strength.",
    targetMuscles: ["hamstrings", "glutes", "lower-back", "back"],
    requiredEquipment: ["dumbbells", "barbell"],
    athleteTypes: ["strength", "hybrid"],
  },
  {
    name: "Overhead Press",
    duration: "12 min",
    intensity: "Moderate",
    description: "Shoulder-focused press that also builds upper-body stability.",
    targetMuscles: ["shoulders", "triceps", "arms"],
    requiredEquipment: ["dumbbells", "barbell"],
    athleteTypes: ["strength", "hybrid"],
  },
  {
    name: "Bent Over Row",
    duration: "12 min",
    intensity: "Moderate",
    description: "Pulling movement for back thickness and posture support.",
    targetMuscles: ["back", "upper-back", "biceps", "arms", "traps"],
    requiredEquipment: ["dumbbells", "barbell"],
    athleteTypes: ["strength", "hybrid"],
  },
  {
    name: "Bench Press",
    duration: "14 min",
    intensity: "High",
    description: "Classic compound lift for pressing strength and chest development.",
    targetMuscles: ["chest", "triceps", "shoulders"],
    requiredEquipment: ["barbell", "bench"],
    athleteTypes: ["strength"],
  },
  {
    name: "Pull Ups",
    duration: "10 min",
    intensity: "High",
    description: "Strong vertical pulling movement for lats, arms, and grip.",
    targetMuscles: ["back", "upper-back", "biceps", "arms"],
    requiredEquipment: ["pullup-bar"],
    athleteTypes: ["strength", "hybrid"],
  },
  {
    name: "Resistance Band Row",
    duration: "12 min",
    intensity: "Low",
    description: "Joint-friendly pulling work for back activation and posture.",
    targetMuscles: ["back", "upper-back", "biceps", "arms"],
    requiredEquipment: ["resistance-bands"],
    athleteTypes: ["general", "hybrid", "endurance"],
  },
  {
    name: "Band Face Pull",
    duration: "8 min",
    intensity: "Low",
    description: "Great accessory move for shoulders, traps, and upper-back health.",
    targetMuscles: ["shoulders", "traps", "upper-back"],
    requiredEquipment: ["resistance-bands"],
    athleteTypes: ["general", "hybrid", "strength"],
  },
];

function hasAiAccess() {
  return Boolean(getConfiguredGeminiApiKey());
}

function requireAiClient() {
  const ai = getAiClient();
  if (!ai) {
    throw new Error("A valid GEMINI_API_KEY is missing. The app is running in local fallback mode.");
  }
  return ai;
}

function parseNumber(value: number | string | undefined, fallback: number) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

function normalizeText(value: string) {
  return value.toLowerCase().trim();
}

function safeParseJson<T>(value: string | undefined | null): T | null {
  if (!value) {
    return null;
  }
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function getBMICategory(bmi: number): string {
  if (bmi < 18.5) return "Underweight";
  if (bmi < 25) return "Normal weight";
  if (bmi < 30) return "Overweight";
  return "Obese";
}

function getBMIData(profile: ProfileLike) {
  const height = parseNumber(profile.height, 170);
  const weight = parseNumber(profile.weight, 70);
  const bmiValue = height > 0 ? weight / Math.pow(height / 100, 2) : null;
  return {
    bmi: bmiValue ? bmiValue.toFixed(1) : "N/A",
    bmiCategory: bmiValue ? getBMICategory(bmiValue) : "N/A",
    height,
    weight,
  };
}

function getGoalLabel(goal?: string) {
  switch (goal) {
    case "muscle-gain":
      return "muscle gain";
    case "weight-loss":
      return "fat loss";
    case "performance":
      return "performance";
    default:
      return "maintenance";
  }
}

function getMealTypeLabel(mealType?: MealType) {
  switch (mealType) {
    case 'breakfast':
      return 'breakfast';
    case 'lunch':
      return 'lunch';
    case 'dinner':
      return 'dinner';
    case 'snack':
      return 'snacks';
    default:
      return 'meals';
  }
}

function getMealTypeTags(mealType?: MealType) {
  switch (mealType) {
    case 'breakfast':
      return ['breakfast', 'pre workout', 'light', 'quick'];
    case 'lunch':
      return ['lunch', 'rice', 'recovery', 'balanced'];
    case 'dinner':
      return ['dinner', 'recovery', 'protein', 'stir fry'];
    case 'snack':
      return ['snack', 'quick', 'post workout', 'protein'];
    default:
      return [];
  }
}

function getProfileName(profile: ProfileLike) {
  const rawName = profile.displayName?.trim();
  if (!rawName) {
    return 'athlete';
  }

  return rawName.split(/\s+/)[0] || 'athlete';
}

function sanitizeResponseText(value: string) {
  return value.replace(/\s+/g, ' ').trim();
}

function getRecentCoachReplies(history: CoachHistoryEntry[]) {
  return history
    .filter((entry) => entry.role === 'model')
    .slice(-3)
    .map((entry) => sanitizeResponseText(entry.parts.map((part) => part.text).join(' ')))
    .filter(Boolean);
}

function dedupeFoodRecommendations(
  recommendations: FoodRecommendation[],
  excludeNames: string[] = [],
) {
  const excluded = new Set(excludeNames.map(normalizeText));
  const seen = new Set<string>();

  return recommendations.filter((recommendation) => {
    const normalizedName = normalizeText(recommendation.name);

    if (seen.has(normalizedName) || excluded.has(normalizedName)) {
      return false;
    }

    seen.add(normalizedName);
    return true;
  });
}

function isFoodCompatibleWithDiet(food: LocalFoodEntry, dietPreference?: string) {
  if (!dietPreference) {
    return true;
  }
  if (dietPreference === "non-vegetarian") {
    return true;
  }
  return food.compatibleDiets.includes(dietPreference);
}

const FOOD_ESTIMATE_RULES: Array<{ pattern: RegExp; calories: number; protein: number; carbs: number; fats: number }> = [
  { pattern: /rice|biryani|pulao|chawal|fried rice/, calories: 320, protein: 8, carbs: 56, fats: 8 },
  { pattern: /roti|chapati|paratha|naan|bread|toast/, calories: 190, protein: 6, carbs: 33, fats: 4 },
  { pattern: /dal|lentil|sambar|rajma|chole|chana|beans/, calories: 230, protein: 12, carbs: 33, fats: 5 },
  { pattern: /paneer|tofu|soya/, calories: 310, protein: 20, carbs: 12, fats: 19 },
  { pattern: /chicken|mutton|beef|pork|meat/, calories: 350, protein: 32, carbs: 6, fats: 21 },
  { pattern: /fish|prawn|salmon|tuna/, calories: 290, protein: 28, carbs: 4, fats: 17 },
  { pattern: /egg/, calories: 170, protein: 12, carbs: 2, fats: 12 },
  { pattern: /milk|curd|yogurt|lassi|shake|smoothie/, calories: 190, protein: 9, carbs: 19, fats: 7 },
  { pattern: /oats|poha|upma|idli|dosa|pasta|noodle/, calories: 280, protein: 9, carbs: 45, fats: 7 },
  { pattern: /banana|apple|mango|fruit|orange|papaya/, calories: 110, protein: 1, carbs: 27, fats: 0 },
  { pattern: /salad|sprout|sabzi|vegetable|veg|bhaji/, calories: 160, protein: 6, carbs: 21, fats: 6 },
  { pattern: /sweet|mithai|gulab|jalebi|ice cream|cake|chocolate|biscuit/, calories: 320, protein: 5, carbs: 48, fats: 12 },
];

function formatFoodQueryName(query: string) {
  const cleaned = query.replace(/\s+/g, ' ').trim();
  return cleaned
    .split(' ')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');
}

function buildEstimatedFood(query: string): FoodAnalysis {
  const normalized = normalizeText(query);
  const matchedRule = FOOD_ESTIMATE_RULES.find((rule) => rule.pattern.test(normalized));
  const values = matchedRule || { calories: 250, protein: 12, carbs: 34, fats: 9 };

  return {
    name: formatFoodQueryName(query),
    calories: values.calories,
    protein: values.protein,
    carbs: values.carbs,
    fats: values.fats,
    description: 'Rough local estimate for one standard serving. Adjust the portion and macros if you know the exact values.',
  };
}

export function getLocalFoodSearchResults(query: string): FoodAnalysis[] {
  const normalizedQuery = normalizeText(query);
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);

  const scored = LOCAL_FOOD_LIBRARY.map((food) => {
    const name = normalizeText(food.name);
    const haystack = [food.name, food.description, food.tags.join(" ")].map(normalizeText).join(" ");
    const haystackWords = haystack.split(/[^a-z0-9]+/).filter(Boolean);
    let score = 0;

    if (name.includes(normalizedQuery)) {
      score += 6;
    }

    for (const token of tokens) {
      if (token.length < 2) {
        continue;
      }
      if (name.includes(token)) {
        score += 3;
      } else if (haystack.includes(token)) {
        score += 1;
      } else if (token.length >= 4 && haystackWords.some((word) => word.startsWith(token))) {
        score += 1;
      }
    }

    return { food, score };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.food.protein - a.food.protein)
    .slice(0, 5)
    .map((entry) => entry.food);

  const results = scored.map(({ tags: _tags, compatibleDiets: _compatibleDiets, preferredGoals: _preferredGoals, ...food }) => food);

  if (results.length === 0 && normalizedQuery) {
    return [buildEstimatedFood(query)];
  }

  return results;
}

export function getLocalFoodRecommendations(
  profile: ProfileLike,
  options: FoodRecommendationOptions = {},
): FoodRecommendation[] {
  const goal = profile.goal || "maintenance";
  const mealTypeTags = getMealTypeTags(options.mealType);
  const excluded = new Set((options.excludeNames || []).map(normalizeText));

  const ranked = LOCAL_FOOD_LIBRARY
    .filter((food) => isFoodCompatibleWithDiet(food, profile.dietPreference))
    .map((food) => {
      const goalMatch = food.preferredGoals.includes(goal) ? 4 : 0;
      const mealMatch = mealTypeTags.reduce((score, tag) => score + (food.tags.includes(tag) ? 2 : 0), 0);
      const proteinBonus = food.protein / 10;
      const calorieFit = goal === "weight-loss"
        ? -(food.calories - 350) / 120
        : goal === "muscle-gain"
          ? food.calories / 150
          : 0;
      return { food, score: goalMatch + mealMatch + proteinBonus + calorieFit };
    })
    .sort((a, b) => b.score - a.score || b.food.protein - a.food.protein);

  const preferred = ranked
    .filter(({ food }) => !excluded.has(normalizeText(food.name)))
    .map(({ food }) => food);

  const backup = ranked.map(({ food }) => food);
  const combined = [...preferred, ...backup];
  const seen = new Set<string>();

  return combined
    .filter((food) => {
      const normalizedName = normalizeText(food.name);
      if (seen.has(normalizedName)) {
        return false;
      }
      seen.add(normalizedName);
      return true;
    })
    .slice(0, 5)
    .map(({ tags: _tags, compatibleDiets: _compatibleDiets, preferredGoals: _preferredGoals, ...food }) => food);
}

export function getLocalMeditationScript(mood: string, duration: number) {
  const normalizedMood = normalizeText(mood);
  if (normalizedMood.includes("stress") || normalizedMood.includes("anx") || normalizedMood.includes("panic")) {
    return `For this ${duration}-minute session, use 4-6 breathing: inhale through your nose for four counts and exhale slowly for six. Rest your attention on the out-breath, relax your jaw, shoulders, and chest on every exhale, and if thoughts pull you away, gently label them "thinking" and return to the breath.`;
  }
  if (normalizedMood.includes("sleep") || normalizedMood.includes("insomnia") || normalizedMood.includes("bed")) {
    return `Lie down for ${duration} minutes and try 4-7-8 breathing: inhale for four, hold for seven, exhale for eight. After each round, scan your body from toes to forehead and soften each area, letting the exhale get a little longer and the thoughts get quieter.`;
  }
  if (normalizedMood.includes("tired") || normalizedMood.includes("low") || normalizedMood.includes("fatigue")) {
    return `Use this ${duration}-minute session to reset without forcing energy. Sit tall, breathe deeply into your ribs, and repeat silently on each inhale "steady" and on each exhale "recover." When the mind wanders, come back to the next full breath.`;
  }
  if (normalizedMood.includes("focus") || normalizedMood.includes("work") || normalizedMood.includes("study")) {
    return `For ${duration} minutes, keep your eyes soft and your attention on one point of your breath. When your mind drifts, gently bring it back to the word "focus," then choose one task for the next hour and start with its smallest first step.`;
  }
  if (normalizedMood.includes("angry") || normalizedMood.includes("anger") || normalizedMood.includes("frustrat")) {
    return `Sit down for ${duration} minutes with both feet on the floor and take slow, fuller breaths than feels natural. Name the feeling, notice where it sits in your body, and with each exhale let tension drop a little; after the session, write one sentence about what set it off.`;
  }
  if (normalizedMood.includes("grat") || normalizedMood.includes("happy") || normalizedMood.includes("calm")) {
    return `For ${duration} minutes, breathe naturally and bring to mind three specific things that went well today, however small. Picture each one clearly and notice how it feels in your chest before you move on to the next.`;
  }
  if (normalizedMood.includes("pain") || normalizedMood.includes("sore")) {
    return `For ${duration} minutes, breathe gently and keep your attention on the areas that feel relaxed, not on the painful area. Let the breath stay slow and even; if the pain is sharp, spreading, or getting worse, stop and see a doctor.`;
  }
  return `For the next ${duration} minutes, inhale slowly through your nose for four counts and exhale with control for six. Let the breath be the only task, and use each round to bring your body and mind back into a calm, steady rhythm.`;
}

export function getLocalNutritionStrategy(profile: ProfileLike): OptimalNutrition {
  const age = parseNumber(profile.age, 25);
  const height = parseNumber(profile.height, 170);
  const weight = parseNumber(profile.weight, 70);
  const athleteType = profile.athleteType || "general";
  const goal = profile.goal || "maintenance";
  const activityLevel = profile.activityLevel || "moderate";
  const isFemale = normalizeText(profile.gender || "").startsWith("f");

  const baseBmr = (10 * weight) + (6.25 * height) - (5 * age) + (isFemale ? -161 : 5);
  const activityMultipliers: Record<string, number> = {
    sedentary: 1.2,
    moderate: 1.45,
    active: 1.65,
    pro: 1.85,
  };

  let calories = baseBmr * (activityMultipliers[activityLevel] || 1.45);

  let proteinMultiplier = 1.7;
  let carbsMultiplier = 3.5;

  if (athleteType === "endurance") {
    proteinMultiplier = 1.6;
    carbsMultiplier = 5.0;
  } else if (athleteType === "strength") {
    proteinMultiplier = 2.0;
    carbsMultiplier = 3.2;
  } else if (athleteType === "hybrid") {
    proteinMultiplier = 1.9;
    carbsMultiplier = 4.0;
  }

  if (goal === "muscle-gain") {
    calories += 350;
    proteinMultiplier += 0.1;
    carbsMultiplier += 0.4;
  } else if (goal === "weight-loss") {
    calories -= 400;
    proteinMultiplier += 0.2;
    carbsMultiplier -= 0.8;
  } else   if (goal === "performance") {
    calories += 200;
    carbsMultiplier += 0.5;
  }

  calories = Math.max(calories, 1200);

  const protein = Math.round(weight * proteinMultiplier);
  const carbs = Math.max(120, Math.round(weight * carbsMultiplier));
  const fats = Math.max(45, Math.round((calories - ((protein * 4) + (carbs * 4))) / 9));
  const finalCalories = Math.round((protein * 4) + (carbs * 4) + (fats * 9));

  return {
    calories: finalCalories,
    protein,
    carbs,
    fats,
    reasoning: `Built from your ${activityLevel} activity level, ${athleteType} training profile, and ${getGoalLabel(goal)} target so protein stays high and carbs match your output.`,
  };
}

export function getLocalTrainingStrategy(profile: ProfileLike): OptimalTraining {
  const athleteType = profile.athleteType || "general";
  const goal = profile.goal || "maintenance";
  const activityLevel = profile.activityLevel || "moderate";
  const hasEquipment = (profile.equipment || []).some((item) => item !== "none");

  const frequencyMap: Record<string, number> = {
    sedentary: 3,
    moderate: 4,
    active: 5,
    pro: 6,
  };

  let frequency = frequencyMap[activityLevel] || 4;
  if (goal === "muscle-gain") frequency += 1;
  frequency = clamp(frequency, 3, 6);

  let focusAreas: string[];
  if (athleteType === "strength") {
    focusAreas = ["compound lifts", "upper body strength", "lower body strength", "recovery"];
  } else if (athleteType === "endurance") {
    focusAreas = ["aerobic base", "threshold work", "lower body durability", "mobility"];
  } else if (athleteType === "hybrid") {
    focusAreas = ["full body strength", "conditioning", "core stability", "mobility"];
  } else {
    focusAreas = ["full body training", "cardio base", "core work", "mobility"];
  }

  if (goal === "weight-loss") {
    focusAreas = ["full body training", "daily movement", "conditioning", "recovery"];
  }
  if (!hasEquipment) {
    focusAreas = focusAreas.map((area) => area === "compound lifts" ? "bodyweight strength" : area);
  }

  return {
    frequency,
    focusAreas,
    reasoning: `Recommended ${frequency} training days each week because your current ${activityLevel} workload and ${getGoalLabel(goal)} target respond best to steady volume, focused recovery, and repeatable sessions.`,
  };
}

function canUseExercise(exercise: LocalExerciseEntry, availableEquipment: string[]) {
  if (exercise.requiredEquipment.includes("none")) {
    return true;
  }
  return exercise.requiredEquipment.some((item) => availableEquipment.includes(item));
}

function getExerciseWeightSuggestion(profile: ProfileLike, exercise: LocalExerciseEntry) {
  if (exercise.requiredEquipment.includes("none")) {
    return "Bodyweight";
  }
  const weight = parseNumber(profile.weight, 70);
  const ratio = profile.goal === "muscle-gain" ? 0.3 : profile.goal === "weight-loss" ? 0.15 : 0.2;
  const suggested = Math.max(2.5, Math.round((weight * ratio) / 2.5) * 2.5);
  return `${suggested} kg`;
}

function getExerciseSetsAndReps(profile: ProfileLike) {
  if (profile.goal === "muscle-gain") {
    return { sets: 4, reps: 8 };
  }
  if (profile.goal === "weight-loss") {
    return { sets: 3, reps: 15 };
  }
  if (profile.athleteType === "endurance") {
    return { sets: 3, reps: 12 };
  }
  return { sets: 3, reps: 10 };
}

export function getLocalExercisePlan(profile: ProfileLike, targetMuscle?: string): ExercisePlan {
  const availableEquipment = profile.equipment && profile.equipment.length > 0 ? profile.equipment : ["none"];
  const athleteType = profile.athleteType || "general";
  const normalizedTarget = targetMuscle ? normalizeText(targetMuscle) : "";

  const matching = LOCAL_EXERCISE_LIBRARY.filter((exercise) => {
    if (!canUseExercise(exercise, availableEquipment)) {
      return false;
    }
    if (!exercise.athleteTypes.includes(athleteType) && athleteType !== "general") {
      return normalizedTarget ? exercise.targetMuscles.some((muscle) => muscle.includes(normalizedTarget)) : false;
    }
    if (!normalizedTarget) {
      return true;
    }
    return exercise.targetMuscles.some((muscle) => normalizeText(muscle).includes(normalizedTarget));
  });

  const fallbackPool = LOCAL_EXERCISE_LIBRARY.filter((exercise) => canUseExercise(exercise, availableEquipment));
  const selected = [...matching];

  for (const exercise of fallbackPool) {
    if (selected.length >= 5) {
      break;
    }
    if (!selected.some((item) => item.name === exercise.name)) {
      selected.push(exercise);
    }
  }

  const { sets, reps } = getExerciseSetsAndReps(profile);
  const exercises = selected.slice(0, 5).map((exercise) => ({
    name: exercise.name,
    duration: exercise.duration,
    intensity: exercise.intensity,
    description: exercise.description,
    targetMuscles: exercise.targetMuscles,
    sets,
    reps,
    weightSuggestion: getExerciseWeightSuggestion(profile, exercise),
  }));

  return {
    title: normalizedTarget ? `${targetMuscle} Focus Session` : "Balanced Training Session",
    exercises,
    summary: `This plan uses the equipment you have available and keeps the work aligned with your ${athleteType} profile and ${getGoalLabel(profile.goal)} target.`,
  };
}

export function getLocalWellnessInsight(profile: ProfileLike, logs: any[], exercises: any[], steps: number) {
  const stepGoal = profile.dailyStepGoal || 10000;
  const proteinGoal = profile.dailyProteinGoal || 140;
  const calorieGoal = profile.dailyCalorieGoal || 2200;
  const totalProtein = logs.reduce((sum, log) => sum + (Number(log.protein) || 0), 0);
  const totalCalories = logs.reduce((sum, log) => sum + (Number(log.calories) || 0), 0);
  const workoutCount = exercises.length;
  const goalLabel = getGoalLabel(profile.goal);
  const nextMeal = getLocalFoodRecommendations(profile)[0]?.name || "a protein-rich meal";
  const notes: string[] = [];

  if (logs.length === 0) {
    notes.push(`Nothing is logged yet today, so start with your next meal and keep protein moving toward ${proteinGoal}g.`);
  } else if (totalProtein < proteinGoal * 0.7) {
    notes.push(`Protein is at about ${Math.round(totalProtein)}g of ${proteinGoal}g, so add ${nextMeal} or a protein shake to catch up.`);
  } else if (totalProtein >= proteinGoal) {
    notes.push(`Protein is already at ${Math.round(totalProtein)}g, which hits your ${proteinGoal}g target and protects recovery.`);
  } else {
    notes.push(`Protein is at ${Math.round(totalProtein)}g of ${proteinGoal}g, and a little more at your next meal will close the gap.`);
  }

  if (logs.length > 0 && totalCalories < calorieGoal * 0.6) {
    notes.push(`Calories are well below your ${calorieGoal} kcal target, so leave room for a full balanced meal instead of undereating.`);
  } else if (logs.length > 0 && totalCalories > calorieGoal * 1.1) {
    notes.push(`Calories are above your ${calorieGoal} kcal target, so keep the next meal lean with vegetables and protein.`);
  }

  if (steps >= stepGoal) {
    notes.push(`You have already passed your ${stepGoal.toLocaleString()} step goal, which makes this a strong movement day.`);
  } else if (steps < stepGoal * 0.6) {
    const stepsLeft = stepGoal - steps;
    notes.push(`Movement is still light at ${steps.toLocaleString()} of ${stepGoal.toLocaleString()} steps, so two easy walks later can close about ${Math.min(stepsLeft, 2000).toLocaleString()} of the gap.`);
  } else {
    notes.push(`Steps are at ${steps.toLocaleString()}, so one short walk later will finish the ${stepGoal.toLocaleString()} target.`);
  }

  if (workoutCount === 0) {
    notes.push(`No workout is logged yet, so a short mobility block or a 20-minute strength session would round out the day for your ${goalLabel} goal.`);
  } else {
    notes.push(`${workoutCount} workout${workoutCount > 1 ? "s" : ""} logged, so focus on hydration and a calm wind-down tonight for recovery.`);
  }

  return notes.slice(0, 3).join(" ");
}

export function getLocalCoachReply(
  message: string,
  profile: ProfileLike,
  currentSteps = 0,
  history: CoachHistoryEntry[] = [],
) {
  const normalized = normalizeText(message);
  const nutrition = getLocalNutritionStrategy(profile);
  const training = getLocalTrainingStrategy(profile);
  const stepGoal = profile.dailyStepGoal || 10000;
  const proteinGoal = profile.dailyProteinGoal || nutrition.protein;
  const calorieGoal = profile.dailyCalorieGoal || nutrition.calories;
  const name = getProfileName(profile);
  const goalLabel = getGoalLabel(profile.goal);
  const stepsLeft = Math.max(stepGoal - currentSteps, 0);
  const recentReplies = getRecentCoachReplies(history);

  const pick = (options: string[]) => {
    const fresh = options.find((option) => !recentReplies.includes(sanitizeResponseText(option)));
    return fresh || options[0];
  };

  const mealSuggestion = (mealType: MealType) =>
    getLocalFoodRecommendations(profile, { mealType })[0]?.name || "a balanced protein-and-carb plate";

  if (/^(hi|hey|hello|namaste|yo|good (morning|afternoon|evening))\b/.test(normalized)) {
    return pick([
      `Hey ${name}. I am running on built-in coach presets right now, so I can still help with meals, training, recovery, and steps. Ask me about one of them, or say "what should I eat next?"`,
      `${name}, good to see you. Your targets today are about ${calorieGoal} kcal and ${proteinGoal}g protein. Tell me what you need help with and I will give you a clear next step.`,
    ]);
  }

  if (/^(thanks|thank you|thx|ok|okay|cool)\b/.test(normalized)) {
    return pick([
      `Anytime, ${name}. Use your next meal or walk as the next easy win, and keep the rest of the day simple.`,
      `You are welcome, ${name}. One more protein-rich meal and a short walk should keep today on track.`,
    ]);
  }

  if (/breakfast/.test(normalized)) {
    return `Try ${mealSuggestion("breakfast")} for breakfast. Keep it around ${Math.round(calorieGoal * 0.25)} kcal and ${Math.max(20, Math.round(proteinGoal * 0.3))}g protein so the rest of the day is easier to hit.`;
  }
  if (/lunch/.test(normalized)) {
    return `For lunch, go with ${mealSuggestion("lunch")}. Aim for about ${Math.round(calorieGoal * 0.35)} kcal and ${Math.max(25, Math.round(proteinGoal * 0.35))}g protein to keep training recovery steady.`;
  }
  if (/dinner/.test(normalized)) {
    return `For dinner, ${mealSuggestion("dinner")} is a strong option. Keep it lighter on fat and aim for ${Math.max(20, Math.round(proteinGoal * 0.3))}g protein so sleep quality stays high.`;
  }
  if (/\bsnack|sweet|craving|evening hunger/.test(normalized)) {
    return `Pick ${mealSuggestion("snack")} when a craving hits. A protein-first snack keeps you full and protects your ${proteinGoal}g daily protein target.`;
  }
  if (/water|hydrat|drink|thirst/.test(normalized)) {
    const waterGoal = Math.round((profile.dailyWaterGoal || 3000) / 100) / 10;
    return `Aim for about ${waterGoal} L of water today, ${name}. Spread it across the day and drink a glass before each meal. That also helps recovery and appetite control.`;
  }
  if (/bmi|body fat|overweight|underweight|ideal weight/.test(normalized)) {
    const { bmi, bmiCategory } = getBMIData(profile);
    return `Your BMI from your profile is ${bmi} (${bmiCategory}), ${name}. BMI is only a rough guide, so use weight trend and training performance as your main signals while keeping around ${calorieGoal} kcal and ${proteinGoal}g protein.`;
  }
  if (/fast|fasting|intermittent/.test(normalized)) {
    return `Fasting can work if it fits your routine, ${name}. Keep your full daily protein (${proteinGoal}g) inside the eating window, and drink plenty of water during the fast. If you feel dizzy or weak, eat and reassess.`;
  }
  if (/supplement|creatine|vitamin|whey|protein powder/.test(normalized)) {
    return `Food first, then simple basics like whey to close your ${proteinGoal}g protein gap and creatine monohydrate at 5g daily if you tolerate it. Ask a doctor or dietitian before starting any new supplement, especially with health conditions or medication.`;
  }
  if (/pain|injur|hurt|sore|ache|sprain|strain/.test(normalized)) {
    return `For mild soreness, take an easy walk, stretch gently, and keep protein high. If the pain is sharp, swelling appears, or it lasts more than a few days, stop training that area and see a doctor or physio.`;
  }
  if (/sleep|insomnia|wind down|bedtime/.test(normalized)) {
    return `Protect your sleep like a workout, ${name}. Finish your last big meal 2 to 3 hours before bed, dim screens 30 minutes early, and try 5 minutes of slow breathing. Better sleep will lift recovery, appetite control, and training output.`;
  }
  if (/stress|anx|calm|meditat|mindful|mood/.test(normalized)) {
    return `Take 5 minutes of slow breathing now: four counts in, six counts out, with a relaxed jaw and shoulders. If stress keeps building or affects sleep and mood for weeks, talk to a qualified professional.`;
  }
  if (/weight loss|fat loss|lose (weight|fat)|\bcut\b|\blean\b|deficit/.test(normalized)) {
    return `For fat loss, stay near ${calorieGoal} kcal with about ${proteinGoal}g protein and keep the deficit gentle. Add ${stepGoal.toLocaleString()} steps most days and 2 to 3 strength sessions so you lose fat without losing muscle.`;
  }
  if (/muscle|bulk|gain|mass|surplus|hypertrophy/.test(normalized)) {
    return `For muscle gain, aim for about ${calorieGoal} kcal and ${proteinGoal}g protein with a small surplus. Train ${training.frequency} days per week with progressive overload and keep the scale climbing slowly, around 0.25 to 0.5 kg per week.`;
  }
  if (/cardio|\brun\b|running|jog|endurance|cycle|swim/.test(normalized)) {
    return `${name}, build cardio with 2 easy sessions plus 1 harder session each week. Keep most running or cycling easy enough to talk, and add the intensity only after easy volume feels comfortable.`;
  }
  if (/mobility|stretch|warm.?up|cool.?down|flexib/.test(normalized)) {
    return `Do 5 to 8 minutes of easy movement before training and save static stretches for after. Focus on hips, hamstrings, shoulders, and ankles, and hold each stretch for 30 seconds without bouncing.`;
  }
  if (/step|walk|move|movement/.test(normalized)) {
    if (stepsLeft === 0) {
      return `You have already hit your ${stepGoal.toLocaleString()} step goal today, ${name}. Keep the evening easy and let recovery finish the job.`;
    }
    return `You are at ${currentSteps.toLocaleString()} steps, ${name}, with ${stepsLeft.toLocaleString()} left to reach ${stepGoal.toLocaleString()}. Split the rest into two or three easy 10-minute walks so it feels small and does not hurt recovery.`;
  }
  if (/protein|calorie|macro|food|eat|meal|diet|nutrition/.test(normalized)) {
    return `Aim for about ${calorieGoal} kcal with ${proteinGoal}g protein, ${nutrition.carbs}g carbs, and ${nutrition.fats}g fats today, ${name}. A smart next meal is ${getLocalFoodRecommendations(profile)[0]?.name || "a balanced protein-and-carb plate"} to support your ${goalLabel} goal.`;
  }
  if (/workout|training|lift|gym|exercise|routine|plan/.test(normalized)) {
    return `A good structure for you is ${training.frequency} training days each week focused on ${training.focusAreas.slice(0, 3).join(", ")}. Use ${training.focusAreas[0]} as the base, add a small amount of weight or reps over time, and keep 48 hours between hard sessions for the same muscle group.`;
  }
  if (/motivat|lazy|consisten|habit|give up|\bskip\b|procrastinat/.test(normalized)) {
    return `Start ridiculously small, ${name}: one planned meal and a 10-minute walk today. Consistency beats perfect days, and your ${goalLabel} goal will come from repeating simple wins for weeks.`;
  }

  return pick([
    `${name}, for your ${profile.athleteType || "general"} profile and ${goalLabel} goal, keep the basics steady: about ${calorieGoal} kcal, ${proteinGoal}g protein, and ${stepsLeft > 0 ? `${stepsLeft.toLocaleString()} more steps` : "your step goal already done"}. Ask me about meals, workouts, recovery, or sleep and I will get more specific.`,
    `Here is your quick snapshot, ${name}: ${calorieGoal} kcal, ${proteinGoal}g protein, ${training.frequency} training days per week, and ${stepGoal.toLocaleString()} steps a day. Ask about food, training, sleep, or stress and I will give you a clear next step.`,
  ]);
}

export function getLocalProgressAnalysis(profile: ProfileLike, healthData: any[]) {
  const validWeights = healthData
    .map((entry) => Number(entry?.weight))
    .filter((value) => Number.isFinite(value) && value > 0);

  if (validWeights.length < 2) {
    return `You need a little more logged data before trend analysis gets sharp, so focus on consistent weight and step logging this week. In the meantime, keep nutrition steady around your current ${getGoalLabel(profile.goal)} goal.`;
  }

  const firstWeight = validWeights[0];
  const lastWeight = validWeights[validWeights.length - 1];
  const delta = Number((lastWeight - firstWeight).toFixed(1));
  const absDelta = Math.abs(delta);

  if (profile.goal === "weight-loss") {
    if (delta <= -0.2) {
      return `Your weight is down ${absDelta} kg over this window, which is a good fat-loss trend. Keep protein high and avoid making the deficit more aggressive unless progress stalls for another two weeks.`;
    }
    if (delta >= 0.2) {
      return `Your weight is up ${delta} kg over this window, so check portion accuracy and daily movement before cutting calories harder. Keep logging every meal so the trend is real and not a single heavy day.`;
    }
    return `Your scale trend looks flat for fat loss, so tighten calorie consistency and add a little daily movement before making major diet changes.`;
  }

  if (profile.goal === "muscle-gain") {
    if (delta >= 0.2) {
      return `Your bodyweight is up ${delta} kg over this window, which supports a muscle-gain phase. Hold that surplus steady and push training performance instead of chasing faster scale changes.`;
    }
    if (delta <= -0.2) {
      return `Your weight is down ${absDelta} kg, which is below a muscle-gain surplus. Add about 150 to 250 kcal per day with one more protein-forward meal and keep training volume steady.`;
    }
    return `Your weight trend is fairly flat for a muscle-gain goal. Add about 150 to 250 kcal per day and keep protein high so the scale moves slowly without overshooting.`;
  }

  if (absDelta >= 1) {
    return `Your weight moved ${delta > 0 ? "up" : "down"} ${absDelta} kg over this window. For a maintenance or performance goal, aim to keep changes within about 1 kg and adjust calories only if the trend keeps going the same way.`;
  }

  return `Your recent trend is stable within ${absDelta} kg, which is useful for maintenance and performance work. Keep logging consistently so you can adjust only when the data shows a real shift.`;
}

function mergeFoodSearchResults(primary: FoodAnalysis[], fallback: FoodAnalysis[]) {
  const mergedResults: FoodAnalysis[] = [];
  const seenNames = new Set<string>();

  [...primary, ...fallback].forEach((item) => {
    const normalizedName = normalizeText(item.name);
    if (seenNames.has(normalizedName)) {
      return;
    }

    seenNames.add(normalizedName);
    mergedResults.push(item);
  });

  return mergedResults.slice(0, 5);
}

export async function analyzeFoodImage(base64Image: string): Promise<FoodAnalysis | null> {
  if (!hasAiAccess()) {
    throw new Error("Photo analysis needs a valid online AI connection.");
  }

  try {
    const ai = requireAiClient();
    const response = await generateFastContent(ai, {
      model: "gemini-2.5-flash-preview",
      contents: [
        {
          parts: [
            { text: "Identify the food in this image, especially Indian food. Provide estimated nutritional information (calories, protein, carbs, fats) for a standard serving. Return the data in JSON format." },
            { inlineData: { mimeType: "image/jpeg", data: base64Image } }
          ]
        }
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            calories: { type: Type.NUMBER },
            protein: { type: Type.NUMBER },
            carbs: { type: Type.NUMBER },
            fats: { type: Type.NUMBER },
            description: { type: Type.STRING }
          },
          required: ["name", "calories", "protein", "carbs", "fats"]
        }
      }
    }, { maxOutputTokens: 220, timeout: 12000 });

    return safeParseJson<FoodAnalysis>(response.text) || null;
  } catch (error) {
    console.error("Error analyzing food image:", error);
    return null;
  }
}

export async function searchFood(query: string): Promise<FoodAnalysis[]> {
  const localResults = getLocalFoodSearchResults(query);

  if (!hasAiAccess()) {
    return localResults;
  }

  const cacheKey = getAiCacheKey('food-search', { query: query.trim().toLowerCase() });

  return withAiCache(
    cacheKey,
    async () => {
      const ai = requireAiClient();
      const response = await generateFastContent(ai, {
        model: "gemini-3-flash-preview",
        contents: `Search for nutritional information for: ${query}. Focus on Indian food if applicable. Return a list of up to 5 matching items with their macros (calories, protein, carbs, fats).`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                calories: { type: Type.NUMBER },
                protein: { type: Type.NUMBER },
                carbs: { type: Type.NUMBER },
                fats: { type: Type.NUMBER },
                description: { type: Type.STRING }
              },
              required: ["name", "calories", "protein", "carbs", "fats"]
            }
          }
        }
      }, { maxOutputTokens: 420 });

      const parsed = safeParseJson<FoodAnalysis[]>(response.text);
      if (!parsed?.length) {
        throw new Error('Food search returned no usable AI results.');
      }

      return mergeFoodSearchResults(parsed, localResults);
    },
    {
      fallbackValue: localResults,
      cacheFallback: localResults.length > 0,
      successTtlMs: 20 * 60 * 1000,
    },
  );
}

export async function generateExercisePlan(profile: ProfileLike, targetMuscle?: string): Promise<ExercisePlan | null> {
  const localPlan = getLocalExercisePlan(profile, targetMuscle);

  if (!hasAiAccess()) {
    return localPlan;
  }

  const cacheKey = getAiCacheKey('exercise-plan', {
    profile,
    targetMuscle: targetMuscle || 'full-body',
  });

  return withAiCache(
    cacheKey,
    async () => {
      const ai = requireAiClient();
      const { bmi, bmiCategory } = getBMIData(profile);

      const prompt = `Generate a personalized exercise plan for a user with the following profile:
      Age: ${profile.age}
      Height: ${profile.height}cm
      Weight: ${profile.weight}kg
      BMI: ${bmi} (${bmiCategory})
      Athlete Type: ${profile.athleteType}
      Goal: ${profile.goal}
      Activity Level: ${profile.activityLevel}
      Available Equipment: ${profile.equipment?.join(", ") || "None"}
      Target Muscle Group: ${targetMuscle || "Full Body"}
      
      The plan should include 4-6 specific exercises with duration, intensity, a brief description, and a list of target muscles.
      Also suggest optimal Sets, Reps, and Weight (if applicable) for each exercise based on their goal and athlete type.
      CRITICAL: Only suggest exercises that can be performed with the "Available Equipment".
      Focus on their specific goal, athlete type, and target muscle group. Return the data in JSON format.`;

      const response = await generateFastContent(ai, {
        model: "gemini-3-flash-preview",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              exercises: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    duration: { type: Type.STRING },
                    intensity: { type: Type.STRING },
                    description: { type: Type.STRING },
                    targetMuscles: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING }
                    },
                    sets: { type: Type.NUMBER },
                    reps: { type: Type.NUMBER },
                    weightSuggestion: { type: Type.STRING }
                  },
                  required: ["name", "duration", "intensity", "description", "targetMuscles", "sets", "reps", "weightSuggestion"]
                }
              },
              summary: { type: Type.STRING }
            },
            required: ["title", "exercises", "summary"]
          }
        }
      }, { maxOutputTokens: 560, timeout: 9000 });

      const parsed = safeParseJson<ExercisePlan>(response.text);
      if (!parsed?.exercises?.length) {
        throw new Error('Exercise plan returned no usable AI output.');
      }

      return parsed;
    },
    {
      fallbackValue: localPlan,
      cacheFallback: Boolean(localPlan),
      successTtlMs: 20 * 60 * 1000,
    },
  );
}

export async function generateFoodRecommendations(
  profile: ProfileLike,
  options: FoodRecommendationOptions = {},
): Promise<FoodRecommendation[]> {
  const localRecommendations = getLocalFoodRecommendations(profile, options);

  if (!hasAiAccess()) {
    return localRecommendations;
  }

  const cacheKey = getAiCacheKey('food-recommendations', { profile, options });

  return withAiCache(
    cacheKey,
    async () => {
      const ai = requireAiClient();
      const { bmi, bmiCategory } = getBMIData(profile);
      const mealTypeLabel = getMealTypeLabel(options.mealType);
      const excludedNames = options.excludeNames?.filter(Boolean) || [];

      const prompt = `Generate 3-5 healthy ${mealTypeLabel} suggestions for a user with the following profile:
      Age: ${profile.age}
      Height: ${profile.height}cm
      Weight: ${profile.weight}kg
      BMI: ${bmi} (${bmiCategory})
      Athlete Type: ${profile.athleteType}
      Diet Preference: ${profile.dietPreference} (Crucial: Must strictly follow this preference - Veg, Non-Veg, Vegan, etc.)
      Goal: ${profile.goal}
      Activity Level: ${profile.activityLevel}
      Target Meal: ${mealTypeLabel}
      Avoid repeating or closely paraphrasing any of these previous suggestion names: ${excludedNames.length ? excludedNames.join(', ') : 'none'}.
      
      Keep each recommendation practical, natural, and short. Each description must be a single concise sentence.
      Include realistic calorie estimates and useful macro values.
      Provide recommendations that are culturally relevant (focus on Indian food if applicable) and help them reach their goal while considering their BMI status. Return the data in JSON format.`;

      const response = await generateFastContent(ai, {
        model: "gemini-3-flash-preview",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                calories: { type: Type.NUMBER },
                protein: { type: Type.NUMBER },
                carbs: { type: Type.NUMBER },
                fats: { type: Type.NUMBER },
                description: { type: Type.STRING },
                dietType: { type: Type.STRING }
              },
              required: ["name", "calories", "protein", "carbs", "fats", "description", "dietType"]
            }
          }
        }
      }, { maxOutputTokens: 420, temperature: 0.72 });

      const parsed = safeParseJson<FoodRecommendation[]>(response.text);
      const cleaned = dedupeFoodRecommendations(parsed || [], excludedNames).map((item) => ({
        ...item,
        description: sanitizeResponseText(item.description),
      }));

      if (!cleaned.length) {
        throw new Error('Food recommendations returned no usable AI output.');
      }

      return cleaned;
    },
    {
      fallbackValue: localRecommendations,
      cacheFallback: localRecommendations.length > 0,
      successTtlMs: 30 * 60 * 1000,
    },
  );
}

export async function getWellnessInsights(profile: ProfileLike, logs: any[], exercises: any[], steps: number): Promise<string> {
  const localInsight = getLocalWellnessInsight(profile, logs, exercises, steps);

  if (!hasAiAccess()) {
    return localInsight;
  }

  const cacheKey = getAiCacheKey('wellness-insights', {
    profile,
    logs: logs.slice(0, 5),
    exercises: exercises.slice(0, 5),
    steps,
  });

  return withAiCache(
    cacheKey,
    async () => {
      const ai = requireAiClient();
      const { bmi, bmiCategory } = getBMIData(profile);

      const prompt = `As an AI Wellness Coach, analyze the following data for a user:
      Profile: ${JSON.stringify({ ...profile, bmi, bmiCategory })}
      Recent Food Logs: ${JSON.stringify(logs.slice(0, 5))}
      Recent Exercises: ${JSON.stringify(exercises.slice(0, 5))}
      Today's Steps: ${steps} (Goal: ${profile.dailyStepGoal || 10000})
      
      Provide a concise (2-3 sentences) insight or encouragement for the user to help them reach their goal. Focus on actionable advice based on their physical metrics (Age, BMI Category, etc.) and their daily activity (steps).`;

      const response = await generateFastContent(ai, {
        model: "gemini-3-flash-preview",
        contents: prompt,
      }, { maxOutputTokens: 180 });

      if (!response.text?.trim()) {
        throw new Error('Wellness insight came back empty.');
      }

      return response.text;
    },
    {
      fallbackValue: localInsight,
      cacheFallback: true,
      successTtlMs: 3 * 60 * 1000,
      fallbackTtlMs: 20 * 1000,
    },
  );
}

export async function chatWithCoach(message: string, profile: ProfileLike, history: CoachHistoryEntry[], currentSteps?: number): Promise<string> {
  const localReply = getLocalCoachReply(message, profile, currentSteps, history);

  if (!hasAiAccess()) {
    return localReply;
  }

  const recentHistory = history.slice(-8);
  const cacheKey = getAiCacheKey('coach-chat', {
    message,
    profile,
    recentHistory,
    currentSteps,
  });

  return withAiCache(
    cacheKey,
    async () => {
      const ai = requireAiClient();
      const { bmi, bmiCategory } = getBMIData(profile);
      const recentCoachReplies = getRecentCoachReplies(recentHistory);
      const profileName = getProfileName(profile);

      const chat = ai.chats.create({
        model: "gemini-3-flash-preview",
        config: buildFastAiConfig({
          systemInstruction: `You are the Pace Fuel Coach, a sharp but warm AI coach for fitness, nutrition, and recovery.
          User name: ${profileName}.
          User Profile: ${JSON.stringify({ ...profile, bmi, bmiCategory })}.
          Today's Activity: ${currentSteps ? `${currentSteps} steps` : "Not tracked yet"}.
          
          Core behavior rules:
          - Sound natural, specific, and varied.
          - Do not repeat the same advice, sentence openings, or wording from recent coach replies.
          - If the user asks a follow-up, build on the conversation instead of restarting from scratch.
          - Tailor advice using their age, BMI category, height, weight, goal, activity level, and today's steps.
          - Keep responses concise: 2 to 4 short sentences max.
          - Give one clear next step whenever possible.
          - If asked for medical diagnosis or treatment, briefly advise professional care.
          
          Recent coach replies to avoid repeating:
          ${recentCoachReplies.length ? recentCoachReplies.map((reply, index) => `${index + 1}. ${reply}`).join('\n') : 'None yet.'}`,
        }, { maxOutputTokens: 240, timeout: 8000, temperature: 0.7 }),
        history: recentHistory,
      });

      const response = await chat.sendMessage({ message });
      if (!response.text?.trim()) {
        throw new Error('Coach chat came back empty.');
      }

      return sanitizeResponseText(response.text);
    },
    {
      fallbackValue: localReply,
      cacheFallback: true,
      successTtlMs: 2 * 60 * 1000,
      fallbackTtlMs: 20 * 1000,
    },
  );
}

export async function generateMeditationScript(mood: string, duration: number): Promise<string> {
  const localScript = getLocalMeditationScript(mood, duration);

  if (!hasAiAccess()) {
    return localScript;
  }

  const cacheKey = getAiCacheKey('meditation-script', { mood: mood.trim().toLowerCase(), duration });

  return withAiCache(
    cacheKey,
    async () => {
      const ai = requireAiClient();
      const prompt = `Generate a short meditation script or focus area for a ${duration}-minute session.
      The user's current mood/focus is: ${mood}.
      Provide a calming, supportive message and a specific technique (e.g., box breathing, visualization).
      Keep it under 100 words.`;

      const response = await generateFastContent(ai, {
        model: "gemini-3-flash-preview",
        contents: prompt,
      }, { maxOutputTokens: 140 });

      if (!response.text?.trim()) {
        throw new Error('Meditation script came back empty.');
      }

      return response.text;
    },
    {
      fallbackValue: localScript,
      cacheFallback: true,
      successTtlMs: 12 * 60 * 1000,
    },
  );
}

export async function getDetailedProgressAnalysis(profile: ProfileLike, healthData: any[]): Promise<string> {
  const localAnalysis = getLocalProgressAnalysis(profile, healthData);

  if (!hasAiAccess()) {
    return localAnalysis;
  }

  const cacheKey = getAiCacheKey('progress-analysis', {
    profile,
    healthData,
  });

  return withAiCache(
    cacheKey,
    async () => {
      const ai = requireAiClient();
      const { bmi, bmiCategory } = getBMIData(profile);

      const prompt = `As an AI Sports Scientist, analyze the following weekly performance data for an athlete:
      Profile: ${JSON.stringify({ ...profile, bmi, bmiCategory })}
      Weekly Data: ${JSON.stringify(healthData)}
      
      Provide a highly specific, actionable recommendation (1-2 sentences) regarding their macro split or training intensity based on the trends in the data and their physical status (BMI Category, Age).
      Focus on helping them reach their goal: ${profile.goal}.`;

      const response = await generateFastContent(ai, {
        model: "gemini-3-flash-preview",
        contents: prompt,
      }, { maxOutputTokens: 180 });

      if (!response.text?.trim()) {
        throw new Error('Detailed progress analysis came back empty.');
      }

      return response.text;
    },
    {
      fallbackValue: localAnalysis,
      cacheFallback: true,
      successTtlMs: 10 * 60 * 1000,
    },
  );
}

export async function getOptimalNutritionStrategy(profile: ProfileLike): Promise<OptimalNutrition | null> {
  const localStrategy = getLocalNutritionStrategy(profile);

  if (!hasAiAccess()) {
    return localStrategy;
  }

  const cacheKey = getAiCacheKey('nutrition-strategy', profile);

  return withAiCache(
    cacheKey,
    async () => {
      const ai = requireAiClient();
      const { bmi, bmiCategory } = getBMIData(profile);

      const prompt = `As an expert Sports Nutritionist, determine the optimal daily calorie and macro-nutrient goals for an athlete with the following profile:
      Age: ${profile.age}
      Height: ${profile.height}cm
      Weight: ${profile.weight}kg
      BMI: ${bmi} (${bmiCategory})
      Athlete Type: ${profile.athleteType}
      Goal: ${profile.goal}
      Activity Level: ${profile.activityLevel}
      Diet Preference: ${profile.dietPreference}
      
      Calculate the precise Calories (kcal), Protein (g), Carbs (g), and Fats (g) they should aim for daily.
      Provide a brief (1 sentence) reasoning for these specific numbers based on their physical metrics and goal.
      Return the data in JSON format.`;

      const response = await generateFastContent(ai, {
        model: "gemini-3-flash-preview",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              calories: { type: Type.NUMBER },
              protein: { type: Type.NUMBER },
              carbs: { type: Type.NUMBER },
              fats: { type: Type.NUMBER },
              reasoning: { type: Type.STRING }
            },
            required: ["calories", "protein", "carbs", "fats", "reasoning"]
          }
        }
      }, { maxOutputTokens: 220 });

      const parsed = safeParseJson<OptimalNutrition>(response.text);
      if (!parsed) {
        throw new Error('Nutrition strategy returned no usable AI output.');
      }

      return parsed;
    },
    {
      fallbackValue: localStrategy,
      cacheFallback: Boolean(localStrategy),
      successTtlMs: 60 * 60 * 1000,
    },
  );
}

export async function getOptimalTrainingStrategy(profile: ProfileLike): Promise<OptimalTraining | null> {
  const localStrategy = getLocalTrainingStrategy(profile);

  if (!hasAiAccess()) {
    return localStrategy;
  }

  const cacheKey = getAiCacheKey('training-strategy', profile);

  return withAiCache(
    cacheKey,
    async () => {
      const ai = requireAiClient();
      const { bmi, bmiCategory } = getBMIData(profile);

      const prompt = `As an elite Performance Coach, recommend the optimal training frequency and focus for an athlete with the following profile:
      Age: ${profile.age}
      Height: ${profile.height}cm
      Weight: ${profile.weight}kg
      BMI: ${bmi} (${bmiCategory})
      Athlete Type: ${profile.athleteType}
      Goal: ${profile.goal}
      Activity Level: ${profile.activityLevel}
      Available Equipment: ${profile.equipment?.join(", ") || "None"}
      
      Recommend:
      1. Optimal training frequency (days per week).
      2. Focus areas (muscle groups or performance aspects).
      3. Detailed reasoning for these choices.
      
      Return the data in JSON format.`;

      const response = await generateFastContent(ai, {
        model: "gemini-3-flash-preview",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              frequency: { type: Type.NUMBER },
              focusAreas: { type: Type.ARRAY, items: { type: Type.STRING } },
              reasoning: { type: Type.STRING }
            },
            required: ["frequency", "focusAreas", "reasoning"]
          }
        }
      }, { maxOutputTokens: 260 });

      const parsed = safeParseJson<OptimalTraining>(response.text);
      if (!parsed) {
        throw new Error('Training strategy returned no usable AI output.');
      }

      return parsed;
    },
    {
      fallbackValue: localStrategy,
      cacheFallback: Boolean(localStrategy),
      successTtlMs: 60 * 60 * 1000,
    },
  );
}
