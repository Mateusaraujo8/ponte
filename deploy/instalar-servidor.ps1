<#
  Ponte (chat do cartao) - instala ou atualiza no servidor Windows (SEU-SERVIDOR) em um comando.

  PowerShell COMO ADMINISTRADOR, de dentro da pasta extraida do pacote:
      powershell -ExecutionPolicy Bypass -File instalar-servidor.ps1

  O que faz:
    1. Confere Node 20+, NSSM, PostgreSQL e a porta
    2. Primeira vez: pede a senha do usuario postgres e cria o banco "ponte" com usuario proprio (ponte_app)
       Atualizacao: backup da pasta (com os anexos) + pg_dump em <Destino>-backup\<data> (guarda 15)
    3. Para o servico, copia a versao nova (mantem .env e uploads), aplica as migracoes
    4. Primeira vez: cria o administrador e mostra a senha provisoria
    5. Servico NSSM com inicio automatico (atrasado, depois do PostgreSQL) e reinicio sozinho se cair
    6. Liga, confere /api/health e, se falhar, volta a versao anterior sozinho
    7. Libera a porta no firewall e agenda o backup diario do banco e dos anexos (30 dias)

  Opcoes: -Porta 4100  -Destino "C:\sistemas\Ponte"  -HoraBackup 02:45  -PastaBackup D:\Backups\Ponte
          -AdminLogin admin.ti -AdminNome "Equipe TI"  -SemBackupBanco (nao recomendado)
