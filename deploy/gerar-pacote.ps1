<#
  Gera pacotes\Ponte-v<versao>-<data>.zip pronto para o servidor.
  Uso (na raiz do projeto): powershell -ExecutionPolicy Bypass -File deploy\gerar-pacote.ps1

  Antes de empacotar roda TUDO e para no primeiro erro:
    - sintaxe dos .js e dos .ps1 (e .ps1 sem acentos: o PowerShell 5 do servidor le como ANSI)
    - npm test no banco de teste (APAGA o schema do banco de teste)
      Banco: $env:TEST_DATABASE_URL ou o PostgreSQL de teste em localhost:55432 (banco chat_cartao_test)
  O node_modules do pacote e montado a parte, so com as dependencias de producao (npm ci --omit=dev).
#>
param([switch]$PularTestes)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$raiz = Split-Path $PSScriptRoot -Parent
function Passo($t) { Write-Host "==> $t" -ForegroundColor Cyan }
function Falha($t) { Write-Host "[ERRO] $t" -ForegroundColor Red; exit 1 }
$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
$npm = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
if (-not $node -or -not $npm) { Falha 'Node.js/npm nao encontrado no PATH.' }

# ---------------------------------------------------------------- conferencias
Passo 'Sintaxe'
$js = Get-ChildItem "$raiz\src", "$raiz\public\js" -Recurse -File -Filter *.js
foreach ($f in $js) {
  & $node --check $f.FullName
  if ($LASTEXITCODE -ne 0) { Falha "erro de sintaxe em $($f.FullName)" }
}
foreach ($ps in Get-ChildItem "$raiz\deploy\*.ps1") {
  $erros = $null
  [void][Management.Automation.Language.Parser]::ParseFile($ps.FullName, [ref]$null, [ref]$erros)
  if ($erros) { Falha "$($ps.Name): $($erros[0].Message) (linha $($erros[0].Extent.StartLineNumber))" }
  if ([IO.File]::ReadAllBytes($ps.FullName) | Where-Object { $_ -gt 127 } | Select-Object -First 1) { Falha "$($ps.Name) tem acento ou caractere fora do ASCII." }
}
Write-Host "    ok ($($js.Count) .js)"

if ($PularTestes) { Write-Host '    [AVISO] testes pulados (-PularTestes)' -ForegroundColor Yellow }
else {
  Passo 'Testes (npm test)'
  $urlTeste = $env:TEST_DATABASE_URL
  if (-not $urlTeste) {
    $c = New-Object System.Net.Sockets.TcpClient
    $aberto = $false
    try { $aberto = $c.ConnectAsync('127.0.0.1', 55432).Wait(1000) -and $c.Connected } catch {} finally { $c.Close() }
    if (-not $aberto) { Falha 'PostgreSQL de teste fora do ar (porta 55432). Suba o banco de teste ou defina TEST_DATABASE_URL.' }
    $urlTeste = 'postgres://postgres:testpw@localhost:55432/chat_cartao_test'
  }
  $env:TEST_DATABASE_URL = $urlTeste
  Push-Location $raiz
  $ErrorActionPreference = 'Continue'
  $saida = @(& $npm test 2>&1 | ForEach-Object { "$_" })
  $cod = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  Pop-Location
  if ($cod -ne 0) { $saida | Select-Object -Last 25 | ForEach-Object { Write-Host "    $_" }; Falha 'npm test falhou.' }
  $saida | Where-Object { $_ -match '(pass|fail) [0-9]+$' } | ForEach-Object { Write-Host "    $_" }
}

