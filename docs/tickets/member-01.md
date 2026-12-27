# member-01 — Google sign-in for the project   🧑

Read `docs/membership.md` first: design, safety rules and rules for every ticket.

Nothing changes for visitors. The other app in the same Supabase project keeps its sign-in with e-mail.

1. **Google Cloud Console** → new project "Living Canvas" → *Google Auth Platform*: app name, your e-mail address, audience **External**. Leave it in **Testing** and add your own Google account as a test user.
2. *Clients* → **Web application**. Authorized redirect URI: the callback address that Supabase shows in step 3 (`https://<project>.supabase.co/auth/v1/callback`).
3. **Supabase** → Authentication → Sign In / Providers → **Google** → switch on, paste client id and client secret. The secret goes only there: not into chat, Vercel or the repository.
4. **Supabase** → Authentication → URL Configuration → *Redirect URLs*, add:
   - `https://canvas.kianan.dev/display/`
   - `http://localhost:5173/display/`
   Don't change the **Site URL**: the other app may use it.
5. After member-09 (privacy page): Google Auth Platform → *Audience* → **Publish app**. For the basic e-mail and profile scopes Google lets anybody sign in even before that.

## Done when
The planner sees `google: true` in the project's public sign-in settings.

## Good to know
Google shows the address `<project>.supabase.co` while signing in. An own address there costs extra at Supabase.
