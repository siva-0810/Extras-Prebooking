# Student Dinner Portal — MERN starter

## Requirements
Node.js LTS, npm, MongoDB Atlas account, VS Code.

## Backend
1. Open terminal: `cd server`
2. Copy `.env.example` to `.env` (PowerShell: `Copy-Item .env.example .env`)
3. Add your MongoDB Atlas URI and a strong JWT secret. Set an admin password of at least 12 characters.
4. `npm install`
5. `npm run seed:admin`
6. `npm run dev`

API: http://localhost:5000

## Frontend (second terminal)
1. `cd client`
2. Copy `.env.example` to `.env`
3. `npm install`
4. `npm run dev`
Open http://localhost:5173

Admin email defaults to `extrassgirlsmess@gmail.com`; set the password in `server/.env`.
Dinner starts empty. Add dinner items and extras from Admin, then publish. Booking deadline is calculated by the server from publish time. The default is 8 hours.

## Email
Configure SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS in server/.env. For Gmail, use a Google App Password, not your regular account password. Reports are sent to REPORT_EMAIL.

## Deployment
Deploy `client` to Vercel and `server` to Render. Set VITE_API_URL on Vercel and CLIENT_URL, MONGODB_URI, JWT_SECRET and SMTP variables on Render. Configure MongoDB Atlas network access for the backend host.

This is a functional starter that should be tested and secured before production use. For robust production email scheduling, use a persistent worker or external scheduler.
