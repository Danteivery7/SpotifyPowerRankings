# Spotify Top 101 recording policy

The existing playlist (2z2sua7oEGEhO1hWqY3NU7) is managed in place. The Power Score chart is sourced from stats.fm; Spotify recording selection does not change the score or rank.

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
