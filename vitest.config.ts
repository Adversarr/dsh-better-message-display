import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    pool: 'forks',
    poolOptions: {
      // Let jsdom supply Web Storage even when Node exposes an unusable localStorage global.
      forks: { execArgv: ['--no-experimental-webstorage'] },
    },
  },
})