#>
param(
  [string]$Destino = 'C:\sistemas\Ponte',
  [int]$Porta = 4100,
  [string]$Servico = 'PonteCartao',
  [string]$Nssm = 'C:\nssm\nssm.exe',
  [string]$PgHost = 'localhost',
  [int]$PgPorta = 5432,
  [string]$HoraBackup = '02:45',
  [string]$PastaBackup = '',
  [string]$AdminLogin = 'admin.ti',
  [string]$AdminNome = 'Equipe TI',
  [switch]$SemBackupBanco
)
$ErrorActionPreference = 'Stop'
$Origem = $PSScriptRoot
$Destino = $Destino.TrimEnd('\')
$Stamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$BackupRoot = "$Destino-backup"
$Bk = Join-Path $BackupRoot $Stamp
$EnvArq = "$Destino\.env"
$TarefaBackup = "$Servico-Backup"
# pastas trocadas inteiras pela versao nova (.env e uploads ficam)
$Trocadas = 'src', 'public', 'migrations', 'node_modules', 'deploy'

function Passo($t) { Write-Host "`n==> $t" -ForegroundColor Cyan }
function Ok($t) { Write-Host "    $t" -ForegroundColor Green }
function Aviso($t) { Write-Host "    [AVISO] $t" -ForegroundColor Yellow }
function Falha($t) { Write-Host "`n[ERRO] $t" -ForegroundColor Red; try { Stop-Transcript | Out-Null } catch {}; exit 1 }
function Nssm-Set { & $Nssm set $Servico @args | Out-Null; if ($LASTEXITCODE -ne 0) { Falha "nssm set $($args[0]) falhou." } }
# roda o node na pasta do sistema e mostra a saida (PowerShell 5 transforma o stderr em erro com 2>&1)
function Node-Run([string]$pasta, [string[]]$argumentos) {
  Push-Location $pasta
  $ErrorActionPreference = 'Continue'
  try { $saida = @(& $node @argumentos 2>&1 | ForEach-Object { "$_" }); $cod = $LASTEXITCODE }
  finally { $ErrorActionPreference = 'Stop'; Pop-Location }
  return [pscustomobject]@{ Saida = $saida; Codigo = $cod }
}

# ---------------------------------------------------------------- 0. conferencias
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Falha 'Abra o PowerShell como Administrador.' }
if (-not (Test-Path "$Origem\public\index.html") -or -not (Test-Path "$Origem\src\index.js")) { Falha "Rode de dentro da pasta extraida do pacote (nao achei public\index.html e src\index.js em $Origem)." }
if ((Resolve-Path $Origem).Path.TrimEnd('\') -ieq $Destino) { Falha 'Extraia o pacote em outra pasta (ex.: Downloads), nao dentro do destino.' }
if (-not (Test-Path $Nssm)) { Falha "Nao achei o NSSM em $Nssm (use -Nssm <caminho>)." }
$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) { Falha 'Node.js nao encontrado no PATH.' }
$nodeVer = [version]((& $node -v).TrimStart('v'))
if ($nodeVer.Major -lt 20) { Falha "Node $nodeVer e muito antigo; instale o Node 20 LTS ou mais novo." }
try { [void][datetime]::ParseExact($HoraBackup, 'HH:mm', $null) } catch { Falha "HoraBackup invalida: $HoraBackup (use HH:mm)." }
if ($AdminLogin -cnotmatch '^[a-z0-9._-]{3,30}$') { Falha 'AdminLogin: 3 a 30 letras minusculas, numeros, ponto, _ ou -.' }

$primeira = -not (Test-Path $EnvArq)
New-Item -ItemType Directory -Force $Bk | Out-Null
Start-Transcript -Path "$Bk\instalacao.log" | Out-Null
Write-Host "Ponte -> $Destino  (porta $Porta, node $nodeVer, $(if ($primeira) { 'PRIMEIRA instalacao' } else { 'atualizacao' }))"

$svc = Get-Service -Name $Servico -ErrorAction SilentlyContinue
$ocupada = Get-NetTCPConnection -LocalPort $Porta -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($ocupada) {
  $dono = (Get-CimInstance Win32_Process -Filter "ProcessId=$($ocupada.OwningProcess)" -ErrorAction SilentlyContinue)
  $doServico = $svc -and ((Get-CimInstance Win32_Service -Filter "Name='$Servico'").ProcessId -in @($ocupada.OwningProcess, $dono.ParentProcessId))
  if (-not $doServico) { Falha "A porta $Porta ja esta em uso por outro programa (PID $($ocupada.OwningProcess): $($dono.Name)). Use -Porta <outra>." }
}

# PostgreSQL: pg_dump (backup) e o servico (para o Windows ligar o site depois do banco)
$pgDump = (Get-Command pg_dump.exe -ErrorAction SilentlyContinue).Source
if (-not $pgDump) { $pgDump = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\pg_dump.exe' -ErrorAction SilentlyContinue | Sort-Object { [int]($_.Directory.Parent.Name -replace '\D', '') } -Descending | Select-Object -First 1 -ExpandProperty FullName }
if ($pgDump) { Ok "pg_dump: $pgDump" } else { Aviso 'pg_dump nao encontrado: o backup diario nao vai funcionar ate instalar as ferramentas do PostgreSQL.' }
$pgSvc = $null
if ($PgHost -in 'localhost', '127.0.0.1') {
  $pgSvc = Get-Service -Name 'postgresql*' -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Running' } | Select-Object -First 1
  if ($pgSvc) { Ok "PostgreSQL: servico $($pgSvc.Name)" } else { Aviso 'Nao achei o servico do PostgreSQL rodando nesta maquina.' }
}

# ---------------------------------------------------------------- 1. backup
if (Test-Path $Destino) {
  Passo "Backup da pasta atual (com os anexos) em $Bk"
  robocopy $Destino $Bk /E /XD "$Destino\node_modules" "$Destino\logs" /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { Falha "robocopy falhou no backup (codigo $LASTEXITCODE)." }
  Ok 'Pasta copiada.'
}
if (-not $primeira) {
  Passo 'Backup do banco (pg_dump)'
  $url = ''
  foreach ($l in [IO.File]::ReadAllLines($EnvArq)) { if ($l -match '^\s*DATABASE_URL\s*=(.*)$') { $url = $matches[1].Trim().Trim('"').Trim("'") } }
  if ($pgDump -and $url) {
    & $pgDump --dbname=$url -Fc -f "$Bk\banco.dump"
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path "$Bk\banco.dump")) {
      if ($SemBackupBanco) { Aviso 'pg_dump falhou; seguindo sem backup do banco.' } else { Falha 'pg_dump falhou. Corrija ou rode com -SemBackupBanco (nao recomendado).' }
    } else { Ok ('banco.dump: {0:N1} MB' -f ((Get-Item "$Bk\banco.dump").Length / 1MB)) }
  } elseif (-not $SemBackupBanco) { Falha 'Sem pg_dump (ou DATABASE_URL vazio): nao atualizo sem backup do banco. Use -SemBackupBanco se tiver certeza.' }
  else { Aviso 'Sem backup do banco.' }
}
# guarda so os 15 backups de instalacao mais recentes
Get-ChildItem $BackupRoot -Directory | Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_\d{6}$' } | Sort-Object Name -Descending | Select-Object -Skip 15 | Remove-Item -Recurse -Force

