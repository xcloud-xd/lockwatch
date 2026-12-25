param([Parameter(Mandatory=$true)][string]$Path)
$ErrorActionPreference = 'Stop'
$code = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class Rm {
  [StructLayout(LayoutKind.Sequential)]
  public struct RM_UNIQUE_PROCESS {
    public int dwProcessId;
    public System.Runtime.InteropServices.ComTypes.FILETIME ProcessStartTime;
  }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct RM_PROCESS_INFO {
    public RM_UNIQUE_PROCESS Process;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string strAppName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string strServiceShortName;
    public int ApplicationType;
    public uint AppStatus;
    public uint TSSessionId;
    [MarshalAs(UnmanagedType.Bool)] public bool bRestartable;
  }
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
  public static extern int RmStartSession(out uint pSessionHandle, int dwSessionFlags, string strSessionKey);
  [DllImport("rstrtmgr.dll", CharSet = CharSet.Unicode)]
  public static extern int RmRegisterResources(uint pSessionHandle, uint nFiles, string[] rgsFilenames, uint nApplications, RM_UNIQUE_PROCESS[] rgApplications, uint nServices, string[] rgsServiceNames);
  [DllImport("rstrtmgr.dll")]
  public static extern int RmGetList(uint dwSessionHandle, out uint pnProcInfoNeeded, ref uint pnProcInfo, [In, Out] RM_PROCESS_INFO[] rgAffectedApps, ref uint lpdwRebootReasons);
  [DllImport("rstrtmgr.dll")]
  public static extern int RmEndSession(uint pSessionHandle);

  public static RM_PROCESS_INFO[] GetList(string path) {
    uint session;
    int rc = RmStartSession(out session, 0, Guid.NewGuid().ToString());
    if (rc != 0) return new RM_PROCESS_INFO[0];
    try {
      string[] resources = new string[] { path };
      rc = RmRegisterResources(session, 1, resources, 0, null, 0, null);
      if (rc != 0) return new RM_PROCESS_INFO[0];
      uint needed = 0, count = 0, reasons = 0;
      rc = RmGetList(session, out needed, ref count, null, ref reasons);
      if (rc == 234) {
        RM_PROCESS_INFO[] infos = new RM_PROCESS_INFO[needed];
        count = needed;
        rc = RmGetList(session, out needed, ref count, infos, ref reasons);
        if (rc != 0) return new RM_PROCESS_INFO[0];
        RM_PROCESS_INFO[] result = new RM_PROCESS_INFO[count];
        Array.Copy(infos, result, count);
        return result;
      }
      return new RM_PROCESS_INFO[0];
    } finally {
      RmEndSession(session);
    }
  }
}
'@
try { Add-Type -TypeDefinition $code -Language CSharp -ErrorAction Stop | Out-Null } catch { if ($_.Exception.Message -notmatch 'already exists') { throw } }
$items = @()
foreach ($p in [Rm]::GetList($Path)) {
  $procId = $p.Process.dwProcessId
  $name = $p.strAppName
  $command = ''
  try { $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue; if ($proc) { $command = [string]$proc.CommandLine } } catch {}
  $items += [pscustomobject]@{ pid = $procId; name = $name; command = $command }
}
if ($items.Count -eq 0) { '[]' } else { $items | ConvertTo-Json -Compress }
