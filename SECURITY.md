# Security & Clinical Safety Reporting Policy

## Supported Versions

| Version | Supported |
| :--- | :---: |
| `0.4.x` | ✅ |
| `< 0.4.0` | ❌ |

## Reporting a Vulnerability or Critical Safety Guardrail Bypass

Please **do NOT open a public GitHub issue** for exploitable code vulnerabilities (e.g., parser DoS, injection in MCP/playground tools) or critical safety guardrail bypasses (e.g., chronic-disease medical exclusion bypass, pediatric `<18y` caffeine/energy-deficit bypass, hypertonic ORS verification bypass).

Instead, report privately via email:

- **Security & Maintainer Contact**: [hasu-trail@foxmail.com](mailto:hasu-trail@foxmail.com)

Please include:
1. Minimal JSON input or TypeScript snippet reproducing the issue.
2. Expected safe behavior vs. observed output.
3. Affected package (`@open-sport-fuel/core`, `adapters`, `portions`, or `mcp-server`) and version.

We aim to acknowledge reports within **72 hours** and ship a regression-tested fix promptly.
