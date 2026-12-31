# Midnight Racing — Local Machine Audit (Phase 0 §B) — Windows
# Run: powershell -ExecutionPolicy Bypass -File midnight-racing\scripts\local-audit.ps1
$Out = "midnight-racing/local-audit-output.txt"
New-Item -ItemType Directory -Force -Path (Split-Path $Out) | Out-Null
"=== Midnight Racing Local Audit ===" | Tee-Object $Out
"Date: $(Get-Date -Format o)" | Tee-Object $Out -Append
"--- OS ---" | Tee-Object $Out -Append
(Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, OSArchitecture | Format-List | Out-String) | Tee-Object $Out -Append
"--- CPU ---" | Tee-Object $Out -Append
(Get-CimInstance Win32_Processor | Select-Object Name, NumberOfCores, NumberOfLogicalProcessors | Format-List | Out-String) | Tee-Object $Out -Append
"--- RAM (GB) ---" | Tee-Object $Out -Append
([math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory/1GB,1)) | Tee-Object $Out -Append
"--- GPU ---" | Tee-Object $Out -Append
(Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM | Format-List | Out-String) | Tee-Object $Out -Append
"--- Disk ---" | Tee-Object $Out -Append
(Get-PSDrive C | Select-Object Used, Free | Format-List | Out-String) | Tee-Object $Out -Append
"--- Toolchain ---" | Tee-Object $Out -Append
try { node --version } catch { "node: NOT FOUND" } | Tee-Object $Out -Append
try { python --version } catch { "python: NOT FOUND" } | Tee-Object $Out -Append
try { blender --version } catch { "blender: NOT FOUND" } | Tee-Object $Out -Append
"--- Browser / WebGPU ---" | Tee-Object $Out -Append
"Open chrome://gpu and confirm WebGPU status = Hardware accelerated." | Tee-Object $Out -Append
"=== End ===" | Tee-Object $Out -Append
"Saved to $Out — please share this file's contents."
