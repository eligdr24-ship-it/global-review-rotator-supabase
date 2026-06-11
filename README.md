# Global Review Rotator - Supabase Persistent Version

This version saves admin uploads and progress in Supabase instead of Render local files.

## Supabase setup

1. Create a Supabase project.
2. Open Supabase → SQL Editor.
3. Paste and run the contents of `supabase.sql`.
4. Open Supabase → Project Settings → API.
5. Copy:
   - Project URL
   - service_role key

## Render environment variables

In Render → your web service → Environment, add:

```text
SUPABASE_URL=your_supabase_project_url
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
```

Important: use the service_role key only on the server. Do not put it inside frontend JavaScript.

## Render deploy

Build command:

```bash
npm install
```

Start command:

```bash
npm start
```

## Upload format

Upload CSV, XLS, or XLSX.
The file must contain:
- at least one URL starting with `http://` or `https://`
- at least one text suggestion

The newest admin upload stays active until the admin uploads a new file.
