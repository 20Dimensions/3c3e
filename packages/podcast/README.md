# @20dimensions/3c3e-podcast

Source preview. All rights reserved by Christopher Adels. See [terms](../../LICENSE). This workspace is not distributed on npm.

Podcast plugin for `@20dimensions/3c3e` (`3c3e <>`), providing:
- Spec-compliant **RSS 2.0 + Apple Podcasts + Podcasting 2.0** feed generation (`/feed.xml`)
- **HTTP `206 Partial Content` local audio streaming** & automatic `music-metadata` probing in `vite dev`
- **LiquidJS tags & filters**: `{% podcast_episodes %}`, `{% podcast_show %}`, `podcast_audio_url`, `podcast_duration`, `podcast_date_de`, `podcast_series_json_ld`, `podcast_episode_json_ld`
- **Build guardrails**: Duplicate/missing GUIDs, RFC-2822 dates, cover artwork format check (JPEG/PNG), positive byteLength & duration, schema validation (`podcast-schema`), image existence (`podcast-image`), chapters (`podcast-chapters`)
- **CLI**: `3c3e-podcast new`, `3c3e-podcast probe <audioDir>`, and `3c3e-podcast validate <feed.xml>`
