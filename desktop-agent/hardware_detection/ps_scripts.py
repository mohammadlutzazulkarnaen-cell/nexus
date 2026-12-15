"""PowerShell / CIM query scripts used for static hardware detection."""
from __future__ import annotations

SYSTEM_SCRIPT = r"""
$cs = Get-CimInstance Win32_ComputerSystem
$os = Get-CimInstance Win32_OperatingSystem
$cpu = @(Get-CimInstance Win32_Processor)
$mem = @(Get-CimInstance Win32_PhysicalMemory)
$memArray = @(Get-CimInstance Win32_PhysicalMemoryArray)
$board = Get-CimInstance Win32_BaseBoard
$bios = Get-CimInstance Win32_BIOS
$gpus = @(Get-CimInstance Win32_VideoController)
$bats = @(Get-CimInstance Win32_Battery)
$net = @(Get-CimInstance Win32_NetworkAdapter | Where-Object { $_.PhysicalAdapter -eq $true -and $_.MACAddress })
$chassis = @()
foreach ($e in @(Get-CimInstance Win32_SystemEnclosure)) { foreach ($c in $e.ChassisTypes) { $chassis += [int]$c } }

$biosDate = $null
if ($bios.ReleaseDate) { $biosDate = $bios.ReleaseDate.ToString('yyyy-MM-dd') }
$boot = $null
if ($os.LastBootUpTime) { $boot = $os.LastBootUpTime.ToString('o') }

$cpuOut = @($cpu | ForEach-Object {
  [PSCustomObject]@{
    Name = "$($_.Name)"; Manufacturer = "$($_.Manufacturer)"; Architecture = $_.Architecture
    NumberOfCores = $_.NumberOfCores; NumberOfLogicalProcessors = $_.NumberOfLogicalProcessors
    MaxClockSpeed = $_.MaxClockSpeed; CurrentClockSpeed = $_.CurrentClockSpeed
    L2CacheSize = $_.L2CacheSize; L3CacheSize = $_.L3CacheSize
    SocketDesignation = "$($_.SocketDesignation)"; VirtualizationFirmwareEnabled = $_.VirtualizationFirmwareEnabled
  }
})
$memOut = @($mem | ForEach-Object {
  [PSCustomObject]@{
    BankLabel = "$($_.BankLabel)"; DeviceLocator = "$($_.DeviceLocator)"; Manufacturer = "$($_.Manufacturer)"
    PartNumber = "$($_.PartNumber)"; Capacity = $_.Capacity; Speed = $_.Speed
    ConfiguredClockSpeed = $_.ConfiguredClockSpeed; SMBIOSMemoryType = $_.SMBIOSMemoryType; FormFactor = $_.FormFactor
  }
})
$gpuOut = @($gpus | ForEach-Object {
  $dd = $null
  if ($_.DriverDate) { try { $dd = $_.DriverDate.ToString('yyyy-MM-dd') } catch {} }
  [PSCustomObject]@{
    Name = "$($_.Name)"; AdapterCompatibility = "$($_.AdapterCompatibility)"; AdapterRAM = $_.AdapterRAM
    DriverVersion = "$($_.DriverVersion)"; DriverDate = $dd; VideoProcessor = "$($_.VideoProcessor)"
    PNPDeviceID = "$($_.PNPDeviceID)"; Status = "$($_.Status)"
  }
})
$batOut = @($bats | ForEach-Object {
  [PSCustomObject]@{ Name = "$($_.Name)"; Manufacturer = "$($_.Manufacturer)"; BatteryStatus = $_.BatteryStatus; DesignVoltage = $_.DesignVoltage; EstimatedChargeRemaining = $_.EstimatedChargeRemaining }
})
$netOut = @($net | ForEach-Object {
  [PSCustomObject]@{ Name = "$($_.Name)"; Description = "$($_.Description)"; MACAddress = "$($_.MACAddress)"; Speed = $_.Speed; NetConnectionStatus = $_.NetConnectionStatus; AdapterType = "$($_.AdapterType)" }
})
$chipsets = @(Get-CimInstance Win32_PnPEntity | Where-Object { $_.Name -match 'Chipset|Host Bridge|LPC Controller|PCI Express Root' -and $_.Name -notmatch 'Downstream|Upstream|Root Port' } | Select-Object -First 3 -ExpandProperty Name)

[PSCustomObject]@{
  ComputerSystem = [PSCustomObject]@{ Manufacturer = "$($cs.Manufacturer)"; Model = "$($cs.Model)"; TotalPhysicalMemory = $cs.TotalPhysicalMemory; SystemType = "$($cs.SystemType)" }
  OperatingSystem = [PSCustomObject]@{ Caption = "$($os.Caption)"; Version = "$($os.Version)"; BuildNumber = "$($os.BuildNumber)"; OSArchitecture = "$($os.OSArchitecture)"; LastBootUpTime = $boot }
  Processors = $cpuOut
  MemoryModules = $memOut
  MemoryArray = [PSCustomObject]@{ Slots = ($memArray | Measure-Object -Property MemoryDevices -Sum).Sum }
  BaseBoard = [PSCustomObject]@{ Manufacturer = "$($board.Manufacturer)"; Product = "$($board.Product)"; Version = "$($board.Version)" }
  Bios = [PSCustomObject]@{ Manufacturer = "$($bios.Manufacturer)"; SMBIOSBIOSVersion = "$($bios.SMBIOSBIOSVersion)"; ReleaseDate = $biosDate; Version = "$($bios.Version)" }
  VideoControllers = $gpuOut
  Batteries = $batOut
  NetworkAdapters = $netOut
  ChassisTypes = $chassis
  ChipsetHints = $chipsets
} | ConvertTo-Json -Depth 7 -Compress
"""

