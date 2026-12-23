# LisekMovie Panel: agent for a Windows computer (Windows PowerShell 5.1 and newer).
# The panel runs it on its own computer directly. On another computer sshd runs it as the only command
# the panel's key may start, and passes the request in SSH_ORIGINAL_COMMAND:
#   status            everything about the computer, one line of JSON
#   live              the changing numbers, one line of JSON every 3 seconds
#   kill NAME         close every process of a program (not the ones Windows needs)
#   recycle           move files to the Recycle Bin (their paths come on stdin)
#   power WHAT        restart, off, cancel, sleep
#   shot              a picture of the screen
#   clean-scan, clean WHAT    old temporary files (temp) and the Recycle Bin (bin)
#   updates, errors   what waits to be updated, what Windows wrote down as errors
# It reads and answers; it never asks for administrator rights. Keep this file in plain ASCII:
# Windows PowerShell reads a file without a BOM in the old code page of the computer.
param([string]$Verb = 'status', [string]$Arg1 = '')

$AGENT = 1
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

if ($env:SSH_ORIGINAL_COMMAND) {
	$w = @($env:SSH_ORIGINAL_COMMAND.Trim() -split '\s+')
	$Verb = $w[0]; $Arg1 = [string]$w[1]
	# From another computer: its state, the errors and the power switch. Nothing else, whoever asks.
	if ($Verb -notin 'status', 'live', 'errors', 'power') { $Verb = 'no' }
}

function Out-Line($o) {
	try { [Console]::Out.WriteLine((ConvertTo-Json -InputObject $o -Compress -Depth 6)); [Console]::Out.Flush() } catch { exit 0 }
}
function Fail($m) { Out-Line @{ ok = $false; message = $m }; exit 1 }
# Without the names of the performance counters: those are translated in every language of Windows, the classes are not.
function Ask($query, $ns = 'root/cimv2') { @(Get-CimInstance -Namespace $ns -Query $query -OperationTimeoutSec 12) }
# p + base64url, so that names may have spaces and any letters
function Decode($a) {
	if ($a -notmatch '^p[A-Za-z0-9_-]{1,1400}$') { return $null }
	$b = $a.Substring(1).Replace('-', '+').Replace('_', '/')
	$b += '=' * ((4 - $b.Length % 4) % 4)
	try { [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b)) } catch { $null }
}
function Unix($d) { [long](($d.ToUniversalTime() - (New-Object DateTime 1970, 1, 1, 0, 0, 0, ([DateTimeKind]::Utc))).TotalSeconds) }
function Pct($a, $b) { if ($b -gt 0) { [Math]::Round([Math]::Max(0, [Math]::Min(100, 100 * $a / $b)), 1) } else { $null } }

