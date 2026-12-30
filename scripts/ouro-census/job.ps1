# Runs the census child on Windows in a job object that ends every process in it when this one ends, however it ends:
# Windows has no process groups to kill. processes.mts starts it, with the program and its arguments in the environment.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class OuroCensusJob {
  [StructLayout(LayoutKind.Sequential)]
  struct Limits {
    public long ProcessTime, JobTime;
    public uint Flags;
    public UIntPtr MinimumWorkingSet, MaximumWorkingSet;
    public uint ActiveProcesses;
    public UIntPtr Affinity;
    public uint Priority, Scheduling;
    public ulong Reads, Writes, Others, ReadBytes, WriteBytes, OtherBytes;
    public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
  }
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern IntPtr CreateJobObject(IntPtr security, string name);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, int size);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")]
  static extern IntPtr GetCurrentProcess();
  public static void Enter() {
    const int ExtendedLimits = 9;
    Limits limits = new Limits();
    limits.Flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    // The handle stays open until this process ends, which is what closes the job.
    IntPtr job = CreateJobObject(IntPtr.Zero, null);
    if (job == IntPtr.Zero
      || !SetInformationJobObject(job, ExtendedLimits, ref limits, Marshal.SizeOf(typeof(Limits)))
      || !AssignProcessToJobObject(job, GetCurrentProcess())) throw new Win32Exception();
  }
}
'@
[OuroCensusJob]::Enter()
$start = New-Object System.Diagnostics.ProcessStartInfo
$start.FileName = $env:OURO_CENSUS_NODE
$start.Arguments = $env:OURO_CENSUS_ARGS
$start.UseShellExecute = $false
foreach ($name in "OURO_CENSUS_NODE", "OURO_CENSUS_ARGS", "PSModulePath") { $start.EnvironmentVariables.Remove($name) }
[Console]::Error.Write("ax-census: starting the walkers`n")
$walkers = [System.Diagnostics.Process]::Start($start)
$walkers.WaitForExit()
exit $walkers.ExitCode
