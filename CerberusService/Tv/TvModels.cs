using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    public class TvConfig
    {
        public string Id { get; set; } = "";
        public string Name { get; set; } = "";
        public string Type { get; set; } = "lg";
        public string Host { get; set; } = "";
        // One or more, comma separated. A TV has separate wired and Wi-Fi addresses.
        public string MacAddress { get; set; } = "";
        public string ClientKey { get; set; } = "";
        // The input this PC is plugged into.
        public string Input { get; set; } = "HDMI_1";
    }

    public class TvState
    {
        // The TV answers on the network and its screen is on.
        public bool On { get; set; }
        public int? Volume { get; set; }
        public bool? Muted { get; set; }
        // Why the TV could not be read, when it is reachable but refused us.
        public string Error { get; set; }
    }

    public class TvPairing
    {
        public string ClientKey { get; set; } = "";
        public string MacAddress { get; set; } = "";
        // Input id (HDMI_1) to the label the TV shows for it.
        public Dictionary<string, string> Inputs { get; } = new Dictionary<string, string>();
    }

    public interface ITvDriver
    {
        Task<TvState> GetStateAsync(TvConfig tv, CancellationToken token);
        // Returns once the TV is on and accepting commands.
        Task PowerOnAsync(TvConfig tv, CancellationToken token);
        Task PowerOffAsync(TvConfig tv, CancellationToken token);
        Task SetInputAsync(TvConfig tv, string input, CancellationToken token);
        Task StepVolumeAsync(TvConfig tv, bool up, CancellationToken token);
        Task SetMuteAsync(TvConfig tv, bool muted, CancellationToken token);
        // Waits for someone to accept the prompt on the TV.
        Task<TvPairing> PairAsync(TvConfig tv, CancellationToken token);
    }

    // What profile switching needs from TV control.
    public interface ITvAutomation
    {
        // Turns the TV on and selects this PC's input.
        Task ActivateAsync(string tvId);
        Task PowerOffAsync(string tvId);
    }
}
