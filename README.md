# Studo - AI Content Studio 🎬🤖

An advanced Next.js application for creating video content using AI text-to-speech, enabling users to mix voices, images, and videos on an interactive timeline.

---

## 📚 Documentation (التوثيق)

We follow a **Documentation First** approach. Please refer to the relevant files:

*   **📕 [MASTER_GUIDE.md](./MASTER_GUIDE.md)** (Start Here!):
    *   **The Official Master Developer Guide**.
    *   Mandatory Read: Rules of Engagement & Critical Warnings.
    *   Project Architecture, Studio Core, and Data Flow.
*   **📜 [PROJECT_HISTORY.md](./PROJECT_HISTORY.md)**:
    *   Log of all technical challenges and bugs we solved (Coordinates, Dragging, DB crashes).
*   **💳 [documentation_paymob.md](./documentation_paymob.md)**:
    *   Payment gateway integration details.
*   **⚡ [FFMPEG_OPTIMIZATION.md](./FFMPEG_OPTIMIZATION.md)**:
    *   Walkthrough of the high-performance FFmpeg WASM pipeline (Multi-Threading, Single-Graph Path, Optimizations).
*   **🛡️ [USER_ACTIVITY_AND_LTS_UPDATES.md](./docs/USER_ACTIVITY_AND_LTS_UPDATES.md)**:
    *   Complete documentation of the Multi-Schema User Activity Tracking System (`auth`, `libaray`, `"Voice_Studio"`), dynamic presence views, and LTS video engine hardening.

---

## 🚀 Getting Started

### Prerequisites
*   Node.js (v18+)
*   npm

### Installation

```bash
# 1. Install dependencies
npm install

# 2. Setup Environment
cp .env.example .env.local
# (Fill in Hasura & OpenAI/Ghaymah keys)

# 3. Run Development Server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to view the studio.

---

## 🛠️ Key Technologies
*   **Frontend**: Next.js 14 (App Router)
*   **Styling**: Tailwind CSS
*   **State**: React Context
*   **Backend**: Hasura (GraphQL) + Next.js API Routes

---
*Created by the Studo Team - 2026*