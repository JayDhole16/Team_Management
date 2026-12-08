# Leaders Key Agent: Windows helper for restricted mode on an employee's own laptop (Phase 10b).
#
# The agent starts it as the signed-in employee (never as admin) while restricted mode runs on
# this laptop, and sends one JSON request per line on stdin. Each answer is one line on stdout,
# starting with "LK1 ". Window titles and command lines never leave this process: only program
# paths, signer names and yes/no answers do.
#
# When stdin closes while armed it puts the proxy settings back, if they still point at the
# agent's filter, before it exits. It is ended together with the agent (Windows PowerShell
# cannot run detached, without a console), so when armed it also starts a guard: a separate
# hidden PowerShell outside the agent's process group that waits for the agent to end and then
# runs the emergency script (win-unblock.ps1 -WaitForPid). So the laptop is never left without
# internet.
param([IO.StreamReader]$Reader)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2
# Windows PowerShell 5.1 would otherwise write some arrays as {"value":[...],"Count":n}.
Remove-TypeData -TypeName System.Array -ErrorAction SilentlyContinue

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

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

// Programs with a window the employee can switch to (like Alt+Tab). Window titles are never
// read: only whether a window has one.
public static class LkWindows
{
    private delegate bool EnumProc(IntPtr window, IntPtr param);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumProc callback, IntPtr param);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr window, uint command);

    [DllImport("user32.dll")]
    private static extern int GetWindowLong(IntPtr window, int index);

    [DllImport("user32.dll")]
    private static extern int GetWindowTextLength(IntPtr window);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);

    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);

    [DllImport("kernel32.dll")]
    private static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);

    [DllImport("kernel32.dll", EntryPoint = "QueryFullProcessImageNameW", CharSet = CharSet.Unicode)]
    private static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder name, ref int size);

    private const uint OwnerWindow = 4;
    private const int ExStyle = -20;
    private const int ToolWindow = 0x80;
    private const int AppWindow = 0x40000;
    private const int CloakedAttribute = 14;
    // Hidden by the shell only because it is on another virtual desktop: still counts.
    private const int CloakedByShell = 2;
    private const uint QueryLimited = 0x1000;

    // "pid<TAB>full program path" per process.
    public static string[] List()
    {
        HashSet<uint> pids = new HashSet<uint>();
        EnumWindows(delegate (IntPtr window, IntPtr param)
        {
            if (!IsWindowVisible(window)) return true;
            if (GetWindow(window, OwnerWindow) != IntPtr.Zero) return true;
            int ex = GetWindowLong(window, ExStyle);
            if ((ex & ToolWindow) != 0 && (ex & AppWindow) == 0) return true;
            int cloaked;
            if (DwmGetWindowAttribute(window, CloakedAttribute, out cloaked, 4) == 0 && cloaked != 0 && cloaked != CloakedByShell) return true;
            if (GetWindowTextLength(window) == 0) return true;
            uint pid;
            GetWindowThreadProcessId(window, out pid);
            if (pid != 0) pids.Add(pid);
            return true;
        }, IntPtr.Zero);
        List<string> result = new List<string>();
        foreach (uint pid in pids)
        {
            string path = PathOf(pid);
            if (path != null) result.Add(pid.ToString() + "\t" + path);
        }
        return result.ToArray();
    }

    private static string PathOf(uint pid)
    {
        IntPtr process = OpenProcess(QueryLimited, false, pid);
        if (process == IntPtr.Zero) return null;
        try
        {
            StringBuilder name = new StringBuilder(1024);
            int size = name.Capacity;
            return QueryFullProcessImageName(process, 0, name, ref size) ? name.ToString(0, size) : null;
        }
        finally
        {
            CloseHandle(process);
        }
    }
}
'@

$writer = New-Object IO.StreamWriter([Console]::OpenStandardOutput(), (New-Object Text.UTF8Encoding $false))
$writer.AutoFlush = $true
$writer.NewLine = "`n"

function Send-LkLine($value) {
    $writer.WriteLine('LK1 ' + (ConvertTo-Json -InputObject $value -Compress -Depth 6))
}

$runOnceKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce'
$runOnceName = 'LeadersKeyRestoreProxy'
$armed = $null
$guardReady = $null

# The guard: win-unblock.ps1 -WaitForPid in its own hidden console. Started with
# Process.Start, so it is not ended together with the agent and this helper. It runs the script
# text the way this helper runs (-Command), so a script execution policy cannot stop it. One
# guard per agent process: it holds the named mutex below while it watches.
function Test-LkGuard([int]$agentPid) {
    try {
        $mutex = [Threading.Mutex]::OpenExisting('Local\LeadersKeyGuard-' + $agentPid)
        $mutex.Dispose()
        return $true
    } catch {
        return $false
    }
}

