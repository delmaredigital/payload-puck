#!/usr/bin/env node

/**
 * Copies every .css file under src/ to the same relative path under dist/.
 * tsc and swc only emit JS and types, so stylesheets are copied separately.
 */

import { cpSync, statSync } from 'node:fs'

cpSync('src', 'dist', {
  recursive: true,
  filter: (source) => statSync(source).isDirectory() || source.endsWith('.css'),
})
