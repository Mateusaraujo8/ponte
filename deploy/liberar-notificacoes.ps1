<#
  Ponte - libera as notificacoes na area de trabalho no Chrome e no Edge DESTE computador.

  Chrome e Edge so mostram notificacao em site https. A Ponte roda em http://SEU-SERVIDOR:4100,
  entao este script grava a politica "OverrideSecurityRestrictionsOnInsecureOrigin" so para esse endereco.
  Nao muda nada para outros sites.

  PowerShell COMO ADMINISTRADOR na maquina da pessoa do cartao:
      powershell -ExecutionPolicy Bypass -File liberar-notificacoes.ps1
  Desfazer:
      powershell -ExecutionPolicy Bypass -File liberar-notificacoes.ps1 -Remover

  Depois: feche TODAS as janelas do Chrome/Edge e abra de novo (confira em chrome://policy ou edge://policy),
  entre na Ponte e clique em "Ativar notificacoes".
  Para varias maquinas de uma vez: a mesma politica existe na GPO (modelos ADMX do Chrome e do Edge).
#>
param(
  [string]$Endereco = 'http://SEU-SERVIDOR:4100',
  [switch]$Remover
)
$ErrorActionPreference = 'Stop'
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Write-Host '[ERRO] Abra o PowerShell como Administrador.' -ForegroundColor Red; exit 1 }
$Endereco = $Endereco.TrimEnd('/')
if ($Endereco -notmatch '^http://[^/\s]+$') { Write-Host "[ERRO] Endereco invalido: $Endereco (ex.: http://SEU-SERVIDOR:4100)" -ForegroundColor Red; exit 1 }

$navegadores = [ordered]@{
  'Google Chrome'  = 'HKLM:\SOFTWARE\Policies\Google\Chrome\OverrideSecurityRestrictionsOnInsecureOrigin'
  'Microsoft Edge' = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\OverrideSecurityRestrictionsOnInsecureOrigin'
}

foreach ($nome in $navegadores.Keys) {
  $chave = $navegadores[$nome]
  # a lista e numerada (1, 2, 3...): pode ter outros enderecos de outros sistemas, que ficam como estao
  $atuais = @{}
  if (Test-Path $chave) {
    $item = Get-Item $chave
    foreach ($v in $item.GetValueNames()) { $atuais[$v] = [string]$item.GetValue($v) }
  }
  $existente = $atuais.Keys | Where-Object { $atuais[$_].TrimEnd('/') -ieq $Endereco } | Select-Object -First 1

  if ($Remover) {
    if ($existente) { Remove-ItemProperty -Path $chave -Name $existente; Write-Host "  $nome : removido" -ForegroundColor Green }
    else { Write-Host "  $nome : nao estava liberado" }
    continue
  }
  if ($existente) { Write-Host "  $nome : ja estava liberado" -ForegroundColor Green; continue }
  if (-not (Test-Path $chave)) { New-Item -Path $chave -Force | Out-Null }
  $n = 1
  while ($atuais.ContainsKey([string]$n)) { $n++ }
  New-ItemProperty -Path $chave -Name ([string]$n) -Value $Endereco -PropertyType String -Force | Out-Null
  Write-Host "  $nome : liberado ($Endereco)" -ForegroundColor Green
}

if (-not $Remover) {
  Write-Host ''
  Write-Host 'Pronto. Agora:' -ForegroundColor Cyan
  Write-Host '  1. Feche TODAS as janelas do Chrome/Edge e abra de novo.'
  Write-Host "  2. Entre em $Endereco e clique em 'Ativar notificacoes' (menu do seu nome)."
  Write-Host '  3. Se nao aparecer o pedido de permissao: confira em chrome://policy (ou edge://policy) se a politica'
  Write-Host '     OverrideSecurityRestrictionsOnInsecureOrigin aparece, e clique em "Recarregar politicas".'
}