# ---------------------------------------------------------------- 2. banco (primeira vez)
$novoEnv = $null
if ($primeira) {
  Passo "Criando o banco 'ponte' e o usuario 'ponte_app' no PostgreSQL ($PgHost`:$PgPorta)"
  Write-Host '    Senha do usuario postgres (nao fica salva):' -ForegroundColor Yellow
  $sec = Read-Host -AsSecureString
  $senha = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
  if (-not $senha) { Falha 'Senha vazia.' }
  $env:PG_ADMIN_URL = "postgres://postgres:$([uri]::EscapeDataString($senha))@$PgHost`:$PgPorta/postgres"
  $senha = $null
  try { $r = Node-Run $Origem @('src\prepare-db.js') }
  finally { Remove-Item Env:PG_ADMIN_URL -ErrorAction SilentlyContinue }
  if ($r.Codigo -ne 0) { Falha "Nao consegui preparar o banco: $($r.Saida -join ' ')" }
  $r.Saida | Select-Object -SkipLast 1 | ForEach-Object { Ok $_ }
  $dbUrl = $r.Saida[-1].Trim()
  if ($dbUrl -notmatch '^postgres://') { Falha "Resposta inesperada ao preparar o banco: $dbUrl" }
  $bytes = New-Object byte[] 48
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $jwt = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  $novoEnv = @(
    '# Gerado pelo instalador. Tem a senha do banco e o segredo das sessoes: nao compartilhe.',
    "PORT=$Porta",
    "DATABASE_URL=$dbUrl",
    "JWT_SECRET=$jwt",
    '# Pasta dos anexos (fora da pasta publica; entra no backup diario)',
    'UPLOAD_DIR=./uploads',
    '# Dias que os anexos ficam guardados (LGPD)',
    'RETENTION_DAYS=90',
    'MAX_UPLOAD_MB=10',
    '# true somente quando o sistema for acessado por https',
    'COOKIE_SECURE=false')
  $dbUrl = $null; $jwt = $null
}

# ---------------------------------------------------------------- 3. parar, copiar, migrar
function Esperar-Porta([bool]$livre, [int]$seg) {
  for ($i = 0; $i -lt $seg; $i++) {
    $l = Get-NetTCPConnection -LocalPort $Porta -State Listen -ErrorAction SilentlyContinue
    if ($livre -eq (-not $l)) { return $true }
    Start-Sleep -Seconds 1
  }
  return $false
}
function Parar {
  if (Get-Service -Name $Servico -ErrorAction SilentlyContinue) { & $Nssm stop $Servico | Out-Null }
  if (-not (Esperar-Porta $true 20)) { Falha "Nao consegui liberar a porta $Porta." }
}
function Saudavel {
  for ($i = 0; $i -lt 40; $i++) {
    try { $r = Invoke-WebRequest "http://127.0.0.1:$Porta/api/health" -UseBasicParsing -TimeoutSec 3; if ($r.Content -match '"ok":true') { return $true } } catch {}
    Start-Sleep -Seconds 1
  }
  return $false
}
function Voltar($motivo) {
  Write-Host "`n[ERRO] $motivo" -ForegroundColor Red
  if (-not (Test-Path "$Bk\src")) {
    Write-Host "    Nao ha versao anterior para restaurar. Log do servico: $Destino\logs\servico.log" -ForegroundColor Yellow
    try { Stop-Transcript | Out-Null } catch {}
    exit 1
  }
  Write-Host '    Voltando a versao anterior...' -ForegroundColor Yellow
  & $Nssm stop $Servico | Out-Null
  [void](Esperar-Porta $true 20)
  foreach ($d in $Trocadas) { if (Test-Path "$Destino\$d") { Remove-Item "$Destino\$d" -Recurse -Force } }
  robocopy $Bk $Destino /E /XF instalacao.log banco.dump /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
  & $Nssm start $Servico | Out-Null
  if (Saudavel) { Write-Host '    Versao anterior restaurada e no ar. (Migracoes que deram certo ficam no banco; a que falhou foi desfeita.)' -ForegroundColor Yellow }
  else { Write-Host "    Restaurei os arquivos, mas o site nao respondeu. Banco antes da atualizacao: $Bk\banco.dump" -ForegroundColor Red }
  Write-Host "    Log: $Bk\instalacao.log  |  Servico: $Destino\logs\servico.log"
  try { Stop-Transcript | Out-Null } catch {}
  exit 1
}

