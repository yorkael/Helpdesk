namespace Helpdesk.Application.Demo;

/// <summary>
/// The clock the demo seeder hands to the services it calls, so the seeded tickets, history and comments get times
/// in the past. Only the seeder's own instances of those services get it; everything else keeps the system clock.
/// </summary>
public sealed class DemoClock : TimeProvider
{
    private DateTimeOffset _utcNow = DateTimeOffset.UnixEpoch;

    public void SetUtcNow(DateTimeOffset utcNow) => _utcNow = utcNow;

    public override DateTimeOffset GetUtcNow() => _utcNow;
}
