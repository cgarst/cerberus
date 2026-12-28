using System.Threading.Tasks;

namespace RoomAgent
{
    // A desktop that runs as a title inside Game Mode. Only Linux has one.
    internal interface INestedDesktop
    {
        // Whether this PC can run one.
        bool Available { get; }
        bool Installed { get; }
        // Both return what to tell the person, including anything left to do by hand.
        Task<string> InstallAsync();
        Task<string> UninstallAsync();
    }
}
