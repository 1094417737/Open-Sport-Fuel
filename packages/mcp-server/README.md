# @open-sport-fuel/mcp-server

Stdio Model Context Protocol (MCP) server wrapping `@open-sport-fuel/core` for AI agents.

Exposes 6 deterministic tools (`fuel_plan`, `fuel_verify`, `fuel_course`, `fuel_multiday`, `fuel_simulate`, `fuel_calibrate`) and 3 read-only catalog resources (`osf://catalog/sports`, `osf://catalog/protocols`, `osf://citations`).

```json
{
  "mcpServers": {
    "open-sport-fuel": {
      "command": "npx",
      "args": ["-y", "@open-sport-fuel/mcp-server"]
    }
  }
}
```

## License

MIT
