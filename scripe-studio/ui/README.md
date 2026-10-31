# SCRIPE Studio — UI

The Studio UI is a **Next.js 15** application that provides a visual developer dashboard for the SCRIPE platform.

## Development

```bash
# From the scripe-studio/ui directory:
pnpm dev          # Start dev server (port 4200)
pnpm build        # Build for production
pnpm start        # Start production server

# Or from the SCRIPE root (recommended):
scripe studio --dev      # Dev mode with hot-reload
scripe studio            # Production mode
scripe studio build      # Build engine + UI
```

## Architecture

```
ui/src/
├── app/
│   ├── api/token/      ← Secure token endpoint (filesystem access)
│   ├── config/         ← Configuration editor
│   ├── dashboard/      ← Health score, activity, stats
│   ├── database/       ← Migration management
│   ├── devserver/      ← Backend/Frontend control panel
│   ├── docker/         ← Docker compose management
│   ├── generators/     ← Code generator forms
│   ├── modules/        ← Module browser + CRUD
│   ├── packages/       ← Dependency management
│   ├── security/       ← Secrets, audits, env validation
│   ├── terminal/       ← Embedded terminal
│   └── page.tsx        ← Dashboard home
├── components/         ← Shared UI components (sidebar, theme)
├── hooks/              ← Engine connection hook
└── lib/
    ├── engine-client.ts  ← Typed HTTP/WebSocket client (483 lines, 50+ methods)
    └── utils.ts          ← Shared utilities (cn, stripAnsi)
```

## Environment

Create `.env.local` with:

```env
NEXT_PUBLIC_ENGINE_URL=http://localhost:4201
```

## Engine Connection

The UI connects to the Studio Engine via:
- **HTTP** API calls (authenticated with Bearer token)
- **WebSocket** for real-time command output streaming

The auth token is read securely from the filesystem via the `/api/token` server-side route — never exposed on the network.

## Tech Stack

- Next.js 15 (App Router)
- React 19
- Tailwind CSS 4
- Framer Motion (animations)
- Lucide React (icons)
- Sonner (toast notifications)
- Socket.io Client (real-time)
