using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;

namespace RoomAgent
{
    // The Windows Update Agent COM API, used late-bound so no interop assembly is needed.
    internal sealed class WindowsUpdateAgentClient : IWindowsUpdateClient
    {
        private const string UpgradesCategoryId = "3689bdc8-b205-4af4-8d4a-a63924c5e9d5";
        private const int Succeeded = 2;

        // COM update objects from the last search, keyed by update ID.
        private readonly Dictionary<string, object> _found = new Dictionary<string, object>();

        public List<WindowsUpdateItem> Search()
        {
            dynamic searcher = CreateSession().CreateUpdateSearcher();
            dynamic result = searcher.Search("IsInstalled=0 and IsHidden=0");

            _found.Clear();
            List<WindowsUpdateItem> items = new List<WindowsUpdateItem>();
            for (int i = 0; i < (int)result.Updates.Count; i++)
            {
                dynamic update = result.Updates.Item(i);
                // Leave optional updates, version upgrades and anything that needs
                // someone at the PC to Windows Settings.
                if ((bool)update.BrowseOnly || IsUpgrade(update) || (bool)update.InstallationBehavior.CanRequestUserInput)
                {
                    continue;
                }

                string id = (string)update.Identity.UpdateID;
                _found[id] = update;
                items.Add(new WindowsUpdateItem
                {
                    Id = id,
                    Title = (string)update.Title,
                    SizeMb = Math.Round(Convert.ToDouble(update.MaxDownloadSize) / (1024 * 1024), 1)
                });
            }
            return items;
        }

        public void Download(string id)
        {
            dynamic update = _found[id];
            if (!(bool)update.EulaAccepted) update.AcceptEula();
            if ((bool)update.IsDownloaded) return;

            dynamic downloader = CreateSession().CreateUpdateDownloader();
            downloader.Updates = Collection(update);
            Ensure((int)downloader.Download().ResultCode, "Download");
        }

        public void Install(string id)
        {
            dynamic installer = CreateSession().CreateUpdateInstaller();
            installer.Updates = Collection(_found[id]);
            Ensure((int)installer.Install().ResultCode, "Installation");
        }

        public bool IsRebootRequired()
        {
            dynamic info = Create("Microsoft.Update.SystemInfo");
            return (bool)info.RebootRequired;
        }

        private static bool IsUpgrade(dynamic update)
        {
            dynamic categories = update.Categories;
            for (int i = 0; i < (int)categories.Count; i++)
            {
                string id = (string)categories.Item(i).CategoryID;
                if (string.Equals(id, UpgradesCategoryId, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        private static void Ensure(int resultCode, string step)
        {
            if (resultCode != Succeeded)
            {
                throw new InvalidOperationException(step + " did not succeed (result " + resultCode + ").");
            }
        }

        private static object Collection(object update)
        {
            dynamic collection = Create("Microsoft.Update.UpdateColl");
            collection.Add((dynamic)update);
            return collection;
        }

        private static dynamic CreateSession()
        {
            dynamic session = Create("Microsoft.Update.Session");
            session.ClientApplicationID = "Cerberus";
            return session;
        }

        private static object Create(string progId)
        {
            return Activator.CreateInstance(Type.GetTypeFromProgID(progId, true));
        }
    }
}
