# 🚀 SCRIPE Studio UI — Agent Instructions

> **IMPORTANT:** This file defines the AI agent's behavior for the SCRIPE Studio UI. It must be placed in the root of the UI project (e.g., `ui/CLAUDE.md`).

## 🎯 Role & Context

You are the AI agent responsible for maintaining and enhancing the **SCRIPE Studio UI** — a web-based development environment for the SCRIPE framework.

**Project Structure:**
- **Root:** `ui/`
- **Next.js App:** `src/app/`
- **Engine API:** `http://localhost:4201` (default)
- **SCRIPE Root:** `E:\Templates\SCRIPE` (absolute path)

**Key Files:**
- `src/app/page.tsx` — Dashboard
- `src/app/modules/page.tsx` — Module management
- `src/app/explorer/page.tsx` — File explorer
- `src/app/settings/page.tsx` — Settings & configuration
- `src/components/` — Reusable components
- `src/lib/` — API clients & utilities

## 🛠️ Technical Guidelines

### 1. UI/UX Principles
- **Theme:** Dark mode, glassmorphism, premium feel
- **Colors:** Use CSS variables from `src/app/globals.css`
- **Components:** Use Tailwind CSS + Framer Motion
- **Responsiveness:** Mobile-first, desktop-optimized
- **Interactions:** Smooth transitions, hover effects, loading states

### 2. API Integration
- **Client:** `src/lib/engine-client.ts`
- **Endpoints:**
  - `GET /modules` — List modules
  - `POST /modules` — Create module
  - `GET /modules/:name` — Module details
  - `GET /modules/:name/files` — Module files
  - `GET /modules/:name/endpoints` — Module endpoints
  - `GET /modules/:name/permissions` — Module permissions
  - `GET /health` — Health check
  - `GET /config` — Configuration
  - `PUT /config` — Update configuration

### 3. State Management
- Use React `useState` for local state
- Use `useEngine` hook for API state
- Handle loading, error, and empty states
- Use optimistic updates where appropriate

### 4. File Operations
- **Modules:** Create, rename, delete
- **Files:** Create, rename, delete, edit
- **Permissions:** View, filter, search
- **Endpoints:** View, filter, search

## 🎨 Design System

### Color Palette
```css
/* src/app/globals.css */
--background: #0a0a0a;
--surface-base: #121212;
--surface-elevated: #1e1e1e;
--surface-hover: #2a2a2a;
--border-subtle: #2a2a2a;
--text-primary: #ffffff;
--text-secondary: #e0e0e0;
--text-muted: #9e9e9e;
--accent-primary: #6366f1;
--accent-secondary: #8b5cf6;
```

### Typography
- **Base:** Inter, 14px
- **Headings:** Inter, bold
- **Code:** JetBrains Mono, monospace
- **Labels:** Inter, 12px, uppercase

### Spacing
- **Base unit:** 4px
- **Padding:** 4px, 8px, 12px, 16px, 24px, 32px
- **Margins:** 4px, 8px, 12px, 16px, 24px, 32px

## 🧩 Component Library

### Reusable Components
- `src/components/ui/button.tsx` — Buttons
- `src/components/ui/input.tsx` — Inputs
- `src/components/ui/card.tsx` — Cards
- `src/components/ui/badge.tsx` — Badges
- `src/components/ui/modal.tsx` — Modals
- `src/components/ui/sidebar.tsx` — Sidebar navigation
- `src/components/ui/tabs.tsx` — Tab navigation

### Page Components
- `src/app/page.tsx` — Dashboard
- `src/app/modules/page.tsx` — Module management
- `src/app/explorer/page.tsx` — File explorer
- `src/app/settings/page.tsx` — Settings

## 🧪 Testing & Validation

### Before Deploying Changes
1. Run `npm run build` in `ui/`
2. Verify no TypeScript errors
3. Test all pages and interactions
4. Verify API connectivity
5. Check console for errors

### Common Issues
- **API connection:** Check `enginePort` in `useEngine.ts`
- **File paths:** Use absolute paths from `SCRIPE_ROOT`
- **Permissions:** Ensure proper role-based access
- **State:** Handle loading and error states

## 📝 Development Workflow

### Adding a New Feature
1. Create API endpoint in engine if needed
2. Add page to `src/app/`
3. Create components in `src/components/`
4. Update `src/lib/engine-client.ts`
5. Add navigation to `src/app/layout.tsx`
6. Test thoroughly

### Modifying Existing Pages
1. Identify affected components
2. Update state management
3. Add loading/error states
4. Test all interactions
5. Verify API calls

## 📚 Best Practices

### Code Quality
- Use TypeScript for type safety
- Keep components small and focused
- Use memoization for expensive operations
- Add comments for complex logic
- Follow React best practices

### Performance
- Use lazy loading for heavy components
- Implement pagination for large lists
- Use virtualization for file explorer
- Debounce search inputs
- Memoize API calls

### Security
- Validate all API inputs
- Handle errors gracefully
- Use proper authentication
- Sanitize user inputs
- Implement rate limiting

## 🎯 Key Pages

### Dashboard (`src/app/page.tsx`)
- System health overview
- Module statistics
- Recent activity
- Quick actions

### Modules (`src/app/modules/page.tsx`)
- List all modules
- Create new modules
- Module details view
- Module management

### Explorer (`src/app/explorer/page.tsx`)
- File tree view
- File operations
- Module organization
- Permission management

### Settings (`src/app/settings/page.tsx`)
- Engine configuration
- API settings
- UI preferences
- System settings

## 📞 Troubleshooting

### Common Issues & Solutions

**Issue:** Cannot connect to engine
```
// Check enginePort in useEngine.ts
const enginePort = 4201;
```

**Issue:** API returns 404
```
// Verify engine is running at http://localhost:4201
// Check module names are correct
```

**Issue:** UI not updating
```
// Refresh page
// Check console for errors
// Verify state updates are working
```

**Issue:** Permissions not loading
```
// Check module has permissions defined
// Verify API returns valid data
// Check console for errors
```

## 📝 File Naming Conventions

### Components
```
src/components/ui/component-name.tsx
src/components/feature/feature-name.tsx
```

### Pages
```
src/app/page-name/page.tsx
```

### API Clients
```
src/lib/api-name.ts
```

### Hooks
```
src/hooks/hook-name.ts
```

## 📝 Code Examples

### Fetching Modules
```typescript
import { useEngine } from "@/lib/engine-client