STORAGE_SCRIPT = r"""
$out = @()
foreach ($d in @(Get-PhysicalDisk)) {
  $rel = $null
  try { $rel = $d | Get-StorageReliabilityCounter -ErrorAction Stop } catch {}
  $parts = @()
  try {
    $parts = @(Get-Partition -DiskNumber $d.DeviceId -ErrorAction Stop | ForEach-Object {
      $v = $null
      try { $v = $_ | Get-Volume -ErrorAction Stop } catch {}
      [PSCustomObject]@{
        DriveLetter = if ($v -and $v.DriveLetter) { "$($v.DriveLetter)" } else { $null }
        FileSystem = if ($v) { "$($v.FileSystem)" } else { $null }
        Size = if ($v) { $v.Size } else { $null }
        SizeRemaining = if ($v) { $v.SizeRemaining } else { $null }
      }
    })
  } catch {}
  $relOut = $null
  if ($rel) {
    $relOut = [PSCustomObject]@{
      Wear = $rel.Wear; Temperature = $rel.Temperature; PowerOnHours = $rel.PowerOnHours
      ReadErrorsTotal = $rel.ReadErrorsTotal; ReadErrorsUncorrected = $rel.ReadErrorsUncorrected
      WriteErrorsTotal = $rel.WriteErrorsTotal; WriteErrorsUncorrected = $rel.WriteErrorsUncorrected
      StartStopCycles = $rel.StartStopCycles
    }
  }
  $out += [PSCustomObject]@{
    DeviceId = $d.DeviceId; FriendlyName = "$($d.FriendlyName)"; MediaType = "$($d.MediaType)"
    BusType = "$($d.BusType)"; Size = $d.Size; HealthStatus = "$($d.HealthStatus)"
    OperationalStatus = @($d.OperationalStatus | ForEach-Object { "$_" })
    FirmwareVersion = "$($d.FirmwareVersion)"; SerialNumber = "$($d.SerialNumber)"
    Partitions = $parts; Reliability = $relOut
  }
}
$failPredict = $null
try {
  $fp = Get-CimInstance -Namespace root\wmi -ClassName MSStorageDriver_FailurePredictStatus -ErrorAction Stop
  if ($fp) { $failPredict = [bool]$fp.PredictFailure }
} catch {}
[PSCustomObject]@{ Disks = $out; FailurePredict = $failPredict } | ConvertTo-Json -Depth 8 -Compress
"""

BATTERY_WMI_SCRIPT = r"""
$design = $null
try {
  $s = Get-CimInstance -Namespace root\wmi -ClassName BatteryStaticData -ErrorAction Stop
  if ($s) { $design = $s.DesignedCapacity }
} catch {}
$full = $null
try {
  $f = Get-CimInstance -Namespace root\wmi -ClassName BatteryFullChargedCapacity -ErrorAction Stop
  if ($f) { $full = $f.FullChargedCapacity }
} catch {}
$cycles = $null
try {
  $c = Get-CimInstance -Namespace root\wmi -ClassName BatteryCycleCount -ErrorAction Stop
  if ($c) { $cycles = $c.CycleCount }
} catch {}
[PSCustomObject]@{ DesignedCapacity = $design; FullChargedCapacity = $full; CycleCount = $cycles } | ConvertTo-Json -Compress
"""

THERMAL_SCRIPT = r"""
$zones = @()
try {
  $zones = @(Get-CimInstance -Namespace root\wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop | ForEach-Object {
    [PSCustomObject]@{ Name = "$($_.InstanceName)"; TempC = [math]::Round(($_.CurrentTemperature / 10) - 273.15, 1) }
  })
} catch {}
$hw = @()
foreach ($ns in @('root\LibreHardwareMonitor', 'root\OpenHardwareMonitor')) {
  try {
    $sensors = Get-CimInstance -Namespace $ns -ClassName Sensor -ErrorAction Stop | Where-Object { $_.SensorType -eq 'Temperature' }
    foreach ($s in $sensors) {
      $hw += [PSCustomObject]@{ Name = "$($s.Name)"; TempC = [math]::Round([double]$s.Value, 1); Namespace = $ns }
    }
  } catch {}
}
$fans = @()
try {
  $fans = @(Get-CimInstance Win32_Fan -ErrorAction Stop | ForEach-Object {
    [PSCustomObject]@{ Name = "$($_.Name)"; Speed = $_.DesiredSpeed; Active = $_.ActiveCooling }
  })
} catch {}
[PSCustomObject]@{ Zones = $zones; HardwareSensors = $hw; Fans = $fans } | ConvertTo-Json -Depth 5 -Compress
"""

APPS_SCRIPT = r"""
$shell = New-Object -ComObject WScript.Shell
$paths = @("$env:ProgramData\Microsoft\Windows\Start Menu\Programs", "$env:AppData\Microsoft\Windows\Start Menu\Programs")
$apps = @()
foreach ($p in $paths) {
  if (Test-Path $p) {
    foreach ($f in @(Get-ChildItem -Path $p -Filter *.lnk -Recurse -ErrorAction SilentlyContinue)) {
      try {
        $sc = $shell.CreateShortcut($f.FullName)
        if ($sc.TargetPath) {
          $apps += [PSCustomObject]@{ Name = $f.BaseName; Target = $sc.TargetPath; Arguments = "$($sc.Arguments)"; Shortcut = $f.FullName }
        }
      } catch {}
    }
  }
}
[PSCustomObject]@{ Apps = $apps } | ConvertTo-Json -Depth 4 -Compress
"""