# ---- two readings a moment apart give loads and speeds ----
function Read-Counters {
	$s = @{ at = [Diagnostics.Stopwatch]::GetTimestamp(); cpu = @{}; proc = @{}; disk = @{}; gpu = @{}; net = @{} }
	foreach ($c in Ask 'SELECT Name, PercentProcessorTime, Timestamp_Sys100NS FROM Win32_PerfRawData_PerfOS_Processor') { $s.cpu[$c.Name] = @([double]$c.PercentProcessorTime, [double]$c.Timestamp_Sys100NS) }
	foreach ($p in Ask 'SELECT Name, IDProcess, PercentProcessorTime, WorkingSetPrivate, Timestamp_Sys100NS FROM Win32_PerfRawData_PerfProc_Process') {
		if ($p.IDProcess -eq 0) { continue }
		$s.proc["$($p.IDProcess)"] = @(($p.Name -replace '#\d+$', ''), [double]$p.PercentProcessorTime, [double]$p.WorkingSetPrivate)
		$s.procAt = [double]$p.Timestamp_Sys100NS
	}
	foreach ($d in Ask 'SELECT Name, DiskReadBytesPersec, DiskWriteBytesPersec FROM Win32_PerfRawData_PerfDisk_PhysicalDisk') { if ($d.Name -ne '_Total') { $s.disk[($d.Name -split ' ')[0]] = @([double]$d.DiskReadBytesPersec, [double]$d.DiskWriteBytesPersec, $d.Name) } }
	foreach ($g in Ask 'SELECT Name, RunningTime, Timestamp_Sys100NS FROM Win32_PerfRawData_GPUPerformanceCounters_GPUEngine') {
		if ($g.Name -match '_luid_0x([0-9A-Fa-f]+)_0x([0-9A-Fa-f]+)_phys_\d+_eng_(\d+)_engtype_(.*)$') {
			$k = "$([Convert]::ToInt64($Matches[1] + $Matches[2], 16))|$($Matches[3])|$($Matches[4])"
			$s.gpu[$k] = [double]$s.gpu[$k] + [double]$g.RunningTime
			$s.gpuAt = [double]$g.Timestamp_Sys100NS
		}
	}
	foreach ($n in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
		if ("$($n.NetworkInterfaceType)" -match 'Loopback|Tunnel') { continue }
		$i = $n.GetIPStatistics()
		$s.net[$n.Id] = @([double]$i.BytesReceived, [double]$i.BytesSent)
	}
	$s
}
function Seconds($a, $b) { ($b.at - $a.at) / [Diagnostics.Stopwatch]::Frequency }
function Rate($now, $before, $sec) { if ($null -eq $now -or $null -eq $before -or $sec -le 0) { 0 } else { [long][Math]::Max(0, ($now - $before) / $sec) } }

function Cpu-Of($a, $b, $name) {
	$x = $a.cpu[$name]; $y = $b.cpu[$name]
	if (-not $x -or -not $y -or $y[1] -le $x[1]) { return $null }
	[Math]::Round([Math]::Max(0, [Math]::Min(100, 100 * (1 - ($y[0] - $x[0]) / ($y[1] - $x[1])))), 1)
}
# Programs, not processes: a browser has dozens of processes and people know it as one program.
function Programs($a, $b, $logical) {
	$all = @{}
	$dt = $b.procAt - $a.procAt
	foreach ($id in $b.proc.Keys) {
		$p = $b.proc[$id]
		$old = $a.proc[$id]
		$cpu = 0
		if ($old -and $dt -gt 0) { $cpu = [Math]::Max(0, 100 * ($p[1] - $old[1]) / $dt / $logical) }
		if (-not $all[$p[0]]) { $all[$p[0]] = @{ name = $p[0]; n = 0; cpu = 0; rss = 0; pid = [int]$id } }
		$e = $all[$p[0]]
		$e.n++; $e.cpu += $cpu; $e.rss += $p[2]
	}
	$out = @{ cpu = @(); mem = @() }
	$out.cpu = @($all.Values | Where-Object { $_.name -notin 'Memory Compression', 'Registry' } | Sort-Object { -$_.cpu } | Select-Object -First 8 | ForEach-Object { Program $_ })
	$out.mem = @($all.Values | Sort-Object { -$_.rss } | Select-Object -First 8 | ForEach-Object { Program $_ })
	$out
}
$script:labels = @{}
function Program($e) {
	if (-not $script:labels.ContainsKey($e.name)) {
		$d = $null
		try { $d = (Get-Process -Id $e.pid).Description } catch {}
		$script:labels[$e.name] = if ($d) { "$d".Trim() } else { $e.name }
	}
	@{ name = $e.name; label = $script:labels[$e.name]; n = $e.n; cpu = [Math]::Round([Math]::Min(100, $e.cpu), 1); rss = [long]$e.rss; safe = -not (Is-System $e.name) }
}
# Closing one of these signs the person out or stops Windows; node is this panel.
$SYSTEM = 'System', 'Idle', 'Registry', 'Memory Compression', 'Secure System', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'lsaiso', 'svchost', 'fontdrvhost', 'dwm', 'explorer', 'sihost', 'dllhost', 'conhost', 'WmiPrvSE', 'WUDFHost', 'MsMpEng', 'NisSrv', 'spoolsv', 'audiodg', 'taskhostw', 'RuntimeBroker', 'ctfmon', 'sshd', 'wireguard', 'vmmem', 'vmmemWSL', 'node', 'powershell'
function Is-System($name) { $SYSTEM -contains $name }

