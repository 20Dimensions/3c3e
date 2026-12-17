# @20dimensions/3c3e-podcast

## Public Beta

```sh
npm install -D @20dimensions/3c3e@beta vite liquidjs @20dimensions/3c3e-podcast@beta
```

We recommend Node.js 24 and an ES module project. [Read the setup guide](https://3c3e.de/en/packages/podcast/).

Copyright © 2026 Christopher Adels. The [3c3e Public Beta License 1.0](https://github.com/20Dimensions/3c3e/blob/main/LICENSE) covers personal non-commercial sites, individual portfolios, learning and internal evaluation at no charge. Client projects, production use by organisations and other commercial use require prior approval by email. See the included LICENSE for the exact terms.

[Check your project or ask for permission](https://3c3e.de/en/license/) · [Report a bug publicly](https://github.com/20Dimensions/3c3e/issues)

Podcast plugin for `@20dimensions/3c3e` (`3c3e <>`), providing:
- Spec-compliant **RSS 2.0 + Apple Podcasts + Podcasting 2.0** feed generation (`/feed.xml`)
- **HTTP `206 Partial Content` local audio streaming** & automatic `music-metadata` probing in `vite dev`
- **LiquidJS tags & filters**: `{% podcast_episodes %}`, `{% podcast_show %}`, `podcast_audio_url`, `podcast_duration`, `podcast_date_de`, `podcast_series_json_ld`, `podcast_episode_json_ld`
- **Build guardrails**: Duplicate/missing GUIDs, RFC-2822 dates, cover artwork format check (JPEG/PNG), positive byteLength & duration, schema validation (`podcast-schema`), image existence (`podcast-image`), chapters (`podcast-chapters`)
- **CLI**: `3c3e-podcast new`, `3c3e-podcast probe <audioDir>`, and `3c3e-podcast validate <feed.xml>`
