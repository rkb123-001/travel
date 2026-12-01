# Travel planner

Plan trips on a map, day by day. Trips are private by default and can be shared with other people by email (editor or viewer).
React + Vite, Supabase (database, sign-in), Vercel (hosting). Leaflet with OpenStreetMap/OpenStreetMap tiles and Nominatim place search.

Without Supabase keys the app runs in **demo mode**: everything is stored in your browser only and sharing is switched off. Good for trying it out.

## 1. Run it locally

    npm install
    npm run dev          # http://localhost:5173

## 2. Set up Supabase (database + sign-in)

1. Create a project at https://supabase.com (free tier is fine).
2. **SQL Editor → New query**, paste the whole of `supabase/schema.sql`, Run. This creates the tables, the sharing rules (row level security) and live updates.
3. **Authentication → URL Configuration**
   - Site URL: `https://travel.rebekahkosonenbide.com`
   - Redirect URLs: add `https://travel.rebekahkosonenbide.com` and `http://localhost:5173`
4. **Authentication → Providers → Email**: keep Email enabled (magic link). Supabase's built-in mailer is rate-limited (a few emails per hour). For regular use add your own SMTP under Project Settings → Authentication (Resend, Postmark, etc.).
5. **Project Settings → API**: copy the Project URL and the `anon` public key.
6. Locally, copy `.env.example` to `.env.local` and fill in:

       VITE_SUPABASE_URL=https://xxxx.supabase.co
       VITE_SUPABASE_ANON_KEY=eyJ...

   Only the `anon` key goes in the app. Never put the `service_role` key here.

## 3. Put it on GitHub and Vercel

    git init && git add -A && git commit -m "Travel planner"
    # create an empty repo under rkb123-001 (e.g. travel-planner), then:
    git remote add origin git@github.com:rkb123-001/travel-planner.git
    git push -u origin main

In Vercel: **Add New → Project → import the repo**. Framework preset: Vite. Add the two environment variables above (Production and Preview). Deploy. `vercel.json` already makes `/trip/...` links work.

## 4. Domain

Vercel project → **Settings → Domains → add** `travel.rebekahkosonenbide.com`. Then, wherever the DNS for rebekahkosonenbide.com is managed (Shopify or your registrar), add:

| Type  | Name   | Value                  |
|-------|--------|------------------------|
| CNAME | travel | cname.vercel-dns.com   |

Vercel shows the exact value it wants; use that if it differs. HTTPS is automatic once DNS propagates.

## 5. Import the Perth trip

Sign in on the live site → **Import trip file** → choose `perth-trip.private.json`. It contains booking details, so keep it out of the repo (`*.private.json` is git-ignored).

## Optional: use Google Maps and Google place search

Without a key the app uses OpenStreetMap. To switch to Google Maps (dark map, Google pins and Google's place search):

1. Go to https://console.cloud.google.com, create a project, and attach a billing account (Google gives a free monthly allowance; personal use stays well inside it).
2. APIs & Services → Library: enable **Maps JavaScript API** and **Places API (New)**.
3. APIs & Services → Credentials → Create credentials → API key.
4. Edit the key and restrict it:
   - Application restrictions → Websites: `http://localhost:5173/*`, `https://travel.rebekahkosonenbide.com/*`, and your `https://*.vercel.app/*` address.
   - API restrictions: only the two APIs above.
5. Billing → Budgets & alerts: set a small budget alert (e.g. £5) as a safety net.
6. Add `VITE_GOOGLE_MAPS_KEY=your_key` to `.env.local` and to the Vercel environment variables, then redeploy.

Google's terms limit long-term storage of its place data, so the app stores only the name, address and pin of places you add.

## How sharing works

- A trip belongs to whoever created it and is visible only to them until they invite someone.
- **Share → Invite by email** with role *Editor* (can change the plan) or *Viewer* (read only). The invitee signs in with that same email and sees the trip under "Shared with me". Changes appear live for everyone.
- Invites do not send an email automatically: use "Email link" or "Copy trip link" and send it.
- Only the owner can invite, change roles, rename dates and delete the trip. Anyone invited can leave.
- The rules are enforced in the database (`supabase/schema.sql`), not just in the app.

## Notes

- Place search uses OpenStreetMap's public Nominatim service and map tiles come from OpenStreetMap. Both are fine for personal use; for heavy use switch to a paid provider (change the tile URL in `MapTab.jsx` and the search function in `lib/geo.js`).
- Pins from the Perth import are approximate. Select a place → **Move pin**, drag the pin, or paste a Google Maps link under "Set exact pin".
- Export any trip from **Settings → Export trip file**; the same file can be re-imported.

## Layout

    supabase/schema.sql      tables + row level security
    src/lib/                 api (Supabase / demo), useTrip hook, dates, import/export
    src/components/          TripList, TripView, MapTab, PlanTab, PlacesTab, InfoTab, Share/Settings/Print
