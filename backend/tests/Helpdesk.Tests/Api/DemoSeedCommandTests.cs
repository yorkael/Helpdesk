using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using Helpdesk.Api.Demo;
using Helpdesk.Application;
using Helpdesk.Application.Abstractions;
using Helpdesk.Application.Authentication;
using Helpdesk.Application.Demo;
using Helpdesk.Application.Tickets;
using Helpdesk.Domain.Enums;
using Helpdesk.Infrastructure;
using Helpdesk.Infrastructure.Persistence;
using Helpdesk.Tests.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace Helpdesk.Tests.Api;

/// <summary>
/// The seed-demo command against a real, migrated database: its guard, what it deletes and keeps, the rollback, and
/// the seeded data as each role sees it through the API.
/// </summary>
[Collection(PostgreSqlCollection.Name)]
public class DemoSeedCommandTests(PostgreSqlFixture fixture) : IAsyncLifetime
{
    private static readonly TimeSpan LockTimeout = TimeSpan.FromSeconds(30);

    // New for every test, so no password is written in the repository.
    private readonly string _password = NewPassword();
    private readonly ListLogger _logger = new();
    private string _connectionString = null!;
    private HelpdeskApiFactory _factory = null!;
    private HttpClient _client = null!;

    public async Task InitializeAsync()
    {
        _connectionString = await fixture.CreateMigratedDatabaseAsync();
        _factory = CreateFactory(_connectionString);
        _client = _factory.CreateClient();
    }

    public async Task DisposeAsync()
    {
        _client.Dispose();
        await _factory.DisposeAsync();
    }

    [Fact]
    public async Task Seed_creates_the_demo_accounts_tickets_comments_and_history()
    {
        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());

        await using var context = CreateContext();
        var users = await context.Users.ToListAsync();
        Assert.Equal(
            DemoAccounts.All.Select(account => (account.Email, account.Name, account.Role, true)).OrderBy(user => user.Email),
            users.Select(user => (user.Email, user.Name, user.Role, user.IsActive)).OrderBy(user => user.Email));

        var tickets = await context.Tickets.Include(ticket => ticket.Category).ToListAsync();
        Assert.Equal(DemoTickets.Script.Tickets.Count, tickets.Count);
        var emails = users.ToDictionary(user => user.Id, user => user.Email);
        foreach (var expected in DemoTickets.Script.Tickets)
        {
            var ticket = Assert.Single(tickets, ticket => ticket.Title == expected.Title);
            Assert.Equal(expected.Description, ticket.Description);
            Assert.Equal(expected.Category, ticket.Category.Name);
            Assert.Equal(expected.Priority, ticket.Priority);
            Assert.Equal(expected.Creator.Email, emails[ticket.CreatedById]);
            Assert.Equal(FinalStatus(expected), ticket.Status);
            Assert.Equal(FinalAssignee(expected)?.Email, ticket.AssignedToId is { } id ? emails[id] : null);
            Assert.Equal(expected.Steps.OfType<DemoComment>().Count(), await context.Comments.CountAsync(c => c.TicketId == ticket.Id));
            Assert.Equal(1 + expected.Steps.Count(step => step is not DemoComment), await context.AuditLogs.CountAsync(a => a.TicketId == ticket.Id));
        }

