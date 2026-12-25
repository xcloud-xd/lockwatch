# lockwatch

Cross-platform CLI that shows what process is using a port or locking a file.

Built for the common debugging questions:

- "What is already using port 3000?"
- "What program has this file locked?"

## Install

```bash
npm install -g .
```

Or run locally:

```bash
node src/cli.js --help
```

## Usage

```bash
lockwatch port <port> [--json] [--kill]
lockwatch file <path> [--json] [--kill]
```

### Find port owner

```bash
lockwatch port 3000
```

Example output:

```text
PID 12345  node  tcp 127.0.0.1:3000  cmd: node server.js
```

### Find file locker

```bash
lockwatch file ./build/app.dll
```

Example output:

```text
PID 2222  dotnet.exe  cmd: dotnet build
```

### JSON output

```bash
lockwatch port 3000 --json
lockwatch file ./app.log --json
```

JSON shape:

```json
{
  "type": "port",
  "port": 3000,
  "items": [
    {
      "pid": 12345,
      "name": "node",
      "protocol": "tcp",
      "address": "127.0.0.1",
      "port": 3000,
      "state": "listen",
      "command": "node server.js"
    }
  ]
}
```

## How it works

| Platform | Port lookup | File lock lookup |
|---|---|---|
| Windows | `Get-NetTCPConnection` (PowerShell) / `netstat` fallback | Restart Manager (`rstrtmgr.dll`) via PowerShell |
| Linux | `ss` / `lsof` fallback | `lsof`, then `fuser` fallback |
| macOS | `lsof` | `lsof` |

## Notes

- `--kill` sends `SIGTERM` and asks for confirmation per PID. Use `--yes` to skip prompt (careful).
- File lock detection depends on OS tools/APIs available on the machine.
- On Windows, Restart Manager reports processes registered with the locked resource; some low-level locks may not appear.
- Exit code: `0` when matches found, `2` when none found, `1` on usage/runtime error.

## Development

```bash
npm test
npm run check
```

## License

MIT
