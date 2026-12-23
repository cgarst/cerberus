using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace RoomAgent
{
    public class TvService : ITvAutomation
    {
        private readonly AgentConfig _config;
        private readonly ILogger _logger;
        private readonly ITvDriver _lg;
        // The power or input change under way for each TV. A newer one replaces it, so
        // leaving a profile stops a TV that is still being woken for it.
        private readonly Dictionary<string, CancellationTokenSource> _intents =
            new Dictionary<string, CancellationTokenSource>(StringComparer.OrdinalIgnoreCase);

        // Each TV's inputs as last read, for while it is off the network.
        private readonly Dictionary<string, List<TvInput>> _inputs =
            new Dictionary<string, List<TvInput>>(StringComparer.OrdinalIgnoreCase);

        public TimeSpan InputSettleDelay { get; set; } = TimeSpan.FromSeconds(3);

        public TvService(AgentConfig config, ILogger logger, ITvDriver lg = null)
        {
            _config = config;
            _logger = logger;
            _lg = lg ?? new LgTvDriver();
        }

        public ITvDriver DriverFor(DisplayConfig tv)
        {
            if (string.Equals(tv.Control, DisplayConfig.LgControl, StringComparison.OrdinalIgnoreCase)) return _lg;
            throw new InvalidOperationException("Unsupported network control: " + tv.Control);
        }

        public DisplayConfig Require(string tvId)
        {
            return _config.GetDisplay(tvId) ?? throw new ArgumentException("Unknown display: " + tvId);
        }

        public Task<TvState> GetStateAsync(string tvId)
        {
            DisplayConfig tv = Require(tvId);
            return DriverFor(tv).GetStateAsync(tv, CancellationToken.None);
        }

        public Task PowerOnAsync(string tvId)
        {
            return ChangeAsync(tvId, "power on", (driver, tv, token) => driver.PowerOnAsync(tv, token));
        }

        public Task PowerOffAsync(string tvId)
        {
            return ChangeAsync(tvId, "power off", (driver, tv, token) => driver.PowerOffAsync(tv, token));
        }

        // A TV that cannot be read gives its last list, or only this PC's input.
        public async Task<List<TvInput>> GetInputsAsync(string tvId)
        {
            DisplayConfig tv = Require(tvId);
            try
            {
                List<TvInput> inputs = await DriverFor(tv).GetInputsAsync(tv, CancellationToken.None).ConfigureAwait(false);
                lock (_inputs) _inputs[tv.Id] = inputs;
                return inputs;
            }
            catch (TvUnreachableException)
            {
                lock (_inputs)
                {
                    // What it was showing then is not what it is showing now.
                    if (_inputs.TryGetValue(tv.Id, out List<TvInput> last))
                    {
                        return last.Select(i => new TvInput { Id = i.Id, Label = i.Label }).ToList();
                    }
                }
                return new List<TvInput> { new TvInput { Id = tv.Input, Label = tv.Input.Replace('_', ' ') } };
            }
        }

        public Task ActivateAsync(string tvId)
        {
            return SelectInputAsync(tvId, null);
        }

        // Turns the TV on if need be. No input means this PC's.
        public Task SelectInputAsync(string tvId, string input)
        {
            return ChangeAsync(tvId, "switch to " + (input ?? "this PC"), async (driver, tv, token) =>
            {
                string target = input ?? tv.Input;
                TvState before = await driver.GetStateAsync(tv, token).ConfigureAwait(false);
                await driver.PowerOnAsync(tv, token).ConfigureAwait(false);
                await driver.SetInputAsync(tv, target, token).ConfigureAwait(false);
                if (!before.On)
                {
                    // A TV that just started can restore its last input after ours.
                    await Task.Delay(InputSettleDelay, token).ConfigureAwait(false);
                    await driver.SetInputAsync(tv, target, token).ConfigureAwait(false);
                }
            });
        }

        public Task StepVolumeAsync(string tvId, bool up)
        {
            DisplayConfig tv = Require(tvId);
            return DriverFor(tv).StepVolumeAsync(tv, up, CancellationToken.None);
        }

        public Task SetMuteAsync(string tvId, bool muted)
        {
            DisplayConfig tv = Require(tvId);
            return DriverFor(tv).SetMuteAsync(tv, muted, CancellationToken.None);
        }

        public Task SendButtonAsync(string tvId, string button)
        {
            DisplayConfig tv = Require(tvId);
            return DriverFor(tv).SendButtonAsync(tv, button, CancellationToken.None);
        }

        private async Task ChangeAsync(string tvId, string what, Func<ITvDriver, DisplayConfig, CancellationToken, Task> change)
        {
            DisplayConfig tv = Require(tvId);
            ITvDriver driver = DriverFor(tv);
            CancellationTokenSource cts = new CancellationTokenSource();
            lock (_intents)
            {
                if (_intents.TryGetValue(tv.Id, out CancellationTokenSource previous)) previous.Cancel();
                _intents[tv.Id] = cts;
            }

            try
            {
                await change(driver, tv, cts.Token).ConfigureAwait(false);
                _logger.Info("TV " + tv.Name + ": " + what + " done.");
            }
            catch (OperationCanceledException) when (cts.IsCancellationRequested)
            {
                _logger.Info("TV " + tv.Name + ": " + what + " replaced by a newer request.");
            }
            finally
            {
                lock (_intents)
                {
                    if (_intents.TryGetValue(tv.Id, out CancellationTokenSource current) && current == cts) _intents.Remove(tv.Id);
                }
            }
        }
    }
}