if ($svc) { Passo 'Parando o servico'; Parar; Ok 'Parado.' }

Passo "Copiando a versao nova para $Destino"
foreach ($d in $Trocadas) { if (Test-Path "$Destino\$d") { Remove-Item "$Destino\$d" -Recurse -Force } }
New-Item -ItemType Directory -Force "$Destino\logs", "$Destino\uploads" | Out-Null
robocopy $Origem $Destino /E /XF .env instalacao.log /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { Voltar "robocopy falhou (codigo $LASTEXITCODE)" }
if ($novoEnv) { [IO.File]::WriteAllLines($EnvArq, [string[]]$novoEnv, (New-Object Text.UTF8Encoding($false))); Ok '.env criado.' }
# so administradores e o SYSTEM leem o .env (senha do banco) e os anexos (documentos de clientes - LGPD)
icacls $EnvArq /inheritance:r /grant:r '*S-1-5-32-544:F' '*S-1-5-18:F' | Out-Null
icacls "$Destino\uploads" /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' | Out-Null
Ok 'Arquivos copiados (.env e anexos protegidos: so Administradores e SYSTEM).'

Passo 'Aplicando as migracoes do banco'
$r = Node-Run $Destino @('src\migrate.js')
$r.Saida | ForEach-Object { Write-Host "    $_" }
if ($r.Codigo -ne 0) { Voltar 'A migracao falhou (veja a mensagem acima)' }

if ($primeira) {
  Passo "Administrador '$AdminLogin'"
  # senha provisoria aleatoria (sem letras/numeros que confundem: 0 O 1 l I)
  $chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'.ToCharArray()
  $b = New-Object byte[] 12
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  $prov = -join ($b | ForEach-Object { $chars[$_ % $chars.Length] })
  $r = Node-Run $Destino @('src\create-admin.js', $AdminLogin, $AdminNome, $prov)
  $r.Saida | ForEach-Object { Write-Host "    $_" }
  if ($r.Codigo -ne 0) { Voltar 'Nao consegui criar o administrador.' }
  # a senha so aparece na tela: o log da instalacao fica pausado nessa hora
  try { Stop-Transcript | Out-Null } catch {}
  Write-Host "    Login: $AdminLogin    Senha provisoria: $prov" -ForegroundColor Yellow
  Write-Host '    ANOTE: ela nao aparece de novo (e sera trocada no primeiro acesso).' -ForegroundColor Yellow
  $prov = $null
  Start-Transcript -Path "$Bk\instalacao.log" -Append | Out-Null
}

