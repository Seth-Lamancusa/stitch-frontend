# Stitch Frontend

Vue 3 web client for **Stitch** — multi-party AI chat and chatbot management.

Provides the interactive interface for branching human + AI conversations, side-by-side model comparison, graph visualization, inline annotations, channels, standing user/bot context, and managed-bot administration.

## Stack

- **Framework:** Vue 3 (Composition API) + Vue Router + Vuex 4
- **Build:** Vite 6
- **Rendering & Graph:** D3 (`d3-force`, `d3-hierarchy`, `d3-zoom`), `markdown-it`, KaTeX, Mermaid, `highlight.js`, `vue-virtual-scroller`
- **Auth:** Cookie-based opaque sessions (`stitch_session`) with interactive manager → managed-bot switching (`stitch_mgr_session` return backup) and cookie-authenticated WebSockets

## Project Structure

- `src/views/app_views/` — Core app views (`ThreadView`, `GraphView`, `MessageListView`, `ChannelsView`, `SearchView`, `NewThreadView`, `ImportView`, admin views)
- `src/views/info_views/` — Informational views
- `src/components/` — Feature components and modals (reply box, inline annotations, thread header, profile/context/recipients/tree modals)
- `src/store/` — Vuex modules (`auth`, `messages`, `navigation`, branch/context state)
- `src/services/` — API clients (`MessageService`, `UserService`, `ImportService`, `AttachmentService`, etc.)
- `src/composables/` — Reusable Vue composables
- `src/utils/` — Formatting, annotation, function-message, and notification helpers
- `src/config/` — Runtime configuration
- `_docs/` — Frontend documentation

## Development

```bash
# Install dependencies
npm install

# Start local dev server
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview
```

Production deployments are built with Vite and served via Docker + nginx.

## Companion Repos

- Backend API: [`../stitch-backend/README.md`](../stitch-backend/README.md)
- Bots Service: [`../stitch-bots/README.md`](../stitch-bots/README.md)
- Platform docs: [docs.stitch.fyi](https://docs.stitch.fyi)
