namespace Helpdesk.Application.Abstractions;

/// <summary>What resetting the demo needs from the database beyond the repositories. Only the seed-demo command has it.</summary>
public interface IDemoDataStore
{
    /// <returns>Why the database cannot hold the demo, or null when it can.</returns>
    Task<string?> FindIncompatibilityAsync(CancellationToken cancellationToken);

    /// <summary>
    /// Opens a transaction on the same connection the repositories use and locks the demo's tables against writes;
    /// reads go on. Disposing the transaction without committing it rolls everything back.
    /// </summary>
    /// <exception cref="Demo.DemoResetException">The lock was not granted within <paramref name="lockTimeout"/>.</exception>
    Task<IDemoTransaction> BeginLockedTransactionAsync(TimeSpan lockTimeout, CancellationToken cancellationToken);

    /// <summary>Deletes every comment, history entry, ticket and refresh token. Categories are kept.</summary>
    Task DeleteTicketsAndSessionsAsync(CancellationToken cancellationToken);

    Task DeleteUsersExceptAsync(IReadOnlyCollection<Guid> keptUserIds, CancellationToken cancellationToken);
}

public interface IDemoTransaction : IAsyncDisposable
{
    Task CommitAsync(CancellationToken cancellationToken);
}
