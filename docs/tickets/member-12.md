# member-12 — Show "Sign in with Google" again   🧑🤖

**Not before the user says that Google shows the name.** It waits for the privacy page (member-09) and Google's check of the app's name.

1. User: Google's page says "Living Canvas", not an address that ends in `supabase.co`.
2. Set `SHOW_SIGN_IN` to `true` in `src/display/showSignIn.ts`, and turn the tests that expect it hidden around.
3. User: sign in once on the real big screen.
