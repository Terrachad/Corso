# Holds the PC awake (no idle sleep) while the flag file exists; the overnight run creates and removes it.
param([string]$Flag)
$sig = '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
$k = Add-Type -MemberDefinition $sig -Name KeepAwake -Namespace Milano -PassThru
$k::SetThreadExecutionState([uint32]"0x80000001") | Out-Null   # ES_CONTINUOUS | ES_SYSTEM_REQUIRED
while (Test-Path $Flag) { Start-Sleep -Seconds 30 }
$k::SetThreadExecutionState([uint32]"0x80000000") | Out-Null
