# Podłącza ten komputer do LisekMovie Panel albo go odłącza. Uruchamiasz w PowerShell jako administrator:
# komendę z kluczem twojego panelu pokazuje strona Komputer -> Podłącz komputer.
#
# What it does here: installs Windows' own OpenSSH Server when it is missing, makes a separate account without
# administrator rights ("lisek-panel", random password nobody knows), and lets the panel's key start one program:
# lisek-pc.ps1. That program reads the computer's state and can restart it. No terminal, no files, no passwords.
# -Remove takes all of it back.
param([string]$Key = '', [switch]$Remove, [string]$From = 'https://raw.githubusercontent.com/PrzemolDev/LisekMovie-Panel/main', [string]$Agent = '')

$ErrorActionPreference = 'Stop'
# Started from another PowerShell version, this one would look for its own commands in the wrong folder.
$env:PSModulePath = "$PSHOME\Modules;$env:PSModulePath"
$ProgressPreference = 'SilentlyContinue'
$USER = 'lisek-panel'
$ABOUT = 'LisekMovie Panel: stan komputera'
$DIR = Join-Path $env:ProgramFiles 'LisekPanel'
$SSH = Join-Path $env:ProgramData 'ssh'
$SshdConfig = Join-Path $SSH 'sshd_config'
$KEYS = Join-Path $SSH 'lisek_panel_keys'
$MemoFile = Join-Path $DIR 'stan.json'
$BEGIN = '# >>> LisekMovie Panel'
$END = '# <<< LisekMovie Panel'
$HIDE = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon\SpecialAccounts\UserList'

function Say($m) { Write-Host "  $m" }
function Stop-Here($m) { Write-Host ''; Write-Host "  $m" -ForegroundColor Yellow; Write-Host ''; throw 'Przerwano.' }
$ascii = New-Object Text.ASCIIEncoding

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
	Stop-Here 'Otwórz PowerShell jako administrator: menu Start, wpisz PowerShell, prawy przycisk, „Uruchom jako administrator”.'
}

function Find-Sshd {
	$s = Get-CimInstance Win32_Service -Filter "Name='sshd'"
	if ($s -and "$($s.PathName)" -match '^"?([^"]+sshd\.exe)') { return $Matches[1] }
	return (Join-Path $env:SystemRoot 'System32\OpenSSH\sshd.exe')
}
# The settings without anything this script added before.
function Clean-Conf {
	$out = New-Object Collections.Generic.List[string]
	$mine = $false
	foreach ($l in [IO.File]::ReadAllLines($SshdConfig)) {
		if ($l -eq $BEGIN) { $mine = $true } elseif ($l -eq $END) { $mine = $false } elseif (-not $mine) { $out.Add($l) }
	}
	return , $out
}
function Save-Conf($lines) {
	$old = [IO.File]::ReadAllBytes($SshdConfig)
	[IO.File]::WriteAllLines($SshdConfig, $lines, (New-Object Text.UTF8Encoding $false))
	& (Find-Sshd) -t
	if ($LASTEXITCODE -ne 0) {
		[IO.File]::WriteAllBytes($SshdConfig, $old)
		Stop-Here 'Windows nie przyjął ustawień SSH, więc przywrócono poprzednie. Nic się nie zmieniło.'
	}
	Restart-Service sshd -Force
}

# Windows shows its state (WMI) to every account that sits at the computer, but not to one that comes over the
# network. Let this account read the three places the program asks, and take that back when it is disconnected.
function Set-Reading($sid, $allow) {
	foreach ($ns in 'root/cimv2', 'root/wmi', 'root/microsoft/windows/storage') {
		try {
			$sd = New-Object Security.AccessControl.RawSecurityDescriptor ([byte[]](Invoke-CimMethod -Namespace $ns -ClassName __SystemSecurity -MethodName GetSD).SD), 0
			$acl = $sd.DiscretionaryAcl
			for ($i = $acl.Count - 1; $i -ge 0; $i--) { if ($acl[$i].SecurityIdentifier -eq $sid) { $acl.RemoveAce($i) } }
			if ($allow) {
				$i = 0
				while ($i -lt $acl.Count -and -not $acl[$i].IsInherited) { $i++ }
				# 0x21: use the namespace, also from the network. Nothing that changes it.
				$acl.InsertAce($i, (New-Object Security.AccessControl.CommonAce 'None', 'AccessAllowed', 0x21, $sid, $false, $null))
			}
			$b = New-Object byte[] $sd.BinaryLength
			$sd.GetBinaryForm($b, 0)
			$r = Invoke-CimMethod -Namespace $ns -ClassName __SystemSecurity -MethodName SetSD -Arguments @{ SD = $b }
			if ($r.ReturnValue) { throw "SetSD: $($r.ReturnValue)" }
		} catch { if ($allow -and $ns -eq 'root/cimv2') { Stop-Here "Windows nie pozwolił pokazać panelowi stanu komputera: $($_.Exception.Message)" } }
	}
}

