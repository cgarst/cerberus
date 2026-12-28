namespace RoomAgent
{
    // Which gamescope Game Mode runs in. Only Linux has the choice.
    internal interface IGamescopeChoice
    {
        // Whether punktfunk's is there to choose.
        bool Available { get; }
        bool UsingPunktfunk { get; }
        // Whether a stream can move Game Mode to a screen of the client's size.
        bool StreamScreenReady(AgentConfig config);
        // Returns what to tell the person.
        string Use(bool punktfunk);
    }
}
