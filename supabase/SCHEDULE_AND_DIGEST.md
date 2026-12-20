# Keep watching and email a summary (not applied; run these yourself when you are ready)

Nothing in this file has been run. The code exists; it only starts working once you do these steps in the Supabase project.

## 1. Check connected apps every hour (even when nobody has the app open)
Run in the Supabase SQL editor. Needs the `pg_cron` and `pg_net` extensions (Database, Extensions).

```sql
select cron.schedule('footprint-connection-sync', '0 * * * *', $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/connection-sync',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer <service-role-key>'),
    body := '{"all":true}'::jsonb);
$$);
```

This puts new and changed files into storage. The app imports and checks them the next time someone opens it ("caught up with your connected apps"). Analysis itself runs in the browser today, so unattended checking is not possible yet.

## 2. Email summary
```powershell
npx supabase functions deploy daily-digest --project-ref <project-ref> --use-api --yes
npx supabase secrets set RESEND_API_KEY=... DIGEST_FROM="Footprint <updates@yourdomain.com>" APP_URL=https://your-app-url --project-ref <project-ref>
```
Then schedule it (08:00 UTC daily):
```sql
select cron.schedule('footprint-digest', '0 8 * * *', $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/daily-digest',
    headers := jsonb_build_object('Authorization','Bearer <service-role-key>'),
    body := '{}'::jsonb);
$$);
```
People opt in from Settings, "Email me a summary". Resend needs a verified sending domain; its free plan covers small use.

## Known limits
- Google sign-in in Testing mode expires every 7 days, so always-on Drive/Gmail sync needs a Google verification review first.
