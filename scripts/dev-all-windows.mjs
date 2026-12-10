import { spawnSync } from "node:child_process";

export function enableWindowsJobCleanup() {
  // Keep the job handle in the launcher so Windows closes it even on a forced exit.
  const command = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class VPayDevJob
{
    private const uint ProcessRights = 0x0001 | 0x0040 | 0x0100; // Terminate, duplicate, set quota
    private const uint KillOnJobClose = 0x2000;
    private const uint DuplicateSameAccess = 0x0002;
    private const int ExtendedLimitInformation = 9;

    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimits
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct IoCounters
    {
        public ulong ReadOperationCount;
        public ulong WriteOperationCount;
        public ulong OtherOperationCount;
        public ulong ReadTransferCount;
        public ulong WriteTransferCount;
        public ulong OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct JobLimits
    {
        public BasicLimits Basic;
        public IoCounters Io;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr CreateJobObject(IntPtr attributes, IntPtr name);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref JobLimits limits, int size);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool DuplicateHandle(IntPtr sourceProcess, IntPtr source, IntPtr targetProcess,
        out IntPtr target, uint access, bool inherit, uint options);

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);

    public static void Attach(int pid)
    {
        var process = OpenProcess(ProcessRights, false, pid);
        if (process == IntPtr.Zero) throw new Win32Exception();

        var job = CreateJobObject(IntPtr.Zero, IntPtr.Zero);
        try
        {
            if (job == IntPtr.Zero) throw new Win32Exception();

            var limits = new JobLimits();
            limits.Basic.LimitFlags = KillOnJobClose;
            if (!SetInformationJobObject(job, ExtendedLimitInformation, ref limits, Marshal.SizeOf(limits)))
                throw new Win32Exception();

            // Duplicate first so the launcher keeps the job alive when setup exits.
            IntPtr launcherJobHandle;
            if (!DuplicateHandle(GetCurrentProcess(), job, process, out launcherJobHandle, 0, false, DuplicateSameAccess))
                throw new Win32Exception();

            if (!AssignProcessToJobObject(job, process)) throw new Win32Exception();
        }
        finally
        {
            if (job != IntPtr.Zero) CloseHandle(job);
            CloseHandle(process);
        }
    }
}
'@
[VPayDevJob]::Attach(${process.pid})
`;
  const encodedCommand = Buffer.from(command, "utf16le").toString("base64");
  const result = spawnSync(
    "powershell.exe",
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", encodedCommand],
    { stdio: ["ignore", "ignore", "inherit"], windowsHide: true },
  );
  return result.status === 0;
}
