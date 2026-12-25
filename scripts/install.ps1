$ErrorActionPreference = 'Stop'
$Repo = 'xcloud-xd/lookport'
$RepoUrl = "https://github.com/$Repo.git"
$TarballUrl = "https://github.com/$Repo/archive/refs/heads/main.tar.gz"

function Say($m) { Write-Host $m }

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Write-Host "lookport install: npm not found. Install Node.js (includes npm) first, then rerun."
  Write-Host "Manual install: git clone $RepoUrl; cd lookport; npm install -g ."
  exit 1
}

$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("lookport-install-" + [System.Guid]::NewGuid().ToString('n'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
  if (Get-Command git -ErrorAction SilentlyContinue) {
    Say "Cloning $RepoUrl..."
    & git clone --depth 1 $RepoUrl (Join-Path $tmp 'lookport')
    if ($LASTEXITCODE -ne 0) { throw "git clone failed." }
    $src = Join-Path $tmp 'lookport'
  } else {
    Say "Downloading $TarballUrl..."
    $tar = Join-Path $tmp 'lookport.tar.gz'
    Invoke-WebRequest -Uri $TarballUrl -OutFile $tar
    & tar -xzf $tar -C $tmp
    if ($LASTEXITCODE -ne 0) { throw "tar extract failed." }
    $src = Get-ChildItem -Path $tmp -Directory | Where-Object { $_.Name -like 'lookport-*' } | Select-Object -First 1 -ExpandProperty FullName
  }

  if (-not $src -or -not (Test-Path $src)) { throw "could not locate downloaded source." }

  Say "Installing lookport globally with npm..."
  & npm install -g $src
  if ($LASTEXITCODE -ne 0) { throw "npm install failed." }
  Say "Done. Run: lookport --help"
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}