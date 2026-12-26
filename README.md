# lookport

Find what process is using a port or locking a file.

Works on Windows, Linux, and macOS.

## Install

```bash
npm install -g lookport
```

Also works:

```bash
npm install -g github:xcloud-xd/lookport
npx lookport --help
```

## Usage

```bash
lookport --help
lookport port 3000
lookport file ./path/to/file
```

Options:

- `--json` show JSON output
- `--kill` ask before stopping the matching process (needs confirmation)
- `--yes` skip confirmation with `--kill`

## Examples

Find port owner:

```bash
lookport port 3000
```

Find file lock:

```bash
lookport file ./app.log
```

JSON:

```bash
lookport port 3000 --json
```

## Exit codes

- `0` match found
- `2` no match found
- `1` error

## Notes

- Port lookup supports TCP/UDP (best effort, depends on OS tools).
- File lock lookup uses Restart Manager on Windows, and `lsof`/`fuser` on Linux/macOS.
- If a required system tool is missing, `lookport` shows an error.

## Development

```bash
npm run check
npm test
```

## Contributing

Issues and pull requests are welcome. If you find a bug or want to improve `lookport`, feel free to open an issue or contribute.

## License

MIT
