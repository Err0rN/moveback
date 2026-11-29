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
- Tap **Request Activation** (with Name & Email) on the phone, mark payment as **Paid** in the Admin Portal, click **Generate & Email Code**, and enter the code (`MB-XXXX-XXXX`) in the phone app to activate Lifetime access.

## Deploying to Render (Frontend + Backend Together)

1. Create a free database on **MongoDB Atlas** and copy your `MONGODB_URI`.
2. Push `admin-portal/` to GitHub and create a **Web Service** on **Render** with Root Directory `admin-portal`.
3. Build Command: `npm install && npm run build` — Start Command: `npm start`.
4. Add Environment Variables: `MONGODB_URI`, optionally `ADMIN_PASSWORD`, plus Gmail SMTP credentials for emailing activation codes:
   - `SMTP_HOST=smtp.gmail.com`
   - `SMTP_PORT=465`
   - `SMTP_USER=yourgmail@gmail.com`
   - `SMTP_PASS=<16-char Google App Password>`
5. Use your Render HTTPS URL (e.g. `https://moveback.onrender.com`) in the MoveBack Android app under **Change URL**.

## Hosting MoveBack APK via GitHub Releases

1. Push the full project to GitHub (make sure the repo is public for public APK downloads).
2. In GitHub, open **Actions → Build & Release MoveBack APK → Run workflow** (enter version e.g. `v1.0.1`) to auto-build and publish `MoveBack.apk` as a GitHub Release.
3. Open **Admin Dashboard → MoveBack APK Release → GitHub Releases**, enter `username/repo`, and click **Sync Latest GitHub Release**. The public home page download button updates automatically.
