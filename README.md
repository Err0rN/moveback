# MoveBack Admin Portal (React + Node.js + MongoDB)

Minimal single-folder admin portal & API backend to manage MoveBack device subscriptions.

## Quick Setup

1. Start MongoDB locally (or set `MONGODB_URI` to your MongoDB Atlas connection string).
2. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   Optionally set `ADMIN_PASSWORD` in `.env` (or leave blank to set your password on first login in the browser).
3. Install & run both Backend (`:5000`) and React Portal (`:5173`):
   ```bash
   npm install
   npm run dev
   ```
4. Open `http://localhost:5173` in your browser.

## Connecting the Android App

- **Android Emulator**: Use `http://10.0.2.2:5000` (default in the app).
- **Physical Phone (e.g. Vivo on same Wi-Fi)**: Tap **Change URL** on the activation screen in MoveBack and enter `http://<YOUR-PC-IP>:5000`.
- Tap **Request Activation** on the phone, approve it in the Admin Portal, then tap **Refresh Status** on the phone.

## Deploying to Render (Frontend + Backend Together)

1. Create a free database on **MongoDB Atlas** and copy your `MONGODB_URI`.
2. Create a **Web Service** on **Render** connected to this repository. Leave Root Directory blank.
3. Build Command: `npm install && npm run build` — Start Command: `npm start`.
4. Add Environment Variables: `MONGODB_URI`, `ADMIN_TOKEN_SECRET`, and optionally `ADMIN_PASSWORD`.
5. Use your Render HTTPS URL (e.g. `https://moveback-admin.onrender.com`) in the MoveBack Android app under **Change URL**.
# moveback
# moveback
# moveback
