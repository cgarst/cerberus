using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    // Remote mouse and keyboard under the service. The service starts a copy of itself
    // as SYSTEM on the physical screen and feeds it input over a pipe, so input also
    // reaches the sign-in and lock screens and programs running as administrator.
    internal sealed class InputHelper : IDisposable
    {
        private readonly NamedPipeServerStream _pipe;
        private readonly StreamWriter _writer;

        private InputHelper(NamedPipeServerStream pipe)
        {
            _pipe = pipe;
            _writer = new StreamWriter(pipe, AgentMessage.Encoding) { AutoFlush = true };
        }

        // Service side. launch starts the helper process and tells it the pipe name.
        public static async Task<InputHelper> StartAsync(uint session, Action<string, uint> launch, CancellationToken token)
        {
            string name = "CerberusService.Input." + Guid.NewGuid().ToString("N");
            PipeSecurity security = new PipeSecurity();
            security.AddAccessRule(new PipeAccessRule(
                WindowsIdentity.GetCurrent().User, PipeAccessRights.FullControl, AccessControlType.Allow));
            NamedPipeServerStream pipe = NamedPipeServerStreamAcl.Create(
                name, PipeDirection.Out, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 0, 0, security);
            try
            {
                launch(name, session);
                using (CancellationTokenSource limit = CancellationTokenSource.CreateLinkedTokenSource(token))
                {
                    limit.CancelAfter(TimeSpan.FromSeconds(10));
                    await pipe.WaitForConnectionAsync(limit.Token).ConfigureAwait(false);
                }
                return new InputHelper(pipe);
            }
            catch
            {
                pipe.Dispose();
                throw;
            }
        }

        public void Send(string json)
        {
            // One message per line. Line breaks in JSON can only be insignificant whitespace.
            _writer.WriteLine(json.Replace('\r', ' ').Replace('\n', ' '));
        }

        public void Dispose()
        {
            _pipe.Dispose();
        }

        // Helper side. Returns when the service closes the pipe.
        public static void Run(string pipeName, IRemoteInputSender sender, Action beforeInput, ILogger logger)
        {
            // A thread with no windows may move between desktops; the STA main thread may not.
            Thread thread = new Thread(() =>
            {
                try
                {
                    using (NamedPipeClientStream pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.In))
                    {
                        pipe.Connect(10000);
                        StreamReader reader = new StreamReader(pipe, AgentMessage.Encoding);
                        string line;
                        while ((line = reader.ReadLine()) != null)
                        {
                            beforeInput?.Invoke();
                            string error;
                            RemoteInputProcessor.ProcessJsonMessage(line, sender, out error);
                        }
                    }
                }
                catch (Exception ex)
                {
                    logger?.Error("Input helper stopped", ex);
                }
            });
            thread.Start();
            thread.Join();
        }

        // Follows Windows between the sign-in desktop and any other that takes input.
        public static void AttachToInputDesktop()
        {
            IntPtr desktop = OpenInputDesktop(0, false, 0x10000000); // GENERIC_ALL
            if (desktop == IntPtr.Zero) throw new Win32Exception();
            if (!SetThreadDesktop(desktop))
            {
                int error = Marshal.GetLastWin32Error();
                CloseDesktop(desktop);
                throw new Win32Exception(error);
            }
            // The thread now uses this handle; the previous one can be released.
            if (_desktop != IntPtr.Zero) CloseDesktop(_desktop);
            _desktop = desktop;
        }

        [ThreadStatic]
        private static IntPtr _desktop;

        public static uint ConsoleSession()
        {
            return WTSGetActiveConsoleSessionId();
        }

        // Starts this executable as SYSTEM on the given session's screen.
        public static void LaunchOnScreen(string pipeName, uint session)
        {
            IntPtr token = IntPtr.Zero, copy = IntPtr.Zero;
            try
            {
                using (Process self = Process.GetCurrentProcess())
                {
                    if (!OpenProcessToken(self.Handle, 0xF01FF, out token)) throw new Win32Exception();
                }
                if (!DuplicateTokenEx(token, 0xF01FF, IntPtr.Zero, 2, 1, out copy)) throw new Win32Exception();
                if (!SetTokenInformation(copy, 12 /* TokenSessionId */, ref session, 4)) throw new Win32Exception();

                STARTUPINFO startup = new STARTUPINFO();
                startup.cb = Marshal.SizeOf<STARTUPINFO>();
                startup.lpDesktop = @"winsta0\Winlogon";
                StringBuilder command = new StringBuilder("\"" + Environment.ProcessPath + "\" --input-helper " + pipeName);
                PROCESS_INFORMATION process;
                if (!CreateProcessAsUser(copy, null, command, IntPtr.Zero, IntPtr.Zero, false,
                    0x08000000 /* CREATE_NO_WINDOW */, IntPtr.Zero, null, ref startup, out process))
                {
                    throw new Win32Exception();
                }
                CloseHandle(process.hProcess);
                CloseHandle(process.hThread);
            }
            finally
            {
                if (copy != IntPtr.Zero) CloseHandle(copy);
                if (token != IntPtr.Zero) CloseHandle(token);
            }
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct STARTUPINFO
        {
            public int cb;
            public string lpReserved, lpDesktop, lpTitle;
            public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
            public short wShowWindow, cbReserved2;
            public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct PROCESS_INFORMATION
        {
            public IntPtr hProcess, hThread;
            public int dwProcessId, dwThreadId;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool SetThreadDesktop(IntPtr desktop);

        [DllImport("user32.dll")]
        private static extern bool CloseDesktop(IntPtr desktop);

        [DllImport("kernel32.dll")]
        private static extern uint WTSGetActiveConsoleSessionId();

        [DllImport("kernel32.dll")]
        private static extern bool CloseHandle(IntPtr handle);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool DuplicateTokenEx(IntPtr token, uint access, IntPtr attributes, int level, int type, out IntPtr copy);

        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool SetTokenInformation(IntPtr token, int infoClass, ref uint info, int length);

        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern bool CreateProcessAsUser(IntPtr token, string application, StringBuilder command,
            IntPtr processAttributes, IntPtr threadAttributes, bool inherit, uint flags, IntPtr environment,
            string directory, ref STARTUPINFO startup, out PROCESS_INFORMATION process);
    }
}
