# internradar

Detect new internship postings on Nepali company career pages and send real-time alerts via Telegram.

## Tech Stack
- **Framework**: Next.js 16 (App Router)
- **Language**: TypeScript (Strict Mode)
- **Styling**: Tailwind CSS v4
- **Database**: Supabase
- **AI Classification**: Google Gemini
- **Notifications**: Telegram Bot API
- **Testing**: Vitest

## Getting Started

### 1. Install Dependencies
```bash
npm install
```

### 2. Environment Variables
Copy `.env.example` to `.env.local` and fill in the required credentials:
```bash
cp .env.example .env.local
```

### 3. Run Development Server
```bash
npm run dev
```

### 4. Run Tests & Validation
```bash
npm test
npm run lint
npm run build
```

