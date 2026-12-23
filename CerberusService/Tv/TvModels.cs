using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    // A display Cerberus can also control over the network.
    public class DisplayConfig
    {
        public const string LgControl = "lg";

        public string Id { get; set; } = "";
        // The display's name as Windows reports it, which is what profiles target.
        public string Name { get; set; } = "";
        public string Control { get; set; } = LgControl;
        public string Host { get; set; } = "";
        // One or more, comma separated. A TV has separate wired and Wi-Fi addresses.
        public string MacAddress { get; set; } = "";
        public string ClientKey { get; set; } = "";
        // The input this PC is plugged into.
        public string Input { get; set; } = "HDMI_1";
    }

    // A TV as settings saved it before displays held network control.
    public class LegacyTvConfig
    {
        public string Id { get; set; } = "";
        public string Name { get; set; } = "";
        public string Type { get; set; } = "lg";
        public string Host { get; set; } = "";
        public string MacAddress { get; set; } = "";
        public string ClientKey { get; set; } = "";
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

    public class TvInput
    {
        public string Id { get; set; } = "";
        // What the TV calls it.
        public string Label { get; set; } = "";
        // The TV is showing it now.
        public bool Current { get; set; }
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
        Task<TvState> GetStateAsync(DisplayConfig tv, CancellationToken token);
        // Returns once the TV is on and accepting commands.
        Task PowerOnAsync(DisplayConfig tv, CancellationToken token);
        Task PowerOffAsync(DisplayConfig tv, CancellationToken token);
        // The external inputs, in the order the TV lists them.
        Task<List<TvInput>> GetInputsAsync(DisplayConfig tv, CancellationToken token);
        Task SetInputAsync(DisplayConfig tv, string input, CancellationToken token);
        Task StepVolumeAsync(DisplayConfig tv, bool up, CancellationToken token);
        Task SetMuteAsync(DisplayConfig tv, bool muted, CancellationToken token);
        // Presses a button of the TV's remote, such as "up" or "home".
        Task SendButtonAsync(DisplayConfig tv, string button, CancellationToken token);
        // Waits for someone to accept the prompt on the TV.
        Task<TvPairing> PairAsync(DisplayConfig tv, CancellationToken token);
    }

    // What profile switching needs from TV control.
    public interface ITvAutomation
    {
        // Turns the TV on and selects this PC's input.
        Task ActivateAsync(string tvId);
        Task PowerOffAsync(string tvId);
    }
}
