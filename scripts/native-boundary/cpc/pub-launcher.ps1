# WR-01.A6 CR-A6-08/09: bounded launcher core for the publisher (dot-sourced by the S14 one-paste, hash-checked first).
# Invoke-BoundedProcess runs one process and guarantees:
#   - stdout is read line by line with an IDLE timeout (no line for IdleSec) and a TOTAL timeout (TotalSec); every line
#     is capped at MaxLineChars (the rest is dropped and counted), so a line with no end can never grow memory;
#   - stderr is drained in the background into a capped buffer (only the last CapBytes chars are kept), so a chatty or
#     hostile child can neither block on a full pipe nor grow the owner shell's memory;
#   - stdin is written only through the OnLine callback (owner prompts), and closed at the end;
#   - in `finally`, the whole process TREE is killed if anything still runs (timeout, exception, Ctrl+C), handles disposed;
#   - what is printed from stderr is secret-masked (same rules as apps/cli/src/redact.ts) and cut to ShowChars.
# The fixture (launcher-fixture.ps1) drives it with node children that hang, flood stderr, print secrets and spawn
# grandchildren. No elevation, no ACL change.
if (-not ('WrCappedDrain' -as [type])) {
  Add-Type -TypeDefinition @'
using System; using System.IO; using System.Text; using System.Threading.Tasks;
public sealed class WrCappedDrain {
  private readonly StringBuilder _sb = new StringBuilder(); private readonly int _cap; private long _total;
  public Task Done;
  public WrCappedDrain(TextReader r, int cap) { _cap = cap; Done = Task.Run(() => Pump(r)); }
  private void Pump(TextReader r) {
    var buf = new char[4096]; int n;
    try { while ((n = r.Read(buf, 0, buf.Length)) > 0) { lock (_sb) { _total += n; _sb.Append(buf, 0, n); if (_sb.Length > _cap * 2) _sb.Remove(0, _sb.Length - _cap); } } } catch (IOException) { } catch (ObjectDisposedException) { }
  }
  public long TotalChars { get { lock (_sb) { return _total; } } }
  public string Tail { get { lock (_sb) { var s = _sb.ToString(); return s.Length > _cap ? s.Substring(s.Length - _cap) : s; } } }
}
// A job object with KILL_ON_JOB_CLOSE: every process the child starts later joins the job, so Kill() ends the whole
// tree even after the direct child has exited (taskkill /T cannot find orphans). Nested jobs (Windows 8+) also work for a
// child started under another user, which secondary logon already puts in its own job.
public sealed class WrJob : IDisposable {
  [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true, CharSet = System.Runtime.InteropServices.CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr a, string n);
  [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr j, int c, IntPtr i, uint l);
  [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
  [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateJobObject(IntPtr j, uint c);
  [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr h);
  private IntPtr _h;
  public WrJob() {
    _h = CreateJobObject(IntPtr.Zero, null);
    if (_h == IntPtr.Zero) throw new InvalidOperationException("CreateJobObject failed");
    int size = IntPtr.Size == 8 ? 144 : 112; // JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    IntPtr info = System.Runtime.InteropServices.Marshal.AllocHGlobal(size);
    try {
      for (int i = 0; i < size; i++) System.Runtime.InteropServices.Marshal.WriteByte(info, i, 0);
      System.Runtime.InteropServices.Marshal.WriteInt32(info, 16, 0x2000); // BasicLimitInformation.LimitFlags = KILL_ON_JOB_CLOSE
      if (!SetInformationJobObject(_h, 9, info, (uint)size)) throw new InvalidOperationException("SetInformationJobObject failed");
    } finally { System.Runtime.InteropServices.Marshal.FreeHGlobal(info); }
  }
  public bool Assign(System.Diagnostics.Process p) { return AssignProcessToJobObject(_h, p.Handle); }
  public void Kill() { if (_h != IntPtr.Zero) TerminateJobObject(_h, 1); }
  public void Dispose() { if (_h != IntPtr.Zero) { CloseHandle(_h); _h = IntPtr.Zero; } }
}
'@
}

# A6 review finding 8: stdout lines are read by a bounded pump instead of ReadLineAsync (which buffers a whole line,
# however long). Separate Add-Type so a shell that already loaded the older types still gets this one.
if (-not ('WrLineReader' -as [type])) {
  Add-Type -TypeDefinition @'
using System; using System.IO; using System.Text; using System.Threading; using System.Threading.Tasks; using System.Collections.Concurrent;
public sealed class WrLineReader {
  private readonly BlockingCollection<string> _q = new BlockingCollection<string>(64);
  private readonly CancellationTokenSource _stop = new CancellationTokenSource();
  private readonly int _max; private long _truncated;
  public Task Done; public string Line;
  public WrLineReader(TextReader r, int maxLine) { _max = Math.Max(1, maxLine); Done = Task.Run(() => Pump(r)); }
  private void Pump(TextReader r) {
    var sb = new StringBuilder(); long dropped = 0; var buf = new char[4096]; int n;
    try {
      while ((n = r.Read(buf, 0, buf.Length)) > 0) {
        for (int i = 0; i < n; i++) {
          char c = buf[i];
          if (c == '\n') { Emit(sb, dropped); sb.Clear(); dropped = 0; }
          else if (sb.Length < _max) sb.Append(c); else dropped++;
        }
      }
      if (sb.Length > 0 || dropped > 0) Emit(sb, dropped);
    } catch (IOException) { } catch (ObjectDisposedException) { } catch (OperationCanceledException) { } catch (InvalidOperationException) { }
    finally { _q.CompleteAdding(); }
  }
  private void Emit(StringBuilder sb, long dropped) {
    if (sb.Length > 0 && sb[sb.Length - 1] == '\r') sb.Length--;
    var s = sb.ToString();
    if (dropped > 0) { Interlocked.Increment(ref _truncated); s += " ...[line truncated: " + dropped + " chars dropped]"; }
    _q.Add(s, _stop.Token);
  }
  // 0 = a line is in Line, 1 = end of stream, 2 = timeout
  public int Next(int timeoutMs) {
    string s;
    if (_q.TryTake(out s, Math.Max(0, timeoutMs))) { Line = s; return 0; }
    return _q.IsCompleted ? 1 : 2;
  }
  public long TruncatedLines { get { return Interlocked.Read(ref _truncated); } }
  public void Stop() { _stop.Cancel(); }
}
'@
}

function Protect-WrSecrets([string]$s) {
  if (-not $s) { return '' }
  $s = [regex]::Replace($s, '\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}', '$1 <redacted>', 'IgnoreCase')
  $s = [regex]::Replace($s, '\bya29\.[A-Za-z0-9._-]+', 'ya29.<redacted>')
  $s = [regex]::Replace($s, '\b1//[A-Za-z0-9._-]{8,}', '1//<redacted>')
  $s = [regex]::Replace($s, '\bGOCSPX-[A-Za-z0-9_-]+', 'GOCSPX-<redacted>')
  $s = [regex]::Replace($s, '\b(AIza|sk-|ghp_|gho_|xox[abp]-)[A-Za-z0-9_-]{8,}', '$1<redacted>')
  [regex]::Replace($s, '(?<![A-Za-z_])((?:access_token|refresh_token|id_token|client_secret|code|upload_id|api_key|apikey|password|assertion|authorization)["'']?\s*[:=]\s*["'']?)(?!Bearer\b|Basic\b|<redacted>)[^"''&\s,;}]{3,}', '$1<redacted>', 'IgnoreCase')
}

function Stop-WrTree([int]$ProcessId) {
  # taskkill /T walks the child tree by parent PID; errors (already gone) are ignored and never surface as NativeCommandError
  $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { cmd.exe /d /c "taskkill /T /F /PID $ProcessId >nul 2>nul" | Out-Null } finally { $ErrorActionPreference = $old }
}

function Invoke-BoundedProcess {
  param(
    [Parameter(Mandatory)][Diagnostics.ProcessStartInfo]$Psi,
    [Parameter(Mandatory)][scriptblock]$OnLine,   # called with ($line, $stdin); return $false to stop reading
    [int]$IdleSec = 900, [int]$TotalSec = 3600, [int]$CapBytes = 65536, [int]$ShowChars = 600, [int]$MaxLineChars = 65536
  )
  $Psi.UseShellExecute = $false; $Psi.RedirectStandardOutput = $true; $Psi.RedirectStandardError = $true; $Psi.RedirectStandardInput = $true
  $r = [ordered]@{ exitCode = $null; reason = 'OK'; stderrChars = 0; stderrShown = ''; stdoutLinesTruncated = 0 }
  $p = $null; $drain = $null; $lr = $null; $job = New-Object WrJob
  $sw = [Diagnostics.Stopwatch]::StartNew()
  try {
    $p = [Diagnostics.Process]::Start($Psi)
    # assigned right after start: the publisher spawns nothing before it has read its arguments and the sealed release
    if (-not $job.Assign($p)) { Stop-WrTree $p.Id; throw 'could not put the publisher into a job object: stopped' }
    $r.job = 'ASSIGNED'
    $drain = New-Object WrCappedDrain($p.StandardError, $CapBytes)
    $lr = New-Object WrLineReader($p.StandardOutput, $MaxLineChars)
    while ($true) {
      $left = [Math]::Min($IdleSec * 1000, [Math]::Max(0, $TotalSec * 1000 - $sw.ElapsedMilliseconds))
      $st = $lr.Next([int]$left)
      if ($st -eq 2) { $r.reason = if ($sw.ElapsedMilliseconds -ge $TotalSec * 1000) { 'TOTAL_TIMEOUT' } else { 'IDLE_TIMEOUT' }; break }
      if ($st -eq 1) { break }
      if ((& $OnLine $lr.Line $p.StandardInput) -eq $false) { $r.reason = 'STOPPED_BY_CALLER'; break }
    }
    if ($r.reason -eq 'OK') {
      try { $p.StandardInput.Close() } catch { }
      if (-not $p.WaitForExit([int][Math]::Max(1000, $TotalSec * 1000 - $sw.ElapsedMilliseconds))) { $r.reason = 'TOTAL_TIMEOUT' }
    }
  } finally {
    # the whole job (child + every descendant, also orphans of an exited child) ends here, whatever happened above
    $job.Kill(); $job.Dispose()
    if ($lr) { $lr.Stop(); [void]$lr.Done.Wait(5000); $r.stdoutLinesTruncated = $lr.TruncatedLines }
    if ($p) {
      if (-not $p.WaitForExit(5000)) { Stop-WrTree $p.Id; [void]$p.WaitForExit(10000) }
      if ($drain) { [void]$drain.Done.Wait(5000); $r.stderrChars = $drain.TotalChars; $t = Protect-WrSecrets $drain.Tail; $r.stderrShown = if ($t.Length -gt $ShowChars) { '...' + $t.Substring($t.Length - $ShowChars) } else { $t } }
      if ($p.HasExited) { $r.exitCode = $p.ExitCode }
      $p.Dispose()
    }
  }
  [pscustomobject]$r
}