if ($Remove) {
	Write-Host ''
	Write-Host '  Odłączam komputer od LisekMovie Panel' -ForegroundColor Cyan
	$state = if (Test-Path $MemoFile) { Get-Content $MemoFile -Raw | ConvertFrom-Json }
	if (Test-Path $SshdConfig) { Save-Conf (Clean-Conf) }
	if (Test-Path $KEYS) { Remove-Item -LiteralPath $KEYS -Force }
	$u = Get-LocalUser -Name $USER -ErrorAction SilentlyContinue
	if ($u -and $u.Description -eq $ABOUT) {
		Get-CimInstance Win32_UserProfile | Where-Object { $_.SID -eq $u.SID.Value } | Remove-CimInstance -ErrorAction SilentlyContinue
		Set-Reading $u.SID $false
		Remove-LocalUser -SID $u.SID
	}
	if (Test-Path $HIDE) { Remove-ItemProperty -Path $HIDE -Name $USER -ErrorAction SilentlyContinue }
	Get-NetFirewallRule -Name 'LisekPanel-SSH' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
	if ($state.installedSshd) {
		Say 'Usuwam serwer SSH, bo dodał go ten program. To chwilę trwa.'
		Stop-Service sshd -Force
		Set-Service sshd -StartupType Disabled
		$null = Remove-WindowsCapability -Online -Name 'OpenSSH.Server~~~~0.0.1.0'
	}
	if (Test-Path $DIR) { Remove-Item -LiteralPath $DIR -Recurse -Force }
	Say 'Gotowe. Panel nie ma już dostępu do tego komputera.'
	Say 'W panelu kliknij jeszcze „Usuń z panelu”.'
	Write-Host ''
	return
}

if ($Key -notmatch '^ssh-ed25519 [A-Za-z0-9+/]{60,80}={0,2}$') { Stop-Here 'Brakuje klucza panelu. Skopiuj całą komendę ze strony „Podłącz komputer” w panelu.' }
Write-Host ''
Write-Host '  Podłączam komputer do LisekMovie Panel' -ForegroundColor Cyan

$state = if (Test-Path $MemoFile) { Get-Content $MemoFile -Raw | ConvertFrom-Json }
$installed = [bool]$state.installedSshd
if (-not (Get-Service sshd -ErrorAction SilentlyContinue)) {
	Say '1/4 Dodaję serwer SSH z Windows. Trwa to parę minut.'
	$null = Add-WindowsCapability -Online -Name 'OpenSSH.Server~~~~0.0.1.0'
	$installed = $true
} else { Say '1/4 Serwer SSH już jest.' }
Set-Service sshd -StartupType Automatic
Start-Service sshd

Say '2/4 Kopiuję program, który czyta stan komputera.'
$null = New-Item -ItemType Directory -Path $DIR -Force
$file = Join-Path $DIR 'lisek-pc.ps1'
if ($Agent) { Copy-Item -LiteralPath $Agent -Destination $file -Force } else { [IO.File]::WriteAllText($file, (Invoke-RestMethod -UseBasicParsing "$From/deploy/pc-agent/lisek-pc.ps1"), $ascii) }
[IO.File]::WriteAllText($MemoFile, (@{ installedSshd = $installed } | ConvertTo-Json), $ascii)

