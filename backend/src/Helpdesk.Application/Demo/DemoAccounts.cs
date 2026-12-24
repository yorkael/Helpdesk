using Helpdesk.Domain.Enums;

namespace Helpdesk.Application.Demo;

/// <param name="SignsInWithDemoPassword">
/// Whether the account gets the demo password. The others get a random one nobody knows: they only make the data
/// look like a real team's.
/// </param>
public sealed record DemoAccount(string Name, string Email, UserRole Role, bool SignsInWithDemoPassword);

/// <summary>The accounts of the public demo. The addresses use example.com, a domain reserved for examples.</summary>
public static class DemoAccounts
{
    public static readonly DemoAccount AlexAdmin = new("Alex Admin", "alex.admin@example.com", UserRole.Admin, true);

    public static readonly DemoAccount SamAgent = new("Sam Agent", "sam.agent@example.com", UserRole.Agent, true);

    public static readonly DemoAccount KimAgent = new("Kim Agent", "kim.agent@example.com", UserRole.Agent, false);

    public static readonly DemoAccount SamClient = new("Sam Client", "sam.client@example.com", UserRole.Client, true);

    public static readonly DemoAccount RobinClient = new("Robin Client", "robin.client@example.com", UserRole.Client, false);

    public static readonly IReadOnlyList<DemoAccount> All = [AlexAdmin, SamAgent, KimAgent, SamClient, RobinClient];
}