# ---------------------------------------------------------------- 4. servico do Windows
Passo "Servico $Servico (inicio automatico + reinicio se cair)"
if (-not (Get-Service -Name $Servico -ErrorAction SilentlyContinue)) {
  & $Nssm install $Servico $node 'src\index.js' | Out-Null
  if ($LASTEXITCODE -ne 0) { Falha 'nssm install falhou.' }
  Ok 'Servico criado.'
}
Nssm-Set Application $node
Nssm-Set AppParameters 'src\index.js'
Nssm-Set AppDirectory $Destino
Nssm-Set AppEnvironmentExtra 'NODE_ENV=production'
Nssm-Set DisplayName 'Ponte - chat do cartao'
Nssm-Set Description 'Ponte - chat interno do Cartao da loja (Node + PostgreSQL)'
Nssm-Set Start SERVICE_DELAYED_AUTO_START
if ($pgSvc) { Nssm-Set DependOnService $pgSvc.Name; Ok "So liga depois do $($pgSvc.Name)." }
Nssm-Set AppStdout "$Destino\logs\servico.log"
Nssm-Set AppStderr "$Destino\logs\servico.log"
Nssm-Set AppRotateFiles 1
Nssm-Set AppRotateOnline 1
Nssm-Set AppRotateBytes 10485760
# NSSM reinicia o node se ele sair (espera 5 s; se cair em menos de 10 s, vai espacando)
Nssm-Set AppExit Default Restart
Nssm-Set AppRestartDelay 5000
Nssm-Set AppThrottle 10000
# Recuperacao do Windows: se o proprio servico falhar, reinicia em 1 min (3 vezes; zera em 1 dia)
sc.exe failure $Servico reset= 86400 actions= restart/60000/restart/60000/restart/60000 | Out-Null
sc.exe failureflag $Servico 1 | Out-Null
Ok 'Inicio automatico (atrasado), reinicio automatico e logs de 10 MB configurados.'

# ---------------------------------------------------------------- 5. ligar e conferir
Passo 'Ligando'
& $Nssm start $Servico | Out-Null
if (-not (Saudavel)) { Voltar "O sistema nao respondeu em http://127.0.0.1:$Porta/api/health" }
$csp = (Invoke-WebRequest "http://127.0.0.1:$Porta/" -UseBasicParsing).Headers['Content-Security-Policy']
if (-not $csp) { Aviso 'Respondeu, mas sem o cabecalho de seguranca: confira se e mesmo a versao nova.' }
Ok 'Respondendo em /api/health.'

$regra = "Ponte chat cartao (TCP $Porta)"
if (-not (Get-NetFirewallRule -DisplayName $regra -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName $regra -Direction Inbound -Protocol TCP -LocalPort $Porta -Action Allow -Profile Domain,Private | Out-Null
  Ok "Porta $Porta liberada no firewall."
}

# ---------------------------------------------------------------- 6. backup diario
Passo "Backup diario do banco e dos anexos as $HoraBackup (tarefa $TarefaBackup, guarda 30 dias)"
$argPasta = if ($PastaBackup) { " -Pasta `"$PastaBackup`"" } else { '' }
$acao = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$Destino\deploy\backup.ps1`" -Destino `"$Destino`"$argPasta"
$gat = New-ScheduledTaskTrigger -Daily -At $HoraBackup
$conf = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1)
$princ = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $TarefaBackup -Action $acao -Trigger $gat -Settings $conf -Principal $princ -Force | Out-Null
$pastaBk = if ($PastaBackup) { $PastaBackup } else { "$Destino-backup\diario" }
Start-ScheduledTask -TaskName $TarefaBackup
Start-Sleep -Seconds 2
for ($i = 0; $i -lt 60 -and (Get-ScheduledTask -TaskName $TarefaBackup).State -eq 'Running'; $i++) { Start-Sleep -Seconds 1 }
if (Test-Path "$pastaBk\backup.log") {
  $ult = Get-Content "$pastaBk\backup.log" -Tail 2
  if ($ult -match 'ERRO') { Aviso "Primeiro backup falhou: $($ult -join ' | ')" } else { $ult | ForEach-Object { Ok "Primeiro backup: $_" } }
} else { Aviso "O primeiro backup nao gravou log em $pastaBk ainda; confira mais tarde." }
if (-not $PastaBackup) { Aviso 'O backup fica no mesmo disco do servidor. O ideal e -PastaBackup em outro disco ou compartilhamento.' }

$ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1).IPAddress
if (-not $ip) { $ip = $env:COMPUTERNAME }
Write-Host "`nPronto! Ponte no ar em http://$ip`:$Porta" -ForegroundColor Green
Write-Host "  Backup desta instalacao: $Bk"
Write-Host "  Backups diarios:         $pastaBk"
Write-Host "  Log do sistema:          $Destino\logs\servico.log"
try { Stop-Transcript | Out-Null } catch {}
