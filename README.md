<div align="center">

# PaceFuel

### AI wellness, built for how India eats and trains

A full-stack app that tracks your food, training and recovery, powered by Google Gemini and Firebase.

</div>

---

## Why PaceFuel

Most fitness apps assume a Western plate and a fully equipped gym. They don't know what a dosa is, and their food databases have never seen a home-cooked dal.

PaceFuel starts from what you actually eat and the equipment you actually have. Your meals, workouts, sleep, stress and goals feed one system, so the advice you get is based on your own data.

- **Photograph your lunch.** Rice, sambar and papad: the AI identifies each item, estimates the macros and logs it in two taps.
- **Set a goal.** Lose fat, build muscle, improve performance or feel better. PaceFuel builds a plan around your equipment, schedule and athlete type.
- **Ask your coach.** It reads your logs first, so it knows you trained legs yesterday and are short on protein today.
- **See where you stand.** A daily health score, weekly trends and a muscle recovery map show what to adjust.

---

## Features

### 📸 Food analysis for Indian meals
Snap a photo and Gemini 2.5 Flash returns a macro breakdown in seconds. The prompts are written for Indian cuisine: dal, biryani, chole bhature, paneer butter masala, idli sambar, pav bhaji, regional dishes and street food, with separate estimates for home-cooked and restaurant portions.

### 🏋️ Workout plan generator
Choose your athlete type (endurance, strength, hybrid or general fitness), equipment, training frequency and goal. Gemini generates a multi-week plan with exercises, sets, reps, rest periods and progression notes.

### 🤖 Wellness coach
Before each conversation, the coach reads your recent food logs, hydration, training volume and wellness scores. Ask why you feel sluggish and it answers from your numbers.

### 📊 Analytics and personal bests
Weekly charts for calories, weight and workout volume, a personal-best board for every tracked lift, and trend analysis that surfaces patterns such as under-eating on rest days.

### 🗺️ Muscle map
An interactive SVG body map showing which muscle groups you've trained, at what volume, and how recovered they are.

### 💧 Daily tracking
- Meals (breakfast, lunch, dinner, snacks)
- Water, with a daily goal
- Supplements and vitamins, with daily check-off
- Steps, entered manually or counted by AutoStepTracker
- Bodyweight
- Meditation, sleep and stress

### 🧘 Recovery
A meditation timer with AI-generated scripts matched to your mood, plus stress tracking and sleep quality scoring. Recovery counts as part of performance.

### 🌐 Health score
A daily score from 0 to 100, based on calorie balance, hydration, steps and mindfulness. The coach uses it as context for its advice.

---

## Design

A dark, hardware-inspired interface: matte surfaces, bright accent glows, monospace data labels and tactile motion. It should feel like a performance tool.

---

## Getting Started

### Prerequisites

