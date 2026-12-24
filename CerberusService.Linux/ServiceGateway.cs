using System.Net;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    // Windows splits the work between a system service and a per-user app. Linux runs one
    // process, so the shared server is never given a gateway.
    internal sealed class ServiceGateway
    {
        public const string SecretHeader = "X-Cerberus-Internal";

        public Task RelayInputAsync(HttpListenerContext ctx, CancellationToken token) { return Task.CompletedTask; }
        public Task<bool> TryHandleAsync(HttpListenerContext ctx, string method, string path) { return Task.FromResult(false); }
    }
}
