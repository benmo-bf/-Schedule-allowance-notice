# toast.ps1 — 发一条 Windows 真 Toast（首次自动注册 AUMID）
# 由 dsh-agenda 调用：标题/正文走环境变量，避免任何引号转义问题。
$ErrorActionPreference = 'Stop'

$appId = 'DSH.Agenda'
$programs = [Environment]::GetFolderPath('Programs')
$lnk = Join-Path $programs 'DSH 日程.lnk'
$reg = "HKCU:\Software\Classes\AppUserModelId\$appId"

$title = $env:DSH_AGENDA_TITLE
$body = $env:DSH_AGENDA_BODY
if (-not $title) { $title = 'DSH' }
# Toast 的 <text> 只能单行，把换行压成空格
$title = ($title -replace '\r?\n', ' ').Trim()
$body = ($body -replace '\r?\n', ' ').Trim()

if ((-not (Test-Path $lnk)) -or (-not (Test-Path $reg))) {
    # 1) 开始菜单快捷方式（WScript.Shell 只能建 .lnk）
    $psExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $ws = New-Object -ComObject WScript.Shell
    $sc = $ws.CreateShortcut($lnk)
    $sc.TargetPath = $psExe
    $sc.Arguments = '-NoProfile -WindowStyle Hidden'
    $sc.Description = 'DSH 日程通知'
    $sc.Save()

    # 2) IPropertyStore 写 System.AppUserModel.ID
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class AumidSetter {
    [StructLayout(LayoutKind.Sequential)]
    public struct PROPERTYKEY { public Guid fmtid; public uint pid; }

    [StructLayout(LayoutKind.Explicit, Size = 16)]
    public struct PROPVARIANT {
        [FieldOffset(0)] public ushort vt;
        [FieldOffset(2)] public ushort wReserved1;
        [FieldOffset(4)] public ushort wReserved2;
        [FieldOffset(6)] public ushort wReserved3;
        [FieldOffset(8)] public IntPtr pointerValue;
    }

    [ComImport]
    [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IPropertyStore {
        [PreserveSig] int GetCount(out uint cProps);
        [PreserveSig] int GetAt(uint iProp, out PROPERTYKEY pkey);
        [PreserveSig] int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
        [PreserveSig] int SetValue(ref PROPERTYKEY key, ref PROPVARIANT pv);
        [PreserveSig] int Commit();
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SHGetPropertyStoreFromParsingName(
        string pszPath, IntPtr pbc, uint flags, ref Guid riid, out IntPtr ppv);

    [DllImport("ole32.dll")]
    private static extern int PropVariantClear(ref PROPVARIANT pvar);

    private static Guid Fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");
    private const uint Pid = 5;
    private const uint STGM_READWRITE = 2;
    private const ushort VT_LPWSTR = 31;

    public static void Set(string shortcutPath, string aumid) {
        Guid riid = typeof(IPropertyStore).GUID;
        PROPERTYKEY key;
        key.fmtid = Fmtid;
        key.pid = Pid;

        IntPtr ppv = IntPtr.Zero;
        int hr = SHGetPropertyStoreFromParsingName(shortcutPath, IntPtr.Zero, STGM_READWRITE, ref riid, out ppv);
        if (hr < 0) throw new Exception(string.Format("SHGetPropertyStoreFromParsingName failed: 0x{0:X8}", hr));

        var store = (IPropertyStore)Marshal.GetObjectForIUnknown(ppv);
        try {
            var pv = new PROPVARIANT { vt = VT_LPWSTR };
            pv.pointerValue = Marshal.StringToCoTaskMemUni(aumid);
            try {
                hr = store.SetValue(ref key, ref pv);
                if (hr < 0) throw new Exception(string.Format("SetValue failed: 0x{0:X8}", hr));
            } finally {
                PropVariantClear(ref pv);
            }
            hr = store.Commit();
            if (hr < 0) throw new Exception(string.Format("Commit failed: 0x{0:X8}", hr));
        } finally {
            Marshal.ReleaseComObject(store);
        }
    }
}
'@

    [AumidSetter]::Set($lnk, $appId)

    # 3) 让通知里显示“DSH 日程”
    New-Item -Path $reg -Force | Out-Null
    Set-ItemProperty -Path $reg -Name 'DisplayName' -Value 'DSH 日程'
}

# 4) 发 Toast
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null

$safeTitle = [System.Security.SecurityElement]::Escape($title)
$safeBody = [System.Security.SecurityElement]::Escape($body)

$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml(@"
<toast>
  <visual>
    <binding template="ToastGeneric">
      <text>$safeTitle</text>
      <text>$safeBody</text>
    </binding>
  </visual>
</toast>
"@)

$toast = New-Object Windows.UI.Notifications.ToastNotification $xml
$notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId)
$notifier.Show($toast)
Write-Output 'toast shown'
