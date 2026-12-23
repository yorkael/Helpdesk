using System.Net.Http.Headers;
using System.Net.Http.Json;
using Helpdesk.Application.Abstractions;
using Helpdesk.Domain.Entities;
using Helpdesk.Domain.Enums;
using Helpdesk.Tests.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Helpdesk.Tests.Api;

/// <summary>
/// The API over one migrated database, with helpers to store users and tickets directly and to call the API as one
/// of those users. Users and tickets are stored without going through the API, so they use no write quota.
/// </summary>
internal sealed class ApiScenario : IAsyncDisposable
{
    private readonly string _connectionString;
    private int _users;

    private ApiScenario(string connectionString, HelpdeskApiFactory factory)
    {
        _connectionString = connectionString;
        Factory = factory;
        Client = factory.CreateClient();
    }

    public HelpdeskApiFactory Factory { get; }

    public HttpClient Client { get; }

    public static ApiScenario Create(
        string connectionString,
        IReadOnlyDictionary<string, string?>? overrides = null,
        Action<IServiceCollection>? configureServices = null) =>
        new(connectionString, new HelpdeskApiFactory(connectionString, overrides, configureServices));

    public async Task<User> SaveUserAsync(UserRole role)
    {
        var user = new User($"{role} User", $"user{Interlocked.Increment(ref _users)}@example.com", "hash", role);
        await using var context = PostgreSqlFixture.CreateContext(_connectionString);
        context.Users.Add(user);
        await context.SaveChangesAsync();
        return user;
    }

    public async Task<Guid> SaveTicketAsync(User creator)
    {
        await using var context = PostgreSqlFixture.CreateContext(_connectionString);
        var ticket = new Ticket("Printer offline", "It shows error 42.", TicketPriority.High, await CategoryIdAsync(), creator.Id, DateTimeOffset.UtcNow);
        context.Tickets.Add(ticket);
        await context.SaveChangesAsync();
        return ticket.Id;
    }

    public async Task<Guid> CategoryIdAsync()
    {
        await using var context = PostgreSqlFixture.CreateContext(_connectionString);
        return await context.Categories.Where(category => category.Name == "General").Select(category => category.Id).SingleAsync();
    }

    public async Task<int> TicketCountAsync()
    {
        await using var context = PostgreSqlFixture.CreateContext(_connectionString);
        return await context.Tickets.CountAsync();
    }

    public async Task<HttpResponseMessage> CreateTicketAsync(User client) =>
        await SendAsync(client, HttpMethod.Post, "/api/tickets",
            new { title = "Screen flickers", description = "Since this morning.", categoryId = await CategoryIdAsync(), priority = "Low" });

    /// <param name="user">The caller, or null for an anonymous request.</param>
    public async Task<HttpResponseMessage> SendAsync(User? user, HttpMethod method, string path, object? body = null)
    {
        using var request = new HttpRequestMessage(method, path);
        if (user is not null)
        {
            var token = Factory.Services.GetRequiredService<IAccessTokenIssuer>().Issue(user, DateTimeOffset.UtcNow).Value;
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }

        return await Client.SendAsync(request);
    }

    public async ValueTask DisposeAsync()
    {
        Client.Dispose();
        await Factory.DisposeAsync();
    }
}