function Gpus($a, $b, $full) {
	# Which adapter a luid belongs to: DirectX keeps that list, also without administrator rights.
	if (-not $script:adapters) {
		$script:adapters = @()
		foreach ($k in Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\DirectX') {
			$v = Get-ItemProperty $k.PSPath
			if ($v.Description -and $null -ne $v.AdapterLuid -and $v.Description -notmatch 'Basic Render|Remote Display') { $script:adapters += @{ luid = "$([long]$v.AdapterLuid)"; name = "$($v.Description)"; mem = [long]$v.DedicatedVideoMemory } }
		}
	}
	$dt = $b.gpuAt - $a.gpuAt
	$use = @{}
	foreach ($k in $b.gpu.Keys) {
		if ($dt -le 0 -or -not $a.gpu.ContainsKey($k)) { continue }
		$l = ($k -split '\|')[0]
		$v = 100 * ($b.gpu[$k] - $a.gpu[$k]) / $dt
		if ($v -gt [double]$use[$l]) { $use[$l] = $v }
	}
	$list = @()
	$seen = @{}
	foreach ($c in Ask "SELECT Name, DriverVersion, PNPDeviceID FROM Win32_VideoController") {
		if ($c.PNPDeviceID -notlike 'PCI\*') { continue }
		$ad = $script:adapters | Where-Object { $_.name -eq $c.Name -and $use.ContainsKey($_.luid) } | Select-Object -First 1
		$g = @{ id = "$($c.PNPDeviceID)" -replace '[^A-Za-z0-9]', ''; name = "$($c.Name)"; driver = "$($c.DriverVersion)"; busy = $null; temp = $null; mhz = $null; watts = $null; vramUsed = $null; vramTotal = $null }
		if ($g.id.Length -gt 60) { $g.id = $g.id.Substring(0, 60) }
		if ($ad) {
			$g.busy = [Math]::Round([Math]::Min(100, [double]$use[$ad.luid]))
			if ($ad.mem -gt 0) { $g.vramTotal = $ad.mem }
		}
		if ($full -and $c.Name -match 'NVIDIA') { $script:nv = $true; $list += $g; $seen[$c.Name] = $g } else { $list += $g }
	}
	# nvidia-smi knows more, but it wakes the card up, so it is not asked on battery.
	if ($seen.Count -and $script:ac -ne $false) {
		$smi = Join-Path $env:SystemRoot 'System32\nvidia-smi.exe'
		if (Test-Path $smi) {
			foreach ($ln in & $smi '--query-gpu=name,utilization.gpu,temperature.gpu,clocks.gr,power.draw,memory.used,memory.total' '--format=csv,noheader,nounits') {
				$f = @("$ln" -split ',\s*')
				$g = $seen[$f[0]]
				if (-not $g) { $g = $seen["NVIDIA $($f[0])"] }
				if (-not $g -or $f.Count -lt 7) { continue }
				$num = { param($x) $n = 0.0; if ([double]::TryParse($x, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$n)) { $n } else { $null } }
				$g.busy = & $num $f[1]; $g.temp = & $num $f[2]; $g.mhz = & $num $f[3]; $g.watts = & $num $f[4]
				$u = & $num $f[5]; $t = & $num $f[6]
				if ($null -ne $u) { $g.vramUsed = [long]($u * 1MB) }
				if ($t) { $g.vramTotal = [long]($t * 1MB) }
			}
		}
	}
	$list
}
function Memory {
	$o = (Ask 'SELECT TotalVisibleMemorySize, FreePhysicalMemory, SizeStoredInPagingFiles, FreeSpaceInPagingFiles FROM Win32_OperatingSystem')[0]
	@{ total = [long]$o.TotalVisibleMemorySize * 1024; available = [long]$o.FreePhysicalMemory * 1024; swapTotal = [long]$o.SizeStoredInPagingFiles * 1024; swapFree = [long]$o.FreeSpaceInPagingFiles * 1024 }
}
# Many computers do not give the processor's temperature to programs without administrator rights.
# What is left is the case sensor of the mainboard; a value that cannot be true is dropped.
function Temps {
	@(Ask 'SELECT Name, Temperature FROM Win32_PerfRawData_Counters_ThermalZoneInformation' | ForEach-Object {
		$c = [double]$_.Temperature - 273.15
		if ($c -gt 15 -and $c -lt 120) { @{ chip = 'acpi'; label = ("$($_.Name)" -replace '^.*\\', '' -replace '^_TZ\.', ''); c = [Math]::Round($c, 1) } }
	})
}
function Power {
	$b = @(Ask 'SELECT EstimatedChargeRemaining, BatteryStatus FROM Win32_Battery')
	if (-not $b.Count) { $script:ac = $null; return @{ ac = $null; batteries = @() } }
	# 1 = running on battery, 4 and 5 = low and critical, also without a charger
	$script:ac = $b[0].BatteryStatus -notin 1, 4, 5
	$state = if (-not $script:ac) { 'Discharging' } elseif ($b[0].BatteryStatus -eq 3 -or $b[0].EstimatedChargeRemaining -ge 100) { 'Full' } elseif ($b[0].BatteryStatus -in 6, 7, 8, 9) { 'Charging' } else { 'Not charging' }
	@{ ac = $script:ac; batteries = @(@{ percent = [int][Math]::Min(100, $b[0].EstimatedChargeRemaining); status = $state }) }
}
function Main-Net($a, $b) {
	$rx = 0; $tx = 0; $sumRx = 0; $sumTx = 0
	$sec = Seconds $a $b
	$list = @()
	foreach ($n in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
		$type = "$($n.NetworkInterfaceType)"
		if ($type -match 'Loopback|Tunnel' -or $n.Description -match 'Microsoft Wi-Fi Direct|Bluetooth|WAN Miniport|Filter|QoS|Npcap') { continue }
		$up = "$($n.OperationalStatus)" -eq 'Up'
		$ip = @($n.GetIPProperties().UnicastAddresses | Where-Object { "$($_.Address.AddressFamily)" -eq 'InterNetwork' -and "$($_.Address)" -notlike '169.254.*' } | ForEach-Object { "$($_.Address)" })[0]
		$gate = @($n.GetIPProperties().GatewayAddresses | Where-Object { "$($_.Address)" -ne '0.0.0.0' }).Count -gt 0
		$virtual = $n.Description -match 'Virtual|Hyper-V|VMware|VirtualBox|WireGuard|TAP|Wintun|VPN' -or $n.Name -match 'WSL|Hyper-V'
		$y = $b.net[$n.Id]; $x = $a.net[$n.Id]
		$r = 0; $t = 0
		if ($x -and $y) { $r = Rate $y[0] $x[0] $sec; $t = Rate $y[1] $x[1] $sec }
		if ($up -and -not $virtual) { $rx += $r; $tx += $t; if ($y) { $sumRx += $y[0]; $sumTx += $y[1] } }
		$list += @{ name = "$($n.Name)"; about = "$($n.Description)"; state = if ($up) { 'up' } else { 'down' }; ip = "$ip"; mbit = if ($up -and $n.Speed -gt 0) { [long]($n.Speed / 1000000) } else { $null }; wifi = $type -match 'Wireless'; virtual = [bool]$virtual; main = [bool]$gate; mac = "$($n.GetPhysicalAddress())"; rxBps = $r; txBps = $t }
	}
	@{ list = $list; rx = $rx; tx = $tx; sumRx = $sumRx; sumTx = $sumTx }
}
function Cores($a, $b) { @($b.cpu.Keys | Where-Object { $_ -match '^\d+$' } | Sort-Object { [int]$_ } | ForEach-Object { [Math]::Round([double](Cpu-Of $a $b $_)) }) }

