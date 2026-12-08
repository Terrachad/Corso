# Training session 1: g288 fine-tune on the existing trainer (research/driving/PLAN.md, section 6.4 fallback),
# 17 inputs, graded score with smoothness weighted up, crash price 1000, full world, all threads, normal priority.
# Pause: New-Item .night-pause    Resume: Remove-Item .night-pause    (run again to carry on from the checkpoint)
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
New-Item -ItemType Directory -Force research\driving\night1b | Out-Null
$Host.UI.RawUI.WindowTitle = 'Corso training'
New-Item -ItemType File -Force .night-running | Out-Null
Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','tools\keep-awake.ps1','-Flag',(Resolve-Path .night-running).Path
$env:THREADS='11'; $env:START='data-raw/champions/g288-46of48.json'; $env:OUT='research/driving/night1b/never-written.json'
$env:PROMOTE='0'; $env:GATE='0'; $env:ES_AFTER='100000'; $env:RESCORE_FAME='0'; $env:MASK_INPUTS='17-26'; $env:WARM_INIT='1'
$env:TRAFFIC='30'; $env:TRAMS_TRAIN='6'; $env:ALL_TRAFFIC='1'; $env:WARMUP='30'; $env:TIGHT='0.5'
$env:G_CRASH='1000'; $env:G_STALL='300'; $env:G_RED='300'; $env:LAG='1'; $env:SMOOTH='2'; $env:PEDAL='0.5'; $env:SCORE='costkm'; $env:KS='6'; $env:KT='12'; $env:TAU_S='82'; $env:TAU_T='35'; $env:RAND_WORLD='1'; $env:WHOLE_MAP='1'; $env:RISK='0'; $env:FAR='0'
$env:TRIPS='12'; $env:VAL_EVERY='6'; $env:VAL_TOP='4'; $env:HOF='5'
$env:CKPT='research/driving/night1b/ckpt.json'; $env:STATUS='research/driving/night1b/status.json'
$env:STATS_FILE='research/driving/night1b/record.json'; $env:PAUSE_FILE='.night-pause'
$env:RUN_NAME='Session 1: g288 fine-tune, cost per km with weaving and stop-go limits, whole map, varied traffic, crash 1000'
node node_modules/tsx/dist/cli.mjs tools/train-par.ts 400 100 9101 2>&1 | Tee-Object -Append research\driving\night1b\train-log.txt
Remove-Item .night-running -ErrorAction SilentlyContinue
