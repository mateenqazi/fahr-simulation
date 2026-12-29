import { defineConfig } from 'vitest/config';

// The long drives are not part of `npm test`: npx vitest run --config test/nightly/vitest.config.mjs
export default defineConfig({ test: { include: ['test/nightly/*.nightly.ts'], testTimeout: 600_000, hookTimeout: 120_000 } });
