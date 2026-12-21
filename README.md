# ProAuction — Tournament Player Auction Web App

A complete, IPL-style real-time **Tournament Player Auction** platform built with React (Vite), Tailwind CSS, Node.js, Express, MongoDB (Mongoose), Socket.io, and SheetJS (`xlsx`).

## Features
- **Role-Based Access**: Admin Organizer, Team Owner (mobile-first bidding), and Public Viewer (no login required).
- **Tournament Setup**: Configure name, sport, date, venue, logo, team purse, min/max squad size, base price categories (`A`, `B`, `C`), bid increment slabs, and bid countdown timer.
- **Team Management**: Full CRUD with automatic owner login account creation, purse tracking, and squad detail pages.
- **Player Management**: Public registration form with photo upload (Cloudinary or local `/uploads` fallback), admin approve/reject/edit/delete, search, and filters.
- **Excel Import / Export**:
  - Download `.xlsx` templates for Players and Teams.
  - Drag-and-drop upload (`.xlsx` / `.csv`, max 5 MB) parsed server-side.
  - Preview table with row-wise validation (required fields, role, numeric age/base price, category, duplicate phone in file & DB).
  - **"Import valid rows only"** & **"Download error rows as Excel"**.
  - Export **Players list**, **Team squads**, and **Auction results** to `.xlsx`.
- **Live Auction Room (Socket.io)**:
  - Admin controls: Start, Random / Category / Manual pick next player, SOLD, UNSOLD, Undo last bid, Pause/Resume, Re-auction unsold.
  - Server-authoritative atomic lock + optimistic concurrency control to prevent simultaneous bid race conditions.
  - Strict server-side bid validation: increment slab, sufficient purse, max squad size, and minimum remaining squad slot purse reserve.
  - Server-synced timer that resets on every bid and auto-sells when it expires.
  - Reconnect recovery & optional Web Audio API sound effects.
- **Projector / Display Mode (`/display`)**: Full-screen dark theme view with huge fonts, live countdown bar, and SOLD/UNSOLD stamp animations.
- **Results & History (`/results`)**: Team-wise squads, unsold players list, per-player bid audit log, and top buys leaderboard.

---

## Project Structure
```text
├── .env.example
├── sample-files/              # Generated valid & invalid .xlsx test files
│   ├── players-valid.xlsx
│   └── players-with-errors.xlsx
├── server/                    # Express + Mongoose + Socket.io backend
│   └── src/
│       ├── config/            # env, db, cloudinary/local storage
│       ├── models/            # User, Tournament, Team, Player, Bid, AuctionState
│       ├── middleware/        # auth (JWT+RBAC), upload (multer), validate (Zod)
│       ├── utils/             # bidding rules, excel parser/validator
│       ├── routes/            # REST API routes
│       ├── sockets/           # auctionEngine (mutex, timer, Socket.io broadcast)
│       └── seed/              # seed.js + generateSamples.js
└── client/                    # React (Vite) + Tailwind CSS frontend
    └── src/
        ├── api/               # Axios client
        ├── context/           # Auth, Socket, Toast
        ├── components/        # Layout, Avatar, ProtectedRoute, BidHistoryModal
        ├── hooks/             # useAuctionTimer
        ├── pages/             # Public, Auction, Display, Results & Admin pages
        └── utils/             # formatting & Web Audio API sounds
```

---

## Environment Variables

Copy `.env.example` values into `server/.env` and `client/.env`.

### `server/.env`
```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/tournament_auction
JWT_SECRET=change-this-to-a-long-random-secret-key
JWT_EXPIRES_IN=7d
CLIENT_URL=http://localhost:5173

# Optional Cloudinary (omit to use local /server/uploads fallback)
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
```

### `client/.env`
```env
VITE_API_URL=http://localhost:5000/api
VITE_SOCKET_URL=http://localhost:5000
```

---

## Setup & Run Locally

### 1. Ensure MongoDB is running
```powershell
mongod --dbpath C:\data\db
```
*(Or use your local MongoDB Windows service / MongoDB Atlas URI in `MONGODB_URI`.)*

### 2. Install Dependencies
```powershell
cd server
npm install

cd ..\client
npm install
```

### 3. Seed Sample Data & Generate Sample Excel Files
```powershell
cd server
npm run seed      # Creates 1 tournament, 4 teams, 30 players (28 approved, 2 pending)
npm run samples   # Generates sample-files/players-valid.xlsx & players-with-errors.xlsx
```

### 4. Start Backend & Frontend
Terminal 1:
```powershell
cd server
npm run dev       # http://localhost:5000
```

Terminal 2:
```powershell
cd client
npm run dev       # http://localhost:5173
```

---

## Demo Login Credentials (after `npm run seed`)
| Role | Email | Password |
| :--- | :--- | :--- |
| **Admin (Organizer)** | `admin@auction.local` | `admin123` |
| **Owner — Royal Tigers** | `tigers@auction.local` | `password123` |
| **Owner — Thunder Lions** | `lions@auction.local` | `password123` |
| **Owner — Striker Eagles** | `eagles@auction.local` | `password123` |
| **Owner — Metro Kings** | `kings@auction.local` | `password123` |

---

## Quick Test Checklist (Live Auction Flow)
1. **Admin Login**: Open Window A at `http://localhost:5173`, log in as `admin@auction.local` / `admin123`.
2. **Projector View**: Open Window B at `http://localhost:5173/display`.
3. **Owner 1 (Mobile Width)**: Open Window C (or Incognito) at `http://localhost:5173/login`, log in as `tigers@auction.local` / `password123`, go to `/auction`.
4. **Owner 2 (Mobile Width)**: Open Window D (another browser/profile) as `lions@auction.local` / `password123`, go to `/auction`.
5. **Start & Pick**: In Admin Window A, go to **Live Auction** → click **Start Auction** → **Random Next** (or pick by Category A/B/C).
6. **Verify Real-time Sync**: Confirm player, base price, and timer appear instantly in Windows B, C, and D without refreshing.
7. **Bid War**: Have Royal Tigers click **PLACE BID**, then Thunder Lions click **PLACE BID**. Confirm:
   - Timer resets on each bid.
   - Leading team updates instantly on all screens.
   - Current leader's bid button is disabled ("You are the highest bidder").
8. **Undo Bid**: In Admin Window A, click **Undo Bid** and confirm bid reverts to the previous team.
9. **Pause / Resume**: Click **Pause** (timer freezes everywhere), then **Resume**.
10. **Sell Player**: Click **SOLD** (or let timer hit `0s` for auto-sold). Confirm:
    - Dramatic **SOLD!** animation & sound play on `/display`.
    - Winning team's purse decreases and squad count increments.
11. **Unsold & Re-auction**: Pick another player and click **UNSOLD**. Click **Re-auction Unsold** to return them to the queue.
12. **Excel Import**: As Admin, go to **Excel Import/Export** → upload `sample-files/players-with-errors.xlsx`. Verify row-wise errors appear, download error Excel, and click **Import Valid Rows Only**.
13. **Results & Audit Log**: Open `/results` to inspect Team Squads, Top Buys Leaderboard, Unsold list, click **Audit** on a sold player to view timestamped bids, and download the Excel exports.