Say '3/4 Zakładam konto bez praw administratora, tylko dla panelu.'
$b = New-Object byte[] 36
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
$pass = ConvertTo-SecureString ('aA1!' + [Convert]::ToBase64String($b)) -AsPlainText -Force
$u = Get-LocalUser -Name $USER -ErrorAction SilentlyContinue
if ($u -and $u.Description -ne $ABOUT) { Stop-Here "Konto $USER już istnieje i nie założył go panel. Usuń je albo zmień mu nazwę." }
if ($u) { Set-LocalUser -SID $u.SID -Password $pass } else { $u = New-LocalUser -Name $USER -Password $pass -Description $ABOUT -PasswordNeverExpires -UserMayNotChangePassword }
# Users, Performance Monitor Users, Event Log Readers: by number, because their names are translated.
foreach ($sid in 'S-1-5-32-545', 'S-1-5-32-558', 'S-1-5-32-573') { try { Add-LocalGroupMember -SID $sid -Member $u } catch { } }
# Newer Windows lets only administrators and this group in through SSH.
try { Add-LocalGroupMember -Name 'OpenSSH Users' -Member $u } catch { }
Set-Reading $u.SID $true
if (-not (Test-Path $HIDE)) { $null = New-Item -Path $HIDE -Force }
$null = New-ItemProperty -Path $HIDE -Name $USER -Value 0 -PropertyType DWord -Force

[IO.File]::WriteAllText($KEYS, "$Key`n", $ascii)
$null = & "$env:SystemRoot\System32\icacls.exe" $KEYS /inheritance:r /grant '*S-1-5-18:F' '*S-1-5-32-544:F'
$conf = Clean-Conf
if ($installed) {
	# SSH came with this program: nobody else signs in through it.
	$conf.InsertRange(0, [string[]]@($BEGIN, "AllowUsers $USER", $END))
}
$conf.AddRange([string[]]@(
	$BEGIN
	"Match User $USER"
	'	AuthorizedKeysFile __PROGRAMDATA__/ssh/lisek_panel_keys'
	'	AuthenticationMethods publickey'
	'	PasswordAuthentication no'
	'	PermitTTY no'
	'	AllowTcpForwarding no'
	'	AllowAgentForwarding no'
	"	ForceCommand powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ""$file"""
	$END
))
Save-Conf $conf
$only = @($conf | Where-Object { $_ -match '^\s*(AllowUsers|DenyUsers|DenyGroups)\s' -and $_ -ne "AllowUsers $USER" })
if ($only) { Say "Uwaga: ustawienia SSH na tym komputerze ograniczają, kto może wejść ($($only[0].Trim())). Jeśli panel się nie połączy, dopisz tam konto $USER." }

$near = 'LocalSubnet', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10'
$port = 22
foreach ($l in $conf) { if ($l -match '^\s*Match\b') { break } elseif ($l -match '^\s*Port\s+(\d+)') { $port = [int]$Matches[1]; break } }
if ($installed) { Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -ErrorAction SilentlyContinue | Set-NetFirewallRule -RemoteAddress $near -Profile Any }
if (-not (Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP', 'LisekPanel-SSH' -ErrorAction SilentlyContinue)) {
	$null = New-NetFirewallRule -Name 'LisekPanel-SSH' -DisplayName 'LisekMovie Panel (SSH, sieć domowa)' -Direction Inbound -Protocol TCP -LocalPort $port -RemoteAddress $near -Action Allow
}

Say '4/4 Przygotowuję budzenie przez sieć i kod dla panelu.'
Get-NetAdapter -Physical -ErrorAction SilentlyContinue | ForEach-Object { try { Set-NetAdapterPowerManagement -Name $_.Name -WakeOnMagicPacket Enabled -ErrorAction Stop } catch { } }
$way = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1
$ips = @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' } | Sort-Object { if ($_.InterfaceIndex -eq $way.InterfaceIndex) { 0 } else { 1 } } | ForEach-Object { $_.IPAddress } | Select-Object -First 4)
$mac = "$((Get-NetAdapter -InterfaceIndex $way.InterfaceIndex -ErrorAction SilentlyContinue).MacAddress)".Replace('-', ':').ToLower()
$hostKey = ((Get-Content (Join-Path $SSH 'ssh_host_ed25519_key.pub') -Raw).Trim() -split '\s+')[0..1] -join ' '
$json = ConvertTo-Json -Compress @{ v = 1; name = $env:COMPUTERNAME; ips = $ips; port = $port; mac = $mac; key = $hostKey }
$code = 'LISEK-' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)).TrimEnd('=').Replace('+', '-').Replace('/', '_')
try { Set-Clipboard -Value $code } catch { }
Write-Host ''
Write-Host '  Gotowe. Wklej ten kod w panelu (jest już w schowku):' -ForegroundColor Green
Write-Host ''
Write-Output $code
Write-Host ''