function Status {
	$a = Read-Counters
	$os = (Ask 'SELECT Caption, Version, BuildNumber, LastBootUpTime, NumberOfProcesses FROM Win32_OperatingSystem')[0]
	$cs = (Ask 'SELECT Manufacturer, Model, NumberOfLogicalProcessors FROM Win32_ComputerSystem')[0]
	$prod = (Ask 'SELECT Version FROM Win32_ComputerSystemProduct')[0]
	$cpu = (Ask 'SELECT Name, CurrentClockSpeed, MaxClockSpeed FROM Win32_Processor')[0]
	$logical = [Math]::Max(1, [int]$cs.NumberOfLogicalProcessors)
	$power = Power
	$mem = Memory
	$health = $null
	$full = (Ask 'SELECT FullChargedCapacity FROM BatteryFullChargedCapacity' 'root/wmi')[0].FullChargedCapacity
	$design = (Ask 'SELECT DesignedCapacity FROM BatteryStaticData' 'root/wmi')[0].DesignedCapacity
	if ($full -and $design) { $health = [int][Math]::Min(100, [Math]::Round(100 * $full / $design)) }
	$volumes = @(Ask 'SELECT DeviceID, VolumeName, FileSystem, Size, FreeSpace FROM Win32_LogicalDisk WHERE DriveType = 3' | Where-Object { $_.Size } | ForEach-Object {
		@{ mount = $_.DeviceID; source = "$($_.VolumeName)"; path = "$($_.DeviceID)\"; size = [long]$_.Size; used = [long]$_.Size - [long]$_.FreeSpace; avail = [long]$_.FreeSpace }
	})
	$phys = @(Ask 'SELECT DeviceId, FriendlyName, MediaType, HealthStatus, Size, SerialNumber FROM MSFT_PhysicalDisk' 'root/microsoft/windows/storage')
	$key = ''
	$guid = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Cryptography').MachineGuid
	if ($guid) { $key = ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes("lisek-pc $guid"))) -replace '-', '').ToLower().Substring(0, 20) }
	$reboot = (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') -or (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending')
	Start-Sleep -Milliseconds 400
	$b = Read-Counters
	$sec = Seconds $a $b
	$net = Main-Net $a $b
	$load = Cpu-Of $a $b '_Total'
	Out-Line ([ordered]@{
		agent = $AGENT; pc = $true; time = Unix (Get-Date); hostname = $env:COMPUTERNAME; machineKey = $key
		os = "$($os.Caption)".Trim(); kernel = "$($os.Version)"; uptime = if ($os.LastBootUpTime) { [long]((Get-Date) - $os.LastBootUpTime).TotalSeconds } else { 0 }
		machine = @{ vendor = "$($cs.Manufacturer)"; product = "$($cs.Model)"; version = "$($prod.Version)" }
		cpuModel = "$($cpu.Name)".Trim(); cores = $logical; cpuMhz = [int]$cpu.CurrentClockSpeed; cpuMaxMhz = [int]$cpu.MaxClockSpeed
		cpu = $load; coreUse = @(Cores $a $b); mem = $mem; disks = $volumes
		drives = @($phys | ForEach-Object {
			$d = "$($_.DeviceId)"
			@{ name = "#$d"; id = "pc$d"; model = "$($_.FriendlyName)"; ssd = $_.MediaType -eq 4; size = [long]$_.Size; readBps = Rate $b.disk[$d][0] $a.disk[$d][0] $sec; writeBps = Rate $b.disk[$d][1] $a.disk[$d][1] $sec; temp = $null; smart = if ($_.HealthStatus -eq 0) { $true } elseif ($_.HealthStatus -in 1, 2) { $false } else { $null } }
		})
		temps = @(Temps); fans = @(); power = $power; batteryHealth = @{ percent = $health; cycles = $null }
		gpus = @(Gpus $a $b $true); ifaces = @($net.list); net = @{ rx = $net.sumRx; tx = $net.sumTx }; speed = @{ rx = $net.rx; tx = $net.tx }
		top = Programs $a $b $logical
		system = @{ procs = [int]$os.NumberOfProcesses; rebootRequired = [bool]$reboot; bootTime = Unix $os.LastBootUpTime }
	})
}
function Live {
	$logical = [Math]::Max(1, [int](Ask 'SELECT NumberOfLogicalProcessors FROM Win32_ComputerSystem')[0].NumberOfLogicalProcessors)
	$null = Power
	$a = Read-Counters
	Start-Sleep -Milliseconds 700
	while ($true) {
		$b = Read-Counters
		$sec = Seconds $a $b
		$net = Main-Net $a $b
		$t = @(Temps | ForEach-Object { $_.c })
		$g = @(Gpus $a $b $true)
		$r = 0; $w = 0
		$drives = @(foreach ($d in $b.disk.Keys) { $x = Rate $b.disk[$d][0] $a.disk[$d][0] $sec; $y = Rate $b.disk[$d][1] $a.disk[$d][1] $sec; $r += $x; $w += $y; @{ name = "#$d"; readBps = $x; writeBps = $y } })
		Out-Line ([ordered]@{ t = (Unix (Get-Date)) * 1000; cpu = Cpu-Of $a $b '_Total'; cores = @(Cores $a $b); mem = Memory; rx = $net.rx; tx = $net.tx; read = $r; write = $w; gpu = $g[0].busy; gpus = $g; drives = $drives; temp = if ($t.Count) { ($t | Measure-Object -Maximum).Maximum } else { $null }; fan = $null; top = Programs $a $b $logical })
		$a = $b
		Start-Sleep -Milliseconds 3000
	}
}
function Kill-Program($name) {
	if (-not $name) { Fail 'bad name' }
	if (Is-System $name) { Fail 'protected program' }
	$p = @(Get-Process -Name ($name -replace '([\[\]\*\?])', '`$1'))
	if (-not $p.Count) { Fail 'no such program' }
	$p | Stop-Process -Force
	Start-Sleep -Milliseconds 600
	$left = @(Get-Process -Name ($name -replace '([\[\]\*\?])', '`$1')).Count
	if ($left -ge $p.Count) { Fail 'no rights' }
	Out-Line @{ ok = $true; closed = $p.Count - $left; left = $left }
}

