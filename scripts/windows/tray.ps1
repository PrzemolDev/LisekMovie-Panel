# LisekMovie Panel in the Windows tray (notification area).
# Starts the panel (scripts\panel.mjs) without a console window, writes its output to data\panel.log
# and shows an icon with a menu: open, log, restart, start with Windows, quit.
#   npm run tray                 start it now (opens the browser)
#   npm run autostart -- on|off  start it (quietly) when you sign in to Windows
# Started by tray.vbs, so no console window shows. Needs Windows PowerShell 5.1 (built into Windows 10/11).
param([switch]$Autostart)

$ErrorActionPreference = 'Stop'
# Progress bars in a hidden PowerShell make some cmdlets very slow.
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $Root
$Data = Join-Path $Root 'data'
if (-not (Test-Path $Data)) { New-Item -ItemType Directory -Path $Data | Out-Null }
$Log = Join-Path $Data 'panel.log'
$Startup = [Environment]::GetFolderPath('Startup')
$Shortcut = Join-Path $Startup 'LisekMovie Panel.lnk'

# One tray icon at a time: a second start only opens the panel in the browser.
$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\LisekMoviePanelTray', [ref]$created)

function Get-Port {
	$port = '3000'
	$envFile = Join-Path $Root '.env'
	if (Test-Path $envFile) {
		foreach ($line in Get-Content $envFile) {
			if ($line -match '^\s*PORT\s*=\s*["'']?(\d+)') { $port = $Matches[1] }
		}
	}
	return $port
}
$Url = "http://localhost:$(Get-Port)"

if (-not $created) {
	Start-Process $Url
	exit 0
}

$script:proc = $null
$script:quitting = $false
$script:restarting = $false
$script:startedAt = Get-Date

function Rotate-Log {
	if ((Test-Path $Log) -and ((Get-Item $Log).Length -gt 5MB)) {
		Move-Item -Force $Log "$Log.1"
	}
}

