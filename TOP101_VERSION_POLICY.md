# Spotify Top 101 recording policy

The existing playlist (2z2sua7oEGEhO1hWqY3NU7) is managed in place. The dedicated Top 101 is sourced from stats.fm and ranked exclusively by cumulative stream count from November 1, 2020. Neither Power Score nor listening time affects inclusion or ordering. Exact stream-count ties use stable source track ID order, including ties at the 101st position. Spotify recording selection does not change stream totals or rank. Other website Power Rankings charts retain their existing scoring modes.

## Permanent version rules

- Sunday updates run at 09:05 America/New_York using the 09:00 cutoff.
- Store each read-back-verified track's exact Spotify URI, track title, album ID, album name, duration, artist credits and source stats.fm track ID in the durable version registry. Retain those records after tracks leave the Top 101, and reuse them when they return.
- Keep the reviewed existing recordings; do not reselect existing or returning tracks just because Spotify search or stats.fm returns another edition.
- For a new song, prefer the playable original studio album recording, including the explicit version where appropriate. Use a genuine standalone single only if no suitable album recording exists. Preserve deliberate version distinctions except where the owner explicitly specifies an override.
- Take My Breath by The Weeknd: original Dawn FM album track 4, full-length approximately 5:39, never the single/radio version.
- rockstar by Post Malone: original explicit beerbongs & bentleys track 6 featuring 21 Savage, Spotify URI spotify:track:0e7ipj03S05BNilyu5bRzt, approximately 3:38. This explicitly overrides the Apple Music remix entry (stats.fm ID 533286).
- False Alarm: Starboy. Clique: Kanye West Presents Good Music Cruel Summer (original playable album recording).
- If a previously selected recording becomes unavailable or an identity is ambiguous, do not silently substitute another version.
- Require a complete, unique, ordered 101-track target. Make zero edits if unchanged. Re-read after each edit, avoid duplicate additions, and publish only after the full actual Spotify playlist has been verified.
- The December 18 owner review is provisional until the owner confirms the final sweep after the rockstar correction. The migration preserves the existing 100 other track IDs; the owner may explicitly correct additional versions later.

The durable registry is stored server-side and must not be reset during deployments. This file is the maintenance policy, not a claim that any pending live operation has already succeeded.

## Uncensored recording requirement

- Prefer the uncensored, explicit recording of each song whenever it exists. Never use a clean, edited, radio-edit or censored substitute for an originally explicit recording. Genuinely non-explicit original songs remain eligible.
- Audit current non-explicit recordings against Spotify's alternate track and album editions; preserve the same title, artist credits, recording duration and original album wherever possible. Specifically, T.I.'s Top Back must be the explicit original on King, not a remix or clean edit.
- Keep verified explicit track IDs in the durable registry. Recheck older unaudited pins and new songs before any playlist write. Reject known explicit-to-clean downgrades; do not silently substitute if the explicit recording is unavailable. Spotify metadata is evidence, not proof of the audio itself.
- Complete the full 101-track audit before editing; preserve the existing ranking, correct versions, and prior weekly movement. Read back and verify the final playlist and report all explicit-version replacements.

## Unattended weekly operation

- The ranking input is cumulative streams only. Power Score and listening time must never enter the dedicated Top 101 inclusion or ordering logic. Keep the Sunday 09:00 ET cutoff and 09:05 ET kickoff; hourly Sunday catch-up checks skip a successfully verified cutoff and resume failed or missed updates without owner intervention.
- For a new or previously unknown song, validate the actual recording identity against title, artist credits, source album, duration, available recording identifiers, explicit status and playability. Search the original album before accepting a legitimate standalone single. Do not choose a different album merely because its title matches the track, and do not guess between ambiguous releases. Prefer the original uncensored album; an explicit correction may not silently change album identity.
- Preserve saved versions and verified snapshots on deployments. Respect Spotify rate limits and persist mutation checkpoints. Retry rejected requests after backoff, but never blindly repeat an uncertain write. If an external service or catalog ambiguity prevents safe reconciliation, report the reason and keep the last known good snapshot rather than claim success.
- Known exception: Meek Mill's Intro from Flamers 2 (source ID 793130, Spotify ID 4YF1emA5i2eimJJ4DLa27A) is confirmed market-restricted. Recheck it on later weekly runs; while no playable exact version exists, disclose the exclusion and include the next stream-ranked eligible song. Do not insert a different Intro. This is a playable Top 101 exception, not a change to the ranking formula.
- Run scripts/test-top101-safety.mjs as a required part of the Cloudflare build. A failed regression must block deployment. Actual playlist verification remains mandatory after every successful sync.
