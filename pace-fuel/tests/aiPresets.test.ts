import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  analyzeFoodImage,
  chatWithCoach,
  getLocalCoachReply,
  getLocalExercisePlan,
  getLocalFoodRecommendations,
  getLocalFoodSearchResults,
  getLocalMeditationScript,
  getLocalNutritionStrategy,
  getLocalProgressAnalysis,
  getLocalWellnessInsight,
} from '../src/services/aiService';

delete process.env.GEMINI_API_KEY;
delete process.env.VITE_GEMINI_API_KEY;

const profile = {
  displayName: 'Aarav Sharma',
  gender: 'male',
  age: 26,
  height: 176,
  weight: 72,
  athleteType: 'hybrid',
  goal: 'muscle-gain',
  activityLevel: 'active',
  dietPreference: 'north-indian',
  equipment: ['dumbbells', 'bench'],
  dailyCalorieGoal: 2450,
  dailyProteinGoal: 155,
  dailyCarbsGoal: 285,
  dailyFatsGoal: 72,
  dailyStepGoal: 10000,
  dailyWaterGoal: 3500,
};

test('coach answers without an API key', async () => {
  const reply = await chatWithCoach('What should I eat for lunch?', profile, [], 4000);
  assert.ok(reply.length > 20);
  assert.match(reply, /lunch/i);
  assert.match(reply, /\d+/);
});

test('coach handles many preset topics', () => {
  const questions = [
    'hi',
    'What should I eat for breakfast?',
    'dinner idea?',
    'I want a snack',
    'How much water should I drink?',
    'What is my BMI?',
    'Can I do intermittent fasting?',
    'Should I take creatine?',
    'My knee hurts after running',
    'I cannot sleep well',
    'I feel stressed',
    'How do I lose weight?',
    'How do I build muscle?',
    'Give me a cardio plan',
    'Best mobility routine?',
    'How many steps do I still need?',
    'How much protein do I need?',
    'Give me a workout plan',
    'I feel lazy and lose motivation',
    'Tell me something useful',
  ];

  for (const question of questions) {
    const reply = getLocalCoachReply(question, profile, 4000);
    assert.ok(reply.length > 20, `Empty reply for: ${question}`);
  }

  assert.match(getLocalCoachReply('How much protein do I need?', profile), /155g/);
  assert.match(getLocalCoachReply('Can I do intermittent fasting?', profile), /protein/i);
  assert.match(getLocalCoachReply('My knee hurts after running', profile), /doctor|physio/i);
});

test('coach does not repeat the previous preset reply', () => {
  const first = getLocalCoachReply('hi', profile);
  const history = [{ role: 'model' as const, parts: [{ text: first }] }];
  const second = getLocalCoachReply('hi', profile, 0, history);
  assert.notEqual(first, second);
});

test('nutrition strategy gives sensible macros and respects goal', () => {
  const gain = getLocalNutritionStrategy(profile);
  const lose = getLocalNutritionStrategy({ ...profile, goal: 'weight-loss' });

  assert.ok(gain.calories > 1500);
  assert.ok(gain.protein > 100);
  assert.ok(gain.carbs > 0);
  assert.ok(gain.fats > 0);
  assert.ok(gain.calories > lose.calories);
  assert.ok(lose.calories >= 1200);
});

test('food search finds local foods and estimates unknown foods', () => {
  const paneer = getLocalFoodSearchResults('paneer');
  assert.ok(paneer.length > 0);
  assert.match(paneer[0].name, /paneer/i);

  const fuzzy = getLocalFoodSearchResults('chick');
  assert.ok(fuzzy.some((item) => /chicken/i.test(item.name)));

  const unknown = getLocalFoodSearchResults('mystery stew');
  assert.equal(unknown.length, 1);
  assert.equal(unknown[0].name, 'Mystery Stew');
  assert.ok(unknown[0].calories > 0);
});

test('food recommendations follow diet and avoid excluded names', () => {
  const vegan = getLocalFoodRecommendations({ ...profile, dietPreference: 'vegan' }, { mealType: 'snack' });
  assert.ok(vegan.length > 0);
  for (const item of vegan) {
    assert.notEqual(item.dietType, 'Non-Veg');
  }

  const first = getLocalFoodRecommendations(profile, { mealType: 'lunch' })[0];
  const next = getLocalFoodRecommendations(profile, {
    mealType: 'lunch',
    excludeNames: [first.name],
  });
  assert.ok(next.length > 0);
  assert.notEqual(next[0].name, first.name);
});

test('exercise plan uses only available equipment', () => {
  const bodyweight = getLocalExercisePlan({ ...profile, equipment: ['none'] });
  assert.ok(bodyweight.exercises.length > 0);
  for (const exercise of bodyweight.exercises) {
    assert.equal(exercise.weightSuggestion, 'Bodyweight');
  }

  const chest = getLocalExercisePlan(profile, 'chest');
  assert.match(chest.title, /chest/i);
  assert.ok(chest.exercises.length > 0);
});

test('wellness insight reflects logs, steps, and workouts', () => {
  const emptyDay = getLocalWellnessInsight(profile, [], [], 1200);
  assert.match(emptyDay, /Nothing is logged yet/i);
  assert.match(emptyDay, /protein/i);

  const lowDay = getLocalWellnessInsight(profile, [{ calories: 900, protein: 60 }], [], 1200);
  assert.match(lowDay, /1,200/);
  assert.match(lowDay, /well below/i);

  const fullDay = getLocalWellnessInsight(
    profile,
    [{ calories: 2400, protein: 160 }],
    [{ name: 'Bench Press' }],
    11000,
  );
  assert.match(fullDay, /passed your 10,000 step goal/i);
  assert.match(fullDay, /1 workout logged/i);
});

test('meditation preset covers common moods', () => {
  assert.match(getLocalMeditationScript('cannot sleep', 10), /4-7-8/);
  assert.match(getLocalMeditationScript('stress at work', 5), /4-6/);
  assert.ok(getLocalMeditationScript('just relax', 5).length > 30);
});

test('progress analysis reads the weight trend', () => {
  const losing = getLocalProgressAnalysis(
    { ...profile, goal: 'weight-loss' },
    [{ weight: 75 }, { weight: 74 }, { weight: 73 }],
  );
  assert.match(losing, /down 2 kg/i);

  const short = getLocalProgressAnalysis(profile, [{ weight: 72 }]);
  assert.match(short, /more logged data/i);
});

test('photo analysis fails with a clear message when there is no key', async () => {
  await assert.rejects(() => analyzeFoodImage('base64'), /online AI connection/i);
});
