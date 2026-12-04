<div align="center">

# 🏘️ Housing Society Management System

<p>
A production full-stack platform for a real housing society: member registration, dues and online payments, receipts, notices, events, gallery and a bilingual (Bangla / English) public website.
</p>

<p>
  <a href="https://gomcs.vercel.app/">
    <img src="https://img.shields.io/badge/Live%20Site-Visit-blue?style=for-the-badge&logo=vercel" alt="Live Site">
  </a>
</p>

</div>

---

## ✨ Features

### 👥 Members
- Sign in with Clerk (Google or email + password)
- Registration only against a pre-provisioned membership seat
- Dashboard: dues, payment history, advance credit, receipts (PDF)
- Online payment with SSLCommerz
- Notices, events, gallery, FAQ / ask a question
- In-app notifications and email notifications
- Bangla / English interface, mobile-first design

### 🛠️ Admin
- Member and seat management (CSV import)
- Monthly fees with full fee history, extra charges
- Payment review: confirm or reject, receipts generated server-side
- Reports: PDF and CSV (collection, outstanding, member statements)
- Admin approval with confirmation steps and audit log

### 🗂️ Staff roles
- **Super Admin:** invites and revokes staff accounts
- **Content Manager:** notices, gallery, announcements and FAQs only

### 🔒 Reliability & security
- Every permission enforced on the server (frontend checks are UX only)
- Money logic only on the backend, inside MongoDB transactions
- Idempotent payment callbacks (IPN + redirect) and email sending
- Append-only audit log for critical operations
- Per-user rate limiting, Helmet, upload content verification
- Scheduled jobs for monthly dues and reminder emails (Asia/Dhaka time)

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React, Vite, Tailwind CSS, React Router, Clerk React, Axios, i18next, Framer Motion |
| Backend | Node.js, Express, Mongoose, Clerk Express, node-cron, Helmet, express-rate-limit |
| Database | MongoDB Atlas |
| Media | Cloudinary (images), Supabase Storage (notice PDFs) |
| Email | Resend |
| Payments | SSLCommerz |
| Hosting | Vercel (frontend), VPS with Coolify (backend) |

---

## ⚙️ Getting Started

### Prerequisites
- Node.js 18+
- MongoDB Atlas (a replica set is required for transactions)
- Clerk, Cloudinary, Supabase, Resend and SSLCommerz (sandbox) accounts

### 1. Clone

```bash
git clone https://github.com/NusratAdor/housing-society-management-system.git
cd housing-society-management-system
```

### 2. Install

```bash
cd server && npm install
cd ../client && npm install
```

### 3. Environment variables

Copy the variable names from [`.env.example`](./.env.example) into
`server/.env` and `client/.env`, then fill in your own values.
Never commit `.env` files.

### 4. Run

```bash
# Backend (http://localhost:5000)
cd server
npm run server

# Frontend (http://localhost:5173)
cd client
npm run dev
```

### 5. First-time setup (empty database)

```bash
cd server
node scripts/seedSuperAdmin.js <email>
node scripts/seedInitialFee.js <monthlyFee>
node scripts/seedAdmin.js <membershipNo> <phone> <paidThroughMonth YYYY-MM>
# the founding admin signs up on the site, then:
node scripts/promoteAdmin.js <membershipNo>
```

---

## 📁 Project Structure

```txt
housing-society-management-system/
├── client/                 # React frontend
│   └── src/
│       ├── components/     # UI components
│       ├── context/        # App state (auth, profile, workspaces)
│       ├── hooks/
│       ├── i18n/           # Bangla / English translations
│       ├── layouts/
│       ├── pages/          # Public, member, admin, super-admin pages
│       └── utils/
│
├── server/                 # Express backend
│   ├── configs/            # DB and service configuration
│   ├── constants/
│   ├── controllers/        # Thin request handlers
│   ├── jobs/               # Scheduled jobs
│   ├── middleware/         # Auth, roles, uploads, errors
│   ├── models/             # Mongoose schemas
│   ├── routes/
│   ├── scripts/            # First-time setup scripts
│   ├── services/           # Business logic, transactions, audits
│   ├── utils/
│   └── server.js
│
├── .env.example
└── README.md
```

---

## 🏗️ Architecture

```txt
React (Vercel) ──► Express API (VPS) ──► MongoDB Atlas
      │                  │
   Clerk (auth) ◄────────┤ verifies every request
                         ├──► Cloudinary / Supabase (files)
                         ├──► Resend (email queue)
                         └──► SSLCommerz (payments, verified server-side)

routes → middleware (auth, roles) → controllers → services → models
```

---

## 👩‍💻 Author

**Nusrat Jahan (Ador)**
📧 [nusratjahan141462@gmail.com](mailto:nusratjahan141462@gmail.com)
🔗 GitHub: https://github.com/NusratAdor

---

## 📜 License

Copyright © 2026 Nusrat Jahan. All rights reserved.
This code is shared for viewing only. It may not be copied, modified or
used without written permission.