# SpeakSteps

**SpeakSteps** is a tablet-friendly English pronunciation learning platform designed for children with special needs at **PPDK Universiti Sains Malaysia (USM)**.

## About the Project

Children with special needs often benefit from interactive, calm, and personalised approaches to develop English pronunciation skills. Without clear examples, guided practice, and consistent encouragement, building speaking confidence can be challenging—while teachers face heavy workloads manually preparing activities, managing student profiles, and tracking individual progress.

**SpeakSteps** provides an inclusive, accessible environment for both students and teachers:
- **Students** can practise English pronunciation through interactive activities, reference audio, and gentle articulation tips, earning stars and badges to stay motivated at their own pace.
- **Teachers & Administrators** can manage user accounts, classes, student profiles, learning activities, and monitor student progress through a structured portal.

**Vision:** To create an inclusive and accessible English pronunciation learning environment where children with special needs can improve their speaking skills at their own pace, while helping teachers provide structured support and track individual development.

## Tech Stack

- **Frontend:** React 19, Vite, Tailwind CSS, TypeScript
- **Backend:** Node.js, Express.js (REST API), TypeScript
- **Database & ORM:** Supabase (PostgreSQL) with Prisma ORM 7

## Project Structure

```text
SpeakSteps/
├── backend/                # Express.js REST API & Prisma ORM 7
│   ├── prisma/
│   │   └── schema.prisma
│   ├── src/
│   │   ├── lib/prisma.ts
│   │   ├── server.ts
│   │   └── types.ts
│   ├── .env.example
│   ├── package.json
│   └── prisma.config.ts
├── frontend/               # React + Vite + Tailwind web app
│   ├── design/             # UI design reference mockups (HTML)
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   ├── lib/api.ts
│   │   ├── pages/
│   │   ├── App.tsx
│   │   ├── index.css
│   │   ├── main.tsx
│   │   └── types.ts
│   ├── index.html
│   ├── package.json
│   └── vite.config.ts
└── package.json            # Root scripts to run backend & frontend together
```

## How to Run Locally

### Prerequisites
- **Node.js** (v18+ recommended)
- **npm**
- A **Supabase** PostgreSQL database

### 1. Navigate to the `SpeakSteps` folder
```powershell
cd SpeakSteps
```

### 2. Install all dependencies
```powershell
npm run install:all
```

### 3. Configure Environment Variables
Copy `backend/.env.example` to `backend/.env` and fill in your Supabase connection strings:

```env
PORT=3000

# Optional initial administrator passcode (overrides first-run admin setup form)
ADMIN_INITIAL_PASSWORD=

# Optional teacher sign-up invitation code (defaults to PPDK-2026-TCH if unset)
TEACHER_INVITE_CODE=

# Supabase PostgreSQL connection strings (used by Prisma ORM 7)
DATABASE_URL="postgresql://..."
DIRECT_URL="postgresql://..."
```

> **Where to find these in Supabase:** Open your project → click **Connect** → copy the **Transaction pooler** URI for `DATABASE_URL` and the **Direct connection** (or **Session pooler**) URI for `DIRECT_URL`. Replace `[YOUR-PASSWORD]` with your database password.

### 4. Generate Prisma Client & Push Schema to Supabase
```powershell
npm run db:generate
npm run db:push
```

### 5. Start the Application
```powershell
npm run dev
```

This starts both servers together:
- **Frontend UI:** http://localhost:5173 (proxies `/api` requests to the backend)
- **Backend API:** http://localhost:3000

## Available Scripts

Run these from the `SpeakSteps/` directory:

| Command | Description |
| :--- | :--- |
| `npm run dev` | Run both backend and frontend concurrently |
| `npm run dev:backend` | Run only the Express backend (`tsx watch`) |
| `npm run dev:frontend` | Run only the Vite React frontend |
| `npm run build` | Build the frontend for production |
| `npm run start` | Start the backend in production mode |
| `npm run install:all` | Install dependencies for root, backend, and frontend |
| `npm run db:generate` | Generate Prisma Client from `backend/prisma/schema.prisma` |
| `npm run db:push` | Push Prisma schema changes to Supabase |
| `npm run lint` | Typecheck both backend and frontend (`tsc --noEmit`) |
| `npm test` | Run backend API tests (Node test runner) |

## Module: Pronunciation Content & Learning Activity Engine

Teachers build pronunciation lessons (**LessonActivity**) made of ordered **PronunciationTarget**s. Each target has a word or phrase, phonemes and mouth & tongue guidance, with an optional picture and short video. Students see only published lessons for their class, and can play them offline.

**Database.** Two new tables, `lesson_activities` and `pronunciation_targets`. On an existing database, either run `npm run db:push` or apply `backend/prisma/migrations/20261219000000_add_pronunciation_content/migration.sql`, for example in the Supabase SQL editor. The migration contains only the new tables. Reference videos add three columns to `pronunciation_targets`: apply `20261230000000_add_reference_video` and `20261230010000_add_reference_video_link` from `backend/prisma/migrations/` in the Supabase SQL editor. **Do not run `db:push` on the shared database from a branch whose `schema.prisma` lacks other modules' tables: it drops them, and gives no warning for empty ones.**

