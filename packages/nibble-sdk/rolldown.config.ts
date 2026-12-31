import { defineConfig } from 'rolldown'
import { dts } from 'rolldown-plugin-dts'
import manifest from './package.json' with { type: 'json' }

/** npm installs these. Everything else, such as Nibble's own packages, goes into the files. */
const external = [/^node:/, ...Object.keys(manifest.dependencies).map((name) => new RegExp(`^${name}(/|$)`))]

export default defineConfig({
  input: { index: 'src/index.ts', cli: 'src/cli.ts' },
  platform: 'node',
  external,
  plugins: [dts({ tsc: { eager: true } })],
  output: { dir: 'dist', cleanDir: true },
})
