using System;

namespace RoomAgent
{
    public class SteamIntegration : IRoomIntegration
    {
        public string Id { get { return "steam"; } }
        public string DisplayName { get { return "Steam Big Picture"; } }

        public bool IsEnabled(AgentConfig config)
        {
            return IntegrationConfigHelper.GetGlobalBool(config, Id, "enabled", true);
        }

        public void OnBeforeProfileSwitch(EnvironmentConfig targetProfile, EnvironmentConfig previousProfile, IntegrationContext context)
        {
            bool targetWantsBigPicture = WantsBigPicture(targetProfile);
            if (!targetWantsBigPicture && ShouldCloseOnEnter(targetProfile, previousProfile) && !LeavesSteamAlone(context.Config))
            {
                context.Actions.CloseSteamBigPicture(CloseMode(context.Config));
            }
        }

        public void OnAfterProfileEntered(EnvironmentConfig activeProfile, EnvironmentConfig previousProfile, IntegrationContext context)
        {
            if (WantsBigPicture(activeProfile))
            {
                context.Actions.OpenSteamBigPicture();
            }
            else if (ShouldCloseOnEnter(activeProfile, previousProfile) && !LeavesSteamAlone(context.Config))
            {
                context.Actions.CloseSteamWindow();
            }
        }

        public void OnProfileSwitchFailed(EnvironmentConfig targetProfile, EnvironmentConfig fallbackProfile, IntegrationContext context)
        {
            // No-op: Steam Big Picture is only launched after display switch succeeds.
        }

        public static string CloseMode(AgentConfig config)
        {
            return IntegrationConfigHelper.GetGlobalString(config, "steam", "closeMode", config.SteamCloseMode);
        }

        // The "none" close mode, which older settings may hold: nothing of Steam's is closed.
        public static bool LeavesSteamAlone(AgentConfig config)
        {
            return string.Equals(CloseMode(config), "none", StringComparison.OrdinalIgnoreCase);
        }

        // What entering the profile does to Big Picture, as the setup screens offer it:
        // "open", "close" or "leave".
        public static string BigPictureChoice(AgentConfig config, EnvironmentConfig profile)
        {
            if (WantsBigPicture(profile)) return "open";
            // An unset profile also closes it after one that opens it.
            EnvironmentConfig opener = config.Profiles.Find(p => p != profile && WantsBigPicture(p));
            return ShouldCloseOnEnter(profile, opener) && !LeavesSteamAlone(config) ? "close" : "leave";
        }

        public static void SetBigPictureChoice(AgentConfig config, EnvironmentConfig profile, string choice)
        {
            IntegrationConfigHelper.SetProfileValue(profile, "steam", "bigPicture", choice == "open");
            IntegrationConfigHelper.SetProfileValue(profile, "steam", "closeBigPicture", choice == "close");
            // Asking for a close overrides the old "none" close mode.
            if (choice == "close" && string.Equals(config.SteamCloseMode, "none", StringComparison.OrdinalIgnoreCase))
            {
                config.SteamCloseMode = "exit-bigpicture";
            }
        }

        private static bool WantsBigPicture(EnvironmentConfig profile)
        {
            if (profile == null)
            {
                return false;
            }
            if (IntegrationConfigHelper.HasProfileSetting(profile, "steam", "bigPicture"))
            {
                return IntegrationConfigHelper.GetProfileBool(profile, "steam", "bigPicture", false);
            }
            string mode = IntegrationConfigHelper.GetProfileString(profile, "steam", "mode", "");
            if (!string.IsNullOrWhiteSpace(mode))
            {
                return string.Equals(mode, "big-picture", StringComparison.OrdinalIgnoreCase);
            }
            return false;
        }

        private static bool ShouldCloseOnEnter(EnvironmentConfig targetProfile, EnvironmentConfig previousProfile)
        {
            if (targetProfile == null)
            {
                return false;
            }
            if (IntegrationConfigHelper.HasProfileSetting(targetProfile, "steam", "closeBigPicture"))
            {
                return IntegrationConfigHelper.GetProfileBool(targetProfile, "steam", "closeBigPicture", false);
            }
            if (WantsBigPicture(previousProfile))
            {
                return true;
            }
            return targetProfile.IsDefault || string.Equals(targetProfile.Id, "office", StringComparison.OrdinalIgnoreCase);
        }
    }
}
