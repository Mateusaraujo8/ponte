<#
  Backup diario da Ponte (tarefa agendada "PonteCartao-Backup", criada pelo instalar-servidor.ps1).
  - banco:   pg_dump -Fc -> <Pasta>\ponte_AAAA-MM-DD_HHmm.dump (guarda os ultimos $Dias dias)
  - anexos:  espelho da pasta uploads em <Pasta>\uploads (o que o sistema apagou pela LGPD some daqui tambem)
  - log:     <Pasta>\backup.log
  Restaurar o banco (num banco vazio):  pg_restore --clean --if-exists --no-owner -d <DATABASE_URL> <arquivo.dump>
  Restaurar os anexos: copiar <Pasta>\uploads de volta para <Destino>\uploads
#>
param(
  [string]$Destino = (Split-Path -Parent $PSScriptRoot),
  [string]$Pasta = '',
  [int]$Dias = 30
)
$ErrorActionPreference = 'Stop'
if (-not $Pasta) { $Pasta = "$Destino-backup\diario" }
New-Item -ItemType Directory -Force $Pasta | Out-Null
$log = Join-Path $Pasta 'backup.log'
function Log($t) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $t" | Add-Content -Path $log -Encoding ascii }

try {
  $url = ''; $up = 'uploads'
  foreach ($l in [IO.File]::ReadAllLines("$Destino\.env")) {
    if ($l -match '^\s*DATABASE_URL\s*=(.*)$') { $url = $matches[1].Trim().Trim('"').Trim("'") }
    if ($l -match '^\s*UPLOAD_DIR\s*=(.*)$') { $up = $matches[1].Trim().Trim('"').Trim("'") }
  }
  if (-not $url) { throw 'DATABASE_URL vazio no .env' }
  $pgDump = (Get-Command pg_dump.exe -ErrorAction SilentlyContinue).Source
  if (-not $pgDump) { $pgDump = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\pg_dump.exe' -ErrorAction SilentlyContinue | Sort-Object { [int]($_.Directory.Parent.Name -replace '\D', '') } -Descending | Select-Object -First 1 -ExpandProperty FullName }
  if (-not $pgDump) { throw 'pg_dump nao encontrado (instale o PostgreSQL ou coloque o bin no PATH)' }

  $arq = Join-Path $Pasta "ponte_$(Get-Date -Format 'yyyy-MM-dd_HHmm').dump"
  & $pgDump --dbname=$url -Fc -f $arq
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $arq) -or (Get-Item $arq).Length -lt 1024) { throw "pg_dump falhou (codigo $LASTEXITCODE)" }
  Log ('ok banco: {0} ({1:N1} MB)' -f (Split-Path -Leaf $arq), ((Get-Item $arq).Length / 1MB))

  $velhos = @(Get-ChildItem (Join-Path $Pasta 'ponte_*.dump') | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$Dias) })
  if ($velhos.Count) { $velhos | Remove-Item -Force; Log "apagados $($velhos.Count) backup(s) com mais de $Dias dias" }

  if (-not [IO.Path]::IsPathRooted($up)) { $up = Join-Path $Destino $up }
  if (Test-Path $up) {
    robocopy $up (Join-Path $Pasta 'uploads') /MIR /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy dos anexos falhou (codigo $LASTEXITCODE)" }
    $qtd = @(Get-ChildItem (Join-Path $Pasta 'uploads') -File).Count
    Log "ok anexos: $qtd arquivo(s)"
  }
} catch {
  Log "ERRO: $($_.Exception.Message)"
  exit 1
}
exit 0
