import { defineConfig } from "vitest/config";

// Tests must never pick up a developer's real provider config or credentials.
export default defineConfig({
  test: { include: ["tests/**/*.test.ts"], testTimeout: 30000, pool: "forks", env: { OPENFORGE_PROVIDERS: "/nonexistent/openforge-providers.json", OPENFORGE_KEY_OPENAI: "" } },
});
