// Turns automatic checks on or off in Windows Task Scheduler:
//   bun run schedule        about 8:07 AM and 8:07 PM, while you are signed in
//   bun run schedule off
import { join } from 'node:path';
import { taskName } from '../src/schedule';
const root = join(import.meta.dir, '..'),
  quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
const command =
  process.argv[2] === 'off'
    ? `Unregister-ScheduledTask -TaskName ${quote(taskName)} -Confirm:$false; 'Automatic checks are off.'`
    : // conhost --headless keeps a console window from popping up.
      `$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\\System32\\conhost.exe" -Argument ${quote(`--headless "${process.execPath}" scripts/auto-check.ts`)} -WorkingDirectory ${quote(root)}
$times = @((New-ScheduledTaskTrigger -Daily -At '08:07'), (New-ScheduledTaskTrigger -Daily -At '20:07'))
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RunOnlyIfNetworkAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName ${quote(taskName)} -Description 'Checks US running stores for watched shoes and emails new deals.' -Action $action -Trigger $times -Settings $settings -Force | Out-Null
'Automatic checks are on: about 8:07 AM and 8:07 PM.'`;
const run = Bun.spawnSync(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'\n${command}`]);
process.stdout.write(run.stdout.toString());
if (run.exitCode) process.stderr.write(run.stderr.toString());
process.exit(run.exitCode ?? 1);