# The Recycle Bin, through the same call Explorer uses. Refuses what would not fit there or has no bin, because
# Windows would then delete it for good without a word. Paths come on stdin: one line, base64 of UTF-8, one path a line.
function Recycle {
	$paths = @([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine())) -split "`n" | Where-Object { $_ })
	if (-not $paths.Count) { Fail 'bad name' }
	$volumes = @{}
	foreach ($v in Ask 'SELECT DriveLetter, DeviceID, Capacity FROM Win32_Volume') { if ($v.DriveLetter) { $volumes["$($v.DriveLetter)".ToUpper()] = $v } }
	foreach ($p in $paths) {
		$letter = $p.Substring(0, 2).ToUpper()
		if ((New-Object IO.DriveInfo $letter).DriveType -ne [IO.DriveType]::Fixed) { Fail 'no bin' }
		$v = $volumes[$letter]
		$guid = if ("$($v.DeviceID)" -match '\{[0-9a-fA-F-]+\}') { $Matches[0] }
		$bin = if ($guid) { Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\$guid" }
		if ($bin.NukeOnDelete -eq 1) { Fail 'no bin' }
		# Without its own setting Windows gives the bin about a twentieth of the disk.
		$max = if ($bin.MaxCapacity) { [long]$bin.MaxCapacity * 1MB } else { [long]($v.Capacity / 20) }
		$item = Get-Item -LiteralPath $p -Force
		$size = if ($item.PSIsContainer) { [long](Get-ChildItem -LiteralPath $p -Recurse -Force -File | Measure-Object Length -Sum).Sum } else { [long]$item.Length }
		if ($max -gt 0 -and $size -gt $max) { Fail 'too big' }
	}
	Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LisekBin {
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
	struct Op { public IntPtr hwnd; public uint func; public string from; public string to; public ushort flags; [MarshalAs(UnmanagedType.Bool)] public bool aborted; public IntPtr maps; public string title; }
	[DllImport("shell32.dll", CharSet = CharSet.Unicode)]
	static extern int SHFileOperationW(ref Op op);
	public static int Send(string[] paths) {
		Op op = new Op();
		op.func = 3; // delete
		op.from = string.Join("\0", paths) + "\0\0";
		op.flags = 0x0004 | 0x0010 | 0x0040 | 0x0400 | 0x0200; // silent, no questions, allow undo, no error window, no folder questions
		int r = SHFileOperationW(ref op);
		return r != 0 ? r : op.aborted ? -1 : 0;
	}
}
'@
	$code = [LisekBin]::Send($paths)
	$left = @($paths | Where-Object { Test-Path -LiteralPath $_ }).Count
	if ($left -eq 0) { Out-Line @{ ok = $true; count = $paths.Count } } elseif ($left -lt $paths.Count) { Fail 'part' } elseif ($code -in 0x20, 5, 0x78, -1) { Fail 'in use' } else { Fail "Windows $code" }
}

