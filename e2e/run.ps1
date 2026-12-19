# Runs the end-to-end tests against a throwaway copy of the full stack: the Compose project helpdesk-e2e, with no
# published ports, a new database and new random secrets for every run. When it ends, pass or fail, it removes the
# project's containers, volumes and the images it built. It never prints a secret.
#
#   powershell -NoProfile -File e2e\run.ps1             every test file
#   powershell -NoProfile -File e2e\run.ps1 -Spec auth  only the test files whose name contains "auth"
#
# Needs Docker running. Reports and traces stay in a folder under %TEMP%, outside the repository: a trace keeps what
# was typed, the password of the run included. The folder is deleted when every test passes.
param(
  [string]$Spec = ''
)

$ErrorActionPreference = 'Stop'
$project = 'helpdesk-e2e'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$composeFiles = @('-f', (Join-Path $repo 'docker-compose.yml'), '-f', (Join-Path $repo 'e2e\docker-compose.e2e.yml'))

function New-RandomBytes([int]$Count) {
  $bytes = New-Object byte[] $Count
  $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $generator.GetBytes($bytes) } finally { $generator.Dispose() }
  return , $bytes
}

function New-RandomHex([int]$Count) {
  -join ((New-RandomBytes $Count) | ForEach-Object { $_.ToString('x2') })
}

function New-RunFolder {
  $folder = Join-Path ([IO.Path]::GetTempPath()) "helpdesk-e2e-$(New-RandomHex 4)"
  New-Item -ItemType Directory $folder | Out-Null
  $folder
}

# Every value is new for each file. Compose reads it for interpolation only; nothing here is printed.
function New-EnvFile([string]$Folder, [string]$OutFolder) {
  $path = Join-Path $Folder 'e2e.env'
  $lines = @(
    'POSTGRES_DB=helpdesk_e2e',
    'POSTGRES_USER=e2e',
    "POSTGRES_PASSWORD=$(New-RandomHex 24)",
    "Jwt__SigningKey=$([Convert]::ToBase64String((New-RandomBytes 48)))",
    "E2E_RUN_ID=$(New-RandomHex 4)",
    "E2E_PASSWORD=$(New-RandomHex 16)",
    "E2E_OUT=$OutFolder"
  )
  [IO.File]::WriteAllLines($path, $lines, (New-Object Text.UTF8Encoding($false)))
  $path
}

function Invoke-Compose([string]$EnvFile, [string[]]$Arguments) {
  & docker compose -p $project --env-file $EnvFile @composeFiles @Arguments
  if ($LASTEXITCODE -ne 0) { throw "docker compose $($Arguments -join ' ') failed with exit code $LASTEXITCODE" }
}

# The name compose resolves from these files and -p, checked before anything is created or removed.
function Assert-Project([string]$EnvFile) {
  $resolved = (& docker compose -p $project --env-file $EnvFile @composeFiles config --format json | ConvertFrom-Json).name
  if ($LASTEXITCODE -ne 0) { throw "docker compose config failed with exit code $LASTEXITCODE" }
  if ($resolved -ne $project) { throw "Refusing to continue: the project resolved as '$resolved', not '$project'" }
  "Project checked: $resolved"
}

# Removes whatever the project left, from this run or an interrupted one. Uses a new env file of its own, so it works
# when the old one is gone; down only needs the values to read the compose files.
function Remove-Stack {
  $folder = New-RunFolder
  try {
    $envFile = New-EnvFile $folder $folder
    Assert-Project $envFile
    $containers = @(& docker compose -p $project --env-file $envFile @composeFiles --profile e2e ps -a --format '{{.Name}}')
    if ($LASTEXITCODE -ne 0) { throw "docker compose ps failed with exit code $LASTEXITCODE" }
    "Removing project ${project}: $($containers.Count) container(s), its volumes and the images it built"
    Invoke-Compose $envFile @('--profile', 'e2e', 'down', '--volumes', '--rmi', 'local', '--remove-orphans')
  } finally {
    Remove-Item -Recurse -Force $folder
  }
}

$runFolder = New-RunFolder
$outFolder = Join-Path $runFolder 'out'
New-Item -ItemType Directory $outFolder | Out-Null
$envFile = New-EnvFile $runFolder $outFolder
$exitCode = 1

Push-Location $repo
try {
  Remove-Stack
  Assert-Project $envFile
  Invoke-Compose $envFile @('up', '--build', '--detach', '--quiet-pull')
  Invoke-Compose $envFile @('run', '--rm', '--no-deps', 'e2e', 'node', '/src/wait-ready.ts')
  Invoke-Compose $envFile @('run', '--rm', '--no-deps', 'e2e', 'node', '/src/register.ts')

  # Public sign-up only creates clients. The role is in each address (see e2e/src/accounts.ts), and the database is
  # new for this run, so the patterns match only this run's accounts.
  $sql = "UPDATE users SET role = 'Agent' WHERE email LIKE 'e2e-agent%@example.test'; " +
    "UPDATE users SET role = 'Admin' WHERE email LIKE 'e2e-admin%@example.test'; " +
    "SELECT role || ' ' || count(*) FROM users GROUP BY role ORDER BY role;"
  $roles = @(& docker compose -p $project --env-file $envFile @composeFiles exec -T db psql -q -t -A -U e2e -d helpdesk_e2e -c $sql)
  if ($LASTEXITCODE -ne 0) { throw "Promoting the staff accounts failed with exit code $LASTEXITCODE" }
  $roles = @($roles | Where-Object { $_ })
  if (($roles -join ', ') -ne 'Admin 1, Agent 2, Client 2') { throw "Unexpected accounts by role: $($roles -join ', ')" }
  "Accounts by role: $($roles -join ', ')"

  $testArguments = @('run', '--rm', '--no-deps', 'e2e', 'bash', '/src/run-tests.sh')
  if ($Spec) { $testArguments += $Spec }
  & docker compose -p $project --env-file $envFile @composeFiles @testArguments
  $exitCode = $LASTEXITCODE
} finally {
  Remove-Stack
  Remove-Item -Force $envFile
  Pop-Location
}

if ($exitCode -eq 0) {
  Remove-Item -Recurse -Force $runFolder
  'End-to-end tests passed.'
} else {
  "End-to-end tests failed (exit code $exitCode). Report and traces: $outFolder"
}
exit $exitCode
