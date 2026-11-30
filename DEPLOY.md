# Deploying iELEVATE

## Live deployment

| | Address | Account |
|---|---|---|
| Website (Vercel project `ielevate`) | https://ielevate-seven.vercel.app | Vercel `clentbaf` |
| Backend (Railway project `ielevate`, service `backend`) | https://backend-production-b5b6728a.up.railway.app | Railway clentbaflor20@gmail.com |
| Database (Railway service `MariaDB`) | private to Railway | same |

It was deployed straight from this folder with the Railway and Vercel command-line tools, not from GitHub. To publish changes:

```powershell
cd backend;  railway up --service backend   # backend
cd frontend; vercel deploy --prod           # website
```

**Admin login:** username `admin`, password from the backend's `ADMIN_PASSWORD` variable in Railway. The backend creates or updates this account each time it starts. To change the password, edit `ADMIN_PASSWORD` in Railway; the backend restarts with it. Failed sign-ins are limited to 10 per 15 minutes per computer.

The steps below describe the same setup done through GitHub and the dashboards.

The site is split across two hosts:

- **Railway** runs the backend (Express + Socket.io) and the MariaDB database, plus a disk for uploaded files.
- **Vercel** serves the frontend.

Vercel can't run the backend: it doesn't keep live chat connections open and doesn't keep uploaded files.

Do the steps in order. The frontend needs the backend's address, and the backend needs the frontend's address.

## 0. Put the project on GitHub

Both hosts deploy from a GitHub repository. Create a **private** repository and push this folder to it. `.gitignore` already leaves out `.env`, `node_modules` and uploaded files.

## 1. Database (Railway)

1. Go to https://railway.com and create a new project.
2. Click **+ New → Database → MariaDB**. MariaDB matches the XAMPP database, so the setup file imports unchanged.
3. Open the database service and go to **Variables** (or **Connect**). Note the root password, the **public** host and port (for step 4) and the **private** host and port (for step 2.3).
4. On your PC, import the setup file through the public address, then enter the root password when asked:

   ```powershell
   C:\xampp\mysql\bin\mysql.exe -h PUBLIC_HOST -P PUBLIC_PORT -u root -p < backend\database\setup_fresh_database.sql
   ```

   This creates the `ielevate_db` database with every table and the ELEVATE reference data. It creates no accounts.

## 2. Backend (Railway)

1. In the same project, click **+ New → GitHub Repo** and pick your repository.
2. In the service's **Settings**:
   - set **Root Directory** to `backend`
   - check that **Start Command** is `npm start` (Railway normally detects it)
   - under **Networking**, click **Generate Domain**. This gives an address like `https://ielevate-api.up.railway.app`.
3. Under **Variables**, add every value from `backend/.env.production.example`:
   - `DB_HOST`, `DB_PORT` and `DB_PASSWORD` come from the database service (use the **private** host and port).
   - `CLIENT_URL` stays as a placeholder for now. You'll fill it in at step 4.
   - For `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`, run this twice and paste one result into each:

     ```powershell
     node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
     ```

4. Right-click the backend service and choose **Attach Volume**, with mount path `/data`. This matches `FILES_DIR=/data`. Profile photos, specialist materials, learner files and certificates are kept there, and the official ELEVATE PDFs are copied onto it on first start.
5. Once it deploys, open `https://YOUR-BACKEND/api/health`. It should say `iELEVATE API is running`.

## 3. Frontend (Vercel)

1. Go to https://vercel.com, click **Add New → Project** and import the same repository.
2. Set **Root Directory** to `frontend`. Vercel detects Vite, which builds with `npm run build` into `dist`.
3. Under **Environment Variables**, add the two values from `frontend/.env.production.example` with your backend's address:

   ```
   VITE_API_BASE_URL=https://YOUR-BACKEND/api
   VITE_SOCKET_URL=https://YOUR-BACKEND
   ```

4. Click **Deploy**. You get an address like `https://ielevate.vercel.app`.

`frontend/vercel.json` sends every route to the app, so refreshing a page like `/admin` works.

## 4. Connect the two

In Railway, set the backend's `CLIENT_URL` to your Vercel address, with no trailing slash, for example `https://ielevate.vercel.app`. Railway redeploys the backend.

Until this is set, the browser blocks the site's requests to the backend.

## 5. First admin

Sign up on the live site. Then connect to the Railway database, the same way as step 1.4 but without the `<` part, and run:

```sql
UPDATE ielevate_db.users SET role = 'admin' WHERE email = 'your@email';
```

Log out and back in, then open `/admin`.

## If something doesn't work

| What you see | Check |
|---|---|
| Login says "Network Error" | `VITE_API_BASE_URL` in Vercel (then **Redeploy**, since Vite bakes it in at build time), and `CLIENT_URL` in Railway |
| Backend crashes with "Failed to connect to MySQL" | `DB_HOST`, `DB_PORT` and `DB_PASSWORD`, and that the database service is running |
| Chat or notifications don't update live | `VITE_SOCKET_URL` in Vercel |
| Uploaded files disappear after a redeploy | The volume is attached at `/data`, and `FILES_DIR=/data` is set |
| Changes to Vercel variables have no effect | Redeploy the frontend; they only apply to new builds |

## Updating the live site

Push to GitHub. Railway and Vercel both redeploy automatically.

A change to the database structure isn't applied automatically: run the same `ALTER TABLE` or `CREATE TABLE` on the Railway database yourself.
