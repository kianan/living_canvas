// Keep this dynamic entry separate from the account entry so the bundler
// can omit Supabase Auth from a guest display's live connection.
import { RealtimeClient } from "@supabase/supabase-js";

export function createLiveClient(url: string, key: string) {
  const endpoint =
    url.replace(/^http/, "ws").replace(/\/$/, "") + "/realtime/v1";
  return new RealtimeClient(endpoint, {
    params: { apikey: key },
    accessToken: async () => key,
  });
}
