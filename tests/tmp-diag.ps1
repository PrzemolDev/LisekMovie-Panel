param([string]$Mode)
$agent = 'C:\Program Files\LisekPanel\lisek-pc.ps1'
if ($Mode -eq 'group') { Add-LocalGroupMember -SID 'S-1-5-32-580' -Member 'lisek-panel'; 'added to Remote Management Users'; return }
if ($Mode -eq 'wmi') {
	$sid = (Get-LocalUser 'lisek-panel').SID
	foreach ($n in 'root\cimv2', 'root\wmi', 'root\microsoft\windows\storage') {
		$s = [wmiclass]"\\.\${n}:__SystemSecurity"
		$sd = $s.PSBase.InvokeMethod('GetSecurityDescriptor', $null, $null).Descriptor
		foreach ($x in $sd.DACL) { "$n $($x.Trustee.Name) $($x.AccessMask) $($x.AceFlags)" }
		$t = ([wmiclass]'\\.\root\cimv2:Win32_Trustee').CreateInstance()
		$b = New-Object byte[] $sid.BinaryLength; $sid.GetBinaryForm($b, 0); $t.SID = $b; $t.SidLength = $b.Length; $t.SIDString = $sid.Value
		$a = ([wmiclass]'\\.\root\cimv2:Win32_ACE').CreateInstance()
		$a.AccessMask = 0x21; $a.AceFlags = 0; $a.AceType = 0; $a.Trustee = $t
		$sd.DACL += $a.PSObject.BaseObject
		$r = $s.PSBase.InvokeMethod('SetSecurityDescriptor', @($sd)); "set $n $r"
	}
	return
}
$body = @'
$sw = [Diagnostics.Stopwatch]::StartNew()
"who: $([Security.Principal.WindowsIdentity]::GetCurrent().Name) groups: $(@([Security.Principal.WindowsIdentity]::GetCurrent().Groups | % { $_.Value }) -join ' ')"
$q = @('root/cimv2|Win32_OperatingSystem', 'root/cimv2|Win32_ComputerSystem', 'root/cimv2|Win32_ComputerSystemProduct', 'root/cimv2|Win32_Processor', 'root/cimv2|Win32_PerfRawData_PerfOS_Processor', 'root/cimv2|Win32_PerfRawData_PerfProc_Process', 'root/cimv2|Win32_PerfRawData_PerfDisk_PhysicalDisk', 'root/cimv2|Win32_PerfRawData_GPUPerformanceCounters_GPUEngine', 'root/cimv2|Win32_VideoController', 'root/cimv2|Win32_Battery', 'root/cimv2|Win32_LogicalDisk', 'root/wmi|BatteryFullChargedCapacity', 'root/microsoft/windows/storage|MSFT_PhysicalDisk', 'root/cimv2|Win32_PerfRawData_Counters_ThermalZoneInformation')
foreach ($x in $q) {
	$ns, $c = $x -split '\|'
	$sw.Restart()
	try { $n = @(Get-CimInstance -Namespace $ns -Query "SELECT * FROM $c" -OperationTimeoutSec 12 -ErrorAction Stop).Count; "$c $n in $($sw.ElapsedMilliseconds) ms" } catch { "$c ERROR $($_.Exception.Message) in $($sw.ElapsedMilliseconds) ms" }
	[Console]::Out.Flush()
}
'@
if ($Mode -eq 'ask') { Copy-Item $agent "$agent.keep"; [IO.File]::WriteAllText($agent, $body) }
if ($Mode -eq 'loud') { [IO.File]::WriteAllText($agent, [IO.File]::ReadAllText("$agent.keep").Replace("`$ErrorActionPreference = 'SilentlyContinue'", "`$ErrorActionPreference = 'Continue'")) }
if ($Mode -eq 'back') { Move-Item "$agent.keep" $agent -Force }
