using System;
using System.Collections.Generic;
using System.Linq;

namespace RoomAgent
{
    // One way of making lamps follow the screen.
    public interface ILightingProvider
    {
        // Also the section of Integrations whose "enabled" turns this provider off.
        string Id { get; }
        string Name { get; }
        // Used by displays that have no lighting chosen.
        bool IsDefault { get; }
        void Start(IntegrationContext context);
        void Stop(IntegrationContext context);
    }

    // A provider that has to be paired with before it takes commands.
    public interface IPairedLightingProvider : ILightingProvider
    {
        bool IsConnected(AgentConfig config);
        // Throws with a message for the user when it cannot pair.
        System.Threading.Tasks.Task ConnectAsync(AgentConfig config);
    }

    public class HueSyncLighting : ILightingProvider
    {
        public string Id { get { return "hueSync"; } }
        public string Name { get { return "Hue Sync"; } }
        public bool IsDefault { get { return true; } }
        public void Start(IntegrationContext context) { context.Actions.StartHueSync(); }
        public void Stop(IntegrationContext context) { context.Actions.StopHueSync(); }
    }

    // The lamps sit beside a display, so the display says what drives them. The profile only
    // says whether to use them.
    public class LightingIntegration : IRoomIntegration
    {
        private readonly IReadOnlyList<ILightingProvider> _providers;
        // The provider whose lights are on, and whether that is known since startup.
        private ILightingProvider _on;
        private bool _known;
        // What the last look at the displays asked for, to act only once it holds.
        private ILightingProvider _seen;
        private bool _looked;

        public LightingIntegration(IEnumerable<ILightingProvider> providers)
        {
            _providers = providers.ToList();
        }

        public string Id { get { return "lighting"; } }
        public string DisplayName { get { return "Lighting"; } }

        public bool IsEnabled(AgentConfig config)
        {
            return IntegrationConfigHelper.GetGlobalBool(config, Id, "enabled", true);
        }

        public void OnBeforeProfileSwitch(EnvironmentConfig targetProfile, EnvironmentConfig previousProfile, IntegrationContext context)
        {
            ILightingProvider wanted = ProviderFor(targetProfile, context.Config);
            foreach (ILightingProvider provider in _providers)
            {
                // Lights that no profile uses are left to whoever started them.
                if (provider != wanted && AnyProfileUses(provider, context.Config))
                {
                    provider.Stop(context);
                    if (_on == provider) _on = null;
                }
            }
        }

        public void OnAfterProfileEntered(EnvironmentConfig activeProfile, EnvironmentConfig previousProfile, IntegrationContext context)
        {
            Enter(activeProfile, context);
        }

        public void OnProfileSwitchFailed(EnvironmentConfig targetProfile, EnvironmentConfig fallbackProfile, IntegrationContext context)
        {
            Enter(fallbackProfile, context);
        }

        private void Enter(EnvironmentConfig profile, IntegrationContext context)
        {
            ILightingProvider provider = ProviderFor(profile, context.Config);
            _looked = false;
            _known = true;
            _on = null;
            if (provider == null) return;
            // Displays that cannot be read do not hold the lights back.
            if (IsDisplayShowing(profile, context) == false)
            {
                provider.Stop(context);
                return;
            }
            _on = provider;
            provider.Start(context);
        }

        // Called every few seconds, for what changes without a profile switch: a stream taking
        // over, a screen going off, or the settings being edited. A change has to be seen twice.
        public void Refresh(EnvironmentConfig activeProfile, IntegrationContext context)
        {
            ILightingProvider provider = ProviderFor(activeProfile, context.Config);
            ILightingProvider wanted = provider;
            if (provider != null)
            {
                bool? showing = IsDisplayShowing(activeProfile, context);
                if (showing == null) return;
                if (!showing.Value) wanted = null;
            }
            bool held = _looked && _seen == wanted;
            _looked = true;
            _seen = wanted;
            if (!held || (_known && wanted == _on)) return;

            // At startup the lights may have been left on from before.
            ILightingProvider off = _on ?? (_known ? null : provider);
            if (off != null && off != wanted) off.Stop(context);
            _known = true;
            _on = wanted;
            wanted?.Start(context);
        }

        private static bool? IsDisplayShowing(EnvironmentConfig profile, IntegrationContext context)
        {
            List<string> showing = context.Actions?.GetShowingDisplays();
            return showing == null ? (bool?)null : DisplayCatalog.IsShowing(context.Config, showing, profile.Monitor);
        }

        // The "Sync lights" switch. It is saved as HueSync, its name from when Hue Sync was the only choice.
        private static bool WantsLights(EnvironmentConfig profile)
        {
            if (profile == null) return false;
            if (IntegrationConfigHelper.HasProfileSetting(profile, "hueSync", "enabled"))
            {
                return IntegrationConfigHelper.GetProfileBool(profile, "hueSync", "enabled", false);
            }
            return profile.HueSync;
        }

        private ILightingProvider ProviderFor(EnvironmentConfig profile, AgentConfig config)
        {
            if (config == null || !WantsLights(profile)) return null;
            string chosen = config.GetLightingFor(profile.Monitor);
            ILightingProvider provider = _providers.FirstOrDefault(p => chosen.Length == 0
                ? p.IsDefault
                : string.Equals(p.Id, chosen, StringComparison.OrdinalIgnoreCase));
            return provider != null && IntegrationConfigHelper.GetGlobalBool(config, provider.Id, "enabled", true)
                ? provider
                : null;
        }

        private bool AnyProfileUses(ILightingProvider provider, AgentConfig config)
        {
            if (config == null) return false;
            IEnumerable<EnvironmentConfig> profiles = (config.Profiles ?? new List<EnvironmentConfig>())
                .Concat(new[] { config.Office, config.LivingRoom });
            return profiles.Any(p => ProviderFor(p, config) == provider);
        }
    }
}
