#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { SDK_VERSION } from '@open-sport-fuel/core'
import { createOpenSportFuelMcpServer } from './index.js'

const cliArgs = process.argv.slice(2)
if (cliArgs.includes('--version') || cliArgs.includes('-v')) {
  console.log(SDK_VERSION)
  process.exit(0)
}
if (cliArgs.includes('--help') || cliArgs.includes('-h')) {
  console.log(`@open-sport-fuel/mcp-server v${SDK_VERSION} (stdio MCP server)\nUsage: open-sport-fuel-mcp [--version] [--help]`)
  process.exit(0)
}

async function main() {
  const server = createOpenSportFuelMcpServer()
  const transport = new StdioServerTransport()
  await server.connect(transport)

  const shutdown = async () => {
    try {
      await server.close()
    } finally {
      process.exit(0)
    }
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

main().catch((err) => {
  console.error('[open-sport-fuel-mcp] Fatal error:', err)
  process.exit(1)
})