# ---------------------------------------------------------------- dependencias de producao
Passo 'Dependencias de producao (npm ci --omit=dev)'
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("ponte-pacote-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force $tmp | Out-Null
Copy-Item "$raiz\package.json", "$raiz\package-lock.json" $tmp
Push-Location $tmp
$ErrorActionPreference = 'Continue'
$saida = @(& $npm ci --omit=dev --ignore-scripts --no-audit --no-fund --prefer-offline 2>&1 | ForEach-Object { "$_" })
$cod = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
Pop-Location
if ($cod -ne 0) { $saida | Select-Object -Last 15 | ForEach-Object { Write-Host "    $_" }; Falha 'npm ci falhou.' }
if (-not (Test-Path "$tmp\node_modules\socket.io\client-dist\socket.io.min.js")) { Falha 'node_modules de producao incompleto (falta socket.io).' }
if (Test-Path "$tmp\node_modules\socket.io-client") { Falha 'socket.io-client (so de teste) entrou no pacote.' }
Write-Host '    ok'

# ---------------------------------------------------------------- lista de arquivos: origem -> caminho no zip
$itens = [ordered]@{}
function Add-Pasta($base, $rel) { Get-ChildItem (Join-Path $base $rel) -Recurse -File | ForEach-Object { $itens[$_.FullName] = 'Ponte/' + $_.FullName.Substring($base.Length + 1).Replace('\', '/') } }
Add-Pasta $raiz 'src'
Add-Pasta $raiz 'public'
Add-Pasta $raiz 'migrations'
Add-Pasta $tmp 'node_modules'
foreach ($f in 'package.json', 'package-lock.json', '.env.example', 'README.md', 'REQUISITOS.md', 'deploy\backup.ps1', 'deploy\liberar-notificacoes.ps1') { $itens[(Join-Path $raiz $f)] = 'Ponte/' + $f.Replace('\', '/') }
$itens[(Join-Path $raiz 'deploy\instalar-servidor.ps1')] = 'Ponte/instalar-servidor.ps1'
foreach ($k in $itens.Keys) { if (-not (Test-Path $k)) { Falha "faltando: $k" } }

# ---------------------------------------------------------------- zip
$versao = (Get-Content "$raiz\package.json" -Raw | ConvertFrom-Json).version
$saidaDir = Join-Path $raiz 'pacotes'
New-Item -ItemType Directory -Force $saidaDir | Out-Null
$zip = Join-Path $saidaDir ("Ponte-v$versao-" + (Get-Date -Format 'yyyyMMdd-HHmm') + '.zip')
Passo "Empacotando $($itens.Count) arquivos"
if (Test-Path $zip) { Remove-Item $zip }
$z = [System.IO.Compression.ZipFile]::Open($zip, 'Create')
try {
  foreach ($k in $itens.Keys) { [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, $k, $itens[$k]) }
  $leia = $z.CreateEntry('Ponte/COMO-INSTALAR.txt')
  $w = New-Object IO.StreamWriter($leia.Open(), (New-Object Text.UTF8Encoding($false)))
  $w.Write(@"
Ponte (chat do cartao) v$versao - pacote gerado em $(Get-Date -Format 'dd/MM/yyyy HH:mm')

1. Extraia este zip FORA da pasta do sistema (ex.: Downloads).
2. Abra o PowerShell como Administrador, entre na pasta Ponte extraida e rode:
     powershell -ExecutionPolicy Bypass -File instalar-servidor.ps1
3. Primeira vez: ele pede a senha do usuario postgres, cria o banco "ponte" (usuario ponte_app),
   cria o administrador "admin.ti" e mostra a senha provisoria (anote; nao fica em nenhum log).
4. Acesse http://SEU-SERVIDOR:4100 , entre com o admin, troque a senha e
   cadastre as pessoas em Administracao (menu do avatar).

O instalador faz backup antes (pasta, anexos e banco), aplica as migracoes, configura o
servico "PonteCartao" com reinicio automatico, agenda o backup diario do banco e dos anexos
(tarefa PonteCartao-Backup, 02:45, guarda 30 dias) e volta a versao anterior se algo falhar.
Para atualizar depois: mesmo comando, com o pacote novo.

Notificacoes na area de trabalho (Chrome/Edge so mostram em https): em CADA maquina da equipe
do cartao, PowerShell como Administrador:
     powershell -ExecutionPolicy Bypass -File deploy\liberar-notificacoes.ps1
Depois feche e abra o navegador e clique em "Ativar notificacoes" na Ponte.

Opcoes: -Porta 4100  -Destino "C:\sistemas\Ponte"  -PastaBackup D:\Backups\Ponte  -AdminLogin admin.ti
"@.Replace("`r`n", "`n").Replace("`n", "`r`n"))
  $w.Dispose()
} finally { $z.Dispose() }
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
Write-Host ("Pacote: $zip ({0:N1} MB)" -f ((Get-Item $zip).Length / 1MB)) -ForegroundColor Green
