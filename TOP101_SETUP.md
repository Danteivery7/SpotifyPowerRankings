# Spotify Top 101 activation

The existing website remains deployable in its current static configuration. To activate the secure playlist backend on the existing Cloudflare Worker, use the opt-in configuration.

1. In Spotify Developer Dashboard, confirm the new app has the Web API enabled and this exact redirect URI registered: https://spotifypowerrankings.danteivery88.workers.dev/callback
2. In Cloudflare Workers & Pages, open the existing spotifypowerrankings Worker. In its connected Git build settings, keep the current repository and branch, and change the deploy command to:
   `node scripts/build-top101-assets.mjs && npx wrangler deploy --config wrangler.top101.jsonc`
   Run a deployment. Alternatively execute that command from an authenticated Wrangler CLI at the repository root.
3. Verify /spotify/status returns JSON with connected:false on the initial deployment. Open /top101.html, select Connect Spotify, and approve the requested playlist scopes using the owner account of the fixed playlist.
4. The backend checks playlist ownership, stores the refresh token in private Durable Object storage (not the public site or GitHub), and queues the first sync. Check the status on the Top 101 page until it says verified. If it needs review, inspect Worker logs and do not assume the playlist matches.
5. The two UTC cron triggers are filtered to Sunday 09:05 Eastern, including daylight saving time. The Worker refreshes authorization and compares exactly 101 ranked track IDs, then applies incremental edits only to the configured playlist.

No Spotify Client Secret is required for PKCE. No credentials should be pasted into GitHub or chat. To stop sync, revoke this app in your Spotify account's connected apps and disable the Worker cron triggers; the next sync will stop if authorization is no longer valid.

Live authorization, Stats.fm track ID coverage, API limits, and Cloudflare deployment must still be verified. A failed or incomplete update must not be reported as successful. The existing playlist can temporarily be in an intermediate ordering if an API request fails mid-update; the backend stores the pre-edit playlist and verifies the final order on completion.