**Media storage.** Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_STORAGE_BUCKET` in `backend/.env`. The bucket must be public. Without these, development uploads are stored in `backend/uploads/` and served at `/api/media/`.

### Endpoints

Every error response has the shape `{ "error": string, "fields"?: { [field]: string } }`.

Teacher only, and only for the teacher's own activities:

| Method | Path | Notes |
| :--- | :--- | :--- |
| GET | `/api/staff/pronunciation/activities` | List my activities |
| POST | `/api/staff/pronunciation/activities` | `{ title, description?, activityType?, difficultyLevel?, classIds? }` |
| GET | `/api/staff/pronunciation/activities/:id` | Activity with its targets |
| PATCH | `/api/staff/pronunciation/activities/:id` | Any of the create fields |
| DELETE | `/api/staff/pronunciation/activities/:id` | Also deletes its targets and media |
| POST | `/api/staff/pronunciation/activities/:id/publish` | 422 if there are no targets |
| POST | `/api/staff/pronunciation/activities/:id/unpublish` | |
| POST | `/api/staff/pronunciation/activities/:id/targets` | `{ targetText, articulationGuidance, phonemes?, referenceVideoLink? }` (array, or a space-separated string) |
| PUT | `/api/staff/pronunciation/activities/:id/targets/order` | `{ targetIds: [...] }`, listing every target |
| PATCH | `/api/staff/pronunciation/targets/:targetId` | Any of the target fields |
| DELETE | `/api/staff/pronunciation/targets/:targetId` | |
| PUT | `/api/staff/pronunciation/targets/:targetId/image` | Raw file body: png, jpeg, webp or gif, up to 5 MB |
| DELETE | `/api/staff/pronunciation/targets/:targetId/image` | |
| PUT | `/api/staff/pronunciation/targets/:targetId/video` | Raw file body: mp4 or webm, up to 20 MB |
| DELETE | `/api/staff/pronunciation/targets/:targetId/video` | |

`activityType` is one of `WORD`, `PHONEME`, `MINIMAL_PAIR` or `SENTENCE`. `difficultyLevel` is one of `BEGINNER`, `INTERMEDIATE` or `ADVANCED`. Leaving `classIds` empty shares the activity with every student.

Student only:

| Method | Path | Notes |
| :--- | :--- | :--- |
| GET | `/api/student/pronunciation/activities` | Published activities for my class |
| GET | `/api/student/pronunciation/activities/:id` | Includes targets with guidance. 404 if unpublished or not assigned to me |

**Listen button.** Words are spoken by the browser's built-in voice (Web Speech API), so teachers do not upload audio. The voice depends on the device, and offline use needs an English voice installed on it.

**Offline.** While online, the student dashboard caches assigned lessons, pictures and videos in IndexedDB (`speaksteps-offline` v2). Uploaded videos download in the background after the lessons appear. Video links (`referenceVideoLink`: YouTube, Google Drive or a direct .mp4/.webm) are a backup and only play online. A YouTube link also gives students a **Watch on YouTube** button. When the device is offline or the server is unavailable, lessons play from that cache.

**Offline sign-in.** A student who has signed in online on a device can sign in there again without internet, using the same PIN (`frontend/src/lib/offlineLogin.ts`). The device keeps a salted hash of the PIN, never the PIN or a login token, and locks for 5 minutes after 5 wrong tries. Recordings made this way upload after the student enters the PIN again online. Staff sign-in always needs internet. The service worker only runs in production builds, so opening or refreshing the site offline does not work with `npm run dev`.

**Service Worker.** `frontend/service-worker.js` saves the app itself so it opens without internet. It is written to `dist/sw.js` by `npm run build` and is not used by `npm run dev`. Browsers only allow it over HTTPS or on `localhost`. To try it locally, run `npm run dev:backend`, then `npm run build` and `npm run preview --prefix frontend`, and open http://localhost:4173. Signing in still needs the server. A signed-in student stays signed in when the page is refreshed (up to 8 hours) and is signed out when the tab is closed. Set `SESSION_SECRET` in `backend/.env`, otherwise restarting the backend signs everyone out.

**Recording hook.** The Audio Recording & AI Assessment module plugs into `renderPracticeSlot`. See `frontend/src/components/pronunciation/PracticeSlot.tsx`.

## Module: Lesson Planning, Accessibility & Motivation

Self-contained modules:

| Area | Backend | Frontend |
| --- | --- | --- |
| Accessibility | `backend/src/accessibility/` (`GET/PUT /api/accessibility/:studentId\|me`) | `frontend/src/accessibility/` (Provider, panel, student bridge) |
| Lesson plans | `backend/src/lesson/` (`/api/staff/lesson-plans…`, `/api/student/lesson-plans`) | `frontend/src/lesson/` |
| Rewards | `backend/src/rewards/` (`POST /api/rewards/award`, `GET /api/rewards/summary/:studentId\|me`) | `frontend/src/rewards/` |
| Shared | `backend/src/shared/` (HTTP helpers, M1 student/class scope checks) | `frontend/src/offline/dashboardExtras.ts` (IndexedDB `dashboardCache`) |

- Activity lookups for plans are isolated in `backend/src/lesson/activityCatalog.ts` (reads M2 `LessonActivity`; falls back to `mockActivities.ts` when M2 has none).
- Rewards are participation-only (3 stars per completed activity, never score-based). M4 can call `POST /api/rewards/award` with `{ activityRef, activityTitle?, completionKey? }`, or import `awardParticipation` from `rewards/service.ts`.
- New tables: `lesson_plans`, `lesson_assignments`, `reward_transactions`. Apply with `npx prisma migrate deploy` (migration `20261225000000_add_m3_lesson_rewards`) or `npx prisma db push` from `backend/`.
