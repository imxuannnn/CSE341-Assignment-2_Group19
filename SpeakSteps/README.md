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
- **Node.js** (v20.19+ or v22.12+ recommended; required by Prisma 7 and Vite 8)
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

# Session signing secret (random per restart if unset)
SESSION_SECRET=

# Supabase PostgreSQL connection strings (used by Prisma ORM 7)
DATABASE_URL="postgresql://..."
DIRECT_URL="postgresql://..."

# Speech assessment provider ('azure' | 'mock')
SPEECH_PROVIDER=azure
AZURE_SPEECH_KEY=
AZURE_SPEECH_REGION=

# Supabase Storage buckets (falls back to local backend/uploads/ in development)
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_STORAGE_BUCKET=pronunciation-media
SUPABASE_RECORDINGS_BUCKET=pronunciation-recordings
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
| `npm run seed:demo --prefix backend` | Seed demo teacher, classes, students, and progress records |
| `npm run test:smoke --prefix backend` | Run end-to-end assessment smoke test against a running server |

## Module: Pronunciation Content & Learning Activity Engine

Teachers build pronunciation lessons (**LessonActivity**) made of ordered **PronunciationTarget**s. Each target has a word or phrase, phonemes and mouth & tongue guidance, with an optional picture and short video. Students see only **published and Administrator-approved** lessons assigned to them, and can play them offline. Editing an approved lesson or its targets resets approval until an Administrator re-reviews it.

**Database.** On an existing database, either run `npm run db:push` (on a full schema) or apply the incremental SQL migrations under `backend/prisma/migrations/` in chronological order (`20261219000000_add_pronunciation_content`, `20261225000000_add_m3_lesson_rewards`, `20261230000000_add_reference_video`, `20261230010000_add_reference_video_link`, `20261231000000_add_report_gaps`, and `20261231010000_cleanup_and_daily_streak`) in the Supabase SQL editor. On a blank database, run `npm run db:push`. **Do not run `db:push` on a shared database from a branch whose `schema.prisma` lacks other modules' tables.**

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

Administrator only (content approval):

| Method | Path | Notes |
| :--- | :--- | :--- |
| GET | `/api/admin/pronunciation/activities` | List all teacher pronunciation lessons with approval status |
| POST | `/api/admin/pronunciation/activities/:id/approve` | Approve a lesson (`approvedBy`, `approvedAt`); 422 if it has no targets |
| POST | `/api/admin/pronunciation/activities/:id/unapprove` | Revoke approval |

Student only:

| Method | Path | Notes |
| :--- | :--- | :--- |
| GET | `/api/student/pronunciation/activities` | Published & approved activities assigned via a published lesson plan |
| GET | `/api/student/pronunciation/activities/:id` | Includes targets with guidance. 404 if unpublished, unapproved, or not assigned |

**Listen button.** Words are spoken by the browser's built-in voice (Web Speech API), so teachers do not upload audio. The voice depends on the device, and offline use needs an English voice installed on it.

**Offline.** While online, the student dashboard caches assigned lessons, pictures and videos in IndexedDB (`speaksteps-offline` v3). Uploaded videos download in the background after the lessons appear. Video links (`referenceVideoLink`: YouTube, Google Drive or a direct .mp4/.webm) are a backup and only play online. A YouTube link also gives students a **Watch on YouTube** button. When the device is offline or the server is unavailable, lessons play from that cache.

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

- Activity lookups for plans are isolated in `backend/src/lesson/activityCatalog.ts` (reads M2 `LessonActivity`; filters to published & approved activities for students).
- Rewards are unified on `reward_transactions`, `Student.stars`, and `Student.badges` (7 badges: `First Step`, `Practice Pal`, `Super Speaker`, `First Word`, `Brave Speaker`, `Star Listener`, `Voice Champion`). Assessed practice recordings in M4 (`backend/src/assessment/`) automatically record a `RewardTransaction`, unlock badges, update `StudentActivityProgress`, and advance the student's **Daily Goal Streak** (`wordsCompletedToday`, `currentStreak`, `longestStreak`).
- Progress analytics and PDF report export live in `backend/src/progress/` (`/api/progress/...`, `POST /api/progress/reports/.../pdf`) and `frontend/src/components/progress/`.
- Tables: `lesson_plans`, `lesson_assignments`, `reward_transactions`, `student_activity_progress`. Apply with `npm run db:push` from `SpeakSteps/` on a fresh DB, or run the SQL files in `backend/prisma/migrations/` on an existing DB.