        Assert.Contains($"Demo data reset: {DemoTickets.Script.Tickets.Count} tickets", _logger.Text);
        Assert.DoesNotContain(_password, _logger.Text);
    }

    [Fact]
    public async Task Seeding_twice_gives_the_same_data_and_keeps_the_account_ids()
    {
        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());
        var first = await DataSummaryAsync();
        var firstIds = await UserIdsByEmailAsync();

        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());

        Assert.Equal(first, await DataSummaryAsync());
        Assert.Equal(firstIds, await UserIdsByEmailAsync());
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("empty")]
    [InlineData("blank")]
    [InlineData("7 characters")]
    [InlineData("129 characters")]
    public async Task Seed_refuses_without_a_valid_password_and_changes_nothing(string kind)
    {
        var password = kind switch
        {
            "missing" => null,
            "empty" => "",
            "blank" => "        ",
            "7 characters" => "Ab3$xY9",
            _ => new string('p', 129)
        };
        await ArrangeExistingDataAsync();
        var before = await SnapshotAsync();

        Assert.Equal(DemoSeedCommand.Refused, await RunAsync(password, allowReset: "true"));

        Assert.Equal(before, await SnapshotAsync());
        Assert.Contains("Refusing to reset the demo data: 'Demo:Password'", _logger.Text);
        if (!string.IsNullOrWhiteSpace(password))
        {
            Assert.DoesNotContain(password, _logger.Text);
        }
    }

    [Theory]
    [InlineData(null)]
    [InlineData("false")]
    [InlineData("yes")]
    [InlineData("1")]
    public async Task Seed_refuses_without_allow_reset_and_changes_nothing(string? allowReset)
    {
        await ArrangeExistingDataAsync();
        var before = await SnapshotAsync();

        Assert.Equal(DemoSeedCommand.Refused, await RunAsync(_password, allowReset));

        Assert.Equal(before, await SnapshotAsync());
        Assert.Contains("Refusing to reset the demo data: 'Demo:AllowReset' must be 'true'.", _logger.Text);
    }

    // A host name that cannot resolve: had the command tried the database, it would fail with code 2, not 1.
    [Fact]
    public async Task Seed_refuses_before_contacting_the_database()
    {
        await using var factory = CreateFactory("Host=unreachable.invalid;Database=unused;Timeout=3");

        var code = await DemoSeedCommand.RunAsync(
            factory.Services, Settings(_password, allowReset: null), _logger, LockTimeout, CancellationToken.None);

        Assert.Equal(DemoSeedCommand.Refused, code);
        Assert.DoesNotContain("failed", _logger.Text);
    }

    [Fact]
    public async Task Seed_keeps_the_categories()
    {
        var before = await CategoriesAsync();

        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());

        Assert.Equal(before, await CategoriesAsync());
    }

    [Fact]
    public async Task Seed_removes_other_users_and_every_session()
    {
        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());
        var demoSession = await LoginAsync(DemoAccounts.SamClient.Email, _password);
        var other = await ArrangeExistingDataAsync();

        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());

        Assert.Equal(HttpStatusCode.Unauthorized, (await RefreshAsync(demoSession.RefreshToken)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await PostLoginAsync(other.Email, other.Password)).StatusCode);
        await using var context = CreateContext();
        Assert.False(await context.Users.AnyAsync(user => user.Email == other.Email));
        Assert.False(await context.Tickets.AnyAsync(ticket => ticket.Title == other.TicketTitle));
    }

    [Fact]
    public async Task Seed_replaces_the_password_of_the_demo_accounts()
    {
        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());
        var newPassword = NewPassword();

        Assert.Equal(DemoSeedCommand.Seeded, await RunAsync(newPassword, allowReset: "true"));

        Assert.Equal(HttpStatusCode.Unauthorized, (await PostLoginAsync(DemoAccounts.AlexAdmin.Email, _password)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await PostLoginAsync(DemoAccounts.AlexAdmin.Email, newPassword)).StatusCode);
    }

    [Theory]
    [InlineData("role = 'Client'")]
    [InlineData("is_active = false")]
    [InlineData("name = 'Someone Else'")]
    public async Task Seed_restores_a_tampered_demo_account(string change)
    {
        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());
        await using (var context = CreateContext())
        {
            // The change comes from InlineData above, never from input.
#pragma warning disable EF1002
            await context.Database.ExecuteSqlRawAsync(
                $"UPDATE users SET {change} WHERE email = '{DemoAccounts.SamAgent.Email}'");
#pragma warning restore EF1002
        }

        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());

        await using (var context = CreateContext())
        {
            var user = await context.Users.SingleAsync(user => user.Email == DemoAccounts.SamAgent.Email);
            Assert.Equal((DemoAccounts.SamAgent.Name, UserRole.Agent, true), (user.Name, user.Role, user.IsActive));
        }

        var tickets = await ListTicketsAsync(await LoginAsync(DemoAccounts.SamAgent.Email, _password));
        Assert.Equal(ExpectedAgentView(DemoAccounts.SamAgent), tickets.Select(ticket => ticket.Title).Order());
    }

    [Fact]
    public async Task Seed_fails_and_changes_nothing_when_the_database_is_incompatible()
    {
        var store = new IncompatibleDemoDataStore();
        await using var factory = CreateFactory(_connectionString, services => services.AddScoped<IDemoDataStore>(_ => store));
        await ArrangeExistingDataAsync();
        var before = await SnapshotAsync();

        var code = await DemoSeedCommand.RunAsync(
            factory.Services, Settings(_password, "true"), _logger, LockTimeout, CancellationToken.None);

        Assert.Equal(DemoSeedCommand.Failed, code);
        Assert.Equal(before, await SnapshotAsync());
        Assert.Equal(0, store.WriteCalls);
        Assert.Contains(IncompatibleDemoDataStore.Reason, _logger.Text);
    }

    public static TheoryData<string, DemoStep> FailingSteps => new()
    {
        // 409: the domain does not allow Open to Resolved.
        { "TicketRuleViolationException", new DemoStatusChange(Minutes(20), DemoAccounts.AlexAdmin, TicketStatus.Resolved) },
        // 400: an empty comment fails validation.
        { "ValidationException", new DemoComment(Minutes(20), DemoAccounts.AlexAdmin, "", false) },
        // 403: only staff change a ticket's status.
        { "TicketActionForbiddenException", new DemoStatusChange(Minutes(20), DemoAccounts.SamClient, TicketStatus.Closed) },
        // 404: the ticket is assigned to Sam Agent, so Kim Agent cannot see it.
        { "TicketNotFoundException", new DemoStatusChange(Minutes(20), DemoAccounts.KimAgent, TicketStatus.InProgress) }
    };

    [Theory]
    [MemberData(nameof(FailingSteps))]
    public async Task Seed_rolls_back_everything_when_a_script_step_fails(string expectedError, DemoStep failingStep)
    {
        var script = new DemoScript(
        [
            new("First ticket", "Seeded before the failure.", "General", TicketPriority.Low, DemoAccounts.SamClient, Hours(2), []),
            new(
                "Second ticket",
                "Fails on its second step.",
                "General",
                TicketPriority.Low,
                DemoAccounts.SamClient,
                Hours(1),
                [new DemoAssignment(Minutes(10), DemoAccounts.AlexAdmin, DemoAccounts.SamAgent), failingStep])
        ]);
        await using var factory = CreateFactory(_connectionString, services => services.AddSingleton(script));
        await ArrangeExistingDataAsync();
        var before = await SnapshotAsync();

        var code = await DemoSeedCommand.RunAsync(
            factory.Services, Settings(_password, "true"), _logger, LockTimeout, CancellationToken.None);

        Assert.Equal(DemoSeedCommand.Failed, code);
        Assert.Equal(before, await SnapshotAsync());
        Assert.Contains("The demo ticket \"Second ticket\" failed at step 2", _logger.Text);
        Assert.Contains(expectedError, _logger.Text);
    }

    // The sixth save comes after the deletes, the accounts and the first tickets, so the failure is midway.
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Seed_rolls_back_everything_when_a_save_fails_midway(bool failInTheDatabase)
    {
        var failing = new FailingSaveInterceptor(failOnSave: 6, failInTheDatabase);
        await using var factory = CreateFactory(_connectionString, services =>
            services.ConfigureDbContext<HelpdeskDbContext>(options => options.AddInterceptors(failing)));
        await ArrangeExistingDataAsync();
        var before = await SnapshotAsync();

        var code = await DemoSeedCommand.RunAsync(
            factory.Services, Settings(_password, "true"), _logger, LockTimeout, CancellationToken.None);

        Assert.Equal(DemoSeedCommand.Failed, code);
        Assert.Equal(6, failing.Saves);
        Assert.Equal(before, await SnapshotAsync());
        Assert.Contains(failInTheDatabase ? "division by zero" : FailingSaveInterceptor.Message, _logger.Text);
    }

    [Fact]
    public async Task Seed_fails_and_changes_nothing_when_the_tables_stay_locked()
    {
        await ArrangeExistingDataAsync();
        var before = await SnapshotAsync();
        var stopwatch = Stopwatch.StartNew();

        await using (var holder = new NpgsqlConnection(_connectionString))
        {
            await holder.OpenAsync();
            await using var transaction = await holder.BeginTransactionAsync();
            await using (var command = new NpgsqlCommand("LOCK TABLE tickets IN SHARE MODE", holder, transaction))
            {
                await command.ExecuteNonQueryAsync();
            }

            var code = await DemoSeedCommand.RunAsync(
                _factory.Services, Settings(_password, "true"), _logger, TimeSpan.FromSeconds(1), CancellationToken.None);

            Assert.Equal(DemoSeedCommand.Failed, code);
            Assert.True(stopwatch.Elapsed < TimeSpan.FromSeconds(15), $"It gave up after {stopwatch.Elapsed}.");
        }

        Assert.Equal(before, await SnapshotAsync());
        Assert.Contains("The demo tables could not be locked within 1 seconds", _logger.Text);
    }

    [Fact]
    public async Task Seeded_dates_are_in_the_past_and_in_order()
    {
        var started = DateTimeOffset.UtcNow;

        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());

        await using var context = CreateContext();
        foreach (var ticket in await context.Tickets.ToListAsync())
        {
            Assert.True(ticket.CreatedAt < started);
            var history = await context.AuditLogs.Where(a => a.TicketId == ticket.Id).Select(a => a.ChangedAt).ToListAsync();
            var comments = await context.Comments.Where(c => c.TicketId == ticket.Id).Select(c => c.CreatedAt).ToListAsync();
            Assert.Equal(ticket.CreatedAt, history.Min());
            Assert.Equal(history.Count, history.Distinct().Count());
            Assert.All(history.Concat(comments), time => Assert.InRange(time, ticket.CreatedAt, started));
            Assert.All(comments, time => Assert.True(time > ticket.CreatedAt));
        }
    }

    [Fact]
    public async Task Admin_sees_every_seeded_ticket_and_its_history()
    {
        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());
        var admin = await LoginAsync(DemoAccounts.AlexAdmin.Email, _password);

        var tickets = await ListTicketsAsync(admin);

        Assert.Equal(DemoTickets.Script.Tickets.Select(ticket => ticket.Title).Order(), tickets.Select(ticket => ticket.Title).Order());
        foreach (var expected in DemoTickets.Script.Tickets)
        {
            var ticket = tickets.Single(ticket => ticket.Title == expected.Title);
            var response = await SendAsync(admin, HttpMethod.Get, $"/api/tickets/{ticket.Id}/history");
            var history = (await response.Content.ReadFromJsonAsync<List<TicketHistoryEntryResponse>>())!;
            Assert.Equal(ExpectedHistory(expected), history.Select(entry => (entry.Field, entry.ChangedByName)));
        }
    }

    [Fact]
    public async Task Agent_sees_their_tickets_and_unassigned_ones_only()
    {
        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());
        Assert.Contains(DemoTickets.Script.Tickets, ticket => FinalAssignee(ticket) == DemoAccounts.KimAgent);

        var tickets = await ListTicketsAsync(await LoginAsync(DemoAccounts.SamAgent.Email, _password));

        Assert.Equal(ExpectedAgentView(DemoAccounts.SamAgent), tickets.Select(ticket => ticket.Title).Order());
    }

    [Fact]
    public async Task Client_sees_their_tickets_and_no_internal_notes()
    {
        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());
        var ownTickets = DemoTickets.Script.Tickets.Where(ticket => ticket.Creator == DemoAccounts.SamClient).ToList();
        Assert.Contains(ownTickets, ticket => ticket.Steps.OfType<DemoComment>().Any(comment => comment.IsInternal));
        var client = await LoginAsync(DemoAccounts.SamClient.Email, _password);

        var tickets = await ListTicketsAsync(client);

        Assert.Equal(ownTickets.Select(ticket => ticket.Title).Order(), tickets.Select(ticket => ticket.Title).Order());
        foreach (var expected in ownTickets)
        {
            var ticket = tickets.Single(ticket => ticket.Title == expected.Title);
            var response = await SendAsync(client, HttpMethod.Get, $"/api/tickets/{ticket.Id}/comments");
            var comments = (await response.Content.ReadFromJsonAsync<List<CommentResponse>>())!;
            Assert.Equal(
                expected.Steps.OfType<DemoComment>().Where(comment => !comment.IsInternal).Select(comment => comment.Content),
                comments.Select(comment => comment.Content));
            Assert.All(comments, comment => Assert.False(comment.IsInternal));
        }
    }

    [Fact]
    public async Task Only_the_demo_accounts_shown_on_the_sign_in_page_accept_the_demo_password()
    {
        Assert.Equal(DemoSeedCommand.Seeded, await SeedAsync());

        foreach (var account in DemoAccounts.All)
        {
            var response = await PostLoginAsync(account.Email, _password);
            Assert.Equal(account.SignsInWithDemoPassword ? HttpStatusCode.OK : HttpStatusCode.Unauthorized, response.StatusCode);
        }
    }

    // The factory validates the container on build; the seeder itself is built by a factory method, so it is resolved.
    [Fact]
    public async Task Demo_seeder_resolves_with_all_its_dependencies()
    {
        await using var factory = CreateFactory(TestConfiguration.UnusedConnectionString);
        await using var scope = factory.Services.CreateAsyncScope();

        Assert.NotNull(scope.ServiceProvider.GetRequiredService<DemoSeeder>());
    }

    [Fact]
    public async Task Api_does_not_register_the_demo_seeder()
    {
        await using var factory = new HelpdeskApiFactory(TestConfiguration.UnusedConnectionString);
        await using var scope = factory.Services.CreateAsyncScope();

        Assert.Null(scope.ServiceProvider.GetService<DemoSeeder>());
        Assert.Null(scope.ServiceProvider.GetService<IDemoDataStore>());
        Assert.Null(scope.ServiceProvider.GetService<DemoClock>());
    }

    // EF Core refuses user transactions under a retrying execution strategy, and the seeder owns its transaction.
    [Fact]
    public async Task The_database_context_does_not_retry_so_the_seed_can_own_its_transaction()
    {
        await using var context = CreateContext();

        Assert.False(context.Database.CreateExecutionStrategy().RetriesOnFailure);
    }

    private static HelpdeskApiFactory CreateFactory(string connectionString, Action<IServiceCollection>? configure = null) =>
        new(connectionString, configureServices: services =>
        {
            services.AddDemoSeeder();
            services.AddDemoDataStore();
            configure?.Invoke(services);
        });

    private Task<int> SeedAsync() => RunAsync(_password, "true");

    private Task<int> RunAsync(string? password, string? allowReset) =>
        DemoSeedCommand.RunAsync(_factory.Services, Settings(password, allowReset), _logger, LockTimeout, CancellationToken.None);

    private static IConfiguration Settings(string? password, string? allowReset)
    {
        var settings = new Dictionary<string, string?>();
        if (password is not null)
        {
            settings[DemoSeedCommand.PasswordKey] = password;
        }

        if (allowReset is not null)
        {
            settings[DemoSeedCommand.AllowResetKey] = allowReset;
        }

        return TestConfiguration.CreateConfiguration(settings);
    }

    private HelpdeskDbContext CreateContext() => PostgreSqlFixture.CreateContext(_connectionString);

    private sealed record ExistingData(string Email, string Password, string TicketTitle);

    /// <summary>A client who signed up, signed in and opened a ticket: data the guard must leave alone.</summary>
    private async Task<ExistingData> ArrangeExistingDataAsync()
    {
        var existing = new ExistingData("taylor@example.com", NewPassword(), "Existing ticket");
        var registered = await _client.PostAsJsonAsync("/api/auth/register", new RegisterRequest("Taylor Client", existing.Email, existing.Password));
        Assert.Equal(HttpStatusCode.Created, registered.StatusCode);
        var tokens = await LoginAsync(existing.Email, existing.Password);
        await using var context = CreateContext();
        var categoryId = await context.Categories.Where(category => category.Name == "General").Select(category => category.Id).SingleAsync();
        var created = await SendAsync(tokens, HttpMethod.Post, "/api/tickets", new CreateTicketRequest(existing.TicketTitle, "Already here.", categoryId, "Low"));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        return existing;
    }

    /// <summary>Every row of every table the reset touches, password hashes included.</summary>
    private async Task<string> SnapshotAsync()
    {
        await using var context = CreateContext();
        var rows = new List<string>();
        rows.AddRange(await context.Users.OrderBy(u => u.Id).Select(u => $"user {u.Id} {u.Email} {u.Name} {u.Role} {u.IsActive} {u.PasswordHash}").ToListAsync());
        rows.AddRange(await context.Categories.OrderBy(c => c.Id).Select(c => $"category {c.Id} {c.Name}").ToListAsync());
        rows.AddRange(await context.Tickets.OrderBy(t => t.Id).Select(t => $"ticket {t.Id} {t.Title} {t.Status} {t.AssignedToId}").ToListAsync());
        rows.AddRange(await context.Comments.OrderBy(c => c.Id).Select(c => $"comment {c.Id}").ToListAsync());
        rows.AddRange(await context.AuditLogs.OrderBy(a => a.Id).Select(a => $"audit {a.Id}").ToListAsync());
        rows.AddRange(await context.RefreshTokens.OrderBy(r => r.Id).Select(r => $"session {r.Id} {r.RevokedAt}").ToListAsync());
        return string.Join("\n", rows);
    }

    private async Task<List<string>> DataSummaryAsync()
    {
        await using var context = CreateContext();
        return await context.Tickets
            .OrderBy(ticket => ticket.Title)
            .Select(ticket => $"{ticket.Title} {ticket.Status} {ticket.Priority} {(ticket.AssignedTo == null ? "" : ticket.AssignedTo.Email)} " +
                $"{ticket.CreatedBy.Email} {context.Comments.Count(c => c.TicketId == ticket.Id)} {context.AuditLogs.Count(a => a.TicketId == ticket.Id)}")
            .ToListAsync();
    }

    private async Task<Dictionary<string, Guid>> UserIdsByEmailAsync()
    {
        await using var context = CreateContext();
        return await context.Users.ToDictionaryAsync(user => user.Email, user => user.Id);
    }

    private async Task<List<(Guid, string)>> CategoriesAsync()
    {
        await using var context = CreateContext();
        return (await context.Categories.OrderBy(c => c.Id).ToListAsync()).Select(c => (c.Id, c.Name)).ToList();
    }

    private static TicketStatus FinalStatus(DemoTicket ticket) =>
        ticket.Steps.OfType<DemoStatusChange>().LastOrDefault()?.Status ?? TicketStatus.Open;

    private static DemoAccount? FinalAssignee(DemoTicket ticket) =>
        ticket.Steps.OfType<DemoAssignment>().LastOrDefault()?.Assignee;

    private static IEnumerable<string> ExpectedAgentView(DemoAccount agent) =>
        DemoTickets.Script.Tickets
            .Where(ticket => FinalAssignee(ticket) is null || FinalAssignee(ticket) == agent)
            .Select(ticket => ticket.Title)
            .Order();

    private static IEnumerable<(string, string)> ExpectedHistory(DemoTicket ticket) =>
        new[] { ("Status", ticket.Creator.Name) }.Concat(ticket.Steps
            .Where(step => step is not DemoComment)
            .Select(step => (step is DemoAssignment ? "AssignedToId" : "Status", step.Actor.Name)));

    private async Task<HttpResponseMessage> PostLoginAsync(string email, string password) =>
        await _client.PostAsJsonAsync("/api/auth/login", new LoginRequest(email, password));

    private async Task<AuthTokensResponse> LoginAsync(string email, string password)
    {
        var response = await PostLoginAsync(email, password);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<AuthTokensResponse>())!;
    }

    private Task<HttpResponseMessage> RefreshAsync(string refreshToken) =>
        _client.PostAsJsonAsync("/api/auth/refresh", new RefreshTokenRequest(refreshToken));

    private async Task<IReadOnlyList<TicketListItem>> ListTicketsAsync(AuthTokensResponse tokens)
    {
        var response = await SendAsync(tokens, HttpMethod.Get, "/api/tickets?pageSize=100");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<PagedResponse<TicketListItem>>())!.Items;
    }

    private async Task<HttpResponseMessage> SendAsync(AuthTokensResponse tokens, HttpMethod method, string path, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", tokens.AccessToken);
        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }

        return await _client.SendAsync(request);
    }

    private static string NewPassword() => Convert.ToHexString(RandomNumberGenerator.GetBytes(12));

    private static TimeSpan Hours(int hours) => TimeSpan.FromHours(hours);

    private static TimeSpan Minutes(int minutes) => TimeSpan.FromMinutes(minutes);

    /// <summary>Reports an incompatible server and counts any call that would change the database.</summary>
    private sealed class IncompatibleDemoDataStore : IDemoDataStore
    {
        public const string Reason = "The demo needs PostgreSQL 18 or later; the server reports version number 170000.";

        public int WriteCalls { get; private set; }

        public Task<string?> FindIncompatibilityAsync(CancellationToken cancellationToken) => Task.FromResult<string?>(Reason);

        public Task<IDemoTransaction> BeginLockedTransactionAsync(TimeSpan lockTimeout, CancellationToken cancellationToken)
        {
            WriteCalls++;
            throw new InvalidOperationException("The seeder must not lock an incompatible database.");
        }

        public Task DeleteTicketsAndSessionsAsync(CancellationToken cancellationToken)
        {
            WriteCalls++;
            return Task.CompletedTask;
        }

        public Task DeleteUsersExceptAsync(IReadOnlyCollection<Guid> keptUserIds, CancellationToken cancellationToken)
        {
            WriteCalls++;
            return Task.CompletedTask;
        }
    }

    /// <summary>
    /// Fails the given save: either before it reaches the database, which leaves the transaction usable, or with a
    /// real error inside PostgreSQL, which aborts the transaction on the server.
    /// </summary>
    private sealed class FailingSaveInterceptor(int failOnSave, bool failInTheDatabase) : SaveChangesInterceptor
    {
        public const string Message = "Simulated failure before the save reached the database.";

        public int Saves { get; private set; }

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            if (++Saves != failOnSave)
            {
                return result;
            }

            if (!failInTheDatabase)
            {
                throw new InvalidOperationException(Message);
            }

            await eventData.Context!.Database.ExecuteSqlRawAsync("SELECT 1 / 0", cancellationToken);
            return result;
        }
    }

    private sealed class ListLogger : ILogger
    {
        private readonly List<string> _messages = [];

        public string Text
        {
            get
            {
                lock (_messages)
                {
                    return string.Join("\n", _messages);
                }
            }
        }

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        // The exception goes in too, so a test also sees, and checks for secrets in, what its stack trace would show.
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            lock (_messages)
            {
                _messages.Add($"{logLevel}: {formatter(state, exception)}{(exception is null ? "" : $" | {exception}")}");
            }
        }
    }
}
