using System.Globalization;
using Helpdesk.Application.Abstractions;
using Helpdesk.Application.Demo;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;

namespace Helpdesk.Infrastructure.Persistence;

/// <summary>
/// Works on the scoped <see cref="HelpdeskDbContext"/>, the same instance the repositories and the unit of work get
/// in that scope, so the transaction it opens covers their saves too. The context has no retrying execution strategy
/// (see DependencyInjection), which is what lets the seeder own its transaction: EF Core refuses user transactions
/// under a strategy that retries.
/// </summary>
internal sealed class DemoDataStore(HelpdeskDbContext context) : IDemoDataStore
{
    private const int MinimumServerVersionNumber = 180000;

    // Every table the reset writes to. EXCLUSIVE blocks other writes and leaves reads alone.
    private const string LockTables =
        "LOCK TABLE users, tickets, comments, audit_logs, refresh_tokens IN EXCLUSIVE MODE";

    public async Task<string?> FindIncompatibilityAsync(CancellationToken cancellationToken)
    {
        var versionNumber = await context.Database
            .SqlQuery<int>($"SELECT current_setting('server_version_num')::int AS \"Value\"")
            .SingleAsync(cancellationToken);
        if (versionNumber < MinimumServerVersionNumber)
        {
            return $"The demo needs PostgreSQL 18 or later; the server reports version number {versionNumber}.";
        }

        var hasCollation = await context.Database
            .SqlQuery<bool>($"SELECT EXISTS (SELECT 1 FROM pg_collation WHERE collname = {Collations.NameOrder}) AS \"Value\"")
            .SingleAsync(cancellationToken);
        return hasCollation
            ? null
            : $"The ICU collation \"{Collations.NameOrder}\" is missing: the server must be built with ICU support.";
    }

    public async Task<IDemoTransaction> BeginLockedTransactionAsync(TimeSpan lockTimeout, CancellationToken cancellationToken)
    {
        var transaction = await context.Database.BeginTransactionAsync(cancellationToken);
        try
        {
            // SET LOCAL takes no parameters; set_config with is_local = true is its parameterized form, and the value
            // ends with the transaction.
            var timeout = ((long)lockTimeout.TotalMilliseconds).ToString(CultureInfo.InvariantCulture) + "ms";
            await context.Database.ExecuteSqlAsync($"SELECT set_config('lock_timeout', {timeout}, true)", cancellationToken);
            await context.Database.ExecuteSqlRawAsync(LockTables, cancellationToken);
        }
        catch (PostgresException exception) when (exception.SqlState == PostgresErrorCodes.LockNotAvailable)
        {
            await transaction.DisposeAsync();
            throw new DemoResetException(
                $"The demo tables could not be locked within {lockTimeout.TotalSeconds:0.#} seconds: another transaction " +
                "is using them. Nothing was changed; run the reset again later.",
                exception);
        }
        catch
        {
            await transaction.DisposeAsync();
            throw;
        }

        return new DemoTransaction(transaction);
    }

    // Children before parents: comments and history entries point at tickets and users, tickets at users.
    public async Task DeleteTicketsAndSessionsAsync(CancellationToken cancellationToken)
    {
        await context.Comments.ExecuteDeleteAsync(cancellationToken);
        await context.AuditLogs.ExecuteDeleteAsync(cancellationToken);
        await context.Tickets.ExecuteDeleteAsync(cancellationToken);
        await context.RefreshTokens.ExecuteDeleteAsync(cancellationToken);
    }

    public Task DeleteUsersExceptAsync(IReadOnlyCollection<Guid> keptUserIds, CancellationToken cancellationToken) =>
        context.Users.Where(user => !keptUserIds.Contains(user.Id)).ExecuteDeleteAsync(cancellationToken);

    private sealed class DemoTransaction(IDbContextTransaction transaction) : IDemoTransaction
    {
        public Task CommitAsync(CancellationToken cancellationToken) => transaction.CommitAsync(cancellationToken);

        // Without a commit, disposing rolls the transaction back.
        public ValueTask DisposeAsync() => transaction.DisposeAsync();
    }
}
