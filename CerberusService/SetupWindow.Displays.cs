using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;

namespace RoomAgent
{
    // The Displays tab: network control for the displays profiles switch between.
    public partial class SetupWindow
    {
        private readonly ITvDriver _tvDriver = new LgTvDriver();
        // Input labels read from each TV while pairing, by display id.
        private readonly Dictionary<string, Dictionary<string, string>> _tvInputLabels =
            new Dictionary<string, Dictionary<string, string>>();
        // Control switched off since loading, so switching it back on keeps the pairing.
        private readonly Dictionary<string, DisplayConfig> _removedControls =
            new Dictionary<string, DisplayConfig>(StringComparer.OrdinalIgnoreCase);
        private List<DisplayEntry> _displayEntries = new List<DisplayEntry>();

        private DisplayEntry GetSelectedDisplay()
        {
            int index = DisplaysList.SelectedIndex;
            return index >= 0 && index < _displayEntries.Count ? _displayEntries[index] : null;
        }

        private DisplayConfig GetSelectedTv()
        {
            return GetSelectedDisplay()?.Config;
        }

        private void RenderDisplayList()
        {
            bool suppressed = _suppressEvents;
            _suppressEvents = true;
            try
            {
                string selected = GetSelectedDisplay()?.Name;
                _displayEntries = DisplayCatalog.Build(_workingConfig, _displays);
                DisplaysList.Items.Clear();
                foreach (DisplayEntry entry in _displayEntries)
                {
                    string label = entry.Name;
                    if (entry.Config != null) label += "  \u25CF LG";
                    if (!entry.Connected) label += "  (not detected)";
                    DisplaysList.Items.Add(label);
                }
                if (_displayEntries.Count > 0)
                {
                    int index = _displayEntries.FindIndex(e => string.Equals(e.Name, selected, StringComparison.OrdinalIgnoreCase));
                    DisplaysList.SelectedIndex = Math.Max(0, index);
                }
                RenderSelectedDisplay();
            }
            finally
            {
                _suppressEvents = suppressed;
            }
        }

        private void RenderSelectedDisplay()
        {
            DisplayEntry entry = GetSelectedDisplay();
            DisplayConfig tv = entry?.Config;
            bool suppressed = _suppressEvents;
            _suppressEvents = true;
            try
            {
                DisplayEditor.IsEnabled = entry != null;
                DisplayNameText.Text = entry?.Name ?? "No displays found.";
                DisplayStateText.Text = entry == null ? "" : !entry.Connected ? "Not detected" : entry.Active ? "In use" : "Connected";
                if (DisplayControlCombo.Items.Count == 0)
                {
                    DisplayControlCombo.Items.Add(new ComboItem("", "None"));
                    DisplayControlCombo.Items.Add(new ComboItem(DisplayConfig.LgControl, "LG webOS TV"));
                }
                SelectComboValue(DisplayControlCombo, tv?.Control ?? "");
                if (DisplayLightingCombo.Items.Count == 0)
                {
                    // "" leaves the display on the default, Hue Sync.
                    DisplayLightingCombo.Items.Add(new ComboItem("", "Hue Sync"));
                    DisplayLightingCombo.Items.Add(new ComboItem("none", "None"));
                }
                SelectComboValue(DisplayLightingCombo, entry == null ? "" : _workingConfig.GetLightingFor(entry.Name) == "none" ? "none" : "");
                DisplayControlPanel.Visibility = tv == null ? Visibility.Collapsed : Visibility.Visible;
                TvHostBox.Text = tv?.Host ?? "";
                TvMacBox.Text = tv?.MacAddress ?? "";
                PopulateTvInputs(tv);
                TvPairStatusText.Text = tv == null || string.IsNullOrEmpty(tv.ClientKey) ? "Not paired." : "Paired.";
            }
            finally
            {
                _suppressEvents = suppressed;
            }
        }

        private void PopulateTvInputs(DisplayConfig tv)
        {
            TvInputCombo.Items.Clear();
            if (tv == null) return;
            Dictionary<string, string> labels = null;
            _tvInputLabels.TryGetValue(tv.Id, out labels);
            List<string> ids = labels != null && labels.Count > 0
                ? new List<string>(labels.Keys)
                : new List<string> { "HDMI_1", "HDMI_2", "HDMI_3", "HDMI_4" };
            if (!ids.Contains(tv.Input)) ids.Add(tv.Input);
            foreach (string id in ids)
            {
                string text = id.Replace('_', ' ');
                if (labels != null && labels.TryGetValue(id, out string label) && label != text) text += " (" + label + ")";
                TvInputCombo.Items.Add(new ComboItem(id, text));
            }
            SelectComboValue(TvInputCombo, tv.Input);
        }

        private void DisplaysList_SelectionChanged(object sender, SelectionChangedEventArgs e)
        {
            if (!_suppressEvents) RenderSelectedDisplay();
        }