- Node.js 18+
- A [Firebase project](https://console.firebase.google.com)
- A [Gemini API key](https://aistudio.google.com) (the free tier works)

### Install

```bash
git clone https://github.com/your-username/pace-fuel.git
cd pace-fuel
npm install
```

### Configure

```bash
cp .env.example .env
```

Add your Gemini API key to `.env`:

```env
GEMINI_API_KEY="your-key-from-ai-studio"
```

Firebase config is already in `firebase-applet-config.json`. To use your own project, replace those values. See the [Firebase Setup Guide](./docs/FIREBASE_SETUP.md).

### Run

```bash
npm run dev
# → http://localhost:3000
```

Basic tracking works offline without a Gemini key. AI features switch on when a key is bundled or pasted into the Online Setup modal.

---

## AI Features

All AI calls go through `src/services/aiService.ts`. If the AI is unavailable or the key is missing, the rest of the app keeps working.

| Feature | Model | What it does |
|---|---|---|
| Food photo analysis | Gemini 2.5 Flash | Identifies food and estimates macros |
| Workout plans | Gemini 3 Flash | Builds multi-week plans from your profile |
| Wellness coach | Gemini 3 Flash | Coaches using your live data |
| Meditation scripts | Gemini 2.5 Flash | Writes guided scripts for your current mood |
| Performance strategy | Gemini 3 Flash | Reviews 7 days of data and suggests macro and training changes |

**Reliability**
- Results are cached in memory and localStorage for 15 minutes
- Each request has an 8-second timeout and one automatic retry
- Identical concurrent requests share a single API call
- The API key can be set at runtime, with no rebuild

More detail: [AI Features](./docs/AI_FEATURES.md)

---

## Tech Stack

| Layer | Technology | Why |
|---|---|---|
| Frontend | React 19, TypeScript 5.8 | Type safety and concurrent features |
| Build | Vite 6 | Fast HMR and optimized builds |
| Styling | Tailwind CSS 4 | Utility-first, no runtime CSS-in-JS |
| Backend | Firebase 12 (Firestore, Auth) | Real-time sync, offline support, no servers to run |
| AI | Google Gemini via `@google/genai` | Vision for food photos, multilingual support |
| Native | Capacitor 8 | One web codebase, packaged for Android |
| Animation | Framer Motion | Smooth transitions |
| Charts | Recharts | Composable, TypeScript-friendly |

---

## Project Structure

```
pace-fuel/
├── src/
│   ├── pages/
│   │   ├── Dashboard.tsx       Health score, daily summary, quick stats
│   │   ├── FoodLog.tsx         Meal log with macro breakdown
│   │   ├── AddFood.tsx         AI photo food entry
│   │   ├── Training.tsx        Exercise log and AI plan generator
│   │   ├── Wellness.tsx        Meditation, sleep, supplements, hydration
│   │   ├── Progress.tsx        Charts, trends, personal bests
│   │   ├── Strategy.tsx        AI macro and training recommendations
│   │   ├── ProfileSetup.tsx    Onboarding, goals, athlete type
│   │   └── Login.tsx           Firebase auth
│   ├── components/
│   │   ├── Layout.tsx          Shell, navigation, bottom bar
│   │   ├── MuscleMap.tsx       SVG muscle group tracker
│   │   ├── WellnessCoach.tsx   AI coach chat
│   │   └── AutoStepTracker.tsx Passive step counting
│   ├── services/
│   │   └── aiService.ts        Gemini calls, caching, retries
│   ├── firebase.ts             Firebase init and Firestore helpers
│   └── types.ts                TypeScript interfaces
├── android/                    Capacitor Android project
├── firestore.rules             Security rules
├── firebase-blueprint.json     Firestore schema reference
└── docs/
    ├── FIREBASE_SETUP.md
    ├── ANDROID_BUILD.md
    └── AI_FEATURES.md
```

---

## Firestore Schema

| Collection | Contents |
|---|---|
| `users/{uid}` | Athlete type, goals, daily targets, equipment, PRs |
| `foodLogs` | Name, macros, meal type, image URL, timestamp |
| `exercises` | Name, duration, muscle group, sets, reps, volume |
| `waterLogs` | Hydration entries |
| `wellnessSessions` | Meditation, sleep and stress sessions with scores |
| `supplementLogs` | Daily supplement check-offs |
| `stepLogs` | Daily step counts, deduplicated by `dateKey` |
| `weight_logs` | Bodyweight entries |

Security rules in `firestore.rules` isolate each user's data, with no cross-user reads or writes.

---

## Android Build

Requires Android Studio and JDK 17.

```bash
npm run build
npx cap sync android
npx cap open android
# Build → Build APK(s) in Android Studio
```

A prebuilt debug APK, `pace-fuel.apk`, is in the repo root. Full guide: [Android Build](./docs/ANDROID_BUILD.md)

---

## Scripts

```bash
npm run dev       # Dev server on :3000
npm run build     # Production build → dist/
npm run preview   # Preview the production build
npm run lint      # TypeScript type check
npm run clean     # Remove dist/
```

---

## Roadmap

- [ ] iOS optimization via Capacitor
- [ ] Google Fit and Apple Health step sync
- [ ] Offline-first Firestore persistence
- [ ] Workout and hydration reminders
- [ ] Barcode scanner for packaged food
- [ ] Hindi, Tamil and Telugu support

---

## Contributing

Read [CONTRIBUTING.md](./CONTRIBUTING.md) for branch naming, commit style and the PR checklist. Report bugs with the issue template, and suggest features in Discussions.

---

<div align="center">

[![View more of my work](https://img.shields.io/badge/View_more_of_my_work_%E2%86%92-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://portfolio-beta-gilt-29.vercel.app)

</div>
