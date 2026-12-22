using System.Security.Cryptography;
using Helpdesk.Application.Abstractions;
using Helpdesk.Application.Tickets;
using Helpdesk.Domain.Entities;
using Helpdesk.Domain.Enums;

namespace Helpdesk.Application.Demo;

public sealed record DemoSeedResult(int Tickets, TimeSpan TablesLocked);

/// <summary>
/// Deletes the demo's data and creates it again from <see cref="DemoScript"/>, in one transaction: either the whole
/// reset is committed or nothing changes. Tickets, assignments, status changes and comments go through the same
/// services the API's endpoints use, with the same actors and roles, so validation, the domain rules and the audit
/// history are those of real use. The only difference is the clock those services get, <see cref="DemoClock"/>.
/// </summary>
/// <param name="realTime">The system clock: the script's times are counted back from it.</param>
public sealed class DemoSeeder(
    IDemoDataStore store,
    IUserRepository users,
    ICategoryRepository categories,
    IPasswordHasher passwordHasher,
    IUnitOfWork unitOfWork,
    TicketService ticketService,
    TicketCommentService commentService,
    DemoClock clock,
    DemoScript script,
    TimeProvider realTime)
{
    /// <exception cref="DemoResetException">The database cannot hold the demo, the script is invalid, the tables
    /// could not be locked or a step of the script failed. Nothing was changed.</exception>
    public async Task<DemoSeedResult> SeedAsync(string demoPassword, TimeSpan lockTimeout, CancellationToken cancellationToken)
    {
        if (await store.FindIncompatibilityAsync(cancellationToken) is { } incompatibility)
        {
            throw new DemoResetException(incompatibility);
        }

        ValidateScript();
        var now = ToTheMinute(realTime.GetUtcNow());

        // Hashing is slow on purpose, so it runs before the tables are locked.
        var passwordHashes = DemoAccounts.All.ToDictionary(
            account => account,
            account => passwordHasher.Hash(account.SignsInWithDemoPassword ? demoPassword : UnknownPassword()));

        await using var transaction = await store.BeginLockedTransactionAsync(lockTimeout, cancellationToken);
        var lockedAt = realTime.GetTimestamp();

        await store.DeleteTicketsAndSessionsAsync(cancellationToken);
        var userIds = await ResetAccountsAsync(passwordHashes, cancellationToken);
        await SeedTicketsAsync(userIds, now, cancellationToken);

        await transaction.CommitAsync(cancellationToken);
        return new DemoSeedResult(script.Tickets.Count, realTime.GetElapsedTime(lockedAt));
    }

    /// <summary>
    /// Keeps a demo account that still has its name, role and active state, so the access tokens already issued for
    /// it keep pointing at a user, and only replaces its password. Any other user is deleted, and a missing or
    /// altered demo account is created again.
    /// </summary>
    private async Task<IReadOnlyDictionary<DemoAccount, Guid>> ResetAccountsAsync(
        IReadOnlyDictionary<DemoAccount, string> passwordHashes,
        CancellationToken cancellationToken)
    {
        var userIds = new Dictionary<DemoAccount, Guid>();
        foreach (var account in DemoAccounts.All)
        {
            if (await users.GetByEmailAsync(account.Email, cancellationToken) is { } user && IsIntact(user, account))
            {
                user.ChangePasswordHash(passwordHashes[account]);
                userIds[account] = user.Id;
            }
        }

        await store.DeleteUsersExceptAsync(userIds.Values.ToList(), cancellationToken);

        foreach (var account in DemoAccounts.All.Where(account => !userIds.ContainsKey(account)))
        {
            var user = new User(account.Name, account.Email, passwordHashes[account], account.Role);
            users.Add(user);
            userIds[account] = user.Id;
        }

        await unitOfWork.SaveChangesAsync(cancellationToken);
        return userIds;
    }

    private static bool IsIntact(User user, DemoAccount account) =>
        user.Name == account.Name && user.Role == account.Role && user.IsActive;

    private async Task SeedTicketsAsync(
        IReadOnlyDictionary<DemoAccount, Guid> userIds,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var categoryIds = (await categories.ListAsync(cancellationToken)).ToDictionary(category => category.Name, category => category.Id);

        foreach (var ticket in script.Tickets)
        {
            if (!categoryIds.TryGetValue(ticket.Category, out var categoryId))
            {
                throw new DemoResetException($"The demo ticket \"{ticket.Title}\" names the category \"{ticket.Category}\", which does not exist.");
            }

            var createdAt = now - ticket.Age;
            var ticketId = Guid.Empty;
            await RunAsync(ticket, "its creation", async () =>
            {
                clock.SetUtcNow(createdAt);
                var created = await ticketService.CreateAsync(
                    new CreateTicketRequest(ticket.Title, ticket.Description, categoryId, ticket.Priority.ToString()),
                    userIds[ticket.Creator],
                    cancellationToken);
                ticketId = created.Id;
            });

            for (var index = 0; index < ticket.Steps.Count; index++)
            {
                var step = ticket.Steps[index];
                await RunAsync(ticket, $"step {index + 1}", () =>
                {
                    clock.SetUtcNow(createdAt + step.After);
                    return ApplyStepAsync(ticketId, step, userIds, cancellationToken);
                });
            }
        }
    }

    private async Task ApplyStepAsync(
        Guid ticketId,
        DemoStep step,
        IReadOnlyDictionary<DemoAccount, Guid> userIds,
        CancellationToken cancellationToken)
    {
        var actorId = userIds[step.Actor];
        switch (step)
        {
            case DemoAssignment assignment:
                var assigned = await ticketService.AssignAsync(
                    ticketId, new AssignTicketRequest(userIds[assignment.Assignee]), actorId, step.Actor.Role, cancellationToken);
                if (assigned.AssignedToId != userIds[assignment.Assignee])
                {
                    throw new DemoResetException("the ticket was not assigned to the expected agent.");
                }

                break;

            case DemoStatusChange change:
                var changed = await ticketService.ChangeStatusAsync(
                    ticketId, new ChangeTicketStatusRequest(change.Status.ToString()), actorId, step.Actor.Role, cancellationToken);
                if (changed.Status != change.Status.ToString())
                {
                    throw new DemoResetException("the ticket did not move to the expected status.");
                }

                break;

            case DemoComment comment:
                await commentService.AddAsync(
                    ticketId, new CreateCommentRequest(comment.Content, comment.IsInternal), actorId, step.Actor.Role, cancellationToken);
                break;

            default:
                throw new DemoResetException($"unknown step type {step.GetType().Name}.");
        }
    }

    // Any failure, from validation (400), the ticket's scope (404), the role (403) or a domain rule (409), stops the
    // whole reset; the caller's transaction then rolls everything back.
    private static async Task RunAsync(DemoTicket ticket, string what, Func<Task> action)
    {
        try
        {
            await action();
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            var reason = exception is DemoResetException ? exception.Message : $"{exception.GetType().Name}: {exception.Message}";
            throw new DemoResetException($"The demo ticket \"{ticket.Title}\" failed at {what}: {reason}", exception);
        }
    }

    /// <summary>
    /// Checked before anything is locked or deleted: every time in the past and in order, and every step a real
    /// change, so each assignment and status change leaves exactly one history entry.
    /// </summary>
    private void ValidateScript()
    {
        foreach (var ticket in script.Tickets)
        {
            var problem = FindScriptProblem(ticket);
            if (problem is not null)
            {
                throw new DemoResetException($"The demo ticket \"{ticket.Title}\" is invalid: {problem}");
            }
        }
    }

    private static string? FindScriptProblem(DemoTicket ticket)
    {
        if (ticket.Age <= TimeSpan.Zero)
        {
            return "it must be created in the past.";
        }

        var previous = TimeSpan.Zero;
        var status = TicketStatus.Open;
        DemoAccount? assignee = null;
        foreach (var step in ticket.Steps)
        {
            if (step.After <= previous || step.After >= ticket.Age)
            {
                return "its steps must come after its creation, in order, and before now.";
            }

            previous = step.After;
            switch (step)
            {
                case DemoAssignment assignment when assignment.Assignee == assignee:
                    return $"it is already assigned to {assignment.Assignee.Name}.";
                case DemoAssignment assignment:
                    assignee = assignment.Assignee;
                    break;
                case DemoStatusChange change when change.Status == status:
                    return $"it is already {status}.";
                case DemoStatusChange change:
                    status = change.Status;
                    break;
            }
        }

        return null;
    }

    private static DateTimeOffset ToTheMinute(DateTimeOffset time) =>
        new(time.Ticks - time.Ticks % TimeSpan.TicksPerMinute, TimeSpan.Zero);

    private static string UnknownPassword() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
}