        private void DisplayControlCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
        {
            DisplayEntry entry = GetSelectedDisplay();
            if (_suppressEvents || entry == null) return;
            string control = GetSelectedComboValue(DisplayControlCombo);
            if (control.Length == 0 && entry.Config != null)
            {
                _removedControls[entry.Name] = entry.Config;
                _workingConfig.Displays.Remove(entry.Config);
            }
            else if (control.Length > 0 && entry.Config == null)
            {
                if (!_removedControls.TryGetValue(entry.Name, out DisplayConfig display))
                {
                    HashSet<string> taken = new HashSet<string>(_workingConfig.Displays.ConvertAll(d => d.Id), StringComparer.OrdinalIgnoreCase);
                    display = new DisplayConfig { Id = AgentConfig.UniqueId(entry.Name, "display", taken), Name = entry.Name };
                }
                display.Control = control;
                _workingConfig.Displays.Add(display);
            }
            RenderDisplayList();
            EnvironmentConfig profile = GetSelectedProfile();
            if (profile != null) RenderProfileDisplayControl(profile);
        }

        private void DisplayLightingCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
        {
            DisplayEntry entry = GetSelectedDisplay();
            if (_suppressEvents || entry == null) return;
            string lighting = GetSelectedComboValue(DisplayLightingCombo);
            if (lighting.Length == 0) _workingConfig.DisplayLighting.Remove(entry.Name);
            else _workingConfig.DisplayLighting[entry.Name] = lighting;
        }

        private void TvField_Changed(object sender, TextChangedEventArgs e)
        {
            DisplayConfig tv = GetSelectedTv();
            if (_suppressEvents || tv == null) return;
            tv.Host = TvHostBox.Text.Trim();
            tv.MacAddress = TvMacBox.Text.Trim();
        }

        private void TvInputCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
        {
            DisplayConfig tv = GetSelectedTv();
            if (_suppressEvents || tv == null) return;
            tv.Input = GetSelectedComboValue(TvInputCombo);
        }

        private async void PairTvBtn_Click(object sender, RoutedEventArgs e)
        {
            DisplayConfig tv = GetSelectedTv();
            if (tv == null) return;
            await RunTvActionAsync("Accept the prompt on the TV with its remote...", async () =>
            {
                using (CancellationTokenSource limit = new CancellationTokenSource(TimeSpan.FromSeconds(60)))
                {
                    TvPairing pairing = await Task.Run(() => _tvDriver.PairAsync(tv, limit.Token));
                    tv.ClientKey = pairing.ClientKey;
                    if (pairing.MacAddress.Length > 0) tv.MacAddress = pairing.MacAddress;
                    _tvInputLabels[tv.Id] = pairing.Inputs;
                }
                RenderSelectedDisplay();
                RenderDisplayList();
                return "Paired. Choose this PC's input, then Save Config.";
            });
        }

        private async void TestTvOnBtn_Click(object sender, RoutedEventArgs e)
        {
            DisplayConfig tv = GetSelectedTv();
            if (tv == null) return;
            await RunTvActionAsync("Turning the TV on...", () => Task.Run(async () =>
            {
                await _tvDriver.PowerOnAsync(tv, CancellationToken.None);
                await _tvDriver.SetInputAsync(tv, tv.Input, CancellationToken.None);
                return "The TV is on and showing " + tv.Input.Replace('_', ' ') + ".";
            }));
        }

        private async void TestTvOffBtn_Click(object sender, RoutedEventArgs e)
        {
            DisplayConfig tv = GetSelectedTv();
            if (tv == null) return;
            await RunTvActionAsync("Turning the TV off...", () => Task.Run(async () =>
            {
                await _tvDriver.PowerOffAsync(tv, CancellationToken.None);
                return "Sent power off.";
            }));
        }

        private async Task RunTvActionAsync(string progress, Func<Task<string>> action)
        {
            PairTvBtn.IsEnabled = TestTvOnBtn.IsEnabled = TestTvOffBtn.IsEnabled = false;
            SetStatus(progress, false);
            try
            {
                SetStatus(await action(), false);
            }
            catch (OperationCanceledException)
            {
                SetStatus("The TV did not answer in time.", true);
            }
            catch (Exception ex)
            {
                if (_logger != null) _logger.Error("TV action failed in SetupWindow", ex);
                SetStatus(ex.Message, true);
            }
            finally
            {
                PairTvBtn.IsEnabled = TestTvOnBtn.IsEnabled = TestTvOffBtn.IsEnabled = true;
            }
        }

        private void RenderProfileDisplayControl(EnvironmentConfig profile)
        {
            bool suppressed = _suppressEvents;
            _suppressEvents = true;
            try
            {
                ProfileDisplayOffChk.IsChecked = profile.PowerOffDisplayOnExit;
                ProfileDisplayOffChk.Visibility = _workingConfig.GetDisplayFor(profile.Monitor) != null
                    ? Visibility.Visible
                    : Visibility.Collapsed;
            }
            finally
            {
                _suppressEvents = suppressed;
            }
        }

        private void ProfileDisplayOffChk_Changed(object sender, RoutedEventArgs e)
        {
            CommitCurrentProfileField(p => p.PowerOffDisplayOnExit = ProfileDisplayOffChk.IsChecked == true);
        }
    }
}