function Start-LkGuard($spec) {
    $agentPid = [int]$spec.agentPid
    $script = [string]$spec.script
    $state = [string]$spec.stateFile
    if ($agentPid -le 0 -or -not [IO.Path]::IsPathRooted($script) -or -not [IO.Path]::IsPathRooted($state)) { throw 'bad guard' }
    if ($script.Contains('"') -or $state.Contains('"')) { throw 'bad guard' }
    if (-not (Test-Path -LiteralPath $script)) { throw 'no guard script' }
    $scriptText = "'" + $script.Replace("'", "''") + "'"
    $stateText = "'" + $state.Replace("'", "''") + "'"
    $command = '& ([ScriptBlock]::Create([IO.File]::ReadAllText(' + $scriptText + '))) -StateFile ' + $stateText + ' -WaitForPid ' + $agentPid
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = Join-Path $PSHOME 'powershell.exe'
    $info.Arguments = '-NoProfile -NonInteractive -Command "' + $command + '"'
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    return [Diagnostics.Process]::Start($info)
}
# Signature checks are slow (the whole file is read): kept per file version.
$signers = @{}

function Get-LkSigner([string]$path) {
    $file = Get-Item -LiteralPath $path
    $key = $path + '|' + $file.Length + '|' + $file.LastWriteTimeUtc.Ticks
    if ($signers.ContainsKey($key)) { return $signers[$key] }
    $signature = Get-AuthenticodeSignature -LiteralPath $path
    $name = $null
    if ($signature.Status -eq 'Valid' -and $null -ne $signature.SignerCertificate) {
        $name = $signature.SignerCertificate.GetNameInfo([Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false)
    }
    if ($signers.Count -gt 500) { $signers.Clear() }
    $signers[$key] = $name
    return $name
}

Send-LkLine @{ ready = $true; pid = $PID }

while ($true) {
    $line = $Reader.ReadLine()
    if ($null -eq $line) { break }
    $id = 0
    try {
        $request = ConvertFrom-Json -InputObject $line
        $id = [int]$request.id
        $data = $null
        switch ([string]$request.cmd) {
            'ping' { $data = 'pong' }
            'apps' {
                $data = @(foreach ($entry in [LkWindows]::List()) {
                        $parts = $entry.Split([char]9, 2)
                        @{ pid = [int]$parts[0]; path = $parts[1] }
                    })
            }
            'signers' {
                $data = @(foreach ($path in @($request.paths)) {
                        $publisher = $null
                        $failed = $false
                        try { $publisher = Get-LkSigner ([string]$path) } catch { $failed = $true }
                        @{ path = [string]$path; publisher = $publisher; failed = $failed }
                    })
            }
            'proxyflags' {
                # Only the process ids whose command line matches are answered.
                $ids = @(@($request.pids) | ForEach-Object { [int]$_ } | Where-Object { $_ -gt 0 })
                $pattern = [regex]::new([string]$request.pattern, [Text.RegularExpressions.RegexOptions]::IgnoreCase)
                $found = @()
                if ($ids.Count -gt 0) {
                    $filter = ($ids | ForEach-Object { 'ProcessId=' + $_ }) -join ' OR '
                    $found = @(Get-CimInstance -ClassName Win32_Process -Filter $filter |
                            Where-Object { $_.CommandLine -and $pattern.IsMatch($_.CommandLine) } |
                            ForEach-Object { [int]$_.ProcessId })
                }
                $data = $found
            }
            'proxy-get' { $data = Get-LkProxy }
            'proxy-set' {
                [LkInet]::Set(3, '127.0.0.1:' + [int]$request.port, [string]$request.bypass, '', $false)
                $data = $true
            }
            'proxy-restore' { $data = Restore-LkProxy $request.backup ([int]$request.port) }
            'arm' {
                $armed = @{ port = [int]$request.port; backup = $request.backup }
                $guardStarted = $false
                $guardOk = $false
                $spec = $request.PSObject.Properties['guard']
                if ($null -ne $spec -and $null -ne $spec.Value) {
                    try {
                        $agentPid = [int]$spec.Value.agentPid
                        $guardOk = Test-LkGuard $agentPid
                        if (-not $guardOk) {
                            # Set by the guard once it holds the mutex and watches the agent.
                            if ($null -eq $guardReady) {
                                $guardReady = New-Object Threading.EventWaitHandle($false, [Threading.EventResetMode]::ManualReset, ('Local\LeadersKeyGuardReady-' + $agentPid))
                            }
                            [void]$guardReady.Reset()
                            [void](Start-LkGuard $spec.Value)
                            $guardStarted = $true
                            $guardOk = $guardReady.WaitOne(8000) -and (Test-LkGuard $agentPid)
                        }
                    } catch {
                        $guardOk = $false
                    }
                }
                $data = @{ guard = $guardOk; started = $guardStarted }
            }
            'disarm' {
                $armed = $null
                $data = $true
            }
            'runonce-set' {
                if (-not (Test-Path -LiteralPath $runOnceKey)) { [void](New-Item -Path $runOnceKey -Force) }
                [void](New-ItemProperty -LiteralPath $runOnceKey -Name $runOnceName -Value ([string]$request.command) -PropertyType String -Force)
                $data = $true
            }
            'runonce-clear' {
                Remove-ItemProperty -LiteralPath $runOnceKey -Name $runOnceName -ErrorAction SilentlyContinue
                $data = $true
            }
            default { throw 'unknown command' }
        }
        Send-LkLine @{ id = $id; ok = $true; data = $data }
    } catch {
        Send-LkLine @{ id = $id; ok = $false; error = [string]$_.Exception.Message }
    }
}

# The agent is gone (quit or crashed): never leave the laptop without internet.
if ($null -ne $armed) {
    try { [void](Restore-LkProxy $armed.backup $armed.port) } catch { }
}