# Restart, shut down, sleep. A minute's notice, so that it can still be called off.
function Set-Power($what) {
	if ($what -eq 'sleep') {
		# Answer first: once the computer sleeps, nobody hears it.
		Out-Line @{ ok = $true }
		[Console]::Out.Flush()
		Start-Sleep -Seconds 3
		Add-Type -AssemblyName System.Windows.Forms
		$null = [Windows.Forms.Application]::SetSuspendState([Windows.Forms.PowerState]::Suspend, $false, $false)
		return
	}
	$how = @{ restart = @('/r', '/t', '60'); off = @('/s', '/t', '60'); cancel = @('/a') }[$what]
	if (-not $how) { Fail 'unknown command' }
	$null = & "$env:SystemRoot\System32\shutdown.exe" @how 2>&1
	if ($LASTEXITCODE -eq 0) { Out-Line @{ ok = $true } } elseif ($LASTEXITCODE -eq 1190) { Fail 'already planned' } elseif ($LASTEXITCODE -eq 1116) { Fail 'nothing planned' } else { Fail "Windows $LASTEXITCODE" }
}
# What is on the screen now, all monitors, as a JPEG. Nothing is saved on this computer.
function Shot {
	Add-Type -AssemblyName System.Windows.Forms, System.Drawing
	Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class LisekDpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
	$null = [LisekDpi]::SetProcessDPIAware()
	$r = [Windows.Forms.SystemInformation]::VirtualScreen
	if ($r.Width -lt 1) { Fail 'no screen' }
	$bmp = New-Object Drawing.Bitmap $r.Width, $r.Height
	$g = [Drawing.Graphics]::FromImage($bmp)
	try { $g.CopyFromScreen($r.Left, $r.Top, 0, 0, $r.Size) } catch { Fail 'no screen' } finally { $g.Dispose() }
	$ms = New-Object IO.MemoryStream
	$jpg = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
	$q = New-Object Drawing.Imaging.EncoderParameters 1
	$q.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality), ([long]85)
	$bmp.Save($ms, $jpg, $q)
	$bmp.Dispose()
	Out-Line @{ ok = $true; width = $r.Width; height = $r.Height; jpeg = [Convert]::ToBase64String($ms.ToArray()) }
}
# Leftovers of programs in this person's own temporary folder. The last two days stay: something may still use them.
function Old-Temp {
	$dir = [IO.Path]::GetTempPath()
	if ($dir -notmatch '\\Temp\\' -and $dir -notmatch '\\Temp\\?$') { return }
	$limit = (Get-Date).AddDays(-2)
	$link = [IO.FileAttributes]::ReparsePoint
	$todo = New-Object Collections.Stack
	$todo.Push($dir)
	while ($todo.Count) {
		foreach ($x in Get-ChildItem -LiteralPath $todo.Pop() -Force) {
			# A link in the temporary folder may lead to real files somewhere else: never go through it.
			if ($x.Attributes -band $link) { continue }
			if ($x.PSIsContainer) { $todo.Push($x.FullName) } elseif ($x.LastWriteTime -lt $limit -and $x.CreationTime -lt $limit) { $x }
		}
	}
}
function Bin-Size {
	$n = 0; $b = [long]0
	foreach ($i in (New-Object -ComObject Shell.Application).Namespace(10).Items()) { $n++; $b += [long]$i.ExtendedProperty('Size') }
	@{ count = $n; bytes = $b }
}
function Clean-Scan {
	$t = Old-Temp | Measure-Object Length -Sum
	Out-Line @{ ok = $true; temp = @{ count = [int]$t.Count; bytes = [long]$t.Sum }; bin = Bin-Size }
}
function Clean($what) {
	$freed = [long]0; $count = 0
	if ($what -eq 'temp') {
		foreach ($f in @(Old-Temp)) {
			$len = $f.Length
			try { [IO.File]::Delete($f.FullName); $freed += $len; $count++ } catch { }
		}
	} elseif ($what -eq 'bin') {
		$b = Bin-Size
		Clear-RecycleBin -Force -Confirm:$false
		$after = Bin-Size
		$freed = $b.bytes - $after.bytes; $count = $b.count - $after.count
	} else { Fail 'unknown command' }
	Out-Line @{ ok = $true; count = $count; bytes = $freed }
}
# Windows' own search for updates and the programs winget knows. Nothing is installed.
function Updates {
	$win = $null; $apps = $null
	try {
		$found = (New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher().Search('IsInstalled=0 and IsHidden=0').Updates
		$win = @($found | ForEach-Object { @{ title = "$($_.Title)"; important = -not $_.BrowseOnly; bytes = [long]$_.MaxDownloadSize } })
	} catch { }
	if (Get-Command winget.exe) {
		$raw = @(& winget.exe upgrade --include-unknown --accept-source-agreements --disable-interactivity 2>$null | ForEach-Object { "$_" })
		# The table's columns stand where its heading says; the heading's words depend on the language, the line under it does not.
		$line = -1
		for ($i = 1; $i -lt $raw.Count; $i++) { if ($raw[$i] -match '^-{10,}\s*$') { $line = $i; break } }
		$apps = @()
		if ($line -gt 0) {
			$head = ($raw[$line - 1] -split "`r")[-1]
			$at = @([regex]::Matches($head, '\S+') | ForEach-Object { $_.Index })
			if ($at.Count -ge 4) {
				for ($i = $line + 1; $i -lt $raw.Count; $i++) {
					$l = $raw[$i]
					if ($l.Length -lt $at[3] -or $l -notmatch '\S\s{1,}\S') { break }
					$end = if ($at.Count -gt 4) { [Math]::Min($at[4], $l.Length) } else { $l.Length }
					$apps += @{ name = $l.Substring(0, $at[1]).Trim(); id = $l.Substring($at[1], $at[2] - $at[1]).Trim(); have = $l.Substring($at[2], $at[3] - $at[2]).Trim(); next = $l.Substring($at[3], $end - $at[3]).Trim() }
				}
			}
		}
	}
	Out-Line @{ ok = $true; windows = $win; apps = $apps }
}
# Errors Windows wrote down in the last week, the same ones counted together.
function Errors {
	$ev = @(Get-WinEvent -FilterHashtable @{ LogName = 'System', 'Application'; Level = 1, 2; StartTime = (Get-Date).AddDays(-7) } -MaxEvents 400)
	$list = @($ev | Group-Object ProviderName, Id | ForEach-Object {
		$e = $_.Group[0]
		$text = ("$($e.Message)" -replace '\s+', ' ').Trim()
		@{ source = "$($e.ProviderName)"; id = [int]$e.Id; count = $_.Count; last = (Unix $e.TimeCreated) * 1000; critical = $e.Level -eq 1; text = $text.Substring(0, [Math]::Min(400, $text.Length)) }
	} | Sort-Object { -$_.last } | Select-Object -First 40)
	Out-Line @{ ok = $true; items = $list }
}

switch ($Verb) {
	'status' { Status }
	'live' { Live }
	'kill' { Kill-Program (Decode $Arg1) }
	'recycle' { Recycle }
	'power' { Set-Power (Decode $Arg1) }
	'shot' { Shot }
	'clean-scan' { Clean-Scan }
	'clean' { Clean (Decode $Arg1) }
	'updates' { Updates }
	'errors' { Errors }
	default { Fail 'unknown command' }
}