function Start-Panel([bool]$openBrowser) {
	Rotate-Log
	Add-Content -Path $Log -Value ("`r`n===== {0} start =====" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')) -Encoding UTF8
	$node = (Get-Command node -ErrorAction SilentlyContinue)
	if (-not $node) {
		Show-Tip 'Brak Node.js' 'Zainstaluj Node.js LTS z https://nodejs.org i uruchom panel jeszcze raz.' 'Error'
		return
	}
	# cmd.exe writes the panel's output to the log; the window stays hidden.
	$env:PANEL_NO_BROWSER = '1'
	$psi = New-Object System.Diagnostics.ProcessStartInfo
	$psi.FileName = $env:ComSpec
	$psi.Arguments = '/d /c node scripts\panel.mjs >> "' + $Log + '" 2>&1'
	$psi.WorkingDirectory = $Root
	$psi.UseShellExecute = $false
	$psi.CreateNoWindow = $true
	$script:proc = [System.Diagnostics.Process]::Start($psi)
	$script:startedAt = Get-Date
	$script:ready = $false
	Set-State $true
	if ($openBrowser) { $script:openWhenReady = $true }
}

function Stop-Panel {
	if ($script:proc -and -not $script:proc.HasExited) {
		# The whole tree: cmd.exe, panel.mjs and the server it supervises.
		& taskkill.exe /PID $script:proc.Id /T /F | Out-Null
		try { $script:proc.WaitForExit(5000) | Out-Null } catch {}
	}
}

function Test-Panel {
	# Only asks Windows which ports listen: instant, so the menu never freezes. (An HTTP check here
	# blocked the tray for ~2 s each time while the panel was still starting: Windows retries
	# refused connections to localhost.)
	$p = [int](Get-Port)
	foreach ($l in [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()) {
		if ($l.Port -eq $p) { return $true }
	}
	return $false
}

$iconOn = New-Object System.Drawing.Icon (Join-Path $PSScriptRoot 'panel.ico')
$iconOff = New-Object System.Drawing.Icon (Join-Path $PSScriptRoot 'panel-stopped.ico')
$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $iconOff
$tray.Text = 'LisekMovie Panel'
$tray.Visible = $true

function Show-Tip([string]$title, [string]$text, [string]$kind = 'Info') {
	$tray.BalloonTipTitle = $title
	$tray.BalloonTipText = $text
	$tray.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::$kind
	$tray.ShowBalloonTip(5000)
}

function Set-State([bool]$on) {
	if ($on) { $tray.Icon = $iconOn; $tray.Text = "LisekMovie Panel: działa ($Url)" }
	else { $tray.Icon = $iconOff; $tray.Text = 'LisekMovie Panel: wyłączony' }
	$miStart.Visible = -not $on
	$miRestart.Visible = $on
}

function Test-Autostart { return (Test-Path $Shortcut) }
function Set-Autostart([bool]$on) {
	if ($on) {
		$w = New-Object -ComObject WScript.Shell
		$s = $w.CreateShortcut($Shortcut)
		$s.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
		$s.Arguments = '"' + (Join-Path $PSScriptRoot 'tray.vbs') + '" autostart'
		$s.WorkingDirectory = $Root
		$s.IconLocation = (Join-Path $PSScriptRoot 'panel.ico') + ',0'
		$s.Description = 'LisekMovie Panel (ikona w zasobniku)'
		$s.Save()
	} elseif (Test-Path $Shortcut) {
		Remove-Item -Force $Shortcut
	}
	$miAuto.Checked = Test-Autostart
}

# ---- menu ----
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miOpen = $menu.Items.Add('Otwórz panel')
$miOpen.Font = New-Object System.Drawing.Font($miOpen.Font, [System.Drawing.FontStyle]::Bold)
$miStart = $menu.Items.Add('Uruchom panel')
$miRestart = $menu.Items.Add('Uruchom ponownie')
$miLog = $menu.Items.Add('Pokaż dziennik (log)')
$menu.Items.Add('-') | Out-Null
$miAuto = New-Object System.Windows.Forms.ToolStripMenuItem 'Uruchamiaj razem z Windows'
$miAuto.CheckOnClick = $false
$miAuto.Checked = Test-Autostart
$menu.Items.Add($miAuto) | Out-Null
$menu.Items.Add('-') | Out-Null
$miQuit = $menu.Items.Add('Zakończ (wyłącz panel)')
$tray.ContextMenuStrip = $menu

$miOpen.add_Click({ Start-Process $Url })
$tray.add_MouseClick({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Start-Process $Url } })
$miStart.add_Click({ Start-Panel $true })
$miRestart.add_Click({
	$script:restarting = $true
	Stop-Panel
	Start-Panel $false
	$script:restarting = $false
	Show-Tip 'LisekMovie Panel' 'Uruchamiam panel ponownie…'
})
$miLog.add_Click({ if (Test-Path $Log) { Start-Process notepad.exe $Log } })
$miAuto.add_Click({
	try {
		Set-Autostart (-not (Test-Autostart))
		Show-Tip 'LisekMovie Panel' $(if (Test-Autostart) { 'Panel uruchomi się sam po zalogowaniu do Windows.' } else { 'Panel nie będzie się już uruchamiał sam.' })
	} catch { Show-Tip 'Nie udało się' $_.Exception.Message 'Error' }
})
$miQuit.add_Click({
	$script:quitting = $true
	Stop-Panel
	$tray.Visible = $false
	[System.Windows.Forms.Application]::Exit()
})

# ---- watch the panel: icon colour, "ready" and "stopped" notices ----
$script:openWhenReady = $false
$script:ready = $false
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.add_Tick({
	if ($script:quitting -or $script:restarting -or -not $script:proc) { return }
	if ($script:proc.HasExited) {
		$code = $script:proc.ExitCode
		$script:proc = $null
		$script:ready = $false
		Set-State $false
		$tail = ''
		if (Test-Path $Log) { $tail = ((Get-Content $Log -Tail 3 -Encoding UTF8) -join ' ').Trim() }
		if ($tail.Length -gt 200) { $tail = $tail.Substring($tail.Length - 200) }
		Show-Tip 'LisekMovie Panel się wyłączył' ("Kod $code. $tail Kliknij prawym: Uruchom panel albo Pokaż dziennik.") 'Warning'
		return
	}
	if (-not $script:ready -and (Test-Panel)) {
		$script:ready = $true
		if ($script:openWhenReady) { $script:openWhenReady = $false; Start-Process $Url }
		elseif ($Autostart) { Show-Tip 'LisekMovie Panel działa' "Ikona w zasobniku: kliknij, żeby otworzyć $Url" }
	}
})
$timer.Start()

Start-Panel (-not $Autostart)
[System.Windows.Forms.Application]::Run()
$timer.Stop()
$tray.Dispose()
$mutex.ReleaseMutex()
