$ErrorActionPreference = 'Stop'
$Repo = 'xcloud-xd/lockwatch'
$RepoUrl = "https://github.com/$Repo.git"
$TarballUrl = "https://github.com/$Repo/archive/refs/heads/main.tar.gz"

function Say($m) { Write-Host $m }

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Write-Host "lockwatch install: npm not found. Install Node.js (includes npm) first, then rerun."
  Write-Host "Manual install: git clone $RepoUrl; cd lockwatch; npm install -g ."
  exit 1
}

$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("lockwatch-install-" + [System.Guid]::NewGuid().ToString('n'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
  if (Get-Command git -ErrorAction SilentlyContinue) {
    Say "Cloning $RepoUrl..."
    & git clone --depth 1 $RepoUrl (Join-Path $tmp 'lockwatch')
    if ($LASTEXITCODE -ne 0) { throw "git clone failed." }
    $src = Join-Path $tmp 'lockwatch'
  } else {
    Say "Downloading $TarballUrl..."
    $tar = Join-Path $tmp 'lockwatch.tar.gz'
    Invoke-WebRequest -Uri $TarballUrl -OutFile $tar
    & tar -xzf $tar -C $tmp
    if ($LASTEXITCODE -ne 0) { throw "tar extract failed." }
    $src = Get-ChildItem -Path $tmp -Directory | Where-Object { $_.Name -like 'lockwatch-*' } | Select-Object -First 1 -ExpandProperty FullName
  }

  if (-not $src -or -not (Test-Path $src)) { throw "could not locate downloaded source." }

  Say "Installing lockwatch globally with npm..."
  & npm install -g $src
  if ($LASTEXITCODE -ne 0) { throw "npm install failed." }
  Say "Done. Run: lockwatch --help"
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}