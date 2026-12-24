using System.Security.Claims;
using Helpdesk.Api.RateLimiting;
using Helpdesk.Infrastructure.Authentication;

namespace Helpdesk.Tests.Api;

/// <summary>The partition function on its own: which key a request gets, and that every key is limited.</summary>
public class WriteRateLimitPartitionTests
{
    private static readonly WriteRateLimitOptions Options = new() { TokenLimit = 3, TokensPerPeriod = 1, ReplenishmentPeriodSeconds = 60 };

    [Fact]
    public void Each_signed_in_user_gets_a_partition_keyed_by_their_subject()
    {
        var first = Guid.NewGuid().ToString();
        var second = Guid.NewGuid().ToString();

        Assert.Equal(first, WriteRateLimiting.CreatePartition(UserWithSubject(first), Options).PartitionKey);
        Assert.Equal(second, WriteRateLimiting.CreatePartition(UserWithSubject(second), Options).PartitionKey);
    }

    // Only reachable if the limiter ever ran before authorization; it must then be limited, never open.
    [Fact]
    public void A_request_without_a_subject_shares_the_anonymous_partition_with_the_same_limit()
    {
        var partition = WriteRateLimiting.CreatePartition(new ClaimsPrincipal(new ClaimsIdentity()), Options);
        using var limiter = partition.Factory(partition.PartitionKey);

        var granted = Enumerable.Range(0, Options.TokenLimit + 1).Select(_ => limiter.AttemptAcquire().IsAcquired).ToList();

        Assert.Equal(WriteRateLimiting.AnonymousPartitionKey, partition.PartitionKey);
        Assert.Equal([true, true, true, false], granted);
    }

    // Rounded up, so the client never comes back before the token does.
    [Theory]
    [InlineData(60, 10, 6)]
    [InlineData(60, 2, 30)]
    [InlineData(7, 2, 4)]
    [InlineData(1, 5, 1)]
    public void Retry_after_is_the_time_one_token_takes_to_come_back(int periodSeconds, int tokensPerPeriod, int expected)
    {
        var options = new WriteRateLimitOptions { TokenLimit = 1, TokensPerPeriod = tokensPerPeriod, ReplenishmentPeriodSeconds = periodSeconds };

        Assert.Equal(expected, WriteRateLimiting.SecondsPerToken(options));
    }

    private static ClaimsPrincipal UserWithSubject(string subject) =>
        new(new ClaimsIdentity([new Claim(AccessTokenClaimTypes.Subject, subject)], "Bearer"));
}
