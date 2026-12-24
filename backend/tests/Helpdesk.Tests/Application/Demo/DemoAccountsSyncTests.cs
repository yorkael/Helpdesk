using System.Text.RegularExpressions;
using Helpdesk.Application.Demo;

namespace Helpdesk.Tests.Application.Demo;

/// <summary>
/// The sign-in page offers the demo accounts from a frontend file; they must be exactly the accounts that take the
/// demo password here, or a visitor gets a button that cannot sign in.
/// </summary>
public class DemoAccountsSyncTests
{
    private const string FrontendFile = "frontend/src/lib/demo/demoAccounts.ts";

    private static readonly Regex AccountEntry = new(
        @"\{\s*name:\s*'(?<name>[^']*)',\s*email:\s*'(?<email>[^']*)',\s*role:\s*'(?<role>[^']*)'\s*\}");

    [Fact]
    public void Sign_in_panel_offers_the_demo_accounts_that_take_the_demo_password()
    {
        var path = Path.Combine(FindRepositoryRoot(), FrontendFile);
        var offered = AccountEntry.Matches(File.ReadAllText(path))
            .Select(match => $"{match.Groups["email"].Value} ({match.Groups["name"].Value}, {match.Groups["role"].Value})")
            .ToList();
        var expected = DemoAccounts.All
            .Where(account => account.SignsInWithDemoPassword)
            .Select(account => $"{account.Email} ({account.Name}, {account.Role})")
            .ToList();

        var problems = expected.Except(offered).Select(account => $"{account} is in DemoAccounts.cs but not in {FrontendFile}.")
            .Concat(offered.Except(expected).Select(account => $"{account} is in {FrontendFile} but not in DemoAccounts.cs."))
            .ToList();
        if (offered.Count == 0)
        {
            problems.Add($"No account could be read from {FrontendFile}; its format may have changed.");
        }

        Assert.True(problems.Count == 0, string.Join(Environment.NewLine, problems));
    }

    // The test runs from backend/tests/Helpdesk.Tests/bin/<configuration>/<framework>, locally and in CI; the
    // repository root is the first folder above it that holds both global.json and the frontend.
    private static string FindRepositoryRoot()
    {
        for (var folder = new DirectoryInfo(AppContext.BaseDirectory); folder is not null; folder = folder.Parent)
        {
            if (File.Exists(Path.Combine(folder.FullName, "global.json")) && Directory.Exists(Path.Combine(folder.FullName, "frontend")))
            {
                return folder.FullName;
            }
        }

        throw new InvalidOperationException($"No folder above {AppContext.BaseDirectory} holds global.json and frontend/.");
    }
}
