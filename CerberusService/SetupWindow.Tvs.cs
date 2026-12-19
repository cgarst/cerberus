using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;

namespace RoomAgent
{
    // The TVs tab, and each profile's choice of TV.
    public partial class SetupWindow
    {
        private readonly ITvDriver _tvDriver = new LgTvDriver();
        // Input labels read from each TV while pairing, by TV id.
        private readonly Dictionary<string, Dictionary<string, string>> _tvInputLabels =
            new Dictionary<string, Dictionary<string, string>>();

        private TvConfig GetSelectedTv()
        {
            int index = TvsList.SelectedIndex;
            return index >= 0 && index < _workingConfig.Tvs.Count ? _workingConfig.Tvs[index] : null;
        }

        private void RenderTvList(int selectIndex)
        {
            bool suppressed = _suppressEvents;
            _suppressEvents = true;
            try
            {
                TvsList.Items.Clear();
                foreach (TvConfig tv in _workingConfig.Tvs) TvsList.Items.Add(tv.Name);
                if (TvsList.Items.Count > 0)
                {
                    TvsList.SelectedIndex = Math.Clamp(selectIndex, 0, TvsList.Items.Count - 1);
                }
                RenderSelectedTv();
            }
            finally
            {
                _suppressEvents = suppressed;
            }
        }

        private void RenderSelectedTv()
        {
            TvConfig tv = GetSelectedTv();
            bool suppressed = _suppressEvents;
            _suppressEvents = true;
            try
            {
                TvEditor.IsEnabled = tv != null;
                DeleteTvBtn.IsEnabled = tv != null;
                TvNameBox.Text = tv?.Name ?? "";
                TvHostBox.Text = tv?.Host ?? "";
                TvMacBox.Text = tv?.MacAddress ?? "";
                PopulateTvInputs(tv);
                TvPairStatusText.Text = tv == null ? "Add a TV to control its power, volume and input."
                    : string.IsNullOrEmpty(tv.ClientKey) ? "Not paired." : "Paired.";
            }
            finally
            {
                _suppressEvents = suppressed;
            }
        }

        private void PopulateTvInputs(TvConfig tv)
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

        private void TvsList_SelectionChanged(object sender, SelectionChangedEventArgs e)
        {
            if (!_suppressEvents) RenderSelectedTv();
        }

        private void AddTvBtn_Click(object sender, RoutedEventArgs e)
        {
            int n = 1;
            while (_workingConfig.GetTv("tv-" + n) != null) n++;
            _workingConfig.Tvs.Add(new TvConfig { Id = "tv-" + n, Name = n == 1 ? "LG TV" : "LG TV " + n });
            RenderTvList(_workingConfig.Tvs.Count - 1);
            RenderSelectedProfile();
        }

        private void DeleteTvBtn_Click(object sender, RoutedEventArgs e)
        {
            TvConfig tv = GetSelectedTv();
            if (tv == null) return;
            int index = TvsList.SelectedIndex;
            _workingConfig.Tvs.Remove(tv);
            foreach (EnvironmentConfig profile in _workingConfig.Profiles)
            {
                if (string.Equals(IntegrationConfigHelper.GetProfileString(profile, "tv", "device", ""), tv.Id, StringComparison.OrdinalIgnoreCase))
                {
                    profile.Integrations.Remove("tv");
                }
            }
            RenderTvList(index - 1);
            RenderSelectedProfile();
        }

        private void TvField_Changed(object sender, TextChangedEventArgs e)
        {
            TvConfig tv = GetSelectedTv();
            if (_suppressEvents || tv == null) return;
            tv.Host = TvHostBox.Text.Trim();
            tv.MacAddress = TvMacBox.Text.Trim();
            if (tv.Name != TvNameBox.Text)
            {
                tv.Name = TvNameBox.Text;
                int index = TvsList.SelectedIndex;
                _suppressEvents = true;
                TvsList.Items[index] = tv.Name;
                TvsList.SelectedIndex = index;
                _suppressEvents = false;
                RenderSelectedProfile();
            }
        }

        private void TvInputCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
        {
            TvConfig tv = GetSelectedTv();
            if (_suppressEvents || tv == null) return;
            tv.Input = GetSelectedComboValue(TvInputCombo);
        }

        private async void PairTvBtn_Click(object sender, RoutedEventArgs e)
        {
            TvConfig tv = GetSelectedTv();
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
                RenderSelectedTv();
                return "Paired. Choose this PC's input, then Save Config.";
            });
        }

        private async void TestTvOnBtn_Click(object sender, RoutedEventArgs e)
        {
            TvConfig tv = GetSelectedTv();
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
            TvConfig tv = GetSelectedTv();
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

        private void RenderProfileTv(EnvironmentConfig profile)
        {
            ProfileTvCombo.Items.Clear();
            ProfileTvCombo.Items.Add(new ComboItem("", "-- None --"));
            foreach (TvConfig tv in _workingConfig.Tvs) ProfileTvCombo.Items.Add(new ComboItem(tv.Id, tv.Name));
            SelectComboValue(ProfileTvCombo, IntegrationConfigHelper.GetProfileString(profile, "tv", "device", ""));
            ProfileTvOffChk.IsChecked = GetIntegrationBool(profile, "tv", "powerOffOnExit", false);
            ProfileTvOffChk.IsEnabled = GetSelectedComboValue(ProfileTvCombo).Length > 0;
        }

        private void ProfileTvCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
        {
            CommitCurrentProfileField(p =>
            {
                string id = GetSelectedComboValue(ProfileTvCombo);
                EnsureIntegrationDict(p, "tv")["device"] = id;
                ProfileTvOffChk.IsEnabled = id.Length > 0;
            });
        }

        private void ProfileTvOffChk_Changed(object sender, RoutedEventArgs e)
        {
            CommitCurrentProfileField(p => EnsureIntegrationDict(p, "tv")["powerOffOnExit"] = ProfileTvOffChk.IsChecked == true);
        }
    }
}
