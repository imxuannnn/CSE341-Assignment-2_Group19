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
| `npm test` | Run backend API & business-rule tests (Node test runner) |
| `npm run seed:demo -- --confirm-dev-seed` | Seed idempotent development-only demo students & progress fixtures |

## Module: Progress & Reports (Student Progress Dashboard)

Teachers and Administrators can monitor individual student learning progress, activity completion, pronunciation accuracy trends, target-word performance, and practice attempt history with assessment details.

### Progress & Analytics Endpoints

All endpoints require an authenticated `Teacher` (scoped to assigned classes) or `Administrator` Bearer token and support date-range query parameters (`range=7d|30d|3m|all|custom`, `startDate=YYYY-MM-DD`, `endDate=YYYY-MM-DD`):

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/progress/students` | List students authorised for the signed-in teacher/administrator |
| `GET` | `/api/students/:studentId/progress` | Student profile summary, learning progress summary, and activity completion overview |
| `GET` | `/api/students/:studentId/attempts` | Paginated practice attempt history (`search`, `status`, `sort=newest\|oldest`, `page`, `pageSize`, `viewAll`) |
| `GET` | `/api/students/:studentId/assessments` | Student pronunciation assessment records, valid accuracy average, and feedback |
| `GET` | `/api/students/:studentId/analytics` | Accuracy trend series, performance by target word, engagement stats, and improvement indicators |
