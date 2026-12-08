# Leaders Key EMERGENCY UNBLOCK for Windows (docs/RESTRICTED_MODE.md, "Emergencies").
# Puts this laptop's proxy settings back after restricted mode on an own laptop (Phase 10b).
# Needs no admin rights and works with the agent closed, broken or uninstalled. Run it as the
# employee whose internet stopped working:
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\win-unblock.ps1          fixes it
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\win-unblock.ps1 -Print   only shows
#
# What it does, only when the proxy still points at the agent's filter (127.0.0.1:28100):
#   1. Puts back the settings saved by the agent (own-proxy.json in the agent's data folder), or
#      turns the proxy off when there is no saved copy.
#   2. Removes the "LeadersKeyRestoreProxy" entry the agent adds to RunOnce during a session.
# Any other proxy setting is left alone. The agent also runs this script by itself: right after
# it crashes or is ended during a work session (-WaitForPid), and at the next sign-in after a
# restart (RunOnce). It tells the owner "the desktop agent was closed during a work session"
# when it starts again: that alert is expected.
param(
    [switch]$Print,
    [string]$StateFile = '',
    # The agent's safety guard: wait until that process has ended, then act only if it left the
    # proxy set (its saved settings file is still there).
    [int]$WaitForPid = 0
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

if ($StateFile -eq '') {
    $StateFile = Join-Path $PSScriptRoot 'own-proxy.json'
    if (-not (Test-Path -LiteralPath $StateFile)) {
        $StateFile = Join-Path $env:APPDATA 'Leaders Key Agent\own-proxy.json'
    }
}

if ($WaitForPid -gt 0) {
    # The agent's safety guard, started by its helper when the proxy is set. One per agent
    # process: when another one is already watching, this one has nothing to do.
    $mutex = New-Object Threading.Mutex($false, ('Local\LeadersKeyGuard-' + $WaitForPid))
    $mine = $false
    try { $mine = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $mine = $true }
    $agent = $null
    if ($mine) {
        try { $agent = [Diagnostics.Process]::GetProcessById($WaitForPid) } catch { $agent = $null }
    }
    # Tell the helper a guard is watching (it waits for this before it sets the proxy).
    try {
        $ready = [Threading.EventWaitHandle]::OpenExisting('Local\LeadersKeyGuardReady-' + $WaitForPid)
        [void]$ready.Set()
    } catch { }
    if (-not $mine) { exit 0 }
    # The process handle stays valid after the agent ends, so a new process that gets the same
    # id is never taken for the agent.
    if ($null -ne $agent) {
        while (-not $agent.WaitForExit(2000)) {
            # Put back by the agent (it removes the file after that): nothing left to guard.
            if (-not (Test-Path -LiteralPath $StateFile)) { exit 0 }
        }
    }
    # Put back cleanly by the agent before it ended: nothing to do.
    if (-not (Test-Path -LiteralPath $StateFile)) { exit 0 }
}

# --- WININET BEGIN (kept identical in scripts/win-unblock.ps1; a test checks) ---
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

// The current user's proxy settings for the LAN connection (Wi-Fi and Ethernet), set the way
// Windows' own Settings page does: no admin rights, and browsers are told about the change.
public static class LkInet
{
    [StructLayout(LayoutKind.Sequential)]
    private struct OptionList
    {
        public int Size;
        public IntPtr Connection;
        public int OptionCount;
        public int OptionError;
        public IntPtr Options;
    }

    [DllImport("wininet.dll", EntryPoint = "InternetQueryOptionW", SetLastError = true)]
    private static extern bool QueryOption(IntPtr handle, int option, ref OptionList list, ref int size);

    [DllImport("wininet.dll", EntryPoint = "InternetSetOptionW", SetLastError = true)]
    private static extern bool SetOption(IntPtr handle, int option, ref OptionList list, int size);

    [DllImport("wininet.dll", EntryPoint = "InternetSetOptionW", SetLastError = true)]
    private static extern bool Notify(IntPtr handle, int option, IntPtr buffer, int size);

    [DllImport("kernel32.dll")]
    private static extern IntPtr GlobalFree(IntPtr memory);

    private const int PerConnectionOption = 75;
    private const int Refresh = 37;
    private const int SettingsChanged = 39;
    private const int ProxySettingsChanged = 95;
    private const int Flags = 1;
    private const int Server = 2;
    private const int Bypass = 3;
    private const int AutoConfigUrl = 4;
    private const int FlagsUi = 10;

    // INTERNET_PER_CONN_OPTION: a DWORD, then a union of a DWORD, a pointer and a FILETIME.
    private static int Stride { get { return IntPtr.Size == 8 ? 16 : 12; } }
    private static int ValueOffset { get { return IntPtr.Size == 8 ? 8 : 4; } }

    // Flags, proxy server, bypass list, automatic configuration script URL (null when empty).
    public static object[] Get()
    {
        object[] result = TryGet(FlagsUi);
        if (result == null) result = TryGet(Flags);
        if (result == null) throw new Win32Exception(Marshal.GetLastWin32Error());
        return result;
    }

    private static object[] TryGet(int flagsOption)
    {
        int[] kinds = new int[] { flagsOption, Server, Bypass, AutoConfigUrl };
        IntPtr options = Marshal.AllocCoTaskMem(Stride * kinds.Length);
        try
        {
            for (int i = 0; i < kinds.Length; i++)
            {
                Marshal.WriteInt32(options, i * Stride, kinds[i]);
                Marshal.WriteIntPtr(options, i * Stride + ValueOffset, IntPtr.Zero);
            }
            OptionList list = NewList(options, kinds.Length);
            int size = list.Size;
            if (!QueryOption(IntPtr.Zero, PerConnectionOption, ref list, ref size)) return null;
            object[] result = new object[kinds.Length];
            result[0] = Marshal.ReadInt32(options, ValueOffset);
            for (int i = 1; i < kinds.Length; i++)
            {
                IntPtr text = Marshal.ReadIntPtr(options, i * Stride + ValueOffset);
                if (text == IntPtr.Zero) continue;
                string value = Marshal.PtrToStringUni(text);
                GlobalFree(text);
                result[i] = string.IsNullOrEmpty(value) ? null : value;
            }
            return result;
        }
        finally
        {
            Marshal.FreeCoTaskMem(options);
        }
    }

    // Empty strings clear a value. The script URL is changed only when withAutoConfig is true.
    public static void Set(int flags, string server, string bypass, string autoConfig, bool withAutoConfig)
    {
        int[] kinds = new int[] { Flags, Server, Bypass, AutoConfigUrl };
        string[] values = new string[] { null, server, bypass, autoConfig };
        int count = withAutoConfig ? 4 : 3;
        IntPtr options = Marshal.AllocCoTaskMem(Stride * count);
        IntPtr[] texts = new IntPtr[count];
        try
        {
            for (int i = 0; i < count; i++)
            {
                Marshal.WriteInt32(options, i * Stride, kinds[i]);
                Marshal.WriteIntPtr(options, i * Stride + ValueOffset, IntPtr.Zero);
                if (i == 0)
                {
                    Marshal.WriteInt32(options, ValueOffset, flags);
                    continue;
                }
                texts[i] = string.IsNullOrEmpty(values[i]) ? IntPtr.Zero : Marshal.StringToHGlobalUni(values[i]);
                Marshal.WriteIntPtr(options, i * Stride + ValueOffset, texts[i]);
            }
            OptionList list = NewList(options, count);
            if (!SetOption(IntPtr.Zero, PerConnectionOption, ref list, list.Size))
            {
                throw new Win32Exception(Marshal.GetLastWin32Error());
            }
            Notify(IntPtr.Zero, ProxySettingsChanged, IntPtr.Zero, 0);
            Notify(IntPtr.Zero, SettingsChanged, IntPtr.Zero, 0);
            Notify(IntPtr.Zero, Refresh, IntPtr.Zero, 0);
        }
        finally
        {
            for (int i = 0; i < count; i++)
            {
                if (texts[i] != IntPtr.Zero) Marshal.FreeHGlobal(texts[i]);
            }
            Marshal.FreeCoTaskMem(options);
        }
    }

    private static OptionList NewList(IntPtr options, int count)
    {
        OptionList list = new OptionList();
        list.Size = Marshal.SizeOf(typeof(OptionList));
        list.Connection = IntPtr.Zero;
        list.OptionCount = count;
        list.OptionError = 0;
        list.Options = options;
        return list;
    }
}
'@

function Get-LkProxy {
    $v = [LkInet]::Get()
    @{ flags = [int]$v[0]; server = $v[1]; bypass = $v[2]; autoConfigUrl = $v[3] }
}

# The settings send web traffic to the agent's filter on this port (127.0.0.1 only).
function Test-LkOurs($proxy, [int]$port) {
    if (($proxy.flags -band 2) -eq 0 -or [string]::IsNullOrEmpty($proxy.server)) { return $false }
    $seen = $false
    foreach ($part in ([string]$proxy.server).Split(';')) {
        $target = $part.Trim()
        if ($target -eq '') { continue }
        $eq = $target.IndexOf('=')
        if ($eq -ge 0) { $target = $target.Substring($eq + 1).Trim() }
        if (($target -replace '^https?://', '') -ne ('127.0.0.1:' + $port)) { return $false }
        $seen = $true
    }
    return $seen
}

# Puts the saved settings back, only if the settings still point at the filter. Without saved
# settings the proxy is just turned off.
function Restore-LkProxy($backup, [int]$port) {
    if (-not (Test-LkOurs (Get-LkProxy) $port)) { return $false }
    if ($null -eq $backup) {
        $now = Get-LkProxy
        [LkInet]::Set(([int]$now.flags -band (-bnot 2)) -bor 1, [string]$now.server, [string]$now.bypass, '', $false)
    } else {
        [LkInet]::Set([int]$backup.flags, [string]$backup.server, [string]$backup.bypass, [string]$backup.autoConfigUrl, $true)
    }
    return $true
}
# --- WININET END ---

function Show-LkProxy($proxy) {
    Write-Output ('  proxy on:      ' + [bool]($proxy.flags -band 2))
    Write-Output ('  proxy server:  ' + $proxy.server)
    Write-Output ('  bypass list:   ' + $proxy.bypass)
    Write-Output ('  script URL:    ' + $proxy.autoConfigUrl)
    Write-Output ('  auto-detect:   ' + [bool]($proxy.flags -band 8))
}

$port = 28100
$backup = $null
if (Test-Path -LiteralPath $StateFile) {
    try {
        $state = Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json
        if ($state.port -is [int] -or $state.port -is [long]) { $port = [int]$state.port }
        if ($null -ne $state.backup -and $null -ne $state.backup.flags) { $backup = $state.backup }
        Write-Output ('Saved settings found: ' + $StateFile)
    } catch {
        Write-Output ('The saved settings could not be read (' + $StateFile + '): the proxy will just be turned off.')
    }
} else {
    Write-Output 'No saved settings found: the proxy will just be turned off if it points at the agent.'
}

$runOnceKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce'
$runOnceName = 'LeadersKeyRestoreProxy'

Write-Output 'Proxy settings now:'
$now = Get-LkProxy
Show-LkProxy $now
$ours = Test-LkOurs $now $port

if ($Print) {
    if ($ours -and $null -ne $backup) {
        Write-Output 'Would put back:'
        Show-LkProxy $backup
    } elseif ($ours) {
        Write-Output 'Would turn the proxy off.'
    } else {
        Write-Output ('The proxy does not point at the agent (127.0.0.1:' + $port + '): it would be left alone.')
    }
    Write-Output ('Would remove the RunOnce entry "' + $runOnceName + '" if it is there.')
    Write-Output 'Nothing was changed (-Print).'
    exit 0
}

if ($ours) {
    [void](Restore-LkProxy $backup $port)
    Write-Output 'Proxy settings put back. Now:'
    Show-LkProxy (Get-LkProxy)
} else {
    Write-Output ('The proxy does not point at the agent (127.0.0.1:' + $port + '): left alone.')
}
Remove-ItemProperty -LiteralPath $runOnceKey -Name $runOnceName -ErrorAction SilentlyContinue
Write-Output 'Done. Open a new browser tab to check the internet works.'
