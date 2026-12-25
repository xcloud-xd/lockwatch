# lockwatch

Cross-platform CLI that shows what process is using a TCP port or locking a file.

Built for the common debugging questions:

- "What is already using port 3000?"
- "What program has this file locked?"

## Install

### npm (global)

```bash
npm install -g lockwatch
```

Note: if the package is not published on npm yet, publish it first (`npm publish --access public`) or install from GitHub:

```bash
npm install -g github:xcloud-xd/lockwatch
```

### Run without global install

```bash
npx lockwatch port 3000
pnpm dlx lockwatch port 3000
yarn dlx lockwatch port 3000
bunx lockwatch port 3000
```

### From source (GitHub)

```bash
git clone https://github.com/xcloud-xd/lockwatch.git
cd lockwatch
npm install -g .
```

### Install scripts

Linux/macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/xcloud-xd/lockwatch/main/scripts/install.sh | bash
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/xcloud-xd/lockwatch/main/scripts/install.ps1 | iex
```

The scripts require Git and Node.js/npm. If npm is not available, they print manual install instructions.

## Usage

```bash
lockwatch port <port> [--json] [--kill] [--yes]
lockwatch file <path> [--json] [--kill] [--yes]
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

## Behavior / notes

- Exit codes: `0` when matches found, `2` when no match found, `1` on usage/runtime error.
- `--kill` sends `SIGTERM` to each matched PID. It asks for confirmation per PID.
- In non-TTY runs (scripts/CI), `--kill` needs `--yes`; without `--yes` lockwatch will not kill when there is no TTY to confirm.
- Port lookup reports TCP/UDP owners best-effort (platform/tool dependent).
- Invalid arguments and missing target files surface as errors (`lockwatch: ...`, exit 1). OS lookup failures also surface as errors when the command cannot complete.
- File lock detection depends on OS tools/APIs available on the machine.
- On Windows, Restart Manager reports processes registered with the locked resource; some low-level locks may not appear.

## How it works

| Platform | Port lookup | File lock lookup |
|---|---|---|
| Windows | `Get-NetTCPConnection` (PowerShell) / `netstat` fallback | Restart Manager (`rstrtmgr.dll`) via PowerShell |
| Linux | `ss` / `lsof` fallback | `lsof`, then `fuser` fallback |
| macOS | `lsof` | `lsof` |

## Development

```bash
npm test
npm run check
```

## License

MIT