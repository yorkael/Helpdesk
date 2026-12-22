using Helpdesk.Application.Demo;

namespace Helpdesk.Api.Demo;

/// <summary>
/// <c>dotnet Helpdesk.Api.dll seed-demo</c>: deletes the demo's data, seeds it again and exits. Program runs it
/// instead of the web server, so no port is opened. It refuses to run unless <c>Demo:AllowReset</c> is <c>true</c>
/// and <c>Demo:Password</c> is set, and it checks both before the database is contacted.
/// </summary>
public static class DemoSeedCommand
{
    public const string Name = "seed-demo";

    public const int Seeded = 0;

    /// <summary>The settings were refused; the database was not contacted.</summary>
    public const int Refused = 1;

    /// <summary>The reset failed; it runs in one transaction, so nothing was changed.</summary>
    public const int Failed = 2;

    public const string AllowResetKey = "Demo:AllowReset";

    public const string PasswordKey = "Demo:Password";

    public static readonly TimeSpan LockTimeout = TimeSpan.FromSeconds(30);

    // The same limits as registration, so the demo password is one the sign-in form accepts.
    private const int MinimumPasswordLength = 8;
    private const int MaximumPasswordLength = 128;

    public static async Task<int> RunAsync(
        IServiceProvider services,
        IConfiguration configuration,
        ILogger logger,
        TimeSpan lockTimeout,
        CancellationToken cancellationToken)
    {
        var refusals = FindRefusals(configuration);
        if (refusals.Count > 0)
        {
            foreach (var refusal in refusals)
            {
                logger.LogError("Refusing to reset the demo data: {Reason}", refusal);
            }

            return Refused;
        }

        var started = TimeProvider.System.GetTimestamp();
        try
        {
            await using var scope = services.CreateAsyncScope();
            var seeder = scope.ServiceProvider.GetRequiredService<DemoSeeder>();
            var result = await seeder.SeedAsync(configuration[PasswordKey]!, lockTimeout, cancellationToken);

            logger.LogInformation(
                "Demo data reset: {Tickets} tickets in {TotalSeconds:0.00} s; the tables were locked for {LockedSeconds:0.00} s.",
                result.Tickets,
                TimeProvider.System.GetElapsedTime(started).TotalSeconds,
                result.TablesLocked.TotalSeconds);
            return Seeded;
        }
        catch (DemoResetException exception)
        {
            logger.LogError(exception, "The demo data reset failed and nothing was changed. {Reason}", exception.Message);
            return Failed;
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "The demo data reset failed and nothing was changed.");
            return Failed;
        }
    }

    // Values are never logged: only which setting is wrong and why.
    private static List<string> FindRefusals(IConfiguration configuration)
    {
        var refusals = new List<string>();

        if (!bool.TryParse(configuration[AllowResetKey], out var allowReset) || !allowReset)
        {
            refusals.Add(
                $"'{AllowResetKey}' must be 'true'. The reset deletes every ticket, comment, history entry, session " +
                "and non-demo user.");
        }

        var password = configuration[PasswordKey];
        if (string.IsNullOrWhiteSpace(password))
        {
            refusals.Add($"'{PasswordKey}' is not configured. Set the 'Demo__Password' environment variable.");
        }
        else if (password.Length is < MinimumPasswordLength or > MaximumPasswordLength)
        {
            refusals.Add($"'{PasswordKey}' must have {MinimumPasswordLength} to {MaximumPasswordLength} characters.");
        }

        return refusals;
    }
}
