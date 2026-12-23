# Native PWA registration and TypeScript 7

Preserve the manifest, scope, offline shell, five Workbox routes and article
notification handling. Build a classic worker after Vite writes the app, using
the final output for revisions. Keep update activation without forcing a page
reload during audio playback.

1. Capture the old build and replace the plugin with explicit Workbox modules.
2. Remove legacy peer resolution and verify clean installs and TypeScript 7.
3. Preserve the style audit's legacy compiler API and test production routing,
   cache coverage, notification delivery logic, formatting and lint.

The main risks are accidentally caching auth responses, dropping deep links,
and allowing the compatibility compiler to shadow the CLI.

## Outcome

Replaced the plugin with a Vite worker build, static manifest and native registration.
Kept the push script and five Workbox rules. Auth now bypasses caches with query
parameters too. Removed legacy peer resolution from npm, Docker and deployment.
TypeScript 7.1.2 checks the client and worker. Only the style audit imports
TypeScript 6.0.3 via the typescript-api alias pending a compiler API migration.

Clean install, format, lint, production build and all 331 tests passed. Temporary
Node VM checks covered all 14 precache entries, auth, the API fallback, push and
both notification click paths. Real-device delivery remains unverified.
